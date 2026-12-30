"""Lists the public laser scans of the United States that the game can read live, with rough outlines.

    pip install shapely
    python tools/lidar/build_index.py <work folder>

The work folder keeps the two catalogues between runs. Writes public/world/lidar/sources.json.
Scans are USGS 3DEP (https://registry.opendata.aws/usgs-lidar/) and NOAA Digital Coast
(https://registry.opendata.aws/noaa-coastal-lidar/), both public domain.
"""
import concurrent.futures
import json
import math
import pathlib
import re
import sys
import urllib.parse
import urllib.request

from shapely import make_valid
from shapely.geometry import box, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

USGS = 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson'
USGS_BASE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
NOAA = 'https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/'
OLDEST = 2010
SPARSEST = 1.0  # points for each square metre
COARSE = .03  # degrees
METRES = 111195


def get(url):
    return urllib.request.urlopen(url, timeout=60).read()


def cached(path, make):
    if not path.exists():
        path.write_text(json.dumps(make()))
    return json.loads(path.read_text())


def noaa_catalogue():
    keys, token = [], ''
    while True:
        text = get(f'{NOAA}?list-type=2&prefix=entwine/stac/&max-keys=1000'
                   + (f'&continuation-token={urllib.parse.quote(token)}' if token else '')).decode()
        keys += re.findall('<Key>([^<]*json)', text)
        more = re.search('<NextContinuationToken>([^<]*)', text)
        if not more:
            break
        token = more.group(1)
    with concurrent.futures.ThreadPoolExecutor(24) as pool:
        return list(pool.map(lambda key: json.loads(get(NOAA + key)), keys))


def zone(epsg):
    """The UTM zone of a North American code in metres, or None."""
    for first, last, offset in ((26901, 26923, 26900), (32601, 32660, 32600), (6330, 6348, 6329), (3717, 3726, 3707), (3740, 3749, 3730)):
        if first <= epsg <= last:
            return epsg - offset
    return None


def area(outline):
    """Square metres, close enough for a density."""
    middle = (outline.bounds[1] + outline.bounds[3]) / 2
    return outline.area * METRES ** 2 * math.cos(math.radians(middle))


def valid(geometry):
    outline = shape(geometry)
    return outline if outline.is_valid else make_valid(outline)


def main(work):
    work.mkdir(parents=True, exist_ok=True)
    found = []
    for feature in cached(work / 'res.geojson', lambda: json.loads(get(USGS)))['features']:
        name, count = feature['properties']['name'], feature['properties']['count']
        years = [int(year) for year in re.findall(r'(?<!\d)(20[012]\d)(?!\d)', name)]
        batch = re.search(r'_[A-Z](\d\d)(?:_|$)', name)
        year = min(years) if years else 2000 + int(batch.group(1)) if batch else 2012
        outline = valid(feature['geometry'])
        found.append({'path': name, 'year': year, 'density': count / max(1, area(outline)), 'outline': outline, 'noaa': False})
    for item in cached(work / 'noaa.json', noaa_catalogue):
        if 'geometry' not in item or 'properties' not in item:
            continue
        link = next(iter(item.get('assets', {}).values()), {}).get('href', '')
        text = json.dumps(item.get('properties', {}).get('description') or '') + str(item['properties'].get('title'))
        when = item['properties'].get('start_datetime') or item['properties'].get('datetime') or '1990'
        if not link.startswith(NOAA) or re.search('bath', text, re.I):
            continue
        outline = valid(item['geometry'])
        found.append({'path': link[len(NOAA):-len('/ept.json')], 'year': int(when[:4]), 'noaa': True, 'outline': outline,
                      'density': (item['properties'].get('pc:count') or 0) / max(1, area(outline))})
    states = box(-170, 17, -64, 72)
    found = [scan for scan in found if scan['year'] >= OLDEST and scan['density'] >= SPARSEST and scan['outline'].intersects(states)]
    # Newer and denser is better, but beyond some density a house gains nothing. NOAA's copies come second.
    for scan in found:
        scan['score'] = min(scan['density'], 6) * 1.2 + (scan['year'] - OLDEST) * .6 - (5 if scan['noaa'] else 0)
    found.sort(key=lambda scan: -scan['score'])
    chosen, shapes = [], []
    for scan in found:
        outline = scan['outline'].simplify(.004)
        touching = [shapes[i] for i in STRtree(shapes).query(outline)] if shapes else []
        fresh = outline.difference(unary_union(touching)) if touching else outline
        # Keep a scan only for land that no better one covers.
        if fresh.area < 1.2e-3 or fresh.area < .03 * outline.area:
            continue
        if scan['noaa']:
            code = json.loads(get(NOAA + scan['path'] + '/ept.json'))['srs'].get('horizontal')
            scan['zone'] = zone(int(code)) if str(code).isdigit() else None
            if scan['zone'] is None:
                continue
        chosen.append(scan)
        shapes.append(outline)
    sources = []
    for scan in chosen:
        rings = []
        rough = scan['outline'].buffer(.006).simplify(COARSE)
        for part in getattr(rough, 'geoms', [rough]):
            if part.geom_type != 'Polygon' or part.area < 2e-4:
                continue
            # Hundredths of a degree, each corner as a step from the last one.
            flat, last = [], (0, 0)
            for lon, lat in part.exterior.coords[:-1]:
                here = (round(lon * 100), round(lat * 100))
                if here != last or not flat:
                    flat += [here[0] - last[0], here[1] - last[1]]
                    last = here
            if len(flat) >= 6:
                rings.append(flat)
        if rings:
            sources.append([scan['path'], scan['year'], round(scan['density'], 1), scan.get('zone', 0), rings])
    out = pathlib.Path(__file__).resolve().parents[2] / 'public/world/lidar/sources.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({'bases': [USGS_BASE, NOAA], 'fields': ['path', 'year', 'density', 'zone', 'rings'], 'sources': sources}, separators=(',', ':')))
    covered = unary_union(shapes)
    print(len(found), 'scans,', len(sources), 'kept,', sum(s['noaa'] for s in chosen), 'from NOAA,', out.stat().st_size // 1000, 'KB, area', round(covered.area))


main(pathlib.Path(sys.argv[1]))
