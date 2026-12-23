"""Cuts the suit from the body, gives it slack where cloth bunches, and drapes it."""
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import spsolve

from body import BONES, SIDES
from cloth import drape, normals, subdivide

bi = BONES.index
bell = lambda x, center, width: np.exp(-((x - center) / width) ** 2)
WAIST = 1.018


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


def slack(body, points, weights):
    joints = body.joints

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
            section([f'upperarm_{s}'], shoulder, elbow, lambda t: .03 + .12 * bell(t, 1, .24) + .09 * bell(t, .1, .2), .032)
            section([f'lowerarm_{s}', f'hand_{s}'], elbow, wrist, lambda t: .03 + .11 * bell(t, 0, .25) + .11 * bell(t, .8, .2), .036)
            section([f'thigh_{s}'], hip, knee, lambda t: .012 + .09 * bell(t, 1, .11) + .09 * bell(t, .08, .11), .018)
            section([f'calf_{s}', f'foot_{s}', f'ball_{s}'], knee, ankle, lambda t: .015 + .09 * bell(t, 0, .11) + .10 * bell(t, .33, .1), .02)
            limbs += [f'{n}_{s}' for n in ('upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball')]
        section([n for n in BONES if n not in limbs], np.zeros(3), np.array([0, 1., 0]),
                lambda y: .010 + .09 * bell(y, 1.085, .045) + .05 * bell(y, 1.19, .06) + .04 * bell(y, 1.42, .05), .016)
        return total
    return lengths


def build_suit(body, report=print):
    human, joints = body.human, body.joints
    keep = (human.regions[human.quads] != 255).all(1)
    skin = fair_skin(body, human.quads[keep])
    inside = human.regions != 255
    for s, _ in SIDES:
        elbow, wrist = joints[f'lowerarm_{s}'], joints[f'hand_{s}']
        size = np.linalg.norm(wrist - elbow)
        t = (skin - elbow) @ (wrist - elbow) / size
        fore = body.weights[:, [bi(f'lowerarm_{s}'), bi(f'hand_{s}')]].sum(1) > .5
        inside &= ~(fore & (t > size - .004))
    inside &= skin[:, 1] > .20
    neck = joints['neck_01']
    lift = skin[:, 1] + .62 * (skin[:, 2] - neck[2])
    inside &= ~((lift > neck[1] + .022) & (np.abs(skin[:, 0]) < .1))

    def cut(select):
        used = np.unique(human.quads[select])
        index = np.full(len(skin), -1)
        index[used] = np.arange(len(used))
        return skin[used], index[human.quads[select]], human.uvs[human.quad_uvs[select]], body.weights[used]

    under = cut(keep)
    for _ in range(2):
        under = subdivide(*under)
    under_normal = normals(under[0], under[1])
    pattern = list(cut(keep & inside[human.quads].all(1)))
    # The cut follows whole polygons; pull its edge onto a clean collar line.
    sides = np.sort(np.concatenate([pattern[1][:, [a, (a + 1) % 4]] for a in range(4)]), 1)
    unique, count = np.unique(sides, axis=0, return_counts=True)
    rim = np.unique(unique[count == 1])
    rim = rim[pattern[0][rim, 1] > neck[1] - .08]
    pattern[0][rim, 1] = neck[1] + .018 - .62 * (pattern[0][rim, 2] - neck[2])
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
        flat = x + n * .004
        sides = np.sort(np.concatenate([quads[:, [a, (a + 1) % 4]] for a in range(4)]), 1)
        unique, count = np.unique(sides, axis=0, return_counts=True)
        pinned = np.zeros(len(x))
        pinned[unique[count == 1].ravel()] = 1
        arms = w[:, [bi(f'{b}_{s}') for b in ('upperarm', 'lowerarm', 'hand') for s, _ in SIDES]].sum(1)
        pinned[(np.abs(x[:, 1] - WAIST) < .010) & (arms < .1)] = 1
        start = flat if shape is None else np.where(pinned[:, None] > 0, flat, shape)
        start = start + n * rng.uniform(0, .001, len(x))[:, None] * (1 - pinned[:, None])
        shape = drape(start, quads, slack(body, flat, w), pinned, under[0], under_normal,
                      steps=260 if level == 2 else 110, bend=.10 if level == 2 else .16, gravity=.12)
        levels.append((x, quads, uv, w))
        report('suit', level, len(x), 'moved', np.linalg.norm(shape - flat, axis=1).max())
    return levels, shape
