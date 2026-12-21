#!/usr/bin/env bash
# Verify the generated AppImage extracts and launches in a headless session.
set -uo pipefail

export DISPLAY=:99
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export NO_AT_BRIDGE=1
export HOME=/tmp

APP=/app/src-tauri/target/release/bundle/appimage/limeCode_0.1.0_amd64.AppImage
if [ ! -f "$APP" ]; then
  echo "AppImage missing: $APP" >&2
  echo "Run ./scripts/build.sh first" >&2
  exit 1
fi

work=/tmp/bundle-check
rm -rf "$work"
mkdir -p "$work"
cd "$work"
printf 'fn main() { println!("AppImage OK"); }\n' >check.rs

if ! chmod +x "$APP"; then
  echo "FAIL: cannot mark AppImage executable" >&2
  exit 1
fi
if ! "$APP" --appimage-extract >/tmp/opencode-appimage-extract.log 2>&1; then
  echo "FAIL: AppImage extraction" >&2
  tail -20 /tmp/opencode-appimage-extract.log >&2
  exit 1
fi
echo "AppImage extraction: OK"

runner=squashfs-root/AppRun
if [ ! -x "$runner" ]; then
  echo "FAIL: AppRun missing after extraction" >&2
  exit 1
fi

Xvfb :99 -screen 0 1600x1000x24 >/tmp/opencode-bundle-xvfb.log 2>&1 &
xvfb_pid=$!
openbox >/tmp/opencode-bundle-openbox.log 2>&1 &
wm_pid=$!
sleep 1

"$runner" "$work/check.rs" >/tmp/opencode-bundle-app.log 2>&1 &
app_pid=$!

wid=""
for _ in $(seq 1 200); do
  for id in $(xdotool search --name 'limeCode' 2>/dev/null); do
    geom=$(xdotool getwindowgeometry --shell "$id" 2>/dev/null) || continue
    w=$(sed -n 's/^WIDTH=//p' <<<"$geom")
    h=$(sed -n 's/^HEIGHT=//p' <<<"$geom")
    if [ "$(( ${w:-0} * ${h:-0} ))" -gt 100000 ]; then wid=$id; break 2; fi
  done
  sleep 0.05
done

# document.title is not reflected in the native window title on WebKitGTK,
# so read the rendered tab label from a screenshot instead.
tab_text=""
if [ -n "$wid" ]; then
  win_geom=$(xdotool getwindowgeometry --shell "$wid" 2>/dev/null || true)
  win_x=$(sed -n 's/^X=//p' <<<"$win_geom")
  win_y=$(sed -n 's/^Y=//p' <<<"$win_geom")
  # The tab strip sits just above the geometry reported by xdotool.
  win_y=$(( ${win_y:-0} - 30 ))
  [ "$win_y" -lt 0 ] && win_y=0
  for _ in $(seq 1 200); do
    import -window root /tmp/opencode-bundle.png 2>/dev/null || true
    tab_text=$(convert /tmp/opencode-bundle.png \
      -crop "600x80+${win_x:-0}+${win_y}" +repage -resize 400% \
      -colorspace Gray -negate -threshold 55% png:- 2>/dev/null |
      tesseract stdin stdout --psm 6 2>/dev/null || true)
    case "$tab_text" in
      *check.rs*) break ;;
    esac
    sleep 0.05
  done
fi

ok=1
if [ -z "$wid" ]; then
  echo "FAIL: no AppImage window" >&2
  ok=0
else
  echo "AppImage launch: OK ($tab_text)"
  case "$tab_text" in
    *check.rs*) ;;
    *) echo "FAIL: AppImage did not open the test file ($tab_text)" >&2; ok=0 ;;
  esac
fi

kill "$app_pid" 2>/dev/null || true
wait "$app_pid" 2>/dev/null || true
kill "$wm_pid" "$xvfb_pid" 2>/dev/null || true
exit $((1 - ok))
