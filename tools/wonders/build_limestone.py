"""Makes the tiling limestone set (colour, normal, roughness) from noise, pits and cracks. Usage: build_limestone.py <out dir>"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
N = 1024
rng = np.random.default_rng(12)


def spectrum(power, lo=1, hi=512, seed=0, stretch=1.0):
    """Tileable noise with a chosen roughness."""
    fx, fy = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N * stretch)
    f = np.hypot(fx, fy); f[0, 0] = 1
    amp = f ** -power * (f >= lo) * (f <= hi)
    n = np.fft.ifft2(np.fft.fft2(np.random.default_rng(seed).normal(size=(N, N))) * amp).real
    return (n - n.mean()) / n.std()


def cells(count, seed):
    p = np.random.default_rng(seed).random((count, 2)) * N
    p = np.concatenate([p + [a * N, b * N] for a in (-1, 0, 1) for b in (-1, 0, 1)])
    y, x = np.mgrid[0:N, 0:N].astype(float)
    x += spectrum(1.8, 2, 200, seed + 1) * 9; y += spectrum(1.8, 2, 200, seed + 2) * 9
    d, _ = cKDTree(p).query(np.c_[x.ravel(), y.ravel()], k=2, workers=-1)
    return (d[:, 1] - d[:, 0]).reshape(N, N)


broad, grain, fine = spectrum(1.7, 2, 90, 1, 1.6), spectrum(1.1, 8, 400, 2), spectrum(.3, 60, 512, 3)
beds = spectrum(1.5, 3, 200, 4, 6.0)
pit = np.clip(spectrum(1.0, 18, 120, 5) - 1.25, 0, 1.2) + .8 * np.clip(spectrum(.8, 40, 200, 6) - 1.6, 0, 1)
crack = np.exp(-(cells(9, 7) / 2.2) ** 2) * np.clip(spectrum(1.6, 2, 20, 8) + .1, 0, 1)
chips = np.clip(1 - cells(60, 9) / 26, 0, 1) * np.clip(spectrum(1.5, 2, 30, 10) - .5, 0, 1)
h = broad * 3.2 + beds * 1.6 + grain * 1.1 + fine * .35 - pit * 7 - crack * 7 - chips * 2.5
dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2; dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / 2
n = np.dstack([-dx * .55, -dy * .55, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
cav = np.clip((gaussian_filter(h, 7, mode='wrap') - h) / 7, 0, 1)
iron = np.clip(spectrum(1.6, 2, 60, 11) - .35, 0, 1.4)[..., None]
col = np.array([.70, .615, .485]) * (1 + .055 * broad + .05 * grain + .035 * fine + .05 * beds)[..., None]
col = col * (1 - .10 * iron * np.array([.35, .8, 1.35])) * (1 - .55 * cav - .35 * np.clip(crack, 0, 1))[..., None]
grey = np.clip(spectrum(1.7, 2, 40, 13) - .5, 0, 1)[..., None]
col = col * (1 - .25 * grey) + .25 * grey * col.mean(2, keepdims=True) * .92
rough = np.clip(.84 + .06 * grain * .5 + .1 * cav - .05 * broad * .4, .5, 1)
save = lambda name, a: Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f'{sys.argv[1]}/{name}.jpg', quality=88)
save('limestone_color', col); save('limestone_normal', n * .5 + .5); save('limestone_rough', np.repeat(rough[..., None], 3, 2))
