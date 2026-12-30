"""Makes one download for each wonder, with only the scanned stone it uses.

python tools/unreal/make_packs.py <Art folder> <output folder> [wonder ...]

A pack unzips over unreal/Plugins/ZoomiesWonders/Art and works alone. Two packs may bring the same stone: it is the same file.
The scans are saved again as JPEG at a quality where the difference can't be seen on a wall, which halves them.
"""
import io
import json
import sys
import zipfile
from pathlib import Path

from PIL import Image

QUALITY = {"color": 88, "normal": 86, "rough": 80}


def scan(path):
    out = io.BytesIO()
    Image.open(path).save(out, "JPEG", quality=QUALITY[path.stem.rsplit("_", 1)[1]], subsampling=0 if "normal" in path.stem else 2, optimize=True)
    # Never larger than it was.
    return min(out.getvalue(), path.read_bytes(), key=len)


def main(art, to, wonders):
    to.mkdir(parents=True, exist_ok=True)
    for wonder in wonders or sorted(p.name for p in art.iterdir() if (p / f"{p.name}.json").is_file()):
        book = json.loads((art / wonder / f"{wonder}.json").read_text())
        stone = sorted({uri for m in book["materials"].values() for uri in m["maps"].values() if uri and uri.startswith("stone/")})
        target = to / f"Wonder-{wonder.title()}.zip"
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as pack:
            for uri in stone:
                # A fixed date, so that the same stone is the same file in every pack.
                pack.writestr(zipfile.ZipInfo(uri), scan(art / uri), zipfile.ZIP_STORED)
            for file in sorted((art / wonder).rglob("*")):
                if file.is_file():
                    pack.write(file, file.relative_to(art), zipfile.ZIP_STORED if file.suffix == ".jpg" else None)
        print(f"{target.name}: {target.stat().st_size / 1e6:.0f} MB, stone {len(stone)} files", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])
