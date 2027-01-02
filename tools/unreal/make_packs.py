"""Makes the downloads of the wonders, as small as they get without anyone seeing it.

python tools/unreal/make_packs.py <Art folder> <out.tar.xz> <wonder> [wonder ...]

Unpacked over unreal/Plugins/ZoomiesWonders/Art it works alone; scanned stone that several wonders use is in it once.
- Scans are saved again as JPEG at a quality where the difference can't be seen on a wall, and none is larger than 2048,
  but for those named in LARGE, which he lands on.
- Statues have up to 1.8 million triangles, on which Unreal works for minutes. They lose those that change the surface by less
  than an 8,000th of the statue (8 mm on the Sphinx), and never less than a millimetre. Needs "pip install meshoptimizer".
- Numbers of the shapes are rounded: places to a 32,768th of the shape, directions to a 256th. They then pack to half.
"""
import ctypes
import io
import json
import sys
import tarfile
from pathlib import Path

import meshoptimizer
import numpy as np
from PIL import Image

QUALITY = {"color": 88, "normal": 86, "rough": 80}
LARGE = {"earth_color", "limestone_color", "ashlar_color", "marble_color", "limestone_normal", "ashlar_normal"}
KINDS = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def scan(path):
    out, image, kind = io.BytesIO(), Image.open(path), path.stem.rsplit("_", 1)[1]
    most = 4096 if path.stem in LARGE else 2048 if kind != "rough" else 1024
    small = max(image.size) > most
    if small:
        image = image.resize([round(side * most / max(image.size)) for side in image.size], Image.LANCZOS)
    image.save(out, "JPEG", quality=QUALITY[kind], subsampling=0 if kind == "normal" else 2, optimize=True)
    return out.getvalue() if small else min(out.getvalue(), path.read_bytes(), key=len)


HEAVY, PARTS = 60000, 8000    # triangles from which a shape is thinned; how fine it stays


def simpler(corners, places, others, weights, error):
    """Its own wrapper passes the error as a whole number, so the library is called directly."""
    call, pointer, size, out, off = meshoptimizer.simplifier.lib.meshopt_simplifyWithAttributes, ctypes.c_void_p, ctypes.c_size_t, np.zeros(len(corners), "u4"), ctypes.c_float()
    call.argtypes = [pointer, pointer, size, pointer, size, size, pointer, size, pointer, size, pointer, size, ctypes.c_float, ctypes.c_uint, pointer]
    call.restype = size
    left = call(out.ctypes.data, corners.ctypes.data, len(corners), places.ctypes.data, len(places), 12, others.ctypes.data, others.shape[1] * 4,
                weights.ctypes.data, len(weights), None, 3, error, 4, ctypes.byref(off))    # 4: the error is in metres
    return out[:left]


def thinned(gltf, raw):
    """The same shapes without the triangles nobody can see. What is not heavy stays as it is, byte for byte."""
    out, views, before, after = bytearray(), gltf["bufferViews"], 0, 0

    def read(index):
        one = gltf["accessors"][index]
        view, wide = views[one["bufferView"]], WIDTH[one["type"]]
        return np.frombuffer(raw, KINDS[one["componentType"]], one["count"] * wide, view.get("byteOffset", 0) + one.get("byteOffset", 0)).reshape(-1, wide)

    fresh = {}
    for mesh in gltf["meshes"]:
        shape = mesh["primitives"][0]
        corners = read(shape["indices"])
        if len(corners) < HEAVY * 3:
            continue
        names = shape["attributes"]
        places = np.ascontiguousarray(read(names["POSITION"]), "f4")
        error = float(np.ptp(places, axis=0).max()) / PARTS
        error = max(error, .001)    # a millimetre
        others, weights = [], []
        for name, weight in (("NORMAL", .7), ("COLOR_0", 4), ("TEXCOORD_0", 10)):
            if name in names:
                part = read(names[name])
                share = {"u1": 255, "<u2": 65535}.get(KINDS[gltf["accessors"][names[name]]["componentType"]], 1)
                part = (part[:, :3] / share).astype("f4")
                others.append(part)
                weights += [weight * error] * part.shape[1]
        left = simpler(np.ascontiguousarray(corners.ravel(), "u4"), places, np.ascontiguousarray(np.hstack(others)), np.array(weights, "f4"), error)
        used, order = np.unique(left, return_inverse=True)
        before, after = before + len(corners) // 3, after + len(left) // 3
        fresh[shape["indices"]] = order.reshape(-1, 1).astype("<u4")
        gltf["accessors"][shape["indices"]]["componentType"] = 5125
        for index in names.values():
            fresh[index] = read(index)[used]
    lists = [fresh[index] if index in fresh else read(index) for index in range(len(gltf["accessors"]))]
    made = []
    for one, part in zip(gltf["accessors"], lists):
        data = part.tobytes()
        made.append({"buffer": 0, "byteOffset": len(out), "byteLength": len(data)})
        one.update(bufferView=len(made) - 1, byteOffset=0, count=len(part))
        out += data + b"\0" * (-len(data) % 4)
    gltf["bufferViews"] = made
    gltf["buffers"][0]["byteLength"] = len(out)
    return bytes(out), before, after


def rounded(gltf, raw):
    """The same shapes with numbers that end sooner."""
    data, done = np.frombuffer(raw, np.uint8).copy(), set()
    for mesh in gltf["meshes"]:
        for shape in mesh["primitives"]:
            for name, index in shape["attributes"].items():
                one = gltf["accessors"][index]
                if index in done or one["componentType"] != 5126:
                    continue
                done.add(index)
                view, wide = gltf["bufferViews"][one["bufferView"]], WIDTH[one["type"]]
                assert view.get("byteStride", wide * 4) == wide * 4
                at = view.get("byteOffset", 0) + one.get("byteOffset", 0)
                part = data[at:at + one["count"] * wide * 4]
                numbers = part.view("<f4").astype("f8")
                if name == "POSITION":
                    size = np.ptp(numbers.reshape(-1, wide), axis=0).max()
                    step = 2.0 ** np.floor(np.log2(max(size, 1e-6) / 32768))
                else:
                    step = 1 / 4096 if name.startswith("TEXCOORD") else 1 / 256
                part[:] = (np.round(numbers / step) * step).astype("<f4").view(np.uint8)
    return data.tobytes()


def main(art, target, wonders):
    target.parent.mkdir(parents=True, exist_ok=True)
    stone = set()
    with tarfile.open(target, "w:xz", preset=6) as pack:
        def put(name, data):
            one = tarfile.TarInfo(name)
            one.size, one.mtime, one.mode = len(data), 1767225600, 0o644    # a fixed date: the same files make the same pack
            pack.addfile(one, io.BytesIO(data))

        for wonder in wonders:
            book = json.loads((art / wonder / f"{wonder}.json").read_text())
            stone |= {uri for m in book["materials"].values() for uri in m["maps"].values() if uri and uri.startswith("stone/")}
            for file in sorted((art / wonder).rglob("*")):
                if not file.is_file():
                    continue
                data = file.read_bytes()
                if file.suffix == ".bin":
                    continue    # comes with its .gltf
                if file.suffix == ".gltf":
                    shapes = json.loads(data)
                    raw, before, after = thinned(shapes, file.with_suffix(".bin").read_bytes())
                    print(f"{wonder}: {before:,} triangles of statues became {after:,}", flush=True)
                    put(file.with_suffix(".bin").relative_to(art).as_posix(), rounded(shapes, raw))
                    data = json.dumps(shapes, separators=(",", ":")).encode()
                put(file.relative_to(art).as_posix(), data)
        for uri in sorted(stone):
            put(uri, scan(art / uri))
    print(f"{target.name}: {target.stat().st_size / 1e6:.0f} MB, {' '.join(wonders)}, {len(stone)} scans of stone", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])
