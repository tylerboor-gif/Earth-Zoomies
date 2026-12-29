#!/bin/sh
# Needs only a C++ compiler, not Unreal.
set -e
cd "$(dirname "$0")"
out="${TMPDIR:-/tmp}/zoomies-flyer-test"
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra -Wshadow -Werror -fsanitize=address,undefined flyer_test.cpp -o "$out"
"$out"
