"""Packs the four materials that homes wear. Run with the folder that holds the Poly Haven 1k PNG maps.

Red and green hold the slope of the surface, blue its tone around an average of one half, and
alpha the height (brick: how much of the spot is brick rather than mortar).
Brick and shingle are laid here course by course at their true size, with grain from photographs.
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

photos = sys.argv[1]
out = sys.argv[2]
N = 1024
rng = np.random.default_rng(7)


def load(name, size=N):
    image = Image.open(f'{photos}/{name}.png')
    data = np.asarray(image).astype(float)
    if data.ndim == 3:
        data = data[..., :3]
    data = data / (65535 if data.max() > 255 else 255)
    if data.shape[0] != size:
        step = data.shape[0] // size
        data = data[:size * step, :size * step].reshape(size, step, size, step, -1).mean((1, 3)).squeeze()
    return data


def grain(name, blur):
    """The fine speckle of a photograph, without its large shapes."""
    grey = load(name).mean(-1)
    fine = grey - gaussian_filter(grey, blur, mode='wrap')
    return np.clip(fine / fine.std(), -3, 3)


def slopes(height, metres):
    """Height in metres to the two slopes. The picture's first row is the top."""
    cell_x, cell_y = metres[0] / height.shape[1], metres[1] / height.shape[0]
    sx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2 / cell_x
    sy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / 2 / cell_y
    return sx, sy


def save(name, sx, sy, tone, alpha, quality=82):
    length = np.sqrt(1 + sx * sx + sy * sy)
    data = np.stack([.5 - sx / length * .5, .5 - sy / length * .5, tone, alpha], -1)
    data = (np.clip(data, 0, 1) * 255 + .5).astype(np.uint8)
    # A clear spot must keep its other three numbers.
    Image.fromarray(data, 'RGBA').save(f'{out}/{name}.webp', quality=quality, alpha_quality=70, method=6, exact=True)


def brick():
    metres = (2.032, 1.6256)  # ten bricks of 203 mm and 24 courses of 67.7 mm, mortar included
    y, x = np.mgrid[0:N, 0:N] + .5
    course = np.floor(y / N * 24).astype(int)
    in_y = (y / N * 24 - course) * 67.7
    shifted = x / N * 10 + (course % 2) * .5
    number = np.floor(shifted).astype(int) % 10
    in_x = (shifted - np.floor(shifted)) * 203.2
    pick = lambda spread: rng.normal(0, spread, (24, 10))[course, number]
    wobble = gaussian_filter(rng.normal(0, 1, (N, N)), 6, mode='wrap')
    wobble /= wobble.std()
    joint = 4.6 + pick(.5) + wobble * .45
    edge = np.minimum(np.minimum(in_x, 203.2 - in_x) - joint, np.minimum(in_y, 67.7 - in_y) - joint)
    solid = np.clip(edge / 2.2 + .5, 0, 1)
    speckle = grain('white_stucco_02_Diffuse', 5)
    height = .006 * np.clip(edge / 5 + .2, 0, 1) ** .6 + solid * (speckle * .00022 + pick(.0006))
    height = gaussian_filter(height, .7, mode='wrap')
    flash = rng.random((24, 10))
    tone = .5 * (1 + pick(.10) - .22 * (flash < .07)[course, number] + .055 * speckle * solid + .025 * wobble)
    tone = tone * solid + .5 * (1 + .04 * speckle) * (1 - solid)
    save('brick', *slopes(height, metres), tone, solid)


def shingle():
    size, rows = 2.0, 14  # courses of 143 mm
    y, x = np.mgrid[0:N, 0:N] + .5
    row = np.floor(y / N * rows).astype(int)
    down = y / N * rows - row  # 0 at the top of a course, 1 at its lower edge
    height, tone = np.zeros((N, N)), np.zeros((N, N))
    for r in range(rows):
        cuts = [0.0]
        while cuts[-1] < 1:
            cuts.append(cuts[-1] + rng.uniform(.045, .15))
        cuts = np.array(cuts[:-1]) / 1.0
        cuts = (cuts / cuts[-1] * (1 - rng.uniform(.05, .1))) if cuts[-1] > .95 else cuts
        offset = rng.random()
        line = (x[0] / N + offset) % 1
        tab = np.searchsorted(cuts, line, side='right') - 1
        shade = rng.normal(0, .075, len(cuts))
        thick = np.arange(len(cuts)) % 2 * 1.0
        level, colour = thick[tab], shade[tab] + thick[tab] * .05
        here = row == r
        height[here] = (np.broadcast_to(level, (N, N)))[here]
        tone[here] = (np.broadcast_to(colour, (N, N)))[here]
    granule = np.clip(rng.normal(0, 1, (N, N)) * .55 + grain('white_stucco_02_Diffuse', 3) * .5, -2.5, 2.5)
    blotch = gaussian_filter(rng.normal(0, 1, (N, N)), 26, mode='wrap')
    blotch /= blotch.std()
    # Each course is thickest at its lower edge, and drops from there onto the next one.
    solid = (.0035 * height + .0045) * (.35 + .65 * down) + granule * .0002
    solid = gaussian_filter(solid, .6, mode='wrap')
    # The gaps between the tabs show the darker sheet behind, and the course above keeps its first centimetre dim.
    tone = .5 * (1 + tone + .09 * granule + .035 * blotch - .17 * (1 - height) * (down > .12) - .34 * np.clip(1 - down / .11, 0, 1))
    save('shingle', *slopes(solid, (size, size)), tone, height * .5 + down * .5)


def photographed(name, source, size, relief, metres, tone_power=1.0):
    colour = load(f'{source}_Diffuse', size)
    grey = colour @ np.array([.3, .59, .11])
    normal = load(f'{source}_nor_gl', size) * 2 - 1
    wide = gaussian_filter(grey, size / 6, mode='wrap')
    tone = .5 * (grey / wide) ** tone_power
    height = load(f'{source}_Displacement', size).squeeze()
    height = (height - height.min()) / (height.max() - height.min())
    z = np.maximum(.2, normal[..., 2])
    save(name, -normal[..., 0] / z * relief, -normal[..., 1] / z * relief, tone, height)


brick()
shingle()
photographed('stone', 'rock_wall_04', 1024, 1.0, 2.27)
photographed('stucco', 'white_stucco_02', 512, 1.0, 2.0)
