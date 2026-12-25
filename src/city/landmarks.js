// Shapes that no footprint and height can describe.

const IRON = [122, 103, 82]
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)

/** Half the width of the Eiffel Tower and the width of each leg, at a height in metres. */
function outline(z) {
  const points = [[0, 62, 25], [57, 33.5, 15.5], [115, 18.5, 10.5], [160, 12.4, 9], [200, 9, 9], [276, 5, 5], [300, 3.2, 3.2]]
  const i = Math.max(1, points.findIndex(([height]) => height >= z))
  const [z0, w0, l0] = points[i - 1], [z1, w1, l1] = points[i]
  // The legs curve inwards more quickly near the ground.
  const t = ((z - z0) / (z1 - z0)) ** (z < 115 ? .82 : 1)
  return [w0 + (w1 - w0) * t, l0 + (l1 - l0) * t]
}

/** Open ironwork: four corner chords to a leg, cross-braced on every face. */
export function eiffelTower(mesh, [x, y], angle, ground) {
  const c = Math.cos(angle), s = Math.sin(angle)
  const at = ([px, py, pz]) => [x + px * c - py * s, y + px * s + py * c, ground + pz]
  const beam = (from, to, thick) => {
    const a = at(from), b = at(to)
    const d = [0, 1, 2].map(i => b[i] - a[i])
    const flat = Math.hypot(d[0], d[1]), length = Math.hypot(flat, d[2]) || 1
    const across = flat > .01 ? [-d[1] / flat, d[0] / flat, 0] : [1, 0, 0]
    const other = [d[1] * across[2] - d[2] * across[1], d[2] * across[0] - d[0] * across[2], d[0] * across[1] - d[1] * across[0]].map(value => value / length)
    for (const [side, face] of [[across, other], [other, across]]) {
      const shift = (p, sign) => p.map((value, i) => value + side[i] * thick / 2 * sign)
      const start = mesh.count
      const facing = face[2] < 0 ? face.map(value => -value) : face
      for (const point of [shift(a, -1), shift(a, 1), shift(b, 1), shift(b, -1)]) mesh.vertex(point, 0, 0, 0, 0, IRON, facing, 0, 3)
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
  }
  const stops = [0]
  while (stops.at(-1) < 276) stops.push(Math.min(276, stops.at(-1) + (stops.at(-1) < 115 ? 9.6 : 8.6)))
  const corner = (sx, sy, z) => {
    const [half, leg] = outline(z)
    return [[half, half], [half - leg, half], [half - leg, half - leg], [half, half - leg]].map(([px, py]) => [Math.max(0, px) * sx, Math.max(0, py) * sy, z])
  }
  for (let i = 1; i < stops.length; i++) {
    const z0 = stops[i - 1], z1 = stops[i]
    const thick = z0 < 57 ? 1.25 : z0 < 115 ? 1 : .7
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const low = corner(sx, sy, z0), high = corner(sx, sy, z1)
        // Above the second floor the inner faces meet, so only the outer ones are left to see.
        const faces = z0 > 190 ? [[0, 1], [3, 0]] : [[0, 1], [1, 2], [2, 3], [3, 0]]
        for (const k of z0 > 190 ? [0] : [0, 1, 2, 3]) beam(low[k], high[k], thick)
        for (const [a, b] of faces) {
          beam(low[a], high[b], thick * .55)
          beam(low[b], high[a], thick * .55)
          beam(high[a], high[b], thick * .6)
        }
      }
    }
  }
  const deck = (z, half, tall) => mesh.box([x, y], half, half, [c, s], ground + z, ground + z + tall, IRON, 0)
  const ring = (z, half, tall, wide) => {
    for (const [dx, dy, a, b] of [[0, 1, half, wide], [0, -1, half, wide], [1, 0, wide, half], [-1, 0, wide, half]]) {
      const [px, py] = at([dx * (half - wide), dy * (half - wide), 0])
      mesh.box([px, py], a, b, [c, s], ground + z, ground + z + tall, IRON, 0)
    }
  }
  ring(55, 36, 5, 8)
  deck(114, 20.5, 4)
  deck(276, 8.2, 3.5)
  deck(279.5, 5.2, 7)
  // The great arches under the first floor.
  for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let last
    for (let i = 0; i <= 18; i++) {
      const t = -1 + i / 9, z = 9 + 41 * Math.sqrt(Math.max(0, 1 - t * t))
      const [half] = outline(z), out = half - 1
      const point = r => [ux * out + uy * t * (37 + r), uy * out + ux * t * (37 + r), z + r]
      const now = [point(0), point(3.4)]
      if (last) {
        beam(last[0], now[0], .8)
        beam(last[1], now[1], .8)
        beam(last[0], now[1], .5)
      }
      last = now
    }
  }
  for (const side of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const [px, py] = at([side[0] * 49.5, side[1] * 49.5, 0])
    mesh.box([px, py], 14, 14, [c, s], ground - 3, ground + 2.4, [176, 166, 148], 0)
  }
  beam([0, 0, 286], [0, 0, 330], 1.6)
  return mix([0, 0, 0], [0, 0, 330], 1)[2]
}

/** A building that is all roof, like the pyramids at Giza. */
export const isPyramid = ({ roofShape, roofHeight, height, area, parent, rings, name }) =>
  !parent && !(rings?.length > 1) && roofShape === 'pyramidal' && (area > 900 && roofHeight >= height * .85 || area > 60 && /pyramid|هرم/i.test(name ?? ''))

/**
 * Sloping sides from every edge of the footprint to one point, in courses of worn stone. The sides
 * reach below the ground, so that no gap opens where it falls away. Returns the triangles in metres.
 */
export function stonePyramid(mesh, ring, low, base, height) {
  const [x, y] = [0, 1].map(axis => (Math.min(...ring.map(point => point[axis])) + Math.max(...ring.map(point => point[axis]))) / 2)
  const spread = 1 + (base - low) / height, foot = ring.map(([px, py]) => [x + (px - x) * spread, y + (py - y) * spread, low]), peak = [x, y, base + height]
  mesh.family = STONE_COURSES
  const triangles = foot.map((a, i) => {
    const b = foot[(i + 1) % foot.length], width = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const middle = [(a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y], side = [(b[1] - a[1]) / width, (a[0] - b[0]) / width]
    const run = middle[0] * side[0] + middle[1] * side[1], sign = run < 0 ? -1 : 1, tall = peak[2] - low, slope = Math.hypot(run, tall)
    const normal = [side[0] * sign * tall / slope, side[1] * sign * tall / slope, Math.abs(run) / slope], start = mesh.count
    const along = p => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / width
    for (const point of [a, b, peak]) mesh.vertex(point, along(point), point[2] - base, height, 0, [205, 178, 134], normal, 6)
    mesh.indices.push(start, start + 1, start + 2)
    return [a, b, peak]
  })
  mesh.family = 0
  return triangles
}

// The family of this surface in streetObject() of street-shaders.js.
const STONE_COURSES = 5

/** Curved and pointed tops, as rings of the footprint that shrink towards its middle. */
export const CURVES = {
  dome: Array.from({ length: 9 }, (_, i) => [Math.cos(i / 8 * Math.PI / 2), Math.sin(i / 8 * Math.PI / 2)]),
  onion: [[1, 0], [1.13, .10], [1.17, .22], [1.08, .37], [.84, .54], [.52, .69], [.24, .82], [.09, .92], [0, 1]],
  cone: [[1, 0], [0, 1]],
  pyramidal: [[1, 0], [0, 1]],
}
