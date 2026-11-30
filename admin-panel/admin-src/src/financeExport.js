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
 * 导出《会员信息表》为两层合并表头 .xlsx（含手机号、卡号、消费日期、关联单号及勾稽差额标红）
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
    views: [{ state: "frozen", xSplit: 4, ySplit: 2 }]
  });

  const months = report.months;
  const fixedCols = 4; // 会员编号、会员名称、手机号、会员卡号
  const subHeaders = [
    "充值时间",
    "到账月份",
    "会员充值",
    "实际额度",
    "消费日期",
    "消费额度",
    "消费产品",
    "关联单号",
    "茶叶成本",
    "礼盒成本",
    "储值余额",
    "本金余额",
    "赠送余额"
  ];
  const subCount = subHeaders.length;

  const row1 = ws.getRow(1);
  const row2 = ws.getRow(2);
  const fixedTitles = ["会员编号", "会员名称", "手机号", "会员卡号"];
  fixedTitles.forEach((title, idx) => {
    const col = idx + 1;
    row1.getCell(col).value = title;
    ws.mergeCells(1, col, 2, col);
    row1.getCell(col).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };
  });

  months.forEach((m, mIdx) => {
    const startCol = fixedCols + 1 + mIdx * subCount;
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
        r.getCell(2).value = member.name || "";
        r.getCell(3).value = member.phone || "";
        r.getCell(4).value = member.cardNo || "";
      }

      months.forEach((m, mIdx) => {
        const startCol = fixedCols + 1 + mIdx * subCount;
        const fillArgb = mIdx % 2 === 0 ? "FFFFF7F1" : "FFFFFFFF";
        const md = (member.months && member.months[m]) || { recharges: [], consumptions: [], endBalance: null, reconciliationDiff: 0 };
        const rc = (md.recharges || [])[i] || null;
        const cs = (md.consumptions || [])[i] || null;
        const hasDiff = Math.abs(Number(md.reconciliationDiff || 0)) >= 0.01;

        if (rc) {
          r.getCell(startCol + 0).value = rc.rechargeDate;
          r.getCell(startCol + 1).value = formatSettlementMonthCell(rc.settlementMonth, m);
          r.getCell(startCol + 2).value = cellNumOrEmpty(rc.rechargePrincipal);
          r.getCell(startCol + 3).value = cellNumOrEmpty(rc.actualCredit);
        }
        if (cs) {
          r.getCell(startCol + 4).value = cs.date || "";
          r.getCell(startCol + 5).value = cellNumOrEmpty(cs.amount);
          r.getCell(startCol + 6).value = cs.productSummary || "";
          r.getCell(startCol + 7).value = cs.orderNo || "";
          r.getCell(startCol + 8).value = cellNumOrEmpty(cs.teaCostYuan);
          r.getCell(startCol + 9).value = cellNumOrEmpty(cs.boxCostYuan);
        }
        if (i === 0 && md.endBalance) {
          r.getCell(startCol + 10).value = cellNumOrEmpty(md.endBalance.balance);
          r.getCell(startCol + 11).value = cellNumOrEmpty(md.endBalance.principalBalance);
          r.getCell(startCol + 12).value = cellNumOrEmpty(md.endBalance.bonusBalance);
        }

        for (let k = 0; k < subCount; k += 1) {
          const cell = r.getCell(startCol + k);
          cell.font = {
            name: "Microsoft YaHei",
            size: 10,
            color: { argb: hasDiff && k === 10 ? "FFB42318" : "FF2C261F" },
            bold: hasDiff && k === 10
          };
          cell.border = THIN_BORDER;
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: hasDiff && k >= 10 ? "FFFEE4E2" : fillArgb }
          };
          if (k === 6 || k === 7) {
            cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
          } else if ([2, 3, 5, 8, 9, 10, 11, 12].includes(k)) {
            cell.alignment = { vertical: "middle", horizontal: "right" };
            if (typeof cell.value === "number") cell.numFmt = "#,##0.##";
          } else {
            cell.alignment = { vertical: "middle", horizontal: "center" };
          }
        }
      });

      for (let c = 1; c <= fixedCols; c += 1) {
        const cell = r.getCell(c);
        cell.font = { name: "Microsoft YaHei", size: 10, bold: c === 2, color: { argb: "FF2C261F" } };
        cell.alignment = { vertical: "middle", horizontal: "center" };
        cell.border = THIN_BORDER;
      }
    }

    if (maxSubRows > 1) {
      for (let c = 1; c <= fixedCols; c += 1) {
        ws.mergeCells(startRow, c, endRow, c);
      }
      months.forEach((m, mIdx) => {
        const startCol = fixedCols + 1 + mIdx * subCount;
        const md = (member.months && member.months[m]) || { recharges: [], endBalance: null };
        if ((md.recharges || []).length <= 1) {
          for (let k = 0; k <= 3; k += 1) {
            ws.mergeCells(startRow, startCol + k, endRow, startCol + k);
          }
        }
        for (let k = 10; k <= 12; k += 1) {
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
  ws.mergeCells(cursor, 1, cursor, fixedCols);
  months.forEach((m, mIdx) => {
    const startCol = fixedCols + 1 + mIdx * subCount;
    const t = (report.monthTotals && report.monthTotals[m]) || {};
    totalRow.getCell(startCol + 2).value = cellNumOrEmpty(t.rechargePrincipal);
    totalRow.getCell(startCol + 3).value = cellNumOrEmpty(t.actualCredit);
    totalRow.getCell(startCol + 5).value = cellNumOrEmpty(t.consumptionTotal);
    totalRow.getCell(startCol + 8).value = cellNumOrEmpty(t.teaCostTotal);
    totalRow.getCell(startCol + 9).value = cellNumOrEmpty(t.boxCostTotal);
    totalRow.getCell(startCol + 10).value = cellNumOrEmpty(t.endBalanceTotal);
    totalRow.getCell(startCol + 11).value = cellNumOrEmpty(t.endPrincipalTotal);
    totalRow.getCell(startCol + 12).value = cellNumOrEmpty(t.endBonusTotal);
  });
  for (let c = 1; c <= fixedCols + months.length * subCount; c += 1) {
    const cell = totalRow.getCell(c);
    cell.font = { name: "Microsoft YaHei", size: 10, bold: true, color: { argb: "FF2C261F" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EFE6" } };
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: "middle", horizontal: c <= fixedCols ? "center" : "right" };
    if (typeof cell.value === "number") cell.numFmt = "#,##0.##";
  }

  ws.getColumn(1).width = 9;
  ws.getColumn(2).width = 12;
  ws.getColumn(3).width = 14;
  ws.getColumn(4).width = 14;
  const subWidths = [12, 9, 10, 10, 11, 10, 26, 20, 10, 10, 11, 11, 11];
  months.forEach((_, mIdx) => {
    subWidths.forEach((w, k) => {
      ws.getColumn(fixedCols + 1 + mIdx * subCount + k).width = w;
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const periodTag = report.startDate && report.endDate
    ? `${report.startDate}_${report.endDate}`
    : (months.length === 1 ? months[0] : `${months[0]}_${months[months.length - 1]}`);
  downloadWorkbookBuffer(buffer, `禾煦会员信息表_${periodTag}.xlsx`);
}

function wxShipLabel(row) {
  if (row.sourceType === "refund") return "退款单";
  if (row.wxShippingUploaded) return "已同步";
  if (row.wxShippingSkip) return "无需同步";
  if (row.isPotentialFrozen) return "未同步(潜在冻结)";
  return "待同步";
}

/**
 * 导出《出纳日记账（微信小程序）》.xlsx
 * 保留财务经典 12 列，并附带对账凭证列（商户单号、微信支付单号、客户、手机号、业务类型、发货同步、支付日）
 */
export async function exportWechatCashbookXlsx(report, overview = null) {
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
    "销售产品",
    "客户姓名",
    "客户手机",
    "业务类型",
    "商户单号",
    "微信支付单号",
    "支付日期",
    "微信发货状态"
  ];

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

  const headRow = ws.getRow(2);
  headRow.height = 24;
  headers.forEach((h, idx) => {
    const cell = headRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: "Microsoft YaHei", size: 10, bold: true, color: { argb: "FF2C261F" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = THIN_BORDER;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: idx >= 12 ? "FFF2F6FA" : "FFFAF7F0" } };
  });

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
    r.getCell(13).value = item.customerName || "";
    r.getCell(14).value = item.customerPhone || "";
    r.getCell(15).value = item.bizLabel || item.sourceType || "";
    r.getCell(16).value = item.orderNo || "";
    r.getCell(17).value = item.transactionId || "";
    r.getCell(18).value = String(item.paidDate || "").replace(/-/g, "/");
    r.getCell(19).value = wxShipLabel(item);

    for (let c = 1; c <= headers.length; c += 1) {
      const cell = r.getCell(c);
      cell.font = {
        name: "Microsoft YaHei",
        size: 10,
        color: { argb: item.isPotentialFrozen && c === 19 ? "FFB42318" : "FF2C261F" }
      };
      cell.border = THIN_BORDER;
      if ([3, 4, 5, 8, 9, 10, 11].includes(c)) {
        cell.alignment = { vertical: "middle", horizontal: "right" };
        if (typeof cell.value === "number") cell.numFmt = "#,##0.00";
      } else if ([1, 6, 7, 13, 14, 15, 18, 19].includes(c)) {
        cell.alignment = { vertical: "middle", horizontal: "center" };
      } else {
        cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      }
    }
    cursor += 1;
  });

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

  const colWidths = [12, 18, 12, 12, 13, 11, 13, 11, 10, 11, 11, 28, 12, 14, 12, 22, 30, 12, 16];
  colWidths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  // 附表：月度总账勾稽（如传入）
  if (overview && overview.wechatCash && overview.memberLiability && overview.accrualRevenue) {
    const ow = wb.addWorksheet("月度总账勾稽");
    const rowsData = [
      ["禾煦月度财务三表勾稽总表", overview.month, ""],
      ["板块", "指标", "金额（元）/ 说明"],
      ["一、微信现金流（收付实现制·支付月）", "会员充值实收（本金）", overview.wechatCash.rechargeGrossYuan],
      ["一、微信现金流（收付实现制·支付月）", "微信直付消费（零售/堂饮/茶室/活动）", overview.wechatCash.directConsumeGrossYuan],
      ["一、微信现金流（收付实现制·支付月）", "微信退款总额（毛退）", overview.wechatCash.totalRefundGrossYuan],
      ["一、微信现金流（收付实现制·支付月）", "微信手续费净额", overview.wechatCash.feeNetYuan],
      ["一、微信现金流（收付实现制·支付月）", "微信净入账现金（支付月）", overview.wechatCash.netCashPaidYuan],
      ["一、微信现金流（收付实现制·到账月）", "微信净入账现金（预计到账月）", overview.wechatCash.netCashSettlementYuan],
      ["一、微信现金流", "发货未同步潜在冻结金额", overview.wechatCash.potentialFrozenYuan],
      ["二、会员储值负债变动", "期初总储值余额", overview.memberLiability.openingBalanceYuan],
      ["二、会员储值负债变动", "本期充值新增额度（含赠送与人工增额）", overview.memberLiability.actualCreditYuan],
      ["二、会员储值负债变动", "本期余额净消费（消费-余额退款）", overview.memberLiability.balanceConsumeNetYuan],
      ["二、会员储值负债变动", "期末总储值余额（本金/赠送）", overview.memberLiability.closingBalanceYuan],
      ["二、会员储值负债变动", "钱包勾稽差额（应为 0）", overview.checks ? overview.checks.walletCloseDiff : 0],
      ["三、权责经营营收", "微信直付净消费", overview.accrualRevenue.wechatDirectNetYuan],
      ["三、权责经营营收", "会员余额净消费", overview.accrualRevenue.balanceConsumeNetYuan],
      ["三、权责经营营收", "线下/手动单净消费", overview.accrualRevenue.manualNetYuan],
      ["三、权责经营营收", "当月权责净消费营收合计", overview.accrualRevenue.netRevenueYuan],
      ["三、权责经营营收", "茶叶+礼盒成本合计", overview.accrualRevenue.totalCostYuan],
      ["三、权责经营营收", "估算毛利（净营收-成本）", overview.accrualRevenue.estimatedGrossProfitYuan]
    ];
    rowsData.forEach((vals, idx) => {
      const r = ow.getRow(idx + 1);
      r.height = idx === 0 ? 26 : 22;
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.font = { name: "Microsoft YaHei", size: idx === 0 ? 12 : 10, bold: idx <= 1 };
        if (typeof v === "number") {
          cell.numFmt = "#,##0.00";
          cell.alignment = { vertical: "middle", horizontal: "right" };
        }
      });
    });
    ow.getColumn(1).width = 34;
    ow.getColumn(2).width = 36;
    ow.getColumn(3).width = 18;
  }

  const buffer = await wb.xlsx.writeBuffer();
  downloadWorkbookBuffer(buffer, `禾煦出纳日记账_微信小程序_${report.periodLabel || year}.xlsx`);
}
