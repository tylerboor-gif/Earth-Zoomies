#!/bin/sh
# Tests the parts that need no Unreal. Usage: Tests/run.sh [folder for a WAV of a whole flight]
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
core="$here/../Source/ZoomiesSound/Core"
${CXX:-c++} -std=c++20 -O2 -g -Wall -Wextra -Wshadow -Wconversion -Werror ${SANITIZE:+-fsanitize=address,undefined} -I "$core" "$here/sound_test.cpp" "$core"/*.cpp -o "$out/sound_test"
"$out/sound_test" "$here/.." $1
rm -rf "$out"
