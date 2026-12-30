"""python3 tools/flyer/unreal/pictures.py <bake folder> <out folder>
Turns the raw bakes into PNG textures: T_Flyer_<Part>_<BC|N|ORM>.png."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

here = Path(__file__).parent
raw, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
jobs = json.loads((here / 'jobs.json').read_text())
SUFFIX = dict(color='BC', normal='N', surface='ORM')


def load(name, step, size):
    return np.fromfile(raw / f'{name}.{step}.rgba', np.uint8).reshape(size, size, 4)


def fill(a):
    """Carry the nearest painted pixel into the empty ones, so edges do not bleed."""
    near = distance_transform_edt(a[..., 3] == 0, return_distances=False, return_indices=True)
    return a[..., :3][near[0], near[1]]


for job in jobs:
    name, size = job['as'], job['size']
    if name == 'hands':
        continue
    for step in job.get('passes', SUFFIX):
        if step == 'alpha':
            continue
        a = load(name, step, size)
        if name == 'skin':  # the hands share the body's picture
            hands = load('hands', step, size)
            a = np.where((a[..., 3:] == 0) & (hands[..., 3:] > 0), hands, a)
        flat = fill(a)
        if 'alpha' in job.get('passes', ()):
            cover = fill(load(name, 'alpha', size))[..., :1]
            flat = np.concatenate([flat, cover], 2)
        Image.fromarray(flat).save(out / f'T_Flyer_{name.capitalize()}_{SUFFIX[step]}.png')
        print(name, step, f'{(a[..., 3] > 0).mean():.2f} covered')
