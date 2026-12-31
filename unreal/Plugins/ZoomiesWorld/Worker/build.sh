#!/bin/sh
# usage: build.sh <output file>. Builds the program that puts homes and streets together, on the player's own Mac.
# Unreal's editor isn't allowed to run compiled scripts, and is five times slower without. This program is signed for it.
# The game looks for it at Binaries/Mac/ZoomiesPlaceWorker in this plugin, and does the work itself if it isn't there.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$1
[ -n "$out" ] || { echo "usage: build.sh <output file>" >&2; exit 2; }
core=$here/../Source/ZoomiesWorld/Private/Core
new=$out.new
mkdir -p "$(dirname "$out")"
# Nothing to do if it is newer than all of its sources.
fresh=yes
[ -x "$out" ] || fresh=
for name in main.cpp build.sh; do [ "$here/$name" -nt "$out" ] && fresh=; done
for name in PlaceHost.h PlaceHost.cpp PlaceRemote.h PlaceRemote.cpp; do [ "$core/$name" -nt "$out" ] && fresh=; done
if [ -z "$fresh" ]; then
	rights=$(mktemp)
	trap 'rm -f "$rights" "$new"' EXIT
	cat > "$rights" <<-'PLIST'
		<?xml version="1.0" encoding="UTF-8"?>
		<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
		<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>
	PLIST
	xcrun --sdk macosx clang++ -std=c++20 -O2 -mmacosx-version-min=14.0 "$here/main.cpp" "$core/PlaceHost.cpp" "$core/PlaceRemote.cpp" -framework JavaScriptCore -o "$new"
	codesign --force --sign - --entitlements "$rights" "$new"
	mv -f "$new" "$out"
fi
"$out" --test "$here/../Content/Place"
