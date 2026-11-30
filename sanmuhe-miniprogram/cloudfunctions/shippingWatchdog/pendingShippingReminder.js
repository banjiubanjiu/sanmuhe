const { randomBytes } = require("crypto");

const HOUR = 60 * 60 * 1000;
const FIRST_REMINDER_DELAY = 12 * HOUR;
const REMINDER_INTERVAL = 24 * HOUR;
const LEASE_DURATION = 2 * 60 * 1000;
const PAGE_SIZE = 5;
const CLOSED_AFTER_SALE = ["", "已拒绝", "已关闭"];
const DEFAULT_ADMIN_PANEL_URL = "https://cloudbase-d2gq023qn50e9d82f-1458290161.tcloudbaseapp.com";

function buildQuickShipUrl(orderNo) {
  const no = compact(orderNo, 64);
  if (!no) return "";
  const base = String(process.env.ADMIN_PANEL_URL || DEFAULT_ADMIN_PANEL_URL).trim().replace(/\/+$/, "");
  return `${base}/?quickShip=${encodeURIComponent(no)}`;
}

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 7) return digits;
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

function timeMs(value) {
  if (value == null || value === "") return 0;
  if (value instanceof Date) return value.getTime();
  if (value.$date != null) {
    const date = value.$date;
    return typeof date === "object" ? Number(date.$numberLong) : timeMs(date);
  }
  return typeof value === "number" ? value : Date.parse(value);
}

function isDue(order, now) {
  const paidAt = timeMs(order.paidAt);
  const sentAt = timeMs(order.shippingReminderSentAt);
  return order.deliveryMethod === "shipping" && order.status === "待发货" &&
    order.payStatus === "paid" && order.wxShippingSkip !== true &&
    CLOSED_AFTER_SALE.includes(order.afterSaleStatus || "") &&
    Number.isFinite(paidAt) && paidAt > 0 && now - paidAt >= FIRST_REMINDER_DELAY &&
    (!sentAt || now - sentAt >= REMINDER_INTERVAL);
}

function compact(value, maxLength) {
  return Array.from(String(value || "").replace(/\s+/g, " ").trim()).slice(0, maxLength).join("");
}

function messageFor(orders, now) {
  const lines = orders.map((order) => {
    const items = Array.isArray(order.items) ? order.items : [];
    const goods = compact(items.map((item) => `${item.name || "商品"}×${item.quantity || item.count || 1}`).join("、"), 24) || "商品待查看";
    const hours = Math.floor((now - timeMs(order.paidAt)) / HOUR);
    const receiver = [compact(order.consignee, 20), maskPhone(order.phone)].filter(Boolean).join(" ");
    const orderNo = compact(order.orderNo || order._id, 32);
    const amount = Number.isFinite(Number(order.total)) ? `¥${Number(order.total).toFixed(2)}` : "";
    const url = buildQuickShipUrl(order.orderNo);
    const parts = [
      `单号 ${orderNo}${amount ? `（${amount}）` : ""}`,
      `商品 ${goods}；已付款 ${hours} 小时`
    ];
    if (receiver) parts.push(`收件 ${receiver}`);
    if (url) parts.push(`一键录单号：${url}`);
    return parts.join("\n");
  });
  return `以下快递订单付款已满 12 小时，系统仍未录单号：\n${lines.join("\n\n")}\n\n点上方链接即可在手机直接填快递单号并同步微信（微信支付订单录入单号后才开始结算计时）。`;
}

/** 只提醒漏处理的订单，绝不替店员确认发货或上传虚构物流。 */
async function remindPendingShipments({ db, send, now = Date.now() }) {
  const _ = db.command;
  const report = { scanned: 0, due: 0, sent: 0, failed: 0, missingPaidAt: 0 };
  const state = db.collection("watchdog_state").doc("pending_shipping_cursor");
  let cursor = "";
  try {
    const result = await state.get();
    cursor = String(result.data && result.data.cursor || "");
  } catch (error) {
    // 首次运行尚无游标；后续读取订单/写入游标失败会向主任务报告。
  }
  const query = (afterId) => {
    const where = { deliveryMethod: "shipping", status: "待发货", payStatus: "paid", wxShippingSkip: _.neq(true) };
    if (afterId) where._id = _.gt(afterId);
    return db.collection("orders").where(where).orderBy("_id", "asc").limit(PAGE_SIZE).get();
  };
  let page = await query(cursor);
  if (cursor && !(page.data || []).length) page = await query("");
  const rows = page.data || [];
  const leases = [];
  report.scanned = rows.length;

  async function release(lease, delivered) {
    const data = { shippingReminderLeaseId: "", shippingReminderLeaseUntil: new Date(0) };
    if (delivered) {
      data.shippingReminderSentAt = db.serverDate();
      data.shippingReminderCount = _.inc(1);
    }
    const result = await db.collection("orders").where({
      _id: lease.order._id, shippingReminderLeaseId: lease.id
    }).update({ data });
    if (!Number(result.stats ? result.stats.updated : result.updated)) {
      throw new Error("待发货提醒状态已变化");
    }
  }

  try {
    for (const order of rows) {
      if (!Number.isFinite(timeMs(order.paidAt)) || timeMs(order.paidAt) <= 0) report.missingPaidAt += 1;
      if (!isDue(order, now)) continue;
      report.due += 1;
      const id = randomBytes(12).toString("hex");
      const result = await db.collection("orders").where({
        _id: order._id,
        deliveryMethod: "shipping",
        status: "待发货",
        payStatus: "paid",
        wxShippingSkip: _.neq(true),
        afterSaleStatus: order.afterSaleStatus === undefined ? _.exists(false) : order.afterSaleStatus,
        paidAt: order.paidAt,
        shippingReminderSentAt: _.exists(false).or(_.lte(new Date(now - REMINDER_INTERVAL))),
        shippingReminderLeaseUntil: _.exists(false).or(_.lte(new Date(now)))
      }).update({ data: {
        shippingReminderLeaseId: id,
        shippingReminderLeaseUntil: new Date(now + LEASE_DURATION)
      } });
      if (!Number(result.stats ? result.stats.updated : result.updated)) continue;
      leases.push({ order, id });
    }

    // 发货/售后可能在扫描之后发生；发送前再核对一次当前订单。
    const ready = [];
    for (const lease of leases) {
      const result = await db.collection("orders").doc(lease.order._id).get();
      if (result.data && result.data.shippingReminderLeaseId === lease.id && isDue(result.data, now)) {
        ready.push({ ...lease, order: result.data });
      }
    }
    const delivered = ready.length > 0 && await send(messageFor(ready.map((lease) => lease.order), now));
    report.sent = delivered ? ready.length : 0;
    report.failed = delivered ? 0 : ready.length;
    const readyIds = new Set(ready.map((lease) => lease.id));
    for (const lease of leases) await release(lease, delivered && readyIds.has(lease.id));
    leases.length = 0;
  } finally {
    // HTTP/数据库异常也要释放已取得的锁，失败发送不消耗每天一次的额度。
    for (const lease of leases) {
      try { await release(lease, false); } catch (error) { /* 锁到期后可恢复重试。 */ }
    }
  }

  // 发送失败保持原游标，下次定时任务重试；成功/无需提醒则继续翻页。
  if (!report.failed) {
    await state.set({ data: {
      cursor: rows.length === PAGE_SIZE ? String(rows[rows.length - 1]._id) : "",
      updatedAt: db.serverDate()
    } });
  }
  return report;
}

module.exports = { remindPendingShipments };
