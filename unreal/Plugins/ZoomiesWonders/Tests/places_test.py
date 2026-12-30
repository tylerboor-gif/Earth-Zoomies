"""python places_test.py: a corner turned and moved in the files' space must land where Unreal's own maths puts it."""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "Content" / "Python"))
import wonder_places as w


def right(q, v):  # glTF: ordinary quaternion, right-handed
    x, y, z, s = q
    t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]
    return [v[0] + s * t[0] + y * t[2] - z * t[1], v[1] + s * t[1] + z * t[0] - x * t[2], v[2] + s * t[2] + x * t[1] - y * t[0]]


unreal = right  # FQuat::RotateVector is the same formula: V + 2W(Q x V) + 2 Q x (Q x V)
r = random.Random(1)
for _ in range(1000):
    q = [r.gauss(0, 1) for _ in range(4)]
    n = math.sqrt(sum(a * a for a in q))
    row = [r.uniform(-50, 50) for _ in range(3)] + [a / n for a in q] + [r.uniform(-2, 3) for _ in range(3)]
    corner = [r.uniform(-3, 3) for _ in range(3)]
    there = w.point([a + b for a, b in zip(right(row[3:7], [c * s for c, s in zip(corner, row[7:10])]), row[:3])])
    at, q2, s2, tint = w.place(row)
    here = [a + b for a, b in zip(unreal(q2, [c * s for c, s in zip(w.point(corner), s2)]), at)]
    assert tint is None and all(abs(a - b) < 1e-6 * 1e4 for a, b in zip(here, there)), (here, there)
assert w.aim((0, 0, 0), (1, 0, 0)) == (0, 0) and w.aim((0, 0, 0), (0, 0, 1)) == (0, 90) and w.aim((0, 1, 0), (0, 0, 0))[0] == -90
print("places: 1000 of 1000 corners land in the right spot")
