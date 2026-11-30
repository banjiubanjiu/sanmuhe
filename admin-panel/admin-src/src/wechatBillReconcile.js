/**
 * 微信商户平台账单 CSV 解析与自动对账引擎
 * 兼容：
 * - 微信商户平台「交易账单」CSV（带反引号前缀如 `2026-10-12 10:00:00、`420000...、`SMH...）
 * - 微信商户平台「资金账单」CSV（含记账时间、微信支付业务单号、资金流水单号、收支类型、收支金额）
 */

function stripBacktick(val) {
  return String(val ?? "").trim().replace(/^`+/, "").replace(/^"+|"+$/g, "").trim();
}

function parseCsvLine(line) {
  const result = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      result.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result.map(stripBacktick);
}

function toNum(val) {
  const cleaned = stripBacktick(val).replace(/[¥￥,%\s]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parseDateYmd(val) {
  const s = stripBacktick(val);
  const m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return "";
  return `${m[1]}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[3])).padStart(2, "0")}`;
}

function findCol(headers, candidates) {
  for (const name of candidates) {
    const idx = headers.findIndex((h) => h.includes(name));
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * 解析微信商户平台 CSV 文本，自动识别「交易账单」或「资金账单」
 */
export function parseWechatBillCsv(csvText) {
  const raw = String(csvText || "").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) {
    throw new Error("账单内容为空或格式不正确");
  }

  // 找真正的表头行（跳过微信账单顶部可能存在的注释行）
  let headerIndex = -1;
  let headers = [];
  for (let i = 0; i < Math.min(lines.length, 10); i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (
      cols.some((c) => c.includes("微信订单号") || c.includes("商户订单号") || c.includes("微信支付业务单号") || c.includes("交易时间") || c.includes("记账时间"))
    ) {
      headerIndex = i;
      headers = cols;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new Error("未识别到微信商户平台账单表头（请上传交易账单或资金账单 CSV）");
  }

  const isFundBill = headers.some((h) => h.includes("记账时间") || h.includes("资金流水单号") || h.includes("收支类型"));
  const billType = isFundBill ? "fund" : "trade";

  const idxDate = findCol(headers, ["记账时间", "交易时间", "日期"]);
  const idxTxId = findCol(headers, ["微信订单号", "微信支付业务单号"]);
  const idxOrderNo = findCol(headers, ["商户订单号", "商户单号"]);
  const idxStatus = findCol(headers, ["交易状态", "业务名称", "收支类型"]);
  const idxGross = findCol(headers, ["应结订单金额", "总金额", "订单金额", "收支金额"]);
  const idxRefund = findCol(headers, ["退款金额"]);
  const idxFee = findCol(headers, ["手续费"]);
  const idxDirection = findCol(headers, ["收支类型"]);
  const idxProduct = findCol(headers, ["商品名称", "业务描述", "备注"]);

  const entries = [];
  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^总交易单数|^资金流水总笔数|^合计/.test(stripBacktick(line))) {
      break;
    }
    const cols = parseCsvLine(line);
    if (cols.length < 3) continue;
    const txId = idxTxId >= 0 ? cols[idxTxId] : "";
    const orderNo = idxOrderNo >= 0 ? cols[idxOrderNo] : "";
    const date = idxDate >= 0 ? parseDateYmd(cols[idxDate]) : "";
    if (!txId && !orderNo) continue;

    const statusText = idxStatus >= 0 ? cols[idxStatus] : "";
    const dirText = idxDirection >= 0 ? cols[idxDirection] : "";
    const rawGross = idxGross >= 0 ? toNum(cols[idxGross]) : 0;
    const rawRefund = idxRefund >= 0 ? Math.abs(toNum(cols[idxRefund])) : 0;
    const rawFee = idxFee >= 0 ? toNum(cols[idxFee]) : 0;
    const isRefund = /REFUND|退款/i.test(statusText) || (isFundBill && dirText === "支出" && /退款/.test(statusText)) || rawRefund > 0;

    // 资金账单常见有「手续费」独立支出行，与主业务单号关联
    const isPureFeeRow = isFundBill && /手续费/.test(statusText);

    entries.push({
      rowNo: i + 1,
      billType,
      date,
      transactionId: txId,
      orderNo,
      statusText,
      isRefund,
      isPureFeeRow,
      grossYuan: isRefund ? 0 : Math.abs(rawGross),
      refundYuan: isRefund ? (rawRefund > 0 ? rawRefund : Math.abs(rawGross)) : 0,
      feeYuan: isRefund ? -Math.abs(rawFee) : Math.abs(rawFee),
      product: idxProduct >= 0 ? cols[idxProduct] : ""
    });
  }

  return {
    billType,
    billTypeLabel: billType === "fund" ? "微信资金账单" : "微信交易账单",
    totalParsed: entries.length,
    entries
  };
}

function round2(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return Object.is(v, -0) ? 0 : v;
}

/**
 * 将解析后的微信账单与系统出纳日记账逐笔比对
 * - 优先按 transactionId 匹配，其次按 orderNo 匹配（区分收入行与退款行）
 * - 自动生成可一键批量写回 finance_overrides 的 patches
 */
export function reconcileWechatBill(parsedBill, cashbookRows = []) {
  const sysRows = Array.isArray(cashbookRows) ? cashbookRows : [];
  const entries = (parsedBill && parsedBill.entries) || [];

  // 合并资金账单里拆开的主流水与手续费行
  const mergedEntries = [];
  const fundFeeByTx = new Map();
  entries.forEach((e) => {
    if (e.isPureFeeRow && e.transactionId) {
      fundFeeByTx.set(e.transactionId, round2((fundFeeByTx.get(e.transactionId) || 0) + Math.abs(e.grossYuan || e.feeYuan)));
      return;
    }
    mergedEntries.push(Object.assign({}, e));
  });
  mergedEntries.forEach((e) => {
    if (e.billType === "fund" && e.transactionId && fundFeeByTx.has(e.transactionId) && !e.feeYuan) {
      e.feeYuan = e.isRefund ? -fundFeeByTx.get(e.transactionId) : fundFeeByTx.get(e.transactionId);
    }
  });

  const sysByTx = new Map();
  const sysByOrder = new Map();
  sysRows.forEach((row) => {
    const kindKey = row.sourceType === "refund" ? "refund" : "income";
    if (row.transactionId) {
      const k = `${kindKey}:${row.transactionId}`;
      if (!sysByTx.has(k)) sysByTx.set(k, row);
    }
    if (row.orderNo) {
      const k = `${kindKey}:${row.orderNo}`;
      if (!sysByOrder.has(k)) sysByOrder.set(k, row);
    }
  });

  const matchedSysKeys = new Set();
  const matchedExact = [];
  const matchedDiff = [];
  const wechatOnly = [];
  const patches = [];

  mergedEntries.forEach((bill) => {
    const kindKey = bill.isRefund ? "refund" : "income";
    let sys = (bill.transactionId && sysByTx.get(`${kindKey}:${bill.transactionId}`))
      || (bill.orderNo && sysByOrder.get(`${kindKey}:${bill.orderNo}`))
      || null;

    if (!sys) {
      wechatOnly.push(bill);
      return;
    }

    matchedSysKeys.add(sys.overrideKey);

    const billFee = round2(bill.feeYuan);
    const sysFee = round2(sys.feeYuan);
    const billNet = bill.isRefund
      ? round2(Math.max(0, bill.refundYuan + billFee))
      : round2(Math.max(0, bill.grossYuan - billFee));
    const sysNet = bill.isRefund ? round2(sys.expenseYuan) : round2(sys.incomeYuan);

    // 资金账单的记账时间即真实到账日期；交易账单仅提供支付日期，不强行覆盖到账日
    const nextSettlementDate = bill.billType === "fund" && bill.date ? bill.date : (sys.settlementDate || "");
    const dateChanged = bill.billType === "fund" && bill.date && bill.date !== sys.settlementDate;
    const feeDiff = round2(billFee - sysFee);
    const netDiff = round2(billNet - sysNet);
    const grossDiff = bill.isRefund
      ? round2(bill.refundYuan - (Number(sys.refundGrossYuan) || 0))
      : round2(bill.grossYuan - (Number(sys.grossYuan) || 0));

    const hasDiff = dateChanged || Math.abs(feeDiff) >= 0.01 || Math.abs(netDiff) >= 0.01 || Math.abs(grossDiff) >= 0.01;
    const record = {
      overrideKey: sys.overrideKey,
      sourceType: sys.sourceType,
      orderNo: sys.orderNo || bill.orderNo,
      transactionId: sys.transactionId || bill.transactionId,
      customerName: sys.customerName || "",
      summary: sys.summary || "",
      sysDate: sys.settlementDate || sys.date,
      billDate: bill.date,
      sysGross: bill.isRefund ? Number(sys.refundGrossYuan || 0) : Number(sys.grossYuan || 0),
      billGross: bill.isRefund ? bill.refundYuan : bill.grossYuan,
      sysFee,
      billFee,
      feeDiff,
      sysNet,
      billNet,
      netDiff,
      grossDiff,
      dateChanged
    };

    if (!hasDiff) {
      matchedExact.push(record);
    } else {
      matchedDiff.push(record);
      const patch = { key: sys.overrideKey, feeYuan: billFee };
      if (bill.isRefund) {
        patch.expenseYuan = billNet;
      } else {
        patch.incomeYuan = billNet;
      }
      if (dateChanged && nextSettlementDate) {
        patch.settlementDate = nextSettlementDate;
        if (sys.sourceType === "recharge") {
          patch.settlementMonth = nextSettlementDate.slice(0, 7);
        }
      }
      patches.push(patch);
    }
  });

  const systemOnly = sysRows.filter((row) => !matchedSysKeys.has(row.overrideKey));

  return {
    billType: parsedBill.billType,
    billTypeLabel: parsedBill.billTypeLabel,
    totalBillRows: mergedEntries.length,
    totalSystemRows: sysRows.length,
    matchedExact,
    matchedDiff,
    systemOnly,
    wechatOnly,
    patches
  };
}
