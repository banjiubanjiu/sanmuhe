/**
 * wechatBillSync.js —— 微信支付 APIv3 普通商户账单自动拉取与实际到账日回填
 *
 * 数据来源（微信支付 APIv3 官方普通商户接口）：
 *   1) GET /v3/bill/fundflowbill?bill_date=YYYY-MM-DD&account_type=BASIC
 *      - 获取商户基本户「真实资金入账/解冻/退款/手续费/提现」流水，精确拿到实际到账日期（记账时间）
 *   2) GET /v3/bill/tradebill?bill_date=YYYY-MM-DD&bill_type=ALL
 *      - 获取交易/退款明细，用于精确手续费核对与「微信退款单号 → 微信订单号」映射
 *
 * 写回策略（安全、幂等、增量）：
 *   - 仅增量合并写回 finance_overrides 的 settlementDate / settlementMonth / feeYuan / incomeYuan / expenseYuan
 *   - 绝不覆盖已有茶叶成本、礼盒成本、发票状态、备注等财务字段
 *   - 若管理员在后台手工改过 settlementDate（updatedBy 非自动同步来源），默认保留手工值不被覆盖
 */
const crypto = require("crypto");
const https = require("https");
const zlib = require("zlib");

const BJT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SYNC_OPERATOR = "wechat_bill_sync";
const SYNC_STATE_COLLECTION = "wechat_bill_sync_state";

function round2(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return Object.is(v, -0) ? 0 : v;
}

function cleanText(val, maxLen = 200) {
  return String(val ?? "").trim().slice(0, maxLen);
}

function stripBacktick(val) {
  return String(val ?? "").trim().replace(/^`+/, "").replace(/^"+|"+$/g, "").trim();
}

function toNum(val) {
  const cleaned = stripBacktick(val).replace(/[¥￥,%\s]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? round2(n) : 0;
}

function formatBjtYmd(dateOrMs) {
  const ms = typeof dateOrMs === "number" ? dateOrMs : (dateOrMs instanceof Date ? dateOrMs.getTime() : Date.now());
  const d = new Date(ms + BJT_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function bjtNowParts(nowMs = Date.now()) {
  const d = new Date(nowMs + BJT_OFFSET_MS);
  return {
    ymd: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes()
  };
}

function normalizeDateYmd(val) {
  const s = stripBacktick(val);
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  if (y < 2020 || y > 2100 || mo < 1 || mo > 12 || da < 1 || da > 31) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`;
}

function enumerateDateRange(startDate, endDate, maxDays = 31) {
  const s = normalizeDateYmd(startDate);
  const e = normalizeDateYmd(endDate || startDate);
  if (!s || !e) return [];
  const startMs = Date.parse(`${s}T00:00:00Z`);
  const endMs = Date.parse(`${e}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return [];
  const from = Math.min(startMs, endMs);
  const to = Math.max(startMs, endMs);
  const list = [];
  for (let cur = from; cur <= to && list.length < maxDays; cur += DAY_MS) {
    const d = new Date(cur);
    list.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`);
  }
  return list;
}

function normalizePem(raw) {
  if (!raw) return "";
  let text = String(raw).trim();
  if (!text.includes("-----BEGIN") && /^[A-Za-z0-9+/=\s]+$/.test(text) && text.length > 80) {
    try {
      const decoded = Buffer.from(text.replace(/\s+/g, ""), "base64").toString("utf8");
      if (decoded.includes("-----BEGIN")) text = decoded;
    } catch (err) {
      // keep original
    }
  }
  text = text.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (text.includes("-----BEGIN") && !text.includes("\n")) {
    text = text
      .replace(/-----BEGIN ([A-Z0-9 ]+)-----/g, "-----BEGIN $1-----\n")
      .replace(/-----END ([A-Z0-9 ]+)-----/g, "\n-----END $1-----")
      .replace(/-----END ([A-Z0-9 ]+)-----\s*$/g, "-----END $1-----\n");
    const match = text.match(/-----BEGIN [A-Z0-9 ]+-----\n([\s\S]*?)\n-----END [A-Z0-9 ]+-----/);
    if (match) {
      const body = match[1].replace(/\s+/g, "");
      text = text.replace(match[1], body.match(/.{1,64}/g).join("\n"));
    }
  }
  if (text.includes("-----BEGIN") && text.includes("\n")) {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const begin = lines[0];
    const end = lines[lines.length - 1];
    if (begin.startsWith("-----BEGIN") && end.startsWith("-----END")) {
      const body = lines.slice(1, -1).join("").replace(/\s+/g, "");
      text = [begin, ...(body.match(/.{1,64}/g) || []), end].join("\n");
    }
  }
  return text.trim();
}

function getWechatPayBillConfig() {
  const mchid = cleanText(process.env.WECHAT_PAY_MCH_ID, 64);
  const serialNo = cleanText(process.env.WECHAT_PAY_CERT_SERIAL_NO, 128);
  const privateKey = normalizePem(process.env.WECHAT_PAY_PRIVATE_KEY);
  const missing = [];
  if (!mchid) missing.push("WECHAT_PAY_MCH_ID");
  if (!serialNo) missing.push("WECHAT_PAY_CERT_SERIAL_NO");
  if (!privateKey) missing.push("WECHAT_PAY_PRIVATE_KEY");
  if (missing.length) {
    const err = new Error(`微信支付 APIv3 账单配置缺失：${missing.join(", ")}`);
    err.code = "BILL_CONFIG_MISSING";
    throw err;
  }
  return { mchid, serialNo, privateKey };
}

function buildWechatAuth(config, method, pathWithQuery, body = "") {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(16).toString("hex").slice(0, 32);
  const message = `${method}\n${pathWithQuery}\n${timestamp}\n${nonce}\n${body}\n`;
  const signature = crypto.createSign("RSA-SHA256").update(message).sign(config.privateKey, "base64");
  return `WECHATPAY2-SHA256-RSA2048 mchid="${config.mchid}",nonce_str="${nonce}",timestamp="${timestamp}",serial_no="${config.serialNo}",signature="${signature}"`;
}

function httpsGetBuffer(urlString, headers = {}, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode || 0,
            headers: res.headers || {},
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`请求超时: ${url.pathname}`)));
    req.on("error", reject);
    req.end();
  });
}

async function fetchWechatBillCsv(config, endpointPath, queryParams = {}) {
  const qs = new URLSearchParams(queryParams).toString();
  const pathWithQuery = `${endpointPath}?${qs}`;
  const auth = buildWechatAuth(config, "GET", pathWithQuery, "");
  const metaRes = await httpsGetBuffer(`https://api.mch.weixin.qq.com${pathWithQuery}`, {
    Accept: "application/json",
    "User-Agent": "sanmuhe-finance-sync/1.0",
    Authorization: auth
  });
  const metaText = metaRes.buffer.toString("utf8");
  let metaJson = {};
  try {
    metaJson = JSON.parse(metaText || "{}");
  } catch (err) {
    metaJson = { raw: metaText.slice(0, 200) };
  }

  if (metaRes.statusCode === 400 && (metaJson.code === "NO_STATEMENT_EXIST" || metaJson.code === "BILL_NOT_EXIST")) {
    return { exists: false, creating: false, code: metaJson.code, message: metaJson.message || "当日无账单" };
  }
  if (metaRes.statusCode === 400 && metaJson.code === "STATEMENT_CREATING") {
    return { exists: false, creating: true, code: metaJson.code, message: metaJson.message || "账单生成中，稍后自动重试" };
  }
  if (metaRes.statusCode < 200 || metaRes.statusCode >= 300 || !metaJson.download_url) {
    const err = new Error(
      `微信账单申请失败(${metaRes.statusCode}/${metaJson.code || "ERR"}): ${metaJson.message || metaText.slice(0, 160)}`
    );
    err.code = metaJson.code || "WECHAT_BILL_ERROR";
    err.statusCode = metaRes.statusCode;
    throw err;
  }

  const dlUrl = new URL(metaJson.download_url);
  const dlAuth = buildWechatAuth(config, "GET", `${dlUrl.pathname}${dlUrl.search}`, "");
  const dlRes = await httpsGetBuffer(metaJson.download_url, {
    Accept: "*/*",
    "User-Agent": "sanmuhe-finance-sync/1.0",
    Authorization: dlAuth
  });
  if (dlRes.statusCode < 200 || dlRes.statusCode >= 300) {
    const err = new Error(`微信账单下载失败(${dlRes.statusCode}): ${dlRes.buffer.toString("utf8").slice(0, 160)}`);
    err.code = "WECHAT_BILL_DOWNLOAD_ERROR";
    throw err;
  }

  let dataBuf = dlRes.buffer;
  if (dataBuf.length >= 2 && dataBuf[0] === 0x1f && dataBuf[1] === 0x8b) {
    dataBuf = zlib.gunzipSync(dataBuf);
  }
  const csvText = dataBuf.toString("utf8");
  if (metaJson.hash_type === "SHA1" && metaJson.hash_value) {
    const actualSha1 = crypto.createHash("sha1").update(dataBuf).digest("hex");
    if (actualSha1.toLowerCase() !== String(metaJson.hash_value).toLowerCase()) {
      // 某些响应对原始压缩流做 SHA1；二次校验原始 buffer
      const rawSha1 = crypto.createHash("sha1").update(dlRes.buffer).digest("hex");
      if (rawSha1.toLowerCase() !== String(metaJson.hash_value).toLowerCase()) {
        throw new Error("微信账单 SHA1 校验失败");
      }
    }
  }
  return {
    exists: true,
    csvText,
    hashValue: metaJson.hash_value || ""
  };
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

function findCol(headers, candidates) {
  for (const name of candidates) {
    const idx = headers.findIndex((h) => h.includes(name));
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * 解析微信支付 APIv3 资金账单 CSV（fundflowbill）
 */
function parseFundFlowBillCsv(csvText) {
  const raw = String(csvText || "").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { headers: [], rows: [], withdrawals: [] };

  let headerIdx = -1;
  let headers = [];
  for (let i = 0; i < Math.min(lines.length, 6); i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.some((c) => c.includes("记账时间") || c.includes("资金流水单号"))) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }
  if (headerIdx < 0) return { headers: [], rows: [], withdrawals: [] };

  const idxTime = findCol(headers, ["记账时间"]);
  const idxBizNo = findCol(headers, ["微信支付业务单号"]);
  const idxFlowNo = findCol(headers, ["资金流水单号"]);
  const idxBizName = findCol(headers, ["业务名称"]);
  const idxBizType = findCol(headers, ["业务类型"]);
  const idxDir = findCol(headers, ["收支类型"]);
  const idxAmount = findCol(headers, ["收支金额"]);
  const idxBalance = findCol(headers, ["账户结余"]);
  const idxRemark = findCol(headers, ["备注"]);
  const idxVoucher = findCol(headers, ["业务凭证号"]);

  const rows = [];
  const withdrawals = [];

  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^资金流水总笔数|^总|^合计/.test(stripBacktick(line))) break;
    const cols = parseCsvLine(line);
    if (cols.length < 6) continue;
    const bookingTime = idxTime >= 0 ? cols[idxTime] : "";
    const bookingDate = normalizeDateYmd(bookingTime);
    const bizNo = idxBizNo >= 0 ? cols[idxBizNo] : "";
    const flowNo = idxFlowNo >= 0 ? cols[idxFlowNo] : "";
    const bizName = idxBizName >= 0 ? cols[idxBizName] : "";
    const bizType = idxBizType >= 0 ? cols[idxBizType] : "";
    const direction = idxDir >= 0 ? cols[idxDir] : "";
    const amountYuan = idxAmount >= 0 ? Math.abs(toNum(cols[idxAmount])) : 0;
    const balanceYuan = idxBalance >= 0 ? toNum(cols[idxBalance]) : 0;
    const remark = idxRemark >= 0 ? cols[idxRemark] : "";
    const voucherNo = idxVoucher >= 0 ? cols[idxVoucher] : "";

    const isWithdrawal = /提现/.test(bizName) || /提现/.test(bizType);
    if (isWithdrawal) {
      withdrawals.push({
        bookingDate,
        bookingTime,
        bizNo,
        flowNo,
        bizName,
        bizType,
        direction,
        amountYuan,
        balanceYuan,
        voucherNo,
        remark
      });
      continue;
    }

    const combinedText = `${bizNo} ${voucherNo} ${remark}`;
    const txMatch = combinedText.match(/\b4\d{21,31}\b/);
    const orderMatch = combinedText.match(/\bSMH[A-Z0-9]{8,30}\b/);

    rows.push({
      bookingDate,
      bookingTime,
      bizNo,
      flowNo,
      transactionId: txMatch ? txMatch[0] : (/^4\d{18,}$/.test(bizNo) ? bizNo : ""),
      refundId: /^5\d{18,}$/.test(bizNo) ? bizNo : "",
      orderNo: orderMatch ? orderMatch[0] : "",
      bizName,
      bizType,
      direction,
      amountYuan,
      balanceYuan,
      voucherNo,
      remark
    });
  }

  return { headers, rows, withdrawals };
}

/**
 * 解析微信支付 APIv3 交易账单 CSV（tradebill）
 */
function parseTradeBillCsv(csvText) {
  const raw = String(csvText || "").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { headers: [], rows: [] };

  let headerIdx = -1;
  let headers = [];
  for (let i = 0; i < Math.min(lines.length, 6); i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.some((c) => c.includes("微信订单号") || c.includes("交易时间"))) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }
  if (headerIdx < 0) return { headers: [], rows: [] };

  const idxTime = findCol(headers, ["交易时间"]);
  const idxTxId = findCol(headers, ["微信订单号"]);
  const idxOrderNo = findCol(headers, ["商户订单号"]);
  const idxStatus = findCol(headers, ["交易状态"]);
  const idxGross = findCol(headers, ["应结订单金额", "总金额"]);
  const idxWxRefundId = findCol(headers, ["微信退款单号"]);
  const idxMchRefundNo = findCol(headers, ["商户退款单号"]);
  const idxRefundAmt = findCol(headers, ["退款金额"]);
  const idxFee = findCol(headers, ["手续费"]);

  const rows = [];
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^总交易单数|^合计/.test(stripBacktick(line))) break;
    const cols = parseCsvLine(line);
    if (cols.length < 6) continue;
    const tradeTime = idxTime >= 0 ? cols[idxTime] : "";
    const tradeDate = normalizeDateYmd(tradeTime);
    const transactionId = idxTxId >= 0 ? cols[idxTxId] : "";
    const orderNo = idxOrderNo >= 0 ? cols[idxOrderNo] : "";
    const status = idxStatus >= 0 ? cols[idxStatus] : "";
    const grossYuan = idxGross >= 0 ? Math.abs(toNum(cols[idxGross])) : 0;
    const wxRefundId = idxWxRefundId >= 0 ? cols[idxWxRefundId] : "";
    const mchRefundNo = idxMchRefundNo >= 0 ? cols[idxMchRefundNo] : "";
    const refundYuan = idxRefundAmt >= 0 ? Math.abs(toNum(cols[idxRefundAmt])) : 0;
    const rawFee = idxFee >= 0 ? toNum(cols[idxFee]) : 0;
    const isRefund = /REFUND|退款/i.test(status) || refundYuan > 0;
    if (!transactionId && !orderNo) continue;

    rows.push({
      tradeDate,
      tradeTime,
      transactionId,
      orderNo,
      status,
      isRefund,
      grossYuan: isRefund ? 0 : grossYuan,
      wxRefundId: wxRefundId === "0" ? "" : wxRefundId,
      mchRefundNo: mchRefundNo === "0" ? "" : mchRefundNo,
      refundYuan: isRefund ? refundYuan : 0,
      feeYuan: isRefund ? -Math.abs(rawFee) : Math.abs(rawFee)
    });
  }
  return { headers, rows };
}

/**
 * 汇总多日资金账单与交易账单，构建每笔交易/退款的实际到账补丁列表
 */
function buildSettlementPatchesFromBills({
  fundRows = [],
  tradeRows = [],
  systemRecords = [],
  existingOverrides = [],
  forceOverwriteManual = false
}) {
  // 1. 交易账单索引：退款单号 → 微信订单号 & 精确手续费
  const refundIdToTx = new Map();
  const tradeFeeByIncomeKey = new Map();
  const tradeFeeByRefundKey = new Map();

  for (const t of tradeRows) {
    if (t.isRefund) {
      if (t.wxRefundId && t.transactionId) refundIdToTx.set(t.wxRefundId, t.transactionId);
      if (t.mchRefundNo && t.transactionId) refundIdToTx.set(t.mchRefundNo, t.transactionId);
      if (t.transactionId) tradeFeeByRefundKey.set(t.transactionId, round2((tradeFeeByRefundKey.get(t.transactionId) || 0) + t.feeYuan));
      if (t.orderNo) tradeFeeByRefundKey.set(t.orderNo, round2((tradeFeeByRefundKey.get(t.orderNo) || 0) + t.feeYuan));
    } else {
      if (t.transactionId) tradeFeeByIncomeKey.set(t.transactionId, round2((tradeFeeByIncomeKey.get(t.transactionId) || 0) + t.feeYuan));
      if (t.orderNo) tradeFeeByIncomeKey.set(t.orderNo, round2((tradeFeeByIncomeKey.get(t.orderNo) || 0) + t.feeYuan));
    }
  }

  // 2. 聚合资金账单（将同单的主流水与独立手续费行合并）
  const incomeAgg = new Map();
  const refundAgg = new Map();
  const unmatchedFundRows = [];

  for (const r of fundRows) {
    const label = `${r.bizName} ${r.bizType}`;
    const isFeeRow = /手续费/.test(label);
    const isRefundRow = /退款/.test(label) || Boolean(r.refundId);
    const resolvedTxId = r.transactionId
      || (r.refundId && refundIdToTx.get(r.refundId))
      || (r.bizNo && refundIdToTx.get(r.bizNo))
      || (r.voucherNo && refundIdToTx.get(r.voucherNo))
      || "";
    const resolvedOrderNo = r.orderNo || "";
    const aggKey = resolvedTxId || resolvedOrderNo || r.bizNo;
    if (!aggKey) continue;

    if (isRefundRow) {
      const cur = refundAgg.get(aggKey) || {
        transactionId: resolvedTxId,
        orderNo: resolvedOrderNo,
        refundId: r.refundId || "",
        bookingDate: "",
        grossYuan: 0,
        feeYuan: 0,
        hasMainRow: false,
        hasFeeRow: false
      };
      if (resolvedTxId && !cur.transactionId) cur.transactionId = resolvedTxId;
      if (resolvedOrderNo && !cur.orderNo) cur.orderNo = resolvedOrderNo;
      if (isFeeRow) {
        // 退还手续费为收入，记负手续费
        const signedFee = r.direction === "收入" ? -r.amountYuan : r.amountYuan;
        cur.feeYuan = round2(cur.feeYuan + signedFee);
        cur.hasFeeRow = true;
      } else if (r.direction === "支出") {
        cur.grossYuan = round2(cur.grossYuan + r.amountYuan);
        if (r.bookingDate && (!cur.bookingDate || r.bookingDate > cur.bookingDate)) {
          cur.bookingDate = r.bookingDate;
        }
        cur.hasMainRow = true;
      }
      refundAgg.set(aggKey, cur);
    } else {
      const cur = incomeAgg.get(aggKey) || {
        transactionId: resolvedTxId,
        orderNo: resolvedOrderNo,
        bookingDate: "",
        grossYuan: 0,
        feeYuan: 0,
        hasMainRow: false,
        hasFeeRow: false
      };
      if (resolvedTxId && !cur.transactionId) cur.transactionId = resolvedTxId;
      if (resolvedOrderNo && !cur.orderNo) cur.orderNo = resolvedOrderNo;
      if (isFeeRow) {
        const signedFee = r.direction === "支出" ? r.amountYuan : -r.amountYuan;
        cur.feeYuan = round2(cur.feeYuan + signedFee);
        cur.hasFeeRow = true;
      } else if (r.direction === "收入") {
        cur.grossYuan = round2(cur.grossYuan + r.amountYuan);
        if (r.bookingDate && (!cur.bookingDate || r.bookingDate > cur.bookingDate)) {
          cur.bookingDate = r.bookingDate;
        }
        cur.hasMainRow = true;
      }
      incomeAgg.set(aggKey, cur);
    }
  }

  // 3. 系统业务单索引
  const sysIncomeByTx = new Map();
  const sysIncomeByOrder = new Map();
  const sysRefundByTx = new Map();
  const sysRefundByOrder = new Map();

  for (const rec of systemRecords) {
    if (!rec || !rec.overrideKey) continue;
    if (rec.kind === "refund") {
      if (rec.transactionId) sysRefundByTx.set(rec.transactionId, rec);
      if (rec.orderNo) sysRefundByOrder.set(rec.orderNo, rec);
    } else {
      if (rec.transactionId) sysIncomeByTx.set(rec.transactionId, rec);
      if (rec.orderNo) sysIncomeByOrder.set(rec.orderNo, rec);
    }
  }

  const overrideMap = new Map();
  for (const ov of existingOverrides) {
    if (ov && ov.key) overrideMap.set(String(ov.key), ov);
  }

  const patches = [];
  const skippedManual = [];
  const matched = [];

  const isManualSettlementLocked = (ov) => {
    if (!ov || !ov.settlementDate) return false;
    const by = cleanText(ov.updatedBy, 60);
    return Boolean(by && by !== SYNC_OPERATOR && by !== "cost-backfill");
  };

  for (const agg of incomeAgg.values()) {
    if (!agg.hasMainRow || !agg.bookingDate) continue;
    const rec = (agg.transactionId && sysIncomeByTx.get(agg.transactionId))
      || (agg.orderNo && sysIncomeByOrder.get(agg.orderNo))
      || null;
    if (!rec) {
      unmatchedFundRows.push({ kind: "income", ...agg });
      continue;
    }

    const existing = overrideMap.get(rec.overrideKey) || null;
    if (!forceOverwriteManual && isManualSettlementLocked(existing)) {
      skippedManual.push({ key: rec.overrideKey, existingDate: existing.settlementDate, billDate: agg.bookingDate });
      continue;
    }

    const fallbackTradeFee = (agg.transactionId && tradeFeeByIncomeKey.get(agg.transactionId))
      ?? (agg.orderNo && tradeFeeByIncomeKey.get(agg.orderNo))
      ?? null;
    const feeYuan = agg.hasFeeRow
      ? round2(agg.feeYuan)
      : (fallbackTradeFee !== null ? round2(fallbackTradeFee) : null);
    const grossYuan = agg.grossYuan > 0 ? agg.grossYuan : round2(rec.grossYuan || 0);
    const incomeYuan = feeYuan !== null ? round2(Math.max(0, grossYuan - feeYuan)) : null;

    const patch = {
      key: rec.overrideKey,
      settlementDate: agg.bookingDate,
      settlementMonth: agg.bookingDate.slice(0, 7),
      billSyncSource: "wechat_apiv3"
    };
    if (feeYuan !== null) patch.feeYuan = feeYuan;
    if (incomeYuan !== null) patch.incomeYuan = incomeYuan;

    const unchanged = existing
      && existing.settlementDate === patch.settlementDate
      && existing.settlementMonth === patch.settlementMonth
      && (patch.feeYuan === undefined || round2(existing.feeYuan) === patch.feeYuan)
      && (patch.incomeYuan === undefined || round2(existing.incomeYuan) === patch.incomeYuan);

    matched.push({
      key: rec.overrideKey,
      orderNo: rec.orderNo,
      transactionId: rec.transactionId,
      settlementDate: patch.settlementDate,
      feeYuan: patch.feeYuan,
      incomeYuan: patch.incomeYuan,
      unchanged: Boolean(unchanged)
    });
    if (!unchanged) patches.push(patch);
  }

  for (const agg of refundAgg.values()) {
    if (!agg.hasMainRow || !agg.bookingDate) continue;
    const rec = (agg.transactionId && sysRefundByTx.get(agg.transactionId))
      || (agg.orderNo && sysRefundByOrder.get(agg.orderNo))
      || null;
    if (!rec) {
      unmatchedFundRows.push({ kind: "refund", ...agg });
      continue;
    }

    const existing = overrideMap.get(rec.overrideKey) || null;
    if (!forceOverwriteManual && isManualSettlementLocked(existing)) {
      skippedManual.push({ key: rec.overrideKey, existingDate: existing.settlementDate, billDate: agg.bookingDate });
      continue;
    }

    const fallbackTradeFee = (agg.transactionId && tradeFeeByRefundKey.get(agg.transactionId))
      ?? (agg.orderNo && tradeFeeByRefundKey.get(agg.orderNo))
      ?? null;
    const feeYuan = agg.hasFeeRow
      ? round2(agg.feeYuan)
      : (fallbackTradeFee !== null ? round2(fallbackTradeFee) : null);
    // 微信基本户资金账单中，退款常见为单行净额（已扣退还手续费，无独立手续费行），此时不可重复再扣一次手续费
    const refundAmount = agg.grossYuan > 0 ? agg.grossYuan : round2(rec.grossYuan || 0);
    const expenseYuan = agg.hasFeeRow
      ? (feeYuan !== null ? round2(Math.max(0, refundAmount - Math.abs(feeYuan))) : round2(refundAmount))
      : round2(refundAmount);

    const patch = {
      key: rec.overrideKey,
      settlementDate: agg.bookingDate,
      settlementMonth: agg.bookingDate.slice(0, 7),
      billSyncSource: "wechat_apiv3"
    };
    if (feeYuan !== null) patch.feeYuan = feeYuan;
    if (expenseYuan !== null) patch.expenseYuan = expenseYuan;

    const unchanged = existing
      && existing.settlementDate === patch.settlementDate
      && existing.settlementMonth === patch.settlementMonth
      && (patch.feeYuan === undefined || round2(existing.feeYuan) === patch.feeYuan)
      && (patch.expenseYuan === undefined || round2(existing.expenseYuan) === patch.expenseYuan);

    matched.push({
      key: rec.overrideKey,
      orderNo: rec.orderNo,
      transactionId: rec.transactionId,
      settlementDate: patch.settlementDate,
      feeYuan: patch.feeYuan,
      expenseYuan: patch.expenseYuan,
      unchanged: Boolean(unchanged)
    });
    if (!unchanged) patches.push(patch);
  }

  return { patches, matched, skippedManual, unmatchedFundRows };
}

async function readCollectionAll(db, name, limit = 5000) {
  const rows = [];
  let skip = 0;
  const pageSize = 100;
  while (rows.length < limit) {
    let res;
    try {
      res = await db.collection(name).skip(skip).limit(pageSize).get();
    } catch (err) {
      break;
    }
    const batch = (res && Array.isArray(res.data)) ? res.data : [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
    skip += batch.length;
  }
  return rows;
}

async function ensureCollection(db, name) {
  try {
    await db.createCollection(name);
  } catch (err) {
    // already exists
  }
}

function collectSystemRecords({ recharges = [], orders = [], reservations = [], signups = [] }) {
  const records = [];
  for (const r of recharges) {
    if (!r || !r.transactionId) continue;
    const grossYuan = round2((Number(r.principalFen || r.amountFen || 0)) / 100);
    records.push({
      kind: "income",
      overrideKey: `recharge:${r._id || r.orderNo}`,
      transactionId: cleanText(r.transactionId, 80),
      orderNo: cleanText(r.orderNo || r.rechargeNo, 80),
      grossYuan
    });
    if (r.payStatus === "refunded" || r.payStatus === "partial_refunded" || Number(r.refundAmount || 0) > 0) {
      records.push({
        kind: "refund",
        overrideKey: `refund_recharge:${r._id || r.orderNo}`,
        transactionId: cleanText(r.transactionId, 80),
        orderNo: cleanText(r.orderNo || r.rechargeNo, 80),
        grossYuan: round2(Number(r.refundAmount || grossYuan))
      });
    }
  }
  for (const o of orders) {
    if (!o || !o.transactionId) continue;
    const grossYuan = round2(Number(o.total || 0));
    records.push({
      kind: "income",
      overrideKey: `order:${o._id}`,
      transactionId: cleanText(o.transactionId, 80),
      orderNo: cleanText(o.orderNo, 80),
      grossYuan
    });
    if (o.payStatus === "refunded" || o.payStatus === "partial_refunded" || Number(o.refundAmount || 0) > 0) {
      records.push({
        kind: "refund",
        overrideKey: `refund_order:${o._id}`,
        transactionId: cleanText(o.transactionId, 80),
        orderNo: cleanText(o.orderNo, 80),
        grossYuan: round2(Number(o.refundAmount || grossYuan))
      });
    }
  }
  for (const res of reservations) {
    if (!res || !res.transactionId) continue;
    const grossYuan = round2(Number(res.total || res.price || 0));
    records.push({
      kind: "income",
      overrideKey: `reservation:${res._id}`,
      transactionId: cleanText(res.transactionId, 80),
      orderNo: cleanText(res.reservationNo, 80),
      grossYuan
    });
    if (res.payStatus === "refunded" || res.payStatus === "partial_refunded" || Number(res.refundAmount || 0) > 0) {
      records.push({
        kind: "refund",
        overrideKey: `refund_reservation:${res._id}`,
        transactionId: cleanText(res.transactionId, 80),
        orderNo: cleanText(res.reservationNo, 80),
        grossYuan: round2(Number(res.refundAmount || grossYuan))
      });
    }
  }
  for (const s of signups) {
    if (!s || !s.transactionId) continue;
    const grossYuan = round2(Number(s.total || s.price || 0));
    records.push({
      kind: "income",
      overrideKey: `signup:${s._id}`,
      transactionId: cleanText(s.transactionId, 80),
      orderNo: cleanText(s.signupNo, 80),
      grossYuan
    });
    if (s.payStatus === "refunded" || s.payStatus === "partial_refunded" || Number(s.refundAmount || 0) > 0) {
      records.push({
        kind: "refund",
        overrideKey: `refund_signup:${s._id}`,
        transactionId: cleanText(s.transactionId, 80),
        orderNo: cleanText(s.signupNo, 80),
        grossYuan: round2(Number(s.refundAmount || grossYuan))
      });
    }
  }
  return records;
}

async function upsertFinanceOverride(db, patch, operator = SYNC_OPERATOR) {
  const existingRes = await db.collection("finance_overrides").where({ key: patch.key }).limit(1).get();
  const existing = existingRes && Array.isArray(existingRes.data) && existingRes.data[0];
  const now = db.serverDate();
  const data = Object.assign({}, patch, {
    updatedBy: operator,
    billSyncedAt: now,
    updatedAt: now
  });
  if (existing && existing._id) {
    await db.collection("finance_overrides").doc(existing._id).update({ data });
    return "updated";
  }
  await db.collection("finance_overrides").add({
    data: Object.assign({ createdAt: now }, data)
  });
  return "created";
}

/**
 * 同步指定日期区间的微信资金账单 + 交易账单，并增量写回 finance_overrides
 */
async function syncWechatBills({
  db,
  dates = [],
  startDate = "",
  endDate = "",
  maxDays = 16,
  skipSynced = false,
  includeTradeBill = true,
  forceOverwriteManual = false,
  dryRun = false,
  operator = SYNC_OPERATOR
}) {
  const config = getWechatPayBillConfig();
  await ensureCollection(db, "finance_overrides");
  await ensureCollection(db, SYNC_STATE_COLLECTION);

  // 微信账单只能拉取 <= 昨天且近 90 天内的日期（今天账单要次日上午 9 点后才生成）
  const todayBjt = bjtNowParts().ymd;
  const yesterdayBjt = formatBjtYmd(Date.now() - DAY_MS);
  const oldestAllowed = formatBjtYmd(Date.now() - 90 * DAY_MS);

  let targetDates = Array.isArray(dates) && dates.length
    ? dates.map(normalizeDateYmd).filter(Boolean)
    : enumerateDateRange(startDate || yesterdayBjt, endDate || startDate || yesterdayBjt, maxDays);

  targetDates = Array.from(new Set(targetDates))
    .filter((d) => d < todayBjt && d >= oldestAllowed)
    .sort()
    .slice(0, maxDays);

  if (!targetDates.length) {
    return {
      ok: true,
      syncedDates: [],
      skippedDates: [],
      message: `无可同步日期（仅支持 ${oldestAllowed} 至 ${yesterdayBjt} 区间内的已生成账单）`,
      fundRowCount: 0,
      tradeRowCount: 0,
      matchedCount: 0,
      updatedCount: 0,
      skippedManualCount: 0,
      withdrawals: [],
      errors: []
    };
  }

  // 若开启 skipSynced，跳过已成功同步过的历史日期
  const skippedDates = [];
  let datesToFetch = targetDates;
  if (skipSynced) {
    const stateDocs = await readCollectionAll(db, SYNC_STATE_COLLECTION, 500);
    const syncedSet = new Set(
      stateDocs.filter((d) => d && d.status === "ok" && d.billDate).map((d) => String(d.billDate))
    );
    datesToFetch = [];
    for (const d of targetDates) {
      if (syncedSet.has(d)) skippedDates.push(d);
      else datesToFetch.push(d);
    }
  }

  if (!datesToFetch.length) {
    return {
      ok: true,
      syncedDates: [],
      skippedDates,
      message: "所选日期均已同步，无需重复拉取",
      fundRowCount: 0,
      tradeRowCount: 0,
      matchedCount: 0,
      updatedCount: 0,
      skippedManualCount: 0,
      withdrawals: [],
      errors: []
    };
  }

  const allFundRows = [];
  const allTradeRows = [];
  const allWithdrawals = [];
  const syncedDates = [];
  const emptyDates = [];
  const errors = [];
  const dayStats = [];

  for (const billDate of datesToFetch) {
    try {
      const fundRes = await fetchWechatBillCsv(config, "/v3/bill/fundflowbill", {
        bill_date: billDate,
        account_type: "BASIC"
      });
      if (fundRes.creating) {
        // 账单尚未生成（例如当日上午 9 点前查昨日账单），不写入已同步状态以便稍后自动补拉
        skippedDates.push(billDate);
        continue;
      }
      let dayFundRows = [];
      let dayWithdrawals = [];
      if (fundRes.exists) {
        const parsedFund = parseFundFlowBillCsv(fundRes.csvText);
        dayFundRows = parsedFund.rows;
        dayWithdrawals = parsedFund.withdrawals;
        allFundRows.push(...dayFundRows);
        allWithdrawals.push(...dayWithdrawals);
      }

      let dayTradeRows = [];
      if (includeTradeBill) {
        try {
          const tradeRes = await fetchWechatBillCsv(config, "/v3/bill/tradebill", {
            bill_date: billDate,
            bill_type: "ALL"
          });
          if (tradeRes.exists) {
            const parsedTrade = parseTradeBillCsv(tradeRes.csvText);
            dayTradeRows = parsedTrade.rows;
            allTradeRows.push(...dayTradeRows);
          }
        } catch (tradeErr) {
          // 交易账单仅用于辅助精确手续费和退款映射，失败不阻断资金账单回填
          errors.push(`${billDate} 交易账单跳过: ${cleanText(tradeErr.message, 120)}`);
        }
      }

      if (!fundRes.exists && !dayTradeRows.length) {
        emptyDates.push(billDate);
      }
      syncedDates.push(billDate);
      dayStats.push({
        billDate,
        fundExists: fundRes.exists,
        fundRows: dayFundRows.length,
        tradeRows: dayTradeRows.length,
        withdrawals: dayWithdrawals
      });
    } catch (err) {
      errors.push(`${billDate}: ${cleanText(err.message, 160)}`);
    }
  }

  const [recharges, orders, reservations, signups, existingOverrides] = await Promise.all([
    readCollectionAll(db, "recharge_orders"),
    readCollectionAll(db, "orders"),
    readCollectionAll(db, "reservations"),
    readCollectionAll(db, "event_signups"),
    readCollectionAll(db, "finance_overrides")
  ]);

  const systemRecords = collectSystemRecords({ recharges, orders, reservations, signups });
  const plan = buildSettlementPatchesFromBills({
    fundRows: allFundRows,
    tradeRows: allTradeRows,
    systemRecords,
    existingOverrides,
    forceOverwriteManual
  });

  let updatedCount = 0;
  if (!dryRun) {
    for (const patch of plan.patches) {
      await upsertFinanceOverride(db, patch, operator);
      updatedCount += 1;
    }
    for (const st of dayStats) {
      const docId = `daily_${st.billDate}`;
      try {
        await db.collection(SYNC_STATE_COLLECTION).doc(docId).set({
          data: {
            billDate: st.billDate,
            status: "ok",
            fundExists: st.fundExists,
            fundRowCount: st.fundRows,
            tradeRowCount: st.tradeRows,
            withdrawalCount: st.withdrawals.length,
            withdrawalTotalYuan: round2(st.withdrawals.reduce((s, w) => s + w.amountYuan, 0)),
            withdrawals: st.withdrawals.slice(0, 10),
            syncedAt: db.serverDate()
          }
        });
      } catch (err) {
        // 状态记录失败不影响主流程
      }
    }
  }

  return {
    ok: errors.length === 0 || syncedDates.length > 0,
    dryRun,
    syncedDates,
    emptyDates,
    skippedDates,
    fundRowCount: allFundRows.length,
    tradeRowCount: allTradeRows.length,
    matchedCount: plan.matched.length,
    updatedCount: dryRun ? plan.patches.length : updatedCount,
    skippedManualCount: plan.skippedManual.length,
    unmatchedFundCount: plan.unmatchedFundRows.length,
    withdrawals: allWithdrawals,
    matchedPreview: plan.matched.slice(0, 50),
    patchesPreview: plan.patches.slice(0, 50),
    unmatchedPreview: plan.unmatchedFundRows.slice(0, 20),
    errors
  };
}

/**
 * 定时任务每日自检（供 shippingWatchdog 调用）：
 * 仅在北京时间 10:30 后运行，自动补拉近 3 天内尚未同步的微信账单，每天实际只触发 1 次。
 */
async function runDailyWechatBillSyncIfDue({ db, nowMs = Date.now() }) {
  const bjt = bjtNowParts(nowMs);
  if (bjt.hour < 10 || (bjt.hour === 10 && bjt.minute < 30)) {
    return { skipped: true, reason: "before_1030_bjt" };
  }
  if (!process.env.WECHAT_PAY_MCH_ID || !process.env.WECHAT_PAY_PRIVATE_KEY || !process.env.WECHAT_PAY_CERT_SERIAL_NO) {
    return { skipped: true, reason: "wechat_pay_config_missing" };
  }
  const dates = [
    formatBjtYmd(nowMs - 3 * DAY_MS),
    formatBjtYmd(nowMs - 2 * DAY_MS),
    formatBjtYmd(nowMs - 1 * DAY_MS)
  ];
  return syncWechatBills({
    db,
    dates,
    maxDays: 3,
    skipSynced: true,
    includeTradeBill: true,
    forceOverwriteManual: false,
    dryRun: false,
    operator: SYNC_OPERATOR
  });
}

module.exports = {
  SYNC_OPERATOR,
  SYNC_STATE_COLLECTION,
  normalizeDateYmd,
  enumerateDateRange,
  parseFundFlowBillCsv,
  parseTradeBillCsv,
  buildSettlementPatchesFromBills,
  collectSystemRecords,
  syncWechatBills,
  runDailyWechatBillSyncIfDue
};
