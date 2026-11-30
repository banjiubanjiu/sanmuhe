const { events: localEvents } = require("../../data/catalog");
const {
  listEvents,
  joinEvent,
  payEventSignup,
  listMyRecords,
  getMemberCenter,
  resolvePhoneNumber
} = require("../../utils/cloudApi");
const { decorateEventStatus } = require("../../utils/eventStatus");
const { localImage } = require("../../config/assets");
const { buildShareMessage } = require("../../utils/share");

const detailImages = {
  "event-001": "/assets/images/event-detail-content-1.jpg",
  "event-002": "/assets/images/event-detail-content-2.jpg",
  "event-003": "/assets/images/event-detail-content-3.jpg"
};

function safeLocalImage(path, fallback) {
  try {
    const next = localImage(path || fallback || "");
    return next || fallback || "";
  } catch (error) {
    return fallback || path || "";
  }
}

function toViewEvent(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const fallback = localEvents.find((item) => item.id === source.id) || {};
  const merged = Object.assign({}, fallback, source, {
    status: source.status || fallback.status || "敬请期待",
    image: safeLocalImage(source.image || fallback.image, "/assets/images/event-yangxin-tea.jpg"),
    detailImage: safeLocalImage(
      source.detailImage || fallback.detailImage || detailImages[source.id] || source.image || fallback.image,
      "/assets/images/event-detail-content-1.jpg"
    )
  });
  const decorated = decorateEventStatus(merged);
  const quota = Math.max(0, Number(decorated.quota) || 0);
  const signed = Math.max(0, Number(decorated.signed) || 0);
  const price = Math.max(0, Number(decorated.price) || 0);
  const remaining = quota > 0 ? Math.max(0, quota - signed) : 0;
  return {
    id: decorated.id || "",
    title: decorated.title || decorated.name || "茶事活动",
    category: decorated.category || "茶事活动",
    date: decorated.date || "",
    time: decorated.time || "",
    place: decorated.place || "禾煦",
    summary: decorated.summary || "",
    price,
    priceText: price > 0 ? `¥${price}` : "免费",
    quota,
    signed,
    remaining,
    seatText: quota > 0 ? `已报 ${signed} / ${quota} 人（余 ${remaining} 席）` : "名额有限",
    status: decorated.status || "敬请期待",
    displayStatus: decorated.displayStatus || "敬请期待",
    canJoin: !!decorated.canJoin,
    joinText: decorated.joinText || "敬请期待",
    joinClass: decorated.joinClass || "wait",
    image: decorated.image,
    detailImage: decorated.detailImage
  };
}

function findEvent(id, source) {
  const list = Array.isArray(source) ? source : [];
  const target = id ? list.find((item) => item && item.id === id) : null;
  return target ? toViewEvent(target) : null;
}

function buildContactMeta(event) {
  const id = event && event.id ? String(event.id) : "";
  const title = event && (event.title || event.name) ? String(event.title || event.name) : "活动咨询";
  const img = (event && (event.detailImage || event.image)) || "/assets/images/contact-qr.jpg";
  return {
    contactSessionFrom: id ? `event:${id}` : "event-detail",
    contactMessageTitle: title.slice(0, 20),
    contactMessagePath: id ? `pages/event-detail/index?id=${encodeURIComponent(id)}` : "pages/event-detail/index",
    contactMessageImg: img
  };
}

function computeActionState(event, mySignup) {
  if (!event) {
    return { actionText: "敬请期待", actionClass: "wait", actionMode: "disabled" };
  }
  if (mySignup && mySignup.status !== "已取消" && mySignup.payStatus !== "expired" && mySignup.payStatus !== "refunded") {
    if (mySignup.status === "待支付" && mySignup.payStatus === "pending") {
      return {
        actionText: `继续支付 ¥${mySignup.total || event.price}`,
        actionClass: "open",
        actionMode: "pay_pending"
      };
    }
    return {
      actionText: "已报名 · 查看记录",
      actionClass: "signed",
      actionMode: "records"
    };
  }
  if (event.canJoin) {
    return {
      actionText: event.price > 0 ? `立即报名 · ¥${event.price}` : "立即报名",
      actionClass: "open",
      actionMode: "join"
    };
  }
  return {
    actionText: event.joinText || "敬请期待",
    actionClass: event.joinClass || "wait",
    actionMode: "disabled"
  };
}

Page({
  data: {
    event: null,
    eventLoading: true,
    mySignup: null,
    actionText: "敬请期待",
    actionClass: "wait",
    actionMode: "disabled",
    joinSheetOpen: false,
    submitting: false,
    formName: "",
    formPhone: "",
    formNote: "",
    payMode: "wechat",
    isMember: false,
    walletBalance: "0.00",
    walletBalanceFen: 0,
    balanceAvailable: false,
    contactSessionFrom: "event-detail",
    contactMessageTitle: "活动咨询",
    contactMessagePath: "pages/event-detail/index",
    contactMessageImg: "/assets/images/contact-qr.jpg"
  },

  onLoad(options) {
    this.eventId = options && options.id;
    this.loadDetail();
    this.loadMemberContext();
  },

  onShow() {
    if (this.eventId && !this.data.eventLoading) {
      this.loadDetail(true);
    }
  },

  loadDetail(silent) {
    const eventId = this.eventId;
    if (!silent) {
      this.setData({ event: null, eventLoading: true });
    }
    Promise.all([
      listEvents(),
      listMyRecords().catch(() => ({ signups: [] }))
    ]).then(([remoteEvents, records]) => {
      const event = findEvent(eventId, remoteEvents);
      const signups = (records && records.signups) || [];
      const mySignup = signups.find(
        (item) => item && item.eventId === eventId && item.status !== "已取消" && item.payStatus !== "expired" && item.payStatus !== "refunded"
      ) || null;
      const actionState = computeActionState(event, mySignup);
      const balanceAvailable = this.data.isMember
        && this.data.walletBalanceFen >= Math.round(Number(event && event.price || 0) * 100);
      this.setData(Object.assign({
        event,
        mySignup,
        eventLoading: false,
        balanceAvailable,
        payMode: this.data.payMode === "balance" && !balanceAvailable ? "wechat" : this.data.payMode
      }, actionState, buildContactMeta(event)));
    }).catch((error) => {
      console.warn("[event-detail] loadDetail failed", error);
      this.setData({ event: null, eventLoading: false });
    });
  },

  loadMemberContext() {
    getMemberCenter().then((res) => {
      const member = res && res.member;
      const wallet = res && res.wallet;
      const isMember = Boolean(member && member.isMember);
      const walletBalanceFen = Math.max(0, Number(wallet && wallet.balanceFen) || 0);
      const priceFen = Math.round(Number(this.data.event && this.data.event.price || 0) * 100);
      const balanceAvailable = isMember && walletBalanceFen >= priceFen;
      this.setData({
        isMember,
        walletBalance: (wallet && wallet.balance) || (walletBalanceFen / 100).toFixed(2),
        walletBalanceFen,
        balanceAvailable,
        formName: this.data.formName || (member && member.name) || "",
        formPhone: this.data.formPhone || (member && member.phone) || ""
      });
    }).catch(() => {});
  },

  onTapAction() {
    const mode = this.data.actionMode;
    if (mode === "disabled") {
      return;
    }
    if (mode === "records") {
      wx.navigateTo({ url: "/pages/my-records/index?tab=signup" });
      return;
    }
    if (mode === "pay_pending" && this.data.mySignup) {
      this.triggerSignupPayment(this.data.mySignup, this.data.payMode);
      return;
    }
    if (mode === "join") {
      const priceFen = Math.round(Number(this.data.event && this.data.event.price || 0) * 100);
      const balanceAvailable = this.data.isMember && this.data.walletBalanceFen >= priceFen;
      this.setData({
        joinSheetOpen: true,
        balanceAvailable,
        payMode: balanceAvailable ? this.data.payMode : "wechat"
      });
    }
  },

  closeJoinSheet() {
    if (this.data.submitting) return;
    this.setData({ joinSheetOpen: false });
  },

  onNameInput(e) {
    this.setData({ formName: e.detail.value });
  },

  onPhoneInput(e) {
    this.setData({ formPhone: e.detail.value });
  },

  onNoteInput(e) {
    this.setData({ formNote: e.detail.value });
  },

  onGetPhoneNumber(e) {
    const code = e && e.detail && e.detail.code;
    if (!code) return;
    wx.showLoading({ title: "获取手机号", mask: true });
    resolvePhoneNumber(code).then((res) => {
      wx.hideLoading();
      if (res && res.phone) {
        this.setData({ formPhone: res.phone });
      }
    }).catch((err) => {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || "获取失败，请手动输入", icon: "none" });
    });
  },

  choosePayMode(e) {
    const mode = e.currentTarget.dataset.mode === "balance" ? "balance" : "wechat";
    if (mode === "balance" && !this.data.balanceAvailable) {
      wx.showToast({ title: "会员余额不足", icon: "none" });
      return;
    }
    this.setData({ payMode: mode });
  },

  submitJoin() {
    if (this.data.submitting || !this.data.event) return;
    const name = String(this.data.formName || "").trim();
    const phone = String(this.data.formPhone || "").replace(/[\s-]/g, "");
    const note = String(this.data.formNote || "").trim();
    if (!name) {
      wx.showToast({ title: "请填写联系人姓名", icon: "none" });
      return;
    }
    if (!/^1\d{10}$/.test(phone)) {
      wx.showToast({ title: "请填写正确的 11 位手机号", icon: "none" });
      return;
    }

    const ev = this.data.event;
    this.setData({ submitting: true });
    wx.showLoading({ title: "提交报名", mask: true });

    joinEvent({
      eventId: ev.id,
      title: ev.title,
      name,
      phone,
      note,
      source: "miniprogram"
    }).then((res) => {
      wx.hideLoading();
      if (!res || res.ok === false) {
        this.setData({ submitting: false });
        wx.showToast({ title: (res && res.message) || "报名失败", icon: "none" });
        return;
      }
      if (!res.needPayment) {
        this.setData({ submitting: false, joinSheetOpen: false });
        wx.showModal({
          title: "报名成功",
          content: `您已成功报名「${ev.title}」，可在「我的记录」查看详情。`,
          confirmText: "查看记录",
          cancelText: "留在当前页",
          success: (modalRes) => {
            this.loadDetail(true);
            if (modalRes.confirm) {
              wx.navigateTo({ url: "/pages/my-records/index?tab=signup" });
            }
          }
        });
        return;
      }
      // 收费活动：调起微信支付或会员余额支付
      this.setData({ joinSheetOpen: false });
      this.triggerSignupPayment(res, this.data.payMode);
    }).catch((err) => {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || "报名失败，请稍后重试", icon: "none" });
    });
  },

  triggerSignupPayment(signup, payMode) {
    const mode = payMode === "balance" && this.data.balanceAvailable ? "balance" : "wechat";
    wx.showLoading({ title: mode === "balance" ? "余额支付中" : "发起支付", mask: true });
    payEventSignup(signup, mode).then(() => {
      wx.hideLoading();
      this.setData({ submitting: false });
      this.loadMemberContext();
      wx.showModal({
        title: "报名成功",
        content: `已确认您报名「${this.data.event && this.data.event.title}」，期待与您品茶相聚。`,
        confirmText: "查看记录",
        cancelText: "好的",
        success: (modalRes) => {
          this.loadDetail(true);
          if (modalRes.confirm) {
            wx.navigateTo({ url: "/pages/my-records/index?tab=signup" });
          }
        }
      });
    }).catch((err) => {
      wx.hideLoading();
      this.setData({ submitting: false });
      const isUserCancel = err && err.raw && (err.raw.errCode === -2 || /cancel|取消/i.test(err.raw.errMsg || err.message || ""));
      wx.showModal({
        title: isUserCancel ? "支付未完成" : "支付失败",
        content: isUserCancel
          ? "已为您保留名额 15 分钟，可在底部或「我的记录」中继续完成支付。"
          : ((err && err.message) || "支付失败，请稍后重试"),
        showCancel: false,
        complete: () => {
          this.loadDetail(true);
        }
      });
    });
  },

  onShareAppMessage() {
    const event = this.data.event || {};
    const eventId = event.id || this.eventId || "event-001";
    return buildShareMessage({
      title: event.title || "禾煦茶事活动",
      path: `/pages/event-detail/index?id=${encodeURIComponent(eventId)}`,
      imageUrl: event.image || event.detailImage || ""
    });
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.redirectTo({ url: "/pages/events/index" });
  },

  previewDesign() {
    const image = this.data.event && this.data.event.detailImage;
    if (!image) {
      return;
    }
    wx.previewImage({
      current: image,
      urls: [image]
    });
  },

  handleContact(event) {
    const detail = (event && event.detail) || {};
    if (!detail.path) {
      return;
    }
    const path = detail.path.startsWith("/") ? detail.path : `/${detail.path}`;
    const query = detail.query || {};
    const qs = Object.keys(query)
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(query[key]))}`)
      .join("&");
    const url = qs ? `${path}${path.indexOf("?") >= 0 ? "&" : "?"}${qs}` : path;
    wx.navigateTo({ url, fail: () => {} });
  }
});
