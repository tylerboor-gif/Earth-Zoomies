"""Small signed-distance toolkit used to sculpt the wonder models."""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates


class Grid:
    def __init__(self, lo, hi, step):
        self.lo, self.step = np.array(lo, float), step
        self.n = np.ceil((np.array(hi) - self.lo) / step).astype(int) + 1
        ax = [np.float32(self.lo[i] + step * np.arange(self.n[i])) for i in range(3)]
        self.x, self.y, self.z = ax[0][:, None, None], ax[1][None, :, None], ax[2][None, None, :]

    def full(self, value=1e3):
        return np.full(self.n, value, np.float32)

    def mesh(self, d):
        from skimage.measure import marching_cubes
        d = np.pad(d[1:-1, 1:-1, 1:-1], 1, constant_values=self.step)  # keep the surface closed at the edges
        v, f, _, _ = marching_cubes(d, 0.0)
        v = v * self.step + self.lo
        if np.einsum('ij,ij->', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])) < 0:
            f = f[:, ::-1]
        return v, f


def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def ellipsoid(g, c, r):
    q = np.sqrt(((g.x - c[0]) / r[0]) ** 2 + ((g.y - c[1]) / r[1]) ** 2 + ((g.z - c[2]) / r[2]) ** 2)
    return (q - 1) * min(r)


def cone(g, a, b, ra, rb, flat=(1, 1, 1)):
    """Capsule from a to b with changing radius; flat squashes the cross-section."""
    a, b, s = np.array(a, float), np.array(b, float), np.array(flat, float)
    A, B = a / s, b / s
    d = B - A
    px, py, pz = g.x / s[0] - A[0], g.y / s[1] - A[1], g.z / s[2] - A[2]
    t = np.clip((px * d[0] + py * d[1] + pz * d[2]) / d.dot(d), 0, 1)
    return (np.sqrt((px - t * d[0]) ** 2 + (py - t * d[1]) ** 2 + (pz - t * d[2]) ** 2) - (ra + (rb - ra) * t)) * s.min()


def box(g, c, h, r=.3):
    q = [abs(p - c[i]) - (h[i] - r) for i, p in enumerate((g.x, g.y, g.z))]
    out = np.sqrt(sum(np.maximum(v, 0) ** 2 for v in q))
    return out + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r


_noise = {}


def noise3(p, freq, seed=0):
    """Smooth tiling value noise in about [-1, 1], sampled at points p (N, 3)."""
    if seed not in _noise:
        n = np.random.default_rng(seed).normal(size=(64, 64, 64)).astype(np.float32)
        n = gaussian_filter(n, .7, mode='wrap')
        _noise[seed] = n / (n.std() * 2.2)
    q = (np.asarray(p) * freq).T % 64
    return map_coordinates(_noise[seed], q, order=1, mode='grid-wrap')


def fbm(p, freq, octaves=4, seed=0, gain=.5):
    out, amp = 0, 1
    for o in range(octaves):
        out = out + amp * noise3(np.asarray(p) + 17.3 * o, freq * 2 ** o, seed + o % 3)
        amp *= gain
    return out


def mesh_sdf(g, v, tri, normals, reach=.8):
    """Signed distance to a triangle mesh that may have open eyes, a mouth bag and a cut neck.
    Close to the skin the surface normal gives the sign; deeper down a sealed flood fill does."""
    from scipy.ndimage import binary_dilation, binary_erosion, label
    from scipy.spatial import cKDTree
    a, b, c = v[tri[:, 0]], v[tri[:, 1]], v[tri[:, 2]]
    na, nb, nc = normals[tri[:, 0]], normals[tri[:, 1]], normals[tri[:, 2]]
    size = np.maximum.reduce([np.linalg.norm(a - b, axis=1), np.linalg.norm(b - c, axis=1), np.linalg.norm(c - a, axis=1)])
    div = np.ceil(size / (g.step * .4)).astype(int)
    P, N = [], []
    for k in np.unique(div):
        s = div == k
        for i in range(k + 1):
            for j in range(k + 1 - i):
                P.append((a[s] * i + b[s] * j + c[s] * (k - i - j)) / k)
                N.append((na[s] * i + nb[s] * j + nc[s] * (k - i - j)) / k)
    P, N = np.concatenate(P), np.concatenate(N)
    ij = np.round((P - g.lo) / g.step).astype(int)
    shell = np.zeros(g.n, bool)
    shell[tuple(ij[((ij >= 0) & (ij < g.n)).all(1)].T)] = True
    lab, _ = label(~binary_dilation(shell, iterations=2))
    solid = binary_erosion(lab != lab[0, -1, 0], iterations=2, border_value=1)
    deep = binary_erosion(solid, iterations=2, border_value=1)
    d = np.where(solid, -reach, reach).astype(np.float32)
    near = np.argwhere(binary_dilation(shell, iterations=int(reach / g.step / 1.8)))
    q = near * g.step + g.lo
    dist, k = cKDTree(P).query(q, k=6, workers=-1)
    w = 1 / (dist + 1e-3)
    n = (N[k] * w[..., None]).sum(1); p = (P[k] * w[..., None]).sum(1); W = w.sum(1)[:, None]
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    plane = ((q - p / W) * n).sum(1)
    inside = deep[tuple(near.T)]
    signed = np.where(np.abs(plane) < 2 * g.step, plane, np.copysign(dist[:, 0], plane))
    d[tuple(near.T)] = np.where(inside, -np.maximum(dist[:, 0], g.step), signed)
    return d
