"""Bakes the repeating pictures that the clouds are cut from, into ../Art.

    python3 unreal/Plugins/ZoomiesSky/Tools/bake.py

Everything comes from a fixed seed, so nothing here needs a credit. Needs numpy, scipy and Pillow.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

OUT = Path(__file__).resolve().parents[1] / "Art"
rng = np.random.default_rng(2604)


def byte(a):
    return (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)


def even(a):
    """Spreads values evenly over 0 to 1, so that a threshold is also a share of the space."""
    order = np.empty(a.size, np.float32)
    order[np.argsort(a, axis=None)] = np.linspace(0, 1, a.size, dtype=np.float32)
    return order.reshape(a.shape)


def scaled(a):
    low, high = np.percentile(a, [.5, 99.5])
    return np.clip((a - low) / (high - low), 0, 1)


def waves(shape, slope, low, high, stretch=None):
    """Random waves that wrap around, stronger the longer they are."""
    axes = np.meshgrid(*[np.fft.fftfreq(n) * n for n in shape], indexing="ij", sparse=True)
    if stretch:
        axes = [a * s for a, s in zip(axes, stretch)]
    k = np.sqrt(sum(a * a for a in axes))
    spectrum = np.where((k >= low) & (k <= high), np.maximum(k, 1e-6) ** -slope, 0)
    out = np.fft.ifftn(spectrum * np.exp(2j * np.pi * rng.random(shape))).real
    return out / out.std()


def bubbles(size, count, dimensions):
    """1 in the middle of scattered cells, 0 far from all of them. Wraps around."""
    cells = np.stack(np.meshgrid(*[np.arange(count)] * dimensions, indexing="ij"), -1).reshape(-1, dimensions)
    points = (cells + rng.random(cells.shape)) / count
    grid = np.stack(np.meshgrid(*[(np.arange(size) + .5) / size] * dimensions, indexing="ij"), -1).reshape(-1, dimensions)
    distance = cKDTree(points % 1.0, boxsize=1.0).query(grid, workers=-1)[0] * count
    return 1 - np.clip(distance, 0, 1).reshape((size,) * dimensions).astype(np.float32)


def heaps(size=1024):
    """Red: where heaps of cloud stand, big and small. Green: how high each may grow. Blue: thin streaks of ice, far above."""
    groups = waves((size, size), 1.6, 1, 7)
    big, middle, small = bubbles(size, 9, 2), bubbles(size, 21, 2), bubbles(size, 46, 2)
    red = even(groups * .55 + (big * .5 + middle * .33 + small * .17 - .45) * 3.4)
    green = scaled(waves((size, size), 1.5, 2, 20) + big * 2.0)
    bent = waves((size, size), 2.6, 1, 6) * 26
    streaks = waves((size, size), 1.7, 2, 200, stretch=(1, .16))
    y, x = np.mgrid[0:size, 0:size]
    streaks = streaks[(y + bent).astype(int) % size, x]
    patches = even(waves((size, size), 2.0, 1, 5))
    blue = np.clip(even(streaks) * 1.3 - .45, 0, 1) * np.clip(patches * 2 - .7, 0, 1)
    Image.fromarray(np.stack([byte(red), byte(green), byte(blue)], -1)).save(OUT / "T_Sky_Heaps.png", optimize=True)


def billows(size=128, across=16):
    """A cube cut into slices, 16 by 8. Red: big soft billows with a hint of mist. Green: small cauliflower."""
    mist = scaled(waves((size,) * 3, 2.1, 3, 40))
    cells = bubbles(size, 5, 3) * .6 + bubbles(size, 10, 3) * .28 + bubbles(size, 20, 3) * .12
    red = even(scaled(cells) + mist * .32)
    fine = bubbles(size, 8, 3) * .55 + bubbles(size, 17, 3) * .3 + bubbles(size, 34, 3) * .15
    green = even(fine)
    sheet = np.stack([byte(red), byte(green), np.zeros_like(byte(red))], -1)
    down = size // across
    sheet = sheet.reshape(down, across, size, size, 3).transpose(0, 2, 1, 3, 4).reshape(size * down, size * across, 3)
    Image.fromarray(sheet).save(OUT / "T_Sky_Billows.png", optimize=True)


OUT.mkdir(parents=True, exist_ok=True)
heaps()
billows()
