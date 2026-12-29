"""Harem pants: a gathered waistband, two very full legs that part at a low crotch, and snug cuffs.

The game simulates a coarse cage of cloth (src/flyer/pants.js) and draws a fine mesh over it. This file
lays the cage out on the straight standing pose, and paints the gathers that are too fine for the cage.
"""
import numpy as np
from PIL import Image

from body import BONES, smooth

COLUMNS = 20  # cage cells round each leg: center front, outside, center back
CROTCH = 7  # the row where the front and back seams meet
FINE = 5  # drawn cells per cage cell
# Row by row: height, half width and half depth of both hips, center depth, how far the legs have parted;
# then the leg's own center (out, ahead) and half width and depth.
WAIST = 3  # rows held by the waistband
CUFF = 2  # rows held by the cuff
LEG = np.array([
    # height  hip a  hip b  hip z  parted  out    ahead  wide  deep
    [.876,    .222,  .152,  .012,  .00,    .122,  .012,  .118, .140],
    [.838,    .252,  .178,  .010,  .05,    .132,  .012,  .130, .158],
    [.786,    .272,  .190,  .008,  .18,    .142,  .012,  .138, .172],
    [.730,    .280,  .196,  .006,  .48,    .146,  .012,  .142, .178],
    [.655,    .286,  .196,  .004,  1.0,    .146,  .012,  .144, .180],
    [.590,    0,     0,     0,     1.0,    .148,  .012,  .143, .178],
    [.520,    0,     0,     0,     1.0,    .148,  .010,  .141, .174],
    [.450,    0,     0,     0,     1.0,    .146,  .006,  .138, .168],
    [.380,    0,     0,     0,     1.0,    .143,  .002,  .134, .160],
    [.312,    0,     0,     0,     1.0,    .139,  -.002, .128, .150],
    [.248,    0,     0,     0,     1.0,    .134,  -.004, .118, .138],
    [.192,    0,     0,     0,     1.0,    .128,  -.004, .104, .120],
    [.150,    0,     0,     0,     1.0,    .122,  -.004, .084, .096],
    [.136,    0,     0,     0,     1.0,    .118,  -.004, .066, .074],
])
WAIST_ROWS = (.985, .935, .906)  # the shirt's hem hangs just over the last one
CUFF_ROWS = (.152, .100)
ROWS = WAIST + len(LEG) + CUFF


def outline(points, center, angles, gap, inner=False):
    """Half width of a cloud of points seen from its middle, as a smooth ring: its outside, or its `inner` side."""
    q = points - center
    a = np.arctan2(q[:, 0], q[:, 1])
    r = np.linalg.norm(q, axis=1)
    out = np.zeros(len(angles))
    for i, angle in enumerate(angles):
        d = np.abs((a - angle + np.pi) % (2 * np.pi) - np.pi)
        near = d < (.12 if inner else .30)
        out[i] = np.nan if not near.any() else np.quantile(r[near], .4) if inner else (r[near] * np.cos(d[near] * .6)).max()
    ok = ~np.isnan(out)
    out = np.interp(angles, angles[ok], out[ok], period=2 * np.pi)
    for _ in range(2):
        out = (np.roll(out, 1) + 2 * out + np.roll(out, -1)) / 4
    return out + gap


def cage(standing, shoes, shirt, joints):
    """Points [leg, row, column] on the standing pose. `standing` and `shoes` are clouds the cuffs have to clear;
    the waistband sits just inside the `shirt`."""
    out = np.zeros((2, ROWS, COLUMNS + 1, 3))
    c = np.linspace(0, 1, COLUMNS + 1)
    ring = np.linspace(-np.pi, np.pi, 73)[:-1]
    round_hips = np.pi * c  # 0 ahead, pi behind
    # Round a leg the first column is the inseam; from there ahead, outside, behind and back.
    round_leg = -np.pi / 2 + 2 * np.pi * c
    left = np.zeros((ROWS, COLUMNS + 1, 3))
    for row, (y, gap) in enumerate(zip(WAIST_ROWS, (-.012, -.012, -.010))):
        slab = shirt[np.abs(shirt[:, 1] - max(y, shirt[:, 1].min() + .006)) < .010]
        r = outline(slab[:, [0, 2]], np.array([0, .012]), ring, gap, True)
        r = (r + r[(-np.arange(72)) % 72]) / 2  # both sides alike
        r = np.interp(round_hips, ring, r, period=2 * np.pi)
        left[row] = np.stack([r * np.sin(round_hips), np.full(len(c), y), .012 + r * np.cos(round_hips)], 1)
    for k, (y, a, b, z, parted, cx, cz, wide, deep) in enumerate(LEG):
        leg = np.stack([cx + wide * np.sin(round_leg), np.full(len(c), y), cz + deep * np.cos(round_leg)], 1)
        hip = np.stack([a * np.sin(round_hips), np.full(len(c), y), z + b * np.cos(round_hips)], 1)
        left[WAIST + k] = hip * (1 - parted) + leg * parted
        # The seams hang lower than the sides of the hips.
        left[WAIST + k, :, 1] -= .035 * parted * (1 - parted) * 4 * np.cos(np.pi * c) ** 4
    ankle = joints['foot_l']
    for k, (y, gap) in enumerate(zip(CUFF_ROWS, (.008, .006))):
        near = np.concatenate([standing, shoes])
        slab = near[(np.abs(near[:, 1] - y) < .018) & (near[:, 0] > .02) & (near[:, 0] < .24)]
        middle = np.array([ankle[0], ankle[2] - .008])
        r = np.interp(round_leg, ring, outline(slab[:, [0, 2]], middle, ring, gap), period=2 * np.pi)
        left[ROWS - CUFF + k] = np.stack([middle[0] + r * np.sin(round_leg), np.full(len(c), y), middle[1] + r * np.cos(round_leg)], 1)
    left[:CROTCH + 1, [0, -1], 0] = 0
    middle = left[CROTCH, [0, -1]].mean(0)
    left[CROTCH, [0, -1]] = middle
    out[0], out[1] = left, left * [-1, 1, 1]
    return out


def weights(points):
    """How the bones carry each point, for places held by the body and for a pose without simulation."""
    p = points.reshape(-1, 3)
    w = np.zeros((len(p), len(BONES)))
    left = smooth(-.10, .10, p[:, 0])
    row = np.tile(np.repeat(np.arange(ROWS), COLUMNS + 1), 2)
    hip = smooth(.80, .955, p[:, 1])
    shin = smooth(.60, .45, p[:, 1])
    foot = (row == ROWS - 1) * .30
    side = np.repeat([1., 0.], ROWS * (COLUMNS + 1))
    low = smooth(.66, .60, p[:, 1])
    left = left * (1 - low) + side * low
    w[:, BONES.index('pelvis')] = hip
    for s, share in (('l', left), ('r', 1 - left)):
        leg = (1 - hip) * share
        w[:, BONES.index(f'thigh_{s}')] = leg * (1 - shin)
        w[:, BONES.index(f'calf_{s}')] = leg * shin * (1 - foot)
        w[:, BONES.index(f'foot_{s}')] = leg * shin * foot
    return w


# --- Gathers ------------------------------------------------------------------

def value_noise(u, v, seed, wrap):
    """Smooth noise in 0..1; `wrap` cells round the leg."""
    rng = np.random.default_rng(seed)
    table = rng.random((512, wrap + 1))
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    f, g = u - i, v - j
    f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
    at = lambda a, b: table[(j + b) % 512, np.clip(i + a, 0, wrap)]
    return (at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g


def gathers(u, d, whole):
    """Height of the cloth off the cage in metres. u: 0..1 round the leg, d: metres of cloth below the waistband."""
    up = whole - d  # metres above the cuff
    height = np.zeros_like(u)

    def family(count, seed, size, wander):
        # Each pleat has its own depth, length and drift.
        drift = (value_noise(u * 7, d * 3.2 + 9, seed + 1, 7) - .5) * wander + (value_noise(u * 3, d * 1.3 + 3, seed + 2, 3) - .5) * wander * 2
        phase = (u + drift) * count
        ridge = np.sqrt(np.sin(np.pi * phase) ** 2 + .025)  # broad tops, narrow valleys
        own = .10 + 1.8 * value_noise((u + drift) * count, d * 5 + 20, seed + 3, count + 8)
        return (ridge - .66) * size * own

    body = smooth(-.004, .030, d) * smooth(-.004, .030, up)
    fall = lambda x, reach: np.exp(-np.clip(x, 0, None) / reach)
    height += family(31, 11, .0085, .034) * fall(d, .085) * body
    height += family(17, 21, .0130, .075) * (fall(d, .26) * smooth(.0, .07, d)) * body
    height += family(9, 31, .0125, .13) * (fall(d, .60) * smooth(.05, .25, d)) * body
    height += family(28, 41, .0085, .024) * fall(up, .070) * body
    height += family(14, 51, .0125, .070) * (fall(up, .20) * smooth(.0, .06, up)) * body
    # Soft pulls across the leg, longer than they are wide.
    slant = value_noise(u * 9 + 0 * d, d * 9 + u * 4, 61, 9) - .5 + .5 * (value_noise(u * 20, d * 22 + u * 9, 62, 20) - .5)
    height += .0075 * slant * body
    # Crumpling: small sharp creases that cross at all angles.
    for turn, seed in ((.9, 81), (-1.3, 82)):
        crease = value_noise(u * 26, d * 24 + turn * u * 22 + 60, seed, 26)
        height += .0026 * (np.abs(crease - .5) - .22) * body
    # The seams lie flat between the gathers, so that both edges meet.
    height *= smooth(0, .022, np.minimum(u, 1 - u))
    # Shirring in the waistband and the cuff: fine gathers held by rows of elastic.
    band = smooth(.004, -.004, d) + smooth(.004, -.004, up)
    fine = np.sqrt(np.sin(np.pi * (u + .006 * (value_noise(u * 30, d * 30 + 40, 71, 30) - .5)) * 52) ** 2 + .04) - .66
    inside = np.where(d < 0, -d, np.clip(-up, 0, None))
    elastic = .5 - .5 * np.cos(2 * np.pi * inside / .0115)
    height += band * (fine * .0022 * (.35 + .65 * elastic) + .0011 * elastic)
    return height


def lengths(points):
    """Metres of cloth from the bottom of the waistband to each row, along the middle of the outside."""
    step = np.linalg.norm(np.diff(points[0], axis=0), axis=2).mean(1)
    d = np.r_[0, np.cumsum(step)]
    d -= d[WAIST - 1]
    return d, d[ROWS - CUFF]


def picture(points, size=2048):
    """Slopes of the gathers round (red) and down (green) the leg per unit of u and v, and how open each spot is (blue)."""
    d, whole = lengths(points)
    u, v = np.meshgrid((np.arange(size) + .5) / size, (np.arange(size) + .5) / size)
    h = gathers(u, np.interp(v * (ROWS - 1), np.arange(ROWS), d), whole)
    down, across = np.gradient(h, 1 / size)
    from scipy.ndimage import gaussian_filter
    sink = np.zeros_like(h)
    for wide in (10, 26):
        sink += np.clip(gaussian_filter(h, (wide, wide)) - h, 0, None)
    open_ = np.exp(-sink / .0040)
    return Image.fromarray((np.clip(np.stack([across / (2 * SLOPE) + .5, down / (2 * SLOPE) + .5, open_], 2), 0, 1) * 255).round().astype(np.uint8))


SLOPE = 1.2  # the steepest slope the picture holds


def catmull(t):
    t2, t3 = t * t, t * t * t
    return np.stack([(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2], -1)


def padded(points):
    """The cage with the cloth across each seam beside it, so that curves run on through the seams."""
    legs, rows, columns, depth = points.shape
    wide = np.zeros((legs, rows, columns + 2, depth))
    wide[:, :, 1:-1] = points
    for row in range(rows):
        if row <= CROTCH:
            wide[:, row, 0], wide[:, row, -1] = points[::-1, row, 1], points[::-1, row, -2]
        else:
            wide[:, row, 0], wide[:, row, -1] = points[:, row, -2], points[:, row, 1]
    first, last = 2 * wide[:, :1] - wide[:, 1:2], 2 * wide[:, -1:] - wide[:, -2:-1]
    return np.concatenate([first, wide, last], 1)


def surface(points, columns, rows):
    """The cage's points, or anything else it carries, between its corners: for each leg."""
    net = padded(points)
    c, r = np.minimum(columns.astype(int), COLUMNS - 1), np.minimum(rows.astype(int), ROWS - 2)
    a, b = catmull(columns - c), catmull(rows - r)
    return sum(net[:, r + j][:, np.arange(len(c)), c + i] * (a[:, i] * b[:, j])[None, :, None] for i in range(4) for j in range(4))


def mesh(points):
    """The drawn cloth: standing points, uv, triangles, cage coordinates (column, row, leg, height off the cage)."""
    wide, tall = COLUMNS * FINE + 1, (ROWS - 1) * FINE + 1
    r, c = np.meshgrid(np.arange(tall) / FINE, np.arange(wide) / FINE, indexing='ij')
    r, c = r.ravel(), c.ravel()
    p = surface(points, c, r)
    e = 1e-3
    along = surface(points, np.clip(c + e, 0, COLUMNS), r) - surface(points, np.clip(c - e, 0, COLUMNS), r)
    down = surface(points, c, np.clip(r + e, 0, ROWS - 1)) - surface(points, c, np.clip(r - e, 0, ROWS - 1))
    n = np.cross(down, along)
    n[1] *= -1
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    d, whole = lengths(points)
    h = gathers(c / COLUMNS, np.interp(r, np.arange(ROWS), d), whole)
    # The two edges of each leg meet, so they rise together.
    h = h.reshape(tall, wide)
    h[:, [0, -1]] = h[:, [0, -1]].mean(1, keepdims=True)
    h = h.ravel()
    i = (np.arange(tall - 1)[:, None] * wide + np.arange(wide - 1)).ravel()
    one = np.concatenate([np.stack([i, i + wide, i + 1], 1), np.stack([i + 1, i + wide, i + wide + 1], 1)])
    size = wide * tall
    uv = np.stack([c / COLUMNS, r / (ROWS - 1)], 1)
    return dict(p=(p + n * h[None, :, None]).reshape(-1, 3), n=n.reshape(-1, 3), uv=np.concatenate([uv, uv]),
                triangles=np.concatenate([one, one[:, ::-1] + size]),
                cage=np.concatenate([np.stack([c, r, np.full(size, leg), h], 1) for leg in (0, 1)]))
