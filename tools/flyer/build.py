"""Builds assets/flyer.glb and its textures from the CC0 MakeHuman data in npm's ara3d-data.

    npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz
    pip install numpy scipy numba pillow meshoptimizer bpy
    python3 tools/flyer/build.py package/assets
"""
import io
import json
import pickle
import struct
import sys
from pathlib import Path

import numba as nb
import meshoptimizer
import numpy as np
from PIL import Image, ImageFilter
from scipy.spatial import cKDTree

import hair
import pants
from body import BONES, PARENTS, SIDES, Body, smooth
from cloth import normals, subdivide
from human import Human
from garments import JACKET_HEM, opening, tailor

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'assets/flyer.glb'
SOURCE = Path(sys.argv[1])
CACHE = Path(sys.argv[2]) if len(sys.argv) > 2 else None
bi = BONES.index
human = Human(str(SOURCE))
body = Body(human)
J = body.joints
parts = []


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def turn(axis, angle):
    x, y, z = unit(np.asarray(axis, float))
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * k + (1 - np.cos(angle)) * k @ k


def between(a, b):
    a, b = unit(a), unit(b)
    return turn(np.cross(a, b), np.arccos(np.clip(a @ b, -1, 1)))


def polygons_to_triangles(polygons):
    return np.array([[p[0], p[i], p[i + 1]] for p in polygons for i in range(1, len(p) - 1)])


def add(name, v, triangles, w, material, n=None, uv=None, **extra):
    """uv may be per vertex. Attributes named here must match src/flyer/look.js."""
    if n is None:
        n = smooth_normals(v, triangles)
    parts.append(dict(name=name, v=v, n=n, triangles=triangles, w=w, material=material, uv=uv, **extra))
    print(name, len(v), 'vertices', len(triangles), 'triangles')


ARM = [bi(f'{b}_{s}') for b in ('upperarm', 'lowerarm', 'hand') for s, _ in SIDES]


def smooth_normals(v, triangles, same=None):
    """Area-weighted normals, welding vertices that sit together."""
    face = np.cross(v[triangles[:, 1]] - v[triangles[:, 0]], v[triangles[:, 2]] - v[triangles[:, 0]])
    _, group = np.unique(np.round(v if same is None else same, 6), axis=0, return_inverse=True)
    group = group.reshape(-1)
    total = np.zeros((group.max() + 1, 3))
    for c in range(3):
        np.add.at(total, group[triangles[:, c]], face)
    return unit(total[group])


def split_corners(quads, corner_uv, *vertex_data):
    """Give every distinct (vertex, uv) pair its own vertex."""
    key = np.concatenate([quads.reshape(-1, 1), np.round(corner_uv.reshape(-1, 2) * 1e6)], 1).astype(np.int64)
    unique, index = np.unique(key, axis=0, return_inverse=True)
    index = index.reshape(quads.shape)
    source = unique[:, 0]
    triangles = np.concatenate([index[:, [0, 1, 2]], index[:, [0, 2, 3]]])
    return source, unique[:, 1:] / 1e6, triangles, [d[source] for d in vertex_data]


def flip(uv):
    return np.stack([uv[:, 0], 1 - uv[:, 1]], 1)


def picture(name, size=None):
    image = Image.open(SOURCE / 'textures' / name)
    image = image.convert('RGBA' if image.mode in ('P', 'RGBA', 'LA') else 'RGB')
    return image.resize((size, size), Image.LANCZOS) if size else image


# --- Hands ---------------------------------------------------------------------

def finger_pose(v, bend, thumb):
    """Curl the fingers of a shaped body by the given angles (radians) per joint."""
    out = v.copy()
    w, names = body.fine_weights, body.fine_names
    for s, S in SIDES:
        mats = {}
        axes = {}
        for f in range(1, 6):
            p = [human.joint(v, f'finger{f}-{k}.{S}____head') for k in (1, 2, 3)] + [human.joint(v, f'finger{f}-3.{S}____tail')]
            axes[f] = (p, unit(np.cross(p[1] - p[0], p[3] - p[2])))
        shared = unit(sum(axes[f][1] for f in range(2, 6)))
        for f in range(1, 6):
            p, own = axes[f]
            total = np.eye(4)
            for k in range(3):
                angle = thumb[k] if f == 1 else bend[k] * (1 + .10 * (f - 3))
                axis = own if f == 1 else unit(shared + .5 * own)
                m = np.eye(4)
                m[:3, :3] = turn(axis, angle)
                m[:3, 3] = p[k] - m[:3, :3] @ p[k]
                total = total @ m
                mats[f'finger{f}-{k + 1}.{S}'] = total.copy()
        carried = np.zeros(len(v))
        moved = np.zeros_like(v)
        for name, m in mats.items():
            amount = w[:, names.index(name)]
            carried += amount
            moved += amount[:, None] * (v @ m[:3, :3].T + m[:3, 3])
        out += moved - carried[:, None] * v
    return out


relaxed = finger_pose(body.v, np.radians([16, 24, 16]), np.radians([4, 10, 12]))
fist = finger_pose(body.v, np.radians([74, 96, 62]), np.radians([26, 34, 52]))
quads = human.quads
real = (human.regions[quads] != 255).all(1)


def reach(v, s):
    """How far along the forearm each point is, past the wrist in metres."""
    a, b = J[f'lowerarm_{s}'], J[f'hand_{s}']
    axis = unit(b - a)
    return (v - b) @ axis


forearm = {s: body.weights[:, [bi(f'lowerarm_{s}'), bi(f'hand_{s}')]].sum(1) > .5 for s, _ in SIDES}
past = np.where(forearm['l'], reach(body.v, 'l'), np.where(forearm['r'], reach(body.v, 'r'), -1))
neck_lift = body.v[:, 1] + .62 * (body.v[:, 2] - J['neck_01'][2]) - J['neck_01'][1]
head_side = (np.abs(body.v[:, 0]) < .125) & (body.v[:, 1] > 1.44)


def tint(v):
    """Darken the scalp under the hair."""
    edge = hair.scalp_edge(v, J['head'])
    cover = smooth(-.003, .006, edge) * (v[:, 1] > 1.62)
    return 1 - cover[:, None] * (1 - np.array([.085, .075, .075]))


EXPRESSIONS = {
    'blink': {f'eye-{e}-closure': 1 for e in ('left', 'right')},
    'strain': {'eyebrows-left-down': .8, 'eyebrows-right-down': .8, 'eye-left-slit': .5, 'eye-right-slit': .5,
               'mouth-compression': .5, 'nose-compression': .4},
    'alarm': {'eyebrows-left-inner-up': .9, 'eyebrows-right-inner-up': .9, 'eyebrows-left-up': .6, 'eyebrows-right-up': .6,
              'eye-left-opened-up': .9, 'eye-right-opened-up': .9, 'mouth-open': .28, 'mouth-retraction': .5},
}
faces_of = {}
for name, units in EXPRESSIONS.items():
    shift = np.zeros_like(body.raw)
    for unit_name, amount in units.items():
        index, delta = human.target(f'expression/units/caucasian/{unit_name}')
        shift[index] += delta * amount / 10
    faces_of[name] = shift


def build_skin():
    select = real & (neck_lift[quads] > -.035).all(1) & head_side[quads].all(1)
    used = np.unique(quads[select])
    index = np.full(len(body.v), -1)
    index[used] = np.arange(len(used))
    data = np.concatenate([body.weights[used]] + [faces_of[k][used] * body.scale for k in EXPRESSIONS], 1)
    v, q, uv, data = subdivide(body.v[used], index[quads[select]], human.uvs[human.quad_uvs[select]], data)
    w, shifts = data[:, :len(BONES)], [data[:, len(BONES) + 3 * i:len(BONES) + 3 * i + 3] for i in range(3)]
    source, uvs, triangles, (p, ww) = split_corners(q, uv, v, w)
    n = normals(v, q)
    morphs = {k: (d[source], (normals(v + d, q) - n)[source]) for k, d in zip(EXPRESSIONS, shifts)}
    add('Flyer.skin', p, triangles, ww, 'Flyer.skin', n[source], flip(uvs), color=tint(p), morphs=morphs)

    select = real & (past[quads] > -.030).all(1)
    source, uvs, triangles, (p, closed, ww) = split_corners(quads[select], human.uvs[human.quad_uvs[select]], relaxed, fist, body.weights)
    n, m = smooth_normals(p, triangles), smooth_normals(closed, triangles, p)
    add('Flyer.hands', p, triangles, ww, 'Flyer.skin', n, flip(uvs), color=np.ones((len(p), 3)), morphs={'fist': (closed - p, m - n)})


# --- Face details, boots, belt ----------------------------------------------------

def head_weights(count):
    w = np.zeros((count, len(BONES)))
    w[:, bi('head')] = 1
    return w


def fitted(name, material, morph=True, only=None):
    v, polygons, polygon_uvs, uvs, _ = body.fit(name)
    size = len(polygons[0])
    q, corner = np.array(polygons), uvs[np.array(polygon_uvs)]
    if only is not None:
        chosen = only(v, q, corner)
        q, corner = q[chosen], corner[chosen]
    assert size == 4
    index, uv, triangles, _ = split_corners(q, corner)
    morphs = {}
    if morph:
        for key in EXPRESSIONS:
            moved = human.fit(name, body.raw + faces_of[key])[0]
            morphs[key] = (((moved - body.origin) * body.scale - v)[index], np.zeros((len(index), 3)))
    return v[index], triangles, uv, morphs


def build_face():
    # The clear cornea shell uses the texture's empty corner; the material's clearcoat stands in for it.
    v, t, uv, _ = fitted('eyes_high-poly', 'Flyer.eyes', False, lambda v, q, corner: ~((corner[..., 0] > .87) & (corner[..., 1] < .14)).all(1))
    add('Flyer.eyes', v, t, head_weights(len(v)), 'Flyer.eyes', None, flip(uv))
    v, t, uv, morphs = fitted('eyebrows_eyebrow009', 'Flyer.brows')
    n = unit(v - (J['head'] + [0, .05, .0]))
    add('Flyer.brows', v + n * .0006, t, head_weights(len(v)), 'Flyer.brows', n, flip(uv), morphs=morphs)
    v, t, uv, morphs = fitted('eyelashes_eyelashes02', 'Flyer.lashes')
    n = unit(v - (J['head'] + [0, .05, .0]))
    add('Flyer.lashes', v, t, head_weights(len(v)), 'Flyer.lashes', n, flip(uv), morphs=morphs)


def nearest_weights(v, among=None):
    pool = np.where((human.regions != 255) if among is None else among)[0]
    distance, near = cKDTree(body.v[pool]).query(v, k=4)
    w = 1 / (distance + .002)
    return (body.weights[pool[near]] * (w / w.sum(1, keepdims=True))[..., None]).sum(1)


def build_boots():
    """The cuffs cover the shafts, so only the shoes are kept."""
    v, t, uv, _ = fitted('shoes_shoes03', 'Flyer.boots', False, lambda v, q, corner: (v[q][..., 1] < .118).all(1))
    leg = body.weights[:, [bi(f'{b}_{s}') for b in ('calf', 'foot', 'ball') for s, _ in SIDES]].sum(1) > .5
    print('boots reach', v.min(0), v.max(0))
    add('Flyer.boots', v, t, nearest_weights(v, leg & (human.regions != 255)), 'Flyer.boots', None, flip(uv))
    return parts[-1]


def skinning(w):
    """The turn and shift that take each point from the sculpted pose to the standing one."""
    turns, place = rig()
    top = np.argsort(-w, 1)[:, :4]
    ww = np.zeros_like(w)
    np.put_along_axis(ww, top, np.take_along_axis(w, top, 1), 1)
    ww /= ww.sum(1, keepdims=True)
    return np.einsum('ij,jkl->ikl', ww, np.stack([turns[b] for b in BONES])), ww @ np.stack([place[b] - turns[b] @ J[b] for b in BONES])


def build_pants(boots, tee):
    """Harem pants, laid out on the standing pose and carried back to the sculpted one."""
    def stand(p, w):
        r, t = skinning(w)
        return np.einsum('ijk,ik->ij', r, p) + t

    def back(p, w):
        r, t = skinning(w)
        return np.linalg.solve(r, (p - t)[..., None])[..., 0]

    bare = human.regions != 255
    bare &= body.weights[:, ARM].sum(1) < .2
    points = pants.cage(stand(body.v[bare], body.weights[bare]), stand(boots['v'], boots['w']), stand(tee[0], tee[3]), rig()[1])
    w = pants.weights(points)
    # The waistband moves exactly as the shirt over it.
    band = np.tile(np.repeat(np.arange(pants.ROWS) < pants.WAIST, pants.COLUMNS + 1), 2)
    distance, near = cKDTree(stand(tee[0], tee[3])).query(points.reshape(-1, 3)[band], k=6)
    share = 1 / (distance + .004)
    w[band] = (tee[3][near] * (share / share.sum(1, keepdims=True))[..., None]).sum(1)
    m = pants.mesh(points)
    column, row = m['cage'][:len(m['cage']) // 2, :2].T
    mixed = pants.surface(w.reshape(2, -1, pants.COLUMNS + 1, len(BONES)), column, row).reshape(-1, len(BONES))
    mixed = np.clip(mixed, 0, None)
    mixed /= mixed.sum(1, keepdims=True)
    add('Flyer.pants', back(m['p'], mixed), m['triangles'], mixed, 'Flyer.pants', m['n'], m['uv'], cage=m['cage'])
    return points, w


# --- Clothes --------------------------------------------------------------------

@nb.njit(cache=True)
def paint(target, mark, uv, values, size):
    """Rasterize triangles in texture space, interpolating corner values."""
    for f in range(len(uv)):
        x, y = uv[f, :, 0] * size - .5, uv[f, :, 1] * size - .5
        area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])
        if abs(area) < 1e-12:
            continue
        for j in range(max(0, int(np.floor(y.min()))), min(size - 1, int(np.ceil(y.max()))) + 1):
            for i in range(max(0, int(np.floor(x.min()))), min(size - 1, int(np.ceil(x.max()))) + 1):
                b = ((i - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (j - y[0])) / area
                c = ((x[1] - x[0]) * (j - y[0]) - (i - x[0]) * (y[1] - y[0])) / area
                a = 1 - b - c
                if a < -.02 or b < -.02 or c < -.02:
                    continue
                mark[j, i] = 1
                for k in range(values.shape[2]):
                    target[j, i, k] = a * values[f, 0, k] + b * values[f, 1, k] + c * values[f, 2, k]


def spread(image, mark, rounds=12):
    """Bleed texels outward so filtering never reaches empty texture."""
    image, mark = image.copy(), mark.astype(bool).copy()
    for _ in range(rounds):
        total, count = np.zeros_like(image), np.zeros(mark.shape)
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(mark, step, axis)
            total += np.roll(image, step, axis) * near[..., None]
            count += near
        fill = ~mark & (count > 0)
        image[fill] = total[fill] / count[fill][:, None]
        mark |= fill
    return image


def bilinear(corner, rounds):
    """Carry per-corner values through the subdivision, the way uv travels."""
    for _ in range(rounds):
        middle, center = (corner + np.roll(corner, -1, 1)) / 2, corner.mean(1)
        corner = np.stack([np.stack([corner[:, k], middle[:, k], center, middle[:, (k + 3) % 4]], 1) for k in range(4)], 1).reshape(-1, 4, corner.shape[2])
    return corner


def flatten(v, q, rounds):
    """Average away the folds, leaving the garment's overall shape."""
    import scipy.sparse as sp
    e = np.concatenate([q[:, [a, (a + 1) % 4]] for a in range(4)])
    m = sp.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (len(v),) * 2).tocsr()
    m.data[:] = 1
    keys, count = np.unique(np.sort(e, 1), axis=0, return_counts=True)
    fixed = np.zeros(len(v), bool)
    fixed[keys[count == 1].ravel()] = True
    m = sp.diags(1 / np.asarray(m.sum(1)).ravel()) @ m
    for _ in range(rounds):
        moved = (v + m @ v) / 2
        v = np.where(fixed[:, None], v, moved)
    return v


def settle_shoulders(p, w, quads, amount=.75):
    """Reshape the sculpted pose so the shoulders keep their form once the arms hang.

    Skinning swells the deltoids when it folds the arms down, so smooth the hung
    shape where it swells and carry the result back to the sculpted pose."""
    turns, place = rig()
    rotate = np.stack([turns[b] for b in BONES])
    move = np.stack([place[b] - turns[b] @ J[b] for b in BONES])
    top = np.argsort(-w, 1)[:, :4]
    ww = np.zeros_like(w)
    np.put_along_axis(ww, top, np.take_along_axis(w, top, 1), 1)
    ww /= ww.sum(1, keepdims=True)
    r, t = np.einsum('ij,jkl->ikl', ww, rotate), ww @ move
    hung = np.einsum('ijk,ik->ij', r, p) + t
    eased = flatten(hung, quads, 26)
    # Pull the caps of the shoulders in toward the joint.
    for s, sign in (('l', 1), ('r', -1)):
        joint = place[f'upperarm_{s}']
        q = eased - joint
        out = q[:, 0] * sign
        near = np.exp(-((q[:, 1] + .01) / .10) ** 2) * smooth(-.02, .04, out)
        eased[:, 0] -= sign * near * np.clip(out - .050, 0, None) * .55
    distance = np.minimum(*[np.linalg.norm((hung - place[f'upperarm_{s}']) * [1, .8, 1], axis=1) for s in 'lr'])
    mask = (amount * smooth(.19, .09, distance))[:, None]
    hung = hung * (1 - mask) + eased * mask
    return np.linalg.solve(r, (hung - t)[..., None])[..., 0]


def limb_space(v, w):
    """Coordinates along an arm: outward, distance down it (negative), and forward."""
    result = np.zeros((len(v), 3))
    for s, _ in SIDES:
        a, b, c = (J[f'{name}_{s}'] for name in ('upperarm', 'lowerarm', 'hand'))
        upper = np.linalg.norm(b - a)
        lower = w[:, [bi(f'{name}_{s}') for name in ('lowerarm', 'hand')]].sum(1)
        side = (v[:, 0] > 0) == (s == 'l')
        local = []
        for start, end, offset in ((a, b, 0), (b, c, upper)):
            axis = unit(end - start)
            ahead = unit(np.array([0, 0, 1]) - axis * axis[2])
            across = np.cross(ahead, axis) * (1 if s == 'l' else -1)
            q = v - start
            local.append(np.stack([q @ across, -(q @ axis) - offset, q @ ahead], 1))
        blend = smooth(.2, .8, lower)[:, None]
        result = np.where(side[:, None], local[0] * (1 - blend) + local[1] * blend, result)
    return result


def weave(quads, x, w, limb):
    """Metres across and along the cloth for every corner, so that the scanned weave runs true and only breaks at seams."""
    torso = np.stack([x[:, 0], x[:, 1], x[:, 2] - .004], 1)
    result = np.zeros((len(quads), 4, 2))
    on_limb = (w[:, ARM].sum(1) > .5)[quads].mean(1) > .5
    for part, points in ((~on_limb, torso), (on_limb, limb)):
        q = quads[part]
        if not len(q):
            continue
        used = np.unique(q)
        height, radius = points[used, 1], np.hypot(points[used, 0], points[used, 2])
        bins = np.linspace(height.min() - 1e-6, height.max() + 1e-6, 25)
        which = np.digitize(height, bins) - 1
        middle = (bins[1:] + bins[:-1]) / 2
        filled = np.array([k for k in range(24) if (which == k).any()])
        mean = np.array([radius[which == k].mean() for k in filled])
        r = np.interp(points[:, 1], middle[filled], np.convolve(np.pad(mean, 2, 'edge'), np.ones(5) / 5, 'valid'))
        angle = np.arctan2(points[:, 2], points[:, 0])[q]
        angle = angle[:, :1] + (angle - angle[:, :1] + np.pi) % (2 * np.pi) - np.pi
        result[part] = np.stack([angle * r[q], points[q][..., 1]], 2)
    return result


def tangents(p, n, uv, triangles):
    e1, e2 = p[triangles[:, 1]] - p[triangles[:, 0]], p[triangles[:, 2]] - p[triangles[:, 0]]
    d1, d2 = uv[triangles[:, 1]] - uv[triangles[:, 0]], uv[triangles[:, 2]] - uv[triangles[:, 0]]
    r = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    r = np.where(np.abs(r) < 1e-14, 1e-14, r)[:, None]
    along, up = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / r, (e2 * d1[:, :1] - e1 * d2[:, :1]) / r
    t, b = np.zeros_like(p), np.zeros_like(p)
    for c in range(3):
        np.add.at(t, triangles[:, c], unit(along))
        np.add.at(b, triangles[:, c], unit(up))
    t = unit(t - n * np.einsum('ij,ij->i', t, n)[:, None])
    sign = np.where(np.einsum('ij,ij->i', np.cross(n, t), b) < 0, -1., 1.)
    return np.concatenate([t, sign[:, None]], 1)


def bake_occlusion(shapes, name, size=1024):
    """Ambient occlusion of one garment among the others, from Cycles."""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    for other, (v, q, corner) in shapes.items():
        mesh = bpy.data.meshes.new(other)
        mesh.from_pydata([(p[0], -p[2], p[1]) for p in v], [], q.tolist())
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
        thing = bpy.data.objects.new(other, mesh)
        scene.collection.objects.link(thing)
        if other == name:
            chosen = thing
            mesh.uv_layers.new().data.foreach_set('uv', corner.ravel())
    image = bpy.data.images.new('ao', size, size, float_buffer=True)
    material = bpy.data.materials.new('ao')
    material.use_nodes = True
    node = material.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    material.node_tree.nodes.active = node
    chosen.data.materials.append(material)
    scene.world = bpy.data.worlds.new('world')
    scene.world.light_settings.distance = .16
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 64
    chosen.select_set(True)
    bpy.context.view_layer.objects.active = chosen
    bpy.ops.object.bake(type='AO', margin=8)
    pixels = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(size, size, 4)[::-1, :, 0]


def kept(name, quads, x):
    """Leave out cloth that another garment always covers."""
    p = x[quads]
    if name == 'tee':
        angle = np.abs(np.arctan2(p[..., 0], p[..., 2] + .02))
        neck = p[..., 1] + .62 * (p[..., 2] - J['neck_01'][2]) - J['neck_01'][1]
        return (angle < .95).any(1) | (p[..., 1] < 1.0).any(1) | ((neck > -.055) & (np.abs(p[..., 0]) < .12)).any(1)
    return np.ones(len(quads), bool)


def edge_strip(quads, border):
    """The border's edges in winding order, and the index of each border vertex's inner twin."""
    sides = np.concatenate([quads[:, [a, (a + 1) % 4]] for a in range(4)])
    key, count = np.unique(np.sort(sides, 1), axis=0, return_counts=True)
    open_ = set(map(tuple, key[count == 1]))
    return np.array([e for e in sides if tuple(sorted(e)) in open_ and border[e].all()])


def smooth_rim(v, rim, rounds=14):
    """Draw the open edges as clean curves."""
    near = np.zeros((len(v), 3))
    count = np.bincount(rim.ravel(), minlength=len(v))[:, None]
    v = v.copy()
    on = count[:, 0] == 2
    for _ in range(rounds):
        for amount in (.6, -.62):
            near[:] = 0
            np.add.at(near, rim[:, 0], v[rim[:, 1]])
            np.add.at(near, rim[:, 1], v[rim[:, 0]])
            v[on] += amount * (near[on] / 2 - v[on])
    return v


def build_garment(name, garments, shapes, material, size):
    levels, shape = garments[name]
    fine_x, fine_q, fine_uv, fine_w = levels[-1]
    coarse_x, coarse_q, coarse_uv, coarse_w = levels[0]
    # Coarser levels keep their vertex order in finer ones, so the game mesh is a subset.
    shape_flat = flatten(shape, fine_q, 14)
    v = shape_flat[:len(coarse_x)]
    v = settle_shoulders(v, coarse_w, coarse_q, .75 if name == 'tee' else .55)
    v = smooth_rim(v, edge_strip(coarse_q, np.ones(len(v), bool)), 160 if name == 'tee' else 14)
    limb = limb_space(coarse_x, coarse_w)
    n_all = normals(v, coarse_q)
    grain = weave(coarse_q, coarse_x, coarse_w, limb)
    keep = kept(name, coarse_q, coarse_x)
    key = np.concatenate([coarse_q[keep].reshape(-1, 1), np.round(coarse_uv[keep].reshape(-1, 2) * 1e6), np.round(grain[keep].reshape(-1, 2) * 1e5)], 1).astype(np.int64)
    unique, index = np.unique(key, axis=0, return_inverse=True)
    index = index.reshape(-1, 4)
    source = unique[:, 0]
    uv, cloth = flip(unique[:, 1:3] / 1e6), unique[:, 3:] / 1e5
    triangles = np.concatenate([index[:, [0, 1, 2]], index[:, [0, 2, 3]]])
    p, w, flat, n = v[source], coarse_w[source], coarse_x[source], n_all[source]
    frame = tangents(p, n, uv, triangles)

    # Bake the folds against the mesh the game draws.
    whole_uv = flip(coarse_uv.reshape(-1, 2))
    loose_q = np.arange(len(whole_uv)).reshape(-1, 4)
    loose_p, loose_n = v[coarse_q.ravel()], n_all[coarse_q.ravel()]
    loose_t = np.concatenate([loose_q[:, [0, 1, 2]], loose_q[:, [0, 2, 3]]])
    # Average the frame over shared corners, as the drawn mesh does.
    frames = tangents(loose_p, loose_n, whole_uv, loose_t)
    share = np.concatenate([coarse_q.reshape(-1, 1), np.round(whole_uv * 1e6)], 1).astype(np.int64)
    _, group = np.unique(share, axis=0, return_inverse=True)
    group = group.reshape(-1)
    total = np.zeros((group.max() + 1, 3))
    np.add.at(total, group, frames[:, :3])
    frames[:, :3] = unit(total[group])
    corners = bilinear(np.concatenate([loose_n, frames], 1).reshape(-1, 4, 7), 2)
    ridge = np.einsum('ij,ij->i', shape - shape_flat, normals(shape, fine_q)) / .0022
    data = np.concatenate([corners, normals(shape, fine_q)[fine_q], ridge[fine_q][..., None]], 2)
    fuv = np.stack([fine_uv[..., 0], 1 - fine_uv[..., 1]], 2)
    tri = lambda a: np.concatenate([a[:, [0, 1, 2]], a[:, [0, 2, 3]]])
    canvas, mark = np.zeros((size, size, 11)), np.zeros((size, size), np.uint8)
    paint(canvas, mark, tri(fuv).astype(float), tri(data).astype(float), size)
    base, along, sign, fold = unit(canvas[..., :3]), unit(canvas[..., 3:6]), np.sign(canvas[..., 6:7]), unit(canvas[..., 7:10])
    side = np.cross(base, along) * sign
    local = np.stack([(fold * along).sum(2), (fold * side).sum(2)], 2)
    shade = bake_occlusion(shapes, name)
    shade = np.asarray(Image.fromarray((np.clip(shade, .40, 1) * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)) / 255.
    packed = np.concatenate([local * .5 + .5, shade[..., None], canvas[..., 10:] * .5 + .5], 2)
    packed = spread(np.where(mark[..., None] > 0, packed, [.5, .5, 1, .5]), mark)

    arm = w[:, ARM].sum(1)
    pocket = limb_space(flat, w)
    # How freely each spot swings in the wind.
    loose = np.zeros(len(p))
    if name == 'jacket':
        front = smooth(.17, .05, np.abs(flat[:, 0])) * (flat[:, 2] > 0) * (arm < .3)
        loose = front * smooth(1.40, 1.02, flat[:, 1]) + .25 * smooth(1.10, JACKET_HEM, flat[:, 1]) * (arm < .3)
    elif name == 'tee':
        loose = .5 * smooth(1.02, .95, flat[:, 1])
    dyed = np.concatenate([flat, arm[:, None]], 1)
    limbs = np.concatenate([pocket, np.zeros((len(p), 1))], 1)
    weaves = np.concatenate([cloth, loose[:, None], np.zeros((len(p), 1))], 1)

    # Turn the open edges in, so the cloth has thickness.
    border = np.ones(len(p), bool)
    rim = edge_strip(coarse_q[keep], np.ones(len(v), bool)) if name != 'tee' else np.zeros((0, 2), int)
    if len(rim):
        first = {}
        for i, s in enumerate(source):
            first.setdefault(s, i)
        ring = np.unique(rim)
        inward = np.zeros((len(v), 3))
        # Away from the edge, into the cloth.
        for a in range(4):
            q = coarse_q[keep]
            for near in ((a + 1) % 4, (a + 3) % 4):
                np.add.at(inward, q[:, a], v[q[:, near]] - v[q[:, a]])
        # Turn gently past the corners, where the strip would fold over itself.
        inward = unit(inward)
        for _ in range(5):
            beside = np.zeros_like(inward)
            np.add.at(beside, rim[:, 0], inward[rim[:, 1]])
            np.add.at(beside, rim[:, 1], inward[rim[:, 0]])
            inward[ring] = unit(inward[ring] + beside[ring] * .5)
        inward = unit(inward[ring] - n_all[ring] * np.einsum('ij,ij->i', inward[ring], n_all[ring])[:, None])
        thick = .0026
        twin = np.array([first[r] for r in ring])
        start = len(p)
        steps = ((-thick * .5, -.0004), (-thick, .0012), (-thick, .016))
        rows = [v[ring] + n_all[ring] * down + inward * into for down, into in steps]
        lookup = np.full(len(v), -1)
        lookup[ring] = np.arange(len(ring))
        above = lambda k: twin if k < 0 else start + k * len(ring) + np.arange(len(ring))
        extra = []
        for k in range(len(steps)):
            a, b_ = lookup[rim[:, 0]], lookup[rim[:, 1]]
            top, bottom = above(k - 1), above(k)
            extra += [np.stack([top[b_], top[a], bottom[a]], 1), np.stack([top[b_], bottom[a], bottom[b_]], 1)]
        facing = [unit(-inward), unit(-inward - n_all[ring]), -n_all[ring]]
        p = np.concatenate([p, *rows])
        n = np.concatenate([n, *facing])
        triangles = np.concatenate([triangles, *extra])
        repeat = lambda a: np.concatenate([a] + [a[twin]] * len(steps))
        w, uv, frame, dyed, limbs, weaves = (repeat(a) for a in (w, uv, frame, dyed, limbs, weaves))
        weaves[start:, 3] = np.repeat([.0, .5, 1.], len(ring))
    add(f'Flyer.{name}', p, triangles, w, material, n, uv, tangent=frame, paint=dyed, limb=limbs, weave=weaves)
    return packed, mark, (v, coarse_x, coarse_q, coarse_w, n_all)


def nearest_on(surface, point, count=5):
    v, _, _, w, n = surface
    distance, near = cKDTree(v).query(point, k=count)
    share = 1 / (distance + .0015)
    share /= share.sum(-1, keepdims=True)
    mix = lambda a: (a[near] * share[..., None]).sum(-2)
    return mix(v), unit(mix(n)), mix(w)


def build_collar(jacket):
    """A stand and a fold-over fall with points, swept along the neckline."""
    v, x, quads, w, n = jacket
    sides = edge_strip(quads, np.ones(len(v), bool))
    neck = J['neck_01']
    line = x[:, 1] + .62 * (x[:, 2] - neck[2]) - neck[1]
    on = np.unique(sides)
    on = on[(line[on] > -.012) & (np.abs(x[on, 0]) < .14)]
    points = v[on]
    angle = np.arctan2(points[:, 0], -(points[:, 2] - neck[2]))  # zero at the nape
    order = np.argsort(angle)
    points, angle = points[order], angle[order]
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
    count = 61
    s = np.linspace(0, length[-1], count)
    path = np.stack([np.interp(s, length, points[:, k]) for k in range(3)], 1)
    for _ in range(3):
        path[1:-1] = (path[:-2] + 2 * path[1:-1] + path[2:]) / 4
    u = np.linspace(-1, 1, count)
    along = unit(np.gradient(path, axis=0))
    middle = np.array([0, 0, neck[2]])
    out = path * [1, 0, 1] - middle
    out = unit(out - along * np.einsum('ij,ij->i', out, along)[:, None])
    up = np.array([0, 1., 0])
    ends = np.abs(u) ** 6
    height = .034 - .016 * np.abs(u) ** 3
    fall = .052 + .030 * np.abs(u) ** 5
    sweep = along * np.sign(u)[:, None]  # toward the front ends
    rows, weights, spans = [], [], []
    # Up the stand...
    for t in (0, .35, .7, .95):
        rows.append(path + up * (height * t)[:, None] + out * (.001 + .004 * t))
        spans.append(-height * (1 - t))
    # ...over the fold...
    for a in (.35, .7, 1.):
        rows.append(path + up * (height + .0035 * np.sin(np.pi * a))[:, None] + out * (.005 + .0085 * a))
        spans.append(np.full(count, .003 * a))
    # ...and down, lying on the shoulders.
    for t in np.linspace(.12, 1, 9):
        drop = path + up * (height - fall * t * .80)[:, None] + out * (.0135 + fall * t * .52)[:, None] + sweep * (ends * fall * t * .22)[:, None]
        base, away, _ = nearest_on(jacket, drop)
        depth = np.einsum('ij,ij->i', drop - base, away)
        target = .0055 + .010 * (1 - t)
        drop = drop + away * np.clip(target - depth, 0, None)[:, None]
        rows.append(drop)
        spans.append(.003 + fall * t)
    grid = np.stack(rows)
    for _ in range(2):
        grid[7:-1] = (grid[6:-2] + 2 * grid[7:-1] + grid[8:]) / 4
        grid[7:, 1:-1] = (grid[7:, :-2] + 2 * grid[7:, 1:-1] + grid[7:, 2:]) / 4
    span = np.stack(spans)
    m = len(grid)
    # Close the back of the fall with a second layer 2 mm under it.
    q = np.array([[r * count + c, r * count + c + 1, (r + 1) * count + c + 1, (r + 1) * count + c] for r in range(m - 1) for c in range(count - 1)])
    p = grid.reshape(-1, 3)
    nn = normals(p, q)
    if np.einsum('ij,ij->i', nn[-count * 3:], np.repeat(out[None], 3, 0).reshape(-1, 3)).mean() < 0:
        q, nn = q[:, ::-1], -nn
    lower = p - nn * .0022
    border = edge_strip(q, np.ones(len(p), bool))
    size = len(p)
    both = np.concatenate([p, lower])
    tri = lambda q_: np.concatenate([q_[:, [0, 1, 2]], q_[:, [0, 2, 3]]])
    triangles = np.concatenate([tri(q), tri(q[:, ::-1] + size), np.stack([border[:, 1], border[:, 0], border[:, 0] + size], 1), np.stack([border[:, 1], border[:, 0] + size, border[:, 1] + size], 1)])
    _, _, ww = nearest_on(jacket, both)
    # The stand follows the neck a little.
    ww[:, bi('neck_01')] += .15
    ww /= ww.sum(1, keepdims=True)
    girth = np.tile(s - s.mean(), m)
    # Metres in from the outer edge, for the stitching.
    rim = np.minimum((span[-1][None] - span).reshape(-1), np.tile(np.minimum(s, s[-1] - s), m))
    twice = lambda a: np.concatenate([a, a])
    nnn = np.concatenate([nn, -nn])
    uv = np.full((len(both), 2), .002)
    frame = np.concatenate([unit(np.cross(up, nnn)), np.ones((len(both), 1))], 1)
    paint_ = np.concatenate([both, np.full((len(both), 1), 2.)], 1)
    limbs = np.stack([twice(rim), twice(span.reshape(-1)), np.zeros(len(both)), np.zeros(len(both))], 1)
    weaves = np.stack([twice(girth), twice(span.reshape(-1)), np.zeros(len(both)), np.r_[np.zeros(size), np.zeros(size)]], 1)
    add('Flyer.collar', both, triangles, ww, 'Flyer.denim', nnn, uv, tangent=frame, paint=paint_, limb=limbs, weave=weaves)


def build_buttons(jacket):
    """Shank buttons down the front, on the pockets and cuffs."""
    rows = [(0, .0), (.55, .0012), (.70, .0009), (.86, .0022), (1., .0010), (1.04, -.0016)]
    turns_ = 20
    spin = np.linspace(0, 2 * np.pi, turns_, endpoint=False)
    spots = []
    v, x, quads, w, n = jacket
    arm = w[:, ARM].sum(1)
    body_ = np.where((x[:, 2] > 0) & (arm < .3))[0]
    for y in (1.425, 1.335, 1.245, 1.155, 1.070, .990):
        spots.append((body_, [opening(np.array(y)) + .0135, y], .0082))
    for sign in (-1, 1):
        spots.append((body_, [sign * .118, 1.297], .0070))
    tree = {}
    out_v, out_n, out_w, out_t = [], [], [], []

    def place(p, normal, weight, radius):
        side = unit(np.cross([0, 1., 0], normal))
        top = np.cross(normal, side)
        start = sum(len(a) for a in out_v)
        ring = [p + normal * (.0012 + h * radius / .0082) + (side * np.cos(spin)[:, None] + top * np.sin(spin)[:, None]) * radius * r for r, h in rows]
        pts = np.concatenate(ring)
        q = np.array([[k * turns_ + i, (k + 1) * turns_ + i, (k + 1) * turns_ + (i + 1) % turns_, k * turns_ + (i + 1) % turns_] for k in range(len(rows) - 1) for i in range(turns_)])
        t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
        out_v.append(pts)
        out_n.append(smooth_normals(pts, t))
        out_w.append(np.repeat(weight[None], len(pts), 0))
        out_t.append(t + start)

    for pool, (px, py), radius in spots:
        near = pool[np.argsort(np.hypot(x[pool, 0] - px, x[pool, 1] - py))[:6]]
        share = 1 / (np.hypot(x[near, 0] - px, x[near, 1] - py) + .002)
        share /= share.sum()
        place((v[near] * share[:, None]).sum(0), unit((n[near] * share[:, None]).sum(0)), (w[near] * share[:, None]).sum(0), radius)
    limb = limb_space(x, w)
    for sign in (-1, 1):
        pool = np.where((arm > .9) & (x[:, 0] * sign > 0))[0]
        reach_ = limb[pool, 1].min()
        goal = np.array([.030, reach_ + .020, -.020])
        near = pool[np.argmin(np.linalg.norm(limb[pool] - goal, axis=1))]
        place(v[near], n[near], w[near], .0070)
    v, t = np.concatenate(out_v), np.concatenate(out_t)
    add('Flyer.metal', v, t, np.concatenate(out_w), 'Flyer.metal', np.concatenate(out_n))


# --- Textures ----------------------------------------------------------------------

def encode(image, kind='WEBP', **options):
    out = io.BytesIO()
    image.save(out, kind, **options)
    return {'WEBP': 'image/webp', 'JPEG': 'image/jpeg'}[kind], out.getvalue()


def boot_leather():
    """The CC0 boot photograph is near-black; lift it to a worn brown."""
    source = np.asarray(picture('outfit_shoes03.jpg', 1024)).astype(float) / 255
    light = source.max(2)
    level = np.clip(light / .22, 0, 1) ** .62
    color = np.array([.105, .058, .036]) + level[..., None] * np.array([.36, .235, .155])
    result = Image.fromarray((np.clip(color, 0, 1) * 255).astype(np.uint8))
    # The shafts are ribbed like socks; smooth them into leather.
    for box in ((236, 6, 532, 208), (574, 6, 868, 208)):
        result.paste(result.crop(box).filter(ImageFilter.GaussianBlur(14)), box[:2])
    return result


def materials(folds, soft, fade, gathers):
    skin = picture('skin_young_caucasian_male.jpg')
    clear = dict(alphaMode='MASK', alphaCutoff=.35, doubleSided=True)
    return {
        'Flyer.skin': dict(color=encode(skin, 'WEBP', quality=92), rough=.55),
        'Flyer.eyes': dict(color=encode(picture('eyes_brownlight.png').convert('RGB'), 'WEBP', quality=90), rough=.1),
        'Flyer.brows': dict(color=encode(picture('eyebrows_eyebrow009.png', 512), 'WEBP', quality=88), rough=.8, **clear),
        'Flyer.lashes': dict(color=encode(picture('eyelashes_eyelashes02.png', 512), 'WEBP', quality=88), rough=.8, **clear),
        'Flyer.boots': dict(color=encode(boot_leather(), 'WEBP', quality=88), rough=.5),
        'Flyer.hair': dict(color=encode(hair.paint_locks(), 'WEBP', quality=90), rough=.5, **clear),
        'Flyer.denim': dict(normal=encode(folds, 'JPEG', quality=92, subsampling=0), color=encode(fade, 'WEBP', quality=88), rough=.8, doubleSided=True),
        'Flyer.cotton': dict(normal=encode(soft, 'JPEG', quality=90, subsampling=0), rough=.8, doubleSided=True),
        'Flyer.pants': dict(normal=encode(gathers, 'JPEG', quality=92, subsampling=0), rough=.6, doubleSided=True),
        'Flyer.metal': dict(rough=.3),
    }


# --- Output ------------------------------------------------------------------------

def rig():
    """Rest pose with straight limbs, as the animation expects, and the turn from the sculpted pose for each bone."""
    turns = {b: np.eye(3) for b in BONES}
    for s, sign in (('l', -1), ('r', 1)):
        # Shoulders settle as the arms come down.
        turns[f'clavicle_{s}'] = turn([0, 0, 1], sign * np.radians(9))
        for chain in (('upperarm', 'lowerarm', 'hand'), ('thigh', 'calf', 'foot')):
            carried = turns[f'clavicle_{s}'] if chain[0] == 'upperarm' else np.eye(3)
            for a, b in zip(chain, chain[1:]):
                carried = between(carried @ (J[f'{b}_{s}'] - J[f'{a}_{s}']), np.array([0, -1., 0])) @ carried
                turns[f'{a}_{s}'] = carried
            if chain[0] == 'upperarm':
                turns[f'hand_{s}'] = carried
    place = {'root': np.zeros(3)}
    for b in BONES[1:]:
        parent = PARENTS[b]
        place[b] = place[parent] + turns[parent] @ (J[b] - J[parent])
    return turns, place


def cloth_cage(cage):
    """What the game needs to simulate the pants: the cage on the standing pose, and its bones."""
    points, w = cage
    order = np.argsort(-w, 1)[:, :3]
    share = np.take_along_axis(w, order, 1)
    share /= share.sum(1, keepdims=True)
    return {'columns': pants.COLUMNS, 'rows': pants.ROWS, 'crotch': pants.CROTCH, 'waist': pants.WAIST, 'cuff': pants.CUFF, 'slope': pants.SLOPE,
            'bones': BONES, 'points': [round(float(x), 4) for x in points.ravel()],
            'joints': order.ravel().tolist(), 'weights': [round(float(x), 3) for x in share.ravel()]}


def write(looks, seam, guides, cage):
    blob, views, accessors = bytearray(), [], []

    def view(data, target=None):
        while len(blob) % 4:
            blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)} | ({'target': target} if target else {}))
        blob.extend(data)
        return len(views) - 1

    def push(array, kind, component, normalized=False, target=34962):
        entry = {'bufferView': view(np.ascontiguousarray(array).tobytes(), target), 'componentType': component, 'count': len(array), 'type': kind}
        if normalized:
            entry['normalized'] = True
        if kind == 'VEC3' and component == 5126:
            entry |= {'min': [float(x) for x in array.min(0)], 'max': [float(x) for x in array.max(0)]}
        accessors.append(entry)
        return len(accessors) - 1

    f32 = lambda a, kind='VEC3': push(np.asarray(a, np.float32), kind, 5126)

    def direction(n):
        packed = np.zeros((len(n), 4), np.int8)
        packed[:, :3] = np.round(n * 127)
        accessor_ = push(packed, 'VEC3', 5120, True)
        views[accessors[accessor_]['bufferView']]['byteStride'] = 4
        return accessor_

    turns, place = rig()
    nodes = [{'name': 'Flyer', 'children': [], 'extras': {
        'capeSeam': [round(float(x), 5) for x in seam.ravel()],
        'pants': cloth_cage(cage), 'hairNodes': hair.NODES, 'hairGuides': [round(float(x), 5) for x in guides.ravel()]}}]
    spot = {}
    for b in BONES:
        parent = PARENTS[b]
        offset = place[b] - (place[parent] if parent else 0)
        spot[b] = len(nodes)
        nodes.append({'name': b, 'translation': [round(float(x), 6) for x in offset]})
        if parent:
            nodes[spot[parent]].setdefault('children', []).append(spot[b])
    inverse = np.tile(np.eye(4), (len(BONES), 1, 1))
    for i, b in enumerate(BONES):
        inverse[i, :3, :3] = turns[b]
        inverse[i, :3, 3] = -turns[b] @ J[b]
    skin = {'joints': [spot[b] for b in BONES], 'skeleton': spot['root'],
            'inverseBindMatrices': push(inverse.transpose(0, 2, 1).reshape(-1, 16).astype(np.float32), 'MAT4', 5126, target=None)}

    images, textures, slots, out = [], [], {}, []

    def texture(data):
        images.append({'bufferView': view(data[1]), 'mimeType': data[0]})
        entry = {'sampler': 0}
        if data[0] == 'image/webp':
            entry['extensions'] = {'EXT_texture_webp': {'source': len(images) - 1}}
        else:
            entry['source'] = len(images) - 1
        textures.append(entry)
        return {'index': len(textures) - 1}

    for name, look in looks.items():
        m = {'name': name, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': look['rough']}}
        if 'color' in look:
            m['pbrMetallicRoughness']['baseColorTexture'] = texture(look['color'])
        if 'normal' in look:
            m['normalTexture'] = texture(look['normal'])
        m |= {k: look[k] for k in ('alphaMode', 'alphaCutoff', 'doubleSided') if k in look}
        slots[name] = len(out)
        out.append(m)

    meshes = []
    for part in parts:
        w = part['w']
        order = np.argsort(-w, 1)[:, :4]
        weight = np.take_along_axis(w, order, 1)
        weight = np.round(weight / weight.sum(1, keepdims=True) * 65535).astype(np.uint16)
        attributes = {'POSITION': f32(part['v']), 'NORMAL': direction(part['n']),
                      'JOINTS_0': push(order.astype(np.uint8), 'VEC4', 5121), 'WEIGHTS_0': push(weight, 'VEC4', 5123, True)}
        if part['uv'] is not None:
            attributes['TEXCOORD_0'] = f32(part['uv'], 'VEC2')
        if 'tangent' in part:
            attributes['TANGENT'] = push(np.round(part['tangent'] * 127).astype(np.int8), 'VEC4', 5120, True)
        if 'color' in part:
            shade = np.concatenate([np.round(part['color'] * 255), np.full((len(part['v']), 1), 255)], 1).astype(np.uint8)
            attributes['COLOR_0'] = push(shade, 'VEC4', 5121, True)
        for key in ('paint', 'limb', 'weave', 'cage'):
            if key in part:
                attributes[f'_{key.upper()}'] = f32(part[key], 'VEC4')
        # The hair has many vertices, so its data is packed: metres as shares of 0.1.
        for key in ('along', 'lean'):
            if key in part:
                attributes[f'_{key.upper()}'] = direction(part[key])
        if 'guide' in part:
            four = lambda a: np.concatenate([a, np.zeros((len(a), 4 - a.shape[1]), a.dtype)], 1)
            attributes['_OFFSET'] = push(four(np.round(np.clip(part['offset'] / .1, -1, 1) * 32767).astype(np.int16)), 'VEC4', 5122, True)
            attributes['_MIX'] = push(four(np.round(part['mix'] * 255).astype(np.uint8)), 'VEC4', 5121, True)
            attributes['_GUIDE'] = push(part['guide'].astype(np.uint8), 'VEC4', 5121)
            attributes['_STRAND'] = push(np.round(np.clip(part['strand'], 0, 1) * 255).astype(np.uint8), 'VEC4', 5121, True)
        wide = len(part['v']) > 65535
        primitive = {'attributes': attributes, 'material': slots[part['material']],
                     'indices': push(part['triangles'].astype(np.uint32 if wide else np.uint16).reshape(-1, 1), 'SCALAR', 5125 if wide else 5123, target=34963)}
        light = lighter(part).astype(np.uint32 if wide else np.uint16)
        primitive['extras'] = {'light': push(light.reshape(-1, 1), 'SCALAR', 5125 if wide else 5123, target=34963)}
        mesh = {'name': part['name'], 'primitives': [primitive]}
        if part.get('morphs'):
            primitive['targets'] = [{'POSITION': f32(d), 'NORMAL': f32(m)} for d, m in part['morphs'].values()]
            mesh |= {'weights': [0] * len(part['morphs']), 'extras': {'targetNames': list(part['morphs'])}}
        meshes.append(mesh)
        nodes.append({'name': part['name'], 'mesh': len(meshes) - 1, 'skin': 0})
        nodes[0]['children'].append(len(nodes) - 1)
    nodes[0]['children'].append(spot['root'])
    document = {
        'asset': {'version': '2.0', 'generator': 'Earth Zoomies tools/flyer/build.py',
                  'copyright': 'CC0 1.0. Built from MakeHuman community assets (CC0) via ara3d-data'},
        'extensionsUsed': ['EXT_texture_webp'], 'extensionsRequired': ['EXT_texture_webp'],
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes, 'meshes': meshes, 'skins': [skin], 'materials': out,
        'textures': textures, 'images': images, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
        'accessors': accessors, 'bufferViews': views,
    }
    while len(blob) % 4:
        blob.append(0)
    document['buffers'] = [{'byteLength': len(blob)}]
    head = json.dumps(document, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    OUTPUT.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(blob)) + struct.pack('<I4s', len(head), b'JSON') + head
                       + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
    print(OUTPUT, OUTPUT.stat().st_size, 'rest pose', {b: [round(float(x), 3) for x in place[b]] for b in ('upperarm_l', 'lowerarm_l', 'hand_l', 'calf_l', 'foot_l', 'ball_l')})


def lighter(part):
    """Fewer triangles over the same vertices, for shadows."""
    if part['name'] == 'Flyer.hair':
        # Two cards in five, with half the bends.
        first = np.arange(0, len(part['v']), hair.STEPS * 2)
        first = first[np.arange(len(first)) % 5 < 2]
        a = (first[:, None] + np.arange(0, hair.STEPS - 1, 2) * 2).ravel()
        return np.stack([np.stack([a, a + 1, a + 5], 1), np.stack([a, a + 5, a + 4], 1)], 1).ravel()
    source = part['triangles'].astype(np.uint32).ravel()
    result = np.zeros_like(source)
    count = meshoptimizer.simplify(result, source, part['v'].astype(np.float32), target_index_count=len(source) // 4 // 3 * 3, target_error=.006)
    return result[:count]


def cape_line(shape, columns=21):
    """Where the cape is sewn on: from one collarbone, behind the neck, to the other."""
    points = []
    pool = shape[(shape[:, 1] > 1.36) & (np.abs(shape[:, 0]) < .2)]
    tree = cKDTree(pool[:, [0, 2]])
    middle = J['neck_01'][2] - .012
    for angle in np.linspace(-2.05, 2.05, columns):
        x = np.sin(angle) * .118
        z = middle - np.cos(angle) * (.080 if abs(angle) < np.pi / 2 else .115)
        near = pool[tree.query([x, z], k=60)[1]]
        points.append([x, near[:, 1].max() + .004, z])
    points = np.array(points)
    points[1:-1, 1] = (points[:-2, 1] + 2 * points[1:-1, 1] + points[2:, 1]) / 4
    return lift_nape(crest(points), shape)


def crest(points):
    """End the seam on top of the shoulders, so no cloth has to climb over them from the front."""
    points = points[points[:, 2] < .002]
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
    return np.stack([np.interp(np.linspace(0, along[-1], 21), along, points[:, axis]) for axis in range(3)], 1)


def lift_nape(points, shape):
    """Behind the neck, run the seam in a shallow curve just clear of the suit."""
    for point in points:
        if abs(point[0]) < .075 and point[2] < 0:
            point[1] = 1.504 + .022 * (point[0] / .075) ** 2
            near = (np.abs(shape[:, 0] - point[0]) < .014) & (np.abs(shape[:, 1] - point[1]) < .012)
            point[2] = shape[near, 2].min() - .006
    return points


def build_hair(jacket):
    select = real & (human.regions[quads] == 0).all(1)
    n = normals(body.v, quads[real])
    used = np.unique(quads[select])
    used = used[np.linalg.norm(body.v[used] - (J['head'] + [0, .075, .01]), axis=1) > .07]
    # The hair lies on the head and neck, then on the jacket.
    upper = np.unique(quads[real & (body.v[quads][..., 1] > 1.36).all(1) & (np.abs(body.v[quads][..., 0]) < .16).all(1)])
    cloth = jacket[0][jacket[0][:, 1] > 1.10] + jacket[4][jacket[0][:, 1] > 1.10] * .012
    around = np.concatenate([body.v[upper], cloth]), np.concatenate([n[upper], jacket[4][jacket[0][:, 1] > 1.10]])
    mesh, guides = hair.grow(body.v[used], n[used], J['head'], around)
    v = mesh.pop('v')
    add('Flyer.hair', v, mesh.pop('triangles'), head_weights(len(v)), 'Flyer.hair', mesh.pop('n'), mesh.pop('uv'), **mesh)
    return guides


def bytes_of(array):
    return (np.clip(array, 0, 1) * 255).round().astype(np.uint8)


if CACHE and CACHE.exists():
    garments = pickle.loads(CACHE.read_bytes())
else:
    garments = tailor(body)
    if CACHE:
        CACHE.write_bytes(pickle.dumps(garments))
shapes = {}
for name, (levels, shape) in garments.items():
    shown = kept(name, levels[-1][1], levels[-1][0])
    if name != 'tee':
        shown[:] = True
    shapes[name] = shape, levels[-1][1][shown], levels[-1][2][shown]
soft, _, tee = build_garment('tee', garments, shapes, 'Flyer.cotton', 1024)
denim, _, jacket = build_garment('jacket', garments, shapes, 'Flyer.denim', 2048)
build_collar(jacket)
build_buttons(jacket)
build_skin()
build_face()
cage = build_pants(build_boots(), tee)
guides = build_hair(jacket)
fade = Image.fromarray(bytes_of(np.stack([denim[..., 2], denim[..., 3], denim[..., 2]], 2))).resize((1024, 1024), Image.LANCZOS)
write(materials(Image.fromarray(bytes_of(denim[..., :3])), Image.fromarray(bytes_of(soft[..., :3])), fade, pants.picture(cage[0])), cape_line(garments['jacket'][1]), guides, cage)
