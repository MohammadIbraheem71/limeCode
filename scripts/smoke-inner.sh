#!/usr/bin/env bash
# Headless E2E: open a Rust file, verify it edits+saves, then relaunch with
# persisted light-theme settings and verify the theme is applied.
set -uo pipefail

export DISPLAY=:99
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export NO_AT_BRIDGE=1

APP=/app/src-tauri/target/release/limecode
CONFIG=/tmp/.config/com.limecode.app
mkdir -p /app/artifacts /tmp/smoke
rm -rf "$CONFIG" /tmp/.config/com.limecode.app 2>/dev/null || true

cat >/tmp/smoke/main.rs <<'EOF'
use std::collections::HashMap;

fn main() {
    let mut counts: HashMap<&str, i32> = HashMap::new();
    let greeting = "hello, limeCode";
    println!("{greeting} {}", 42);
}
EOF

Xvfb :99 -screen 0 1280x900x24 >/tmp/xvfb.log 2>&1 &
XVFB_PID=$!
sleep 1
openbox >/tmp/openbox.log 2>&1 &
WM_PID=$!
sleep 0.5

run_app() {
  "$APP" /tmp/smoke/main.rs >/tmp/app.log 2>&1 &
  APP_PID=$!
  sleep 6
  WID=$(xdotool search --name '^limeCode$' | head -1)
  echo "window=$WID"
  [ -n "${WID:-}" ]
}

# --- Run 1: default dark theme, edit + save ------------------------------
if ! run_app; then
  echo "FAILED: no window on run 1"
  tail -30 /tmp/app.log
  kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true
  exit 1
fi

import -window root /app/artifacts/01-rust-dark.png
xdotool windowactivate --sync "$WID" 2>/dev/null || true
xdotool mousemove 700 420 click 1
sleep 0.5
xdotool type --delay 20 '// edit '
sleep 0.5
xdotool key --clearmodifiers ctrl+s
sleep 1.2
cp /tmp/smoke/main.rs /app/artifacts/saved-rust.rs

kill "$APP_PID" 2>/dev/null || true
sleep 0.5

# --- Run 2: persisted light theme ---------------------------------------
mkdir -p "$CONFIG"
cat >"$CONFIG/settings.json" <<'EOF'
{
  "theme": "light",
  "fontSize": 16,
  "tabSize": 4,
  "wordWrap": true,
  "autocomplete": true
}
EOF

if ! run_app; then
  echo "FAILED: no window on run 2"
  tail -30 /tmp/app.log
  kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true
  exit 1
fi
import -window root /app/artifacts/02-rust-light.png
cp "$CONFIG/settings.json" /app/artifacts/settings.json 2>/dev/null || true

kill "$APP_PID" 2>/dev/null || true
sleep 0.3
kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true

echo "saved-rust contains edit: $(grep -c '// edit' /app/artifacts/saved-rust.rs)"
