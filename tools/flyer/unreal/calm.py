"""How he carries himself on his feet and in the air: calm, cool, nothing to prove. Hands low, no step or
gesture more than it takes. Used by export.py; the axes are those of swim.py. The steps of his walk and his
easy run are recorded from real people (src/flyer/gait-data.js), the rest is written by hand."""
import pathlib
import re

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial.transform import Rotation

from drama import once
from swim import RATE, TAU, turn

SIGN = dict(l=1, r=-1)


# --- Poses: numbers that can be mixed ----------------------------------------------------------------------
# Turns in degrees: x tips forward, y turns to his left, z tips to his right. Legs and arms as in Figure.pose.

def posed(pelvis=(0, 0, 0), waist=(0, 0, 0), chest=(0, 0, 0), neck=(0, 0, 0), head=(0, 0, 0), hips=(0, 0, 0), l=None, r=None, al=None, ar=None):
    flat = [hips, pelvis, waist, chest, neck, head, l, r]
    for goal, elbow, palm, lift in (al, ar):
        flat += [goal, elbow, palm, [lift]]
    return np.concatenate([np.array(v, float) for v in flat])


def figure(v):
    """Back from numbers to what Figure.pose takes."""
    hips, pelvis, waist, chest, neck, head = v[:18].reshape(6, 3)
    made = lambda a: turn('yxz', [a[1], a[0], a[2]])
    arm = lambda a: (a[:3], a[3:6], a[6:9], a[9])
    return dict(hips=hips, pelvis=made(pelvis), waist=made(waist), chest=made(chest), neck=made(neck), head=made(head),
                legs=dict(l=tuple(v[18:23]), r=tuple(v[23:28])), arms=dict(l=arm(v[28:38]), r=arm(v[38:48])))


def through(*keys):
    path = PchipInterpolator([k[0] for k in keys], np.array([k[1] for k in keys]))
    return lambda p: path(p)


HIPS, PELVIS, WAIST, CHEST, NECK, HEAD = (slice(i, i + 3) for i in range(0, 18, 3))
LEG = dict(l=slice(18, 23), r=slice(23, 28))
HAND = dict(l=slice(28, 31), r=slice(38, 41))
LIFT = dict(l=37, r=47)

# He hangs in the air as if he leaned on it: one leg long, the other knee a little bent, hands low and open.
HOVER = posed(pelvis=(-3, 0, -2), waist=(1, 0, 1), chest=(-3, -3, 2), neck=(3, 2, 0), head=(3, 2, -1),
              l=(33, 1, 6, 60, 26), r=(-3, 0, 5, 12, 36),
              al=((.25, -.93, .13), (.2, 0, -1), (-.9, -.1, -.4), -2), ar=((.27, -.935, .04), (.2, 0, -1), (-.9, -.1, -.4), -3))
# Underway: chest first, arms trailing.
CRUISE = posed(pelvis=(-2, 0, -1), waist=(-2, 0, 0), chest=(-5, 0, 1), neck=(-9, 0, 0), head=(-10, 0, 0),
               l=(17, -1, 3, 38, 42), r=(-2, -2, 3, 9, 46),
               al=((.26, -.94, -.14), (.25, 0, -1), (-.8, 0, -.6), -3), ar=((.28, -.93, -.18), (.25, 0, -1), (-.8, 0, -.6), -3))
FAST = posed(pelvis=(-3, 0, 0), waist=(-3, 0, 0), chest=(-7, 0, 0), neck=(-20, 0, 0), head=(-24, 0, 0),
             l=(3, -4, 0, 11, 52), r=(-2, -4, 0, 5, 54),
             al=((.27, -.93, -.20), (.5, 0, -1), (-.75, .1, -.65), -3), ar=((.28, -.93, -.21), (.5, 0, -1), (-.75, .1, -.65), -3))
# Flat out: the same man, drawn tight.
BOOST = posed(pelvis=(-3, 0, 0), waist=(-3, 0, 0), chest=(-8, 0, 0), neck=(-20, 0, 0), head=(-26, 0, 0),
              l=(0, -4.5, 0, 4, 56), r=(-2, -4.5, 0, 3, 57),
              al=((.215, -.965, -.15), (.4, 0, -1), (-1, 0, -.25), -5), ar=((.215, -.965, -.15), (.4, 0, -1), (-1, 0, -.25), -5))
# Falling because he chose to: an easy arch, arms swept back. Ahead is down.
FALLING = posed(pelvis=(-6, 0, 0), waist=(-5, 0, 0), chest=(-9, 0, 0), neck=(-18, 0, 0), head=(-20, 0, 0),
                l=(-4, 11, 8, 26, 44), r=(-7, 10, 8, 20, 46),
                al=((.58, -.74, -.06), (.3, .2, -1), (-.2, -.2, 1), 2), ar=((.60, -.72, -.04), (.3, .2, -1), (-.2, -.2, 1), 2))


def float_(base, breaths, size, wander=1.):
    """A pose held in the air: he breathes, and drifts a little round it. Nothing repeats at the same moment."""
    def move(p):
        v = base.copy()
        air, slow, late = np.sin(TAU * breaths * p), np.sin(TAU * p), np.sin(TAU * p - 1.1)
        v[HIPS] += np.array([.012 * slow, .010 * air, .006 * late]) * size
        v[PELVIS] += np.array([1.0 * late, 1.5 * slow, 1.4 * slow]) * size
        v[CHEST] += np.array([-1.1 * air, -1.2 * late, -1.2 * late]) * size
        v[NECK] += np.array([.5 * air, 2.2 * wander * np.sin(TAU * p - 2.2), 0]) * size
        v[HEAD] += np.array([.5 * air, 2.6 * wander * np.sin(TAU * p - 2.0), .8 * late]) * size
        for s in 'lr':
            own = .9 if s == 'l' else 0
            v[LEG[s]] += np.array([2.6 * np.sin(TAU * p - own), .6 * late, 0, 4.0 * np.sin(TAU * p - own - .7), 3 * np.sin(TAU * p - own - 1.4)]) * size
            v[HAND[s]] += np.array([.016 * np.sin(TAU * breaths * p - .5), .006 * air, .022 * np.sin(TAU * p - own - .4)]) * size
            v[LIFT[s]] += 1.1 * air * size
        return figure(v)
    return move


# --- On his feet --------------------------------------------------------------------------------------------

def idle(p):
    """His weight on the right leg, the left one resting ahead of it, hands loose. Once a round he looks aside."""
    air, slow = np.sin(TAU * 3 * p), np.sin(TAU * p)
    aside = np.clip(np.sin(TAU * (p - .30)) * 1.6 - .5, 0, 1)
    aside = aside * aside * (3 - 2 * aside)
    shift = .008 * slow
    made = lambda x, y, z: turn('yxz', [y, x, z])
    arms = {}
    for s in 'lr':
        late = .5 if s == 'l' else 0
        arms[s] = ((.235 + .006 * air, -.935, (.07 if s == 'l' else .03) + .012 * np.sin(TAU * p - late)), (.15, 0, -1), (-1, 0, -.35), .9 * air - (1.5 if s == 'l' else 3))
    return dict(hips=(-.045 + shift, -.022 + .002 * air, .02), pelvis=made(-1, 5, -4 + .8 * slow), waist=made(0, -1, 2 - .4 * slow),
                chest=made(-2 - .9 * air, -5 - .8 * slow, 3.5 - .6 * slow), neck=made(3 + .4 * air, 2 + 7 * aside, -.5), head=made(1 + .4 * air, 0 + 11 * aside, -1.5 - aside),
                legs=dict(l=dict(ankle=(.155, .07, .17), knee=(.30, .05, 1), foot=turn('y', 20)), r=dict(ankle=(-.095, .07, -.02), knee=(-.14, 0, 1), foot=turn('y', -9))), arms=arms)


def read_gaits():
    text = (pathlib.Path(__file__).parents[3] / 'src/flyer/gait-data.js').read_text()
    gaits = {}
    for name, inside in re.findall(r'^  (\w+): \{\n(.*?)^  \},', text, re.S | re.M):
        gaits[name] = {k: np.array(eval(v)) for k, v in re.findall(r'(\w+): (\[\[.*?\]\])', inside)}
    return gaits


GAITS = read_gaits()
FACING = np.array([-1, 1, -1.])  # the recordings look down -Z


def bent(forward, elbow):
    """Where the hand is, in arm lengths, with the upper arm so far forward and the elbow so far bent: up and ahead."""
    a, b = np.radians([forward, forward + elbow])
    return -.5 * np.cos(a) - .5 * np.cos(b), .5 * np.sin(a) + .5 * np.sin(b)


def swung(p, s, swing, middle, elbow, give, out, lift=0., late=.03):
    """An arm that swings against its leg. The elbow gives a little more on the way forward."""
    beat = -np.cos(TAU * (p - late + (0 if s == 'l' else .5)))
    after = -np.cos(TAU * (p - late - .05 + (0 if s == 'l' else .5)))
    up, ahead = bent(middle + swing * beat, elbow + give * after)
    return (out - .05 * max(beat, 0) * swing / 30, up, ahead), (.08, 0, -1), (-1, .05, -.1), lift


def gait(name, stretch, drop, arms, upright=0., hip=1.):
    """A recorded step, longer by `stretch`, with arms of our own."""
    rows = GAITS[name]

    def at(part, p):
        wave = np.array([1.] + [f(TAU * k * p) for k in range(1, 6) for f in (np.cos, np.sin)])
        return rows[part] @ wave

    def move(p):
        turned = lambda part, size=1.: Rotation.from_rotvec(at(part, p) * FACING * size).as_matrix()
        pelvis, torso, chest = turned('pelvis', hip), turned('torso'), turned('chest')
        torso = torso @ turn('x', -upright)
        up = pelvis @ torso @ chest
        place = at('place', p) * FACING
        place[1] -= move.rest + drop
        legs = {}
        for s, late in (('l', 0), ('r', .5)):
            side = SIGN[s]
            flip, spin = np.array([side, 1, 1.]), np.array([1, side, side])
            foot = Rotation.from_rotvec(at('foot', p + late) * FACING * spin).as_matrix()
            # Recorded from the socket of his hip, which goes along with the pelvis.
            socket = np.array([0, place[1] + move.rest + drop, place[2]]) + Rotation.from_rotvec(at('pelvis', p) * FACING).as_matrix() @ [side * .098, -.004, .009]
            ankle = socket + at('ankle', p + late) * FACING * flip * [1, 1, stretch]
            ankle[1] += move.floor
            sole = move.sole * flip
            ball = ankle + foot @ sole
            pitch = np.degrees(np.arcsin(np.clip(-foot[1, 2], -1, 1)))
            toe = np.clip(pitch, 0, 42) * np.clip(1 - (ball[1] - .035) / .07, 0, 1)
            flat = foot @ turn('x', -toe)
            legs[s] = dict(ankle=ball - flat @ sole, knee=Rotation.from_rotvec(at('thigh', p + late) * FACING * spin).as_matrix() @ [side * .05, .1, 1], foot=flat, roll=toe)
        # His look stays level and ahead.
        level = Rotation.from_rotvec(Rotation.from_matrix(up).as_rotvec() * -.5).as_matrix()
        return dict(hips=place, pelvis=pelvis, waist=torso, chest=chest, neck=level, head=level @ turn('x', 1), legs=legs, arms={s: arms(p, s) for s in 'lr'})

    move.rest, move.floor, move.sole = .92, 0., np.array([0, -.04, .14])
    return move


walk = gait('walk', 1.26, .015, lambda p, s: swung(p, s, 14, 0, 16, 7, .235), upright=2)
jog = gait('jog', 1.06, .01, lambda p, s: swung(p, s, 21, -15, 84, 7, .22), upright=3)


# --- Off the ground, and coming to rest in the air ----------------------------------------------------------

def key(base, **other):
    v = base.copy()
    for name, value in other.items():
        part = dict(pelvis=PELVIS, waist=WAIST, chest=CHEST, neck=NECK, head=HEAD, l=LEG['l'], r=LEG['r'], al=HAND['l'], ar=HAND['r'])[name]
        v[part] = value
    return v


RISING = key(HOVER, pelvis=(-1, 0, 0), chest=(-5, 0, 0), neck=(-6, 0, 0), head=(-7, 0, 0), l=(5, 3, 5, 10, 46), r=(0, 3, 5, 5, 48), al=(.25, -.95, -.10), ar=(.26, -.95, -.12))
LIFTOFF = through(
    (0, key(HOVER, pelvis=(5, 0, 0), waist=(3, 0, 0), chest=(2, 0, 0), neck=(-3, 0, 0), head=(-5, 0, 0), l=(24, 4, 8, 42, -14), r=(20, 4, 8, 38, -14), al=(.30, -.93, -.05), ar=(.31, -.93, -.07))),
    (.13, RISING),
    (.34, key(RISING, l=(8, 3, 6, 16, 44))),
    (.70, CRUISE * .5 + HOVER * .5),
    (1, CRUISE * .5 + HOVER * .5))


@once
def launch(p):
    """He just leaves: a small give in the knees and he is up, arms at his sides."""
    return figure(LIFTOFF(p))


SITTING = key(HOVER, pelvis=(-13, 0, -1), waist=(4, 0, 0), chest=(3, 0, 1), neck=(5, 0, 0), head=(5, 0, 0), l=(40, 2, 6, 46, 12), r=(22, 1, 5, 30, 20),
              al=(.40, -.84, .22), ar=(.42, -.83, .18))
PULLED_UP = through((0, CRUISE), (.30, SITTING), (.48, SITTING), (1, HOVER))


@once
def brake(p):
    """He sits back into the air, and it holds him."""
    return figure(PULLED_UP(p))


HOP = through((0, key(HOVER, pelvis=(4, 0, 0), l=(16, 4, 7, 26, 10), r=(8, 4, 7, 20, 20))),
              (.3, key(HOVER, l=(27, 4, 7, 40, 26), r=(4, 4, 7, 20, 36), al=(.33, -.90, .10), ar=(.35, -.89, .02))),
              (1, key(HOVER, l=(20, 5, 8, 30, 14), r=(8, 5, 8, 22, 20), al=(.38, -.87, .10), ar=(.40, -.86, .04))))


@once
def jump(p):
    return figure(HOP(p))


MOVES = dict(Idle=(idle, 10.), Walk=(walk, .92), Jog=(jog, .72), Hover=(float_(HOVER, 2, 1.), 8.), FlySlowClumsy=(float_(HOVER * .45 + CRUISE * .55, 2, 1.5), 6.),
             FlySlowSteady=(float_(CRUISE, 2, .9), 7.), FlyFast=(float_(FAST, 2, .45, .5), 5.), Boost=(float_(BOOST, 2, .25, .3), 4.), OpeningFall=(float_(FALLING, 2, 1.1), 5.),
             Launch=(launch, 1.6), Brake=(brake, 1.5), Jump=(jump, .9))


def fitted(figure_):
    """The steps need to know where his hips and soles are."""
    spot = figure_.spot
    for move in (walk, jog):
        move.rest = spot['pelvis'][1]
        move.sole = (spot['ball_l'] - spot['foot_l'])
        move.floor = 0.
        low = []
        for p in np.linspace(0, 1, 60, endpoint=False):
            legs = move(p)['legs']
            low.append(min(legs[s]['ankle'][1] + (legs[s]['foot'] @ (move.sole * [SIGN[s], 1, 1]))[1] for s in 'lr'))
        move.floor = spot['ball_l'][1] - np.percentile(low, 25)


def calmed(name, order, frames, figure_):
    """A recorded run with quieter arms: elbows close, hands swinging past his hips and not up before his chest."""
    made = frames.copy()
    for k, frame in enumerate(frames):
        p = k / (len(frames) - 1)
        places = {n: frame[i, :3].copy() for i, n in enumerate(order)}
        turns = {n: Rotation.from_quat(frame[i, 3:]).as_matrix() @ figure_.axes[n].T for i, n in enumerate(order)}
        for s in 'lr':
            figure_.reach(s, places, turns, swung(p, s, 36, -18, 96, 9, .21, -3))
            for n in (f'clavicle_{s}', f'upperarm_{s}', f'lowerarm_{s}', f'hand_{s}'):
                made[k, order.index(n)] = np.r_[places[n], Rotation.from_matrix(turns[n] @ figure_.axes[n]).as_quat()]
    return name, order, made
