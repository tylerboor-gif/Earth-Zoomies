"""Long hair: a painted atlas of fine locks, a few dozen guide locks that the game
simulates, and thousands of cards that each follow three guides."""
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

from body import smooth

LOCKS = 8
STEPS = 13  # points along each card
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
    line = np.maximum(line, .086 * temple * (z < .07))
    # Sideburn just ahead of the ear.
    burn = smooth(.016, .0, np.abs(z - .032)) * smooth(.055, .064, x)
    return y - (line * (1 - burn) + .040 * burn)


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


def comb(root, out, head, whole, length, rng):
    """Lay locks from their roots: away from the parting, back past the ears, then straight down."""
    q = root - head
    part = .016  # to his left
    # The parting ends at the crown; behind it the hair falls as one.
    split = smooth(-.035, .015, q[:, 2])
    side = np.where(q[:, 0] > part, 1., -1.) * split + np.clip(q[:, 0] / .06, -1, 1) * (1 - split)
    away = np.clip(np.abs(q[:, 0] - part) / .07, 0, 1)
    top = smooth(.095, .150, q[:, 1])
    front = smooth(-.01, .080, q[:, 2])
    steps = 90
    step = (length / steps)[:, None]
    point = root - out * .001
    lift = (.36 * top * (1 - .45 * away) + .12)[:, None]
    back = np.stack([side * (.50 + .5 * (1 - away)) * (.35 + .65 * split), np.full(len(q), -.10), -.60 - .62 * front], 1)
    direction = unit(out * lift + back)
    path = [point]
    for i in range(1, steps + 1):
        t = i / steps
        fallen = smooth(.02, .30, t * length / .40)[:, None]
        goal = back * (1 - fallen) + np.array([0, -1.6, 0]) * (.15 + fallen)
        # Locks that start at the forehead keep clear of the face.
        goal[:, 0] += side * front * .55 * (1 - smooth(.10, .45, np.full(len(q), t)))
        direction = unit(direction + goal * .10)
        point = point + direction * step
        base, normal = whole(point, 4)
        depth = np.einsum('ij,ij->i', point - base, normal)
        floor = .003 + .006 * smooth(.0, .14, np.full(len(q), t)) + .004 * top
        push = np.clip(floor - depth, 0, None)[:, None]
        point = point + normal * push
        direction = unit(direction + normal * push / np.maximum(step, 1e-4) * .5)
        path.append(point)
    return np.stack(path, 1)


def resample(path, count):
    """Even spacing along each path."""
    size = np.linalg.norm(np.diff(path, axis=1), axis=2)
    along = np.concatenate([np.zeros((len(path), 1)), np.cumsum(size, 1)], 1)
    result = np.zeros((len(path), count, 3))
    for i in range(len(path)):
        s = np.linspace(0, along[i, -1], count)
        for k in range(3):
            result[i, :, k] = np.interp(s, along[i], path[i, :, k])
    return result


def grow(surface, normal, head, around, count=3400, seed=8):
    """`around` is (points, normals) of everything the hair lies on. Returns the card mesh and the guides."""
    rng = np.random.default_rng(seed)
    scalp, whole = Ground(surface, normal), Ground(*around)
    center = head + [0, .075, .010]

    def scatter(total, jitter):
        golden = np.pi * (3 - np.sqrt(5))
        i = np.arange(total) + .5
        up = 1 - 2 * i / total
        ring = np.sqrt(1 - up * up)
        ray = np.stack([ring * np.cos(i * golden), up, ring * np.sin(i * golden)], 1) + rng.normal(0, jitter, (total, 3))
        root, out = scalp(center + unit(ray) * .105)
        return root, out, scalp_edge(root, head)

    def lengths(root):
        q = root - head
        front = smooth(.02, .085, q[:, 2])
        # Long layers: the ends brush the shoulders, shorter around the face.
        return (.265 + (q[:, 1] - .02) * .95 - .045 * front).clip(.20, .46)

    # Guides, spread evenly over the scalp.
    root, out, edge = scatter(9000, 0)
    pool = np.where(edge > .001)[0]
    chosen = [pool[0]]
    distance = np.full(len(pool), 9.)
    while len(chosen) < GUIDES:
        distance = np.minimum(distance, np.linalg.norm(root[pool] - root[chosen[-1]], axis=1))
        chosen.append(pool[distance.argmax()])
    groot, gout = root[chosen], out[chosen]
    glength = lengths(groot)
    guides = resample(comb(groot, gout, head, whole, glength, rng), NODES)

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

    fine = comb(root, out, head, whole, lengths(root) * rng.uniform(.80, 1.10, n), rng)
    spine = resample(fine, STEPS)
    t = np.linspace(0, 1, STEPS)
    # Locks: neighbours gather and wave together, more toward the ends.
    seeds = root[rng.choice(n, 210, replace=False)]
    clump = cKDTree(reach(seeds)).query(reach(root))[1]
    middle = np.zeros((len(seeds), STEPS, 3))
    np.add.at(middle, clump, spine)
    middle /= np.maximum(np.bincount(clump, minlength=len(seeds)), 1)[:, None, None]
    gather = .42 * smooth(.15, .95, t)[None, :, None]
    spine = spine * (1 - gather) + middle[clump] * gather
    phase = rng.uniform(0, 6.28, (len(seeds), 3))[clump] + rng.normal(0, .3, (n, 3))
    speed = rng.uniform(5.5, 9.5, len(seeds))[clump]
    wave = .0125 * smooth(.12, .6, t)[None, :, None] * np.sin(speed[:, None, None] * t[None, :, None] + phase[:, None])
    spine = spine + wave + rng.normal(0, .0042, (n, 1, 3)) * smooth(0, .5, t)[None, :, None]
    flat = spine.reshape(-1, 3)
    base, away = whole(flat, 4)
    depth = np.einsum('ij,ij->i', flat - base, away)
    layer = (.0022 + .0078 * rng.random(n))[:, None] * smooth(-.05, .20, t)[None]
    flat = flat + away * np.clip(layer.reshape(-1) - depth, 0, None)[:, None]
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
    half = rng.uniform(.0055, .0105, n)[:, None, None] * (.50 + .50 * smooth(0, .16, t))[None, :, None] * (.72 + .5 * np.sin(np.pi * np.minimum(t * 1.15, 1)) - .28 * t ** 3)[None, :, None]
    sides = np.stack([spine - across * half, spine + across * half], 2)
    shade = np.cross(across, tangent)
    shade *= np.sign(np.einsum('ijk,ijk->ij', shade, outward))[..., None]
    shade = unit(shade * .45 + outward * .85)

    # Where the three guides would put each point, so the game can move it with them.
    s = t * (NODES - 1)
    low = np.minimum(s.astype(int), NODES - 2)
    along_guides = guides[:, low] * (1 - (s - low))[None, :, None] + guides[:, low + 1] * (s - low)[None, :, None]
    carried = (along_guides[near] * share[:, :, None, None]).sum(1)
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
    strand[..., 0] = t[None, :, None]
    strand[..., 1] = rng.random(n)[:, None, None]
    # How deep in the mass each point lies: the inner layers are shaded by the outer ones.
    height = np.linalg.norm(flat - base, axis=1).reshape(n, STEPS)
    tree = cKDTree(flat)
    crowd = np.array([len(c) for c in tree.query_ball_point(flat[::1] + outward.reshape(-1, 3) * .012, .012, workers=-1)]).reshape(n, STEPS)
    strand[..., 2] = np.exp(-crowd / 34.)[..., None]
    strand[..., 3] = height[..., None] * 8
    a = (np.arange(n)[:, None] * STEPS + np.arange(STEPS - 1)[None]).ravel() * 2
    triangles = np.stack([np.stack([a, a + 1, a + 3], 1), np.stack([a, a + 3, a + 2], 1)], 1).reshape(-1, 3)
    # Cards near the scalp first, so the outer ones draw over them.
    guide = np.concatenate([near, np.zeros((n, 1))], 1)[:, None, None].repeat(STEPS, 1).repeat(2, 2)
    guide[..., 3] = t[None, :, None]
    mix = share[:, None, None].repeat(STEPS, 1).repeat(2, 2)
    return dict(v=position, n=two(shade), triangles=triangles, uv=uv.reshape(-1, 2), strand=strand.reshape(-1, 4), along=two(tangent),
                lean=two(lean), offset=(sides - carried[:, :, None]).reshape(-1, 3), guide=guide.reshape(-1, 4), mix=mix.reshape(-1, 3)), guides
