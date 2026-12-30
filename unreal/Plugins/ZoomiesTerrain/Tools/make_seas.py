"""Makes seas.bin, the map of where the sea and the Caspian are, from Natural Earth's coastlines (public domain,
npm package world-atlas, land-10m.json). usage: make_seas.py land-10m.json seas.bin"""
import json, struct, sys
import numpy as np
from PIL import Image, ImageDraw
W, H, FINE = 8640, 4320, 2          # cells of 2.5 minutes, drawn twice as fine
Image.MAX_IMAGE_PIXELS = None

topology = json.load(open(sys.argv[1]))
(sx, sy), (tx, ty) = topology['transform']['scale'], topology['transform']['translate']
arcs = []
for arc in topology['arcs']:
    points = np.cumsum(np.array(arc), 0)
    arcs.append(np.stack([points[:, 0] * sx + tx, points[:, 1] * sy + ty], 1))
def ring(numbers):
    out = []
    for n in numbers:
        part = arcs[n] if n >= 0 else arcs[~n][::-1]
        out.extend(part if not out else part[1:])
    out = np.array(out)
    # Some coasts run on across the date line, and Antarctica runs around the pole.
    out[:, 0] = np.unwrap(out[:, 0], period=360)
    if abs(out[-1, 0] - out[0, 0]) > 180: out = np.vstack([out, [out[-1, 0], -90], [out[0, 0], -90]])
    return out
def fill(points, value):
    for turn in (-360, 0, 360):
        draw.polygon([((lon + turn + 180) / 360 * W * FINE, (90 - lat) / 180 * H * FINE) for lon, lat in points], fill=value)

land = Image.new('L', (W * FINE, H * FINE), 0)
draw = ImageDraw.Draw(land)
shapes = [polygon for shape in topology['objects']['land']['geometries'] for polygon in (shape['arcs'] if shape['type'] == 'MultiPolygon' else [shape['arcs']])]
for polygon in shapes: fill(ring(polygon[0]), 1)
holes = [ring(r) for polygon in shapes for r in polygon[1:]]
for hole in holes: fill(hole, 0)
# A cell with any water in it is sea: only what lies too low is ever lifted, so too much sea does no harm.
sea = (np.asarray(land).reshape(H, FINE, W, FINE).min((1, 3)) == 0)
def grow(mask):
    for axis, step in ((1, 1), (1, -1)): mask = mask | np.roll(mask, step, axis)
    up, down = np.zeros_like(mask), np.zeros_like(mask)
    up[1:], down[:-1] = mask[:-1], mask[1:]
    return mask | up | down
sea = grow(sea)
def cells(west, east, south, north):
    m = np.zeros_like(sea); m[int((90 - north) * 24):int((90 - south) * 24), int((west + 180) * 24):int((east + 180) * 24)] = True; return m
caspian = sea & cells(46, 55.5, 36, 47.8)
ocean = sea & ~caspian
out = np.zeros((H, W), np.uint8)
out[grow(caspian)] = 4; out[caspian] = 3; out[grow(ocean)] = 2; out[ocean] = 1
print('holes', len(holes), 'sea share', ocean.mean(), 'caspian cells', caspian.sum())
rows, runs = [0], []
for row in out:
    starts = np.flatnonzero(np.r_[True, row[1:] != row[:-1]])
    runs.append(np.stack([starts.astype(np.uint16), row[starts].astype(np.uint16)], 1)); rows.append(rows[-1] + len(starts))
runs = np.concatenate(runs)
# Each run: the column it starts at in the low 14 bits, its kind above them. See Core/Seas.h.
packed = (runs[:, 0].astype(np.uint32) | runs[:, 1].astype(np.uint32) << 14).astype('<u4')
open(sys.argv[2], 'wb').write(b'SEA1' + struct.pack('<HH', W, H) + np.array(rows, '<u4').tobytes() + packed.tobytes())
print('runs', len(packed), 'bytes', 8 + 4 * len(rows) + 4 * len(packed))
if len(sys.argv) > 3: Image.fromarray(out * 60).resize((1440, 720), 0).save(sys.argv[3])
