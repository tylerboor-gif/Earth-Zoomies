import { gizaNoise as noise } from './giza-layout.js'
import { randomFrom } from './masonry.js'
import { riverCenter } from './babylon-life.js'
import { BRIDGE, CITY, MARKET, PALACE, SHAFT, STAIRS, TEMPLES, TERRACES, WAY, WELLS, ZIGGURAT, babylonTerrain, fromRiver, moatDepth, outsideCity } from './babylon-site.js'

// Where everything stands: blocks of houses, garden beds, trees and palms. Plain numbers only, shared
// by the scenery and by the walls you bump into.

const TAU = Math.PI * 2

/**
 * One city block, w by d metres, of courtyard houses that share their walls.
 * masses: [x, z, half x, half z, height, base], courts: [x, z, half x, half z], doors: [x, z, nx, nz].
 */
export function cityBlock(seed, w, d) {
  const r = randomFrom(seed), masses = [], courts = [], doors = [], roofs = []
  const plot = (x0, x1, z0, z1) => {
    const a = x1 - x0, b = z1 - z0
    if (a > 17 || b > 17) { const t = .42 + r() * .16; return a > b ? (plot(x0, x0 + a * t, z0, z1), plot(x0 + a * t, x1, z0, z1)) : (plot(x0, x1, z0, z0 + b * t), plot(x0, x1, z0 + b * t, z1)) }
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, low = 3.3 + r() * .9
    const put = (l, r_, n, f, h, base = 0) => { masses.push([(l + r_) / 2, (n + f) / 2, (r_ - l) / 2, (f - n) / 2, h, base]); if (!base) roofs.push([(l + r_) / 2, (n + f) / 2, (r_ - l) / 2, (f - n) / 2, h]) }
    if (a < 10.4 || b < 9.4) put(x0, x1, z0, z1, low + (r() < .5 ? 2.9 : 0))
    else {
      // four wings around a court, one of them two floors high
      const t = 3.1 + r() * .7, tall = Math.floor(r() * 4), h = k => low + (k === tall ? 2.8 + r() * .6 : (k + tall) % 3 === 0 ? .7 : 0)
      put(x0, x1, z0, z0 + t, h(0)); put(x0, x1, z1 - t, z1, h(1)); put(x0, x0 + t, z0 + t, z1 - t, h(2)); put(x1 - t, x1, z0 + t, z1 - t, h(3))
      courts.push([x, z, a / 2 - t, b / 2 - t])
      if (r() < .4) put(x0 + .3, x0 + 4.6, z0 + .3, z0 + t - .3, h(0) + 2.7, h(0))
    }
    const edge = [[0, 1, z1 - d / 2], [0, -1, -d / 2 - z0], [1, 0, x1 - w / 2], [-1, 0, -w / 2 - x0]].filter(e => Math.abs(e[2]) < .01)
    if (edge.length) { const [nx, nz] = edge[Math.floor(r() * edge.length)]; doors.push([nx ? (nx > 0 ? x1 : x0) : x + (r() - .5) * a * .4, nz ? (nz > 0 ? z1 : z0) : z + (r() - .5) * b * .4, nx, nz]) }
  }
  plot(-w / 2, w / 2, -d / 2, d / 2)
  return { w, d, masses, courts, doors, roofs }
}
export const BLOCK_SEEDS = Object.freeze([11, 24, 37, 50, 63])
export const SMALL_SEEDS = Object.freeze([5, 18, 33, 46])
export const BIG = Object.freeze([44, 35]), SMALL = Object.freeze([20, 15])
let kits
export const blockKits = () => (kits ??= [...BLOCK_SEEDS.map(s => cityBlock(s, ...BIG)), ...SMALL_SEEDS.map(s => cityBlock(s, ...SMALL))])

/** Rectangles [x0, x1, z0, z1] in the city that no house may stand on. */
const kept = [
  [-93, 86, -143, 64], [-19, 19, -470, -140], [ZIGGURAT.x - ZIGGURAT.precinct.halfX - 7, ZIGGURAT.x + ZIGGURAT.precinct.halfX + 7, ZIGGURAT.z - ZIGGURAT.precinct.halfZ - 7, ZIGGURAT.z + ZIGGURAT.precinct.halfZ + 7],
  [MARKET.x0 - 2, MARKET.x1 + 2, MARKET.z0 - 2, MARKET.z1 + 2], [-230, -90, BRIDGE.z - 8, BRIDGE.z + 8],
  ...TEMPLES.map(({ x, z, w, d }) => [x - w - 6, x + w + 6, z - d - 6, z + d + 6]),
]
const free = (x, z, a, b) => !kept.some(([x0, x1, z0, z1]) => x + a > x0 && x - a < x1 && z + b > z0 && z - b < z1)

let city
/** Houses: { kit, x, y, z, turned, tall }, turned by a half circle or not, so that streets stay straight. */
export function cityPlan() {
  if (city) return city
  const r = randomFrom(2261), blocks = [], orchards = []
  const inside = (x, z, a, b) => x + a < CITY.east - 6 && z - b > CITY.north + 6 && z + b < CITY.south - 6 && fromRiver(x - a, z) > 13 && fromRiver(x - a, z - b) > 13 && fromRiver(x - a, z + b) > 13 && x > riverCenter(z)
  const put = (kit, x, z) => blocks.push({ kit, x, y: babylonTerrain(x, z) - .1, z, turned: r() < .5, tall: .94 + r() * .22 })
  for (let i = -4; i < 8; i++) for (let k = 0; k < 13; k++) {
    const x = i * 52, z = 38 - k * 42.5
    if (inside(x, z, 22, 17.5) && free(x, z, 22, 17.5)) { if (r() < .13) orchards.push([x, z, 20, 15.5]); else put(Math.floor(r() * BLOCK_SEEDS.length), x, z); continue }
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const X = x + a * 11.4, Z = z + b * 9.3; if (inside(X, Z, 10, 7.5) && free(X, Z, 10, 7.5)) r() < .3 ? orchards.push([X, Z, 9, 6.5]) : put(BLOCK_SEEDS.length + Math.floor(r() * SMALL_SEEDS.length), X, Z) }
  }
  // the newer town across the river, thinning out, and a few farmsteads along the roads
  for (let i = 0; i < 7; i++) for (let k = 0; k < 11; k++) {
    const x = -318 - i * 52, z = 66 - k * 43
    if (r() < 1.12 - i * .16 && fromRiver(x + 22, z) > 15 && Math.abs(z - BRIDGE.z) > 21) put(Math.floor(r() * BLOCK_SEEDS.length), x, z)
  }
  for (let i = 0; i < 60; i++) {
    const s = r() < .5 ? -1 : 1, x = s * (46 + r() * 330), z = 150 + r() * 330
    if (fromRiver(x, z) > 24 && outsideCity(x, z) > 62 && !blocks.some(b => Math.abs(b.x - x) < 34 && Math.abs(b.z - z) < 30)) put(BLOCK_SEEDS.length + Math.floor(r() * SMALL_SEEDS.length), x, z)
  }
  blocks.orchards = orchards
  return city = blocks
}

/** Garden beds: { x0, x1, z0, z1, y, kind } on the ground and on every terrace, never where one walks or falls. */
export function gardenBeds() {
  const beds = [], add = (x0, x1, z0, z1, y, kind) => { if (x1 - x0 > .8 && z1 - z0 > .8) beds.push({ x0, x1, z0, z1, y, kind }) }
  const both = (a, b, ...rest) => { add(a, b, ...rest); add(-b, -a, ...rest) }
  // in front of the arches, and between the stairs and the water
  both(37, 73, 8.4, 13, 0, 'deep'); both(48, 73, 22, 34, 0, 'grove'); both(39, 44, 20, 34, 0, 'flower'); both(17.6, 21, 9, 33, 0, 'flower'); both(26, 72, 41, 47, 0, 'grove')
  both(78, 86, -120, 34, 0, 'grove')
  TERRACES.forEach((t, i) => {
    const next = TERRACES[i + 1], X = t.half, y = t.y
    if (next) {
      const N = next.half, wall = next.front
      both(N + 1, N + 3.6, next.back + 4, wall - 3, y, 'deep')                           // against the wall above
      both(23, N - 2, wall + .9, wall + 3.6, y, 'deep')
      both(X - 4.6, X - .9, t.back + 7, t.front - 7, y, 'edge')
      both(i ? 14 : 36.5, X - 7, t.front - 4.6, t.front - .9, y, 'edge')
      add(-X + 7, X - 7, t.back + .9, t.back + Math.max(3, next.back - t.back - 3), y, 'edge')
      if (!i) { both(25, 34, -13.4, -8.6, y, 'flower'); both(38, 64, -8, -3.4, y, 'grove') }
    } else {
      both(X - 6.6, X - .9, t.back + 7, t.front - 7, y, 'grove'); both(9.4, X - 7, t.front - 5, t.front - .9, y, 'edge')
      both(12, 24, t.back + .9, t.back + 4, y, 'edge'); both(8.6, 21, -79, -71, y, 'flower')
    }
  })
  return beds
}

let garden
/** What grows in the gardens: lists of [x, y, z, size, turn]. */
export function gardenPlan() {
  if (garden) return garden
  const r = randomFrom(604), out = { fig: [], plane: [], pomegranate: [], tamarisk: [], almond: [], palm: [], young: [], cypress: [] }
  const grid = new Map()
  const crowded = (x, y, z, d) => { const k = `${Math.round(y / 9)}`; const list = grid.get(k) ?? []; if (list.some(p => Math.hypot(p[0] - x, p[1] - z) < (d + p[2]) / 2)) return true; list.push([x, z, d]); grid.set(k, list); return false }
  const put = (kind, x, y, z, size, room) => { if (!crowded(x, y, z, room)) out[kind].push([x, y, z, size * 1.22, r() * TAU]) }
  for (const b of gardenBeds()) {
    const wide = Math.min(b.x1 - b.x0, b.z1 - b.z0), area = (b.x1 - b.x0) * (b.z1 - b.z0), tries = Math.ceil(area / 3.2)
    if (b.kind === 'flower') { for (let i = 0; i < area / 22; i++) put(r() < .5 ? 'pomegranate' : 'almond', b.x0 + 1 + r() * (b.x1 - b.x0 - 2), b.y + .5, b.z0 + 1 + r() * (b.z1 - b.z0 - 2), .5 + r() * .2, 6); continue }
    for (let i = 0; i < tries; i++) {
      const x = b.x0 + 1 + r() * (b.x1 - b.x0 - 2), z = b.z0 + 1 + r() * (b.z1 - b.z0 - 2), k = r(), y = b.y + .5
      // the way in, the stairs and the wells stay open to the sky
      if (Math.abs(x) < 9 || WELLS.some(w => Math.abs(x - w.x) < 7 && z > w.z0 - 4 && z < w.z1 + 4 && b.y < 20)) continue
      if (wide < 3.2) put(k < .4 ? 'young' : k < .75 ? 'pomegranate' : 'cypress', x, y, z, k < .4 ? .55 + r() * .25 : .55 + r() * .3, 4.4)
      else if (k < .26) put('palm', x, y, z, .78 + r() * .45, 4.4)
      else if (k < .40) put('young', x, y, z, .5 + r() * .25, 3.3)
      else if (k < .54) put('fig', x, y, z, .9 + r() * .45, 6)
      else if (k < .64) put('tamarisk', x, y, z, .8 + r() * .45, 5.8)
      else if (k < .76) put('pomegranate', x, y, z, .65 + r() * .3, 4)
      else if (k < .86) put('almond', x, y, z, .7 + r() * .35, 4.8)
      else if (k < .93) put('cypress', x, y, z, .7 + r() * .45, 3.2)
      else if (b.y < 30) put('plane', x, y, z, 1.1 + r() * .45, 8.4)
    }
  }
  return garden = out
}

let country
/** Palms and orchard trees around the city and in its courts: lists of [x, y, z, size, turn]. */
export function countryPlan() {
  if (country) return country
  const r = randomFrom(977), palms = [], trees = [], blocks = cityPlan(), all = blockKits(), T = babylonTerrain
  const cells = new Map(), key = (x, z) => `${Math.floor(x / 60)},${Math.floor(z / 60)}`
  for (const b of blocks) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const q = `${Math.floor(b.x / 60) + i},${Math.floor(b.z / 60) + k}`; cells.has(q) ? cells.get(q).push(b) : cells.set(q, [b]) }
  const built = (x, z, gap = 1.6) => (cells.get(key(x, z)) ?? []).some(b => Math.abs(b.x - x) < all[b.kit].w / 2 + gap && Math.abs(b.z - z) < all[b.kit].d / 2 + gap)
  const palm = (x, z, s = .8 + r() * .45) => palms.push([x, T(x, z) - .2, z, s, r() * TAU])
  for (const b of blocks) for (const [x, z, a, c] of all[b.kit].courts) if (a > 2.4 && c > 2.2 && r() < .55) palm(b.x + (b.turned ? -x : x), b.z + (b.turned ? -z : z), .62 + r() * .3)
  // walled date gardens between the houses
  for (const [x, z, a, c] of blocks.orchards) for (let u = -a + 2; u < a; u += 5.6) for (let v = -c + 2; v < c; v += 5.4) { const X = x + u + r() * 1.6, Z = z + v + r() * 1.6; r() < .78 ? palm(X, Z, .75 + r() * .45) : trees.push([X, T(X, Z) - .2, Z, .7 + r() * .3, r() * TAU]) }
  // two rows behind the walls of the way, and along the inner side of the moat
  for (const s of [-1, 1]) for (let z = 118; z < WAY.z1; z += 9.5) { palm(s * (22.5 + r()), z, .95 + r() * .2); if (r() < .8) palm(s * (31 + r() * 3), z + 5, .85 + r() * .3) }
  for (let x = -176; x < CITY.east; x += 11) if (Math.abs(x) > 24) palm(x + r() * 4, CITY.south + CITY.moat.to + 4 + r() * 3)
  // palms and figs in the lane between the two walls
  for (let x = -150; x < CITY.east - 10; x += 8.5) if (Math.abs(x) > 27) { const X = x + r() * 3, Z = CITY.south + 9.5 + r() * 3; r() < .66 ? palm(X, Z, .85 + r() * .4) : trees.push([X, T(X, Z) - .2, Z, .75 + r() * .3, r() * TAU]) }
  for (let i = 0, tries = 0; i < 1500 && tries < 24000; tries++) {
    const bank = r() < .42, z = bank ? (r() - .5) * 1500 : -560 + r() * 1300, side = r() < .5 ? -1 : 1
    const x = bank ? riverCenter(z) + side * (34 + r() * r() * 110) : -620 + r() * 1300
    if (fromRiver(x, z) < 5 || moatDepth(x, z) > 0 || built(x, z) || (outsideCity(x, z) < CITY.moat.to + 3 && outsideCity(x, z) > -8 && x > riverCenter(z))) continue
    const town = outsideCity(x, z) < 0 && x > riverCenter(z)
    if (town && (fromRiver(x, z) > 15 || !free(x, z, 1, 1)) || (Math.abs(x) < 24 && z > 0) || (!town && noise(x / 52 + 5, z / 52) < .5)) continue
    if (r() < .74) palm(x, z); else trees.push([x, T(x, z) - .2, z, .7 + r() * .55, r() * TAU]); i++
  }
  return country = { palms, trees }
}
export { PALACE, SHAFT, STAIRS }
