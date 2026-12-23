"""Bake public survey data into the files that src/real-places.js draws.

    pip install rasterio pyarrow scipy shapely pillow
    python tools/places/bake_place.py yosemite|canyon [work folder]

Everything is read from open, keyless buckets on Amazon S3:
  - USGS 3DEP 1 m lidar elevation (public domain)
  - Copernicus Sentinel-2 L2A colour, summer 2026 (free and open licence)
  - Overture Maps water, roads and buildings (ODbL, from OpenStreetMap)
  - Mapzen terrain tiles, only to meet the globe smoothly at the border
Downloads are cached in the work folder, so a second run takes about a minute.
"""
import io
import json
import math
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject
from scipy import ndimage as ndi

PLACES = {
    'yosemite': {
        'name': 'Yosemite Valley', 'lon': -119.592, 'lat': 37.735, 'cells': (6144, 3584), 'lowest': 1100.0,
        'lidar': [('CA_YosemiteNP_2019_D19', 11, x, y) for x in (26, 27) for y in (418, 419)],
        'scenes': ('11/S', '2026/7', ['S2B_11SKB_20260704_0', 'S2B_11SKB_20260724_0', 'S2C_11SKB_20260712_0',
                                      'S2C_11SKB_20260722_0', 'S2A_11SKB_20260701_0']),
        'satellite_sun': (122, 66), 'rock': (.300, .283, .258), 'rivers': {'Merced': 17},
        'falls': {'Upper Yosemite Fall': 11, 'Lower Yosemite Fall': 10, 'Bridalveil Fall': 11, 'Vernal Fall': 22,
                  'Nevada Fall': 17, 'Illilouette Fall': 9, 'Sentinel Fall': 4},
    },
    'canyon': {
        'name': 'Grand Canyon', 'lon': -112.118, 'lat': 36.088, 'cells': (6144, 4608), 'lowest': 650.0,
        'lidar': [('AZ_GrandCanyonNP_2019_B19', 12, x, y) for x in (39, 40) for y in (399, 400, 401)]
        + [('AZ_NWGrandCanyonNP_D25', 12, *tile) for tile in ((39, 400), (39, 401), (40, 400))]
        + [('AZ_NorthCentral_B23', 12, x, 399) for x in (39, 40)],
        'scenes': ('12/S', '2026/6', ['S2B_12SUF_20260605_0', 'S2B_12SUE_20260605_0', 'S2C_12SUF_20260610_0',
                                      'S2C_12SUE_20260610_0']),
        'satellite_sun': (118, 72), 'rock': (.330, .215, .150), 'rivers': {'Colorado': 80},
        'falls': {}, 'dry': True,
    },
}
ID = sys.argv[1]
PLACE = PLACES[ID]
WORK = Path(sys.argv[2] if len(sys.argv) > 2 else '/tmp/bake') / ID
OUT = Path(__file__).resolve().parents[2] / 'public/world/places' / ID
DRY = PLACE.get('dry', False)
LON, LAT = PLACE['lon'], PLACE['lat']
WIDTH, HEIGHT = PLACE['cells']
CELL = 2.0
# The low sun of a summer afternoon lights El Capitan and the valley walls.
SUN_AZIMUTH, SUN_ELEVATION = math.radians(248), math.radians(34)
SENTINEL_AZIMUTH, SENTINEL_ELEVATION = (math.radians(a) for a in PLACE['satellite_sun'])
MIN_HEIGHT, HEIGHT_STEP = PLACE['lowest'], 0.05
TREE_STEP = 7.5

_e2 = 0.00669437999014
_s = math.sin(math.radians(LAT)) ** 2
M_LAT = math.pi / 180 * 6378137 * (1 - _e2) / (1 - _e2 * _s) ** 1.5
M_LON = math.pi / 180 * 6378137 * math.cos(math.radians(LAT)) / math.sqrt(1 - _e2 * _s)
HALF_X, HALF_Y = WIDTH * CELL / 2, HEIGHT * CELL / 2
WEST, EAST = LON - HALF_X / M_LON, LON + HALF_X / M_LON
SOUTH, NORTH = LAT - HALF_Y / M_LAT, LAT + HALF_Y / M_LAT
rng = np.random.default_rng(1864)


def cached(name, make):
    path = WORK / name
    if not path.exists():
        np.save(path, make())
    return np.load(path)


def lidar():
    base = ('/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/'
            '{0}/TIFF/USGS_1M_{1}_x{2}y{3}_{0}.tif')
    target = from_bounds(WEST, SOUTH, EAST, NORTH, WIDTH, HEIGHT)

    def read(tile):
        part = np.full((HEIGHT, WIDTH), np.nan, 'f4')
        with rasterio.open(base.format(*tile)) as source:
            reproject(rasterio.band(source, 1), part, dst_transform=target, dst_crs='EPSG:4326',
                      dst_nodata=np.nan, resampling=Resampling.average)
        return part
    with ThreadPoolExecutor(4) as pool:
        parts = list(pool.map(read, PLACE['lidar']))
    height = np.nanmean(np.stack(parts), 0)
    print('lidar covers', 1 - np.isnan(height).mean())
    return height


def border():
    zoom, size = 13, 256
    scale = 2 ** zoom * size
    lon = np.radians(np.linspace(WEST, EAST, WIDTH // 8))
    lat = np.radians(np.linspace(NORTH, SOUTH, HEIGHT // 8))
    px = (lon + math.pi) / (2 * math.pi) * scale - .5
    py = (.5 - np.arcsinh(np.tan(lat)) / (2 * math.pi)) * scale - .5
    x0, x1 = int(px.min() // size), int((px.max() + 1) // size)
    y0, y1 = int(py.min() // size), int((py.max() + 1) // size)
    mosaic = np.zeros(((y1 - y0 + 1) * size, (x1 - x0 + 1) * size), 'f4')
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png'
            tile = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(url).read())).convert('RGB'), 'f4')
            mosaic[(y - y0) * size:(y - y0 + 1) * size, (x - x0) * size:(x - x0 + 1) * size] = (
                tile[..., 0] * 256 + tile[..., 1] + tile[..., 2] / 256 - 32768)
    gy, gx = np.meshgrid(py - y0 * size, px - x0 * size, indexing='ij')
    return ndi.map_coordinates(mosaic, [gy, gx], order=1)


def sentinel():
    zone, month, days = PLACE['scenes']
    shape = (HEIGHT // 4, WIDTH // 4)
    target = from_bounds(WEST, SOUTH, EAST, NORTH, shape[1], shape[0])

    def read(job):
        band = np.zeros(shape, 'f4')
        with rasterio.open('/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/'
                           f'{zone}/{job[0][7:9]}/{month}/{job[0]}_L2A/{job[1]}.tif') as source:
            reproject(rasterio.band(source, 1), band, dst_transform=target, dst_crs='EPSG:4326',
                      resampling=Resampling.cubic)
        return band
    jobs = [(day, band) for day in days for band in ('B04', 'B03', 'B02', 'B08')]
    with ThreadPoolExecutor(10) as pool:
        bands = list(pool.map(read, jobs))
    scenes = [np.stack(bands[i:i + 4]) for i in range(0, len(bands), 4)]
    if not DRY:
        scenes = [scene for scene in scenes if (scene[0] > 0).mean() > .97]
    print(len(scenes), 'clear Sentinel-2 scenes')
    stack = np.stack(scenes)
    stack[np.broadcast_to(stack[:, :1] <= 0, stack.shape)] = np.nan
    colour = np.nanmedian(stack, 0) / 10000
    assert not np.isnan(colour).any(), 'The satellite scenes do not cover the whole area.'
    return colour


def overture(theme, kind):
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyarrow.parquet as pq
    path = WORK / f'{kind}.parquet'
    if not path.exists():
        bucket = fs.S3FileSystem(anonymous=True, region='us-west-2')
        data = ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/theme={theme}/type={kind}/',
                          filesystem=bucket, format='parquet')
        box = lambda side: pc.field('bbox', side)
        near = ((box('xmin') < EAST) & (box('xmax') > WEST) & (box('ymin') < NORTH) & (box('ymax') > SOUTH))
        columns = [c for c in ('id', 'geometry', 'subtype', 'class', 'names') if c in data.schema.names]
        pq.write_table(data.to_table(columns=columns, filter=near), path)
    from shapely import from_wkb
    rows = pq.read_table(path).to_pylist()
    for row in rows:
        row['geometry'] = from_wkb(row['geometry'])
    return rows


def pixels(coords):
    return [((lon - WEST) / (EAST - WEST) * WIDTH, (NORTH - lat) / (NORTH - SOUTH) * HEIGHT)
            for lon, lat, *_ in coords]


def draw(rows, width):
    image = Image.new('L', (WIDTH, HEIGHT))
    pen = ImageDraw.Draw(image)

    def shape(geometry, size):
        if geometry.geom_type.startswith('Multi') or geometry.geom_type == 'GeometryCollection':
            for part in geometry.geoms:
                shape(part, size)
        elif geometry.geom_type == 'Polygon':
            pen.polygon(pixels(geometry.exterior.coords), fill=255)
            for hole in geometry.interiors:
                pen.polygon(pixels(hole.coords), fill=0)
        elif geometry.geom_type == 'LineString' and size:
            pen.line(pixels(geometry.coords), fill=255, width=max(1, round(size / CELL)), joint='curve')
    for row in rows:
        shape(row['geometry'], width(row))
    return np.asarray(image) > 0


def slopes(height, cell):
    dy, dx = np.gradient(height, cell)
    return dx, -dy  # east, north


def cast_shadow(surface, ground, cell, azimuth, elevation, reach):
    """How far the sun's ray clears the surface, as 0 (shadow) to 1 (sun)."""
    east, north, rise = math.sin(azimuth), math.cos(azimuth), math.tan(elevation)
    lit = np.full(surface.shape, 1e3, 'f4')
    distance = cell
    while distance < reach:
        x, y = round(east * distance / cell), round(-north * distance / cell)
        rows, cols = surface.shape
        a = (slice(max(0, -y), min(rows, rows - y)), slice(max(0, -x), min(cols, cols - x)))
        b = (slice(max(0, y), min(rows, rows + y)), slice(max(0, x), min(cols, cols + x)))
        ray = math.hypot(x, y) * cell
        clearance = (ground[a] + ray * rise - surface[b]) / (1.5 + ray * .012)
        np.minimum(lit[a], clearance, out=lit[a])
        distance += max(cell, distance * .012)
    return np.clip(lit * .5 + .5, 0, 1)


def sky_view(height, cell):
    total = np.zeros(height.shape, 'f4')
    count = 12
    for i in range(count):
        angle = i / count * 2 * math.pi
        horizon = np.zeros(height.shape, 'f4')
        for distance in (1, 2, 4, 8, 16, 32, 64, 110):
            x, y = round(math.cos(angle) * distance), round(math.sin(angle) * distance)
            if not x and not y:
                continue
            ahead = ndi.shift(height, (-y, -x), order=0, mode='nearest')
            np.maximum(horizon, (ahead - height) / (math.hypot(x, y) * cell), out=horizon)
        total += 1 - horizon / np.sqrt(1 + horizon ** 2)
    return total / count


def grow(image, factor, order=1):
    rows, cols = image.shape[0] * factor, image.shape[1] * factor
    pil = Image.fromarray(image.astype('f4'), 'F').resize((cols, rows), Image.BILINEAR if order == 1 else Image.BICUBIC)
    return np.asarray(pil)


def waterfalls(rows, names, height):
    """Follow each mapped stream over its mapped fall and keep the steep stretch."""
    from shapely.geometry import LineString, Point
    streams = [LineString(pixels(r['geometry'].coords)) for r in rows if r['geometry'].geom_type == 'LineString']
    falls = []
    for row in rows:
        wide = PLACE['falls'].get(names(row))
        if not wide or row['geometry'].geom_type != 'Point':
            continue
        point = Point(pixels(row['geometry'].coords)[0])
        stream = min(streams, key=point.distance)
        middle = stream.project(point)
        along = np.arange(max(0, middle - 200), min(stream.length, middle + 200), 2)
        path = np.array([stream.interpolate(d).coords[0] for d in along])
        level = ndi.map_coordinates(height, [path[:, 1], path[:, 0]], order=1, mode='nearest')
        if level[0] < level[-1]:
            path, level = path[::-1], level[::-1]
        level = np.minimum.accumulate(level)
        # The best stretch falls far for its length: every metre along costs 0.7 m of drop.
        gain = -np.diff(level) - .7 * 2 * CELL
        best, start, total, span = 0, 0, 0, (0, 1)
        for i, value in enumerate(gain):
            if total <= 0:
                start, total = i, 0
            total += value
            if total > best:
                best, span = total, (start, i + 1)
        a, b = span
        print(f'{names(row)}: {level[a] - level[b]:.0f} m drop over {(b - a) * 2 * CELL:.0f} m')
        if level[a] - level[b] > 25:
            falls.append({'name': names(row), 'width': wide, 'path': [
                [round(float(x * CELL - HALF_X), 1), round(float(HALF_Y - y * CELL), 1), round(float(z), 1)]
                for (x, y), z in zip(path[a:b + 1], level[a:b + 1])]})
    return falls


def save(name, image, **options):
    path = OUT / name
    Image.fromarray(image).save(path, **options)
    print(name, image.shape, f'{path.stat().st_size / 1e6:.1f} MB')


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    height = cached('lidar.npy', lidar)
    edge = grow(cached('border.npy', border), 8)
    missing = np.isnan(height)
    assert missing.mean() < .05, 'The lidar tiles do not cover the area.'
    if missing.any():
        # Fill the gaps from the coarser terrain, shifted to meet the lidar around them.
        nearest = ndi.distance_transform_edt(missing, return_distances=False, return_indices=True)
        height = np.where(missing, edge + ndi.gaussian_filter((height - edge)[tuple(nearest)], 12), height)
    y, x = np.mgrid[0:HEIGHT, 0:WIDTH].astype('f4')
    inset = np.minimum(np.minimum(x, WIDTH - 1 - x), np.minimum(y, HEIGHT - 1 - y)) * CELL
    blend = np.clip((inset - 30) / 330, 0, 1)
    blend = blend * blend * (3 - 2 * blend)
    height = edge + (height - edge) * blend

    water_rows = [r for r in overture('base', 'water')]
    names = lambda r: ((r.get('names') or {}).get('primary') or '')
    wide_river = lambda r: next((width for name, width in PLACE['rivers'].items() if name in names(r)), 0)
    river_width = lambda r: wide_river(r) or {'river': 14, 'stream': 0 if DRY else 3}.get(r['class'], 0)
    river = draw([r for r in water_rows if r['class'] not in ('waterfall',)], river_width)
    print('named water:', sorted({names(r) for r in water_rows if names(r)}))
    roads = overture('transportation', 'segment')
    road_width = lambda r: {'primary': 8, 'secondary': 8, 'tertiary': 7, 'residential': 6, 'unclassified': 6,
                            'service': 5}.get(r['class'], 0)
    trail_width = lambda r: 2 if r['class'] in ('path', 'footway', 'cycleway', 'track', 'steps') else 0
    road = draw(roads, road_width)
    trail = draw(roads, trail_width)
    houses = draw(overture('buildings', 'building'), lambda r: 0)

    # Take the light out of the satellite colour, so the game's own sun can replace it.
    coarse = height.reshape(HEIGHT // 4, 4, WIDTH // 4, 4).mean((1, 3))
    colour = cached('sentinel.npy', sentinel)
    dx, dy = slopes(coarse, CELL * 4)
    size = np.sqrt(1 + dx ** 2 + dy ** 2)
    towards = lambda a, e: np.array([math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)])
    s = towards(SENTINEL_AZIMUTH, SENTINEL_ELEVATION)
    facing = np.clip((-dx * s[0] - dy * s[1] + s[2]) / size, 0, 1)
    lit = cast_shadow(coarse, coarse, CELL * 4, SENTINEL_AZIMUTH, SENTINEL_ELEVATION, 1200)
    light = .16 + .84 * facing * lit
    steep = np.sqrt(dx ** 2 + dy ** 2)
    red, green, blue, infrared = colour
    ndvi = (infrared - red) / np.maximum(infrared + red, .02)
    visible = colour[:3].mean(0)
    trust = np.clip((ndi.gaussian_filter(light, 1.2) - .22) / .35, 0, 1)
    flat = colour[:3] / np.maximum(light, .3) * .78
    rock = np.array(PLACE['rock'])[:, None, None]
    flat = flat * trust + rock * (1 - trust)

    green_cover = np.clip((ndvi - .30) / .30, 0, 1)
    dark = np.clip((.074 - visible / np.maximum(light, .4)) / .026, 0, 1)
    forest = green_cover * dark * np.clip((1.75 - steep) / .7, 0, 1)
    meadow = np.clip((ndvi - .24) / .18, 0, 1) * (1 - dark) * np.clip((.22 - steep) / .12, 0, 1)
    if DRY:
        # Desert scrub is thin and pale: junipers on the rims, brush on the benches, cottonwoods by the creeks.
        forest = np.clip((ndvi - .13) / .30, 0, 1) * np.clip((1.3 - steep) / .6, 0, 1) * .8
        meadow = np.zeros_like(meadow)
    print('forest share', forest.mean().round(3), 'meadow share', meadow.mean().round(3))

    # Place trees where the satellite sees forest, thinned beside roads, houses and water.
    keep_out = ndi.binary_dilation(road | houses | river, iterations=3)
    cols, rows = int(WIDTH * CELL / TREE_STEP), int(HEIGHT * CELL / TREE_STEP)
    gx, gy = np.meshgrid(np.arange(cols), np.arange(rows))
    tx = (gx.ravel() + rng.uniform(.04, .96, gx.size)) * TREE_STEP
    ty = (gy.ravel() + rng.uniform(.04, .96, gx.size)) * TREE_STEP
    ix, iy = np.clip((tx / CELL).astype(int), 0, WIDTH - 1), np.clip((ty / CELL).astype(int), 0, HEIGHT - 1)
    clump = ndi.gaussian_filter(rng.standard_normal((HEIGHT // 4, WIDTH // 4)), 2.2)
    clump /= clump.std()
    density = np.clip(forest * 1.05 + clump * .20 * (forest > .04), 0, 1)[iy // 4, ix // 4]
    keep = (rng.random(tx.size) < density) & ~keep_out[iy, ix] & (inset[iy, ix] > 12)
    tx, ty, ix, iy = tx[keep], ty[keep], ix[keep], iy[keep]
    ground = height[iy, ix]
    floor = np.clip((1420 - ground) / 160, 0, 1)
    slope_here = steep[iy // 4, ix // 4]
    tall = (15 + 15 * floor + 5 * np.clip((2300 - ground) / 700, 0, 1)) * (1 - .38 * np.clip(slope_here - .35, 0, 1))
    tall *= np.clip(rng.lognormal(-.06, .40, tx.size), .30, 1.75)
    # Black oaks grow at the valley floor, mostly beside the meadows.
    near_meadow = ndi.gaussian_filter(meadow, 6)[iy // 4, ix // 4]
    oak = rng.random(tx.size) < floor * np.clip(near_meadow * 2.4, .05, .55)
    tall[oak] = np.clip(tall[oak] * .5, 8, 19)
    if DRY:
        rim = np.clip((ground - 1750) / 250, 0, 1)
        lush = np.clip((ndvi[iy // 4, ix // 4] - .30) / .2, 0, 1)
        oak = rng.random(tx.size) < 1 - .55 * rim
        tall = np.where(oak, 1.3 + 3.0 * rim + 7 * lush * (1 - rim), 4 + 11 * lush) * np.clip(rng.lognormal(-.05, .3, tx.size), .5, 1.8)
        tall = np.maximum(tall, 1.05)
    print(tx.size, 'trees,', oak.sum(), 'oaks')

    # Raise a surface with crowns for the shadows that trees throw.
    canopy = np.zeros((HEIGHT, WIDTH), 'f4')
    for oy in range(-2, 3):
        for ox in range(-2, 3):
            away = math.hypot(ox, oy) * CELL
            spread = np.where(oak, tall * .36, tall * .135 + .5)
            top = tall * np.clip(1 - away / (spread + .8), 0, 1) ** np.where(oak, .5, .85)
            np.maximum.at(canopy, (np.clip(iy + oy, 0, HEIGHT - 1), np.clip(ix + ox, 0, WIDTH - 1)), top)
    near = cast_shadow(height + canopy, height, CELL, SUN_AZIMUTH, SUN_ELEVATION, 90)
    far = grow(cast_shadow(coarse, coarse, CELL * 4, SUN_AZIMUTH, SUN_ELEVATION, 2600), 4)
    # A crown shades its own trunk, so read the light for each tree from the terrain only.
    tree_sun = far[iy, ix]
    half = lambda a: a.reshape(HEIGHT // 2, 2, WIDTH // 2, 2).mean((1, 3))
    sky = grow(sky_view(coarse, CELL * 4), 4) * (1 - .42 * np.clip(ndi.gaussian_filter(canopy, 3) / 16, 0, 1))

    # Fine lidar relief goes in a normal map, so the mesh itself can stay light.
    fx, fy = slopes(height, CELL)
    length = np.sqrt(1 + fx ** 2 + fy ** 2)
    pocket = np.clip(.5 + (height - ndi.gaussian_filter(height, 3)) / length * .22, 0, 1)
    byte = lambda a: np.clip(np.round(a * 255), 0, 255).astype('u1')
    save('relief.webp', np.dstack([byte(-fx / length * .5 + .5), byte(-fy / length * .5 + .5), byte(pocket)]),
         quality=88, method=4)
    save('light.webp', np.dstack([byte(half(near * far)), byte(half(sky)), byte(half(far))]), quality=86, method=4)

    grown = lambda a: grow(a, 2)
    water = half(ndi.gaussian_filter(river.astype('f4'), .7))
    ways = half(road.astype('f4'))
    paths = half(trail.astype('f4'))
    save('cover.webp', np.dstack([byte(water), byte(np.clip(ways + paths * .45, 0, 1)), byte(grown(meadow))]),
         quality=90, method=4)
    srgb = np.where(flat <= .0031308, flat * 12.92, 1.055 * np.maximum(flat, 1e-5) ** (1 / 2.4) - .055)
    save('colour.webp', byte(np.clip(srgb, 0, 1)).transpose(1, 2, 0), quality=92, method=6)

    step = half(height)
    levels = np.clip(np.round((step - MIN_HEIGHT) / HEIGHT_STEP), 0, 65535).astype('u2')
    # Filter each row by its left neighbour, which halves the PNG.
    save('height.png', np.dstack([levels >> 8, levels & 255, np.zeros_like(levels)]).astype('u1'))

    cell = 256
    record = np.zeros((tx.size, 4), 'u2')
    record[:, 0] = np.round(tx / (WIDTH * CELL) * 65535)
    record[:, 1] = np.round(ty / (HEIGHT * CELL) * 65535)
    record[:, 2] = np.round(tall * 100)
    record[:, 3] = (rng.integers(0, 128, tx.size) << 1 | oak) << 8 | byte(tree_sun)
    # Sort by the packed position, which is what the game reads back. Random order
    # inside a cell lets the game draw any share of it and stay evenly spread.
    cols, rows = int(WIDTH * CELL / cell), int(HEIGHT * CELL / cell)
    column = np.minimum(cols - 1, (record[:, 0] / 65535 * cols).astype(int))
    row = np.minimum(rows - 1, (record[:, 1] / 65535 * rows).astype(int))
    order = np.lexsort((rng.random(tx.size), row * cols + column))
    record[order].astype('<u2').tofile(OUT / 'trees.bin')
    (OUT / 'place.json').write_text(json.dumps({
        'name': PLACE['name'], 'layered': DRY, 'lat': LAT, 'lon': LON, 'west': WEST, 'south': SOUTH, 'east': EAST, 'north': NORTH,
        'width': WIDTH * CELL, 'height': HEIGHT * CELL, 'minHeight': MIN_HEIGHT, 'heightStep': HEIGHT_STEP,
        'sunAzimuth': SUN_AZIMUTH, 'sunElevation': SUN_ELEVATION, 'trees': int(tx.size), 'treeCell': cell,
        'falls': waterfalls(water_rows, names, height),
    }))


main()
