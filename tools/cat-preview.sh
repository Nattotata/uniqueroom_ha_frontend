#!/usr/bin/env bash
# Render the dev-only cat-rig contact sheet
# (src/routes/cat-preview) to a PNG with headless Chromium — so the mascot can
# be checked without a browser, a camera, or a broker. This is how the rig in
# cat-head.ts is edited: change a number, shoot the sheet, look at the PNG.
#
# Needs chromium on PATH (override with CHROME=/path/to/chrome). WebGL runs on
# SwiftShader, so no GPU is required.
#
#   tools/cat-preview.sh [out.png] [port]
set -euo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
out=${1:-/tmp/cat-preview.png}
# A random port by default: a stale dev server can never be hit on a fixed one.
port=${2:-$((5300 + RANDOM % 400))}
chrome=${CHROME:-chromium}
log=$(mktemp)

cd "$here"
BASE_PATH= ./node_modules/.bin/vite dev --port "$port" --strictPort --bypass-lock >"$log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT

ready=0
for _ in $(seq 1 80); do
  if curl -sf "http://localhost:$port/cat-preview" >/dev/null; then
    ready=1
    break
  fi
  sleep 0.25
done
if [ "$ready" -ne 1 ]; then
  echo "error: dev server never came up on :$port; log follows" >&2
  cat "$log" >&2
  exit 1
fi

"$chrome" \
  --headless=new --no-sandbox --disable-gpu --enable-unsafe-swiftshader \
  --hide-scrollbars --virtual-time-budget=8000 \
  --window-size=1160,1200 \
  --screenshot="$out" "http://localhost:$port/cat-preview"

echo "wrote $out"
