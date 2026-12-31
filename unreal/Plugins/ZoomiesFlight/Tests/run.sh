#!/bin/sh
# Builds and runs the flight model's tests. Needs only a C++ compiler, not Unreal.
set -e
cd "$(dirname "$0")/.."
python3 Tools/tuning.py --check
out="${TMPDIR:-/tmp}/zoomies-flight-test"
flags="-std=c++20 -O1 -g -Wall -Wextra -Wshadow -Werror -Wno-missing-field-initializers -fsanitize=address,undefined"
# The water's checks run beside the flight's. With a folder as argument they also write scenes for water_look.mjs and impact_look.mjs.
(${CXX:-c++} $flags Source/ZoomiesFlight/Core/WaterFx.cpp Tests/water_test.cpp -o "$out-water" && "$out-water" "$@") &
water=$!
(${CXX:-c++} $flags Source/ZoomiesFlight/Core/WaterFx.cpp Source/ZoomiesFlight/Core/ImpactFx.cpp Tests/impact_test.cpp -o "$out-impact" && "$out-impact" "$@") &
impact=$!
${CXX:-c++} $flags Source/ZoomiesFlight/Core/Flight.cpp Source/ZoomiesFlight/Core/ChaseCamera.cpp Source/ZoomiesFlight/Core/EyeCamera.cpp Tests/flight_test.cpp -o "$out"
"$out"
wait $water
wait $impact
