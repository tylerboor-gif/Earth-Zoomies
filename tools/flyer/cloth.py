"""Drapes the suit: position-based cloth over the body, with spare length that buckles into folds."""
import numba as nb
import numpy as np
from scipy.spatial import cKDTree


def subdivide(v, quads, uv, extra):
    """One smooth (Catmull-Clark) step for a quad mesh with an open border. uv is per corner."""
    n, m = len(v), len(quads)
    edges = np.stack([quads, np.roll(quads, -1, 1)], 2)
    key = np.sort(edges.reshape(-1, 2), 1)
    unique, index, counts = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    index = index.reshape(m, 4)
    data = np.concatenate([v, extra], 1)
    center = data[quads].mean(1)
    middle = data[unique].mean(1)
    around = np.zeros_like(middle)
    np.add.at(around, index.ravel(), np.repeat(center, 4, 0))
    border = counts == 1
    edge = np.where(border[:, None], middle, (middle * 2 + around) / 4)
    face_sum, face_count = np.zeros_like(data), np.zeros(n)
    np.add.at(face_sum, quads.ravel(), np.repeat(center, 4, 0))
    np.add.at(face_count, quads.ravel(), 1)
    edge_sum = np.zeros_like(data)
    for c in range(2):
        np.add.at(edge_sum, unique[:, c], middle)
    valence = np.maximum(np.bincount(unique.ravel(), minlength=n), 1)[:, None]
    point = (face_sum / np.maximum(face_count, 1)[:, None] + 2 * edge_sum / valence + (valence - 3) * data) / valence
    rim_sum, rim_count = np.zeros_like(data), np.zeros(n)
    for c in range(2):
        np.add.at(rim_sum, unique[border, c], middle[border])
        np.add.at(rim_count, unique[border, c], 1)
    rim = rim_count > 0
    point[rim] = data[rim] * .5 + rim_sum[rim] / rim_count[rim, None] * .5
    out = np.concatenate([point, edge, center])
    e, f = n + index, n + len(unique) + np.arange(m)
    uv_mid, uv_center = (uv + np.roll(uv, -1, 1)) / 2, uv.mean(1)
    new, new_uv = [], []
    for k in range(4):
        p = (k + 3) % 4
        new.append(np.stack([quads[:, k], e[:, k], f, e[:, p]], 1))
        new_uv.append(np.stack([uv[:, k], uv_mid[:, k], uv_center, uv_mid[:, p]], 1))
    return out[:, :3], np.stack(new, 1).reshape(-1, 4), np.stack(new_uv, 1).reshape(-1, 4, 2), out[:, 3:]


def normals(v, quads):
    n = np.zeros_like(v)
    face = np.cross(v[quads[:, 2]] - v[quads[:, 0]], v[quads[:, 3]] - v[quads[:, 1]])
    for c in range(4):
        np.add.at(n, quads[:, c], face)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def springs(quads):
    """Structural, shear and bending pairs."""
    sides = np.unique(np.sort(np.concatenate([quads[:, [a, (a + 1) % 4]] for a in range(4)]), 1), axis=0)
    diagonals = np.concatenate([quads[:, [0, 2]], quads[:, [1, 3]]])
    count = np.bincount(sides.ravel())
    links = [[] for _ in count]
    for a, b in sides:
        links[a].append(b)
        links[b].append(a)
    shared = [[] for _ in count]
    for q in quads:
        for k in range(4):
            shared[q[k]].append((q[(k + 1) % 4], q[(k + 3) % 4]))
    bends = []
    for i, near in enumerate(links):
        if len(near) != 4:
            continue
        adjacent = {frozenset(s) for s in shared[i]}
        for a in range(4):
            for b in range(a + 1, 4):
                if frozenset((near[a], near[b])) not in adjacent:
                    bends.append((near[a], near[b]))
    bends = np.array(bends)
    pairs = np.concatenate([sides, diagonals, bends])
    kind = np.repeat([0, 1, 2], [len(sides), len(diagonals), len(bends)])
    return pairs, kind


@nb.njit(fastmath=True, cache=True)
def relax(x, pairs, length, stiff, free, passes):
    for _ in range(passes):
        for k in range(len(pairs)):
            a, b = pairs[k]
            dx, dy, dz = x[b, 0] - x[a, 0], x[b, 1] - x[a, 1], x[b, 2] - x[a, 2]
            d = np.sqrt(dx * dx + dy * dy + dz * dz) + 1e-12
            total = free[a] + free[b]
            if total == 0:
                continue
            p = (d - length[k]) / d * stiff[k] / total
            fa, fb = p * free[a], p * free[b]
            x[a, 0] += dx * fa; x[a, 1] += dy * fa; x[a, 2] += dz * fa
            x[b, 0] -= dx * fb; x[b, 1] -= dy * fb; x[b, 2] -= dz * fb


def drape(x, quads, slack, pinned, skin, skin_normal, steps=240, bend=.05, gap=.0025, gravity=.4):
    """slack(pairs) gives the rest length of each pair, spare cloth included."""
    pairs, kind = springs(quads)
    length = slack(pairs)
    shuffle = np.random.default_rng(3).permutation(len(pairs))
    pairs, length, kind = pairs[shuffle].astype(np.int64), length[shuffle], kind[shuffle]
    stiff = np.choose(kind, [.9, .25, bend])
    free = 1 - pinned
    tree = cKDTree(skin)
    x, old = x.copy(), x.copy()
    h = 1 / 90
    for step in range(steps):
        # Damped steps settle the folds instead of swinging them.
        speed = (x - old) * .93
        old = x.copy()
        x = x + free[:, None] * (speed + np.array([0, -gravity * h * h, 0]))
        if step % 4 == 0:
            distance, near = tree.query(x, k=3, workers=-1)
            w = 1 / (distance + 1e-4)
            w /= w.sum(1, keepdims=True)
            base = (skin[near] * w[..., None]).sum(1)
            out = (skin_normal[near] * w[..., None]).sum(1)
            out /= np.linalg.norm(out, axis=1, keepdims=True)
        for _ in range(3):
            relax(x, pairs, length, stiff, free, 4)
            depth = np.einsum('ij,ij->i', x - base, out)
            under = np.clip(gap - depth, 0, None)
            x += (under * free)[:, None] * out
            # Cloth grips the skin where it presses on it.
            touching = (under > 0) * free * .35
            slide = x - old
            slide -= np.einsum('ij,ij->i', slide, out)[:, None] * out
            x -= slide * touching[:, None]
    return x
