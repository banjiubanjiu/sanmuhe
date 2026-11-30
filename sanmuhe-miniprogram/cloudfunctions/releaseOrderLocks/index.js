const cloud = require("wx-server-sdk");

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = cloud.database();
const _ = db.command;

/** 已发货后自动确认收货天数（默认 15，行业常见 7～15） */
const AUTO_CONFIRM_SHIPPED_DAYS = Math.max(
  1,
  Math.min(60, Number(process.env.AUTO_CONFIRM_SHIPPED_DAYS || 15))
);

/**
 * 茶室预约：结束时间后宽限 N 分钟仍为「已确认」→ 自动标「已完成」
 * 默认 60 分钟；可用环境变量或 store_settings.reservationAutoCompleteGraceMinutes 覆盖
 */
const RESERVATION_AUTO_COMPLETE_GRACE_MINUTES_FALLBACK = Math.max(
  0,
  Math.min(24 * 60, Number(process.env.RESERVATION_AUTO_COMPLETE_GRACE_MINUTES || 60))
);

async function ensureCollection(name) {
  try {
    await db.createCollection(name);
  } catch (error) {
    // Existing collections are expected after first setup.
  }
}

function inventorySnapshot(item = {}) {
  return {
    stock: Math.max(0, Number(item.stock) || 0),
    lockedStock: Math.max(0, Number(item.lockedStock) || 0),
    soldStock: Math.max(0, Number(item.soldStock) || 0)
  };
}

/** 兼容 wx-server-sdk：update 结果可能是 stats.updated 或 updated */
function dbUpdatedCount(result) {
  if (!result) {
    return 0;
  }
  if (result.stats && result.stats.updated != null) {
    return Number(result.stats.updated) || 0;
  }
  if (result.updated != null) {
    return Number(result.updated) || 0;
  }
  return 0;
}

async function writeInventoryLog(entry = {}) {
  try {
    await ensureCollection("inventory_logs");
    await db.collection("inventory_logs").add({
      data: Object.assign({
        collection: "",
        docId: "",
        itemId: "",
        itemName: "",
        type: "",
        quantity: 0,
        beforeStock: null,
        afterStock: null,
        beforeLockedStock: null,
        afterLockedStock: null,
        beforeSoldStock: null,
        afterSoldStock: null,
        orderNo: "",
        operator: "system",
        note: "",
        createdAt: db.serverDate()
      }, entry)
    });
  } catch (error) {
    // Timeout release should not be blocked by operation log writes.
  }
}

async function releaseInventory(locks, orderNo) {
  for (const lock of locks || []) {
    if (!lock.docId || lock.quantity <= 0) {
      continue;
    }
    try {
      const latest = await db.collection(lock.collection).doc(lock.docId).get();
      const before = inventorySnapshot(latest.data || {});
      await db.collection(lock.collection).doc(lock.docId).update({
        data: {
          lockedStock: _.inc(-lock.quantity),
          updatedAt: db.serverDate()
        }
      });
      await writeInventoryLog({
        collection: lock.collection,
        docId: lock.docId,
        itemId: lock.id || "",
        itemName: lock.name || "",
        type: "timeout_release",
        quantity: lock.quantity,
        beforeStock: before.stock,
        afterStock: before.stock,
        beforeLockedStock: before.lockedStock,
        afterLockedStock: Math.max(0, before.lockedStock - lock.quantity),
        beforeSoldStock: before.soldStock,
        afterSoldStock: before.soldStock,
        orderNo,
        operator: "releaseOrderLocks",
        note: "支付超时释放库存"
      });
    } catch (error) {
      // Continue releasing the remaining locks.
    }
  }
}

async function releaseUserCoupon(coupon) {
  if (!coupon || !coupon.userCouponId) {
    return;
  }
  try {
    await db.collection("user_coupons").doc(coupon.userCouponId).update({
      data: {
        status: "可使用",
        lockedOrderNo: "",
        lockedUntil: null,
        discount: 0,
        updatedAt: db.serverDate()
      }
    });
  } catch (error) {
    // Continue releasing other order resources.
  }
}

async function releaseExpiredReservations() {
  await ensureCollection("reservations");

  const result = await db.collection("reservations").where({
    status: "待支付",
    payStatus: "pending",
    lockedUntil: _.lte(new Date())
  }).limit(100).get();

  const expiredReservations = result.data || [];
  let released = 0;

  for (const reservation of expiredReservations) {
    const claim = await db.collection("reservations").where({
      _id: reservation._id,
      status: "待支付",
      payStatus: "pending"
    }).update({
      data: {
        status: "已取消",
        payStatus: "expired",
        cancellationReason: "支付超时",
        updatedAt: db.serverDate()
      }
    });

    if (dbUpdatedCount(claim) === 0) {
      continue;
    }
    released += 1;
  }

  return {
    scanned: expiredReservations.length,
    released
  };
}

async function releaseExpiredEventSignups() {
  await Promise.all([ensureCollection("event_signups"), ensureCollection("events")]);

  const result = await db.collection("event_signups").where({
    status: "待支付",
    payStatus: "pending",
    lockedUntil: _.lte(new Date())
  }).limit(100).get();

  const expiredSignups = result.data || [];
  let released = 0;

  for (const signup of expiredSignups) {
    const claim = await db.collection("event_signups").where({
      _id: signup._id,
      status: "待支付",
      payStatus: "pending"
    }).update({
      data: {
        status: "已取消",
        payStatus: "expired",
        cancelReason: "支付超时，名额已释放",
        updatedAt: db.serverDate()
      }
    });

    if (dbUpdatedCount(claim) === 0) {
      continue;
    }

    if (signup.eventId) {
      try {
        const evRes = await db.collection("events").where({ id: signup.eventId }).limit(1).get();
        const ev = evRes.data && evRes.data[0];
        if (ev && ev._id) {
          const curSigned = Math.max(0, Number(ev.signed || 0));
          const quota = Math.max(0, Number(ev.quota || 0));
          const patch = {
            signed: curSigned > 0 ? _.inc(-1) : 0,
            updatedAt: db.serverDate()
          };
          if (ev.status === "已满" && (quota === 0 || curSigned - 1 < quota)) {
            patch.status = "报名中";
          }
          await db.collection("events").doc(ev._id).update({ data: patch });
        }
      } catch (error) {
        // continue releasing other signups
      }
    }
    released += 1;
  }

  return {
    scanned: expiredSignups.length,
    released
  };
}

function cleanText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

function toMinutes(hhmm) {
  const parts = String(hhmm || "").split(":");
  const hour = Number(parts[0]);
  const minute = Number(parts[1]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return NaN;
  }
  return hour * 60 + minute;
}

function fromMinutes(total) {
  const safe = Math.max(0, Number(total) || 0);
  const hour = Math.floor(safe / 60);
  const minute = safe % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * 预约结束时刻（Asia/Shanghai）
 * 优先 endTime；否则 time + durationMinutes（默认 120）
 */
function getReservationEndMs(reservation = {}) {
  const day = cleanText(reservation.day, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return NaN;
  }
  let end = cleanText(reservation.endTime, 12);
  if (!end) {
    const start = cleanText(reservation.time, 12);
    const duration = Math.max(30, Number(reservation.durationMinutes) || 120);
    if (!/^\d{1,2}:\d{2}$/.test(start)) {
      return NaN;
    }
    end = fromMinutes(toMinutes(start) + duration);
  }
  if (!/^\d{1,2}:\d{2}$/.test(end)) {
    return NaN;
  }
  const endMs = new Date(`${day}T${end.padStart(5, "0")}:00+08:00`).getTime();
  return Number.isFinite(endMs) ? endMs : NaN;
}

async function loadReservationAutoCompleteGraceMinutes() {
  try {
    const result = await db.collection("store_settings").where({ key: "store" }).limit(1).get();
    const row = result.data && result.data[0] ? result.data[0] : null;
    const fromSettings = Number(row && row.reservationAutoCompleteGraceMinutes);
    if (Number.isFinite(fromSettings) && fromSettings >= 0) {
      return Math.max(0, Math.min(24 * 60, fromSettings));
    }
  } catch (error) {
    // fall through
  }
  return RESERVATION_AUTO_COMPLETE_GRACE_MINUTES_FALLBACK;
}

/**
 * P1：已确认预约过「结束时间 + 宽限」后自动标已完成
 * - 不碰支付状态（预付已闭环）
 * - 未到店仍由店员人工标记
 * - 宽限默认 60 分钟，避免拖堂/迟到被误切
 */
async function autoCompletePastReservations() {
  await ensureCollection("reservations");
  const graceMinutes = await loadReservationAutoCompleteGraceMinutes();
  const nowMs = Date.now();
  const cutoffMs = nowMs - graceMinutes * 60 * 1000;

  // 单店体量小：扫「已确认」在内存按结束时间过滤
  const result = await db.collection("reservations").where({
    status: "已确认"
  }).limit(100).get();

  const rows = result.data || [];
  let completed = 0;
  let skipped = 0;

  for (const reservation of rows) {
    const endMs = getReservationEndMs(reservation);
    if (!Number.isFinite(endMs)) {
      skipped += 1;
      continue;
    }
    // 结束时间 + 宽限 仍未到 → 跳过
    if (endMs > cutoffMs) {
      skipped += 1;
      continue;
    }

    const claim = await db.collection("reservations").where({
      _id: reservation._id,
      status: "已确认"
    }).update({
      data: {
        status: "已完成",
        completedAt: db.serverDate(),
        completedBy: "system_auto",
        autoCompleted: true,
        autoCompleteGraceMinutes: graceMinutes,
        adminNote: cleanTextAppend(
          reservation.adminNote,
          `系统在预约结束后 ${graceMinutes} 分钟自动标记服务完成`
        ),
        updatedAt: db.serverDate()
      }
    });

    if (dbUpdatedCount(claim) > 0) {
      completed += 1;
    }
  }

  return {
    scanned: rows.length,
    completed,
    skipped,
    graceMinutes
  };
}

/**
 * 快递「已发货」超过 N 天仍未确认收货 → 自动完成
 * 以 shippedAt 为准；无 shippedAt 时用 updatedAt 兜底
 */
async function autoConfirmShippedOrders() {
  await ensureCollection("orders");
  const deadline = new Date(Date.now() - AUTO_CONFIRM_SHIPPED_DAYS * 24 * 60 * 60 * 1000);

  // 先按 shippedAt 捞
  let rows = [];
  try {
    const byShipped = await db.collection("orders").where({
      status: "已发货",
      deliveryMethod: "shipping",
      shippedAt: _.lte(deadline)
    }).limit(50).get();
    rows = byShipped.data || [];
  } catch (error) {
    rows = [];
  }

  // 兼容历史单无 shippedAt：用 updatedAt
  if (rows.length < 50) {
    try {
      const byUpdated = await db.collection("orders").where({
        status: "已发货",
        deliveryMethod: "shipping",
        shippedAt: _.exists(false),
        updatedAt: _.lte(deadline)
      }).limit(50 - rows.length).get();
      rows = rows.concat(byUpdated.data || []);
    } catch (error) {
      // ignore
    }
  }

  let confirmed = 0;
  for (const order of rows) {
    const claim = await db.collection("orders").where({
      _id: order._id,
      status: "已发货"
    }).update({
      data: {
        status: "已完成",
        fulfillmentStatus: "delivered",
        completedBy: "system_auto",
        completedAt: db.serverDate(),
        autoConfirmed: true,
        autoConfirmDays: AUTO_CONFIRM_SHIPPED_DAYS,
        cancelReason: "",
        adminNote: cleanTextAppend(
          order.adminNote,
          `系统在发货 ${AUTO_CONFIRM_SHIPPED_DAYS} 天后自动确认收货`
        ),
        updatedAt: db.serverDate()
      }
    });
    if (dbUpdatedCount(claim) > 0) {
      confirmed += 1;
    }
  }

  return {
    scanned: rows.length,
    confirmed,
    days: AUTO_CONFIRM_SHIPPED_DAYS
  };
}

function cleanTextAppend(existing, note) {
  const base = String(existing || "").trim();
  const add = String(note || "").trim();
  if (!add) {
    return base;
  }
  if (!base) {
    return add.slice(0, 300);
  }
  if (base.indexOf(add) >= 0) {
    return base.slice(0, 300);
  }
  return `${base}；${add}`.slice(0, 300);
}

exports.main = async (event = {}) => {
  if (event.action === "health") {
    return {
      ok: true,
      name: "releaseOrderLocks",
      autoConfirmShippedDays: AUTO_CONFIRM_SHIPPED_DAYS,
      reservationAutoCompleteGraceMinutes: RESERVATION_AUTO_COMPLETE_GRACE_MINUTES_FALLBACK
    };
  }

  await ensureCollection("orders");

  const result = await db.collection("orders").where({
    status: "待支付",
    payStatus: "pending",
    lockReleased: _.neq(true),
    lockedUntil: _.lte(new Date())
  }).limit(100).get();

  const expiredOrders = result.data || [];
  let released = 0;

  for (const order of expiredOrders) {
    const claim = await db.collection("orders").where({
      _id: order._id,
      status: "待支付",
      payStatus: "pending",
      lockReleased: _.neq(true)
    }).update({
      data: {
        status: "已取消",
        payStatus: "expired",
        lockReleased: true,
        cancelReason: "支付超时，库存锁定已释放",
        updatedAt: db.serverDate()
      }
    });

    if (dbUpdatedCount(claim) === 0) {
      continue;
    }

    await releaseInventory(order.inventoryLocks, order.orderNo);
    await releaseUserCoupon(order.coupon);
    released += 1;
  }

  const reservationRelease = await releaseExpiredReservations();
  const eventSignupRelease = await releaseExpiredEventSignups();
  const reservationAutoComplete = await autoCompletePastReservations();
  const autoConfirm = await autoConfirmShippedOrders();

  return {
    ok: true,
    scanned: expiredOrders.length,
    released,
    reservationsScanned: reservationRelease.scanned,
    reservationsReleased: reservationRelease.released,
    eventSignupsScanned: eventSignupRelease.scanned,
    eventSignupsReleased: eventSignupRelease.released,
    reservationsAutoCompleted: reservationAutoComplete.completed,
    reservationsAutoCompleteScanned: reservationAutoComplete.scanned,
    reservationAutoCompleteGraceMinutes: reservationAutoComplete.graceMinutes,
    autoConfirmShipped: autoConfirm
  };
};
