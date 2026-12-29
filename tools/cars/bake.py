"""
Makes the parked cars of public/world/cars from the meshes and pictures that extract/ took out of CARLA,
and from the "Generic passenger car pack", unpacked into a folder named pack beside them.

    python tools/cars/bake.py <extracted folder> public/world/cars <name>   once for each car, then
    python tools/cars/bake.py <extracted folder> public/world/cars

Every car comes in four sizes: near (seats, lamps and all), middle, far, and a last one for streets seen from the air.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from trimesh.ray.ray_pyembree import RayMeshIntersector

from light import daylight
from pack import PACKED, SKIN, packed

HERE = Path(__file__).parent
PAINT, DETAIL, GLASS = 0, 1, 2
# name in the game: mesh, pictures of its details, and the length of the real car in metres. Two of the models are too big.
CARS = {
    'sedan': ('SM_LincolnParked', 'T_Interior_Lincoln', 4.93),
    'muscle': ('SM_ChargerParked', 'T_ChargerParked_Interior', 5.04),
    'coupe': ('SM_MercedesCCC_Parked', 'T_MercedesCCC_parked_interior', 4.69),
    'compact': ('SM_Mini2021_parked', 'T_Int_Mini2021_parked', 3.85),
    'suv': ('SM_NissanPatrol2021_parked', 'T_NissanParked', 5.17),
    'electric': ('SM_TeslaM3_parked', 'T_TeslaM3_Interior', 4.69),
    'bus': ('SM_VolkswagenT2_2021_Parked', 'T_T2_2021_Interior', 4.28),
    'taxi': ('SM_FordCrown_parked', 'T_FordCrownParked_Details', 5.38),
}
# Triangles of paint and of details in each size.
SIZES = [(26000, 30000), (4200, 5200), (700, 520), (110, 50)]
TEXTURE = 1024
STEP = 1e-4


def read(folder, name, long):
    about = json.loads((folder / f'{name}.0.json').read_text())
    data = (folder / f'{name}.0.bin').read_bytes()
    count = about['verts']
    corners = np.frombuffer(data, 'f4', count * 8).reshape(-1, 8).astype('f8').copy()
    faces = np.frombuffer(data, 'u4', about['indices'], count * 32).reshape(-1, 3).astype('i8')
    part = np.concatenate([np.full(s['faces'], GLASS if 'glass' in s['mat'].lower() else PAINT if any(w in s['mat'].lower() for w in ('body', 'exterior')) else DETAIL)
                           for s in sorted(about['sections'], key=lambda s: s['first'])])
    # Centimetres in a left-handed space become metres in ours.
    corners[:, 1] *= -1
    corners[:, 4] *= -1
    corners[:, :3] /= 100
    corners[:, 0] -= (corners[:, 0].min() + corners[:, 0].max()) / 2
    corners[:, 2] -= corners[:, 2].min()
    corners[:, :3] *= long / np.ptp(corners[:, 0])
    a, b, c = (corners[faces[:, k], :3] for k in range(3))
    turned = (np.cross(b - a, c - a) * corners[faces, 3:6].sum(1)).sum(1)
    if (turned < 0).mean() > .5:
        faces = faces[:, ::-1]
    return corners, faces.copy(), part


def pick(corners, faces):
    used, index = np.unique(faces, return_inverse=True)
    return corners[used], index.reshape(-1, 3)


def simplify(jobs):
    """Each job is corners, faces and how many triangles to keep. All go to meshoptimizer in one run."""
    with tempfile.TemporaryDirectory() as folder:
        for k, (corners, faces, target) in enumerate(jobs):
            np.concatenate([[len(corners), len(faces), target]]).astype('u4').tofile(f'{folder}/{k}.head')
            corners.astype('f4').tofile(f'{folder}/{k}.corners')
            faces.astype('u4').tofile(f'{folder}/{k}.faces')
        subprocess.run(['node', HERE / 'simplify.mjs', folder, str(len(jobs))], check=True)
        return [np.fromfile(f'{folder}/{k}.out', 'u4').reshape(-1, 3).astype('i8') for k in range(len(jobs))]


def octahedral(n):
    n = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
    x, y = n[:, 0], n[:, 1]
    under = n[:, 2] < 0
    fold = lambda a, b: (1 - np.abs(b)) * np.where(a >= 0, 1, -1)
    return np.stack([np.where(under, fold(x, y), x), np.where(under, fold(y, x), y)], 1)


def bake(folder, out, name, mesh, picture, long):
    ours = name in PACKED
    if ours:
        corners, faces, part, pictures = packed(folder / 'pack', name)
    else:
        corners, faces, part = read(folder, mesh, long)
        pictures = [Image.open(folder / f'{picture}_{kind}.png').convert('RGB') for kind in ('d', 'orm', 'n')]
    paint = faces[part == PAINT]
    solid = faces[part != GLASS]
    body = corners[np.unique(paint), :3]
    half = np.abs(body[:, :2]).max(0)
    dark = daylight(corners[:, :3], corners[:, 3:6], corners[:, :3], solid, half)
    behind = daylight(corners[:, :3], corners[:, 3:6], corners[:, :3], faces, half)
    colour, shine, slope = pictures[:3]
    small = np.asarray(colour.resize((256, 256), Image.BOX))
    tint = np.asarray(pictures[3].resize((256, 256), Image.BOX)) if ours else None
    # A corner is worth keeping if light finds it, or the other side of its face.
    lit = dark[faces].max(1) > .012
    seen = behind[faces].max(1) > .05
    jobs = []
    for size, (most, details) in enumerate(SIZES):
        shown = lit if size < 2 else seen
        for kind, target in ((PAINT, most), (DETAIL, details), (GLASS, [99999, 900, 200, 24][size])):
            jobs.append((*pick(corners, faces[(part == kind) & shown]), target))
    done = simplify(jobs)
    header, blob = [], b''
    for size in range(len(SIZES)):
        rows, index, starts, total = [], [], [], 0
        for kind in (PAINT, DETAIL, GLASS):
            own, chosen = jobs[size * 3 + kind][0], done[size * 3 + kind]
            own, chosen = pick(own, chosen)
            starts.append(sum(len(i) for i in index) * 3)
            index.append(chosen + total)
            total += len(own)
            rows.append((own, kind))
        points = np.concatenate([r for r, _ in rows])
        kinds = np.concatenate([np.full(len(r), k) for r, k in rows])
        every = np.concatenate(index)
        clear = np.isin(every, np.flatnonzero(kinds == GLASS)).any(1)
        # Paint takes its light a little way off, or badges and lamps would leave dark clouds on it.
        light = daylight(points[:, :3] + points[:, 3:6] * np.where(kinds == PAINT, .035, 0)[:, None], points[:, 3:6], points[:, :3], every[~clear] if size < 2 else every, half)
        uv = np.mod(points[:, 6:8], 1.0)
        texel = small[(uv[:, 1] * 255.9).astype(int), (uv[:, 0] * 255.9).astype(int)]
        texel = np.where(((kinds == DETAIL) | ours)[:, None], texel, 255)
        pack = np.zeros(total, np.dtype([('p', 'i2', 3), ('k', 'u1'), ('o', 'u1'), ('n', 'i2', 2), ('t', 'u2', 2), ('c', 'u1', 4)]))
        pack['p'] = np.round(points[:, :3] / STEP)
        pack['k'] = np.where(kinds == GLASS, GLASS, SKIN) if ours else kinds
        pack['o'] = np.round(np.clip(light, 0, 1) * 255)
        pack['n'] = np.round(octahedral(points[:, 3:6]) * 32767)
        # A few pictures lie one tile to the left.
        pack['t'] = np.round(np.where(points[:, 6:8] < 0, points[:, 6:8] + 1, points[:, 6:8]).clip(0, 1) * 65535)
        pack['c'][:, :3] = texel
        if ours:
            pack['c'][:, 3] = tint[(uv[:, 1] * 255.9).astype(int), (uv[:, 0] * 255.9).astype(int)]
        wide = total > 65535
        body_ = every.astype('u4' if wide else 'u2').tobytes()
        body_ += b'\0' * (-len(body_) % 4)
        header.append({'at': len(blob), 'corners': total, 'indices': int(every.size), 'wide': wide, 'glass': starts[2]})
        blob += pack.tobytes() + body_
        print(name, size, total, len(every))
    # The two finest sizes load when a car is close. The others are there from the start.
    cut = header[2]['at']
    (out / f'{name}.bin').write_bytes(blob[:cut])
    far = blob[cut:]
    for part_ in header[2:]:
        part_['at'] -= cut
    if ours:
        # Metal, nothing and how rough. The third picture is how much of the paint shows.
        size = colour.size[0] // 2, colour.size[1] // 2
        s = np.asarray(shine.resize(size, Image.LANCZOS))
        colour.save(out / f'{name}-colour.webp', quality=86, method=6)
        Image.fromarray(np.stack([s[..., 2], np.full_like(s[..., 1], 128), s[..., 1]], -1)).save(out / f'{name}-shape.webp', quality=88, method=6)
        pictures[3].save(out / f'{name}-metal.webp', quality=88, method=6)
        return measured(name, corners, faces, body, half, header), far
    shape = lambda im: np.asarray(im.resize((TEXTURE, TEXTURE), Image.LANCZOS))
    n, s = shape(slope), shape(shine)
    colour.resize((TEXTURE, TEXTURE), Image.LANCZOS).save(out / f'{name}-colour.webp', quality=86, method=6)
    # East and north of the bumps, then how rough. Metal goes in a picture of its own size, where it can be packed well.
    Image.fromarray(np.stack([n[..., 0], n[..., 1], s[..., 1]], -1)).save(out / f'{name}-shape.webp', quality=88, method=6)
    Image.fromarray(s[..., 2]).resize((512, 512), Image.BOX).save(out / f'{name}-metal.webp', quality=80, method=6)
    return measured(name, corners, faces, body, half, header), far


def measured(name, corners, faces, body, half, header):
    # What is solid: how high the car is in twelve slices from the tail to the nose, left out what is as thin as an aerial.
    side = np.percentile(np.abs(body[(body[:, 2] > .4) & (body[:, 2] < .75), 1]), 97)
    spots = np.array([[x, y, 9.] for x in (np.arange(12) + .5) / 12 * 2 * half[0] - half[0] for y in (-.45, -.15, .15, .45)])
    hits, rays, _ = RayMeshIntersector(trimesh.Trimesh(corners[:, :3], faces, process=False)).intersects_location(spots, np.tile([0, 0, -1.], (len(spots), 1)), multiple_hits=False)
    tops = np.zeros(len(spots))
    tops[rays] = hits[:, 2]
    tops = np.median(tops.reshape(12, 4), 1)
    return {'name': name, 'long': round(2 * float(half[0]), 3), 'wide': round(2 * float(side), 3), 'high': round(float(tops.max()), 3),
            'tops': [round(float(t), 2) for t in tops], 'sizes': header}


def main():
    folder, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    only = sys.argv[3:]
    if only:
        for name in only:
            about, far = bake(folder, out, name, *CARS.get(name, (None, None, None)))
            (folder / f'{name}.part').write_bytes(far)
            (folder / f'{name}.json').write_text(json.dumps(about))
        return
    # Everything that is needed from the start goes in one file.
    about, far = [], b''
    for name in [*CARS, *PACKED]:
        known, piece = json.loads((folder / f'{name}.json').read_text()), (folder / f'{name}.part').read_bytes()
        for size in known['sizes'][2:]:
            size['at'] += len(far)
        far += piece
        about.append(known)
    (out / 'far.bin').write_bytes(far)
    text = ',\n'.join('  ' + json.dumps(car) for car in about)
    (HERE.parents[1] / 'src/cars/catalog.js').write_text('// Written by tools/cars/bake.py. Lengths in metres; tops are heights from the tail to the nose.\n'
                                                        f'export const CARS = [\n{text},\n]\n')


main()
