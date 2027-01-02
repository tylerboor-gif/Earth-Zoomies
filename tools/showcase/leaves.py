"""Finds the leaves in a tree's triangles again: all are cut from one shape (trees.py), so a place, two directions and a size say everything."""
import numpy as np

OVAL = [(0, 0), (.26, .40), (.62, .42), (1, 0), (.62, -.42), (.26, -.40)]
MAPLE = [(0, 0), (.34, .52), (.50, .30), (1, 0), (.50, -.30), (.34, -.52)]
SPRIG = [(0, -.35), (0, .35), (.6, .5), (1, 0), (.6, -.5)]  # of a conifer
UP, ROLL, SIZE, DEEP = 6, 6, 3, 5  # bits, as in ShowcaseCoder.h


def shape(edge):
    """along, across, above for each corner"""
    return np.array([[u, v, 0 if edge is SPRIG else .13 * abs(v) - .10 * u * u] for u, v in edge])


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def fold(n, half):
    n = n / np.abs(n).sum(1, keepdims=True)
    sign = lambda v: np.where(v >= 0, 1., -1.)
    x, y = n[:, 0].copy(), n[:, 1].copy()
    under = n[:, 2] < 0
    a, b = np.where(under, (1 - abs(y)) * sign(x), x), np.where(under, (1 - abs(x)) * sign(y), y)
    return np.round(np.stack([a, b], 1) * half).astype(np.int32)


def unfold(i, half):
    x, y = i[:, 0] / half, i[:, 1] / half
    z = 1 - abs(x) - abs(y)
    sign = lambda v: np.where(v >= 0, 1., -1.)
    a, b = np.where(z < 0, (1 - abs(y)) * sign(x), x), np.where(z < 0, (1 - abs(x)) * sign(y), y)
    return unit(np.stack([a, b, z], 1))


def aside(n):
    s = np.where(n[:, 2] >= 0, 1., -1.)
    q = -1 / (s + n[:, 2])
    r = n[:, 0] * n[:, 1] * q
    return np.stack([1 + s * n[:, 0] ** 2 * q, s * r, -s * n[:, 0]], 1), np.stack([r, s + n[:, 1] ** 2 * q, -n[:, 1]], 1)


def find(place, normal, uv, colour, triangles, kind):
    """The numbers for coder.cpp: what all leaves share, and nine whole numbers for each; None if these triangles are not leaves. Centimetres."""
    first = int(triangles.min())
    step = .8 if np.ptp(place[triangles], (0, 1)).max() > 400 else .4
    count = int(triangles.max()) + 1 - first
    for edge in (OVAL, MAPLE, SPRIG):
        corners, faces = len(edge), len(edge) - 2
        n = count // corners
        if n * corners != count or n * faces != len(triangles):
            continue
        look = uv[first:first + corners]
        if not np.allclose(uv[first:first + count].reshape(n, corners, 2)[::max(n // 99, 1)], look, atol=2e-3):
            continue
        form = shape(edge)
        V = place[first:first + count].reshape(n, corners, 3)
        root = V[:, :2].mean(1) if edge is SPRIG else V[:, 0]
        X = np.einsum("kc,ncj->nkj", np.linalg.pinv(form), V - root[:, None])  # length along, width across, length above
        along, across = unit(X[:, 0]), X[:, 1]
        across = unit(across - along * (across * along).sum(1, keepdims=True))
        up = np.cross(across, along)
        N = normal[first:first + count].reshape(n, corners, 3)
        turned = np.sign((up * N.mean(1)).sum(1).mean()) or 1.  # leaves look outwards
        up = up * turned
        # Hand: across = Hand * (along x up)
        hand = np.sign((across * np.cross(along, up)).sum(1).mean())
        long, wide = np.linalg.norm(X[:, 0], axis=1), np.linalg.norm(X[:, 1], axis=1)
        again = root[:, None] + form[None, :, :1] * X[:, None, 0] + form[None, :, 1:2] * across[:, None] * wide[:, None, None] + form[None, :, 2:] * up[:, None] * long[:, None, None]
        if np.abs(again - V).max(-1).mean() > .6:
            continue
        half = (1 << UP - 1) - 1
        folded = fold(up, half)
        straight = unfold(folded, half)
        a, b = aside(straight)
        roll = np.round(np.arctan2((along * b).sum(1), (along * a).sum(1)) / (2 * np.pi) * (1 << ROLL)).astype(int) % (1 << ROLL)
        low = root.min(0)
        at = np.round((root - low) / step).astype(np.int32)
        size = lambda v: ((lo := float(np.percentile(v, .5))), max(float(np.percentile(v, 99.5)), lo))
        longs, wides = size(long), size(wide)
        if wides[1] - wides[0] < .15 * wides[1] and longs[1] - longs[0] < .15 * longs[1]:
            wides = (float(wide.mean()),) * 2
        whole = lambda v, r: np.clip(np.round((v - r[0]) / max(r[1] - r[0], 1e-6) * ((1 << SIZE) - 1)), 0, (1 << SIZE) - 1).astype(int) if r[1] > r[0] else np.zeros(n, int)
        C = colour[first:first + count].reshape(n, corners, 4).astype(float)
        tip = [float(C[:, k, 0].min() == 255 and C[:, 0, 0].mean() < 250) for k in range(corners)]
        deep = np.round(C[:, 0, 1] / 255 * ((1 << DEEP) - 1)).astype(int)
        inner = (C[:, 0, 0] > 3) & (C[:, 0, 0] < 252)
        slope, start = np.polyfit(root[inner, 2], C[inner, 0, 0] / 255, 1) if inner.sum() > 9 else (0., 1.)
        # A leaf's direction is part the way the crown swells there, part its own, part the sky: how much of each, and what it swells away from.
        mean, best = unit(N.mean(1)), (-1,)
        some = slice(None, None, max(n // 4000, 1))
        for d in np.linspace(-.6, .3, 19):
            middle = root.mean(0) + [0, 0, d * np.ptp(root[:, 2])]
            parts = np.stack([unit(root - middle), up, np.tile([0., 0, 1], (n, 1))], 2)
            share = np.linalg.lstsq(parts[some].reshape(-1, 3), mean[some].reshape(-1), rcond=None)[0]
            best = max(best, ((unit(parts @ share) * mean).sum(1).mean(), d, *middle, *share))
        core, share = best[2:5], best[5:]
        lean = [0.] * corners if edge is SPRIG else [float(np.round(((N[:, k] - unit(N.mean(1))) * across).sum(1).mean(), 2)) for k in range(corners)]
        shared = [corners, faces, kind, int(at.max()).bit_length()]
        for k in range(corners):
            shared += [*form[k], *look[k], lean[k], tip[k]]
        one = triangles[(triangles < first + corners).all(1)] - first
        if len(one) != faces:
            continue
        shared += one.ravel().tolist()
        shared += [step, *low, *core, *share, start, slope, *longs, *wides, hand]
        each = np.stack([*at.T, folded[:, 0] + half, folded[:, 1] + half, roll, whole(long, longs), whole(wide, wides), deep], 1).astype(np.int32)
        return np.array(shared, np.float32), each, dict(shape=("oval", "maple", "sprig")[(OVAL, MAPLE, SPRIG).index(edge)], directions=float(best[0]), longs=longs, wides=wides, lean=lean)
    return None
