#!/bin/sh
# Tests the parts that need no Unreal. Usage: Tests/run.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
core="$here/../Source/ZoomiesMusic/Core"
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra -Wshadow -Wconversion -Werror ${SANITIZE:+-fsanitize=address,undefined} -I "$core" "$here/music_test.cpp" "$core/Jukebox.cpp" -o "$out/music_test"
"$out/music_test" "$here/.."
rm -rf "$out"
