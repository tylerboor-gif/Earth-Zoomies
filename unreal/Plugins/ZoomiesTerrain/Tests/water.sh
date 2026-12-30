#!/bin/bash
# Asks about real places. usage: water.sh <folder for downloads> name=lat,lon ...
set -e
cd "$(dirname "$0")/.."
out=$1; mkdir -p "$out"
python3 -I - "$@" <<'P'
import io, json, math, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
out, *spots = sys.argv[1:]
def get(url): return subprocess.run(['curl', '-fsS', '--retry', '3', '-m', '40', url], capture_output=True, check=True).stdout
street = json.loads(get('https://tiles.openfreemap.org/planet'))['tiles'][0]
def fetch(tile):
    x, y = tile
    if not os.path.exists(f'{out}/{x}-{y}.pbf'): open(f'{out}/{x}-{y}.pbf', 'wb').write(get(street.replace('{z}', '14').replace('{x}', str(x)).replace('{y}', str(y))))
    if not os.path.exists(f'{out}/{x}-{y}.rgb'): open(f'{out}/{x}-{y}.rgb', 'wb').write(Image.open(io.BytesIO(get(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/14/{x}/{y}.png'))).convert('RGB').tobytes())
tiles = set()
for spot in spots:
    lat, lon = map(float, spot.split('=')[1].split(','))
    x, y = int((lon + 180) / 360 * 16384), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 16384)
    tiles |= {(x + i, y + j) for i in (-1, 0, 1) for j in (-1, 0, 1)}
with ThreadPoolExecutor(8) as pool: list(pool.map(fetch, tiles))
P
c++ -std=c++20 -O2 -Wall -Wextra -pthread -I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public Tests/water_test.cpp Source/ZoomiesTerrain/Core/*.cpp -o "$out/water_test"
"$out/water_test" "$@"
