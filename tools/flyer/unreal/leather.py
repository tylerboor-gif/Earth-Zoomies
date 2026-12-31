"""Paints out the single triangles that the boots' picture carries, and makes the leather darker and less orange.

  python3 tools/flyer/unreal/leather.py T_Flyer_Shoes_BC.png T_Flyer_Shoes_N.png     changes the first picture in place; run it once
"""
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

path, relief = sys.argv[1:]
paint = (np.asarray(Image.open(path).convert('RGB')) / 255.) ** 2.2
soft = np.stack([ndimage.gaussian_filter(paint[..., c], 26) for c in range(3)], -1)
grey = soft @ [.3, .59, .11]
soft = (soft * .75 + grey[..., None] * .25) * [.86, .78, .74]
# Creases and scuffs, from the leather's own relief, and the large worn patches.
tilt = np.asarray(Image.open(relief).convert('RGB'))[..., :2] / 127.5 - 1
fine = tilt.sum(2) - ndimage.gaussian_filter(tilt.sum(2), 12)
worn = ndimage.gaussian_filter(np.random.default_rng(4).standard_normal(grey.shape), 45)
soft *= (1 + .55 * np.clip(fine, -.6, .6) + .16 * worn / worn.std())[..., None]
Image.fromarray((np.clip(soft, 0, 1) ** (1 / 2.2) * 255).round().astype(np.uint8)).save(path)
