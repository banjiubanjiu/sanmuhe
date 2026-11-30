const { readMemberSnapshot } = require("./memberSnapshot");

function formatAmountText(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) {
    return "0.00";
  }
  return num.toFixed(2).replace(/\.00$/, "");
}

function readInitialMemberWallet() {
  const snap = readMemberSnapshot();
  if (snap && snap.member && snap.member.isMember) {
    const rawBalance = (snap.wallet && snap.wallet.balance) || snap.member.balance || "0.00";
    const num = Number(rawBalance);
    const walletBalanceFen = Number.isFinite(num) && num > 0 ? Math.round(num * 100) : 0;
    const walletBalance = Number.isFinite(num) && num >= 0 ? num.toFixed(2) : "0.00";
    return {
      isMember: true,
      walletBalance,
      walletBalanceFen
    };
  }
  return {
    isMember: false,
    walletBalance: "0.00",
    walletBalanceFen: 0
  };
}

/**
 * 支付方式默认策略：
 * - 余额不足时一律回退微信支付
 * - 余额足够且用户未手动切到微信支付时，默认优先使用会员余额
 * - 用户明确点击切换后尊重本次手动选择
 */
function resolvePreferredPayMode(balanceAvailable, currentMode, userSelected) {
  if (!balanceAvailable) {
    return "wechat";
  }
  if (userSelected && currentMode === "wechat") {
    return "wechat";
  }
  return "balance";
}

function waitWithTimeout(promise, timeoutMs = 1500) {
  if (!promise || typeof promise.then !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const timer = setTimeout(done, timeoutMs);
    promise.then(() => {
      clearTimeout(timer);
      done();
    }, () => {
      clearTimeout(timer);
      done();
    });
  });
}

/**
 * 余额足够但即将走微信支付时的防误付确认弹窗。
 * 微信 showModal 按钮文案限制 ≤ 4 个字：右按钮「余额支付」、左按钮「微信支付」。
 */
function confirmPayModeWhenBalanceAvailable({ balanceText, payableAmount }) {
  const balance = String(balanceText || "0.00");
  const amount = formatAmountText(payableAmount);
  return new Promise((resolve) => {
    wx.showModal({
      title: "优先使用会员余额",
      content: `当前会员余额 ¥${balance}，足够支付本单 ¥${amount}，是否改用余额支付？`,
      confirmText: "余额支付",
      cancelText: "微信支付",
      success: (res) => {
        resolve(res && res.confirm ? "balance" : "wechat");
      },
      fail: () => {
        resolve("wechat");
      }
    });
  });
}

module.exports = {
  readInitialMemberWallet,
  resolvePreferredPayMode,
  waitWithTimeout,
  confirmPayModeWhenBalanceAvailable
};
