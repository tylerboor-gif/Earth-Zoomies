#!/bin/sh
# usage: run.sh [x y [lat lon]]: the street tile to build, at zoom 14, and where in it to read the laser scan. Leaves the answers in a new folder.
set -e
cd "$(dirname "$0")/../.."
place=$PWD out=$(mktemp -d) engine=$(ls /usr/lib/*/libjavascriptcoregtk-6.0.so.1)
g++ -std=c++20 -O2 -Wall -Wextra -DZOOMIES_PLACE_TEST -Iplace/test place/test/host.cpp unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceHost.cpp unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceRemote.cpp -o "$out/host" "$engine" -lcurl -ljpeg -lwebp -lpng -lpthread &
g++ -std=c++20 -O2 -Wall -Wextra -DZOOMIES_PLACE_TEST -Iplace/test unreal/Plugins/ZoomiesWorld/Worker/main.cpp unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceHost.cpp unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceRemote.cpp -o "$out/worker" "$engine" -lpthread &
g++ -std=c++20 -O2 -Wall -Wextra place/test/file.cpp -o "$out/file" &
wait
cd "$out"
x=${1:-4846} y=${2:-6159}
PLACE_WORKER=$out/worker ./host "$place/unreal/Plugins/ZoomiesWorld/Content/Place" builder.js "{\"op\":\"tile\",\"x\":$x,\"y\":$y}" "{\"op\":\"middle\",\"x\":$x,\"y\":$y,\"blocks\":[27,28,35,36]}" "{\"op\":\"photo\",\"x\":$x,\"y\":$y,\"zoom\":17}" "{\"op\":\"trees\",\"x\":$x,\"y\":$y}" "{\"op\":\"models\"}" ${3:+"{\"op\":\"measure\",\"lat\":$3,\"lon\":$4}"}
./file answer-*.bin
echo "$out"
