const cloud = require("wx-server-sdk");

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = cloud.database();
const _ = db.command;

const LOCK_MINUTES = Math.max(5, Math.min(60, Number(process.env.EVENT_LOCK_MINUTES || 15)));

async function ensureCollection(name) {
  try {
    await db.createCollection(name);
  } catch (error) {
    // Existing collections are expected after first setup.
  }
}

function cleanText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

function createSignupNo() {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
    String(now.getSeconds()).padStart(2, "0")
  ].join("");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `EVT${stamp}${rand}`;
}

function txValue(result) {
  if (result && Object.prototype.hasOwnProperty.call(result, "result")) {
    return result.result;
  }
  return result;
}

exports.main = async (event = {}) => {
  if (event.action === "health") {
    return { ok: true, name: "joinEvent" };
  }

  const { OPENID } = cloud.getWXContext();
  const eventId = cleanText(event.eventId, 80);
  const source = cleanText(event.source, 40) || "miniprogram";
  const name = cleanText(event.name, 40);
  const phone = cleanText(event.phone, 30);
  const note = cleanText(event.note, 200);

  if (!eventId) {
    return { ok: false, message: "活动信息无效" };
  }
  if (!name || !phone) {
    return { ok: false, message: "请填写报名联系人和手机号" };
  }
  if (!/^1\d{10}$/.test(phone.replace(/[\s-]/g, ""))) {
    return { ok: false, message: "请填写正确的 11 位手机号" };
  }

  await Promise.all([ensureCollection("event_signups"), ensureCollection("events")]);

  const eventLookup = await db.collection("events").where({ id: eventId }).limit(1).get();
  const baseEventDoc = eventLookup.data && eventLookup.data[0];
  if (!baseEventDoc || !baseEventDoc._id) {
    return { ok: false, message: "活动不存在或已下架" };
  }

  // 查询本人是否已有未取消的有效报名（已取消的允许重新报名）
  const existingRes = await db.collection("event_signups").where({
    _openid: OPENID,
    eventId
  }).limit(20).get();
  const activeExisting = (existingRes.data || []).find(
    (row) => row && row.status !== "已取消" && row.payStatus !== "expired" && row.payStatus !== "refunded"
  );
  if (activeExisting) {
    if (activeExisting.status === "待支付" && activeExisting.payStatus === "pending") {
      const lockedUntilMs = activeExisting.lockedUntil ? new Date(activeExisting.lockedUntil).getTime() : 0;
      if (!lockedUntilMs || lockedUntilMs > Date.now()) {
        return {
          ok: true,
          reused: true,
          id: activeExisting._id,
          signupId: activeExisting._id,
          signupNo: activeExisting.signupNo || "",
          total: Number(activeExisting.total || 0),
          price: Number(activeExisting.price || activeExisting.total || 0),
          needPayment: Number(activeExisting.total || 0) > 0,
          status: activeExisting.status,
          payStatus: activeExisting.payStatus,
          lockedUntil: activeExisting.lockedUntil || null
        };
      }
    } else {
      return { ok: false, code: "ALREADY_SIGNED_UP", message: "你已经报名过该活动" };
    }
  }

  const signupNo = createSignupNo();

  try {
    const result = await db.runTransaction(async (transaction) => {
      const docRes = await transaction.collection("events").doc(baseEventDoc._id).get();
      const eventDoc = docRes.data;
      if (!eventDoc || eventDoc.deleted === true || eventDoc.removed === true || eventDoc.visible === false) {
        throw new Error("活动不存在或已下架");
      }

      const statusRaw = String(eventDoc.status || "敬请期待").trim() || "敬请期待";
      if (statusRaw === "已取消") throw new Error("活动已取消");
      if (statusRaw === "已结束") throw new Error("活动已结束");
      if (statusRaw === "敬请期待") throw new Error("活动尚未开放报名");
      if (statusRaw !== "报名中" && statusRaw !== "已满") throw new Error("当前不可报名");

      const quota = Math.max(0, Number(eventDoc.quota || 0));
      const signed = Math.max(0, Number(eventDoc.signed || 0));
      if (statusRaw === "已满" || (quota > 0 && signed >= quota)) {
        throw new Error("活动名额已满");
      }

      const price = Math.max(0, Math.round((Number(eventDoc.price) || 0) * 100) / 100);
      const needPayment = price > 0;
      const lockedUntil = needPayment ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000) : null;
      const initialStatus = needPayment ? "待支付" : "已确认";
      const initialPayStatus = needPayment ? "pending" : "free";
      const initialPayMode = needPayment ? "" : "free";

      const addResult = await transaction.collection("event_signups").add({
        data: {
          _openid: OPENID,
          signupNo,
          eventId,
          eventDocId: eventDoc._id,
          title: cleanText(eventDoc.title || eventDoc.name || event.title, 80) || "茶事活动",
          category: cleanText(eventDoc.category, 30),
          source,
          name,
          phone: phone.replace(/[\s-]/g, ""),
          note,
          date: cleanText(eventDoc.date, 40),
          time: cleanText(eventDoc.time, 20),
          place: cleanText(eventDoc.place, 80) || "禾煦",
          image: cleanText(eventDoc.image || eventDoc.cover, 500),
          price,
          total: price,
          status: initialStatus,
          payStatus: initialPayStatus,
          payMode: initialPayMode,
          lockedUntil,
          paidAt: needPayment ? null : db.serverDate(),
          createdAt: db.serverDate(),
          updatedAt: db.serverDate()
        }
      });

      const nextSigned = signed + 1;
      const patch = {
        signed: _.inc(1),
        updatedAt: db.serverDate()
      };
      if (quota > 0 && nextSigned >= quota) {
        patch.status = "已满";
      }
      await transaction.collection("events").doc(eventDoc._id).update({ data: patch });

      return {
        ok: true,
        id: addResult._id,
        signupId: addResult._id,
        signupNo,
        total: price,
        price,
        needPayment,
        status: initialStatus,
        payStatus: initialPayStatus,
        lockedUntil
      };
    });

    return txValue(result);
  } catch (error) {
    return {
      ok: false,
      message: (error && error.message) || "报名失败，请稍后重试"
    };
  }
};
