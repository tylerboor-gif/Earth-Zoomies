"""Bake the world map of floras for src/plants/climate.js.

    pip install pyshp numpy scipy pillow
    curl -O https://storage.googleapis.com/teow2016/Ecoregions2017.zip   # RESOLVE Ecoregions 2017, CC BY 4.0
    unzip Ecoregions2017.zip -d ecoregions
    python tools/plants/bake_ecoregions.py ecoregions/Ecoregions2017

Each of the 847 ecoregions is sorted into one of the floras that climate.js lists.
"""
import re
import sys
import zlib
from pathlib import Path

import numpy as np
import shapefile
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/world/plants/ecoregions.bin'
FLORAS = re.findall(r"^  flora\('([\w-]+)'", (ROOT / 'src/plants/climate.js').read_text(), re.M)
WIDTH, HEIGHT = 3600, 1800
COAST = 6

# Checked first, in this order: a part of the name, then the flora.
NAMES = [
    ('Rock and Ice', 'ice'), ('Hampton mallee', 'dry-australia'),
    ('Iceland', 'tundra'), ('Faroe', 'tundra'),
    ('Scandinavian Montane Birch', 'tundra'),
    ('Everglades', 'florida'), ('South Florida', 'florida'),
    ('Southeast US conifer savannas', 'southeast'),
    ('Mid-Atlantic US coastal', 'southeast'), ('Southeast US mixed', 'southeast'), ('Appalachian Piedmont', 'southeast'),
    ('Piney Woods', 'southeast'), ('East Central Texas', 'southeast'), ('Mississippi lowland', 'southeast'),
    ('Western Gulf coastal', 'southeast'), ('Bermuda', 'florida'),
    ('Atlantic coastal pine barrens', 'northeast'),
    ('Appalachian', 'northeast'), ('Allegheny', 'northeast'), ('Northeast US', 'northeast'),
    ('Interior Plateau US', 'midwest'), ('Ozark', 'midwest'), ('Southern Great Lakes', 'midwest'),
    ('Upper Midwest', 'midwest'), ('Central US forest-grasslands', 'midwest'), ('Central Tallgrass', 'midwest'),
    ('New England', 'northern-mixed'), ('Eastern Great Lakes', 'northeast'), ('Western Great Lakes', 'northern-mixed'),
    ('Gulf of St. Lawrence', 'northern-mixed'), ('Eastern Canadian Forest-Boreal', 'northern-mixed'),
    ('Willamette', 'pacific-northwest'), ('Puget', 'pacific-northwest'), ('Pacific Northwest', 'pacific-northwest'),
    ('British Columbia coastal', 'pacific-northwest'), ('Queen Charlotte', 'pacific-northwest'),
    ('Northern Pacific Alaskan', 'pacific-northwest'), ('Cascades', 'pacific-northwest'),
    ('Northern California coastal', 'pacific-northwest'),
    ('Sierra Nevada', 'sierra'), ('Klamath', 'sierra'), ('Eastern Cascades', 'sierra'), ('California montane', 'sierra'),
    ('California', 'california'), ('Santa Lucia', 'california'),
    ('Sonoran', 'sonoran'), ('Mojave', 'sonoran'), ('Baja', 'sonoran'), ('Chihuahuan', 'sonoran'), ('Gulf of California', 'sonoran'),
    ('Tamaulipan', 'sonoran'), ('Central Mexican matorral', 'pine-oak'), ('Meseta Central', 'sonoran'),
    ('Sierra Madre', 'pine-oak'), ('Arizona Mountains', 'sierra'),
    ('Edwards Plateau', 'plains'), ('Aspen forests and parklands', 'taiga'),
    ('Chilean Matorral', 'mediterranean'), ('Atacama', 'hot-desert'), ('Sechura', 'hot-desert'),
    ('Valdivian', 'patagonia'), ('Magellanic', 'patagonia'), ('Patagoni', 'patagonia'), ('Low Monte', 'patagonia'), ('High Monte', 'high-plateau'),
    ('Humid Pampas', 'pampas'), ('Espinal', 'pampas'), ('Uruguayan', 'pampas'), ('Araucaria', 'pine-oak'), ('Humid Chaco', 'cerrado'),
    ('Hawai', 'rainforest'),
    ('Fynbos', 'southern-africa'), ('Renosterveld', 'southern-africa'), ('Albany', 'southern-africa'), ('Highveld', 'southern-africa'),
    ('Drakensberg', 'southern-africa'), ('Karoo', 'southern-africa'), ('KwaZulu', 'southern-africa'), ('Knysna', 'southern-africa'),
    ('New Zealand', 'new-zealand'), ('Canterbury', 'new-zealand'), ('Fiordland', 'new-zealand'), ('Nelson', 'new-zealand'), ('Northland', 'new-zealand'),
    ('Rakiura', 'new-zealand'), ('Richmond', 'new-zealand'), ('Westland', 'new-zealand'), ('Chatham', 'new-zealand'),
    ('Papuan Central Range', 'rainforest'),
    ('Nihonkai', 'japan'), ('Taiheiyo', 'japan'), ('Hokkaido', 'japan'), ('Honshu', 'japan'), ('Nansei', 'japan'),
    ('Korea', 'east-asia'), ('China', 'east-asia'), ('Changjiang', 'east-asia'), ('Huang He', 'east-asia'), ('Daba', 'east-asia'),
    ('Qin Ling', 'east-asia'), ('Sichuan', 'east-asia'), ('Guizhou', 'east-asia'), ('Yunnan', 'east-asia'), ('Jian Nan', 'east-asia'),
    ('Bohai', 'east-asia'), ('Yellow Sea', 'east-asia'), ('Taiwan subtropical', 'east-asia'), ('Manchurian mixed', 'northern-mixed'),
    ('Changbai', 'northern-mixed'), ('Ussuri', 'northern-mixed'), ('Suiphun', 'northern-mixed'), ('Amur', 'northern-mixed'), ('Nenjiang', 'cold-steppe'),
    ('Hengduan', 'himalaya'), ('Himalayan', 'himalaya'), ('Nujiang', 'himalaya'), ('Qionglai', 'himalaya'), ('East Afghan', 'himalaya'),
    ('Tarim Basin', 'cold-steppe'), ('Mongolian-Manchurian', 'cold-steppe'),
    ('Sarmatic', 'northern-mixed'), ('Western Siberian hemiboreal', 'taiga'), ('Baltic', 'europe'), ('Caledon', 'european-mountains'),
    ('Alps', 'european-mountains'), ('Carpathian', 'european-mountains'), ('Pyrenees', 'european-mountains'), ('Scandinavian coastal', 'northern-mixed'),
    ('Dinaric', 'european-mountains'), ('Caucasus', 'european-mountains'), ('Northern Anatolian', 'european-mountains'),
    ('Mediterranean conifer', 'mediterranean'), ('Azores', 'mediterranean'), ('Madeira', 'mediterranean'), ('Zagros', 'mediterranean'),
    ('Mediterranean High Atlas', 'mediterranean'), ('Elburz', 'mediterranean'), ('Central Anatolian', 'cold-steppe'), ('Eastern Anatolian', 'cold-steppe'),
    ('Al-Hajar', 'hot-desert'), ('Syrian xeric', 'mediterranean'), ('Nile Delta', 'hot-desert'), ('Saharan halophytics', 'hot-desert'), ('Tigris', 'hot-desert'),
    ('Red Sea', 'hot-desert'),
    ('Gangetic', 'tropical-dry'), ('Kinabalu', 'rainforest'), ('Rann of Kutch', 'hot-desert'),
]
COLD_DESERT = ('Afghan', 'Alashan', 'Azerbaijan', 'Badghyz', 'Caspian', 'Central Asian', 'Gobi', 'Great Lakes Basin', 'Junggar', 'Kazakh',
               'Kopet Dag', 'Paropamisus', 'Qaidam', 'Taklimakan')
TEMPERATE = {'Nearctic': 'northeast', 'Palearctic': 'europe', 'Australasia': 'east-australia', 'Neotropic': 'patagonia', 'Indomalayan': 'himalaya'}


def flora_of(name, realm, biome):
    if 'Rock and Ice' not in name and realm == 'Antarctica':
        return 'ice'
    for part, flora in NAMES:
        if part in name:
            return flora
    australia = realm == 'Australasia'
    if biome in (1, 14):
        return 'rainforest'
    if biome == 2:
        return 'tropical-dry'
    if biome == 3:
        return 'pine-oak'
    if biome == 4:
        return TEMPERATE.get(realm, 'europe')
    if biome == 5:
        return {'Nearctic': 'rockies', 'Palearctic': 'european-mountains'}.get(realm, 'himalaya')
    if biome == 6:
        return 'taiga'
    if biome == 7:
        return {'Afrotropic': 'savanna', 'Australasia': 'dry-australia', 'Neotropic': 'cerrado', 'Oceania': 'rainforest'}.get(realm, 'tropical-dry')
    if biome == 8:
        return {'Nearctic': 'plains', 'Palearctic': 'cold-steppe', 'Australasia': 'dry-australia', 'Neotropic': 'pampas'}.get(realm, 'savanna')
    if biome == 9:
        return {'Neotropic': 'cerrado', 'Palearctic': 'cold-steppe'}.get(realm, 'savanna')
    if biome == 10:
        return {'Australasia': 'east-australia', 'Afrotropic': 'savanna'}.get(realm, 'high-plateau')
    if biome == 11:
        return 'tundra'
    if biome == 12:
        return 'dry-australia' if australia else 'mediterranean'
    if biome == 13:
        if australia:
            return 'dry-australia'
        if realm == 'Nearctic':
            return 'great-basin'
        if realm == 'Palearctic' and any(part in name for part in COLD_DESERT):
            return 'cold-steppe'
        return {'Neotropic': 'tropical-dry', 'Indomalayan': 'tropical-dry'}.get(realm, 'hot-desert')
    return 'unknown'


def bake(source):
    reader = shapefile.Reader(source, encoding='latin-1')
    world = np.zeros((HEIGHT, WIDTH), 'u1')
    records = [(i, r['ECO_NAME'], r['REALM'], int(r['BIOME_NUM']), r['SHAPE_AREA']) for i, r in enumerate(reader.iterRecords())]
    used = {}
    # Small regions last, so that a big neighbour never swallows them.
    for i, name, realm, biome, _ in sorted(records, key=lambda r: -r[4]):
        shape = reader.shape(i)
        west, south, east, north = shape.bbox
        flora = flora_of(name, realm, biome)
        used.setdefault(flora, []).append(name)
        x0, y0 = max(0, int((west + 180) * 10) - 1), max(0, int((90 - north) * 10) - 1)
        x1, y1 = min(WIDTH, int((east + 180) * 10) + 2), min(HEIGHT, int((90 - south) * 10) + 2)
        points = (np.array(shape.points) + [180, -90]) * [10, -10] - [x0, y0]
        starts = [*shape.parts, len(points)]
        rings = []
        for a, b in zip(starts, starts[1:]):
            ring = points[a:b]
            x, y = ring[:, 0], ring[:, 1]
            # Outer rings run clockwise on the map, holes the other way.
            area = float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
            rings.append((abs(area), area > 0, ring))
        mask = Image.new('L', (x1 - x0, y1 - y0))
        pen = ImageDraw.Draw(mask)
        for _, outer, ring in sorted(rings, key=lambda r: -r[0]):
            if len(ring) > 2:
                pen.polygon([tuple(p) for p in ring - .5], fill=int(outer))
        world[y0:y1, x0:x1][np.asarray(mask) > 0] = FLORAS.index(flora)
    # Carry each coast a little way out to sea, for islets, piers and rough shorelines.
    away, (near_y, near_x) = ndi.distance_transform_edt(world == 0, return_indices=True)
    world = np.where(away <= COAST, world[near_y, near_x], 0).astype('u1')
    # Florida's peninsula has palms, unlike the pine savannas further north.
    rows, columns = slice(607, 660), slice(960, 1002)
    part = world[rows, columns]
    part[part == FLORAS.index('southeast')] = FLORAS.index('florida')
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(zlib.compress(world.tobytes(), 9))
    print(f'{OUT.stat().st_size / 1000:.0f} kB, {len(used)} floras, unused:', sorted(set(FLORAS) - set(used)))


if __name__ == '__main__':
    bake(sys.argv[1])
