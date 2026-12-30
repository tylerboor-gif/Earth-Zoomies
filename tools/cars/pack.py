"""Reads one car out of Comrade1280's "Generic passenger car pack" (a glTF scene of ten cars) for bake.py."""
import json

import numpy as np
from PIL import Image

PAINT, DETAIL, GLASS, SKIN = 0, 1, 2, 4
# name in the game: name in the pack, length in metres.
PACKED = {'pickup': ('Pickup', 5.65), 'minivan': ('minivan', 5.05), 'wagon': ('Wagon', 4.85), 'hatchback': ('Hatchback', 4.35), 'offroad': ('Offroad', 4.45)}
SIDE = 1536
KINDS = {5123: 'u2', 5125: 'u4', 5126: 'f4'}


def matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], 'f8').reshape(4, 4).T
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    m = np.eye(4)
    m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * node.get('scale', [1, 1, 1])
    m[:3, 3] = node.get('translation', [0, 0, 0])
    return m


def packed(folder, name):
    title, long = PACKED[name]
    scene = json.loads((folder / 'scene.gltf').read_text())
    data = (folder / 'scene.bin').read_bytes()

    def array(index):
        about = scene['accessors'][index]
        view, wide = scene['bufferViews'][about['bufferView']], {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[about['type']]
        kind = np.dtype(KINDS[about['componentType']])
        at, step = view.get('byteOffset', 0) + about.get('byteOffset', 0), view.get('byteStride', wide * kind.itemsize)
        return np.ndarray((about['count'], wide), kind, data, at, (step, kind.itemsize)).copy()

    pieces = []

    def walk(index, above):
        node = scene['nodes'][index]
        m = above @ matrix(node)
        if 'mesh' in node:
            for piece in scene['meshes'][node['mesh']]['primitives']:
                pieces.append((scene['meshes'][node['mesh']]['name'], m, piece))
        for child in node.get('children', []):
            walk(child, m)

    for root in scene['scenes'][scene.get('scene', 0)]['nodes']:
        walk(root, np.eye(4))

    def corners(m, piece):
        points, normals = array(piece['attributes']['POSITION']), array(piece['attributes']['NORMAL'])
        points = points @ m[:3, :3].T + m[:3, 3]
        normals = normals @ np.linalg.inv(m[:3, :3])
        return np.concatenate([points, normals / np.linalg.norm(normals, axis=1, keepdims=True), array(piece['attributes']['TEXCOORD_0'])], 1)

    # Every wheel goes to the body that stands nearest.
    middles = {n: corners(m, p)[:, :3].mean(0) for n, m, p in pieces if n.endswith(' Body_Body_0') or n.endswith(' body_Body_0')}
    whole = next(n for n in middles if n.startswith(title + ' '))
    own = []
    for n, m, piece in pieces:
        if n.startswith('Cylinder'):
            continue
        points = corners(m, piece)
        near = min(middles, key=lambda k: np.linalg.norm((middles[k] - points[:, :3].mean(0))[[0, 2]]))
        if n.startswith(title + ' ') or (n.startswith('Wheel') and near == whole):
            own.append((n, m, piece, points))
    turn = next(m for n, m, _, _ in own if n == whole)
    source = lambda index: folder / scene['images'][scene['textures'][index]['source']]['uri']
    # One picture for the body, with the wheels and the lamps beside it.
    places = {'body': (0, 0, SIDE), 'wheel': (SIDE, 0, SIDE // 2), 'lamps': (SIDE, SIDE // 2, SIDE // 2)}
    size = SIDE + SIDE // 2, SIDE
    colour, shine = Image.new('RGB', size), Image.new('RGB', size, (0, 40, 0))
    tint = np.zeros((SIDE, size[0]), 'u1')
    all_, faces, part, total, red = [], [], [], 0, []
    for n, m, piece, points in own:
        material = scene['materials'][piece['material']]
        place = 'body' if material['name'].startswith('Body') else 'lamps' if material['name'].startswith('Optics') else 'wheel'
        kind = GLASS if material['name'].startswith('Glass') else PAINT if place == 'body' else DETAIL
        x, y, wide = places[place]
        points[:, 6:8] = np.mod(points[:, 6:8], 1.0000001)
        if kind != GLASS:
            about = material['pbrMetallicRoughness']
            skin = Image.open(source(about['baseColorTexture']['index'])).convert('RGB')
            if place == 'lamps':
                look = np.asarray(skin).astype('f8')
                seen = look[(points[:, 7] * (look.shape[0] - 1)).astype(int), (points[:, 6] * (look.shape[1] - 1)).astype(int)]
                rather = seen[:, 0] - seen[:, 2]
                red.append((points[:, :3], rather - rather.mean()))
            skin = skin.resize((wide, wide), Image.LANCZOS)
            if place == 'body':
                skin, share = unpainted(np.asarray(skin).astype('f8'))
                tint[y:y + wide, x:x + wide] = share
            colour.paste(skin, (x, y))
            if 'metallicRoughnessTexture' in about:
                shine.paste(Image.open(source(about['metallicRoughnessTexture']['index'])).convert('RGB').resize((wide, wide), Image.LANCZOS), (x, y))
        points[:, 6] = (x + points[:, 6] * wide) / size[0]
        points[:, 7] = (y + points[:, 7] * wide) / size[1]
        all_.append(points)
        faces.append(array(piece['indices']).reshape(-1, 3).astype('i8') + total)
        part.append(np.full(len(faces[-1]), kind))
        total += len(points)
    points, faces, part = np.concatenate(all_), np.concatenate(faces), np.concatenate(part)
    # From up along y to up along z, then the length along x, the nose forward.
    flip = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]])
    axes = [flip @ turn[:3, k] for k in range(3)]
    spread = []
    for axis in axes:
        flat = axis * [1, 1, 0]
        length = np.linalg.norm(flat)
        spread.append((np.ptp(points[:, :3] @ flip.T @ (flat / length)) if length > np.linalg.norm(axis) * .9 else 0, flat / max(length, 1e-9)))
    ahead = max(spread, key=lambda s: s[0])[1]
    lamps, rather = (np.concatenate(k) for k in zip(*red))
    # Red lamps are at the tail. The hatchback has more orange in front than red behind.
    if (((lamps @ flip.T @ ahead) * rather).sum() > 0) != (name == 'hatchback'):
        ahead = -ahead
    spin = np.array([ahead, [-ahead[1], ahead[0], 0], [0, 0, 1]]) @ flip
    points[:, :3] = points[:, :3] @ spin.T
    points[:, 3:6] = points[:, 3:6] @ spin.T
    points[:, :2] -= (points[:, :2].min(0) + points[:, :2].max(0)) / 2
    points[:, 2] -= points[:, 2].min()
    print(name, 'measures', np.ptp(points[:, :3], axis=0).round(2), 'in the pack')
    points[:, :3] *= long / np.ptp(points[:, 0])
    # Panes are single sheets, seen from both sides. Those that lie on the body would flicker.
    return points, faces, part, (colour, shine, None, Image.fromarray(tint))


def unpainted(skin):
    """Takes the paint out of a body's picture, so that every car can have its own: what is left, and how much paint there was."""
    grey = skin.mean(2, keepdims=True)
    strong = np.linalg.norm(skin - grey, axis=2)
    top = strong > np.percentile(strong, 90) * .92
    paint = np.median(skin[top], 0)
    hue = paint - paint.mean()
    share = ((skin - grey) @ hue / (hue @ hue)).clip(0, 1.05)
    # Where there is paint, what is left is a trace of its own colour, and would tint another.
    left = (skin - share[..., None] * paint).clip(0, 255) * (1 - ((share - .08) / .25).clip(0, 1))[..., None]
    # The picture holds soft shade of its own. The game works that out again, so half of it goes.
    share = np.where(share > .02, share.clip(1e-4, 1) ** .6, share)
    return Image.fromarray(left.round().astype('u1')), (share * 255).round().astype('u1')
