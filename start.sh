#!/usr/bin/env bash
# 鼠窝 Nest 一键启动（本机）
set -euo pipefail
cd "$(dirname "$0")"

command -v node >/dev/null 2>&1 || { echo "没找到 node，需要 Node.js >= 22.5（自带 node:sqlite）"; exit 1; }
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
NODE_MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 5 ]; }; then
  echo "当前 Node $(node -v)，需要 >= 22.5.0（内置 node:sqlite）"; exit 1
fi

if [ ! -d node_modules ]; then
  echo "[nest] 安装依赖…"
  npm install --no-audit --no-fund
fi

if [ ! -x radar/bin/nest-radar ] && [ ! -x radar/target/release/nest-radar ]; then
  if [ -z "${RADAR_BIN:-}" ]; then
    if command -v cargo >/dev/null 2>&1; then
      echo "[nest] 没找到 Rust 雷达二进制，开始编译（首次要下载依赖，几分钟）…"
      ( cd radar && cargo build --release && mkdir -p bin && cp target/release/nest-radar bin/nest-radar )
    else
      echo "[nest] 警告：没找到雷达二进制也没装 Rust。聊天和视频照常可用，但领域进展抓不到。"
      echo "       修复：装 Rust 后执行 npm run radar:build，或设置 RADAR_BIN 指向已有的 nest-radar。"
    fi
  fi
fi

[ -f .env ] || cp .env.example .env
exec node server/index.js