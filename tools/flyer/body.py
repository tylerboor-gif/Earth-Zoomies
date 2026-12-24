"""The flyer's body: shape, joints and the weights that tie skin to skeleton."""
import numpy as np

HIP = .982  # hip height the animation code was tuned for
RECIPE = {
    'macrodetails/caucasian-male-young': .72, 'macrodetails/asian-male-young': .14, 'macrodetails/african-male-young': .14,
    'macrodetails/universal-male-young-averagemuscle-averageweight': .42,
    'macrodetails/universal-male-young-maxmuscle-averageweight': .58,
    'macrodetails/proportions/male-young-maxmuscle-averageweight-idealproportions': .45,
    'torso/torso-scale-horiz-decr': .35, 'torso/torso-muscle-pectoral-incr': .2,
}
SIDES = (('l', 'L'), ('r', 'R'))
# Each joint of the game skeleton, and where MakeHuman keeps it.
JOINTS = {'pelvis': 'spine05', 'spine_01': 'spine04', 'spine_03': 'spine02', 'neck_01': 'neck01', 'head': 'head'}
PARENTS = {'root': None, 'pelvis': 'root', 'spine_01': 'pelvis', 'spine_03': 'spine_01', 'neck_01': 'spine_03', 'head': 'neck_01'}
for s, S in SIDES:
    JOINTS |= {f'clavicle_{s}': f'clavicle.{S}', f'upperarm_{s}': f'upperarm01.{S}', f'lowerarm_{s}': f'lowerarm01.{S}',
               f'hand_{s}': f'wrist.{S}', f'thigh_{s}': f'upperleg01.{S}', f'calf_{s}': f'lowerleg01.{S}',
               f'foot_{s}': f'foot.{S}', f'ball_{s}': f'toe1-1.{S}'}
    PARENTS |= {f'clavicle_{s}': 'spine_03', f'upperarm_{s}': f'clavicle_{s}', f'lowerarm_{s}': f'upperarm_{s}',
                f'hand_{s}': f'lowerarm_{s}', f'thigh_{s}': 'pelvis', f'calf_{s}': f'thigh_{s}',
                f'foot_{s}': f'calf_{s}', f'ball_{s}': f'foot_{s}'}
BONES = list(PARENTS)


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def owner(name):
    """The game bone that carries a MakeHuman bone."""
    base, _, side = name.partition('.')
    s = {'L': '_l', 'R': '_r', '': ''}[side]
    for start, bone in (('upperarm', 'upperarm'), ('lowerarm', 'lowerarm'), ('wrist', 'hand'), ('metacarpal', 'hand'),
                        ('finger', 'hand'), ('upperleg', 'thigh'), ('lowerleg', 'calf'), ('foot', 'foot'), ('toe', 'ball'),
                        ('clavicle', 'clavicle'), ('shoulder', 'clavicle')):
        if base.startswith(start):
            return bone + s
    if base in ('root', 'spine05', 'pelvis'):
        return 'pelvis'
    if base in ('spine04', 'spine03'):
        return 'spine_01'
    if base in ('spine02', 'spine01', 'breast'):
        return 'spine_03'
    if base in ('neck01', 'neck02'):
        return 'neck_01'
    return 'head'


class Body:
    def __init__(self, human, recipe=RECIPE):
        self.human = human
        v = human.shape(recipe)
        ground = v[human.regions != 255][:, 1].min()
        hip = (human.joint(v, 'upperleg01.L____head')[1] + .004) - ground
        self.scale = HIP / hip
        self.origin = np.array([0, ground, 0])
        self.v = (v - self.origin) * self.scale
        self.raw = v
        self.joints = {b: human.joint(self.v, f'{m}____head') for b, m in JOINTS.items()}
        self.joints['root'] = np.zeros(3)
        self.joints['pelvis'] = np.array([0, HIP, self.joints['thigh_l'][2] + .01])
        dense, names = human.weights()
        self.fine_weights, self.fine_names = dense, names
        self.weights = np.zeros((len(self.v), len(BONES)))
        for i, name in enumerate(names):
            self.weights[:, BONES.index(owner(name))] += dense[:, i]
        self.weights /= np.maximum(self.weights.sum(1, keepdims=True), 1e-9)

    def fit(self, name):
        v, polygons, polygon_uvs, uvs, meta = self.human.fit(name, self.raw)
        return (v - self.origin) * self.scale, polygons, polygon_uvs, uvs, meta
