"""Narrows the jacket's stitches where the painting is stretched, which showed as thick orange marks in the sun.

  python3 tools/flyer/unreal/stitches.py T_Flyer_Jacket_BC.png     changes the picture in place; a second run changes nothing much
"""
import sys

import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.morphology import disk, skeletonize

HALF = 4  # pixels from the middle of a seam to its edge, at 4096

path = sys.argv[1]
picture = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
thread = picture[..., 0] - picture[..., 2] > 0
seams = ndimage.binary_closing(np.pad(picture[..., 0] - picture[..., 2] > 15, 16), disk(7))[16:-16, 16:-16]
away = ndimage.distance_transform_edt(~skeletonize(seams))
near = ndimage.binary_dilation(thread, iterations=3)
wide = near & (away > HALF)
# Denim from around the seam in place of what is taken away.
bare = (~near).astype(np.float32)
share = ndimage.gaussian_filter(bare, 12)
denim = np.stack([ndimage.gaussian_filter(picture[..., c] * bare, 12) for c in range(3)], -1) / np.maximum(share, 1e-4)[..., None]
keep = 1 - ndimage.gaussian_filter((wide & (share > .001)).astype(np.float32), .8)[..., None]
Image.fromarray((picture * keep + denim * (1 - keep)).round().clip(0, 255).astype(np.uint8)).save(path)
print(f'{wide.mean():.2%} of the picture painted over')
