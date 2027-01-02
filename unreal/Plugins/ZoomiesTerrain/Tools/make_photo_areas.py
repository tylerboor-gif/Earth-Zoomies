"""Makes Core/PhotoAreas.h: where the surveys of France, Switzerland, Spain and Japan have air photos, from Natural Earth's
borders (public domain, geojson/ne_10m_admin_0_countries.geojson of nvkelso/natural-earth-vector). Needs shapely.
usage: make_photo_areas.py countries.geojson ../Source/ZoomiesTerrain/Core/PhotoAreas.h"""
import json, sys
from shapely.geometry import shape, box
from shapely.ops import unary_union

land = {f['properties']['ADM0_A3']: shape(f['geometry']).buffer(0) for f in json.load(open(sys.argv[1]))['features']}
near = lambda code, *of: land[code].intersection(box(*of))
# France leaves white what it lacks, so its outline may be generous. Switzerland and Spain put something else there, so
# theirs end at the border, but for the sea, which is drawn from the street map anyway.
france = near('FRA', -6, 41, 10, 52).buffer(.06)
swiss = land['CHE'].buffer(.004)
others = unary_union([land['PRT'], land['AND'], near('FRA', -6, 41, 10, 52)]).buffer(-.004)
spain = unary_union([near('ESP', -10, 36, 5, 44).buffer(.1).difference(others.union(box(-7, 35, -1, 35.97))), near('ESP', -19, 27, -13, 30).buffer(.1)])
japan = near('JPN', 122, 23, 147, 46).buffer(.06).difference(land['KOR'].buffer(.1))

def rings(area, step, least):
    area = area.simplify(step)
    out = []
    for part in getattr(area, 'geoms', [area]):
        for ring in [part.exterior, *part.interiors]:
            if ring.envelope.area > least: out.append(list(ring.coords)[:-1])
    return out

with open(sys.argv[2], 'w') as out:
    out.write('// Made by Tools/make_photo_areas.py from Natural Earth (public domain). Rings of longitude and latitude. Don\'t edit.\n#pragma once\n\n#include <vector>\n\n')
    out.write('namespace ZoomiesTerrain\n{\n\tstruct FAreaPoint { float Lon, Lat; };\n\tusing FAreaRings = std::vector<std::vector<FAreaPoint>>;\n')
    for name, area, step, least in (('France', france, .02, .002), ('Switzerland', swiss, .004, .0001), ('Spain', spain, .006, .002), ('Japan', japan, .03, .002)):
        found = rings(area, step, least)
        print(name, len(found), 'rings', sum(map(len, found)), 'points')
        out.write(f'\n\tinline const FAreaRings {name}Area\n\t{{\n')
        for ring in found:
            words = [f'{{{x:.3f}f,{y:.3f}f}}' for x, y in ring]
            out.write('\t\t{\n' + ''.join('\t\t\t' + ','.join(words[i:i + 10]) + ',\n' for i in range(0, len(words), 10)) + '\t\t},\n')
        out.write('\t};\n')
    out.write('}\n')
