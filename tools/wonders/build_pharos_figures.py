"""Sculpts the lighthouse's three statues from the CC0 MakeHuman base mesh: Poseidon with his trident,
a Ptolemy in pharaoh's dress, and a triton blowing a conch. Each stands on y 0 and faces +z (metres).
Usage: python build_pharos_figures.py <makehuman data dir> <out.glb> [folder for .npz previews]"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from sdf import fbm, noise3
import makehuman as mh
mh.D = sys.argv[1].rstrip('/') + '/'
S = 2.5                                              # working scale, as in build_colossus.py
rig = json.load(open(mh.D + 'rigs/default.mhskel')); bones = rig['bones']
weights = json.load(open(mh.D + 'rigs/default_weights.mhw'))['weights']
order = []
def visit(b):
    if b in order: return
    if bones[b]['parent']: visit(bones[b]['parent'])
    order.append(b)
for b in bones: visit(b)

def turn(a, b):
    a, b = a / np.linalg.norm(a), np.array(b, float) / np.linalg.norm(b)
    v, c = np.cross(a, b), a.dot(b); K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)
def axis(ax, deg):
    ax = np.array(ax, float) / np.linalg.norm(ax); a = np.radians(deg); K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K

def obj(name, v, f):
    m = bpy.data.meshes.new(name); m.from_pydata(np.asarray(v).tolist(), [], [list(map(int, a)) for a in f]); m.update()
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return o
def apply(o, kind, **kw):
    bpy.context.view_layer.objects.active = o
    mod = o.modifiers.new(kind, kind)
    for k, v in kw.items(): setattr(mod, k, v)
    bpy.ops.object.modifier_apply(modifier=mod.name)
def arrays(o):
    m = o.data; v = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', v)
    n = np.empty(len(m.vertices) * 3, np.float32); m.vertex_normals.foreach_get('vector', n)
    return v.reshape(-1, 3), n.reshape(-1, 3)
def store(o, v): o.data.vertices.foreach_set('co', np.asarray(v, np.float32).ravel()); o.data.update()
def sheet(points, wrap, thick, sub=1):
    points = np.asarray(points); a, b = points.shape[:2]; f = []
    for i in range(a - 1):
        for j in range(b if wrap else b - 1):
            k = (j + 1) % b; f.append([i * b + j, i * b + k, (i + 1) * b + k, (i + 1) * b + j])
    o = obj('sheet', points.reshape(-1, 3), f)
    if sub: apply(o, 'SUBSURF', levels=sub)
    if thick: apply(o, 'SOLIDIFY', thickness=thick, offset=0)
    return o
def rod(a, b, r0, r1, seg=14):
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = np.linalg.norm(d); R = turn(np.array([0, 1., 0]), d); q = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    rows = [[a + R @ [r * np.cos(t), y, r * np.sin(t)] for t in q] for r, y in ((.001, 0), (r0, 0), (r0 * .5 + r1 * .5, L / 2), (r1, L), (.001, L))]
    return sheet(rows, True, 0, 0)
def lathe(rows, centre, seg=40): return sheet([[np.array(centre) + [r * np.sin(t), y, r * np.cos(t)] for t in np.linspace(0, 2 * np.pi, seg, endpoint=False)] for r, y in rows], True, 0, 1)

class Figure:
    def __init__(self, targets, aim, spin, curl, age='male-young'):
        V, F = mh.base(('body', 'helper-l-eye', 'helper-r-eye'))
        for name, w in [(f'macrodetails/caucasian-{age}', 1), (f'macrodetails/universal-{age}-maxmuscle-averageweight', 1.5), (f'macrodetails/universal-{age}-averagemuscle-averageweight', -.5)] + targets:
            try: mh.add(V, name, w)
            except FileNotFoundError: print('no target', name)
        joint = {k: V[i].mean(0) for k, i in rig['joints'].items()}
        G = {}
        for b in order:
            P = G[bones[b]['parent']] if bones[b]['parent'] else np.eye(4)
            h, t = joint[bones[b]['head']], joint[bones[b]['tail']]; H = P[:3, :3] @ h + P[:3, 3]; R = np.eye(3)
            if b in aim: R = turn(P[:3, :3] @ (t - h), aim[b])
            elif b in spin: R = axis(*spin[b])
            elif b.startswith('finger') and not b.startswith('finger1'):
                side = b[-1]; across = P[:3, :3] @ (joint[bones[f'metacarpal4.{side}']['tail']] - joint[bones[f'metacarpal1.{side}']['tail']])
                R = axis(across, curl[side] if side == 'L' else -curl[side])
            M = np.eye(4); M[:3, :3] = R; M[:3, 3] = H - R @ H; G[b] = M @ P
        out, total = np.zeros_like(V), np.zeros(len(V))
        for b, w in weights.items():
            if b not in G or not w: continue
            i, k = np.array([a[0] for a in w]), np.array([a[1] for a in w])
            out[i] += k[:, None] * (V[i] @ G[b][:3, :3].T + G[b][:3, 3]); total[i] += k
        for eye, b in (('helper-l-eye', 'eye.L'), ('helper-r-eye', 'eye.R')):
            i = sorted({i for f in mh.base((eye,))[1] for i in f}); out[i] = V[i] @ G[b][:3, :3].T + G[b][:3, 3]; total[i] = 1
        V = np.where(total[:, None] > 0, out / np.maximum(total, 1e-6)[:, None], V)
        used = sorted({i for f in F for i in f}); idx = {a: b for b, a in enumerate(used)}
        low = V[used][:, 1].min(); mid = (self._j(G, joint, 'foot.L') + self._j(G, joint, 'foot.R')) / 2
        self.move = np.array([mid[0], low, mid[2]]); self.G, self.joint = G, joint
        self.P = (V[used] - self.move) * S; self.F = [[idx[i] for i in f] for f in F]
    @staticmethod
    def _j(G, joint, b, end='head'): return G[b][:3, :3] @ joint[bones[b][end]] + G[b][:3, 3]
    def at(self, b, end='head'): return (self._j(self.G, self.joint, b, end) - self.move) * S
    def frame(self):
        eye = (self.at('eye.L') + self.at('eye.R')) / 2; f = eye - self.at('head'); f[1] = 0; f /= np.linalg.norm(f)
        return eye, f, np.cross(f, [0, 1, 0])
    def body(self, hair=1, beard=0, keep=None):
        F = self.F if keep is None else [f for f in self.F if keep(self.P[f].mean(0))]
        o = obj('body', self.P, F); apply(o, 'SUBSURF', levels=2); v, n = arrays(o)
        eye, fwd, right = self.frame(); rel = v - eye; f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right
        head = np.abs(r_) < 3
        scalp = np.clip((u_ - (1.05 - .95 * np.clip((-f_ - .6) / 2.2, 0, 1.9))) / .35, 0, 1) * (u_ > -3.1) * head * np.clip((-f_ - .15) / .3, 0, 1)
        # moustache and beard: the lower face, in front of the ears
        chin = np.clip((-1.05 - u_ + .25 * np.clip(-f_, 0, 3)) / .3, 0, 1) * np.clip((u_ + 3.6) / .5, 0, 1) * np.clip((f_ + 2.2) / .6, 0, 1) * head
        mouth = np.exp(-(((u_ + 1.62) / .22) ** 2 + (r_ / .55) ** 2)); chin = chin * (1 - mouth)
        ang = np.arctan2(r_, -f_ - 1.6)
        curls = np.abs(np.sin(ang * 9 + 2.2 * noise3(v, .55, 1) + u_ * 1.1) * np.sin(u_ * 3.9 + 2.2 * noise3(v, .55, 2) + ang * 2)) ** .7
        locks = np.abs(np.sin(r_ * 5 + 1.6 * noise3(v, .6, 3) + u_ * .8)) ** .6
        v = v + n * (scalp * hair * (.22 + .55 * curls) + chin * beard * (.35 + .5 * locks + .5 * np.clip(-u_ - 1.8, 0, 1)))[:, None] + np.array([0, -1, 0]) * (chin * beard * .6 * np.clip(-u_ - 1.7, 0, 1))[:, None]
        store(o, v + n * (.015 * fbm(v, .9, 3, 0))[:, None]); return o
    def skirt(self, drop, pleats, flare, rise=2.7, dip=0, thick=.16):
        P = self.P; hipL, hipR = self.at('upperleg01.L'), self.at('upperleg01.R'); mid = (hipL + hipR) / 2; waist = mid[1] + rise
        hands = [self.at('wrist.L'), self.at('wrist.R')]
        near = (np.abs(P[:, 0] - mid[0]) < 7.5) & (P[:, 1] < waist + 3)
        for h in hands: near &= np.linalg.norm(P - h, axis=1) > 4.4
        q = np.linspace(0, 2 * np.pi, 240, endpoint=False); D = np.c_[np.sin(q), np.zeros(240), np.cos(q)]; rows, prev = [], None
        for t in np.linspace(0, 1, 46):
            y = waist - t * drop; s = P[(abs(P[:, 1] - y) < .4) & near]
            r = gaussian_filter1d(((s - mid) @ D.T).max(0), 4, mode='wrap'); r = r if prev is None else np.maximum(r, prev * .985); prev = r
            fold = np.sin(q * pleats + 1.6 * np.sin(q * 2 + 1) + t * 1.1) + .45 * np.sin(q * (pleats * 1.7 // 1) + 2.4 * np.sin(q * 3) - t)
            p = mid + D * (r + .22 + .42 * np.exp(-((t - .035) / .045) ** 2) + (.05 + flare * t ** .8) * (fold * .8 + .9) * .62)[:, None]
            p[:, 1] = y + dip * t * np.sin(q + 2.4) + .12 * t * fold; rows.append(p)
        return sheet(rows, True, thick)

def finish(parts, height, tris):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    o = parts[0]; bpy.context.view_layer.objects.active = o
    if len(parts) > 1: bpy.ops.object.join()
    apply(o, 'TRIANGULATE'); apply(o, 'DECIMATE', ratio=min(1, tris / len(o.data.polygons)))
    v, _ = arrays(o); v = v.copy(); v[:, 1] -= v[:, 1].min(); v *= height / v[:, 1].max()
    f = np.empty(len(o.data.polygons) * 3, np.int32); o.data.polygons.foreach_get('vertices', f)
    bpy.data.objects.remove(o); return v, f.reshape(-1, 3)

old = [('head/head-oval', .4), ('nose/nose-greek-incr', .8), ('torso/torso-vshape-incr', .6), ('torso/torso-muscle-pectoral-incr', .6), ('stomach/stomach-tone-incr', .9)] + \
      [(f'armslegs/{s}-{p}-muscle-incr', .5) for s in 'lr' for p in ('upperarm', 'lowerarm', 'upperleg', 'lowerleg', 'upperarm-shoulder')]

def poseidon():
    g = Figure(old, {
        'upperleg01.L': (.16, -1, .10), 'upperleg02.L': (.15, -1, .10), 'lowerleg01.L': (.10, -1, -.22), 'lowerleg02.L': (.10, -1, -.24),
        'upperleg01.R': (-.14, -1, .02), 'upperleg02.R': (-.13, -1, .02), 'lowerleg01.R': (-.10, -1, -.06), 'lowerleg02.R': (-.10, -1, -.07),
        'clavicle.R': (-1, .3, 0), 'upperarm01.R': (-1, .42, .15), 'upperarm02.R': (-1, .42, .16), 'lowerarm01.R': (-.30, 1, .36), 'lowerarm02.R': (-.26, 1, .36), 'wrist.R': (-.1, 1, .3),
        'clavicle.L': (1, .05, 0), 'upperarm01.L': (.62, -.8, .42), 'upperarm02.L': (.62, -.8, .44), 'lowerarm01.L': (.35, -.02, 1), 'lowerarm02.L': (.33, 0, 1), 'wrist.L': (.25, -.05, 1)},
        {'spine03': ((0, 1, 0), -6), 'spine02': ((0, 0, 1), 3), 'neck01': ((0, 1, 0), 12), 'head': ((0, 1, 0), 12)}, {'L': 14, 'R': 62})
    parts = [g.body(1.25, 1.15), g.skirt(13.5, 9, .75, 1.6, 1.6)]
    grip = g.at('wrist.R', 'tail') * .5 + g.at('metacarpal3.R', 'tail') * .5 + [0, 0, .5]
    foot = np.array([grip[0] - .4, 0, grip[2] + .2]); lean = (grip - foot) / np.linalg.norm(grip - foot); head = grip + lean * 6.5
    parts += [rod(foot, head, .30, .27), rod(head - [2.6, 0, 0], head + [2.6, 0, 0], .3, .3), lathe([(.01, -.6), (.6, -.5), (.75, 0), (.6, .5), (.01, .6)], head)]
    for x, h in ((-2.5, 5.2), (0, 6.6), (2.5, 5.2)):
        tip = head + np.array([x * 1.04, h, 0]); parts += [rod(head + [x, 0, 0], tip, .27, .2), rod(tip - [0, .2, 0], tip + [0, 1.9, 0], .62, .02, 10)]
    # a cloak end thrown over the left shoulder and forearm
    sh, el = g.at('upperarm01.L'), g.at('lowerarm01.L'); rows = []
    for t in np.linspace(0, 1, 40):
        u = np.linspace(-1, 1, 40); fold = np.sin(u * 9 + t * 2) + .5 * np.sin(u * 19 + t)
        y = sh[1] + 1.9 - 1.3 * t - 21 * t ** 1.25; rows.append(np.c_[sh[0] + .2 + u * (1.6 + 1.7 * t), y + .5 * np.abs(u), sh[2] - 1.6 - 2.6 * np.minimum(1, t * 5) - 1.2 * t + fold * (.12 + .4 * t)])
    parts.append(sheet(gaussian_filter(np.array(rows), (1, .6, 0)), False, .2))
    return finish(parts, 8.6, 60000)

def king():
    g = Figure(old + [('torso/torso-vshape-incr', .3)], {
        'upperleg01.L': (.05, -1, .34), 'upperleg02.L': (.05, -1, .34), 'lowerleg01.L': (.04, -1, .22), 'lowerleg02.L': (.04, -1, .20),
        'upperleg01.R': (-.05, -1, -.12), 'upperleg02.R': (-.05, -1, -.12), 'lowerleg01.R': (-.04, -1, -.18), 'lowerleg02.R': (-.04, -1, -.18), 'foot.L': (.05, -.42, 1), 'foot.R': (-.05, -.42, 1),
        **{f'{b}.{s}': (k * x, -1, z) for s, k in (('L', 1), ('R', -1)) for b, x, z in (('upperarm01', .20, 0), ('upperarm02', .20, 0), ('lowerarm01', .06, .06), ('lowerarm02', .06, .06), ('wrist', .02, .06))}},
        {}, {'L': 70, 'R': 70})
    eye, fwd, right = g.frame(); P = g.P; parts = [g.body(0, 0), g.skirt(8.6, 26, .10, 2.4)]
    c = eye - fwd * 1.7; q = np.linspace(-np.pi, np.pi, 121)
    way = lambda a: np.outer(np.cos(a), fwd) + np.outer(np.sin(a), right)
    near = P[np.linalg.norm(P - c, axis=1) < 4.6]
    def rim(y, half=.35):
        s = near[abs(near[:, 1] - y) < half]; return gaussian_filter1d((((s - c) * [1, 0, 1]) @ way(q).T).max(0), 5, mode='wrap')
    brow, crown = eye[1] + .95, near[:, 1].max()
    cap = [[*(c * [1, 0, 1] + way(q)[j] * (rim(brow)[j] + .3) * np.cos(t * 1.5) ** .75)] for t in np.linspace(0, 1, 12) for j in range(120)]
    cap = np.array(cap).reshape(12, 120, 3); cap[:, :, 1] = (brow + (crown + .45 - brow) * np.sin(np.linspace(0, 1, 12) * 1.57))[:, None]; parts.append(sheet(cap, True, .25))
    side = np.linspace(1.12, 2 * np.pi - 1.12, 160); drop = eye[1] - 5.6; base = np.interp(side % (2 * np.pi), q % (2 * np.pi) if False else np.linspace(0, 2 * np.pi, 121), np.roll(rim(brow)[:-1], 60).tolist() + [rim(brow)[60]])
    rows = []
    for t in np.linspace(0, 1, 40):
        y = brow + (drop - brow) * t; spread = 1.9 * np.sin(min(1, t * 1.25) * 1.45) * (np.abs(np.sin(side)) ** .8) + .35 * t
        rows.append(c * [1, 0, 1] + way(side) * (base + .32 + spread + .07 * np.sign(np.sin(y * 7.5)))[:, None] + np.array([0, y, 0]))
    parts.append(sheet(rows, False, .3, 0))
    chest = lambda x, y: P[(abs(P[:, 0] - x) < 1.5) & (abs(P[:, 1] - y) < 1.3), 2].max(initial=-9)
    for s in (-1, 1):
        rows = []
        for t in np.linspace(0, 1, 26):
            y = eye[1] - 2.3 - 6.2 * t; x = c[0] + s * (2.35 - .15 * t); z = max(chest(x, y), eye[2] - 1.4 + .2 * t) + .3 + .05 * np.sign(np.sin(y * 7.5))
            rows.append([[x + u * .95, y, z - .25 * u * u] for u in np.linspace(-1, 1, 12)])
        parts.append(sheet(rows, False, .4, 0))
    chin = eye + fwd * .15 + [0, -2.35, 0]; parts.append(rod(chin, chin + fwd * .5 + [0, -3.1, 0], .45, .72))
    top = c * [1, 0, 1]
    parts += [lathe([(2.55, brow + .2), (2.75, brow + .5), (2.9, crown + 1.2), (3.2, crown + 2.6), (3.05, crown + 2.7), (.1, crown + 2.5)], top), lathe([(2.2, crown + 2.2), (2.1, crown + 4), (1.55, crown + 5.8), (.95, crown + 6.9), (1.15, crown + 7.5), (1.0, crown + 8.2), (.01, crown + 8.5)], top)]
    cobra = eye + fwd * .75 + [0, 1.1, 0]; parts.append(rod(cobra, cobra + fwd * .35 + [0, 1.5, 0], .3, .16, 8))
    # back pillar and base, as in Egyptian standing colossi
    w = P[(P[:, 1] > 12) & (P[:, 1] < 30), 2].min()
    box = lambda x0, x1, y0, y1, z0, z1: obj('box', [[x, y, z] for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)], [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])
    parts += [box(-2.6, 2.6, -1.8, eye[1] + 1, w - 2.4, w + .9), box(-6, 6, -1.8, .15, w - 2.6, P[:, 2].max() + 1.6)]
    return finish(parts, 12.6, 60000)

def triton():
    g = Figure(old, {
        'upperleg01.L': (.3, -1, .1), 'upperleg01.R': (-.3, -1, .1),
        'clavicle.R': (-1, .3, .1), 'upperarm01.R': (-1, .12, .55), 'upperarm02.R': (-1, .14, .6), 'lowerarm01.R': (.62, .78, .72), 'lowerarm02.R': (.66, .74, .72), 'wrist.R': (.75, .5, .4),
        'clavicle.L': (1, 0, 0), 'upperarm01.L': (.75, -1, -.2), 'upperarm02.L': (.75, -1, -.2), 'lowerarm01.L': (.35, -1, .55), 'lowerarm02.L': (.35, -1, .6), 'wrist.L': (.2, -1, .3)},
        {'spine03': ((1, 0, 0), -10), 'head': ((1, 0, 0), -14), 'spine02': ((0, 0, 1), 4)}, {'L': 20, 'R': 40})
    hip = (g.at('upperleg01.L') + g.at('upperleg01.R')) / 2; cut = hip[1] - .3; hands = [g.at('wrist.L'), g.at('wrist.R')]
    parts = [g.body(1.25, .9, keep=lambda p: p[1] > cut or min(np.linalg.norm(p - h) for h in hands) < 4)]
    # one tail that sinks, coils around itself and lifts its fluke behind
    way = np.array([hip + [0, 2.2, 0], hip + [0, -1.5, .1], hip + [.4, -6, -.8], hip + [1.8, -9.6, 1.6], hip + [5.6, -10.6, .8], hip + [6.2, -10.8, -4.6], hip + [.6, -10.6, -6.6], hip + [-5.4, -10.4, -3.8], hip + [-6.6, -9, -4.6], hip + [-6.2, -4.2, -6.6], hip + [-5.4, 0, -7]])
    k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(way, axis=0), axis=1))]; from_, n = np.linspace(0, k[-1], 150), 48
    from scipy.interpolate import CubicSpline
    line = CubicSpline(k, way)(from_); tan = np.gradient(line, axis=0); tan /= np.linalg.norm(tan, axis=1)[:, None]
    side = np.array([1., 0, 0]); rows = []
    for i in range(150):
        side = side - tan[i] * side.dot(tan[i]); side /= np.linalg.norm(side); up = np.cross(tan[i], side); t = i / 149
        r = (3.9 - 3.3 * t ** 1.15) * (1 - .1 * np.exp(-(t / .06) ** 2)); a = np.linspace(0, 2 * np.pi, n, endpoint=False)
        scale = 1 + .055 * np.abs(np.sin(a * 12 + (i % 6 > 2) * np.pi / 2)) * np.abs(np.sin(i * np.pi / 3))
        rows.append(line[i] + (np.outer(np.cos(a), side) * 1.02 + np.outer(np.sin(a), up) * .86) * (r * scale)[:, None])
    parts.append(sheet(rows, True, 0, 1))
    end = line[-1]
    for s in (-1, 1):
        rows = []
        for t in np.linspace(0, 1, 20):
            u = np.linspace(-1, 1, 22); w = (.4 + 2.5 * t ** .8) * (1 - .55 * t ** 3); c = end + np.array([s * 3.6 * t, 4.4 * t - .5, -1.2 * t * t])
            rows.append(c + np.outer(u * w, [s * -.45, .75, .1]) + np.outer(.14 * np.sin(u * 13) * t, [0, 0, 1]))
        parts.append(sheet(rows, False, .22))
    eye, fwd, right = g.frame(); mouth = eye + fwd * .55 + [0, -1.6, 0]; axis_ = np.array([-.42, .5, 1.]); axis_ /= np.linalg.norm(axis_); b = np.cross(axis_, [0, 1, 0]); b /= np.linalg.norm(b); d = np.cross(b, axis_)
    rows = []
    for t in np.linspace(0, 1, 46):
        a = np.linspace(0, 2 * np.pi, 30, endpoint=False); r = (.18 + 1.75 * np.sin(min(1, t * 1.15) * 1.5) ** 1.3) * (1 + .10 * np.sin(t * 34 + a)) * (1 + .5 * t ** 4 * (np.cos(a) > .2)); rows.append(mouth + axis_ * t * 6 + (np.outer(np.cos(a), b) + np.outer(np.sin(a), d)) * r[:, None])
    parts.append(sheet(rows, True, .14))
    return finish(parts, 4.6, 26000)

figures = {}
for name, make in (('poseidon', poseidon), ('king', king), ('triton', triton)):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    figures[name] = make(); print(name, len(figures[name][1]), 'triangles')
    if len(sys.argv) > 3: v, f = figures[name]; np.savez(f'{sys.argv[3]}/{name}.npz', v=v, f=f)

# bake soft occlusion into the vertex colours and write one GLB with three named meshes
bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; done = []
for i, (name, (v, f)) in enumerate(figures.items()):
    m = bpy.data.meshes.new(name); v = v[:, [0, 2, 1]] * [1, -1, 1]
    m.vertices.add(len(v)); m.vertices.foreach_set('co', v.astype('f').ravel()); m.loops.add(f.size); m.loops.foreach_set('vertex_index', f.ravel().astype('i'))
    m.polygons.add(len(f)); m.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype='i')); m.update(calc_edges=True); m.shade_smooth()
    o = bpy.data.objects.new(name, m); o.location = (i * 60, 0, 0); s.collection.objects.link(o)
    m.color_attributes.active_color = m.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); done.append(o)
bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, -.02)); bpy.context.object.select_set(False)
w = bpy.data.worlds.new('w'); s.world = w; w.light_settings.distance = 2; s.render.engine = 'CYCLES'; s.cycles.samples = 40
for o in done:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
for o in done: o.location = (0, 0, 0); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=sys.argv[2], use_selection=True, export_format='GLB', export_materials='NONE', export_vertex_color='ACTIVE', export_texcoords=False)
