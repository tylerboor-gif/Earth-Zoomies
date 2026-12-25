"""Sculpts Helios for Rhodes from the CC0 MakeHuman base mesh: the Colossus astride the harbor mouth with
his torch, and the golden charioteer of the temple. Bronze and gilded parts are separate meshes.
The Colossus is in world metres (x east, y up, z south, he faces north, feet on the 11.2 m pedestals);
the charioteer stands on y 0, faces +z and is one metre tall for every metre of 'scale' below.
Usage: python build_rhodes_figures.py <makehuman data dir> <out.glb> [folder for .npz previews] [names...]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from figure import Figure, Skin, apply, arrays, export, lathe, lock, obj, rod, sheet, store
from build_olympia_figures import blend, carve_face, gather, pleat
from sdf import fbm

FLOOR, SIZE = 11.2, 1.22
UP = np.array([0, 1., 0])
hero = [('head/head-oval', .5), ('head/head-scale-horiz-incr', .35), ('head/head-scale-vert-incr', .35), ('head/head-scale-depth-incr', .35), ('nose/nose-greek-incr', .9), ('nose/nose-hump-decr', .5), ('chin/chin-width-incr', .5), ('chin/chin-prominent-incr', .3),
        ('mouth/mouth-lowerlip-volume-incr', .7), ('mouth/mouth-upperlip-volume-incr', .5), ('mouth/mouth-scale-horiz-incr', .2), ('neck/neck-scale-horiz-incr', .8), ('neck/neck-scale-depth-incr', .7),
        ('forehead/forehead-trans-forward', .3), ('eyebrows/eyebrows-trans-forward', .7), ('torso/torso-vshape-incr', .8), ('torso/torso-muscle-pectoral-incr', .9), ('torso/torso-muscle-dorsi-incr', .7), ('torso/torso-scale-horiz-incr', .35), ('stomach/stomach-tone-incr', 1)] + \
       [(f'armslegs/{s}-{p}-muscle-incr', .7) for s in 'lr' for p in ('upperarm', 'lowerarm', 'upperleg', 'lowerleg', 'upperarm-shoulder')] + \
       [(f'eyes/{s}-eye-{t}', w) for s in 'lr' for t, w in (('scale-incr', .7), ('height2-incr', .7), ('height1-incr', .4), ('height3-incr', .4), ('bag-decr', .9))] + [(f'cheek/{s}-cheek-bones-incr', .6) for s in 'lr']


def muscle(v, n, amount=.045):
    """Deepens what is already there: hollows go in, bellies come out."""
    from scipy.spatial import cKDTree
    d, i = cKDTree(v).query(v, 40); mean = v[i].mean(1); h = ((v - mean) * n).sum(1)
    return v + n * np.clip(gaussian_smooth(h, i) * 3.2, -amount * 2, amount * 2)[:, None]
def gaussian_smooth(h, i): return h[i].mean(1)


def mane(v, n, eye, fwd, right, seed=5, wind=0.):
    """Thick wavy locks that spring up over the forehead and stream back, as on portraits of Alexander."""
    rng = np.random.default_rng(seed); rel = v - eye; f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right; crown = eye - fwd * 2.2 + UP * 3.0; skull = Skin(v, n); locks = []
    scalp = (u_ > 1.62 - 1.35 * np.clip((-f_ - .7) / 2.0, 0, 2.2)) & (np.abs(r_) < 3.4) & (f_ < .1)
    pick = []
    for i in rng.permutation(np.flatnonzero(scalp)):
        if all(((v[i] - v[j]) ** 2).sum() > .16 for j in pick): pick.append(i)
    for i in pick:
        p, d, s = v[i], v[i] - crown, np.sign(r_[i]) or 1; d[1] = 0; d /= np.linalg.norm(d) + 1e-6; front = blend(f_[i], -1.5, -.5) * blend(u_[i], .6, 1.4); low = blend(-u_[i], -1.5, .4); r1 = rng.random(3)
        way = UP * (1.25 * front - .1 * (1 - front)) + fwd * .45 * front + right * s * (.6 * front) + d * (1 - front) * (1 - .5 * low) - UP * .7 * low + right * wind * .4
        L = 1.5 + .6 * r1[0] + 1.0 * front + 2.0 * low
        path, outs = skull.strand(p, way, L, .6 + .25 * low, .9 + .35 * r1[1] + .35 * low, r1[2] * 6.3, right * (s * .55 * front + wind * .5) - UP * (1.0 * front + .3 + .5 * low), (.10, .24 + .30 * front + .30 * low * r1[0]), 15, .5 * s)
        locks.append(lock(path, outs, .30 + .08 * r1[1], .24, 3))
    return locks


def crown(v, eye, fwd, right, rays=13, long=5.6, lift=.62):
    """A band around the hair and flat, ridged rays."""
    parts = []; c = eye - fwd * 1.85 + UP * 1.9; q = np.linspace(0, 2 * np.pi, 97)[:-1]; D = np.outer(np.cos(q), fwd) + np.outer(np.sin(q), right)
    near = v[(np.abs((v - c)[:, 1]) < .5) & (np.linalg.norm(v - c, axis=1) < 4.2)]; reach = gaussian_filter1d(np.percentile((near - c) @ D.T, 97, axis=0), 6, mode='wrap') + .05
    tip = UP * (.38 * np.cos(q))[:, None]; ring = c + D * reach[:, None] + tip
    prof = [(.0, -.34), (.16, -.36), (.18, -.24), (.10, -.18), (.10, .18), (.18, .24), (.16, .36), (0, .34), (-.1, 0), (0, -.34)]
    parts.append(sheet([[ring[j] + D[j] * a + UP * b for j in range(96)] for a, b in prof], True, 0, 0))
    for i in range(rays):
        a = (i - (rays - 1) / 2) / ((rays - 1) / 2) * 1.95; j = int(round(a / (2 * np.pi) * 96)) % 96; d = D[j]; side = np.cross(UP, d); at = ring[j] + d * .08
        way = d * .95 + UP * lift; way /= np.linalg.norm(way); face = np.cross(way, side); L = long * (1 if i % 2 else .8); rows = []
        for t in np.linspace(0, 1, 10):
            w = .40 * (1 - t) ** .8 + .015; h = .20 * (1 - t) ** .8 + .012; m = at + way * L * t
            rows.append([m + side * w * x + face * h * y for x, y in ((-1, 0), (-.3, .45), (0, 1), (.3, .45), (1, 0), (.3, -.45), (0, -1), (-.3, -.45))])
        parts.append(sheet(rows, True, 0, 0)); parts.append(lathe([(.01, -.24), (.22, -.12), (.25, 0), (.22, .12), (.01, .24)], ring[j] + d * .16, 14))
    return parts


def grown(P, centre, D, y, near, half=.4): s = P[(np.abs(P[:, 1] - y) < half) & near]; return gaussian_filter1d(((s - centre) @ D.T).max(0), 5, mode='wrap')


def limbs(P, at, turned=1, wide=2.3):
    """True for what is not an arm."""
    far = np.ones(len(P), bool)
    for s in 'LR':
        a, b, c, d = (at(f'{k}.{s}') * turned for k in ('upperarm02', 'lowerarm01', 'wrist', 'finger3-2'))
        for p, q, w in ((a, b, wide), (b, c, wide), (c, d + (d - c) * .5, wide + .5)): k = np.clip(((P - p) @ (q - p)) / (q - p).dot(q - p), 0, 1); far &= np.linalg.norm(P - p - k[:, None] * (q - p), axis=1) > w
    return far


def kilt(P, hips, near, drop, blow, seed=0.):
    """A short tunic belted at the waist: deep pleats with sharp valleys, blown to one side."""
    mid = hips.mean(0); waist = mid[1] + 3.0; q = np.linspace(0, 2 * np.pi, 360, endpoint=False); D = np.c_[np.sin(q), np.zeros(360), np.cos(q)]; rows, prev = [], None
    near = near & (np.abs(P[:, 0] - mid[0]) < 8) & (P[:, 1] < waist + 3)
    for t in np.linspace(0, 1, 70):
        y = waist - t * drop; r = grown(P, mid, D, y, near); r = r if prev is None else np.maximum(r, prev * .992); prev = r
        big = pleat(q * 8 + 1.3 * np.sin(q * 2 + seed) + .7 * t * np.sin(q * 3)); fine = pleat(q * 17 + 1.5 * np.sin(q * 3 + 1 + seed) + 1.1 * t)
        amp = .10 + .95 * t ** .75; belt = np.exp(-((t - .045) / .035) ** 2); blouse = np.exp(-((t - .13) / .06) ** 2)
        p = mid + D * (r + .16 + amp * (.72 * big + .34 * fine) + .20 * blouse * (.5 + .7 * fine) - .10 * belt)[:, None]
        p[:, 1] = y + .30 * t * big - .5 * t * np.sin(q * 2 + 1 + seed); p += np.array(blow) * (t ** 1.8 * (.5 + .5 * big))[:, None]; rows.append(p)
    rows = gaussian_filter(np.array(rows), (.8, .6, 0), mode=('nearest', 'wrap', 'nearest'))
    belt = []; y = waist - .045 * drop; r = grown(P, mid, D, y, near) + .34
    for a, b in ((0, -.55), (.22, -.5), (.12, -.3), (.12, .3), (.22, .5), (0, .55)):
        p = mid + D * (r + a)[:, None]; p[:, 1] = y + b; belt.append(p)
    return sheet(rows, True, .15), hem(rows[-9:]), sheet(belt, True, .1)


def hem(rows, lift=.12, wrap=True):
    """The gilded border along the end of a cloth: a second skin just outside it."""
    rows = np.asarray(rows); a = np.gradient(rows, axis=0); b = np.gradient(rows, axis=1); n = np.cross(a, b); n /= np.linalg.norm(n, axis=2)[..., None] + 1e-9
    return sheet(rows, wrap, .15 + lift * 2)


def cloak(P, shoulder, waist, neck, length, blow, spread=(4.6, 5.0), swing=1., seed=0.):
    """A soldier's cloak: gathered across the chest, over the shoulder and down the back, filled by the wind.
    The figure faces -z here."""
    n = 150; uu = np.linspace(-1, 1, n); sx = np.linspace(shoulder[0] * 1.12, shoulder[0] * .30, n); y0, z0 = shoulder[1] - .6, shoulder[2]; rows = []
    trap = P[(P[:, 1] < shoulder[1] + 2.2) & (np.linalg.norm(P - neck, axis=1) > 3.8)]
    # from the belt on the far hip up across the chest, gathered at first and opening towards the shoulder
    a = np.radians(-38); first = np.array([y0 + np.sin(a) * 5.2, 0])
    for t in np.linspace(0, .97, 34):
        x = sx * t ** .8 + (waist[0] - np.sign(shoulder[0]) * 2.2 + np.sign(sx[-1] - sx[0]) * uu * 1.0) * (1 - t ** .8); y = waist[1] + (first[0] - waist[1]) * t
        z = np.array([(lambda s: s.min() if len(s) else 9)(trap[(np.abs(trap[:, 0] - b) < .8) & (np.abs(trap[:, 1] - y) < .8), 2]) for b in x]); fold = pleat(uu * 11 + 1.2 * np.sin(uu * 3 + a + seed)) + .4 * pleat(uu * 23 + a)
        rows.append(np.c_[x, np.full(n, y) + .5 * uu * (1 - t), gaussian_filter1d(z, 6) - .22 - (.30 + .12 * t) * fold])
    for a in np.radians(np.linspace(-38, 172, 40)):
        d = np.array([0, np.sin(a), -np.cos(a)]); r = []
        for x in sx:
            q = trap[np.abs(trap[:, 0] - x) < .9] - [x, y0, z0]; r.append((q @ d).max() if len(q) else 0)
        fold = pleat(uu * 11 + 1.2 * np.sin(uu * 3 + a + seed)) + .4 * pleat(uu * 23 + a)
        r = gaussian_filter1d(np.array(r), 5) + .22 + .42 * fold; rows.append(np.c_[sx, y0 + d[1] * r, z0 + d[2] * r])
    start = rows[-1].copy(); keep = None
    for t in np.linspace(.02, 1, 100):
        y = shoulder[1] - 1.0 - t * length; ease = np.clip(t / .4, 0, 1) ** .7; w = spread[0] + spread[1] * t
        x = start[:, 0] * (1 - ease) + (shoulder[0] * .30 + blow[0] * t ** 1.7 + np.sign(sx[-1] - sx[0]) * uu * w) * ease
        z = np.array([(lambda s: s.max() if len(s) else -9)(P[(np.abs(P[:, 0] - a) < 1.1) & (np.abs(P[:, 1] - max(y, length * .2)) < .9), 2]) for a in x])
        z = gaussian_filter1d(z, 5); keep = z if keep is None else np.maximum(z, keep * .996); keep = np.maximum(keep, start[:, 2] - .4) if t < .2 else keep
        big = pleat(uu * 7.5 + 1.5 * np.sin(uu * 2 + t * 2.0 + seed) + .5 * t); fine = pleat(uu * 17 + 1.2 + t * 3 + np.sin(uu * 4))
        wind = blow[2] * t ** 1.5 * (1 + .30 * np.sin(uu * 2.6 + t * 3.4 + seed)) + 1.1 * t * np.sin(t * 7 + uu * 2 * swing)
        q = np.c_[x + .8 * t * (big - .5), y - 1.2 * t * np.abs(uu) ** 2 + blow[1] * t ** 2.2 + .5 * t * big, keep + .3 + wind + (.16 + 1.25 * t ** .8) * big + .28 * fine]; rows.append(q)
    rows = gaussian_filter(np.array(rows), (1.6, .7, 0), mode='nearest')
    edge = [hem(rows[-7:], wrap=False), hem(rows[:, :7], wrap=False), hem(rows[:, -7:], wrap=False)]
    return sheet(rows, False, .18), edge


def torch(grip, lean, size=1.):
    """A sheaf of bronze bound with rings, opening into a fire bowl with a leafy rim. Returns bronze, gold and the middle of the rim."""
    lean = lean / np.linalg.norm(lean); side = np.cross(lean, [0, 0, 1.]); side /= np.linalg.norm(side); out = np.cross(side, lean); q = np.linspace(0, 2 * np.pi, 72, endpoint=False)
    def turned(rows, flute=0): return sheet([[grip + lean * h * size + (np.cos(t) * side + np.sin(t) * out) * r * size * (1 + (flute if .5 < r else 0) * abs(np.sin(t * 9)) ** .7) for t in q] for r, h in rows], True, 0, 0)
    staff = turned([(.01, -4.6), (.42, -4.5), (.62, -4.0), (.40, -3.5), (.52, -2.6), (.60, 0), (.72, 2.6), (.95, 3.6), (1.35, 4.4), (2.3, 5.5), (3.35, 6.9), (3.75, 8.1), (3.45, 8.3), (3.1, 7.4), (2.0, 6.6), (.01, 6.4)], .10)
    gold = [turned([(.5, h - .3), (.95, h - .22), (1.08, h), (.95, h + .22), (.5, h + .3)]) for h in (-3.6, 2.7)] + [turned([(3.5, 7.7), (4.05, 7.75), (4.3, 8.1), (4.05, 8.45), (3.4, 8.4), (3.5, 7.7)])]
    for i in range(18):
        t = i / 18 * 2 * np.pi; d = np.cos(t) * side + np.sin(t) * out; s = np.cross(lean, d); rows = []
        for u in np.linspace(0, 1, 7): w = .62 * np.sin(np.pi * (.18 + .82 * u)) ** .8 + .02; rows.append([grip + (lean * (8.2 + 1.5 * u) + d * (3.95 + .75 * u ** 2) + s * w * k + d * .12 * (1 - abs(k))) * size for k in (-1, -.5, 0, .5, 1)])
        gold.append(sheet(rows, False, .08 * size, 0))
    return [staff], gold, grip + lean * 8.0 * size


def helios(aim, spin, curl, twist, wind, scale=None):
    g = Figure(hero, aim, spin, curl, muscle=(1.9, -.9), twist=twist); flip = np.array([-1, 1, -1.]) if scale is None else np.array([1, 1, 1.]); at = lambda b, end='head': g.at(b, end) * flip
    body = g.body(0, 0, levels=3); v, _ = arrays(body); store(body, v * flip); v, n = arrays(body)
    eye, fwd, right = g.frame(); eye, fwd = eye * flip, fwd * flip; right = np.cross(fwd, UP)
    v = muscle(v, n) if scale is None else v; store(body, v); v, n = arrays(body); v = carve_face(v, n, eye, fwd, right); store(body, v); v, n = arrays(body)
    return g, at, body, v, n, eye, fwd, right, mane(v, n, eye, fwd, right, wind=wind)


def colossus():
    # MakeHuman's .L is +x; after the half turn it is west.
    aim = {'upperleg01.L': (.50, -1, .02), 'upperleg02.L': (.50, -1, .03), 'lowerleg01.L': (.44, -1, -.04), 'lowerleg02.L': (.44, -1, -.05),
           'upperleg01.R': (-.46, -1, .10), 'upperleg02.R': (-.46, -1, .12), 'lowerleg01.R': (-.46, -1, -.14), 'lowerleg02.R': (-.46, -1, -.16),
           'foot.L': (.34, -.42, 1), 'foot.R': (-.34, -.42, 1),
           'clavicle.R': (-1, .55, -.05), 'shoulder01.R': (-1, .45, 0), 'upperarm01.R': (-.80, 1, .16), 'upperarm02.R': (-.74, 1, .18),
           'lowerarm01.R': (-.10, 1, .24), 'lowerarm02.R': (-.06, 1, .24), 'wrist.R': (.05, .55, 1),
           'clavicle.L': (1, .1, -.05), 'upperarm01.L': (.74, -1, -.20), 'upperarm02.L': (.74, -1, -.20),
           'lowerarm01.L': (-.16, -.72, 1), 'lowerarm02.L': (-.20, -.70, 1), 'wrist.L': (-.40, -.62, 1)}
    spin = {'spine03': ((0, 1, 0), 6), 'spine02': ((0, 0, 1), -4), 'neck01': ((0, 1, 0), 9), 'head': ((.75, .6, 0), 17), 'neck02': ((1, 0, 0), 4)}
    g, at, body, v, n, eye, fwd, right, hair = helios(aim, spin, {'L': 48, 'R': 66}, {'lowerarm01.R': 42, 'lowerarm02.R': 42, 'wrist.R': 60}, .5)
    P = g.P * [-1, 1, -1]; hips = np.array([at('upperleg01.L'), at('upperleg01.R')]); sh = at('upperarm01.L'); near = limbs(P, at)
    skirt, border, belt = kilt(P, hips, near, 8.6, (-1.2, 0, .8))
    mantle, edge = cloak(P[near], sh, hips.mean(0) + UP * 3.0, at('head'), 27, (-7.5, 3.2, 9.0), (4.8, 5.2))
    grip = (at('metacarpal3.R', 'tail') + at('finger3-2.R', 'tail')) / 2; across = at('metacarpal4.R', 'tail') - at('metacarpal1.R', 'tail'); across *= np.sign(across[1]) or 1
    lean = across / np.linalg.norm(across); print('ACROSS', lean.round(2)); lean = lean * .5 + UP * .9
    staff, gold, rim = torch(grip, lean)
    pin = [lathe([(.01, -.3), (.9, -.2), (1.1, 0), (.8, .25), (.01, .4)], [0, 0, 0], 28)]; q, _ = arrays(pin[0]); chest = P[(np.abs(P[:, 0] - sh[0] * .55) < .8) & (np.abs(P[:, 1] - sh[1]) < 1)]; store(pin[0], q[:, [0, 2, 1]] * [1, 1, -1] + [sh[0] * .55, sh[1] + .2, chest[:, 2].min() - .7])
    lift = np.array([0, FLOOR, 0]); up = lambda r: (r[0] * SIZE + lift, r[1])
    print('FEET', (at('foot.L') * SIZE + lift).round(2), (at('foot.R') * SIZE + lift).round(2), 'EYE', (eye * SIZE + lift).round(2), 'BEACON', (rim * SIZE + lift).round(2).tolist())
    return {'colossus_bronze': up(gather([body], 110000, 1, (lambda p: p[:, 1] - eye[1] + 3.1, 40000))), 'colossus_hair': up(gather(hair, 44000, 1)),
            'colossus_cloth': up(gather([skirt, mantle] + staff, 80000, 1)), 'colossus_gold': up(gather([border, belt] + edge + pin + gold + crown(v, eye, fwd, right), 34000, 1))}


def driver(scale=1 / 17.4):
    """Helios at the reins: he leans back a little, both hands drawn to his chest, his cloak streaming behind."""
    aim = {'upperleg01.L': (.20, -1, .10), 'upperleg02.L': (.20, -1, .12), 'lowerleg01.L': (.14, -1, -.10), 'lowerleg02.L': (.14, -1, -.12),
           'upperleg01.R': (-.16, -1, .30), 'upperleg02.R': (-.16, -1, .32), 'lowerleg01.R': (-.14, -1, -.18), 'lowerleg02.R': (-.14, -1, -.20),
           'clavicle.R': (-1, .15, 0), 'upperarm01.R': (-.62, -1, .30), 'upperarm02.R': (-.60, -1, .34), 'lowerarm01.R': (.10, .18, 1), 'lowerarm02.R': (.14, .20, 1), 'wrist.R': (.12, .10, 1),
           'clavicle.L': (1, .15, 0), 'upperarm01.L': (.62, -1, .42), 'upperarm02.L': (.60, -1, .46), 'lowerarm01.L': (-.10, .30, 1), 'lowerarm02.L': (-.14, .32, 1), 'wrist.L': (-.12, .20, 1)}
    spin = {'spine03': ((1, 0, 0), -4), 'head': ((1, 0, 0), 6)}
    g, at, body, v, n, eye, fwd, right, hair = helios(aim, spin, {'L': 62, 'R': 62}, {}, 0, scale)
    turnd = np.array([-1, 1, -1.]); P = g.P * turnd; hips = np.array([at('upperleg01.L'), at('upperleg01.R')]) * turnd; sh = at('upperarm01.L') * turnd; near = limbs(P, at, turnd)
    skirt, border, belt = kilt(P, hips, near, 8.0, (0, .4, 2.6), 2.)
    mantle, edge = cloak(P[near], sh, hips.mean(0) + UP * 3.0, at('head') * turnd, 20, (2.0, 7.5, 12.0), (3.6, 4.4), seed=1.)
    for o in [skirt, border, belt, mantle] + edge: q, _ = arrays(o); store(o, q * turnd)
    print('HANDS', [((at(f'metacarpal3.{s}', 'tail') + at(f'finger3-2.{s}', 'tail')) / 2 * scale).round(3).tolist() for s in 'LR'], 'EYE', (eye * scale).round(3))
    return {'driver_skin': gather([body], 36000, scale, (lambda p: p[:, 1] - eye[1] + 3.1, 18000)), 'driver_robe': gather([skirt, mantle], 26000, scale), 'driver_gold': gather(hair + [border, belt] + edge + crown(v, eye, fwd, right, 15, 6.4, .8), 40000, scale)}


def main():
    makers = dict(colossus=colossus, driver=driver); figures = {}
    for name in sys.argv[4:] or list(makers): bpy.ops.wm.read_factory_settings(use_empty=True); figures.update(makers[name]())
    for name, (v, f) in figures.items():
        print(name, len(f), 'triangles', v.min(0).round(1), v.max(0).round(1))
        if len(sys.argv) > 3: np.savez(f'{sys.argv[3]}/{name}.npz', v=v, f=f)
    if sys.argv[2] != '-': export(figures, sys.argv[2], 5)

if __name__ == "__main__": main()
