"""Bakes Poly Haven scans (CC0) into the small web textures the wonders load.

usage: bake_scans.py <folder with the downloads> <public/world/wonders>
Needs <asset>.jpg, <asset>_nor.jpg, <asset>_rough.jpg (1k) and <sky>.hdr (4k). Each scan is shifted to
the average colour the materials were tuned for, so only its detail changes the look.
"""
import sys, os
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]
STONES = {  # name: (asset, target mean sRGB, how much of the scan's own colour variation to keep)
    'limestone': ('rock_boulder_dry', (167, 147, 116), .7),
    'crag': ('marble_cliff_03', (196, 180, 156), .55),
    'ashlar': ('sandstone_blocks_05', (212, 194, 166), .9),
    'plaster': ('rough_plaster_broken', (167, 147, 116), .6),
    'earth': ('dry_ground_rocks', (104, 82, 56), .9),
}
SKIES = {'rhodes': 'kloofendal_48d_partly_cloudy_puresky', 'giza': 'evening_road_01_puresky', 'babylon': 'kloofendal_38d_partly_cloudy_puresky', 'pharos': 'belfast_sunset_puresky', 'olympia': 'table_mountain_2_puresky', 'artemis': 'qwantani_late_afternoon_puresky'}

def stones():
    for name, (asset, mean, keep) in STONES.items():
        a = np.asarray(Image.open(f'{src}/{asset}.jpg').convert('RGB'), np.float32)
        grey = a.mean(2, keepdims=True)
        a = grey + (a - grey) * keep
        a = np.clip(a * (np.array(mean, np.float32) / a.mean((0, 1))), 0, 255)
        Image.fromarray(a.astype(np.uint8)).save(f'{out}/stone/{name}_color.jpg', quality=86)
        for part in ('nor', 'rough'):
            Image.open(f'{src}/{asset}_{part}.jpg').convert('RGB').save(f'{out}/stone/{name}_{ {"nor": "normal", "rough": "rough"}[part] }.jpg', quality=88 if part == 'nor' else 80)

def read_hdr(path):
    f = open(path, 'rb').read()
    at = f.index(b'\n\n') + 2; end = f.index(b'\n', at)
    parts = f[at:end].split(); h, w = int(parts[1]), int(parts[3])
    d = np.frombuffer(f, np.uint8, offset=end + 1); p = 0
    img = np.empty((h // 2, 4, w), np.uint8)     # only the sky half
    for y in range(h // 2):
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(d[p]); p += 1
                if n > 128: img[y, c, x:x + n - 128] = d[p]; p += 1; x += n - 128
                else: img[y, c, x:x + n] = d[p:p + n]; p += n; x += n
    m = img.transpose(0, 2, 1).astype(np.float32)
    return m[..., :3] * np.exp2(m[..., 3:] - 136)

def skies(places=SKIES):
    os.makedirs(f'{out}/sky', exist_ok=True)
    for place, name in places.items():
        a = read_hdr(f'{src}/{name}.hdr'); h, w, _ = a.shape
        lum = a.mean(2); y, x = np.unravel_index(lum.argmax(), lum.shape)
        k = .92 / np.percentile(lum, 97)
        e = np.clip(a * k, 0, 1)
        e = np.where(e <= .0031308, e * 12.92, 1.055 * e ** (1 / 2.4) - .055)
        Image.fromarray((e * 255).astype(np.uint8)).save(f'{out}/sky/{place}.jpg', quality=84)
        print(name, 'sun u', round(float(x / w), 4), 'altitude deg', round(90 * (1 - y / h), 1), 'mean', e.mean((0, 1)).round(2))

# name one or more skies after the folders to bake only those
if len(sys.argv) > 3: skies({k: SKIES[k] for k in sys.argv[3:]})
else: stones(); skies()
