"""Looks in the clouds' picture for the best place to fall: a gap that the afternoon sun shines into from the west, with big heaps on every side.

    python3 unreal/Plugins/ZoomiesSky/Tools/gap.py

Prints the numbers for Gap in ZoomiesSky.cpp. The sums are those of BODY in zoomiessky_setup.py. Needs numpy, scipy and Pillow.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

WEATHER, HEAP, SHARE = 208000.0, 26000.0, 0.3
picture = np.asarray(Image.open(Path(__file__).resolve().parents[1] / "Art/T_Sky_Heaps.png"), np.float32) / 255


def read(channel, u, v):
    size = picture.shape[0]
    return map_coordinates(picture[..., channel], [v * size - .5, u * size - .5], order=1, mode="grid-wrap")


step = 200.0
x, y = np.meshgrid(np.arange(0, WEATHER, step), np.arange(0, WEATHER, step))
much = SHARE * (.35 + 1.3 * read(1, x / WEATHER + .37, y / WEATHER + .37))
inside = np.clip((read(0, x / HEAP, y / HEAP) - 1 + much) / np.maximum(much, .05), 0, 1)


def moved(a, east, south):
    return np.roll(a, (-round(south / step), -round(east / step)), (0, 1))


blocked = np.zeros_like(inside)
for radius in (0, 400, 800, 1200, 1500):
    for turn in np.arange(8) * np.pi / 4:
        blocked = np.maximum(blocked, moved(inside, np.cos(turn) * radius, np.sin(turn) * radius))
for west in range(1800, 4800, 200):
    for aside in (-400, 0, 400):
        blocked = np.maximum(blocked, moved(inside, -west, aside))
least = np.full_like(inside, 9)
for turn in np.arange(6) * np.pi / 3:
    best = np.zeros_like(inside)
    for off in (-.35, 0, .35):
        for far in range(1900, 7000, 400):
            best = np.maximum(best, moved(inside, np.cos(turn + off) * far, np.sin(turn + off) * far) * (1 - far / 14000))
    least = np.minimum(least, best) if turn else best
    if turn == 0:
        total = best.copy()
    else:
        total += best
score = np.where(blocked <= 0, least * 3 + total, 0)
for _ in range(5):
    at = np.unravel_index(score.argmax(), score.shape)
    print(f"Gap({x[at]:.1f}, {y[at]:.1f}), score {score[at]:.2f}, clouds in {np.mean(much):.2f} of the sky")
    score[max(0, at[0] - 40):at[0] + 40, max(0, at[1] - 40):at[1] + 40] = 0
