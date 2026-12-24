"""Strand hair: a painted atlas of hair locks, and thousands of cards that carry them."""
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

from body import smooth

LOCKS = 8
STEPS = 7  # points along each card


def paint_locks(size=1024, seed=4):
    """RGBA atlas. Red: strand brightness. Green: strand depth in the lock. Alpha: coverage. Roots at the top."""
    rng = np.random.default_rng(seed)
    over = 2
    s = size * over
    shade, depth, cover = [Image.new('L', (s, s), v) for v in (110, 0, 0)]
    pens = [ImageDraw.Draw(i) for i in (shade, depth, cover)]
    wide = s / LOCKS
    for lock in range(LOCKS):
        count = int(rng.uniform(46, 62)) if lock < LOCKS - 2 else 20
        gather = rng.uniform(.25, .7)
        bend = rng.uniform(-.10, .10)
        for strand in range(count):
            u = rng.uniform(.10, .90)
            end = rng.uniform(.62, .985) if rng.random() < .8 else rng.uniform(.35, .7)
            goal = .5 + (u - .5) * (1 - gather) + rng.normal(0, .05)
            phase, wave = rng.uniform(0, 6.28), rng.uniform(.004, .022)
            t = np.linspace(0, end, 44)
            x = u + (goal - u) * t ** 1.5 + bend * t * t + wave * np.sin(phase + t * rng.uniform(4, 9)) * t
            x = np.clip(x, .04, .96)
            tone = int(np.clip(rng.normal(128, 46), 30, 245))
            level = int(60 + 195 * strand / count)
            thick = rng.uniform(2.2, 4.4) * over / 2 * size / 1024
            for i in range(len(t) - 1):
                w = max(1, round(thick * (1 - .75 * (t[i] / end) ** 3)))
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
    brow = .111 - .010 * smooth(.03, .055, x)
    temple = smooth(.045, .068, x) * smooth(.0, .035, z)
    line = -.014 + .054 * smooth(-.062, -.020, z)
    line = line + (brow - line) * front
    line = np.maximum(line, .086 * temple * (z < .07))
    # Sideburn just ahead of the ear.
    burn = smooth(.016, .0, np.abs(z - .032)) * smooth(.055, .064, x)
    return y - (line * (1 - burn) + .034 * burn)


def grow(surface, normal, head, count=4000, seed=8):
    """Cards rooted on the scalp. Returns positions, normals, triangles, uv, and (tip, seed, height, loose)."""
    rng = np.random.default_rng(seed)
    tree = cKDTree(surface)

    def ground(p, k=5):
        d, i = tree.query(p, k=k)
        w = 1 / (d + .0015)
        w /= w.sum(-1, keepdims=True)
        n = (normal[i] * w[..., None]).sum(-2)
        return (surface[i] * w[..., None]).sum(-2), n / np.linalg.norm(n, axis=-1, keepdims=True)

    center = head + [0, .075, .010]
    golden = np.pi * (3 - np.sqrt(5))
    i = np.arange(count * 2) + .5
    up = 1 - 2 * i / len(i)
    ring = np.sqrt(1 - up * up)
    ray = np.stack([ring * np.cos(i * golden), up, ring * np.sin(i * golden)], 1)
    ray += rng.normal(0, .015, ray.shape)
    root, out = ground(center + ray / np.linalg.norm(ray, axis=1, keepdims=True) * .105)
    edge = scalp_edge(root, head)
    keep = edge > rng.uniform(-.002, .007, len(edge))
    root, out, edge = root[keep], out[keep], edge[keep]
    q = root - head
    n = len(root)
    # A grown-out crop: long on top and swept forward and to his left, short at the sides.
    top = smooth(.105, .150, q[:, 1])
    fringe = top * smooth(.030, .085, q[:, 2])
    side = np.sign(q[:, 0]) * smooth(.01, .05, np.abs(q[:, 0]))
    length = .020 + .044 * top + .020 * fringe + .012 * smooth(.0, .05, edge) * smooth(.02, -.04, q[:, 2])
    length *= rng.uniform(.75, 1.2, n) * (.45 + .55 * smooth(0, .022, edge))
    sweep = np.stack([.55 * top + .10 * side, -.75 * (1 - top) - .10 * fringe, -.50 * (1 - top) + top * (.45 + .45 * fringe)], 1)
    # Clumps: neighbours lean the same way.
    seeds = root[rng.choice(n, 150, replace=False)]
    clump = cKDTree(seeds).query(root)[1]
    lean = rng.normal(0, 1, (len(seeds), 3))[clump] * .34 + rng.normal(0, .16, (n, 3))
    sweep = sweep + lean * (.35 + .65 * top)[:, None]
    sweep -= out * np.einsum('ij,ij->i', sweep, out)[:, None]
    sweep /= np.linalg.norm(sweep, axis=1, keepdims=True)
    lift = .22 + .62 * top + .16 * fringe + rng.normal(0, .10, n) + rng.normal(0, .12, len(seeds))[clump] * top
    steps = STEPS
    point = root - out * .0015
    spine = [point]
    direction = out * lift[:, None] + sweep * (1 - .55 * lift)[:, None]
    direction /= np.linalg.norm(direction, axis=1, keepdims=True)
    curl = rng.normal(0, .10, (n, 3)) + rng.normal(0, .16, (len(seeds), 3))[clump]
    for step in range(steps - 1):
        direction = direction + sweep * .22 + curl * .30 + np.array([0, -.10, 0])
        direction /= np.linalg.norm(direction, axis=1, keepdims=True)
        point = point + direction * (length / (steps - 1))[:, None]
        base, away = ground(point, 4)
        depth = np.einsum('ij,ij->i', point - base, away)
        floor = .0025 + .0035 * (step + 1) / steps
        point = point + away * np.clip(floor - depth, 0, None)[:, None]
        spine.append(point)
    spine = np.stack(spine, 1)
    tangent = np.gradient(spine, axis=1)
    tangent /= np.linalg.norm(tangent, axis=2, keepdims=True)
    across = np.cross(tangent, out[:, None])
    across /= np.maximum(np.linalg.norm(across, axis=2, keepdims=True), 1e-6)
    twist = rng.normal(0, .45, n)[:, None, None]
    facing = np.cross(across, tangent)
    across = across * np.cos(twist) + facing * np.sin(twist)
    t = np.linspace(0, 1, steps)
    half = (rng.uniform(.0036, .0066, n) * (.75 + .5 * top))[:, None, None] * (1 - .35 * t[None, :, None])
    sides = np.stack([spine - across * half, spine + across * half], 2)
    round_ = spine - (center + [0, .01, 0])
    round_ /= np.linalg.norm(round_, axis=2, keepdims=True)
    shade = np.cross(across, tangent)
    shade *= np.sign(np.einsum('ijk,ijk->ij', shade, round_))[..., None]
    shade = shade * .55 + round_ * .75
    shade /= np.linalg.norm(shade, axis=2, keepdims=True)
    position = sides.reshape(-1, 3)
    normals = np.repeat(shade[:, :, None], 2, 2).reshape(-1, 3)
    lock = rng.integers(0, LOCKS - 2, n)
    lock = np.where(edge < .012, rng.integers(LOCKS - 2, LOCKS, n), lock)
    flip = rng.random(n) < .5
    u = np.stack([lock + np.where(flip, .97, .03), lock + np.where(flip, .03, .97)], 1) / LOCKS
    uv = np.zeros((n, steps, 2, 2))
    uv[..., 0] = u[:, None]
    uv[..., 1] = t[None, :, None]
    strand = np.zeros((n, steps, 2, 4))
    strand[..., 0] = t[None, :, None]
    strand[..., 1] = rng.random(n)[:, None, None]
    strand[..., 2] = np.linalg.norm(spine - ground(spine.reshape(-1, 3))[0].reshape(spine.shape), axis=2)[..., None] / .03
    strand[..., 3] = (t[None] ** 1.6 * length[:, None] / .06)[..., None]
    a = (np.arange(n)[:, None] * steps + np.arange(steps - 1)[None]).ravel() * 2
    triangles = np.stack([np.stack([a, a + 1, a + 3], 1), np.stack([a, a + 3, a + 2], 1)], 1).reshape(-1, 3)
    along = np.repeat(tangent[:, :, None], 2, 2).reshape(-1, 3)
    return position, normals, triangles, uv.reshape(-1, 2), strand.reshape(-1, 4), along
