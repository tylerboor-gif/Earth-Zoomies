"""Reads the CC0 MakeHuman data in the npm package ara3d-data 1.4.0."""
import gzip
import json
import struct

import numpy as np

KINDS = {'Uint32Array': np.uint32, 'Uint16Array': np.uint16, 'Uint8Array': np.uint8, 'Int16Array': np.int16,
         'Int32Array': np.int32, 'Int8Array': np.int8, 'Float32Array': np.float32}


def read_pack(path):
    data = gzip.open(path).read()
    size = struct.unpack('<I', data[4:8])[0]
    head = json.loads(data[8:8 + size])
    start = 8 + size + (-(8 + size)) % 4
    arrays = {a['name']: np.frombuffer(data, KINDS[a['type']], a['length'], start + a['offset']) for a in head['arrays']}
    return head['meta'], arrays


def faces(arrays):
    """Polygons as lists of (vertex, uv) index arrays."""
    ends = np.cumsum(arrays['faceSizes'])
    return np.split(arrays['faceVerts'], ends[:-1]), np.split(arrays['faceUVs'], ends[:-1])


class Human:
    def __init__(self, folder):
        self.folder = folder
        self.meta, self.base = read_pack(f'{folder}/base.pack')
        self.target_meta, self.targets = read_pack(f'{folder}/targets.pack')
        self.positions = self.base['positions'].reshape(-1, 3).astype(np.float64)
        self.uvs = self.base['uvs'].reshape(-1, 2).astype(np.float64)
        self.quads = self.base['faceVerts'].reshape(-1, 4).astype(int)
        self.quad_uvs = self.base['faceUVs'].reshape(-1, 4).astype(int)
        self.regions = self.base['regions']

    def target(self, name):
        start, count, scale = self.target_meta['targets'][name]
        part = slice(start, start + count)
        # Every column is a running sum that wraps at 16 bits.
        axes = [np.cumsum(self.targets[f'{a}lo'][part].astype(int) | self.targets[f'{a}hi'][part].astype(int) << 8)
                .astype(np.uint16).astype(np.int16) * scale for a in 'xyz']
        return np.cumsum(self.targets['idx'][part].astype(int)), np.stack(axes, 1)

    def shape(self, recipe):
        """The base mesh in metres, y up, facing +z, after adding {target: amount}."""
        result = self.positions.copy()
        for name, amount in recipe.items():
            index, delta = self.target(name)
            result[index] += delta * amount
        return result / 10

    def joint(self, shaped, name):
        return shaped[self.meta['joints'][name]].mean(0)

    def weights(self):
        """Dense vertex weights and the bone names they belong to."""
        names = [b['name'] for b in self.meta['bones']]
        dense = np.zeros((len(self.positions), len(names)))
        offsets = self.base['wOff'].astype(int)
        row = np.repeat(np.arange(len(self.positions)), np.diff(offsets))
        dense[row, self.base['wBone']] = self.base['wVal']
        return dense, names

    def fit(self, name, shaped):
        """Vertices, polygons, polygon uvs and uvs of a proxy (eyes, brows...) on a shaped body."""
        meta, a = read_pack(f'{self.folder}/proxies/{name}.pack')
        refs, w, offsets = [a[k].reshape(-1, 3) for k in ('refs', 'weights', 'offsets')]
        scale = np.array([abs(shaped[i, axis] - shaped[j, axis]) * 10 / size if size else 1
                          for axis, (i, j, size) in enumerate(meta['scale'])]) / 10
        v = (shaped[refs] * w[..., None]).sum(1) + offsets * scale
        polygons, polygon_uvs = faces(a)
        return v, polygons, polygon_uvs, a['uvs'].reshape(-1, 2), meta
