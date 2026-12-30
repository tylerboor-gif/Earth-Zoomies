#!/bin/sh
# Plays the quests without Unreal. Needs a C++ compiler and ZoomiesFlight beside this plugin.
# With the browser game's node_modules there, `node Tests/boxes.mjs > /tmp/walls` and `Tests/run.sh /tmp/walls` put Babylon's walls in the way.
set -e
cd "$(dirname "$0")"
out="${TMPDIR:-/tmp}/zoomies-quest-test"
flight=../../ZoomiesFlight/Source/ZoomiesFlight/Core
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra -Wno-missing-field-initializers -fsanitize=address,undefined "-DTESTS=\"$PWD\"" \
  ../Source/ZoomiesQuest/Core/QuestPlay.cpp $flight/Flight.cpp quest_test.cpp -o "$out"
"$out" "$@"
