"""Cuts the loose lumps of bark out of linden and birch in trees.bin.

    python clean_bark.py <folder with trees.bin and trees.json> <folder for the new ones>

Both come from one scan (tree_small_02), whose clumps of leaves were taken for wood: fat lumps and torn sheets of bark
hang in the crown, up to 1.5 m wide on a tree of 12 m. Only triangles go. Vertices and everything else stay where they are.
"""
import json, sys
import numpy as np

KINDS = ('linden', 'birch')
# In heights of the tree: how far from the middle of the stem everything stays, and how thick a limb may be at its foot and at the top.
STEM, THICK, THIN = .03, .034, .006


def corners(vertices, tri):
    return vertices[tri]


def width(p):
    edges = sum(np.linalg.norm(p[:, i] - p[:, (i + 1) % 3], axis=1) for i in range(3))
    return np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / (edges + 1e-9)


def pieces(vertices, tri):
    _, same = np.unique(np.round(vertices, 5), axis=0, return_inverse=True)
    same = same.ravel()
    parent = list(range(same.max() + 1))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for a, b, c in same[tri]:
        r = root(a)
        parent[root(b)] = r
        parent[root(c)] = root(r)
    return np.array([root(i) for i in same[tri[:, 0]]])


def stem(middle):
    line, at = [], np.zeros(2)
    for z in np.arange(.01, .95, .02):
        near = (abs(middle[:, 2] - z) < .015) & (np.hypot(*(middle[:, :2] - at).T) < .035)
        if near.sum() > 3:
            at = np.median(middle[near, :2], axis=0)
        line.append((*at, z))
    return np.array(line)


def thickness(p):
    """How far it is from the middle of each triangle straight through the wood to the other side."""
    one, two = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]
    normal = np.cross(one, two)
    normal /= np.linalg.norm(normal, axis=1)[:, None] + 1e-12
    middle, result = p.mean(1), np.full(len(p), np.inf)
    for i in range(len(p)):
        for way in (normal[i], -normal[i]):
            h = np.cross(way, two)
            det = (one * h).sum(1)
            fine = abs(det) > 1e-12
            f = np.where(fine, 1 / np.where(fine, det, 1), 0)
            s = middle[i] - p[:, 0]
            u, q = f * (s * h).sum(1), np.cross(s, one)
            v, t = f * (q @ way), f * (two * q).sum(1)
            hit = fine & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-5)
            hit[i] = False
            if hit.any():
                result[i] = min(result[i], t[hit].min())
    return result


def kept(vertices, tri):
    p = corners(vertices, tri)
    middle, wide, through = p.mean(1), width(p), thickness(p)
    line = stem(middle)
    away = np.linalg.norm(middle[:, None] - line[None], axis=2).min(1)
    limb = np.clip(THICK - (THICK - .004) * middle[:, 2], THIN, .03)
    lump = (through > limb) & (through < 9) & (wide > .0015) | (wide > .3 * limb) | np.isinf(through) & (wide > .002)
    keep = ~(lump & (away > STEM))
    # What is left of a piece has to be a twig or a limb, or belong to the stem.
    for piece, where in ((r, np.flatnonzero(keep)[pieces(vertices, tri[keep]) == r]) for r in np.unique(pieces(vertices, tri[keep]))):
        if away[where].min() < STEM * .6 and len(where) > 12:
            continue
        points = corners(vertices, tri[where]).reshape(-1, 3)
        long, next, _ = np.linalg.svd(points - points.mean(0), compute_uv=False)
        if len(where) < 4 or long < 5 * next and len(where) < 300:
            keep[where] = False
    return keep


if __name__ == '__main__':
    source, to = sys.argv[1:3]
    about, data = json.load(open(f'{source}/trees.json')), bytearray(open(f'{source}/trees.bin', 'rb').read())
    for tree in about['trees']:
        if tree['id'] not in KINDS:
            continue
        for form in ('full', 'plain'):
            (at, size), (first, count) = tree[form]['vertices'], tree[form]['indices']
            raw = np.frombuffer(bytes(data[at:at + size]), np.int16).reshape(-1, 12)
            vertices, bark = raw[:, :3] / 32767 * 1.6, raw[:, 3] < 0
            tri = np.frombuffer(bytes(data[first:first + count * 2]), np.uint16).reshape(-1, 3)
            wood = bark[tri[:, 0]]
            keep = np.ones(len(tri), bool)
            keep[wood] = kept(vertices, tri[wood].astype(int))
            left = tri[keep]
            data[first:first + left.size * 2] = left.tobytes()
            tree[form]['indices'] = [first, int(left.size)]
            print(tree['id'], form, int(wood.sum()), 'triangles of bark,', int((~keep).sum()), 'cut out')
    open(f'{to}/trees.bin', 'wb').write(data)
    json.dump(about, open(f'{to}/trees.json', 'w'), separators=(',', ':'))
