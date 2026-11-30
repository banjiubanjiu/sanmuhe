const THIN_BORDER = {
  top: { style: "thin", color: { argb: "FFD9D2C5" } },
  left: { style: "thin", color: { argb: "FFD9D2C5" } },
  bottom: { style: "thin", color: { argb: "FFD9D2C5" } },
  right: { style: "thin", color: { argb: "FFD9D2C5" } }
};

async function loadExcelJS() {
  const mod = await import("exceljs");
  return mod.default || mod.ExcelJS || mod;
}

function downloadWorkbookBuffer(buffer, filename) {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function monthLabel(monthKey) {
  const parts = String(monthKey || "").split("-");
  if (parts.length === 2) {
    return `${Number(parts[1])}月份`;
  }
  return monthKey || "";
}

function formatSettlementMonthCell(settlementMonth, reportMonth) {
  const raw = String(settlementMonth || "").trim();
  if (!raw) return "";
  const [y, m] = raw.split("-");
  const [ry] = String(reportMonth || "").split("-");
  if (y && m && ry && y === ry) {
    return Number(m);
  }
  return raw.replace("-", ".");
}

function cellNumOrEmpty(val) {
  if (val === undefined || val === null || val === "") return "";
  const n = Number(val);
  return Number.isFinite(n) ? n : "";
}

/**
 * 导出《会员信息表》为财务同款两层合并表头 .xlsx
 */
export async function exportMemberFinanceXlsx(report) {
  if (!report || !Array.isArray(report.months) || !report.months.length) {
    throw new Error("暂无可导出的会员财务数据");
  }
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "禾煦经营后台";
  wb.created = new Date();

  const ws = wb.addWorksheet("会员信息表", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 2 }]
  });

  const months = report.months;
  const subHeaders = [
    "充值时间",
    "到账月份",
    "会员充值",
    "实际额度",
    "消费额度",
    "消费产品",
    "茶叶成本",
    "礼盒成本",
    "储值余额",
    "本金余额",
    "赠送余额"
  ];
  const subCount = subHeaders.length;

  // 第一行、第二行表头
  const row1 = ws.getRow(1);
  const row2 = ws.getRow(2);
  row1.getCell(1).value = "会员编号";
  row1.getCell(2).value = "会员名称";
  ws.mergeCells(1, 1, 2, 1);
  ws.mergeCells(1, 2, 2, 2);

  months.forEach((m, mIdx) => {
    const startCol = 3 + mIdx * subCount;
    const endCol = startCol + subCount - 1;
    row1.getCell(startCol).value = monthLabel(m);
    ws.mergeCells(1, startCol, 1, endCol);
    const fillArgb = mIdx % 2 === 0 ? "FFFBE9DC" : "FFF3F1EA";
    for (let c = startCol; c <= endCol; c += 1) {
      row1.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillArgb } };
      row2.getCell(c).value = subHeaders[c - startCol];
      row2.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillArgb } };
    }
  });

  [row1, row2].forEach((r) => {
    r.height = 24;
    r.eachCell((cell) => {
      cell.font = { name: "Microsoft YaHei", size: 10, bold: true, color: { argb: "FF2C261F" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = THIN_BORDER;
    });
  });
  row1.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };
  row1.getCell(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };

  // 数据行（按同月多笔消费自动拆行并合并会员与余额列）
  let cursor = 3;
  (report.members || []).forEach((member) => {
    let maxSubRows = 1;
    months.forEach((m) => {
      const md = member.months && member.months[m];
      if (!md) return;
      const rcCount = (md.recharges || []).length;
      const csCount = (md.consumptions || []).length;
      maxSubRows = Math.max(maxSubRows, rcCount, csCount, 1);
    });

    const startRow = cursor;
    const endRow = cursor + maxSubRows - 1;

    for (let i = 0; i < maxSubRows; i += 1) {
      const r = ws.getRow(startRow + i);
      r.height = 22;
      if (i === 0) {
        r.getCell(1).value = member.memberNo;
        r.getCell(2).value = member.name;
      }

      months.forEach((m, mIdx) => {
        const startCol = 3 + mIdx * subCount;
        const fillArgb = mIdx % 2 === 0 ? "FFFFF7F1" : "FFFFFFFF";
        const md = (member.months && member.months[m]) || { recharges: [], consumptions: [], endBalance: null };
        const rc = (md.recharges || [])[i] || null;
        const cs = (md.consumptions || [])[i] || null;

        if (rc) {
          r.getCell(startCol + 0).value = rc.rechargeDate;
          r.getCell(startCol + 1).value = formatSettlementMonthCell(rc.settlementMonth, m);
          r.getCell(startCol + 2).value = cellNumOrEmpty(rc.rechargePrincipal);
          r.getCell(startCol + 3).value = cellNumOrEmpty(rc.actualCredit);
        }
        if (cs) {
          r.getCell(startCol + 4).value = cellNumOrEmpty(cs.amount);
          r.getCell(startCol + 5).value = cs.productSummary || "";
          r.getCell(startCol + 6).value = cellNumOrEmpty(cs.teaCostYuan);
          r.getCell(startCol + 7).value = cellNumOrEmpty(cs.boxCostYuan);
        }
        if (i === 0 && md.endBalance) {
          r.getCell(startCol + 8).value = cellNumOrEmpty(md.endBalance.balance);
          r.getCell(startCol + 9).value = cellNumOrEmpty(md.endBalance.principalBalance);
          r.getCell(startCol + 10).value = cellNumOrEmpty(md.endBalance.bonusBalance);
        }

        for (let k = 0; k < subCount; k += 1) {
          const cell = r.getCell(startCol + k);
          cell.font = { name: "Microsoft YaHei", size: 10, color: { argb: "FF2C261F" } };
          cell.border = THIN_BORDER;
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillArgb } };
          if (k === 5) {
            cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
          } else if ([2, 3, 4, 6, 7, 8, 9, 10].includes(k)) {
            cell.alignment = { vertical: "middle", horizontal: "right" };
            if (typeof cell.value === "number") cell.numFmt = "#,##0.##";
          } else {
            cell.alignment = { vertical: "middle", horizontal: "center" };
          }
        }
      });

      [1, 2].forEach((c) => {
        const cell = r.getCell(c);
        cell.font = { name: "Microsoft YaHei", size: 10, bold: c === 2, color: { argb: "FF2C261F" } };
        cell.alignment = { vertical: "middle", horizontal: "center" };
        cell.border = THIN_BORDER;
      });
    }

    if (maxSubRows > 1) {
      ws.mergeCells(startRow, 1, endRow, 1);
      ws.mergeCells(startRow, 2, endRow, 2);
      months.forEach((m, mIdx) => {
        const startCol = 3 + mIdx * subCount;
        const md = (member.months && member.months[m]) || { recharges: [], endBalance: null };
        if ((md.recharges || []).length <= 1) {
          for (let k = 0; k <= 3; k += 1) {
            ws.mergeCells(startRow, startCol + k, endRow, startCol + k);
          }
        }
        // 余额列始终按会员合并
        for (let k = 8; k <= 10; k += 1) {
          ws.mergeCells(startRow, startCol + k, endRow, startCol + k);
        }
      });
    }

    cursor = endRow + 1;
  });

  // 合计行
  const totalRow = ws.getRow(cursor);
  totalRow.height = 24;
  totalRow.getCell(1).value = "合计";
  ws.mergeCells(cursor, 1, cursor, 2);
  months.forEach((m, mIdx) => {
    const startCol = 3 + mIdx * subCount;
    const t = (report.monthTotals && report.monthTotals[m]) || {};
    totalRow.getCell(startCol + 2).value = cellNumOrEmpty(t.rechargePrincipal);
    totalRow.getCell(startCol + 3).value = cellNumOrEmpty(t.actualCredit);
    totalRow.getCell(startCol + 4).value = cellNumOrEmpty(t.consumptionTotal);
    totalRow.getCell(startCol + 6).value = cellNumOrEmpty(t.teaCostTotal);
    totalRow.getCell(startCol + 7).value = cellNumOrEmpty(t.boxCostTotal);
    totalRow.getCell(startCol + 8).value = cellNumOrEmpty(t.endBalanceTotal);
    totalRow.getCell(startCol + 9).value = cellNumOrEmpty(t.endPrincipalTotal);
    totalRow.getCell(startCol + 10).value = cellNumOrEmpty(t.endBonusTotal);
  });
  for (let c = 1; c <= 2 + months.length * subCount; c += 1) {
    const cell = totalRow.getCell(c);
    cell.font = { name: "Microsoft YaHei", size: 10, bold: true, color: { argb: "FF2C261F" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: "middle", horizontal: c <= 2 ? "center" : "right" };
    if (typeof cell.value === "number") cell.numFmt = "#,##0.##";
  }

  // 列宽
  ws.getColumn(1).width = 9;
  ws.getColumn(2).width = 11;
  const subWidths = [12, 9, 10, 10, 10, 26, 10, 10, 11, 11, 11];
  months.forEach((_, mIdx) => {
    subWidths.forEach((w, k) => {
      ws.getColumn(3 + mIdx * subCount + k).width = w;
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const periodTag = months.length === 1 ? months[0] : `${months[0]}_${months[months.length - 1]}`;
  downloadWorkbookBuffer(buffer, `禾煦会员信息表_${periodTag}.xlsx`);
}

/**
 * 导出《出纳日记账（微信小程序）》为财务同款 12 列 .xlsx
 */
export async function exportWechatCashbookXlsx(report) {
  if (!report) {
    throw new Error("暂无可导出的出纳日记账数据");
  }
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "禾煦经营后台";
  wb.created = new Date();

  const year = String(report.startDate || "").slice(0, 4) || String(new Date().getFullYear());
  const ws = wb.addWorksheet("出纳日记账(微信小程序)", {
    views: [{ state: "frozen", ySplit: 2 }]
  });

  const headers = [
    "日期",
    "摘要",
    "收入",
    "支出",
    "余额",
    "发票情况",
    "备注",
    "客户扫码",
    "手续费",
    "茶叶成本",
    "礼盒成本",
    "销售产品"
  ];

  // 第 1 行：大标题
  const titleRow = ws.getRow(1);
  titleRow.height = 28;
  titleRow.getCell(1).value = `${year}年出纳日记账（微信小程序 · ${report.periodLabel || ""}）`;
  ws.mergeCells(1, 1, 1, headers.length);
  titleRow.getCell(1).font = { name: "Microsoft YaHei", size: 13, bold: true, color: { argb: "FF1F1B16" } };
  titleRow.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
  for (let c = 1; c <= headers.length; c += 1) {
    titleRow.getCell(c).border = THIN_BORDER;
    titleRow.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };
  }

  // 第 2 行：表头
  const headRow = ws.getRow(2);
  headRow.height = 24;
  headers.forEach((h, idx) => {
    const cell = headRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: "Microsoft YaHei", size: 10, bold: true, color: { argb: "FF2C261F" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = THIN_BORDER;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAF7F0" } };
  });

  // 第 3 行：上月结存
  const openRow = ws.getRow(3);
  openRow.height = 22;
  openRow.getCell(2).value = "上月结存";
  openRow.getCell(5).value = Number(report.openingBalanceYuan || 0);
  for (let c = 1; c <= headers.length; c += 1) {
    const cell = openRow.getCell(c);
    cell.font = { name: "Microsoft YaHei", size: 10, bold: c === 2 || c === 5, color: { argb: "FF2C261F" } };
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: "middle", horizontal: c === 5 ? "right" : "left" };
    if (c === 5) cell.numFmt = "#,##0.00";
  }

  // 数据行
  let cursor = 4;
  (report.rows || []).forEach((item) => {
    const r = ws.getRow(cursor);
    r.height = 22;
    r.getCell(1).value = String(item.date || "").replace(/-/g, "/");
    r.getCell(2).value = item.summary || "";
    r.getCell(3).value = item.incomeYuan > 0 ? item.incomeYuan : "";
    r.getCell(4).value = item.expenseYuan > 0 ? item.expenseYuan : "";
    r.getCell(5).value = item.balanceYuan;
    r.getCell(6).value = item.invoiceStatus || "";
    r.getCell(7).value = item.remark || "微信小程序";
    r.getCell(8).value = item.grossYuan !== 0 && item.grossYuan != null ? item.grossYuan : "";
    r.getCell(9).value = item.feeYuan !== 0 && item.feeYuan != null ? item.feeYuan : "";
    r.getCell(10).value = cellNumOrEmpty(item.teaCostYuan);
    r.getCell(11).value = cellNumOrEmpty(item.boxCostYuan);
    r.getCell(12).value = item.productSummary || "";

    for (let c = 1; c <= headers.length; c += 1) {
      const cell = r.getCell(c);
      cell.font = { name: "Microsoft YaHei", size: 10, color: { argb: "FF2C261F" } };
      cell.border = THIN_BORDER;
      if ([3, 4, 5, 8, 9, 10, 11].includes(c)) {
        cell.alignment = { vertical: "middle", horizontal: "right" };
        if (typeof cell.value === "number") cell.numFmt = "#,##0.00";
      } else if ([1, 6, 7].includes(c)) {
        cell.alignment = { vertical: "middle", horizontal: "center" };
      } else {
        cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      }
    }
    cursor += 1;
  });

  // 合计行
  const s = report.summary || {};
  const sumRow = ws.getRow(cursor);
  sumRow.height = 24;
  sumRow.getCell(2).value = "本月合计（微信小程序）";
  sumRow.getCell(3).value = cellNumOrEmpty(s.totalIncomeYuan);
  sumRow.getCell(4).value = cellNumOrEmpty(s.totalExpenseYuan);
  sumRow.getCell(5).value = cellNumOrEmpty(s.closingBalanceYuan);
  sumRow.getCell(8).value = cellNumOrEmpty(s.totalGrossYuan);
  sumRow.getCell(9).value = cellNumOrEmpty(s.totalFeeYuan);
  sumRow.getCell(10).value = cellNumOrEmpty(s.totalTeaCostYuan);
  sumRow.getCell(11).value = cellNumOrEmpty(s.totalBoxCostYuan);
  for (let c = 1; c <= headers.length; c += 1) {
    const cell = sumRow.getCell(c);
    cell.font = { name: "Microsoft YaHei", size: 10, bold: true, color: { argb: "FF2C261F" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: "middle", horizontal: [3, 4, 5, 8, 9, 10, 11].includes(c) ? "right" : "left" };
    if (typeof cell.value === "number") cell.numFmt = "#,##0.00";
  }

  const colWidths = [12, 18, 12, 12, 13, 11, 13, 11, 10, 11, 11, 28];
  colWidths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  const buffer = await wb.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer, `${year}年出纳日记账_微信小程序_${report.periodLabel || "导出"}.xlsx`);
}
