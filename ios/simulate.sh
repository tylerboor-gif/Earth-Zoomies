#!/bin/bash
# simulate.sh <folder>: opens the built app in Apple's simulator and saves pictures of it. For a Mac with Xcode.
set -euo pipefail
shots="${1:?a folder for the pictures}"
mkdir -p "$shots"
app="$(dirname "$0")/build/Build/Products/Debug-iphonesimulator/Earth Zoomies.app"
bundle=com.tylerboor-gif.earthzoomies
phone=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
phones = [d for runtime, devices in sorted(json.load(sys.stdin)["devices"].items()) if "iOS" in runtime for d in devices if d["name"].startswith("iPhone")]
pick = [d for d in phones if d["name"].endswith("Pro")] or phones
print(pick[-1]["udid"], file=sys.stdout); print(pick[-1]["name"], file=sys.stderr)')
step() { echo "$(date +%T) $*"; }
step booting
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b > /dev/null
step installing
xcrun simctl install "$phone" "$app"
step opening
SIMCTL_CHILD_PLAY_AFTER=75 xcrun simctl launch "$phone" "$bundle"
# In the simulator the game's processes are ordinary ones, so their memory can be read.
(while sleep 5; do
  echo "$(date +%T) $(ps -axo rss=,comm= | awk '/com.apple.WebKit/ {n = split($0, part, "."); printf "%s %d MB  ", part[n], $1 / 1024}')"
done > "$shots/memory.txt") &
trap 'kill %1' EXIT
for at in 20 70 100 130 180; do
  sleep $((at - ${last:-0})); last=$at
  step "picture after $at seconds"
  xcrun simctl io "$phone" screenshot "$shots/after-$at-seconds.png" 2> /dev/null
done
xcrun simctl spawn "$phone" log show --last 5m --style compact --predicate 'process == "Earth Zoomies" OR process BEGINSWITH "com.apple.WebKit"' > "$shots/log.txt" 2>&1 || true
# One notice for each, because GitHub keeps only ten for a step.
tell() { echo "::notice::$1:%0A$(awk '{printf "%s%%0A", substr($0, 1, 300)}')"; }
{ grep -F 'GAME ' "$shots/log.txt" || echo none; } | sed 's/.*GAME/GAME/' | tell game
{ grep -iE 'terminat|jetsam|crash|refused|App Transport' "$shots/log.txt" || echo none; } | head -20 | tell trouble
awk 'NR % 3 == 0' "$shots/memory.txt" | tell memory
(cd "$shots" && wc -c ./*) | tell files
