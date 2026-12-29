"""Sculpts the figures of Giza: a pharaoh enthroned, a crisp little sphinx for the avenue, the jackal that
watches the burial chamber, and a long-horned cow for the river meadows. Each stands on y 0 and faces +z (metres).
Usage: python build_giza_figures.py MAKEHUMAN_DATA OUT.glb [PARTS_FOLDER [names...]]
Needs bpy, numpy, scipy and scikit-image. The faces start from MakeHuman's CC0 base mesh."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from sdf import Grid, box, cone, ellipsoid, smax, smin, fbm
from figure import Figure, apply, arrays, export, lathe, much, obj, rod, sheet, store
V = lambda *a: np.array(a, float)
young = [('head/head-oval', .4), ('nose/nose-greek-incr', .5), ('torso/torso-vshape-incr', .5), ('torso/torso-muscle-pectoral-incr', .4), ('stomach/stomach-tone-incr', .6)] + \
    [(f'armslegs/{s}-{p}-muscle-incr', .3) for s in 'lr' for p in ('upperarm', 'lowerarm', 'lowerleg')]
LOWER = ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))
def slab(x0, x1, y0, y1, z0, z1):
    """A block with sharp edges: no two sides share a corner point."""
    c = [[x, y, z] for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]; return obj('box', [c[i] for f in LOWER for i in f], [[4 * k + i for i in range(4)] for k in range(6)])

def gather(parts, tris, scale=1.):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    o = parts[0]; bpy.context.view_layer.objects.active = o
    if len(parts) > 1: bpy.ops.object.join()
    apply(o, 'TRIANGULATE')
    tris = much(tris)
    if tris < len(o.data.polygons): apply(o, 'DECIMATE', ratio=tris / len(o.data.polygons))
    v, _ = arrays(o); v = v.copy(); f = np.empty(len(o.data.polygons) * 3, np.int32); o.data.polygons.foreach_get('vertices', f); bpy.data.objects.remove(o); used, f = np.unique(f, return_inverse=True); return v[used] * scale, f.reshape(-1, 3).astype(np.int32)

def headcloth(g, lappets=True):
    """The striped royal headcloth with its brow band, side wings, tail, lappets, cobra and false beard."""
    eye, fwd, right = g.frame(); P = g.P; parts = []; c = eye - fwd * 1.7; q = np.linspace(-np.pi, np.pi, 181)
    way = lambda a: np.outer(np.cos(a), fwd) + np.outer(np.sin(a), right); near = P[np.linalg.norm(P - c, axis=1) < 4.6]
    rim = lambda y, half=.35: gaussian_filter1d((((near[abs(near[:, 1] - y) < half] - c) * [1, 0, 1]) @ way(q).T).max(0), 5, mode='wrap')
    brow, crown = eye[1] + .95, near[:, 1].max(); stripe = lambda y: .075 * np.sign(np.sin(y * 7.2))
    cap = np.array([[*(c * [1, 0, 1] + way(q)[j] * (rim(brow)[j] + .32 + stripe(t * 5.2)) * np.cos(t * 1.5) ** .72)] for t in np.linspace(0, 1, 40) for j in range(180)]).reshape(40, 180, 3)
    cap[:, :, 1] = (brow + (crown + .5 - brow) * np.sin(np.linspace(0, 1, 40) * 1.57))[:, None]; parts.append(sheet(cap, True, .25, 0))
    band = [[*(c * [1, 0, 1] + way(q)[j] * (rim(brow)[j] + o)) + V(0, brow + h, 0)] for h, o in ((-.32, .2), (-.30, .52), (.30, .56), (.34, .3)) for j in range(180)]; parts.append(sheet(np.array(band).reshape(4, 180, 3), True, 0, 0))
    side = np.linspace(1.12, 2 * np.pi - 1.12, 200); drop = eye[1] - 5.8; r0 = rim(brow); base = np.interp(side, np.linspace(0, 2 * np.pi, 181), np.roll(r0[:-1], 90).tolist() + [r0[90]]); rows = []
    for t in np.linspace(0, 1, 90):
        y = brow + (drop - brow) * t; spread = 2.0 * np.sin(min(1, t * 1.25) * 1.45) * (np.abs(np.sin(side)) ** .8) + .35 * t
        rows.append(c * [1, 0, 1] + way(side) * (base + .32 + spread + stripe(y))[:, None] + V(0, y, 0))
    parts.append(sheet(rows, False, .3, 0))
    chest = lambda x, y: P[(abs(P[:, 0] - x) < 1.5) & (abs(P[:, 1] - y) < 1.3), 2].max(initial=-9)
    if lappets:
        for s in (-1, 1):
            rows = []
            for t in np.linspace(0, 1, 60):
                y = eye[1] - 2.3 - 6.6 * t; x = c[0] + s * (2.35 - .15 * t); z = max(chest(x, y), eye[2] - 1.4 + .2 * t) + .3 + stripe(y)
                rows.append([[x + u * 1.0, y, z - .25 * u * u] for u in np.linspace(-1, 1, 12)])
            parts.append(sheet(rows, False, .4, 0))
    chin = eye + fwd * .15 + V(0, -2.35, 0); parts.append(rod(chin, chin + fwd * .55 + V(0, -3.3, 0), .42, .68, 18)); parts.append(rod(chin + fwd * .55 + V(0, -3.3, 0), chin + fwd * .95 + V(0, -3.75, 0), .66, .30, 18))
    # the rearing cobra: a coil, a spread hood and a small head
    foot = c * [1, 0, 1] + fwd * (r0[90] + .55) + V(0, brow - .1, 0); hood = foot + fwd * .35 + V(0, 1.3, 0)
    parts += [rod(foot, hood, .22, .30, 10), rod(hood + V(0, -.5, 0) - fwd * .02, hood + V(0, .45, 0), .52, .34, 12), rod(hood + V(0, .4, 0), hood + V(0, .62, 0) + fwd * .55, .24, .15, 10)]
    return parts, brow, crown, c

def collar(g):
    """A broad collar of beads in five rows."""
    P = g.P; n = g.at('neck01'); rows = []
    for t in np.linspace(0, 1, 26):
        r = 2.1 + 4.3 * t; line = []
        for q in np.linspace(-1.75, 1.75, 90):
            x, z0 = n[0] + np.sin(q) * r * 1.05, np.cos(q); y = n[1] + .5 - .5 * t - 4.6 * t * max(0, z0) ** 1.2 - .9 * abs(np.sin(q)) * t
            near = P[(abs(P[:, 0] - x) < .7) & (abs(P[:, 1] - y) < .7)]; z = near[:, 2].max() if len(near) and z0 > -.1 else n[2] + z0 * r * .8
            line.append([x, y, min(z, n[2] + 4.2) + .12 + .06 * np.sign(np.sin(t * 31)) + .03 * np.sin(q * 60)])
        rows.append(line)
    a = np.array(rows); a[:, :, 2] = gaussian_filter(a[:, :, 2], (0, 2)); return sheet(a, False, .22, 0)

def pharaoh(H=1.):
    """A king enthroned, hands flat on his thighs, about 5 units of throne to 12 of king. One unit is a metre at natural size."""
    g = Figure(young, {
        'upperleg01.L': (.03, -.02, 1), 'upperleg02.L': (.02, -.02, 1), 'lowerleg01.L': (0, -1, .03), 'lowerleg02.L': (0, -1, .03), 'foot.L': (.02, -.42, 1),
        'upperleg01.R': (-.03, -.02, 1), 'upperleg02.R': (-.02, -.02, 1), 'lowerleg01.R': (0, -1, .03), 'lowerleg02.R': (0, -1, .03), 'foot.R': (-.02, -.42, 1),
        **{f'{b}.{s}': (k * x, y, z) for s, k in (('L', 1), ('R', -1)) for b, x, y, z in (('upperarm01', .22, -1, .16), ('upperarm02', .20, -1, .18), ('lowerarm01', -.16, -.40, 1), ('lowerarm02', -.16, -.40, 1), ('wrist', -.05, -.08, 1))}},
        {}, {'L': 4, 'R': 4}, twist={'lowerarm01.L': 45, 'lowerarm02.L': 45, 'lowerarm01.R': -45, 'lowerarm02.R': -45})
    eye, fwd, right = g.frame(); P = g.P; parts, brow, crown, c = headcloth(g); parts = [g.body(0, 0), collar(g)] + parts
    hl, kl = g.at('upperleg01.L'), g.at('lowerleg01.L'); hip = (hl + g.at('upperleg01.R')) / 2; knee = (kl + g.at('lowerleg01.R')) / 2
    # the kilt: a pleated sheath over both thighs, falling square over the knees, with a belt
    q = np.linspace(0, 2 * np.pi, 220, endpoint=False); rows = []; low, high = hip[1] - 2.6, hip[1] + 2.5; wide = abs(kl[0] - knee[0]) + 2.75
    sq = lambda a: np.sign(a) * np.abs(a) ** .45
    for t in np.linspace(0, 1, 60):
        z = hip[2] - 3.4 + (knee[2] + 1.9 - hip[2] + 3.4) * t; top = high - .7 * t + 1.6 * max(0, .18 - t) / .18; mid = (top + low) / 2; pleat = .07 * np.sign(np.sin(q * 34 + 0 * t))
        rows.append(np.c_[hip[0] + sq(np.sin(q)) * (wide + pleat), mid + sq(np.cos(q)) * ((top - low) / 2 + pleat) - .28 * np.exp(-(np.sin(q) / .22) ** 2) * (np.cos(q) > 0) * t, np.full(220, z)])
    parts.append(sheet(rows, True, .2, 0)); parts.append(slab(hip[0] - wide, hip[0] + wide, low - .8, high - .62, knee[2] + 1.55, knee[2] + 2.05))
    waist = [np.c_[hip[0] + np.sin(q) * (4.35 + o), np.full(220, hip[1] + 2.9 + h), hip[2] - .1 + np.cos(q) * (3.25 + o)] for h, o in ((-.7, 0), (-.6, .35), (.6, .30), (.7, 0))]; parts.append(sheet(waist, True, 0, 0))
    # block throne with a low back, panelled sides, a back pillar, and a base under his feet
    back, seat = hip[2] - 4.2, low + .1; W = wide + 1.1; front = knee[2] - 2.6
    parts += [slab(-W, W, 0, seat, back, front), slab(-W, W, seat - .1, seat + 5.2, back - 1.1, back + 1.2), slab(-2.7, 2.7, 0, eye[1] - 1.5, back - 2.0, back + 1.8), slab(-W - .8, W + .8, -2.4, .1, back - 2.6, P[:, 2].max() + 1.4)]
    for s in (-1, 1):
        for y0, y1, z0, z1 in ((.7, 1.2, back + .6, front - .6), (seat - 1.2, seat - .7, back + .6, front - .6), (.7, seat - .7, back + .6, back + 1.1), (.7, seat - .7, front - 1.1, front - .6), (.7, seat * .55, back + 1.1, back + 1.5)): parts.append(slab(min(s * W, s * (W + .22)), max(s * W, s * (W + .22)), y0, y1, z0, z1))
    v, f = gather(parts, 42000, .04 * H); v[:, 1] -= v[:, 1].min(); return v, f

def lion_body(g):
    """A couchant lion, paws forward, tail curled along the right flank. Four units long."""
    c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat)
    d = c((0, .62, -1.35), (0, .74, .15), .46, .50, (.92, 1, 1)); d = smin(d, c((0, .72, .10), (0, 1.20, .50), .50, .37, (1, 1, 1)), .15)
    for s in (-1, 1):
        d = smin(d, ellipsoid(g, (s * .40, .52, -1.25), (.30, .50, .58)), .10); d = smin(d, c((s * .56, .14, -1.35), (s * .58, .13, -.62), .15, .14), .08); d = smin(d, ellipsoid(g, (s * .58, .12, -.52), (.15, .13, .20)), .05)
        d = smin(d, ellipsoid(g, (s * .42, .60, .25), (.20, .42, .32)), .10); d = smin(d, c((s * .42, .19, .10), (s * .42, .17, 1.45), .19, .165), .08); d = smin(d, ellipsoid(g, (s * .42, .16, 1.55), (.20, .165, .24)), .05)
        for k in (-1, 0, 1): d = smax(d, -c((s * .42 + k * .075, .10, 1.78), (s * .42 + k * .07, .27, 1.62), .018, .012), .03)
    T = [V(0, .5, -1.80), V(.35, .16, -1.98), V(.72, .12, -1.6), V(.84, .13, -1.1), V(.80, .35, -.85), V(.70, .42, -.98)]; bend = CubicSpline(range(6), T); t = np.linspace(0, 5, 26)
    for a, b in zip(t, t[1:]): d = smin(d, c(bend(a), bend(b), .062, .062), .02)
    d = smin(d, ellipsoid(g, T[-1], (.09, .10, .13)), .03); return smax(d, -g.y, .01)

def sphinx():
    g = Grid((-1.0, -.05, -2.25), (1.1, 1.75, 1.95), .021); v, f = g.mesh(gaussian_filter(lion_body(g), .7)); body = obj('lion', v, f)
    k = Figure(young, {}, {}, {'L': 10, 'R': 10}); parts, brow, crown, c = headcloth(k, False); eye = k.frame()[0]
    low = eye[1] - 6.; parts = [k.body(0, 0, keep=lambda p: p[1] > low and abs(p[0]) < 3.2)] + parts; S = .125; at = V(0, 2.02, .74)
    for o in parts: w, _ = arrays(o); store(o, (w - eye) * S + at)
    base = slab(-1.02, 1.02, -.42, .04, -2.2, 2.0); v, f = gather([body, base] + parts, 26000); v[:, 1] -= v[:, 1].min(); return v, f

def jackal():
    """The jackal of the necropolis, lying alert on its shrine, long ears up, a scarf at its neck."""
    g = Grid((-.42, -.03, -1.05), (.42, 1.22, 1.05), .0115); c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat); e = lambda p, r: ellipsoid(g, p, r)
    d = c((0, .27, -.55), (0, .33, .10), .155, .185, (.82, 1, 1)); d = smin(d, c((0, .36, .12), (0, .62, .30), .155, .098, (.86, 1, 1)), .06)
    H = V(0, .74, .36); d = smin(d, c((0, .60, .29), H, .092, .090), .03); d = smin(d, c(H + V(0, 0, .03), V(0, .675, .60), .082, .038, (.85, 1, 1)), .03); d = smin(d, e((0, .672, .62), (.033, .032, .035)), .012); d = smin(d, c(H + V(0, .05, .03), H + V(0, .02, .13), .05, .03), .02)
    for s in (-1, 1):
        d = smin(d, e((s * .15, .22, -.55), (.105, .20, .23)), .04); d = smin(d, c((s * .20, .05, -.66), (s * .20, .045, -.22), .05, .042), .03); d = smin(d, e((s * .20, .04, -.16), (.05, .04, .075)), .015)
        d = smin(d, e((s * .13, .27, .16), (.075, .17, .12)), .04); d = smin(d, c((s * .13, .065, .06), (s * .13, .055, .72), .06, .046), .03); d = smin(d, e((s * .13, .048, .80), (.052, .045, .09)), .015)
        root, tip = H + V(s * .052, .055, -.035), H + V(s * .085, .36, -.06); mid = root * .55 + tip * .45; ear = smin(c(root, mid, .038, .050, (1, 1, .55)), c(mid, tip, .050, .006, (1, 1, .55)), .015); ear = smax(ear, -c(root + V(0, .05, .035), tip + V(0, -.05, .02), .026, .010), .008); d = smin(d, ear, .012)
        d = smin(d, e(H + V(s * .055, .018, .075), (.017, .013, .026)), .004); d = smax(d, -c((s * .034, .655, .62), (s * .05, .675, .50), .004, .003), .004)
    T = CubicSpline(range(4), [V(0, .30, -.70), V(.02, .20, -.88), V(.03, .02, -.93), V(.03, -.4, -.92)]); t = np.linspace(0, 3, 14)
    for a, b in zip(t, t[1:]): d = smin(d, c(T(a), T(b), .045, .045), .015)
    d = smax(d, -(g.y + .02), .01); v, f = g.mesh(gaussian_filter(d, .5)); return gather([obj('jackal', v, f)], 12000)

def cow(graze):
    """An Egyptian long-horned cow, standing. Metres, looking along +z."""
    g = Grid((-.75, -.02, -1.35), (.75, 2.35 if not graze else 1.75, 1.65), .0165); c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat); e = lambda p, r: ellipsoid(g, p, r)
    d = c((0, 1.00, .42), (0, 1.02, -.55), .335, .345, (.86, 1, 1)); d = smin(d, e((0, .90, -.05), (.33, .34, .55)), .12); d = smin(d, e((0, 1.20, -.80), (.24, .20, .28)), .12); d = smin(d, e((0, 1.30, .36), (.10, .14, .30)), .12)
    N, H, M = (V(0, 1.10, .62), V(0, 1.42, 1.06), V(0, 1.20, 1.44)) if not graze else (V(0, 1.02, .62), V(0, .52, 1.12), V(0, .10, 1.26))
    d = smin(d, c(N, N * .4 + H * .6, .30, .19, (.62, 1, 1)), .12); d = smin(d, c(N * .4 + H * .6, H, .19, .14, (.75, 1, 1)), .06); line = (M - H) / np.linalg.norm(M - H); up = np.cross(line, V(1, 0, 0)); up = up if (up[1] > 0 or graze and up[2] > 0) else -up
    d = smin(d, c(H, H + line * .24, .135, .105, (.92, 1, 1)), .04); d = smin(d, c(H + line * .22, M, .100, .082, (.95, 1, 1)), .04); d = smin(d, e(M + line * .01, (.088, .075, .075)), .03); d = smin(d, c((0, .86, .70), N * .55 + H * .45 - up * .20, .10, .05, (.25, 1, 1)), .08)
    for s in (-1, 1):
        R = H - line * .06 + V(s * .10, 0, 0) + up * .07; ear = R + V(s * .03, 0, 0) - up * .05; d = smin(d, c(ear, ear + V(s * .20, 0, 0) - up * .05, .035, .045, (1, .6, 1)), .02)
        d = smin(d, e(H + line * .15 + V(s * .098, 0, 0) + up * .035, (.022, .024, .028)), .008); d = smax(d, -e(M + line * .05 + V(s * .042, 0, 0) + up * .02, (.016, .016, .02)), .01)
        x = s * .20
        for a, b, ra, rb in ((V(x * .9, .95, .48), V(x, .62, .50), .15, .085), (V(x, .62, .50), V(x, .36, .52), .080, .058), (V(x, .36, .52), V(x, .12, .50), .046, .042)): d = smin(d, c(a, b, ra, rb, (.8, 1, 1)), .05)
        d = smin(d, e((x, .36, .53), (.058, .07, .062)), .02); d = smin(d, c((x, .10, .51), (x, .035, .55), .052, .068), .015); k = .10 * s
        for a, b, ra, rb in ((V(s * .16, 1.02, -.78), V(s * .21, .74, -.70 + k * .4), .21, .125), (V(s * .21, .74, -.70 + k * .4), V(x, .47, -.90 + k), .115, .060), (V(x, .47, -.90 + k), V(x, .12, -.84 + k), .054, .043)): d = smin(d, c(a, b, ra, rb, (.72, 1, 1)), .06)
        d = smin(d, e((x, .48, -.91 + k), (.05, .075, .07)), .02); d = smin(d, c((x, .10, -.83 + k), (x, .035, -.79 + k), .052, .068), .015)
    d = smin(d, e((0, .62, -.52), (.14, .12, .17)), .06); d = smax(d, -g.y, .005); v, f = g.mesh(gaussian_filter(d, .6)); body = obj('cow', v, f); v, n = arrays(body); store(body, v + n * (.006 * fbm(v, 6., 3, 2))[:, None]); parts = [body]
    def tube(points, r0, r1, sides=10):
        S = CubicSpline(np.linspace(0, 1, len(points)), points); rows = []
        for t in np.linspace(0, 1, 20):
            w = S(t, 1); w /= np.linalg.norm(w); x = np.cross(w, V(0, 0, 1) if abs(w[2]) < .8 else V(0, 1, 0)); x /= np.linalg.norm(x); y = np.cross(w, x); rows.append([S(t) + (x * np.cos(a) + y * np.sin(a)) * (r0 + (r1 - r0) * t) for a in np.linspace(0, 2 * np.pi, sides, endpoint=False)])
        return sheet(rows, True, 0, 0)
    for s in (-1, 1): R = H - line * .08 + V(s * .07, 0, 0) + up * .10; parts.append(tube([R, R + V(s * .20, 0, 0) + up * .10, R + V(s * .36, 0, 0) + up * .34, R + V(s * .32, 0, 0) + up * .66], .040, .008))
    parts += [tube([V(0, 1.28, -1.02), V(.02, 1.05, -1.18), V(.05, .7, -1.16), V(.03, .42, -1.14)], .034, .014), rod(V(.03, .46, -1.14), V(.04, .22, -1.13), .03, .055, 10)]
    return gather(parts, 7000)

MAKE = {'pharaoh': pharaoh, 'sphinx': sphinx, 'jackal': jackal, 'cow': lambda: cow(False), 'cowfeed': lambda: cow(True)}
parts = sys.argv[3] if len(sys.argv) > 3 else None; names = sys.argv[4:]; figures = {}
for name, make in MAKE.items():
    kept = parts and f'{parts}/{name}.npz'
    if kept and os.path.exists(kept) and names and name not in names: d = np.load(kept); figures[name] = d['v'], d['f']; continue
    bpy.ops.wm.read_factory_settings(use_empty=True); figures[name] = make(); print(name, len(figures[name][1]), 'triangles', figures[name][0].min(0).round(2), figures[name][0].max(0).round(2), flush=True)
    if kept: np.savez(kept, v=figures[name][0], f=figures[name][1])
    v, f = figures[name]
export(figures, sys.argv[2], .8)
