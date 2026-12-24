"""Spreads leaf colour under the clear pixels and writes the files the game loads.

    python tools/plants/pack_trees.py [work folder of bake_trees.mjs]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

WORK = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/plant-bake')
OUT = Path(__file__).resolve().parents[2] / 'public/world/plants'


def bleed(colour, cover, block):
    """Fill clear pixels from ever coarser averages of the leaves, inside each square block only."""
    size = colour.shape[0]
    levels, c, w = [], colour.astype('f4') * cover[..., None], cover.astype('f4')
    step = 1
    while step < block:
        levels.append((c, w))
        c = c.reshape(c.shape[0] // 2, 2, c.shape[1] // 2, 2, -1).sum((1, 3))
        w = w.reshape(w.shape[0] // 2, 2, w.shape[1] // 2, 2).sum((1, 3))
        step *= 2
    fill = c / np.maximum(w, 1e-6)[..., None]
    for c, w in reversed(levels):
        fill = fill.repeat(2, 0).repeat(2, 1)
        fill = np.where(w[..., None] > 1e-3, c / np.maximum(w, 1e-6)[..., None], fill)
    assert fill.shape[0] == size
    return np.clip(fill, 0, 255).astype('u1')


OUT.mkdir(parents=True, exist_ok=True)
sprays = np.asarray(Image.open(WORK / 'sprays.png').convert('RGBA'))
leaves = bleed(sprays[..., :3], (sprays[..., 3] > 127).astype('f4'), 512)
Image.fromarray(np.dstack([leaves, sprays[..., 3]])).save(OUT / 'sprays.webp', quality=86, alpha_quality=90, method=4, exact=True)
Image.open(WORK / 'bark.png').convert('RGB').save(OUT / 'bark.webp', quality=82, method=4)

meta = json.loads((WORK / 'trees.json').read_text())
wide = meta['frame'] * meta['frames'] * meta['columns']
colour = np.fromfile(WORK / 'colour.raw', 'u1').reshape(wide, wide, 4)
shape = np.fromfile(WORK / 'shape.raw', 'u1').reshape(wide, wide, 4)
cover = colour[..., 3].astype('f4') / 255
Image.fromarray(np.dstack([bleed(colour[..., :3], cover, meta['frame']), colour[..., 3]])).save(OUT / 'far-colour.webp', quality=84, alpha_quality=85, method=4, exact=True)
# Shape is soft, so half the size is enough: slant across and up, openness, and depth.
half = lambda a: a.reshape(wide // 2, 2, wide // 2, 2, -1).mean((1, 3))
filled = bleed(shape, cover, meta['frame'])
Image.fromarray(np.round(half(filled.astype('f4'))).astype('u1')).save(OUT / 'far-shape.webp', quality=90, alpha_quality=90, method=4, exact=True)
(OUT / 'trees.bin').write_bytes((WORK / 'trees.bin').read_bytes())
(OUT / 'trees.json').write_text(json.dumps(meta, separators=(',', ':')))
for file in sorted(OUT.iterdir()):
    print(file.name, file.stat().st_size // 1024, 'KB')
