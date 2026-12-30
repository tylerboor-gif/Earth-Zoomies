#!/bin/sh
# Tests the parts that need no Unreal. Usage: Tests/run.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
core="$here/../Source/ZoomiesLaser/Private/Core"
for test in "$here"/test_*.cpp; do
	name=$(basename "$test" .cpp)
	${CXX:-clang++} -std=c++20 -O2 -g -Wall -Wextra -Wshadow -Werror -fno-rtti -fno-exceptions ${SANITIZE:+-fsanitize=address,undefined} -I "$core" "$test" "$core"/*.cpp -o "$out/$name"
	"$out/$name"
done
rm -rf "$out"
