"""Sculpts the figures of the Mausoleum at Halicarnassus: the four-horse chariot's horses, the
guardian lions, Mausolos and Artemisia, the family and the hunters on the ledges, and the fighters of the Amazon frieze.
Usage: python build_mausoleum_figures.py MAKEHUMAN_DATA OUT.glb [PARTS_FOLDER [names...]]
Needs bpy, numpy, scipy and scikit-image. The people start from MakeHuman's CC0 base mesh."""
import sys
import numpy as np
import bpy
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter, gaussian_filter1d, grey_opening, median_filter
from sdf import Grid, cone, ellipsoid, smax, smin, fbm
from figure import Figure, Skin, apply, arrays, export, lathe, lock, obj, rod, sheet, store
from build_olympia_figures import blend, carve_face, dress, gather, girl, pleat, strong

V = lambda *a: np.array(a, float)
UP, FWD, RIGHT = V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)

def band(skin, centre, axis, wide, thick, reach=1., n=72, tilt=None):
    """A strap laid around a body: a ring about centre, square to axis, resting on the skin."""
    axis = axis / np.linalg.norm(axis); a = np.cross(axis, RIGHT if abs(axis[0]) < .8 else UP); a /= np.linalg.norm(a); b = np.cross(axis, a); ring = []
    for q in np.linspace(0, 2 * np.pi, n, endpoint=False):
        way = np.cos(q) * a + np.sin(q) * b; far = 0.
        flat = np.abs((skin.v - centre) @ axis) < wide * .9; rel = (skin.v[flat] - centre); along = rel @ way; side = np.linalg.norm(rel - np.outer(along, way) - np.outer(rel @ axis, axis), axis=1)
        hit = along[(side < .05) & (along > 0) & (along < reach)]; far = hit.max() if len(hit) else 0
        ring.append(far)
    ring = np.array(ring); ring = np.where(ring == 0, np.median(ring), ring); ring = gaussian_filter1d(median_filter(ring, 9, mode='wrap'), 1.5, mode='wrap'); q = np.linspace(0, 2 * np.pi, n, endpoint=False); D = np.outer(np.cos(q), a) + np.outer(np.sin(q), b)
    rows = [centre + D * (ring + o)[:, None] + axis * w for o, w in ((-.01, -wide / 2), (thick, -wide / 2), (thick * 1.3, 0), (thick, wide / 2), (-.01, wide / 2))]
    return sheet(rows, True, 0, 0)

def cord(points, r, step=.04, sides=8):
    """A smooth round line through the points."""
    bend = CubicSpline(range(len(points)), points); t = np.linspace(0, len(points) - 1, max(4, int(len(points) / step / 4))); rows = []
    for a in t:
        d = bend(a, 1); d /= np.linalg.norm(d); x = np.cross(d, UP if abs(d[1]) < .9 else RIGHT); x /= np.linalg.norm(x); y = np.cross(x, d); rows.append([bend(a) + r * (np.cos(q) * x + np.sin(q) * y) for q in np.linspace(0, 2 * np.pi, sides, endpoint=False)])
    return sheet(rows, True, 0, 0)

def fine(lo, hi, step, make, blur=.7):
    """Sculpts a small part, such as a head, on a finer grid of its own."""
    g = Grid(lo, hi, step); v, f = g.mesh(gaussian_filter(make(g), blur)); return obj('fine', v, f)

def horse(lift=1, seed=1):
    """A chariot horse in a proud walk, one foreleg raised, neck arched. Metres, life size, looking along +z."""
    g = Grid((-.52, -.02, -1.35), (.52, 2.45, 1.85), .0135); rng = np.random.default_rng(seed)
    c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat); e = lambda p, r: ellipsoid(g, p, r)
    # barrel, chest and croup
    d = c((0, 1.17, .42), (0, 1.20, -.42), .325, .295, (.90, 1, 1)); d = smin(d, e((0, 1.14, .56), (.245, .33, .30)), .12); d = smin(d, e((0, 1.30, -.55), (.245, .235, .42)), .14)
    d = smin(d, e((0, 1.455, .36), (.085, .13, .30)), .12)                       # withers
    for s in (-1, 1):
        d = smin(d, e((s * .135, 1.22, -.62), (.165, .30, .33)), .08); d = smin(d, e((s * .10, 1.05, .76), (.115, .15, .13)), .05)      # thigh, breast muscle
        d = smin(d, c((s * .15, 1.42, .33), (s * .205, 1.05, .66), .10, .125, (.72, 1, 1)), .05)                                      # shoulder blade
        d = smin(d, e((s * .205, 1.05, .40), (.075, .16, .13)), .05)                                                                 # triceps
    # neck: a strong arch, thin from side to side
    N = [V(0, 1.27, .60), V(0, 1.56, .86), V(0, 1.83, .97), V(0, 2.01, 1.05)]
    for (a, b, ra, rb) in ((N[0], N[1], .285, .215), (N[1], N[2], .215, .160), (N[2], N[3], .160, .115)): d = smin(d, c(a, b, ra, rb, (.56, 1, 1)), .07)
    for s in (-1, 1): d = smin(d, c((s * .085, 1.30, .78), (s * .062, 1.80, 1.02), .055, .035), .06)                                  # long neck muscle
    # head, tucked
    P, M = V(0, 2.00, 1.10), V(0, 1.575, 1.435); line = (M - P) / np.linalg.norm(M - P); front = np.cross(line, RIGHT); front = front if front[2] > 0 else -front
    d = smin(d, c(P + line * .02, P + line * .10, .110, .095, (.78, 1, 1)), .045)
    def face(g):
        c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat); e = lambda p, r: ellipsoid(g, p, r)
        head = c(P + line * .02, P + line * .30, .118, .092, (.80, 1, 1)); head = smin(head, c(P + line * .26, M, .090, .068, (.76, 1, 1)), .05)
        for s in (-1, 1):
            head = smin(head, e(P + line * .17 - front * .085 + RIGHT * s * .050, (.036, .115, .105)), .03)                                # cheek
            head = smin(head, c(P + line * .20 + front * .055 + RIGHT * s * .062, P + line * .40 + front * .015 + RIGHT * s * .058, .022, .012), .02)      # cheekbone
            head = smin(head, e(P + line * .165 + front * .060 + RIGHT * s * .082, (.024, .024, .026)), .022)                             # brow
        nose = c(P + line * .05 + front * .085, M + front * .035 - line * .06, .034, .028); head = smin(head, nose, .045)
        head = smin(head, e(M + line * .015, (.056, .066, .066)), .03); head = smin(head, e(M - front * .050 + line * .005, (.040, .036, .042)), .02)
        for s in (-1, 1):
            eye = P + line * .190 + front * .048 + RIGHT * s * .083; head = smax(head, -e(eye + RIGHT * s * .012, (.017, .017, .027)), .008); head = smin(head, e(eye, (.019, .0165, .0175)), .002)
            for k in (-1, 1): head = smin(head, c(eye - line * .025 + RIGHT * s * .006, eye + front * k * .0165 + RIGHT * s * .012, .0035, .0045), .004); head = smin(head, c(eye + front * k * .0165 + RIGHT * s * .012, eye + line * .027 + RIGHT * s * .006, .0045, .0035), .004)
            at = M + front * .034 + RIGHT * s * .043; head = smin(head, e(at, (.024, .028, .028)), .015); head = smax(head, -e(at + RIGHT * s * .016 + line * .006, (.013, .016, .011)), .010)
            head = smax(head, -c(M - front * .022 + RIGHT * s * .062 + line * .03, M - front * .036 + RIGHT * s * .056 - line * .075, .007, .004), .008)       # mouth
            ear = P + front * .02 + RIGHT * s * .062 - line * .05; tip = ear - line * .15 + front * .045 + RIGHT * s * .014
            E = c(ear, (ear * .45 + tip * .55), .030, .034, (.8, 1, 1)); E = smin(E, c(ear * .45 + tip * .55, tip, .032, .006, (.8, 1, 1)), .01); E = smax(E, -c(ear + front * .032 - line * .03, tip + front * .022, .021, .004), .012); head = smin(head, E, .018)
        return head
    # legs
    def foot(at, way):
        nonlocal d
        at = np.array(at, float); way = np.array(way, float) / np.linalg.norm(way); toe = at + way * .115
        d = smin(d, c(at, toe, .036, .040), .03); lo = toe + way * .060; hoof = c(toe - way * .008, lo + FWD * .012, .050, .066); hoof = smax(hoof, -((g.x - lo[0]) * -way[0] + (g.y - lo[1]) * -way[1] + (g.z - lo[2]) * -way[2]), .008)
        d = smin(d, hoof, .006)
    for s in (-1, 1):
        x = s * .165
        if s == lift: el, kn, fe, way = V(x, .96, .46), V(x * .95, .86, .88), V(x * .95, .53, .74), V(0, -.72, -.62)
        else: el, kn, fe, way = V(x, .92, .42), V(x * .95, .52, .47), V(x * .95, .185, .47), V(0, -.86, .50)
        d = smin(d, c(V(x, 1.10, .52), el, .13, .105, (.8, 1, 1)), .07); d = smin(d, c(el, kn, .098, .052, (.86, 1, 1)), .06); d = smin(d, e(kn, (.050, .062, .056)), .03)
        mid = kn + (fe - kn) * .5; d = smin(d, c(kn, fe, .041, .033, (.86, 1, 1)), .03); back = np.cross((fe - kn) / np.linalg.norm(fe - kn), RIGHT); back = back if back[2] < 0 else -back
        d = smin(d, c(kn + back * .035, fe + back * .030, .017, .017), .012); d = smin(d, e(fe + back * .010, (.041, .046, .048)), .025); foot(fe, way)
        x = s * .165; back_ = -.10 if s == lift else .14                        # hind legs, one step apart
        st, ho, fe = V(s * .195, .90, -.40 + back_ * .4), V(x, .575, -.86 + back_), V(x, .175, -.80 + back_ * 1.2)
        d = smin(d, c(V(s * .15, 1.18, -.58), st, .20, .125, (.76, 1, 1)), .08); d = smin(d, c(V(s * .15, 1.12, -.80), V(x, .80, -.76 + back_ * .7), .15, .080, (.72, 1, 1)), .08)
        d = smin(d, c(st, ho, .115, .050, (.78, 1, 1)), .06); d = smin(d, c(ho + V(0, .02, 0), ho + V(0, .055, -.075), .040, .024), .03); d = smin(d, c(ho + V(0, .055, -.075), V(x, .82, -.80 + back_ * .8), .018, .03), .02)
        d = smin(d, e(ho, (.047, .070, .055)), .03); d = smin(d, c(ho, fe, .044, .035, (.86, 1, 1)), .03); d = smin(d, c(ho - V(0, .03, .045), fe - V(0, 0, .032), .018, .017), .012); d = smin(d, e(fe - V(0, 0, .01), (.042, .047, .049)), .025); foot(fe, (0, -.86, .50))
    d = smin(d, c((0, 1.42, -.88), (0, 1.36, -1.02), .065, .05), .05)
    v, f = g.mesh(gaussian_filter(d, .6)); body = obj('horse', v, f); v, n = arrays(body)
    # ribs and cords under the skin, very shallow
    ribs = np.sin((v[:, 2] + .25 * (1.2 - v[:, 1])) * 62) * np.exp(-((v[:, 2] - .0) / .28) ** 2 - ((v[:, 1] - 1.14) / .17) ** 2) * (np.abs(v[:, 0]) > .15)
    store(body, v + n * (.0028 * ribs + .0016 * fbm(v, 7., 3, 2))[:, None]); v, n = arrays(body); skin = Skin(v, n); parts = [body]
    head = fine((-.17, 1.42, .92), (.17, 2.30, 1.62), .0058, face); hv, hn = arrays(head); brow_ = Skin(hv, hn); parts.append(head)
    # clipped mane: a crest of short upright locks, with a tied forelock
    top = [V(0, 1.55, .47), V(0, 1.78, .70), V(0, 1.98, .84), V(0, 2.115, .985), V(0, 2.12, 1.10)]
    crest = CubicSpline(np.linspace(0, 1, 5), top)
    for t in np.linspace(.03, .93, 46):
        p = crest(t); way = np.cross(crest(t, 1) / np.linalg.norm(crest(t, 1)), RIGHT); way = way if way[1] > 0 else -way; p = skin.lift(p - way * .02, 0)[0] if isinstance(skin.lift(p, 0), tuple) else skin.lift(p - way * .02, 0)
        for s in (-1, 1):
            pts = np.array([p - way * .03 + RIGHT * s * .010 + way * (.15 * u) - crest(t, 1) / np.linalg.norm(crest(t, 1)) * (.05 * u * u) + RIGHT * s * .012 * np.sin(u * 3) for u in np.linspace(0, 1, 8)])
            parts.append(lock(pts, np.tile(RIGHT * s, (8, 1)), .026, .018, 2, 10, .6))
    for k in range(5):
        s = (k - 2) * .5; path, outs = brow_.strand(P + front * .07 + RIGHT * s * .03 - line * .02, line + RIGHT * s * .35, .15 + .03 * (k % 2), .02, 1, k, front * -.1, off=(.004, .012), n=9); parts.append(lock(path, outs, .020, .012, 2, 10))
    # tail: long locks, gathered at the root and swinging a little to one side
    for k in range(26):
        a, r = rng.random(2); a = a * 2 * np.pi; r = .055 * np.sqrt(r); root = V(np.cos(a) * r * .8, 1.40 + np.sin(a) * r, -1.0); L = .85 + .32 * rng.random(); w = rng.random() * 6.3; pts = []
        for u in np.linspace(0, 1, 16): pts.append(root + V(np.cos(a) * .10 * np.sin(u * 2.6) + .022 * np.sin(u * 7 + w) + .05 * lift * u * u, .06 * np.sin(np.pi * min(1, u * 3.2)) * (u < .32) - L * u ** 1.35, -.22 * np.sin(min(1, u * 1.7) * np.pi / 2) + .05 * np.sin(a) * np.sin(u * 2.6) + .025 * np.sin(u * 6 + w * 2) + .06 * u))
        outs = np.tile(V(np.cos(a), .1, np.sin(a) - .6), (16, 1)); parts.append(lock(np.array(pts), outs / np.linalg.norm(outs[0]), .036, .026, 3, 12))
    gear = [band(skin, V(0, 1.22, .47), V(0, .10, 1), .085, .014, .45), band(skin, V(0, 1.38, .62), V(0, .50, .87), .070, .018, .34),
            band(brow_, P + line * .30, line, .022, .007, .16), band(brow_, P + line * .085, line + front * -.10, .020, .007, .16)]
    for s in (-1, 1):
        rein = [M - front * .02 + RIGHT * s * .060 - line * .05, V(s * .15, 1.52, 1.12), V(s * .20, 1.56, .55), V(s * .16, 1.62, .0), V(s * .10, 1.72, -.9)]; gear.append(cord(rein, .0085))
        gear += [rod(P + line * .30 + RIGHT * s * .085, P + line * .06 + RIGHT * s * .088 - front * .02, .008, .008, 6), lathe([(.001, -.012), (.030, -.008), (.034, .004), (.001, .014)], M - front * .02 + RIGHT * s * .062 - line * .05, 14)]
    return parts, gear

def lion():
    """A guardian lion, standing with its head turned and its mane in heavy locks. Metres, life size, looking along +z."""
    g = Grid((-.50, -.03, -1.55), (.62, 1.55, 1.15), .0115); rng = np.random.default_rng(3)
    c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat); e = lambda p, r: ellipsoid(g, p, r)
    d = c((0, .82, .34), (0, .80, -.52), .235, .175, (.84, 1, 1)); d = smin(d, e((0, .78, .40), (.215, .27, .26)), .10); d = smin(d, e((0, .84, -.66), (.165, .19, .27)), .10); d = smin(d, c((0, .98, .3), (0, .97, -.6), .06, .05), .09)
    d = smin(d, c((0, .92, .45), (.03, 1.08, .70), .215, .165, (.9, 1, 1)), .1)
    turn_ = np.radians(32); F = V(np.sin(turn_), -.10, np.cos(turn_)); F /= np.linalg.norm(F); R = V(np.cos(turn_), 0, -np.sin(turn_)); U = np.cross(F, R); H = V(.05, 1.16, .78)
    p = lambda f, u, r: H + F * f + U * u + R * r
    d = smin(d, ellipsoid(g, p(-.03, 0, 0), (.115, .115, .115)), .05)
    def face(g):
        c = lambda a, b, ra, rb, flat=(1, 1, 1): cone(g, a, b, ra, rb, flat)
        def blob(at, r):                                                      # ellipsoid in the head's own directions
            q = [(g.x - at[0]) * k[0] + (g.y - at[1]) * k[1] + (g.z - at[2]) * k[2] for k in (R, U, F)]; return (np.sqrt(sum((a / b) ** 2 for a, b in zip(q, r))) - 1) * min(r)
        h = blob(p(0, .02, 0), (.128, .130, .150)); h = smin(h, blob(p(.13, -.040, 0), (.076, .066, .110)), .045)
        h = smin(h, c(p(.02, .085, 0), p(.215, .012, 0), .044, .034), .030); h = smin(h, blob(p(.06, .100, 0), (.075, .040, .05)), .03)                            # bridge of the nose, forehead
        h = smin(h, blob(p(.16, -.112, 0), (.046, .026, .070)), .016); h = smin(h, blob(p(.205, -.118, 0), (.026, .024, .026)), .015)                                 # open jaw, chin
        for s in (-1, 1):
            h = smin(h, blob(p(.198, -.040, s * .036), (.043, .038, .050)), .012); h = smin(h, blob(p(.03, -.035, s * .088), (.046, .060, .065)), .03)              # muzzle pads, cheeks
            h = smin(h, c(p(.142, .076, s * .028), p(.098, .080, s * .096), .023, .017), .010)                                                                      # heavy brow
            eye = p(.134, .036, s * .060); h = smax(h, -blob(eye + F * .016 + R * s * .006, (.030, .019, .022)), .008); h = smin(h, blob(eye, (.021, .021, .021)), .002)
            for k in (-1, 1): h = smin(h, c(p(.156, .030, s * .038), p(.152, .036 + k * .018, s * .064), .005, .006), .004); h = smin(h, c(p(.152, .036 + k * .018, s * .064), p(.122, .040, s * .090), .006, .005), .004)
            h = smin(h, c(p(.150, .008, s * .046), p(.090, -.016, s * .098), .014, .010), .016)                                                                     # cheekbone
            h = smin(h, blob(p(-.055, .130, s * .108), (.040, .046, .022)), .014); h = smax(h, -blob(p(-.032, .134, s * .112), (.024, .030, .018)), .008)           # ears
            for k in range(3): h = smax(h, -c(p(.222 - k * .022, -.030 - k * .012, s * (.056 + k * .012)), p(.160 - k * .02, -.022 - k * .013, s * (.086 + k * .004)), .003, .002), .004)   # whisker lines
            for k in range(2): h = smax(h, -c(p(.145 - k * .03, .062 + k * .03, s * .014), p(.115 - k * .03, .100 + k * .02, s * (.020 + k * .02)), .004, .003), .008)                     # frown
        h = smin(h, blob(p(.240, .012, 0), (.036, .021, .018)), .008)
        for s in (-1, 1): h = smax(h, -blob(p(.256, .004, s * .019), (.010, .009, .013)), .004)
        h = smax(h, -c(p(.262, -.008, 0), p(.246, -.062, 0), .004, .004), .004)
        mouth = c(p(.25, -.088, 0), p(.10, -.086, 0), .028, .036, (1, 1, 1)); mouth = smax(mouth, abs((g.x - p(0, -.086, 0)[0]) * U[0] + (g.y - p(0, -.086, 0)[1]) * U[1] + (g.z - p(0, -.086, 0)[2]) * U[2]) - .013, .008)
        for s in (-1, 1): mouth = smin(mouth, c(p(.225, -.078, s * .030), p(.12, -.080, s * .076), .009, .007), .006)
        h = smax(h, -mouth, .006); h = smin(h, blob(p(.165, -.096, 0), (.026, .008, .055)), .004)                                                                    # tongue
        for s in (-1, 1): h = smin(h, c(p(.224, -.070, s * .030), p(.226, -.090, s * .029), .007, .002), .003); h = smin(h, c(p(.206, -.102, s * .024), p(.208, -.086, s * .024), .006, .002), .003)
        return h
    def paw(at):
        nonlocal d
        d = smin(d, e((at[0], .055, at[2] + .055), (.078, .058, .115)), .035)
        for j in (-1.5, -.5, .5, 1.5): d = smin(d, e((at[0] + j * .036, .042, at[2] + .138 - abs(j) * .012), (.021, .040, .046)), .010)
    for s, z in ((-1, .16), (1, -.06)):
        el, wr = V(s * .165, .58, .30 + z * .3), V(s * .150, .16, .42 + z); d = smin(d, c((s * .15, .82, .38), el, .135, .095, (.8, 1, 1)), .06); d = smin(d, c(el, wr, .082, .054), .05); d = smin(d, c(wr, wr + V(0, -.08, .02), .055, .058), .03); paw(wr)
        z = -z; st, ho, an = V(s * .175, .56, -.42 + z * .3), V(s * .145, .33, -.88 + z), V(s * .145, .10, -.80 + z)
        d = smin(d, c((s * .11, .80, -.64), st, .175, .115, (.72, 1, 1)), .06); d = smin(d, c(st, ho, .098, .046, (.8, 1, 1)), .05); d = smin(d, e(ho + V(0, 0, -.015), (.040, .050, .045)), .03); d = smin(d, c(ho, an, .046, .048), .03); paw(an)
    T = [V(0, .92, -.90), V(.02, .84, -1.10), V(.05, .60, -1.22), V(.09, .34, -1.24), V(.15, .20, -1.33), V(.20, .26, -1.44)]
    for i in range(5): d = smin(d, c(T[i], T[i + 1], .042 - i * .004, .038 - i * .004), .03)
    v, f = g.mesh(gaussian_filter(d, .6)); body = obj('lion', v, f); v, n = arrays(body)
    ribs = np.sin((v[:, 2] + .3 * v[:, 1]) * 60) * np.exp(-((v[:, 2] + .16) / .2) ** 2 - ((v[:, 1] - .80) / .11) ** 2) * (np.abs(v[:, 0]) > .1); store(body, v + n * (.0035 * ribs + .0014 * fbm(v, 9., 3, 1))[:, None]); v, n = arrays(body); parts = [body]; head = fine(H - .30, H + .34, .0052, face); hv, hn = arrays(head); parts.append(head); v, n = np.concatenate([v, hv]), np.concatenate([n, hn]); skin = Skin(v, n)
    # mane: a ruff around the face, then row on row down to the shoulders and breast
    rel = v - H; f_, u_, r_ = rel @ F, rel @ U, rel @ R; back = np.linalg.norm(rel - F * -.02, axis=1)
    mane = (f_ < .035 - .25 * np.clip(-u_ - .05, 0, .2)) & (v[:, 2] > .16 + .35 * np.clip(.85 - v[:, 1], 0, .3)) & (v[:, 1] > .60) & ~((np.abs(u_ - .125) < .05) & (np.abs(np.abs(r_) - .10) < .045) & (f_ > -.1)) & ((np.abs(v[:, 0]) < .19) | (v[:, 1] > .9))
    pick = []
    for i in rng.permutation(np.flatnonzero(mane))[:14000]:
        if all(((v[i] - v[j]) ** 2).sum() > (.040 if back[i] < .26 else .050) ** 2 for j in pick): pick.append(i)
    for i in pick:
        q = v[i]; out = q - H; out -= F * (out @ F); out /= np.linalg.norm(out) + 1e-6; near = blend(-back[i], -.30, -.12); r1 = rng.random(3); s = 1 if out @ R > 0 else -1
        way = out * (.9 * near + .25) - F * .65 - UP * (.55 * (1 - near) + .1)
        path, outs = skin.strand(q - n[i] * .012, way, .17 + .07 * r1[0], .55, .75 + .3 * r1[1], r1[2] * 6.3, -UP * 2.2 - F * 1.5, off=(-.004, .022 + .035 * near), n=15, hook=.7 * s); parts.append(lock(path, outs, .029 + .006 * r1[1], .024, 3, 12, .75, .3))
    for k in range(9):
        a = k * .7; root = T[4] * .6 + T[5] * .4; pts = np.array([root + (T[5] - T[4]) * u * 1.6 + V(np.cos(a) * .035 * np.sin(u * 3), np.sin(a) * .035 * np.sin(u * 3), 0) for u in np.linspace(0, 1, 9)]); parts.append(lock(pts, np.tile(V(np.cos(a), np.sin(a), .01), (9, 1)), .024, .02, 2, 10))
    return {'lion': gather(parts, 42000, 1.)}

def combed(g, body, beard=False, back=1.6, gap=.44, seed=1, veil=False):
    """Long hair brushed back from the brow in carved locks, with or without a short full beard."""
    v, n = arrays(body); eye, fwd, right = g.frame(); rng = np.random.default_rng(seed); skull = Skin(v, n); locks = []
    rel = v - eye; f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right; near = np.abs(r_) < 3
    def spread(where, gap):
        pick = []
        for i in rng.permutation(np.flatnonzero(where & near))[:9000]:
            if all(((v[i] - v[j]) ** 2).sum() > gap * gap for j in pick): pick.append(i)
        return pick
    scalp = (u_ > 1.12 + .22 * np.exp(-(r_ / .5) ** 2) - 1.05 * np.clip((-f_ - .7) / 2.0, 0, 1.9)) & (f_ < .1) & ~((np.abs(u_ + .3) < .75) & (np.abs(r_) > 1.55) & (f_ > -2.35))
    for i in spread(scalp, gap):
        s, r1 = np.sign(r_[i]) or 1, rng.random(3); front = blend(f_[i], -1.4, -.4) * blend(u_[i], .8, 1.5); low = blend(-u_[i], -1.2, .6)
        way = UP * (.9 * front - .5 * (1 - front) - .5 * low) - fwd * (.9 - .5 * front) + right * s * (.5 * front + .15)
        path, outs = skull.strand(v[i] - n[i] * .05, way, 1.25 + .5 * r1[0] + back * low, .42, .8 + .3 * r1[1] + .3 * low, r1[2] * 6.3, -UP * (.45 + .4 * low), off=(-.03, .10 + .20 * front + .18 * low), n=14, hook=.5 * s); locks.append(lock(path, outs, .25 + .05 * r1[1], .18, 3, 12, .75, .35))
    if beard:
        jaw = (u_ < -1.55 + .30 * np.clip(np.abs(r_) - .9, 0, 1) + .90 * np.clip(-f_ - .45, 0, 2.0)) & (u_ > -3.1) & (f_ > -2.2) & (n @ fwd + .5 * np.abs(n @ right) - .7 * n[:, 1] > .1) & ~((np.abs(r_) < .62) & (u_ > -2.2))
        for i in spread(jaw, .32):
            s, r1 = np.sign(r_[i]) or 1, rng.random(3); path, outs = skull.strand(v[i] - n[i] * .04, n[i] * .2 - UP + right * s * .15, .62 + .3 * r1[0], .5, .8, r1[1] * 6, -UP * .8, off=(.02, .16), n=10, hook=.9 * s); locks.append(lock(path, outs, .18, .15, 3, 12, .75, .5))
        for s in (-1, 1):
            for k in range(4):
                t = k / 3; at = (np.abs(r_ - s * (.08 + .34 * t)) < .12) & (np.abs(u_ + 1.29) < .07); start = eye + right * s * (.08 + .34 * t) - UP * 1.29 + fwd * (np.median(f_[at]) - .04)
                path, outs = skull.strand(start, right * s - UP * .3, 1.05 - .25 * t, .15, .6, 1. + k, -UP * 1.0, off=(.0, .10), n=10); locks.append(lock(path, outs, .10, .08, 2, 10))
    return locks

def bodice(g, body, sleeve=.55, seed=1):
    """Thin pleated linen over the breast, back and shoulders, following the body underneath."""
    v, n = arrays(body); m = body.data; neck, sh = g.at('neck01'), (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2
    keep = (v[:, 1] < sh[1] + 1.9 - .55 * np.clip(1.9 - np.abs(v[:, 0] - neck[0]), 0, 1.9) * (v[:, 2] > neck[2])) & (v[:, 1] > hip[1] + 2); fold = pleat(v[:, 0] * 2.6 + .5 * np.sin(v[:, 1] * .8 + seed) + .4 * v[:, 1] * np.sign(v[:, 0]) * .3)
    for s_ in 'LR':
        a, b = g.at(f'upperarm01.{s_}'), g.at(f'lowerarm01.{s_}'); t = (v - a) @ (b - a) / (b - a).dot(b - a); side = 1 if s_ == 'L' else -1; arm = (v[:, 0] - a[0]) * side > -.3; keep &= ~arm | (t < sleeve); fold = np.where(arm & (t > .05), pleat(np.arctan2(v[:, 2] - a[2] - t * (b - a)[2], (v[:, 0] - a[0] - t * (b - a)[0]) * side) * 4 + t * 2), fold)
    faces = [list(q.vertices) for q in m.polygons if all(keep[i] for i in q.vertices)]; used = sorted({i for f in faces for i in f}); at = {a: b for b, a in enumerate(used)}
    o = obj('bodice', (v + n * (.16 + .26 * fold)[:, None])[used], [[at[i] for i in f] for f in faces]); apply(o, 'SOLIDIFY', thickness=.12, offset=-1); return o

def below(o, g, lift=3.2):
    """Cuts a dress off under the cloak, so that its top edge doesn't show across the breast."""
    v = arrays(o)[0]; hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; keep = v[:, 1] < hip[1] + lift; faces = [list(q.vertices) for q in o.data.polygons if all(keep[i] for i in q.vertices)]
    used = sorted({i for f in faces for i in f}); at = {a: b for b, a in enumerate(used)}; new = obj('skirt', v[used], [[at[i] for i in f] for f in faces]); bpy.data.objects.remove(o); return new

def himation(g, low, over=1, reach=1.0, seed=2, thick=.22):
    """A heavy cloak wound about the body: high on one shoulder (over = 1, the figure's left), low under the other arm, in deep slanting folds."""
    P = g.P; hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; sh = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; n = 260; q = np.linspace(0, 2 * np.pi, n, endpoint=False); D = np.c_[np.sin(q), np.zeros(n), np.cos(q)]
    far = np.ones(len(P), bool)
    for s_ in 'LR':
        for a, b, wide in ((g.at(f'upperarm01.{s_}') * .7 + g.at(f'lowerarm01.{s_}') * .3, g.at(f'lowerarm01.{s_}'), 2.2), (g.at(f'lowerarm01.{s_}'), g.at(f'wrist.{s_}', 'tail'), 3.2), (g.at(f'wrist.{s_}'), g.at(f'metacarpal3.{s_}', 'tail') * 2 - g.at(f'wrist.{s_}'), 5.5)):
            k = np.clip(((P - a) @ (b - a)) / (b - a).dot(b - a), 0, 1); far &= np.linalg.norm(P - a - k[:, None] * (b - a), axis=1) > wide
    ys = np.linspace(low, sh[1] + 1.6, 90); radii = []; prev = None
    for y in ys[::-1]:
        half = abs(g.at('upperarm01.L')[0] - sh[0]) + 1.6; pts = P[(np.abs(P[:, 1] - y) < .5) & far & (np.abs(P[:, 0] - sh[0]) < half)]; c = np.array([hip[0] * .5 + sh[0] * .5, 0, hip[2] * .5 + sh[2] * .5])
        r = gaussian_filter1d(np.maximum(((pts - c) @ D.T).max(0), .5), 6, mode='wrap') if len(pts) else prev; r = np.minimum(r, grey_opening(r, 41, mode='wrap') + .3); r = r if prev is None or y > hip[1] else np.maximum(r, prev * .998); prev = r; radii.append(r)
    # a hand held out in front must not push the cloth out with it
    R = gaussian_filter(np.minimum(np.array(radii[::-1]), grey_opening(np.array(radii[::-1]), (31, 1), mode='nearest') + .3), (2, 1.5), mode=('nearest', 'wrap')); top = hip[1] + 3.6 + 5.6 * blend(np.sin(q) * over, -.6, 1.); rows = []
    for t in np.linspace(0, 1, 110):
        y = top + (low - top) * t + .5 * np.sin(q * 3 + 1) * t; k = np.clip((y - low) / (ys[-1] - low) * 89, 0, 88.99); i = k.astype(int); r = R[i, np.arange(n)] * (1 - (k - i)) + R[i + 1, np.arange(n)] * (k - i)
        slant = y * .42 + np.sin(q) * over * -2.6 + .7 * np.sin(q * 2 + seed) + .25 * np.sin(y * .3 + q * 5); deep = pleat(slant * 1.35); hang = pleat(q * 8 + 1.2 * np.sin(q * 2 + seed) + t); leg = blend(t, .55, .9)
        roll = np.exp(-((t - .035) / .035) ** 2)
        r = r + .55 + reach * (.95 * deep * (1 - leg) * blend(t, .03, .12) + (.5 + .9 * t) * hang * leg) + .7 * roll * (1 + .3 * np.sin(q * 14 + t * 60)); p = c + D * r[:, None]; p[:, 1] = y; rows.append(p)
    parts = [sheet(gaussian_filter(np.array(rows), (.6, .6, 0), mode=('nearest', 'wrap', 'nearest')), True, thick)]
    # the end thrown over the shoulder hangs down behind and in front
    arm = g.at('upperarm01.L' if over > 0 else 'upperarm01.R'); u = np.linspace(-1, 1, 44); tail = []
    for t in np.linspace(-1, 1, 70):
        fold = pleat((u + .10 * np.sin(t * 5)) * 5 + seed + .5 * np.sin(u * 9)); side = np.sign(t); drop = max(0, abs(t) - .16); z = arm[2] + side * (2.1 + .55 * fold + .8 * min(1, drop * 3)) * min(1, abs(t) / .16) ** .6
        tail.append(np.c_[arm[0] - over * 1.3 + u * (2.1 - .5 * np.exp(-(t / .15) ** 2)) + .3 * np.sin(t * 6), np.full(44, arm[1] + 1.9) - drop * (17 if side < 0 else 11) + .35 * fold - .25 * u ** 2, z * np.ones(44)])
    parts.append(sheet(np.array(tail), False, thick)); return parts

stand = {'upperleg01.L': (.05, -1, .03), 'upperleg02.L': (.05, -1, .03), 'lowerleg01.L': (.03, -1, -.04), 'lowerleg02.L': (.03, -1, -.04),
         'upperleg01.R': (-.12, -1, .18), 'upperleg02.R': (-.12, -1, .20), 'lowerleg01.R': (-.08, -1, -.16), 'lowerleg02.R': (-.08, -1, -.18)}

def mausolos(scale=1 / 21., tris=52000):
    g = Figure(strong + [('stomach/stomach-pregnant-incr', .12), ('neck/neck-scale-horiz-incr', .6), ('nose/nose-hump-incr', .2), ('mouth/mouth-upperlip-volume-incr', .5), ('mouth/mouth-lowerlip-volume-incr', .5)], {**stand,
        'clavicle.R': (-1, 0, 0), 'upperarm01.R': (-.30, -1, -.05), 'upperarm02.R': (-.30, -1, -.03), 'lowerarm01.R': (-.42, .10, 1), 'lowerarm02.R': (-.42, .14, 1), 'wrist.R': (-.35, .2, 1),
        'clavicle.L': (1, .05, 0), 'upperarm01.L': (.34, -1, .05), 'upperarm02.L': (.34, -1, .08), 'lowerarm01.L': (.10, -.12, 1), 'lowerarm02.L': (.06, -.08, 1), 'wrist.L': (-.1, .1, 1)},
        {'head': ((0, 1, 0), 14), 'neck01': ((1, 0, 0), 3)}, {'L': 30, 'R': 25})
    body = g.body(0, 0, levels=3); v, n = arrays(body); eye, fwd, right = g.frame(); v = carve_face(v, n, eye, fwd, right, age=.6); store(body, v); parts = [body] + combed(g, body, True)
    return {'mausolos': gather(parts + [bodice(g, body), below(dress(g, 1.2, 0, seed=4), g)] + himation(g, 5.5), tris, scale, (lambda p: p[:, 1] - eye[1] + 3.4, int(tris * .45)))}

def artemisia(scale=1 / 21., tris=46000):
    g = Figure(girl + [('mouth/mouth-upperlip-volume-incr', .4), ('mouth/mouth-lowerlip-volume-incr', .4)], {**stand,
        'clavicle.R': (-1, 0, 0), 'upperarm01.R': (-.32, -1, .15), 'upperarm02.R': (-.32, -1, .18), 'lowerarm01.R': (-.18, .02, 1), 'lowerarm02.R': (-.16, .06, 1), 'wrist.R': (-.1, .1, 1),
        'clavicle.L': (1, 0, 0), 'upperarm01.L': (.30, -1, .10), 'upperarm02.L': (.30, -1, .14), 'lowerarm01.L': (-.04, .55, 1), 'lowerarm02.L': (-.08, .6, 1), 'wrist.L': (-.1, .5, 1)},
        {'head': ((0, 1, 0), -10), 'neck01': ((1, 0, 0), 4)}, {'L': 25, 'R': 10}, age='female-young', muscle=(.1, .9))
    body = g.body(0, 0, levels=3); v, n = arrays(body); eye, fwd, right = g.frame(); parts = [body] + combed(g, body, False, .4, .38, 5)
    # her mantle is drawn up over the back of the head like a veil
    c = eye - fwd * 1.75; u = np.linspace(-1, 1, 60); rows = []; sh = (g.at('upperarm01.L') + g.at('upperarm01.R')) / 2; crown = eye[1] + 2.75
    for t in np.linspace(0, 1, 60):
        a = u * np.radians(100 - 8 * t); drop = blend(t, .12, 1.) ; wide = 2.35 + .9 * blend(t, .25, .5) + 2.6 * blend(t, .5, .95); deep = 2.75 + .3 * t + .8 * blend(t, .55, 1); y = crown + .35 - (.25 * u ** 2) * (1 - t) - 15 * t ** 1.25
        lid = min(1, .30 + t * 5) ; fold = pleat(u * 9 + .6 * np.sin(t * 6)) * (.10 + .55 * t)
        rows.append(np.outer(np.sin(a) * (wide * lid + fold), right) + np.outer(-np.cos(a) * (deep * lid + fold), fwd) + np.array([c[0], 0, c[2]]) + np.outer(np.full(60, y) - (1 - lid) * -.35, UP))
    parts.append(sheet(gaussian_filter(np.array(rows), (.8, .6, 0)), False, .18))
    return {'artemisia': gather(parts + [bodice(g, body, .8, 3), below(dress(g, 1.0, 0, seed=7), g)] + himation(g, 9, -1, .85, 5), tris, scale, (lambda p: p[:, 1] - eye[1] + 3.2, int(tris * .45)))}

def fighter(aim, spin, kind, seed=1):
    """One figure of the frieze. kind: 'greek' (nude, helmet, cloak) or 'amazon' (short tunic)."""
    woman = kind == 'amazon'; g = Figure(girl if woman else strong, aim, spin, {'L': 70, 'R': 75}, **(dict(age='female-young', muscle=(.6, .4)) if woman else {})); parts = [g.body(.9, 0, levels=1)]
    if woman: parts += [g.skirt(8.5, 11, .8, 5.0, .8)]
    eye, fwd, right = g.frame(); c = eye - fwd * 1.7
    if not woman:
        cap = lathe([(.01, 3.5), (1.2, 3.25), (2.1, 2.4), (2.55, 1.1), (2.6, .2), (2.95, .0), (2.6, -.15)], c, 24); parts.append(cap)
        parts.append(sheet([[c + fwd * (np.cos(a) * q) + UP * (.3 + np.sin(a) * q) + right * w for a in np.linspace(-.5, 3.6, 18)] for q, w in ((2.6, -.18), (4.4, -.10), (4.4, .10), (2.6, .18))], False, .05, 0))
    return g, parts

def shield(at, way, r):
    way = np.array(way, float) / np.linalg.norm(way); o = lathe([(.01, 1.3), (r * .5, 1.05), (r * .86, .45), (r * .9, .1), (r, .12), (r, -.12), (.01, -.1)], (0, 0, 0), 30); v, _ = arrays(o); x = np.cross(way, UP if abs(way[1]) < .9 else RIGHT); x /= np.linalg.norm(x); z = np.cross(x, way); store(o, at + np.outer(v[:, 0], x) + np.outer(v[:, 1], way) + np.outer(v[:, 2], z)); return o

def move(parts, x, y=0, z=0, yaw=0.):
    c, s = np.cos(yaw), np.sin(yaw)
    for o in parts: v, _ = arrays(o); store(o, np.c_[v[:, 0] * c + v[:, 2] * s + x, v[:, 1] + y, -v[:, 0] * s + v[:, 2] * c + z])
    return parts

def frieze():
    """Greeks and Amazons: a panel that repeats around the tomb, carved in high relief. Works in the plane x-y, fighting along x."""
    lunge = lambda s: {'upperleg01.L': (.05, -.62, 1), 'upperleg02.L': (.05, -.62, 1), 'lowerleg01.L': (0, -1, .12), 'lowerleg02.L': (0, -1, .10), 'foot.L': (0, -.25, 1),
                       'upperleg01.R': (-.05, -1, -.55), 'upperleg02.R': (-.05, -1, -.58), 'lowerleg01.R': (0, -1, -.75), 'lowerleg02.R': (0, -1, -.78), 'foot.R': (0, -.6, 1), 'spine03': (0, 1, .28 * s), 'spine02': (0, 1, .30 * s)}
    strike = {'clavicle.R': (-1, .3, 0), 'upperarm01.R': (-.8, .75, -.35), 'upperarm02.R': (-.8, .8, -.3), 'lowerarm01.R': (.1, 1, .35), 'lowerarm02.R': (.1, 1, .4), 'clavicle.L': (1, 0, .2), 'upperarm01.L': (.35, -.12, 1), 'upperarm02.L': (.35, -.1, 1), 'lowerarm01.L': (-.35, .12, 1), 'lowerarm02.L': (-.35, .12, 1)}
    guard = {'clavicle.R': (-1, .1, 0), 'upperarm01.R': (-.6, -.6, -.7), 'upperarm02.R': (-.6, -.6, -.7), 'lowerarm01.R': (-.1, -.05, 1), 'lowerarm02.R': (-.1, 0, 1), 'clavicle.L': (1, .1, .1), 'upperarm01.L': (.5, .15, 1), 'upperarm02.L': (.5, .2, 1), 'lowerarm01.L': (-.3, .7, .7), 'lowerarm02.L': (-.3, .7, .7)}
    fallen = {'upperleg01.L': (.1, .30, 1), 'upperleg02.L': (.1, .30, 1), 'lowerleg01.L': (0, -1, .35), 'lowerleg02.L': (0, -1, .35), 'upperleg01.R': (-.1, -.12, 1), 'upperleg02.R': (-.1, -.12, 1), 'lowerleg01.R': (0, -.3, 1), 'lowerleg02.R': (0, -.3, 1), 'spine05': (0, 1, -.55), 'spine04': (0, 1, -.6),
              'upperarm01.R': (-.4, -1, -.6), 'upperarm02.R': (-.4, -1, -.6), 'lowerarm01.R': (-.1, -1, -.2), 'lowerarm02.R': (-.1, -1, -.2), 'upperarm01.L': (.4, .8, .7), 'upperarm02.L': (.4, .8, .7), 'lowerarm01.L': (-.1, 1, .2), 'lowerarm02.L': (-.1, 1, .2)}
    ride = {'upperleg01.L': (.75, -.45, 1), 'upperleg02.L': (.75, -.5, 1), 'lowerleg01.L': (0, -1, -.35), 'lowerleg02.L': (0, -1, -.35), 'upperleg01.R': (-.75, -.45, 1), 'upperleg02.R': (-.75, -.5, 1), 'lowerleg01.R': (0, -1, -.35), 'lowerleg02.R': (0, -1, -.35)}
    out = []; E = np.pi / 2
    def weapon(g, side, way, long, axe=False):
        h = g.at(f'metacarpal3.{side}', 'tail'); w = np.array(way, float) / np.linalg.norm(way); p = [rod(h - w * 3, h + w * long, .34, .26 if axe else .16, 8)]
        if axe: x = np.cross(w, RIGHT); p.append(obj('axe', [h + w * long + x * a + RIGHT * b + w * c for a, b, c in ((0, .3, -1), (0, -.3, -1), (0, -.3, .8), (0, .3, .8), (3, 0, -2.2), (3, 0, 2))], [[0, 1, 2, 3], [0, 3, 5, 4], [1, 4, 5, 2], [0, 4, 1], [3, 2, 5]]))
        return p
    def add(aim, spin, kind, x, yaw, tool=None, sh=False, y=0, z=0):
        g, p = fighter(aim, spin, kind)
        if tool: p += weapon(g, *tool)
        if sh: a = g.at('lowerarm01.L') * .4 + g.at('wrist.L') * .6; p.append(shield(a + FWD * 1.4, (.25, 0, 1), 7.2))
        if kind == 'greek': r = np.linspace(0, 1, 24); a = g.at('clavicle.L'); p.append(sheet([[a + V(-1.5 + 3 * w + np.sin(t * 6 + w * 3) * .8, -t * 9 - w, -2 - t * 13 + np.sin(t * 9 + w * 5) * .9 * t) for w in np.linspace(0, 1, 9)] for t in r], False, .2, 0))
        out.extend(move(p, x, y, z, yaw))
    head = {'head': ((1, 0, 0), 5)}
    add({**lunge(1), **strike}, head, 'greek', 0, E, ('R', (0, .35, 1), 13), True)
    add({**lunge(-.4), **strike}, head, 'amazon', 34, -E, ('R', (0, .8, .5), 9, True))
    add({**lunge(.5), **guard}, head, 'amazon', 62, -E, ('R', (0, 0, 1), 11), True)
    add(fallen, head, 'greek', 92, E, None, False, -16.5)
    parts, _ = horse(1, 3); rider, p = fighter({**ride, **strike}, head, 'amazon'); p += weapon(rider, 'R', (0, -.35, 1), 14); seat = (rider.at('upperleg01.L') + rider.at('upperleg01.R')) / 2
    for o in parts:
        v, _ = arrays(o); store(o, v * 19.5)
    out.extend(move(parts, 122, 0, -3, -E)); out.extend(move(p, 122 + seat[2] + 2, 29.5 - seat[1] + 1, -3, -E))
    add({**lunge(.8), **guard}, head, 'greek', 160, E, ('R', (0, .1, 1), 11), True)
    v, f = gather(out, 21000, 1.); v[:, 2] *= .34; keep = v[f][:, :, 2].max(1) > -3.4; f = f[keep]; used, f = np.unique(f, return_inverse=True); v = v[used]; f = f.reshape(-1, 3); v[:, 0] += 8; v = np.c_[v[:, 0], v[:, 1], np.maximum(v[:, 2], -3.2) + 3.2] / 46.
    return {'frieze': (v.astype(np.float32), f.astype(np.int32))}

def small():
    """Lighter copies of the king and the queen, for the family portraits that stand between the columns and along the ledges.
    The thin cloths are melted into one skin first; thinned as loose sheets, their hems would tear."""
    out = {}
    for name, make, eye in (('ancestor', mausolos, 1.79), ('ancestress', artemisia, 1.66)):
        bpy.ops.wm.read_factory_settings(use_empty=True); v, f = list(make().values())[0]; out.update(melt(name, v, f, eye))
    return out

def melt(name, v, f, eye, tris=10500, unit=21.):
    o = obj(name, v * unit, f); p, n = arrays(o); store(o, p + n * .07); apply(o, 'REMESH', mode='VOXEL', voxel_size=.125); p, n = arrays(o); store(o, p - n * .06)
    one = gather([o], tris, 1 / unit, (lambda q: q[:, 1] - eye * unit, int(tris * .42))); return {name: one, f'{name}_shade': thin(*one, 1300)}

def horses():
    out = {}
    for name, lift, seed in (('horsea', 1, 1), ('horseb', -1, 2)):
        parts, gear = horse(lift, seed); out[f'{name}_body'] = gather(parts, 34000, 1.); out[f'{name}_gear'] = gather(gear, 7000, 1.)
    return out

def thin(v, f, tris):
    """The same figure with fewer triangles, for places nobody can get close to."""
    return gather([obj('thin', v, f)], tris, 1.)

FAR = {'lion': 9000, 'frieze': 5200}

def main():
    makers = dict(horses=horses, lion=lion, mausolos=mausolos, artemisia=artemisia, small=small, frieze=frieze)
    names = sys.argv[4:] or list(makers); figures = {}
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True); figures.update(makers[name]())
    figures.update({f'{name}_far': thin(*figures[name], tris) for name, tris in FAR.items() if name in figures})
    for name, (v, f) in figures.items():
        print(name, len(f), 'triangles', v.min(0).round(2), v.max(0).round(2))
        if len(sys.argv) > 3: np.savez(f'{sys.argv[3]}/{name}.npz', v=v, f=f)
    if sys.argv[2] != '-': export(figures, sys.argv[2], .5)

if __name__ == '__main__': main()
