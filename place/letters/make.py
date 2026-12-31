"""Draws the lettering of shop signs once and for all: T_letters.png, how far each pixel lies from the edge of its letter, and letters.json, where each
letter stands. Only needed again for other faces or letters. usage: make.py <folder of @fontsource packages>   needs: fonttools brotli scipy pillow numpy
All faces come under the SIL Open Font License 1.1: Inter, Playfair Display, Oswald, Josefin Sans, Lobster, Noto Sans JP, KR and SC."""
import io
import json
import sys
from pathlib import Path

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

FONTS, HERE = Path(sys.argv[1]), Path(__file__).resolve().parent
WIDE, FINE, SPREAD = 4096, 4, .10
# In the order of FACES in src/city/sign-atlas.js.
FACES = [("inter", 800), ("playfair-display", 700), ("oswald", 700), ("josefin-sans", 700), ("lobster", 400)]
sheet, places = np.zeros((WIDE, WIDE), np.uint8), {"size": WIDE, "faces": [], "eastern": {}}


def face(package, weight, part, size):
    font = TTFont(FONTS / package / f"package/files/{package}-{part}-{weight}-normal.woff2")
    known, plain = set(font.getBestCmap()), io.BytesIO()
    font.flavor = None
    font.save(plain)
    plain.seek(0)
    return known, ImageFont.truetype(plain, size * FINE)


def draw(font, letter, wide, tall, size, middle):
    """middle: how far below the middle of the cell the letters stand, in ems."""
    big = Image.new("L", (wide * FINE, tall * FINE))
    ImageDraw.Draw(big).text((wide * FINE / 2 - font.getlength(letter) / 2, tall * FINE / 2 + middle * size * FINE), letter, 255, font, anchor="ls")
    ink = np.asarray(big) > 127
    away = (distance_transform_edt(ink) - distance_transform_edt(~ink)) / (size * FINE)
    return np.clip(127.5 + away / SPREAD * 127.5, 0, 255).reshape(tall, FINE, wide, FINE).mean((1, 3)).astype(np.uint8)


x = y = 0
SIZE, TALL, RIM = 48, 68, 5
letters = "".join(chr(c) for c in [*range(33, 127), *range(161, 384), 0x2018, 0x2019, 0x201c, 0x201d, 0x2013, 0x2014, 0x2026, 0x2116, 0x20ac])
for package, weight in FACES:
    parts, table = [face(package, weight, part, SIZE) for part in ("latin", "latin-ext")], {}
    rise = -parts[0][1].getbbox("H", anchor="ls")[1] / (SIZE * FINE)
    for letter in letters:
        font = next((font for known, font in parts if ord(letter) in known), None)
        if not font:
            continue
        ahead = font.getlength(letter) / FINE
        wide = int(np.ceil(ahead)) + RIM * 2
        if x + wide > WIDE:
            x, y = 0, y + TALL
        sheet[y:y + TALL, x:x + wide] = draw(font, letter, wide, TALL, SIZE, rise / 2)
        # Middle across and top in the sheet, and how far the letter takes the line.
        table[letter] = [round(x + wide / 2, 1), y, round(ahead, 1)]
        x += wide
    places["faces"].append({"size": SIZE, "tall": TALL, "space": round(parts[0][1].getlength(" ") / FINE, 1), "letters": table})
x, y = 0, y + TALL
EAST, CELL = 30, 36


def table(codec, high, low):
    for a in high:
        for b in low:
            try:
                yield bytes([a, b]).decode(codec)
            except UnicodeDecodeError:
                pass


full = range(0xa1, 0xff)
sets = [("noto-sans-jp", "japanese", [*table("euc_jp", [0xa4, 0xa5], full), "ー", "々", "・", *table("euc_jp", range(0xb0, 0xd0), full)]),
        ("noto-sans-kr", "korean", [*table("euc_kr", range(0xb0, 0xc9), full)]), ("noto-sans-sc", "chinese-simplified", [*table("gb2312", range(0xb0, 0xd8), full)])]
order, seen = [], set()
for package, part, wanted in sets:
    known, font = face(package, 700, part, EAST)
    for letter in wanted:
        if letter in seen or ord(letter) not in known:
            continue
        seen.add(letter)
        order.append(letter)
        if x + CELL > WIDE:
            x, y = 0, y + CELL
        sheet[y:y + CELL, x:x + CELL] = draw(font, letter, CELL, CELL, EAST, .38)
        x += CELL
    if package == sets[0][0]:
        top = y - (len(order) - 1) // (WIDE // CELL) * CELL
places["eastern"] = {"size": EAST, "cell": CELL, "top": top, "letters": "".join(order)}
high = next(size for size in (1024, 2048, 4096) if size >= y + CELL)
places["high"] = high
Image.fromarray(sheet[:high]).save(HERE / "T_letters.png", optimize=True)
(HERE / "letters.json").write_text(json.dumps(places, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(order), "eastern letters, down to", y + CELL)
