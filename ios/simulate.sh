#!/bin/bash
# simulate.sh <folder>: opens the built app in Apple's simulator and saves pictures of it. For a Mac with Xcode.
set -euo pipefail
shots="${1:?a folder for the pictures}"
mkdir -p "$shots"; shots="$(cd "$shots" && pwd)"
app="$(dirname "$0")/build/Build/Products/Debug-iphonesimulator/Earth Zoomies.app"
bundle=com.tylerboor-gif.earthzoomies
phone=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
phones = [d for runtime, devices in sorted(json.load(sys.stdin)["devices"].items()) if "iOS" in runtime for d in devices if d["name"].startswith("iPhone")]
pick = [d for d in phones if d["name"].endswith("Pro")] or phones
print(pick[-1]["udid"], file=sys.stdout); print(pick[-1]["name"], file=sys.stderr)')
step() { echo "$(date +%T) $*"; }
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }  # a Mac has no timeout command
step booting
xcrun simctl boot "$phone" || true
within 330 xcrun simctl bootstatus "$phone" -b > /dev/null || echo "::notice::the simulator was slow to start"
step installing
within 120 xcrun simctl install "$phone" "$app"
step opening
opened=$SECONDS
SIMCTL_CHILD_PLAY_AFTER=60 within 150 xcrun simctl launch --stdout="$shots/out.txt" --stderr="$shots/log.txt" "$phone" "$bundle" 2>&1 | tee "$shots/launch.txt" || echo "::notice::launch: $(tail -3 "$shots/launch.txt" | tr "\n" " ")"
trap 'xcrun simctl shutdown "$phone" & sleep 5' EXIT
picture=
while ((SECONDS - opened < 180)); do
  sleep 10
  # In the simulator the game's processes are ordinary ones, so their memory can be read.
  echo "$((SECONDS - opened)) s: $(ps -axo rss=,%cpu=,comm= | awk '/com.apple.WebKit|Earth Zoomies/ {n = split($0, part, /[.\/]/); printf "%s %d MB %d%%  ", part[n], $1 / 1024, $2}')" | tee -a "$shots/memory.txt"
  if [[ -z $picture ]] && ((SECONDS - opened > 120)); then
    picture=taken
    within 40 xcrun simctl io "$phone" screenshot "$shots/drop.png" 2> /dev/null || echo "no picture"
  fi
done
# One notice for each, because GitHub keeps only ten for a step.
tell() { echo "::notice::$1:%0A$(awk '{printf "%s%%0A", substr($0, 1, 700)}')"; }
{ grep -F 'GAME ' "$shots/log.txt" 2> /dev/null || echo none; } | sed 's/.*GAME/GAME/' | tell game
{ grep -vF 'GAME ' "$shots/log.txt" || echo none; } | tail -20 | tell log
awk 'NR % 2 == 0' "$shots/memory.txt" | tell memory
# What the graphics process says when it gives up.
within 90 xcrun simctl spawn "$phone" log show --last 6m --style compact --predicate '(process CONTAINS "WebKit" OR process == "Earth Zoomies" OR process == "ReportCrash" OR process == "SpringBoard") AND (eventMessage CONTAINS[c] "context lost" OR eventMessage CONTAINS[c] "GPUProcess" OR eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS[c] "command buffer" OR eventMessage CONTAINS[c] "memory limit" OR eventMessage CONTAINS[c] "lost context" OR eventMessage CONTAINS[c] "terminated")' > "$shots/webkit.txt" 2>&1 || true
cut -c1-420 "$shots/webkit.txt" | awk 'length > 60 && !seen[substr($0, 60, 120)]++' | tail -25 | tell webkit
(cd "$shots" && wc -c ./*) | tell files
# This Mac has the limits of a real iPhone, which other test machines do not.
if grep -qiE 'failed to link|failed to compile|MAX_[A-Z_]+' "$shots/log.txt"; then echo "::error::The graphics card refused a shader"; exit 1; fi
grep -q 'GAME playing' "$shots/log.txt" || { echo "::error::The drop never started"; exit 1; }
