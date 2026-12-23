"""Builds assets/flyer.glb, the hero model.

The body is sculpted here as a signed distance field in an A-pose, meshed,
skinned to the pilot skeleton and folded back to the bind pose. The head, eyes
and hands come from assets/pilot.glb (CC0, see assets/PILOT-LICENSE.md).

    pip install numpy scipy scikit-image fast-simplification
    python3 tools/build-flyer.py
"""
import json
import struct
from pathlib import Path

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'assets/pilot.glb'
OUTPUT = ROOT / 'assets/flyer.glb'
CELL = 0.0066
BODY_TRIANGLES = 24000
SPREAD = np.radians(52)
rng = np.random.default_rng(11)

raw = SOURCE.read_bytes()
json_size = struct.unpack('<I', raw[12:16])[0]
gltf = json.loads(raw[20:20 + json_size])
binary = raw[28 + json_size:]
DTYPES = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def accessor(index):
    item = gltf['accessors'][index]
    view = gltf['bufferViews'][item['bufferView']]
    kind, width = DTYPES[item['componentType']], WIDTH[item['type']]
    start = view.get('byteOffset', 0) + item.get('byteOffset', 0)
    return np.frombuffer(binary, kind, item['count'] * width, start).reshape(-1, width)


def image(texture):
    source = gltf['images'][gltf['textures'][texture]['source']]
    view = gltf['bufferViews'][source['bufferView']]
    start = view.get('byteOffset', 0)
    return source['mimeType'], binary[start:start + view['byteLength']]


bones = [gltf['nodes'][i]['name'] for i in gltf['skins'][0]['joints']]
bone = {name: index for index, name in enumerate(bones)}
inverse_bind = accessor(gltf['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4)
joint = {name: np.linalg.inv(inverse_bind[i].T)[:3, 3] for i, name in enumerate(bones)}


# --- Distance field -------------------------------------------------------

def ellipsoid(p, center, radii, tilt=0.0):
    q = p - np.array(center)
    if tilt:
        c, s = np.cos(tilt), np.sin(tilt)
        q = np.stack([c * q[:, 0] + s * q[:, 1], -s * q[:, 0] + c * q[:, 1], q[:, 2]], 1)
    r = np.array(radii)
    k0 = np.linalg.norm(q / r, axis=1)
    k1 = np.linalg.norm(q / r ** 2, axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def capsule(p, a, b, ra, rb):
    a, b = np.array(a), np.array(b)
    axis = b - a
    t = np.clip((p - a) @ axis / (axis @ axis), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * axis, axis=1) - (ra + (rb - ra) * t)


def blend(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def cuff(d, p, y, height, bulge):
    """Raise a rolled band around a limb at the given height."""
    return d - bulge * np.exp(-((p[:, 1] - y) / height) ** 4)


def torso_field(p):
    q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1)
    d = ellipsoid(q, (0, 1.300, -.014), (.150, .205, .104))
    d = blend(d, capsule(q, (0, 1.430, -.012), (.150, 1.440, .000), .064, .056), .05)
    d = blend(d, ellipsoid(q, (0, 1.115, .002), (.117, .170, .082)), .06)
    d = blend(d, ellipsoid(q, (.122, 1.305, -.040), (.056, .140, .056), -.16), .035)
    d = blend(d, ellipsoid(q, (.072, 1.388, .046), (.098, .062, .044), .12), .042)
    d = blend(d, ellipsoid(q, (.085, 1.090, .012), (.042, .085, .062)), .035)
    for y, width in ((1.232, .034), (1.172, .033), (1.108, .032)):
        d = blend(d, ellipsoid(q, (.036, y, .072), (width, .031, .021)), .011)
    d = blend(d, capsule(q, (.026, 1.548, -.010), (.158, 1.476, -.012), .040, .034), .05)
    d = blend(d, ellipsoid(q, (.080, 1.385, -.088), (.058, .078, .030), -.3), .025)
    d = blend(d, capsule(q, (.034, 1.040, -.066), (.036, 1.300, -.088), .030, .026), .022)
    d = blend(d, ellipsoid(q, (0, .985, -.002), (.143, .098, .094)), .05)
    d = blend(d, ellipsoid(q, (.066, .940, -.056), (.076, .086, .066)), .025)
    return blend(d, capsule(q, (0, 1.500, -.006), (0, 1.620, .020), .062, .058), .045)


def leg_field(p):
    q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1)
    d = capsule(q, (.106, .930, -.008), (.109, .505, -.004), .071, .046)
    d = blend(d, ellipsoid(q, (.110, .765, .024), (.066, .165, .058)), .03)
    d = blend(d, ellipsoid(q, (.082, .598, .022), (.032, .058, .032)), .018)
    d = blend(d, ellipsoid(q, (.140, .660, .014), (.030, .105, .040)), .02)
    d = blend(d, ellipsoid(q, (.108, .755, -.044), (.054, .165, .042)), .025)
    d = blend(d, ellipsoid(q, (.109, .507, .018), (.037, .044, .034)), .02)
    shin = capsule(q, (.109, .500, -.006), (.109, .085, -.010), .044, .035)
    shin = blend(shin, ellipsoid(q, (.122, .392, -.034), (.036, .098, .038)), .022)
    shin = blend(shin, ellipsoid(q, (.094, .380, -.034), (.034, .090, .037)), .022)
    shin = blend(shin, capsule(q, (.108, .460, .014), (.109, .150, .008), .028, .026), .02)
    d = blend(d, shin, .025)
    # Tall boots: a thicker shell, a rolled cuff, and a shaped foot.
    y = q[:, 1]
    d -= .0055 / (1 + np.exp((y - .352) / .0025))
    d = cuff(d, q, .348, .013, .0065)
    foot = capsule(q, (.109, .120, -.012), (.110, .056, .010), .043, .047)
    foot = blend(foot, ellipsoid(q, (.111, .046, .066), (.047, .046, .112)), .03)
    foot = blend(foot, ellipsoid(q, (.112, .036, .140), (.049, .037, .062)), .025)
    foot = blend(foot, ellipsoid(q, (.109, .044, -.038), (.043, .050, .046)), .02)
    sole = np.maximum(ellipsoid(q, (.111, .012, .066), (.058, .070, .148)), np.abs(y - .013) - .013)
    foot = blend(foot, sole, .006)
    return np.maximum(blend(d, foot, .03), -y)


def arm_field(p):
    """One arm hanging from a shoulder at the origin. x points outward."""
    d = capsule(p, (0, -.02, 0), (0, -.271, 0), .044, .035)
    d = blend(d, ellipsoid(p, (.004, -.046, -.002), (.054, .090, .058)), .03)
    d = blend(d, ellipsoid(p, (-.002, -.158, .021), (.036, .078, .034)), .016)
    d = blend(d, ellipsoid(p, (.004, -.145, -.023), (.038, .090, .034)), .016)
    d = blend(d, capsule(p, (0, -.268, 0), (0, -.545, 0), .034, .025), .02)
    d = blend(d, ellipsoid(p, (.010, -.345, .004), (.036, .088, .038)), .02)
    d = blend(d, ellipsoid(p, (-.010, -.340, -.004), (.032, .080, .034)), .02)
    # Gauntlets flare from the wrist to a rolled cuff below the elbow.
    y = p[:, 1]
    d -= .0055 / (1 + np.exp((y + .372) / .0025))
    d = cuff(d, p, -.376, .011, .006)
    return np.maximum(d, -(y + .552))


def rotate_z(p, angle):
    c, s = np.cos(angle), np.sin(angle)
    return np.stack([c * p[:, 0] - s * p[:, 1], s * p[:, 0] + c * p[:, 1], p[:, 2]], 1)


shoulder = joint['upperarm_l']
GIRDLE = SPREAD * .16


def arm_space(p):
    """Sculpt-space points in the frame of the raised arm, mirrored to the left."""
    q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1)
    return rotate_z(q - raised_shoulder, -SPREAD)


raised_shoulder = joint['clavicle_l'] + rotate_z((shoulder - joint['clavicle_l'])[None], GIRDLE)[0]


def body_field(p):
    d = blend(torso_field(p), leg_field(p), .028)
    d = blend(d, arm_field(arm_space(p)), .034)
    # Collar, then an open neck.
    y = p[:, 1]
    lift = y + .28 * p[:, 2]
    d = d - .005 * np.exp(-((lift - 1.572) / .010) ** 4)
    return np.maximum(d, lift - 1.584)


def evaluate(field, points):
    return np.concatenate([field(chunk) for chunk in np.array_split(points, max(1, len(points) // 400000))])


def gradient(field, points, step=.0016):
    axes = np.eye(3) * step
    g = np.stack([evaluate(field, points + a) - evaluate(field, points - a) for a in axes], 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def sculpt(field, low, high, cell, triangles):
    axes = [np.arange(a, b, cell) for a, b in zip(low, high)]
    grid = np.stack(np.meshgrid(*axes, indexing='ij'), -1).reshape(-1, 3)
    volume = evaluate(field, grid).reshape([len(a) for a in axes])
    v, f, _, _ = marching_cubes(volume, 0, spacing=(cell,) * 3)
    v = v + np.array(low)
    if len(f) > triangles:
        v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), 1 - triangles / len(f), agg=3)
    v = v.astype(np.float64)
    n = gradient(field, v)
    # Wind triangles to agree with the outward normal.
    face = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if np.mean(np.einsum('ij,ij->i', face, n[f[:, 0]])) < 0:
        f = f[:, ::-1]
    return v, n, f


def occlusion(field, v, n):
    total = np.zeros(len(v))
    for reach, weight in ((.012, .34), (.028, .30), (.055, .22), (.10, .14)):
        total += weight * np.clip(evaluate(field, v + n * reach) / reach, 0, 1)
    return np.clip(total, 0, 1)


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


# --- Skinning ---------------------------------------------------------------

def body_weights(v):
    w = np.zeros((len(v), len(bones)))
    x, y = np.abs(v[:, 0]), v[:, 1]
    arm = arm_space(v)
    side = np.where(v[:, 0] >= 0, 'l', 'r')
    out = rotate_z(v * [1, 1, 1], 0)[:, 0] * 0 + arm[:, 1]
    raised = smooth(.055, -.075, out) * smooth(.105, .165, x + (y - 1.36) * .25)
    fore = smooth(-.235, -.307, arm[:, 1])
    hand = smooth(-.520, -.556, arm[:, 1])
    clavicle = smooth(.045, .155, x) * smooth(1.36, 1.46, y) * (1 - raised) * .8
    trunk = (1 - raised) * (1 - clavicle / np.maximum(1 - raised, 1e-6))
    leg = smooth(1.000, .860, y + .35 * np.maximum(0, .06 - x))
    neck = smooth(1.500, 1.565, y)
    upper = smooth(1.185, 1.375, y)
    lower = smooth(.985, 1.115, y)
    w[:, bone['neck_01']] = trunk * neck
    w[:, bone['spine_03']] = trunk * (1 - neck) * upper
    w[:, bone['spine_01']] = trunk * (1 - neck) * (1 - upper) * lower
    w[:, bone['pelvis']] = trunk * (1 - lower) * (1 - leg)
    calf = smooth(.560, .448, y)
    foot = smooth(.118, .050, y)
    ball = smooth(.088, .140, v[:, 2]) * foot
    for s in 'lr':
        m = side == s
        w[m, bone[f'clavicle_{s}']] = clavicle[m]
        w[m, bone[f'upperarm_{s}']] = (raised * (1 - fore))[m]
        w[m, bone[f'lowerarm_{s}']] = (raised * fore * (1 - hand))[m]
        w[m, bone[f'hand_{s}']] = (raised * fore * hand)[m]
        base = trunk * (1 - lower) * leg
        w[m, bone[f'thigh_{s}']] = (base * (1 - calf))[m]
        w[m, bone[f'calf_{s}']] = (base * calf * (1 - foot))[m]
        w[m, bone[f'foot_{s}']] = (base * calf * (foot - ball))[m]
        w[m, bone[f'ball_{s}']] = (base * calf * ball)[m]
    return w / w.sum(1, keepdims=True)


def top_four(w):
    order = np.argsort(-w, axis=1)[:, :4]
    picked = np.take_along_axis(w, order, 1)
    picked /= picked.sum(1, keepdims=True)
    return order.astype(np.uint8), picked.astype(np.float32)


def pose_matrices():
    """Bind pose to the raised-arm sculpting pose, per bone."""
    pose = np.tile(np.eye(4), (len(bones), 1, 1))

    def turn(center, angle, before=np.eye(4)):
        m = np.eye(4)
        c, s = np.cos(angle), np.sin(angle)
        m[:2, :2] = [[c, -s], [s, c]]
        m[:3, 3] = center - m[:3, :3] @ center
        return before @ m

    for s, sign in (('l', 1), ('r', -1)):
        girdle = turn(joint[f'clavicle_{s}'], sign * GIRDLE)
        arm = turn(joint[f'upperarm_{s}'], sign * (SPREAD - GIRDLE), girdle)
        pose[bone[f'clavicle_{s}']] = girdle
        for name in ('upperarm', 'lowerarm', 'hand'):
            pose[bone[f'{name}_{s}']] = arm
    return pose


def to_bind(v, n, w):
    m = np.einsum('ij,jkl->ikl', w, pose_matrices())
    inverse = np.linalg.inv(m)
    p = np.einsum('ijk,ik->ij', inverse[:, :3, :3], v) + inverse[:, :3, 3]
    q = np.einsum('ikj,ik->ij', m[:, :3, :3], n)
    return p, q / np.linalg.norm(q, axis=1, keepdims=True)


parts = []
HEAD_PARTS = {'Flyer.skin', 'Flyer.eyes', 'Flyer.hair', 'Flyer.frame', 'Flyer.lens'}
HEAD_CENTER = np.array([0, 1.63, .03])


def add_part(name, position, normal, triangles, joints, weights, material, **extra):
    if name in HEAD_PARTS:
        # A slightly larger head reads better from the chase camera.
        grow = 1 + .055 * smooth(1.60, 1.67, position[:, 1:2])
        position = HEAD_CENTER + (position - HEAD_CENTER) * grow
    parts.append(dict(name=name, position=position, normal=normal, triangles=triangles,
                      joints=joints, weights=weights, material=material, **extra))


def build_body():
    v, n, f = sculpt(body_field, (-.66, -.02, -.20), (.66, 1.63, .23), CELL, BODY_TRIANGLES)
    keep = (v[f][:, :, 1] + .28 * v[f][:, :, 2]).min(1) < 1.5832
    f = f[keep]
    shade = occlusion(body_field, v, n)
    w = body_weights(v)
    joints, weights = top_four(w)
    full = np.zeros_like(w)
    np.put_along_axis(full, joints.astype(int), weights, 1)
    p, q = to_bind(v, n, full)
    # The suit shader paints panels in sculpt space: arm coordinates replace
    # body coordinates past the shoulder seam.
    arm = arm_space(v)
    armness = full[:, [bone[b + s] for b in ('upperarm_', 'lowerarm_', 'hand_') for s in 'lr']].sum(1)
    paint = np.concatenate([v, armness[:, None]], 1)
    limb = np.concatenate([arm, shade[:, None]], 1)
    add_part('Flyer.suit', p, q, f, joints, weights, 'Flyer.suit', paint=paint, limb=limb)
    print('body', len(p), len(f))


# --- Reused human parts -------------------------------------------------------

def compact(selected, *arrays):
    used = np.unique(selected)
    remap = np.full(selected.max() + 1, -1)
    remap[used] = np.arange(len(used))
    return remap[selected], [a[used] for a in arrays]


def curl(position):
    """Close a hanging left hand into a fist, toward the palm at -x."""
    p = position.copy()
    x, y, z = p.T
    thumb = smooth(.052, .064, z + (y - .835) * .30) * smooth(.905, .880, y)
    finger = 1 - thumb
    knuckle = .826 + .10 * np.abs(z - .018)
    for offset, angle in ((-.050, 62), (-.027, 92), (0, 84)):
        level = knuckle + offset
        w = smooth(.007, -.007, y - level) * finger
        lane = np.abs(y - level) < .012
        pivot = np.array([np.median(x[lane & (thumb < .5)]) - .004, np.median(level)])
        a = -np.radians(angle) * w
        dx, dy = p[:, 0] - pivot[0], p[:, 1] - level
        c, s = np.cos(a), np.sin(a)
        p[:, 0] = pivot[0] + c * dx - s * dy
        p[:, 1] = level + s * dx + c * dy
    a = np.radians(58) * thumb
    hinge = np.array([.185, .868, .052])
    dy, dz = p[:, 1] - hinge[1], p[:, 2] - hinge[2]
    p[:, 1] = hinge[1] + np.cos(a) * dy - np.sin(a) * dz
    p[:, 2] = hinge[2] + np.sin(a) * dy + np.cos(a) * dz
    p[:, 0] -= .020 * thumb * smooth(.870, .820, position[:, 1])
    return p


def vertex_normals(position, triangles, seam_key):
    face = np.cross(position[triangles[:, 1]] - position[triangles[:, 0]], position[triangles[:, 2]] - position[triangles[:, 0]])
    total = np.zeros_like(position)
    for corner in range(3):
        np.add.at(total, triangles[:, corner], face)
    _, group = np.unique(np.round(seam_key, 5), axis=0, return_inverse=True)
    group = group.reshape(-1)
    merged = np.zeros((group.max() + 1, 3))
    np.add.at(merged, group, total)
    result = merged[group]
    return result / np.maximum(np.linalg.norm(result, axis=1, keepdims=True), 1e-12)


def reuse_human():
    primitives = gltf['meshes'][0]['primitives']
    attrs = primitives[0]['attributes']
    position, normal, uv, joints, weights = [accessor(attrs[k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')]
    index = accessor(primitives[0]['indices']).reshape(-1, 3).astype(int)
    height = position[index][:, :, 1].min(1)
    center = np.abs(position[index][:, :, 0]).max(1)
    head = index[(height > 1.535) & (center < .1)]
    f, (p, n, t, j, w) = compact(head, position, normal, uv, joints, weights)
    # Tuck the neck inside the collar.
    tuck = smooth(1.615, 1.560, p[:, 1])
    p = p.copy()
    p[:, 0] *= 1 - .19 * tuck
    p[:, 2] = p[:, 2] * (1 - .24 * tuck) + .004 * tuck
    add_part('Flyer.skin', p, n, f, j, w, 'Human.body', uv=t)

    top = position[index][:, :, 1].max(1)
    hands = index[(top < .945) & (height > .70)]
    f, (p, n, j, w) = compact(hands, position, normal, joints, weights)
    left = p[:, 0] > 0
    fist = p.astype(np.float64).copy()
    fist[left] = curl(fist[left])
    mirrored = fist[~left] * [-1, 1, 1]
    fist[~left] = curl(mirrored) * [-1, 1, 1]
    fist_normal = vertex_normals(fist, f, p)
    glove = p + n * .0024
    add_part('Flyer.glove', glove, n, f, j, w, 'Flyer.glove',
             morph=(fist + fist_normal * .0024 - glove, fist_normal - n))

    eye = primitives[1]['attributes']
    p, n, t, j, w = [accessor(eye[k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')]
    add_part('Flyer.eyes', p, n, accessor(primitives[1]['indices']).reshape(-1, 3).astype(int), j, w, 'iris', uv=t)
    return position[np.unique(head)], normal[np.unique(head)]


# --- Hair and goggles -----------------------------------------------------------

def rigid(count, name):
    joints = np.zeros((count, 4), np.uint8)
    joints[:, 0] = bone[name]
    weights = np.zeros((count, 4), np.float32)
    weights[:, 0] = 1
    return joints, weights


def build_hair(scalp, scalp_normal):
    from scipy.spatial import cKDTree
    tree = cKDTree(scalp)
    center = np.array([0, 1.752, .042])

    def surface(point):
        distance, near = tree.query(point, k=6)
        w = 1 / (distance + .002)
        w /= w.sum(-1, keepdims=True)
        base = (scalp[near] * w[..., None]).sum(-2)
        n = (scalp_normal[near] * w[..., None]).sum(-2)
        return base, n / np.linalg.norm(n, axis=-1, keepdims=True)

    vertices, normals, triangles, strands = [], [], [], []
    golden = np.pi * (3 - np.sqrt(5))
    count = 0
    for i in range(380):
        up = 1 - 1.62 * (i + .5) / 380
        ring = np.sqrt(1 - up * up)
        direction = np.array([ring * np.cos(i * golden), up, ring * np.sin(i * golden)])
        root, normal = surface(center + direction * .11)
        x, y, z = root
        # Hairline: forehead, temples above the ears, and the nape.
        front = smooth(.075, .125, z)
        ear = smooth(.045, .07, abs(x)) * smooth(.0, .03, z) * (1 - front)
        limit = 1.688 + .104 * front + .058 * ear
        if y < limit:
            continue
        crown = smooth(1.765, 1.83, y)
        fringe = smooth(.045, .115, z) * smooth(1.77, 1.80, y)
        length = .040 + .014 * crown + .018 * fringe + rng.uniform(-.008, .010)
        length *= .55 + .45 * smooth(limit, limit + .05, y)
        flow = np.array([.30 * np.sign(x) * smooth(.02, .07, abs(x)) + .30 * crown, -.60 + .60 * fringe, -.95])
        flow += rng.normal(0, .15, 3)
        flow -= normal * (flow @ normal)
        flow /= np.linalg.norm(flow)
        lift = .10 + .16 * crown + .50 * fringe + rng.uniform(-.05, .12)
        across = np.cross(normal, flow)
        width = rng.uniform(.0125, .0190) * (.8 + .35 * crown)
        steps, sides = 6, 5
        shade = rng.uniform()
        spine = []
        for s in range(steps):
            t = s / (steps - 1)
            rise = lift * length * (t - .55 * t * t) * 1.5
            point = root + flow * length * t + normal * (rise + .0045)
            base, out = surface(point)
            depth = (point - base) @ out
            if depth < .004:
                point = point + out * (.004 - depth)
            spine.append(point)
        spine = np.array(spine)
        for s in range(steps):
            t = s / (steps - 1)
            tangent = spine[min(s + 1, steps - 1)] - spine[max(s - 1, 0)]
            tangent /= np.linalg.norm(tangent)
            side = across - tangent * (across @ tangent)
            side /= np.linalg.norm(side)
            out = np.cross(tangent, side)
            if out @ normal < 0:
                out = -out
            profile = (.72 + .55 * t) * (1 - t ** 2.6) + .015
            for k in range(sides):
                a = k / sides * 2 * np.pi
                offset = side * np.cos(a) * width * profile + out * np.sin(a) * width * .42 * profile
                vertices.append(spine[s] + offset)
                bulge = side * np.cos(a) * .55 + out * np.sin(a)
                normals.append(bulge / np.linalg.norm(bulge) * .75 + normal * .4)
                strands.append([np.cos(a) * .5 + .5, t, shade, t * t * length * 14])
        for s in range(steps - 1):
            for k in range(sides):
                a = count + s * sides + k
                b = count + s * sides + (k + 1) % sides
                triangles += [[a, b, b + sides], [a, b + sides, a + sides]]
        count += steps * sides
    v, n, f = np.array(vertices), np.array(normals), np.array(triangles)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    face = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    flip = np.einsum('ij,ij->i', face, n[f[:, 0]] + n[f[:, 1]] + n[f[:, 2]]) < 0
    f[flip] = f[flip][:, ::-1]
    joints, weights = rigid(len(v), 'head')
    add_part('Flyer.hair', v, n, f, joints, weights, 'Flyer.hair', limb=np.array(strands))
    print('hair', len(v), len(f))


def build_goggles(scalp, scalp_normal):
    from scipy.spatial import cKDTree
    tree = cKDTree(scalp)

    def skin(p):
        distance, near = tree.query(p)
        return np.einsum('ij,ij->i', p - scalp[near], scalp_normal[near])

    def outline(p, grow=0.0):
        q = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1)
        eye = np.hypot((q[:, 0] - .036) / 1.32, q[:, 1] - 1.7265 - .10 * (q[:, 0] - .036)) - .0235
        bridge = np.maximum(np.abs(q[:, 1] - 1.731) - .0085, q[:, 0] - .03)
        return blend(eye, bridge, .012) - grow

    def frame(p):
        s = skin(p)
        ring = np.abs(outline(p)) - .0052
        d = np.maximum(ring, np.abs(s - .009) - .0088)
        d = np.maximum(d, .06 - p[:, 2])
        level = p[:, 1] - 1.7285 + .06 * (.11 - p[:, 2])
        strap = np.maximum(np.maximum(np.abs(level) - .0105, np.abs(s - .0125) - .0040), -outline(p, .003))
        return blend(d, strap, .004) - .0012

    def lens(p):
        s = skin(p)
        dome = .0165 - np.clip(outline(p) + .012, 0, .02) * .35
        return np.maximum(np.maximum(outline(p, .001), np.abs(s - dome) - .0022), .06 - p[:, 2])

    for name, field, count in (('Flyer.frame', frame, 5200), ('Flyer.lens', lens, 1400)):
        v, n, f = sculpt(field, (-.125, 1.675, -.095), (.125, 1.775, .205), .0026, count)
        n = vertex_normals(v, f, v) if name == 'Flyer.lens' else n
        joints, weights = rigid(len(v), 'head')
        add_part(name, v, n, f, joints, weights, name)
        print(name, len(v), len(f))


# --- Output ---------------------------------------------------------------------

def write():
    blob = bytearray()
    views, accessors, images, textures, materials, primitives = [], [], [], [], [], []

    def view(data, target=None):
        while len(blob) % 4:
            blob.append(0)
        entry = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
        if target:
            entry['target'] = target
        blob.extend(data)
        views.append(entry)
        return len(views) - 1

    def push(array, kind, component, normalized=False, target=34962):
        entry = {'bufferView': view(array.tobytes(), target), 'componentType': component, 'count': len(array), 'type': kind}
        if normalized:
            entry['normalized'] = True
        if kind == 'VEC3' and component == 5126:
            entry['min'] = [float(x) for x in array.min(0)]
            entry['max'] = [float(x) for x in array.max(0)]
        accessors.append(entry)
        return len(accessors) - 1

    def f32(array, kind='VEC3'):
        return push(np.ascontiguousarray(array, np.float32), kind, 5126)

    def texture(index):
        mime, data = image(index)
        images.append({'bufferView': view(data), 'mimeType': mime})
        textures.append({'source': len(images) - 1, 'sampler': 0})
        return len(textures) - 1

    source_materials = {m['name']: m for m in gltf['materials']}
    slots = {}
    for part in parts:
        name = part['material']
        if name not in slots:
            if name in source_materials:
                m = json.loads(json.dumps(source_materials[name]))
                m['pbrMetallicRoughness']['baseColorTexture'] = {'index': texture(m['pbrMetallicRoughness']['baseColorTexture']['index'])}
                m.pop('normalTexture', None)
            else:
                m = {'name': name, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': .7}}
            slots[name] = len(materials)
            materials.append(m)
        weights = np.round(part['weights'] * 65535).astype(np.uint16)
        attributes = {
            'POSITION': f32(part['position']), 'NORMAL': f32(part['normal']),
            'JOINTS_0': push(np.ascontiguousarray(part['joints'], np.uint8), 'VEC4', 5121),
            'WEIGHTS_0': push(weights, 'VEC4', 5123, True),
        }
        if 'uv' in part:
            attributes['TEXCOORD_0'] = f32(part['uv'], 'VEC2')
        for key in ('paint', 'limb'):
            if key in part:
                attributes[f'_{key.upper()}'] = f32(part[key], 'VEC4')
        primitive = {'attributes': attributes, 'material': slots[name],
                     'indices': push(np.ascontiguousarray(part['triangles'], np.uint16).reshape(-1, 1), 'SCALAR', 5123, target=34963)}
        if 'morph' in part:
            primitive['targets'] = [{'POSITION': f32(part['morph'][0]), 'NORMAL': f32(part['morph'][1])}]
        primitives.append((part['name'], primitive))

    nodes = json.loads(json.dumps(gltf['nodes']))
    holder = next(node for node in nodes if 'mesh' in node)
    holder_index = nodes.index(holder)
    skin_index = holder.pop('skin')
    holder.pop('mesh')
    meshes = []
    for name, primitive in primitives:
        mesh = {'name': name, 'primitives': [primitive]}
        if 'targets' in primitive:
            mesh['weights'] = [0]
        meshes.append(mesh)
        nodes.append({'name': name, 'mesh': len(meshes) - 1, 'skin': skin_index})
        holder.setdefault('children', []).append(len(nodes) - 1)
    skin = {'joints': gltf['skins'][0]['joints'], 'inverseBindMatrices': push(inverse_bind.copy(), 'MAT4', 5126, target=None)}
    if 'skeleton' in gltf['skins'][0]:
        skin['skeleton'] = gltf['skins'][0]['skeleton']
    document = {
        'asset': {'version': '2.0', 'generator': 'Earth Zoomies tools/build-flyer.py',
                  'copyright': 'CC0 1.0. Head, eyes and hands: MakeHuman community assets via char-kit'},
        'scene': 0, 'scenes': gltf['scenes'], 'nodes': nodes, 'meshes': meshes, 'skins': [skin],
        'materials': materials, 'textures': textures, 'images': images, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
        'accessors': accessors, 'bufferViews': views,
    }
    while len(blob) % 4:
        blob.append(0)
    document['buffers'] = [{'byteLength': len(blob)}]
    head = json.dumps(document, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    OUTPUT.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(blob))
                       + struct.pack('<I4s', len(head), b'JSON') + head
                       + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
    print(OUTPUT, OUTPUT.stat().st_size)


build_body()
scalp, scalp_normal = reuse_human()
build_hair(scalp, scalp_normal)
build_goggles(scalp, scalp_normal)
write()
