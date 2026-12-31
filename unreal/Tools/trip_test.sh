#!/bin/bash
# Tests the way through space of ZoomiesTrip, without Unreal. Any word after it shows the trips.
cd "$(dirname "$0")/.." && out=$(mktemp -d) && trap 'rm -rf "$out"' EXIT
${CXX:-c++} -std=c++20 -O1 -Wall -Wextra -fsanitize=address,undefined -I Source/EarthZoomies -I Plugins/ZoomiesCore/Source/ZoomiesCore/Public Tools/trip_test.cpp Source/EarthZoomies/TripPath.cpp -o "$out/t" && "$out/t" "$@"
