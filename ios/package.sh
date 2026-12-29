#!/bin/bash
# package.sh <output folder>: builds the game and zips it with the Xcode project, ready to open on a Mac.
set -euo pipefail
output="${1:?an output folder}"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
cd "$(dirname "$0")/.."
npm run build
rm -rf ios/game
cp -R dist ios/game
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
name="Earth Zoomies for iPhone"
mkdir "$stage/$name"
cp -R ios/EarthZoomies ios/EarthZoomies.xcodeproj ios/game "ios/Read Me.txt" "$stage/$name/"
find "$stage" -depth \( -name .DS_Store -o -name xcuserdata \) -exec rm -rf {} +
rm -f "$output/Earth-Zoomies-iPhone.zip"
(cd "$stage" && zip -qry "$output/Earth-Zoomies-iPhone.zip" "$name")
echo "$output/Earth-Zoomies-iPhone.zip"
