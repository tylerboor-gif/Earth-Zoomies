"""Draw the leaf, needle, grass and rock-grain images for src/real-places.js.

    python tools/places/draw_sprites.py

The images are drawn here from scratch, so they carry no third-party licence.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

OUT = Path(__file__).resolve().parents[2] / 'public/world/places'
SIZE, SCALE = 512, 2
rng = np.random.default_rng(7)


class Sheet:
    def __init__(self):
        self.image = Image.new('RGBA', (SIZE * SCALE, SIZE * SCALE))
        self.pen = ImageDraw.Draw(self.image)

    def line(self, a, b, colour, width):
        k = SIZE * SCALE
        self.pen.line([a[0] * k, a[1] * k, b[0] * k, b[1] * k],
                      fill=tuple(int(max(0, min(255, c * 255))) for c in colour) + (255,), width=max(1, round(width * k)))

    def done(self):
        return self.image.resize((SIZE, SIZE), Image.LANCZOS)


def needles(sheet, a, b, length, count, shade, warm=0.0, thick=.0021):
    dx, dy = b[0] - a[0], b[1] - a[1]
    span = math.hypot(dx, dy) or 1
    ux, uy = dx / span, dy / span
    for i in range(count):
        t = (i + rng.random()) / count
        side = 1 if i % 2 else -1
        angle = side * rng.uniform(.45, 1.15)
        cx, cy = math.cos(angle), math.sin(angle)
        vx, vy = ux * cx - uy * cy, ux * cy + uy * cx
        reach = length * rng.uniform(.6, 1.1) * (1.1 - .55 * t)
        x, y = a[0] + dx * t, a[1] + dy * t
        light = shade * rng.uniform(.72, 1.25)
        sheet.line((x, y), (x + vx * reach, y + vy * reach),
                   (light * (.34 + warm), light * (.45 + warm * .5), light * .22), thick)


def conifer(full):
    sheet = Sheet()
    for i in range(24):
        y = .02 + .98 * i / 24
        sheet.line((.5, y), (.5, y + .05), (.30, .22, .16), .003 + .014 * y)
    levels = 44 if full else 36
    for i in range(levels):
        t = (i + .5) / levels
        y = .018 + .87 * t ** 1.06
        spread = (.006 + (.205 if full else .165) * t ** .92) * rng.uniform(.72, 1.14)
        if not full and rng.random() < .16:
            spread *= .5
        needles(sheet, (.5 - spread * .35, y + .01), (.5 + spread * .35, y + .01), .006 + .034 * t, 60, .48)
        for _ in range(9):
            x = rng.uniform(-1, 1)
            x = math.copysign(abs(x) ** .6, x) * spread
            droop = abs(x) * rng.uniform(.10, .55) - .012
            depth = 1 - abs(x) / (spread + 1e-6)
            shade = .62 + .35 * abs(x) / .2 + .22 * (1 - t) - .16 * depth
            sheet.line((.5, y), (.5 + x, y + droop), (.24, .19, .13), .0022)
            needles(sheet, (.5 + x * .12, y + droop * .1), (.5 + x, y + droop), .008 + .044 * min(1, t * 1.6), 70, shade, thick=.0032)
    return sheet.done()


def leaves(sheet, x, y, radius, count, base, flat=.86):
    """One rounded clump of leaves, bright on its upper side."""
    spots = []
    for _ in range(count):
        a, r = rng.uniform(0, 2 * math.pi), radius * math.sqrt(rng.random())
        spots.append((math.cos(a) * r, math.sin(a) * r * flat))
    # Paint from the bottom up, so lit leaves overlap shaded ones.
    for dx, dy in sorted(spots, key=lambda s: -s[1] + rng.uniform(-.3, .3) * radius):
        light = (base + .30 * -dy / radius) * rng.uniform(.74, 1.24)
        t, d = rng.uniform(0, math.pi), rng.uniform(.004, .010)
        px, py = x + dx, y + dy
        warm = rng.uniform(.9, 1.12)
        sheet.line((px, py), (px + math.cos(t) * d, py + math.sin(t) * d), (light * .50 * warm, light * .60, light * .23), .0056)


def broadleaf(tall):
    """A full round crown on a short trunk, as open-grown maples, oaks and limes have."""
    sheet = Sheet()
    wide, high, middle = (.33, .40, .41) if tall else (.42, .36, .43)
    sheet.line((.5, 1.0), (.5, .62), (.29, .24, .19), .030)
    for turn in np.linspace(-1.0, 1.0, 7):
        sheet.line((.5, .74), (.5 + math.sin(turn) * wide * .8, .60 - math.cos(turn) * .22), (.25, .21, .17), .012)
    clumps = []
    for _ in range(120):
        a, r = rng.uniform(0, 2 * math.pi), math.sqrt(rng.random())
        x, y = math.cos(a) * r, math.sin(a) * r
        clumps.append((x, y, rng.random()))
    for x, y, near in sorted(clumps, key=lambda c: c[2]):
        # Outer and lower leaves sit in their own shade. The near ones catch the light.
        light = .50 + .30 * near - .26 * max(y, 0) + .14 * max(-y, 0)
        leaves(sheet, .5 + x * wide, middle + y * high * (.80 if y > 0 else 1), rng.uniform(.05, .085), 210, light)
    return sheet.done()


def crown(pine):
    sheet = Sheet()
    if pine:
        for ring in range(5):
            reach = .47 * (1 - ring * .19)
            for i in range(13 - ring):
                a = 2 * math.pi * (i + rng.random() * .7) / (13 - ring)
                r = reach * rng.uniform(.74, 1.04)
                tip = (.5 + math.cos(a) * r, .5 + math.sin(a) * r)
                sheet.line((.5, .5), tip, (.24, .19, .13), .005)
                needles(sheet, (.5, .5), tip, .085 * (1 - ring * .12), 120, .56 + ring * .12, thick=.0035)
    else:
        for i in range(46):
            a, r = rng.uniform(0, 2 * math.pi), .40 * math.sqrt(rng.random())
            leaves(sheet, .5 + math.cos(a) * r, .5 + math.sin(a) * r, rng.uniform(.06, .10), 330, .55 + .35 * i / 46, 1)
    return sheet.done()


def bough():
    """One branch seen from above, growing from the left edge to the right."""
    sheet = Sheet()
    sheet.line((0, .5), (.93, .5), (.27, .20, .14), .014)
    for i in range(26):
        t = .05 + .9 * i / 26
        side = 1 if i % 2 else -1
        length = (.36 * math.sin(math.pi * min(1, t * .8 + .22)) + .05) * rng.uniform(.8, 1.1)
        tip = (min(.98, t + length * .62), .5 + side * length)
        sheet.line((t, .5), tip, (.26, .20, .14), .006)
        needles(sheet, (t, .5), tip, .058, 90, rng.uniform(.66, .98), thick=.0036)
    needles(sheet, (.5, .5), (.95, .5), .07, 80, .9, thick=.0036)
    return sheet.done()


def tuft():
    sheet = Sheet()
    for _ in range(120):
        x = .5 + rng.normal(0, .15)
        lean = rng.normal(0, .15) + (x - .5) * .5
        tall = rng.uniform(.4, .97)
        dry = rng.random() < .33
        light = rng.uniform(.62, 1.05)
        last = (x, 1.0)
        for k in range(1, 7):
            t = k / 6
            now = (x + lean * t * t, 1 - tall * t * (1 - .12 * t))
            tone = light * (.5 + .5 * t)
            colour = (tone * .70, tone * .62, tone * .33) if dry else (tone * .40, tone * .53, tone * .19)
            sheet.line(last, now, colour, .0125 * (1 - t) + .0022)
            last = now
    return sheet.done()


def bleed(image):
    """Spread leaf colour under the transparent pixels, so mipmaps have no dark rims."""
    data = np.asarray(image).astype('f4') / 255
    alpha = data[..., 3:]
    colour, weight = data[..., :3] * alpha, alpha.copy()
    total, seen = colour.copy(), weight.copy()
    for sigma in (2, 8, 32, 120):
        blurred = np.dstack([ndi.gaussian_filter(colour[..., i], sigma) for i in range(3)])
        amount = ndi.gaussian_filter(weight[..., 0], sigma)[..., None]
        fill = np.clip(1 - seen, 0, 1)
        total += np.where(amount > 1e-4, blurred / np.maximum(amount, 1e-4), 0) * fill * (amount > 1e-4)
        seen += fill * (amount > 1e-4)
    return Image.fromarray((np.dstack([np.clip(total, 0, 1), alpha]) * 255).astype('u1'), 'RGBA')


def fractal(size, exponent, low=1):
    """Noise that tiles, because it is built from whole waves."""
    fy, fx = np.meshgrid(np.fft.fftfreq(size) * size, np.fft.rfftfreq(size) * size, indexing='ij')
    f = np.hypot(fx, fy)
    power = np.where(f >= low, np.maximum(f, 1) ** -exponent, 0)
    wave = np.fft.irfft2(power * np.exp(2j * np.pi * rng.random(f.shape)), (size, size))
    return (wave - wave.mean()) / wave.std()


def cells(size, count):
    points = rng.random((count, 2)) * size
    around = np.concatenate([points + [i * size, j * size] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    y, x = np.mgrid[0:size, 0:size]
    warp = 9 * fractal(size, 1.7, 2), 9 * fractal(size, 1.7, 2)
    distance, _ = cKDTree(around).query(np.dstack([y + warp[0], x + warp[1]]).reshape(-1, 2), k=2)
    return (distance[:, 1] - distance[:, 0]).reshape(size, size)


def grain():
    size = 1024
    crack = 1 - np.clip(cells(size, 46) / 5.5, 0, 1)
    fine = 1 - np.clip(cells(size, 420) / 3, 0, 1)
    height = fractal(size, 1.55, 2) * .15 + fractal(size, .9, 24) * .06 - crack * .26 - fine * .06 + .55
    speckle = np.clip(.5 + .17 * fractal(size, .35, 90) + .10 * fractal(size, 1.3, 3), 0, 1)
    litter = np.clip(.5 + .20 * fractal(size, .75, 18) + .07 * fractal(size, 1.6, 2), 0, 1)
    data = np.dstack([speckle, np.clip(height, 0, 1), litter])
    return Image.fromarray((data * 255).astype('u1'))


atlas = Image.new('RGBA', (SIZE * 4, SIZE * 2))
for i, sprite in enumerate([conifer(True), conifer(False), broadleaf(True), broadleaf(False), crown(True), crown(False), bough(), tuft()]):
    atlas.paste(bleed(sprite), (i % 4 * SIZE, i // 4 * SIZE))
OUT.mkdir(parents=True, exist_ok=True)
atlas.save(OUT / 'plants.webp', quality=86, method=4, exact=True)
grain().save(OUT / 'grain.webp', quality=90, method=4)
