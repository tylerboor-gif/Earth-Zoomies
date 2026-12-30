"""Turns whole scanned trees (Poly Haven, CC0) into light models for the game.

    python tools/plants/scan_trees.py [folder of glTF models] [work folder of bake_trees.mjs] [kinds, such as oak,birch; else all]

Needs numpy, scipy and fast-simplification. Each scan has millions of triangles: every frond is a piece of its own
on a real skeleton of limbs. The limbs are thinned out, and an even share of the fronds stays, each as one small
card in its true place, slant and direction. Light follows the boughs, read from how thickly leaves lie around.
bake_trees.mjs takes the result in place of the trees that tree-shapes.js grows.
"""
import json
import sys
from pathlib import Path

import fast_simplification
import numpy as np
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

SCANS = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/tree-scans')
WORK = Path(sys.argv[2] if len(sys.argv) > 2 else '/tmp/plant-bake') / 'scans'
# scan: the model. spread: crown width over height, as in species.js. clear: height below which nothing grows. cell: place in the leaf picture. bark: column of the bark
# picture. weld: points closer than one part in this many of the height are one, which also ends twigs too thin to see. turn: which side faces east, so that kinds from one scan differ. leaf: how much more than its share a frond covers.
# slim: how much thinner the wood is than in the scan. gather: needles are far too many for a card each, so those within so much of the height share one.
TREES = {
    'oak': dict(scan='jacaranda_tree', slim=.7, weld={'full': 420, 'plain': 150}, clear=.27, spread=1.05, cell=0, bark=0, turn=0, leaf=1.6),
    'maple': dict(scan='jacaranda_tree', slim=.7, weld={'full': 420, 'plain': 150}, clear=.27, spread=.84, cell=1, bark=1, turn=2.2, leaf=1.6),
    'locust': dict(scan='jacaranda_tree', slim=.7, weld={'full': 420, 'plain': 150}, clear=.27, spread=1.0, cell=3, bark=0, turn=4.1, leaf=1.55),
    'linden': dict(scan='tree_small_02', slim=.3, weld={'full': 8000, 'plain': 2500}, clear=.33, spread=.70, cell=2, bark=1, turn=0, leaf=1.95),
    'birch': dict(scan='tree_small_02', slim=.3, weld={'full': 8000, 'plain': 2500}, clear=.33, spread=.52, cell=4, bark=2, turn=2.5, leaf=1.75),
    'pine': dict(scan='pine_sapling_medium', weld={'full': 1200, 'plain': 300}, clear=.24, spread=.42, cell=5, bark=3, turn=0, leaf=2.5, gather=.018),
    'spruce': dict(scan='fir_sapling_medium', weld={'full': 1200, 'plain': 300}, clear=.10, spread=.36, cell=6, bark=3, turn=0, leaf=2.5, gather=.018),
}
# What these scans call trunk and leaves.
PARTS = {
    'pine_sapling_medium': {'bark': 'trunk', 'twig': 'leaves', 'dead_branches': 'branches'},
    'fir_sapling_medium': {'branches': 'trunk', 'twigs': 'leaves', 'branches_dead': 'branches'},
}
# Fronds, twigs and triangles of trunk and limbs in the whole model and in the lighter one.
DETAIL = {'full': (11000, 1300, 9600), 'plain': (2500, 160, 2600)}
# The pieces with the most bark carry the limbs on where the trunk's own model stops.
LIMBS = 260
KINDS = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load(name):
    folder = SCANS / name
    about = json.loads((folder / f'{name}.gltf').read_text())
    data = (folder / Path(about['buffers'][0]['uri']).name).read_bytes()

    def read(index):
        part = about['accessors'][index]
        view, wide = about['bufferViews'][part['bufferView']], WIDTH[part['type']]
        return np.frombuffer(data, KINDS[part['componentType']], part['count'] * wide, view.get('byteOffset', 0) + part.get('byteOffset', 0)).reshape(-1, wide)

    found = {}
    for part in about['meshes'][0]['primitives']:
        label = about['materials'][part['material']]['name'][len(name):].strip('_') or 'trunk'
        label = PARTS.get(name, {}).get(label, label)
        place = read(part['attributes']['POSITION'])
        # glTF stands upright along y, the game along z.
        turned = np.stack([place[:, 0], -place[:, 2], place[:, 1]], 1).astype('f8')
        found[label] = dict(at=turned, uv=read(part['attributes']['TEXCOORD_0']), tri=read(part['indices']).reshape(-1, 3).astype('i8'))
    return found


def pieces(mesh):
    """Points that belong together, welded by place, as a label for every point."""
    _, weld = np.unique(np.round(mesh['at'] * 20000).astype('i8'), axis=0, return_inverse=True)
    weld = weld.ravel()
    tri = weld[mesh['tri']]
    size = weld.max() + 1
    graph = coo_matrix((np.ones(len(tri) * 2), (np.r_[tri[:, 0], tri[:, 1]], np.r_[tri[:, 1], tri[:, 2]])), (size, size))
    count, label = connected_components(graph, False)
    return count, label[weld]


def frames(at, count, label):
    """Middle, half lengths and axes (longest first) of each piece."""
    many = np.maximum(np.bincount(label, minlength=count), 1)
    middle = np.stack([np.bincount(label, at[:, k], count) for k in range(3)], 1) / many[:, None]
    off = at - middle[label]
    spread = np.stack([np.stack([np.bincount(label, off[:, i] * off[:, j], count) for j in range(3)], 1) for i in range(3)], 1) / many[:, None, None]
    _, axes = np.linalg.eigh(spread)
    axes = axes[:, :, ::-1]
    along = np.einsum('ij,ijk->ik', off, axes[label])
    half = np.zeros((count, 3))
    for k in range(3):
        np.maximum.at(half[:, k], label, np.abs(along[:, k]))
    return middle, half, axes


unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


class Crown:
    """How thickly leaves lie in the crown: which way is out of a bough, and how much sky reaches a spot."""
    SIZE = 72

    def __init__(self, at, area):
        self.low, high = at.min(0) - .04, at.max(0) + .04
        self.step = (high - self.low).max() / self.SIZE
        grid = np.zeros((self.SIZE,) * 3)
        np.add.at(grid, tuple(self.cell(at).T), area / self.step ** 2)
        self.raw = grid
        soft = ndimage.gaussian_filter(grid, 1.6)
        self.slope = [-ndimage.sobel(soft, axis=k) for k in range(3)]

    def cell(self, at):
        return np.clip(((at - self.low) / self.step).astype(int), 0, self.SIZE - 1)

    def outward(self, at):
        where = tuple(self.cell(at).T)
        return unit(np.stack([slope[where] for slope in self.slope], 1))

    def open(self, at):
        light, total = np.zeros(len(at)), 0
        for i in range(26):
            h = 1 - (i + .5) / 26 * 1.35
            w, a = np.sqrt(1 - h * h), i * 2.39996
            way, weight = np.array([np.cos(a) * w, np.sin(a) * w, h]), .35 + max(0, h)
            through = np.zeros(len(at))
            for d in np.arange(1.2, self.SIZE * .8, 1.0):
                spot = (at + way * d * self.step - self.low) / self.step
                inside = np.all((spot >= 0) & (spot < self.SIZE), 1)
                if not inside.any():
                    break
                c = np.clip(spot.astype(int), 0, self.SIZE - 1)
                through += np.where(inside, self.raw[c[:, 0], c[:, 1], c[:, 2]], 0)
            light += weight * np.exp(-through * .30)
            total += weight
        return light / total


def welded(at, tri, grain):
    """Points that lie together become one, or no seam of the picture could ever be thinned out."""
    _, used, weld = np.unique(np.round(at * grain).astype('i8'), axis=0, return_index=True, return_inverse=True)
    tri = weld.ravel()[tri]
    tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    left, tri = np.unique(tri, return_inverse=True)
    return at[used][left], np.unique(tri.reshape(-1, 3), axis=0).astype('i4')


def stands(at, tri, clear):
    """Whether there is a trunk at every height below the crown."""
    low, high = at[tri][:, :, 2].min(1), at[tri][:, :, 2].max(1)
    return all(((low <= z) & (high >= z)).sum() > 4 for z in np.arange(.02, clear, .04))


def slimmed(at, tri, share):
    """Wood with thinner limbs: every point moves inwards by a share of the limb's radius there. Also how the bark faces, smoothed."""
    flat, normal = np.cross(at[tri[:, 1]] - at[tri[:, 0]], at[tri[:, 2]] - at[tri[:, 0]]), np.zeros_like(at)
    for k in range(3):
        np.add.at(normal, tri[:, k], flat)
    normal, tree = unit(normal), cKDTree(at)
    # The largest ball that touches the bark here from within and fits into the limb.
    radius = np.zeros(len(at))
    for r in np.geomspace(.001, .06, 22):
        free = tree.query(at - normal * r)[0] > r * .82
        radius[free & (radius >= r / 1.6 - 1e-9) | free & (r < .0012)] = r
    near = tree.query(at, 24)[1]
    return at - unit(normal[near].sum(1)) * (np.median(radius[near], 1) * share)[:, None]


def grow(kind, want):
    mesh = SCANNED[want['scan']]
    trunk, leaves, twigs = mesh['trunk'], mesh['leaves'], mesh['branches']
    top, foot = max(leaves['at'][:, 2].max(), twigs['at'][:, 2].max()), trunk['at'][:, 2].min()
    low = trunk['at'][trunk['at'][:, 2] < foot + (top - foot) * .03]
    middle = np.array([*low[:, :2].mean(0), foot])
    tall, c, s = top - foot, np.cos(want['turn']), np.sin(want['turn'])
    wide = np.ptp(np.percentile(leaves['at'][:, :2], [1, 99], axis=0), axis=0).mean() / tall
    scale = np.array([want['spread'] / wide] * 2 + [1]) / tall
    turn = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    fit = lambda at: ((at - middle) @ turn.T) * scale - [0, 0, .012]
    leaf, bough = fit(leaves['at']), fit(twigs['at'])

    count, label = leaves['pieces']
    heart, half, axes = frames(leaf, count, label)
    if 'gather' in want:
        _, label = np.unique(np.floor(heart / want['gather']).astype('i8'), axis=0, return_inverse=True)
        needles = np.bincount(label.ravel())
        heart, half, axes = frames(heart, len(needles), label.ravel())
        half = np.clip(half, want['gather'] * .30, want['gather'] * .7)
        # A few needles by themselves are no bough.
        half *= np.clip(needles / np.percentile(needles, 60), .3, 1)[:, None] ** .5
    area = 4 * half[:, 0] * half[:, 1]
    # Cities cut the low boughs off, so that people and cars pass under the crown.
    keep = np.flatnonzero((area > np.percentile(area, 8)) & (heart[:, 2] > want['clear'] + .06 * np.hypot(heart[:, 0], heart[:, 1])))
    # The stalk of a frond is the end nearer to a twig, which is nearer to the trunk.
    stem = np.array([0, 0, 1]) * np.clip(heart[:, 2:] - .25, .1, .6)
    axis = axes[:, :, 0] * np.sign(np.einsum('ij,ij->i', axes[:, :, 0], heart - stem))[:, None]
    crown = Crown(heart, area)
    rng = np.random.default_rng(5)
    many, which = twigs['pieces']
    corner = bough[twigs['tri']]
    bark = np.bincount(which[twigs['tri'][:, 0]], np.linalg.norm(np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]), axis=1), many)
    twig, reach, ways = frames(bough, many, which)
    limb = np.zeros(many, bool)
    limb[np.argsort(-bark)[:LIMBS]] = True
    limb &= twig[:, 2] > want['clear']
    wood = np.concatenate([fit(trunk['at']), bough]).astype('f4')
    grain = np.concatenate([trunk['tri'], twigs['tri'][limb[which[twigs['tri'][:, 0]]]] + len(trunk['at'])])
    made = {}
    for detail, (fronds, twig_count, faces) in DETAIL.items():
        points, indices = [], []
        size = 0

        def add(at, normal, ao, u, v, bark, sway, edges, tri):
            nonlocal size
            n = len(at)
            points.append(np.column_stack([at, normal, ao, u, v, np.full(n, bark), sway, edges]))
            indices.append(tri + size)
            size += n

        # Trunk and limbs. Their picture is laid by the way the bark faces, mirrored, so that no seam shows.
        bark_ = welded(wood, grain, want['weld'][detail])
        bark_ = slimmed(*bark_, want.get('slim', 0)).astype('f4'), bark_[1]
        # In a hurry it can swallow a slender trunk whole, so then it is asked to take more care.
        for hurry in (9, 7, 5, 3, 1):
            body, faces_ = fast_simplification.simplify(*bark_, target_count=min(faces, len(bark_[1]) - 1), agg=hurry)
            if stands(body, faces_, want['clear']):
                break
        body, inverse = np.unique(np.round(body, 5), axis=0, return_inverse=True)
        faces_ = inverse.ravel()[faces_]
        faces_ = faces_[(faces_[:, 0] != faces_[:, 1]) & (faces_[:, 1] != faces_[:, 2]) & (faces_[:, 0] != faces_[:, 2])]
        # A thinned twig can fold flat, with two faces back to back whose slopes cancel out.
        _, first, twins = np.unique(np.sort(faces_, 1), axis=0, return_index=True, return_counts=True)
        faces_ = faces_[first[twins == 1]]
        longest = np.max([np.linalg.norm(body[faces_[:, k]] - body[faces_[:, k - 1]], axis=1) for k in range(3)], 0)
        flat = np.cross(body[faces_[:, 1]] - body[faces_[:, 0]], body[faces_[:, 2]] - body[faces_[:, 0]])
        # A sheet much longer than it is thick, where several twigs were pulled into one. A slender trunk has such faces too.
        low = body[faces_].mean(1)[:, 2] < want['clear']
        faces_ = faces_[low | (longest < .10) | (np.linalg.norm(flat, axis=1) > .06 * longest ** 2)]
        assert stands(body, faces_, want['clear']), (kind, detail, 'has lost its trunk')
        left, faces_ = np.unique(faces_, return_inverse=True)
        body, faces_ = body[left], faces_.reshape(-1, 3)
        flat = np.cross(body[faces_[:, 1]] - body[faces_[:, 0]], body[faces_[:, 2]] - body[faces_[:, 0]])
        normal = np.zeros_like(body)
        for k in range(3):
            np.add.at(normal, faces_[:, k], flat)
        weak = np.linalg.norm(normal, axis=1) < 1e-9
        normal[weak] = body[weak] * [1, 1, 0] + [0, 0, .01]
        normal = unit(normal)
        skin = lambda n: (want['bark'] + .02 + .96 * np.abs(np.arctan2(n[:, 1], n[:, 0])) / np.pi) / 8
        climb = lambda at: np.clip((at[:, 2] + .5 * np.hypot(at[:, 0], at[:, 1])) / .17 + .3, 0, 15.9)
        # Bark turns with the limb and not with each of its knots.
        facing = unit(normal[cKDTree(body).query(body, 14)[1]].sum(1) + normal * .5)
        add(body, normal, np.maximum(.2, crown.open(body + normal * .01)), skin(facing), climb(body), 1, body[:, 2] * .3, np.zeros((len(body), 6)), faces_)

        if twig_count:
            true = np.flatnonzero(~limb & (reach[:, 0] < .14) & (reach[:, 1] < reach[:, 0] * .30) & (twig[:, 2] > want['clear']))
            for i in true[np.argsort(-reach[true, 0])][:twig_count]:
                way, thick = ways[i, :, 0], np.clip(reach[i, 2] * .55, .0007, .0065)
                side = ways[i, :, 1]
                other = np.cross(way, side)
                ends = [twig[i] - way * reach[i, 0], twig[i] + way * reach[i, 0]]
                if np.hypot(*ends[0][:2]) > np.hypot(*ends[1][:2]):
                    ends.reverse()
                out = np.stack([side * np.cos(a) + other * np.sin(a) for a in np.arange(3) * 2.0944])
                at = np.concatenate([ends[0] + out * thick, ends[1] + out * thick * .35])
                face = np.concatenate([out, out])
                tri = np.array([[k, (k + 1) % 3, 3 + k] for k in range(3)] + [[3 + k, (k + 1) % 3, 3 + (k + 1) % 3] for k in range(3)])
                add(at, face, np.full(6, max(.2, crown.open(twig[i:i + 1])[0])), skin(face), climb(at), 1, at[:, 2] * .3, np.zeros((6, 6)), tri)

        chosen = keep if len(keep) <= fronds else rng.permutation(keep)[:fronds]
        # Fewer fronds have to cover what all of them did.
        grown = np.sqrt(area[keep].sum() / area[chosen].sum() * .5) * want['leaf']
        at, way, across = heart[chosen], axis[chosen], axes[chosen, :, 1]
        long_ = np.sqrt(half[chosen, 0] * half[chosen, 1]) * grown * rng.uniform(.8, 1.2, len(chosen))
        face = np.cross(way, across)
        face *= np.where(face[:, 2] < 0, -1, 1)[:, None]
        lean = unit(crown.outward(at) * .85 + unit(at - [0, 0, .55]) * .35 + face * .45 + [0, 0, .18])
        sky = crown.open(at + lean * crown.step)
        sky = np.clip((sky - np.percentile(sky, 4)) / (np.percentile(sky, 97) - np.percentile(sky, 4)), 0, 1) * .92 + .08
        flip, corners = np.where(rng.random(len(chosen)) > .5, -1, 1), []
        column, row, inset = want['cell'] % 4, want['cell'] // 4, .004
        for x, y in [(-1, -1), (1, -1), (1, 1), (-1, 1)]:
            up, side = way * (y * long_)[:, None], across * (x * long_)[:, None]
            round_ = unit(lean + unit(up + side) * .25)
            u, v = (flip * x) * .5 + .5, np.full(len(chosen), .5 - y * .5)
            corners.append(np.column_stack([at + up + side, round_, sky, (column + inset + u * (1 - 2 * inset)) / 4, (row + inset + v * (1 - 2 * inset)) / 4,
                np.zeros(len(chosen)), .35 + at[:, 2] * .65 + (.12 if y > 0 else 0), up, side]))
        cards = np.stack(corners, 1).reshape(-1, 17)
        first = np.arange(len(chosen))[:, None] * 4 + size
        points.append(cards)
        indices.append(np.concatenate([first + [0, 1, 2], first + [0, 2, 3]], 1).reshape(-1, 3))
        points, indices = np.concatenate(points).astype('<f4'), np.concatenate(indices).astype('<u4')
        assert len(points) < 65536, (kind, detail, len(points))
        (WORK / f'tree_{kind}_{detail}.points').write_bytes(points.tobytes())
        (WORK / f'tree_{kind}_{detail}.indices').write_bytes(indices.tobytes())
        made[detail] = (len(points), len(indices), round(float(long_.mean() * 2), 3))
    print(kind, made, flush=True)


WORK.mkdir(parents=True, exist_ok=True)
SCANNED = {}
if len(sys.argv) > 3:
    TREES = {kind: TREES[kind] for kind in sys.argv[3].split(',')}
for scan in {want['scan'] for want in TREES.values()}:
    SCANNED[scan] = load(scan)
    for part in ('leaves', 'branches'):
        SCANNED[scan][part]['pieces'] = pieces(SCANNED[scan][part])
for kind, want in TREES.items():
    grow(kind, want)
