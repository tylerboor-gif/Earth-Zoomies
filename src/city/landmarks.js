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

/** The Parthenon. The map knows every single column, but their tops come to nothing without a temple around them. */
export const PARTHENON = { lat: 37.971503, lon: 23.726613, angle: .226 }

export function parthenon(mesh, [x, y], angle, ground) {
  const MARBLE = [198, 184, 156], WORN = [180, 164, 134], c = Math.cos(angle), s = Math.sin(angle), HALF = [34.75, 15.45], TOP = 1.6, TALL = 10.4
  const place = (px, py) => [x + px * c - py * s, y + px * s + py * c]
  mesh.family = 0
  const block = (px, py, a, b, low, high, colour) => {
    const corners = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([i, j]) => place(px + i, py + j)), sides = [[0, -1], [1, 0], [0, 1], [-1, 0]]
    corners.forEach((corner, i) => {
      const [nx, ny] = sides[i]
      mesh.wall(corner, corners[(i + 1) % 4], ground + low, ground + high, ground, high, [nx * c - ny * s, nx * s + ny * c], colour, 0, 4)
    })
    mesh.polygon(corners.map(point => [...point, ground + high]), colour, 0, { up: true })
    // Seen from between the columns, the beams have an underside.
    if (low > 5) mesh.polygon(corners.map(point => [...point, ground + low]).reverse(), colour, 0)
  }
  for (let step = 0; step < 3; step++) block(0, 0, HALF[0] + 1.4 - step * .7, HALF[1] + 1.4 - step * .7, step ? step * .53 : -14, TOP - 1.06 + step * .53, WORN)
  const column = (px, py, tall) => {
    const SIDES = 10, at = (k, radius, z) => [...place(px + Math.cos(k / SIDES * 2 * Math.PI) * radius, py + Math.sin(k / SIDES * 2 * Math.PI) * radius), ground + z]
    for (let k = 0; k < SIDES; k++) mesh.polygon([at(k, .96, TOP), at(k + 1, .96, TOP), at(k + 1, .74, TOP + tall - .8), at(k, .74, TOP + tall - .8)], k % 2 ? MARBLE : WORN, 0, { away: [...place(px, py), 0] })
    if (tall === TALL) block(px, py, 1.05, 1.05, TOP + TALL - .8, TOP + TALL, MARBLE)
    else mesh.polygon(Array.from({ length: SIDES }, (_, k) => at(k, .74, TOP + tall - .8)), WORN, 0, { up: true })
  }
  const inner = [HALF[0] - 1.1, HALF[1] - 1.1]
  for (let k = 0; k < 17; k++) for (const side of [-1, 1]) column((k / 8 - 1) * inner[0], side * inner[1], side < 0 && k > 7 && k < 10 ? 5 + k * .4 : TALL)
  for (let k = 1; k < 7; k++) for (const side of [-1, 1]) {
    column(side * inner[0], (k / 3.5 - 1) * inner[1], TALL)
    if (k > 0 && k < 7) column(side * (inner[0] - 5.2), (k / 3.5 - 1) * inner[1] * .8, TALL)
  }
  const beam = TOP + TALL
  for (const side of [-1, 1]) {
    block(side * inner[0], 0, 1, HALF[1] - .1, beam, beam + 2.7, MARBLE)
    block(side * inner[0], 0, 1.7, HALF[1] + .6, beam + 2.7, beam + 3.3, WORN)
    // What is left of the gables: a low slope from the corners, broken in the middle.
    for (const half of [-1, 1]) {
      const reach = half * side > 0 ? 5.5 : 10
      const points = z => [[side * inner[0] + z, half * (HALF[1] + .4), beam + 3.3], [side * inner[0] + z, half * (HALF[1] + .4 - reach), beam + 3.3], [side * inner[0] + z, half * (HALF[1] + .4 - reach), beam + 3.3 + reach * .24]]
      for (const z of [-.8, .8]) mesh.polygon(points(z).map(([px, py, up]) => [...place(px, py), ground + up]), MARBLE, 0, { away: [...place(side * inner[0], 0), 0] })
      const [a, b] = [points(-.8), points(.8)]
      mesh.polygon([a[0], b[0], b[2], a[2]].map(([px, py, up]) => [...place(px, py), ground + up]), WORN, 0, { up: true })
    }
  }
  block(0, inner[1], HALF[0] - .1, 1, beam, beam + 2.7, MARBLE)
  for (const side of [-1, 1]) block(side * (HALF[0] * .56), -inner[1], HALF[0] * .43, 1, beam, beam + 2.7, MARBLE)
  // The walls of the room inside, higher in the west.
  for (const side of [-1, 1]) {
    block(-12, side * 9.6, 11, .6, TOP, TOP + 7.6, WORN)
    block(12, side * 9.6, 12, .6, TOP, TOP + 3.4, WORN)
  }
  block(-22.5, 6.2, .7, 3.4, TOP, TOP + 9.6, WORN)
  block(-22.5, -6.2, .7, 3.4, TOP, TOP + 9.6, WORN)
  return TOP
}

/** The Sydney Opera House: where it stands, and which way its halls point (clockwise from north). */
export const OPERA_HOUSE = { lat: -33.8572, lon: 151.2151 }

// Each sail as [east, north] of its foot, bearing it opens to, length, half width, height above the podium.
// Two halls side by side and the small restaurant behind them. The outlines follow the mapped ones.
const SAILS = [
  [-11, 5, 1, 50, 25, 50], [-9, 40, 1, 40, 23, 40], [-9, 67, 1, 30, 20, 27], [-12, 6, 181, 30, 21, 26],
  [38, 1, 17, 42, 20, 40], [45, 27, 17, 33, 18, 31], [51, 47, 17, 25, 15, 21], [37, 1, 197, 25, 17, 21],
  [-41, -42, 13, 20, 10, 17], [-41, -43, 193, 15, 9, 12],
]
const PODIUM = [[-37.5, 95], [-20, 99.5], [-1, 99.5], [18, 93], [20.5, 75], [18.5, 60], [23, 58], [38, 78], [57, 74], [73, 63], [66, 34], [57, 21], [37, -61], [27.5, -59], [22, -81], [-62.5, -61], [-39, 40], [-41, 57]]

export function operaHouse(mesh, [x, y], ground) {
  const TILE = [226, 223, 212], RIB = [182, 172, 154], GRANITE = [124, 108, 97], GLASS = [58, 74, 82], base = ground + 11
  mesh.family = 0
  PODIUM.forEach((a, i) => {
    const b = PODIUM[(i + 1) % PODIUM.length], width = Math.hypot(b[0] - a[0], b[1] - a[1])
    mesh.wall([x + a[0], y + a[1]], [x + b[0], y + b[1]], ground - 6, base, ground, base - ground, [(a[1] - b[1]) / width, (b[0] - a[0]) / width], GRANITE, 0, 4)
  })
  // The podium folds inwards between the halls, so it is laid as a fan of two parts.
  const lid = points => mesh.polygon(points.map(([px, py]) => [x + px, y + py, base]), GRANITE, 0, { up: true })
  lid([[-20, 40], ...PODIUM.slice(0, 7), [23, 40]])
  lid([[23, 58], ...PODIUM.slice(7, 12), [23, 21]])
  lid([PODIUM[15], PODIUM[16], [-20, 40], [23, 40], [23, 21], ...PODIUM.slice(11, 15)])
  lid([PODIUM[16], PODIUM[17], PODIUM[0], [-20, 40]])
  // The broad stairs up from the south.
  for (let k = 0; k < 9; k++) mesh.box([x - 21 - k * .55, y - 73 - k * 2.2], 41, 1.2, [Math.cos(-.23), Math.sin(-.23)], ground - 2, base - (k + 1) * 1.15, GRANITE, 0)

  for (const [east, north, bearing, length, half, tall] of SAILS) {
    const c = Math.cos(bearing * Math.PI / 180), s = Math.sin(bearing * Math.PI / 180)
    const at = (across, along, up) => [x + east + across * c + along * s, y + north - across * s + along * c, base + up]
    // The ridge climbs like a sail and leans out over the glass. The ribs fan out from one foot on either side.
    const ROWS = 12, COLUMNS = 9
    const ridge = t => [-length * .30 + length * (1 - Math.cos(t * Math.PI / 2 * 1.02)) * 1.02, tall * Math.sin(t * Math.PI / 2)]
    const point = (side, t, u) => {
      const [along, up] = ridge(t), foot = length * (.04 + .16 * t), bulge = Math.sin(u * Math.PI / 2)
      return at(side * half * bulge * (.30 + .70 * Math.sin(Math.min(1, .18 + t) * Math.PI / 2)), along + (foot - along) * (1 - Math.cos(u * Math.PI / 2)), up * Math.cos(u * Math.PI / 2))
    }
    for (const side of [-1, 1]) {
      const grid = Array.from({ length: ROWS + 1 }, (_, i) => Array.from({ length: COLUMNS + 1 }, (_, j) => point(side, i / ROWS, j / COLUMNS)))
      const first = mesh.count
      const lift = (a, b) => a.map((value, k) => value - b[k])
      grid.forEach((row, i) => row.forEach((p, j) => {
        const u = lift(grid[Math.min(ROWS, i + 1)][Math.min(j, COLUMNS - 1)], grid[Math.max(0, i - 1)][Math.min(j, COLUMNS - 1)]), v = lift(grid[Math.max(i, 1)][Math.min(COLUMNS, j + 1)], grid[Math.max(i, 1)][Math.max(0, j - 1)])
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        const size = Math.hypot(...n) || 1, out = n[0] * side * c - n[1] * side * s + n[2] * .6 < 0 ? -1 : 1
        n = n.map(value => value / size * out)
        // Every other rib is a shade darker, as the two kinds of tile are.
        mesh.vertex(p, 0, 0, 0, 0, i % 2 ? TILE : TILE.map(value => value - 9), n, 0)
      }))
      for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLUMNS; j++) {
        const a = first + i * (COLUMNS + 1) + j, b = a + COLUMNS + 1
        mesh.indices.push(a, a + 1, b + 1, a, b + 1, b)
      }
      // The concrete rim, and the glass wall that hangs behind it.
      const rim = grid[ROWS], back = grid[ROWS].map((p, j) => at(...[side * half * Math.sin(j / COLUMNS * Math.PI / 2) * .9, ridge(1)[0] * .62 + length * .06, tall * Math.cos(j / COLUMNS * Math.PI / 2) * .84]))
      for (let j = 0; j < COLUMNS; j++) {
        mesh.polygon([rim[j], rim[j + 1], back[j + 1], back[j]], RIB, 0, { away: at(0, length * 2, tall) })
        mesh.polygon([back[j], back[j + 1], at(0, ridge(1)[0] * .62 + length * .06, 0)], GLASS, 0, { away: at(0, -length, tall / 3) })
      }
    }
  }
  return base - ground + 50
}

/** A building that is all roof, like the pyramids at Giza. */
export const isPyramid = ({ roofShape, roofHeight, height, area, parent, rings, name }) =>
  !parent && !(rings?.length > 1) && roofShape === 'pyramidal' && (area > 900 && roofHeight >= height * .85 || area > 60 && /pyramid|هرم/i.test(name ?? ''))

/**
 * Sloping sides from every edge of the footprint to one point, in courses of worn stone. The sides
 * reach below the ground, so that no gap opens where it falls away. Or in panes of glass, like the
 * one in front of the Louvre. Returns the triangles in metres.
 */
export function stonePyramid(mesh, ring, low, base, height, glass = false) {
  const [x, y] = [0, 1].map(axis => (Math.min(...ring.map(point => point[axis])) + Math.max(...ring.map(point => point[axis]))) / 2)
  const spread = 1 + (base - low) / height, foot = ring.map(([px, py]) => [x + (px - x) * spread, y + (py - y) * spread, low]), peak = [x, y, base + height]
  mesh.family = glass ? 0 : STONE_COURSES
  const triangles = foot.map((a, i) => {
    const b = foot[(i + 1) % foot.length], width = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const middle = [(a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y], side = [(b[1] - a[1]) / width, (a[0] - b[0]) / width]
    const run = middle[0] * side[0] + middle[1] * side[1], sign = run < 0 ? -1 : 1, tall = peak[2] - low, slope = Math.hypot(run, tall)
    const normal = [side[0] * sign * tall / slope, side[1] * sign * tall / slope, Math.abs(run) / slope], start = mesh.count
    const along = p => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / width
    for (const point of [a, b, peak]) mesh.vertex(point, along(point), point[2] - base, height, 0, glass ? [196, 212, 212] : [205, 178, 134], normal, glass ? PANES : 6)
    mesh.indices.push(start, start + 1, start + 2)
    return [a, b, peak]
  })
  mesh.family = 0
  return triangles
}

// The family of this surface in streetObject() of street-shaders.js.
const STONE_COURSES = 5
// The glass roof of a greenhouse.
const PANES = 24

/** Curved and pointed tops, as rings of the footprint that shrink towards its middle. */
export const CURVES = {
  dome: Array.from({ length: 9 }, (_, i) => [Math.cos(i / 8 * Math.PI / 2), Math.sin(i / 8 * Math.PI / 2)]),
  onion: [[1, 0], [1.13, .10], [1.17, .22], [1.08, .37], [.84, .54], [.52, .69], [.24, .82], [.09, .92], [0, 1]],
  cone: [[1, 0], [0, 1]],
  pyramidal: [[1, 0], [0, 1]],
}
