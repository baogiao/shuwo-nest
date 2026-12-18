#!/usr/bin/env node
// 生成 latest.json 更新清单（发布工作流、手动发布共用）
// 用法示例：
//   node scripts/make-update-manifest.mjs --apk /path/Nest-v3.3.7.apk \
//     --apk-url https://github.com/<owner>/<repo>/releases/download/v3.3.7/Nest-v3.3.7.apk \
//     --changelog "修复群聊头像 / 支持导入表情" --out latest.json
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const key = a.slice(2);
  const next = process.argv[i + 1];
  if (next === undefined || next.startsWith('--')) args[key] = 'true';
  else { args[key] = next; i++; }
}

const appJs = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const vNameMatch = /APP_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(appJs);
const vCodeMatch = /APP_VERSION_CODE\s*=\s*(\d+)/.exec(appJs);
const versionName = args['version-name'] || vNameMatch?.[1];
const versionCode = Number(args['version-code'] || vCodeMatch?.[1] || 0);
let apkUrl = args['apk-url'] || '';
if (!apkUrl && process.env.GITHUB_REPOSITORY && versionName) {
  const tag = args.tag || `v${versionName}`;
  apkUrl = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/download/${tag}/Nest-v${versionName}.apk`;
}
const apkPath = args.apk || '';
let sha256 = String(args.sha256 || '').toLowerCase();
let size = Number(args.size || 0);

if (apkPath) {
  const buf = fs.readFileSync(apkPath);
  if (!sha256) sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  if (!size) size = buf.length;
}
let changelog = args.changelog || '';
if (args['changelog-file']) {
  changelog = fs.readFileSync(args['changelog-file'], 'utf8').trim();
}
changelog = changelog.replace(/\r\n/g, '\n').slice(0, 800);

if (!versionName) throw new Error('缺少 versionName（public/app.js 里没读到，请传 --version-name）');
if (!versionCode) throw new Error('缺少 versionCode（public/app.js 里没读到，请传 --version-code）');
if (!/^https:\/\//.test(apkUrl)) throw new Error('apkUrl 必须是 https:// 开头，可传 --apk-url');
if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('sha256 不是 64 位十六进制');

const manifest = {
  versionCode,
  versionName,
  apkUrl,
  sha256,
  size,
  changelog,
  publishedAt: Number(args['published-at'] || Date.now())
};
const out = args.out || path.join(ROOT, 'latest.json');
fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 2));
console.error(`[manifest] 已写入 ${out}`);