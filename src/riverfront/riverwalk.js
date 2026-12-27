import { BOARDS, CAST, GLASS, LEAVES, LIMESTONE, PAINT, PAVERS, SLABS, STEEL, TURF } from './solid.js'
import { STONE } from './banks.js'

// The Riverwalk, block by block from State Street to Lake Street, with the rooms that Chicago gave it, and what grows
// and happens along both banks. Which room lies where is from the city's own plan. Sizes come from the map and the laser scan.
const GREENS = [[84, 108, 46], [98, 118, 54], [72, 98, 44], [112, 126, 62]], BARK = [86, 74, 62], TEAK = [156, 120, 84], DARK = [52, 54, 54]
const CLOTHES = [[182, 44, 40], [44, 66, 108], [230, 226, 214], [40, 42, 46], [206, 170, 74], [92, 122, 96], [150, 154, 160], [120, 74, 96], [84, 128, 160]]
const SKIN = [[206, 160, 128], [150, 104, 76], [104, 70, 50], [226, 184, 152]]
const chance = (a, b = 0) => {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** A tree in full leaf: a trunk, a few limbs, and leaves on cards that face every way. */
export function tree(mesh, [x, y, z], tall, seed = chance(x, y)) {
  const colour = GREENS[Math.floor(seed * 4)], crown = tall * .30, foot = tall * .30
  mesh.turned([x, y], [[tall * .028, z - .2], [tall * .020, z + foot], [tall * .008, z + tall * .82]], 6, BOARDS, BARK)
  const limbs = 5
  for (let k = 0; k < limbs; k++) {
    const a = seed * 9 + k * 2.4
    mesh.close(() => mesh.beam([x, y, z + foot + k * tall * .06], [x + Math.cos(a) * crown * .8, y + Math.sin(a) * crown * .8, z + tall * (.52 + .06 * k)], tall * .012, tall * .012, BOARDS, BARK))
  }
  const cards = 46
  for (let k = 0; k < cards; k++) {
    // Evenly over a ball, a little inside of it here and there.
    const up = 1 - 2 * (k + .5) / cards, a = k * 2.39996 + seed * 6, flat = Math.sqrt(1 - up * up), r = .62 + .38 * chance(k, seed), size = tall * (.125 + .05 * chance(k, seed + 2))
    const c = [x + Math.cos(a) * flat * crown * r, y + Math.sin(a) * flat * crown * r, z + tall * .62 + up * tall * .33 * r]
    const n = [Math.cos(a) * flat, Math.sin(a) * flat, up * .7 + .5], turn = chance(k, seed + 5) * 6.3
    const side = [-Math.sin(a + turn * .2), Math.cos(a + turn * .2), Math.sin(turn) * .5], rise = [n[1] * side[2] - n[2] * side[1], n[2] * side[0] - n[0] * side[2], n[0] * side[1] - n[1] * side[0]]
    const start = mesh.count, long = Math.hypot(...rise) || 1, shade = .72 + .5 * (up * .5 + .5)
    mesh.under(.62 + .38 * (up * .5 + .5), 0, () => {
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mesh.corner(c.map((value, m) => value + (side[m] * i + rise[m] / long * j) * size), (i + 1) * size + k * 3, (j + 1) * size + k * 7, n.map(value => value / Math.hypot(...n)), LEAVES, colour.map(value => Math.min(255, value * shade)))
    })
    mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
}

/** A long box of concrete full of grasses. */
function planter(mesh, [x, y, z], dir, along, across, walls, tall = .55) {
  mesh.box([x, y], dir, along, across, z, z + tall, LIMESTONE, STONE)
  const count = Math.round(along * across * 4.2)
  for (let k = 0; k < count; k++) {
    const i = (chance(k, x) * 2 - 1) * along * .92, j = (chance(k, y + 3) * 2 - 1) * across * .8, a = chance(k, 7) * 3.14, size = .32 + .3 * chance(k, 9)
    const p = [x + dir[0] * i - dir[1] * j, y + dir[1] * i + dir[0] * j], w = [Math.cos(a) * size, Math.sin(a) * size]
    mesh.under(.85, 0, () => mesh.face([[p[0] - w[0], p[1] - w[1], z + tall - .05], [p[0] + w[0], p[1] + w[1], z + tall - .05], [p[0] + w[0] * 1.1, p[1] + w[1] * 1.1, z + tall + size * 2], [p[0] - w[0] * 1.1, p[1] - w[1] * 1.1, z + tall + size * 2]], [w[1], -w[0], .4], LEAVES, GREENS[k % 4]))
  }
  walls.box([x, y], dir, along, across, z - .3, z + tall)
}

function bench(mesh, [x, y, z], dir, long = 1.5) {
  mesh.box([x, y], dir, long, .3, z + .36, z + .46, BOARDS, TEAK)
  for (const end of [-.75, .75]) mesh.box([x + dir[0] * long * end, y + dir[1] * long * end], dir, .12, .24, z, z + .36, CAST, [150, 146, 138])
}

function umbrella(mesh, [x, y, z], colour) {
  mesh.turned([x, y], [[.03, z], [.03, z + 2.2]], 5, STEEL, [190, 190, 186])
  mesh.turned([x, y], [[1.55, z + 2.12], [1.5, z + 2.2], [.05, z + 2.75]], 8, PAINT, colour)
  mesh.turned([x, y], [[.45, z + .68], [.45, z + .72], [.02, z + .73]], 8, PAINT, [226, 226, 222])
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + x
    mesh.box([x + Math.cos(a) * .85, y + Math.sin(a) * .85], [Math.cos(a), Math.sin(a)], .2, .2, z + .4, z + .46, PAINT, [60, 64, 66])
    mesh.box([x + Math.cos(a) * 1.05, y + Math.sin(a) * 1.05], [Math.cos(a), Math.sin(a)], .02, .2, z + .4, z + .85, PAINT, [60, 64, 66])
  }
}

/** Somebody out for a walk, or sitting down. */
export function person(mesh, [x, y, z], seed, seated = false) {
  const top = CLOTHES[Math.floor(chance(seed, 1) * 9)], legs = CLOTHES[Math.floor(chance(seed, 2) * 4)], skin = SKIN[Math.floor(chance(seed, 3) * 4)], hair = [[34, 26, 22], [92, 64, 40], [150, 120, 80], [28, 28, 30]][Math.floor(chance(seed, 4) * 4)]
  const a = chance(seed, 5) * 6.28, dir = [Math.cos(a), Math.sin(a)], side = [-dir[1], dir[0]], tall = .92 + .14 * chance(seed, 6), at = (i, j) => [x + dir[0] * i + side[0] * j, y + dir[1] * i + side[1] * j]
  const hip = seated ? .46 : .86 * tall
  for (const s of [-1, 1]) {
    const swing = seated ? .4 : s * .17 * chance(seed, 7), knee = [...at(seated ? .42 : swing * .5, s * .1), z + (seated ? hip : hip * .5)]
    mesh.beam([...at(0, s * .09), z + hip], knee, .15, .15, PAINT, legs)
    mesh.beam(knee, [...at(seated ? .44 : swing, s * .1), z + .04], .12, .12, PAINT, legs)
    mesh.beam([...at(0, s * .21), z + hip + .5], [...at(seated ? .22 : -swing * .8, s * .25), z + hip + .02], .085, .085, PAINT, chance(seed, 8) < .5 ? skin : top)
  }
  mesh.turned([x, y], [[.15, z + hip - .04], [.17, z + hip + .22], [.2, z + hip + .46], [.07, z + hip + .57], [.06, z + hip + .63]], 7, PAINT, top)
  mesh.turned([x, y], [[.06, z + hip + .60], [.10, z + hip + .70], [.10, z + hip + .78]], 7, PAINT, skin)
  mesh.turned([x, y], [[.108, z + hip + .74], [.10, z + hip + .85], [.01, z + hip + .89]], 7, PAINT, hair)
}

function crowd(mesh, front, [x0, x1, y0, y1], count, seed) {
  mesh.close(() => {
    for (let k = 0; k < count; k++) {
      const x = x0 + (x1 - x0) * chance(k, seed), y = y0 + (y1 - y0) * chance(k, seed + 9)
      if (front.kind(x, y) !== 1) continue
      person(mesh, [x, y, front.quay(x, y)], k + seed)
    }
  })
}

const EAST = [1, 0]

/** Broad steps from Upper Wacker down to the water, with trees that grow out of them. */
function theater(mesh, front) {
  const west = -513, east = -442, first = -121, last = -133.6, low = front.quay(-478, -119.5), high = front.street(-478, -138), steps = 13, deep = (first - last) / steps, rise = (high - low) / steps
  for (let k = 0; k < steps; k++) {
    const y = first - (k + .5) * deep, z = low + (k + 1) * rise
    mesh.box([(west + east) / 2, y], EAST, (east - west) / 2, deep / 2, low - .4, z, SLABS, [196, 188, 172])
    mesh.box([(west + east) / 2, y + deep / 2 - .1], EAST, (east - west) / 2, .12, z - .02, z + .025, LIMESTONE, [214, 208, 194])
    if (k > 0 && k < 11) for (let i = 0; i < 9; i++) if (chance(i, k) < .42) {
      const x = west + 4 + (i + chance(k, i)) * (east - west - 8) / 9
      mesh.close(() => person(mesh, [x, y - .1, z - .02], k * 20 + i, true))
    }
  }
  // The ramp zigzags across the steps.
  for (const [x0, y0, x1, y1] of [[-508, -122, -470, -127], [-470, -127.2, -508, -132]]) {
    const at = y => low + (first - y) / (first - last) * (high - low) + rise * .7
    mesh.beam([x0, y0, at(y0)], [x1, y1, at(y1)], 1.5, .5, CAST, [212, 206, 192])
  }
  for (const [x, y] of [[-500, -124], [-487, -128], [-474, -124.5], [-461, -129], [-450, -125], [-466, -122.6], [-495, -130.5]]) tree(mesh, [x, y, low + (first - y) / (first - last) * (high - low)], 7.5 + 2 * chance(x))
}

export function buildRiverwalk(mesh, front, walls) {
  if (front.name !== 'chicago') return
  const z = (x, y) => front.quay(x, y)
  const row = (x0, x1, y, step, work) => { for (let x = x0 + step / 2; x < x1; x += step) work([x, y, z(x, y)], x) }
  theater(mesh, front)

  // Marina Plaza, State to Dearborn: restaurants with tables along the water.
  row(-276, -188, -119.4, 4.6, (p, x) => umbrella(mesh, p, chance(x) < .5 ? [196, 54, 44] : [232, 228, 216]))
  row(-270, -190, -127.6, 16, p => planter(mesh, p, EAST, 4.2, .7, walls))
  mesh.under(.9, .1, () => row(-274, -190, -132.2, 21, p => {
    mesh.settings = [36, 104]
    mesh.box([p[0], p[1]], EAST, 8.6, 1.7, p[2], p[2] + 2.9, GLASS, [92, 88, 74])
    mesh.settings = [0, 0]
    mesh.box([p[0], p[1] + .4], EAST, 9.2, 2.6, p[2] + 2.9, p[2] + 3.1, BOARDS, TEAK, { floor: true })
    walls.box([p[0], p[1]], EAST, 8.6, 1.7, p[2], p[2] + 3)
  }))

  // The Cove, Dearborn to Clark: kayaks and stones to sit on.
  const KAYAKS = [[226, 98, 34], [240, 196, 40], [58, 132, 168], [186, 40, 44], [92, 168, 84]]
  row(-398, -372, -129.8, 1.25, ([x, y, low], at) => {
    for (const level of [.5, 1.15, 1.8]) mesh.beam([x, y - 1.7, low + level], [x, y + 1.7, low + level], .62, .32, PAINT, KAYAKS[Math.floor(chance(at, level) * 5)], true)
  })
  row(-365, -312, -120.6, 5.2, ([x, y, low]) => mesh.box([x, y], [Math.cos(x), Math.sin(x)], 1.1, .7, low, low + .5, LIMESTONE, [198, 188, 168]))
  row(-362, -312, -130.2, 12, p => planter(mesh, p, EAST, 3.6, 1.1, walls))
  row(-360, -314, -126.8, 11, p => tree(mesh, p, 8 + 2 * chance(p[0])))

  // Water Plaza, LaSalle to Wells: jets that rise out of the paving.
  mesh.box([-600, -124], EAST, 34, 3.4, z(-600, -124), z(-600, -124) + .04, PAVERS, [120, 122, 122])
  row(-632, -568, -124, 2.9, ([x, y, low], at) => {
    for (const across of [-1.7, 1.7]) {
      const tall = 1.1 + 1.1 * Math.abs(Math.sin(at * .35 + across))
      mesh.turned([x, y + across], [[.05, low], [.07, low + tall * .8], [.13, low + tall * .95], [.02, low + tall]], 5, PAINT, [236, 242, 244])
    }
  })
  row(-642, -560, -130.6, 12, p => { bench(mesh, p, EAST, 2.4) })
  row(-646, -556, -132.2, 9, p => planter(mesh, p, EAST, 3, .8, walls))

  // The Jetty, Wells to Franklin: piers with floating gardens between them.
  for (let k = 0; k < 6; k++) {
    const x = -762 + k * 16.5, low = front.water + .55
    mesh.box([x, -114.6], EAST, 1.25, 5.6, low - .35, low, BOARDS, TEAK, { floor: true })
    for (const y of [-109.6, -113.6, -117.6]) for (const side of [-1.3, 1.3]) mesh.turned([x + side, y], [[.16, front.water - 1], [.16, low + .7], [.02, low + .8]], 6, BOARDS, BARK)
    if (k === 5) continue
    mesh.box([x + 8.2, -114.8], EAST, 5.4, 3.6, front.water - .1, front.water + .28, TURF, [74, 104, 44])
    mesh.close(() => planter(mesh, [x + 8.2, -114.8, front.water - .25], EAST, 5.2, 3.4, walls, .5))
  }
  row(-776, -676, -131, 10, p => planter(mesh, p, EAST, 3.2, 1.1, walls))
  row(-770, -680, -127.6, 15, p => tree(mesh, p, 8 + 2.4 * chance(p[0])))
  row(-774, -678, -123.4, 13, p => bench(mesh, p, EAST))

  // The Boardwalk along the bend to Lake Street, and the green slope at the end.
  const bend = [[-812, -141], [-894, -211]], way = [(bend[1][0] - bend[0][0]) / 107.8, (bend[1][1] - bend[0][1]) / 107.8]
  for (let s = 5; s < 104; s += 10.5) {
    const p = [bend[0][0] + way[0] * s, bend[0][1] + way[1] * s], inland = [way[1], -way[0]], at = off => [p[0] - inland[0] * off, p[1] - inland[1] * off]
    if (front.kind(...at(2)) === 1) planter(mesh, [...at(2), z(...at(2))], way, 3.6, 1.0, walls)
    if (front.kind(...at(5)) === 1) tree(mesh, [...at(5), z(...at(5))], 7.5 + 2.4 * chance(s))
  }

  // Vietnam Veterans Memorial Plaza, State to Wabash: a lawn in steps under a wall of falling water.
  const lawn = z(-126, -122)
  for (let k = 0; k < 4; k++) mesh.box([-126, -118.5 - k * 3], EAST, 18 - k * 1.5, 1.5, lawn - .3, lawn + .35 * (k + 1), TURF, [82, 112, 50])
  for (let k = 0; k < 4; k++) mesh.box([-126, -117 - k * 3], EAST, 18 - k * 1.5, .16, lawn - .3, lawn + .35 * (k + 1) + .02, LIMESTONE, STONE)
  mesh.box([-126, -131.6], EAST, 12, .5, lawn, lawn + 2.6, PAINT, [30, 32, 34])

  // East of Michigan Avenue the walk runs under trees past market stalls.
  for (let x = 172; x < 960; x += 13) {
    for (let y = 34; y > -60; y -= 1) {
      if (front.kind(x, y) !== 1 || front.kind(x, y - 7) !== 1) continue
      const low = z(x, y - 6), roll = chance(x, 3)
      if (roll < .62) tree(mesh, [x, y - 6.4, low], 8 + 3 * chance(x))
      else if (roll < .8) planter(mesh, [x, y - 6, low], EAST, 3.6, 1.1, walls)
      else {
        mesh.box([x, y - 7], EAST, 2.6, 1.2, low, low + 1.05, BOARDS, TEAK)
        mesh.box([x, y - 6.8], EAST, 3, 1.8, low + 2.5, low + 2.62, PAINT, [[52, 104, 142], [198, 60, 46], [226, 190, 84]][Math.floor(roll * 997) % 3], { floor: true })
        for (const i of [-1, 1]) for (const j of [-1, 1]) mesh.beam([x + i * 2.8, y - 6.8 + j * 1.6, low], [x + i * 2.8, y - 6.8 + j * 1.6, low + 2.5], .08, .08, STEEL, DARK)
      }
      break
    }
  }

  crowd(mesh, front, [-279, -183, -132, -117.5], 44, 100)
  crowd(mesh, front, [-403, -306, -132, -118], 26, 200)
  crowd(mesh, front, [-649, -552, -132, -118], 32, 300)
  crowd(mesh, front, [-782, -672, -132, -120], 26, 400)
  crowd(mesh, front, [-520, -430, -120.6, -117.5], 16, 500)
  crowd(mesh, front, [160, 940, -60, 40], 120, 600)
  crowd(mesh, front, [-640, 140, -45, 130], 60, 700)

  // Lamps along the quay.
  for (let x = -770; x < -190; x += 19) if (front.kind(x, -121.6) === 1 && (x < -520 || x > -436)) {
    const low = z(x, -121.6)
    mesh.box([x, -121.6], EAST, .07, .07, low, low + 3.4, STEEL, DARK)
    mesh.box([x, -121.2], EAST, .09, .5, low + 3.4, low + 3.5, STEEL, DARK, { floor: true })
  }
}

const HULLS = [
  // A cruise of the architecture society: white, two decks, people in rows on top.
  { long: 13.5, wide: 3.4, colour: [232, 232, 228], band: [32, 62, 104], decks: 2, guests: 46 },
  // A water taxi.
  { long: 7.6, wide: 2.2, colour: [240, 190, 30], band: [30, 32, 36], decks: 1, guests: 10 },
]

/** One boat around the origin, bow to the east, its waterline at 0. */
export function buildBoat(mesh, kind) {
  const { long, wide, colour, band, decks, guests } = HULLS[kind], rim = (z, grow) => {
    const half = [[-1, .86], [-.4, 1], [.35, 1], [.75, .68], [1 + .06 * grow, .02]]
    return [...half.map(([s, w]) => [s * long, w * (wide + grow * .25 - .25), z]), ...half.reverse().map(([s, w]) => [s * long, -w * (wide + grow * .25 - .25), z])]
  }
  const low = rim(-.7, 0), high = rim(1.35, 1)
  low.forEach((p, i) => {
    const j = (i + 1) % low.length, mid = t => [0, 1, 2].map(k => p[k] + (high[i][k] - p[k]) * t), next = t => [0, 1, 2].map(k => low[j][k] + (high[j][k] - low[j][k]) * t), out = [(p[0] + low[j][0]) / 2 * .3, p[1] + low[j][1], 0]
    mesh.face([mid(0), next(0), next(.78), mid(.78)], out, PAINT, colour)
    mesh.face([mid(.78), next(.78), next(1), mid(1)], out, PAINT, band)
  })
  for (let i = 1; i < high.length - 1; i++) mesh.face([high[0], high[i], high[i + 1]], [0, 0, 1], BOARDS, [170, 160, 144])
  const cabin = long * .62
  mesh.settings = [30, 88]
  mesh.box([-long * .12, 0], EAST, cabin, wide * .8, 1.35, 3.55, GLASS, [70, 80, 84], { cap: false })
  mesh.settings = [0, 0]
  mesh.box([-long * .12, 0], EAST, cabin + .3, wide * .9, 3.55, 3.75, PAINT, colour, { floor: true })
  if (decks > 1) {
    for (const side of [-1, 1]) {
      mesh.settings = [16, 16]
      mesh.wall([-long * .12 - cabin, side * wide * .88], [-long * .12 + cabin, side * wide * .88], 3.75, 4.75, [0, side], 13, [220, 220, 218])
      mesh.settings = [0, 0]
      mesh.beam([-long * .12 - cabin, side * wide * .88, 4.78], [-long * .12 + cabin, side * wide * .88, 4.78], .06, .06, STEEL, [220, 220, 218])
    }
    mesh.box([cabin - long * .2, 0], EAST, 1.2, 1.3, 3.75, 5.9, PAINT, colour)
    mesh.box([cabin - long * .2 + .05, 0], EAST, 1.18, 1.2, 4.7, 5.5, PAINT, [34, 42, 48])
  } else mesh.box([long * .42, 0], EAST, .8, 1.1, 3.75, 4.5, PAINT, colour)
  for (let k = 0; k < guests; k++) {
    const seat = decks > 1 ? [-long * .12 - cabin + 1 + Math.floor(k / 6) * 1.35, (k % 6 - 2.5) * .9, 3.72] : [-long * .75 + Math.floor(k / 4) * 1.1, (k % 4 - 1.5) * .8, 1.35]
    if (chance(k, kind) < .84) person(mesh, seat, k + kind * 50, true)
  }
  // A white wash along the hull and a broken line of foam behind it.
  for (const side of [-1, 1]) mesh.face([[long * .95, 0, .05], [-long * 1.02, side * (wide + .1), .05], [-long * 1.05, side * (wide + .9), .04]], [0, 0, 1], PAINT, [206, 220, 218])
}
