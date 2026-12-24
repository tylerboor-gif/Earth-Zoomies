import { Solids } from './solids.js'
import { blockKits, cityPlan, countryPlan, gardenBeds, gardenPlan } from './babylon-plan.js'
import { BRIDGE, CITY, GATE, HALL, MARKET, PALACE, SHAFT, STAIRS, TEMPLES, TERRACES, WAY, WELLS, ZIGGURAT, babylonTerrain, fromRiver, moatDepth, zigguratTop } from './babylon-site.js'
import { riverCenter } from './babylon-life.js'

export { TERRACES }

export const BABYLON = Object.freeze({
  id: 'hanging-gardens',
  name: 'Hanging Gardens of Babylon',
  lat: 32.5421,
  lon: 44.4210,
  base: 32,
  gateHeight: 170,
  radiusX: 52,
  radiusY: 36,
  tilt: 24 * Math.PI / 180,
  range: 2400,
})

export const RETURN_GATE = Object.freeze({ x: 0, y: 76, z: 163, radiusX: 36, radiusY: 29 })

const northMeters = 111195
const eastMeters = northMeters * Math.cos(BABYLON.lat * Math.PI / 180)

export function babylonLocal({ lat, lon, altitude }) {
  return { x: (lon - BABYLON.lon) * eastMeters, y: altitude - BABYLON.base, z: (BABYLON.lat - lat) * northMeters }
}

export function babylonPosition({ x, y, z }) {
  return { lat: BABYLON.lat - z / northMeters, lon: BABYLON.lon + x / eastMeters, altitude: BABYLON.base + y }
}

export function babylonApproach(gateAltitude) {
  return { ...babylonPosition({ x: 0, y: gateAltitude - BABYLON.base + 60, z: 130 }),
    pitch: -Math.atan2(60, 130) }
}

export function crossGate(from, to, gate, direction = 0) {
  const tilt = gate.tilt ?? 0
  const sine = Math.sin(tilt)
  const cosine = Math.cos(tilt)
  const distance = point => (point.y - gate.y) * sine + (point.z - gate.z) * cosine
  const a = distance(from)
  const b = distance(to)
  if (a === 0 || a * b > 0 || (direction > 0 && b <= a) || (direction < 0 && b >= a)) return undefined
  const fraction = a / (a - b)
  const x = from.x + (to.x - from.x) * fraction - gate.x
  const y = from.y + (to.y - from.y) * fraction - gate.y
  const z = from.z + (to.z - from.z) * fraction - gate.z
  const rise = y * cosine - z * sine
  if ((x / gate.radiusX) ** 2 + (rise / gate.radiusY) ** 2 > 1) return undefined
  return { x, rise, fraction, fromSouth: a > 0 }
}

// ---- solids
const solids = new Solids({ later: () => { addCity(); addPlants() } })
const slab = (x0, x1, z0, z1, bottom, top) => { if (x1 - x0 > .01 && z1 - z0 > .01 && top > bottom) solids.add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top) }
/** What is left of a rectangle when upright holes [x0, x1, z0, z1] are cut through it, as slabs. */
export function around(x0, x1, z0, z1, holes) {
  const list = [], cuts = [...new Set([z0, z1, ...holes.flatMap(h => [h[2], h[3]])])].filter(z => z >= z0 && z <= z1).sort((a, b) => a - b)
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i], gaps = holes.filter(h => h[2] < b && h[3] > a).sort((p, q) => p[0] - q[0]); let x = x0
    for (const [l, r] of gaps) { if (l > x) list.push([x, l, a, b]); x = Math.max(x, r) }
    if (x < x1) list.push([x, x1, a, b])
  }
  return list
}
/** Steps up under a round arch: [height, half width there], from the springing to the crown. */
export const archSteps = (half, spring, n = 5) => Array.from({ length: n }, (_, i) => ({ y: spring + half * Math.sin((i + .5) / n * Math.PI / 2), next: spring + half * Math.sin(Math.min(1, (i + 1.5) / n) * Math.PI / 2), half: half * Math.cos((i + .6) / n * Math.PI / 2) }))
/** A wall across z with one arched opening in it. */
function archWall(x0, x1, z0, z1, bottom, top, x, half, spring) {
  slab(x0, x - half, z0, z1, bottom, top); slab(x + half, x1, z0, z1, bottom, top); archTop(x, half, spring, z0, z1, top)
}
function archTop(x, half, spring, z0, z1, top) {
  const steps = archSteps(half, spring)
  for (const { y, half: w } of steps) for (const s of [-1, 1]) slab(s > 0 ? x + w : x - half, s > 0 ? x + half : x - w, z0, z1, y, top)
  slab(x - half, x + half, z0, z1, spring + half, top)
}

function addGarden() {
  const [T1, T2, T3, T4] = TERRACES, { portal, nave, aisle, wall, walls, half, floor, pool, basin } = HALL
  const shaft = [-SHAFT.half, SHAFT.half, SHAFT.z0, SHAFT.z1]
  // the lowest terrace: solid to the sides of the hall, with a roof over it that is open at the wells and the shaft
  for (const s of [-1, 1]) slab(s > 0 ? half : -T1.half, s > 0 ? T1.half : -half, T1.back, T1.front, -1, T1.y)
  slab(-half, half, T1.back, HALL.z0, -1, T1.y)
  for (const [a, b, c, d] of around(-half, half, HALL.z0, T1.front, [shaft, ...WELLS.map(w => [w.x - w.half, w.x + w.half, w.z0, w.z1])])) slab(a, b, c, d, HALL.top, T1.y)
  archWall(-half, half, HALL.z1, T1.front, 0, HALL.top, 0, portal.half, portal.spring)
  for (const z of walls) {
    const a = z - wall, b = z + wall, x = aisle.x, w = aisle.half
    for (const s of [-1, 1]) { slab(s > 0 ? nave.half : -x + w, s > 0 ? x - w : -nave.half, a, b, 0, HALL.top); slab(s > 0 ? x + w : -half, s > 0 ? half : -x - w, a, b, 0, HALL.top); archTop(s * x, w, aisle.spring, a, b, HALL.top) }
    archTop(0, nave.half, nave.spring, a, b, HALL.top)
  }
  // floor of the hall, with the pool and the basin sunk into it
  for (const [a, b, c, d] of around(-half, half, HALL.z0, T1.front + 1, [[-pool.half, pool.half, pool.z0, pool.z1], [-basin.half, basin.half, basin.z0, basin.z1]])) slab(a, b, c, d, -1, floor)
  slab(-8.4, 8.4, T1.front + 1, T1.front + 1.8, -1, .66); slab(-8.8, 8.8, T1.front + 1.8, T1.front + 2.6, -1, .33)
  for (const t of [T2, T3, T4]) { const low = TERRACES[TERRACES.indexOf(t) - 1].y; for (const [a, b, c, d] of around(-t.half, t.half, t.back, t.front, [shaft])) slab(a, b, c, d, low, t.y) }
  // towers on the corners, parapets, kerbs around the openings
  TERRACES.forEach((t, i) => {
    const low = TERRACES[i - 1]?.y ?? 0, open = i ? STAIRS[i + 1].half + .4 : 0
    for (const s of [-1, 1]) for (const z of [t.front - 2.6, t.back + 2.6]) slab(s * (t.half - 2.6) - 3.2, s * (t.half - 2.6) + 3.2, z - 3.2, z + 3.2, low, t.y + 2.9)
    const rail = (x0, x1, z0, z1) => slab(x0, x1, z0, z1, t.y, t.y + .92)
    for (const s of [-1, 1]) { rail(s * (t.half - .4) - .4, s * (t.half - .4) + .4, t.back + 6, t.front - 6); if (i) rail(s > 0 ? open : -t.half + 6, s > 0 ? t.half - 6 : -open, t.front - .8, t.front); else { rail(s > 0 ? 34.4 : -t.half + 6, s > 0 ? t.half - 6 : -34.4, t.front - .8, t.front) } }
    if (!i) rail(-21.6, 21.6, t.front - .8, t.front)
    rail(-t.half + 6, t.half - 6, t.back, t.back + .8)
  })
  const kerb = (x0, x1, z0, z1, y) => { slab(x0 - .7, x0, z0 - .7, z1 + .7, y, y + .8); slab(x1, x1 + .7, z0 - .7, z1 + .7, y, y + .8); slab(x0, x1, z0 - .7, z0, y, y + .8); slab(x0, x1, z1, z1 + .7, y, y + .8) }
  for (const w of WELLS) kerb(w.x - w.half, w.x + w.half, w.z0, w.z1, T1.y)
  kerb(...shaft, T4.y)
  // cheek walls of the stairs
  for (const f of STAIRS) for (let k = 0; k < 6; k++) for (const s of [-1, 1]) { const a = f.z0 + k / 6 * (f.z1 - f.z0), b = a + (f.z1 - f.z0) / 6; slab(s > 0 ? f.x + f.half : f.x - f.half - 1.5, s > 0 ? f.x + f.half + 1.5 : f.x - f.half, a, b, f.y0 - .5, f.y1 - k / 6 * (f.y1 - f.y0) + .9) }
}

function addPalace() {
  const { y, half, front, back, thick, height, ceiling, door, tower, crown, throne } = PALACE, D = door
  for (const [a, b] of [[front - thick, front], [back, back + thick]]) archWall(-half, half, a, b, y, y + height, 0, D.half, y + D.spring)
  for (const s of [-1, 1]) { slab(s > 0 ? half - thick : -half, s > 0 ? half : -half + thick, back, front, y, y + height); slab(s * tower.x - tower.half, s * tower.x + tower.half, front - tower.deep + .8, front + tower.deep, y, y + tower.height) }
  slab(-half, half, back, front, y + ceiling, y + height + .3)
  // the open door leaves stand into the room
  for (const s of [-1, 1]) for (const z of [front - thick - 4.4, back + thick]) slab(s * (D.half - .25) - .25, s * (D.half - .25) + .25, z, z + 4.4, y, y + 7.2)
  slab(-6, 6, front - thick, front + 1.4, y + ceiling, y + crown)
  slab(throne.x - 3.4, throne.x + 2.6, throne.z - 4, throne.z + 4, y, y + 1.2); slab(throne.x - 2.4, throne.x - .2, throne.z - 1.5, throne.z + 1.5, y + 1.2, y + 5)
}

function addGate() {
  const { outer, inner, court, arch } = GATE
  for (const g of [outer, inner]) {
    archWall(-g.tower.x0 - .5, g.tower.x0 + .5, g.z0, g.z1, 0, g.top, 0, arch.half, arch.spring)
    for (const s of [-1, 1]) slab(s > 0 ? g.tower.x0 : -g.tower.x1, s > 0 ? g.tower.x1 : -g.tower.x0, g.tower.z0, g.tower.z1, 0, g.tower.top)
  }
  for (const s of [-1, 1]) {
    slab(s > 0 ? court.x0 : -court.x1, s > 0 ? court.x1 : -court.x0, inner.tower.z1, outer.tower.z0, 0, court.top)
    slab(s > 0 ? WAY.half : -WAY.half - WAY.wall.thick, s > 0 ? WAY.half + WAY.wall.thick : -WAY.half, WAY.z0, WAY.z1, -1, WAY.wall.top)
  }
}
/** Towers of the double wall: [x, z, along x?, outer?]. */
export function wallTowers() {
  const { east, north, south, outer, tower } = CITY, list = []
  for (const [o, out] of [[false, 0], [true, outer.out]]) {
    const run = (a, b, put) => { const n = Math.round(Math.abs(b - a) / tower.step); for (let i = 0; i <= n; i++) put(a + (b - a) * i / n) }
    const z1 = south + out, z0 = north - out, x1 = east + out
    run(38, x1, x => list.push([x, z1, true, o])); run(-38, riverCenter(z1) + 40, x => list.push([x, z1, true, o]))
    run(z1 - tower.step, z0, z => list.push([x1, z, false, o])); run(x1 - tower.step, riverCenter(z0) + 40, x => list.push([x, z0, true, o]))
  }
  return list
}
/** Straight pieces of the double wall: { x0, x1, z0, z1, top }. */
export function wallRuns() {
  const { east, north, south, wall, outer } = CITY, list = []
  for (const [out, half, top] of [[0, wall.half, wall.top], [outer.out, outer.half, outer.top]]) {
    const z1 = south + out, z0 = north - out, x1 = east + out, inner = out ? GATE.outer.tower.x1 : GATE.inner.tower.x1
    list.push({ x0: inner - .5, x1: x1 + half, z0: z1 - half, z1: z1 + half, top }, { x0: riverCenter(z1) + 34, x1: -inner + .5, z0: z1 - half, z1: z1 + half, top },
      { x0: x1 - half, x1: x1 + half, z0: z0 + half, z1: z1 - half, top }, { x0: riverCenter(z0) + 34, x1: x1 + half, z0: z0 - half, z1: z0 + half, top })
  }
  return list
}
/** Walls of the ziggurat's precinct: { x0, x1, z0, z1 }, open in the middle of the south side. */
export function precinctWalls() {
  const { x, z, precinct: { halfX, halfZ, thick } } = ZIGGURAT, w = halfX - 9
  return [[x - halfX, x - halfX + w, z + halfZ - thick, z + halfZ], [x + halfX - w, x + halfX, z + halfZ - thick, z + halfZ], [x - halfX, x + halfX, z - halfZ, z - halfZ + thick],
    [x - halfX, x - halfX + thick, z - halfZ, z + halfZ], [x + halfX - thick, x + halfX, z - halfZ, z + halfZ]].map(([x0, x1, z0, z1]) => ({ x0, x1, z0, z1 }))
}

function addCity() {
  for (const { x0, x1, z0, z1, top } of wallRuns()) slab(x0, x1, z0, z1, -3, top)
  const { tower } = CITY
  for (const [x, z, , o] of wallTowers()) slab(x - tower.half, x + tower.half, z - tower.half, z + tower.half, -3, o ? tower.outer : tower.inner)
  const { x, z, stages, shrine, precinct, stair } = ZIGGURAT
  let y = 0; for (const [h, up] of stages) { slab(x - h, x + h, z - h, z + h, y - 1, y + up); y += up }
  slab(x - shrine.half, x + shrine.half, z - shrine.half, z + shrine.half, y, y + shrine.height)
  for (const w of precinctWalls()) slab(w.x0, w.x1, w.z0, w.z1, -1, precinct.top)
  { const front = z + stages[0][0], first = stages[0][1]; for (const s of [-1, 1]) for (let i = 0; i < 9; i++) slab(s > 0 ? x + stair.half + i * 5 : x - stair.half - i * 5 - 5, s > 0 ? x + stair.half + i * 5 + 5 : x - stair.half - i * 5, front, front + 7, -1, first * (1 - (i + .5) / 10)) }
  for (const t of TEMPLES) for (const m of templeMasses(t)) slab(m[0] - m[2], m[0] + m[2], m[1] - m[3], m[1] + m[3], -1, m[4])
  { const { z: bz, half, top, x0, x1 } = BRIDGE; slab(x0, x1, bz - half, bz + half, top - 1.2, top) }
  const kits = blockKits()
  for (const b of cityPlan()) for (const [mx, mz, a, c, h, base] of kits[b.kit].masses) { const X = b.x + (b.turned ? -mx : mx), Z = b.z + (b.turned ? -mz : mz); slab(X - a, X + a, Z - c, Z + c, base ? b.y + base * b.tall : b.y - 2, b.y + h * b.tall) }
  { const { x0, x1, z0, z1 } = MARKET; for (let i = 0; i < 3; i++) slab(x0 + 8 + i * 22, x0 + 18 + i * 22, (z0 + z1) / 2 - 1, (z0 + z1) / 2 + 1, 0, 1) }
}
/** A temple or palace as blocks [x, z, half x, half z, top]: wings around its courts, a high hall, and two towers at the door. */
export function templeMasses({ x, z, w, d, h, door, courts }) {
  const list = [], t = 8, along = d > w
  for (const s of [-1, 1]) { list.push([x + s * (w - t / 2), z, t / 2, d, h]); list.push([x, z + s * (d - t / 2), w - t, t / 2, h]) }
  if (courts > 1) list.push(along ? [x, z, w - t, t / 2, h + 1.4] : [x, z, t / 2, d - t, h + 1.4])
  const [nx, nz] = { e: [1, 0], w: [-1, 0], s: [0, 1], n: [0, -1] }[door], across = nx ? d : w
  for (const s of [-1, 1]) list.push([x + nx * (w - 2) + (nz ? s * 7.4 : 0), z + nz * (d - 2) + (nx ? s * 7.4 : 0), 3.4, 3.4, h + 5])
  list.push([x - nx * (w - t / 2), z - nz * (d - t / 2), nx ? t / 2 + .6 : across * .45, nz ? t / 2 + .6 : across * .45, h + 3.6])
  return list
}

function addPlants() {
  for (const b of gardenBeds()) slab(b.x0, b.x1, b.z0, b.z1, b.y - .2, b.y + .6)
  const { cypress, ...wide } = gardenPlan()
  for (const [x, y, z, s] of cypress.concat(...Object.values(wide))) slab(x - .3 * s, x + .3 * s, z - .3 * s, z + .3 * s, y - .5, y + 5 * s)
  const { palms, trees } = countryPlan()
  for (const [x, y, z, s] of palms.concat(trees)) if (Math.hypot(x, z) < 420) slab(x - .3 * s, x + .3 * s, z - .3 * s, z + .3 * s, y, y + 5 * s)
}
addGarden(); addPalace(); addGate()

const inGate = (x, z) => Math.abs(x) < 24 && z > 0 && z < WAY.z1 + 4
const ground = (x, z) => inGate(x, z) || (Math.abs(x) < 76 && z > -132 && z < 10) ? 0 : Math.max(0, babylonTerrain(x, z))

/** The highest surface at or below height y (or the very top when y is left out). */
export function gardenFloor(x, z, y = Infinity) {
  const reach = y + .36
  let floor = solids.top(x, z, ground(x, z), reach)
  const step = height => { if (height > floor && height <= reach) floor = height }
  for (const f of STAIRS) if (Math.abs(x - f.x) <= f.half && z >= f.z0 && z <= f.z1) step(f.y1 - (f.y1 - f.y0) * (z - f.z0) / (f.z1 - f.z0))
  // the long middle stair of the ziggurat climbs to its second stage
  const { stair, stages } = ZIGGURAT, foot = ZIGGURAT.z + stages[1][0], high = stages[0][1] + stages[1][1]
  if (Math.abs(x - ZIGGURAT.x) < stair.half && z >= foot && z <= foot + stair.run) step(high * (1 - (z - foot) / stair.run))
  const b = BRIDGE, off = Math.max(b.x0 - x, x - b.x1)
  if (Math.abs(z - b.z) < b.half + 1 && off > 0 && off < 26) step(b.top * (1 - off / 26))
  return floor
}
/** Level of open water at a point, or undefined on land. */
export function gardenWater(x, z, y = Infinity) {
  if (fromRiver(x, z) > -.6 && moatDepth(x, z) < 1.4) return undefined
  return gardenFloor(x, z, y) <= .02 ? CITY.moat.level : undefined
}

export const traceGarden = (from, to) => solids.trace(babylonLocal(from), babylonLocal(to))

export function resolveGarden(position) {
  const out = solids.resolve(babylonLocal(position), gardenFloor, ground)
  if (!out) return undefined
  const { normalEast, normalNorth } = out
  return { ...position, ...babylonPosition(out), ...(normalEast === undefined ? {} : { normalEast, normalNorth }) }
}
export { BRIDGE, CITY, GATE, HALL, PALACE, SHAFT, STAIRS, TEMPLES, WAY, WELLS, ZIGGURAT, babylonTerrain, zigguratTop }
