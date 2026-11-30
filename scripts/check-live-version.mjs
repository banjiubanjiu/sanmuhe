/**
 * 查看小程序本地记录版本与线上/体验版真实运行版本。
 *
 * 用法：
 *   node scripts/check-live-version.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const pkgPath = path.join(repoRoot, "sanmuhe-miniprogram", "package.json");
const envId = process.env.CLOUDBASE_ENV_ID || "cloudbase-d2gq023qn50e9d82f";

const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
console.log("本地记录版本 (package.json):", pkg.version);

function extractTcbJson(raw) {
  const lines = String(raw || "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim().replace(/^返回结果[：:]\s*/, "");
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        return JSON.parse(trimmed);
      } catch (error) {
        // continue
      }
    }
  }
  return null;
}

try {
  const isWin = process.platform === "win32";
  const paramsArg = isWin ? '"{\\"action\\":\\"getReleaseInfo\\"}"' : "'{\"action\":\"getReleaseInfo\"}'";
  const output = execSync(
    `tcb fn invoke getCatalog --envId ${envId} --params ${paramsArg}`,
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 }
  );
  const parsed = extractTcbJson(output);
  if (!parsed) {
    console.log("云端返回无法解析:", output.trim().slice(0, 200));
  } else if (parsed.catalog && parsed.release === undefined) {
    console.log("线上版本查询：云端 getCatalog 尚未部署新版（部署 getCatalog 后即可读取线上版本）");
  } else {
    console.log("线上正式版 (release):", parsed.release ? `${parsed.release.version} (最近活跃: ${parsed.release.lastSeenAt || "未知"})` : "暂无上报记录（待新版发布后自动上报）");
    console.log("线上体验版 (trial):", parsed.trial ? `${parsed.trial.version} (最近活跃: ${parsed.trial.lastSeenAt || "未知"})` : "暂无上报记录（待新版体验版打开后自动上报）");
  }
} catch (error) {
  const stderr = String((error && (error.stderr || error.stdout || error.message)) || "");
  if (/无有效身份信息|cloudbase login/i.test(stderr)) {
    console.log("线上版本查询跳过：本机尚未登录 CloudBase（请先运行 tcb login）");
  } else {
    console.log("线上版本查询失败:", stderr.trim().slice(0, 300));
  }
}
