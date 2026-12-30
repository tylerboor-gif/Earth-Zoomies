"""Bakes the small repeating pictures behind the outdoor light: water waves, cloud cover and cloud detail.

    python tools/light/bake.py

Everything is computed from a fixed seed, so nothing here needs a credit.
Needs numpy and Pillow.
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'public/world/light'
rng = np.random.default_rng(1903)


def byte(a, low=0.0, high=1.0):
    return (np.clip((a - low) / (high - low), 0, 1) * 255 + .5).astype(np.uint8)


def even(a):
    """Spreads values evenly over 0..1, so that a threshold is also a share of the area."""
    order = np.empty(a.size)
    order[np.argsort(a, axis=None)] = np.linspace(0, 1, a.size)
    return order.reshape(a.shape)


def cloud_noise(shape, slope, low, high, stretch=None):
    """Random waves that wrap around, stronger the longer they are."""
    axes = np.meshgrid(*[np.fft.fftfreq(n) * n for n in shape], indexing='ij')
    if stretch:
        axes = [a * s for a, s in zip(axes, stretch)]
    k = np.sqrt(sum(a * a for a in axes))
    spectrum = np.where((k >= low) & (k <= high), np.maximum(k, 1e-6) ** -slope, 0)
    out = np.fft.ifftn(spectrum * np.exp(2j * np.pi * rng.random(shape))).real
    return out / out.std()


def cells(size, count, dimensions):
    """Distance to the nearest of some scattered points, wrapping around: billows, once turned over."""
    grid = np.stack(np.meshgrid(*[np.arange(size) / size * count] * dimensions, indexing='ij'), -1)
    points = rng.random((count,) * dimensions + (dimensions,))
    best = np.full(grid.shape[:-1], 9.0)
    home = np.floor(grid).astype(int)
    for step in np.ndindex(*(3,) * dimensions):
        cell = home + np.array(step) - 1
        spot = points[tuple(np.moveaxis(cell % count, -1, 0))] + cell
        best = np.minimum(best, np.sqrt(((grid - spot) ** 2).sum(-1)))
    return 1 - np.clip(best, 0, 1)


def waves(size=512):
    """Slopes in red and green, height in blue. Wind waves run mostly one way."""
    kx, ky = np.meshgrid(np.fft.fftfreq(size) * size, np.fft.fftfreq(size) * size)
    k = np.hypot(kx, ky)
    turn = np.arctan2(ky, kx) - .6
    spectrum = np.where((k >= 3) & (k < 110), np.maximum(k, 1) ** -2.15, 0) * (.22 + .78 * np.cos(turn) ** 2)
    field = spectrum * np.exp(2j * np.pi * rng.random((size, size)))
    height = np.fft.ifft2(field).real
    height /= height.std()
    # Real water has sharp crests and long flat troughs.
    height = np.exp(height * .34)
    height = (height - height.mean()) / height.std()
    east = (np.roll(height, -1, 1) - np.roll(height, 1, 1))
    south = (np.roll(height, -1, 0) - np.roll(height, 1, 0))
    spread = max(east.std(), south.std()) * 4
    picture = np.stack([byte(east, -spread, spread), byte(south, -spread, spread), byte(even(height))], -1)
    Image.fromarray(picture).save(OUT / 'waves.png')


def cover(size=512):
    """Red: where cumulus stands. Green: ragged edges. Blue: thin high streaks."""
    broad = cloud_noise((size, size), 2.0, 2, 16)
    heaps = cells(size, 22, 2) * .6 + cells(size, 47, 2) * .4
    red = even(broad + (heaps - heaps.mean()) / heaps.std() * .85)
    green = even(cloud_noise((size, size), 1.9, 8, 150))
    blue = even(cloud_noise((size, size), 2.2, 2, 120, stretch=(1, .22)))
    Image.fromarray(np.stack([byte(red), byte(green), byte(blue)], -1)).save(OUT / 'cloud-cover.png')


def billows(size=64):
    """A cube of cauliflower detail, laid out as eight by eight slices."""
    cube = even(cells(size, 4, 3) * .55 + cells(size, 9, 3) * .30 + cells(size, 17, 3) * .15)
    sheet = byte(cube).reshape(8, 8, size, size).transpose(0, 2, 1, 3).reshape(size * 8, size * 8)
    Image.fromarray(sheet).save(OUT / 'cloud-billows.png')


OUT.mkdir(parents=True, exist_ok=True)
waves()
cover()
billows()
