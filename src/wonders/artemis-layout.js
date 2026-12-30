import { crossGate } from './babylon-layout.js'
import { gizaNoise as noise } from './giza-layout.js'
import LAND from './land/ephesus.js'
import { landHeight } from './land.js'
import { wildPlants } from './wild-plants.js'
import { randomFrom } from './masonry.js'
import { Solids } from './solids.js'

// The Temple of Artemis at Ephesus. Local metres: +x east, +y up from the water of the marsh, +z south.
// The temple lies along x with its front to the west, as it did, and stands on its stepped platform in
// flooded meadows. It was the largest of the marble temples; here it is another 1.7 times larger, so
// that a flyer can slip between the columns and out through the great window in the gable.
export const ARTEMIS = Object.freeze({
  id: 'temple-of-artemis',
  name: 'Temple of Artemis at Ephesus',
  lat: 37.9497,
  lon: 27.3639,
  base: 4,
  gateHeight: 165,
  lowGateHeight: 30,
  radiusX: 52,
  radiusY: 36,
  lowRadiusX: 28,
  lowRadiusY: 24,
  tilt: 20 * Math.PI / 180,
  range: 3400,
})

const northMeters = 111195
const eastMeters = northMeters * Math.cos(ARTEMIS.lat * Math.PI / 180)

export function artemisLocal({ lat, lon, altitude }) {
  return { x: (lon - ARTEMIS.lon) * eastMeters, y: altitude - ARTEMIS.base, z: (ARTEMIS.lat - lat) * northMeters }
}

export function artemisPosition({ x, y, z }) {
  return { lat: ARTEMIS.lat - z / northMeters, lon: ARTEMIS.lon + x / eastMeters, altitude: ARTEMIS.base + y }
}

export function artemisApproach(gateAltitude) {
  return { ...artemisPosition({ x: 0, y: gateAltitude - ARTEMIS.base + 60, z: -140 }), pitch: -Math.atan2(60, 140) }
}

// ---- entry and return: low over the water, off the south-west corner, so the front and the long side both show
const OUT = { x: -Math.cos(.42), z: Math.sin(.42) }
export const ARTEMIS_ENTRY = Object.freeze({ x: OUT.x * 300, y: 30, z: OUT.z * 300, heading: Math.atan2(-OUT.x, OUT.z) })
export const ARTEMIS_RETURN_GATE = Object.freeze({ x: OUT.x * 420, y: 48, z: OUT.z * 420, radiusX: 36, radiusY: 29, yaw: Math.atan2(OUT.x, OUT.z) })

/** True when the pilot flies out through the return mirage, away from the temple. */
export function crossArtemisReturnGate(from, to) {
  const flat = p => {
    const dx = p.x - ARTEMIS_RETURN_GATE.x, dz = p.z - ARTEMIS_RETURN_GATE.z
    return { x: dx * OUT.z - dz * OUT.x, y: p.y, z: dx * OUT.x + dz * OUT.z }
  }
  return crossGate(flat(from), flat(to), { x: 0, y: ARTEMIS_RETURN_GATE.y, z: 0, radiusX: ARTEMIS_RETURN_GATE.radiusX, radiusY: ARTEMIS_RETURN_GATE.radiusY }, 1)
}

// ---- the temple
const F = 6.3
export const TEMPLE = Object.freeze({
  floor: F,
  steps: { halfX: 101, halfZ: 49, count: 18, rise: .35, tread: .78 },
  // two rings of columns, eight across and twenty-one along, wider apart in the middle of the front
  column: { x: 96, along: 21, zs: [-43.5, -31.5, -19.5, -7.5, 7.5, 19.5, 31.5, 43.5], radius: 1.72, top: F + 31, carved: 5.2 },
  beam: { half: 1.9, dentil: F + 35.2, top: F + 38 },
  roof: { ridge: F + 52, halfX: 100.2, halfZ: 47.8 },
  // the hall: walls on the third line of columns, open to the sky, with a garden for a floor
  cella: { x0: -58, x1: 67, half: 19.5, thick: 2.2, top: F + 38 },
  door: { half: 5.6, top: F + 21 },
  garden: { x0: -50, x1: 64, half: 17.6, y: 1.5 },
  open: { x0: -48, x1: 66, half: 18.4 },            // of the roof
  window: { half: 4.8, y0: F + 39.4, y1: F + 47.2, side: 14.5, sideHalf: 2, sideTop: F + 43.6 },
  shrine: { x: 45, half: 7.4, deep: 7.4, base: 3.6, top: F + 21.5 },
})
export const roofHeight = z => TEMPLE.roof.ridge - (TEMPLE.roof.ridge - TEMPLE.beam.top) * Math.abs(z) / TEMPLE.roof.halfZ
export const inOpening = (x, z) => x > TEMPLE.open.x0 && x < TEMPLE.open.x1 && Math.abs(z) < TEMPLE.open.half
/** The goddess stands in her shrine at the far end of the garden and looks west to the door. */
export const GODDESS = Object.freeze({ x: 46, y: TEMPLE.garden.y + TEMPLE.shrine.base, z: 0, size: 13.6 })

/** Pliny counted 127 columns. Here are 126 of them; the last stands alone in the marsh, as one does today. [x, z, carved?] */
export const templeColumns = () => {
  const { x: X, along, zs } = TEMPLE.column, list = [], at = i => -X + i * 2 * X / (along - 1)
  for (let i = 0; i < along; i++) for (let k = 0; k < 8; k++) if (i < 2 || i > along - 3 || k < 2 || k > 5) list.push([at(i), zs[k], (i < 2) || i > along - 2 || (i === 2 && (k < 1 || k > 6))])
  for (const [i, ks] of [[2, [2, 3, 4, 5]], [3, [3, 4]], [4, [3, 4]], [18, [2, 3, 4, 5]], [17, [3, 4]]]) for (const k of ks) list.push([at(i), zs[k], i < 3])
  // engaged along the walls of the garden
  return list
}
export const gardenColumns = () => [-1, 1].flatMap(s => Array.from({ length: 6 }, (_, i) => [-38 + i * 15.2, s * 16.6]))
export const LONE = Object.freeze({ x: -128, z: 92, top: 25 })

// ---- around it
export const ALTAR = Object.freeze({ x: -196, z: 0, halfX: 17, halfZ: 27, y: 2.4, h: 9.5, wing: 5.5 })
export const CAUSEWAY = Object.freeze({ half: 7.5, x0: -330, x1: -114, y: 1.4 })

const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const hills = landHeight(LAND), openness = (x, z) => .04 + .96 * smooth(Math.cos(Math.atan2(-z, x) - .75), -.62, .3)
/** How much of the ground is the real hills around the marsh; none in the west, where the river finds the sea. */
export const wildShare = (x, z) => smooth(Math.hypot(x, z), 480, 860) * openness(x, z)

/** Height of the ground: shallow water full of low islands, rising to wooded hills in the north and east. */
export function artemisTerrain(x, z) {
  const near = Math.max(Math.abs(x) - 114, Math.abs(z) - 62)
  let y = (noise(x / 58 + 3, z / 58 + 8) - .47) * 5.2 + (noise(x / 21, z / 21 + 5) - .5) * 1.5 + (noise(x / 7.5, z / 7.5) - .5) * .28
  // open water in front of the temple and along its south side, so that it is mirrored
  const pool = Math.max(1 - smooth(Math.hypot((x + 196) / 180, (z - 72) / 78), .62, 1.1), 1 - smooth(Math.hypot((x - 10) / 170, (z - 104) / 42), .7, 1.15))
  y += (-1.5 - y) * pool
  y += (-.9 - y) * (1 - smooth(near, 2, 16)) * .9
  // dry meadow in the north, then hills all round but to the west, where the river finds the sea
  const back = smooth(-z, 84, 240); y += back * (3.4 + 2 * noise(x / 80, z / 80))
  const share = wildShare(x, z); if (share) y = y * (1 - .7 * share) + Math.max(3, hills(x, z)) * share
  // the hill of Ayasoluk
  const hill = smooth(200 - Math.hypot((x - 250) * .9, z + 330), 0, 190); y += hill * 58 * (.8 + .3 * noise(x / 40, z / 40)) + hill * (1 - hill) * 12 * noise(x / 17, z / 17)
  // far to the west the marsh turns into the open bay
  y -= smooth(-x, 700, 1300) * 6 * (1 - back)
  // the island of the altar and the paved way
  const altar = Math.max(Math.abs(x - ALTAR.x) - ALTAR.halfX - 9, Math.abs(z) - ALTAR.halfZ - 8), way = Math.max(Math.abs(z) - CAUSEWAY.half - 3, CAUSEWAY.x0 - x, x - CAUSEWAY.x1 - 14)
  const isle = 1 - smooth(Math.min(altar, way), 0, 9); y += (.95 + .3 * noise(x / 9, z / 9) - y) * isle
  return Math.max(y, -3.4)
}
export const WATER = 0
export const artemisWater = (x, z) => artemisTerrain(x, z) < -.25 && !(Math.abs(x) < 116 && Math.abs(z) < 64)
const inGarden = (x, z) => x > TEMPLE.garden.x0 && x < TEMPLE.garden.x1 && Math.abs(z) < TEMPLE.garden.half
/** The garden's soil has a brook down its middle. */
export const gardenHeight = (x, z) => TEMPLE.garden.y + .55 * smooth(Math.abs(z), 5, 13) + (noise(x / 9 + 2, z / 9) - .5) * .5 - .9 * (1 - smooth(Math.abs(z - brook(x)), 1.4, 3.4)) * smooth(TEMPLE.shrine.x - 11 - x, 0, 4)
export const brook = x => 2.6 * Math.sin(x / 13) + 1.1 * Math.sin(x / 5.1 + 1)
export const BROOK_LEVEL = TEMPLE.garden.y - .22
const ground = (x, z) => inGarden(x, z) ? gardenHeight(x, z) : Math.abs(x) < 100 && Math.abs(z) < 48 ? 0 : Math.max(artemisTerrain(x, z), WATER)

// ---- solids
const solids = new Solids({ later: () => addWoods() })
const add = (...box) => solids.add(...box), drum = (...column) => solids.drum(...column)
const slab = (x0, x1, z0, z1, bottom, top) => add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top)
{
  const { floor, steps, column, beam, roof, cella, door, garden, open, window: win, shrine } = TEMPLE, { halfX: X, halfZ: Z } = steps
  // the platform, hollowed for the garden
  slab(-X, garden.x0, -Z, Z, -2, floor); slab(garden.x1, X, -Z, Z, -2, floor)
  for (const s of [-1, 1]) slab(garden.x0, garden.x1, s > 0 ? garden.half : -Z, s > 0 ? Z : -garden.half, -2, floor)
  for (const [x, z] of templeColumns()) drum(x, z, column.radius, floor, column.top)
  for (const [x, z] of gardenColumns()) drum(x, z, 1.1, garden.y, floor + 27)
  drum(LONE.x, LONE.z, 1.72, -3, LONE.top); drum(LONE.x, LONE.z, 2.6, -3, 1)
  // walls, with the door in the west
  for (const s of [-1, 1]) { add((cella.x0 + cella.x1) / 2, s * cella.half, (cella.x1 - cella.x0) / 2, cella.thick / 2, garden.y, cella.top); slab(cella.x0, cella.x0 + cella.thick, s > 0 ? door.half : -cella.half, s > 0 ? cella.half : -door.half, floor, cella.top) }
  slab(cella.x0, cella.x0 + cella.thick, -door.half, door.half, door.top, cella.top); slab(cella.x1 - cella.thick, cella.x1, -cella.half, cella.half, garden.y, cella.top)
  // ceilings and beams
  slab(-roof.halfX, open.x0, -roof.halfZ, roof.halfZ, column.top, beam.top); slab(open.x1, roof.halfX, -roof.halfZ, roof.halfZ, column.top, beam.top)
  for (const s of [-1, 1]) slab(open.x0, open.x1, s > 0 ? open.half : -roof.halfZ, s > 0 ? roof.halfZ : -open.half, column.top, beam.top)
  // roof in strips along its slope: hollow over the front porch, where a flyer leaves by the window
  const strips = 14, wide = roof.halfZ / strips
  for (let i = 0; i < strips; i++) for (const s of [-1, 1]) {
    const z0 = i * wide, z1 = z0 + wide, top = roofHeight(z1), [a, b] = s > 0 ? [z0, z1] : [-z1, -z0], under = i < 9 ? top - 1.2 : beam.top
    slab(-roof.halfX, open.x0, a, b, under, top); slab(open.x1, roof.halfX, a, b, beam.top, top)
    if (z1 > open.half) slab(open.x0, open.x1, a, b, beam.top, top)
    // the gable wall with its window
    if (top - 1 > beam.top) { if (z0 < win.half - .5) { slab(-99.4, -97, a, b, beam.top, win.y0); slab(-99.4, -97, a, b, win.y1, top) } else slab(-99.4, -97, a, b, beam.top, top) }
  }
  // the shrine
  slab(shrine.x - shrine.deep, shrine.x + shrine.deep, -shrine.half, shrine.half, garden.y - 1, garden.y + shrine.base)
  for (const a of [-1, 1]) for (const b of [-1, 1]) drum(shrine.x + a * (shrine.deep - 1), b * (shrine.half - 1), .75, garden.y + shrine.base, shrine.top)
  add(shrine.x, 0, shrine.deep + .6, shrine.half + .6, shrine.top, shrine.top + 3); drum(GODDESS.x, 0, 2.6, garden.y, GODDESS.y + 16)
  // the altar court: a horseshoe of columns, open to the west
  const { x, halfX, halfZ, y, h, wing } = ALTAR
  add(x, 0, halfX + 1.5, halfZ + 1.5, -2, y); add(x + halfX - .7, 0, .7, halfZ, y, y + h); add(x + halfX - wing / 2, 0, wing / 2 + .4, halfZ + .5, y + h, y + h + 2.2)
  for (const s of [-1, 1]) { add(x, s * (halfZ - .7), halfX, .7, y, y + h); add(x, s * (halfZ - wing / 2), halfX + .4, wing / 2 + .4, y + h, y + h + 2.2) }
  add(x - 1, 0, 4.4, 8, y, y + 3.6); add(x + 1, 0, 2.4, 6, y + 3.6, y + 5)
}

let plan
/** Where the trees stand: [x, y, z, size, turn]. Shared by the scenery and the trunks you bump into. */
export function woodsPlan() {
  if (plan) return plan
  const r = randomFrom(3560), almonds = [], willows = [], pines = [], cypresses = [], court = []
  const T = artemisTerrain, clear = (x, z, gap) => (Math.abs(x) > 122 + gap || Math.abs(z) > 70 + gap) && !(Math.abs(x - ALTAR.x) < ALTAR.halfX + 6 + gap && Math.abs(z) < ALTAR.halfZ + 5 + gap) && !(Math.abs(z) < CAUSEWAY.half + 1 && x > CAUSEWAY.x0 - 20 && x < 0) && Math.hypot(x - LONE.x, z - LONE.z) > 16
  const put = (list, x, z, size, gap = 2, wet = .5) => { const y = T(x, z); if (y > wet && clear(x, z, gap)) list.push([x, y - .2, z, size, r() * 6.283]) }
  // almond trees in blossom line the paved way and gather in groves on the dry ground
  for (let x = CAUSEWAY.x0 + 8; x < -122; x += 15) if (Math.abs(x - ALTAR.x) > ALTAR.halfX + 9) for (const s of [-1, 1]) almonds.push([x, T(x, s * 10.2) - .2, s * 10.2, .95 + r() * .3, r() * 6.283])
  const crowded = (x, z, d) => almonds.concat(willows).some(t => Math.hypot(t[0] - x, t[2] - z) < d)
  for (let i = 0; i < 1500; i++) {
    const x = -420 + r() * 820, z = -270 + r() * 560, k = noise(x / 44 + 6, z / 44)
    if (k < .5 || crowded(x, z, 8)) continue
    T(x, z) > 1.3 && r() < .72 ? put(almonds, x, z, .9 + r() * .5) : put(willows, x, z, 1 + r() * .6, 5, .15)
  }
  for (let i = 0; i < 9000; i++) {
    const a = r() * 6.283, d = 260 + r() ** 1.3 * 1000, x = Math.cos(a) * d, z = Math.sin(a) * d, y = T(x, z), k = noise(x / 90 + 5, z / 90)
    if (k < .46 || y < 3) continue
    put(y > 24 ? (r() < .82 ? pines : cypresses) : r() < .4 ? almonds : r() < .5 ? cypresses : pines, x, z, 1 + r() * .7)
  }
  for (const [x, s] of [[-40, 1], [-30, -1], [-15, 1], [-2, -1], [12, 1], [25, -1]]) { const z = s * (9.6 + r() * 1.6); court.push([x, gardenHeight(x, z) - .1, z, .8 + r() * .22, r() * 6.283]) }
  const wild = wildPlants({ seed: 3561, tries: 46000, from: 430, reach: 1500, height: T, share: wildShare, clear: (x, z) => T(x, z) > 2.5, woods: ['oak', 'pine'] })
  return plan = { almonds, willows, pines, cypresses, court, wild }
}

function addWoods() {
  const { almonds, willows, pines, cypresses, court } = woodsPlan()
  for (const [x, y, z, s] of almonds.concat(willows, pines, cypresses, court)) if (Math.hypot(x, z) < 620) add(x, z, .3 * s, .3 * s, y, y + 3 * s)
}

/** The highest surface at or below height y (or the very top when y is left out). */
export function artemisFloor(x, z, y = Infinity) {
  const reach = y + .36, { steps, floor: marble, roof, garden } = TEMPLE
  let floor = solids.top(x, z, ground(x, z), reach)
  const step = height => { if (height > floor && height <= reach) floor = height }
  const out = Math.max(Math.abs(x) - steps.halfX, Math.abs(z) - steps.halfZ)
  if (out >= 0 && out < steps.count * steps.tread) step(marble - (Math.floor(out / steps.tread) + 1) * steps.rise)
  // stairs from the door down into the garden, the paved way, and the tiles' true slope
  if (Math.abs(z) < 7 && x > garden.x0 && x < garden.x0 + 11.2) step(marble - (Math.floor((x - garden.x0) / .8) + 1) * .343)
  if (Math.abs(z) < CAUSEWAY.half && x > CAUSEWAY.x0 && x < CAUSEWAY.x1) step(CAUSEWAY.y)
  if (Math.abs(x) < roof.halfX && Math.abs(z) < roof.halfZ && !inOpening(x, z)) step(roofHeight(z))
  return floor
}

export const traceArtemis = (from, to) => solids.trace(artemisLocal(from), artemisLocal(to))

export function resolveArtemis(position) {
  const out = solids.resolve(artemisLocal(position), artemisFloor, ground)
  if (!out) return undefined
  const { normalEast, normalNorth } = out
  return { ...position, ...artemisPosition(out), ...(normalEast === undefined ? {} : { normalEast, normalNorth }) }
}

export { crossGate }

/** Whether any of the garden court could show from here: over its walls, or through the door or the windows of the gable. */
export function seesCourt({ x, y, z }) {
  const { cella, door, open } = TEMPLE, reach = Math.max(0, cella.x0 - x)
  if (y > cella.top - 1 || (x > cella.x0 && x < cella.x1 && Math.abs(z) < cella.half)) return true
  // from the front, the door shows it to whoever stands within the fan of lines that pass both jambs
  return x <= open.x0 && Math.abs(z) < door.half + 1 + reach * (door.half * 2 + 2) / cella.thick
}
