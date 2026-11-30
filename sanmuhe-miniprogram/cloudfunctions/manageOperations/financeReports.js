const BJT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function optionalNum(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round2(value) {
  const n = num(value, 0);
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundFen(yuan) {
  return Math.round(num(yuan, 0) * 100);
}

function toMs(value) {
  if (!value) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 0 : value.getTime();
  if (typeof value === "object" && value.$date) return toMs(value.$date);
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function toBjtParts(value) {
  const ms = toMs(value);
  if (!ms) return null;
  const shifted = new Date(ms + BJT_OFFSET_MS);
  return {
    ms,
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate()
  };
}

function formatBjtDate(value, sep = "-") {
  const p = toBjtParts(value);
  if (!p) return "";
  if (sep === ".") {
    return `${p.year}.${p.month}.${p.day}`;
  }
  return `${p.year}${sep}${String(p.month).padStart(2, "0")}${sep}${String(p.day).padStart(2, "0")}`;
}

function formatBjtMonth(value) {
  const p = toBjtParts(value);
  if (!p) return "";
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

function currentBjtMonth() {
  return formatBjtMonth(Date.now());
}

function normalizeMonthKey(value) {
  const raw = String(value || "").trim().replace(/[./]/g, "-");
  const match = raw.match(/^(\d{4})-(\d{1,2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2020 || year > 2100 || month < 1 || month > 12) return "";
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthRangeList(startMonth, endMonth) {
  const start = normalizeMonthKey(startMonth) || currentBjtMonth();
  const end = normalizeMonthKey(endMonth) || start;
  const [sy, sm] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  let y = sy;
  let m = sm;
  if (y > ey || (y === ey && m > em)) {
    return [start];
  }
  const months = [];
  while ((y < ey || (y === ey && m <= em)) && months.length < 24) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

function normalizeDateKey(value) {
  const raw = String(value || "").trim().replace(/[./]/g, "-");
  const match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > lastDay) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dateBoundsMs(dateKey) {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized) return { startMs: 0, endMs: 0 };
  const [year, month, day] = normalized.split("-").map(Number);
  return {
    startMs: Date.UTC(year, month - 1, day, 0, 0, 0, 0) - BJT_OFFSET_MS,
    endMs: Date.UTC(year, month - 1, day, 23, 59, 59, 999) - BJT_OFFSET_MS
  };
}

function monthBoundsMs(monthKey) {
  const normalized = normalizeMonthKey(monthKey);
  if (!normalized) return { startMs: 0, endMs: 0, startDate: "", endDate: "" };
  const [year, month] = normalized.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startMs = Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - BJT_OFFSET_MS;
  const endMs = Date.UTC(year, month - 1, lastDay, 23, 59, 59, 999) - BJT_OFFSET_MS;
  return {
    startMs,
    endMs,
    startDate: `${year}-${String(month).padStart(2, "0")}-01`,
    endDate: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`
  };
}

function addDaysBjtDate(value, days) {
  const ms = toMs(value);
  if (!ms) return "";
  return formatBjtDate(ms + days * DAY_MS, "-");
}

function estimateSettlement(record = {}, kind = "order") {
  const paidAt = record.paidAt || record.updatedAt || record.createdAt;
  const isShipping = kind === "order" && record.deliveryMethod === "shipping";
  const delayDays = isShipping ? 10 : 2;
  const baseTime = isShipping
    ? (record.wxShippingUploadedAt || record.shippedAt || paidAt)
    : (record.wxShippingUploadedAt || paidAt);
  const estimatedDate = addDaysBjtDate(baseTime, delayDays) || formatBjtDate(paidAt, "-");
  const estimatedMonth = estimatedDate ? estimatedDate.slice(0, 7) : formatBjtMonth(paidAt);
  return {
    estimatedDate,
    estimatedMonth,
    delayDays
  };
}

function cleanText(value, maxLength = 200) {
  return String(value || "").trim().slice(0, maxLength);
}

function buildCatalogCostLookup(teaProducts = [], drinks = [], giftBoxPlans = []) {
  const teaById = new Map();
  (teaProducts || []).forEach((item) => {
    if (item && item.id) teaById.set(String(item.id), item);
    if (item && item._id) teaById.set(String(item._id), item);
  });

  const drinkById = new Map();
  const drinkByName = new Map();
  (drinks || []).forEach((item) => {
    if (item && item.id) drinkById.set(String(item.id), item);
    if (item && item._id) drinkById.set(String(item._id), item);
    if (item && item.name) drinkByName.set(String(item.name).trim(), item);
  });

  const giftBoxById = new Map();
  (giftBoxPlans || []).forEach((plan) => {
    if (plan && plan.id) giftBoxById.set(String(plan.id), plan);
    if (plan && plan._id) giftBoxById.set(String(plan._id), plan);
  });

  return { teaById, drinkById, drinkByName, giftBoxById };
}

function formatOrderItemsSummary(order = {}) {
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) {
    return cleanText(order.title || order.remark || (order.bizType === "onsite" ? "堂饮茶单" : "茶叶商品"), 120);
  }
  return items.map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const name = cleanText(item.name, 40) || "商品";
    const opts = item.options && typeof item.options === "object" ? item.options : {};
    if (item.type === "giftbox") {
      const sel = Array.isArray(opts.giftSelection) ? opts.giftSelection : [];
      const selText = sel.map((s) => {
        const tName = cleanText(s && s.name, 30);
        const brews = Number(s && s.brews) || 0;
        return brews > 1 ? `${tName}${brews}泡` : tName;
      }).filter(Boolean).join("+");
      const base = selText ? `${name}(${selText})` : name;
      return qty > 1 ? `${base}×${qty}` : base;
    }
    if (item.type === "drink") {
      const choice = cleanText(opts.teaChoice, 30);
      const base = choice && choice !== "到店确认" ? `茶饮${choice}` : `茶饮${name}`;
      return qty > 1 ? `${base}×${qty}` : base;
    }
    const unit = cleanText(opts.unit, 20);
    const base = unit && unit !== "默认" ? `${name}${unit}` : name;
    return qty > 1 ? `${base}×${qty}` : base;
  }).join("+");
}

function resolveOrderCosts(order = {}, lookup = {}, override = null) {
  const overrideTea = override ? optionalNum(override.teaCostYuan) : null;
  const overrideBox = override ? optionalNum(override.boxCostYuan) : null;
  if (overrideTea !== null || overrideBox !== null) {
    return {
      teaCostYuan: overrideTea !== null ? round2(overrideTea) : null,
      boxCostYuan: overrideBox !== null ? round2(overrideBox) : null,
      costSource: "override"
    };
  }

  const items = Array.isArray(order.items) ? order.items : [];
  let teaCostSum = 0;
  let boxCostSum = 0;
  let hasTeaCost = false;
  let hasBoxCost = false;
  let usedCatalogFallback = false;
  let usedSnapshot = false;

  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const snapLineTea = optionalNum(item.lineTeaCostYuan);
    const snapUnitTea = optionalNum(item.teaCostYuan);
    const snapLineBox = optionalNum(item.lineBoxCostYuan);
    const snapUnitBox = optionalNum(item.boxCostYuan);

    let itemTea = snapLineTea !== null ? snapLineTea : (snapUnitTea !== null ? snapUnitTea * qty : null);
    let itemBox = snapLineBox !== null ? snapLineBox : (snapUnitBox !== null ? snapUnitBox * qty : null);

    if (itemTea !== null || itemBox !== null) {
      usedSnapshot = true;
    }

    if (itemTea === null || itemBox === null) {
      const type = item.type === "giftbox" ? "giftbox" : (item.type === "tea" ? "tea" : "drink");
      const opts = item.options && typeof item.options === "object" ? item.options : {};
      if (type === "tea") {
        const prod = lookup.teaById && lookup.teaById.get(String(item.id || ""));
        if (prod) {
          const unitLabel = cleanText(opts.unit, 40);
          const specs = Array.isArray(prod.specs) ? prod.specs : [];
          const spec = specs.find((s) => s && s.label === unitLabel)
            || (unitLabel === "一泡" ? specs.find((s) => s && s.label === "单泡") : null)
            || (unitLabel === "单泡" ? specs.find((s) => s && s.label === "一泡") : null)
            || null;
          if (itemTea === null) {
            const c = optionalNum(spec && spec.teaCostYuan) ?? optionalNum(prod.teaCostYuan);
            if (c !== null) {
              itemTea = c * qty;
              usedCatalogFallback = true;
            }
          }
          if (itemBox === null) {
            const b = optionalNum(spec && spec.boxCostYuan) ?? optionalNum(prod.boxCostYuan);
            if (b !== null) {
              itemBox = b * qty;
              usedCatalogFallback = true;
            }
          }
        }
      } else if (type === "drink") {
        const choice = cleanText(opts.teaChoice, 40);
        const drinkDoc = (choice && lookup.drinkByName && lookup.drinkByName.get(choice))
          || (lookup.drinkById && lookup.drinkById.get(String(item.id || "")));
        if (drinkDoc && itemTea === null) {
          const c = optionalNum(drinkDoc.teaCostYuan);
          if (c !== null) {
            itemTea = c * qty;
            usedCatalogFallback = true;
          }
        }
      } else if (type === "giftbox") {
        const plan = lookup.giftBoxById && lookup.giftBoxById.get(String(item.id || ""));
        if (plan) {
          if (itemBox === null) {
            const boxCostFen = optionalNum(plan.boxCostFen);
            if (boxCostFen !== null) {
              itemBox = (boxCostFen / 100) * qty;
              usedCatalogFallback = true;
            }
          }
          if (itemTea === null) {
            const sel = Array.isArray(opts.giftSelection) ? opts.giftSelection : [];
            const poolById = new Map();
            (plan.pool || []).forEach((p) => {
              if (p && p.teaId) poolById.set(String(p.teaId), p);
            });
            const mode = plan.priceMode === "whole_box" ? "whole_box" : "per_brew";
            let teaFen = 0;
            let matchedAny = false;
            sel.forEach((s) => {
              const snapTeaFen = optionalNum(s && s.teaCostFen);
              const poolTea = poolById.get(String((s && s.teaId) || ""));
              const unitFen = snapTeaFen !== null ? snapTeaFen : optionalNum(poolTea && poolTea.teaCostFen);
              if (unitFen !== null) {
                matchedAny = true;
                const brews = Math.max(1, Number(s && s.brews) || 1);
                teaFen += mode === "whole_box" ? unitFen : unitFen * brews;
              }
            });
            if (matchedAny) {
              itemTea = (teaFen / 100) * qty;
              usedCatalogFallback = true;
            }
          }
        }
      }
    }

    if (itemTea !== null) {
      teaCostSum += itemTea;
      hasTeaCost = true;
    }
    if (itemBox !== null) {
      boxCostSum += itemBox;
      hasBoxCost = true;
    }
  }

  let costSource = "missing";
  if (hasTeaCost || hasBoxCost) {
    costSource = usedCatalogFallback ? "catalog" : (usedSnapshot ? "snapshot" : "catalog");
  }

  return {
    teaCostYuan: hasTeaCost ? round2(teaCostSum) : null,
    boxCostYuan: hasBoxCost ? round2(boxCostSum) : null,
    costSource
  };
}

function ledgerSignedAmountFen(entry = {}) {
  if (entry.amountFen !== undefined && entry.amountFen !== null) {
    const raw = Math.round(num(entry.amountFen));
    if (entry.direction === "debit" && raw > 0) return -raw;
    if (entry.direction === "credit" && raw < 0) return Math.abs(raw);
    return raw;
  }
  return Math.round(num(entry.principalFen) + num(entry.bonusFen));
}

function ledgerSignedParts(entry = {}) {
  const amountFen = ledgerSignedAmountFen(entry);
  const hasPrincipal = entry.principalFen !== undefined && entry.principalFen !== null;
  const hasBonus = entry.bonusFen !== undefined && entry.bonusFen !== null;
  if (hasPrincipal || hasBonus) {
    return {
      amountFen,
      principalFen: Math.round(num(entry.principalFen)),
      bonusFen: Math.round(num(entry.bonusFen))
    };
  }
  return {
    amountFen,
    principalFen: amountFen,
    bonusFen: 0
  };
}

function computeMemberBalanceAt(wallet, postedLedger, monthEndMs, earliestActivityMs) {
  if (earliestActivityMs && earliestActivityMs > monthEndMs) {
    return null;
  }
  if (!wallet || (!wallet._id && wallet.balanceFen === undefined)) {
    return null;
  }
  let balanceFen = Math.round(num(wallet.balanceFen));
  let principalFen = Math.round(num(wallet.principalBalanceFen));
  let bonusFen = Math.round(num(wallet.bonusBalanceFen));

  for (const entry of postedLedger) {
    const entryMs = toMs(entry.createdAt || entry.updatedAt);
    if (!entryMs || entryMs <= monthEndMs) continue;
    const parts = ledgerSignedParts(entry);
    balanceFen -= parts.amountFen;
    principalFen -= parts.principalFen;
    bonusFen -= parts.bonusFen;
  }

  return {
    balance: round2(balanceFen / 100),
    principalBalance: round2(principalFen / 100),
    bonusBalance: round2(bonusFen / 100)
  };
}

const PAID_FINANCE_STATUSES = new Set([
  "paid",
  "partial_refunded",
  "refunded",
  "paid_retained",
  "refunding"
]);

function hasBeenPaid(record = {}) {
  if (!record) return false;
  const ps = String(record.payStatus || "").toLowerCase();
  return PAID_FINANCE_STATUSES.has(ps);
}

function resolveRefundAmountYuan(record = {}, fallbackTotal = 0) {
  if (!record) return 0;
  const explicit =
    optionalNum(record.refundAmount) ??
    optionalNum(record.refundAmountYuan) ??
    optionalNum(record.cancelRefundAmount) ??
    optionalNum(record.refundedAmount) ??
    (optionalNum(record.refundAmountFen) !== null ? num(record.refundAmountFen) / 100 : null);
  if (explicit !== null && explicit > 0) {
    const capped = fallbackTotal > 0 ? Math.min(fallbackTotal, explicit) : explicit;
    return round2(capped);
  }
  const ps = String(record.payStatus || "").toLowerCase();
  const rs = String(record.refundStatus || "").toLowerCase();
  const st = String(record.status || "");
  if (ps === "refunded" || rs === "success" || rs === "existing" || st.includes("已退款")) {
    return round2(Math.max(0, num(fallbackTotal)));
  }
  return 0;
}

function hasSucceededRefund(record = {}, fallbackTotal = 0) {
  if (!record) return false;
  const ps = String(record.payStatus || "").toLowerCase();
  const rs = String(record.refundStatus || "").toLowerCase();
  const st = String(record.status || "");
  if (ps === "refunded" || ps === "partial_refunded" || rs === "success" || rs === "existing" || st.includes("已退款")) {
    return resolveRefundAmountYuan(record, fallbackTotal) > 0;
  }
  const explicit =
    optionalNum(record.refundAmount) ??
    optionalNum(record.refundAmountYuan) ??
    optionalNum(record.cancelRefundAmount) ??
    optionalNum(record.refundedAmount) ??
    (optionalNum(record.refundAmountFen) !== null ? num(record.refundAmountFen) / 100 : null);
  return explicit !== null && explicit > 0;
}

function isWechatPaidReservation(res = {}) {
  if (!res) return false;
  const mode = String(res.payMode || "").toLowerCase();
  if (mode === "wechat") return true;
  if (mode) return false;
  // 历史微信预约尚未写 payMode，但已有微信 transactionId
  return Boolean(res.transactionId);
}

function isPaidOrderNotCancelled(order = {}) {
  return Boolean(order && hasBeenPaid(order));
}

function isPaidReservationNotCancelled(res = {}) {
  return Boolean(res && hasBeenPaid(res));
}

function buildMemberFinanceReport({
  members = [],
  wallets = [],
  recharges = [],
  ledger = [],
  orders = [],
  reservations = [],
  signups = [],
  teaProducts = [],
  drinks = [],
  giftBoxPlans = [],
  overrides = [],
  startMonth = "",
  endMonth = "",
  startDate = "",
  endDate = "",
  includeZeroRecharge = false
} = {}) {
  const overrideMap = new Map();
  (overrides || []).forEach((ov) => {
    if (ov && ov.key) overrideMap.set(String(ov.key), ov);
  });

  const lookup = buildCatalogCostLookup(teaProducts, drinks, giftBoxPlans);

  const activeMembers = (members || [])
    .filter((m) => m && m.status !== "removed")
    .slice()
    .sort((a, b) => {
      const ta = toMs(a.agreementAcceptedAt || a.createdAt) || Number.MAX_SAFE_INTEGER;
      const tb = toMs(b.agreementAcceptedAt || b.createdAt) || Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return String(a.cardNo || a._id || "").localeCompare(String(b.cardNo || b._id || ""));
    });

  const walletByOpenid = new Map();
  const walletByMemberId = new Map();
  (wallets || []).forEach((w) => {
    if (!w) return;
    if (w._openid) walletByOpenid.set(w._openid, w);
    if (w.memberId) walletByMemberId.set(w.memberId, w);
  });

  const rechargesByKey = new Map();
  const pushMap = (map, key, val) => {
    if (!key) return;
    const arr = map.get(key) || [];
    arr.push(val);
    map.set(key, arr);
  };

  const availableMonthSet = new Set();
  const trackMonth = (val) => {
    const m = formatBjtMonth(val);
    if (m) availableMonthSet.add(m);
  };

  (recharges || []).forEach((r) => {
    if (!r || !hasBeenPaid(r)) return;
    trackMonth(r.paidAt || r.updatedAt || r.createdAt);
    pushMap(rechargesByKey, r._openid, r);
    if (r.memberId && r.memberId !== r._openid) pushMap(rechargesByKey, r.memberId, r);
  });

  const ledgerByKey = new Map();
  (ledger || []).forEach((e) => {
    if (!e || e.status !== "posted") return;
    trackMonth(e.createdAt || e.updatedAt);
    pushMap(ledgerByKey, e._openid, e);
    if (e.memberId && e.memberId !== e._openid) pushMap(ledgerByKey, e.memberId, e);
    if (e.walletId) pushMap(ledgerByKey, `w:${e.walletId}`, e);
  });

  const ordersByOpenid = new Map();
  (orders || []).forEach((o) => {
    if (!o || !isPaidOrderNotCancelled(o)) return;
    if (o.payMode !== "balance") return;
    trackMonth(o.paidAt || o.createdAt);
    pushMap(ordersByOpenid, o._openid, o);
  });

  const reservationsByOpenid = new Map();
  (reservations || []).forEach((r) => {
    if (!r || !isPaidReservationNotCancelled(r)) return;
    if (r.payMode !== "balance") return;
    trackMonth(r.paidAt || r.createdAt);
    pushMap(reservationsByOpenid, r._openid, r);
  });

  const signupsByOpenid = new Map();
  (signups || []).forEach((s) => {
    if (!s || !hasBeenPaid(s) || s.payMode !== "balance") return;
    if (num(s.total || s.price) <= 0) return;
    trackMonth(s.paidAt || s.createdAt);
    pushMap(signupsByOpenid, s._openid, s);
  });

  const availableMonths = Array.from(availableMonthSet).sort();
  const normStartDate = normalizeDateKey(startDate);
  const normEndDate = normalizeDateKey(endDate);
  const hasDateRange = Boolean(normStartDate || normEndDate);
  const resolvedStartDate = normStartDate || (normEndDate ? `${normEndDate.slice(0, 7)}-01` : "");
  const resolvedEndDate = normEndDate || (normStartDate ? monthBoundsMs(normStartDate.slice(0, 7)).endDate : "");
  const effectiveStartDate = resolvedStartDate && resolvedEndDate && resolvedStartDate > resolvedEndDate
    ? resolvedEndDate
    : resolvedStartDate;
  const effectiveEndDate = resolvedStartDate && resolvedEndDate && resolvedStartDate > resolvedEndDate
    ? resolvedStartDate
    : resolvedEndDate;

  const defaultEnd = (hasDateRange && effectiveEndDate ? effectiveEndDate.slice(0, 7) : "")
    || endMonth
    || (availableMonths.length ? availableMonths[availableMonths.length - 1] : currentBjtMonth());
  const defaultStart = (hasDateRange && effectiveStartDate ? effectiveStartDate.slice(0, 7) : "")
    || startMonth
    || (availableMonths.length ? availableMonths[Math.max(0, availableMonths.length - 4)] : defaultEnd);
  const months = monthRangeList(defaultStart, defaultEnd);
  const rangeStartMs = hasDateRange && effectiveStartDate ? dateBoundsMs(effectiveStartDate).startMs : 0;
  const rangeEndMs = hasDateRange && effectiveEndDate ? dateBoundsMs(effectiveEndDate).endMs : 0;
  const monthBoundsMap = new Map(months.map((m) => {
    const raw = monthBoundsMs(m);
    return [m, {
      ...raw,
      startMs: rangeStartMs ? Math.max(raw.startMs, rangeStartMs) : raw.startMs,
      endMs: rangeEndMs ? Math.min(raw.endMs, rangeEndMs) : raw.endMs
    }];
  }));
  const reportStartDate = effectiveStartDate || (months.length ? monthBoundsMs(months[0]).startDate : "");
  const reportEndDate = effectiveEndDate || (months.length ? monthBoundsMs(months[months.length - 1]).endDate : "");

  const monthTotals = {};
  months.forEach((m) => {
    monthTotals[m] = {
      month: m,
      rechargePrincipal: 0,
      actualCredit: 0,
      consumptionTotal: 0,
      teaCostTotal: 0,
      boxCostTotal: 0,
      endBalanceTotal: 0,
      endPrincipalTotal: 0,
      endBonusTotal: 0,
      missingCostCount: 0,
      reconciliationDiffCount: 0,
      reconciliationDiffTotal: 0
    };
  });

  const reconciliationDiffs = [];
  const eligibleMembers = includeZeroRecharge
    ? activeMembers
    : activeMembers.filter((member) => {
      const memberId = member._id || "";
      const openid = member._openid || "";
      const wallet = walletByOpenid.get(openid) || walletByMemberId.get(memberId) || null;
      if (wallet && Math.round(num(wallet.balanceFen)) !== 0) return true;
      if ((rechargesByKey.get(openid) || []).length > 0) return true;
      if ((rechargesByKey.get(memberId) || []).length > 0) return true;
      if ((ledgerByKey.get(openid) || []).length > 0) return true;
      if ((ledgerByKey.get(memberId) || []).length > 0) return true;
      if (wallet && wallet._id && (ledgerByKey.get(`w:${wallet._id}`) || []).length > 0) return true;
      if ((ordersByOpenid.get(openid) || []).length > 0) return true;
      if ((reservationsByOpenid.get(openid) || []).length > 0) return true;
      if ((signupsByOpenid.get(openid) || []).length > 0) return true;
      return false;
    });

  const memberRows = eligibleMembers.map((member, index) => {
    const memberId = member._id || "";
    const openid = member._openid || "";
    const memberName = cleanText(member.name || member.nickName || member.nickname, 40) || "禾煦会员";
    const memberPhone = cleanText(member.phone, 20);
    const memberCardNo = cleanText(member.cardNo, 40);
    const wallet = walletByOpenid.get(openid) || walletByMemberId.get(memberId) || null;
    const memberRecharges = Array.from(new Map(
      [...(rechargesByKey.get(openid) || []), ...(rechargesByKey.get(memberId) || [])]
        .map((r) => [r._id || r.orderNo, r])
    ).values()).sort((a, b) => toMs(a.paidAt || a.createdAt) - toMs(b.paidAt || b.createdAt));

    const memberLedger = Array.from(new Map(
      [
        ...(ledgerByKey.get(openid) || []),
        ...(ledgerByKey.get(memberId) || []),
        ...(wallet && wallet._id ? (ledgerByKey.get(`w:${wallet._id}`) || []) : [])
      ].map((e) => [e._id, e])
    ).values()).sort((a, b) => toMs(a.createdAt || a.updatedAt) - toMs(b.createdAt || b.updatedAt));

    const memberOrders = (ordersByOpenid.get(openid) || [])
      .slice()
      .sort((a, b) => toMs(a.paidAt || a.createdAt) - toMs(b.paidAt || b.createdAt));
    const memberReservations = (reservationsByOpenid.get(openid) || [])
      .slice()
      .sort((a, b) => toMs(a.paidAt || a.createdAt) - toMs(b.paidAt || b.createdAt));
    const memberSignups = (signupsByOpenid.get(openid) || [])
      .slice()
      .sort((a, b) => toMs(a.paidAt || a.createdAt) - toMs(b.paidAt || b.createdAt));

    const activityTimes = [
      toMs(member.agreementAcceptedAt || member.createdAt),
      ...memberRecharges.map((r) => toMs(r.paidAt || r.createdAt)),
      ...memberLedger.map((e) => toMs(e.createdAt || e.updatedAt)),
      ...memberOrders.map((o) => toMs(o.paidAt || o.createdAt)),
      ...memberReservations.map((r) => toMs(r.paidAt || r.createdAt)),
      ...memberSignups.map((s) => toMs(s.paidAt || s.createdAt))
    ].filter((t) => t > 0);
    const earliestActivityMs = activityTimes.length ? Math.min(...activityTimes) : 0;

    const monthsData = {};
    months.forEach((monthKey) => {
      const bounds = monthBoundsMap.get(monthKey);
      const monthRecharges = memberRecharges
        .filter((r) => {
          const t = toMs(r.paidAt || r.updatedAt || r.createdAt);
          return t >= bounds.startMs && t <= bounds.endMs;
        })
        .map((r) => {
          const overrideKey = `recharge:${r._id || r.orderNo}`;
          const ov = overrideMap.get(overrideKey) || null;
          const est = estimateSettlement(r, "recharge");
          const settlementMonth = (ov && cleanText(ov.settlementMonth, 20))
            || (ov && cleanText(ov.settlementDate, 20).slice(0, 7))
            || est.estimatedMonth;
          const principalYuan = round2(num(r.principalFen) / 100);
          const creditYuan = round2(num(r.creditFen || (num(r.principalFen) + num(r.bonusFen))) / 100);
          monthTotals[monthKey].rechargePrincipal = round2(monthTotals[monthKey].rechargePrincipal + principalYuan);
          monthTotals[monthKey].actualCredit = round2(monthTotals[monthKey].actualCredit + creditYuan);
          return {
            overrideKey,
            id: r._id || r.orderNo,
            orderNo: r.orderNo || r.rechargeNo || "",
            transactionId: r.transactionId || "",
            wxShippingUploaded: r.wxShippingUploaded === true,
            rechargeDate: formatBjtDate(r.paidAt || r.updatedAt || r.createdAt, "."),
            settlementDate: (ov && cleanText(ov.settlementDate, 10)) || "",
            settlementMonth,
            estimatedMonth: est.estimatedMonth,
            rechargePrincipal: principalYuan,
            actualCredit: creditYuan,
            isOverridden: Boolean(ov && (ov.settlementMonth || ov.settlementDate)),
            rawOverride: ov || null
          };
        });

      const consumptions = [];

      // 1. 余额支付商品/堂饮订单
      memberOrders.forEach((o) => {
        const t = toMs(o.paidAt || o.createdAt);
        if (t < bounds.startMs || t > bounds.endMs) return;
        const overrideKey = `order:${o._id}`;
        const ov = overrideMap.get(overrideKey) || null;
        const costs = resolveOrderCosts(o, lookup, ov);
        const amount = round2(num(o.total));
        const productSummary = (ov && cleanText(ov.productSummary, 160)) || formatOrderItemsSummary(o);
        consumptions.push({
          overrideKey,
          sourceType: "order",
          sourceLabel: o.bizType === "onsite" || o.deliveryMethod === "onsite" ? "堂饮订单" : "零售订单",
          sourceId: o._id,
          orderNo: o.orderNo || "",
          date: formatBjtDate(t, "."),
          timeMs: t,
          amount,
          productSummary,
          teaCostYuan: costs.teaCostYuan,
          boxCostYuan: costs.boxCostYuan,
          costSource: costs.costSource,
          rawOverride: ov || null
        });
      });

      // 2. 余额支付茶室预约
      memberReservations.forEach((res) => {
        const t = toMs(res.paidAt || res.createdAt);
        if (t < bounds.startMs || t > bounds.endMs) return;
        const overrideKey = `reservation:${res._id}`;
        const ov = overrideMap.get(overrideKey) || null;
        const amount = round2(num(res.total));
        const teaCostYuan = ov && optionalNum(ov.teaCostYuan) !== null ? round2(ov.teaCostYuan) : null;
        const boxCostYuan = ov && optionalNum(ov.boxCostYuan) !== null ? round2(ov.boxCostYuan) : null;
        consumptions.push({
          overrideKey,
          sourceType: "reservation",
          sourceLabel: "茶室预约",
          sourceId: res._id,
          orderNo: res.reservationNo || "",
          date: formatBjtDate(t, "."),
          timeMs: t,
          amount,
          productSummary: (ov && cleanText(ov.productSummary, 160))
            || `茶室预约(${cleanText(res.roomName || "茶室", 30)} ${cleanText(res.day, 12)})`,
          teaCostYuan,
          boxCostYuan,
          costSource: ov && (teaCostYuan !== null || boxCostYuan !== null) ? "override" : "reservation",
          rawOverride: ov || null
        });
      });

      // 2b. 余额支付茶事活动报名
      memberSignups.forEach((s) => {
        const t = toMs(s.paidAt || s.createdAt);
        if (t < bounds.startMs || t > bounds.endMs) return;
        const overrideKey = `signup:${s._id}`;
        const ov = overrideMap.get(overrideKey) || null;
        const amount = round2(num(s.total || s.price));
        const teaCostYuan = ov && optionalNum(ov.teaCostYuan) !== null ? round2(ov.teaCostYuan) : null;
        const boxCostYuan = ov && optionalNum(ov.boxCostYuan) !== null ? round2(ov.boxCostYuan) : null;
        consumptions.push({
          overrideKey,
          sourceType: "signup",
          sourceLabel: "茶事活动",
          sourceId: s._id,
          orderNo: s.signupNo || "",
          date: formatBjtDate(t, "."),
          timeMs: t,
          amount,
          productSummary: (ov && cleanText(ov.productSummary, 160))
            || `茶事活动(${cleanText(s.title || "活动", 30)})`,
          teaCostYuan,
          boxCostYuan,
          costSource: ov && (teaCostYuan !== null || boxCostYuan !== null) ? "override" : "signup",
          rawOverride: ov || null
        });
      });

      // 3. 钱包流水补充：手动增减余额、余额支付退款、充值退款（保证月末余额可勾稽）
      memberLedger.forEach((entry) => {
        const t = toMs(entry.createdAt || entry.updatedAt);
        if (t < bounds.startMs || t > bounds.endMs) return;
        const type = String(entry.type || "").toLowerCase();
        const parts = ledgerSignedParts(entry);
        const signedFen = parts.amountFen;
        if (!signedFen) return;

        // 3a. 后台手动余额扣减（柜台礼盒/茶品扣款）
        if (type === "balance_adjustment" && signedFen < 0) {
          const overrideKey = `ledger:${entry._id}`;
          const ov = overrideMap.get(overrideKey) || null;
          const amount = round2(Math.abs(signedFen) / 100);
          const teaCost = ov && optionalNum(ov.teaCostYuan) !== null
            ? round2(ov.teaCostYuan)
            : (optionalNum(entry.teaCostYuan) !== null ? round2(entry.teaCostYuan) : null);
          const boxCost = ov && optionalNum(ov.boxCostYuan) !== null
            ? round2(ov.boxCostYuan)
            : (optionalNum(entry.boxCostYuan) !== null ? round2(entry.boxCostYuan) : null);
          consumptions.push({
            overrideKey,
            sourceType: "ledger",
            sourceLabel: "柜台手扣",
            sourceId: entry._id,
            orderNo: entry.requestId || "",
            date: formatBjtDate(t, "."),
            timeMs: t,
            amount,
            productSummary: (ov && cleanText(ov.productSummary, 160))
              || cleanText(entry.productSummary || entry.reason, 160)
              || "柜台余额扣款",
            teaCostYuan: teaCost,
            boxCostYuan: boxCost,
            costSource: ov && (optionalNum(ov.teaCostYuan) !== null || optionalNum(ov.boxCostYuan) !== null)
              ? "override"
              : (teaCost !== null || boxCost !== null ? "snapshot" : "missing"),
            rawOverride: ov || null
          });
          return;
        }

        // 3b. 后台手动增加余额（赠送/补偿）
        if (type === "balance_adjustment" && signedFen > 0) {
          const creditYuan = round2(signedFen / 100);
          const principalYuan = round2(Math.max(0, parts.principalFen) / 100);
          monthTotals[monthKey].rechargePrincipal = round2(monthTotals[monthKey].rechargePrincipal + principalYuan);
          monthTotals[monthKey].actualCredit = round2(monthTotals[monthKey].actualCredit + creditYuan);
          monthRecharges.push({
            overrideKey: `ledger_credit:${entry._id}`,
            id: entry._id,
            orderNo: entry.requestId || "",
            rechargeDate: formatBjtDate(t, "."),
            settlementDate: "",
            settlementMonth: "人工增额",
            estimatedMonth: "人工增额",
            rechargePrincipal: principalYuan,
            actualCredit: creditYuan,
            isAdjustment: true,
            isOverridden: false,
            rawOverride: null
          });
          return;
        }

        // 3c. 充值退款（扣回充值本金与赠送额度）
        if (type === "recharge_refund" && signedFen < 0) {
          const principalYuan = round2(parts.principalFen / 100);
          const creditYuan = round2(signedFen / 100);
          monthTotals[monthKey].rechargePrincipal = round2(monthTotals[monthKey].rechargePrincipal + principalYuan);
          monthTotals[monthKey].actualCredit = round2(monthTotals[monthKey].actualCredit + creditYuan);
          monthRecharges.push({
            overrideKey: `ledger_recharge_refund:${entry._id}`,
            id: entry._id,
            orderNo: entry.rechargeOrderNo || entry.requestId || "",
            rechargeDate: formatBjtDate(t, "."),
            settlementDate: "",
            settlementMonth: "充值退款",
            estimatedMonth: "充值退款",
            rechargePrincipal: principalYuan,
            actualCredit: creditYuan,
            isAdjustment: true,
            isOverridden: false,
            rawOverride: null
          });
          return;
        }

        // 3d. 余额支付退款（预约/订单/活动退款退回余额，以负消费冲减当月消费额）
        if (type.includes("refund") && signedFen > 0) {
          const overrideKey = `ledger:${entry._id}`;
          const ov = overrideMap.get(overrideKey) || null;
          const refundYuan = round2(signedFen / 100);
          consumptions.push({
            overrideKey,
            sourceType: "refund",
            sourceLabel: "余额退款",
            sourceId: entry._id,
            orderNo: entry.reservationNo || entry.orderNo || entry.signupNo || entry.requestId || "",
            date: formatBjtDate(t, "."),
            timeMs: t,
            amount: -refundYuan,
            productSummary: (ov && cleanText(ov.productSummary, 160))
              || `余额退款：${cleanText(entry.reason || "原路退回储值余额", 120)}`,
            teaCostYuan: ov && optionalNum(ov.teaCostYuan) !== null ? round2(ov.teaCostYuan) : null,
            boxCostYuan: ov && optionalNum(ov.boxCostYuan) !== null ? round2(ov.boxCostYuan) : null,
            costSource: "refund",
            rawOverride: ov || null
          });
        }
      });

      consumptions.sort((a, b) => a.timeMs - b.timeMs);

      consumptions.forEach((c) => {
        monthTotals[monthKey].consumptionTotal = round2(monthTotals[monthKey].consumptionTotal + c.amount);
        if (c.teaCostYuan !== null) {
          monthTotals[monthKey].teaCostTotal = round2(monthTotals[monthKey].teaCostTotal + c.teaCostYuan);
        }
        if (c.boxCostYuan !== null) {
          monthTotals[monthKey].boxCostTotal = round2(monthTotals[monthKey].boxCostTotal + c.boxCostYuan);
        }
        if (c.costSource === "missing") {
          monthTotals[monthKey].missingCostCount += 1;
        }
      });

      const prevEndBalance = computeMemberBalanceAt(wallet, memberLedger, bounds.startMs - 1, earliestActivityMs);
      const endBalance = computeMemberBalanceAt(wallet, memberLedger, bounds.endMs, earliestActivityMs);
      let reconciliationDiff = 0;
      if (endBalance) {
        monthTotals[monthKey].endBalanceTotal = round2(monthTotals[monthKey].endBalanceTotal + endBalance.balance);
        monthTotals[monthKey].endPrincipalTotal = round2(monthTotals[monthKey].endPrincipalTotal + endBalance.principalBalance);
        monthTotals[monthKey].endBonusTotal = round2(monthTotals[monthKey].endBonusTotal + endBalance.bonusBalance);
        const openingBal = prevEndBalance ? prevEndBalance.balance : 0;
        const monthCreditSum = round2(monthRecharges.reduce((s, r) => s + num(r.actualCredit), 0));
        const monthConsSum = round2(consumptions.reduce((s, c) => s + num(c.amount), 0));
        const expectedEnd = round2(openingBal + monthCreditSum - monthConsSum);
        reconciliationDiff = round2(endBalance.balance - expectedEnd);
        if (Math.abs(reconciliationDiff) >= 0.01) {
          monthTotals[monthKey].reconciliationDiffCount += 1;
          monthTotals[monthKey].reconciliationDiffTotal = round2(
            monthTotals[monthKey].reconciliationDiffTotal + Math.abs(reconciliationDiff)
          );
          reconciliationDiffs.push({
            memberNo: index + 1,
            memberId,
            openid,
            name: memberName,
            phone: memberPhone,
            cardNo: memberCardNo,
            month: monthKey,
            openingBalance: openingBal,
            creditTotal: monthCreditSum,
            consumptionTotal: monthConsSum,
            expectedEndBalance: expectedEnd,
            actualEndBalance: endBalance.balance,
            diff: reconciliationDiff
          });
        }
      }

      const hasActivity = monthRecharges.length > 0 || consumptions.length > 0;
      monthsData[monthKey] = {
        recharges: monthRecharges,
        consumptions,
        endBalance: (hasActivity || (endBalance && endBalance.balance > 0)) ? endBalance : null,
        hasActivity,
        reconciliationDiff
      };
    });

    return {
      memberNo: index + 1,
      memberId,
      openid,
      name: memberName,
      phone: memberPhone,
      cardNo: memberCardNo,
      joinedDate: formatBjtDate(member.agreementAcceptedAt || member.createdAt, "."),
      months: monthsData
    };
  });

  const lastMonth = months[months.length - 1];
  const lastTotals = monthTotals[lastMonth] || {};
  const summary = {
    memberCount: memberRows.length,
    totalRechargePrincipal: round2(months.reduce((s, m) => s + monthTotals[m].rechargePrincipal, 0)),
    totalActualCredit: round2(months.reduce((s, m) => s + monthTotals[m].actualCredit, 0)),
    totalConsumption: round2(months.reduce((s, m) => s + monthTotals[m].consumptionTotal, 0)),
    totalTeaCost: round2(months.reduce((s, m) => s + monthTotals[m].teaCostTotal, 0)),
    totalBoxCost: round2(months.reduce((s, m) => s + monthTotals[m].boxCostTotal, 0)),
    endingBalance: round2(lastTotals.endBalanceTotal || 0),
    endingPrincipalBalance: round2(lastTotals.endPrincipalTotal || 0),
    endingBonusBalance: round2(lastTotals.endBonusTotal || 0),
    missingCostCount: months.reduce((s, m) => s + monthTotals[m].missingCostCount, 0),
    reconciliationDiffCount: months.reduce((s, m) => s + monthTotals[m].reconciliationDiffCount, 0),
    reconciliationDiffTotal: round2(months.reduce((s, m) => s + monthTotals[m].reconciliationDiffTotal, 0))
  };

  return {
    months,
    startDate: reportStartDate,
    endDate: reportEndDate,
    availableMonths,
    members: memberRows,
    monthTotals,
    reconciliationDiffs,
    summary
  };
}

function buildWechatCashbookReport({
  members = [],
  recharges = [],
  orders = [],
  reservations = [],
  signups = [],
  teaProducts = [],
  drinks = [],
  giftBoxPlans = [],
  overrides = [],
  month = "",
  startDate = "",
  endDate = "",
  dateField = "settlement",
  openingBalanceYuan = 0,
  wechatFeeRatePercent = 0.54
} = {}) {
  const feeRate = Math.max(0, Math.min(10, num(wechatFeeRatePercent, 0.54))) / 100;
  const overrideMap = new Map();
  (overrides || []).forEach((ov) => {
    if (ov && ov.key) overrideMap.set(String(ov.key), ov);
  });

  const memberByOpenid = new Map();
  const memberById = new Map();
  (members || []).forEach((m) => {
    if (!m) return;
    if (m._openid) memberByOpenid.set(m._openid, m);
    if (m._id) memberById.set(m._id, m);
  });
  const resolveMember = (openid, memberId) =>
    (openid && memberByOpenid.get(openid)) || (memberId && memberById.get(memberId)) || null;
  const resolveMemberName = (openid, memberId) => {
    const m = resolveMember(openid, memberId);
    return m ? cleanText(m.name || m.nickName || m.nickname, 40) : "";
  };
  const resolveCustomerContact = (record = {}) => {
    const m = resolveMember(record._openid, record.memberId);
    const mName = m ? cleanText(m.name || m.nickName || m.nickname, 40) : "";
    const mPhone = m ? cleanText(m.phone, 30) : "";
    const rawName = cleanText(record.memberName || record.consignee || record.contactName || record.customerName || record.name, 40);
    const rawPhone = cleanText(record.memberPhone || record.phone || record.mobile, 30);
    const name = (!rawName || rawName === "到店顾客" || rawName === "顾客") ? (mName || rawName) : rawName;
    const phone = (!rawPhone || rawPhone === "现场") ? (mPhone || "") : rawPhone;
    return {
      customerName: name || "",
      customerPhone: phone || ""
    };
  };

  const lookup = buildCatalogCostLookup(teaProducts, drinks, giftBoxPlans);

  const normalizedMonth = normalizeMonthKey(month);
  let rangeStart = cleanText(startDate, 10);
  let rangeEnd = cleanText(endDate, 10);
  let periodLabel = "";
  if (normalizedMonth) {
    const bounds = monthBoundsMs(normalizedMonth);
    rangeStart = bounds.startDate;
    rangeEnd = bounds.endDate;
    periodLabel = normalizedMonth;
  } else if (!rangeStart || !rangeEnd) {
    const cur = currentBjtMonth();
    const bounds = monthBoundsMs(cur);
    rangeStart = rangeStart || bounds.startDate;
    rangeEnd = rangeEnd || bounds.endDate;
    periodLabel = cur;
  } else {
    periodLabel = `${rangeStart}_${rangeEnd}`;
  }

  const allRows = [];

  const pushWechatRefundRow = ({
    refundOverrideKey,
    sourceId,
    orderNo,
    transactionId,
    record,
    grossYuan,
    defaultSummary,
    defaultProductSummary
  }) => {
    if (!hasSucceededRefund(record, grossYuan)) return;
    const rov = overrideMap.get(refundOverrideKey) || null;
    const refundDate = (rov && cleanText(rov.settlementDate, 10))
      || formatBjtDate(record.refundedAt || record.updatedAt || record.paidAt, "-");
    const refundGrossYuan = resolveRefundAmountYuan(record, grossYuan);
    if (refundGrossYuan <= 0 && !(rov && optionalNum(rov.expenseYuan) !== null)) return;
    // 微信支付退款通常按比例退回手续费，默认支出 = 退款总额 - 退回手续费，支持人工校准覆写
    const refundGrossFen = roundFen(refundGrossYuan);
    const defaultRefundFeeFen = Math.round(refundGrossFen * feeRate);
    const feeYuan = rov && optionalNum(rov.feeYuan) !== null
      ? round2(rov.feeYuan)
      : round2(-defaultRefundFeeFen / 100);
    const expenseYuan = rov && optionalNum(rov.expenseYuan) !== null
      ? round2(rov.expenseYuan)
      : round2(Math.max(0, (refundGrossFen + roundFen(feeYuan)) / 100));
    if (expenseYuan <= 0) return;

    const refundContact = resolveCustomerContact(record);
    allRows.push({
      overrideKey: refundOverrideKey,
      sourceType: "refund",
      bizLabel: "微信退款",
      sourceId,
      orderNo: orderNo || "",
      transactionId: transactionId || "",
      customerName: refundContact.customerName,
      customerPhone: refundContact.customerPhone,
      date: refundDate,
      settlementDate: refundDate,
      estimatedDate: refundDate,
      paidDate: refundDate,
      timeMs: toMs(record.refundedAt || record.updatedAt || record.paidAt) + 1,
      summary: (rov && cleanText(rov.summary, 60)) || defaultSummary,
      incomeYuan: 0,
      expenseYuan,
      invoiceStatus: (rov && cleanText(rov.invoiceStatus, 40)) || "",
      remark: (rov && cleanText(rov.remark, 60)) || "微信小程序",
      grossYuan: 0,
      refundGrossYuan,
      feeYuan,
      subtotalYuan: 0,
      memberDiscountYuan: 0,
      couponDiscountYuan: 0,
      shippingFeeYuan: 0,
      teaCostYuan: null,
      boxCostYuan: null,
      costSource: "n/a",
      productSummary: (rov && cleanText(rov.productSummary, 160)) || defaultProductSummary,
      wxShippingUploaded: true,
      wxShippingSkip: true,
      isPotentialFrozen: false,
      isOverridden: Boolean(rov),
      rawOverride: rov || null
    });
  };

  // 1. 微信小程序会员充值
  (recharges || []).forEach((r) => {
    if (!r || !hasBeenPaid(r)) return;
    const payMode = String(r.payMode || "").toLowerCase();
    if (payMode === "manual") return;
    const grossFen = Math.max(0, Math.round(num(r.payAmountFen ?? r.principalFen)));
    if (grossFen <= 0) return;

    const overrideKey = `recharge:${r._id || r.orderNo}`;
    const ov = overrideMap.get(overrideKey) || null;
    const paidDate = formatBjtDate(r.paidAt || r.updatedAt || r.createdAt, "-");
    const est = estimateSettlement(r, "recharge");
    const settlementDate = (ov && cleanText(ov.settlementDate, 10)) || est.estimatedDate;
    const grossYuan = round2(grossFen / 100);
    const defaultFeeFen = Math.round(grossFen * feeRate);
    const feeYuan = ov && optionalNum(ov.feeYuan) !== null
      ? round2(ov.feeYuan)
      : round2(defaultFeeFen / 100);
    const incomeYuan = ov && optionalNum(ov.incomeYuan) !== null
      ? round2(ov.incomeYuan)
      : round2((grossFen - roundFen(feeYuan)) / 100);
    const memberName = resolveMemberName(r._openid, r.memberId) || cleanText(r.memberName, 40) || "会员";
    const rcContact = resolveCustomerContact(r);
    const rcUploaded = r.wxShippingUploaded === true;
    const rcSkip = r.wxShippingSkip === true;
    const rcRefunded = String(r.payStatus || "").toLowerCase() === "refunded";

    allRows.push({
      overrideKey,
      sourceType: "recharge",
      bizLabel: "会员充值",
      sourceId: r._id || r.orderNo,
      orderNo: r.orderNo || r.rechargeNo || "",
      transactionId: r.transactionId || "",
      customerName: rcContact.customerName || memberName,
      customerPhone: rcContact.customerPhone,
      date: dateField === "paid" ? paidDate : settlementDate,
      settlementDate,
      estimatedDate: est.estimatedDate,
      paidDate,
      timeMs: toMs(r.paidAt || r.updatedAt || r.createdAt),
      summary: (ov && cleanText(ov.summary, 60)) || "会员充值到账",
      incomeYuan,
      expenseYuan: 0,
      invoiceStatus: (ov && cleanText(ov.invoiceStatus, 40)) || "",
      remark: (ov && cleanText(ov.remark, 60)) || "微信小程序",
      grossYuan,
      feeYuan,
      subtotalYuan: grossYuan,
      memberDiscountYuan: 0,
      couponDiscountYuan: 0,
      shippingFeeYuan: 0,
      teaCostYuan: null,
      boxCostYuan: null,
      costSource: "n/a",
      productSummary: (ov && cleanText(ov.productSummary, 160)) || memberName,
      wxShippingUploaded: rcUploaded,
      wxShippingSkip: rcSkip,
      isPotentialFrozen: Boolean(r.transactionId && !rcUploaded && !rcSkip && !rcRefunded),
      isOverridden: Boolean(ov),
      rawOverride: ov || null
    });

    pushWechatRefundRow({
      refundOverrideKey: `refund_recharge:${r._id || r.orderNo}`,
      sourceId: r._id || r.orderNo,
      orderNo: r.orderNo || r.rechargeNo || "",
      transactionId: r.transactionId || "",
      record: r,
      grossYuan,
      defaultSummary: "会员充值退款",
      defaultProductSummary: `充值退款：${memberName}`
    });
  });

  // 2. 微信小程序微信直付订单（排除余额支付与线下手动单）
  (orders || []).forEach((o) => {
    if (!o) return;
    if (o.payMode !== "wechat") return;
    if (!hasBeenPaid(o)) return;
    const grossFen = Math.max(0, roundFen(o.total));
    if (grossFen <= 0) return;

    const overrideKey = `order:${o._id}`;
    const ov = overrideMap.get(overrideKey) || null;
    const paidDate = formatBjtDate(o.paidAt || o.createdAt, "-");
    const est = estimateSettlement(o, "order");
    const settlementDate = (ov && cleanText(ov.settlementDate, 10)) || est.estimatedDate;
    const grossYuan = round2(grossFen / 100);
    const defaultFeeFen = Math.round(grossFen * feeRate);
    const feeYuan = ov && optionalNum(ov.feeYuan) !== null
      ? round2(ov.feeYuan)
      : round2(defaultFeeFen / 100);
    const incomeYuan = ov && optionalNum(ov.incomeYuan) !== null
      ? round2(ov.incomeYuan)
      : round2((grossFen - roundFen(feeYuan)) / 100);
    const costs = resolveOrderCosts(o, lookup, ov);
    const buyerIsMember = Boolean(o._openid && memberByOpenid.has(o._openid));
    const defaultSummary = o.bizType === "onsite"
      ? "茶饮费用（小程序）"
      : (buyerIsMember ? "会员购买茶叶" : "销售茶叶");

    const ordContact = resolveCustomerContact(o);
    const ordUploaded = o.wxShippingUploaded === true;
    const ordSkip = o.wxShippingSkip === true;
    const ordRefunded = String(o.payStatus || "").toLowerCase() === "refunded";
    const isOnsite = o.bizType === "onsite" || o.bizType === "dinein" || o.deliveryMethod === "onsite";

    allRows.push({
      overrideKey,
      sourceType: "order",
      bizLabel: isOnsite ? "堂饮茶单" : "零售茶品",
      sourceId: o._id,
      orderNo: o.orderNo || "",
      transactionId: o.transactionId || "",
      customerName: ordContact.customerName,
      customerPhone: ordContact.customerPhone,
      date: dateField === "paid" ? paidDate : settlementDate,
      settlementDate,
      estimatedDate: est.estimatedDate,
      paidDate,
      timeMs: toMs(o.paidAt || o.createdAt),
      summary: (ov && cleanText(ov.summary, 60)) || defaultSummary,
      incomeYuan,
      expenseYuan: 0,
      invoiceStatus: (ov && cleanText(ov.invoiceStatus, 40)) || "",
      remark: (ov && cleanText(ov.remark, 60)) || "微信小程序",
      grossYuan,
      feeYuan,
      subtotalYuan: round2(num(o.subtotal || grossYuan)),
      memberDiscountYuan: round2(num(o.memberDiscount)),
      couponDiscountYuan: round2(num(o.couponDiscount)),
      shippingFeeYuan: round2(num(o.shippingFee)),
      teaCostYuan: costs.teaCostYuan,
      boxCostYuan: costs.boxCostYuan,
      costSource: costs.costSource,
      productSummary: (ov && cleanText(ov.productSummary, 160)) || formatOrderItemsSummary(o),
      wxShippingUploaded: ordUploaded,
      wxShippingSkip: ordSkip,
      isPotentialFrozen: Boolean(o.transactionId && !ordUploaded && !ordSkip && !ordRefunded),
      isOverridden: Boolean(ov),
      rawOverride: ov || null
    });

    // 若订单后续发生微信全额/部分退款，单列一条支出行便于核对
    pushWechatRefundRow({
      refundOverrideKey: `refund_order:${o._id}`,
      sourceId: o._id,
      orderNo: o.orderNo || "",
      transactionId: o.transactionId || "",
      record: o,
      grossYuan,
      defaultSummary: "微信小程序退款",
      defaultProductSummary: `退款：${formatOrderItemsSummary(o)}`
    });
  });

  // 3. 微信小程序微信直付茶室预约（严格限定微信支付，排除余额支付及非微信线下单）
  (reservations || []).forEach((res) => {
    if (!res) return;
    if (!isWechatPaidReservation(res)) return;
    if (!hasBeenPaid(res)) return;
    const grossFen = Math.max(0, roundFen(res.total));
    if (grossFen <= 0) return;

    const overrideKey = `reservation:${res._id}`;
    const ov = overrideMap.get(overrideKey) || null;
    const paidDate = formatBjtDate(res.paidAt || res.createdAt, "-");
    const est = estimateSettlement(res, "reservation");
    const settlementDate = (ov && cleanText(ov.settlementDate, 10)) || est.estimatedDate;
    const grossYuan = round2(grossFen / 100);
    const defaultFeeFen = Math.round(grossFen * feeRate);
    const feeYuan = ov && optionalNum(ov.feeYuan) !== null
      ? round2(ov.feeYuan)
      : round2(defaultFeeFen / 100);
    const incomeYuan = ov && optionalNum(ov.incomeYuan) !== null
      ? round2(ov.incomeYuan)
      : round2((grossFen - roundFen(feeYuan)) / 100);

    const resContact = resolveCustomerContact(res);
    const resUploaded = res.wxShippingUploaded === true;
    const resSkip = res.wxShippingSkip === true;
    const resRefunded = String(res.payStatus || "").toLowerCase() === "refunded";

    allRows.push({
      overrideKey,
      sourceType: "reservation",
      bizLabel: "茶室预约",
      sourceId: res._id,
      orderNo: res.reservationNo || "",
      transactionId: res.transactionId || "",
      customerName: resContact.customerName,
      customerPhone: resContact.customerPhone,
      date: dateField === "paid" ? paidDate : settlementDate,
      settlementDate,
      estimatedDate: est.estimatedDate,
      paidDate,
      timeMs: toMs(res.paidAt || res.createdAt),
      summary: (ov && cleanText(ov.summary, 60)) || "茶室预约（小程序）",
      incomeYuan,
      expenseYuan: 0,
      invoiceStatus: (ov && cleanText(ov.invoiceStatus, 40)) || "",
      remark: (ov && cleanText(ov.remark, 60)) || "微信小程序",
      grossYuan,
      feeYuan,
      subtotalYuan: grossYuan,
      memberDiscountYuan: 0,
      couponDiscountYuan: 0,
      shippingFeeYuan: 0,
      teaCostYuan: ov && optionalNum(ov.teaCostYuan) !== null ? round2(ov.teaCostYuan) : null,
      boxCostYuan: ov && optionalNum(ov.boxCostYuan) !== null ? round2(ov.boxCostYuan) : null,
      costSource: ov && (optionalNum(ov.teaCostYuan) !== null || optionalNum(ov.boxCostYuan) !== null) ? "override" : "n/a",
      productSummary: (ov && cleanText(ov.productSummary, 160))
        || `${cleanText(res.roomName || "茶室", 30)} ${cleanText(res.day, 12)} ${cleanText(res.time, 12)}`.trim(),
      wxShippingUploaded: resUploaded,
      wxShippingSkip: resSkip,
      isPotentialFrozen: Boolean(res.transactionId && !resUploaded && !resSkip && !resRefunded),
      isOverridden: Boolean(ov),
      rawOverride: ov || null
    });

    pushWechatRefundRow({
      refundOverrideKey: `refund_reservation:${res._id}`,
      sourceId: res._id,
      orderNo: res.reservationNo || "",
      transactionId: res.transactionId || "",
      record: res,
      grossYuan,
      defaultSummary: "茶室预约退款",
      defaultProductSummary: `退款：${cleanText(res.roomName || "茶室", 30)}`
    });
  });

  // 4. 微信小程序微信直付活动报名（排除免费和余额支付）
  (signups || []).forEach((s) => {
    if (!s || s.payMode !== "wechat") return;
    if (!hasBeenPaid(s)) return;
    const grossFen = Math.max(0, roundFen(s.total || s.price));
    if (grossFen <= 0) return;

    const overrideKey = `signup:${s._id}`;
    const ov = overrideMap.get(overrideKey) || null;
    const paidDate = formatBjtDate(s.paidAt || s.createdAt, "-");
    const est = estimateSettlement(s, "signup");
    const settlementDate = (ov && cleanText(ov.settlementDate, 10)) || est.estimatedDate;
    const grossYuan = round2(grossFen / 100);
    const defaultFeeFen = Math.round(grossFen * feeRate);
    const feeYuan = ov && optionalNum(ov.feeYuan) !== null
      ? round2(ov.feeYuan)
      : round2(defaultFeeFen / 100);
    const incomeYuan = ov && optionalNum(ov.incomeYuan) !== null
      ? round2(ov.incomeYuan)
      : round2((grossFen - roundFen(feeYuan)) / 100);
    const sgContact = resolveCustomerContact(s);
    const sgUploaded = s.wxShippingUploaded === true;
    const sgSkip = s.wxShippingSkip === true;
    const sgRefunded = String(s.payStatus || "").toLowerCase() === "refunded";

    allRows.push({
      overrideKey,
      sourceType: "signup",
      bizLabel: "茶事活动",
      sourceId: s._id,
      orderNo: s.signupNo || "",
      transactionId: s.transactionId || "",
      customerName: sgContact.customerName,
      customerPhone: sgContact.customerPhone,
      date: dateField === "paid" ? paidDate : settlementDate,
      settlementDate,
      estimatedDate: est.estimatedDate,
      paidDate,
      timeMs: toMs(s.paidAt || s.createdAt),
      summary: (ov && cleanText(ov.summary, 60)) || "茶事活动报名（小程序）",
      incomeYuan,
      expenseYuan: 0,
      invoiceStatus: (ov && cleanText(ov.invoiceStatus, 40)) || "",
      remark: (ov && cleanText(ov.remark, 60)) || "微信小程序",
      grossYuan,
      feeYuan,
      subtotalYuan: grossYuan,
      memberDiscountYuan: 0,
      couponDiscountYuan: 0,
      shippingFeeYuan: 0,
      teaCostYuan: ov && optionalNum(ov.teaCostYuan) !== null ? round2(ov.teaCostYuan) : null,
      boxCostYuan: ov && optionalNum(ov.boxCostYuan) !== null ? round2(ov.boxCostYuan) : null,
      costSource: ov && (optionalNum(ov.teaCostYuan) !== null || optionalNum(ov.boxCostYuan) !== null) ? "override" : "n/a",
      productSummary: (ov && cleanText(ov.productSummary, 160)) || `${cleanText(s.title || "茶事活动", 40)} (${cleanText(s.name, 20)})`.trim(),
      wxShippingUploaded: sgUploaded,
      wxShippingSkip: sgSkip,
      isPotentialFrozen: Boolean(s.transactionId && !sgUploaded && !sgSkip && !sgRefunded),
      isOverridden: Boolean(ov),
      rawOverride: ov || null
    });

    pushWechatRefundRow({
      refundOverrideKey: `refund_signup:${s._id}`,
      sourceId: s._id,
      orderNo: s.signupNo || "",
      transactionId: s.transactionId || "",
      record: s,
      grossYuan,
      defaultSummary: "活动报名退款",
      defaultProductSummary: `退款：${cleanText(s.title || "茶事活动", 40)}`
    });
  });

  const availableMonths = Array.from(new Set(
    allRows.map((r) => (r.date || "").slice(0, 7)).filter(Boolean)
  )).sort();

  const filtered = allRows
    .filter((row) => row.date && row.date >= rangeStart && row.date <= rangeEnd)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.timeMs - b.timeMs;
    });

  let runningFen = roundFen(openingBalanceYuan);
  let totalIncomeFen = 0;
  let totalExpenseFen = 0;
  let totalGrossFen = 0;
  let totalFeeFen = 0;
  let totalTeaCostFen = 0;
  let totalBoxCostFen = 0;
  let totalDiscountFen = 0;
  let totalShippingFeeFen = 0;
  let missingCostCount = 0;
  let unshippedWxCount = 0;
  let unshippedWxGrossFen = 0;
  let refundCount = 0;

  const rows = filtered.map((row) => {
    const incFen = roundFen(row.incomeYuan);
    const expFen = roundFen(row.expenseYuan);
    runningFen += incFen - expFen;
    totalIncomeFen += incFen;
    totalExpenseFen += expFen;
    totalGrossFen += roundFen(row.grossYuan);
    totalFeeFen += roundFen(row.feeYuan);
    totalDiscountFen += roundFen(num(row.memberDiscountYuan) + num(row.couponDiscountYuan));
    totalShippingFeeFen += roundFen(num(row.shippingFeeYuan));
    if (row.teaCostYuan !== null) totalTeaCostFen += roundFen(row.teaCostYuan);
    if (row.boxCostYuan !== null) totalBoxCostFen += roundFen(row.boxCostYuan);
    if (row.costSource === "missing") missingCostCount += 1;
    if (row.isPotentialFrozen) {
      unshippedWxCount += 1;
      unshippedWxGrossFen += roundFen(row.grossYuan);
    }
    if (row.sourceType === "refund") refundCount += 1;
    return Object.assign({}, row, {
      balanceYuan: round2(runningFen / 100)
    });
  });

  return {
    periodLabel,
    startDate: rangeStart,
    endDate: rangeEnd,
    dateField: dateField === "paid" ? "paid" : "settlement",
    openingBalanceYuan: round2(openingBalanceYuan),
    feeRatePercent: round2(feeRate * 100),
    availableMonths,
    rows,
    summary: {
      count: rows.length,
      refundCount,
      totalIncomeYuan: round2(totalIncomeFen / 100),
      totalExpenseYuan: round2(totalExpenseFen / 100),
      closingBalanceYuan: round2(runningFen / 100),
      totalGrossYuan: round2(totalGrossFen / 100),
      totalFeeYuan: round2(totalFeeFen / 100),
      totalDiscountYuan: round2(totalDiscountFen / 100),
      totalShippingFeeYuan: round2(totalShippingFeeFen / 100),
      totalTeaCostYuan: round2(totalTeaCostFen / 100),
      totalBoxCostYuan: round2(totalBoxCostFen / 100),
      missingCostCount,
      unshippedWxCount,
      unshippedWxGrossYuan: round2(unshippedWxGrossFen / 100)
    }
  };
}

function prevMonthKey(monthKey) {
  const normalized = normalizeMonthKey(monthKey) || currentBjtMonth();
  const [y, m] = normalized.split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * 月度三表总账勾稽：一屏对平
 * 1) 微信现金流（收付实现制：会员充值 + 微信直付 - 微信退款 - 手续费）
 * 2) 会员储值负债变动（期初余额 + 本期增额 - 本期余额净消费 = 期末余额）
 * 3) 权责经营营收（微信直付 + 会员余额消费 + 线下手动单 - 全部退款）
 */
function buildMonthlyReconciliationSummary({
  members = [],
  wallets = [],
  recharges = [],
  ledger = [],
  orders = [],
  reservations = [],
  signups = [],
  teaProducts = [],
  drinks = [],
  giftBoxPlans = [],
  overrides = [],
  month = "",
  wechatFeeRatePercent = 0.54
} = {}) {
  const targetMonth = normalizeMonthKey(month) || currentBjtMonth();
  const prevMonth = prevMonthKey(targetMonth);
  const bounds = monthBoundsMs(targetMonth);

  // 1. 微信现金流（支付日口径 & 预计到账日口径同时生成，消除跨月困惑）
  const cashPaid = buildWechatCashbookReport({
    members, recharges, orders, reservations, signups,
    teaProducts, drinks, giftBoxPlans, overrides,
    month: targetMonth, dateField: "paid", openingBalanceYuan: 0, wechatFeeRatePercent
  });
  const cashSettlement = buildWechatCashbookReport({
    members, recharges, orders, reservations, signups,
    teaProducts, drinks, giftBoxPlans, overrides,
    month: targetMonth, dateField: "settlement", openingBalanceYuan: 0, wechatFeeRatePercent
  });

  let rechargeGrossYuan = 0;
  let directConsumeGrossYuan = 0;
  let wechatRechargeRefundGrossYuan = 0;
  let wechatConsumeRefundGrossYuan = 0;
  cashPaid.rows.forEach((row) => {
    if (row.sourceType === "recharge") {
      rechargeGrossYuan = round2(rechargeGrossYuan + num(row.grossYuan));
    } else if (row.sourceType === "refund") {
      if (String(row.overrideKey || "").startsWith("refund_recharge:")) {
        wechatRechargeRefundGrossYuan = round2(wechatRechargeRefundGrossYuan + num(row.refundGrossYuan));
      } else {
        wechatConsumeRefundGrossYuan = round2(wechatConsumeRefundGrossYuan + num(row.refundGrossYuan));
      }
    } else {
      directConsumeGrossYuan = round2(directConsumeGrossYuan + num(row.grossYuan));
    }
  });
  const wechatRefundGrossYuan = round2(wechatRechargeRefundGrossYuan + wechatConsumeRefundGrossYuan);
  const wechatTotalGrossInYuan = round2(rechargeGrossYuan + directConsumeGrossYuan);
  const wechatNetCashPaidYuan = round2(cashPaid.summary.totalIncomeYuan - cashPaid.summary.totalExpenseYuan);
  const wechatNetCashSettlementYuan = round2(cashSettlement.summary.totalIncomeYuan - cashSettlement.summary.totalExpenseYuan);

  // 2. 会员储值负债变动（同时拉 prevMonth 与 targetMonth，精确拿期初余额）
  const memberRep = buildMemberFinanceReport({
    members, wallets, recharges, ledger, orders, reservations, signups,
    teaProducts, drinks, giftBoxPlans, overrides,
    startMonth: prevMonth, endMonth: targetMonth
  });
  const prevTotals = (memberRep.monthTotals && memberRep.monthTotals[prevMonth]) || {};
  const curTotals = (memberRep.monthTotals && memberRep.monthTotals[targetMonth]) || {};
  const targetDiffs = (memberRep.reconciliationDiffs || []).filter((d) => d.month === targetMonth);

  // 拆出余额消费毛额与余额退款
  let balanceConsumeGrossYuan = 0;
  let balanceRefundYuan = 0;
  (memberRep.members || []).forEach((m) => {
    const md = m.months && m.months[targetMonth];
    if (!md) return;
    (md.consumptions || []).forEach((c) => {
      if (c.sourceType === "refund" || num(c.amount) < 0) {
        balanceRefundYuan = round2(balanceRefundYuan + Math.abs(num(c.amount)));
      } else {
        balanceConsumeGrossYuan = round2(balanceConsumeGrossYuan + num(c.amount));
      }
    });
  });
  const balanceConsumeNetYuan = round2(balanceConsumeGrossYuan - balanceRefundYuan);

  // 3. 线下/手动单（排除 wechat 与 balance）
  let manualGrossYuan = 0;
  let manualRefundYuan = 0;
  const inMonth = (val) => {
    const t = toMs(val);
    return t >= bounds.startMs && t <= bounds.endMs;
  };
  const collectManual = (list, totalFn) => {
    (list || []).forEach((rec) => {
      if (!rec || !hasBeenPaid(rec)) return;
      const mode = String(rec.payMode || "").toLowerCase();
      if (mode === "wechat" || mode === "balance") return;
      if (rec.transactionId) return;
      const total = round2(totalFn(rec));
      if (total <= 0) return;
      if (inMonth(rec.paidAt || rec.createdAt)) {
        manualGrossYuan = round2(manualGrossYuan + total);
      }
      if (hasSucceededRefund(rec, total) && inMonth(rec.refundedAt || rec.updatedAt || rec.paidAt)) {
        manualRefundYuan = round2(manualRefundYuan + resolveRefundAmountYuan(rec, total));
      }
    });
  };
  collectManual(orders, (o) => num(o.total));
  collectManual(reservations, (r) => num(r.total || r.price));
  collectManual(signups, (s) => num(s.total || s.price));

  const wechatDirectNetYuan = round2(directConsumeGrossYuan - wechatConsumeRefundGrossYuan);
  const manualNetYuan = round2(manualGrossYuan - manualRefundYuan);
  const totalGrossRevenueYuan = round2(directConsumeGrossYuan + balanceConsumeGrossYuan + manualGrossYuan);
  const totalConsumeRefundYuan = round2(wechatConsumeRefundGrossYuan + balanceRefundYuan + manualRefundYuan);
  const netRevenueYuan = round2(totalGrossRevenueYuan - totalConsumeRefundYuan);

  const teaCostYuan = round2(num(cashPaid.summary.totalTeaCostYuan) + num(curTotals.teaCostTotal));
  const boxCostYuan = round2(num(cashPaid.summary.totalBoxCostYuan) + num(curTotals.boxCostTotal));
  const totalCostYuan = round2(teaCostYuan + boxCostYuan);
  const missingCostCount = Number(cashPaid.summary.missingCostCount || 0) + Number(curTotals.missingCostCount || 0);
  const estimatedGrossProfitYuan = round2(netRevenueYuan - totalCostYuan);

  const cashBridgeDiff = round2(
    (wechatTotalGrossInYuan - wechatRefundGrossYuan) - (wechatNetCashPaidYuan + num(cashPaid.summary.totalFeeYuan))
  );
  const walletExpectedClose = round2(num(prevTotals.endBalanceTotal) + num(curTotals.actualCredit) - num(curTotals.consumptionTotal));
  const walletCloseDiff = round2(num(curTotals.endBalanceTotal) - walletExpectedClose);
  const revenueBridgeDiff = round2((wechatDirectNetYuan + balanceConsumeNetYuan + manualNetYuan) - netRevenueYuan);

  return {
    month: targetMonth,
    prevMonth,
    feeRatePercent: cashPaid.feeRatePercent,
    wechatCash: {
      rechargeGrossYuan,
      directConsumeGrossYuan,
      totalGrossInYuan: wechatTotalGrossInYuan,
      rechargeRefundGrossYuan: wechatRechargeRefundGrossYuan,
      consumeRefundGrossYuan: wechatConsumeRefundGrossYuan,
      totalRefundGrossYuan: wechatRefundGrossYuan,
      feeNetYuan: cashPaid.summary.totalFeeYuan,
      netCashPaidYuan: wechatNetCashPaidYuan,
      netCashSettlementYuan: wechatNetCashSettlementYuan,
      settlementTimingDiffYuan: round2(wechatNetCashSettlementYuan - wechatNetCashPaidYuan),
      potentialFrozenCount: cashPaid.summary.unshippedWxCount,
      potentialFrozenYuan: cashPaid.summary.unshippedWxGrossYuan,
      paidCount: cashPaid.summary.count,
      settlementCount: cashSettlement.summary.count
    },
    memberLiability: {
      openingBalanceYuan: round2(prevTotals.endBalanceTotal || 0),
      openingPrincipalYuan: round2(prevTotals.endPrincipalTotal || 0),
      openingBonusYuan: round2(prevTotals.endBonusTotal || 0),
      rechargePrincipalYuan: round2(curTotals.rechargePrincipal || 0),
      actualCreditYuan: round2(curTotals.actualCredit || 0),
      balanceConsumeGrossYuan,
      balanceRefundYuan,
      balanceConsumeNetYuan,
      closingBalanceYuan: round2(curTotals.endBalanceTotal || 0),
      closingPrincipalYuan: round2(curTotals.endPrincipalTotal || 0),
      closingBonusYuan: round2(curTotals.endBonusTotal || 0),
      reconciliationDiffCount: targetDiffs.length,
      reconciliationDiffTotal: round2(curTotals.reconciliationDiffTotal || 0),
      reconciliationDiffs: targetDiffs
    },
    accrualRevenue: {
      wechatDirectGrossYuan: directConsumeGrossYuan,
      wechatConsumeRefundYuan: wechatConsumeRefundGrossYuan,
      wechatDirectNetYuan,
      balanceConsumeGrossYuan,
      balanceRefundYuan,
      balanceConsumeNetYuan,
      manualGrossYuan,
      manualRefundYuan,
      manualNetYuan,
      totalGrossRevenueYuan,
      totalRefundYuan: totalConsumeRefundYuan,
      netRevenueYuan,
      teaCostYuan,
      boxCostYuan,
      totalCostYuan,
      estimatedGrossProfitYuan,
      missingCostCount
    },
    checks: {
      walletBalanced: targetDiffs.length === 0 && Math.abs(walletCloseDiff) < 0.02,
      walletCloseDiff,
      cashBridgeBalanced: Math.abs(cashBridgeDiff) < 0.05,
      cashBridgeDiff,
      revenueBridgeBalanced: Math.abs(revenueBridgeDiff) < 0.02,
      revenueBridgeDiff
    }
  };
}

module.exports = {
  buildMemberFinanceReport,
  buildWechatCashbookReport,
  buildMonthlyReconciliationSummary,
  estimateSettlement,
  computeMemberBalanceAt,
  resolveOrderCosts,
  formatOrderItemsSummary,
  monthRangeList,
  monthBoundsMs
};
