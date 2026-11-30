/**
 * shippingWatchdog —— 微信「发货信息管理」自愈看门狗（定时触发）
 *
 * 背景：交易类小程序（禾煦）的资金结算依赖 upload_shipping_info 成功录入发货信息。
 * 历史上曾因云函数环境变量 WX_MP_APPID / WX_MP_APPSECRET 缺失，导致 access_token
 * 获取失败，上传静默失败（10060001 支付单不存在），会员充值/预约/快递订单的资金
 * 长期冻结在微信侧。本函数兜底：
 *   1) 定时扫描所有「已支付但 wxShippingUploaded != true」的订单/充值/预约，自动补传；
 *   2) 仅在扫描到待补传记录（或显式 forceTokenCheck）时才换取 access_token，
 *      避免无漏单时反复调用微信凭据接口触发安全提醒；拿不到 token 或某单连续失败时企业微信告警；
 *   3) 已付款快递订单满 48 小时仍待发货，提醒店员，每单每 24 小时最多一次。
 *
 * 部署（带密钥，勿用仓库 cloudbaserc 裸 deploy）：
 *   tcb fn deploy shippingWatchdog --force -e <env> --config-file <含 WX_MP_* 的配置>
 *   tcb fn trigger create shippingWatchdog --trigger-name shipping-watchdog --cron "0 0/10 * * * * *"（每 10 分钟）
 */
const cloud = require("wx-server-sdk");
const { hydrateEnv } = require("./secrets");
const https = require("https");
const { remindPendingShipments } = require("./pendingShippingReminder");
const { syncWechatBills, runDailyWechatBillSyncIfDue } = require("./wechatBillSync");
const {
  resolveAccessToken,
  uploadVirtualShipping,
  uploadExpressShipping,
  uploadPickupOrOnsiteShipping,
  shippingResultFields
} = require("./wechatShipping");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

/** 每轮最多处理的单数（30s 超时保护）；四类游标各取 7 条，避免单集合独占。 */
const RUN_LIMIT = 28;
const SOURCE_PAGE_SIZE = 7;
/** 同一单连续失败达到该次数时告警一次 */
const ALERT_EVERY = 3;
/** 通道故障（token 拿不到）的最小告警间隔（毫秒） */
const TOKEN_ALERT_MIN_GAP = 30 * 60 * 1000;

function sendWecom(text, prefix = "[禾煦·发货看门狗] ") {
  // hydrateEnv 在 main 运行后才注入密钥，因此必须在发送时读取。
  const webhook = String(process.env.WECOM_ORDER_WEBHOOK || "").trim();
  if (!webhook) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    try {
      const url = new URL(webhook);
      if (url.protocol !== "https:" || url.hostname !== "qyapi.weixin.qq.com" ||
          url.pathname !== "/cgi-bin/webhook/send" || !url.searchParams.get("key")) {
        resolve(false);
        return;
      }
      const body = JSON.stringify({
        msgtype: "text",
        text: { content: `${prefix}${text}` }
      });
      const req = https.request(
        {
          hostname: url.hostname,
          path: url.pathname + url.search,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body)
          }
        },
        (res) => {
          let raw = "";
          res.setEncoding("utf8");
          res.on("error", () => resolve(false));
          res.on("data", (chunk) => { raw += chunk; });
          res.on("end", () => {
            try {
              const data = JSON.parse(raw || "{}");
              resolve(res.statusCode >= 200 && res.statusCode < 300 && Number(data.errcode) === 0);
            } catch (error) {
              resolve(false);
            }
          });
        }
      );
      req.on("error", () => resolve(false));
      req.setTimeout(5000, () => req.destroy(new Error("企业微信告警请求超时")));
      req.end(body);
    } catch (error) {
      resolve(false);
    }
  });
}

function timestamp() {
  return db.serverDate();
}

async function updateUploadResult(col, docId, result, failCountDelta = 0) {
  if (result && result.ok) {
    return db.collection(col).doc(docId).update({
      data: Object.assign({}, shippingResultFields(result), {
        wxShippingUploadedAt: timestamp(),
        wxShippingLastAttemptAt: timestamp(),
        wxShippingFailCount: 0,
        updatedAt: timestamp()
      })
    });
  }
  return db.collection(col).doc(docId).update({
    data: {
      wxShippingUploaded: false,
      wxShippingError: String((result && result.errmsg) || "上传失败").slice(0, 300),
      wxShippingLastAttemptAt: timestamp(),
      wxShippingFailCount: _.inc(failCountDelta),
      updatedAt: timestamp()
    }
  });
}

function commonPendingShippingQuery() {
  return {
    transactionId: _.exists(true).and(_.neq("")),
    payStatus: "paid",
    wxShippingUploaded: _.neq(true),
    wxShippingSkip: _.neq(true)
  };
}

const SCAN_SOURCES = [
  { key: "recharge_orders", col: "recharge_orders", query: commonPendingShippingQuery },
  { key: "reservations", col: "reservations", query: commonPendingShippingQuery },
  {
    key: "orders_pickup",
    col: "orders",
    query: () => Object.assign(commonPendingShippingQuery(), {
      deliveryMethod: _.in(["pickup", "onsite"])
    })
  },
  {
    key: "orders_shipping",
    col: "orders",
    query: () => Object.assign(commonPendingShippingQuery(), {
      deliveryMethod: "shipping",
      status: "已发货",
      trackingNo: _.exists(true).and(_.neq(""))
    })
  }
];

function isRowUploadable(col, row) {
  if (!row || row.wxShippingSkip === true) {
    return false;
  }
  if (col === "recharge_orders" || col === "reservations") {
    return true;
  }
  const method = String(row.deliveryMethod || "");
  if (method === "pickup" || method === "onsite") {
    return true;
  }
  if (method === "shipping") {
    return row.status === "已发货" && Boolean(row.trackingNo);
  }
  return false;
}

async function ensureStateCollection() {
  try {
    await db.createCollection("watchdog_state");
  } catch (error) {
    // 集合已存在是正常情况；真正的读写故障会在后续操作中上报。
  }
}

async function loadScanCursors() {
  try {
    const result = await db.collection("watchdog_state").doc("scan_cursor").get();
    return result.data && result.data.cursors ? result.data.cursors : {};
  } catch (error) {
    return {};
  }
}

async function saveScanCursors(cursors) {
  await db.collection("watchdog_state").doc("scan_cursor").set({
    data: { cursors, updatedAt: timestamp() }
  });
}

async function querySource(source, cursor) {
  const runQuery = (afterId) => {
    const query = source.query();
    if (afterId) query._id = _.gt(afterId);
    return db.collection(source.col)
      .where(query)
      .orderBy("_id", "asc")
      .limit(SOURCE_PAGE_SIZE)
      .get();
  };

  let result = await runQuery(cursor);
  let rows = result.data || [];
  if (cursor && rows.length === 0) {
    result = await runQuery("");
    rows = result.data || [];
  }
  const nextCursor = rows.length === SOURCE_PAGE_SIZE
    ? String(rows[rows.length - 1]._id || "")
    : "";
  return { rows, nextCursor };
}

async function handleRow(col, row, report) {
  const docId = row._id;
  const label = row.orderNo || row.rechargeNo || row.reservationNo || row._id || "";
  // 显式跳过标记（测试单/不再重试）
  if (row.wxShippingSkip === true) {
    report.skipped += 1;
    return;
  }
  let result;
  let desc = "";

  if (col === "recharge_orders") {
    desc = row.planTitle || "会员储值";
    result = await uploadVirtualShipping(cloud, row, desc);
  } else if (col === "reservations") {
    desc = `茶室预约 ${row.day || ""} ${row.time || ""}`.trim() || "禾煦茶室预约";
    result = await uploadVirtualShipping(cloud, row, desc);
  } else {
    // orders：按交付方式选择
    const method = String(row.deliveryMethod || "");
    if (method === "pickup" || method === "onsite") {
      result = await uploadPickupOrOnsiteShipping(cloud, row);
    } else if (method === "shipping") {
      // 快递单只有「已发货」且已有运单号才能补传；待发货由 markShipped 触发，跳过
      if (row.status !== "已发货" || !row.trackingNo) {
        report.skipped += 1;
        return;
      }
      result = await uploadExpressShipping(cloud, row, {
        trackingNo: row.trackingNo,
        expressCompany: row.trackingCompanyCode || row.trackingCompany,
        force: true
      });
    } else {
      report.skipped += 1;
      return;
    }
  }

  report.scanned += 1;
  if (result && result.ok) {
    await updateUploadResult(col, docId, result);
    report.fixed += 1;
  } else {
    const failCount = Math.max(1, Number(row.wxShippingFailCount) || 0) + 1;
    await updateUploadResult(col, docId, result, failCount - Math.max(1, Number(row.wxShippingFailCount) || 0));
    report.failed += 1;
    if (failCount % ALERT_EVERY === 0) {
      report.alerts.push(`单号 ${label}（${col}）连续 ${failCount} 次上传失败：${(result && result.errmsg) || "未知错误"}`);
    }
  }
}

async function checkAccessToken(report) {
  report.tokenChecked = true;
  let tokenOk = false;
  try {
    const token = await resolveAccessToken(cloud);
    tokenOk = Boolean(token);
  } catch (error) {
    tokenOk = false;
  }
  if (tokenOk) {
    return true;
  }

  // 通道故障：查上次告警时间，做频率抑制
  let shouldAlert = true;
  try {
    const stateDoc = await db.collection("watchdog_state").doc("token_alert").get();
    const last = stateDoc.data && stateDoc.data.at;
    if (last) {
      const lastMs =
        last instanceof Date ? last.getTime() : last.$date ? Number(last.$date.$numberLong) : 0;
      shouldAlert = Date.now() - lastMs > TOKEN_ALERT_MIN_GAP;
    }
  } catch (error) {
    shouldAlert = true;
  }
  if (shouldAlert) {
    const delivered = await sendWecom(
      "发货信息上传通道故障：无法获取 access_token（WX_MP_APPSECRET 可能被部署冲掉）。资金结算将延迟，请检查云函数环境变量并立即修复。"
    );
    report.alertDelivered = delivered;
    // 只有告警真正送达才记录抑制时间；无效 webhook 不能吞掉后续重试。
    if (delivered) {
      try {
        await db.collection("watchdog_state").doc("token_alert").set({
          data: { at: timestamp() }
        });
      } catch (error) {
        report.failed += 1;
        report.alerts.push(`记录 token 告警状态失败：${String(error.message || error).slice(0, 160)}`);
      }
    }
  }
  return false;
}

exports.main = async (event = {}) => {
  await hydrateEnv(cloud);
  if (event && event.action === "syncWechatBills") {
    return syncWechatBills({
      db,
      dates: Array.isArray(event.dates) ? event.dates : [],
      startDate: String(event.startDate || "").trim().slice(0, 12),
      endDate: String(event.endDate || "").trim().slice(0, 12),
      maxDays: Math.max(1, Math.min(20, Number(event.maxDays) || 12)),
      skipSynced: event.skipSynced === true,
      includeTradeBill: event.includeTradeBill !== false,
      forceOverwriteManual: event.forceOverwriteManual === true,
      dryRun: event.dryRun === true
    });
  }
  await ensureStateCollection();
  const report = {
    processed: 0,
    scanned: 0,
    fixed: 0,
    failed: 0,
    skipped: 0,
    queryFailures: 0,
    tokenChecked: false,
    alertDelivered: null,
    alerts: []
  };

  // 店员漏录发货提醒独立于微信上传通道；token 故障时也应照常提醒。
  try {
    report.shippingReminders = await remindPendingShipments({
      db, send: (message) => sendWecom(message, "[禾煦·待发货提醒] ")
    });
    report.failed += report.shippingReminders.failed;
  } catch (error) {
    report.failed += 1;
    report.queryFailures += 1;
    report.alerts.push("待发货提醒处理失败，请检查定时任务日志和订单数据库。");
    console.error("[shippingWatchdog] pending shipping reminder failed");
  }

  // 先扫描待补传记录；无待补传单时不调用微信 access_token，避免闲时反复换凭据触发微信安全提醒。
  const cursors = await loadScanCursors();
  const batches = [];
  let hasUploadableRows = false;
  let plannedCount = 0;

  for (const source of SCAN_SOURCES) {
    if (plannedCount >= RUN_LIMIT) break;
    let page;
    try {
      page = await querySource(source, cursors[source.key] || "");
    } catch (error) {
      report.queryFailures += 1;
      report.failed += 1;
      report.alerts.push(
        `扫描 ${source.key} 失败：${String((error && error.message) || error).slice(0, 200)}`
      );
      continue;
    }

    const remaining = RUN_LIMIT - plannedCount;
    const rows = page.rows.slice(0, remaining);
    plannedCount += rows.length;
    if (!hasUploadableRows && rows.some((row) => isRowUploadable(source.col, row))) {
      hasUploadableRows = true;
    }
    batches.push({ source, rows, nextCursor: page.nextCursor });
  }

  // 仅在存在待补传单或显式要求自检时才获取 access_token
  const forceTokenCheck = Boolean(event && event.forceTokenCheck === true);
  if (hasUploadableRows || forceTokenCheck) {
    const tokenOk = await checkAccessToken(report);
    if (!tokenOk) {
      return { ok: false, reason: "token_unavailable", report };
    }
  }

  for (const batch of batches) {
    for (const row of batch.rows) {
      if (report.processed >= RUN_LIMIT) break;
      report.processed += 1;
      try {
        await handleRow(batch.source.col, row, report);
      } catch (error) {
        report.failed += 1;
        report.alerts.push(`单号 ${row.orderNo || row._id}（${batch.source.key}）处理异常：${String((error && error.message) || error).slice(0, 200)}`);
      }
    }
    cursors[batch.source.key] = batch.nextCursor;
  }

  try {
    await saveScanCursors(cursors);
  } catch (error) {
    report.failed += 1;
    report.alerts.push(`保存扫描游标失败：${String(error.message || error).slice(0, 160)}`);
  }

  // 每日 10:30 后自动拉取近 3 天微信资金账单与交易账单，回填真实到账日与手续费（每天仅触发 1 次）
  try {
    report.wechatBillSync = await runDailyWechatBillSyncIfDue({ db });
  } catch (error) {
    report.wechatBillSync = { ok: false, error: String((error && error.message) || error).slice(0, 160) };
    console.error("[shippingWatchdog] wechat bill sync failed:", report.wechatBillSync.error);
  }

  // 有失败告警（每单最多一次/每 3 次失败）
  if (report.alerts.length > 0) {
    report.alertDelivered = await sendWecom(report.alerts.slice(0, 5).join("\n"));
    if (!report.alertDelivered) {
      report.alertDeliveryFailed = true;
    }
  }

  return {
    ok: report.failed === 0 && report.queryFailures === 0 && !report.alertDeliveryFailed,
    report
  };
};
