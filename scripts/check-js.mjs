#!/usr/bin/env node
// 对仓库里的 JS 文件跑 `node --check`，CI 用来拦截低级语法错误
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['server', 'scripts', 'public'];
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'data', 'screenshots']);

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (/\.(js|mjs)$/.test(ent.name)) out.push(full);
  }
  return out;
}

let files = [];
for (const d of SCAN_DIRS) {
  const p = path.join(ROOT, d);
  if (fs.existsSync(p)) walk(p, files);
}
files.push(...fs.readdirSync(ROOT).filter((f) => /\.(js|mjs)$/.test(f)).map((f) => path.join(ROOT, f)));
files = [...new Set(files)].sort();

let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) {
    bad++;
    console.error(`✗ ${path.relative(ROOT, f)}\n${r.stderr}`);
  }
}
if (bad) {
  console.error(`\n语法检查失败：${bad} 个文件`);
  process.exit(1);
}
console.log(`✓ JS 语法检查通过：${files.length} 个文件`);