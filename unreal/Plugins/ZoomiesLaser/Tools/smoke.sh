#!/bin/sh
# Makes Resources/Effects/*.png again: about four minutes on four cores. Needs g++ and Python with Pillow.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
g++ -std=c++20 -O3 -march=native -ffast-math -fopenmp "$here/smoke.cpp" -o "$out/smoke"
mkdir -p "$here/../Resources/Effects"
for what in ${*:-puff blast fire}; do
	"$out/smoke" "$what" "$out/$what.rgba" 256
	python3 -c "
import sys
from PIL import Image
Image.frombytes('RGBA', (2048, 2048), open(sys.argv[1], 'rb').read()).save(sys.argv[2], optimize=True)" "$out/$what.rgba" "$here/../Resources/Effects/T_Laser$(echo "$what" | cut -c1 | tr a-z A-Z)$(echo "$what" | cut -c2-).png"
	[ -z "$KEEP" ] || cp "$out/$what.rgba" "$KEEP"
done
rm -rf "$out"
