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

/** Where Big Ben stands, and how it is turned. */
export const CLOCK_TOWER = { lat: 51.500703, lon: -.124572, angle: -.12 }

/** The clock tower in Westminster, 96 m to the tip: ribbed stone, four dials, a belfry and an iron roof. */
export function clockTower(mesh, [x, y], angle, ground) {
  const STONE = [160, 146, 120], PALE = [184, 170, 143], DARK = [34, 32, 30], IRON_ROOF = [62, 67, 71], GOLD = [148, 118, 62], FACE = [216, 214, 204], INK = [24, 26, 34]
  const c = Math.cos(angle), s = Math.sin(angle), GRAIN = 4
  const place = (px, py) => [x + px * c - py * s, y + px * s + py * c]
  const turned = (nx, ny) => [nx * c - ny * s, nx * s + ny * c]
  mesh.family = 0
  /** An upright block on the tower's own axes. */
  const block = (px, py, a, b, low, high, colour, flag = GRAIN, lid = true) => {
    const corners = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([i, j]) => place(px + i, py + j)), sides = [[0, -1], [1, 0], [0, 1], [-1, 0]]
    corners.forEach((corner, i) => mesh.wall(corner, corners[(i + 1) % 4], ground + low, ground + high, ground, high, turned(...sides[i]), colour, 0, flag))
    if (lid) mesh.polygon(corners.map(point => [...point, ground + high]), colour, 0, { up: true })
  }
  const taper = (px, py, wide, top, low, high, colour) => {
    for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const edge = (half, z) => [-1, 1].map(side => [...place(px + nx * half - ny * half * side, py + ny * half + nx * half * side), ground + z])
      const [a, b] = edge(wide, low), [d, e] = edge(top, high)
      mesh.polygon(top > .05 ? [a, b, e, d] : [a, b, e], colour, 0, { away: [...place(px, py), 0] })
    }
  }
  // Every face is drawn once with a frame of its own: along the wall, up, and out of it.
  const faces = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([nx, ny]) => ({
    /** A thin block that stands out of the wall from `out` to `out + deep`. */
    rib: (along, wide, low, high, out, deep, colour, flag) => {
      const middle = out + deep / 2
      block(nx * middle - ny * along, ny * middle + nx * along, nx ? deep / 2 : wide / 2, nx ? wide / 2 : deep / 2, low, high, colour, flag)
    },
    flat: (points, out, colour) => mesh.polygon(points.map(([along, up]) => [...place(nx * out - ny * along, ny * out + nx * along), ground + up]), colour, 0, { away: [...place(0, 0), 0] }),
  }))
  block(0, 0, 5.5, 5.5, -3, 51, STONE)
  block(0, 0, 6.3, 6.3, -3, 4.2, STONE)
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    block(i * 5.4, j * 5.4, .85, .85, -3, 52, PALE)
    block(i * 6.35, j * 6.35, .55, .55, 62, 67.5, PALE)
    taper(i * 6.35, j * 6.35, .62, 0, 67.5, 71.5, PALE)
  }
  for (const face of faces) {
    for (let k = 0; k < 7; k++) face.rib(-4.2 + k * 1.4, .32, 4.2, 50.6, 5.5, .4, PALE)
    for (let level = 0; level < 7; level++) {
      const low = 5.4 + level * 6.5
      for (let k = 0; k < 6; k++) {
        const middle = -3.5 + k * 1.4, inner = k > 1 && k < 4
        // Two pairs of slits light the stairs. The other panels are blind.
        face.rib(middle, .56, low + .7, low + 4.6, 5.5, inner ? .12 : .06, inner ? DARK : [132, 119, 97], 0)
      }
      face.rib(0, 9.4, low + 5.4, low + 5.9, 5.5, .55, PALE)
    }
  }
  block(0, 0, 6.75, 6.75, 50.6, 51.6, PALE)
  block(0, 0, 6.2, 6.2, 51.6, 62, STONE)
  for (const face of faces) {
    const disc = (radius, out, colour) => face.flat(Array.from({ length: 36 }, (_, i) => [Math.sin(i * Math.PI / 18) * radius, 56.6 + Math.cos(i * Math.PI / 18) * radius]), out, colour)
    const hand = (turn, from, to, wide, out) => {
      const u = [Math.sin(turn), Math.cos(turn)], v = [u[1], -u[0]]
      face.flat([[from, -wide], [to, -wide * .5], [to, wide * .5], [from, wide]].map(([r, w]) => [u[0] * r + v[0] * w, 56.6 + u[1] * r + v[1] * w]), out, INK)
    }
    for (const side of [-1, 1]) {
      face.rib(side * 4.55, .5, 51.6, 62, 6.2, .5, PALE)
      face.rib(side * 5.6, .4, 51.6, 62, 6.2, .5, PALE)
      face.rib(0, 8.6, side < 0 ? 51.7 : 60.9, side < 0 ? 52.5 : 61.7, 6.2, .45, GOLD, 0)
    }
    disc(4.05, 6.35, GOLD)
    disc(3.78, 6.45, INK)
    disc(3.55, 6.55, FACE)
    for (let hour = 0; hour < 12; hour++) hand(hour * Math.PI / 6, 2.55, 3.3, .13, 6.65)
    hand(Math.PI * 2 * (10 + 9 / 60) / 12, -.5, 2.1, .22, 6.75)
    hand(Math.PI * 2 * 9 / 60, -.8, 3.2, .15, 6.8)
    // The belfry: tall openings between slim columns.
    for (let k = 0; k < 8; k++) face.rib(-5.25 + k * 1.5, .42, 63, 67, 4.9, 1.2, PALE)
    for (let row = 0; row < 3; row++) for (let k = 0; k < 4 - row; k++) face.rib((k - (3 - row) / 2) * 2.1, .5, 69.2 + row * 2.4, 70.4 + row * 2.4, 5.0 - row * .85, .7, GOLD, 0)
    for (let k = 0; k < 5; k++) face.rib(-2.2 + k * 1.1, .28, 77.4, 80.6, 1.9, .7, GOLD, 0)
  }
  block(0, 0, 7.05, 7.05, 62, 63, PALE)
  block(0, 0, 4.9, 4.9, 63, 67, DARK, 0)
  block(0, 0, 6.6, 6.6, 67, 67.9, PALE)
  taper(0, 0, 6.2, 2.9, 67.9, 76.8, IRON_ROOF)
  block(0, 0, 3.1, 3.1, 76.8, 77.4, GOLD, 0)
  block(0, 0, 1.9, 1.9, 77.4, 80.6, DARK, 0)
  block(0, 0, 3.0, 3.0, 80.6, 81.2, GOLD, 0)
  taper(0, 0, 2.9, .16, 81.2, 92.4, IRON_ROOF)
  block(0, 0, .5, .5, 91.4, 92.2, GOLD, 0)
  block(0, 0, .09, .09, 92.2, 96, GOLD, 0)
  return 96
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
