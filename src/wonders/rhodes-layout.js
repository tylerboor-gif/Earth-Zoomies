import { crossGate } from './babylon-layout.js'
import { gizaNoise as noise } from './giza-layout.js'
import { Solids } from './solids.js'
import { COLOSSUS_BODY } from './rhodes-body.js'
import { cityPlan, planSolids } from './rhodes-plan.js'

export const RHODES = Object.freeze({
  id: 'colossus-of-rhodes',
  name: 'Colossus of Rhodes',
  lat: 36.4510,
  lon: 28.2278,
  base: 2,
  gateHeight: 145,
  lowGateHeight: 26,
  radiusX: 52,
  radiusY: 36,
  lowRadiusX: 28,
  lowRadiusY: 24,
  tilt: 22 * Math.PI / 180,
  range: 3400,
})

export const RHODES_RETURN_GATE = Object.freeze({ x: 0, y: 74, z: -185, radiusX: 38, radiusY: 30 })

const northMeters = 111195
const eastMeters = northMeters * Math.cos(RHODES.lat * Math.PI / 180)

export function rhodesLocal({ lat, lon, altitude }) {
  return { x: (lon - RHODES.lon) * eastMeters, y: altitude - RHODES.base, z: (RHODES.lat - lat) * northMeters }
}

export function rhodesPosition({ x, y, z }) {
  return { lat: RHODES.lat - z / northMeters, lon: RHODES.lon + x / eastMeters, altitude: RHODES.base + y }
}

export function rhodesApproach(gateAltitude) {
  return {
    ...rhodesPosition({ x: 0, y: gateAltitude - RHODES.base + 54, z: -135 }),
    pitch: -Math.atan2(54, 135),
  }
}

// Local metres: +x east, +y up from sea level, +z south. The harbor mouth is at the origin and the Colossus
// stands astride it, one foot on each mole. A flyer comes in from the open sea in the north, passes between his
// legs, crosses the basin, climbs the great stair and enters the Temple of Helios on its terrace.

/** The two moles, the plinths under his feet and the quays around the basin. All tops are floors. */
export const HARBOR = Object.freeze({
  mole: { from: 11, to: 92, back: -14, front: 18, top: 4.2 },
  plinth: { from: 10.5, to: 27, half: 8.5, top: 11.2 },
  arm: { from: 82, to: 104, back: -12, front: 95, top: 4 },
  quay: { half: 135, back: 78, front: 155, top: 3.4 },
})
export const TERRACE = Object.freeze({ half: 62, back: 135, front: 300, top: 17.5 })
export const STAIR = Object.freeze({ half: 13, from: 106, to: 135, steps: 50 })

/** The Temple of Helios. Its door looks north down the stair; a round window behind the god looks south over the island. */
const F = 19.9
export const TEMPLE = Object.freeze({
  steps: { count: 3, rise: .8, tread: 1.5, halfX: 24.2, z0: 176.8, z1: 271.2 },
  floor: F,
  column: { x: 22, z0: 179, z1: 269, across: 8, along: 15, middle: 5, radius: 1.42, top: F + 19 },
  beam: { half: 1.5, frieze: F + 21.7, cornice: F + 24.4, top: F + 26.2 },
  roof: { ridge: F + 34.4, halfX: 25.6, z0: 175.6, z1: 272.4 },
  cella: { half: 15.4, thick: 1.6, z0: 190, z1: 258 },          // half is inside the walls, z0 and z1 are the middles of the end walls
  door: { half: 4.6, top: F + 15.4 },
  window: { y: F + 13.6, radius: 6.5 },
  light: { z: [231, 240], half: 2.5, y0: F + 11, y1: F + 18.4 },    // tall windows in the side walls that let the morning in on the god
  nave: { x: 9.2, radius: .98, z0: 196, z1: 252, count: 8, top: F + 19.6 },
  ceiling: F + 22.4,
  car: { z: 236, halfX: 6.4, z0: 224, z1: 246, top: F + 2.4 },
})
const spread = (n, half, middle) => Array.from({ length: n }, (_, i) => (i < n / 2 ? -1 : 1) * (middle + (half - middle) * (i < n / 2 ? n / 2 - 1 - i : i - n / 2) / (n / 2 - 1)))
/** Middles of the outer columns: [x, z]. */
export const templeColumns = () => {
  const { x, z0, z1, across, along, middle } = TEMPLE.column, list = []
  for (const u of spread(across, x, middle)) list.push([u, z0], [u, z1])
  for (let i = 1; i < along - 1; i++) for (const s of [-1, 1]) list.push([s * x, z0 + (z1 - z0) * i / (along - 1)])
  return list
}
export const naveColumns = () => Array.from({ length: TEMPLE.nave.count }, (_, i) => TEMPLE.nave.z0 + (TEMPLE.nave.z1 - TEMPLE.nave.z0) * i / (TEMPLE.nave.count - 1)).flatMap(z => [[-TEMPLE.nave.x, z], [TEMPLE.nave.x, z]])
export const templeRoof = x => TEMPLE.beam.top + (TEMPLE.roof.ridge - TEMPLE.beam.top) * (1 - Math.abs(x) / TEMPLE.roof.halfX)
/** Fire bowls: x, height of the coals, z. Four in the hall, two on the terrace at the head of the stair, two at the temple steps. */
export const BOWLS = Object.freeze([[-9.2, F + 3.6, 204], [9.2, F + 3.6, 204], [-9.2, F + 3.6, 220], [9.2, F + 3.6, 220], [-16, 21.6, 139], [16, 21.6, 139], [-11, 21.6, 168], [11, 21.6, 168]])
/** Sacrificial tripods with fire on the moles, before and behind his feet. */
export const TRIPODS = Object.freeze([-1, 1].flatMap(s => [[s * 13.6, 8.0, -12], [s * 30.4, 8.0, -12]]))

// ---- buildings by the water
export const STOA = Object.freeze({ x0: -128, x1: -24, z0: 112, z1: 127, wall: 119.4, top: 11.2 })
export const SHEDS = Object.freeze({ x: 46, step: 15.5, count: 5, half: 6.6, z0: 80, z1: 112, top: 10 })
export const THEATRE = Object.freeze({ x: 146, z: 212, y: 11, radius: 12, rows: 20, step: 1.6, rise: .92 })
/** The city wall, from the moles over the hills to the back of the terrace; x is mirrored for the west side. */
export const WALL_PATH = Object.freeze([[104, -9], [138, 0], [168, 34], [186, 84], [204, 136], [226, 190], [244, 250], [222, 308], [166, 338], [108, 330], [62, 304]])
export const WALL = Object.freeze({ half: 1.9, height: 8.6 })

// ---- the island
export const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const ridge = (x, z) => 1 - Math.abs(noise(x, z) * 2 - 1)
/** How far inland a point is; negative over the sea. */
export function inland(x, z) {
  const a = Math.abs(x), side = x < 0 ? 3 : 11
  const arm = 92 * smooth(a, 78, 98) - 84 * smooth(a, 150, 250) - 46 * smooth(a, 330, 620) + 90 * smooth(a, 1100, 1900)
  const bays = (noise(x / 95 + side, 2) - .5) * 74 * smooth(a, 170, 300) + (noise(x / 27 + side, z / 40) - .5) * 24 * smooth(a, 120, 170) + (noise(x / 9, z / 9 + side) - .5) * 5 * smooth(a, 108, 122)
  return z - 84 + arm + bays
}
export const TERRACED = 3
/** Where within one level's climb its wall stands. */
export const RISER = .84
/** The slope of the hills before anyone worked them. */
export function wildHeight(x, z) {
  const d = inland(x, z), a = Math.abs(x)
  if (d < 0) return Math.max(-13, d * (a < 100 && z > -20 ? .30 : .17) - .3)
  const crags = (ridge(x / 21, z / 17) ** 2 * 3 + ridge(x / 7.3 + 4, z / 7) ** 2 * 1.6) * smooth(d, 0, 8) * (1 - .92 * smooth(d, 16, 42)) * smooth(a, 112, 140)
  // the town climbs gently, two shoulders rise beside it, an open valley lies behind the temple, then the high hills
  const back = Math.max(0, z - 150), shoulder = smooth(a, 150, 420) * smooth(z, 60, 330), far = smooth(z, 400, 820)
  let y = 3.4 * (1 - Math.exp(-d / 4)) + crags + Math.min(back, 170) * .075 * smooth(a, 40, 90)
  y += shoulder * (34 + 52 * noise(x / 190 + 3, z / 190)) * (1 - .55 * smooth(z, 330, 470) * (1 - smooth(a, 260, 560)))
  y += smooth(back, 40, 260) * 9 + far * (74 + 120 * noise(x / 270 + 1, z / 270)) + far * ridge(x / 118, z / 118) * 22 + smooth(y, 20, 60) * (ridge(x / 47 + 2, z / 47) * 9 - 3)
  y += smooth(Math.hypot(x, z - 200), 900, 2100) * smooth(d, 0, 260) * 250 * (.35 + ridge(x / 480 + 3, z / 480) * .9)
  return y
}
/** Height of the open ground, below zero under the sea. */
export function islandHeight(x, z) {
  const a = Math.abs(x)
  let y = wildHeight(x, z)
  if (y < 0) return y
  // terraces for olives and vines, with a dry wall along every step
  const farmed = terraced(x, z, y)
  if (farmed > 0) { const t = y / TERRACED, k = Math.floor(t); y += (TERRACED * (k + smooth(t - k, RISER, RISER + .07)) - y) * farmed }
  y += (noise(x / 9, z / 9 + 5) - .5) * 1.1 * smooth(y, 6, 20) * (1 - farmed * .9)
  // the theatre in its hollow and the hidden ground under quays and terrace
  const t = Math.hypot(x - THEATRE.x, z - THEATRE.z), outer = THEATRE.radius + THEATRE.rows * THEATRE.step
  if (t < outer + 34) {
    const behind = z > THEATRE.z - 3, seat = THEATRE.y + Math.max(0, t - THEATRE.radius) / THEATRE.step * THEATRE.rise - 1.4
    y += ((behind ? seat : THEATRE.y - .3) - y) * (1 - smooth(t, outer - 1, outer + 34)) * (behind ? 1 : 1 - smooth(THEATRE.z - 3 - z, 0, 26) * .9)
  }
  const edge = Math.max(a - TERRACE.half, Math.max(TERRACE.back - z, z - TERRACE.front))
  if (edge < 16) y += (Math.min(y, z > TERRACE.front - 8 ? 14.6 : 12) - y) * (1 - smooth(edge, 1, 16))
  return y
}
/** 0..1: how much of the slope here is worked into terraces. */
export function terraced(x, z, y) {
  if (y < 12 || y > 150 || z > 880) return 0
  const a = Math.abs(x), town = (1 - smooth(a, 226, 262)) * (1 - smooth(z, 318, 350))
  return smooth(noise(x / 150 + 7, z / 150 + 2), .30, .46) * (1 - town) * smooth(y, 12, 17) * (1 - smooth(y, 118, 150))
}
export const rhodesWater = (x, z) => islandHeight(x, z) < -.35 && harborFloor(x, z) <= .05
/** How much of the open sea's swell reaches a point: little inside the moles. */
export const rhodesSwell = (x, z) => .07 + .30 * (1 - smooth(z, -70, -8)) + .22 * smooth(Math.abs(x), 160, 260) * (1 - smooth(z, 60, 200))

// ---- solids. `decks` leaves out the Colossus, for whoever asks for the ground without saying from how high.
const later = () => { if (!planned) { planned = true; planSolids(cityPlan(), (...box) => add(...box)) } }
let planned = false
const solids = new Solids({ later }), decks = new Solids({ later })
const add = (...b) => { solids.add(...b); decks.add(...b) }, drum = (...b) => { solids.drum(...b); decks.drum(...b) }
const slab = (x0, x1, z0, z1, bottom, top) => { if (x1 > x0 && z1 > z0) add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top) }
{
  const { mole, plinth, arm, quay } = HARBOR, deep = -14
  for (const s of [-1, 1]) {
    const both = (a, b, ...rest) => slab(s < 0 ? -b : a, s < 0 ? -a : b, ...rest)
    both(mole.from, mole.to, mole.back, mole.front, deep, mole.top)
    both(plinth.from, plinth.to, -plinth.half, plinth.half, mole.top, plinth.top)
    for (let i = 0; i < 3; i++) both(plinth.from, plinth.to + (3 - i) * .9, -plinth.half - (3 - i) * .9, plinth.half + (3 - i) * .9, mole.top + i * .3, mole.top + (i + 1) * .3)
    // stairs up the back of each plinth
    for (let i = 0; i < 26; i++) both(15.5, 20.5, plinth.half, plinth.half + (26 - i) * .5, mole.top, mole.top + (i + 1) * 7 / 26)
    both(arm.from, arm.to, arm.back, arm.front, deep, arm.top)
    both(28, 92, mole.back, mole.back + 1, mole.top, mole.top + 1.1)
    add(s * 80, 2, 5.6, 5.6, mole.top, 27)
    for (const x of [44, 62]) add(s * x, 9, 1.6, 1.6, mole.top, 21)
  }
  slab(-quay.half, quay.half, quay.back, quay.front, deep, quay.top)
  slab(-TERRACE.half, TERRACE.half, TERRACE.back, TERRACE.front, -2, TERRACE.top)
  for (let i = 0; i < STAIR.steps; i++) slab(-STAIR.half, STAIR.half, STAIR.from + i * (STAIR.to - STAIR.from) / STAIR.steps, STAIR.to, quay.top, quay.top + (i + 1) * (TERRACE.top - quay.top) / STAIR.steps)
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) add(s * 14.4, STAIR.from + 2.4 + i * 4.85, 1.4, 2.42, quay.top, quay.top + 1.6 + (i + 1) * 14.1 / 6)
  // parapet around the terrace, open at the stair
  for (const s of [-1, 1]) { slab(s < 0 ? -TERRACE.half : 15.6, s < 0 ? -15.6 : TERRACE.half, TERRACE.back, TERRACE.back + 1, TERRACE.top, TERRACE.top + 1.1); slab(s < 0 ? -TERRACE.half : TERRACE.half - 1, s < 0 ? 1 - TERRACE.half : TERRACE.half, TERRACE.back, TERRACE.front, TERRACE.top, TERRACE.top + 1.1) }
  slab(-TERRACE.half, TERRACE.half, TERRACE.front - 1, TERRACE.front, TERRACE.top, TERRACE.top + 1.1)

  const { steps, floor, column, beam, roof, cella, door, window: sun, light, nave, ceiling, car } = TEMPLE, t = cella.thick / 2
  for (let i = 0; i < steps.count; i++) { const out = (steps.count - 1 - i) * steps.tread; slab(-steps.halfX - out, steps.halfX + out, steps.z0 - out, steps.z1 + out, TERRACE.top, TERRACE.top + (i + 1) * steps.rise) }
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const reach = (9 - i) * .62, z = s < 0 ? steps.z0 : steps.z1; slab(-8, 8, s < 0 ? z - reach : z - 1, s < 0 ? z + 1 : z + reach, TERRACE.top, TERRACE.top + (i + 1) * steps.count * steps.rise / 9) }
  for (const [x, z] of templeColumns()) drum(x, z, column.radius, floor, column.top)
  for (const [x, z] of naveColumns()) drum(x, z, nave.radius, floor, nave.top)
  for (const s of [-1, 1]) {
    // long walls with their two tall windows, then the end walls around door and round window
    const x0 = s < 0 ? -cella.half - cella.thick : cella.half, x1 = x0 + cella.thick, [a, b] = light.z
    slab(x0, x1, cella.z0 - t, cella.z1 + t, floor, light.y0); slab(x0, x1, cella.z0 - t, cella.z1 + t, light.y1, ceiling)
    slab(x0, x1, cella.z0 - t, a - light.half, light.y0, light.y1); slab(x0, x1, a + light.half, b - light.half, light.y0, light.y1); slab(x0, x1, b + light.half, cella.z1 + t, light.y0, light.y1)
    slab(s < 0 ? -cella.half : door.half, s < 0 ? -door.half : cella.half, cella.z0 - t, cella.z0 + t, floor, ceiling)
    slab(s < 0 ? -nave.x - 1.2 : nave.x - 1.2, s < 0 ? 1.2 - nave.x : nave.x + 1.2, cella.z0, cella.z1, nave.top, ceiling)
    add(s * column.x, (column.z0 + column.z1) / 2, beam.half, (column.z1 - column.z0) / 2, column.top, beam.top); add(0, s < 0 ? column.z0 : column.z1, column.x, beam.half, column.top, beam.top)
  }
  slab(-door.half, door.half, cella.z0 - t, cella.z0 + t, door.top, ceiling)
  // the round window, in thirteen courses
  const z0 = cella.z1 - t, z1 = cella.z1 + t
  slab(-cella.half, cella.half, z0, z1, floor, sun.y - sun.radius); slab(-cella.half, cella.half, z0, z1, sun.y + sun.radius, ceiling)
  for (let i = 0; i < 13; i++) { const y0 = sun.y - sun.radius + i * sun.radius * 2 / 13, y1 = y0 + sun.radius * 2 / 13, off = Math.min(Math.abs(y0 - sun.y), Math.abs(y1 - sun.y)) * (i === 6 ? 0 : 1), half = Math.sqrt(sun.radius ** 2 - off ** 2); for (const s of [-1, 1]) slab(s < 0 ? -cella.half : half, s < 0 ? -half : cella.half, z0, z1, y0, y1) }
  slab(-column.x, column.x, column.z0, column.z1, ceiling, beam.top)
  for (let i = 0; i < 12; i++) { const y0 = beam.top + (roof.ridge - beam.top) * i / 12, half = roof.halfX * (1 - (i + .5) / 12); slab(-half, half, roof.z0, roof.z1, y0, y0 + (roof.ridge - beam.top) / 12) }
  // the god, his car and his four horses
  slab(-car.halfX, car.halfX, car.z0, car.z1, floor, car.top); add(0, 240.4, 2.2, 2.4, car.top, car.top + 4.6); add(0, 240, 1.1, 1, car.top + 4, car.top + 12)
  for (const x of [-4.6, -1.6, 1.6, 4.6]) { add(x, 231.4, .9, 3, car.top + 1.6, car.top + 5); add(x, 227.8, .6, 1.2, car.top + 3, car.top + 7.2) }
  for (const [x, y, z] of BOWLS) add(x, z, .8, .8, z > 176 ? floor : TERRACE.top, y); for (const [x, y, z] of TRIPODS) add(x, z, .8, .8, mole.top, y)

  for (const x of [-9, 9]) for (const z of [146, 157]) add(x, z, .95, .95, TERRACE.top, TERRACE.top + 4.6)

  for (let i = 0; i < 17; i++) { const row = i % 2; add(-118 + i * 5.5, row ? 100.3 : 93.7, 1.85, .6, quay.top, quay.top + 1) }                                // counters of the market stalls
  // the stoa: a wall with shops behind it and an open colonnade in front; the ship sheds
  slab(STOA.x0, STOA.x1, STOA.wall, STOA.z1, quay.top, STOA.top); slab(STOA.x0 - .6, STOA.x1 + .6, STOA.z0 - .8, STOA.z1, STOA.top, STOA.top + 1.6)
  for (let x = STOA.x0 + 1; x <= STOA.x1; x += 4) drum(x, STOA.z0, .5, quay.top, STOA.top)
  for (let i = 0; i <= SHEDS.count; i++) slab(SHEDS.x + (i - .5) * SHEDS.step - .5, SHEDS.x + (i - .5) * SHEDS.step + .5, SHEDS.z0 + 1, SHEDS.z1, quay.top, SHEDS.top)
  slab(SHEDS.x - SHEDS.step / 2, SHEDS.x + (SHEDS.count - .5) * SHEDS.step, SHEDS.z1 - 1, SHEDS.z1, quay.top, SHEDS.top)
  for (let i = 0; i < SHEDS.count; i++) { slab(SHEDS.x + i * SHEDS.step - 2.4, SHEDS.x + i * SHEDS.step + 2.4, 84, 108, quay.top, 7); slab(SHEDS.x + (i - .5) * SHEDS.step, SHEDS.x + (i + .5) * SHEDS.step, SHEDS.z0 - 1, SHEDS.z1 + 1, SHEDS.top, SHEDS.top + 1.6); slab(SHEDS.x + (i - .25) * SHEDS.step, SHEDS.x + (i + .25) * SHEDS.step, SHEDS.z0 - 1, SHEDS.z1 + 1, SHEDS.top + 1.6, SHEDS.top + 3.4) }
  // the scene building of the theatre
  add(THEATRE.x, THEATRE.z - 15, 13, 3, THEATRE.y - 5, THEATRE.y + 7)
  // the banks beside the theatre end in a sheer face: something to bump into, not to be lifted over
  for (const side of [-1, 1]) for (let d = THEATRE.radius; d < THEATRE.radius + THEATRE.rows * THEATRE.step + 34; d += 2) {
    const x = THEATRE.x + side * (d + 1), z = THEATRE.z - 3, low = islandHeight(x, z - .5), high = Math.min(...[-1, 0, 1].map(o => islandHeight(x + o, z + .5)))
    if (high - low > .8) add(x, z + .3, 1, .3, low - 2, high)
  }
  // walls and towers
  for (const s of [-1, 1]) WALL_PATH.forEach(([x, z], i) => {
    const y = wallFoot(s * x, z); add(s * x, z, 4.4, 4.4, y - 6, y + 17)
    if (!i) return
    const [px, pz] = WALL_PATH[i - 1], n = Math.ceil(Math.hypot(x - px, z - pz) / 14)
    for (let k = 0; k < n; k++) { const a = k / n, b = (k + 1) / n, ax = px + (x - px) * a, az = pz + (z - pz) * a, bx = px + (x - px) * b, bz = pz + (z - pz) * b, top = Math.max(wallFoot(s * ax, az), wallFoot(s * bx, bz)) + WALL.height; add(s * (ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2, WALL.half, top - WALL.height - 8, top, -Math.atan2(bz - az, s * (bx - ax))) }
  })
  for (const [x, z, halfX, halfZ, bottom, top] of COLOSSUS_BODY) solids.add(x, z, halfX, halfZ, bottom, top)
}
/** Ground a wall or tower stands on, never lower than the quays beside it. */
export function wallFoot(x, z) { return Math.max(2.4, islandHeight(x, z)) }

const ground = (x, z) => Math.max(0, Math.abs(x) < TERRACE.half && z > TERRACE.back && z < TERRACE.front ? -Infinity : islandHeight(x, z))

/** The highest surface at or below height y. Without y: the highest deck, leaving out the Colossus himself. */
export function harborFloor(x, z, y = Infinity) {
  const reach = y + .36
  let floor = (y === Infinity ? decks : solids).top(x, z, ground(x, z), reach)
  const t = Math.hypot(x - THEATRE.x, z - THEATRE.z)
  if (z > THEATRE.z && t > THEATRE.radius && t < THEATRE.radius + THEATRE.rows * THEATRE.step) { const seat = THEATRE.y + (Math.floor((t - THEATRE.radius) / THEATRE.step) + 1) * THEATRE.rise; if (seat > floor && seat <= reach + .6) floor = seat }
  return floor
}

export const traceHarbor = (from, to) => solids.trace(rhodesLocal(from), rhodesLocal(to))

export function resolveHarbor(position) {
  const out = solids.resolve(rhodesLocal(position), harborFloor, ground)
  if (!out) return undefined
  const { normalEast, normalNorth } = out
  return { ...position, ...rhodesPosition(out), ...(normalEast === undefined ? {} : { normalEast, normalNorth }) }
}

export { crossGate }
