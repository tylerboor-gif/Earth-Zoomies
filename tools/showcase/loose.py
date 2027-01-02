"""The inside of a lawn: its corners may stand anywhere, so they go onto a grid, and then cost next to nothing to write down."""
import numpy as np

CELL, GRID, STEP = 32., 7, .25  # centimetres, the same as a power of two of steps, and a step


def snap(place, normal, triangles, soft, pictures):
    """Moves corners that only soft triangles use onto the grid, along their own slope, unless a triangle would get too thin. Returns places, pictures, and the grid for zsm.pack."""
    spots, spot = np.unique(np.round(place / STEP).astype(np.int64), axis=0, return_inverse=True)
    T = spot[triangles]
    n = len(spots)
    free = np.zeros(n, bool)
    free[T[soft].ravel()] = True
    free[T[~soft].ravel()] = False
    edges = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), axis=1)
    edge, times = np.unique(edges[:, 0] * n + edges[:, 1], return_counts=True)
    rim = edge[times != 2]
    free[rim // n] = free[rim % n] = False
    # a corner where the ground has an edge stays
    first = np.full(n, -1)
    first[spot[::-1]] = np.arange(len(place))[::-1]
    N = normal[first]
    level = np.ones(n)
    np.minimum.at(level, spot, (normal * N[spot]).sum(1))
    free &= (level > .999) & (N[:, 2] > .8)
    at = spots * STEP
    new = at.copy()
    new[:, :2] = np.round(at[:, :2] / CELL) * CELL
    T = T[soft]
    area = lambda p: (p[T[:, 1], 0] - p[T[:, 0], 0]) * (p[T[:, 2], 1] - p[T[:, 0], 1]) - (p[T[:, 1], 1] - p[T[:, 0], 1]) * (p[T[:, 2], 0] - p[T[:, 0], 0])
    was = area(at)
    sides = lambda p: np.max([((p[T[:, k], :2] - p[T[:, k - 1], :2]) ** 2).sum(1) for k in range(3)], 0)
    for _ in range(40):
        p = np.where(free[:, None], new, at)
        now = area(p)
        thin = now * np.sign(was) < np.minimum(.5 * abs(was), .12 * sides(p))
        thin &= free[T].any(1)
        if not thin.any():
            break
        free[T[thin].ravel()] = False
    move = np.where(free[:, None], new - at, 0)
    move[:, 2] = -(N[:, 0] * move[:, 0] + N[:, 1] * move[:, 1]) / np.maximum(N[:, 2], .5)
    move = move[spot]
    gone = np.abs(move).max(1) > 0
    out = []
    for uv in pictures:
        if uv is not None and gone.any():  # the picture lies still while the corners move on it
            rule = np.linalg.lstsq(np.c_[place[gone, :2], np.ones(gone.sum())], uv[gone], rcond=None)[0][:2]
            uv = uv + move[:, :2] @ rule
        out.append(uv)
    return place + move, out, GRID
