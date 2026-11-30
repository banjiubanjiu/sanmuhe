const DEFAULT_RANGE_DAYS = 30;
const ALLOWED_RANGE_DAYS = new Set([7, 30, 90]);
const BJT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PAID_STATUSES = new Set(["paid", "partial_refunded", "refunded", "refunding", "paid_retained"]);

function normalizeRangeDays(value) {
  const days = Number(value);
  return ALLOWED_RANGE_DAYS.has(days) ? days : DEFAULT_RANGE_DAYS;
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value.$date) return toDate(value.$date);
  if (value.seconds) return new Date(Number(value.seconds) * 1000);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 统一按北京时间（UTC+8）输出 YYYY-MM-DD，避免 CloudBase UTC 容器早间 00:00-07:59 错位一天 */
function dateKey(value) {
  const date = toDate(value);
  if (!date) return "";
  const shifted = new Date(date.getTime() + BJT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDate(value, offset) {
  const date = toDate(value) || new Date();
  return new Date(date.getTime() + offset * DAY_MS);
}

function number(value) {
  return Math.max(0, Number(value) || 0);
}

function roundMoney(value) {
  const rounded = Math.round(number(value) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundRate(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

function orderDate(record = {}) {
  return record.paidAt || record.payAt || record.paymentAt || record.createdAt;
}

function refundDate(record = {}) {
  return record.refundedAt || record.updatedAt || orderDate(record);
}

function isPaidOrder(order = {}) {
  const payStatus = String(order.payStatus || "").toLowerCase();
  const status = String(order.status || "");
  return Boolean(order.transactionId)
    || PAID_STATUSES.has(payStatus)
    || ["已付款", "制作中", "待发货", "待自提", "已发货", "已完成", "已退款"].includes(status);
}

function reservationTotal(res = {}) {
  return number(res.total != null ? res.total : res.price);
}

function isPaidReservation(res = {}) {
  if (!res || reservationTotal(res) <= 0) return false;
  const payStatus = String(res.payStatus || "").toLowerCase();
  const status = String(res.status || "");
  return Boolean(res.transactionId)
    || PAID_STATUSES.has(payStatus)
    || ["已确认", "已完成", "未到店", "已退款"].includes(status);
}

function signupTotal(signup = {}) {
  return number(signup.total != null ? signup.total : signup.price);
}

function isPaidSignup(signup = {}) {
  if (!signup || signupTotal(signup) <= 0) return false;
  const payStatus = String(signup.payStatus || "").toLowerCase();
  return Boolean(signup.transactionId) || PAID_STATUSES.has(payStatus);
}

function recordRefund(record = {}, totalAmount = 0) {
  const explicit = Math.max(
    number(record.refundAmount),
    number(record.refundAmountYuan),
    number(record.cancelRefundAmount),
    number(record.refundedAmount),
    number(record.refundAmountFen) / 100
  );
  if (explicit > 0) {
    return Math.min(totalAmount, explicit);
  }
  const payStatus = String(record.payStatus || "").toLowerCase();
  const refundStatus = String(record.refundStatus || "").toLowerCase();
  const status = String(record.status || "");
  if (payStatus === "refunded" || refundStatus === "success" || status.includes("已退款")) {
    return totalAmount;
  }
  return 0;
}

function orderRefund(order = {}) {
  return recordRefund(order, number(order.total));
}

function orderChannel(order = {}) {
  const raw = String(order.bizType || order.orderBizType || order.channel || "").toLowerCase();
  const source = String(order.source || "").toLowerCase();
  const delivery = String(order.deliveryMethod || "").toLowerCase();
  const hasDrinkItem = (Array.isArray(order.items) ? order.items : []).some((item) => item.type === "drink");
  if (["dinein", "dine-in", "onsite"].includes(raw) || delivery === "onsite" || /dinein|onsite|tea-menu/.test(source) || hasDrinkItem) {
    return { key: "dinein", name: "堂饮茶单" };
  }
  if (["retail", "mall", "shop"].includes(raw) || /retail|shop|mall/.test(source)) {
    return { key: "retail", name: "零售茶品" };
  }
  return { key: "other", name: "其他订单" };
}

function itemCategory(item = {}, order = {}) {
  const channel = orderChannel(order);
  if (channel.key === "dinein" || item.type === "drink") return "堂饮";
  return "零售";
}

function inPeriod(value, startDate, endDate) {
  const key = dateKey(value);
  return Boolean(key && key >= startDate && key <= endDate);
}

function isCancelled(record = {}) {
  return /^(已取消|cancelled|canceled)$/i.test(String(record.status || "").trim());
}

function percentageChange(current, previous) {
  const currentValue = Number(current) || 0;
  const previousValue = Number(previous) || 0;
  if (previousValue === 0) return currentValue === 0 ? 0 : null;
  return roundRate(((currentValue - previousValue) / previousValue) * 100);
}

function summarizePeriod({ orders, reservations, signups, startDate, endDate }) {
  const paidOrders = orders.filter((order) => isPaidOrder(order) && inPeriod(orderDate(order), startDate, endDate));
  const paidReservations = reservations.filter((item) => isPaidReservation(item) && inPeriod(orderDate(item), startDate, endDate));
  const paidSignups = signups.filter((item) => isPaidSignup(item) && inPeriod(orderDate(item), startDate, endDate));

  const activeReservations = reservations.filter((item) => !isCancelled(item) && inPeriod(item.createdAt, startDate, endDate));
  const activeSignups = signups.filter((item) => !isCancelled(item) && inPeriod(item.createdAt, startDate, endDate));

  const orderGross = roundMoney(paidOrders.reduce((sum, order) => sum + number(order.total), 0));
  const reservationGross = roundMoney(paidReservations.reduce((sum, item) => sum + reservationTotal(item), 0));
  const signupGross = roundMoney(paidSignups.reduce((sum, item) => sum + signupTotal(item), 0));
  const grossRevenue = roundMoney(orderGross + reservationGross + signupGross);

  // 退款按实际退款日期归属当期，避免跨期退款改写已关闭周期的历史趋势
  const orderRefunds = orders
    .filter((order) => isPaidOrder(order) && orderRefund(order) > 0 && inPeriod(refundDate(order), startDate, endDate))
    .reduce((sum, order) => sum + orderRefund(order), 0);
  const reservationRefunds = reservations
    .filter((item) => isPaidReservation(item) && recordRefund(item, reservationTotal(item)) > 0 && inPeriod(refundDate(item), startDate, endDate))
    .reduce((sum, item) => sum + recordRefund(item, reservationTotal(item)), 0);
  const signupRefunds = signups
    .filter((item) => isPaidSignup(item) && recordRefund(item, signupTotal(item)) > 0 && inPeriod(refundDate(item), startDate, endDate))
    .reduce((sum, item) => sum + recordRefund(item, signupTotal(item)), 0);

  const refunds = roundMoney(orderRefunds + reservationRefunds + signupRefunds);
  const revenue = roundMoney(Math.max(0, grossRevenue - refunds));
  const completedOrders = paidOrders.filter((order) => String(order.status || "") === "已完成").length;

  return {
    paidOrders,
    paidReservations,
    paidSignups,
    summary: {
      revenue,
      grossRevenue,
      orderGrossRevenue: orderGross,
      reservationGrossRevenue: reservationGross,
      signupGrossRevenue: signupGross,
      refunds,
      orders: paidOrders.length,
      averageOrder: paidOrders.length ? roundMoney(orderGross / paidOrders.length) : 0,
      reservations: activeReservations.length,
      signups: activeSignups.length,
      refundRate: grossRevenue ? roundRate((refunds / grossRevenue) * 100) : 0,
      completionRate: paidOrders.length ? roundRate((completedOrders / paidOrders.length) * 100) : 0
    }
  };
}

function buildAnalytics({ orders = [], reservations = [], signups = [], rangeDays, now = new Date(), readLimit = 3000 }) {
  const days = normalizeRangeDays(rangeDays);
  const endDate = dateKey(now);
  const startDate = dateKey(shiftDate(now, -(days - 1)));
  const previousEndDate = dateKey(shiftDate(now, -days));
  const previousStartDate = dateKey(shiftDate(now, -(days * 2 - 1)));
  const current = summarizePeriod({ orders, reservations, signups, startDate, endDate });
  const previous = summarizePeriod({ orders, reservations, signups, startDate: previousStartDate, endDate: previousEndDate });

  const trendBucket = {};
  for (let offset = -(days - 1); offset <= 0; offset += 1) {
    const key = dateKey(shiftDate(now, offset));
    trendBucket[key] = { date: key, amount: 0, grossRevenue: 0, refunds: 0, orders: 0 };
  }

  const channelBucket = {};
  const addChannel = (key, name, gross) => {
    if (!channelBucket[key]) {
      channelBucket[key] = { key, name, amount: 0, orders: 0 };
    }
    channelBucket[key].amount += gross;
    channelBucket[key].orders += 1;
  };

  const topItems = {};
  let itemsGrossTotal = 0;

  // 1. 订单营收与商品排行
  current.paidOrders.forEach((order) => {
    const day = dateKey(orderDate(order));
    const gross = number(order.total);
    if (trendBucket[day]) {
      trendBucket[day].grossRevenue += gross;
      trendBucket[day].orders += 1;
    }

    const channel = orderChannel(order);
    addChannel(channel.key, channel.name, gross);

    (Array.isArray(order.items) ? order.items : []).forEach((item) => {
      const name = String(item.name || item.title || "未命名项目").trim() || "未命名项目";
      const type = itemCategory(item, order);
      const key = `${type}:${name}`;
      const lineAmt = number(item.lineTotal || number(item.price) * number(item.quantity));
      if (!topItems[key]) topItems[key] = { name, type, amount: 0, count: 0 };
      topItems[key].amount += lineAmt;
      topItems[key].count += number(item.quantity || 1);
      itemsGrossTotal += lineAmt;
    });
  });

  // 2. 茶室预约营收
  current.paidReservations.forEach((res) => {
    const day = dateKey(orderDate(res));
    const gross = reservationTotal(res);
    if (trendBucket[day]) {
      trendBucket[day].grossRevenue += gross;
    }
    addChannel("reservation", "茶室预约", gross);
  });

  // 3. 茶事活动报名营收
  current.paidSignups.forEach((signup) => {
    const day = dateKey(orderDate(signup));
    const gross = signupTotal(signup);
    if (trendBucket[day]) {
      trendBucket[day].grossRevenue += gross;
    }
    addChannel("event", "茶事活动", gross);
  });

  // 4. 按实际退款日期扣减趋势中的退款额
  const applyRefundToTrend = (list, isPaidFn, totalFn) => {
    list.forEach((rec) => {
      if (!isPaidFn(rec)) return;
      const refund = recordRefund(rec, totalFn(rec));
      if (refund <= 0) return;
      const day = dateKey(refundDate(rec));
      if (trendBucket[day]) {
        trendBucket[day].refunds += refund;
      }
    });
  };
  applyRefundToTrend(orders, isPaidOrder, (o) => number(o.total));
  applyRefundToTrend(reservations, isPaidReservation, reservationTotal);
  applyRefundToTrend(signups, isPaidSignup, signupTotal);

  const grossTotal = current.summary.grossRevenue;
  const channels = Object.values(channelBucket)
    .map((item) => ({
      ...item,
      amount: roundMoney(item.amount),
      share: grossTotal ? roundRate((item.amount / grossTotal) * 100) : 0
    }))
    .sort((a, b) => b.amount - a.amount);

  const itemShareBase = itemsGrossTotal > 0 ? itemsGrossTotal : grossTotal;
  const rankedItems = Object.values(topItems)
    .map((item) => ({
      ...item,
      amount: roundMoney(item.amount),
      share: itemShareBase ? roundRate((item.amount / itemShareBase) * 100) : 0
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10)
    .map((item, index) => ({ ...item, rank: index + 1 }));

  const comparableKeys = ["revenue", "grossRevenue", "refunds", "orders", "averageOrder", "reservations", "signups"];
  const comparison = comparableKeys.reduce((result, key) => {
    result[key] = percentageChange(current.summary[key], previous.summary[key]);
    return result;
  }, {});

  return {
    summary: current.summary,
    previous: previous.summary,
    comparison,
    trend: Object.values(trendBucket).map((item) => {
      const gross = roundMoney(item.grossRevenue);
      const ref = roundMoney(item.refunds);
      return {
        ...item,
        amount: roundMoney(Math.max(0, gross - ref)),
        grossRevenue: gross,
        refunds: ref,
        label: item.date.slice(5).replace("-", "/")
      };
    }),
    channels,
    topItems: rankedItems,
    scope: {
      days,
      startDate,
      endDate,
      previousStartDate,
      previousEndDate,
      readLimit,
      ordersRead: orders.length,
      reservationsRead: reservations.length,
      signupsRead: signups.length,
      limited: orders.length >= readLimit || reservations.length >= readLimit || signups.length >= readLimit,
      revenueBasis: "按北京时间支付日期归属订单/茶室/活动营收，退款按实际退款日扣减；净收入为总营收减退款"
    },
    generatedAt: new Date().toISOString()
  };
}

module.exports = {
  buildAnalytics,
  normalizeRangeDays,
  dateKey
};
