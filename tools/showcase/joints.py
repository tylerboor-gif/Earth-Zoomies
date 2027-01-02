"""Where a corner lies in the middle of a neighbour's edge, the two don't quite meet once corners are rounded: light shines through, and from afar the wall falls apart along that line. So such a triangle is divided at the corner."""
import numpy as np
from scipy.spatial import cKDTree


def mend(place, rest, triangles, wears, skin, near=.4, least=4.):
    """place: centimetres. rest: what else each corner carries, a list of arrays. skin: which triangles are walls, roofs and foundations. Returns all four anew."""
    spots, spot = np.unique(np.round(place[triangles[skin]].reshape(-1, 3) / .02).astype(np.int64), axis=0, return_inverse=True)
    if len(spots) < 4:
        return place, rest, triangles, wears
    at, tree = spots * .02, None
    tree = cKDTree(at)
    new_place, new_rest, count = [], [[] for _ in rest], len(place)
    out, out_wears = [triangles[~skin]], [wears[~skin]]
    done, done_wears = [], []

    def between(a, b):
        """the corners on the way from a to b, as shares of it"""
        way = b - a
        far = np.linalg.norm(way)
        if far < least:
            return []
        steps = max(1, int(far // 60) + 1)  # a few small balls instead of one large
        found = set()
        for middle, r in ((a + way * (k + .5) / steps, far / steps * .5 + .1) for k in range(steps)):
            found.update(tree.query_ball_point(middle, r))
        found = np.fromiter(found, int, len(found))
        if not len(found):
            return []
        off = at[found] - a
        t = off @ way / far
        gap = np.linalg.norm(off - t[:, None] * way / far, axis=1)
        hit = (gap < near) & (t > .3) & (t < far - .3)
        return sorted(set(np.round(t[hit] / far, 7)))

    memory = {}
    for triangle, wear in zip(triangles[skin], wears[skin]):
        P = place[triangle]
        cuts = []
        for k in range(3):
            a, b = P[k], P[(k + 1) % 3]
            key = (*np.round(a, 2), *np.round(b, 2))
            if key not in memory:
                memory[key] = between(a, b)
            cuts.append(memory[key])
        if not any(cuts):
            done.append(triangle)
            done_wears.append(wear)
            continue
        ring, side = [], []  # its rim with the new corners in it
        for k in range(3):
            a, b = triangle[k], triangle[(k + 1) % 3]
            ring.append(a)
            side.append({(k - 1) % 3, k})
            for t in cuts[k]:
                p = place[a] * (1 - t) + place[b] * t
                new_place.append(at[tree.query(p)[1]])
                for q, r in zip(new_rest, rest):
                    q.append(r[a] * (1 - t) + r[b] * t)
                ring.append(count)
                side.append({k})
                count += 1
        where = lambda i: place[i] if i < len(place) else new_place[i - len(place)]
        while len(ring) > 3:  # cut off the roundest corner whose three points are not in one line
            best, which = -1, None
            for i in range(len(ring)):
                h, j = i - 1, (i + 1) % len(ring)
                if side[h] & side[i] & side[j]:
                    continue
                a, b, c = where(ring[h]), where(ring[i]), where(ring[j])
                if len(ring) > 3:  # what stays must not be a line
                    left = [side[k] for k in range(len(ring)) if k != i]
                    if set.intersection(*left):
                        continue
                size = np.linalg.norm(np.cross(b - a, c - a)) / max(((b - a) ** 2).sum(), ((c - b) ** 2).sum(), ((a - c) ** 2).sum(), 1e-12)
                if size > best:
                    best, which = size, i
            h, j = which - 1, (which + 1) % len(ring)
            done.append((ring[h], ring[which], ring[j]))
            done_wears.append(wear)
            del ring[which], side[which]
        done.append(tuple(ring))
        done_wears.append(wear)
    if new_place:
        place = np.concatenate([place, np.array(new_place)])
        rest = [np.concatenate([r, np.array(q, dtype=np.float64).astype(r.dtype)]) for r, q in zip(rest, new_rest)]
    triangles = np.concatenate([out[0], np.array(done, dtype=triangles.dtype).reshape(-1, 3)])
    wears = np.concatenate([out_wears[0], np.array(done_wears, dtype=wears.dtype)])
    order = np.argsort(wears, kind="stable")
    return place, rest, triangles[order], wears[order]
