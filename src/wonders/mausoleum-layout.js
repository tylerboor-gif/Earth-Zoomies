import { crossGate } from './babylon-layout.js'
import { gizaNoise as noise } from './giza-layout.js'
import { randomFrom } from './masonry.js'
import { Solids } from './solids.js'
import HALICARNASSUS from './land/halicarnassus.js'
import { landHeight } from './land.js'
import { PLOT, townHouse } from './mausoleum-houses.js'
import { TOWN, createTerraces, laneGap, laneTurn, townEdge, townPlace, townSpot } from './mausoleum-town.js'

// The Mausoleum at Halicarnassus. Local metres: +x east, +y up from sea level, +z south.
// The tomb stands at the origin on its walled terrace, halfway up the bowl of the city, and looks
// south over the harbor. It is built nearly two and a half times life size, so that a flyer fits
// through the tomb door, up through the king's chamber and out between the columns.
export const MAUSOLEUM = Object.freeze({
  id: 'mausoleum-at-halicarnassus',
  name: 'Mausoleum at Halicarnassus',
  lat: 37.0379,
  lon: 27.4241,
  base: 0,
  gateHeight: 190,
  lowGateHeight: 58,
  radiusX: 52,
  radiusY: 36,
  lowRadiusX: 28,
  lowRadiusY: 24,
  tilt: 20 * Math.PI / 180,
  range: 3400,
})

const northMeters = 111195
const eastMeters = northMeters * Math.cos(MAUSOLEUM.lat * Math.PI / 180)

export function mausoleumLocal({ lat, lon, altitude }) {
  return { x: (lon - MAUSOLEUM.lon) * eastMeters, y: altitude - MAUSOLEUM.base, z: (MAUSOLEUM.lat - lat) * northMeters }
}

export function mausoleumPosition({ x, y, z }) {
  return { lat: MAUSOLEUM.lat - z / northMeters, lon: MAUSOLEUM.lon + x / eastMeters, altitude: MAUSOLEUM.base + y }
}

export function mausoleumApproach(gateAltitude) {
  return { ...mausoleumPosition({ x: 0, y: gateAltitude - MAUSOLEUM.base + 60, z: -140 }), pitch: -Math.atan2(60, 140) }
}

// ---- entry and return: over the harbor, a little to the west, so the moonlit front and the dark side both show
const OUT = { x: -.5, z: .866 }
export const MAUSOLEUM_ENTRY = Object.freeze({ x: -150, y: 92, z: 262, heading: Math.atan2(-OUT.x, OUT.z) })
export const MAUSOLEUM_RETURN_GATE = Object.freeze({ x: -212, y: 104, z: 369, radiusX: 36, radiusY: 29, yaw: Math.atan2(OUT.x, OUT.z) })

/** True when the pilot flies out through the return mirage, away from the tomb. */
export function crossMausoleumReturnGate(from, to) {
  const flat = p => {
    const dx = p.x - MAUSOLEUM_RETURN_GATE.x, dz = p.z - MAUSOLEUM_RETURN_GATE.z
    return { x: dx * OUT.z - dz * OUT.x, y: p.y, z: dx * OUT.x + dz * OUT.z }
  }
  return crossGate(flat(from), flat(to), { x: 0, y: MAUSOLEUM_RETURN_GATE.y, z: 0, radiusX: MAUSOLEUM_RETURN_GATE.radiusX, radiusY: MAUSOLEUM_RETURN_GATE.radiusY }, 1)
}

// ---- the terrace around the tomb
export const COURT = Object.freeze({ halfX: 104, halfZ: 112, y: 34, wall: 5, thick: 2.4 })
export const GATEHOUSE = Object.freeze({ z: 112, halfX: 21, depth: 9, passage: 7, top: 17 })          // over the terrace, in the south wall
export const STAIR = Object.freeze({ half: 11, z0: 121, z1: 176 })

// ---- the tomb: three stepped tiers, 36 columns, 24 steps and a chariot
const C = COURT.y
export const TOMB = Object.freeze({
  steps: { count: 3, rise: 1, tread: 1.7 },
  tiers: [
    { halfX: 45, halfZ: 52.6, from: C + 3, to: C + 17 },
    { halfX: 40.4, halfZ: 48, from: C + 17, to: C + 31 },
    { halfX: 35.8, halfZ: 43.4, from: C + 31, to: C + 44 },
  ],
  floor: C + 45,                                  // of the colonnade
  column: { x: 30.4, z: 38, across: 10, middle: 5, radius: 1.42, top: C + 72 },
  beam: { half: 1.7, frieze: C + 74.6, cornice: C + 77.4, top: C + 79 },
  cella: { halfX: 21, halfZ: 28.6, thick: 1.8, door: 5.4, side: 4.6, lintel: C + 63 },
  pyramid: { from: C + 79, steps: 24, rise: 1.02, halfX: 32.6, halfZ: 40.2, topX: 6.4, topZ: 9.2 },
  // hollow under the steps: corbelled, the way it was lightened in antiquity
  vault: { from: C + 72, to: C + 96, halfX: 19.2, halfZ: 26.8 },
  car: { y: C + 103.5, base: 3, scale: 3.35 },
  door: { half: 5, spring: C + 9.4 },                // in the south face, at terrace level
  chamber: { halfX: 14.5, halfZ: 17.5, floor: C + .6, top: C + 34 },
  shaft: { half: 7 },                             // open from the chamber up into the hall above
})
export const chamberTop = TOMB.chamber.top
/** Half sizes of the pyramid's step i, 0 at the bottom. */
export const pyramidStep = i => { const { steps, halfX, halfZ, topX, topZ, from, rise } = TOMB.pyramid, t = i / (steps - 1); return { halfX: halfX + (topX - halfX) * t, halfZ: halfZ + (topZ - halfZ) * t, y: from + i * rise, top: from + (i + 1) * rise } }

/** Ten columns to a side, set wider apart in the middle, where the doors of the hall look out and a flyer goes through. */
const stops = half => { const { across, middle } = TOMB.column, n = across / 2; return Array.from({ length: across }, (_, i) => (i < n ? -1 : 1) * (middle + (half - middle) * (i < n ? n - 1 - i : i - n) / (n - 1))) }
/** Middles of the 36 columns. */
export const tombColumns = () => {
  const xs = stops(TOMB.column.x), zs = stops(TOMB.column.z), last = xs.length - 1, list = []
  xs.forEach((x, i) => zs.forEach((z, k) => { if (!i || !k || i === last || k === last) list.push([x, z]) }))
  return list
}
/** Where a figure stands on the tomb: [x, z, facing], in the gaps of the colonnade, leaving three open on every side. */
export const betweenColumns = () => {
  const { x: X, z: Z } = TOMB.column, list = []
  for (const [half, off, way] of [[X, Z, 'z'], [Z, X, 'x']]) for (const s of [-1, 1]) stops(half).forEach((at, i, all) => {
    if (i === all.length - 1 || Math.abs(i - 4) < 2) return
    const u = (at + all[i + 1]) / 2; list.push(way === 'z' ? [u, s * off, s > 0 ? 0 : Math.PI] : [s * off, u, s * Math.PI / 2])
  })
  return list
}
/** Groups on the two ledges: [x, y, z, facing, tier]. */
export const ledgeFigures = () => {
  const list = []
  TOMB.tiers.slice(0, 2).forEach((tier, t) => {
    const next = TOMB.tiers[t + 1], X = (tier.halfX + next.halfX) / 2, Z = (tier.halfZ + next.halfZ) / 2, step = t ? 8.8 : 10.4
    for (const s of [-1, 1]) {
      const n = Math.floor(X * 2 / step), m = Math.floor(Z * 2 / step)
      for (let i = 0; i < n; i++) list.push([(i - (n - 1) / 2) * step, tier.to, s * Z, s > 0 ? 0 : Math.PI, t])
      for (let i = 0; i < m; i++) list.push([s * X, tier.to, (i - (m - 1) / 2) * step, s * Math.PI / 2, t])
    }
  })
  return list
}
/** Lions around the foot of the pyramid: [x, z, facing]. */
export const roofLions = () => {
  const { halfX, halfZ } = TOMB.pyramid, X = halfX + .1, Z = halfZ + .1, list = []
  for (const s of [-1, 1]) { for (let i = 0; i < 6; i++) list.push([(i - 2.5) * 11.4, s * Z, s > 0 ? (i < 3 ? 1 : -1) * Math.PI / 2 : (i < 3 ? 1 : -1) * Math.PI / 2]); for (let i = 0; i < 8; i++) list.push([s * X, (i - 3.5) * 10.4, i < 4 ? 0 : Math.PI]) }
  return list
}
/** Two pairs of lions guard the way from the gate to the tomb door: [x, z, facing]. */
export const pathLions = Object.freeze([[-10.5, 62, .5], [10.5, 62, -.5], [-10.5, 82, .5], [10.5, 82, -.5]])
/** The king and the queen stand at the far end of the upper hall. */
export const KINGS = Object.freeze({ x: 12.4, z: -21.5, base: 2.6, scale: 5.6 })
/** Fire bowls: x, y of the bowl, z. Two at the tomb door, four along the way, two in the chamber, four in the hall above. */
export const BOWLS = Object.freeze([
  [-10.4, C + 5.2, 57.6], [10.4, C + 5.2, 57.6], [-11, C + 4.4, 98], [11, C + 4.4, 98],
  [-11, TOMB.chamber.floor + 4.4, 12], [11, TOMB.chamber.floor + 4.4, 12], [-11, TOMB.chamber.floor + 4.4, -12], [11, TOMB.chamber.floor + 4.4, -12],
  [-16, TOMB.floor + 4.4, 21], [16, TOMB.floor + 4.4, 21], [-16.4, TOMB.floor + 4.4, -9.5], [16.4, TOMB.floor + 4.4, -9.5],
])

// ---- land: a bowl of hills open to the sea, a peninsula to the east with the palace, another to the west
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const segment = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
  return [Math.hypot(x - ax - dx * t, z - az - dz * t), t]
}
const ridge = (x, z) => 1 - Math.abs(noise(x, z) * 2 - 1)
export const QUAY = Object.freeze({ left: -190, right: 235, back: 318, front: 346, top: 3.4 })
export const PALACE = Object.freeze({ x: 372, z: 470, y: 21, w: 44, d: 34 })
export const THEATRE = Object.freeze({ x: -250, z: -262, y: 62, radius: 26, rows: 24, step: 2.1, rise: 1.15 })
export const MOLES = Object.freeze([{ ax: 318, az: 585, bx: 92, bz: 618 }, { ax: -300, az: 612, bx: -34, bz: 622 }])
export const MOLE = Object.freeze({ half: 6, top: 3 })

function shores(x, z) {
  const wobble = (noise(x / 62 + 3, z / 62) - .5) * 44 + (noise(x / 18, z / 18 + 8) - .5) * 14, built = smooth(Math.max(QUAY.left - x, x - QUAY.right), -6, 46)
  const coast = 334 - z + Math.max(0, Math.abs(x) - 520) * .26 + wobble * built
  const [e, u] = segment(x, z, 420, 250, 365, 560), east = 104 - 30 * u - e + wobble * .8
  const [w, v] = segment(x, z, -520, 250, -372, 600), west = 116 - 44 * v - w + wobble
  return Math.max(coast, east, west)
}

/** The hills behind are a real stretch of coast. How much of them there is at a point: none in the bowl of the city, all of it outside. */
const hills = landHeight(HALICARNASSUS)
export const wildShare = (x, z) => smooth(Math.hypot((x - 10) / 1.2, z - 110), 500, 800) * (1 - .9 * (1 - smooth(Math.hypot(x - PALACE.x, z - PALACE.z), 120, 240)))
function slopes(x, z) {
  const wild = wildShare(x, z), near = wild < 1 ? bowl(x, z) : 0
  if (!wild) return near
  const h = hills(x, z), far = h < 3 ? 3 - (3 - h) * 2.2 : h                 // the beach goes on under the sea
  return near + (far - near) * wild
}
/** Metres to the nearest place the town leaves free, below zero inside it. */
function room(x, z) {
  const box = (cx, cz, w, d) => Math.max(Math.abs(x - cx) - w, Math.abs(z - cz) - d)
  let gap = Math.min(box(0, 6, COURT.halfX + 9, COURT.halfZ + 15), box(0, 215, 10.5, 115), box(PALACE.x, PALACE.z, PALACE.w + 17, PALACE.d + 17), box((QUAY.left + QUAY.right) / 2, 345, (QUAY.right - QUAY.left) / 2 + 9, 43))
  for (const h of HALLS) gap = Math.min(gap, box(h.x, h.z, h.w + 8, h.d + 8))
  return Math.min(gap, Math.hypot(x - THEATRE.x, z - THEATRE.z) - THEATRE.radius - THEATRE.rows * THEATRE.step - 9, (slopes(x, z) - 3.4) * 5)
}
export const town = createTerraces(slopes, room)
/** Height of the open ground, below zero under the sea. */
export const mausoleumTerrain = (x, z) => town.height(x, z)

/** The bowl of the city, from the harbor up to the theatre. */
function bowl(x, z) {
  const d = shores(x, z)
  if (d < 0) return Math.max(-14, d * .22)
  const crags = (ridge(x / 23, z / 19) ** 2 * 3.4 + ridge(x / 7.7 + 4, z / 7.1) ** 2 * 1.8) * smooth(d, 0, 9) * (1 - .9 * smooth(d, 18, 46)) * smooth(Math.max(QUAY.left - x, x - QUAY.right), 4, 60)
  // the slope up from the water, steeper behind the tomb, then the ring of hills
  const inland = 318 - z, rise = Math.max(0, inland), back = Math.max(0, -z - 150)
  let y = 3.2 * (1 - Math.exp(-d / 5)) + crags + rise * .092 + Math.max(0, back) * .12 + smooth(back, 0, 420) * 52 * (.55 + .8 * noise(x / 260 + 1, z / 260)) + smooth(Math.abs(x) - 380, 0, 700) * 120 * smooth(inland, -330, 160) * (.45 + .8 * noise(x / 230, z / 230 + 6))
  y += smooth(back, 60, 500) * (ridge(x / 120, z / 120) * 26 + ridge(x / 41, z / 41) * 8) + (noise(x / 45, z / 45) - .5) * 3 * smooth(d, 20, 80)
  y += smooth(Math.hypot(x, z + 200), 1000, 2300) * 170 * (.4 + ridge(x / 520 + 3, z / 520) * .9)
  // the palace on its knoll, the theatre in its hollow and the level terrace of the tomb
  const knoll = Math.hypot((x - PALACE.x) / 1.2, z - PALACE.z), on = 1 - smooth(knoll, 46, 92); y += (PALACE.y - 1 - y) * on
  const t = Math.hypot(x - THEATRE.x, z - THEATRE.z), outer = THEATRE.radius + THEATRE.rows * THEATRE.step
  if (t < outer + 40) { const seat = THEATRE.y + Math.max(0, t - THEATRE.radius) / THEATRE.step * THEATRE.rise - 1.6, front = smooth(z - THEATRE.z, 6, 60); y += ((front > 0 ? THEATRE.y - .4 - front * Math.max(0, THEATRE.y - y) : seat) - y) * (1 - smooth(t, outer - 1, outer + 40)) * (1 - front) }
  const edge = Math.max(Math.abs(x) - COURT.halfX, Math.abs(z) - COURT.halfZ)
  if (edge < 40) y += (Math.min(y, COURT.y - 1.5) - y) * (1 - smooth(edge, 2, 40))
  return y
}
/** How much of the open sea's swell reaches a point: little behind the moles. */
export const mausoleumSwell = (x, z) => .16 + .5 * smooth(z, 600, 720) + .3 * smooth(Math.abs(x), 480, 700) * smooth(z, 420, 600)
export const mausoleumWater = (x, z) => mausoleumTerrain(x, z) < -.4

// ---- solids
const solids = new Solids({ later: () => addCity() })
const add = (...box) => solids.add(...box), drum = (...column) => solids.drum(...column)
const slab = (x0, x1, z0, z1, bottom, top) => { if (x1 > x0 && z1 > z0) add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top) }
/** A block with an upright rectangular well through it. */
const well = (X, Z, hx, hz, bottom, top) => { for (const s of [-1, 1]) { slab(s > 0 ? hx : -X, s > 0 ? X : -hx, -Z, Z, bottom, top); slab(-hx, hx, s > 0 ? hz : -Z, s > 0 ? Z : -hz, bottom, top) } }
{
  const { halfX, halfZ, y, wall, thick } = COURT, g = GATEHOUSE
  add(0, 0, halfX, halfZ, -2, y)
  add(0, -halfZ, halfX, thick / 2, y, y + wall)
  for (const s of [-1, 1]) {
    add(s * halfX, 0, thick / 2, halfZ, y, y + wall)
    slab(s > 0 ? g.halfX : -halfX, s > 0 ? halfX : -g.halfX, halfZ - thick / 2, halfZ + thick / 2, y, y + wall)
    slab(s > 0 ? g.passage : -g.halfX, s > 0 ? g.halfX : -g.passage, g.z - 1.4, g.z + 1.4, y, y + g.top)
    for (const e of [-1, 1]) for (const x of [8.6, 13.6, 18.8]) drum(s * x, g.z + e * (g.depth - 1.4), .95, y, y + 11.6)
    // stairs down to the street, in five landings
    slab(s > 0 ? STAIR.half : -STAIR.half - 1.6, s > 0 ? STAIR.half + 1.6 : -STAIR.half, STAIR.z0, STAIR.z1, 5, y + 1)
  }
  add(0, g.z, g.halfX, g.depth, y + 11.6, y + g.top); add(0, g.z, 6, g.depth, y + g.top, y + g.top + 3.4); add(0, g.z, g.halfX, g.depth, 0, y)

  const { steps, tiers, floor, column, beam, cella, pyramid, vault, door, chamber, shaft } = TOMB
  // stepped base and tiers, hollowed by the door passage, the chamber and the shaft
  const hollow = (X, Z, bottom, top) => {
    const h = door.half, open = bottom < door.spring + h - 1
    if (bottom >= chamber.top) return well(X, Z, shaft.half, shaft.half, bottom, top)
    for (const s of [-1, 1]) slab(s > 0 ? chamber.halfX : -X, s > 0 ? X : -chamber.halfX, -Z, Z, bottom, top)
    slab(-chamber.halfX, chamber.halfX, -Z, -chamber.halfZ, bottom, top)
    if (open) for (const s of [-1, 1]) slab(s > 0 ? h : -chamber.halfX, s > 0 ? chamber.halfX : -h, chamber.halfZ, Z, bottom, top)
    else slab(-chamber.halfX, chamber.halfX, chamber.halfZ, Z, bottom, top)
  }
  for (let i = 0; i < steps.count; i++) { const out = (steps.count - i) * steps.tread; hollow(tiers[0].halfX + out, tiers[0].halfZ + out, y + i * steps.rise, y + (i + 1) * steps.rise) }
  const crown = door.spring + door.half
  hollow(tiers[0].halfX, tiers[0].halfZ, tiers[0].from, crown); hollow(tiers[0].halfX, tiers[0].halfZ, crown, tiers[0].to)
  hollow(tiers[1].halfX, tiers[1].halfZ, tiers[1].from, tiers[1].to)
  hollow(tiers[2].halfX, tiers[2].halfZ, tiers[2].from, chamber.top); hollow(tiers[2].halfX, tiers[2].halfZ, chamber.top, floor)
  slab(-chamber.halfX, chamber.halfX, -chamber.halfZ, tiers[0].halfZ, y, chamber.floor)
  add(0, -8, 3.4, 5.6, chamber.floor, chamber.floor + 6.4)                                   // the king's sarcophagus
  for (const [x, z] of tombColumns()) drum(x, z, column.radius, floor, column.top)
  for (const s of [-1, 1]) add(s * KINGS.x, KINGS.z, 3, 3, floor, floor + 14)
  for (const [x, z] of betweenColumns()) add(x, z, .9, .9, floor, floor + 7.4)
  for (const s of [-1, 1]) {
    // beams over the columns, the ceiling of the walk, and the hall's walls with a door in each
    add(0, s * column.z, column.x + beam.half, beam.half, column.top, beam.top); add(s * column.x, 0, beam.half, column.z, column.top, beam.top)
    slab(-column.x, column.x, s > 0 ? cella.halfZ : -column.z, s > 0 ? column.z : -cella.halfZ, column.top - 1, beam.top)
    slab(s > 0 ? cella.halfX : -column.x, s > 0 ? column.x : -cella.halfX, -cella.halfZ, cella.halfZ, column.top - 1, beam.top)
    for (const e of [-1, 1]) {
      slab(e > 0 ? cella.door : -cella.halfX, e > 0 ? cella.halfX : -cella.door, s * cella.halfZ - .9, s * cella.halfZ + .9, floor, column.top)
      slab(s * cella.halfX - .9, s * cella.halfX + .9, e > 0 ? cella.side : -cella.halfZ, e > 0 ? cella.halfZ : -cella.side, floor, column.top)
    }
    slab(-cella.door, cella.door, s * cella.halfZ - .9, s * cella.halfZ + .9, cella.lintel, column.top); slab(s * cella.halfX - .9, s * cella.halfX + .9, -cella.side, cella.side, cella.lintel, column.top)
  }
  // the pyramid's steps around the hollow, then the chariot
  for (let i = 0; i < pyramid.steps; i++) {
    const { halfX: X, halfZ: Z, y: a, top: b } = pyramidStep(i), t = (a - vault.from) / (vault.to - vault.from)
    if (t < .92) well(X, Z, Math.max(3, vault.halfX * (1 - t * .8)), Math.max(4, vault.halfZ * (1 - t * .8)), a, b); else add(0, 0, X, Z, a, b)
  }
  const { car } = TOMB, high = car.y + car.base
  add(0, 0, 6.2, 8.8, pyramidStep(23).top, high)
  add(0, -3.4, 3.6, 2.6, high, high + 5.6); for (const s of [-1, 1]) add(s * 1.05, -3.6, .8, .8, high + 1, high + 10)
  for (const x of [-4.4, -1.5, 1.5, 4.4]) { add(x, 4, .95, 3.4, high + 2, high + 5.2); add(x, 7, .7, 1.3, high + 3.6, high + 7) }
  for (const [x, z, a] of pathLions) add(x, z, 1.9, 3.9, y, y + 6.6, a)
  for (const [x, , z] of BOWLS.slice(2, 4)) drum(x, z, .8, y, y + 5)
  for (const [x, , z] of BOWLS.slice(0, 2)) add(x, z, 1.1, 1.1, y, y + 5.6)
}
add((QUAY.left + QUAY.right) / 2, (QUAY.back + QUAY.front) / 2, (QUAY.right - QUAY.left) / 2, (QUAY.front - QUAY.back) / 2, -14, QUAY.top)
for (const { ax, az, bx, bz } of MOLES) {
  const dx = bx - ax, dz = bz - az
  add((ax + bx) / 2, (az + bz) / 2, Math.hypot(dx, dz) / 2, MOLE.half, -14, MOLE.top, -Math.atan2(dz, dx)); drum(bx, bz, 6, MOLE.top, 24)
}
add(PALACE.x, PALACE.z, PALACE.w, PALACE.d, 2, PALACE.y); add(PALACE.x, PALACE.z, PALACE.w - 5, PALACE.d - 5, PALACE.y, PALACE.y + 15); add(PALACE.x, PALACE.z, 17, 13, PALACE.y + 15, PALACE.y + 27)
for (const a of [-1, 1]) for (const b of [-1, 1]) drum(PALACE.x + a * PALACE.w, PALACE.z + b * PALACE.d, 7, 2, PALACE.y + 21)
/** Temples: centre, half sizes, column height, ground, columns along x and z. */
export const HALLS = Object.freeze([
  { x: -168, z: 70, w: 13, d: 21, h: 10, y: 29, columns: [6, 10] },       // Hermes and Aphrodite, on the way to Salmakis
  { x: 196, z: 20, w: 22, d: 13, h: 10.5, y: 33, columns: [10, 6] },      // Apollo
  { x: 84, z: -232, w: 24, d: 14, h: 11.5, y: 66, columns: [11, 6] },     // Ares, high above the city
])
for (const { x, z, w, d, h, y } of HALLS) { add(x, z, w, d, y - 14, y); add(x, z, w - 4, d - 4, y, y + h); add(x, z, w, d, y + h, y + h + 3); w > d ? add(x, z, w, d * .45, y + h + 3, y + h + 6) : add(x, z, w * .45, d, y + h + 3, y + h + 6) }
{ const { x, z, y, radius, rows, step, rise } = THEATRE; add(x, z + radius * .8, radius * 1.05, 5, y - 8, y + 8.5)
  // the banks beside the seats end in a sheer face: something to bump into, not to be lifted over
  for (const side of [-1, 1]) for (let d = radius; d < radius + rows * step + 40; d += 2) {
    const at = x + side * (d + 1), low = mausoleumTerrain(at, z + 6.5), high = Math.min(...[-1, 0, 1].map(o => mausoleumTerrain(at + o, z + 5.5)))
    if (high - low > .8) add(at, z + 5.7, 1, .3, low - 2, high)
  }
}

// ---- the city: rows of houses on terraces that curve around the harbor like the seats of a theatre
export const HOUSE_SEEDS = Object.freeze([5, 18, 31, 44, 57, 70, 83, 96, 109, 122])
let plan
/** Where every house and tree stands. Shared by the scenery and the walls you bump into. */
export function cityPlan() {
  if (plan) return plan
  const r = randomFrom(353), houses = [], trees = [], T = mausoleumTerrain
  const plant = (kind, x, z, height, y = T(x, z)) => trees.push({ kind, x, y: y - .15, z, height, tone: height < 3.4 ? .9 + r() * .7 : undefined })
  for (let k = 0; k < TOWN.bands; k++) {
    const turn = laneTurn(k), q = TOWN.first + k * TOWN.band, middle = q + TOWN.street + .6 + PLOT.deep / 2
    for (let lane = 0; lane < Math.round((TOWN.to - TOWN.from) / turn); lane++) {
      const a0 = TOWN.from + lane * turn, [ax, az] = townSpot(middle, a0), [bx, bz] = townSpot(middle, a0 + turn), length = Math.hypot(bx - ax, bz - az) - TOWN.lane * 2 - 1, n = Math.max(1, Math.round(length / PLOT.wide))
      for (let i = 0; i < n; i++) {
        const a = a0 + turn * (.5 + ((i + .5) / n - .5) * length / (length + TOWN.lane * 2 + 1)), [x, z] = townSpot(middle, a)
        if ([[q + 6, 0], [q + TOWN.band - 1.5, 0], [middle, -7.6], [middle, 7.6], [q + 7, -7], [q + 7, 7], [q + 28, -7], [q + 28, 7]].some(([d, u]) => town.inside(...townSpot(d, a + u / d)) < 3.5)) {
          // what is left between streets and temples is planted
          for (let j = 0; j < 5; j++) { const [u, v] = townSpot(middle - 9 + r() * 19, a + (r() - .5) * 13 / middle), any = r(); if (town.inside(u, v) > 1) plant(any < .4 ? 'olive' : any < .65 ? 'cypress' : any < .85 ? 'oak' : 'shrub', u, v, any < .85 ? 4.5 + r() * 5 : 1.6 + r()) }
          continue
        }
        const wide = length / n / PLOT.wide, thin = smooth(townEdge(a) - q, 170, 0)
        if (r() < .075 + thin * .5) {                                       // a garden instead
          for (let j = 0; j < 4; j++) if (r() < .8) { const [u, v] = townSpot(middle - 8 + r() * 16, a + (r() - .5) * 11 / middle); plant(r() < .5 ? 'olive' : r() < .5 ? 'cypress' : 'oak', u, v, 4.5 + r() * 3.5) }
          continue
        }
        const facing = Math.atan2(-Math.cos(a) / TOWN.wide, -Math.sin(a)), h = { kit: Math.floor(r() * HOUSE_SEEDS.length), x, y: town.level(k, a), z, s: [wide, .94 + r() * .16, 1], turn: facing, k, a, tone: r() }
        houses.push(h)
        if (r() < .45) { const { court } = cityHouses()[h.kit], c = Math.cos(facing), s = Math.sin(facing), u = court.x * h.s[0], v = court.z + 1.2; plant(r() < .7 ? 'olive' : 'cypress', x + u * c + v * s, z - u * s + v * c, 5 + r() * 2.5, h.y) }
      }
      // a cypress where some lanes meet a street
      if (r() < .3) { const [x, z] = townSpot(q + 3.6, a0 + (TOWN.lane + 1.2) / q); if (town.inside(x, z) > 7) plant('cypress', x, z, 7 + r() * 5) }
    }
  }
  // an avenue up to the tomb
  for (let z = STAIR.z1 + 2; z < QUAY.back - 14; z += 9.4) for (const s of [-1, 1]) plant(Math.round(z / 9.4) % 2 ? 'cypress' : 'oak', s * 13.4, z, 8 + r() * 2.5)
  // gardens in the court
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) if (i !== 4) plant('cypress', s * 91, -88 + i * 21, 11.5 + r() * 2.5, COURT.y)
    for (let i = 0; i < 5; i++) { plant('cypress', s * (22 + i * 15), -96, 11 + r() * 3, COURT.y); if (i) plant('cypress', s * (24 + i * 15), 98, 10 + r() * 3, COURT.y) }
    for (let i = 0; i < 6; i++) plant('olive', s * (73 + r() * 8), -66 + i * 25 + r() * 6, 6.5 + r() * 2, COURT.y)
  }
  // olive groves in rows above the houses, then pines and oaks in the gullies and scrub over everything
  const free = (x, z) => room(x, z) > 2 && wallGap(x, z) > 6
  for (let k = 0; k < 26; k++) for (let i = 0; i < 260; i++) {
    const q = 470 + k * 11.5, a = TOWN.from + (i + (k % 2) * .5 + (r() - .5) * .3) * 9.5 / q; if (a > TOWN.to) break
    const [x, z] = townSpot(q + (r() - .5) * 2, a)
    if (town.inside(x, z) > -6 || !free(x, z) || noise(x / 95 + 5, z / 95) < .34 || r() < .12 || T(x, z) < 6) continue
    plant('olive', x, z, 4.6 + r() * 2.4)
  }
  for (let i = 0; i < 52000; i++) {
    // most of them near by, where they can be told apart, and in thickets
    const far = r() ** 1.5 * 1500, a = r() * 6.283, x = 10 + Math.cos(a) * (190 + far) * 1.25, z = 110 + Math.sin(a) * (190 + far)
    if (z > 640 || town.inside(x, z) > -4) continue
    const wood = noise(x / 130 + 5, z / 130), thicket = noise(x / 21 + 3, z / 21) * .7 + noise(x / 7, z / 7 + 4) * .3, any = r()
    if (thicket < .46 && any < .9) continue
    const y = slopes(x, z); if (y < 5 || !free(x, z)) continue
    if (wood > .64 && any < .5) plant(any < .3 ? 'pine' : 'oak', x, z, 7 + r() * 8, y)
    else if (any < .97) plant(any < .55 ? 'shrub' : 'sagebrush', x, z, 1.1 + r() * 2.2, y)
    else plant('cypress', x, z, 7 + r() * 5, y)
  }
  return plan = { houses, trees }
}

let kits
export const cityHouses = () => (kits ??= HOUSE_SEEDS.map(townHouse))

/** The city wall climbs from the western shore over the hills behind the theatre and down to the palace: its middle line, a point every few metres. */
const wallAt = a => 850 + 46 * Math.sin(a * 5 + 1) + 22 * Math.sin(a * 11) + 95 * Math.exp(-(((a + 1.89) / .22) ** 2))
export const cityWall = (() => {
  let path
  return () => path ??= Array.from({ length: 321 }, (_, i) => {
    const a = TOWN.from + .02 + (TOWN.to - TOWN.from - .1) * i / 320, [x, z] = townSpot(wallAt(a), a)
    return { x, y: slopes(x, z), z, tower: i % 9 === 4 }
  }).filter(p => p.y > 2.5)
})()
const wallGap = (x, z) => { const [q, a] = townPlace(x, z); return Math.abs(q - wallAt(a)) }

function addCity() {
  const { houses, trees } = cityPlan()
  for (const h of houses) {
    const c = Math.cos(h.turn), s = Math.sin(h.turn), [wide, tall] = h.s
    for (const part of cityHouses()[h.kit].solids) {
      const x = part.x * wide, z = part.z
      add(h.x + x * c + z * s, h.z - x * s + z * c, part.w / 2 * wide, part.d / 2, h.y - 2.6, h.y + part.h * tall, h.turn)
    }
  }
  for (const { kind, x, y, z, height } of trees) if (height > 4 && Math.hypot(x, z) < 620) add(x, z, height * .03, height * .03, y, y + height * .5)
  // the walls that hold the streets up
  for (let k = 1; k < TOWN.bands; k++) {
    const q = TOWN.first + k * TOWN.band, piece = 8 / q
    for (let a = TOWN.from; a < TOWN.to; a += piece) {
      const [x, z] = townSpot(q - .25, a + piece / 2); if (town.inside(x, z) < 7 || laneGap(k - 1, q, a + piece / 2) < 5) continue
      const low = town.level(k - 1, a + piece / 2), high = Math.min(town.level(k, a), town.level(k, a + piece)); if (high - low > .8) add(x, z, 4.4, .25, low - 1, high, Math.atan2(-Math.cos(a) / TOWN.wide, -Math.sin(a)))
    }
  }
  const wall = cityWall()
  wall.forEach((p, i) => {
    const n = wall[i + 1]; if (p.tower) add(p.x, p.z, 4.6, 4.6, p.y - 6, p.y + 14)
    if (n && Math.hypot(n.x - p.x, n.z - p.z) < 14) add((p.x + n.x) / 2, (p.z + n.z) / 2, Math.hypot(n.x - p.x, n.z - p.z) / 2, 1.5, Math.min(p.y, n.y) - 5, (p.y + n.y) / 2 + 6.5, -Math.atan2(n.z - p.z, n.x - p.x))
  })
}

const inCourt = (x, z) => Math.abs(x) < COURT.halfX && Math.abs(z) < COURT.halfZ
const ground = (x, z) => Math.max(0, inCourt(x, z) ? -Infinity : mausoleumTerrain(x, z))

/** The highest surface at or below height y (or the very top when y is left out). */
export function mausoleumFloor(x, z, y = Infinity) {
  const reach = y + .36
  let floor = solids.top(x, z, ground(x, z), reach)
  const step = height => { if (height > floor && height <= reach) floor = height }
  // the stair from the street, the shallow steps to the tomb door, and the seats of the theatre
  if (Math.abs(x) < STAIR.half && z >= STAIR.z0 && z < STAIR.z1) step(COURT.y + (mausoleumTerrain(0, STAIR.z1) - COURT.y) * (z - STAIR.z0) / (STAIR.z1 - STAIR.z0))
  const t = Math.hypot(x - THEATRE.x, z - THEATRE.z)
  if (z < THEATRE.z + 6 && t > THEATRE.radius && t < THEATRE.radius + THEATRE.rows * THEATRE.step) step(THEATRE.y + (Math.floor((t - THEATRE.radius) / THEATRE.step) + 1) * THEATRE.rise)
  return floor
}

export const traceMausoleum = (from, to) => solids.trace(mausoleumLocal(from), mausoleumLocal(to))

export function resolveMausoleum(position) {
  const out = solids.resolve(mausoleumLocal(position), mausoleumFloor, ground)
  if (!out) return undefined
  const { normalEast, normalNorth } = out
  return { ...position, ...mausoleumPosition(out), ...(normalEast === undefined ? {} : { normalEast, normalNorth }) }
}

export { crossGate }
