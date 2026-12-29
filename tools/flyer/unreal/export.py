"""python3 tools/flyer/unreal/export.py <clips.json or -> <out folder>
Turns assets/flyer.glb into FBX files for Unreal: centimetres, one shared skeleton,
body, clothes and hair apart, and one file per animation. Needs `pip install bpy`.

The skeleton uses the names of Unreal's mannequin. Extra bones: eye_l and eye_r at the
front of each pupil with X pointing out of the eye, and hair_NN_M chains for physics."""
import io
import json
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from PIL import Image
from scipy.cluster.vq import kmeans2

here = Path(__file__).parent
repo = here.parents[2]
clips = {} if sys.argv[1] == '-' else json.loads(Path(sys.argv[1]).read_text())
out = Path(sys.argv[2])
for folder in ('Meshes', 'Animations', 'Textures'):
    (out / folder).mkdir(parents=True, exist_ok=True)
CHAINS, LINKS = 16, 4  # hair bones
WEAVE = .271  # metres of cloth in one tile of the denim scan

# --- Read the game's model ---------------------------------------------------

blob = (repo / 'assets/flyer.glb').read_bytes()
size = struct.unpack('<I', blob[12:16])[0]
gltf, binary = json.loads(blob[20:20 + size]), blob[28 + size:]
KIND = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}


def read(index):
    a = gltf['accessors'][index]
    view = gltf['bufferViews'][a['bufferView']]
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    kind = np.dtype(KIND[a['componentType']])
    start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    data = np.ndarray((a['count'], width), kind, binary, start, (view.get('byteStride', kind.itemsize * width), kind.itemsize))
    return data / np.iinfo(kind).max if a.get('normalized') else data.copy()


nodes = gltf['nodes']
joints = gltf['skins'][0]['joints']
names = [nodes[i]['name'] for i in joints]
parent_of = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
parents = {nodes[i]['name']: nodes[parent_of[i]]['name'] if parent_of.get(i) in joints else None for i in joints}
bind = {n: np.linalg.inv(m.reshape(4, 4).T) for n, m in zip(names, read(gltf['skins'][0]['inverseBindMatrices']))}
SCALE = .92 / bind['pelvis'][1, 3] * 100  # the game stands him with his hips at 92 cm


def place(p):
    """Model space (Y up, facing Z, metres) to Blender (Z up, facing -Y, centimetres)."""
    p = np.asarray(p, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1) * SCALE


TURN = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
rest = {n: place(m[:3, 3]) for n, m in bind.items()}

meshes = {}
for m in gltf['meshes']:
    p = m['primitives'][0]
    data = {k: read(i) for k, i in p['attributes'].items()}
    data['triangles'] = read(p['indices']).reshape(-1, 3).astype(int)
    shapes = (m.get('extras') or {}).get('targetNames') or (p.get('extras') or {}).get('targetNames') or []
    data['shapes'] = {n: read(t['POSITION']) for n, t in zip(shapes, p.get('targets', []))}
    data['weights'] = np.zeros((len(data['POSITION']), len(names)))
    np.put_along_axis(data['weights'], data['JOINTS_0'].astype(int), 0, 1)
    for k in range(4):
        np.add.at(data['weights'], (np.arange(len(data['weights'])), data['JOINTS_0'][:, k].astype(int)), data['WEIGHTS_0'][:, k])
    meshes[m['name'].split('.')[1]] = data

# --- Skeleton ---------------------------------------------------------------------

bones = {}  # name: (parent, head, direction of X)
forward = np.array([0, -1., 0])
AIM = dict(root=None, pelvis='spine_01', spine_01='spine_03', spine_03='neck_01', neck_01='head')
for s in 'lr':
    AIM |= {f'clavicle_{s}': f'upperarm_{s}', f'upperarm_{s}': f'lowerarm_{s}', f'lowerarm_{s}': f'hand_{s}',
            f'thigh_{s}': f'calf_{s}', f'calf_{s}': f'foot_{s}', f'foot_{s}': f'ball_{s}'}
for n in names:
    if AIM.get(n):
        way = rest[AIM[n]] - rest[n]
    elif n.startswith('hand'):
        way = rest[n] - rest[n.replace('hand', 'lowerarm')]
        way = way * .4
    elif n.startswith('ball'):
        way = forward * 6
    else:
        way = np.array([0, 0, 12.])
    bones[n] = [parents[n], rest[n], way]
# Unreal's own skeletons have a second spine bone; it makes retargeting find the chain.
bones['spine_02'] = ['spine_01', (rest['spine_01'] + rest['spine_03']) / 2, (rest['spine_03'] - rest['spine_01']) / 2]
bones['spine_01'][2] = bones['spine_02'][2]
bones['spine_03'][0] = 'spine_02'
eyes = meshes['eyes']['POSITION']
for s, sign in (('l', 1), ('r', -1)):
    own = eyes[eyes[:, 0] * sign > 0]
    bones[f'eye_{s}'] = ['head', place(own[own[:, 2].argmax()]), forward * 3]

extras = next(n['extras'] for n in nodes if n.get('extras', {}).get('hairGuides'))
guides = place(np.array(extras['hairGuides']).reshape(-1, extras['hairNodes'], 3))
seat = np.concatenate([guides[:, 5], guides[:, 9]], 1)
_, chain = kmeans2(seat, CHAINS, seed=3, minit='++')
FIRST = .22  # above this share of the length the hair stays with the head
stops = np.r_[np.linspace(FIRST, 1, LINKS + 1)]
lines = []
for c in range(CHAINS):
    middle = guides[chain == c].mean(0)
    s = np.linspace(0, 1, len(middle))
    line = np.stack([np.interp(stops, s, middle[:, k]) for k in range(3)], 1)
    lines.append(line)
    for k in range(LINKS):
        bones[f'hair_{c:02d}_{k}'] = ['head' if k == 0 else f'hair_{c:02d}_{k - 1}', line[k], line[k + 1] - line[k]]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = .01
scene.render.fps = 30
rig = bpy.data.objects.new('Armature', bpy.data.armatures.new('Armature'))  # Unreal drops an object of this name
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
order = []


def grow(name):
    order.append(name)
    parent, head, way = bones[name]
    bone = rig.data.edit_bones.new(name)
    bone.head = Vector(head)
    bone.tail = Vector(head + way)
    if parent:
        bone.parent = rig.data.edit_bones[parent]
    along = way / np.linalg.norm(way)
    bone.align_roll(Vector(forward if abs(along @ forward) < .9 else [0, 0, 1.]))
    for child, (p, *_rest) in list(bones.items()):
        if p == name:
            grow(child)


grow('root')
bpy.ops.object.mode_set(mode='OBJECT')

# --- Meshes ------------------------------------------------------------------------

jobs = {j['as']: j for j in json.loads((here / 'jobs.json').read_text())}
MATERIAL = dict(tee='Tee', jeans='Jeans', jacket='Jacket', collar='Collar', metal='Metal', skin='Skin', hands='Skin', eyes='Eyes',
                brows='Brows', lashes='Lashes', boots='Shoes', hair='Hair')


def hair_weights(data):
    """Each card follows the hair chains of its three guides, and the head near its root."""
    near, share, t = data['_GUIDE'][:, :3].astype(int), data['_MIX'][:, :3], data['_STRAND'][:, 0]
    pull = np.zeros((len(t), CHAINS))
    for k in range(3):
        np.add.at(pull, (np.arange(len(t)), chain[near[:, k]]), share[:, k])
    weak = np.argsort(-pull, 1)[:, 2:]
    np.put_along_axis(pull, weak, 0, 1)
    pull /= pull.sum(1, keepdims=True)
    result = {}
    # Along the chain, each link hands over to the next across its joint.
    s = (t - FIRST) / (1 - FIRST) * LINKS
    held = np.clip(.5 - s, 0, 1)
    result['head'] = held
    for k in range(LINKS):
        rise = np.clip(s - k + .5, 0, 1)
        fall = np.clip(s - k - .5, 0, 1) if k < LINKS - 1 else 0
        for c in range(CHAINS):
            result[f'hair_{c:02d}_{k}'] = pull[:, c] * (rise - fall)
    return result


def build(part):
    data = meshes[part]
    mesh = bpy.data.meshes.new(f'Flyer_{part}')
    v = place(data['POSITION'])
    faces = data['triangles']
    mesh.from_pydata(v.tolist(), [], faces.tolist())
    corners = faces.ravel()

    def layer(name, uv):
        mesh.uv_layers.new(name=name).data.foreach_set('uv', np.stack([uv[:, 0], 1 - uv[:, 1]], 1)[corners].ravel().astype(np.float32))

    if '_WEAVE' in data:
        box = np.array(jobs[part]['box'])
        flat = data['_WEAVE'][:, :2] if part == 'collar' else data['TEXCOORD_0']
        layer('UVMap', (flat - box[:2]) / (box[2:] - box[:2]))
        layer('Weave', data['_WEAVE'][:, :2] / WEAVE)
    elif 'TEXCOORD_0' in data:
        layer('UVMap', data['TEXCOORD_0'])
    if part == 'hair':
        colors = mesh.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
        strand = np.clip(data['_STRAND'], 0, 1)
        colors.data.foreach_set('color_srgb', strand[corners].ravel().astype(np.float32))
    material = bpy.data.materials.get(f'M_Flyer_{MATERIAL[part]}') or bpy.data.materials.new(f'M_Flyer_{MATERIAL[part]}')
    mesh.materials.append(material)
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
    n = data['NORMAL'][:, :3] @ TURN.T
    mesh.normals_split_custom_set_from_vertices((n / np.linalg.norm(n, axis=1, keepdims=True)).tolist())
    mesh.validate(clean_customdata=False)
    thing = bpy.data.objects.new(f'Flyer_{part}', mesh)
    scene.collection.objects.link(thing)
    thing.parent = rig
    thing.modifiers.new('Armature', 'ARMATURE').object = rig
    weights = hair_weights(data) if part == 'hair' else {n: data['weights'][:, i] for i, n in enumerate(names)}
    for n, w in weights.items():
        used = np.where(w > .002)[0]
        if len(used):
            group = thing.vertex_groups.new(name=n)
            for value in np.unique(np.round(w[used], 3)):
                group.add(used[np.round(w[used], 3) == value].tolist(), float(value), 'REPLACE')
    if data['shapes']:
        thing.shape_key_add(name='Basis')
        for n, move in data['shapes'].items():
            key = thing.shape_key_add(name=n)
            key.data.foreach_set('co', (v + place(move)).ravel().astype(np.float32))
            key.value = 0
    return thing


def export(path, things, animated=False):
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    for thing in things:
        thing.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.fbx(
        filepath=str(path), use_selection=True, object_types={'ARMATURE', 'MESH'}, global_scale=1, apply_unit_scale=True,
        apply_scale_options='FBX_SCALE_NONE', axis_forward='-Z', axis_up='Y', primary_bone_axis='X', secondary_bone_axis='-Z',
        add_leaf_bones=False, mesh_smooth_type='OFF', use_tspace=False, use_mesh_modifiers=False, colors_type='SRGB',
        bake_anim=animated, bake_anim_use_all_bones=True, bake_anim_use_nla_strips=False, bake_anim_use_all_actions=False,
        bake_anim_force_startend_keying=True, bake_anim_simplify_factor=0, path_mode='STRIP')
    print(path.name, f'{path.stat().st_size / 1e6:.1f} MB')


for name, parts in dict(Body=('skin', 'hands', 'eyes', 'brows', 'lashes'), Clothes=('jacket', 'collar', 'metal', 'tee', 'jeans', 'boots'), Hair=('hair',)).items():
    export(out / 'Meshes' / f'SK_Flyer_{name}.fbx', [build(p) for p in parts])

# --- The hair's own picture, and the denim weave ------------------------------------------

for m in gltf['materials']:
    if m['name'] == 'Flyer.hair':
        t = gltf['textures'][m['pbrMetallicRoughness']['baseColorTexture']['index']]
        view = gltf['bufferViews'][gltf['images'][t['extensions']['EXT_texture_webp']['source']]['bufferView']]
        start = view.get('byteOffset', 0)
        Image.open(io.BytesIO(binary[start:start + view['byteLength']])).save(out / 'Textures' / 'T_Flyer_Hair_Mask.png')
scan = np.asarray(Image.open(repo / 'assets/denim.jpg').convert('RGB'))
Image.fromarray(scan[..., 0]).save(out / 'Textures' / 'T_Flyer_Weave_Mask.png')
tilt = scan[..., 1:] / 127.5 - 1
up = np.sqrt(np.clip(1 - (tilt ** 2).sum(2), .05, 1))
Image.fromarray(((np.dstack([tilt, up]) * .5 + .5) * 255).round().astype(np.uint8)).save(out / 'Textures' / 'T_Flyer_Weave_N.png')

# Where the irises are, for eyes that glow.
eye_picture = np.zeros((512, 512))
across, down_ = np.meshgrid(*(np.arange(512) / 512 + 1 / 1024,) * 2)
for u, v in ((.704, .298), (.293, .700)):
    eye_picture = np.maximum(eye_picture, np.clip((.118 - np.hypot(across - u, down_ - v)) / .012, 0, 1))
Image.fromarray((eye_picture * 255).astype(np.uint8)).save(out / 'Textures' / 'T_Flyer_Eyes_Glow.png')

# --- Animations ----------------------------------------------------------------------------

rest_turn = {n: Quaternion(Matrix((TURN @ m[:3, :3] / np.linalg.norm(m[:3, 0]) @ TURN.T).tolist()).to_quaternion()) for n, m in bind.items()}
base = {n: rig.data.bones[n].matrix_local.copy() for n in order}


def closed(frames, shortest, longest):
    """Cut where the pose comes back round, then ease the last few frames into the first."""
    spot = frames[:, :, 3:]
    miss = [np.abs(1 - np.abs((spot[k] * spot[0]).sum(1))).sum() for k in range(shortest, longest + 1)]
    end = shortest + int(np.argmin(miss))
    ease = min(12, end // 3)
    result = frames[:end + 1].copy()
    after = frames[end:end + ease + 1]
    drift_p, drift_q = frames[0, :, :3] - frames[end, :, :3], (frames[0, :, 3:], frames[end, :, 3:])
    for i in range(ease + 1):
        t = i / ease
        t = t * t * (3 - 2 * t)
        k = end - ease + i
        result[k, :, :3] += drift_p * t
        for b in range(frames.shape[1]):
            # xyzw to wxyz
            a, z = (Quaternion((q[b][3], *q[b][:3])) for q in drift_q)
            turn = Quaternion().slerp(a @ z.inverted(), t)
            q = turn @ Quaternion((result[k, b, 6], *result[k, b, 3:6]))
            result[k, b, 3:] = (*q[1:], q[0])
    return result, miss[end - shortest]


for name, clip in clips.items():
    frames = np.array(clip['frames']).reshape(len(clip['frames']), -1, 7)
    # Back to the model's own facing (Z), with his feet at zero.
    frames[..., 0] *= -1
    frames[..., 2] *= -1
    frames[..., 1] += 1.20 if clip['whole'] else .92
    x, y, z, w = np.moveaxis(frames[..., 3:].copy(), -1, 0)
    frames[..., 3:] = np.stack([z, w, -x, -y], -1)  # half a turn about Y, applied first
    if clip.get('gait'):
        # Every gait starts with the left foot farthest forward, so that they can be blended.
        ahead = frames[:, clip['bones'].index('foot_l'), 2] - frames[:, clip['bones'].index('foot_r'), 2]
        frames = frames[int(ahead[:34].argmax()):]
    if clip.get('loop'):
        frames, miss = closed(frames, *(int(t * 30) for t in clip['loop']))
        print(name, len(frames) - 1, 'frames, seam', round(float(miss), 4))
    action = bpy.data.actions.new(f'A_Flyer_{name}')
    rig.animation_data_create().action = action
    scene.frame_start, scene.frame_end = 0, len(frames) - 1
    last = {}
    for f, frame in enumerate(frames):
        pose = {}
        for i, n in enumerate(clip['bones']):
            q = Quaternion((frame[i, 6], *frame[i, 3:6]))
            q = Matrix((TURN @ np.array(q.to_matrix()) @ TURN.T).tolist()).to_quaternion()
            spot = np.array([frame[i, 0], -frame[i, 2], frame[i, 1]]) * 100
            turn = (q @ rest_turn[n].inverted()).to_matrix().to_4x4()
            m = turn @ base[n].to_3x3().to_4x4()
            m.translation = Vector(spot)
            pose[n] = m, turn.to_quaternion()
        low, high = pose['spine_01'], pose['spine_03']
        m = low[1].slerp(high[1], .5).to_matrix().to_4x4() @ base['spine_02'].to_3x3().to_4x4()
        m.translation = low[0].translation + low[1] @ (base['spine_02'].translation - base['spine_01'].translation)
        pose['spine_02'] = m, None
        # The root stays on the ground; the hips carry him.
        pose['root'] = base['root'].copy(), None
        for n in order:
            if n not in pose:
                continue
            bone = rig.pose.bones[n]
            if bone.parent:
                p = bone.parent.name
                local = (pose[p][0] @ base[p].inverted() @ base[n]).inverted() @ pose[n][0]
            else:
                local = base[n].inverted() @ pose[n][0]
            q = local.to_quaternion()
            if n in last and q.dot(last[n]) < 0:
                q.negate()
            last[n] = q
            bone.rotation_mode = 'QUATERNION'
            bone.rotation_quaternion = q
            bone.keyframe_insert('rotation_quaternion', frame=f)
            if n == 'pelvis':
                bone.location = local.translation
                bone.keyframe_insert('location', frame=f)
    export(out / 'Animations' / f'A_Flyer_{name}.fbx', [], animated=True)
