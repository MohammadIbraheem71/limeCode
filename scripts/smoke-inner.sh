#!/usr/bin/env bash
# Headless E2E for M3: exercise the LSP pipeline against a mock server
# (status, diagnostics, completion, hover), then verify offline fallback and
# graceful degradation with no server on PATH.
set -uo pipefail

export DISPLAY=:99
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export NO_AT_BRIDGE=1

APP=/app/src-tauri/target/release/limecode
CONFIG=/tmp/.config/com.limecode.app
BASE_PATH="$PATH"
mkdir -p /app/artifacts /tmp/smoke /tmp/mockbin

rm -rf "$CONFIG"
mkdir -p "$CONFIG"

light_theme() {
  cat >"$CONFIG/settings.json" <<'EOF'
{
  "theme": "light",
  "fontSize": 16,
  "tabSize": 4,
  "wordWrap": false,
  "autocomplete": true
}
EOF
}

dark_theme() {
  cat >"$CONFIG/settings.json" <<'EOF'
{
  "theme": "dark",
  "fontSize": 14,
  "tabSize": 2,
  "wordWrap": false,
  "autocomplete": true
}
EOF
}

cat >/tmp/smoke/main.rs <<'EOF'
use std::collections::HashMap;

fn main() {
    let mut counts: HashMap<&str, i32> = HashMap::new();
    let greeting = "hello, limeCode";
    println!("{greeting} {}", 42);
}
EOF

cp /app/scripts/mock-lsp.cjs /tmp/mockbin/rust-analyzer
chmod +x /tmp/mockbin/rust-analyzer

Xvfb :99 -screen 0 1600x1000x24 >/tmp/xvfb.log 2>&1 &
XVFB_PID=$!
sleep 1
openbox >/tmp/openbox.log 2>&1 &
WM_PID=$!
sleep 0.5

ocr() {
  convert "$1" -colorspace Gray -resize 250% png:- 2>/dev/null |
    tesseract stdin stdout --psm 11 2>/dev/null
}

# Red pixels in the strip directly under `fn main() {` (the mock diagnostic
# range). The offline run has no diagnostic and must show none there.
diagnostic_pixels() {
  convert "$1" -crop 150x12+495+218 +repage -alpha off \
    -fx '(r>0.5 && (r-g)>0.25 && (r-b)>0.25) ? 1 : 0' \
    -format '%[fx:mean*w*h]' info: 2>/dev/null | cut -d. -f1
}

light_pixels() {
  convert "$1" -crop 900x500+450+150 +repage -format '%[fx:mean*w*h]' info: 2>/dev/null | cut -d. -f1
}

ocr_dark_editor() {
  convert "$1" -crop 780x300+450+250 +repage -resize 400% \
    -colorspace Gray -negate -threshold 55% png:- 2>/dev/null |
    tesseract stdin stdout --psm 6 2>/dev/null
}

ocr_dark_band() {
  convert "$1" -crop 1000x120+200+100 +repage -resize 300% \
    -colorspace Gray -negate -threshold 55% png:- 2>/dev/null |
    tesseract stdin stdout --psm 11 2>/dev/null
}

# Tauri registers a tiny 10x10 helper window with the same name as the app.
# Pick the largest matching window so mouse coordinates target the real one.
find_window() {
  local best="" best_area=0 id area geom w h
  for id in $(xdotool search --name '^limeCode$' 2>/dev/null); do
    geom=$(xdotool getwindowgeometry --shell "$id" 2>/dev/null) || continue
    w=$(sed -n 's/^WIDTH=//p' <<<"$geom")
    h=$(sed -n 's/^HEIGHT=//p' <<<"$geom")
    area=$(( ${w:-0} * ${h:-0} ))
    if [ "$area" -gt "$best_area" ]; then best="$id"; best_area=$area; fi
  done
  echo "$best"
}

launch() {
  "$@" >/tmp/app.log 2>&1 &
  APP_PID=$!
  sleep 7
  WID=$(find_window)
  echo "window=${WID:-none}"
  [ -n "${WID:-}" ] || return 1
  xdotool windowactivate --sync "$WID" 2>/dev/null || true
  sleep 0.4
}

capture() {
  import -window root "$1"
}

finish() {
  kill "$APP_PID" 2>/dev/null || true
  sleep 0.5
}

bail() {
  echo "FAILED: $1"
  tail -40 /tmp/app.log
  finish
  kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true
  exit 1
}

# --- Run 1: mock LSP present (light theme) --------------------------------
light_theme
if ! PATH="/tmp/mockbin:$BASE_PATH" launch "$APP" /tmp/smoke/main.rs; then
  bail "no window on run 1"
fi

capture /app/artifacts/01-lsp-ready.png
cp /tmp/app.log /app/artifacts/app-run1.log
echo "title=$(xdotool getwindowname "$WID")"
echo "--- OCR run 1 (ready) ---"
ocr /app/artifacts/01-lsp-ready.png | tee /tmp/ocr1.txt
echo "--- end OCR ---"

xdotool windowactivate --sync "$WID" 2>/dev/null || true
xdotool mousemove --window "$WID" 600 400 click 1
sleep 0.4
xdotool key --clearmodifiers ctrl+End
sleep 0.3
xdotool key --clearmodifiers Return
xdotool type --delay 25 'limeMo'
sleep 0.8
xdotool key --clearmodifiers ctrl+space
sleep 1.6

capture /app/artifacts/02-completion.png
echo "--- OCR run 2 (LSP completion) ---"
ocr /app/artifacts/02-completion.png | tee /tmp/ocr2.txt
echo "--- end OCR ---"

# Hover over a token in the middle of the document.
xdotool key --clearmodifiers Escape
sleep 0.4
xdotool mousemove --window "$WID" 420 130
sleep 1.8
capture /app/artifacts/03-hover.png
echo "--- OCR run 3 (hover) ---"
ocr /app/artifacts/03-hover.png | tee /tmp/ocr3.txt
echo "--- end OCR ---"

xdotool key --clearmodifiers ctrl+s
sleep 1.2
cp /tmp/smoke/main.rs /app/artifacts/saved-rust.rs
finish

# --- Run 2: no server, light theme -> offline word completion -------------
light_theme
if ! PATH="$BASE_PATH" launch "$APP" /tmp/smoke/main.rs; then
  bail "no window on run 2"
fi

xdotool windowactivate --sync "$WID" 2>/dev/null || true
xdotool mousemove --window "$WID" 600 400 click 1
sleep 0.4
xdotool key --clearmodifiers ctrl+End
sleep 0.3
xdotool key --clearmodifiers Return
xdotool type --delay 25 'gree'
sleep 0.8
xdotool key --clearmodifiers ctrl+space
sleep 1.4
capture /app/artifacts/04-offline-fallback.png
echo "--- OCR run 4 (offline fallback) ---"
ocr /app/artifacts/04-offline-fallback.png | tee /tmp/ocr4.txt
echo "--- end OCR ---"
finish

# --- Run 3: dark theme, no server -----------------------------------------
dark_theme
if ! PATH="$BASE_PATH" launch "$APP" /tmp/smoke/main.rs; then
  bail "no window on run 3"
fi
capture /app/artifacts/05-offline-dark.png
echo "--- OCR run 5 (offline, dark) ---"
ocr /app/artifacts/05-offline-dark.png | tee /tmp/ocr5.txt
echo "--- end OCR ---"

# Event bus check: an external edit must reach the webview via `fs-change`.
printf '\n// external edit\n' >>/tmp/smoke/main.rs
sleep 2
capture /app/artifacts/06-watcher.png
echo "--- OCR run 6 (external change reload) ---"
ocr_dark_editor /app/artifacts/06-watcher.png | tee /tmp/ocr6.txt
echo "--- end OCR ---"
finish

# --- Run 4: navigation palette, fuzzy open, commands, find ------------------
dark_theme
mkdir -p /tmp/smoke-ws/src
cat >/tmp/smoke-ws/.gitignore <<'FIXTURE'
ignored.rs
FIXTURE
cat >/tmp/smoke-ws/src/main.rs <<'FIXTURE'
fn main() {}
FIXTURE
cat >/tmp/smoke-ws/src/config.rs <<'FIXTURE'
// CONFIG MARKER
pub fn config() {}
FIXTURE
cat >/tmp/smoke-ws/README.md <<'FIXTURE'
# smoke workspace
FIXTURE
if ! PATH="$BASE_PATH" launch "$APP" /tmp/smoke-ws; then
  bail "no window on run 4"
fi

xdotool key --clearmodifiers ctrl+p
sleep 0.6
xdotool type --delay 30 'cfg'
sleep 1.1
capture /app/artifacts/07-palette-files.png
echo "--- OCR run 7 (quick open) ---"
ocr /app/artifacts/07-palette-files.png | tee /tmp/ocr7.txt
echo "--- end OCR ---"

xdotool key --clearmodifiers Return
sleep 1.2
capture /app/artifacts/08-fuzzy-open.png
echo "--- OCR run 8 (fuzzy open result) ---"
ocr_dark_band /app/artifacts/08-fuzzy-open.png | tee /tmp/ocr8.txt
echo "--- end OCR ---"

xdotool key --clearmodifiers ctrl+shift+p
sleep 0.6
xdotool type --delay 25 'toggle theme'
sleep 1.1
capture /app/artifacts/09-palette-commands.png
echo "--- OCR run 9 (command palette) ---"
ocr /app/artifacts/09-palette-commands.png | tee /tmp/ocr9.txt
echo "--- end OCR ---"

xdotool key --clearmodifiers Return
sleep 1.2
capture /app/artifacts/10-theme-toggled.png
echo "--- OCR run 10 (theme toggled) ---"
ocr /app/artifacts/10-theme-toggled.png | tee /tmp/ocr10.txt
convert /app/artifacts/10-theme-toggled.png -crop 900x22+600+902 +repage \
  -resize 800% -colorspace Gray png:- 2>/dev/null |
  tesseract stdin stdout --psm 7 2>/dev/null | tee /tmp/ocr10-status.txt
echo "--- end OCR ---"

xdotool windowactivate --sync "$WID" 2>/dev/null || true
xdotool mousemove --window "$WID" 600 400 click 1
xdotool key --clearmodifiers ctrl+f
sleep 0.7
xdotool type --delay 25 'CONFIG MARKER'
sleep 1.1
capture /app/artifacts/11-search.png
echo "--- OCR run 11 (search panel) ---"
ocr_dark_band /app/artifacts/11-search.png | tee /tmp/ocr11.txt
echo "--- end OCR ---"
finish
kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true

lsp_red=$(diagnostic_pixels /app/artifacts/01-lsp-ready.png)
fallback_red=$(diagnostic_pixels /app/artifacts/04-offline-fallback.png)
echo "saved-rust has typed line: $(grep -c 'limeMo' /app/artifacts/saved-rust.rs)"
echo "mock completion labels (LSP): $(grep -ci 'limeMock' /tmp/ocr2.txt)"
echo "mock hover text (LSP): $(grep -ci 'limeMockHover' /tmp/ocr3.txt)"
echo "fallback word completion: $(grep -ci 'greeting' /tmp/ocr4.txt)"
echo "external change reload: $(grep -ciE 'extern|esxtern|esxterdal' /tmp/ocr6.txt)"
echo "diagnostic underline pixels (lsp=$lsp_red fallback=$fallback_red)"
echo "quick-open candidates (fuzzy): $(grep -ci 'config.rs' /tmp/ocr7.txt)"
echo "fuzzy open result: $(grep -ci 'MARKER' /tmp/ocr8.txt)"
echo "command palette entry: $(grep -ci 'toggle theme' /tmp/ocr9.txt)"
echo "theme toggled to light: $(light_pixels /app/artifacts/10-theme-toggled.png)"
echo "find panel controls: $(grep -ci 'replace' /tmp/ocr11.txt)"
echo "status encoding: $(grep -ci 'utf' /tmp/ocr10-status.txt)"

ok=1
[ "$(grep -ci 'limeMock' /tmp/ocr2.txt)" -ge 1 ] || { echo "FAIL: LSP completion"; ok=0; }
[ "$(grep -ci 'limeMockHover' /tmp/ocr3.txt)" -ge 1 ] || { echo "FAIL: LSP hover"; ok=0; }
[ "$(grep -ci 'greeting' /tmp/ocr4.txt)" -ge 1 ] || { echo "FAIL: offline completion"; ok=0; }
[ "$(grep -c 'limeMo' /app/artifacts/saved-rust.rs)" -ge 1 ] || { echo "FAIL: save"; ok=0; }
[ "$(grep -ciE 'extern|esxtern|esxterdal' /tmp/ocr6.txt)" -ge 1 ] || { echo "FAIL: watcher"; ok=0; }
[ "$lsp_red" -ge 20 ] || { echo "FAIL: diagnostic underline"; ok=0; }
[ "$fallback_red" -le 10 ] || { echo "FAIL: false diagnostic offline"; ok=0; }
[ "$(grep -ci 'config.rs' /tmp/ocr7.txt)" -ge 1 ] || { echo "FAIL: quick open index"; ok=0; }
[ "$(grep -ci 'MARKER' /tmp/ocr8.txt)" -ge 1 ] || { echo "FAIL: fuzzy open"; ok=0; }
[ "$(grep -ci 'toggle theme' /tmp/ocr9.txt)" -ge 1 ] || { echo "FAIL: command palette"; ok=0; }
[ "$(light_pixels /app/artifacts/10-theme-toggled.png)" -ge 300000 ] || { echo "FAIL: theme command"; ok=0; }
[ "$(grep -ci 'replace' /tmp/ocr11.txt)" -ge 1 ] || { echo "FAIL: find panel"; ok=0; }
[ "$(grep -ci 'utf' /tmp/ocr10-status.txt)" -ge 1 ] || { echo "FAIL: encoding status"; ok=0; }
[ "$ok" = 1 ] || exit 1
echo "SMOKE PASS"
