#!/usr/bin/env python3
"""Makes the two pictures of ../Art: the clouds as seen from space, and the stars. Needs numpy, scipy, Pillow and a network.
usage: make_space.py <folder for downloads>

Clouds: NASA's daily pictures of the whole Earth (VIIRS on Suomi NPP, from GIBS, free to use). What is brighter on one day
than usual at that spot is cloud. Stars: the Yale Bright Star Catalogue, 5th edition, in the public domain."""
import gzip
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

DAYS, SHOWN = [f"2026-09-{day}" for day in range(12, 30, 2)], 4
WIDE, HIGH = 4096, 2048
keep, art = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "Art"
WRAP = ("nearest", "wrap")


def fetch(address, name):
    file = keep / name
    if not file.exists():
        file.write_bytes(urllib.request.urlopen(address, timeout=60).read())
    return file


def day(name):
    whole = Image.new("RGB", (5120, 2560))
    for y in range(5):
        for x in range(10):
            whole.paste(Image.open(fetch(f"https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/{name}/250m/3/{y}/{x}.jpg", f"{name}_{y}_{x}.jpg")), (x * 512, y * 512))
    return np.asarray(whole.resize((WIDE, HIGH), Image.LANCZOS)).astype(np.float32).min(2) / 255


with ThreadPoolExecutor(4) as pool:
    days = np.stack(list(pool.map(day, DAYS)))
north = np.abs(90 - (np.arange(HIGH) + 0.5) / HIGH * 180)[:, None]
usual = ndimage.gaussian_filter(np.percentile(days, 20, axis=0), 3, mode=WRAP)
one = days[SHOWN]
# The sun's glitter on the sea is bright too, but smooth: no texture, and nothing dark in between.
low = ndimage.gaussian_filter(ndimage.minimum_filter(one, size=21, mode=WRAP), 7, mode=WRAP)
rough = ndimage.gaussian_filter(np.abs(one - ndimage.gaussian_filter(one, 3, mode=WRAP)), 7, mode=WRAP)
sure = np.maximum(np.clip((one - 0.42) / 0.15, 0, 1), np.clip((rough - 0.012) / 0.02, 0, 1))
sure = np.maximum(ndimage.gaussian_filter(sure, 2, mode=WRAP), np.clip((north - 28) / 8, 0, 1))
glitter = np.where(low < 0.55, low, np.clip(1.1 - low, 0, 0.55)) * np.clip((38 - north) / 8, 0, 1)
below = np.maximum(usual, glitter)
cloud = np.clip((one - below - 0.05) / np.maximum(0.86 - below, 0.2), 0, 1) * sure
cloud = 0.65 * cloud + 0.35 * cloud * cloud * (3 - 2 * cloud)
# Towards the poles it is night on some days, and there is nothing to compare with.
south = (np.arange(HIGH) > HIGH / 2)[:, None]
cloud *= np.clip((np.where(south, 72, 79) - north) / 6, 0, 1)
Image.fromarray((cloud * 255 + 0.5).astype("uint8")).save(art / "T_CloudsFromSpace.jpg", quality=80)

sky = np.zeros((HIGH, WIDE), np.float32)
for line in gzip.decompress(fetch("http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz", "bsc5.dat.gz").read_bytes()).decode("latin-1").splitlines():
    if not line[75:90].strip() or not line[102:107].strip():
        continue
    lon = (int(line[75:77]) + int(line[77:79]) / 60 + float(line[79:83]) / 3600) * 15
    lat = (int(line[84:86]) + int(line[86:88]) / 60 + int(line[88:90]) / 3600) * (-1 if line[83] == "-" else 1)
    bright = np.clip((6.6 - float(line[102:107])) / 7, 0.02, 1)
    x, y, flat = (lon + 180) % 360 / 360 * WIDE, (90 - lat) / 180 * HIGH, max(np.cos(np.radians(lat)), 0.05)
    size, reach = 0.45 + 0.75 * bright, 4
    for row in range(max(0, int(y) - reach), min(HIGH, int(y) + reach + 1)):
        columns = np.arange(int(x - reach / flat), int(x + reach / flat) + 1)
        spot = bright ** 1.5 * np.exp(-(((columns + 0.5 - x) * flat) ** 2 + (row + 0.5 - y) ** 2) / (2 * size * size))
        sky[row, columns % WIDE] = np.maximum(sky[row, columns % WIDE], spot)
Image.fromarray((np.clip(sky, 0, 1) * 255 + 0.5).astype("uint8")).save(art / "T_Stars.png", optimize=True)
