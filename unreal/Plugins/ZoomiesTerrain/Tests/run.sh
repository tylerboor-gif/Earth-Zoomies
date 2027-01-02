#!/bin/sh
# Tests the terrain without Unreal, with made-up ground and without a network.
set -e
cd "$(dirname "$0")/.."
out=${TMPDIR:-/tmp}/terrain_test
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra ${SANITIZE:+-fsanitize=$SANITIZE} -pthread -I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public Tests/terrain_test.cpp Source/ZoomiesTerrain/Core/*.cpp -o "$out"
"$out" Content/Data/seas.bin
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra ${SANITIZE:+-fsanitize=$SANITIZE} -pthread -I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public Tests/water_test.cpp Source/ZoomiesTerrain/Core/*.cpp -o "$out-water"
"$out-water"
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra ${SANITIZE:+-fsanitize=$SANITIZE} -pthread -I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public Tests/photo_test.cpp Source/ZoomiesTerrain/Core/*.cpp -o "$out-photo"
"$out-photo"
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra ${SANITIZE:+-fsanitize=$SANITIZE} -pthread -I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public Tests/bare_test.cpp Source/ZoomiesTerrain/Core/*.cpp -o "$out-bare"
"$out-bare"
