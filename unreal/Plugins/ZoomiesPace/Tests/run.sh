#!/bin/sh
# Tests when the picture steps down and up, without Unreal.
set -e
cd "$(dirname "$0")/.."
out=${TMPDIR:-/tmp}/pace_test
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra ${SANITIZE:+-fsanitize=$SANITIZE} -I Source/ZoomiesPace/Core Tests/pace_test.cpp -o "$out"
"$out"
