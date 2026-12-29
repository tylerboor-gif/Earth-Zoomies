"""Sculpts the figures of Olympia from the CC0 MakeHuman base mesh: Zeus enthroned with sceptre and eagle,
winged Victory, a crowned athlete, a reclining river god and a winged sphinx. y 0 is the ground, all face +z, metres.
Usage: python build_olympia_figures.py <makehuman data dir> <out.glb> [folder for .npz previews] [names...]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from figure import Figure, apply, arrays, axis, Skin, export, lathe, lock, much, obj, rod, sheet, store
from sdf import Grid, box, cone, ellipsoid, fbm, mesh_sdf, noise3, smax, smin

strong = [('head/head-oval', .4), ('nose/nose-greek-incr', .8), ('torso/torso-vshape-incr', .6), ('torso/torso-muscle-pectoral-incr', .6), ('stomach/stomach-tone-incr', .9)] + \
         [(f'armslegs/{s}-{p}-muscle-incr', .5) for s in 'lr' for p in ('upperarm', 'lowerarm', 'upperleg', 'lowerleg', 'upperarm-shoulder')]
ZEUS_SCALE = .80                                     # working units to metres


def gather(parts, tris, scale, fine=None):
    """Joins the parts, thins them to about tris triangles and returns them in metres.
    fine: (inside, count): the part of the surface where inside(points) > 0, such as a head, is thinned apart to count triangles."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    o = parts[0]; bpy.context.view_layer.objects.active = o
    if len(parts) > 1: bpy.ops.object.join()
    apply(o, 'TRIANGULATE')
    v, m = arrays(o); f = np.empty(len(o.data.polygons) * 3, np.int32); o.data.polygons.foreach_get('vertices', f); f = f.reshape(-1, 3); bpy.data.objects.remove(o)
    if fine is None: pieces = [(f, tris)]
    else: near = fine[0](v); d = near[f].mean(1); pieces = [(f[d > 0], fine[1]), (f[d < .12], tris - fine[1])]     # the two overlap a little, so no gap opens
    V, F, n = [], [], 0; low = v if fine is None else v - m * (.05 * blend(near, -.03, .04))[:, None]     # the lower edge tucks under the finer one
    for k, (f, count) in enumerate(pieces):
        used, f = np.unique(f, return_inverse=True); o = obj('piece', (low if k else v)[used], f.reshape(-1, 3))
        count = much(count)
        if count < len(o.data.polygons): apply(o, 'DECIMATE', ratio=count / len(o.data.polygons))
        w, _ = arrays(o); f = np.empty(len(o.data.polygons) * 3, np.int32); o.data.polygons.foreach_get('vertices', f); used, f = np.unique(f, return_inverse=True)
        V.append(w[used] * scale); F.append(f.reshape(-1, 3) + n); n += len(used); bpy.data.objects.remove(o)
    return np.concatenate(V), np.concatenate(F).astype(np.int32)


class Locks:
    """Tapered strands of hair, melted together on a fine grid."""
    def __init__(self, lo, hi, step): self.g = Grid(lo, hi, step); self.d = self.g.full(9.); self.step = step
    def strand(self, points, r0, r1, melt=.10):
        points = np.asarray(points); n = len(points) - 1; g = self.g
        for i in range(n):
            a, b = points[i], points[i + 1]; ra, rb = (r0 + (r1 - r0) * (k / n) ** 1.4 for k in (i, i + 1)); pad = max(ra, rb) + 3 * melt
            lo = np.clip(((np.minimum(a, b) - pad - g.lo) / g.step).astype(int), 0, g.n - 1); hi = np.clip(((np.maximum(a, b) + pad - g.lo) / g.step).astype(int) + 2, 1, g.n)
            if (hi <= lo).any(): continue
            part = type('Part', (), dict(x=g.x[lo[0]:hi[0]], y=g.y[:, lo[1]:hi[1]], z=g.z[:, :, lo[2]:hi[2]]))
            at = tuple(slice(p, q) for p, q in zip(lo, hi)); self.d[at] = smin(self.d[at], cone(part, a, b + 1e-4, ra, rb), melt)
    def object(self, grain=0):
        v, f = self.g.mesh(self.d); return obj('locks', v, f)


def curl(start, way, length, wave, turns, phase, n=12, gravity=0.):
    """A strand that sets off along way and winds around its own path."""
    way = np.array(way, float); way /= np.linalg.norm(way); t = np.linspace(0, 1, n + 1)[:, None]
    side = np.cross(way, [.3, .2, 1.]); side /= np.linalg.norm(side); up = np.cross(way, side); a = phase + t * turns * 2 * np.pi
    return np.array(start) + way * length * t + np.array([0, -1, 0]) * gravity * t ** 2 + (np.cos(a) * side + np.sin(a) * up) * wave * np.minimum(1, t * 3)


def pleat(phase): return np.abs(np.sin(phase)) ** .75    # round ridges, sharp valleys
def blend(v, a, b): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def leaf(at, way, face, length, width):
    """One pointed olive leaf with a raised midrib."""
    way = way / np.linalg.norm(way); side = np.cross(way, face); side /= np.linalg.norm(side); face = np.cross(side, way); rows = []
    for t in np.linspace(0, 1, 7):
        w = width * np.sin(np.pi * min(1, .08 + t * .92)) ** .8 * (1 - .25 * t)
        rows.append([at + way * length * t + side * u * w + face * (.10 * length * np.sin(t * 2.6) - .25 * abs(u) * w) for u in (-1, -.5, 0, .5, 1)])
    return sheet(rows, False, .035, 0)


def carve_face(v, n, eye, fwd, right, age=0.):
    """Cuts a face the way a Greek workshop would: a firm brow over deep eyes, crisp lids, full cheeks. age adds lines."""
    rel = v - eye; f, u, r = rel @ fwd, rel[:, 1], rel @ right; a = np.abs(r); front = blend(f, -1.5, -.6); bump = lambda x, y, sx, sy: np.exp(-((a - x) / sx) ** 2 - ((u - y) / sy) ** 2)
    arch = .20 + .24 * blend(a, .1, .9) + .06 * np.sin(np.clip((a - .15) / 1.3, 0, 1) * np.pi) - .30 * np.clip(a - 1.05, 0, 1)          # the line of the brow
    ridge = np.exp(-((u - arch) / .17) ** 2) * blend(a, .02, .3) * (1 - blend(a, 1.35, 1.7))
    under = np.exp(-((u - arch + .24) / .10) ** 2) * blend(a, .25, .45) * (1 - blend(a, 1.0, 1.4))              # shadow between brow and lid
    out = .13 * ridge - .07 * under + .06 * bump(1.05, -.62, .42, .30) - .07 * bump(1.0, -1.35, .32, .35)
    out += .05 * np.exp(-(r / .26) ** 2) * blend(u, -.9, -.2) * (1 - blend(u, .55, 1.1))                        # straight bridge into the forehead
    if age:
        out += age * (.045 * np.exp(-((u - .95 - .06 * np.cos(r * 2.2)) / .16) ** 2) * (1 - blend(a, .8, 1.3)) - .05 * np.exp(-((u - .76 - .07 * np.cos(r * 2.2)) / .05) ** 2) * (1 - blend(a, .7, 1.2)))
        out -= age * .05 * np.exp(-((a - .17) / .05) ** 2) * np.exp(-((u - .40) / .15) ** 2)                      # two lines over the nose
        fold = np.abs(a - (.50 + .32 * np.clip(-.85 - u, 0, 1))); out -= age * .06 * np.exp(-(fold / .07) ** 2) * blend(-u, .8, 1.0) * (1 - blend(-u, 1.4, 1.8))
    return v + n * (out * front * (np.abs(r) < 2.2) * (u < 2.4) * (u > -2.6))[:, None]


def zeus():
    g = Figure(strong + [('macrodetails/caucasian-male-old', .30), ('macrodetails/universal-male-young-maxmuscle-maxweight', .30), ('neck/neck-scale-horiz-incr', .9), ('neck/neck-scale-depth-incr', .8), ('torso/torso-scale-horiz-incr', .5), ('chin/chin-width-incr', .4),
                         ('nose/nose-hump-incr', .25), ('nose/nose-width1-incr', .7), ('nose/nose-scale-vert-incr', .25), ('nose/nose-point-width-decr', .3), ('eyebrows/eyebrows-trans-forward', .8), ('eyebrows/eyebrows-trans-down', .3), ('forehead/forehead-trans-forward', .3), ('forehead/forehead-scale-vert-decr', .7),
                         ('mouth/mouth-lowerlip-volume-incr', .8), ('mouth/mouth-upperlip-volume-incr', .4), ('mouth/mouth-scale-horiz-incr', .3)] +
               [(f'eyes/{s}-eye-{t}', w) for s in 'lr' for t, w in (('scale-incr', .9), ('height2-incr', .9), ('height1-incr', .5), ('height3-incr', .5), ('corner2-up', .9), ('eyefold-up', .5), ('trans-out', .25), ('bag-decr', .9))] + [(f'cheek/{s}-cheek-{t}', w) for s in 'lr' for t, w in (('bones-incr', .6), ('inner-decr', .3))], {
        'upperleg01.L': (.20, -.10, 1), 'upperleg02.L': (.18, -.10, 1), 'lowerleg01.L': (.05, -1, .16), 'lowerleg02.L': (.04, -1, .16),
        'upperleg01.R': (-.22, -.10, 1), 'upperleg02.R': (-.20, -.10, 1), 'lowerleg01.R': (-.06, -1, -.16), 'lowerleg02.R': (-.05, -1, -.18),
        'foot.L': (.12, -.36, 1), 'foot.R': (-.16, -.42, 1),
        # right hand holds Victory out in front; the left is raised on the sceptre
        'clavicle.R': (-1, .02, .1), 'upperarm01.R': (-.42, -1, .34), 'upperarm02.R': (-.42, -1, .36), 'lowerarm01.R': (-.30, .16, 1), 'lowerarm02.R': (-.26, .18, 1), 'wrist.R': (-.12, .02, 1),
        'clavicle.L': (1, .28, .05), 'upperarm01.L': (1, .10, .26), 'upperarm02.L': (1, .10, .28), 'lowerarm01.L': (.20, 1, .52), 'lowerarm02.L': (.18, 1, .54), 'wrist.L': (.05, 1, .62)},
        {'spine03': ((1, 0, 0), 3), 'neck01': ((1, 0, 0), 3), 'head': ((1, 0, 0), 9)}, {'L': 66, 'R': 14},
        twist={'lowerarm01.R': 50, 'lowerarm02.R': 45, 'wrist.R': 25, 'lowerarm01.L': -30, 'lowerarm02.L': -30, 'wrist.L': -20})
    P = g.P; eye, fwd, right = g.frame(); up = np.array([0, 1., 0])
    at = {b: g.at(b) for b in ('upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'foot.L', 'foot.R', 'upperarm01.L', 'eye.L', 'eye.R', 'metacarpal3.R', 'metacarpal3.L')}
    palm = (at['metacarpal3.R'] + g.at('metacarpal3.R', 'tail')) / 2; grip = (g.at('metacarpal3.L', 'tail') + g.at('finger3-2.L', 'tail')) / 2
    print('METRES', {k: (p * ZEUS_SCALE).round(2).tolist() for k, p in dict(eyeL=at['eye.L'], eyeR=at['eye.R'], palm=palm, grip=grip, fwd=fwd / ZEUS_SCALE).items()})
    body = g.body(.2, 0, levels=3); v, n = arrays(body); rng = np.random.default_rng(5)
    v = carve_face(v, n, eye, fwd, right, age=1); store(body, v); v, n = arrays(body)

    # ---- the himation: a solid around the legs and hips, and a fold of it over the left shoulder
    q = Grid((-9.5, .2, -17), (10.5, 31, 6), .15)
    x, y, z = q.x, q.y, q.z; hl, hr, kl, kr, al, ar = (at[b] for b in ('upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'foot.L', 'foot.R'))
    legs = q.full(9.)
    for h, k, a in ((hl, kl, al), (hr, kr, ar)):
        legs = smin(legs, cone(q, h, k, 3.7, 2.75), .8); legs = smin(legs, cone(q, k + [0, 0, .1], a * [1.04, 0, 1] + [0, .5, .1], 2.6, 2.55), .7)
    front = (kl[2] + kr[2]) / 2
    web = box(q, (0, 12.9, front - 5.4), (kl[0], 1.7, 6.2), .8); curtain = box(q, (0, 6.2, front - .6), (kl[0] + .3, 5.9, .9), .7)
    hips = ellipsoid(q, (0, hl[1] + .9, hl[2] - .3), (6.4, 4.6, 4.9))
    roll = np.sqrt((np.sqrt((x / 1.12) ** 2 + (z - hl[2] - .7) ** 2) - 3.95) ** 2 + (.8 * (y - (hl[1] + 4.0) - .16 * x + .10 * (z - hl[2]))) ** 2) - 1.0
    cloth = smin(smin(smin(legs, web, 1.6), curtain, 1.3), hips, 1.2); cloth = smin(cloth, roll, .9)
    m = body.data; m.calc_loop_triangles(); tri = np.empty(len(m.loop_triangles) * 3, np.int32); m.loop_triangles.foreach_get('vertices', tri)
    skin = mesh_sdf(q, v, tri.reshape(-1, 3), n, 1.2)
    arm = at['upperarm01.L']
    mask = np.maximum(np.maximum((arm[0] - 2.9 - .10 * np.maximum(0, 25 - y)) - x, x - (arm[0] + 1.3)), hl[1] + 2 - y)
    stole = smax(skin - .55, mask, .35); cloth = smin(cloth, stole, .5)
    pts = np.stack(np.broadcast_arrays(x, y, z), -1).reshape(-1, 3); near = np.abs(cloth.ravel()) < 1.6; pts = pts[near]
    X, Y, Z = pts.T; w1, w2 = noise3(pts, .10, 1), noise3(pts, .16, 2)
    low = 1 - blend(Y, 10.5, 13.5); lap = blend(Y, 12.6, 14.5) * (1 - blend(Y, hl[1] + 2.4, hl[1] + 4)); over = blend(Y, hl[1] + 5, hl[1] + 6.5)
    between = np.exp(-(X / 3.4) ** 2)
    # measured along the cloth: across the front, then around the outside of each leg
    legz = np.where(X > 0, np.interp(Y, [al[1], kl[1]], [al[2], kl[2]]), np.interp(Y, [ar[1], kr[1]], [ar[2], kr[2]])); out = np.maximum(np.abs(X) - kl[0], 0)
    along = np.sign(X) * (np.minimum(np.abs(X), kl[0]) + 2.6 * (out > 0) * (np.pi / 2 - np.arctan2(Z - legz, out + 1e-3)))
    hang = pleat(along * 1.9 + .9 * w1 + .35 * np.sin(Y * .35 + X)) * (.42 + .65 * np.maximum(between, .8 * blend(np.abs(X), 5.6, 7)))      # falls from the knees
    swag = pleat(1.25 * (Y - .16 * X ** 2) + .8 * w2) * between * blend(Y, 5.5, 9)                                                                # sags from knee to knee
    lapfold = pleat(1.15 * (Z + .13 * X ** 2) + .7 * w1 + .25 * X) * (.35 + .65 * between)
    side = pleat(.95 * (Y + .35 * Z) + .8 * w1) * blend(np.abs(X), 5.5, 7.5)
    chest = pleat(2.1 * (X + .16 * Y) + .5 * w2)
    fold = low * np.maximum(hang, swag * 1.05) + lap * np.maximum(lapfold * .75, side * .75) + over * chest * .34 + blend(Y, hl[1] + 2.6, hl[1] + 4) * (1 - over) * pleat(2.2 * (Y - .16 * X) + .9 * np.arctan2(X, Z - hl[2]) + .5 * w2) * .50
    flat = cloth.ravel(); flat[near] -= fold * 1.25 - .50 + .05 * w2; cloth = flat.reshape(q.n)
    hem = 1.75 + .35 * np.sin(x * 1.5) + .12 * np.maximum(0, -z + front)
    cloth = smax(cloth, hem - y, .25)
    cv, cf = q.mesh(gaussian_filter(cloth, .5)); robe = obj('robe', cv, cf)

    # ---- hair and beard, lock by lock
    rel = v - eye; f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right; crown = eye - fwd * 2.2 + up * 3.0; skull = Skin(v, n); locks = []
    scalp = (u_ > 1.62 - 1.35 * np.clip((-f_ - .7) / 2.0, 0, 1.9)) & (np.abs(r_) < 3) & (f_ < .1)
    lip = -1.42 - .02 * np.abs(r_)
    jaw = (u_ < -1.62 + .30 * np.clip(np.abs(r_) - .9, 0, 1) + .80 * np.clip(-f_ - .45, 0, 2.0)) & (u_ > -3.3) & (f_ > -2.3) & (np.abs(r_) < 2.3) & (n @ fwd + .5 * np.abs(n @ right) - .7 * n[:, 1] > .1)
    jaw &= ~((np.abs(r_) < .62 - .3 * np.clip(-2.0 - u_, 0, 1)) & (u_ > -2.22))
    def spread(where, gap):
        pick = []
        for i in rng.permutation(np.flatnonzero(where)):
            if all(((v[i] - v[j]) ** 2).sum() > gap * gap for j in pick): pick.append(i)
        return pick
    for i in spread(scalp, .40):
        p, d, s = v[i], v[i] - crown, np.sign(r_[i]) or 1; d[1] = 0; d /= np.linalg.norm(d) + 1e-6; front_ = blend(f_[i], -1.5, -.5) * blend(u_[i], .6, 1.4); low_ = blend(-u_[i], -1.5, .4); r1 = rng.random(3)
        way = up * (1.1 * front_ - .25 * (1 - front_)) + fwd * .55 * front_ + right * s * (.55 * front_) + d * (1 - front_) * (1 - .6 * low_) - up * .9 * low_
        L = 1.3 + .5 * r1[0] + .9 * front_ + 1.5 * low_
        path, outs = skull.strand(p, way, L, .55 + .25 * low_, .9 + .3 * r1[1] + .35 * low_, r1[2] * 6.3, right * s * .55 * front_ - up * (1.1 * front_ + .35 + .7 * low_), (.10, .18 + .26 * front_ + .16 * low_ * r1[0]), 15, .5 * s)
        locks.append(lock(path, outs, .27 + .06 * r1[1], .20, 3))
    # curls that fall from under the wreath over the forehead and the temples
    for i in spread((np.abs(u_ - 1.60) < .16) & (f_ > -2.6) & (np.abs(r_) < 3) & (n @ fwd > -.35), .20):
        s, r1 = np.sign(r_[i]) or 1, rng.random(3); side_ = blend(np.abs(r_[i]), .5, 1.5)
        path, outs = skull.strand(v[i], -up + right * s * .5, .62 + .3 * r1[0] + 1.0 * side_, .42, .8 + .3 * r1[1] + .3 * side_, (0 if s > 0 else np.pi) + r1[2] * 1.3, -up * .5 - fwd * .35 * side_, (.05, .16 + .10 * side_), 13, .8 * s)
        locks.append(lock(path, outs, .17 + .05 * r1[1], .15, 3))
    for i in spread(jaw, .27):
        p, s, r1 = v[i], np.sign(r_[i]) or 1, rng.random(3); below = blend(-u_[i], 1.5, 3.0); mid = 1 - blend(np.abs(r_[i]), .1, .9)
        way = n[i] * .25 - up + right * s * (.10 + .15 * mid) + fwd * .15
        path, outs = skull.strand(p, way, .95 + 1.0 * below + .55 * mid * below + .25 * r1[0], .50, .85 + .35 * r1[1], (0 if s > 0 else np.pi) + r1[2] * 1.6, -up * .9 + fwd * .1, (.06, .22 + .25 * below), 13, .75 * s)
        locks.append(lock(path, outs, .19 + .04 * r1[1], .17, 3))
    # moustache: from under the nose, over the corners of the mouth and down into the beard
    for s in (-1, 1):
        for k in range(6):
            t = k / 5; start = eye + right * s * (.05 + .37 * t) + up * (-1.27 - .05 * t) + fwd * 1.
            near = (np.abs(r_ - s * (.05 + .37 * t)) < .12) & (np.abs(u_ + 1.27 + .05 * t) < .07); start += fwd * (np.median(f_[near]) - 1.08)
            path, outs = skull.strand(start, right * s * (1 - .1 * t) - up * (.18 + .22 * t), 1.55 - .35 * t, .18, .6, 1. + k * .5 if s > 0 else 1. + k * .5 + np.pi, -up * (.85 + .25 * t) - right * s * .12, (.0, .12), 12, -.35 * s)
            locks.append(lock(path, outs, .10, .08, 2, 12))
    # eyebrows, combed outwards
    for s in (-1, 1):
        for k in range(9):
            t = k / 8; a = .22 + 1.0 * t; line = lambda a: .23 + .24 * blend(a, .1, .9) + .06 * np.sin(np.clip((a - .15) / 1.3, 0, 1) * np.pi) - .30 * max(0, a - 1.05); near = (np.abs(r_ - s * a) < .1) & (np.abs(u_ - line(a)) < .1)
            if not near.any(): continue
            start = eye + right * s * a + up * line(a) + fwd * f_[near].max(); path, outs = skull.strand(start, right * s + up * (.55 - 1.0 * t), .42, .1, .5, k, -up * .5, (.0, .03), 7); locks.append(lock(path, outs, .11, .075, 2, 10))
    hv = np.concatenate([arrays(o)[0] for o in locks]); curls = locks

    # ---- olive wreath
    wreath = []; c = eye - fwd * 1.9 + up * 1.75
    hv = hv[np.abs((hv - c)[:, 1]) < .5]
    q_ = np.linspace(0, 2 * np.pi, 97)[:-1]; D = np.outer(np.cos(q_), fwd) + np.outer(np.sin(q_), right)
    reach = gaussian_filter1d(np.percentile((hv - c) @ D.T, 98.5, axis=0), 5, mode='wrap')
    ring = c + D * reach[:, None] + up * (.45 * -np.cos(q_)[:, None] * -1)
    wreath.append(sheet([[ring[j] + D[j] * a + up * b for j in range(96)] for a, b in ((0, -.09), (.12, 0), (0, .09), (-.12, 0), (0, -.09))], True, 0, 0))
    for j in range(0, 96, 2):
        s = 1 if j < 48 else -1; tangent = (ring[(j - s) % 96] - ring[j]); tangent /= np.linalg.norm(tangent)
        for k in (-1, 1):
            way = tangent * (.8 + .4 * rng.random()) + up * k * (.35 + .45 * rng.random()) + D[j] * (.05 + .30 * rng.random()); wreath.append(leaf(ring[(j + (k > 0)) % 96] + D[j] * .06, way, D[j], .80 + .35 * rng.random(), .21))
        if j % 6 == 3: wreath.append(lathe([(.01, -.13), (.10, -.07), (.12, 0), (.09, .08), (.01, .13)], ring[j] + D[j] * .2 + up * (.2 * (-1) ** j), 10))

    # ---- sceptre and its eagle
    foot = np.array([grip[0] + .9, 0, grip[2] + 1.0]); lean = (grip - foot) / np.linalg.norm(grip - foot); tip = grip + lean * 8.2
    staff = [rod(foot, tip, .34, .30, 20)] + [lathe([(.01, -.35), (.45, -.3), (.62, 0), (.45, .3), (.01, .35)], foot + lean * h, 20) for h in (4, 12, 20, 28)] + [lathe([(.01, -.5), (.5, -.45), (.8, 0), (.85, .25), (.5, .5), (.01, .5)], tip, 24)]
    e = Grid(tip + [-2.2, .2, -3.4], tip + [2.2, 5.6, 2.6], .06); t = tip + up * 2.4
    bird = cone(e, t + [0, .3, -.1], t + [0, -.6, -.9], .95, .55, (1, 1, 1)); bird = smin(bird, cone(e, t + [0, .4, 0], t + [0, 1.6, .55], .62, .40), .4); bird = smin(bird, ellipsoid(e, t + [0, 1.95, .75], (.42, .42, .52)), .2)
    bird = smin(bird, cone(e, t + [0, 1.95, 1.15], t + [0, 1.62, 1.5], .20, .05), .1)
    for s in (-1, 1):
        bird = smin(bird, cone(e, t + [s * .75, .75, -.05], t + [s * .55, -1.35, -1.75], .62, .16, (.45, 1, 1)), .15); bird = smin(bird, cone(e, t + [s * .38, -.5, 0], t + [s * .42, -1.7, .15], .40, .16), .15)
        for k in (-1, 0, 1): bird = smin(bird, cone(e, t + [s * .42, -1.75, .1], t + [s * .42 + k * .18, -1.9, .55], .12, .05), .06)
    bird = smin(bird, cone(e, t + [0, -.8, -1.1], t + [0, -1.9, -2.2], .5, .30, (1.3, .5, 1)), .25)
    p = np.stack(np.broadcast_arrays(e.x, e.y, e.z), -1).reshape(-1, 3) - t
    feather = np.abs(np.sin(p[:, 1] * 6 + 1.2 * np.abs(np.sin(p[:, 0] * 7 + np.floor(p[:, 1] * 1.9) * 1.6)))) ** .6; bird = bird - (.06 * feather).reshape(e.n) * (e.y < t[1] + 1.5)
    staff.append(obj('eagle', *e.mesh(bird)))
    return {'zeus_skin': gather([body], 84000, ZEUS_SCALE, (lambda p: p[:, 1] - eye[1] + 3.1 - .55 * ((p - eye) @ fwd + 1.5), 46000)),
            'zeus_robe': gather([robe], 90000, ZEUS_SCALE), 'zeus_hair': gather(curls, 100000, ZEUS_SCALE),
            'zeus_wreath': gather(wreath, 22000, ZEUS_SCALE), 'zeus_sceptre': gather(staff, 22000, ZEUS_SCALE)}


def wing(root, s, span, S=1.):
    """A raised wing: three tiers of overlapping feathers on a curved arm. s = 1 for the figure's left."""
    parts = []; arm = lambda t: root + np.array([s * span * (.50 * t + .16 * np.sin(t * 3)), span * (.62 * np.sin(t * 1.9) - .10 * t), -span * (.16 + .34 * t) * t]) 
    rows = []
    for t in np.linspace(0, 1, 26):
        r = .95 * S * (1 - .72 * t); a = np.linspace(0, 2 * np.pi, 14, endpoint=False); rows.append([arm(t) + [0, r * np.cos(u) * 1.0, r * .5 * np.sin(u)] for u in a])
    parts.append(sheet(rows, True, 0, 1))
    for tier, (n, long, wide, back) in enumerate(((17, .80, .070, .0), (15, .47, .062, .030), (13, .25, .055, .055))):
        for i in range(n):
            t = .05 + .95 * i / (n - 1); p = arm(t); q = -.42 + 1.62 * t ** 1.25          # inner feathers hang, outer ones sweep up and out
            way = np.array([s * (.18 + .75 * t), -np.cos(q), -.34 - .1 * t]); way /= np.linalg.norm(way)
            L = span * long * (.72 + .42 * np.sin(t * 2.4)) ; w = span * wide * (1 + .15 * np.sin(i * 2.1)); across = np.cross(way, [0, 0, 1.]); across /= np.linalg.norm(across); face = np.cross(across, way)
            if face[2] < 0: face = -face
            rows = []
            for u in np.linspace(0, 1, 9):
                h = w * (np.sin(np.pi * min(.5, .16 + u * .7))) * (1 - max(0, (u - .82) / .18) ** 2 * .85)
                rows.append([p + way * L * u + across * k * h + face * (span * back + .004 * span * (i % 3) - .20 * abs(k) * h - .10 * L * u * u + (.05 * h if k == 0 else 0)) for k in (-1, -.5, 0, .5, 1)])
            parts.append(sheet(rows, False, .012 * span, 0))
    return parts


girl = [('head/head-oval', .5), ('nose/nose-greek-incr', .7), ('neck/neck-scale-vert-incr', .3)]
def dress(g, drop, blow=0., rise=8.6, seed=1):
    """A thin peplos: follows the body closely above, streams back in deep folds below, belted at the waist."""
    P = g.P; hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; sh = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; top = sh[1] - .5
    low = drop; q = np.linspace(0, 2 * np.pi, 200, endpoint=False); D = np.c_[np.sin(q), np.zeros(200), np.cos(q)]; rows = []; prev = None
    half = abs(g.at('upperarm01.L')[0] - sh[0]) + 1.0; waist = hip[1] + 3.6
    far = np.ones(len(P), bool)
    for s_ in 'LR':
        for a, b, wide in ((g.at(f'upperarm01.{s_}'), g.at(f'lowerarm01.{s_}'), 1.75), (g.at(f'lowerarm01.{s_}'), g.at(f'wrist.{s_}', 'tail'), 2.4), (g.at(f'wrist.{s_}'), g.at(f'metacarpal3.{s_}', 'tail') * 2 - g.at(f'wrist.{s_}'), 3)):
            k = np.clip(((P - a) @ (b - a)) / (b - a).dot(b - a), 0, 1); far &= np.linalg.norm(P - a - k[:, None] * (b - a), axis=1) > wide
    for y in np.linspace(top, low, 84):
        near = (np.abs(P[:, 0] - sh[0]) < (half if y > hip[1] + 5 else 8)) & far; s = P[(np.abs(P[:, 1] - y) < .45) & near]
        c = np.array([hip[0] * .5 + sh[0] * .5, 0, np.median(s[:, 2]) if len(s) else hip[2]]) if y > hip[1] - 2 else c
        r = ((s - c) @ D.T).max(0) if len(s) else prev; r = gaussian_filter1d(r, 5, mode='wrap')
        t = np.clip((hip[1] + 1 - y) / (hip[1] + 1 - low), 0, 1)
        if prev is not None and t > 0: r = np.maximum(r, prev * (.997 - .010 * (1 - t)))
        prev = r
        fine = pleat(q * 15 + .8 * np.sin(q * 3 + seed) + .5 * np.sin(y * .5)) ; deep = pleat(q * 8.5 + 1.4 * np.sin(q * 2 + seed) + t * 1.3)
        belt = np.exp(-((y - waist) / .38) ** 2); blouse = np.exp(-((y - waist - 1.2) / .8) ** 2) + .8 * np.exp(-((y - waist + 1.1) / .8) ** 2)
        front = np.clip(np.cos(q), 0, 1) * (1 - .7 * t)
        amp = (.12 + 1.35 * t ** .8) * (1 - .55 * front) ; r = r + .16 + .20 * fine * (1 - .8 * belt) * (1 - t) + amp * (deep * .75 + .15 * fine) + .42 * blouse * (.6 + .5 * fine) - .10 * belt
        p = c + D * r[:, None]; back = np.clip(-np.cos(q), 0, 1); p[:, 2] -= blow * t ** 1.3 * (.35 + 1.0 * back); p[:, 0] += .25 * blow * t ** 1.5 * np.sin(q * 3 + t * 2) * back
        p[:, 1] = y - .5 * t * (deep - .5) + blow * .22 * t ** 2 * back; rows.append(p)
    return sheet(gaussian_filter(np.array(rows), (.7, .5, 0), mode=('nearest', 'wrap', 'nearest')), True, .10)


def bun(g, size=1.):
    """Waved hair drawn back into a knot."""
    body = g.body(0, 0); v, n = arrays(body); eye, fwd, right = g.frame(); rel = v - eye; f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right; rng = np.random.default_rng(3)
    scalp = np.flatnonzero((u_ > 1.35 - 1.25 * np.clip((-f_ - .7) / 2.0, 0, 1.5)) & (np.abs(r_) < 3) & (f_ < .1) & (u_ > -1.6)); knot = eye - fwd * 4.3 + np.array([0, .3, 0]); pick = []
    for i in rng.permutation(scalp):
        if all(((v[i] - v[j]) ** 2).sum() > .30 for j in pick): pick.append(i)
    k = Locks(eye - [3.6, 4.0, 6.4], eye + [3.6, 4.6, 2], .075)
    for i in pick:
        p = v[i]; to = knot - p; to -= n[i] * to.dot(n[i]) * .9; L = min(np.linalg.norm(knot - p), 1.5); k.strand(curl(p, to + n[i] * .1, L, .09, 1.6, rng.random() * 6, 9), .27, .20, .06)
    for j in range(9): a = j * .7; k.strand(curl(knot + [np.cos(a) * .35, np.sin(a) * .35, .1], [np.cos(a + 1.5), np.sin(a + 1.5), -.5], .9, .25, 1, a, 8), .38, .2, .08)
    k.strand([knot + [0, 0, .3], knot + [0, 0, -.3]], .75, .7, .1)
    return [body, k.object()]


def nike(scale=1 / 9.6):
    g = Figure(girl, {
        'upperleg01.L': (.04, -1, .10), 'upperleg02.L': (.04, -1, .12), 'lowerleg01.L': (.02, -1, -.10), 'lowerleg02.L': (.02, -1, -.12), 'foot.L': (.05, -1.1, 1), 'foot.R': (-.05, -1.1, 1),
        'upperleg01.R': (-.06, -1, .42), 'upperleg02.R': (-.06, -1, .44), 'lowerleg01.R': (-.02, -1, -.38), 'lowerleg02.R': (-.02, -1, -.42),
        'clavicle.R': (-1, .1, 0), 'upperarm01.R': (-.62, -.42, 1), 'upperarm02.R': (-.60, -.38, 1), 'lowerarm01.R': (.10, .34, 1), 'lowerarm02.R': (.14, .36, 1), 'wrist.R': (.1, .3, 1),
        'clavicle.L': (1, .1, 0), 'upperarm01.L': (.62, -.42, 1), 'upperarm02.L': (.60, -.38, 1), 'lowerarm01.L': (-.10, .34, 1), 'lowerarm02.L': (-.14, .36, 1), 'wrist.L': (-.1, .3, 1)},
        {'head': ((1, 0, 0), 6), 'spine03': ((1, 0, 0), 5)}, {'L': 38, 'R': 38}, age='female-young', muscle=(.15, .85))
    parts = bun(g) + [dress(g, 1.6, 6.5)]
    back = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2
    for s in (-1, 1): parts += wing(np.array([s * .9, back[1] - 1.4, back[2] - 1.5]), s, 23, 1.25)
    # the victor's wreath and ribbon between her hands
    a, b = g.at('metacarpal3.R', 'tail'), g.at('metacarpal3.L', 'tail'); c = (a + b) / 2 + [0, .2, .4]; r = np.linalg.norm(a - b) / 2 + .1; rng = np.random.default_rng(2)
    q = np.linspace(0, 2 * np.pi, 40, endpoint=False); ring = lambda t: c + np.array([np.cos(t) * r, .28 * np.sin(t) * r, np.sin(t) * r * .95])
    parts.append(sheet([[ring(t) + np.array([np.cos(u) * np.cos(t), np.sin(u), np.cos(u) * np.sin(t)]) * .16 for u in np.linspace(0, 2 * np.pi, 7, endpoint=False)] for t in np.r_[q, q[:1]]], True, 0, 0))
    for t in q:
        for k in (-1, 1): parts.append(leaf(ring(t), ring(t + .1) - ring(t) + np.array([np.cos(t) * k, .3 * rng.random(), np.sin(t) * k]) * .28, np.array([0, 1., 0]), 1.15, .22))
    return {'nike': gather(parts, 26000, scale)}


def athlete(scale=1 / 21.):
    g = Figure(strong, {
        'upperleg01.L': (.07, -1, .04), 'upperleg02.L': (.06, -1, .04), 'lowerleg01.L': (.04, -1, -.04), 'lowerleg02.L': (.04, -1, -.05),
        'upperleg01.R': (-.14, -1, .16), 'upperleg02.R': (-.13, -1, .18), 'lowerleg01.R': (-.10, -1, -.22), 'lowerleg02.R': (-.10, -1, -.24),
        'clavicle.R': (-1, .3, 0), 'upperarm01.R': (-1, .32, .30), 'upperarm02.R': (-1, .34, .32), 'lowerarm01.R': (.34, 1, .30), 'lowerarm02.R': (.40, 1, .28), 'wrist.R': (.7, .8, .1),
        'clavicle.L': (1, 0, 0), 'upperarm01.L': (.34, -1, -.06), 'upperarm02.L': (.32, -1, -.04), 'lowerarm01.L': (.22, -.55, 1), 'lowerarm02.L': (.20, -.52, 1), 'wrist.L': (.1, -.3, 1)},
        {'spine03': ((0, 0, 1), -4), 'spine02': ((0, 0, 1), 5), 'neck01': ((0, 1, 0), -8), 'head': ((1, 0, 0), 8)}, {'L': 40, 'R': 45})
    P = g.P; parts = [g.body(1.0, 0), g.skirt(9.5, 9, .5, 1.6, 1.2)]
    eye, fwd, right = g.frame(); c = eye - fwd * 1.8 + [0, 1.35, 0]; rng = np.random.default_rng(4); near = P[np.abs(P[:, 1] - c[1]) < .4]; q = np.linspace(0, 2 * np.pi, 44, endpoint=False)
    ring = lambda t: c + np.cos(t) * fwd * 2.35 + np.sin(t) * right * 2.12
    for t in q:
        for k in (-1, 1): parts.append(leaf(ring(t), (ring(t + .1) - ring(t)) + np.array([0, k * .3, 0]), np.cos(t) * fwd + np.sin(t) * right, .95, .2))
    # a palm branch in the lowered hand, and a cloak over that forearm
    hand = g.at('metacarpal3.L', 'tail'); stem = [hand + [0, -2.4, -.3], hand + [.2, 4, .1], hand + [.9, 9.5, -.2], hand + [2.6, 14, -.8]]
    from scipy.interpolate import CubicSpline
    line = CubicSpline(range(4), stem); parts += [rod(line(a), line(a + .25), .13, .11, 8) for a in np.arange(0, 3, .25)]
    for a in np.linspace(1.0, 3, 24):
        for k in (-1, 1): way = line(min(3, a + .1)) - line(a - .1); way /= np.linalg.norm(way); parts.append(leaf(line(a), way + np.array([k * .75, 0, 0]), np.array([0, 0, 1.]), 2.6 - .5 * (a - 1), .2))
    el, wr = g.at('lowerarm01.L'), g.at('wrist.L'); rows = []
    for t in np.linspace(-1, 1, 46):
        u = np.linspace(.08, .72, 26); line_ = el + (wr - el) * u[:, None]; f = np.sin(u * 34 + t) * .5 + .5; side = np.sin(np.clip(t, -.09, .09) / .09 * np.pi / 2); down = np.maximum(0, abs(t) - .09) * (15 if t > 0 else 12)
        rows.append(line_ + np.c_[side * (1.25 + .35 * f * (1 + .06 * down)), np.full(26, 1.25 * np.cos(side * np.pi / 2) - down - .2), .5 * f * down * .1])
    parts.append(sheet(rows, False, .16))
    return {'athlete': gather(parts, 13000, scale)}


def river(scale=1 / 21.):
    """Kladeos and Alpheios lay in the corners of the east pediment, leaning up on one elbow."""
    g = Figure(strong, {
        'upperleg01.L': (1, -.02, .22), 'upperleg02.L': (1, -.02, .22), 'lowerleg01.L': (1, -.30, .02), 'lowerleg02.L': (1, -.32, .02),
        'upperleg01.R': (1, .34, .50), 'upperleg02.R': (1, .36, .50), 'lowerleg01.R': (.62, -1, .25), 'lowerleg02.R': (.60, -1, .25), 'foot.L': (.9, .1, .6), 'foot.R': (1, -.5, .3),
        'spine05': (-.80, .62, .05), 'clavicle.R': (-1, -.2, .1), 'upperarm01.R': (-.35, -1, .15), 'upperarm02.R': (-.35, -1, .15), 'lowerarm01.R': (-.2, -.05, 1), 'lowerarm02.R': (-.2, -.02, 1),
        'clavicle.L': (1, .2, .1), 'upperarm01.L': (.8, .1, .5), 'upperarm02.L': (.8, .08, .5), 'lowerarm01.L': (1, -.2, .5), 'lowerarm02.L': (1, -.2, .5)},
        {'spine04': ((0, 0, 1), -8), 'spine03': ((0, 0, 1), -14), 'spine02': ((0, 0, 1), -12), 'neck01': ((0, 0, 1), -12), 'head': ((0, 0, 1), -10)}, {'L': 20, 'R': 20})
    body = g.body(1.1, .9); v, _ = arrays(body); hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; store(body, v - hip + [0, 2.6, 0])     # the marble floor hides what lies lower
    return {'river': gather([body], 9000, scale)}


def sphinx(scale=1.):
    """Seated winged sphinx, 1 m tall per unit of scale, for the arms of the throne."""
    g = Figure(girl, {}, {}, {'L': 0, 'R': 0}, age='female-young', muscle=(0, 1)); neck = g.at('neck01'); parts = bun(g); k = 3.0 / 7.0
    for o in parts:
        v, _ = arrays(o); store(o, (v - neck) * k + [0, 6.75, 1.75])
    bm = parts[0].data; v, _ = arrays(parts[0]); keep = [list(p.vertices) for p in bm.polygons if v[list(p.vertices)].mean(0)[1] > 6.75 and np.abs(v[list(p.vertices)].mean(0)[0]) < .95]
    bpy.data.objects.remove(parts[0]); parts[0] = obj('head', v, keep)
    q = Grid((-2.6, -.2, -5.6), (2.6, 8, 4.2), .07); d = cone(q, (0, 4.9, 1.1), (0, 2.2, -2.5), 1.35, 1.45); d = smin(d, cone(q, (0, 5.4, 1.35), (0, 7.35, 1.55), .95, .62), .6); d = smin(d, ellipsoid(q, (0, 4.9, 1.7), (1.15, 1.3, 1.0)), .4)
    for s_ in (-1, 1):
        d = smin(d, cone(q, (s_ * .75, 4.6, 1.5), (s_ * .82, 2.4, 2.1), .72, .42), .4); d = smin(d, cone(q, (s_ * .82, 2.4, 2.1), (s_ * .82, .45, 2.0), .42, .36), .2); d = smin(d, ellipsoid(q, (s_ * .82, .32, 2.55), (.46, .36, .85)), .2)
        d = smin(d, ellipsoid(q, (s_ * 1.15, 1.9, -2.2), (.85, 1.7, 1.75)), .35); d = smin(d, cone(q, (s_ * 1.35, .9, -1.7), (s_ * 1.35, .42, -.4), .5, .36), .3); d = smin(d, ellipsoid(q, (s_ * 1.35, .32, .0), (.45, .34, .8)), .2)
        for j in (-1, 0, 1):
            for z in (3.2, .62): d = np.minimum(d + 0, 9); d = smin(d, ellipsoid(q, (s_ * (.82 if z > 2 else 1.35) + j * .26, .26, z), (.15, .2, .3)), .08)
    for a, b in zip([(0, 1.3, -3.6), (1.2, .5, -4.6), (2.0, .4, -3.2)], [(1.2, .5, -4.6), (2.0, .4, -3.2), (2.1, .4, -1.6)]): d = smin(d, cone(q, a, b, .24, .2), .15)
    parts.append(obj('lion', *q.mesh(d)))
    for s_ in (-1, 1): parts += wing(np.array([s_ * .85, 4.6, .3]), s_, 5.4, .55)
    return {'sphinx': gather(parts, 12000, scale / 10.2)}


def main():
    makers = dict(zeus=zeus, nike=nike, athlete=athlete, river=river, sphinx=sphinx)
    names = sys.argv[4:] or list(makers); figures = {}
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True); figures.update(makers[name]())
    for name, (v, f) in figures.items():
        print(name, len(f), 'triangles', v.min(0).round(1), v.max(0).round(1))
        if len(sys.argv) > 3: np.savez(f'{sys.argv[3]}/{name}.npz', v=v, f=f)
    if sys.argv[2] != '-': export(figures, sys.argv[2], 2.4)

if __name__ == "__main__": main()
