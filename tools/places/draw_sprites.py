"""Draw the rock-grain image for src/real-places.js.

    python tools/places/draw_sprites.py

The image is drawn here from scratch, so it carries no third-party licence.
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'public/world/places'
rng = np.random.default_rng(7)


def fractal(size, exponent, low=1):
    """Noise that tiles, because it is built from whole waves."""
    fy, fx = np.meshgrid(np.fft.fftfreq(size) * size, np.fft.rfftfreq(size) * size, indexing='ij')
    f = np.hypot(fx, fy)
    power = np.where(f >= low, np.maximum(f, 1) ** -exponent, 0)
    wave = np.fft.irfft2(power * np.exp(2j * np.pi * rng.random(f.shape)), (size, size))
    return (wave - wave.mean()) / wave.std()


def cells(size, count):
    points = rng.random((count, 2)) * size
    around = np.concatenate([points + [i * size, j * size] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    y, x = np.mgrid[0:size, 0:size]
    warp = 9 * fractal(size, 1.7, 2), 9 * fractal(size, 1.7, 2)
    distance, _ = cKDTree(around).query(np.dstack([y + warp[0], x + warp[1]]).reshape(-1, 2), k=2)
    return (distance[:, 1] - distance[:, 0]).reshape(size, size)


def grain():
    size = 1024
    crack = 1 - np.clip(cells(size, 46) / 5.5, 0, 1)
    fine = 1 - np.clip(cells(size, 420) / 3, 0, 1)
    height = fractal(size, 1.55, 2) * .15 + fractal(size, .9, 24) * .06 - crack * .26 - fine * .06 + .55
    speckle = np.clip(.5 + .17 * fractal(size, .35, 90) + .10 * fractal(size, 1.3, 3), 0, 1)
    litter = np.clip(.5 + .20 * fractal(size, .75, 18) + .07 * fractal(size, 1.6, 2), 0, 1)
    data = np.dstack([speckle, np.clip(height, 0, 1), litter])
    return Image.fromarray((data * 255).astype('u1'))


OUT.mkdir(parents=True, exist_ok=True)
grain().save(OUT / 'grain.webp', quality=90, method=4)
