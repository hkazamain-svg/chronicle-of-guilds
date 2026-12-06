#!/bin/bash
# src/ のソースから、単体で動く index.html を生成する（React と Tailwind の CSS を埋め込む）
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
node scripts/portraits_manifest.js
npx esbuild src/entry.jsx --bundle --minify --format=iife --jsx=automatic \
  --define:process.env.NODE_ENV='"production"' --log-level=error --outfile=dist/app.js
npx tailwindcss -i src/tailwind.css -o dist/app.css --minify 2>/dev/null
node scripts/assemble.js dist/app.css dist/app.js index.html
echo "built index.html"
