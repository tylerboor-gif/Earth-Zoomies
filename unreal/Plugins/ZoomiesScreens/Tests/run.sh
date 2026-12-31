#!/bin/sh
# Tests of the plain C++ parts. Needs only a C++20 compiler.
cd "$(dirname "$0")" && out=$(mktemp -d) && ${CXX:-c++} -std=c++20 -Wall -Wextra -Werror -fsanitize=address,undefined -I../Source/ZoomiesScreens/Public screens_test.cpp -o "$out/t" && "$out/t"
