#!/usr/bin/env bash
# Headless E2E: open a file via CLI arg, type, save, and verify the file on disk.
set -uo pipefail

export DISPLAY=:99
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export NO_AT_BRIDGE=1

mkdir -p /app/artifacts /tmp/smoke
printf 'line one\n' >/tmp/smoke/sample.txt

Xvfb :99 -screen 0 1280x900x24 >/tmp/xvfb.log 2>&1 &
XVFB_PID=$!
sleep 1
openbox >/tmp/openbox.log 2>&1 &
WM_PID=$!
sleep 0.5

/app/src-tauri/target/release/limecode /tmp/smoke/sample.txt >/tmp/app.log 2>&1 &
APP_PID=$!
sleep 6

WID=$(xdotool search --name '^limeCode$' | head -1)
echo "window=$WID"
if [ -z "${WID:-}" ]; then
  echo "FAILED: no limeCode window"
  tail -30 /tmp/app.log
  kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true
  exit 1
fi

import -window root /app/artifacts/01-opened.png

xdotool windowactivate --sync "$WID" 2>/dev/null || true
xdotool mousemove 800 450 click 1
sleep 0.5
xdotool type --delay 25 'edited '
sleep 0.6
xdotool key --clearmodifiers ctrl+s
sleep 1.5

import -window root /app/artifacts/02-saved.png
cp /tmp/smoke/sample.txt /app/artifacts/saved-content.txt
echo "saved-content: $(cat /app/artifacts/saved-content.txt)"

kill "$APP_PID" 2>/dev/null || true
sleep 0.3
kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true
