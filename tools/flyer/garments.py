"""Cuts jeans, a T-shirt and an open jacket from the body, gives them slack where cloth bunches, and drapes them."""
import numpy as np
import scipy.sparse as sp
from scipy.interpolate import griddata
from scipy.sparse.linalg import spsolve

from body import BONES, SIDES, smooth
from cloth import drape, normals, subdivide

bi = BONES.index
bell = lambda x, center, width: np.exp(-((x - center) / width) ** 2)
ARM = [bi(f'{b}_{s}') for b in ('upperarm', 'lowerarm', 'hand') for s, _ in SIDES]
FOOT = [bi(f'{b}_{s}') for b in ('foot', 'ball') for s, _ in SIDES]
JEANS_TOP, JEANS_HEM = 1.022, .070
TEE_HEM = .950
JACKET_HEM = .975
CUFF = .012  # how far short of the wrist the sleeve ends


def opening(y):
    """Half the gap between the jacket's front edges: a V that widens over the chest and again at the hem."""
    return .040 + .030 * smooth(1.30, 1.46, y) + .026 * smooth(1.22, .98, y)


def fair_skin(body, quads):
    """Body surface under the cloth, with the small anatomy ironed flat."""
    v = body.v.copy()
    edges = np.concatenate([quads[:, [a, (a + 1) % 4]] for a in range(4)])
    count = len(v)
    near = sp.coo_matrix((np.ones(len(edges) * 2), (np.r_[edges[:, 0], edges[:, 1]], np.r_[edges[:, 1], edges[:, 0]])), (count, count)).tocsr()
    near.data[:] = 1
    near = sp.diags(1 / np.maximum(np.asarray(near.sum(1)).ravel(), 1)) @ near
    x, y, z = v.T
    front = z > .0
    groin = np.clip(1.6 * bell(y, .93, .085) * bell(x, 0, .085) * front, 0, 1)
    belly = .8 * bell(x, 0, .05) * bell(y, 1.10, .06) * front
    for _ in range(60):
        mask = (groin + belly).clip(0, 1)[:, None]
        v = v * (1 - mask) + (near @ v) * mask
    # Stretch a membrane over each side of the chest.
    patch = np.hypot(np.abs(v[:, 0]) - .100, v[:, 1] - 1.324) < .034
    patch &= (v[:, 2] > .08) & (np.asarray(abs(near).sum(1)).ravel() > 0)
    free, fixed = np.where(patch)[0], np.where(~patch)[0]
    system = sp.eye(len(free)) - near[free][:, free]
    v[free] = spsolve(system.tocsc(), near[free][:, fixed] @ v[fixed])
    return v


def slack(joints, points, weights, spare):
    """Rest lengths: `spare` says how much extra cloth each limb carries, by its length."""
    def lengths(pairs):
        a, b = points[pairs[:, 0]], points[pairs[:, 1]]
        edge, middle = b - a, (a + b) / 2
        w = (weights[pairs[:, 0]] + weights[pairs[:, 1]]) / 2
        total = np.zeros(len(edge))

        def section(names, start, end, extra, ease):
            axis = end - start
            size = np.linalg.norm(axis)
            axis = axis / size
            along = edge @ axis
            across = np.maximum((edge * edge).sum(1) - along ** 2, 0)
            t = (middle - start) @ axis / size
            total[:] += w[:, [bi(n) for n in names]].sum(1) * np.sqrt((along * (1 + extra(t))) ** 2 + across * (1 + ease) ** 2)

        limbs = []
        for s, _ in SIDES:
            shoulder, elbow, wrist = [joints[f'{n}_{s}'] for n in ('upperarm', 'lowerarm', 'hand')]
            hip, knee, ankle = [joints[f'{n}_{s}'] for n in ('thigh', 'calf', 'foot')]
            section([f'upperarm_{s}'], shoulder, elbow, *spare['upperarm'])
            section([f'lowerarm_{s}', f'hand_{s}'], elbow, wrist, *spare['lowerarm'])
            section([f'thigh_{s}'], hip, knee, *spare['thigh'])
            section([f'calf_{s}', f'foot_{s}', f'ball_{s}'], knee, ankle, *spare['calf'])
            limbs += [f'{n}_{s}' for n in ('upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball')]
        section([n for n in BONES if n not in limbs], np.zeros(3), np.array([0, 1., 0]), *spare['torso'])
        return total
    return lengths


def calm(v, quads, rounds):
    """Iron out kinks between neighbours; open borders stay."""
    e = np.concatenate([quads[:, [a, (a + 1) % 4]] for a in range(4)])
    m = sp.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (len(v),) * 2).tocsr()
    m.data[:] = 1
    free = np.ones((len(v), 1))
    free[Tailor.rim(quads)] = 0
    m = sp.diags(1 / np.asarray(m.sum(1)).ravel()) @ m
    for _ in range(rounds):
        # Two steps, in and out, so that limbs do not shrink.
        for amount in (.5, -.52):
            v = v + free * amount * (m @ v - v)
    return v


STILL = (lambda t: .01, .01)
SPARE = {
    # Tight, with stacks behind the knee and at the ankle.
    'jeans': dict(torso=(lambda y: .006, .006), upperarm=STILL, lowerarm=STILL,
                  thigh=(lambda t: .008 + .075 * bell(t, 1, .10) + .075 * bell(t, .05, .10), .010),
                  calf=(lambda t: .012 + .080 * bell(t, 0, .12) + .10 * bell(t, .94, .13), .010)),
    'tee': dict(torso=(lambda y: .018 + .06 * bell(y, 1.04, .06), .050), upperarm=(lambda t: .02, .04), lowerarm=STILL,
                thigh=(lambda t: .02, .05), calf=STILL),
    # Stiff cloth: fewer, broader folds, deep at the elbow.
    'jacket': dict(torso=(lambda y: .010 + .020 * bell(y, 1.08, .06) + .008 * bell(y, 1.40, .05), .018),
                   upperarm=(lambda t: .02 + .11 * bell(t, 1, .22) + .08 * bell(t, .12, .18), .030),
                   lowerarm=(lambda t: .02 + .11 * bell(t, 0, .25) + .10 * bell(t, .80, .18), .030),
                   thigh=(lambda t: .01, .02), calf=STILL),
}


class Tailor:
    def __init__(self, body):
        self.body, self.joints, self.human = body, body.joints, body.human
        human = self.human
        self.real = (human.regions[human.quads] != 255).all(1)
        self.skin = fair_skin(body, human.quads[self.real])
        self.arm = body.weights[:, ARM].sum(1)
        under = self.cut(self.real)
        for _ in range(2):
            under = subdivide(*under)
        self.under, self.under_normal = under[0], normals(under[0], under[1])
        neck = self.joints['neck_01']
        self.collar = lambda v: v[:, 1] + .62 * (v[:, 2] - neck[2]) - neck[1]

    def cut(self, select, points=None):
        human, points = self.human, self.skin if points is None else points
        used = np.unique(human.quads[select])
        index = np.full(len(points), -1)
        index[used] = np.arange(len(used))
        return [points[used], index[human.quads[select]], human.uvs[human.quad_uvs[select]], self.body.weights[used]]

    def along_arm(self, v):
        """Metres from the wrist, past it when positive, for points on a forearm."""
        far = np.full(len(v), -1.)
        for s, sign in (('l', 1), ('r', -1)):
            elbow, wrist = self.joints[f'lowerarm_{s}'], self.joints[f'hand_{s}']
            axis = (wrist - elbow) / np.linalg.norm(wrist - elbow)
            fore = (v[:, 0] * sign > .2)
            far = np.where(fore, (v - wrist) @ axis, far)
        return far

    @staticmethod
    def rim(quads):
        sides = np.sort(np.concatenate([quads[:, [a, (a + 1) % 4]] for a in range(4)]), 1)
        unique, count = np.unique(sides, axis=0, return_counts=True)
        return np.unique(unique[count == 1])

    def sew(self, kind, pattern, loosen, pin, gap, bend, steps, gravity, noise=.001):
        """Drape one garment. `loosen(x, n)` shapes the cut away from the body."""
        levels = [subdivide(*pattern)]
        shape = None
        rng = np.random.default_rng(5)
        for level in (2, 3):
            x, quads, uv, w = levels[-1]
            if shape is None:
                x, quads, uv, w = subdivide(x, quads, uv, w)
            else:
                x, quads, uv, both = subdivide(x, quads, uv, np.concatenate([w, shape], 1))
                w, shape = both[:, :-3], both[:, -3:]
            n = normals(x, quads)
            flat = calm(loosen(x, n), quads, 6 if kind == 'jeans' else 24 if level == 2 else 60)
            pinned = pin(x, w, self.rim(quads)).astype(float)
            start = flat if shape is None else np.where(pinned[:, None] > 0, flat, shape)
            start = start + n * rng.uniform(0, noise, len(x))[:, None] * (1 - pinned[:, None])
            shape = drape(start, quads, slack(self.joints, flat, w, SPARE[kind]), pinned, self.under, self.under_normal,
                          steps=steps if level == 2 else steps // 2, bend=bend if level == 2 else bend * 1.6, gap=gap, gravity=gravity)
            levels.append((x, quads, uv, w))
            print(kind, level, len(x), 'moved', np.linalg.norm(shape - flat, axis=1).max())
        return levels, shape

    def jeans(self):
        v, w = self.skin, self.body.weights
        inside = (v[:, 1] < JEANS_TOP + .012) & (v[:, 1] > JEANS_HEM - .010) & (self.arm < .3) & (w[:, FOOT].sum(1) < .75)
        pattern = self.cut(self.real & inside[self.human.quads].all(1))
        x = pattern[0]
        edge = self.rim(pattern[1])
        low = edge[x[edge, 1] < .3]
        x[low, 1] = JEANS_HEM - .10 * (x[low, 2] - self.joints['foot_l'][2])
        x[edge[x[edge, 1] > .9], 1] = JEANS_TOP
        # The hem has to clear the shoe; draw it round the ankle as a smooth tube.
        for s, _ in SIDES:
            ankle, knee = self.joints[f'foot_{s}'], self.joints[f'calf_{s}']
            side = (x[:, 0] > 0) == (s == 'l')
            t = np.clip((x[:, 1] - ankle[1]) / (knee[1] - ankle[1]), -.2, 1)
            axis = ankle + (knee - ankle) * t[:, None]
            axis[:, 2] += .004
            out = x - axis
            out[:, 1] = 0
            radius = np.linalg.norm(out, axis=1)
            least = .049
            amount = smooth(.26, .06, t) * side
            x += out / np.maximum(radius, 1e-6)[:, None] * (np.maximum(least - radius, 0) * amount)[:, None]
        loosen = lambda p, n: p + n * (.0030 + .002 * smooth(.30, .10, p[:, 1]))[:, None]

        def pin(p, w, edge):
            held = np.zeros(len(p), bool)
            held[edge] = True
            return held | (p[:, 1] > JEANS_TOP - .030)
        return self.sew('jeans', pattern, loosen, pin, .003, .13, 260, .10)

    def tee(self):
        v = self.skin
        inside = (v[:, 1] > TEE_HEM - .012) & (self.collar(v) < .004) & (np.abs(v[:, 0]) < .30)
        inside &= (self.arm < .97) | (v[:, 1] > 1.28)
        pattern = self.cut(self.real & inside[self.human.quads].all(1))
        x = pattern[0]
        edge = self.rim(pattern[1])
        neck = edge[(np.abs(x[edge, 0]) < .12) & (x[edge, 1] > 1.40)]
        x[neck, 1] = self.joints['neck_01'][1] - .004 - .62 * (x[neck, 2] - self.joints['neck_01'][2])
        x[edge[x[edge, 1] < 1.0], 1] = TEE_HEM
        # Hangs from the chest and hips instead of clinging between the legs.
        self.even_out(x)

        def loosen(p, n):
            return p + n * (.0035 + .0075 * smooth(1.34, 1.05, p[:, 1]))[:, None]

        def pin(p, w, edge):
            held = np.zeros(len(p), bool)
            held[edge[p[edge, 1] > 1.2]] = True
            return held
        return self.sew('tee', pattern, loosen, pin, .0045, .05, 260, .22)

    def even_out(self, x):
        """Below the hips, wrap the cloth around both legs as one shape."""
        low = x[:, 1] < .985
        ring = self.under[np.abs(self.under[:, 1] - .985) < .008]
        middle = np.array([0, ring[:, 2].mean()])
        angle = np.arctan2(ring[:, 0], ring[:, 2] - middle[1])
        order = np.argsort(angle)
        radius = np.linalg.norm(ring[:, [0, 2]] - middle, axis=1)[order]
        a = np.arctan2(x[low, 0], x[low, 2] - middle[1])
        r = np.interp(a, angle[order], radius, period=2 * np.pi)
        own = np.linalg.norm(x[low][:, [0, 2]] - middle, axis=1)
        r = np.maximum(r, own)
        x[low, 0], x[low, 2] = np.sin(a) * r, middle[1] + np.cos(a) * r

    def jacket(self):
        v = self.skin
        x_, y_, z_ = v.T
        inside = (y_ > JACKET_HEM - .012) & (self.collar(v) < .010) & (self.along_arm(v) < -CUFF + .004)
        inside &= (self.arm < .5) | (y_ > .9)
        front = (z_ > .02) & (self.arm < .3)
        quads = self.human.quads
        gap = (front & (np.abs(x_) < opening(y_) - .006))[quads].any(1)
        pattern = self.cut(self.real & inside[quads].all(1) & ~gap)
        x = pattern[0]
        edge = self.rim(pattern[1])
        self.square(x, edge)
        # The front hangs from the chest; it does not follow the belly in.
        chest = self.under[(np.abs(self.under[:, 1] - 1.325) < .012) & (self.under[:, 2] > 0)]
        order = np.argsort(chest[:, 0])

        def loosen(p, n):
            out = p + n * (.0125 + .011 * smooth(1.34, 1.12, p[:, 1]) * (np.abs(p[:, 0]) < .24))[:, None]
            hang = np.interp(p[:, 0], chest[order, 0], chest[order, 2]) + .012 - .16 * (1.325 - p[:, 1])
            amount = smooth(1.33, 1.25, p[:, 1]) * smooth(.0, .06, p[:, 2]) * smooth(.17, .09, np.abs(p[:, 0]))
            out[:, 2] += np.maximum(hang - out[:, 2], 0) * amount
            return out

        def pin(p, w, edge):
            held = np.zeros(len(p), bool)
            held[edge[(self.collar(p[edge]) > -.03) & (np.abs(p[edge, 0]) < .11)]] = True
            # The waistband and cuffs keep their shape.
            held |= (p[:, 1] < JACKET_HEM + .006) & (np.abs(p[:, 0]) < .24)
            return held | (self.along_arm(p) > -CUFF - .012)
        return self.sew('jacket', pattern, loosen, pin, .0085, .30, 300, .12, .0016)

    def square(self, x, edge):
        """Pull the ragged polygon border onto the hem, cuffs, neckline and front edges."""
        neck = self.joints['neck_01']
        p = x[edge]
        far = self.along_arm(p)
        cuff = far > -.06
        for s, sign in (('l', 1), ('r', -1)):
            elbow, wrist = self.joints[f'lowerarm_{s}'], self.joints[f'hand_{s}']
            axis = (wrist - elbow) / np.linalg.norm(wrist - elbow)
            mine = cuff & (p[:, 0] * sign > 0)
            p[mine] += axis * (-CUFF - far[mine])[:, None]
        hem = ~cuff & (p[:, 1] < JACKET_HEM + .022)
        top = ~cuff & (self.collar(p) > -.030)
        side = ~cuff & (p[:, 2] > .02) & (np.abs(p[:, 0]) < .10)
        p[hem, 1] = JACKET_HEM
        p[top, 1] = neck[1] + .004 - .62 * (p[top, 2] - neck[2])
        only = side & ~(top & (np.abs(p[:, 0]) > opening(p[:, 1]) + .012))
        p[only, 0] = np.sign(p[only, 0]) * opening(p[only, 1])
        front = self.under[self.under[:, 2] > .02]
        p[only, 2] = griddata(front[:, :2], front[:, 2], p[only][:, :2], 'linear', fill_value=.08)
        x[edge] = p


def tailor(body):
    t = Tailor(body)
    return {'jeans': t.jeans(), 'tee': t.tee(), 'jacket': t.jacket()}
