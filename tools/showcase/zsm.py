"""The packed files of models (.zsm). unreal/Plugins/ZoomiesShowcase/Source/ZoomiesShowcase/Private/ShowcaseFile.h reads them in the game; how a model is
packed is in ShowcaseCoder.h beside it, which coder.cpp makes into a library for here (needs g++ or clang++).

usage: zsm.py <file.zsm>     says what a file holds
"""
import ctypes, functools, hashlib, os, shutil, struct, subprocess, sys, tempfile, zlib
import numpy as np
import leaves

HERE = os.path.dirname(os.path.abspath(__file__))
HEADER = HERE + "/../../unreal/Plugins/ZoomiesShowcase/Source/ZoomiesShowcase/Private"
MAGIC, PICTURE = 0x334D535A, 0x3143505A
# Surfaces of a house whose picture begins anew in the corner of each board or pane. Where it lies is worked out by the reader.
OWN = ("trim", "metal", "glass", "paint", "slab")


@functools.cache
def coder():
    sources = [HERE + "/coder.cpp", HEADER + "/ShowcaseCoder.h"]
    made = os.path.join(tempfile.gettempdir(), "zoomies-coder-" + hashlib.sha1(b"".join(open(f, "rb").read() for f in sources)).hexdigest()[:12] + ".so")
    if not os.path.exists(made):
        part = f"{made}.{os.getpid()}"
        subprocess.run([shutil.which("g++") or "clang++", "-std=c++17", "-O2", "-shared", "-fPIC", "-I", HEADER, sources[0], "-o", part], check=True)
        os.replace(part, made)
    library = ctypes.CDLL(made)
    for name in ("zoomies_pack", "zoomies_map", "zoomies_table"):
        getattr(library, name).restype = ctypes.c_int64
    return library


def at(array):
    return None if array is None else array.ctypes.data_as(ctypes.c_void_p)


def text(words):
    plain = words.encode("ascii") + b"\0"
    return struct.pack("<i", len(plain)) + plain


def pack(name, flags, slots, place, normal, uv, uv1, colour, triangles, wears, parts, steps=None, still=.999, grid=0):
    """One model. Centimetres, X east, Y south, Z up; colours blue, green, red, kind; wears: the slot of each triangle; steps: in a centimetre, for corners."""
    place, normal, uv = (np.ascontiguousarray(a, np.float64) for a in (place, normal, uv))
    triangles, colour = np.ascontiguousarray(triangles, np.int32), np.ascontiguousarray(colour, np.uint8)
    kinds, kind = np.unique(np.asarray(wears, np.int64) * 256 + np.asarray(parts, np.int64), return_inverse=True)
    if len(kinds) > 250:
        raise ValueError(f"{name} has {len(kinds)} kinds of surfaces")
    kind = kind.astype(np.uint8)
    large = np.ptp(place, 0).max() > 3000 or name.startswith(("House", "Ground", "Water"))
    steps = steps or (4 if large else 20 if flags & 16 else 10)
    lengths = np.array([steps * 100, 65536], np.float32)
    bits, still = (8, still) if large else (10, min(still, .9999))
    shared = each = found = None
    if "leaves" in slots and uv1 is None:
        mine = np.asarray(wears) == slots.index("leaves")
        found = leaves.find(place, normal, uv, colour, triangles[mine], int(kind[mine][0]))
        if found:
            shared, each, _ = found
            triangles, kind = np.ascontiguousarray(triangles[~mine]), np.ascontiguousarray(kind[~mine])
    whole = lambda a, unit: np.ascontiguousarray(np.round(np.asarray(a, np.float64) * unit), np.int32)
    given = [whole(place, steps), np.ascontiguousarray(normal, np.float32), whole(uv, lengths[0]), None if uv1 is None else whole(uv1, lengths[1]), colour, triangles, kind, np.array([name.startswith("House") and slots[k >> 8] in OWN for k in kinds], np.uint8)]
    room = 4096 + 40 * len(place) + 8 * len(triangles)
    out = np.empty(room, np.uint8)
    size = coder().zoomies_pack(len(place), *map(at, given[:5]), len(triangles), at(given[5]), at(given[6]), len(kinds), at(given[7]), ctypes.c_float(steps), at(lengths), bits, grid, ctypes.c_double(still),
                                at(shared), 0 if each is None else len(each), at(each), at(out), ctypes.c_int64(room), None)
    if size < 0:
        raise ValueError(f"{name} doesn't fit")
    counts, faces = np.zeros(3, np.int64), len(triangles) + (len(each) * int(shared[1]) if found else 0)
    if not coder().zoomies_open(at(out), ctypes.c_int64(size), at(counts), *[None] * 7) or not faces * .8 <= counts[1] <= faces:
        raise ValueError(f"{name} can't be opened again")
    coded = b"".join([text(name), struct.pack("<Ii", flags, len(slots)), *map(text, slots), struct.pack("<I", len(kinds)), kinds.astype("<u2").tobytes(), out[:size].tobytes()])
    return struct.pack("<II", len(coded), zlib.crc32(coded)) + coded


def table(rows, steps):
    """Rows of numbers that need no more than these steps: the steps, and the packed rows. Rows that lie near each other should follow each other."""
    rows = np.ascontiguousarray(np.round(np.asarray(rows, np.float64) / steps), np.int32)
    out = np.empty(64 + rows.size * 8, np.uint8)
    size = coder().zoomies_table(at(rows), ctypes.c_int64(len(rows)), rows.shape[1], at(out), ctypes.c_int64(len(out)))
    return np.asarray(steps, "<f4").tobytes() + struct.pack("<I", size) + out[:size].tobytes()


def chart(heights, skip=None, slack=0, few=0):
    """A map, row by row (Tight::Map in ShowcaseCoder.h), and what a reader gets from it."""
    heights = np.array(heights, np.int32, order="C")
    out = np.empty(64 + heights.size * 5, np.uint8)
    size = coder().zoomies_map(at(heights), heights.shape[1], heights.shape[0], at(None if skip is None else np.ascontiguousarray(skip, np.uint8)), slack, few, at(out), ctypes.c_int64(len(out)))
    return struct.pack("<I", size) + out[:size].tobytes(), heights


def part(data, here, steps=0):
    """The packed bytes that begin there, where they end, and the steps in front of them."""
    size = np.frombuffer(data, "<f4", steps, here)
    here += 4 * steps
    length = struct.unpack_from("<I", data, here)[0]
    return np.frombuffer(data, np.uint8, length, here + 4), here + 4 + length, size


def rows(data, here, count, columns):
    """What table() packed, and where it ends."""
    code, here, steps = part(data, here, columns)
    out = np.empty((count, columns), np.int32)
    if count and not coder().zoomies_rows(at(code), ctypes.c_int64(len(code)), at(out), ctypes.c_int64(count), columns):
        raise ValueError("damaged rows")
    return out * steps.astype(np.float64), here


def unchart(data, here, side, skip=None, slack=0, few=0):
    """What chart() packed, and where it ends."""
    code, here, _ = part(data, here)
    out = np.empty((side, side), np.int32)
    if not coder().zoomies_chart(at(code), ctypes.c_int64(len(code)), at(out), side, side, at(None if skip is None else np.ascontiguousarray(skip, np.uint8)), slack, few):
        raise ValueError("damaged map")
    return out, here


def picture(file, image, slack):
    """A picture of soft shapes (blue, green, red), each pixel off by no more than slack. The setup makes a plain one of it again."""
    image = image.astype(np.int32)
    parts = [chart(image[..., k], slack=slack)[0] for k in range(3)]
    with open(file, "wb") as out:
        out.write(struct.pack("<III", PICTURE, image.shape[1], image.shape[0]) + b"".join(parts))


def write(file, models):
    """Packed models one after the other. Returns how many bytes that makes."""
    at_, places = 8 + 8 * len(models), []
    for model in models:
        places.append(at_)
        at_ += len(model)
    with open(file + ".new", "wb") as out:  # someone may still be reading the old one
        out.write(struct.pack("<II", MAGIC, len(models)) + struct.pack(f"<{len(models)}Q", *places))
        out.writelines(models)
    os.replace(file + ".new", file)
    return at_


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
        plain = self.bytes[self.places[index] + 8:self.places[index + 1]].tobytes()
        here = 0

        def take(shape):
            nonlocal here
            found = struct.unpack_from(shape, plain, here)
            here += struct.calcsize(shape)
            return found

        def words():
            size, = take("<i")
            return take(f"<{size}s")[0][:-1].decode()

        name, (flags, count) = words(), take("<Ii")
        slots = [words() for _ in range(count)]
        count, = take("<I")
        kinds = np.array(take(f"<{count}H"))
        coded = np.frombuffer(plain, np.uint8, offset=here)
        counts = np.zeros(3, np.int64)
        if not coder().zoomies_open(at(coded), ctypes.c_int64(len(coded)), at(counts), *[None] * 7):
            raise ValueError(f"{name} is damaged")
        corners, triangles, sheets = counts.tolist()
        place, normal = np.empty((corners, 3), np.float32), np.empty((corners, 3), np.float32)
        uv, uv1, colour = np.empty((corners, 2), np.float32), np.empty((corners, 2), np.float32), np.empty((corners, 4), np.uint8)
        list_, kind = np.empty((triangles, 3), np.uint32), np.empty(triangles, np.uint8)
        coder().zoomies_open(None, ctypes.c_int64(0), None, *map(at, (place, normal, uv, uv1, colour, list_, kind)))
        kind = kinds[kind] if triangles else np.zeros(0, int)
        return dict(name=name, flags=flags, slots=slots, place=place.astype(np.float64), normal=normal.astype(np.float64), uv=uv.astype(np.float64), uv1=uv1.astype(np.float64) if sheets > 1 else None, colour=colour,
                    triangles=list_.astype(np.int64), wears=kind >> 8, parts=kind & 255)


if __name__ == "__main__":
    models = Models(sys.argv[1])
    corners = triangles = 0
    for model in models:
        corners += len(model["place"])
        triangles += len(model["triangles"])
    print(f"{len(models)} models, {corners:,} corners, {triangles:,} triangles, {len(models.bytes) / 1e6:.1f} MB")
