#!/bin/bash
# Draws the pictures of real places with real photos. Needs ../../get-cesium.sh, for its reader of pictures.
# usage: photos.sh <folder for downloads and pictures> name=lat,lon,level,tiles across ...
set -e
cd "$(dirname "$0")/.."
out=$1; shift; mkdir -p "$out"
streets=$(curl -fsS https://tiles.openfreemap.org/planet | python3 -I -c 'import json, sys; print(json.load(sys.stdin)["tiles"][0].split("/{z}")[0])')
c++ -std=c++20 -O2 -Wall -Wextra -Wno-unused-function -DREAL -pthread -isystem ../CesiumForUnreal/Source/ThirdParty/include -I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public Tests/photo_test.cpp Source/ZoomiesTerrain/Core/*.cpp -o "$out/photo_test"
"$out/photo_test" "$out" "$streets" "$@"
