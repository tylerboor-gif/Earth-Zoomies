"""Bake the scanned surfaces of public/world/surfaces and their list, src/surfaces/catalog.js.

    python tools/surfaces/bake.py [folder with the downloaded scans] [names to bake again]

Every surface becomes two pictures of 1024 pixels that repeat without a seam:
  <name>-colour.webp  how each spot differs from the surface's average colour (1 is stored as .533)
  <name>-form.webp    red and green: slope to the right and up. blue: height
Missing scans are downloaded. All of them are from Poly Haven, CC0.
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/world/surfaces'
WORK = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/surface-scans')
SIZE = 1024
BRIGHTEST = 4  # the most a spot can outshine the average

# name: scan, metres that one picture covers, roughness, share of its broad blotches kept, whether it may be shuffled to hide repeats
SURFACES = {
    'lawn': (None, 1.5, .78, 1, True),
    'straw': ('withered_grass', 2, .86, .35, True),
    'meadow': ('leafy_grass', 2, .84, .35, True),
    'soil': ('grass_path_3', 1, .90, .3, True),
    'litter': ('forest_leaves_03', 2.3, .72, .5, True),
    'gravel': ('gravel_floor_02', 2, .82, .4, True),
    'sand': ('gravelly_sand', 2.48, .90, .35, True),
    'asphalt': ('asphalt_pit_lane', 2, .74, .3, True),
    'oldAsphalt': ('asphalt_02', 3, .80, .5, True),
    'broomed': ('brushed_concrete_03', 2, .84, .35, True),
    'concrete': ('granular_concrete', 2.4, .80, .4, True),
    'slabs': ('concrete_pavement', 1.8, .78, .6, False),
    'pavers': ('pavement_06', 1.8, .80, .6, False),
    'brick': ('red_brick', 1.4, .84, .1, False),
    'stucco': ('white_stucco_02', 1.8, .88, .4, True),
    'ashlar': ('white_sandstone_bricks', 2, .88, .25, False),
    'rubble': ('stone_wall_04', 1.7, .86, .35, False),
    'cast': ('painted_concrete_02', 4, .72, .4, True),
    'limestone': ('rough_concrete', 1.23, .86, .4, True),
    'shingles': (None, 2, .92, 1, False),
    'slate': ('roof_slates_02', 3, .76, .25, False),
    'clay': ('clay_roof_tiles_02', 2.5, .80, .7, False),
    'boards': ('wood_planks_grey', 1.5, .72, .5, False),
}


def scan(asset, kind):
    path = WORK / f'{asset}_{kind}.jpg'
    if not path.exists():
        WORK.mkdir(parents=True, exist_ok=True)
        subprocess.run(['curl', '-sSf', '--retry', '3', '-o', path,
                        f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/{asset}/{asset}_{kind}_2k.jpg'], check=True)
    return Image.open(path)


def linear(values):
    return (np.asarray(values, np.float32) / 255) ** 2.2


def shrink(values, size=SIZE):
    """Average whole blocks, so that the seams still meet."""
    by = values.shape[0] // size
    return values.reshape(size, by, size, by, -1).mean((1, 3))


def slopes(height, depth, metres):
    """The normal of a height picture. depth: metres from its lowest to its highest."""
    step = metres / height.shape[0]
    right = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * depth / (2 * step)
    up = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * depth / (2 * step)
    normal = np.dstack([-right, -up, np.ones_like(height)])
    return normal / np.linalg.norm(normal, axis=2, keepdims=True)


def even(colour, keep, reach):
    """Take out broad blotches, which would give the repeat away."""
    broad = np.dstack([ndi.gaussian_filter(colour[..., i], reach, mode='wrap') for i in range(3)])
    average = colour.mean((0, 1))
    return colour * (average / broad) ** (1 - keep), average


def read(asset):
    colour = shrink(linear(scan(asset, 'diff').convert('RGB')))
    normal = shrink(np.asarray(scan(asset, 'nor_gl').convert('RGB'), np.float32) / 127.5 - 1)
    height = shrink(np.asarray(scan(asset, 'disp').convert('L'), np.float32)[..., None] / 255)[..., 0]
    return colour, normal / np.linalg.norm(normal, axis=2, keepdims=True), height


def lawn(metres):
    """Mown grass from above: thatch, and some 70,000 blades in the colours of scanned ones."""
    rng = np.random.default_rng(5)
    big = SIZE * 3
    per = big / metres
    ground, _, _ = read('withered_grass')
    ground = ground * np.array([.34, .36, .20]) * .5
    colour = Image.fromarray((np.clip(ground, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).resize((big, big), Image.BICUBIC)
    height = Image.new('L', (big, big), 0)
    ink, rise = ImageDraw.Draw(colour), ImageDraw.Draw(height)
    count = 70000
    # Clumps of a hand's width grow a little taller and greener than what lies between them.
    clumps = ndi.gaussian_filter(rng.standard_normal((128, 128)), 3, mode='wrap')
    clumps /= np.abs(clumps).max()
    for i in range(count):
        level = i / count
        x, y = rng.random(2) * big
        clump = clumps[int(y / big * 128) % 128, int(x / big * 128) % 128]
        long_ = per * rng.uniform(.018, .046) * (1 + .3 * clump)
        way, bend = rng.random() * 2 * np.pi, rng.normal(0, .5)
        wide = per * rng.uniform(.0011, .0022)
        points = []
        for t in np.linspace(0, 1, 5):
            a = way + bend * t
            points.append((x + np.cos(a) * long_ * t, y + np.sin(a) * long_ * t, wide * (1 - t ** 2.2 * .9), a))
        outline = [(px - np.sin(a) * w, py + np.cos(a) * w) for px, py, w, a in points]
        outline += [(px + np.sin(a) * w, py - np.cos(a) * w) for px, py, w, a in reversed(points)]
        light = (.30 + .75 * level) * rng.uniform(.72, 1.28) * (1 + .18 * clump)
        if rng.random() < .05:
            tone = np.array([.36, .30, .15])
        else:
            tone = np.array([.105, .185, .045]) * np.array([rng.uniform(.75, 1.45), 1, rng.uniform(.7, 1.3)])
        paint = tuple(int(v) for v in np.clip(tone * light, 0, 1) ** (1 / 2.2) * 255)
        tall = int(np.clip(40 + 190 * level + 25 * clump, 0, 255))
        for ox in (-big, 0, big):
            for oy in (-big, 0, big):
                if not (-long_ < x + ox < big + long_ and -long_ < y + oy < big + long_):
                    continue
                moved = [(px + ox, py + oy) for px, py in outline]
                ink.polygon(moved, fill=paint)
                rise.polygon(moved, fill=tall)
    height = np.asarray(height, np.float32) / 255
    soft = ndi.gaussian_filter(height, 1.4, mode='wrap')
    normal = shrink(slopes(soft, .012, metres))
    return shrink(linear(colour)), normal / np.linalg.norm(normal, axis=2, keepdims=True), shrink(soft[..., None])[..., 0]


def shingles(metres):
    """Laminated asphalt shingles, 14 cm to the course, covered with the grains of a scanned gravel."""
    rng = np.random.default_rng(9)
    grains, _, bump = read('gravel_floor_02')
    # The gravel's stones are far bigger than a roof's grains, so the picture is laid four times each way.
    grains, bump = (np.tile(np.asarray(v[::4, ::4]), (4, 4, 1)[:v.ndim]) for v in (grains, bump))
    grains = grains / grains.mean((0, 1))
    courses = 14
    tall = SIZE / courses
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    row = np.floor(y / tall).astype(int)
    at = (y % tall) / tall  # 0 under the course above, 1 at the open edge
    tone, height = np.ones((SIZE, SIZE)), np.zeros((SIZE, SIZE))
    for r in range(courses):
        edges = [0.]
        while edges[-1] < SIZE - 60:
            edges.append(edges[-1] + rng.uniform(55, 165))
        edges[-1] = SIZE
        shift = rng.uniform(0, SIZE)
        for i, (a, b) in enumerate(zip(edges, edges[1:])):
            inside = (row == r) & (((x + shift) % SIZE) >= a) & (((x + shift) % SIZE) < b)
            raised = i % 2 == 0
            tone[inside] = rng.uniform(.72, 1.30)
            height[inside] = (.55 if raised else .25) + .35 * at[inside]
            # The upper layer throws a band of dark grains on the lower one, as the makers print it.
            if not raised:
                tone[inside & (at < .22)] *= .62
    height += (bump - .5) * .22
    shade = 1 - .55 * np.exp(-(at * tall) / 5)
    colour = np.array([.115, .108, .100]) * tone[..., None] * grains ** .8 * shade[..., None]
    height = np.clip(height, 0, 1)
    return colour, slopes(ndi.gaussian_filter(height, .7, mode='wrap'), .009, metres), height


def bake(name):
    asset, metres, rough, keep, loose = SURFACES[name]
    colour, normal, height = read(asset) if asset else {'lawn': lawn, 'shingles': shingles}[name](metres)
    colour, average = even(colour, keep, SIZE / (9 if loose else 16))
    ratio = np.clip(colour / average, 0, BRIGHTEST)
    ratio /= ratio.mean((0, 1))
    if asset and not loose:
        # A wall that bulges would shade the same band dark in every repeat.
        height = height - ndi.gaussian_filter(height, SIZE / 16, mode='wrap') * (1 - keep)
    low, high = np.percentile(height, (1, 99))
    height = np.clip((height - low) / max(high - low, .02), 0, 1)
    OUT.mkdir(parents=True, exist_ok=True)
    stored = np.clip(ratio / BRIGHTEST, 0, 1) ** .5  # the shader squares it
    Image.fromarray((stored * 255 + .5).astype(np.uint8)).save(OUT / f'{name}-colour.webp', quality=80, method=6)
    form = np.dstack([normal[..., 0] * .5 + .5, normal[..., 1] * .5 + .5, height])
    Image.fromarray((np.clip(form, 0, 1) * 255 + .5).astype(np.uint8)).save(OUT / f'{name}-form.webp', quality=82, method=6)
    return name, {'metres': metres, 'rough': rough, 'loose': loose, 'colour': [round(float(v), 4) for v in average], 'middle': round(float(height.mean()), 3)}


if __name__ == '__main__':
    chosen = sys.argv[2:] or list(SURFACES)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda job: scan(*job), [(SURFACES[n][0] or 'gravel_floor_02', k) for n in chosen for k in ('diff', 'nor_gl', 'disp')]))
    listed = OUT / 'surfaces.json'
    found = json.loads(listed.read_text()) if listed.exists() else {}
    from multiprocessing import Pool
    with Pool(4) as pool:
        found.update(pool.map(bake, chosen))
    listed.write_text(json.dumps({n: found[n] for n in SURFACES if n in found}, indent=1))
    lines = [f"  {{ name: '{n}', metres: {f['metres']}, rough: {f['rough']}, loose: {str(f['loose']).lower()}, middle: {f['middle']}, colour: {f['colour']} }},"
             for n in SURFACES if (f := found.get(n))]
    (ROOT / 'src/surfaces/catalog.js').write_text('\n'.join([
        '// Written by tools/surfaces/bake.py. The order is the order of layers in the library.',
        '// metres: what one picture covers. loose: may be shuffled to hide repeats. middle: average height. colour: average, linear.',
        'export const SURFACES = [', *lines, ']', '']))
