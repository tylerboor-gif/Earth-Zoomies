import { gizaNoise as noise } from './giza-layout.js'
import { randomFrom } from './masonry.js'
import { HOUSE_KINDS, houseWings } from './rhodes-house.js'
import { RISER, SHEDS, STOA, TERRACE, TERRACED, THEATRE, WALL_PATH, islandHeight as T, smooth, terraced, wildHeight } from './rhodes-layout.js'

// Where every house, tree, vine row and field wall of the island stands. Shared by the scenery and by the
// walls you bump into. Rhodes was laid out on a grid by Hippodamos, so its streets run straight up the slope.

/** Middles of the streets that climb the town, as distances from the middle axis: [x, from z, to z]. */
export const STREETS = Object.freeze([[-65.6, 137, 322], [65.6, 137, 322], [-99.7, 137, 326], [99.7, 137, 326], [-134.5, 20, 326], [134.5, 20, 178], [-169.3, 46, 322], [169.3, 48, 176], [-204, 142, 304], [204, 142, 304]].map(Object.freeze))
/** Level lanes across the town, from terrace to wall: their middles in z. */
export const LANES = Object.freeze([38.6, 71.4, 104.2, 134.4, 167.6, 200.4, 233.2, 266, 298.8])
/** Country roads: from the wall and the terrace out to the farms. */
export const ROADS = Object.freeze([
  [[0, 303], [8, 350], [-34, 420], [-18, 500], [46, 580], [30, 680], [-40, 800]],
  [[-110, 334], [-164, 402], [-250, 452], [-322, 560], [-300, 690]], [[110, 334], [176, 396], [286, 440], [352, 540], [330, 680]],
  [[-8, 350], [-164, 402]], [[8, 350], [176, 396]], [[186, 84], [262, 130], [352, 180], [470, 230]], [[-186, 84], [-262, 130], [-352, 190], [-470, 250]],
])
export function roadDistance(x, z) {
  let best = 1e9
  for (const line of ROADS) for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
  }
  return best
}
/** Distance to the city wall, positive inside the town. */
export function insideWall(x, z) {
  const a = Math.abs(x); let odd = false, best = 1e9; const path = [[0, -9], ...WALL_PATH, [0, 304]]
  path.forEach(([bx, bz], i) => {
    const [ax, az] = path[(i + path.length - 1) % path.length]
    if ((az > z) !== (bz > z) && a < (bx - ax) * (z - az) / (bz - az) + ax) odd = !odd
    if (ax || bx) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((a - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(a - ax - dx * t, z - az - dz * t)) }
  })
  return odd ? best : -best
}
const theatreGap = (x, z) => Math.max(Math.abs(x - THEATRE.x) - 24, Math.abs(z - THEATRE.z + 14) - 14, 0) === 0 ? 0 : Math.hypot(x - THEATRE.x, z - THEATRE.z) - THEATRE.radius - THEATRE.rows * THEATRE.step
/** Open ground: not built on, not a quay, street or road. */
const free = (x, z, gap) => {
  const a = Math.abs(x)
  if (a < TERRACE.half + 3 + gap && z > 76 && z < TERRACE.front + 3 + gap) return false
  if (a < 106 + gap && z < 97 + gap || a < 137 && z > 76 && z < 157) return false
  if (z > THEATRE.z - 30 ? theatreGap(x, z) < 3 + gap : false) return false
  return Math.abs(insideWall(x, z)) > 4 + gap
}

let plan
export function cityPlan() {
  if (plan) return plan
  const r = randomFrom(408), houses = [], olives = [], pines = [], cypresses = [], broad = [], vines = [], fieldWalls = [], scrub = []
  const lot = (x, z, turn, { wide = 14.2, kinds = HOUSE_KINDS, farm = false } = {}) => {
    const level = Math.abs(x) < 135 && z > 78 && z < 155 ? 3.4 : null, ys = [[-5, -5], [5, -5], [-5, 5], [5, 5]].map(([u, v]) => T(x + u, z + v)), y = level ?? Math.max(...ys) * .7 + Math.min(...ys) * .3
    if (y < 2.6 || (level === null && Math.max(...ys) - Math.min(...ys) > 7)) return false
    const s = wide / 14.2 * (.94 + r() * .10)
    houses.push({ kit: kinds === HOUSE_KINDS ? Math.floor(r() * kinds) : kinds[Math.floor(r() * kinds.length)], x, y: y - .1, z, s, tall: s * (.96 + r() * .16), turn: turn + (r() - .5) * .04, farm }); return true
  }
  // ---- the town: pairs of houses back to back between the climbing streets
  const rows = [15, 29.4, 47.8, 62.2, 80.6, 95, 113.4, 124, 144, 158.4, 176.8, 191.2, 209.6, 224, 242.4, 256.8, 275.2, 289.6, 308]
  for (const s of [-1, 1]) for (let k = 0; k < 11; k++) for (const [i, z] of rows.entries()) {
    const a = 75 + k * 14.6 + (k >> 1) * 5.6 + (k ? 0 : 1), x = s * a
    if (z < 135 && (a < 112 || (a < 137 && z > 76))) { if (!(s > 0 && z === 124 && k < 4)) continue }
    else if (!free(x, z, 7) || insideWall(x, z) < 9) continue
    if (r() < .055) { broad.push([x, z, .9 + r() * .3]); continue }
    lot(x + (r() - .5) * .8, z + (r() - .5) * .8, i % 2 ? 0 : Math.PI)
  }
  // ---- farms among the terraces, singly or in small hamlets, each with its cypresses
  for (let i = 0, tries = 0; i < 74 && tries < 4000; tries++) {
    const x = (r() - .5) * 1240, z = 90 + r() * 640, y = T(x, z)
    if (y < 5 || y > 128 || insideWall(x, z) > -22 || roadDistance(x, z) < 8 || noise(x / 90 + 4, z / 90 + 9) < .42) continue
    if (houses.some(h => h.farm && Math.hypot(h.x - x, h.z - z) < (r() < .4 ? 17 : 46))) continue
    if (lot(x, z, Math.atan2(-x * .4, -z) + (r() - .5) * .8, { wide: 13, farm: true })) { i++; for (let k = 0; k < 3; k++) if (r() < .6) cypresses.push([x + (r() < .5 ? -1 : 1) * (9 + r() * 3), z + (r() - .5) * 14, .8 + r() * .5]) }
  }
  const cells = new Map()
  for (const h of houses) { const key = `${Math.floor(h.x / 16)},${Math.floor(h.z / 16)}`; cells.has(key) ? cells.get(key).push(h) : cells.set(key, [h]) }
  const built = (x, z, gap = 9.5) => { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const h of cells.get(`${Math.floor(x / 16) + i},${Math.floor(z / 16) + k}`) ?? []) if (Math.hypot(h.x - x, h.z - z) < gap) return true; return false }
  const slope = (x, z, e = 2) => Math.hypot(T(x + e, z) - T(x - e, z), T(x, z + e) - T(x, z - e)) / (2 * e)

  /** Moves a point up or down the slope to the middle of its terrace, clear of the walls. */
  const onLevel = (x, z) => { const e = 1.5, gx = (wildHeight(x + e, z) - wildHeight(x - e, z)) / (2 * e), gz = (wildHeight(x, z + e) - wildHeight(x, z - e)) / (2 * e), g = gx * gx + gz * gz, w = wildHeight(x, z) / TERRACED, k = g > .004 ? Math.max(-3.5, Math.min(3.5, (Math.floor(w) + .44 - w) * TERRACED / Math.sqrt(g))) / Math.sqrt(g) : 0; return [x + gx * k, z + gz * k] }
  // ---- groves and vineyards on the terraces: whole fields of one kind, not a sprinkling
  const field = (x, z) => noise(x / 74 + 13, z / 74 + 3)
  for (let gx = -640; gx < 640; gx += 7.4) for (let gz = 96; gz < 880; gz += 7.4) {
    const [x, z] = onLevel(gx + (r() - .5) * 3.4, gz + (r() - .5) * 3.4), y = wildHeight(x, z), f = terraced(x, z, y)
    if (f < .5 || insideWall(x, z) > -7 || roadDistance(x, z) < 4 || built(x, z)) continue
    const kind = field(x, z)
    if (kind > .50 && kind < .505) continue
    if (kind < .56) { if (r() < .95) olives.push([x, z, .78 + r() * .5]) }
    else if (slope(x, z, 5) < .75) {
      const e = 9, a = Math.atan2(T(x + e, z) - T(x - e, z), T(x, z + e) - T(x, z - e)) // rows follow the contour
      for (const off of slope(x, z, 5) > .4 ? [0] : [-2.8, 0, 2.8]) { const vx = x + Math.sin(a) * off, vz = z + Math.cos(a) * off; vines.push([vx, T(vx, vz) - .05, vz, .9 + r() * .2, a]) }
    }
  }
  // ---- dry walls hold up every terrace: they run where the ground steps from one level to the next
  const WALL_AT = RISER - .05, G = 6.5, raw = new Map(), at = (i, k) => { const key = i * 4096 + k; let v = raw.get(key); if (v === undefined) raw.set(key, v = wildHeight(i * G, k * G)); return v }
  for (let i = -98; i < 98; i++) for (let k = 14; k < 135; k++) {
    const q = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], mx = (i + .5) * G, mz = (k + .5) * G, lo = Math.min(...q), hi = Math.max(...q)
    if (hi < 12 || terraced(mx, mz, (lo + hi) / 2) < .62 || insideWall(mx, mz) > -6 || roadDistance(mx, mz) < 4 || built(mx, mz, 11)) continue
    for (let n = Math.ceil(lo / TERRACED - WALL_AT); (n + WALL_AT) * TERRACED < hi; n++) {
      const level = (n + WALL_AT) * TERRACED, cut = [], c = [[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]]
      for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; if ((a < level) !== (b < level)) { const t = (level - a) / (b - a), [ax, az] = c[e], [bx, bz] = c[(e + 1) % 4]; cut.push([(ax + (bx - ax) * t) * G, (az + (bz - az) * t) * G]) } }
      if (cut.length !== 2) continue
      const [[ax, az], [bx, bz]] = cut, length = Math.hypot(bx - ax, bz - az); if (length < .8) continue
      fieldWalls.push([(ax + bx) / 2, n * TERRACED, (az + bz) / 2, length / 6 + .05, TERRACED / 2.65 * (1.02 + r() * .10), 1, -Math.atan2(bz - az, bx - ax)])
    }
  }
  // ---- wild trees: umbrella pines on the capes and crests, cypresses in rows and clumps, broad trees in the valley
  for (let i = 0; i < 5200; i++) {
    const x = (r() - .5) * 1500, z = -10 + r() * 1000, y = T(x, z)
    if (y < 3.2 || y > 210 || !free(x, z, 3) || built(x, z) || roadDistance(x, z) < 5 || terraced(x, z, y) > .3 || slope(x, z) > .9) continue
    const wood = noise(x / 60 + 5, z / 60), town = insideWall(x, z) > 0
    if (town) { if (r() < .16) (r() < .5 ? cypresses : broad).push([x, z, .7 + r() * .4]) }
    else if (wood > .47) (noise(x / 38, z / 38 + 4) > .5 || y < 22 ? pines : r() < .55 ? cypresses : broad).push([x, z, .8 + r() * .55])
    else if (r() < .7) scrub.push([x, z, .7 + r() * 1.3])
  }
  for (const line of ROADS) for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], length = Math.hypot(bx - ax, bz - az), nx = (bz - az) / length, nz = (ax - bx) / length; if ((i + line.length) % 3 === 0) continue
    for (let u = 4; u < length; u += 6.5) for (const s of [-1, 1]) if (r() < .86) cypresses.push([ax + (bx - ax) * u / length + nx * s * 4.4, az + (bz - az) * u / length + nz * s * 4.4, .85 + r() * .4])
  }
  // ---- by hand: the terrace, the square at the foot of the stair and the quays
  const level = [], put = (list, x, y, z, s) => level.push([list, x, y, z, s])
  for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) put('cypresses', s * 54, TERRACE.top, 146 + i * 17.5, 1.15 + r() * .2); for (let i = 0; i < 5; i++) put('olives', s * (41 + (i % 2) * 4), TERRACE.top, 184 + i * 21, .85 + r() * .2); for (let i = 0; i < 3; i++) put('cypresses', s * (20 + i * 15), TERRACE.top, 290, 1.1 + r() * .2) }
  for (const s of [-1, 1]) { put('broad', s * 19.5, 3.4, 92, .95); put('broad', s * 19.5, 3.4, 106, .9); put('pines', s * 88, 4, 40, .8); put('pines', s * 99, 4, 71, .75) }
  const settle = (list, name) => list.filter(([x, z]) => !built(x, z, 8) && T(x, z) > 2.4 && !(Math.abs(insideWall(x, z)) < 3.4)).map(([x, z, s]) => [x, T(x, z) - .15, z, s, r() * 6.283]).concat(level.filter(l => l[0] === name).map(([, x, y, z, s]) => [x, y - .05, z, s, r() * 6.283]))
  return plan = { houses, vines, fieldWalls, scrub: settle(scrub, ''), olives: settle(olives, 'olives'), pines: settle(pines, 'pines'), cypresses: settle(cypresses, 'cypresses'), broad: settle(broad, 'broad') }
}

export function planSolids({ houses, olives, pines, cypresses, broad }, add) {
  for (const h of houses) {
    const c = Math.cos(h.turn), s = Math.sin(h.turn)
    for (const w of houseWings(h.kit)) { const x = w.x * h.s, z = w.z * h.s; add(h.x + x * c + z * s, h.z - x * s + z * c, w.w / 2 * h.s, w.d / 2 * h.s, h.y - 6, h.y + w.h * h.tall, h.turn) }
  }
  for (const [x, y, z, s] of [...cypresses, ...olives, ...pines, ...broad]) if (Math.hypot(x, z - 200) < 520) add(x, z, .32 * s, .32 * s, y, y + 3.2 * s)
}
export { SHEDS, STOA, smooth }
