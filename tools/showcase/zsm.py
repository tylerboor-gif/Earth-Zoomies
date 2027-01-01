"""The packed files of models (.zsm). What is in them: unreal/Plugins/ZoomiesShowcase/Source/ZoomiesShowcase/Private/ShowcaseFile.h reads them in the game.

usage: zsm.py <file.zsm>     says what a file holds
"""
import os, struct, sys, zlib
import numpy as np

MAGIC = 0x324D535A
PLACE, FOLD, SHEETS = 20, 2047.0, (2048.0, 65536.0)  # steps in a centimetre, in half the octahedron, and in one length of a picture


def text(words):
    plain = words.encode("ascii") + b"\0"
    return struct.pack("<i", len(plain)) + plain


def row(numbers, wide):
    """Steps from one number to the next, small ones either way first, lowest bytes of all of them together."""
    numbers = np.asarray(numbers, np.int64)
    step = np.diff(numbers, prepend=0)
    step = (step << 1) ^ (step >> 63)
    if len(step) and step.max() >= 1 << 8 * wide:
        raise ValueError(f"steps of up to {step.max()} don't fit {wide} bytes")
    return b"".join((step >> 8 * k & 255).astype(np.uint8).tobytes() for k in range(wide))


def fold(normal):
    """Directions on the unfolded octahedron, twice 12 bits."""
    n = normal / np.maximum(np.abs(normal).sum(1, keepdims=True), 1e-9)
    x, y, z = n.T
    sign = lambda v: np.where(v >= 0, 1.0, -1.0)
    a = np.where(z < 0, (1 - abs(y)) * sign(x), x)
    b = np.where(z < 0, (1 - abs(x)) * sign(y), y)
    return [np.clip(np.round((v + 1) * FOLD), 0, 2 * FOLD).astype(np.int64) for v in (a, b)]


def pack(name, flags, slots, place, normal, uv, uv1, colour, triangles, wears, parts):
    """One model. Centimetres, X east, Y south, Z up; colours blue, green, red, kind; wears: the slot of each triangle."""
    place, triangles, wears = np.round(np.asarray(place, np.float64) * PLACE).astype(np.int64), np.asarray(triangles, np.int64), np.asarray(wears, np.int64)
    out = [text(name), struct.pack("<Ii", flags, len(slots)), *map(text, slots), struct.pack("<IIB", len(place), len(triangles), 1 if uv1 is None else 2)]
    out += [row(wears, 1), row(parts, 1), *(row(triangles[:, k] - (triangles[:, 0] if k else 0), 3) for k in range(3))]
    out += [row(place[:, k], 3) for k in range(3)]
    out += [row(one, 2) for one in fold(np.asarray(normal, np.float64))]
    at = place / PLACE
    mine = np.zeros(len(place), np.int64)
    mine[triangles.ravel()] = np.repeat(wears, 3)
    for sheet, unit in zip((uv, uv1), SHEETS):
        if sheet is None:
            continue
        sheet = np.asarray(sheet, np.float64)
        rule, left = np.zeros((len(slots), 2, 4), np.float32), np.round(sheet * unit).astype(np.int64)
        for slot in range(len(slots)):
            here = mine == slot
            if here.sum() < 4:
                continue
            ground = np.c_[at[here], np.ones(here.sum())]
            found = np.linalg.lstsq(ground, sheet[here], rcond=None)[0].T.astype(np.float32)
            rest = np.round((sheet[here] - ground @ found.T.astype(np.float64)) * unit).astype(np.int64)
            # On the ground nothing is left over. Around a house the rule doesn't hold, and the plain numbers pack better.
            if np.abs(rest).max() <= 2:
                rule[slot], left[here] = found, rest
        out += [rule.tobytes(), *(row(left[:, k], 4) for k in range(2))]
    out += [row(colour[:, k], 2) for k in range(4)]
    plain = b"".join(out)
    return struct.pack("<II", len(plain), zlib.crc32(plain)) + zlib.compress(plain, 9)


def write(file, models):
    """Packed models one after the other. Returns how many bytes that makes."""
    at, places = 8 + 8 * len(models), []
    for model in models:
        places.append(at)
        at += len(model)
    with open(file + ".new", "wb") as out:  # someone may still be reading the old one
        out.write(struct.pack("<II", MAGIC, len(models)) + struct.pack(f"<{len(models)}Q", *places))
        out.writelines(models)
    os.replace(file + ".new", file)
    return at


class Models:
    """A file of models, read one at a time: Models(file)[3]."""

    def __init__(self, file):
        self.bytes = np.memmap(file, np.uint8, "r")
        magic, count = struct.unpack("<II", self.bytes[:8].tobytes())
        if magic != MAGIC:
            raise ValueError(f"{file} is not a packed file of models")
        self.places = [*np.frombuffer(self.bytes[8:8 + 8 * count].tobytes(), "<u8").tolist(), len(self.bytes)]

    def __len__(self):
        return len(self.places) - 1

    def __getitem__(self, index):
        if not 0 <= index < len(self):
            raise IndexError(index)
        plain = zlib.decompress(self.bytes[self.places[index] + 8:self.places[index + 1]].tobytes())
        at = 0

        def take(shape):
            nonlocal at
            found = struct.unpack_from(shape, plain, at)
            at += struct.calcsize(shape)
            return found

        def words():
            size, = take("<i")
            return take(f"<{size}s")[0][:-1].decode()

        def numbers(count, wide):
            nonlocal at
            step = sum(np.frombuffer(plain, np.uint8, count, at + k * count).astype(np.int64) << 8 * k for k in range(wide))
            at += count * wide
            return np.cumsum((step >> 1) ^ -(step & 1))

        name, (flags, count) = words(), take("<Ii")
        slots = [words() for _ in range(count)]
        corners, triangles, sheets = take("<IIB")
        wears, parts, first = numbers(triangles, 1), numbers(triangles, 1), numbers(triangles, 3)
        list_ = np.stack([first, first + numbers(triangles, 3), first + numbers(triangles, 3)], 1)
        place = np.stack([numbers(corners, 3) for _ in range(3)], 1) / PLACE
        a, b = (numbers(corners, 2) / FOLD - 1 for _ in range(2))
        z = 1 - abs(a) - abs(b)
        sign = lambda v: np.where(v >= 0, 1.0, -1.0)
        normal = np.stack([np.where(z < 0, (1 - abs(b)) * sign(a), a), np.where(z < 0, (1 - abs(a)) * sign(b), b), z], 1)
        mine = np.zeros(corners, np.int64)
        mine[list_.ravel()] = np.repeat(wears, 3)
        uv = [None, None]
        for sheet in range(sheets):
            rule = np.array(take(f"<{count * 8}f")).reshape(count, 2, 4)[mine]
            left = np.stack([numbers(corners, 4) for _ in range(2)], 1) / SHEETS[sheet]
            uv[sheet] = np.einsum("nkj,nj->nk", rule, np.c_[place, np.ones(corners)]) + left
        colour = np.stack([numbers(corners, 2) for _ in range(4)], 1).astype(np.uint8)
        return dict(name=name, flags=flags, slots=slots, place=place, normal=normal / np.linalg.norm(normal, axis=1, keepdims=True), uv=uv[0], uv1=uv[1], colour=colour, triangles=list_, wears=wears, parts=parts)


if __name__ == "__main__":
    models = Models(sys.argv[1])
    corners = triangles = 0
    for model in models:
        corners += len(model["place"])
        triangles += len(model["triangles"])
    print(f"{len(models)} models, {corners:,} corners, {triangles:,} triangles, {len(models.bytes) / 1e6:.1f} MB")
