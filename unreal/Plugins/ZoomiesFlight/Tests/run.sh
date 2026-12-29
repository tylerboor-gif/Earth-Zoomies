#!/bin/sh
# Builds and runs the flight model's tests. Needs only a C++ compiler, not Unreal.
set -e
cd "$(dirname "$0")/.."
python3 Tools/tuning.py --check
out="${TMPDIR:-/tmp}/zoomies-flight-test"
${CXX:-c++} -std=c++20 -O1 -g -Wall -Wextra -Wshadow -Werror -Wno-missing-field-initializers -fsanitize=address,undefined \
  Source/ZoomiesFlight/Core/Flight.cpp Source/ZoomiesFlight/Core/ChaseCamera.cpp Tests/flight_test.cpp -o "$out"
"$out"
