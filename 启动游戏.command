#!/bin/zsh
set -e
cd "$(/usr/bin/dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null; then
  echo "请先安装 Node.js 22.12+，然后重新打开。"
  exit 1
fi
if [[ ! -x node_modules/.bin/vite ]]; then
  npm ci
fi
npm run dev -- --open
