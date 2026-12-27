import { ASHLAR, ASPHALT, BALUSTERS, CAST, LAMP, LIMESTONE, SLABS, STEEL, TURF } from './solid.js'
import { DECK } from './front.js'

// The banks: paving at two levels, walls into the water, and the street that runs under the street.
export const STONE = [196, 186, 164], CONCRETE = [168, 163, 152], PALE = [206, 199, 182]
const PAVING = [176, 170, 158], QUAY_PAVING = [170, 160, 145], TAR = [92, 90, 86], IRON = [44, 47, 46]
const LAWN = [92, 112, 58]
/** Quays higher than this over the water are planted banks. */
export const GREEN = 2.9
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)

/** A stone balustrade, or a plain parapet from further away. */
export function balustrade(mesh, a, b, za, zb, out, colour = STONE) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const at = (s, off, z) => [a[0] + dir[0] * s + out[0] * off, a[1] + dir[1] * s + out[1] * off, za + (zb - za) * s / long + z]
  mesh.beam(at(0, -.2, .99), at(long, -.2, .99), .40, .18, LIMESTONE, colour)
  mesh.beam(at(0, -.2, .12), at(long, -.2, .12), .36, .24, LIMESTONE, colour)
  const bays = Math.max(1, Math.round(long / 3))
  for (let k = 0; k < bays; k++) {
    const p = at((k + .5) * long / bays, -.2, 0)
    mesh.box(p, dir, .26, .22, p[2], p[2] + 1.12, LIMESTONE, colour)
  }
  const step = long / bays
  mesh.settings = [27, 85]
  for (let k = 0; k < bays; k++) mesh.wall(at(k * step, -.2), at((k + 1) * step, -.2), [at(k * step, 0, .24)[2], at((k + 1) * step, 0, .24)[2]], [at(k * step, 0, .9)[2], at((k + 1) * step, 0, .9)[2]], out, BALUSTERS, colour, k * step, za)
  mesh.settings = [0, 0]
}

/** The lamp standards of Wacker Drive: a fluted iron post with globes. */
export function standard(mesh, [x, y, z], walls) {
  mesh.turned([x, y], [[.24, z], [.24, z + .35], [.11, z + .6], [.07, z + 3.6], [.12, z + 3.75], [.02, z + 3.8]], 7, STEEL, IRON)
  for (const [dx, dy] of [[1, 0], [-1, 0]]) {
    mesh.close(() => mesh.beam([x, y, z + 3.4], [x + dx * .5, y + dy * .5, z + 3.55], .05, .05, STEEL, IRON))
    mesh.turned([x + dx * .5, y + dy * .5], [[.05, z + 3.55], [.19, z + 3.72], [.19, z + 3.9], [.05, z + 4.06]], 7, LAMP, [226, 214, 186])
  }
  walls?.box([x, y], [1, 0], .2, .2, z, z + 3.8)
}

/** Wacker's front to the river: stone piers with flat arches between them, and a cornice under the balustrade. */
function arcade(mesh, a, b, highs, lows, out, walls) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const bays = Math.max(1, Math.round(long / 6.1)), step = long / bays, half = .62, deep = 1.0
  const top = s => highs[0] + (highs[1] - highs[0]) * s / long, foot = s => lows[0] + (lows[1] - lows[0]) * s / long
  const at = (s, off) => [a[0] + dir[0] * s + out[0] * off, a[1] + dir[1] * s + out[1] * off]
  for (let k = 0; k < bays; k++) {
    const middle = (k + .5) * step, z = top(middle), low = foot(middle), crown = z - 1.35, spring = crown - .55, p = at(middle, -deep / 2)
    mesh.box(p, dir, half, deep / 2, low, spring + .2, ASHLAR, STONE, { cap: false })
    mesh.box(p, dir, half + .1, deep / 2 + .1, low, low + .75, LIMESTONE, STONE)
    mesh.box(p, dir, half + .08, deep / 2 + .08, spring - .28, spring, LIMESTONE, STONE)
    walls.box(p, dir, half, deep / 2, low, z)
    // Half an arch on either side of the pier.
    for (const side of [-1, 1]) {
      const reach = step / 2 - half, curve = [0, .18, .42, .7, 1].map(t => [half + reach * t, spring + (crown - spring) * Math.sqrt(1 - (1 - t) ** 2.4)])
      for (const [off, facing] of [[0, out], [-deep, out.map(value => -value)]]) {
        const shape = [[0, z - .2], [0, spring], ...curve, [half + reach, z - .2]].map(([s, height]) => [...at(middle + s * side, off), height])
        for (let i = 2; i < shape.length; i++) mesh.face([shape[0], shape[i - 1], shape[i]], [...facing, 0], ASHLAR, STONE)
      }
      mesh.under(.5, .12, () => {
        for (let i = 1; i < curve.length; i++) {
          const [s0, z0] = curve[i - 1], [s1, z1] = curve[i]
          mesh.face([[...at(middle + s0 * side, 0), z0], [...at(middle + s1 * side, 0), z1], [...at(middle + s1 * side, -deep), z1], [...at(middle + s0 * side, -deep), z0]], [-dir[0] * side, -dir[1] * side, -.6], LIMESTONE, STONE)
        }
      })
    }
  }
  const line = (off, z) => [[...at(0, off), highs[0] + z], [...at(long, off), highs[1] + z]]
  mesh.beam(...line(.12, -.14), .5, .30, LIMESTONE, PALE)
  mesh.beam(...line(.04, -.42), .3, .22, LIMESTONE, STONE)
}

/** Further east the upper street stands on round concrete columns. */
function colonnade(mesh, a, b, highs, lows, out, walls) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / long, (b[1] - a[1]) / long], bays = Math.max(1, Math.round(long / 9)), step = long / bays
  for (let k = 0; k < bays; k++) {
    const t = (k + .5) / bays, z = highs[0] + (highs[1] - highs[0]) * t, low = lows[0] + (lows[1] - lows[0]) * t
    for (const off of [-1.1, -7.6]) {
      const p = [a[0] + dir[0] * step * (k + .5) + out[0] * off, a[1] + dir[1] * step * (k + .5) + out[1] * off]
      mesh.under(off < -2 ? .4 : .85, off < -2 ? .1 : 0, () => mesh.turned(p, [[.55, low], [.55, z - 1.9], [1.1, z - 1.5]], 10, CAST, CONCRETE))
      walls.box(p, dir, .5, .5, low, z)
    }
  }
  const line = (off, z) => [[a[0] + out[0] * off, a[1] + out[1] * off, highs[0] + z], [b[0] + out[0] * off, b[1] + out[1] * off, highs[1] + z]]
  mesh.beam(...line(-.3, -.75), .7, 1.5, CAST, CONCRETE)
}

export function buildBanks(mesh, front, walls) {
  const up = [0, 0, 1], down = [0, 0, -1]
  // The city's streets lie on this, so it stays a hair below them.
  const LOWER = .05
  for (const [level, ...t] of front.skin) {
    const points = [0, 3, 6].map(i => [t[i], t[i + 1], t[i + 2] - (level === 0 || level === 3 ? 0 : LOWER)])
    // Where a quay climbs it is planted, and where it is level it is paved.
    if (level === 0 && Math.min(...points.map(p => p[2])) > front.water + GREEN) mesh.face(points, up, TURF, LAWN, points)
    else if (level === 0) mesh.face(points, up, SLABS, QUAY_PAVING, points)
    else if (level === 1) mesh.face(points, up, SLABS, PAVING, points)
    else if (level === 2) mesh.face(points, up, ASPHALT, TAR, points)
    else {
      mesh.under(.34, .2, () => mesh.face(points, up, ASPHALT, TAR, points))
      // The ceiling over the lower street.
      const roof = points.map(([x, y]) => [x, y, front.street(x, y) - DECK])
      mesh.under(.3, .16, () => mesh.face(roof, down, CAST, CONCRETE, points))
    }
  }
  let lamps = 0
  for (const [style, below, ax, ay, bx, by, highA, highB, lowA, lowB] of front.walls) {
    const a = [ax, ay], b = [bx, by], long = Math.hypot(bx - ax, by - ay), out = [(by - ay) / long, (ax - bx) / long], dir = [-out[1], out[0]]
    const highs = [highA, highB], lows = [lowA, lowB], middle = [(ax + bx) / 2, (ay + by) / 2], top = (highA + highB) / 2
    if (style === 0) {
      mesh.settings = [Math.round((front.water - 170) * 10), 0]
      mesh.wall(a, b, lows, highs, out, CAST, mix(CONCRETE, [120, 112, 100], .3))
      mesh.settings = [0, 0]
      mesh.beam([ax + out[0] * -.18, ay + out[1] * -.18, highA + .06], [bx + out[0] * -.18, by + out[1] * -.18, highB + .06], .55, .32, LIMESTONE, PALE, true)
      walls.add(a, b, lowA, Math.min(highA, highB))
      // Ladders and timber fenders, as on the real walls.
      if (long > 8) mesh.close(() => {
        for (let k = 0; k < 3; k++) {
          const p = [ax + (bx - ax) * (k + .5) / 3 + out[0] * .14, ay + (by - ay) * (k + .5) / 3 + out[1] * .14]
          mesh.box(p, dir, .14, .14, front.water - .6, top - .35, STEEL, [58, 52, 44])
        }
      })
      continue
    }
    if (style === 9) {
      mesh.under(.3, .3, () => mesh.wall(a, b, lows, highs, out, CAST, CONCRETE))
      walls.add(a, b, lowA, highA)
      const count = Math.max(1, Math.round(long / 7))
      for (let k = 0; k < count; k++) {
        const t = (k + .5) / count, p = [ax + (bx - ax) * t + out[0] * 5.5, ay + (by - ay) * t + out[1] * 5.5, highA + (highB - highA) * t - .38]
        mesh.under(1, 0, () => mesh.box(p, dir, .62, .14, p[2] - .09, p[2], LAMP, [255, 196, 118], { floor: true }))
      }
      continue
    }
    if (style === 4) {
      // The back of the broad steps, which end level with the street.
      mesh.under(.3, .3, () => mesh.wall(a, b, lows, highs.map(value => value - DECK), out.map(value => -value), CAST, CONCRETE))
      continue
    }
    walls.add(a, b, top - DECK, top + 1.05)
    if (style === 2) arcade(mesh, a, b, highs, lows, out, walls)
    else if (style === 3) colonnade(mesh, a, b, highs, lows, out, walls)
    else {
      if (below === 0) mesh.settings = [Math.round((front.water - 170) * 10), 0]
      mesh.wall(a, b, lows, highs, out, below === 0 ? CAST : ASHLAR, STONE)
      mesh.settings = [0, 0]
      walls.add(a, b, lowA, top)
      mesh.beam([ax, ay, highA - .1], [bx, by, highB - .1], .5, .24, LIMESTONE, PALE)
    }
    balustrade(mesh, a, b, highA, highB, out)
    if (long > 7 && lamps++ % 2 === 0) standard(mesh, [middle[0] - out[0] * .75, middle[1] - out[1] * .75, top], walls)
  }
}
