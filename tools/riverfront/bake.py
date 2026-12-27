"""Bakes the banks of a city river: streets, quays and bridges at the heights a laser scan measured.

  python3 bake.py chicago scan.npz map.json public/world/riverfront

scan.npz: p, points as metres east and north of the origin and height in metres; c, their class in the scan.
map.json: { f: [{ layer, g: GeoJSON geometry }] }, features of the OpenFreeMap tiles that hold the river.
See README.md for where both come from.
"""
import json, math, sys
import numpy as np
import shapely
import mapbox_earcut as earcut
from scipy import ndimage as nd
from shapely import affinity
from shapely.geometry import Polygon, MultiPolygon, box, LineString, shape
from shapely.ops import unary_union, polygonize
from places import PLACES

name, scan, features, out = sys.argv[1:]
place = PLACES[name]
LAT, LON = place['origin']
s2 = math.sin(math.radians(LAT)) ** 2
EAST = 6378137 / math.sqrt(1 - .00669437999 * s2) * math.cos(math.radians(LAT)) * math.pi / 180
NORTH = 6335439.327 / (1 - .00669437999 * s2) ** 1.5 * math.pi / 180
X0, Y0, W, H = place['area']
WATER = place['water']

data = np.load(scan)
p, c = data['p'], data['c']
inside = np.isin(c, (2, 17, 9)) & (p[:, 0] > X0) & (p[:, 0] < X0 + W) & (p[:, 1] > Y0) & (p[:, 1] < Y0 + H)
q = p[inside]
key = (q[:, 1] - Y0).astype(int) * W + (q[:, 0] - X0).astype(int)
order = np.lexsort((q[:, 2], key))
key, z = key[order], q[order, 2]
cells, first, count = np.unique(key, return_index=True, return_counts=True)
flat = np.full(W * H, np.nan, np.float32)
flat[cells] = z[first + count // 2]
ground = flat.reshape(H, W)
yy, xx = np.mgrid[0:H, 0:W]
xx, yy = xx + X0 + .5, yy + Y0 + .5
# Railways above the street are in the scan too.
ground[ground > np.interp(xx, *place['ceiling'])] = np.nan
known = ~np.isnan(ground)

def cover(area):
    return shapely.contains_xy(area, xx, yy)

def strip(a, b, half):
    return LineString([a, b]).buffer(half, cap_style='flat')

metres = lambda ring: [((x - LON) * EAST, (y - LAT) * NORTH) for x, y in ring]
water = []
for feature in json.load(open(features))['f']:
    if feature.get('layer') != 'water':
        continue
    geometry = shape(feature['g'])
    for polygon in getattr(geometry, 'geoms', [geometry]):
        polygon = Polygon(metres(polygon.exterior.coords)).buffer(0)
        if polygon.area > 1500 and polygon.intersects(box(X0, Y0, X0 + W, Y0 + H)):
            water.append(polygon)
region = box(X0 + 4, Y0 + 4, X0 + W - 4, Y0 + H - 4)
bridges = {k: strip(b['a'], b['b'], b['wide'] / 2) for k, b in place['bridges'].items()}
# Tiles overlap and cut the river; close the seams between them.
water = unary_union(water).buffer(1).buffer(-1).intersection(region)
water = max(getattr(water, 'geoms', [water]), key=lambda g: g.area)
water = Polygon(water.exterior).simplify(.25)
water = max(getattr(water, 'geoms', [water]), key=lambda g: g.area)

near = water.buffer(place['reach']).intersection(Polygon(place['corridor'])).buffer(0)
wet = cover(water)
top = unary_union([Polygon(r) for r in place['streets']]).buffer(0)
spans = unary_union([b.intersection(water.buffer(3)) for b in bridges.values()])
land = near.difference(water)
deck = land.intersection(top)
quay = land.difference(top)
span = spans.intersection(near.buffer(5)).difference(deck)
quay = quay.difference(span)

STEP = 4
def field(mask):
    source = np.where(mask & known, ground, np.nan)
    ok = ~np.isnan(source)
    index = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True)
    full = nd.median_filter(source[tuple(index)], 7)
    full = nd.gaussian_filter(full, 2.2)
    size = (H // STEP + 1, W // STEP + 1)
    gy, gx = np.mgrid[0:size[0], 0:size[1]] * STEP
    return np.stack([full[np.minimum(gy, H - 1), np.minimum(gx, W - 1)]])[0]

spanning = cover(span)
levels = [field(known & cover(quay) & (ground < place['upper'] + 4)), field(known & (ground > place['upper']) & (cover(top) | spanning))]
def at(level, x, y):
    grid = levels[level]
    fx, fy = np.clip((np.asarray(x) - X0) / STEP, 0, grid.shape[1] - 1.001), np.clip((np.asarray(y) - Y0) / STEP, 0, grid.shape[0] - 1.001)
    i, j = fx.astype(int), fy.astype(int)
    u, v = fx - i, fy - j
    return (grid[j, i] * (1 - u) + grid[j, i + 1] * u) * (1 - v) + (grid[j + 1, i] * (1 - u) + grid[j + 1, i + 1] * u) * v

def polygons(area):
    return [g for g in getattr(area, 'geoms', [area]) if g.geom_type == 'Polygon' and g.area > .05]

CELL = 9
surface = []
for level, area in ((0, quay), (1, deck), (2, span)):
    x0, y0, x1, y1 = area.bounds
    shapely.prepare(area)
    for i in range(int((x0 - X0) // CELL), int((x1 - X0) // CELL) + 1):
        for j in range(int((y0 - Y0) // CELL), int((y1 - Y0) // CELL) + 1):
            for piece in polygons(area.intersection(box(X0 + i * CELL, Y0 + j * CELL, X0 + i * CELL + CELL, Y0 + j * CELL + CELL))):
                rings = [np.array(r.coords)[:-1] for r in (piece.exterior, *piece.interiors)]
                points = np.concatenate(rings)
                index = earcut.triangulate_float64(points, np.cumsum([len(r) for r in rings]).astype(np.uint32))
                heights = at(min(level, 1), points[:, 0], points[:, 1])
                for t in index.reshape(-1, 3):
                    a, b, d = points[t]
                    if (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0:
                        t = t[[0, 2, 1]]
                    surface.append([level] + [value for k in t for value in (points[k][0], points[k][1], heights[k])])

# Where a surface ends: a wall down to the quay or into the water.
walls = []
border = near.buffer(-1.2)
def edges(area, level):
    for polygon in polygons(area):
        polygon = shapely.geometry.polygon.orient(polygon)
        for ring in (polygon.exterior, *polygon.interiors):
            points = list(ring.coords)
            for a, b in zip(points, points[1:]):
                a, b = np.array(a), np.array(b)
                length = np.hypot(*(b - a))
                if length < .3:
                    continue
                normal = np.array([b[1] - a[1], a[0] - b[0]]) / length
                pieces = max(1, round(length / 12))
                last = None
                for k in range(pieces):
                    m, n = a + (b - a) * k / pieces, a + (b - a) * (k + 1) / pieces
                    out = shapely.Point((m + n) / 2 + normal * .8)
                    if not border.contains(out) and not water.contains(out):
                        continue
                    if area.contains(out) or span.contains(out):
                        continue
                    if level and deck.contains(out):
                        continue
                    below = 'water' if water.contains(out) else 'quay' if quay.contains(out) else None
                    if level == 0 and below != 'water' or below is None:
                        continue
                    highs = [float(at(min(level, 1), *point)) for point in (m, n)]
                    lows = [WATER - 1.6] * 2 if below == 'water' else [float(at(0, *point)) - .3 for point in (m, n)]
                    if min(highs) - max(lows) < .5:
                        continue
                    style = 0 if level == 0 else next((k + 2 for k, r in enumerate(place['arcades']) if Polygon(r).contains(out)), 1)
                    walls.append([style, 0 if below == 'water' else 1, *m, *n, *highs, *lows])
edges(quay, 0)
edges(deck, 1)

mask = np.zeros((H, W), np.uint8)
mask[cover(near)] = 1
mask[cover(deck)] = 2
mask[cover(span)] = 3
mask[wet & (mask != 3)] = 4
line = lambda b: {**b, 'heights': [round(float(at(1, b['a'][0] + (b['b'][0] - b['a'][0]) * t, b['a'][1] + (b['b'][1] - b['a'][1]) * t)), 2) for t in np.linspace(0, 1, 9)]}
runs, flatmask = [], mask.ravel()
change = np.flatnonzero(np.diff(flatmask)) + 1
starts = np.r_[0, change]
lengths = np.diff(np.r_[starts, len(flatmask)])
runs = np.stack([flatmask[starts].astype(int), lengths], 1).ravel().tolist()
result = dict(name=name, origin=[LAT, LON], area=[X0, Y0, W, H], water=WATER, step=STEP, columns=levels[0].shape[1],
  low=[round(float(v) * 100 - 17000) for v in levels[0].ravel()], high=[round(float(v) * 100 - 17000) for v in levels[1].ravel()],
  mask=runs, surface=[[round(v, 2) for v in t] for t in surface], walls=[[round(float(v), 2) for v in w] for w in walls],
  bridges={k: line(b) for k, b in place['bridges'].items()})
with open(f'{out}/{name}.json', 'w') as file:
    json.dump(result, file, separators=(',', ':'))
print(len(surface), 'triangles', len(walls), 'walls')
if len(sys.argv) == 5:
    from PIL import Image
    colours = np.array([[40, 40, 40], [150, 170, 110], [200, 180, 140], [190, 80, 60], [40, 90, 150]], np.uint8)
    picture = colours[mask]
    Image.fromarray(picture[::-1]).save('/tmp/riverfront.png')
