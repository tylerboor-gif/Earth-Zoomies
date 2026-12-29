"""Bakes the hills around a wonder from a real stretch of coast.

Shape: USGS 3DEP elevation (1 m), color: USGS/USDA NAIP aerial photography. Both are public domain.
The photo's own sunlight is taken out, and the shade of the wonder's own sun or moon is put in.

  python tools/wonders/bake_land.py <name> [cache folder]

Writes public/world/wonders/land/<name>_color.jpg and _form.jpg (red, green: the lean of the ground towards
+x and +z; blue: direct light) and src/wonders/land/<name>.js, the heights the player walks on.
Needs numpy, scipy, pillow, rasterio.
"""
import base64, concurrent.futures as cf, json, math, os, subprocess, sys
import numpy as np, rasterio
from PIL import Image
from rasterio.warp import transform
from rasterio.windows import from_bounds
from scipy.ndimage import gaussian_filter, map_coordinates

os.environ['GDAL_DISABLE_READDIR_ON_OPEN'] = 'EMPTY_DIR'
LIDAR = '/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CA_SoCal_Wildfires_B3_2018/TIFF/USGS_one_meter_x{}y{}_CA_SoCal_Wildfires_B3_2018.tif'
PHOTO = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{}/{}/{}'
ZONE = 'EPSG:26911'

# at: where on Earth the local point `here` (x east, z south, metres) lies; turn: degrees clockwise;
# area: x0, z0, x1, z1; step: metres to a texel; grid: metres between heights; up: height scale;
# sun: towards the light, as in the realm; tint: what a grey card should look like
LANDS = {
    'halicarnassus': dict(at=(-119.0388, 34.0843), here=(0, 420), turn=24, area=(-2800, -2800, 2800, 1500), step=2.8, grid=20, up=.9, sun=(.60, .44, .67)),
}

def photo(west, south, east, north, folder, z=16):
    n = 2 ** z
    fx = lambda lon: (lon + 180) / 360 * n
    fy = lambda lat: (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    x0, x1, y0, y1 = int(fx(west)), int(fx(east)), int(fy(north)), int(fy(south))
    def get(tile):
        path = f'{folder}/{z}_{tile[0]}_{tile[1]}.jpg'
        if not os.path.exists(path) or os.path.getsize(path) < 500:
            subprocess.run(['curl', '-sf', '-m', '40', '--retry', '4', '-o', path, PHOTO.format(z, tile[1], tile[0])], check=True)
        return tile, np.asarray(Image.open(path).convert('RGB'))
    out = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256, 3), 'uint8')
    with cf.ThreadPoolExecutor(12) as pool:
        for (x, y), image in pool.map(get, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]):
            out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = image
    return out, lambda lon, lat: ((fy(lat) - y0) * 256 - .5, (fx(lon) - x0) * 256 - .5)

def heights(e0, n0, e1, n1, step=2):
    """Elevation over a box of UTM metres, row 0 in the north."""
    out = np.zeros((int((n1 - n0) / step), int((e1 - e0) / step)), 'float32')
    for tx in range(int(e0 // 1e4), int(e1 // 1e4) + 1):
        for ty in range(int(n0 // 1e4), int(n1 // 1e4) + 1):
            w, e, s, n = max(e0, tx * 1e4), min(e1, tx * 1e4 + 1e4), max(n0, ty * 1e4), min(n1, ty * 1e4 + 1e4)
            shape = (int(round((n - s) / step)), int(round((e - w) / step)))
            if min(shape) < 1: continue
            try:
                with rasterio.open(LIDAR.format(tx, ty + 1)) as d: part = d.read(1, window=from_bounds(w, s, e, n, d.transform), out_shape=shape, boundless=True, fill_value=0, resampling=rasterio.enums.Resampling.average)
            except rasterio.errors.RasterioIOError: continue             # open sea has no tile
            part[~np.isfinite(part) | (part < -5)] = 0
            r, c = int(round((n1 - n) / step)), int(round((w - e0) / step))
            out[r:r + shape[0], c:c + shape[1]] = part
    return out, lambda e, n: ((n1 - n) / step - .5, (e - e0) / step - .5)

def main(name, cache='/tmp/land-cache'):
    o = LANDS[name]; os.makedirs(cache, exist_ok=True)
    x0, z0, x1, z1 = o['area']; step = o['step']; t = math.radians(o['turn'])
    xs, zs = np.meshgrid(np.arange(x0, x1, step) + step / 2, np.arange(z0, z1, step) + step / 2)
    (e,), (n,) = transform('EPSG:4326', ZONE, [o['at'][0]], [o['at'][1]])
    def utm(x, z):
        a, b = x - o['here'][0], z - o['here'][1]
        return e + a * math.cos(t) - b * math.sin(t), n - a * math.sin(t) - b * math.cos(t)
    E, N = utm(xs, zs)
    box = E.min() - 60, N.min() - 60, E.max() + 60, N.max() + 60
    box = [math.floor(v / 10) * 10 for v in box]
    ground, spot = heights(*box)
    h = map_coordinates(ground, spot(E, N), order=1, mode='nearest') * o['up']
    lon, lat = transform(ZONE, 'EPSG:4326', [box[0], box[2], box[0], box[2]], [box[1], box[1], box[3], box[3]])
    image, spot = photo(min(lon), min(lat), max(lon), max(lat), cache)
    lo, la = transform_all(E, N)
    at = spot(lo, la)
    color = np.dstack([map_coordinates(image[..., c].astype('float32'), at, order=1, mode='nearest') for c in range(3)]) / 255
    color = color ** 2.2

    gz, gx = np.gradient(h, step); normal = np.dstack([-gx, np.ones_like(h), -gz]); normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    hollow = sum(np.clip((gaussian_filter(h, s / step) - h) / s, -.5, 1) * w for s, w in ((9, .9), (35, 1.3), (120, 1.4)))
    open_ = np.clip(1 - np.clip(hollow, 0, 1) * 1.1, .3, 1)
    # the photo's sun: fit its brightness to the slope, and divide that away, leaving scrub, rock and bare earth
    grey = color @ np.array([.3, .6, .1]); land = h > 2
    basis = np.dstack([normal[..., 0], normal[..., 2], np.ones_like(h)])[land]
    fit, *_ = np.linalg.lstsq(basis, np.log(grey[land] + .01), rcond=None)
    lit = np.exp(normal[..., 0] * fit[0] + normal[..., 2] * fit[1]); print('photo sun', fit)
    color /= lit[..., None]
    wide = np.dstack([gaussian_filter(color[..., c], 140 / step) for c in range(3)]) @ np.array([.3, .6, .1])
    mean = np.median(wide[land]); color *= (mean / np.maximum(wide, .01))[..., None] ** .55
    color *= (.24 / mean) * open_[..., None] ** .8

    sun = np.array(o['sun'], 'float64'); sun /= np.linalg.norm(sun); flat = math.hypot(sun[0], sun[2])
    q = 2; low = gaussian_filter(h, 1)[::q, ::q]; r, c = np.indices(low.shape).astype('float32'); block = np.zeros_like(low); d = step * q
    while d < 1500:                                                             # march towards the light; far steps are longer
        rise = d * sun[1] / flat
        over = map_coordinates(low, (r + d * sun[2] / flat / (step * q), c + d * sun[0] / flat / (step * q)), order=1, mode='nearest') - low - rise
        block = np.maximum(block, over / (2 + d * .02)); d *= 1.09
        if rise > 460: break
    direct = map_coordinates(np.clip(1 - block, 0, 1), np.indices(h.shape) / q, order=1, mode='nearest')
    root = os.path.join(os.path.dirname(__file__), '../..'); out = f'{root}/public/world/wonders/land'; os.makedirs(out, exist_ok=True); os.makedirs(f'{root}/src/wonders/land', exist_ok=True)
    save = lambda a, part, q: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('uint8')).save(f'{out}/{name}_{part}.jpg', quality=q, subsampling=0 if part == 'form' else 2)
    save(color ** (1 / 2.2), 'color', 86); save(np.dstack([normal[..., 0] * .5 + .5, normal[..., 2] * .5 + .5, direct]), 'form', 86)

    g = o['grid']; smooth = gaussian_filter(h, g * .42 / step); gx_, gz_ = np.meshgrid(np.arange(x0, x1 + 1, g), np.arange(z0, z1 + 1, g))
    grid = map_coordinates(smooth, ((gz_ - z0) / step - .5, (gx_ - x0) / step - .5), order=1, mode='nearest')
    packed = np.clip(np.round(grid * 10), -32768, 32767).astype('<i2')
    # neighbours are alike, so steps between them pack tighter than heights
    steps = np.diff(packed.astype('i4'), axis=1, prepend=0).astype('<i2')
    with open(f'{root}/src/wonders/land/{name}.js', 'w') as f:
        f.write(f'// Made by tools/wonders/bake_land.py from USGS 3DEP elevation (public domain). Decimetres, each the step from its western neighbour.\n')
        f.write(f'export default {{ x: {x0}, z: {z0}, step: {g}, across: {packed.shape[1]}, down: {packed.shape[0]}, width: {x1 - x0}, depth: {z1 - z0}, heights: {json.dumps(base64.b64encode(steps.tobytes()).decode())} }}\n')
    print(name, color.shape, 'height', h.min(), h.max(), [os.path.getsize(f'{out}/{name}_{p}.jpg') // 1024 for p in ('color', 'form')], 'kB, heights', os.path.getsize(f'{root}/src/wonders/land/{name}.js') // 1024)
    return h, color, normal, direct

def transform_all(E, N, k=40):
    """UTM to longitude and latitude, worked out on a coarse net and filled in between."""
    r, c = E.shape; rr, cc = np.arange(0, r + k, k), np.arange(0, c + k, k)
    f = lambda v: v[0, 0] + rr[:, None] * (v[1, 0] - v[0, 0]) + cc[None] * (v[0, 1] - v[0, 0])
    lo, la = transform(ZONE, 'EPSG:4326', f(E).ravel(), f(N).ravel()); at = np.indices(E.shape) / k
    return [map_coordinates(np.reshape(v, (len(rr), len(cc))), at, order=1, mode='nearest', output='float64') for v in (lo, la)]

if __name__ == '__main__': main(*sys.argv[1:])
