"""Bakes the morning sky and the smooth house plaster of Rhodes from Poly Haven scans (CC0).

usage: build_rhodes_scans.py <folder with the downloads> <public/world/wonders>
Needs table_mountain_1_puresky.hdr (4k) and painted_plaster_wall_{diff,nor_gl,rough}.jpg (1k).
Prints where the sun stands in the picture; rhodes-realm.js needs those two numbers.
"""
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]

def upper_half(path):
    f = open(path, 'rb').read()
    at = f.index(b'\n\n') + 2; end = f.index(b'\n', at)
    parts = f[at:end].split(); h, w = int(parts[1]), int(parts[3])
    d = np.frombuffer(f, np.uint8, offset=end + 1); p = 0
    img = np.empty((h // 2, 4, w), np.uint8)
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

a = upper_half(f'{src}/table_mountain_1_puresky.hdr'); h, w, _ = a.shape
lum = a.mean(2); y, x = np.unravel_index(lum.argmax(), lum.shape)
e = np.clip(a * (.92 / np.percentile(lum, 97)), 0, 1)
e = np.where(e <= .0031308, e * 12.92, 1.055 * e ** (1 / 2.4) - .055)
Image.fromarray((e * 255).astype(np.uint8)).save(f'{out}/sky/rhodes.jpg', quality=84)
print('sun u', round(float(x / w), 4), 'altitude', round(90 * (1 - y / h), 1), 'mean', e.mean((0, 1)).round(2))

# the plaster keeps only its grain and stains; the houses bring their own colour
p = np.asarray(Image.open(f'{src}/painted_plaster_wall_diff.jpg').convert('RGB'), np.float32)
grey = p.mean(2, keepdims=True); p = grey + (p - grey) * .35
p = np.clip(p * (np.array((206, 200, 190), np.float32) / p.mean((0, 1))), 0, 255)
Image.fromarray(p.astype(np.uint8)).save(f'{out}/stone/rhodes-plaster_color.jpg', quality=84)
for part, name in (('nor_gl', 'normal'), ('rough', 'rough')):
    Image.open(f'{src}/painted_plaster_wall_{part}.jpg').convert('RGB').save(f'{out}/stone/rhodes-plaster_{name}.jpg', quality=84)
