"""Compose the grass and ground plant pictures for src/plants/ground-plants.js.

    python tools/plants/bake_ground.py [folder with the downloaded scans]

Each leaf, blade and flower is cut from a Poly Haven scan (CC0) and set into eight clumps.
Missing scans are downloaded.
"""
import json
import math
import sys
import urllib.request
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

OUT = Path(__file__).resolve().parents[2] / 'public/world/plants/ground-plants.webp'
WORK = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/ground-scans')
CELL, SCALE = 512, 2
SIZE = CELL * SCALE
# Clumps are built on a wider sheet and then squeezed into their cell, so no leaf is cut off.
WIDE = round(SIZE * 1.7)
rng = np.random.default_rng(12)

# Where each piece lies in its scan, in 900ths, and which side it grows from.
PIECES = {
    'tuft': ('grass_medium_01', [(180, 668, 425, 797), (535, 678, 720, 772), (25, 782, 182, 884), (218, 798, 450, 886), (520, 800, 712, 893)], 'down'),
    'seed': ('grass_medium_01', [(756, 8, 806, 152), (826, 40, 878, 215), (846, 200, 896, 500)], 'down'),
    'blade': ('grass_medium_02', [(30, 10, 160, 868), (325, 205, 372, 652), (600, 150, 711, 805), (770, 15, 880, 898), (130, 150, 272, 728)], 'down'),
    'dead': ('grass_medium_02', [(400, 50, 552, 690), (495, 400, 570, 725), (400, 50, 552, 690)], 'down'),
    'sprig': ('grass_bermuda_01', [(318, 25, 428, 282), (480, 25, 600, 210), (40, 375, 172, 490), (255, 360, 415, 487), (480, 320, 650, 494), (700, 285, 845, 495)], 'down'),
    'stalk': ('grass_bermuda_01', [(40, 610, 155, 890), (205, 565, 350, 890), (380, 615, 555, 896), (625, 595, 780, 896)], 'down'),
    'frond': ('fern_02', [(78, 98, 212, 855), (282, 18, 412, 688), (642, 98, 752, 805), (462, 455, 566, 868), (490, 22, 594, 448)], 'down'),
    'rosette': ('dandelion_01', [(20, 198, 150, 835)], 'down'),
    'rosetteside': ('dandelion_01', [(280, 705, 868, 892)], 'right'),
    'flower': ('dandelion_01', [(525, 15, 706, 226), (725, 15, 888, 220)], 'down'),
    'nettle': ('nettle_plant', [(335, 562, 526, 862)], 'down'),
    'dock': ('weed_plant_02', [(125, 438, 606, 700), (300, 685, 822, 896)], 'right'),
    'round': ('celandine_01', [(670, 112, 864, 316), (388, 38, 540, 208)], 'down'),
}


def scan(asset, kind):
    for name in {'colour': ['Diffuse'], 'alpha': ['Alpha']}[kind]:
        for folder in (WORK, WORK / 'tex'):
            for end in ('jpg', 'png'):
                if (path := folder / f'{asset}_{name}.{end}').exists():
                    return Image.open(path)
        agent = {'User-Agent': 'game-asset-baker'}
        index = json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=agent)))
        files = index[name]['2k']
        end = 'jpg' if 'jpg' in files else 'png'
        WORK.mkdir(parents=True, exist_ok=True)
        (WORK / f'{asset}_{name}.{end}').write_bytes(urllib.request.urlopen(urllib.request.Request(files[end]['url'], headers=agent)).read())
        return Image.open(WORK / f'{asset}_{name}.{end}')


def cut():
    sheets, pieces = {}, {}
    for name, (asset, boxes, side) in PIECES.items():
        if asset not in sheets:
            colour, alpha = scan(asset, 'colour').convert('RGB'), scan(asset, 'alpha').convert('L')
            if alpha.size != colour.size:
                alpha = alpha.resize(colour.size)
            sheets[asset] = np.asarray(colour), np.asarray(alpha)
        colour, alpha = sheets[asset]
        k = colour.shape[0] / 900
        pieces[name] = []
        for box in boxes:
            x0, y0, x1, y1 = (round(v * k) for v in box)
            rgb, mask = colour[y0:y1, x0:x1], alpha[y0:y1, x0:x1]
            # Keep the plant and drop the smears that pad the scan.
            solid = mask > 150
            labels, count = ndi.label(ndi.binary_dilation(solid, iterations=2))
            sizes = ndi.sum(solid, labels, range(1, count + 1))
            keep = np.isin(labels, 1 + np.flatnonzero(sizes > sizes.max() * .3))
            mask = np.where(keep & (mask > 90), mask, 0).astype('u1')
            ys, xs = np.nonzero(mask)
            image = Image.fromarray(np.dstack([rgb, mask])[ys.min():ys.max() + 1, xs.min():xs.max() + 1], 'RGBA')
            pieces[name].append(image.rotate(-90, expand=True) if side == 'right' else image)
    return pieces


PLANTS = cut()


def tone(image, gain, wash=0.0, towards=(120, 118, 80)):
    data = np.asarray(image).astype('f4')
    rgb = data[..., :3]
    grey = rgb.mean(-1, keepdims=True) / 100
    rgb = (rgb * (1 - wash) + np.array(towards, 'f4') * grey * wash) * np.array(gain, 'f4')
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), data[..., 3:]]).astype('u1'), 'RGBA')


def place(sheet, image, x, y, tall, lean, gain=1.0, wash=0.0, towards=(120, 118, 80), wide=1.0):
    """Stand a piece with its root at (x, y), `tall` of the cell high, leaning by some degrees."""
    h = max(2, round(tall * SIZE))
    w = max(2, round(h * image.width / image.height * wide))
    gain = (gain,) * 3 if np.isscalar(gain) else gain
    image = tone(image.resize((w, h), Image.LANCZOS), gain, wash, towards)
    if rng.random() < .5:
        image = image.transpose(Image.FLIP_LEFT_RIGHT)
    # Turn about the root, wherever it is on the lower edge.
    foot = np.asarray(image)[-max(2, h // 25):, :, 3].max(0)
    root = np.flatnonzero(foot > 60).mean() if (foot > 60).any() else w / 2
    reach = math.ceil(math.hypot(h, w)) + 2
    room = Image.new('RGBA', (reach * 2, reach * 2))
    room.paste(image, (round(reach - root), reach - h))
    room = room.rotate(-lean, Image.BICUBIC, center=(reach, reach))
    paste(sheet, room, round((x - .5) * SIZE + WIDE / 2) - reach, round(y * SIZE) - reach)


def paste(sheet, image, x, y):
    left, top = max(0, -x), max(0, -y)
    right, bottom = min(image.width, WIDE - x), min(image.height, SIZE - y)
    if right > left and bottom > top:
        sheet.alpha_composite(image.crop((left, top, right, bottom)), (x + left, y + top))


pick = lambda name: PLANTS[name][rng.integers(len(PLANTS[name]))]
vary = lambda spread=.16: tuple(rng.uniform(1 - spread, 1 + spread) * np.array([rng.uniform(.95, 1.07), 1, rng.uniform(.93, 1.05)]))
cell = lambda: Image.new('RGBA', (WIDE, SIZE))


def grass(names, count, spread, low, high, lean, behind=.72, **look):
    sheet = cell()
    for i in range(count):
        depth = i / count
        x = .5 + rng.normal(0, spread)
        x = min(.93, max(.07, x))
        shade = behind + (1.04 - behind) * depth
        place(sheet, pick(names[rng.integers(len(names))]), x, 1.004, rng.uniform(low, high) * (1 - .18 * depth),
              (x - .5) * lean * 2 + rng.normal(0, 9), np.array(vary()) * shade, **look)
    return sheet


def lawn(flowers):
    sheet = cell()
    for i in range(120):
        x = rng.uniform(.0, 1.0)
        sprig = rng.random() < .16
        place(sheet, pick('sprig' if sprig else 'blade'), x, 1.004, rng.uniform(.22, .42) if sprig else rng.uniform(.40, .93), rng.normal(0, 15),
              np.array(vary()) * (.66 + .40 * i / 120), wide=1.0 if sprig else 1.5)
    if flowers:
        for i in range(9):
            place(sheet, pick('rosette'), .5 + rng.normal(0, .06), 1.0, rng.uniform(.34, .52), (i - 4) * 17 + rng.normal(0, 5), vary(.12))
        for x, tall in ((.40, .82), (.62, .66)):
            place(sheet, pick('blade'), x, 1.0, tall, 0, (.95, .85, .62), wide=.8)
            place(sheet, pick('flower'), x, 1.05 - tall + .06, .19, rng.uniform(-30, 30), (.94, .90, .8))
    return sheet


def meadow(seeded):
    sheet = grass(['blade', 'blade', 'blade', 'dead'] if not seeded else ['blade', 'blade', 'dead'], 58, .15, .42, .97, 34)
    if seeded:
        for i in range(9):
            x = .5 + rng.normal(0, .12)
            lean, tall = (x - .5) * 60 + rng.normal(0, 5), rng.uniform(.62, .80)
            place(sheet, pick('dead'), x, 1.0, tall, lean, (.80, .84, .66), wide=.5)
            place(sheet, pick('seed'), x + math.sin(math.radians(lean)) * tall, 1.0 - math.cos(math.radians(lean)) * tall + .05, rng.uniform(.16, .24), lean * 1.3, (1.18, 1.10, .92))
    return sheet


def fern():
    sheet = cell()
    for i, lean in enumerate((-66, 62, -48, 46, -30, 27, -13, 11, 0)):
        place(sheet, pick('frond'), .5 + lean / 1500, 1.0, .56 + .30 * math.cos(math.radians(lean * 1.2)), lean + rng.normal(0, 4), np.array(vary(.1)) * (.74 + .035 * i), wide=1.45)
    return sheet


def weed():
    sheet = cell()
    for i in range(7):
        place(sheet, pick('dock'), .5 + rng.normal(0, .04), 1.0, rng.uniform(.36, .60), (-66 + 22 * i) + rng.normal(0, 5), np.array(vary(.12)) * rng.uniform(.82, 1.04), wide=.62)
    for i in range(26):
        x, up = .5 + rng.normal(0, .13), rng.uniform(.30, 1.05)
        place(sheet, pick('nettle'), x, 1.0 - up * .62, rng.uniform(.17, .25), (x - .5) * 300 + rng.normal(0, 30), np.array(vary(.12)) * (.8 + .015 * i))
    for i in range(10):
        place(sheet, pick('blade'), .5 + rng.normal(0, .10), 1.0, rng.uniform(.4, .86), rng.normal(0, 20), vary())
    return sheet


STRAW = dict(wash=.86, towards=(176, 152, 104))
dry = lambda: grass(['blade', 'dead', 'dead'], 58, .13, .40, .94, 40, **STRAW)
desert = lambda: grass(['blade', 'dead', 'blade'], 84, .055, .38, .90, 330, behind=.6, wash=.7, towards=(150, 142, 104))


def bleed(image):
    """Spread leaf colour under the clear pixels, so mipmaps have no dark rims."""
    data = np.asarray(image).astype('f4') / 255
    alpha = data[..., 3:]
    total, seen = data[..., :3] * alpha, alpha.copy()
    for sigma in (1.5, 6, 24, 90):
        colour = np.dstack([ndi.gaussian_filter(data[..., i] * alpha[..., 0], sigma) for i in range(3)])
        amount = ndi.gaussian_filter(alpha[..., 0], sigma)[..., None]
        fill = np.clip(1 - seen, 0, 1) * (amount > 1e-4)
        total += colour / np.maximum(amount, 1e-4) * fill
        seen += fill
    return Image.fromarray((np.dstack([np.clip(total, 0, 1), alpha]) * 255).astype('u1'), 'RGBA')


def fit(sheet):
    """Trim the empty sides, evenly about the root."""
    seen = np.flatnonzero((np.asarray(sheet)[..., 3] > 60).sum(0) > 3)
    half = max(WIDE / 2 - seen.min(), seen.max() - WIDE / 2, SIZE / 4) + 6
    return sheet.crop((round(WIDE / 2 - half), 0, round(WIDE / 2 + half), SIZE)).resize((CELL, CELL), Image.LANCZOS), half * 2 / SIZE


CLUMPS = [lambda: lawn(False), lambda: lawn(True), lambda: meadow(False), lambda: meadow(True), dry, fern, weed, desert]


def bake(index):
    global rng
    rng = np.random.default_rng(40 + index)
    small, shape = fit(CLUMPS[index]())
    return bleed(small), shape


if __name__ == '__main__':
    atlas = Image.new('RGBA', (CELL * 4, CELL * 2))
    with Pool(3) as pool:
        for i, (small, shape) in enumerate(pool.imap(bake, range(len(CLUMPS)))):
            data = np.asarray(small).astype('f4')
            solid = data[..., 3] > 128
            linear = (data[..., :3][solid] / 255) ** 2.2
            # The shader needs each clump's shape and mean light: see CLUMPS in ground-plants.js.
            print(i, 'width over height', round(shape, 2), 'cover', round(float(solid.mean()), 2), 'mean', np.round(linear.mean(0), 3))
            atlas.paste(small, (i % 4 * CELL, i // 4 * CELL))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT, quality=84, method=4, exact=True)
    print(OUT, OUT.stat().st_size // 1024, 'KB')
