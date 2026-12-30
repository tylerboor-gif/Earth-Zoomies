"""Sculpts the figures of the Temple of Artemis at Ephesus: the goddess herself with her tall crown and
her sheath of beasts, the ring of people around the foot of the carved columns, the Amazon, a stag and a doe, and the cranes.
Usage: python build_artemis_figures.py MAKEHUMAN_DATA OUT.glb [PARTS_FOLDER [names...]]
Needs bpy, numpy, scipy and scikit-image. The people start from MakeHuman's CC0 base mesh."""
import sys
import numpy as np
import bpy
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter
from sdf import Grid, cone, ellipsoid, smax, smin, fbm
from figure import Figure, Skin, apply, arrays, export, lathe, lock, obj, rod, sheet, store
from build_olympia_figures import blend, bun, carve_face, dress, gather, girl, leaf, pleat, strong, wing
from build_mausoleum_figures import FWD, RIGHT, UP, V, below, bodice, combed, cord, himation, lion, stand, thin

def mesh(parts, tris): return gather(parts, tris, 1.)

def place(v, at, way, size=1., up=UP):
    """Points of a small model that looks along +z, turned to look along way and moved to at."""
    way = way / np.linalg.norm(way); x = np.cross(up, way); x /= np.linalg.norm(x); y = np.cross(way, x); return at + size * (np.outer(v[:, 0], x) + np.outer(v[:, 1], y) + np.outer(v[:, 2], way))

# ---------------------------------------------------------------- animals
def horn(points, r0, r1, sides=9):
    """A smooth tapering tine through the points."""
    P = np.array(points); D = np.gradient(P, axis=0); rows = []
    for i, (p, d) in enumerate(zip(P, D)):
        d = d / np.linalg.norm(d); x = np.cross(d, FWD if abs(d[2]) < .8 else UP); x /= np.linalg.norm(x); y = np.cross(x, d); r = r0 + (r1 - r0) * i / (len(P) - 1); rows.append([p + (x * np.cos(a) + y * np.sin(a)) * r for a in np.linspace(0, 2 * np.pi, sides, endpoint=False)])
    return sheet(rows, True, 0, 0)

def deer(stag=True, graze=False):
    """A fallow deer, standing. Metres, looking along +z."""
    g = Grid((-.42, -.02, -1.0), (.42, 1.75 if not graze else 1.35, 1.35), .0088); c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat); e = lambda p, r: ellipsoid(g, p, r)
    d = c((0, .80, .30), (0, .815, -.36), .190, .182, (.82, 1, 1)); d = smin(d, e((0, .75, .34), (.135, .205, .19)), .08); d = smin(d, e((0, .85, -.42), (.140, .160, .24)), .12); d = smin(d, e((0, .955, .20), (.05, .07, .18)), .08)
    for s in (-1, 1): d = smin(d, e((s * .075, .80, -.44), (.095, .21, .20)), .05); d = smin(d, c((s * .08, .92, .24), (s * .105, .68, .36), .06, .07, (.7, 1, 1)), .04)
    if graze: N = [V(0, .86, .42), V(0, .72, .66), V(.02, .50, .82), V(.03, .33, .90)]; H, M = V(.03, .30, .91), V(.05, .05, 1.03)
    else: N = [V(0, .87, .42), V(0, 1.05, .60), V(.01, 1.24, .68), V(.02, 1.37, .73)]; H, M = V(.02, 1.40, .75), V(.10, 1.30, 1.01)
    for a, b, ra, rb in ((N[0], N[1], .165, .112), (N[1], N[2], .112, .082), (N[2], N[3], .082, .066)): d = smin(d, c(a, b, ra, rb, (.74, 1, 1)), .05)
    line = (M - H) / np.linalg.norm(M - H); side = np.cross(UP if not graze else FWD, line); side /= np.linalg.norm(side); top = np.cross(line, side)
    d = smin(d, c(H, H + line * .11, .073, .060), .03); d = smin(d, c(H + line * .10, M, .050, .031), .025); d = smin(d, c(H + line * .04 - top * .03, H + line * .15 - top * .028, .045, .028), .02); d = smin(d, e(M + line * .006, (.027, .025, .027)), .01)
    for s in (-1, 1):
        eye = H + line * .095 + side * s * .052 + top * .020; d = smin(d, c(eye - line * .02 + top * .02, eye + line * .03 + top * .012, .016, .012), .012); d = smax(d, -e(eye + side * s * .010, (.014, .014, .016)), .005); d = smin(d, e(eye, (.0155, .0155, .0165)), .002)
        d = smax(d, -c(M - top * .013 + side * s * .024, M - line * .055 - top * .018 + side * s * .030, .003, .002), .003); d = smax(d, -e(M + line * .022 + side * s * .015 + top * .008, (.007, .008, .008)), .004)
        root = H - line * .015 + side * s * .055 + top * .035; tip = root + side * s * .135 + top * .085 - line * .03; mid = (root + tip) / 2 + top * .012
        ear = smin(c(root, mid, .020, .036), c(mid, tip, .036, .005), .01); ear = smax(ear, -c(root + line * .028 + side * s * .02, mid + line * .032, .012, .025), .006); ear = smax(ear, -c(mid + line * .032, tip + line * .02, .025, .002), .006); d = smin(d, ear, .012)
    for s in (-1, 1):                                                        # legs: slim, one hind and one fore leg a step ahead
        x, k = s * .088, .07 * s
        el, kn, fe = V(x, .60, .30 + k * .4), V(x, .385, .335 + k), V(x, .115, .32 + k)
        d = smin(d, c(V(x, .74, .34), el, .085, .055, (.8, 1, 1)), .04); d = smin(d, c(el, kn, .050, .027), .03); d = smin(d, e(kn, (.027, .038, .030)), .015); d = smin(d, c(kn, fe, .0215, .0175), .015); d = smin(d, e(fe, (.023, .026, .026)), .012)
        toe = fe + V(0, -.062, .030); d = smin(d, c(fe, toe, .019, .021), .01)
        for u in (-1, 1): d = smin(d, c(toe + V(u * .011, .0, 0), toe + V(u * .014, -.040, .022), .017, .013), .004)
        k = -.10 * s; st, ho, fe = V(s * .115, .60, -.32 + k * .3), V(x, .44, -.62 + k), V(x, .120, -.555 + k)
        d = smin(d, c(V(s * .075, .80, -.44), st, .125, .070, (.72, 1, 1)), .08); d = smin(d, c(V(s * .08, .74, -.56), V(x, .55, -.56 + k * .7), .085, .038, (.75, 1, 1)), .05); d = smin(d, c(st, ho, .064, .029, (.8, 1, 1)), .04); d = smin(d, e(ho + V(0, .012, -.012), (.025, .042, .036)), .015)
        d = smin(d, c(ho, fe, .0245, .019, (.9, 1, 1.1)), .02); d = smin(d, e(fe, (.024, .026, .027)), .012); toe = fe + V(0, -.062, .030); d = smin(d, c(fe, toe, .020, .021), .01)
        for u in (-1, 1): d = smin(d, c(toe + V(u * .011, 0, 0), toe + V(u * .014, -.040, .022), .017, .013), .004)
    d = smin(d, c((0, .955, -.60), (0, .80, -.70), .034, .020, (1.3, 1, 1)), .02)
    v, f = g.mesh(gaussian_filter(d, .6)); body = obj('deer', v, f); v, n = arrays(body); store(body, v + n * (.0022 * fbm(v, 14., 3, 2) + .0018 * np.sin((v[:, 2] + .2 * v[:, 1]) * 95) * np.exp(-((v[:, 2] - .02) / .17) ** 2 - ((v[:, 1] - .80) / .10) ** 2))[:, None]); parts = [body]
    if stag:
        for s in (-1, 1):
            R = H + line * .035 + side * s * .030 + top * .060; B = lambda *p: R + (side * s * p[0] + top * p[1] - line * p[2]) * .74
            beam = [B(0, 0, 0), B(.06, .14, .10), B(.17, .30, .16), B(.24, .47, .12), B(.23, .62, .02)]; bend = CubicSpline(np.linspace(0, 1, 5), beam)
            parts.append(horn([bend(t) for t in np.linspace(0, 1, 24)], .0185, .006))
            parts.append(rod(B(0, -.012, 0), B(0, .012, .004), .026, .024, 12))
            for t, way, L in ((.07, (.02, .06, -.16), 1), (.42, (.05, .08, -.15), .95), (.66, (.08, .13, -.06), 1.05), (.80, (.12, .12, .02), 1), (.9, (.06, .13, .08), .9)):
                L *= .72; p = bend(t); q1 = p + (side * s * way[0] + top * way[1] * .5 - line * way[2]) * .6 * L; q2 = p + (side * s * way[0] + top * way[1] * 1.6 - line * way[2]) * L; parts.append(horn(CubicSpline([0, .5, 1], [p, q1, q2])(np.linspace(0, 1, 9)), .0125, .003))
    return parts

def beasts():
    return {'stag': mesh(deer(True), 15000), 'doe': mesh(deer(False, True), 11000)}

def crane():
    """A crane at rest, one foot drawn up; and one with its neck bent to feed. Metres, looking along +z."""
    out = {}
    for name in ('crane', 'cranefeed'):
        feed = name != 'crane'; g = Grid((-.22, -.02, -.62), (.22, 1.42, .72), .0068); c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat)
        d = c((0, .74, .12), (0, .70, -.14), .115, .100, (.86, 1, 1)); d = smin(d, c((0, .70, -.12), (0, .60, -.36), .085, .030, (.9, 1, 1)), .05)
        N = [V(0, .80, .16), V(0, .90, .30), V(.02, 1.02, .30), V(.04, 1.17, .26), V(.06, 1.29, .32)] if not feed else [V(0, .77, .18), V(0, .74, .36), V(.02, .58, .46), V(.03, .38, .47), V(.03, .22, .53)]
        bend = CubicSpline(np.linspace(0, 1, 5), N); T = np.linspace(0, 1, 25)
        for a, b in zip(T, T[1:]): r = lambda t: .048 * (1 - t) ** 2.4 + .0185; d = smin(d, c(bend(a), bend(b), r(a), r(b)), .02)
        H = bend(1.); look = V(.25, -.10, 1) if not feed else V(.05, -.85, .5); look /= np.linalg.norm(look); d = smin(d, c(H - look * .01, H + look * .030, .036, .029), .02); d = smin(d, c(H + look * .035, H + look * .155, .014, .004), .010)
        for s in (-1, 1):
            d = smin(d, c((s * .085, .78, .10), (s * .070, .68, -.30), .072, .030, (.42, 1, 1)), .02)                                          # folded wing
            hip = V(s * .045, .64, -.02)
            if s > 0 or feed: kn, an = V(s * .045, .36, -.05 - .04 * s * feed), V(s * .045, .02, .02 + .06 * s * feed)
            else: kn, an = V(s * .045, .40, .12), V(s * .035, .44, -.12)
            d = smin(d, c(hip, hip * .55 + kn * .45, .036, .013), .02); d = smin(d, c(hip * .55 + kn * .45, kn, .0105, .0095), .008); d = smin(d, ellipsoid(g, kn, (.014, .016, .014)), .008); d = smin(d, c(kn, an, .0095, .0090), .006)
            for a in (-.6, 0, .6, 3.1):
                p = V(np.sin(a), -.15 if (s > 0 or feed) else -1.6, np.cos(a)); d = smin(d, c(an, an + p * (.085 if a < 3 else .035), .0085, .0055), .006)
        v, f = g.mesh(gaussian_filter(d, .45)); o = obj('crane', v, f); v, n = arrays(o)
        feather = np.abs(np.sin(v[:, 2] * 42 + 2 * np.abs(np.sin(v[:, 1] * 38)))) ** .6 * blend(np.abs(v[:, 0]), .04, .07) * (v[:, 1] > .5) * (v[:, 2] < .16); store(o, v + n * (.004 * feather)[:, None]); parts = [o]; rng = np.random.default_rng(1)
        for k in range(17):                                                  # the drooping plumes over the tail
            s = (k % 5 - 2) / 2; r = rng.random(3); p0 = V(s * .06, .70 + .02 * r[0], -.24 - .05 * r[1]); pts = np.array([p0 + V(s * .05 * u, .05 * np.sin(u * 2) - .30 * u ** 1.7 * (.8 + .4 * r[2]), -.20 * u) for u in np.linspace(0, 1, 9)]); parts.append(lock(pts, np.tile(V(s * .5, .4, -.8), (9, 1)), .024, .012, 2, 8))
        out[name] = mesh(parts, 5200)
    return out

def kilt(g, *shape):
    """A short pleated skirt measured on the body alone, so that an arm beside it doesn't push it out."""
    P = g.P; far = np.ones(len(P), bool)
    for s in 'LR':
        for a, b in ((f'upperarm01.{s}', f'lowerarm01.{s}'), (f'lowerarm01.{s}', f'wrist.{s}')): a, b = g.at(a), g.at(b); k = np.clip(((P - a) @ (b - a)) / (b - a).dot(b - a), 0, 1.4); far &= np.linalg.norm(P - a - k[:, None] * (b - a), axis=1) > 2.6
    g.P = P[far & (np.abs(P[:, 0]) < 6)]; o = g.skirt(*shape); g.P = P; return o

# ---------------------------------------------------------------- the goddess
def artemis(S=1 / 36.):
    """Artemis of Ephesus: a stiff sheath covered with rows of beasts, a collar of rows of pendants, open hands, a crown like a temple. One unit high without the crown."""
    g = Figure(girl + [('mouth/mouth-upperlip-volume-incr', .5), ('mouth/mouth-lowerlip-volume-incr', .5), ('chin/chin-width-incr', .2)] + [(f'eyes/{s}-eye-{t}', w) for s in 'lr' for t, w in (('scale-incr', .7), ('height2-incr', .7))], {
        **{f'{b}.{s}': (k * .015, -1, 0) for s, k in (('L', 1), ('R', -1)) for b in ('upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02')}, 'foot.L': (.05, -.35, 1), 'foot.R': (-.05, -.35, 1),
        **{f'{b}.{s}': w for s, k in (('L', 1), ('R', -1)) for b, w in (('clavicle', (k, .02, 0)), ('upperarm01', (k * .34, -1, .02)), ('upperarm02', (k * .34, -1, .06)), ('lowerarm01', (k * .72, .10, 1)), ('lowerarm02', (k * .72, .12, 1)), ('wrist', (k * .55, .22, 1)))}},
        {}, {'L': 12, 'R': 12}, age='female-young', muscle=(.1, .9), twist={'lowerarm02.L': 35, 'lowerarm02.R': -35})
    body = g.body(0, 0, levels=3); v, n = arrays(body); eye, fwd, right = g.frame(); v = v * .7 + .3 * carve_face(v, n, eye, fwd, right); store(body, v); v, n = arrays(body); rng = np.random.default_rng(4)
    hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; sh = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; neck = g.at('neck01'); waist = hip[1] + 3.6; axis = V(0, 0, hip[2] * .6 + sh[2] * .4)
    dress_, gold = [], []; Q = np.linspace(0, 2 * np.pi, 240, endpoint=False)
    # the sheath: nearly a round post, a little wider below, with raised bands that make the panels
    low, high = 3.4, waist + .3; wide = lambda y: 4.35 - .55 * blend(y, low, high) + .35 * blend(-y, -8, -low); deep = lambda y: wide(y) * .86
    ring = lambda y, o=0., q=Q: np.c_[np.sin(q) * (wide(y) + o), np.full(len(q), y), np.cos(q) * (deep(y) + o)] + axis
    dress_.append(sheet([ring(y) for y in np.linspace(low, high, 40)], True, 0, 0)); rows = 6; tall = (high - low - .5) / rows
    for i in range(rows + 1):
        y = low + .2 + i * tall; dress_.append(sheet([ring(y + a, b) for a, b in ((-.26, -.05), (-.24, .22), (-.10, .28), (-.07, .20), (.07, .20), (.10, .28), (.24, .22), (.26, -.05))], True, 0, 0))
        for q in np.linspace(0, 2 * np.pi, 72, endpoint=False): p = ring(y, .22, np.array([q]))[0]; dress_.append(lathe([(.001, -.07), (.07, 0), (.001, .07)], p, 6))
    PANELS = [-2.02, -1.18, -.40, .40, 1.18, 2.02]
    for q in PANELS + [2.86, -2.86]:
        p = np.array([ring(y, .02, np.array([q]))[0] for y in np.linspace(low, high, 20)]); way = np.array([np.cos(q), 0, -np.sin(q)]); out = np.array([np.sin(q), 0, np.cos(q)])
        dress_.append(sheet([[a + way * w + out * o for a in p] for w, o in ((-.24, -.05), (-.21, .24), (-.08, .20), (.08, .20), (.21, .24), (.24, -.05))], False, 0, 0))
    # beasts lean out of the panels: lions, stags, rams with curled horns, bees and roses
    def small(o, tris, voxel=0):
        if voxel: o = obj('one', *gather(o if isinstance(o, list) else [o], 300000, 1.)); p, n = arrays(o); store(o, p + n * voxel * .5); apply(o, 'REMESH', mode='VOXEL', voxel_size=voxel)
        return gather(o if isinstance(o, list) else [o], tris, 1.)
    L = np.load(f'{sys.argv[3]}/lion.npz') if len(sys.argv) > 3 else None; lv, lf = (L['v'], L['f']) if L is not None else lion()['lion']; lv, lf = small(obj('lion', lv, lf), 60000, .0105); keep = (lv[lf].mean(1)[:, 2] > .34) & (lv[lf].mean(1)[:, 1] > .62); lv, lf = small(obj('lion', lv, lf[keep]), 5200); q = np.radians(-30); lv = lv - V(.03, 1.06, .50); lv = np.c_[lv[:, 0] * np.cos(q) + lv[:, 2] * np.sin(q), lv[:, 1], lv[:, 2] * np.cos(q) - lv[:, 0] * np.sin(q)]
    dv, df = small(deer(True), 26000); keep = (dv[df].mean(1)[:, 2] > .30) & (dv[df].mean(1)[:, 1] > .60); dv, df = small(obj('stag', dv, df[keep]), 4200); dv = dv - V(0, 1.06, .42)
    def ram():
        gr = Grid((-.4, -.5, -.05), (.4, .42, .75), .016); c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(gr, a, b, ra, rb, flat); d = c((0, -.22, .05), (0, .02, .25), .23, .16, (.9, 1, 1)); d = smin(d, c((0, .10, .30), (0, -.10, .58), .125, .075, (.85, 1, 1)), .05); d = smin(d, c((0, .16, .27), (0, .05, .5), .07, .045), .04)
        for s in (-1, 1):
            d = smin(d, ellipsoid(gr, (s * .10, .07, .42), (.03, .024, .026)), .01); d = smax(d, -ellipsoid(gr, (s * .035, -.09, .64), (.016, .012, .02)), .01); T = np.linspace(0, 5.4, 22); pts = [V(s * (.09 + .030 * t), .06 + .125 * np.cos(t) * (1 - .04 * t), .26 - .125 * np.sin(t) * (1 - .04 * t)) for t in T]
            for i in range(21): d = smin(d, c(pts[i], pts[i + 1], .058 - .0021 * i, .056 - .0021 * i), .006)
        p = np.stack(np.broadcast_arrays(gr.x, gr.y, gr.z), -1).reshape(-1, 3); wool = np.abs(np.sin(p[:, 0] * 30) * np.sin(p[:, 1] * 30 + p[:, 2] * 22)).reshape(gr.n) ** .7 * (gr.y < -.02) * (gr.z < .4); d = d - .022 * wool; return small(obj('ram', *gr.mesh(gaussian_filter(d, .5))), 2400)
    rv, rf = ram()
    def bee():
        parts = [lathe([(.001, -.62), (.10, -.52), (.17, -.38), (.13, -.30), (.19, -.20), (.15, -.12), (.17, -.02), (.10, .04), (.15, .14), (.15, .24), (.08, .30), (.12, .38), (.09, .46), (.001, .49)], (0, 0, 0), 18)]
        for s in (-1, 1): parts += [leaf(V(s * .10, .18, .06), V(s * .8, -.55, .1), FWD, .78, .17), leaf(V(s * .10, .10, .05), V(s * .5, -.8, .1), FWD, .6, .13), cord([V(s * .04, .44, .05), V(s * .10, .60, .09), V(s * .20, .66, .06)], .016)]
        return small(parts, 1200)
    def rose():
        parts = [lathe([(.001, .20), (.10, .17), (.13, .08), (.13, 0)], (0, 0, 0), 14)]
        for k in range(12): a = k * np.pi / 6; way = V(np.cos(a), .30 if k % 2 else .12, np.sin(a)); parts.append(leaf(way * .06, way, V(0, 1, 0), .56 if k % 2 else .46, .17))
        v, f = small(parts, 900); return v[:, [0, 2, 1]] * [1, -1, 1], f
    bv, bf = bee(); ov, of = rose(); kinds = {'lion': (lv, lf, 4.1, .05), 'stag': (dv, df, 3.0, .15), 'ram': (rv, rf, 3.9, .05), 'bee': (bv, bf, 2.3, .0), 'rose': (ov, of, 2.1, .0)}
    order = [['stag', 'bee', 'rose'], ['ram', 'rose', 'bee'], ['lion', 'bee', 'rose'], ['stag', 'rose', 'bee'], ['ram', 'bee', 'rose'], ['lion', 'rose', 'bee']]
    for i in range(rows):
        y = low + .2 + (i + .5) * tall
        for q, k in ((-.79, 0), (0., 0), (.79, 0), (-1.60, 1), (1.60, 1), (-2.45, 2), (2.45, 2), (np.pi, 2)):
            kind = order[i][k]; bv_, bf_, size, off = kinds[kind]; size *= tall / 3.0 * .86; out = V(np.sin(q), 0, np.cos(q)); at = ring(y, .05, np.array([q]))[0]
            dress_.append(obj(kind, place(bv_, at + out * off, out + (UP * -.05), size), bf_))
    # the pleated hem over her feet
    rows_ = []
    for t in np.linspace(0, 1, 26): y = low + .3 - t * 3.0; r = 4.05 + 1.15 * t ** 1.4; fold = pleat(Q * 15) * (.18 + .55 * t); rows_.append(np.c_[np.sin(Q) * (r + fold), y - .35 * t * fold + .9 * t ** 3 * np.clip(np.cos(Q), 0, 1) ** 4, np.cos(Q) * (r * .86 + fold)] + axis)
    dress_.append(sheet(rows_, True, .14, 0))
    # belt with roses
    gold.append(sheet([ring(high + a, b) for a, b in ((-.42, 0), (-.36, .42), (.0, .52), (.36, .42), (.42, 0))], True, 0, 0))
    for q in np.linspace(0, 2 * np.pi, 18, endpoint=False): out = V(np.sin(q), 0, np.cos(q)); gold.append(obj('rose', place(ov, ring(high, .48, np.array([q]))[0], out, .66), of))
    # upper body under a close shawl, then the rows of pendants
    top = sh[1] + .9; chest = lambda y: 4.0 + .55 * blend(y, waist, sh[1] - 1.5) - 1.75 * blend(y, sh[1] - .8, top + 1.4)
    torso = lambda y, q, o=0.: np.array([np.sin(q) * (chest(y) + o), y, np.cos(q) * (chest(y) * .72 + o)]) + V(0, 0, sh[2] * .8)
    dress_.append(sheet([[torso(y, q, .10 * pleat(np.array(q * 22))) for q in Q] for y in np.linspace(waist, top + 1.0, 34)], True, 0, 0))
    span = sh[1] - .6 - (waist + .6)
    for r, (count, reach, size) in enumerate(((7, .92, .86), (8, 1.08, 1.0), (9, 1.14, 1.06), (8, 1.04, 1.02))):
        y = sh[1] - .9 - span * (r + .0) / 3.7
        for q in np.linspace(-reach, reach, count):
            p = torso(y, q, .05); out = V(np.sin(q) * .9, -.10, np.cos(q)); out /= np.linalg.norm(out); down = -UP + out * .62; down /= np.linalg.norm(down); a = np.cross(down, out); a /= np.linalg.norm(a); b = np.cross(a, down)
            prof = [(.001, -.45), (.34, -.35), (.46, -.05), (.58, .45), (.66, .95), (.62, 1.35), (.46, 1.68), (.24, 1.86), (.001, 1.92)]; dress_.append(sheet([[p + down * h * size + (a * np.cos(t) + b * np.sin(t)) * w * size for t in np.linspace(0, 2 * np.pi, 16, endpoint=False)] for w, h in prof], True, 0, 1))
    # collar: a thick garland of everlastings, a flat band of signs, and acorns
    def necklace(y, o, drop, r0, make, count, reach=2.0):
        for q in np.linspace(-reach, reach, count): p = torso(y - drop * np.cos(q * .75) ** 2, q, o); out = V(np.sin(q), .35, np.cos(q)); make(p, out / np.linalg.norm(out), q)
    pts = [torso(sh[1] + 1.15 - 2.0 * np.cos(q * .5) ** 2, q, .35) for q in np.linspace(-np.pi, np.pi, 40)]; gold.append(cord(pts, .40, .04, 12))
    for q in np.linspace(-2.6, 2.6, 30): p = torso(sh[1] + 1.15 - 2.0 * np.cos(q * .5) ** 2, q, .72); gold.append(obj('rose', place(ov, p, V(np.sin(q), .5, np.cos(q)), .85), of))
    necklace(sh[1] + 1.45, .22, 1.35, 0, lambda p, o, q: gold.append(lathe([(.001, -.42), (.12, -.30), (.17, -.08), (.20, .02), (.08, .10), (.001, .16)], p, 10)), 23, 1.7)
    # sleeves of the thin chiton, close to the arm down to the elbow
    for s_ in 'LR':
        k = 1 if s_ == 'L' else -1; a, b, w = g.at(f'upperarm01.{s_}'), g.at(f'lowerarm01.{s_}'), g.at(f'wrist.{s_}'); path = [a + V(-k * .9, .5, 0), a * .6 + b * .4, b + V(k * .1, -.2, -.1), b * .55 + w * .45]; bend = CubicSpline([0, .4, .8, 1.15], path); rows_ = []
        for t in np.linspace(0, 1.15, 34):
            d = bend(t, 1); d /= np.linalg.norm(d); x = np.cross(d, FWD if abs(d[2]) < .8 else UP); x /= np.linalg.norm(x); y = np.cross(x, d); th = np.linspace(0, 2 * np.pi, 48, endpoint=False); r = 1.72 - .32 * t + .10 * pleat(th * 5 + t * 5) + .08 * pleat(np.full(48, t * 19)); rows_.append([bend(t) + (x * np.cos(u) + y * np.sin(u)) * q for u, q in zip(th, r)])
        dress_.append(sheet(rows_, True, .10, 0))
        for t in (1.12, .82): d = bend(t, 1); d /= np.linalg.norm(d); x = np.cross(d, UP); x /= np.linalg.norm(x); y = np.cross(x, d); gold.append(cord([bend(t) + (x * np.cos(u) + y * np.sin(u)) * (1.62 - .3 * t + .22) for u in np.linspace(0, 2 * np.pi, 24)], .17, .04, 8))
        # knotted fillets of wool, from her hand to the ground
        h = g.at(f'metacarpal3.{s_}', 'tail') * .6 + w * .4 + V(0, -.5, 0); foot = V(h[0] + k * .5, 0, h[2] + .5); T = np.linspace(0, 1, 90); prof = []; line_ = lambda t: h + (foot - h) * t + V(k * .5 * np.sin(t * np.pi), 0, 0)
        gold.append(sheet([[line_(t) + (.20 + .30 * abs(np.sin(t * np.pi * 9)) ** 3 + .10 * (t > .9)) * V(np.cos(u), 0, np.sin(u)) for u in np.linspace(0, 2 * np.pi, 12, endpoint=False)] for t in T], True, 0, 0)); gold.append(lathe([(.001, .5), (.35, .45), (.7, .2), (.85, 0)], (foot[0], 0, foot[2]), 16))
        for j in range(8): u = j * np.pi / 4; gold.append(cord([foot + V(0, 1.2, 0), foot + V(np.cos(u) * .32, .7, np.sin(u) * .32), foot + V(np.cos(u) * .45, .2, np.sin(u) * .45)], .09, .06, 6))
    # hair: a row of curls along the brow, then two long tresses each side
    skull = Skin(v, n); hair = []
    rel = v - eye; f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right
    for tier, (h0, r0) in enumerate(((1.62, .30), (2.0, .30))):
        for a in np.linspace(-1.35, 1.35, 13 - tier):
            y = h0 - .62 * a * a * .55; way = fwd * np.cos(a) + right * np.sin(a); c0 = eye - fwd * 1.5 + UP * y; hit = (np.abs(u_ - y) < .12) & (np.linalg.norm(np.outer(rel @ way, way) - rel + np.outer(u_, UP) - 0, axis=1) < 9); m = v[hit]; al = (m - c0) @ way; near = np.linalg.norm((m - c0) - np.outer(al, way) - np.outer((m - c0)[:, 1], UP), axis=1) < .35
            if not (near & (al > 0)).any(): continue
            p = c0 + way * (al[near & (al > 0)].max() + .05); T = np.linspace(0, 8.2, 15); x = np.cross(UP, way); hair.append(cord([p + (x * np.cos(t) + UP * np.sin(t)) * (r0 * (1 - t / 10.5)) + way * (.10 + .02 * t) for t in T], .115, .06, 7))
    for s in (-1, 1):
        for j in range(3): x0 = eye + right * s * (1.95 + .28 * j) - fwd * (1.7 + .5 * j) - UP * .4; hair.append(lock(np.array([x0 + right * s * (.35 * t + .10 * np.sin(t * 16 + j)) + fwd * (1.5 * t ** 1.3) - UP * 6.6 * t for t in np.linspace(0, 1, 34)]), np.tile(right * s * .7 + fwd * .7, (34, 1)), .42, .34, 3, 12))
    # crown: a veil that spreads into a disc behind the head, with griffins' heads; then three storeys, the uppermost a little temple
    c = eye - fwd * 1.75; base = eye[1] + 1.95; disc = []
    for a in np.linspace(-2.2, 2.2, 60): disc.append([c - fwd * (.75 + .25 * abs(np.sin(a * 9))) + (right * np.sin(a) * 1.02 + UP * np.cos(a) * .98) * q + UP * .3 for q in np.linspace(1.4, 5.0, 14)])
    dress_.append(sheet(disc, False, .22, 0)); rim = [c - fwd * .75 + (right * np.sin(a) * 1.02 + UP * np.cos(a) * .98) * 5.0 + UP * .3 for a in np.linspace(-2.2, 2.2, 60)]; gold.append(cord(rim, .20, .06, 8))
    for a in (-1.75, -1.25, -.78, .78, 1.25, 1.75): p = c - fwd * .55 + (right * np.sin(a) + UP * np.cos(a)) * 3.95 + UP * .3; gold.append(obj('lion', place(lv, p, fwd + right * .1 * np.sign(a), 1.9), lf))
    rows_ = []; low_ = eye[1] - 7.2
    for t in np.linspace(0, 1, 40):                                          # veil down the back
        a = np.linspace(-1, 1, 70) * np.radians(118 - 40 * t); y = eye[1] + 1.5 - 9.0 * t; w = 2.55 + 2.7 * blend(t, .15, .75); f0 = pleat(np.linspace(-1, 1, 70) * 11) * (.08 + .3 * t); rows_.append(np.c_[np.sin(a) * (w + f0), np.full(70, y), -np.cos(a) * (w * .95 + f0)] + V(c[0], 0, c[2] + .1 - .9 * blend(t, .2, .8)))
    dress_.append(sheet(rows_, False, .16, 0))
    at = V(c[0], base, c[2] + .05); prof = [(2.05, -.45), (2.42, -.35), (2.5, -.1), (2.36, .1), (2.28, .25), (2.28, 1.75), (2.52, 1.85), (2.60, 2.05), (2.50, 2.2), (2.15, 2.3), (2.12, 3.9), (2.36, 4.0), (2.44, 4.2), (2.3, 4.35), (1.9, 4.45), (1.86, 4.6)]; gold.append(lathe(prof, at, 64))
    for tier, (y, r, size, kind) in enumerate(((1.0, 2.25, 1.75, 'lion'), (3.15, 2.1, 1.65, 'ram'))):
        for q in np.linspace(0, 2 * np.pi, 10, endpoint=False): out = V(np.sin(q), 0, np.cos(q)); vv, ff, *_ = kinds[kind]; gold.append(obj(kind, place(vv, at + out * r + UP * y, out, size), ff))
    # the little temple on top
    y0 = at + UP * 4.5
    for q in np.linspace(0, 2 * np.pi, 12, endpoint=False): out = V(np.sin(q), 0, np.cos(q)); gold.append(lathe([(.26, 0), (.26, .12), (.17, .2), (.15, 1.7), (.26, 1.85), (.27, 2.0)], y0 + out * 1.62, 10))
    gold.append(lathe([(1.2, 0), (1.2, 2.0), (1.92, 2.0), (1.98, 2.2), (1.9, 2.4), (2.05, 2.5), (1.95, 2.7), (1.1, 3.35), (.3, 3.75), (.32, 4.0), (.001, 4.2)], y0, 48))
    for q in np.linspace(0, 2 * np.pi, 16, endpoint=False): out = V(np.sin(q), 0, np.cos(q)); gold.append(leaf(y0 + out * 1.95 + UP * 2.6, UP + out * .2, out, .75, .2))
    # only head, neck, hands and feet are seen of her own body
    el = {s: g.at(f'lowerarm01.{s}') for s in 'LR'}; wr = {s: g.at(f'wrist.{s}') for s in 'LR'}; keep = (v[:, 1] > sh[1] + 1.0) | (v[:, 1] < 2.6)
    for s in 'LR': d = (wr[s] - el[s]) / np.linalg.norm(wr[s] - el[s]); keep |= ((v - el[s]) @ d > 1.6) & (np.abs(v[:, 0]) > 2.5) & (v[:, 1] > waist - 2)
    faces = [list(p.vertices) for p in body.data.polygons if all(keep[i] for i in p.vertices)]; used = sorted({i for f in faces for i in f}); ix = {a: b for b, a in enumerate(used)}; skin = obj('skin', v[used], [[ix[i] for i in f] for f in faces]); bpy.data.objects.remove(body)
    return {'artemis_skin': gather([skin], 34000, S, (lambda p: p[:, 1] - eye[1] + 3.2, 22000)), 'artemis_hair': gather(hair, 11000, S), 'artemis_robe': gather(dress_, 170000, S), 'artemis_gold': gather(gold, 90000, S)}

# ---------------------------------------------------------------- the people on the columns
def folk():
    """Hermes, winged Death, a bride and her women, walking around the foot of a column in high relief. A ring one unit in radius."""
    out = {}
    walk = {'upperleg01.L': (.04, -1, .26), 'upperleg02.L': (.04, -1, .28), 'lowerleg01.L': (0, -1, -.06), 'lowerleg02.L': (0, -1, -.06), 'upperleg01.R': (-.06, -1, -.16), 'upperleg02.R': (-.06, -1, -.16), 'lowerleg01.R': (0, -1, -.36), 'lowerleg02.R': (0, -1, -.38)}
    arm = lambda s, u, l: {f'clavicle.{s}': (1 if s == 'L' else -1, 0, 0), f'upperarm01.{s}': u, f'upperarm02.{s}': u, f'lowerarm01.{s}': l, f'lowerarm02.{s}': l}
    def loin(g): return kilt(g, 9.5, 10, .8, 3.0, .6)
    def cape(g, wide=5., long=20): a = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; u = np.linspace(-1, 1, 40); return sheet([[a + V(w * wide * (.8 + .3 * t), 1.6 - .3 * w * w - long * t, -1.9 - .8 * np.sin(t * 3) - .7 * pleat(np.array(w * 9 + t * 2))) for w in u] for t in np.linspace(0, 1, 40)], False, .25, 0)
    def hermes():
        g = Figure(strong, {**walk, **arm('R', (-.35, -1, .25), (-.35, -.25, 1)), **arm('L', (.4, -1, -.15), (.25, -1, .4))}, {'head': ((0, 1, 0), 28)}, {'L': 40, 'R': 70}); b = g.body(.9, 0, levels=1); h = g.at('metacarpal3.R', 'tail'); w = V(-.55, 1, .35); w /= np.linalg.norm(w); staff = [rod(h - w * 6, h + w * 13, .32, .30, 8)]
        for s in (-1, 1): staff.append(cord([h + w * 9 + RIGHT * s * .3, h + w * 11 + RIGHT * s * 1.5, h + w * 13 - RIGHT * s * 1.1, h + w * 15 + RIGHT * s * .9], .26, .05, 6))
        eye, fwd, right = g.frame(); c = eye - fwd * 1.8; hat = lathe([(.01, 3.6), (1.5, 3.3), (2.4, 2.3), (2.6, 1.6), (4.2, 1.35), (4.3, 1.15), (2.5, 1.3)], c, 24); return [b, loin(g), cape(g), hat] + staff
    def death():
        g = Figure(strong, {**stand, **arm('R', (-.5, -1, .1), (-.3, -1, .5)), **arm('L', (.55, -.7, .4), (.3, .5, 1))}, {'head': ((0, 1, 0), -25)}, {'L': 20, 'R': 60}); a = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; parts = [g.body(1., 0, levels=1), loin(g)]
        for s in (-1, 1): parts += wing(V(s * 1.2, a[1] - .5, a[2] - 2), s, 15, 1.1)
        return parts
    def lady(k):
        poses = [{**arm('R', (-.3, -1, .3), (-.1, .5, 1)), **arm('L', (.35, -1, .05), (.1, -.7, .7))}, {**arm('R', (-.35, -1, 0), (-.2, -.6, 1)), **arm('L', (.5, -.8, .4), (-.2, .9, .6))}]
        g = Figure(girl, {**(walk if k else stand), **poses[k]}, {'head': ((0, 1, 0), 22 if k else -18)}, {'L': 30, 'R': 30}, age='female-young', muscle=(.1, .9)); b = g.body(0, 0, levels=2); return [b] + combed(g, b, False, .8, .62, k) + [bodice(g, b, .7, k), below(dress(g, 1., 0, seed=k + 3), g)] + himation(g, 9 + 4 * k, 1 if k else -1, .9, k + 2)
    cast = [hermes, lambda: lady(0), death, lambda: lady(1), lambda: list_('mausolos'), lambda: lady(0)]
    def list_(name):
        d = np.load(f'{sys.argv[3]}/{name}.npz'); return [obj(name, d['v'] * 21, d['f'])]
    figures = []; high = 0
    turns = [.5, -.35, .1, .55, -.5, .3]
    for i, make in enumerate(cast):
        o = gather(make(), 60000, 1.); u = obj('one', *o); p, n = arrays(u); store(u, p + n * .07); apply(u, 'REMESH', mode='VOXEL', voxel_size=.14); v, f = gather([u], 8000 if i != 2 else 10000, 1., (lambda q: q[:, 1] - 31.5, 2800)); c, s = np.cos(turns[i]), np.sin(turns[i]); v = np.c_[v[:, 0] * c + v[:, 2] * s, v[:, 1], -v[:, 0] * s + v[:, 2] * c]; v = v * (.86 if i == 2 else 1); v[:, 1] *= 37.5 / max(36, v[:, 1].max() if i not in (0, 2) else 37.5); figures.append((v, f))
    V_, F_, n0 = [], [], 0; R = 1.; size = 2.42 / 37.5                       # drum radii to a figure's height
    for i, (v, f) in enumerate(figures):
        a = i * np.pi / 3; ang = a + v[:, 0] * size * .92; r = R + np.maximum(v[:, 2] * .52 + 2.0, -1.4) * size * .82; V_.append(np.c_[np.sin(ang) * r, v[:, 1] * size, np.cos(ang) * r]); keep = v[f][:, :, 2].max(1) > -6.4; F_.append(f[keep] + n0); n0 += len(v)
    v, f = np.concatenate(V_), np.concatenate(F_); used, f = np.unique(f, return_inverse=True); return {'folk': (v[used].astype(np.float32), f.reshape(-1, 3).astype(np.int32))}

def amazon(S=1 / 21.):
    """An Amazon at rest after the fight, leaning on her spear, one arm over her head. Life size."""
    g = Figure(girl + [('torso/torso-muscle-pectoral-incr', .2)], {**stand, 'clavicle.R': (-1, 0, 0), 'upperarm01.R': (-.48, -1, -.05), 'upperarm02.R': (-.48, -1, 0), 'lowerarm01.R': (-.34, -1, .42), 'lowerarm02.R': (-.32, -1, .46), 'wrist.R': (-.25, -1, .4),
        'clavicle.L': (1, .1, 0), 'upperarm01.L': (1, -.12, .30), 'upperarm02.L': (1, -.10, .34), 'lowerarm01.L': (.10, 1, .55), 'lowerarm02.L': (.06, 1, .58), 'wrist.L': (.05, 1, .5)}, {'head': ((1, 0, 0), 6), 'spine03': ((0, 0, 1), -4), 'spine02': ((0, 0, 1), 4), 'neck01': ((0, 1, 0), 14)}, {'L': 72, 'R': 66}, age='female-young', muscle=(.55, .45))
    eye, fwd, right = g.frame(); b, hair = bun(g); v, n = arrays(b); store(b, v * .7 + .3 * carve_face(v, n, eye, fwd, right)); parts = [b, hair, bodice(g, b, .28, 5), kilt(g, 12.5, 13, 1.0, 5.0, .8)]
    k = g.at('metacarpal3.R', 'tail'); w = V(-.12, -1, .35); w /= np.linalg.norm(w); parts.append(rod(k - w * 4.5, k + w * 9, .30, .30, 10)); x = np.cross(w, RIGHT); x /= np.linalg.norm(x)
    for q in (-1, 1): parts.append(sheet([[k + w * (7.6 + a * (1 + 2.0 * t ** 1.6)) - x * q * (.2 + 3.4 * t - .5 * a * a * t) + RIGHT * d * (1 - .85 * t) for a in np.linspace(-1, 1, 11)] for d, T in ((-.32, np.linspace(1, 0, 8)), (.32, np.linspace(0, 1, 8))) for t in T], False, .05, 0))
    h = g.at('metacarpal3.L', 'tail'); foot = V(h[0] + .8, 0, h[2] + .6); w = (h - foot) / np.linalg.norm(h - foot); parts += [rod(foot, h + w * 19, .30, .27, 12), lathe([(.28, 0), (.46, .3), (.40, .9), (.95, 1.7), (.62, 3.2), (.001, 5.2)], h + w * 19, 12)]
    hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; q = np.linspace(0, 2 * np.pi, 60, endpoint=False); W = [hip + UP * (4.4 + .12 * np.sin(t * 2)) + V(np.sin(t) * 3.75, 0, np.cos(t) * 2.9 + .1) for t in np.r_[q, q[:1]]]; parts.append(cord(W, .32, .05, 8))
    # her shield, shaped like a half moon, and the axe rest against a post at her side
    s0 = V(-8.6, 0, -2.2); parts += [lathe([(2.3, 0), (2.3, .5), (2.0, .7), (1.75, 1.0), (1.65, 11.2), (1.95, 11.5), (2.1, 12.2), (.001, 12.3)], s0 + V(0, 0, -1.6), 28)]; out = []
    for t in np.linspace(0, 2 * np.pi, 72, endpoint=False): x, y = np.cos(t), np.sin(t); r = 4.7 - 2.6 * np.exp(-((t - np.pi / 2) / .42) ** 2); out.append((x * r, y * r))
    out = np.array(out); parts.append(sheet([[s0 + V(p[0] * k, 5.0 + p[1] * k - .8 * (1 - k), 1.1 + .8 * (1 - k * k) + dz) for p in out] for k, dz in ((1, -.25), (1.03, 0), (1, .22), (.9, .22), (.86, .05), (.5, .05), (.02, .05))], True, 0, 0))
    u = obj('one', *gather(parts, 900000, 1.)); p, n = arrays(u); store(u, p + n * .06); apply(u, 'REMESH', mode='VOXEL', voxel_size=.115); return {'amazon': gather([u], 34000, S, (lambda p: p[:, 1] - eye[1] + 3.2, 13000))}

FAR = {'folk': 13000, 'amazon': 6000, 'stag': 6500, 'doe': 5500, 'crane': 2200, 'cranefeed': 2200, 'artemis_robe': 26000, 'artemis_gold': 20000}

def main():
    makers = dict(beasts=beasts, crane=crane, artemis=artemis, folk=folk, amazon=amazon)
    names = sys.argv[4:] or list(makers); figures = {}
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True); figures.update(makers[name]())
    figures.update({f'{name}_far': thin(*figures[name], tris) for name, tris in FAR.items() if name in figures})
    if 'folk_far' in figures: figures['folk_low'] = thin(*figures['folk_far'], 3600)      # across the water and in it
    for name, (v, f) in figures.items():
        print(name, len(f), 'triangles', v.min(0).round(2), v.max(0).round(2))
        if len(sys.argv) > 3: np.savez(f'{sys.argv[3]}/{name}.npz', v=v, f=f)
    if sys.argv[2] != '-': export(figures, sys.argv[2], .5)

if __name__ == '__main__': main()
