"""Long hair: a painted atlas of fine locks, a few dozen guide locks that the game
simulates, and thousands of cards that each follow three guides."""
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

from body import smooth

LOCKS = 8
STEPS = 15  # points along each card
GUIDES = 84
NODES = 14  # simulated points along each guide


def paint_locks(size=2048, seed=4):
    """RGBA atlas. Red: strand brightness. Green: strand depth in the lock. Alpha: coverage. Roots at the top."""
    rng = np.random.default_rng(seed)
    over = 2
    s = size * over
    shade, depth, cover = [Image.new('L', (s, s), v) for v in (110, 0, 0)]
    pens = [ImageDraw.Draw(i) for i in (shade, depth, cover)]
    wide = s / LOCKS
    for lock in range(LOCKS):
        sparse = lock >= LOCKS - 2
        count = 26 if sparse else int(rng.uniform(120, 150))
        gather = rng.uniform(.10, .40)
        bend = rng.uniform(-.06, .06)
        for strand in range(count):
            u = rng.uniform(.06, .94)
            end = rng.uniform(.80, .995) if rng.random() < .75 else rng.uniform(.55, .85)
            goal = .5 + (u - .5) * (1 - gather) + rng.normal(0, .06)
            phase, wave = rng.uniform(0, 6.28), rng.uniform(.004, .020)
            t = np.linspace(0, end, 60)
            x = u + (goal - u) * t ** 1.5 + bend * t * t + wave * np.sin(phase + t * rng.uniform(4, 11)) * np.minimum(1, t * 4)
            # Turn back at the edge of the lock; strands piled up there would draw as a wire.
            x = .05 + np.abs(np.mod(x - .05 + .9, 1.8) - .9)
            tone = int(np.clip(rng.normal(128, 50), 25, 250))
            level = int(50 + 205 * strand / count)
            thick = rng.uniform(1.6, 3.4) * over * size / 2048
            for i in range(len(t) - 1):
                w = max(1, round(thick * (1 - .8 * (t[i] / end) ** 5)))
                line = [((lock + x[i]) * wide, t[i] * s), ((lock + x[i + 1]) * wide, t[i + 1] * s)]
                for pen, value in zip(pens, (tone, level, 255)):
                    pen.line(line, fill=value, width=w)
    layers = [np.asarray(i.resize((size, size), Image.BOX)).astype(float) for i in (shade, depth, cover)]
    return Image.fromarray(np.stack([layers[0], layers[1], np.zeros((size, size)), layers[2]], 2).astype(np.uint8), 'RGBA')


def scalp_edge(p, head):
    """Signed height above the hairline, in metres, for points on the head."""
    q = p - head
    x, y, z = np.abs(q[..., 0]), q[..., 1], q[..., 2]
    front = smooth(.045, .085, z)
    brow = .110 - .012 * smooth(.028, .058, x)
    temple = smooth(.045, .068, x) * smooth(.0, .035, z)
    line = -.020 + .060 * smooth(-.062, -.020, z)
    line = line + (brow - line) * front
    line = np.maximum(line, .086 * temple * smooth(.090, .050, z))
    # Sideburn just ahead of the ear.
    burn = smooth(.034, .004, np.abs(z - .018)) * smooth(.050, .066, x)
    return y - (line * (1 - burn) + .046 * burn)


def unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)


class Ground:
    """Nearest surface point and normal of a cloud of points."""

    def __init__(self, surface, normal):
        self.surface, self.normal, self.tree = surface, normal, cKDTree(surface)

    def __call__(self, p, k=5):
        d, i = self.tree.query(p, k=k)
        w = 1 / (d + .0015)
        w /= w.sum(-1, keepdims=True)
        return (self.surface[i] * w[..., None]).sum(-2), unit((self.normal[i] * w[..., None]).sum(-2))


class Drape:
    """Neck, collar and shoulders as one smooth bell, which the lower half of the hair lies on."""
    AXIS = -.022  # behind the head joint

    def __init__(self, points, head):
        self.head = head
        q = points - head - [0, 0, self.AXIS]
        angle, radius = np.arctan2(q[:, 0], q[:, 2]), np.hypot(q[:, 0], q[:, 2])
        grid = np.full((26, 48), .05)
        row, column = np.round(-q[:, 1] / .0075).astype(int), np.floor((angle + np.pi) / (2 * np.pi) * 48).astype(int) % 48
        inside = (row >= 0) & (row < 26) & (radius < .16)
        np.maximum.at(grid, (row[inside], column[inside]), radius[inside])
        # It only widens downward, and gently, so nothing hanging on it has to turn a corner.
        grid = gaussian_filter(np.maximum.accumulate(grid, 0), (1.4, 1.6), mode=('nearest', 'wrap'))
        for k in range(24, -1, -1):
            grid[k] = np.maximum(grid[k], grid[k + 1] - .0075)
        self.grid = gaussian_filter(grid, (1, 1), mode=('nearest', 'wrap'))

    def clear(self, p, gap):
        """Moves points straight out from the neck until they lie on the bell. Returns them and how far they went."""
        q = p - self.head - [0, 0, self.AXIS]
        angle, radius = np.arctan2(q[..., 0], q[..., 2]), np.maximum(np.hypot(q[..., 0], q[..., 2]), 1e-4)
        at = np.stack([np.clip(-q[..., 1] / .0075, 0, 25), (angle + np.pi) / (2 * np.pi) * 48 - .5])
        least = map_coordinates(self.grid, at, order=1, mode='grid-wrap') + gap
        push = np.clip(least - radius, 0, None) * smooth(-.030, -.055, q[..., 1])
        return p + q * [1, 0, 1] / radius[..., None] * push[..., None], push


def comb(root, out, head, whole, drape, rng, loose=0.):
    """Lay locks from their roots: away from the parting, back over the ears, then down along the neck.

    They follow the skull closely, so the head keeps its own shape. Returns paths that end at the shoulders."""
    q = root - head
    part = .016  # to his left
    # The parting ends at the crown; behind it the hair falls as one.
    split = smooth(-.035, .015, q[:, 2])
    side = np.where(q[:, 0] > part, 1., -1.) * split + np.clip(q[:, 0] / .05, -1, 1) * (1 - split)
    front = smooth(.0, .080, q[:, 2])
    steps, step = 130, .0045
    # Layers: some locks stop well above the longest.
    stop = -.182 + .034 * front + rng.uniform(0, 1, len(q)) ** 2 * loose
    point = root - out * .001
    crown = smooth(.085, .135, q[:, 1])
    direction = unit(out * (.12 + .75 * front * crown)[:, None] + np.stack([side * .8, np.full(len(q), -.2), -.35 - .9 * front], 1))
    path, alive = [point], np.ones(len(q), bool)
    for i in range(1, steps + 1):
        at = point - head
        x, y, z = at.T
        low = smooth(.075, .0, y)
        # Forward of the ear, the hair is swept back before it may fall.
        before = smooth(-.022, .022, z) * smooth(-.075, .0, y)
        ring = np.hypot(x, z + .022)
        # Under the ears it turns in to the neck, and spreads again where it meets the shoulders.
        inward = np.clip((ring - .076) / .030, 0, 1) * low * smooth(-.110, -.070, y)
        goal = np.stack([
            side * (1 - smooth(.030, .075, np.abs(x))) * .55 * (1 - low) - x / np.maximum(ring, .01) * inward * .55,
            -.75 - .55 * low + before * .35 * (1 - low),
            -before * 1.65 - .30 * (1 - low) - (z + .022) / np.maximum(ring, .01) * inward * .55], 1)
        direction = unit(direction + goal * .20)
        moved = point + direction * step
        base, normal = whole(moved, 4)
        depth = np.einsum('ij,ij->i', moved - base, normal)
        t = i * step
        floor = .0025 + (.0050 + .0060 * crown) * smooth(.0, .07, t) + .003 * low
        push = np.clip(floor - depth, 0, None)[:, None]
        # On the skull it neither floats nor flies off at a tangent.
        pull = np.clip(depth - floor - .0025 - .010 * front * smooth(.12, .02, t), 0, .004)[:, None] * (1 - low)[:, None] * .6
        moved = drape.clear(moved + normal * (push - pull), .004)[0]
        direction = unit(moved - point)
        alive = alive & (y > stop)
        point = np.where(alive[:, None], moved, point)
        path.append(point)
    return np.stack(path, 1)


def resample(path, count, share=None):
    """Points along each path, evenly spaced unless told where."""
    size = np.linalg.norm(np.diff(path, axis=1), axis=2)
    along = np.concatenate([np.zeros((len(path), 1)), np.cumsum(size, 1)], 1)
    result = np.zeros((len(path), count, 3))
    for i in range(len(path)):
        s = along[i, -1] * (np.linspace(0, 1, count) if share is None else share)
        for k in range(3):
            result[i, :, k] = np.interp(s, along[i], path[i, :, k])
    return result


def grow(surface, normal, head, around, below, count=3000, seed=8):
    """`around` is (points, normals) of the head and neck, `below` the points of the cloth under the hair. Returns the card mesh and the guides."""
    rng = np.random.default_rng(seed)
    scalp, whole = Ground(surface, normal), Ground(*around)
    drape = Drape(np.concatenate([around[0], below]), head)
    center = head + [0, .075, .010]

    def scatter(total, jitter):
        golden = np.pi * (3 - np.sqrt(5))
        i = np.arange(total) + .5
        up = 1 - 2 * i / total
        ring = np.sqrt(1 - up * up)
        ray = np.stack([ring * np.cos(i * golden), up, ring * np.sin(i * golden)], 1) + rng.normal(0, jitter, (total, 3))
        root, out = scalp(center + unit(ray) * .105)
        return root, out, scalp_edge(root, head)

    # Guides, spread evenly over the scalp.
    root, out, edge = scatter(9000, 0)
    pool = np.where(edge > .001)[0]
    chosen = [pool[0]]
    distance = np.full(len(pool), 9.)
    while len(chosen) < GUIDES:
        distance = np.minimum(distance, np.linalg.norm(root[pool] - root[chosen[-1]], axis=1))
        chosen.append(pool[distance.argmax()])
    groot, gout = root[chosen], out[chosen]
    guides = resample(comb(groot, gout, head, whole, drape, rng), NODES)

    root, out, edge = scatter(count * 2, .015)
    keep = edge > rng.uniform(-.001, .006, len(edge))
    root, out, edge = root[keep], out[keep], edge[keep]
    # Close ranks along the parting.
    off = root[:, 0] - head[0] - .016
    root[:, 0] -= off * .75 * np.exp(-(off / .010) ** 2) * smooth(-.035, .015, root[:, 2] - head[2])
    n = len(root)
    q = root - head
    # In front of the crown, a card only follows guides on its own side of the parting.
    part = .016
    apart = lambda r: np.sign(r[:, 0] - head[0] - part) * .06 * smooth(-.035, .015, r[:, 2] - head[2])
    reach = lambda r: np.concatenate([r, apart(r)[:, None]], 1)
    d, near = cKDTree(reach(groot)).query(reach(root), k=3)
    share = 1 / (d + .004) ** 1.5
    share /= share.sum(1, keepdims=True)

    fine = comb(root, out, head, whole, drape, rng, .070)
        # Closer together over the curve of the head.
    t = np.linspace(0, 1, STEPS) ** 1.2
    spine = resample(fine, STEPS, t)
    # Locks: neighbours gather and wave together, more toward the ends.
    seeds = root[rng.choice(n, 210, replace=False)]
    clump = cKDTree(reach(seeds)).query(reach(root))[1]
    middle = np.zeros((len(seeds), STEPS, 3))
    np.add.at(middle, clump, spine)
    middle /= np.maximum(np.bincount(clump, minlength=len(seeds)), 1)[:, None, None]
    gather = .38 * smooth(.15, .95, t)[None, :, None]
    spine = spine * (1 - gather) + middle[clump] * gather
    phase = rng.uniform(0, 6.28, (len(seeds), 3))[clump] + rng.normal(0, .3, (n, 3))
    speed = rng.uniform(5.5, 9.5, len(seeds))[clump]
    wave = .0125 * smooth(.20, .75, t)[None, :, None] * np.sin(speed[:, None, None] * t[None, :, None] + phase[:, None])
    spine = spine + wave + rng.normal(0, .0030, (n, 1, 3)) * smooth(0, .5, t)[None, :, None]
    flat = spine.reshape(-1, 3)
    base, away = whole(flat, 4)
    depth = np.einsum('ij,ij->i', flat - base, away)
    layer = (.0018 + .0050 * rng.random(n))[:, None] * smooth(-.05, .20, t)[None]
    flat = flat + away * np.clip(layer.reshape(-1) - depth, 0, None)[:, None]
    flat = drape.clear(flat, (.002 + .010 * rng.random(n))[:, None].repeat(STEPS, 1).reshape(-1))[0]
    spine = flat.reshape(spine.shape)

    tangent = unit(np.gradient(spine, axis=1))
    outward = whole(flat, 6)[1].reshape(spine.shape)
    free = smooth(.02, .06, np.linalg.norm(flat - base, axis=1)).reshape(n, STEPS, 1)
    axis = head + [0, .03, -.005]
    around_ = unit((spine - axis) * [1, .15, 1])
    outward = unit(outward * (1 - free) + around_ * free)
    across = unit(np.cross(tangent, outward))
    twist = (rng.normal(0, .30, n)[:, None] + rng.normal(0, .35, n)[:, None] * t[None])[..., None]
    facing = np.cross(across, tangent)
    across = across * np.cos(twist) + facing * np.sin(twist)
    half = rng.uniform(.0045, .0085, n)[:, None, None] * (.50 + .50 * smooth(0, .16, t))[None, :, None] * (.72 + .5 * np.sin(np.pi * np.minimum(t * 1.15, 1)) - .28 * t ** 3)[None, :, None]
    # Along the hairline each card starts as a thin wisp, or its square end shows.
    thin = 1 - smooth(.016, .002, edge)[:, None] * smooth(.45, .0, t)[None] * .78
    half = half * thin[..., None]
    sides = np.stack([spine - across * half, spine + across * half], 2)
    shade = np.cross(across, tangent)
    shade *= np.sign(np.einsum('ijk,ijk->ij', shade, outward))[..., None]
    shade = unit(shade * .45 + outward * .85)

    # Where the three guides would put each point, so the game can move it with them.
    # A short card follows the upper part of longer guides.
    size = lambda a: np.linalg.norm(np.diff(a, axis=1), axis=2).sum(1)
    follow = t[None] * np.minimum(1, size(spine) / (size(guides)[near] * share).sum(1))[:, None]
    s = follow * (NODES - 1)
    low = np.minimum(s.astype(int), NODES - 2)
    over = (s - low)[:, None, :, None]
    pick = near[:, :, None], low[:, None]
    carried = ((guides[pick] * (1 - over) + guides[pick[0], pick[1] + 1] * over) * share[:, :, None, None]).sum(1)
    lean = unit(np.gradient(carried, axis=1))
    two = lambda a: np.repeat(a[:, :, None], 2, 2).reshape(-1, a.shape[-1])
    position = sides.reshape(-1, 3)
    lock = np.where(edge < .010, rng.integers(LOCKS - 2, LOCKS, n), rng.integers(0, LOCKS - 2, n))
    lock = np.where(rng.random(n) < .07, rng.integers(LOCKS - 2, LOCKS, n), lock)
    flip = rng.random(n) < .5
    u = np.stack([lock + np.where(flip, .98, .02), lock + np.where(flip, .02, .98)], 1) / LOCKS
    uv = np.zeros((n, STEPS, 2, 2))
    uv[..., 0], uv[..., 1] = u[:, None], t[None, :, None]
    strand = np.zeros((n, STEPS, 2, 4))
    strand[..., 0] = follow[:, :, None]
    strand[..., 1] = rng.random(n)[:, None, None]
    # How deep in the mass each point lies: the inner layers are shaded by the outer ones.
    height = np.linalg.norm(flat - base, axis=1).reshape(n, STEPS)
    tree = cKDTree(flat)
    crowd = np.array([len(c) for c in tree.query_ball_point(flat[::1] + outward.reshape(-1, 3) * .012, .012, workers=-1)]).reshape(n, STEPS)
    strand[..., 2] = np.exp(-crowd / 34.)[..., None]
    strand[..., 3] = height[..., None] * 8
    a = (np.arange(n)[:, None] * STEPS + np.arange(STEPS - 1)[None]).ravel() * 2
    triangles = np.stack([np.stack([a, a + 1, a + 3], 1), np.stack([a, a + 3, a + 2], 1)], 1).reshape(-1, 3)
    # A card far from its guides would swing on a long arm and stick out.
    good = np.linalg.norm(spine - carried, axis=2).max(1) < .042
    print('hair cards', n, 'left out', (~good).sum())
    triangles = triangles[np.repeat(good, (STEPS - 1) * 2)]
    guide = np.concatenate([near, np.zeros((n, 1))], 1)[:, None, None].repeat(STEPS, 1).repeat(2, 2)
    guide[..., 3] = follow[:, :, None]
    mix = share[:, None, None].repeat(STEPS, 1).repeat(2, 2)
    return dict(v=position, n=two(shade), triangles=triangles, uv=uv.reshape(-1, 2), strand=strand.reshape(-1, 4), along=two(tangent),
                lean=two(lean), offset=(sides - carried[:, :, None]).reshape(-1, 3), guide=guide.reshape(-1, 4), mix=mix.reshape(-1, 3)), guides
