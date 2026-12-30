import { ASHLAR, BOARDS, BRICK, CAST, FRONT, GLASS, LAMP, LIMESTONE, PAINT, SLABS, SLATE, STEEL } from './solid.js'

// The buildings along the main branch that everybody knows. Footprints are from Overture Maps, heights from there and
// from the buildings' own published figures. Metres east and north of the origin of the plan, as everywhere here.
const TERRACOTTA = [226, 221, 206], CREAM = [204, 192, 164], STONE = [186, 177, 156], WHITE = [214, 211, 202]
const TURN = 2 * Math.PI
const outward = (a, b) => {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[1] - a[1]) / long, (a[0] - b[0]) / long]
}
const area = ring => ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0) / 2
const anticlockwise = ring => area(ring) < 0 ? [...ring].reverse() : ring
const middleOf = ring => [0, 1].map(k => (Math.min(...ring.map(p => p[k])) + Math.max(...ring.map(p => p[k]))) / 2)
const scaled = (ring, share, [x, y] = middleOf(ring)) => ring.map(p => [x + (p[0] - x) * share, y + (p[1] - y) * share])
const turnedSquare = ([x, y], half, angle, sides = 4) => Array.from({ length: sides }, (_, i) => {
  const a = angle + (i + .5) / sides * TURN, r = half / Math.cos(Math.PI / sides)
  return [x + Math.cos(a) * r, y + Math.sin(a) * r]
})

/** Walls with windows around a footprint, and a flat roof. bay, storey: metres. */
export function block(mesh, ring, low, high, material, colour, { bay = 2.6, storey = 3.6, cap = true, roof = colour } = {}) {
  ring = anticlockwise(ring)
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], long = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (long < .1) return
    const windows = material === GLASS || material === FRONT, bays = Math.max(1, Math.round(long / bay)), floors = Math.max(1, Math.round((high - low) / storey))
    mesh.settings = windows ? [Math.min(255, Math.round(long / bays * 20)), Math.min(255, Math.round((high - low) / floors * 40))] : [0, 0]
    // Rounded settings would let the windows drift, so the coordinates are fitted to them.
    const [u, v] = windows ? [bays * mesh.settings[0] / 20, floors * mesh.settings[1] / 40] : [long, high - low], out = outward(a, b)
    mesh.face([[...a, low], [...b, low], [...b, high], [...a, high]], [...out, 0], material, colour, [[0, 0], [u, 0], [u, v], [0, v]])
  })
  mesh.settings = [0, 0]
  if (cap) flat(mesh, ring, high, CAST, roof)
}

/** A flat, roughly convex shape, as a fan around its middle. */
function flat(mesh, ring, z, material, colour, facing = 1) {
  const [x, y] = middleOf(ring)
  ring.forEach((a, i) => mesh.face([[x, y, z], [...a, z], [...ring[(i + 1) % ring.length], z]], [0, 0, facing], material, colour))
}

/** A ledge around a footprint. */
function ledge(mesh, ring, z, out, tall, colour, material = LIMESTONE) {
  const wide = anticlockwise(ring), [x, y] = middleOf(ring), far = Math.max(...ring.map(p => Math.hypot(p[0] - x, p[1] - y))), grown = scaled(wide, 1 + out / far)
  block(mesh, grown, z, z + tall, material, colour)
  flat(mesh, grown, z, material, colour, -1)
}

/** Slopes from one footprint to another above it, with as many corners. */
function slope(mesh, below, above, low, high, material, colour, windows) {
  const [x, y] = middleOf(below)
  below = anticlockwise(below)
  above = anticlockwise(above)
  below.forEach((a, i) => {
    const j = (i + 1) % below.length, b = below[j], out = [(a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y, .01], long = Math.hypot(b[0] - a[0], b[1] - a[1]), top = Math.hypot(above[j][0] - above[i][0], above[j][1] - above[i][1]), side = (long - top) / 2
    if (windows) {
      const floors = Math.max(1, Math.round((high - low) / windows.storey))
      mesh.settings = [Math.round(windows.bay * 20), Math.round((high - low) / floors * 40)]
    }
    const tall = windows ? Math.round((high - low) / windows.storey) * mesh.settings[1] / 40 : high - low
    mesh.face([[...a, low], [...b, low], [...above[j], high], [...above[i], high]], out, material, colour, [[0, 0], [long, 0], [long - side, tall], [side, tall]])
    mesh.settings = [0, 0]
  })
}

/** A ring of columns under a small dome. */
function temple(mesh, [x, y], z, radius, tall, colour, dome = colour) {
  mesh.turned([x, y], [[radius * 1.15, z], [radius * 1.15, z + .5], [radius, z + .5]], 16, LIMESTONE, colour)
  for (let k = 0; k < 10; k++) {
    const a = k / 10 * TURN
    mesh.turned([x + Math.cos(a) * radius * .9, y + Math.sin(a) * radius * .9], [[radius * .1, z + .4], [radius * .085, z + tall * .62]], 6, LIMESTONE, colour)
  }
  mesh.turned([x, y], [[radius * .55, z + .4], [radius * .55, z + tall * .62]], 12, LIMESTONE, colour)
  mesh.turned([x, y], [[radius * 1.1, z + tall * .62], [radius * 1.18, z + tall * .70], [radius * .95, z + tall * .70], [radius * .86, z + tall * .82], [radius * .55, z + tall * .94], [.1, z + tall]], 16, LIMESTONE, dome)
  mesh.turned([x, y], [[.16, z + tall], [.03, z + tall * 1.25]], 5, STEEL, [90, 96, 92])
}

function clock(mesh, [x, y, z], out, radius) {
  const side = [-out[1], out[0]], steps = 28, at = (r, a, off) => [x + side[0] * Math.sin(a) * r + out[0] * off, y + side[1] * Math.sin(a) * r + out[1] * off, z + Math.cos(a) * r]
  const disc = (r, off, colour, material) => { for (let k = 0; k < steps; k++) mesh.face([at(0, 0, off), at(r, k / steps * TURN, off), at(r, (k + 1) / steps * TURN, off)], [...out, 0], material, colour) }
  disc(radius * 1.12, .06, [70, 64, 52], STEEL)
  disc(radius, .14, [236, 232, 218], PAINT)
  const hand = (a, r, wide) => mesh.beam(at(-r * .15, a, .24), at(r, a, .24), wide, wide, PAINT, [24, 24, 24])
  hand(5.2, radius * .55, .22)
  hand(1.05, radius * .84, .16)
  for (let k = 0; k < 12; k++) mesh.beam(at(radius * .80, k / 12 * TURN, .2), at(radius * .95, k / 12 * TURN, .2), .16, .1, PAINT, [24, 24, 24])
}

function wrigley(mesh, front) {
  const spot = [97.8, 144.6], street = 187.6, angle = Math.atan2(6.7, -10.2) + Math.PI / 4, square = half => turnedSquare(spot, half, angle)
  const body = [[96.3, 153.2], [89.2, 143], [99.4, 136.3], [91, 123.9], [68.3, 120.8], [67.4, 147.9], [113.2, 158.9], [114.1, 158.1], [106.1, 146.5]]
  block(mesh, body, 178, street, LIMESTONE, TERRACOTTA)
  block(mesh, body, street, street + 60, FRONT, TERRACOTTA, { bay: 2.4, storey: 3.7 })
  for (const [z, out, tall] of [[0, .2, .5], [11.2, .5, .7], [52, .5, .8], [59, 1.1, 1.6]]) ledge(mesh, body, street + z, out, tall, TERRACOTTA)
  block(mesh, square(6.1), street, street + 88, FRONT, TERRACOTTA, { bay: 2.4, storey: 3.7 })
  ledge(mesh, square(6.1), street + 88, .8, 1.2, TERRACOTTA)
  block(mesh, square(5.6), street + 89.2, street + 102, LIMESTONE, TERRACOTTA)
  square(5.6).forEach((a, i, ring) => {
    const b = ring[(i + 1) % 4], out = outward(a, b)
    clock(mesh, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, street + 95.6], out, 3)
    mesh.turned(a, [[.9, street + 89], [.9, street + 103], [.5, street + 104], [.1, street + 107]], 8, LIMESTONE, TERRACOTTA)
  })
  ledge(mesh, square(5.6), street + 102, .7, .9, TERRACOTTA)
  block(mesh, turnedSquare(spot, 4.6, angle, 8), street + 102.9, street + 111, FRONT, TERRACOTTA, { bay: 3.4, storey: 7 })
  ledge(mesh, turnedSquare(spot, 4.6, angle, 8), street + 111, .5, .7, TERRACOTTA)
  temple(mesh, spot, street + 111.7, 3.3, 11, TERRACOTTA)
}

function tribune(mesh, front) {
  const ring = [[180, 257.9], [201.8, 258.3], [205.8, 255.2], [206.3, 231.2], [201.8, 227.3], [180.9, 226.8], [176.5, 229.5], [176, 254.8]], spot = middleOf(ring), z = 188
  block(mesh, ring, z, z + 98, FRONT, STONE, { bay: 1.9, storey: 3.7 })
  // Piers run up the whole front and end in pinnacles.
  anticlockwise(ring).forEach((a, i, all) => {
    const b = all[(i + 1) % 8], long = Math.hypot(b[0] - a[0], b[1] - a[1]), out = outward(a, b), count = Math.max(1, Math.round(long / 5.6))
    for (let k = 0; k <= count; k++) {
      const p = [a[0] + (b[0] - a[0]) * k / count, a[1] + (b[1] - a[1]) * k / count]
      mesh.box(p, [-out[1], out[0]], .5, .45, z, z + 101, LIMESTONE, STONE)
    }
  })
  ledge(mesh, ring, z + 97, .6, 1.2, STONE)
  // The crown: an open octagon held by eight flying buttresses, after the Butter Tower of Rouen.
  const lantern = turnedSquare(spot, 8.6, 0, 8), rim = turnedSquare(spot, 13.6, 0, 8)
  block(mesh, lantern, z + 98, z + 128, FRONT, STONE, { bay: 2.2, storey: 10 })
  ledge(mesh, lantern, z + 128, .7, 1.4, STONE)
  lantern.forEach((p, i) => {
    const q = rim[i], out = [(q[0] - spot[0]) / 14.7, (q[1] - spot[1]) / 14.7]
    mesh.box(q, out, .95, .6, z + 98, z + 116, LIMESTONE, STONE)
    mesh.turned(q, [[.9, z + 116], [.5, z + 118], [.05, z + 122]], 6, LIMESTONE, STONE)
    mesh.turned(p, [[.7, z + 128], [.7, z + 133], [.05, z + 138]], 6, LIMESTONE, STONE)
    for (const [low, high] of [[111, 119], [104, 112]]) {
      const steps = 5
      for (let k = 0; k < steps; k++) {
        const at = t => [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t, z + low + (high - low) * Math.sin(t * Math.PI / 2)]
        mesh.beam(at(k / steps), at((k + 1) / steps), .6, 1.0, LIMESTONE, STONE)
      }
    }
  })
  block(mesh, turnedSquare(spot, 5.6, 0, 8), z + 129, z + 135, LIMESTONE, STONE)
}

function jewelers(mesh, front) {
  const ring = [[-91, -164], [-41, -163.5], [-41, -207.5], [-91, -207.9]], z = 183.2, tower = [[-77.8, -173.3], [-55.5, -173.3], [-55.5, -199], [-77.8, -199]]
  block(mesh, ring, z, z + 84, FRONT, CREAM, { bay: 2.5, storey: 3.7 })
  ledge(mesh, ring, z + 12, .5, .8, CREAM)
  ledge(mesh, ring, z + 80, 1.0, 1.4, CREAM)
  for (const [x, y] of [[-87, -168], [-45, -167.5], [-45, -203.5], [-87, -204]]) temple(mesh, [x, y], z + 84, 3.1, 12, CREAM, [150, 146, 126])
  block(mesh, tower, z + 84, z + 134, FRONT, CREAM, { bay: 2.5, storey: 3.7 })
  ledge(mesh, tower, z + 131, .9, 1.4, CREAM)
  const spot = middleOf(tower)
  block(mesh, turnedSquare(spot, 8.4, Math.PI / 8, 8), z + 134, z + 142, FRONT, CREAM, { bay: 3.2, storey: 7 })
  temple(mesh, spot, z + 142, 6.6, 17, CREAM, [150, 146, 126])
}

const GUARANTEE = [81.9, -19.6]
function guarantee(mesh) { temple(mesh, GUARANTEE, 185 + 97, 4.4, 13, CREAM) }

function reidMurdoch(mesh, front) {
  const RED = [106, 78, 68], main = [[-522.6, -35.4], [-430.6, -38.8], [-431, -26], [-455.5, -25.6], [-456, 18], [-523.4, 20]], foot = 177, z = 181
  block(mesh, main, foot, z + 33, FRONT, RED, { bay: 3.4, storey: 4.1 })
  ledge(mesh, main, z + 32.4, .5, 1, CREAM)
  ledge(mesh, main, z + 3.6, .25, .7, CREAM)
  const spot = [-476.6, -33.4], tower = turnedSquare(spot, 6, 0)
  block(mesh, tower, foot, z + 49, FRONT, RED, { bay: 4, storey: 4.1 })
  ledge(mesh, tower, z + 48.4, .7, 1.1, CREAM)
  anticlockwise(tower).forEach((a, i, all) => {
    const b = all[(i + 1) % 4], out = outward(a, b)
    mesh.box([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [-out[1], out[0]], 3.2, .12, z + 38.6, z + 45.6, LIMESTONE, CREAM)
    clock(mesh, [(a[0] + b[0]) / 2 + out[0] * .1, (a[1] + b[1]) / 2 + out[1] * .1, z + 42.1], out, 2.5)
  })
  slope(mesh, turnedSquare(spot, 6.6, 0), turnedSquare(spot, .4, 0), z + 49.5, z + 56, SLATE, [116, 62, 48])
}

/** Jeanne Gang's tower of 2009: every floor slab has its own wave, and together they make hills on the front. */
function aqua(mesh) {
  const ring = anticlockwise([[457.4, -172.2], [513, -172], [513, -202], [458.6, -202.6]]), low = 181, floors = 79, storey = 261.8 / 81, points = []
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % 4], out = outward(a, b), long = Math.hypot(b[0] - a[0], b[1] - a[1]), count = Math.round(long / 2.7), before = outward(ring[(i + 3) % 4], a)
    for (let k = 0; k < count; k++) {
      const corner = k === 0, n = corner ? [(out[0] + before[0]) * .8, (out[1] + before[1]) * .8] : out
      points.push({ p: [a[0] + (b[0] - a[0]) * k / count, a[1] + (b[1] - a[1]) * k / count], n, s: i * 40 + k * 2.7 })
    }
  })
  const hill = (s, z) => .4 + 3.3 * Math.max(0, .42 + .36 * Math.sin(s * .19 + Math.sin(z * .043) * 1.7) + .30 * Math.sin(z * .062 + s * .11) + .16 * Math.sin(z * .021 - s * .27)) ** 1.35
  block(mesh, ring, low + 12, low + 260, GLASS, [62, 88, 98], { bay: 1.6, storey })
  for (let floor = 3; floor <= floors + 1; floor++) {
    const z = low + floor * storey, edge = points.map(({ p, n, s }) => {
      const off = floor > floors ? .7 : hill(s, z - low)
      return [p[0] + n[0] * off, p[1] + n[1] * off]
    })
    points.forEach(({ p }, i) => {
      const j = (i + 1) % points.length, q = points[j].p, a = edge[i], b = edge[j]
      mesh.wall(a, b, z - .24, z, outward(a, b), CAST, WHITE)
      mesh.face([[...a, z], [...b, z], [...q, z], [...p, z]], [0, 0, 1], CAST, WHITE)
      mesh.under(.62, 0, () => mesh.face([[...a, z - .24], [...b, z - .24], [...q, z - .24], [...p, z - .24]], [0, 0, -1], CAST, WHITE))
    })
  }
}

/** The St. Regis: three stems of glass, each a stack of frustums that swell and shrink in turn. */
function regis(mesh) {
  const stems = [[[[672.4, -89.4], [698.7, -89], [699.1, -116.9], [672.9, -116.9]], 349, 1], [[[699.1, -120.1], [698.7, -92.6], [725.4, -92.6], [725.9, -119.8]], 259, 0], [[[725.9, -124], [725.4, -96], [751.7, -95.7], [752.6, -123.6]], 179, 1]]
  const GLASSES = [[54, 92, 104], [70, 112, 122], [92, 132, 138], [110, 148, 152], [132, 164, 166], [150, 178, 178]]
  for (const [ring, tall, swell] of stems) {
    const tier = 45.4, count = Math.ceil(tall / tier), z = 181
    for (let k = 0; k < count; k++) {
      const low = z + k * tier, high = z + Math.min(tall, (k + 1) * tier), wide = (k + swell) % 2, share = t => .90 + .15 * (wide ? t : 1 - t)
      slope(mesh, scaled(ring, share(0)), scaled(ring, share((high - low) / tier)), low, high, GLASS, GLASSES[Math.min(5, Math.floor(k * 6 / 8))], { bay: 1.5, storey: 3.5 })
      if (k === count - 1) flat(mesh, scaled(ring, share((high - low) / tier)), high, CAST, [150, 152, 150])
    }
  }
}

/** 150 North Riverside stands on a foot a third as wide as itself, because railways run on both sides of it. */
function riverside(mesh, front) {
  const wide = [[-1052.6, -361.2], [-1015, -360.6], [-1016.6, -287.4], [-1052, -288]], narrow = wide.map(([x, y]) => [-1034 + (x + 1034) * .33, y * .985 - 5]), z = 180, colour = [96, 122, 134]
  block(mesh, narrow, z - 3, z + 12, GLASS, colour, { bay: 1.6, storey: 5, cap: false })
  slope(mesh, narrow, wide, z + 12, z + 38, GLASS, colour, { bay: 1.6, storey: 4 })
  block(mesh, wide, z + 38, z + 218, GLASS, colour, { bay: 1.55, storey: 4 })
  block(mesh, scaled(wide, .92), z + 218, z + 226, GLASS, colour, { bay: 1.55, storey: 4 })
}

/** The store under a roof as thin as a laptop. */
function apple(mesh, front) {
  const ring = [[191.6, 125], [220.4, 125.4], [220, 149.4], [191.7, 148.6]], roof = 194.4, foot = 178
  mesh.under(.8, .1, () => block(mesh, ring, foot, roof - .2, GLASS, [120, 128, 126], { bay: 3, storey: 9, cap: false }))
  const lid = scaled(ring, 1.16)
  block(mesh, lid, roof, roof + .35, PAINT, [176, 178, 180])
  mesh.under(.7, .25, () => flat(mesh, lid, roof, BOARDS, [170, 130, 88], -1))
  for (const [x, y] of scaled(ring, .82)) mesh.turned([x, y], [[.28, foot], [.28, roof]], 8, STEEL, [190, 190, 188])
}

/** Marina City's theatre, a saddle of lead, and the block on arched legs behind it. */
function marinaBlock(mesh, front) {
  const [x, y] = [-258, 6.8], ground = front.surface(x, y) ?? 183, LEAD = [112, 114, 112], steps = 40
  const rim = k => {
    const a = k / steps * TURN, c = Math.cos(a), s = Math.sin(a), squash = Math.abs(c) ** 4 + Math.abs(s) ** 4, r = squash ** -.25
    return [x + c * r * 24, y + s * r * 13.6, ground + 11.5 + 8.5 * c * c - 3.5 * s * s]
  }
  for (let k = 0; k < steps; k++) {
    const a = rim(k), b = rim(k + 1), out = outward(a, b), foot = p => [x + (p[0] - x) * .93, y + (p[1] - y) * .93, ground - .5]
    mesh.face([foot(a), foot(b), b, a], [...out, 0], STEEL, LEAD)
    // The roof sags between its high ends.
    for (let i = 0; i < 5; i++) {
      const at = (p, t) => [x + (p[0] - x) * t, y + (p[1] - y) * t, ground + 11.5 + (p[2] - ground - 11.5) * t * t]
      mesh.face([at(a, i / 5), at(b, i / 5), at(b, (i + 1) / 5), at(a, (i + 1) / 5)], [0, 0, 1], STEEL, LEAD)
    }
  }
  // The low restaurants at the feet of the towers, glass between concrete, down to the quay.
  const low = [[-275, -45], [-192.4, -42.4], [-193, -19], [-275.4, -19.8]], top = ground + 4.2
  block(mesh, low, 176, top, GLASS, [86, 92, 88], { bay: 2.4, storey: 3.6 })
  ledge(mesh, low, top - .5, .5, .8, [184, 178, 162])
  flat(mesh, low, top + .3, SLABS, [176, 170, 158])
  const slab = [[-284.4, 32.4], [-187.7, 34.4], [-188.2, 50.3], [-285, 48]], z = front.surface(-236, 42) ?? 183, SHELL = [184, 178, 162]
  block(mesh, slab, z + 9, z + 38, FRONT, SHELL, { bay: 1.55, storey: 3.3 })
  flat(mesh, slab, z + 9, CAST, SHELL, -1)
  for (let k = 0; k < 13; k++) for (const across of [0, 1]) {
    const t = (k + .5) / 13, p = [-284.4 + 96.6 * t, (across ? 48.4 : 33) + 2 * t]
    mesh.turned(p, [[.7, z - .5], [.6, z + 4], [1.2, z + 6.6], [3.2, z + 9]], 8, CAST, SHELL)
  }
}

export const CHICAGO = [wrigley, tribune, jewelers, guarantee, reidMurdoch, aqua, regis, riverside, apple, marinaBlock]
