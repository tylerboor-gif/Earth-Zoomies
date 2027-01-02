"""Moves written by hand for the big moments: the panicked first fall seen through his own eyes, the dive with
his fists ahead, and the superhero landing. Used by export.py; the axes are those of swim.py."""
import numpy as np
from scipy.interpolate import PchipInterpolator

from swim import TAU, bump, turn


def once(move):
    move.once = True
    return move


# --- The landing ------------------------------------------------------------------------------------------
# Part of the move, then: hips (x, y, z); lean of hips, waist, chest, neck, head; twist and tilt of the chest;
# left ankle; right ankle; how far the right heel is over its toes; right wrist; left wrist from the shoulder.
LANDING = np.array([
    # p     hips              pel  wai che  nec  hea   twi  til   left ankle        right ankle        heel right wrist          left arm
    [0,     0, .885, .00,      4,   3,  2,   6,   8,     0,   0,  .15, .07, .06,  -.15, .07, -.06,   14, -.46, 1.02, .14,   .55, -.72, .05],
    [.035,  .01, .62, -.04,   24,  12, 10,   8,  10,   14,  6,  .17, .07, .20,  -.17, .07, -.30,   40, -.33, .50, .28,    .74, -.45, -.22],
    [.065,  .02, .445, -.05,  38,  18, 14,  10,  16,   26, 12,  .18, .07, .25,  -.17, .07, -.43,   58, -.25, .115, .27,   .76, -.12, -.52],
    [.09,   .02, .425, -.05,  41,  20, 16,  14,  20,   28, 13,  .18, .07, .25,  -.17, .07, -.43,   60, -.25, .115, .27,   .74, .02, -.60],
    [.16,   .02, .450, -.05,  37,  18, 14,  12,  18,   26, 12,  .18, .07, .25,  -.17, .07, -.43,   57, -.25, .115, .27,   .74, -.08, -.60],
    [.40,   .02, .443, -.05,  38,  18, 14,  13,  19,   26, 12,  .18, .07, .25,  -.17, .07, -.43,   58, -.25, .115, .27,   .74, -.12, -.60],
    [.58,   .02, .455, -.05,  36,  17, 11, -18, -26,   24, 12,  .18, .07, .25,  -.17, .07, -.43,   57, -.25, .115, .27,   .72, -.20, -.58],
    [.66,   .02, .470, -.04,  35,  16, 10, -18, -26,   22, 11,  .18, .07, .25,  -.17, .07, -.43,   56, -.25, .125, .27,   .68, -.28, -.54],
    [.75,   .02, .620, .04,   27,  12,  7, -13, -18,   12,  6,  .18, .07, .25,  -.17, .08, -.40,   52, -.31, .48, .25,    .50, -.62, -.32],
    [.85,   .005, .800, .10,  10,   5,  3,  -6,  -8,    4,  2,  .18, .07, .25,  -.12, .13, -.10,   24, -.36, .74, .18,    .36, -.84, -.08],
    [.94,  -.015, .888, .10,   1,   1,  0,   1,   0,    -3,   2,  .18, .07, .25,  -.07, .07, .05,     2, -.37, .85, .13,    .26, -.93, .05],
    [1,    -.02, .898, .10,   -1,   0, -2,   3,   1,    -5,   3,  .18, .07, .25,  -.07, .07, .05,     0, -.37, .86, .12,    .235, -.935, .07]])
LANDED = PchipInterpolator(LANDING[:, 0], LANDING[:, 1:])


@once
def landing(p):
    """Down on one knee with a fist in the ground; he holds it, looks up slowly, and rises."""
    v = LANDED(p)
    hips, (pelvis, waist, chest, neck, head, twist, tilt) = v[:3], v[3:10]
    left, right, heel, fist, other = v[10:13], v[13:16], v[16], v[17:20], v[20:23]
    # The ground still trembles in him, and then he breathes.
    shake = np.exp(-p * 16) * np.sin(p * 190) * (p > .065)
    breath = np.sin(TAU * p * 2.2) * np.clip((p - .15) / .1, 0, 1) * np.clip((.7 - p) / .1, 0, 1)
    down = np.clip((.80 - p) / .16, 0, 1) * np.clip(p / .03, 0, 1)  # his fist points into the ground
    rest = np.array([0, .92, .004])
    return dict(hips=hips - rest + [0, .006 * shake, 0], pelvis=turn('x', pelvis), waist=turn('x', waist + breath),
                chest=turn('yxz', [twist, chest + 1.5 * breath + 1.5 * shake, tilt]), neck=turn('yx', [-twist * .45, neck]), head=turn('yx', [-twist * .45, head + 2 * shake]),
                legs=dict(l=dict(ankle=left, knee=(.28, .1, 1), foot=turn('y', 10)),
                          r=dict(ankle=right, knee=(-.22 - .1 * down, -.55 * down, 1), foot=turn('y', -10), roll=heel)),
                arms=dict(r=dict(wrist=fist, elbow=(-1, .15, -.5), palm=(.75, 0, -.55 * down - .1), lift=4),
                          l=(other, (.25, -.3, -1), (-.55, -.7, .3), 8 * down)))


# --- The first fall, for a camera at his eyes, 1.62 m up and 10 cm ahead -----------------------------------

FALL = 8.0


def part(t, start, end, soft=.45):
    """1 between two times of the round, 0 outside, with soft edges."""
    middle, half = (start + end) / 2, (end - start) / 2
    far = abs((t - middle + FALL / 2) % FALL - FALL / 2)
    x = np.clip((half + soft / 2 - far) / soft, 0, 1)
    return x * x * (3 - 2 * x)


def wild(t, seed):
    """Uneven, and the same again after a round."""
    rng = np.random.default_rng(seed)
    return sum(a * np.sin(TAU * k * t / FALL + rng.uniform(0, TAU)) for k, a in ((7, .4), (11, .35), (17, .25)))


def panic(p):
    """Arms windmill, snatch at the air, fly up before his face; legs run on nothing."""
    t = p * FALL
    mill = part(t, 7.55, 2.1 + FALL) + part(t, 4.5, 6.3)
    snatch, shield, flap = part(t, 2.1, 3.5), part(t, 3.5, 4.5), part(t, 6.3, 7.55)
    total = mill + snatch + shield + flap
    arms, legs = {}, {}
    for s, half in (('l', 0), ('r', .5)):
        n = 1 if s == 'l' else 2
        # Round and round from the shoulder, up past his ears and down through the picture.
        way = -TAU * (12 * p + half) - .5 * wild(t, n)
        round_ = np.array([.02 + .20 * np.cos(way + .6), .42 + .52 * np.sin(way), .74 + .20 * np.cos(way)])
        # Grabs at something that isn't there, one hand after the other.
        pull = np.sin(TAU * (10 * p + half))
        grab = np.array([-.10 + .16 * pull, .26 + .24 * pull, .76 + .20 * pull])
        guard = np.array([-.10 - .05 * n, .30 + .12 * n + .08 * wild(t, n + 5), .74 - .06 * n])
        beat = np.sin(TAU * 20 * p + half)
        wing = np.array([.14, .36 + .40 * beat, .84 - .08 * beat])
        goal = (mill * round_ + snatch * grab + shield * guard + flap * wing) / total
        goal += .05 * np.array([wild(t, n + 10), wild(t, n + 12), wild(t, n + 14)])
        # Not so near the camera that it would cut his sleeve open.
        away = goal - np.array([-.357, .50, .157])
        near = np.linalg.norm(away)
        goal += away / near * max(0, .62 - near) * .9
        palm = (mill * np.array([-.3, -.8, .5]) + snatch * np.array([-.2, -.9, .5]) + shield * np.array([-.1, .1, 1]) + flap * np.array([0, -1, .15])) / total
        elbow = (mill * np.array([.8, -.6, -.4]) + snatch * np.array([.8, -.9, -.2]) + shield * np.array([1, -.6, 0]) + flap * np.array([.4, -.8, -.6])) / total
        arms[s] = goal, elbow, palm, 6 + 8 * np.clip(goal[1], 0, 1)
        run = TAU * (14 * p + half)
        legs[s] = 34 + 34 * np.sin(run) + 8 * wild(t, n + 20), 10 + 5 * wild(t, n + 22), 6, 58 + 34 * np.sin(run - 1.2), 18 + 14 * np.sin(run - 2)
    # The camera stays where it is, so his chest may only turn a little under it.
    return dict(pelvis=turn('yxz', [5 * wild(t, 30), -6 + 3 * wild(t, 31), 3 * wild(t, 32)]), waist=turn('x', 2), chest=turn('yxz', [6 * wild(t, 33), -3 + 3 * wild(t, 34), 2 * wild(t, 35)]),
                neck=turn('x', 4), head=turn('x', 2), legs=legs, arms=arms)


def dive(p):
    """Straight as an arrow, both fists ahead. Up is where he is headed."""
    a, b = np.sin(TAU * p), np.sin(TAU * 3 * p)
    legs = {s: (-3 + sign * (1.5 * a + b), 1.5, -4, 5 + sign * 2 * b, 50) for s, sign in (('l', 1), ('r', -1))}
    arms = {s: ((-.13 + .008 * b, .985, .10 + sign * .01 * a), (1, .1, -.25), (-.25, 0, 1), 26) for s, sign in (('l', 1), ('r', -1))}
    return dict(pelvis=turn('x', -2), waist=turn('x', -3 + .6 * a), chest=turn('xy', [-6 + .8 * b, 1.2 * a]), neck=turn('x', -14), head=turn('x', -20 + a), legs=legs, arms=arms)


MOVES = dict(FirstFallEyes=(panic, FALL), Dive=(dive, 1.5), SuperheroLanding=(landing, 2.0))
