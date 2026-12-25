"""Sculpts the lighthouse's three statues from the CC0 MakeHuman base mesh: Poseidon with his trident,
a Ptolemy in pharaoh's dress, and a triton blowing a conch. Each stands on y 0 and faces +z (metres).
Usage: python build_pharos_figures.py <makehuman data dir> <out.glb> [folder for .npz previews]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from figure import Figure, export, finish, lathe, obj, rod, sheet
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

export(figures, sys.argv[2])
