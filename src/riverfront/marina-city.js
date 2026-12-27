import { CAST, GLASS, LAMP, PAINT, RAILING, STEEL } from './solid.js'

// Bertrand Goldberg's two corncobs of 1964: a round core, sixteen bays with a half-round balcony each, and nineteen
// open storeys of parked cars that wind up below the homes. Heights above the river, in metres, from marinacity.org.
const TOWERS = [[-206, 1, .1], [-260, -27, .28]]
const FEET = .3048, BAYS = 16, TURN = 2 * Math.PI
const HOMES = 194.5 * FEET + 4.4, STOREY = 8.5 * FEET, FLOORS = 40, ROOF = HOMES + FLOORS * STOREY, TOP = 588 * FEET
const DECKS = 17, WALL = 15.2, LOBE = 16.1
const CONCRETE = [196, 188, 170], SHADED = [150, 144, 132], IRON = [70, 70, 66]
const CARS = [[178, 28, 26], [196, 196, 192], [232, 232, 228], [34, 38, 44], [52, 74, 112], [96, 100, 102], [150, 118, 60], [70, 92, 74], [120, 30, 34], [208, 170, 60], [44, 44, 46], [140, 148, 154]]

/** Half circles side by side, as [angle, radius]. deep: how round they are, 1 for a true half circle. */
function lobes(steps, radius, deep) {
  const list = [], half = Math.sin(Math.PI / BAYS) * radius, base = Math.cos(Math.PI / BAYS) * radius
  for (let bay = 0; bay < BAYS; bay++) for (let k = 0; k < steps; k++) {
    const t = -Math.PI / 2 + Math.PI * k / steps, across = Math.sin(t) * half, out = base + Math.cos(t) * half * deep
    list.push([(bay + .5) / BAYS * TURN + Math.atan2(across, out), Math.hypot(across, out)])
  }
  return list
}

export function marinaCity(mesh, front, walls) {
  for (const [x, y, twist] of TOWERS) tower(mesh, front, walls, x, y, twist)
}

function tower(mesh, front, walls, x, y, twist) {
  const water = front.water, ground = front.surface(x, y) ?? 183, at = (angle, r, z) => [x + Math.cos(angle + twist) * r, y + Math.sin(angle + twist) * r, z]
  const out = angle => [Math.cos(angle + twist), Math.sin(angle + twist), 0]
  const homes = lobes(6, LOBE, 1), decks = lobes(4, LOBE + 1.2, .55), core = 4.9
  const slab = (ring, z, inner, thick, { rail, open = 1, top = true, bottom = true }) => {
    ring.forEach(([angle, r], i) => {
      const [next, far] = ring[(i + 1) % ring.length], beyond = next < angle ? next + TURN : next, middle = out((angle + beyond) / 2)
      const a = at(angle, r, z), b = at(beyond, far, z), c = at(beyond, inner, z), d = at(angle, inner, z), drop = p => [p[0], p[1], p[2] - thick]
      const long = Math.hypot(b[0] - a[0], b[1] - a[1])
      mesh.wall(a, b, z - thick, z, middle, CAST, CONCRETE)
      if (top) mesh.under(open * .8, 0, () => mesh.face([a, b, c, d], [0, 0, 1], CAST, SHADED))
      // Floors are seen from below nearly everywhere.
      if (bottom) mesh.under(open * .62, 0, () => mesh.face([a, b, c, d].map(drop), [0, 0, -1], CAST, CONCRETE))
      if (rail) {
        mesh.settings = [13, 17]
        mesh.wall(a, b, z, z + rail, middle, RAILING, IRON, i * long)
        mesh.settings = [0, 0]
        mesh.beam([a[0], a[1], z + rail], [b[0], b[1], z + rail], .06, .07, STEEL, IRON)
      }
    })
  }

  // Homes: glass set back behind the balconies, a column at each side of every bay.
  const base = water + HOMES, roof = water + ROOF
  for (let floor = 0; floor <= FLOORS; floor++) slab(homes, base + floor * STOREY, 13.4, .26, { rail: floor < FLOORS ? 1.02 : 1.1 })
  for (let bay = 0; bay < BAYS; bay++) {
    const a0 = bay / BAYS * TURN, a1 = (bay + 1) / BAYS * TURN, middle = (a0 + a1) / 2, a = at(a0, WALL, 0), b = at(a1, WALL, 0), wide = Math.hypot(b[0] - a[0], b[1] - a[1])
    mesh.settings = [Math.round(wide / 4 * 20), Math.round(STOREY * 40)]
    mesh.under(.74, 0, () => mesh.wall(a, b, base, roof, out(middle), GLASS, [88, 86, 78], 0, base))
    // The taller floor of glass between the cars and the homes.
    mesh.settings = [Math.round(wide / 3 * 20), Math.round(4.2 * 40)]
    mesh.under(.8, 0, () => mesh.wall(at(a0, 13.2, 0), at(a1, 13.2, 0), base - 4.4, base, out(middle), GLASS, [74, 80, 78], 0, base - 4.4))
    mesh.settings = [0, 0]
    // Columns run from the ground to the roof.
    const lean = out(a0), p = at(a0, WALL + .35, 0)
    mesh.box(p, lean, .62, .38, base - 4.5, roof, CAST, CONCRETE, { cap: false })
    mesh.box(p, lean, .75, .46, front.surface(p[0], p[1]) ?? ground, base - 4.4, CAST, CONCRETE, { cap: false })
    walls.box(p, lean, .75, .46, ground - 6, ground + 6)
  }

  // Cars: one long ramp that winds up around the core.
  const first = ground + 5.2, last = base - 4.6, pitch = (last - first) / DECKS, count = decks.length
  mesh.settings = [0, 0]
  for (let turn = 0; turn < DECKS; turn++) decks.forEach(([angle, r], i) => {
    const [next, far] = decks[(i + 1) % count], beyond = next < angle ? next + TURN : next, z0 = first + (turn + i / count) * pitch, z1 = z0 + pitch / count, middle = out((angle + beyond) / 2)
    const a = at(angle, r, z0), b = at(beyond, far, z1), c = at(beyond, core, z1), d = at(angle, core, z0), drop = p => [p[0], p[1], p[2] - .22], lift = (p, up) => [p[0], p[1], p[2] + up]
    mesh.face([drop(a), drop(b), lift(b, .16), lift(a, .16)], middle, CAST, CONCRETE)
    mesh.under(.46, .02, () => mesh.face([a, b, c, d], [0, 0, 1], CAST, SHADED))
    mesh.under(.34, .03, () => mesh.face([a, b, c, d].map(drop), [0, 0, -1], CAST, CONCRETE))
    // Two cables are all that holds the cars.
    mesh.close(() => { for (const up of [.5, .85]) mesh.beam(lift(a, up), lift(b, up), .035, .035, STEEL, IRON) })
  })
  const places = 32
  for (let turn = 0; turn < DECKS; turn++) for (let k = 0; k < places; k++) {
    const roll = Math.abs(Math.sin((turn * 57 + k * 13.7 + x) * 12.9898) * 43758.5453) % 1
    // A column stands beside every second car.
    if (roll < .16) continue
    const angle = (k + .5) / places * TURN, z = first + (turn + angle / TURN) * pitch
    parked(mesh, at(angle, 14.0 + roll * .4, z), out(angle), CARS[Math.floor(roll * 997) % CARS.length], roll)
  }
  for (let turn = 0; turn < DECKS; turn++) for (let k = 0; k < 8; k++) {
    const angle = (k + .5) / 8 * TURN, z = first + (turn + 1 + angle / TURN) * pitch - .3
    if (turn < DECKS - 1) mesh.close(() => mesh.box(at(angle, 9.5, z), out(angle), .5, .09, z - .06, z, LAMP, [250, 226, 178], { floor: true }))
  }

  // The core, the lobby under the ramps, and what stands on the roof.
  mesh.under(.42, .03, () => mesh.turned([x, y], [[core, ground - 6], [core, base]], 20, CAST, SHADED))
  mesh.turned([x, y], [[core + .4, roof], [core + .4, water + TOP - 5], [core + 1.5, water + TOP - 5], [core + 1.5, water + TOP - 1.2], [core, water + TOP - 1.2], [core, water + TOP], [.1, water + TOP + .1]], 24, CAST, CONCRETE)
  for (let k = 0; k < BAYS; k++) {
    const a = k / BAYS * TURN, b = (k + 1) / BAYS * TURN
    mesh.settings = [Math.round(1.7 * 20), Math.round(4.6 * 40)]
    mesh.under(.6, .05, () => mesh.wall(at(a, 11.6, 0), at(b, 11.6, 0), ground - .3, first - .2, out((a + b) / 2), GLASS, [66, 70, 66], 0, ground - .3))
    mesh.settings = [0, 0]
    walls.add(at(a, 11.6, 0), at(b, 11.6, 0), ground - 6, first)
  }
  mesh.turned([x + 1.5, y], [[.16, water + TOP], [.1, water + TOP + 7], [.02, water + TOP + 11]], 5, STEEL, [170, 60, 50])
}

/** A parked car, nose outwards: a body and a cabin, enough from the river. */
function parked(mesh, [x, y, z], dir, colour, roll) {
  const long = 2.2, tall = roll > .72 ? 1.0 : .82
  mesh.under(.6, 0, () => {
    mesh.box([x, y], dir, long, .88, z + .22, z + tall, PAINT, colour)
    const at = (i, j, up) => [x + dir[0] * i - dir[1] * j, y + dir[1] * i + dir[0] * j, z + up], roof = tall + .56
    const low = [[1.15, .8], [-1.7, .8], [-1.7, -.8], [1.15, -.8]].map(([i, j]) => at(i, j, tall)), high = [[.35, .66], [-1.2, .66], [-1.2, -.66], [.35, -.66]].map(([i, j]) => at(i, j, roof))
    low.forEach((p, i) => {
      const next = (i + 1) % 4
      mesh.face([p, low[next], high[next], high[i]], [(p[0] + low[next][0]) / 2 - x, (p[1] + low[next][1]) / 2 - y, .4], PAINT, [28, 32, 36])
    })
    mesh.face(high, [0, 0, 1], PAINT, colour)
    mesh.close(() => {
      for (const side of [-1, 1]) {
        mesh.box(at(long - .02, side * .6, 0), dir, .04, .16, z + tall - .26, z + tall - .12, PAINT, [240, 238, 226])
        for (const end of [1.35, -1.35]) mesh.box(at(end, side * .8, 0), dir, .32, .1, z, z + .6, PAINT, [22, 22, 23])
      }
    })
  })
}
