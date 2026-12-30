#!/bin/bash
# An older package once more, to tell whether something new broke the game.   again.sh <old zip> <new number> <folder for the zip>
# It gets today's start.sh and a new number, so that the app on the Mac offers it like any other.
set -euo pipefail
old=$(realpath "$1") number=$2 name=Earth-Zoomies-Unreal-$2 out=$(realpath "$3")/Earth-Zoomies-Unreal-$2.zip
cd "$(dirname "$0")"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
unzip -q "$old" -d "$work/old"
mv "$work"/old/* "$work/$name"
cp -p start.sh "$work/$name/"
sed "s/<number>/$number/g" "READ ME.txt" > "$work/$name/READ ME.txt"
echo "first flight $number, again $(cat "$work/$name/package.txt")" > "$work/$name/package.txt"
rm -f "$out"; (cd "$work" && zip -qry -7 "$out" "$name")
echo "$out: $(cat "$work/$name/package.txt")"
