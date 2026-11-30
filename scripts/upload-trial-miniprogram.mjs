/**
 * 上传小程序代码并用于设为体验版。
 *
 * 前置：
 * 1. 微信公众平台 → 开发管理 → 开发设置 → 小程序代码上传 → 生成并下载私钥
 * 2. 把私钥存为：sanmuhe/.secrets/miniprogram-upload.key
 * 3. 同一页把本机公网 IP 加入「上传 IP 白名单」（可选，看后台要求）
 *
 * 用法（在 sanmuhe-miniprogram 目录或仓库根目录均可执行）：
 *   # 默认自动在 sanmuhe-miniprogram/package.json 版本上末位 +1（如 1.10.2 -> 1.10.3）
 *   DESC="变更摘要" node ../scripts/upload-trial-miniprogram.mjs
 *   # 显式指定版本号或大版本升级
 *   VERSION=1.11.0 DESC="变更摘要" node ../scripts/upload-trial-miniprogram.mjs
 *   BUMP=minor DESC="变更摘要" node ../scripts/upload-trial-miniprogram.mjs
 *   # 仅演练版本号计算，不上传不改文件
 *   DRY_RUN=1 node ../scripts/upload-trial-miniprogram.mjs
 */
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const projectPath = path.join(repoRoot, "sanmuhe-miniprogram");
const pkgPath = path.join(projectPath, "package.json");
const buildVersionPath = path.join(projectPath, "config", "version.js");
const agentsPath = path.join(repoRoot, "AGENTS.md");
const privateKeyPath = path.join(repoRoot, ".secrets", "miniprogram-upload.key");
const appid = "wx47e7cc7143682291";

function bumpSemver(currentVersion, bumpKind = "patch") {
  const raw = String(currentVersion || "").trim();
  const match = raw.match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  if (!match) {
    return `0.1.${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = match[3] !== undefined ? Number(match[3]) : 0;
  if (bumpKind === "major") {
    return `${major + 1}.0.0`;
  }
  if (bumpKind === "minor") {
    return `${major}.${minor + 1}.0`;
  }
  return `${major}.${minor}.${patch + 1}`;
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return String(pkg.version || "").trim();
  } catch (error) {
    return "";
  }
}

function writeBuildVersionFile(ver) {
  const content = `/**\n * 当前构建版本号，由 scripts/upload-trial-miniprogram.mjs 在上传时自动同步。\n * 用于在体验版等 wx.getAccountInfoSync().miniProgram.version 为空的场景兜底上报。\n */\nmodule.exports = {\n  buildVersion: ${JSON.stringify(ver)}\n};\n`;
  fs.writeFileSync(buildVersionPath, content, "utf8");
}

function syncPackageVersion(ver) {
  const raw = fs.readFileSync(pkgPath, "utf8");
  const pkg = JSON.parse(raw);
  pkg.version = ver;
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2).replace(/\n/g, eol) + eol, "utf8");
}

function syncAgentsDoc(ver, descText) {
  if (!fs.existsSync(agentsPath)) {
    return;
  }
  const raw = fs.readFileSync(agentsPath, "utf8");
  const today = new Date().toISOString().slice(0, 10);
  const summary = String(descText || "体验版更新").replace(/\s+/g, " ").trim();
  let next = raw.replace(
    /\*\*当前版本：`[^`]+`\*\*[^\r\n]*/,
    `**当前版本：\`${ver}\`**（${today} 自动上传的开发版；含：${summary}。状态：待设体验版 → 提审发布）。`
  );
  if (!next.includes(`\`${ver}\``)) {
    next = next.replace(
      /(已用：[^\r\n]+)。/,
      `$1、\`${ver}\`（当前）。`
    );
  }
  if (next !== raw) {
    fs.writeFileSync(agentsPath, next, "utf8");
  }
}

const currentPkgVersion = readPackageVersion();
const bumpKind = String(process.env.BUMP || "patch").trim().toLowerCase();
const explicitVersion = String(process.env.VERSION || "").trim();
const version = explicitVersion || bumpSemver(currentPkgVersion, bumpKind);
const desc =
  process.env.DESC ||
  `体验版 ${new Date().toISOString().slice(0, 16).replace("T", " ")} 更新`;
const dryRun = process.env.DRY_RUN === "1" || process.argv.includes("--dry-run");

if (dryRun) {
  console.log(JSON.stringify({
    dryRun: true,
    appid,
    currentPkgVersion,
    bumpKind: explicitVersion ? "explicit" : bumpKind,
    nextVersion: version,
    desc
  }, null, 2));
  process.exit(0);
}

// miniprogram-ci 装在小程序目录 node_modules
const require = createRequire(path.join(projectPath, "package.json"));
const ci = require("miniprogram-ci");

if (!fs.existsSync(privateKeyPath)) {
  console.error("缺少上传密钥：", privateKeyPath);
  console.error("请到 mp.weixin.qq.com → 开发管理 → 开发设置 → 小程序代码上传 → 生成并下载私钥");
  console.error("保存为上述路径后重新运行。");
  process.exit(1);
}

const keyText = fs.readFileSync(privateKeyPath, "utf8");
if (!/BEGIN (RSA )?PRIVATE KEY/.test(keyText)) {
  console.error("密钥文件格式不对，需要微信下载的 private.key 内容");
  process.exit(1);
}

// 上传前先把本次版本号写入包内 config/version.js；若上传失败则自动回滚
const prevBuildVersionText = fs.existsSync(buildVersionPath)
  ? fs.readFileSync(buildVersionPath, "utf8")
  : null;
writeBuildVersionFile(version);

const project = new ci.Project({
  appid,
  type: "miniProgram",
  projectPath,
  privateKeyPath,
  ignores: [
    "node_modules/**/*",
    "admin/**/*",
    "admin-src/**/*",
    "scripts/**/*",
    "docs/**/*",
    "**/*.md",
    "package-lock.json",
    "vite.config.mjs",
    "cloudbaserc.json",
    "cloudbaserc.json.bak"
  ]
});

console.log("appid:", appid);
console.log("project:", projectPath);
console.log("previous version:", currentPkgVersion || "(none)");
console.log("version:", version);
console.log("desc:", desc);
console.log("uploading...");

let uploadResult;
try {
  uploadResult = await ci.upload({
    project,
    version,
    desc,
    setting: {
      es6: true,
      es7: true,
      minify: true,
      minifyWXSS: true,
      minifyWXML: true,
      autoPrefixWXSS: true,
      codeProtect: false
    },
    onProgressUpdate: (task) => {
      if (task && task.status === "doing") {
        process.stdout.write(`\r${task.message || task._msg || "uploading..."}   `);
      }
    }
  });
} catch (error) {
  if (prevBuildVersionText !== null) {
    fs.writeFileSync(buildVersionPath, prevBuildVersionText, "utf8");
  }
  throw error;
}

console.log("\nupload ok");
console.log(JSON.stringify(uploadResult, null, 2));

// 上传成功后同步记录版本号到 package.json 与 AGENTS.md
try {
  syncPackageVersion(version);
  syncAgentsDoc(version, desc);
  console.log(`version synced: ${version} -> package.json & AGENTS.md`);
} catch (error) {
  console.warn("版本号写回失败（上传本身已成功）:", error.message || error);
}

// 再打一份预览二维码，方便立刻扫
const qrPath = path.join(repoRoot, ".secrets", "trial-preview-qr.jpg");
try {
  const previewResult = await ci.preview({
    project,
    desc: `preview ${desc}`,
    setting: {
      es6: true,
      minify: true,
      minifyWXSS: true,
      minifyWXML: true
    },
    qrcodeFormat: "image",
    qrcodeOutputDest: qrPath,
    onProgressUpdate: () => {}
  });
  console.log("preview qr saved:", qrPath);
  console.log(JSON.stringify(previewResult, null, 2));
} catch (error) {
  console.warn("preview 生成失败（上传仍可能已成功）:", error.message || error);
}

console.log(`
下一步（必须在公众平台点一次）：
1. 打开 https://mp.weixin.qq.com → 管理 → 版本管理
2. 在「开发版本」找到刚上传的 ${version}
3. 点「选为体验版」
4. 成员管理 → 体验成员里加入要测的微信号
5. 体验成员微信：小程序 → 搜索 / 下拉最近使用 或 扫体验版二维码
`);
