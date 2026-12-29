"""From the files (glTF: metres, x east, y up, z south) to Unreal (centimetres, X east, Y south, Z up). No Unreal in here, so it can be tested."""


def point(p):
    x, y, z = p
    return (x * 100, z * 100, y * 100)


def turn(q):
    """The two spaces are mirror images, so a turn also changes its sign."""
    x, y, z, w = q
    return (-x, -z, -y, w)


def size(s):
    x, y, z = s
    return (x, z, y)


def place(row):
    """x y z, quaternion x y z w, size x y z, and maybe r g b."""
    return point(row[:3]), turn(row[3:7]), size(row[7:10]), tuple(row[10:13]) or None


def aim(start, end):
    """Pitch and yaw in degrees of the way from start to end, both in the files' space."""
    import math
    x, y, z = (b - a for a, b in zip(point(start), point(end)))
    return math.degrees(math.atan2(z, math.hypot(x, y))), math.degrees(math.atan2(y, x))
