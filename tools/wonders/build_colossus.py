"""Sculpts Helios for the Colossus of Rhodes from the CC0 MakeHuman base mesh.
x = east, y = up, z = south (he faces north, -z), metres, y 0 = sea level; feet stand on the 11.2 m pedestals.
Usage: python build_colossus.py <makehuman data dir> <out.npz>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from sdf import fbm, noise3
import makehuman as mh
mh.D = sys.argv[1].rstrip('/') + '/'
S, FLOOR = 2.5, 11.2

V, F = mh.base(('body', 'helper-l-eye', 'helper-r-eye'))
for name, w in [('macrodetails/caucasian-male-young', 1), ('macrodetails/universal-male-young-maxmuscle-averageweight', 1.75), ('macrodetails/universal-male-young-averagemuscle-averageweight', -.75),
                ('torso/torso-vshape-incr', .6), ('torso/torso-muscle-pectoral-incr', .6), ('torso/torso-muscle-dorsi-incr', .6), ('stomach/stomach-tone-incr', 1),
                ('head/head-oval', .5), ('nose/nose-greek-incr', .9), ('nose/nose-hump-decr', .5), ('chin/chin-width-incr', .4),
                ('mouth/mouth-lowerlip-volume-incr', .5), ('mouth/mouth-upperlip-volume-incr', .4), ('neck/neck-scale-horiz-incr', .5), ('neck/neck-scale-depth-incr', .4)] + \
        [(f'armslegs/{s}-{p}-muscle-incr', .55) for s in 'lr' for p in ('upperarm', 'lowerarm', 'upperleg', 'lowerleg', 'upperarm-shoulder')]:
    try: mh.add(V, name, w)
    except FileNotFoundError: print('no target', name)

# ---------- pose: legs astride the channel, right arm lifting the beacon, left hand at the hip
rig = json.load(open(mh.D + 'rigs/default.mhskel')); weights = json.load(open(mh.D + 'rigs/default_weights.mhw'))['weights']
joint = {k: V[i].mean(0) for k, i in rig['joints'].items()}
bones = rig['bones']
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
# MakeHuman's .L is +x. After the half turn at the end +x becomes west.
aim = {'upperleg01.L': (.50, -1, .02), 'upperleg02.L': (.50, -1, .03), 'lowerleg01.L': (.44, -1, -.04), 'lowerleg02.L': (.44, -1, -.05),
       'upperleg01.R': (-.46, -1, .10), 'upperleg02.R': (-.46, -1, .12), 'lowerleg01.R': (-.46, -1, -.14), 'lowerleg02.R': (-.46, -1, -.16),
       'foot.L': (.34, -.42, 1), 'foot.R': (-.34, -.42, 1),
       'clavicle.R': (-1, .55, -.05), 'shoulder01.R': (-1, .45, 0), 'upperarm01.R': (-.72, 1, .12), 'upperarm02.R': (-.66, 1, .14),
       'lowerarm01.R': (-.06, 1, .20), 'lowerarm02.R': (-.03, 1, .20), 'wrist.R': (-.35, .55, .8),
       'clavicle.L': (1, .1, -.05), 'upperarm01.L': (.62, -1, -.22), 'upperarm02.L': (.62, -1, -.22),
       'lowerarm01.L': (.10, -.62, 1), 'lowerarm02.L': (.02, -.60, 1), 'wrist.L': (-.12, -.50, 1)}
spin = {'spine03': ((0, 1, 0), 5), 'spine02': ((0, 0, 1), -3), 'neck01': ((0, 1, 0), 8), 'head': ((0, 1, 0), 14), 'neck02': ((1, 0, 0), 3)}
curl = {'L': 26, 'R': 12}
G = {}
for b in order:
    P = G[bones[b]['parent']] if bones[b]['parent'] else np.eye(4)
    h, t = joint[bones[b]['head']], joint[bones[b]['tail']]
    H = P[:3, :3] @ h + P[:3, 3]
    R = np.eye(3)
    if b in aim: R = turn(P[:3, :3] @ (t - h), aim[b])
    elif b in spin: R = axis(*spin[b])
    elif b.startswith('finger') and not b.startswith('finger1'):
        side = b[-1]
        across = P[:3, :3] @ (joint[bones[f'metacarpal4.{side}']['tail']] - joint[bones[f'metacarpal1.{side}']['tail']])
        R = axis(across, (curl[side] if side == 'L' else -curl[side]))
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = H - R @ H
    G[b] = M @ P
out, total = np.zeros_like(V), np.zeros(len(V))
for b, w in weights.items():
    if b not in G or not w: continue
    i, k = np.array([a[0] for a in w]), np.array([a[1] for a in w])
    out[i] += k[:, None] * (V[i] @ G[b][:3, :3].T + G[b][:3, 3]); total[i] += k
for eye, b in (('helper-l-eye', 'eye.L'), ('helper-r-eye', 'eye.R')):
    i = sorted({i for f in mh.base((eye,))[1] for i in f}); out[i] = V[i] @ G[b][:3, :3].T + G[b][:3, 3]; total[i] = 1
V = np.where(total[:, None] > 0, out / np.maximum(total, 1e-6)[:, None], V)
used = sorted({i for f in F for i in f}); idx = {a: b for b, a in enumerate(used)}
low = V[used][:, 1].min()
world = lambda p: np.c_[-p[:, 0] * S, (p[:, 1] - low) * S + FLOOR, -p[:, 2] * S]
at = lambda b, end='tail': world((G[b][:3, :3] @ joint[bones[b][end]] + G[b][:3, 3])[None])[0]
P = world(V[used])
print('feet', at('foot.L', 'head').round(2), at('foot.R', 'head').round(2), 'top', P[:, 1].max().round(2))
centre = (at('foot.L', 'head')[0] + at('foot.R', 'head')[0]) / 2
P[:, 0] -= centre
shift = np.array([centre, 0, 0])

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
def store(o, v): o.data.vertices.foreach_set('co', v.astype(np.float32).ravel()); o.data.update()

# ---------- body, with curls cut into the scalp
body = obj('body', P, [[idx[i] for i in f] for f in F])
apply(body, 'CORRECTIVE_SMOOTH', factor=.4, iterations=3) if False else None
apply(body, 'SUBSURF', levels=2)
v, n = arrays(body)
Hd, Tl = at('head', 'head') - shift, at('head', 'tail') - shift
eye = (at('eye.L', 'head') + at('eye.R', 'head')) / 2 - shift
fwd = eye - Hd; fwd[1] = 0; fwd /= np.linalg.norm(fwd); right = np.cross(fwd, [0, 1, 0])
rel = v - eye
f_, u_, r_ = rel @ fwd, rel[:, 1], rel @ right
hairline = np.clip((u_ - (1.05 - .95 * np.clip((-f_ - .6) / 2.2, 0, 1.9) )) / .35, 0, 1) * (u_ > -3.1) * (np.abs(r_) < 3) * np.clip((-f_ - .15) / .3, 0, 1)
ang = np.arctan2(r_, -f_ - 1.6)
curls = np.abs(np.sin(ang * 9 + 2.2 * noise3(v, .55, 1) + u_ * 1.1) * np.sin(u_ * 3.9 + 2.2 * noise3(v, .55, 2) + ang * 2))
v = v + n * (hairline * (.22 + .52 * curls ** .7))[:, None]
v = v + n * (.018 * fbm(v, .9, 3, 0))[:, None]
store(body, v)

# ---------- cloth, hung from the outline of the body itself
theta = np.linspace(0, 2 * np.pi, 240, endpoint=False)
D = np.c_[np.sin(theta), np.zeros(240), np.cos(theta)]
def outline(y, c, near, half=.35):
    s = P[(abs(P[:, 1] - y) < half) & near]
    return gaussian_filter1d(((s - c) @ D.T).max(0), 4, mode='wrap')
def sheet(name, points, wrap, thick):
    a, b = points.shape[:2]; f = []
    for i in range(a - 1):
        for j in range(b if wrap else b - 1):
            k = (j + 1) % b; f.append([i * b + j, i * b + k, (i + 1) * b + k, (i + 1) * b + j])
    o = obj(name, points.reshape(-1, 3), f)
    apply(o, 'SUBSURF', levels=1); apply(o, 'SOLIDIFY', thickness=thick, offset=0)
    return o
hipL, hipR = at('upperleg01.L', 'head') - shift, at('upperleg01.R', 'head') - shift
waist = (hipL[1] + hipR[1]) / 2 + 2.7
mid = (hipL + hipR) / 2
torso = (np.abs(P[:, 0] - mid[0]) < 7.5) & (np.linalg.norm((P - (at('wrist.L') - shift)), axis=1) > 4.2) & (P[:, 1] < waist + 3)
rows, prev = [], None
for i, t in enumerate(np.linspace(0, 1, 46)):
    y = waist - t * 7.6
    r = outline(y, mid, torso)
    r = r if prev is None else np.maximum(r, prev * .985); prev = r
    fold = np.sin(theta * 13 + 2.2 * np.sin(theta * 2 + 1) + t * 1.1) + .45 * np.sin(theta * 22 + 2.4 * np.sin(theta * 3) - t)
    depth = .05 + .42 * t ** .8
    roll = .42 * np.exp(-((t - .035) / .045) ** 2)
    dip = 1.3 * t * np.sin(theta + 2.4) + .16 * t * fold
    q = mid + D * (r + .22 + roll + depth * (fold * .8 + .9) * .62)[:, None]; q[:, 1] = y + dip
    rows.append(q)
kilt = sheet('kilt', np.array(rows), True, .16)

neckline = at('upperarm01.L', 'head') - shift; other = at('upperarm01.R', 'head') - shift
back = lambda x, y: P[(abs(P[:, 0] - x) < 1.1) & (abs(P[:, 1] - y) < .9) & (abs(P[:, 0]) < 9), 2]
rows = []; uu = np.linspace(-1, 1, 90); keep = np.full(90, -9.)
# it starts on the chest, passes over the left shoulder and falls down the back
sx = np.linspace(neckline[0] * 1.12, neckline[0] * .46, 90); y0 = neckline[1] - .6; z0 = neckline[2]
trap = P[(P[:, 1] < neckline[1] + 2.2) & (np.linalg.norm(P - (at('head', 'head') - shift), axis=1) > 3.4)]
for k, a in enumerate(np.radians(np.linspace(-32, 172, 26))):
    d = np.array([0, np.sin(a), -np.cos(a)]); r = []
    for x in sx:
        q = trap[(abs(trap[:, 0] - x) < .9)] - [x, y0, z0]
        r.append((q @ d).max())
    fold = np.sin(uu * 15 + 1.2 * np.sin(uu * 3 + a)) + .5 * np.sin(uu * 29 + a)
    r = gaussian_filter1d(np.array(r), 3) + .3 + .13 * (fold + 1)
    rows.append(np.c_[sx, y0 + d[1] * r, z0 + d[2] * r])
start = rows[-1].copy()
for t in np.linspace(.03, 1, 66):
    y = neckline[1] - 1.0 - t * 27
    ease = np.clip(t / .35, 0, 1) ** .7
    w = 4.4 + 3.2 * t
    cx = neckline[0] * .42 + 3.0 * t * t
    x = start[:, 0] * (1 - ease) + (cx + np.sign(sx[-1] - sx[0]) * uu * w) * ease
    z = np.array([(lambda s: s.max() if len(s) else -9)(back(a, max(y, FLOOR + 14))) for a in x])
    keep = np.maximum(gaussian_filter1d(z, 3), keep * .996 if keep[0] > -9 else z); keep = np.maximum(keep, start[:, 2] - .4) if t < .2 else keep
    fold = np.sin(uu * 13 + 1.6 * np.sin(uu * 2 + t * 2.2)) + .55 * np.sin(uu * 25 + 1.2 + t * 3)
    billow = 3.6 * t ** 1.6 * (1 + .35 * np.sin(uu * 2.4 + t * 3))
    q = np.c_[x + .5 * t * np.cos(uu * 13), np.full(90, y) - .9 * t * np.abs(uu) ** 2 - .35 * t * fold, keep + .35 + billow + (.10 + .52 * t) * fold]
    rows.append(q)
cloak = sheet('cloak', gaussian_filter(np.array(rows), (1.1, .7, 0)), False, .2)

# ---------- radiant crown and the bowl he lifts
parts = [body, kilt, cloak]
def cone(a, b, r0, r1, seg=12):
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r0, radius2=r1, depth=1); o = bpy.context.object
    d = np.array(b) - a; R = turn(np.array([0, 0, 1.]), d); q, _ = arrays(o); L = np.linalg.norm(d)
    store(o, (q * [1, 1, L]) @ R.T + (np.array(a) + b) / 2); return o
crown = eye + np.array([0, 2.35, 0]) - fwd * 1.75
ring = []
for i in range(64):
    a = i / 64 * 2 * np.pi; d = np.cos(a) * fwd + np.sin(a) * right
    ring.append([crown + d * [2.1, 1, 2.1] + [0, h, 0] + d * o for h, o in ((-.32, .42), (.32, .36))])
parts.append(sheet('band', np.array(ring).transpose(1, 0, 2), True, .3))
for i in range(11):
    a = (i - 5) / 5 * 1.95; d = np.cos(a) * fwd + np.sin(a) * right
    tilt = d * .9 + np.array([0, .62, 0]); tilt /= np.linalg.norm(tilt)
    parts.append(cone(crown + d * 2.3, crown + d * 2.3 + tilt * (4.6 if i % 2 else 5.6), .26, .02, 10))
palm = at('wrist.R') - shift
hand = P[np.linalg.norm(P - palm, axis=1) < 5.2]
top = np.array([hand[:, 0].mean(), hand[:, 1].max() + .3, hand[:, 2].mean()])
profile = [(0, -.1), (1.0, -.1), (1.25, .25), (.95, .8), (1.7, 1.25), (3.3, 2.2), (4.3, 3.7), (4.55, 4.6), (4.95, 4.75), (4.95, 5.35), (4.45, 5.4), (4.1, 4.6), (3.0, 3.2), (0, 2.7)]
bowl = np.array([[top + [r * np.cos(a), h - .35, r * np.sin(a)] for a in np.linspace(0, 2 * np.pi, 72, endpoint=False)] for r, h in profile])
f = [[i * 72 + j, (i + 1) * 72 + j, (i + 1) * 72 + (j + 1) % 72, i * 72 + (j + 1) % 72] for i in range(len(profile) - 1) for j in range(72)]
parts.append(obj('bowl', bowl.reshape(-1, 3), f))
print('BEACON', (top + [0, 3.6, 0]).round(2).tolist())

bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
apply(body, 'TRIANGULATE')
apply(body, 'DECIMATE', ratio=min(1, float(os.environ.get('TRIS', 240000)) / len(body.data.polygons)))
v, n = arrays(body)
f = np.empty(len(body.data.polygons) * 3, np.int32); body.data.polygons.foreach_get('vertices', f)
np.savez(sys.argv[2], v=v, n=n, f=f.reshape(-1, 3)); print('final', len(v), len(f) // 3)
