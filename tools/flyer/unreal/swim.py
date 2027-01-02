"""His moves in the water, written by hand: the browser game has none to record. Used by export.py.

He is always upright here, as in his flying moves: the game tips him over. So when he swims, up is where he is
headed and ahead (Z) is down into the water. X is to his left, metres, soles at zero."""
import numpy as np
from scipy.interpolate import CubicSpline
from scipy.spatial.transform import Rotation

RATE = 30
TAU = 2 * np.pi


def turn(axis, degrees):
    return Rotation.from_euler(axis, degrees, degrees=True).as_matrix()


def unit(v):
    return v / np.linalg.norm(v)


def frame(way, side):
    """Axes along `way`, and as near to `side` as that allows."""
    way = unit(way)
    side = unit(side - way * (side @ way))
    return np.stack([way, side, np.cross(way, side)], 1)


def bump(p, middle, width):
    """1 at `middle` of a cycle, 0 from `width` away."""
    far = abs((p - middle + .5) % 1 - .5) / width
    return .5 + .5 * np.cos(np.pi * min(far, 1))


def round_trip(keys):
    """A smooth way through (part of the cycle, values) that ends where it began."""
    at = [k[0] for k in keys] + [keys[0][0] + 1]
    path = CubicSpline(at, [k[1] for k in keys] + [keys[0][1]], bc_type='periodic')
    return lambda p: path((p - at[0]) % 1 + at[0])


class Figure:
    def __init__(self, bind, scale):
        self.spot = {n: m[:3, 3] * scale for n, m in bind.items()}
        self.axes = {n: m[:3, :3] / np.linalg.norm(m[:3, 0]) for n, m in bind.items()}

    def pose(self, hips=(0, 0, 0), pelvis=np.eye(3), waist=np.eye(3), chest=np.eye(3), neck=np.eye(3), head=np.eye(3), legs=None, arms=None):
        """legs: for each side thigh flexed, leg out, leg turned out, knee bent, toes pointed, in degrees.
        arms: for each side the hand seen from the shoulder in arm lengths (out, up, ahead), where the elbow
        points, where the palm faces, how far the shoulder is raised in degrees; all in the chest's axes.
        Either can be a dict instead, seen from the ground he stands on and not from his body. A leg then has the
        ankle's place, the way the knee points and the foot's turn; an arm the wrist's place, elbow, palm and lift."""
        spot, bind = self.spot, self.spot
        turns, places = {'root': np.eye(3)}, {'root': bind['root']}

        def hang(name, parent, own):
            turns[name] = turns[parent] @ own
            places[name] = places[parent] + turns[parent] @ (bind[name] - bind[parent])

        hang('pelvis', 'root', pelvis)
        places['pelvis'] = places['pelvis'] + np.array(hips, float)
        hang('spine_01', 'pelvis', waist)
        hang('spine_03', 'spine_01', chest)
        hang('neck_01', 'spine_03', neck)
        hang('head', 'neck_01', head)
        for s, sign in (('l', 1), ('r', -1)):
            if isinstance(legs[s], dict):
                self.stand(s, places, turns, **legs[s])
            else:
                flex, out, twist, knee, toes = legs[s]
                hang(f'thigh_{s}', 'pelvis', turn('z', sign * out) @ turn('x', -flex) @ turn('y', sign * twist))
                hang(f'calf_{s}', f'thigh_{s}', turn('x', knee))
                hang(f'foot_{s}', f'calf_{s}', turn('x', toes))
                hang(f'ball_{s}', f'foot_{s}', turn('x', toes * .15))

            self.reach(s, places, turns, arms[s])
        return {n: np.r_[places[n], Rotation.from_matrix(turns[n] @ self.axes[n]).as_quat()] for n in turns}

    def reach(self, s, places, turns, arm):
        """An arm whose hand is where it is told to be."""
        bind, sign = self.spot, 1 if s == 'l' else -1
        planted = isinstance(arm, dict)
        goal, elbow, palm, lift = [arm[k] for k in ('wrist', 'elbow', 'palm', 'lift')] if planted else arm
        mirror = np.array([1, 1, 1] if planted else [sign, 1, 1])
        body = np.eye(3) if planted else turns['spine_03']
        turns[f'clavicle_{s}'] = turns['spine_03'] @ turn('z', sign * lift)
        places[f'clavicle_{s}'] = places['spine_03'] + turns['spine_03'] @ (bind[f'clavicle_{s}'] - bind['spine_03'])
        shoulder = places[f'clavicle_{s}'] + turns[f'clavicle_{s}'] @ (bind[f'upperarm_{s}'] - bind[f'clavicle_{s}'])
        upper, lower = bind[f'lowerarm_{s}'] - bind[f'upperarm_{s}'], bind[f'hand_{s}'] - bind[f'lowerarm_{s}']
        a, b = np.linalg.norm(upper), np.linalg.norm(lower)
        line = np.array(goal, float) - shoulder if planted else body @ (np.array(goal, float) * mirror) * (a + b)
        far = np.clip(np.linalg.norm(line), .35 * (a + b), .995 * (a + b))
        line = unit(line)
        pole = body @ (np.array(elbow, float) * mirror)
        pole = unit(pole - line * (pole @ line))
        along = (a * a - b * b + far * far) / (2 * far)
        joint = shoulder + line * along + pole * np.sqrt(max(a * a - along * along, 0))
        hand = shoulder + line * far
        # At rest the elbow points back, and the palm faces his side.
        back = np.array([0, 0, -1.])
        bend = np.cross(joint - shoulder, hand - joint)
        hinge = unit(bend) if np.linalg.norm(bend) > 1e-9 else unit(np.cross(line, pole))
        outer = lambda way: np.cross(way, hinge)
        sided = outer(unit(joint - shoulder))
        sided = sided if sided @ pole > 0 else -sided
        turns[f'upperarm_{s}'] = frame(joint - shoulder, sided) @ frame(upper, back).T
        places[f'upperarm_{s}'] = shoulder
        fore = outer(unit(hand - joint))
        fore = fore if fore @ pole > 0 else -fore
        plain = frame(hand - joint, fore) @ frame(lower, back).T
        inward = np.array([-sign, 0, 0.])
        wanted = frame(hand - joint, body @ (np.array(palm, float) * mirror)) @ frame(lower, inward).T
        # Half of the wrist's turn is in the forearm.
        wrist = Rotation.from_matrix(plain.T @ wanted).as_rotvec()
        turns[f'lowerarm_{s}'] = plain @ Rotation.from_rotvec(wrist * .5).as_matrix()
        places[f'lowerarm_{s}'] = joint
        turns[f'hand_{s}'] = wanted
        places[f'hand_{s}'] = hand

    def stand(self, s, places, turns, ankle, knee, foot=np.eye(3), roll=0):
        """A leg whose foot is where it is told to be. `roll` lifts the heel over the toes, in degrees."""
        bind = self.spot
        hip = places['pelvis'] + turns['pelvis'] @ (bind[f'thigh_{s}'] - bind['pelvis'])
        upper, lower = bind[f'calf_{s}'] - bind[f'thigh_{s}'], bind[f'foot_{s}'] - bind[f'calf_{s}']
        a, b = np.linalg.norm(upper), np.linalg.norm(lower)
        turns[f'ball_{s}'] = foot
        turns[f'foot_{s}'] = foot @ turn('x', roll)
        # The ankle swings about the ball of the foot, which stays where it was.
        sole = bind[f'ball_{s}'] - bind[f'foot_{s}']
        places[f'ball_{s}'] = np.array(ankle, float) + foot @ sole
        places[f'foot_{s}'] = places[f'ball_{s}'] - turns[f'foot_{s}'] @ sole
        line = places[f'foot_{s}'] - hip
        self.short = max(getattr(self, 'short', 0), np.linalg.norm(line) - .999 * (a + b))
        far = np.clip(np.linalg.norm(line), .3 * (a + b), .999 * (a + b))
        line = unit(line)
        pole = np.array(knee, float)
        pole = unit(pole - line * (pole @ line))
        along = (a * a - b * b + far * far) / (2 * far)
        joint = hip + line * along + pole * np.sqrt(max(a * a - along * along, 0))
        front = np.array([0, 0, 1.])
        hinge = np.cross(line, pole)
        for name, at, way, own in ((f'thigh_{s}', hip, joint - hip, upper), (f'calf_{s}', joint, hip + line * far - joint, lower)):
            ahead = np.cross(hinge, unit(way))
            turns[name] = frame(way, ahead if ahead @ pole > 0 else -ahead) @ frame(own, front).T
            places[name] = at


def tread(p):
    """Upright: the arms scull just under the surface, the legs pedal slowly."""
    legs, arms = {}, {}
    for s, half in (('l', 0), ('r', .5)):
        way = TAU * (2 * p + half)
        legs[s] = 34 + 20 * np.sin(way), 13 + 5 * np.cos(way), 14, 52 + 28 * np.sin(way - 1.1), 26 + 14 * np.sin(way - 2)
        sweep = np.sin(TAU * 2 * p + half * .5)
        going = np.cos(TAU * 2 * p + half * .5)
        arms[s] = (.52 + .20 * sweep, -.40 + .04 * going, .55 - .16 * sweep), (.5, -.8, -.6), (-.5 * going, -1, .2), 5
    sway = np.sin(TAU * p)
    return dict(hips=(.01 * sway, .015 * np.sin(TAU * 4 * p), 0), pelvis=turn('xyz', [3, 3 * sway, 0]), waist=turn('x', 3), chest=turn('xyz', [2, -4 * sway, 0]),
                neck=turn('x', -4), head=turn('xyz', [-3, 3 * sway, 0]), legs=legs, arms=arms)


REACH = round_trip([(0, (.02, .95, .10)), (.18, (.05, .98, .14)), (.33, (.20, .62, .52)), (.47, (.10, -.08, .68)), (.61, (.14, -.80, .28)),
                    (.70, (.28, -.84, -.12)), (.84, (.62, -.02, -.34)), (.94, (.30, .68, -.06))])
ELBOW = round_trip([(0, (.8, .1, -.7)), (.18, (.9, .1, -.5)), (.33, (.9, .6, -.3)), (.47, (.9, .3, -.3)), (.61, (.8, .1, -.7)), (.72, (.5, .2, -1)), (.86, (.5, .2, -1)), (.94, (.7, .2, -.9))])
PALM = round_trip([(0, (.3, .1, 1)), (.18, (.1, 0, 1)), (.33, (-.1, -.7, .7)), (.47, (-.2, -1, .1)), (.61, (-.4, -.9, -.2)), (.72, (-1, 0, -.3)), (.86, (-.3, -.7, .6)), (.94, (.2, -.2, 1))])


def flutter(way, size, toes=42):
    beat = np.sin(way)
    return 3 + size * beat, 3, -6, size * (.75 - .75 * np.sin(way + .9)) + 5, toes + .3 * size * np.sin(way + 1.7)


def crawl(p):
    """One stroke of each arm to six kicks. He rolls onto the arm that reaches, and breathes on his left."""
    roll = np.cos(TAU * (p - .84))  # his left shoulder up while his left arm comes forward
    legs, arms = {}, {}
    for s, half in (('l', 0), ('r', .5)):
        q = (p + half) % 1
        legs[s] = flutter(TAU * (3 * p + half), 11)
        arms[s] = REACH(q), ELBOW(q), PALM(q), 6 + 16 * bump(q, .08, .4)
    breath = bump(p, .78, .22)
    return dict(pelvis=turn('y', 16 * roll), waist=turn('y', 8 * roll), chest=turn('yx', [12 * roll, -5]),
                neck=turn('yx', [-14 * roll + 22 * breath, -16 + 8 * breath]), head=turn('yx', [-12 * roll + 26 * breath, -14 + 8 * breath]), legs=legs, arms=arms)


def sprint(p):
    """Arms along his body, legs kicking hard: he pushes himself along like a boat."""
    way = TAU * p
    legs = {s: flutter(way * 3 + half, 16, 48) for s, half in (('l', 0), ('r', np.pi))}
    roll = np.sin(way)
    arms = {s: ((.20, -.96, -.06 + sign * .03 * roll), (.5, 0, -1), (-1, 0, .1), -2) for s, sign in (('l', 1), ('r', -1))}
    return dict(pelvis=turn('yx', [6 * roll + 5 * np.sin(3 * way), 3]), waist=turn('y', -3 * np.sin(3 * way)), chest=turn('yx', [-3 * roll, -9]),
                neck=turn('x', -20), head=turn('yx', [-2 * roll, -20]), legs=legs, arms=arms)


BREAST = round_trip([(0, (-.12, .97, .10)), (.14, (-.08, .97, .12)), (.28, (.52, .74, .24)), (.40, (.62, .12, .42)), (.50, (.02, -.02, .52)), (.60, (-.16, .38, .40)), (.74, (-.12, .93, .14))])
BREAST_PALM = round_trip([(0, (0, 0, 1)), (.14, (.5, 0, .9)), (.28, (.7, -.6, .4)), (.40, (.1, -1, .2)), (.50, (-.9, -.2, .3)), (.60, (-.5, .1, .8)), (.74, (0, 0, 1))])
FROG = round_trip([(0, (2, 2, 0, 4, 50)), (.30, (2, 2, 0, 5, 50)), (.46, (28, 20, 18, 82, 18)), (.57, (48, 32, 30, 122, -18)), (.66, (30, 38, 26, 68, -14)), (.77, (6, 14, 8, 8, 30)), (.86, (0, 2, 0, 3, 50))])


def breast(p):
    """Pull, draw the legs up, kick, and glide."""
    rise = bump(p, .48, .30)
    legs = {s: tuple(FROG(p)) for s in 'lr'}
    arms = {s: (BREAST(p), (1, .15, -.35), BREAST_PALM(p), 18 - 14 * rise) for s in 'lr'}
    return dict(pelvis=turn('x', 6 * rise), waist=turn('x', -8 * rise), chest=turn('x', -3 - 13 * rise), neck=turn('x', -8 - 10 * rise), head=turn('x', -8 - 8 * rise), legs=legs, arms=arms)


def dolphin(p):
    """Arms locked ahead, one wave from the chest to the feet."""
    wave = lambda late: np.sin(TAU * (p - late))
    legs = {s: (4 + 20 * wave(.30), 1, -4, 22 - 20 * wave(.12), 48 - 10 * wave(.45)) for s in 'lr'}
    arms = {s: ((-.17, .97, .02), (1, 0, -.4), (0, 0, 1), 24) for s in 'lr'}
    return dict(hips=(0, 0, -.045 * wave(.20)), pelvis=turn('x', 9 * wave(.18)), waist=turn('x', -8 * wave(.10)), chest=turn('x', -8 * wave(.0)),
                neck=turn('x', -4 + 5 * wave(.0)), head=turn('x', -5 + 4 * wave(.0)), legs=legs, arms=arms)


MOVES = dict(TreadWater=(tread, 3.0), SwimCrawl=(crawl, 1.5), SwimSprint=(sprint, 1.0), SwimBreast=(breast, 2.0), SwimDolphin=(dolphin, 1.0))


def moves(bind, scale, MOVES=MOVES):
    """Name: the bones, and for each frame their places and turns (x, y, z, w). The last frame is the first again."""
    figure = Figure(bind, scale)
    for name, (move, lasts) in MOVES.items():
        count = round(lasts * RATE)
        frames = [figure.pose(**move(k / count if getattr(move, 'once', False) else k % count / count)) for k in range(count + 1)]
        order = list(frames[0])
        yield name, order, np.array([[f[n] for n in order] for f in frames])
