"""Turns the scans of the browser game into pictures that Unreal can import. Run by build.sh; the results stay out of Git."""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "unreal/Plugins/ZoomiesWorld/Art"
OUT.mkdir(parents=True, exist_ok=True)
plants = ROOT / "public/world/plants"
Image.open(plants / "bark.webp").convert("RGB").save(OUT / "T_bark.jpg", quality=90)
Image.open(plants / "sprays.webp").save(OUT / "T_sprays.png", compress_level=4)
Image.open(plants / "far-colour.webp").save(OUT / "T_trees_far.png", compress_level=4)
for name in "boards brick ashlar rubble stucco cast concrete broomed asphalt shingles slate clay limestone soil".split():
    for kind, quality, colours in (("colour", 88, 2), ("form", 91, 0)):
        Image.open(ROOT / f"public/world/surfaces/{name}-{kind}.webp").convert("RGB").save(OUT / f"T_{name}_{kind}.jpg", quality=quality, subsampling=colours)
