// Which public laser scans cover a spot, and how to turn their coordinates into metres around it.
import { degreeMetres } from '../live-ground/recipe.js'

const EARTH = 6378137

function within(ring, x, y) {
  let hit = false, px = ring[0], py = ring[1]
  let ax = px, ay = py
  const count = ring.length / 2
  for (let i = 1; i <= count; i++) {
    const bx = i < count ? ax + ring[i * 2] : px, by = i < count ? ay + ring[i * 2 + 1] : py
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
    ax = bx
    ay = by
  }
  return hit
}

/** The scans over a spot, best first. The outlines are rough, so the first may turn out to be empty there. */
export function sourcesAt({ bases, sources }, lat, lon) {
  return sources.filter(([,,,, rings]) => rings.some(ring => within(ring, lon * 100, lat * 100)))
    .map(([path, year, density, zone]) => ({ url: `${bases[path.startsWith('entwine/') ? 1 : 0]}${path}/`, year, density, zone }))
}

/** Transverse Mercator in a UTM zone, good to a few millimetres. */
export function utm(lat, lon, zone) {
  const f = 1 / 298.257222101, a = 6378137, n = f / (2 - f), k = .9996
  const A = a / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64)
  const alpha = [n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16, 13 * n ** 2 / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240]
  const phi = lat * Math.PI / 180, turn = (lon - (zone * 6 - 183)) * Math.PI / 180
  const e = 2 * Math.sqrt(n) / (1 + n)
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)))
  const xi = Math.atan2(t, Math.cos(turn)), eta = Math.atanh(Math.sin(turn) / Math.sqrt(1 + t * t))
  let x = eta, y = xi
  alpha.forEach((value, i) => {
    const j = 2 * (i + 1)
    x += value * Math.cos(j * xi) * Math.sinh(j * eta)
    y += value * Math.sin(j * xi) * Math.cosh(j * eta)
  })
  return [500000 + k * A * x, k * A * y]
}

export const mercator = (lat, lon) => [lon * Math.PI / 180 * EARTH, Math.asinh(Math.tan(lat * Math.PI / 180)) * EARTH]

/**
 * The scan's plane around a spot. at: the spot in scan units, unit: scan units in a metre, and
 * toMetres: metres east and north of the spot, in the same metres that the rest of the world uses.
 */
export function planeAt(lat, lon, zone) {
  const project = zone ? (a, b) => utm(a, b, zone) : mercator
  const step = .001, metres = degreeMetres(lat)
  const at = project(lat, lon)
  const [xe, ye] = project(lat, lon + step).map((value, i) => (value - at[i]) / (step * metres.east))
  const [xn, yn] = project(lat + step, lon).map((value, i) => (value - at[i]) / (step * metres.north))
  const size = xe * yn - xn * ye
  return {
    at, unit: Math.sqrt(size),
    toMetres: (x, y) => {
      const dx = x - at[0], dy = y - at[1]
      return [(dx * yn - dy * xn) / size, (dy * xe - dx * ye) / size]
    },
  }
}
