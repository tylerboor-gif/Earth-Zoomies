"""Fetches the stone scans of the wonders from Poly Haven (CC0) in 4K, in the same colours as the small web textures.

usage: python -I fetch_scans.py <download folder> <output folder> [4k|8k]
Writes <name>_color.jpg, <name>_normal.jpg and <name>_rough.jpg, as in public/world/wonders/stone.
"""
import json, os, sys, urllib.request
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]; res = sys.argv[3] if len(sys.argv) > 3 else '4k'
Image.MAX_IMAGE_PIXELS = None
# the same numbers as in tools/wonders/bake_scans.py and build_rhodes_scans.py
STONES = {
    'limestone': ('rock_boulder_dry', (167, 147, 116), .7), 'crag': ('marble_cliff_03', (196, 180, 156), .55),
    'ashlar': ('sandstone_blocks_05', (212, 194, 166), .9), 'plaster': ('rough_plaster_broken', (167, 147, 116), .6),
    'earth': ('dry_ground_rocks', (104, 82, 56), .9), 'rhodes-plaster': ('painted_plaster_wall', (206, 200, 190), .35),
}

def get(url, path=None):
    data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'curl/8'}), timeout=300).read()
    if path: open(path, 'wb').write(data)
    return data

os.makedirs(src, exist_ok=True); os.makedirs(out, exist_ok=True)
for name, (asset, mean, keep) in STONES.items():
    files = None
    for part, kind in (('color', 'Diffuse'), ('normal', 'nor_gl'), ('rough', 'Rough')):
        path = f'{src}/{asset}_{part}_{res}.jpg'
        if not os.path.exists(path):
            files = files or json.loads(get(f'https://api.polyhaven.com/files/{asset}')); get(files[kind][res]['jpg']['url'], path)
        a = Image.open(path).convert('RGB')
        if part == 'color':
            p = np.asarray(a, np.float32); grey = p.mean(2, keepdims=True); p = grey + (p - grey) * keep
            a = Image.fromarray(np.clip(p * (np.array(mean, np.float32) / p.mean((0, 1))), 0, 255).astype(np.uint8))
        a.save(f'{out}/{name}_{part}.jpg', quality=93, subsampling=0)
    print(name, a.size, flush=True)

# ---- what the game draws by formula. Roofs and planks keep only their light and dark; every wonder tints them itself.
for name, asset, middle, keep in (('roof', 'clay_roof_tiles_02', 188, .12), ('planks', 'wooden_planks', 188, .25)):
    files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
    for part, kind in (('color', 'Diffuse'), ('normal', 'nor_gl'), ('rough', 'Rough')):
        path = f'{src}/{asset}_{part}_{res}.jpg'
        if not os.path.exists(path): get(files[kind][res]['jpg']['url'], path)
        a = Image.open(path).convert('RGB')
        if part == 'color': p = np.asarray(a, np.float32); p = p / p.mean((0, 1)); grey = p.mean(2, keepdims=True); a = Image.fromarray(np.clip((grey + (p - grey) * keep) * middle, 0, 255).astype(np.uint8))
        a.save(f'{out}/{name}_{part}.jpg', quality=93, subsampling=0)
    print(name, flush=True)

# White marble and Aswan granite after the game's own formulas, made to repeat without a seam.
N = 4096; rng = np.random.default_rng(12); yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
def noise(n, x, y, seed):
    g = np.random.default_rng(seed).random((n, n), np.float32); x, y = x * n, y * n; i, j = np.floor(x).astype(int), np.floor(y).astype(int); u, v = x - i, y - j; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v)
    at = lambda a, b: g[(j + b) % n, (i + a) % n]; return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v
fbm = lambda n, x, y, s: sum(noise(n * 2 ** k, x, y, s + k) * w for k, w in enumerate((.5, .27, .15, .08)))
soft = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); mix = lambda a, b, t: np.array(a, np.float32) * (1 - t[..., None]) + np.array(b, np.float32) * t[..., None]
def save(name, lin, rough, height, k):
    c = np.clip(lin, 0, 1); c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055); Image.fromarray((c * 255).astype(np.uint8)).save(f'{out}/{name}_color.jpg', quality=93, subsampling=0)
    gx, gy = (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * k, (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * k; l = np.sqrt(gx * gx + gy * gy + 1)
    Image.fromarray((np.dstack([gx / l, gy / l, 1 / l]) * 127.5 + 127.5).astype(np.uint8)).save(f'{out}/{name}_normal.jpg', quality=93, subsampling=0); r = (np.clip(rough, 0, 1) * 255).astype(np.uint8); Image.fromarray(np.dstack([r] * 3)).save(f'{out}/{name}_rough.jpg', quality=90); print(name, flush=True)
warp = fbm(3, xx, yy, 1); bx, by = xx + warp * .42 + .10 * fbm(9, xx, yy, 5), yy + warp * .33; vein = 1 - abs(fbm(3, bx, by, 20) * 2 - 1); fine = 1 - abs(fbm(7, bx + .3, by, 30) * 2 - 1); cloud = fbm(12, xx, yy, 40); grain = noise(1024, xx, yy, 50)
lin = mix((.80, .77, .71), (.70, .67, .62), soft(.35, .7, warp)); lin = lin + (np.array((.42, .385, .34), np.float32) - lin) * (.42 * soft(.91, 1, vein) * cloud * 1.8 + .26 * soft(.95, 1, fine) * soft(.4, .7, cloud))[..., None]
save('marble', lin * (.93 + .10 * cloud + .05 * grain)[..., None], .42 + .22 * cloud + .08 * grain, cloud * .7 + noise(256, xx, yy, 60) * .12, 3)
a, b, c = noise(93, xx, yy, 70), noise(133, xx, yy, 71), noise(155, xx, yy, 72); a, b, c = a * .75 + .25 * noise(400, xx, yy, 73), b * .75 + .25 * noise(420, xx, yy, 74), c * .75 + .25 * noise(440, xx, yy, 75)
lin = mix((.45, .29, .24), (.62, .48, .42), soft(.35, .62, a)); lin += (np.array((.50, .47, .45), np.float32) - lin) * (.8 * soft(.52, .66, b))[..., None]; lin += (np.array((.09, .08, .08), np.float32) - lin) * (.85 * soft(.60, .70, c))[..., None]
save('granite', lin, .30 + .30 * c + .1 * a, a * .4 + c * .5, 1.2)
