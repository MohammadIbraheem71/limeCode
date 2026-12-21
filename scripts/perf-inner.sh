#!/usr/bin/env bash
# Headless performance sampling: startup latency, idle RSS and large-file open.
set -uo pipefail

export DISPLAY=:99
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export NO_AT_BRIDGE=1
export HOME=/tmp

APP=/app/src-tauri/target/release/limecode
if [ ! -x "$APP" ]; then
  echo "Run ./scripts/build.sh first (release binary missing)" >&2
  exit 1
fi

mkdir -p /tmp/perf /tmp/.config/com.limecode.app
cat >/tmp/.config/com.limecode.app/settings.json <<'EOF'
{ "theme": "dark", "fontSize": 14, "tabSize": 4, "wordWrap": false, "autocomplete": true }
EOF
printf 'fn main() {}\n' >/tmp/perf/small.rs
# 10 MB of realistic source-like text.
yes 'fn sample() { let value = 123456789; /* PERF LARGE FILE */ }' |
  head -c 10485760 >/tmp/perf/large.rs

Xvfb :99 -screen 0 1600x1000x24 >/tmp/perf/xvfb.log 2>&1 &
XVFB_PID=$!
sleep 1
openbox >/tmp/perf/openbox.log 2>&1 &
WM_PID=$!
sleep 0.5

now_ms() { date +%s%3N; }

# Tauri also registers a tiny hidden helper window; take the largest one.
find_window() {
  local best="" best_area=0 id geom w h area
  for id in $(xdotool search --name 'limeCode' 2>/dev/null); do
    geom=$(xdotool getwindowgeometry --shell "$id" 2>/dev/null) || continue
    w=$(sed -n 's/^WIDTH=//p' <<<"$geom")
    h=$(sed -n 's/^HEIGHT=//p' <<<"$geom")
    area=$(( ${w:-0} * ${h:-0} ))
    # Ignore the tiny hidden helper window Tauri registers at startup.
    if [ "$area" -gt 100000 ] && [ "$area" -gt "$best_area" ]; then
      best="$id"
      best_area=$area
    fi
  done
  echo "$best"
}

WID=""
WINDOW_MS=0
TITLE_MS=0

wait_for_window() {
  local start=$1 wid
  for _ in $(seq 1 200); do
    wid=$(find_window)
    if [ -n "$wid" ]; then
      WID=$wid
      WINDOW_MS=$(( $(now_ms) - start ))
      return 0
    fi
    sleep 0.05
  done
  return 1
}

# WebKitGTK does not mirror document.title into the native window title, so
# read the rendered tab label from a screenshot instead.
tab_shown() {
  local needle=$1 shot=/tmp/perf/tab.png text geom x y
  [ -n "$WID" ] || return 1
  geom=$(xdotool getwindowgeometry --shell "$WID" 2>/dev/null) || return 1
  x=$(sed -n 's/^X=//p' <<<"$geom")
  y=$(sed -n 's/^Y=//p' <<<"$geom")
  # The tab strip sits just above the geometry reported by xdotool.
  y=$(( ${y:-0} - 30 ))
  [ "$y" -lt 0 ] && y=0
  import -window root "$shot" 2>/dev/null || return 1
  text=$(convert "$shot" -crop "600x80+${x:-0}+${y}" +repage -resize 400% \
    -colorspace Gray -negate -threshold 55% png:- 2>/dev/null |
    tesseract stdin stdout --psm 6 2>/dev/null || true)
  printf '%s' "$text" | grep -qi "$needle"
}

wait_for_tab() {
  local needle=$1 start=$2
  for _ in $(seq 1 200); do
    if tab_shown "$needle"; then
      TITLE_MS=$(( $(now_ms) - start ))
      return 0
    fi
    sleep 0.05
  done
  return 1
}

# Sum VmRSS for the app and all of its descendant processes (WebKit helpers).
tree_rss_kb() {
  local pid=$1 total=0 child
  for child in $(ps --ppid "$pid" -o pid= 2>/dev/null); do
    total=$(( total + $(tree_rss_kb "$child") ))
  done
  local rss
  rss=$(awk '/^VmRSS:/ {print $2}' "/proc/$pid/status" 2>/dev/null)
  echo $(( total + ${rss:-0} ))
}

# PSS counts shared libraries once per process fraction, so it is a fairer
# footprint number than summing per-process RSS across WebKit helpers.
tree_pss_kb() {
  local pid=$1 total=0 child
  for child in $(ps --ppid "$pid" -o pid= 2>/dev/null); do
    total=$(( total + $(tree_pss_kb "$child") ))
  done
  local pss
  pss=$(awk '/^Pss:/ {print $2}' "/proc/$pid/smaps_rollup" 2>/dev/null)
  echo $(( total + ${pss:-0} ))
}

stop() {
  kill "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
}

start=$(now_ms)
"$APP" /tmp/perf/small.rs >/tmp/perf/small.log 2>&1 &
APP_PID=$!
if wait_for_window "$start"; then small_ms=$WINDOW_MS; else small_ms=timeout; fi
if wait_for_tab 'small.rs' "$start"; then small_title_ms=$TITLE_MS; else small_title_ms=timeout; fi
sleep 2
idle_kb=$(tree_rss_kb "$APP_PID")
idle_pss_kb=$(tree_pss_kb "$APP_PID")
stop

start=$(now_ms)
"$APP" /tmp/perf/large.rs >/tmp/perf/large.log 2>&1 &
APP_PID=$!
if wait_for_window "$start"; then large_ms=$WINDOW_MS; else large_ms=timeout; fi
if wait_for_tab 'large.rs' "$start"; then large_title_ms=$TITLE_MS; else large_title_ms=timeout; fi
sleep 1
large_kb=$(tree_rss_kb "$APP_PID")
large_pss_kb=$(tree_pss_kb "$APP_PID")
stop

kill "$WM_PID" "$XVFB_PID" 2>/dev/null || true

printf 'cold start to window:      %s ms (target < 400)\n' "$small_ms"
printf 'small file tab rendered:   %s ms\n' "$small_title_ms"
printf 'idle RSS (app + helpers):  %s MB\n' "$(( ${idle_kb:-0} / 1024 ))"
printf 'idle PSS (app + helpers):  %s MB (target < 120)\n' "$(( ${idle_pss_kb:-0} / 1024 ))"
printf '10 MB file tab rendered:   %s ms (target < 1000)\n' "$large_title_ms"
printf '10 MB file RSS:            %s MB\n' "$(( ${large_kb:-0} / 1024 ))"
printf '10 MB file PSS:            %s MB\n' "$(( ${large_pss_kb:-0} / 1024 ))"
