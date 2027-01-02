"""Makes the downloads of the wonders, as small as they get without anyone seeing it.

python tools/unreal/make_packs.py <Art folder> <out.tar.xz> <wonder> [wonder ...]

Unpacked over unreal/Plugins/ZoomiesWonders/Art it works alone; scanned stone that several wonders use is in it once.
- Scans are saved again as JPEG at a quality where the difference can't be seen on a wall, and none is larger than 2048,
  but for those named in LARGE, which he lands on.
- Numbers of the shapes are rounded: places to a 32,768th of the shape, directions to a 256th. They then pack to half.
"""
import io
import json
import sys
import tarfile
from pathlib import Path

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
                    data = rounded(json.loads(file.with_suffix(".gltf").read_text()), data)
                put(file.relative_to(art).as_posix(), data)
        for uri in sorted(stone):
            put(uri, scan(art / uri))
    print(f"{target.name}: {target.stat().st_size / 1e6:.0f} MB, {' '.join(wonders)}, {len(stone)} scans of stone", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])
