"""How much daylight reaches each corner of a car, and which corners nobody can see."""
import numpy as np
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

RAYS = 96


def directions():
    """Rays spread over the half sphere around +z, more of them near the middle, as light counts there."""
    k = np.arange(RAYS)
    r = np.sqrt((k + .5) / RAYS)
    a = k * 2.39996
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)


def daylight(points, normals, corners, faces, half):
    """The open share of the sky and street at every point. The ground under the car is dark."""
    caster = RayMeshIntersector(trimesh.Trimesh(corners, faces, process=False))
    x, y = half
    under = RayMeshIntersector(trimesh.Trimesh([[-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0]], [[0, 1, 2], [0, 2, 3]], process=False))
    n = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-6)
    side = np.where(np.abs(n[:, :1]) < .8, [[1., 0, 0]], [[0, 1., 0]])
    u = np.cross(n, side)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    v = np.cross(n, u)
    start = points + n * .003
    open_ = np.zeros(len(points))
    for d in directions():
        ray = u * d[0] + v * d[1] + n * d[2]
        hit = caster.intersects_any(start, ray)
        down = ray[:, 2] < -.01
        hit |= under.intersects_any(start, ray) & down
        open_ += ~hit
    return open_ / RAYS
