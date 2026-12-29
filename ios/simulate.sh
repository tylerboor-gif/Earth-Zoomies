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
step() { echo "::notice::$(date +%T) $*"; }
step booting
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b > /dev/null
step installing
xcrun simctl install "$phone" "$app"
step opening
xcrun simctl launch "$phone" "$bundle"
# In the simulator the game's processes are ordinary ones, so their memory can be read.
(while sleep 5; do
  echo "$(date +%T) $(ps -axo rss=,comm= | awk '/WebKit.*(WebContent|GPU)/ {n = split($2, part, "/"); printf "%s %d MB  ", part[n], $1 / 1024}')"
done > "$shots/memory.txt") &
trap 'kill %1' EXIT
for at in 15 45 90 150; do
  sleep $((at - ${last:-0})); last=$at
  step "picture after $at seconds"
  xcrun simctl io "$phone" screenshot "$shots/after-$at-seconds.png" 2> /dev/null
done
xcrun simctl spawn "$phone" log show --last 4m --style compact --predicate 'process == "Earth Zoomies" OR process BEGINSWITH "com.apple.WebKit"' > "$shots/log.txt" 2>&1 || true
grep -iE 'terminat|jetsam|crash|refused|App Transport' "$shots/log.txt" | head -20 | while read -r line; do echo "::notice::$line"; done
awk 'NR % 5 == 0' "$shots/memory.txt" | while read -r line; do echo "::notice::$line"; done
