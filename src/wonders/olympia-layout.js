import { crossGate } from './babylon-layout.js'
import { gizaNoise as noise } from './giza-layout.js'
import LAND from './land/olympia.js'
import { landHeight } from './land.js'
import { wildPlants } from './wild-plants.js'
import { randomFrom } from './masonry.js'
import { Solids } from './solids.js'

// The Statue of Zeus at Olympia. Local metres: +x east, +y up from the floor of the sanctuary, +z south.
// The temple stands at the origin with its doors to the sunrise. It is built two and a half times
// life size, like the statue in it, so that a flyer has room between the columns and under the roof.
export const OLYMPIA = Object.freeze({
  id: 'statue-of-zeus',
  name: 'Statue of Zeus at Olympia',
  lat: 37.6379,
  lon: 21.6300,
  base: 42,
  gateHeight: 160,
  lowGateHeight: 28,
  radiusX: 52,
  radiusY: 36,
  lowRadiusX: 28,
  lowRadiusY: 24,
  tilt: 20 * Math.PI / 180,
  range: 3400,
})

const northMeters = 111195
const eastMeters = northMeters * Math.cos(OLYMPIA.lat * Math.PI / 180)

export function olympiaLocal({ lat, lon, altitude }) {
  return { x: (lon - OLYMPIA.lon) * eastMeters, y: altitude - OLYMPIA.base, z: (OLYMPIA.lat - lat) * northMeters }
}

export function olympiaPosition({ x, y, z }) {
  return { lat: OLYMPIA.lat - z / northMeters, lon: OLYMPIA.lon + x / eastMeters, altitude: OLYMPIA.base + y }
}

export function olympiaApproach(gateAltitude) {
  return { ...olympiaPosition({ x: 0, y: gateAltitude - OLYMPIA.base + 60, z: -140 }), pitch: -Math.atan2(60, 140) }
}

// ---- entry and return: straight out from the temple's front, with the sunrise behind
export const OLYMPIA_ENTRY = Object.freeze({ x: 262, y: 40, z: 6, heading: -Math.PI / 2 })
export const OLYMPIA_RETURN_GATE = Object.freeze({ x: 356, y: 54, z: 6, radiusX: 36, radiusY: 29, yaw: Math.PI / 2 })

/** True when the pilot flies out through the return mirage, away from the temple. */
export function crossOlympiaReturnGate(from, to) {
  const flat = p => ({ x: OLYMPIA_RETURN_GATE.z - p.z, y: p.y, z: p.x - OLYMPIA_RETURN_GATE.x })
  return crossGate(flat(from), flat(to), { x: 0, y: OLYMPIA_RETURN_GATE.y, z: 0, radiusX: OLYMPIA_RETURN_GATE.radiusX, radiusY: OLYMPIA_RETURN_GATE.radiusY }, 1)
}

// ---- the temple: six columns by thirteen
export const TEMPLE = Object.freeze({
  steps: { halfX: 80.6, halfZ: 35.6, tread: 1.7, rise: 1.4, count: 3 },
  floor: 4.2,
  column: { x: 77, z: 32, along: 13, across: 6, radius: 2.7, top: 30.2 },
  ramp: { half: 8, run: 17 },
  // architrave, frieze and cornice
  beam: { half: 2.6, frieze: 34.4, cornice: 38.8, top: 40.6 },
  roof: { ridge: 49.8, slope: .2466, halfX: 81.6, halfZ: 37.3 },
  cella: { inner: 17.5, outer: 20.5, end: 56, wall: [38, 41], top: 40.6 },
  door: { half: 6.5, top: 28 },
  porch: { x: 54.5, z: 6.4, radius: 2.5 },
  nave: { z: 12, step: 9, count: 9, radius: 1.3, gallery: 18.4, top: 36.4 },
  skylight: { x0: -12, x1: 16, half: 6.2 },
  pool: { x0: -9, x1: 13, half: 7, y: 4.32 },
  base: { x0: -33, x1: -12.4, half: 9, top: 6.8 },
})
/** Where the statue's own model stands, and how it is scaled; the model looks along +z. */
export const ZEUS = Object.freeze({ x: -19, y: 7.8, z: 0, scale: .84, seat: 14.4 })
export const roofHeight = z => TEMPLE.roof.ridge - Math.abs(z) * TEMPLE.roof.slope
export const inSkylight = (x, z) => x > TEMPLE.skylight.x0 && x < TEMPLE.skylight.x1 && Math.abs(z) < TEMPLE.skylight.half

/** Middles of the temple's outer columns. */
export const templeColumns = () => {
  const { x: X, z: Z, along, across } = TEMPLE.column, list = []
  for (let i = 0; i < along; i++) for (let k = 0; k < across; k++) if (!i || !k || i === along - 1 || k === across - 1) list.push([-X + i * 2 * X / (along - 1), -Z + k * 2 * Z / (across - 1)])
  return list
}
export const naveColumns = () => Array.from({ length: TEMPLE.nave.count * 2 }, (_, i) => [(Math.floor(i / 2) - (TEMPLE.nave.count - 1) / 2) * TEMPLE.nave.step, (i % 2 ? 1 : -1) * TEMPLE.nave.z])

// ---- the rest of the sanctuary
export const HERA = Object.freeze({ x: -88, z: -126, w: 40, d: 15, h: 9.5, columns: [16, 6] })
export const PHILIPPEION = Object.freeze({ x: -168, z: -92, radius: 13, h: 10, columns: 18 })
export const STOA = Object.freeze({ x: 160, z: -92, depth: 9, length: 64, h: 7.5, columns: 34 })
export const WORKSHOP = Object.freeze({ x: -158, z: 30, w: 21, d: 9.5, h: 13 })
export const PALAESTRA = Object.freeze({ x: -250, z: -22, half: 31, h: 6.5, depth: 7 })
export const GUESTHOUSE = Object.freeze({ x: -190, z: 142, half: 36, h: 7, depth: 9 })
export const ALTAR = Object.freeze({ x: 66, z: -104, radius: 20, step: 3, top: 15 })
export const VICTORY = Object.freeze({ x: 128, z: 40, radius: 4.4, top: 23 })
export const TREASURIES = Object.freeze(Array.from({ length: 11 }, (_, i) => ({ x: -4 + i * 15.4, z: -207, w: 4.9 + (i * 7 % 5) * .22, d: 7.4, h: 6 + (i * 3 % 4) * .35 })))
export const TERRACE = Object.freeze({ x0: -16, x1: 164, z0: -222, z1: -193, y: 3.6 })
export const STADIUM = Object.freeze({ x0: 214, x1: 452, z0: -186, z1: -142 })
/** Bronze winners on their stone bases, along the sacred way and in front of the temple: [x, z, facing]. */
export const WINNERS = Object.freeze([
  ...Array.from({ length: 8 }, (_, i) => [104 + (i >> 1) * 11, i % 2 ? 17 : -17, i % 2 ? Math.PI : 0]),
  ...Array.from({ length: 6 }, (_, i) => [-62 + i * 24, 54 + (i % 2) * 3, i * .4 - 1]),
  ...Array.from({ length: 6 }, (_, i) => [-58 + i * 23, -56 - (i % 2) * 3, Math.PI + i * .5 - 1]),
])

// ---- land and rivers
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
export const RIVER_LEVEL = -3
export const KRONION = Object.freeze({ x: 40, z: -420, radius: 200, height: 92 })
/** Metres to the middle of each river, less half its width: below zero is water. */
const alpheios = (x, z) => Math.abs(z - 420 - 34 * Math.sin(x / 190) - 16 * Math.sin(x / 71 + 2)) - 44 - 14 * Math.sin(x / 120 + 1)
const kladeos = (x, z) => Math.max(Math.abs(x + 338 - 18 * Math.sin(z / 85) - z * .06) - 11 - 3 * Math.sin(z / 47), z - 430, -900 - z)
export const riverGap = (x, z) => Math.min(alpheios(x, z), kladeos(x, z))

const hills = landHeight(LAND)
/** How much of the ground is the real hills beyond the valley. */
export const wildShare = (x, z) => smooth(Math.hypot(x, z * 1.1), 560, 1000) * smooth(riverGap(x, z), 12, 280)

/** Height of the open ground. */
export function olympiaTerrain(x, z) {
  const inside = Math.max(Math.abs(x + 40) - 235, Math.abs(z + 20) - 190)
  const wild = smooth(inside, -10, 70), rolls = (noise(x / 76 + 4, z / 76) - .5) * 5.5 + (noise(x / 23, z / 23 + 9) - .5) * 1.5
  let y = (noise(x / 31, z / 31) - .5) * .5 * (1 - smooth(-inside, 60, 150)) + wild * rolls
  const hill = Math.hypot((x - KRONION.x) * .86, z - KRONION.z), slope = smooth(KRONION.radius - hill, 0, KRONION.radius * .95)
  y += slope * KRONION.height * (.88 + .24 * noise(x / 60, z / 60)) + slope * (1 - slope) * 14 * (noise(x / 21, z / 21) - .3)
  // the valley's own hills
  const share = wildShare(x, z); if (share) y = y * (1 - .8 * share) + Math.max(1, hills(x, z)) * share
  // the race track and its grass banks
  const track = Math.max(STADIUM.x0 - x, x - STADIUM.x1, STADIUM.z0 - z, z - STADIUM.z1)
  if (track < 46) { const bank = 7.5 * smooth(track, 0, 24) * (1 - smooth(track, 27, 46)) * smooth(Math.hypot((x - STADIUM.x0) / 1, z - STADIUM.z1 + 14), 7, 13); const k = 1 - smooth(track, 24, 46); y = y * (1 - k) + (-.4 + bank) * k + bank * (1 - k) }
  if (z < TERRACE.z1 && z > TERRACE.z0 - 14 && x > TERRACE.x0 - 14 && x < TERRACE.x1 + 14) y = Math.min(y, TERRACE.y - .3 + smooth(TERRACE.z0 - z, 0, 14) * 20 + smooth(Math.max(TERRACE.x0 - x, x - TERRACE.x1), 0, 14) * 20)
  const gap = riverGap(x, z)
  if (gap < 34) { const bed = gap < 0 ? RIVER_LEVEL + Math.max(-4, gap * .16) : RIVER_LEVEL + gap * .11 + .5 * noise(x / 7, z / 7) * smooth(gap, 0, 8); y = bed + (y - bed) * smooth(gap, 7, 34) }
  return y
}
export const olympiaWater = (x, z) => riverGap(x, z) < -2 && olympiaTerrain(x, z) < RIVER_LEVEL - .3
const ground = (x, z) => Math.max(olympiaTerrain(x, z), riverGap(x, z) < 6 ? RIVER_LEVEL : -Infinity)

// ---- solids
const solids = new Solids({ later: () => addSanctuary() })
const add = (...box) => solids.add(...box), drum = (...column) => solids.drum(...column)
const slab = (x0, x1, z0, z1, bottom, top) => add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top)
{
  const { steps, floor, column, beam, roof, cella, door, porch, nave, skylight, base } = TEMPLE
  for (let i = 0; i < steps.count; i++) { const out = (steps.count - 1 - i) * steps.tread; add(0, 0, steps.halfX + out, steps.halfZ + out, -3, (i + 1) * steps.rise) }
  for (const [x, z] of templeColumns()) drum(x, z, column.radius, floor, column.top)
  for (const s of [-1, 1]) {
    add(0, s * column.z, column.x + beam.half, beam.half, column.top, beam.top)
    add(s * column.x, 0, beam.half, column.z - beam.half, column.top, beam.top)
    // ceilings of the walk around the hall and of both porches
    slab(-74.4, 74.4, s > 0 ? cella.outer : -29.4, s > 0 ? 29.4 : -cella.outer, 37, beam.top)
    slab(s > 0 ? cella.wall[1] : -74.4, s > 0 ? 74.4 : -cella.wall[1], -cella.outer, cella.outer, 37, beam.top)
    // long walls, porch columns and their beam
    add(0, s * (cella.inner + cella.outer) / 2, cella.end, (cella.outer - cella.inner) / 2, floor, 44.4)
    for (const e of [-1, 1]) drum(s * porch.x, e * porch.z, porch.radius, floor, column.top)
    add(s * porch.x, 0, 2.2, cella.inner, column.top, 37)
    // the door wall in the east
    slab(cella.wall[0], cella.wall[1], s > 0 ? door.half : -cella.inner, s > 0 ? cella.inner : -door.half, floor, 44.4)
    // gallery over the aisles
    slab(-38, 38, s > 0 ? nave.z - .9 : -cella.inner, s > 0 ? cella.inner : .9 - nave.z, nave.gallery - 1.6, nave.gallery)
    add(0, s * nave.z, 38, .9, nave.top, nave.top + 2)
  }
  slab(cella.wall[0], cella.wall[1], -door.half, door.half, door.top, 47)
  slab(-cella.wall[1], -cella.wall[0], -cella.inner, cella.inner, floor, 47)
  for (const [x, z] of naveColumns()) drum(x, z, nave.radius, floor, nave.top)
  // roof, in strips that follow its slope
  const strips = 12, wide = roof.halfZ / strips
  for (let i = 0; i < strips; i++) for (const s of [-1, 1]) {
    const z0 = i * wide, z1 = z0 + wide, top = roofHeight(z1), [a, b] = s > 0 ? [z0, z1] : [-z1, -z0]
    if (z0 < skylight.half - .2) { slab(-roof.halfX, skylight.x0, a, b, top - 1.3, top); slab(skylight.x1, roof.halfX, a, b, top - 1.3, top) } else slab(-roof.halfX, roof.halfX, a, b, top - 1.3, top)
    for (const e of [-1, 1]) if (top - 1 > beam.top) add(e * 77.5, s * (z0 + z1) / 2, 2.2, wide / 2, beam.top, top)
  }
  // the statue, its throne and base
  slab(base.x0, base.x1, -base.half, base.half, floor, base.top)
  slab(-32, -19.6, -7.2, 7.2, base.top, 15.6)
  slab(-32.2, -30.2, -6.6, 6.6, 15.6, 33.5)
  slab(-20, -15.6, -5.6, 5.6, base.top, 17.6)
  slab(-29.6, -22.6, -5, 4.6, 15.6, 27)
  slab(-27.4, -21.6, -2.6, 2.6, 25, 32.4)
  drum(ZEUS.x - 1.8, -8.8, .4, base.top, 39)
}

let plan
/** Where the trees stand: [x, y, z, size, turn]. Shared by the scenery and the trunks you bump into. */
export function grovePlan() {
  if (plan) return plan
  const r = randomFrom(776), olives = [], planes = [], pines = [], cypresses = []
  const boxes = [[0, 0, 100, 50], [HERA.x, HERA.z, HERA.w + 7, HERA.d + 7], [PHILIPPEION.x, PHILIPPEION.z, 20, 20], [STOA.x, STOA.z, STOA.depth + 6, STOA.length + 5], [WORKSHOP.x, WORKSHOP.z, 27, 15], [PALAESTRA.x, PALAESTRA.z, 37, 37],
    [GUESTHOUSE.x, GUESTHOUSE.z, 43, 43], [ALTAR.x, ALTAR.z, 28, 28], [VICTORY.x, VICTORY.z, 9, 9], [74, -207, 98, 20], [180, 6, 100, 15], [(STADIUM.x0 + STADIUM.x1) / 2, -164, 126, 42]]
  const clear = (x, z, gap) => !boxes.some(([a, b, w, d]) => Math.abs(x - a) < w + gap && Math.abs(z - b) < d + gap) && riverGap(x, z) > 9 && !WINNERS.some(([a, b]) => Math.hypot(a - x, b - z) < 5)
  const put = (list, x, z, size, gap = 1.5) => { if (clear(x, z, gap)) list.push([x, olympiaTerrain(x, z) - .25, z, size, r() * 6.283]) }
  // the sacred grove: loose groups of olive and plane around the temple
  for (let i = 0; i < 1100; i++) {
    const x = -215 + r() * 420, z = -180 + r() * 340
    if (noise(x / 34 + 2, z / 34) < .40 || olives.concat(planes).some(t => Math.hypot(t[0] - x, t[2] - z) < 7)) continue
    r() < .74 ? put(olives, x, z, .85 + r() * .5, 3) : put(planes, x, z, 1.35 + r() * .6, 4)
  }
  // pines over the hill of Kronos
  for (let i = 0; i < 1100; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 250, x = KRONION.x + Math.cos(a) * d * 1.15, z = KRONION.z + Math.sin(a) * d
    if (z < -232 && noise(x / 40, z / 40 + 3) > .3) put(r() < .86 ? pines : cypresses, x, z, .9 + r() * .7)
  }
  // orchards and woods out in the valley
  for (let i = 0; i < 5200; i++) {
    const a = r() * 6.283, d = 240 + r() ** 1.3 * 760, x = Math.cos(a) * d, z = Math.sin(a) * d
    if (noise(x / 85 + 5, z / 85) < .5 || (Math.abs(x + 20) < 235 && Math.abs(z) < 190)) continue
    const k = noise(x / 160, z / 160 + 4); put(k > .55 ? olives : k > .4 ? pines : r() < .3 ? cypresses : planes, x, z, 1 + r() * .6)
  }
  const wild = wildPlants({ seed: 777, tries: 46000, from: 500, reach: 1500, height: olympiaTerrain, share: wildShare, clear: (x, z) => riverGap(x, z) > 8, woods: ['oak', 'pine'] })
  return plan = { olives, planes, pines, cypresses, wild }
}

function addSanctuary() {
  const hall = ({ x, z, w, d, h }, y = .9) => { add(x, z, w, d, -3, y); add(x, z, w - 4.4, d - 4.4, y, y + h); add(x, z, w, d, y + h, y + h + 2.6); add(x, z, w, d * .5, y + h + 2.6, y + h + 4.6) }
  hall(HERA)
  drum(PHILIPPEION.x, PHILIPPEION.z, PHILIPPEION.radius + 1.6, -3, 1); drum(PHILIPPEION.x, PHILIPPEION.z, 8.4, 1, 11); drum(PHILIPPEION.x, PHILIPPEION.z, PHILIPPEION.radius, 11, 13.6); drum(PHILIPPEION.x, PHILIPPEION.z, 7, 13.6, 17)
  add(STOA.x, STOA.z, STOA.depth + 1, STOA.length + 1, -3, .7); add(STOA.x + STOA.depth - .8, STOA.z, .8, STOA.length, .7, 8); add(STOA.x, STOA.z, STOA.depth + .6, STOA.length + .6, 8.1, 10)
  add(WORKSHOP.x, WORKSHOP.z, WORKSHOP.w, WORKSHOP.d, -3, WORKSHOP.h); add(WORKSHOP.x, WORKSHOP.z, WORKSHOP.w, WORKSHOP.d * .5, WORKSHOP.h, WORKSHOP.h + 2.4)
  for (const { x, z, half, h, depth } of [PALAESTRA, GUESTHOUSE]) for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) add(x + nx * (half - depth / 2), z + nz * (half - depth / 2), nx ? depth / 2 : half, nz ? depth / 2 : half, -3, h + 1.6)
  add(74, (TERRACE.z0 + TERRACE.z1) / 2, 90, (TERRACE.z1 - TERRACE.z0) / 2, -3, TERRACE.y)
  for (const { x, z, w, d, h } of TREASURIES) { add(x, z, w, d, TERRACE.y, TERRACE.y + h + 1.4); add(x, z, w * .5, d, TERRACE.y + h + 1.4, TERRACE.y + h + 2.8) }
  drum(ALTAR.x, ALTAR.z, ALTAR.radius, -3, ALTAR.step); for (let i = 0; i < 6; i++) drum(ALTAR.x, ALTAR.z, 13.4 - i * 1.9, ALTAR.step, ALTAR.step + (i + 1) * 2)
  drum(VICTORY.x, VICTORY.z, VICTORY.radius, -3, 3); drum(VICTORY.x, VICTORY.z, 2.4, 3, VICTORY.top)
  for (const [x, z] of WINNERS) { add(x, z, 1.2, 1.2, -2, 1.9); add(x, z, .5, .5, 1.9, 6) }
  const { olives, planes, pines, cypresses } = grovePlan()
  for (const [x, y, z, s] of olives.concat(planes, pines, cypresses)) if (Math.hypot(x, z) < 700) add(x, z, .3 * s, .3 * s, y, y + (3.4 * s))
}

/** The highest surface at or below height y (or the very top when y is left out). */
export function olympiaFloor(x, z, y = Infinity) {
  const reach = y + .36, { steps, ramp, floor: marble, roof } = TEMPLE
  let floor = solids.top(x, z, ground(x, z), reach)
  const step = height => { if (height > floor && height <= reach) floor = height }
  // the ramp up to the front, and the tiles' true slope
  const run = x - steps.halfX
  if (Math.abs(z) < ramp.half && run >= 0 && run < ramp.run) step(marble * (1 - run / ramp.run))
  if (Math.abs(x) < roof.halfX && Math.abs(z) < roof.halfZ && !inSkylight(x, z)) step(roofHeight(z))
  return floor
}

export const traceOlympia = (from, to) => solids.trace(olympiaLocal(from), olympiaLocal(to))

export function resolveOlympia(position) {
  const out = solids.resolve(olympiaLocal(position), olympiaFloor, ground)
  if (!out) return undefined
  const { normalEast, normalNorth } = out
  return { ...position, ...olympiaPosition(out), ...(normalEast === undefined ? {} : { normalEast, normalNorth }) }
}

export { crossGate }
