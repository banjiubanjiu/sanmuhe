/**
 * 当前构建版本号，由 scripts/upload-trial-miniprogram.mjs 在上传时自动同步。
 * 用于在体验版等 wx.getAccountInfoSync().miniProgram.version 为空的场景兜底上报。
 */
module.exports = {
  buildVersion: "1.10.2"
};
