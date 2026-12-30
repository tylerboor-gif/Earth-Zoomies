"""Posing and dressing kit for the wonder statues, on top of the CC0 MakeHuman base mesh.
The first command line argument of every script that uses it is the MakeHuman data folder."""
import json, os, sys
import numpy as np
import bpy
from scipy.ndimage import gaussian_filter1d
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

class Skin:
    """The surface of a body, for laying hair along it."""
    def __init__(self, v, n):
        from scipy.spatial import cKDTree
        self.v, self.n, self.tree = v, n, cKDTree(v)
    def lift(self, p, off):
        """Moves p out of the body until it stands off above the skin. Returns the point and the way out."""
        d, i = self.tree.query(p, 6); w = 1 / (d + 1e-3); n = (self.n[i] * w[:, None]).sum(0); n /= np.linalg.norm(n) + 1e-9
        h = ((p - (self.v[i] * w[:, None]).sum(0) / w.sum()) * n).sum(); return p + n * max(0, off - h), n
    def strand(self, start, way, length, wave=0., turns=1., phase=0., pull=(0, -.1, 0), off=(.05, .16), n=13, hook=0.):
        """A path that sets off along way, bends with pull, winds from side to side and lies over whatever it meets."""
        p = np.array(start, float); d = np.array(way, float); d /= np.linalg.norm(d); step = length / n; path, outs = [], []
        for k in range(n + 1):
            t = k / n; p, out = self.lift(p, off[0] + (off[1] - off[0]) * t); path.append(p.copy()); outs.append(out)
            d = d + np.array(pull) * step; d -= out * min(0, d @ out) * .8; d /= np.linalg.norm(d); side = np.cross(out, d); side /= np.linalg.norm(side) + 1e-9
            d2 = d + side * (wave * np.cos(phase + t * turns * 2 * np.pi) + hook * max(0, t - .55) * 4); p = p + d2 / np.linalg.norm(d2) * step
        return np.array(path), np.array(outs)

def lock(path, outs, width, thick, ridges=3, around=16, point=.75, root=1.):
    """One carved lock of hair: broad at first, running out to a point, with grooves combed along its face. root narrows its start."""
    path = gaussian_filter1d(path, .6, axis=0, mode='nearest'); d = np.gradient(path, axis=0); d /= np.linalg.norm(d, axis=1)[:, None] + 1e-9
    side = np.cross(d, outs); side /= np.linalg.norm(side, axis=1)[:, None] + 1e-9; up = np.cross(side, d); q = -np.linspace(0, 2 * np.pi, around, endpoint=False); rows = []; n = len(path) - 1
    for k in range(n + 1):
        t = k / n; w = width * (.55 + .45 * np.sin(np.pi * min(.5, t * 1.5))) * max(.02, 1 - t ** 2.2) ** point; h = thick * (.6 + .4 * np.sin(np.pi * min(.5, t * 1.7))) * max(.04, 1 - t ** 3)
        start = root + (1 - root) * min(1, t / .16) ** .6; w *= start; h *= start
        c, s = np.cos(q), np.sin(q); comb = .62 + .38 * np.abs(np.cos(c * np.pi * ridges / 2 + (ridges % 2) * np.pi / 2 * 0 + .5 * np.sin(t * 5)))
        rows.append(path[k] + np.outer(c * w, side[k]) + np.outer(np.where(s > 0, s * comb * 1.15, s * .5) * h, up[k]))
    rows = [np.repeat(rows[0].mean(0)[None], around, 0)] + rows + [np.repeat(rows[-1].mean(0)[None], around, 0)]
    return sheet(rows, True, 0, 0)

class Figure:
    def __init__(self, targets, aim, spin, curl, age='male-young', muscle=(1.5, -.5), twist={}):
        V, F = mh.base(('body', 'helper-l-eye', 'helper-r-eye'))
        for name, w in [(f'macrodetails/caucasian-{age}', 1), (f'macrodetails/universal-{age}-maxmuscle-averageweight', muscle[0]), (f'macrodetails/universal-{age}-averagemuscle-averageweight', muscle[1])] + targets:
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
            if b in twist: R = axis(R @ P[:3, :3] @ (t - h), twist[b]) @ R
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
    def body(self, hair=1, beard=0, keep=None, levels=2):
        F = self.F if keep is None else [f for f in self.F if keep(self.P[f].mean(0))]
        o = obj('body', self.P, F); apply(o, 'SUBSURF', levels=levels); v, n = arrays(o)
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

def much(tris):
    """How many triangles to keep of `tris`: DETAIL=12 in the environment keeps up to twelve times as many, for engines that can draw them."""
    return int(tris * float(os.environ.get('DETAIL', 1)))

def finish(parts, height, tris):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    o = parts[0]; bpy.context.view_layer.objects.active = o
    if len(parts) > 1: bpy.ops.object.join()
    apply(o, 'TRIANGULATE'); apply(o, 'DECIMATE', ratio=min(1, much(tris) / len(o.data.polygons)))
    v, _ = arrays(o); v = v.copy(); v[:, 1] -= v[:, 1].min(); v *= height / v[:, 1].max()
    f = np.empty(len(o.data.polygons) * 3, np.int32); o.data.polygons.foreach_get('vertices', f)
    bpy.data.objects.remove(o); return v, f.reshape(-1, 3)

def export(figures, path, reach=2):
    """Bakes soft occlusion into the vertex colours and writes one GLB of named meshes.
    figures: {name: (vertices, triangles)}; names that start alike ('zeus_skin', 'zeus_robe') shade each other."""
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; done = []; places = {}
    for name, (v, f) in figures.items():
        m = bpy.data.meshes.new(name); v = v[:, [0, 2, 1]] * [1, -1, 1]
        m.vertices.add(len(v)); m.vertices.foreach_set('co', v.astype('f').ravel()); m.loops.add(f.size); m.loops.foreach_set('vertex_index', f.ravel().astype('i'))
        m.polygons.add(len(f)); m.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype='i')); m.update(calc_edges=True); m.shade_smooth()
        at = places.setdefault(name.split('_')[0], len(places))
        o = bpy.data.objects.new(name, m); o.location = (at * 60, 0, 0); s.collection.objects.link(o)
        m.color_attributes.active_color = m.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); done.append(o)
    bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, -.02)); bpy.context.object.select_set(False)
    w = bpy.data.worlds.new('w'); s.world = w; w.light_settings.distance = reach; s.render.engine = 'CYCLES'; s.cycles.samples = 40
    for o in done:
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    for o in done: o.location = (0, 0, 0); o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_materials='NONE', export_vertex_color='ACTIVE', export_texcoords=False)
