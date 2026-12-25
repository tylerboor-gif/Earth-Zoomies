"""Spreads leaf colour under the clear pixels and writes the files the game loads.

    python tools/plants/pack_trees.py [work folder of bake_trees.mjs]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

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


# What a sunlit leaf of each kind sends back, red, green and blue in linear light. Scans were lit
# differently, so each kind is multiplied until its mean is this. Bark and twigs, never greener than red, stay.
LEAVES = {
    'oak': (.037, .056, .018), 'maple': (.041, .064, .020), 'linden': (.037, .060, .020), 'locust': (.056, .078, .024),
    'birch': (.052, .073, .025), 'pine': (.033, .048, .021), 'spruce': (.025, .041, .023), 'cypress': (.025, .038, .016),
    'palm': (.044, .062, .019), 'acacia': (.048, .060, .022), 'eucalyptus': (.048, .060, .033), 'rainforest': (.026, .049, .015),
    'olive': (.056, .066, .038), 'shrub': (.040, .062, .021), 'sagebrush': (.090, .096, .062), 'blossom': (.23, .10, .13),
}

OUT.mkdir(parents=True, exist_ok=True)
sprays = np.array(Image.open(WORK / 'sprays.png').convert('RGBA'))


def tones(sprays):
    for index, (name, want) in enumerate(LEAVES.items()):
        y, x = index // 4 * 512, index % 4 * 512
        cell = sprays[y:y + 512, x:x + 512]
        yield np.asarray(want) / ((cell[..., :3][cell[..., 3] > 127] / 255) ** 2.2).mean(0)


def toned(picture, tones, columns, twig=1):
    size = picture.shape[0] // columns
    for index, tone in enumerate(tones):
        y, x = index // columns * size, index % columns * size
        cell = picture[y:y + size, x:x + size]
        colour = cell[..., :3].astype('f4')
        # The last kind is in blossom, and its petals are leaves too.
        leaf = np.clip((colour[..., 1] / np.maximum(colour[..., 0], 1) - .98) / .10, 0, 1) if index < 15 else np.clip((colour.max(-1) / np.maximum(colour.min(-1), 1) - 1.35) / .15, 0, 1)
        colour *= (leaf[..., None] * (tone - twig) + twig) ** (1 / 2.2)
        cell[..., :3] = np.clip(colour, 0, 255)


tones = list(tones(sprays))
# Twigs in the leaf pictures sit in the shade of the leaves.
toned(sprays, tones, 4, .22)
leaves = bleed(sprays[..., :3], (sprays[..., 3] > 127).astype('f4'), 512)
Image.fromarray(np.dstack([leaves, sprays[..., 3]])).save(OUT / 'sprays.webp', quality=86, alpha_quality=90, method=4, exact=True)
Image.open(WORK / 'bark.png').convert('RGB').save(OUT / 'bark.webp', quality=82, method=4)

meta = json.loads((WORK / 'trees.json').read_text())
wide = meta['frame'] * meta['frames'] * meta['columns']
colour = np.fromfile(WORK / 'colour.raw', 'u1').reshape(wide, wide, 4).copy()
# The pictures are lit as leaves are, which is too bright for bark.
toned(colour, tones, meta['columns'], .6)
shape = np.fromfile(WORK / 'shape.raw', 'u1').reshape(wide, wide, 4)
cover = colour[..., 3].astype('f4') / 255
Image.fromarray(np.dstack([bleed(colour[..., :3], cover, meta['frame']), colour[..., 3]])).save(OUT / 'far-colour.webp', quality=84, alpha_quality=85, method=4, exact=True)
# Shape is soft, so half the size is enough: slant across and up, openness, and depth.
half = lambda a: a.reshape(wide // 2, 2, wide // 2, 2, -1).mean((1, 3))
filled = bleed(shape, cover, meta['frame'])
Image.fromarray(np.round(half(filled.astype('f4'))).astype('u1')).save(OUT / 'far-shape.webp', quality=90, alpha_quality=90, method=4, exact=True)


def grain(kinds, seed, size=512, count=240):
    """A heap of leaf sprays as light and dark that repeats without a seam. Near .5 on average."""
    rng = np.random.default_rng(seed)
    sheet = Image.new('LA', (size, size), (26, 255))
    raw = Image.open(WORK / 'sprays.png').convert('RGBA')
    cells = []
    for kind in kinds:
        cell = raw.crop((kind % 4 * 512, kind // 4 * 512, kind % 4 * 512 + 512, kind // 4 * 512 + 512))
        grey = np.asarray(cell.convert('L'), 'f4')
        cover = np.asarray(cell)[..., 3]
        cells.append((np.clip(grey / grey[cover > 127].mean() * 150, 0, 255), cover))
    for i in range(count):
        grey, cover = cells[i % len(cells)]
        # The first sprays lie deep in the crown and dark, the last on top and light.
        shade = (.22 + 1.0 * (i / count) ** 1.4) * rng.uniform(.75, 1.25)
        wide = int(rng.uniform(120, 200))
        spray = Image.fromarray(np.dstack([np.clip(grey * shade, 0, 255), cover]).astype('u1'), 'LA').resize((wide, wide), Image.LANCZOS).rotate(rng.uniform(0, 360), expand=True)
        x, y = (int(v) for v in rng.integers(0, size, 2))
        for dx in (0, -size):
            for dy in (0, -size):
                sheet.paste(spray, (x + dx, y + dy), spray.getchannel('A'))
    light = np.asarray(sheet.getchannel('L'), 'f4') / 255
    # Without its broad light and dark, nobody sees it repeat.
    return np.clip((light / ndimage.gaussian_filter(light, 40, mode='wrap') - 1) * .75 + .5, 0, 1)


# Leaves for the tree pictures when they are seen larger than they were taken: red for broad leaves, green for needles.
broad, needles = grain([0, 1, 2, 4], 3), grain([5, 6], 4)
Image.fromarray((np.dstack([broad, needles, broad]) * 255).astype('u1')).save(OUT / 'far-grain.webp', quality=80, method=4)
(OUT / 'trees.bin').write_bytes((WORK / 'trees.bin').read_bytes())
(OUT / 'trees.json').write_text(json.dumps(meta, separators=(',', ':')))
for file in sorted(OUT.iterdir()):
    print(file.name, file.stat().st_size // 1024, 'KB')
