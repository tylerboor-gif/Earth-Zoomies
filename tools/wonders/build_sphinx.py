"""Sculpts the Great Sphinx. x = forward (east), y = up, z = side, metres, y 0 = sanctuary floor.
Usage: python build_sphinx.py <makehuman data dir> <out.npz>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from sdf import *
import makehuman as mh
FAST = 'FAST' in os.environ  # coarse body, for judging the head
mh.D = sys.argv[1].rstrip('/') + '/'

# ---------- royal head from the CC0 MakeHuman base mesh
V, F = mh.base(('body', 'helper-l-eye', 'helper-r-eye'))
for name, w in (('macrodetails/african-male-young', .75), ('macrodetails/caucasian-male-young', .25),
                ('macrodetails/universal-male-young-averagemuscle-averageweight', 1),
                ('head/head-square', .5), ('head/head-fat-incr', .3),
                ('eyes/l-eye-scale-incr', 1.2), ('eyes/r-eye-scale-incr', 1.2),
                ('mouth/mouth-upperlip-volume-incr', .8), ('mouth/mouth-lowerlip-volume-incr', .8),
                ('mouth/mouth-scale-horiz-incr', .4), ('mouth/mouth-angles-up', .35),
                ('nose/nose-width3-incr', .8)):
    mh.add(V, name, w)
keep = [f for f in F if V[f][:, 1].min() > 6.4 and abs(V[f][:, 0]).max() < 1.05]
S = 3.32
H = np.c_[11.35 + V[:, 2] * S, 10.75 + (V[:, 1] - 7.35) * S, -V[:, 0] * S * 1.13]
lips = [int(l.split()[0]) for l in open(mh.D + 'targets/mouth/mouth-upperlip-volume-incr.target') if l[0].isdigit()]
MOUTH = H[lips][:, 1].min()
print('mouth', MOUTH)
eyes = [H[sorted({i for f in mh.base((k,))[1] for i in f})] for k in ('helper-l-eye', 'helper-r-eye')]
eyes = [((e.max(0) + e.min(0)) / 2, np.ptp(e[:, 1]) / 2) for e in eyes]
print('eyes', eyes)


def eyelids(g, d):
    for c, r in eyes:
        s = np.sign(c[2])
        at = lambda a, b, k=1.2: c + r * k * np.array([np.cos(a) * np.cos(b), np.sin(b), s * np.sin(a) * 1.12])
        A = np.linspace(-.92, .98, 8)
        for peak, ra in ((.52, .17), (-.36, .12)):                      # lids
            P = [at(a, peak * np.cos(a * 1.55) + .05) for a in A]
            for p, q in zip(P, P[1:]):
                d = smin(d, cone(g, p, q, ra, ra), .04)
        B = [at(a, 1.0 * np.cos(a * .95) + .1, 1.42) for a in np.linspace(-.8, 1.25, 7)]
        for p, q in zip(B, B[1:]):                                         # brow
            d = smin(d, cone(g, p, q, .17, .17, (1, 1.2, 1)), .16)
    # mouth line, cut a little deeper and turned up at the corners
    w = np.linspace(-1.15, 1.15, 9)
    M = []
    for t in w:
        near = H[(abs(H[:, 2] - t) < .22) & (abs(H[:, 1] - MOUTH) < .3)]
        M.append((near[:, 0].max() + .05, MOUTH + .16 * (t / 1.15) ** 2, t))
    for p, q in zip(M, M[1:]):
        d = smax(d, -cone(g, p, q, .12, .12, (1.6, .8, 1)), .08)
    return d


# battered nose, softened by weather
nose = np.exp(-((H[:, 1] - 13.25) / .95) ** 2 - (H[:, 2] / .85) ** 2)
H[:, 0] -= nose * np.clip(H[:, 0] - 16.2, 0, 3) * .85


bpy.ops.wm.read_factory_settings(use_empty=True)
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


used = sorted({i for f in keep for i in f}); idx = {a: b for b, a in enumerate(used)}
face = obj('face', H[used], [[idx[i] for i in f] for f in keep])
apply(face, 'SUBSURF', levels=2); apply(face, 'TRIANGULATE')
face_v, face_n = arrays(face)
face_t = np.empty(len(face.data.polygons) * 3, np.int32); face.data.polygons.foreach_get('vertices', face_t)
face_t = face_t.reshape(-1, 3)
bpy.data.objects.remove(face)


def sculpt(g, with_head):
    # ---------- lion body
    d = cone(g, (-15, 6.3, 0), (9, 6.6, 0), 5.0, 5.2, (1, 1, .92))
    d = smin(d, box(g, (-4, 2.4, 0), (17.5, 3.6, 5.0), 1.6), 1.6)
    d = smin(d, ellipsoid(g, (-17.5, 6.6, 0), (6.8, 4.9, 5.0)), 2.0)
    d = smin(d, ellipsoid(g, (9.6, 7.0, 0), (4.6, 5.4, 5.3)), 2.0)            # chest
    d = smin(d, cone(g, (10.2, 8.5, 0), (11.6, 12.6, 0), 4.2, 3.2), 1.8)       # neck
    for s in (-1, 1):
        d = smin(d, ellipsoid(g, (-17.2, 4.6, s * 5.0), (6.6, 4.9, 2.7)), .8)  # haunch
        d = smin(d, cone(g, (-13, 1.1, s * 7.2), (-5.5, .9, s * 7.6), 1.7, 1.25, (1, 1, 1.15)), .6)
        d = smin(d, ellipsoid(g, (-4.4, .8, s * 7.6), (2.2, 1.35, 1.6)), .4)
        d = smin(d, ellipsoid(g, (8.2, 5.4, s * 4.7), (4.4, 4.9, 2.2)), 1.0)   # shoulder
        d = smin(d, box(g, (18.0, 1.5, s * 5.2), (13.0, 2.0, 1.95), .95), 1.1) # foreleg
        d = smin(d, ellipsoid(g, (30.6, 1.15, s * 5.2), (3.0, 1.75, 2.35)), .7)
        for t in range(4):
            d = smin(d, cone(g, (30.6, 1.0, s * 5.2 + (t - 1.5) * 1.12), (33.1, .62, s * 5.2 + (t - 1.5) * 1.2), .82, .62), .16)
    for a, b, r in (((-24, 3, 0), (-25.6, 1.4, 4.4), 1.0), ((-25.6, 1.4, 4.4), (-20.5, 1.0, 8.4), .95), ((-20.5, 1.0, 8.4), (-11.5, 1.2, 9.3), .85)):
        d = smin(d, cone(g, a, b, r, r * .92), .4)

    # ---------- nemes headcloth
    Y = np.array([8.4, 9.6, 10.6, 12.5, 14, 15.6, 16.2, 17, 18, 18.9, 19.5, 19.95])
    half = np.interp(g.y, Y, [5.2, 5.7, 5.75, 5.3, 4.75, 3.95, 3.8, 3.65, 3.25, 2.6, 1.8, .4])
    front = np.interp(g.y, Y, [14.6, 14.5, 14.3, 14.0, 14.2, 15.1, 16.35, 16.45, 16.3, 15.7, 14.7, 13.2])
    back = np.interp(g.y, Y, [9.2, 9.0, 8.7, 8.5, 8.3, 8.3, 8.4, 8.6, 9.0, 9.8, 10.8, 12.4])
    cx, hx = (front + back) / 2, (front - back) / 2
    q = (np.abs((g.x - cx) / hx) ** 2.6 + np.abs(g.z / half) ** 2.3) ** (1 / 2.45)
    nem = (q - 1) * np.minimum(hx, half)
    nem = np.maximum(nem, np.maximum(g.y - 20, 8.6 - g.y))
    # deep hollow for the face between the lappets
    hollow = ellipsoid(g, (17.0, 12.9, 0), (3.6, 4.2, 3.3))
    nem = smax(nem, -hollow, .35)
    pleat = np.sin((g.y + .22 * np.abs(g.z)) * 2 * np.pi / .62)
    nem = nem + .075 * pleat * np.clip((3.0 - np.abs(g.y - 13.2) / 2.2), 0, 1)
    for s in (-1, 1):  # lappets on the chest
        nem = smin(nem, box(g, (14.75 - .16 * (g.y - 8.8), 8.6, s * 3.7), (.5, 2.5, 1.25), .3) + .05 * pleat, .5)
    nem = nem - .2 * np.clip(6 * (.42 - np.abs(g.y - 16.55)), 0, 1)  # brow band
    nem = smin(nem, cone(g, (16.6, 16.6, 0), (16.6, 17.7, 0), .34, .27, (1, 1, 1.3)), .15)  # uraeus stump
    d = smin(d, nem, .35)
    if with_head:
        d = smin(d, eyelids(g, mesh_sdf(g, face_v, face_t, face_n)), .12)
    return d


body_v, body_f = (lambda g: g.mesh(sculpt(g, False)))(Grid((-29.5, -1.2, -11.5), (36, 21, 11.5), .4 if FAST else .16))
head_v, head_f = (lambda g: g.mesh(np.maximum(sculpt(g, True), 9.4 - g.y)))(Grid((6.5, 8.6, -6), (19.5, 21, 6), .07))

head = obj('head', head_v, head_f)
body = obj('body', body_v, body_f)
bpy.ops.object.select_all(action='DESELECT'); head.select_set(True); body.select_set(True)
bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
apply(body, 'REMESH', mode='VOXEL', voxel_size=.065)
apply(body, 'SMOOTH', factor=.5, iterations=1)

# ---------- weathering: soft beds eaten back, hard beds left proud, veneer blocks on the legs
v, n = arrays(body)
dip = v[:, 1] + .02 * v[:, 0] + .18 * noise3(v, .12, 1)
bed = np.zeros(len(v)); rng = np.random.default_rng(4)
edges = np.cumsum(rng.uniform(.28, 1.15, 60)) - 1.5; hard = rng.uniform(-1, .7, 60) 
k = np.clip(np.searchsorted(edges, dip) - 1, 0, 58)
u = (dip - edges[k]) / (edges[k + 1] - edges[k])
bed = hard[k] * np.clip(np.minimum(u, 1 - u) * 5, 0, 1)
is_head = np.clip((v[:, 1] - 10.4) / 1.2, 0, 1) * (v[:, 0] > 7)
face = is_head * np.clip((v[:, 0] - 14.2) / .8, 0, 1)
side = np.clip(1.15 - abs(n[:, 1]) * 1.1, 0, 1)
veneer = np.clip((3.6 + .9 * noise3(v, .25, 2) - v[:, 1]) / .25, 0, 1) * (1 - is_head)
rough = fbm(v, .55, 5, 0, .55)
pits = np.clip(fbm(v * [1, 2.2, 1], 1.3, 3, 1) - .55, 0, 1)
disp = (1 - veneer) * (bed * .42 * side * (1 - .7 * is_head - .22 * face) + rough * (.13 - .10 * is_head - .02 * face) - pits * (.32 - .28 * is_head - .04 * face))
# masonry veneer: courses with staggered joints
ch = .52; row = np.floor(v[:, 1] / ch); along = np.where(abs(n[:, 0]) > .7, v[:, 2], v[:, 0])
bl = 1.15; a = along / bl + (row % 2) * .5 + .13 * np.sin(row * 7)
fy, fa = v[:, 1] / ch - row, a - np.floor(a)
joint = np.minimum(np.minimum(fy, 1 - fy) * ch, np.minimum(fa, 1 - fa) * bl)
h = np.modf(np.sin(np.floor(a) * 127.1 + row * 311.7) * 43758.5)[0]
disp += veneer * ((abs(h) - .5) * .12 + rough * .035 - .13 * np.exp(-(joint / .055) ** 2) * np.clip(1.4 - abs(n[:, 1]) * 1.6, 0, 1))
v = v + n * disp[:, None]
v[:, 1] = np.maximum(v[:, 1], -.6)
body.data.vertices.foreach_set('co', v.astype(np.float32).ravel()); body.data.update()
print('dense', len(body.data.polygons))
apply(body, 'TRIANGULATE')
apply(body, 'DECIMATE', ratio=min(1, float(os.environ.get('TRIS', 230000)) / len(body.data.polygons)))
v, n = arrays(body)
f = np.empty(len(body.data.polygons) * 3, np.int32); body.data.polygons.foreach_get('vertices', f)
np.savez(sys.argv[2], v=v, n=n, f=f.reshape(-1, 3))
print('final', len(v), len(f) // 3)
