import { crossGate } from './babylon-layout.js'
import { INSIDE, KHUFU, insideFloor, insideSolids, roomAt } from './giza-inside.js'
import { plannedSolids } from './giza-plan.js'
import { Solids } from './solids.js'

export const GIZA = Object.freeze({
  id: 'great-pyramid',
  name: 'Great Pyramid of Giza',
  lat: 29.9792,
  lon: 31.1342,
  base: 64,
  gateHeight: 165,
  lowGateHeight: 28,
  radiusX: 54,
  radiusY: 38,
  lowRadiusX: 30,
  lowRadiusY: 24,
  lowEast: 140,       // the lower gate stands clear of the real pyramid, at its east foot, and faces east and west
  tilt: 20 * Math.PI / 180,
  range: 3600,
})

// Local ENU coordinates (meters): +X = East (toward the Nile), +Y = Up (plateau floor = 0), +Z = South.
// The Great Pyramid of Khufu stands at (0, 0, 0), 230 m wide and 146.6 m high.
export const PYRAMIDS = Object.freeze([
  KHUFU,
  { cx: -295, cz: 255, halfBase: 100, height: 136 },                         // Khafre, southwest
  { cx: -520, cz: 470, halfBase: 54, height: 66 },                           // Menkaure, far southwest
  { cx: 156, cz: -66, halfBase: 22, height: 28 }, { cx: 156, cz: 66, halfBase: 22, height: 28 }, { cx: 156, cz: 118, halfBase: 20, height: 25 },   // three queens beside the temple
  { cx: -470, cz: 566, halfBase: 21, height: 27 }, { cx: -524, cz: 570, halfBase: 19, height: 21 }, { cx: -576, cz: 566, halfBase: 19, height: 23 },   // and Menkaure's three
])

export const TERRACE = Object.freeze({ left: 114, right: 174, back: -36, front: 36, top: 2.6 })
export const CAUSEWAY = Object.freeze({ left: 174, right: 342, half: 12 })
export const causewayTop = x => 2.6 - 4.4 * Math.max(0, Math.min(1, (x - 174) / 168))
export const QUAY = Object.freeze({ left: 324, right: 362, back: -78, front: 176, top: -1.8 })
/** The quarry the Sphinx was cut from: floor, its walls of living rock, and how high the rock stands around it. */
export const SPHINX = Object.freeze({ left: 202, right: 282, back: 102, front: 154, top: 1.8, rock: 7, x: 235, z: 128 })
/** Open pit south of the pyramid with the king's cedar ship. */
export const BOAT_PIT = Object.freeze({ x0: 6, x1: 64, z0: 138, z1: 152, floor: -6.5 })
/** The builders' ramp of brick and rubble, left leaning on the south face. */
export const RAMP = Object.freeze({ x: -66, half: 7, z0: 206, z1: 98, top: 20 })
export const rampTop = z => RAMP.top * Math.max(0, Math.min(1, (RAMP.z0 - z) / (RAMP.z0 - RAMP.z1)))
/** Twin gate towers: x, foot, half sizes, height, how far the middle of each stands from the axis. */
export const PYLONS = Object.freeze([
  { x: 174, y: 2.6, w: 10.5, d: 22, h: 21.5, z: 19.5, lintel: 14.4 },
  { x: 336, y: -1.8, w: 8.6, d: 16.5, h: 16.5, z: 18, lintel: 0 },
])
export const OBELISKS = Object.freeze([[197, 15.4, 27, 2.7], [351, 15.5, 20, 2.2]].flatMap(([x, z, h, w]) => [[x, -z, h, w], [x, z, h, w]]))
/** Seated kings before the temple gate: x, z. */
export const COLOSSI = Object.freeze([[186.5, -25.4], [186.5, -15.2], [186.5, 15.2], [186.5, 25.4]])
export const COLOSSUS = Object.freeze({ base: 2.4, scale: 9.4, halfX: 4.8, halfZ: 3.2 })
/** The avenue: little sphinxes on plinths along the causeway, facing each other. */
export const AVENUE = Object.freeze(Array.from({ length: 11 }, (_, i) => 211 + i * 10.4))
/** Painted columns of the temple's two hypostyle halls. */
export const TEMPLE_COLUMNS = Object.freeze([0, 1, 2, 3].flatMap(i => [-24, -12, 12, 24].map(z => [126 + i * 12.5, z])))
export const LAMPS = Object.freeze([[180.6, 8.6], [205.6, 9.6], [257.6, 9.6], [309.6, 9.6], [354, 11.5]].flatMap(([x, z]) => [[x, -z], [x, z]]).concat([[268, 116], [268, 140]]))

// Glowing golden mirage return portal floating over the Nile harbor approach (facing West toward the Great Pyramid!)
export const GIZA_RETURN_GATE = Object.freeze({ x: 420, y: 78, z: 0, radiusX: 38, radiusY: 30, axis: 'x' })

const northMeters = 111195
const eastMeters = northMeters * Math.cos(GIZA.lat * Math.PI / 180)

export function gizaLocal({ lat, lon, altitude }) {
  return { x: (lon - GIZA.lon) * eastMeters, y: altitude - GIZA.base, z: (GIZA.lat - lat) * northMeters }
}

export function gizaPosition({ x, y, z }) {
  return { lat: GIZA.lat - z / northMeters, lon: GIZA.lon + x / eastMeters, altitude: GIZA.base + y }
}

export function gizaApproach(gateAltitude) {
  return {
    ...gizaPosition({ x: 340, y: gateAltitude - GIZA.base + 48, z: 18 }),
    pitch: -Math.atan2(48, 220),
  }
}

const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
// Neighbouring points ask for the same corners again and again, and the sine is the slow part.
const CORNERS = 8192, cornerI = new Float64Array(CORNERS).fill(NaN), cornerJ = new Float64Array(CORNERS), cornerValue = new Float64Array(CORNERS)
function hash(i, j) {
  const at = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 7 & CORNERS - 1
  if (cornerI[at] === i && cornerJ[at] === j) return cornerValue[at]
  const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
  cornerI[at] = i
  cornerJ[at] = j
  return cornerValue[at] = n - Math.floor(n)
}
export function gizaNoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), u = smooth(x - i, 0, 1), v = smooth(z - j, 0, 1)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** Distance to the edge of a rectangle, negative inside. */
const away = (x, z, x0, x1, z0, z1) => Math.max(x0 - x, x - x1, z0 - z, z - z1)
const segment = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * t, z - az - dz * t) }
/** Khafre's causeway, half buried, running down from his temple towards the Sphinx. */
export const OLD_ROAD = Object.freeze({ ax: -182, az: 247, bx: 176, bz: 163, half: 5 })

function pyramidSurface(p, x, z) {
  const d = Math.max(Math.abs(x - p.cx), Math.abs(z - p.cz))
  return d > p.halfBase ? -Infinity : p.height * (1 - d / p.halfBase)
}

/** The river's west bank: straight along the quay, winding and marshy beyond it. */
export function gizaShore(z) {
  const wild = smooth(Math.max(QUAY.back - z, z - QUAY.front), 2, 60)
  return 360 + wild * ((gizaNoise(z / 74 + 3, 1.7) - .22) * 52 + (gizaNoise(z / 17, 8.3) - .5) * 11)
}
const farShore = z => 772 + (gizaNoise(z / 90 + 9, 4.1) - .5) * 44 + (gizaNoise(z / 21, 2.2) - .5) * 9
/** Low islands of silt and papyrus. */
export const ISLANDS = Object.freeze([[474, -236, 15, 62], [560, 262, 17, 70], [690, -60, 13, 58], [470, 420, 22, 80]])

export function gizaDesertBase(x, z) {
  // Flat ceremonial plateau around the monuments, sloping gently east to the river
  return x > 305 ? -2 * Math.min(1, (x - 305) / 51) : 0
}

/** How open the ground is: 0 on the built-up plateau, 1 out in the dunes. */
export function gizaOpenGround(x, z) {
  const clear = Math.min(
    away(x, z, -150, 150, -150, 150), away(x, z, -417, -173, 133, 377), away(x, z, -600, -446, 400, 600),
    away(x, z, 168, 308, 60, 186), away(x, z, 120, 380, -300, 330),
    away(x, z, -352, -128, -168, 128),                                       // the western cemetery
    away(x, z, -110, -20, 95, 230), segment(x, z, OLD_ROAD.ax, OLD_ROAD.az, OLD_ROAD.bx, OLD_ROAD.bz) - 14,
  )
  return smooth(clear, 0, 170)
}

export function gizaTerrain(x, z) {
  const base = gizaDesertBase(x, z)
  if (x > 340) {
    const west = x - gizaShore(z), east = farShore(z) - x
    let wet = Math.min(west, east); for (const [ix, iz, a, b] of ISLANDS) wet = Math.min(wet, (Math.hypot((x - ix) / a, (z - iz) / b) - 1) * a + (gizaNoise(x / 9, z / 9) - .5) * 5)
    if (wet > 0) return Math.max(-9, -3 - wet * .3)
    if (x < 600 && west < 0) return Math.max(-3, base - smooth(west, -16, 0) * .95)
    if (east > 0) return -3 + Math.min(1.3, -wet * .18)                      // an island
    // the far bank: green flats, then the desert again under the cliffs of the eastern hills
    const inland = -east, cliff = 1120 + 190 * gizaNoise(z / 260, 5) + 60 * gizaNoise(z / 60, 9)
    return -2.9 + smooth(inland, 0, 26) * 3.4 + 1.6 * gizaNoise(x / 90, z / 90) * smooth(inland, 10, 90)
      + smooth(x, cliff, cliff + 46) * (34 + 26 * gizaNoise(x / 130, z / 130)) + smooth(x, cliff + 90, cliff + 330) * 60 * (.4 + gizaNoise(x / 210, z / 210))
  }
  const open = gizaOpenGround(x, z) * (1 - smooth(x, 200, 300))
  const wind = x * .8 + z * .6, across = z * .8 - x * .6
  // Wind-built dunes: long gentle windward backs, short steep lee faces.
  const crest = (scale, warp) => {
    const t = wind / scale + warp * gizaNoise(across / (scale * 1.7), wind / (scale * 4)) + 40, f = t - Math.floor(t)
    return f < .74 ? smooth(f, 0, .74) : 1 - smooth(f, .74, 1)
  }
  const dunes = crest(210, 2.3) * (9 + 17 * gizaNoise(x / 340 + 9, z / 340)) + crest(74, 1.8) * 4 * gizaNoise(x / 130, z / 130 + 5)
  const rough = (gizaNoise(x / 23, z / 23) - .5) * 1.1 + (gizaNoise(x / 7, z / 7) - .5) * .35
  let y = base + open * dunes + Math.min(1, open * 6) * rough
  // desert hills far to the west and south, so that the dunes end somewhere
  const far = Math.hypot(x, z - 100); if (far > 1100) y += smooth(far, 1100, 2100) * (40 + 95 * gizaNoise(x / 420 + 2, z / 420) + 26 * gizaNoise(x / 120, z / 120))
  // gentle swells of blown sand between the monuments
  const built = Math.max(-away(x, z, -119, 119, -119, 119), -away(x, z, TERRACE.left, 340, -13, 13), -away(x, z, TERRACE.left, 182, -38, 38))
  if (built < 0) y += (1 - open) * smooth(-built, 0, 14) * 1.15 * gizaNoise(x / 31 + 3, z / 31) * gizaNoise(x / 11, z / 11 + 9) * (1 - smooth(x, 300, 330))
  // the rock around the Sphinx, cut away to make him
  const rim = away(x, z, SPHINX.left, SPHINX.right, SPHINX.back, SPHINX.front)
  if (rim > 0) y += (SPHINX.rock + (gizaNoise(x / 9, z / 9) - .5) * 1.3 - y) * (1 - smooth(rim, 7, 33)) * (1 - smooth(x, 262, 290)); else y = 0
  const pit = away(x, z, BOAT_PIT.x0, BOAT_PIT.x1, BOAT_PIT.z0, BOAT_PIT.z1)
  if (pit < 0) return BOAT_PIT.floor
  return pit < 3 ? 0 : y
}
/** Ground to stand on: the riverbed counts as shallow, so a swimmer never sinks far. */
const ground = (x, z) => x > 340 ? Math.max(-4.2, gizaTerrain(x, z)) : gizaTerrain(x, z)

// ---- solids
const outside = new Solids({ later: () => { for (const row of plannedSolids()) outside.add(...row) } }), inner = insideSolids()
{
  const add = (...row) => outside.add(...row), slab = (x0, x1, z0, z1, bottom, top) => add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top)
  const T = TERRACE, S = SPHINX, Q = QUAY, B = BOAT_PIT
  slab(T.left, T.right, T.back, T.front, -2, T.top)
  for (const s of [-1, 1]) {
    add(144, s * 33.7, 28, 1.6, T.top, T.top + 7)                                                                // side walls
    for (const [z0, z1] of [[11, 25]]) slab(122.6, 167.4, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, 17.2, 18.2)       // roof slabs of the halls
    for (const z of [12, 24]) add(144.75, s * z, 20.5, 1.05, 15.4, 17.4)
    for (const p of PYLONS) { add(p.x, s * p.z, p.w * .47, p.d * .48, p.y - 2, p.y + p.h * .5); add(p.x, s * p.z, p.w * .40, p.d * .45, p.y + p.h * .5, p.y + p.h + 2) }
    // parapets of the causeway, in lengths that follow its slope
    for (let x = T.right + 3; x < 324; x += 6) slab(x, x + 6, s > 0 ? 11 : -12.3, s > 0 ? 12.3 : -11, -3, causewayTop(x) + 1.2)
  }
  add(174, 0, 3.4, 8.9, PYLONS[0].lintel, 19.4)
  for (let x = T.right; x < CAUSEWAY.right; x += 6) slab(x, x + 6, -12, 12, -3, causewayTop(x + 6) - .02)
  slab(Q.left, Q.right, Q.back, Q.front, -5, Q.top)
  for (const [x, z] of TEMPLE_COLUMNS) outside.drum(x, z, 1.35, T.top, 15.4)
  for (const [x, z, h, w] of OBELISKS) add(x, z, w * .5, w * .5, -2, (x > 300 ? -1.8 : 2.1) + h * .7)
  for (const [x, z] of COLOSSI) { add(x, z, COLOSSUS.halfX, COLOSSUS.halfZ, -1, COLOSSUS.base); add(x - 1.6, z, 3, 2.6, COLOSSUS.base, COLOSSUS.base + 13) }
  for (const x of AVENUE) for (const s of [-1, 1]) add(x, s * 9.7, 1.0, 1.7, -3, causewayTop(x) + 4.2)
  for (const [x, z] of LAMPS) add(x, z, .7, .7, -2, (z > 100 ? S.top : x > 330 ? Q.top : causewayTop(x)) + 2.9)
  // the Sphinx, and the rock he lies in
  slab(S.left, S.right, S.back, S.front, -2, S.top); add(230, 128, 21.5, 8.6, S.top, 9.6); add(230, 128, 20.5, 5.2, 9.6, 13.4); for (const e of [-1, 1]) add(261, 128 + e * 4.8, 9.5, 2.5, S.top, 5.2); add(246.2, 128, 5.6, 5.8, 9.6, 21.4)
  slab(S.left - 2.6, S.left, S.back - 2.6, S.front + 2.6, -2, S.rock - .4); for (const z of [S.back - 2.6, S.front]) for (let x = S.left; x < S.right; x += 4) slab(x, x + 4, z, z + 2.6, -2, Math.max(S.top + .4, gizaTerrain(x + 2, z < 120 ? z - 2 : z + 4.6)))
  // the edges of the boat pit and the ship in it
  slab(B.x0 - 2, B.x0, B.z0 - 2, B.z1 + 2, -8, 0); slab(B.x1, B.x1 + 2, B.z0 - 2, B.z1 + 2, -8, 0); slab(B.x0, B.x1, B.z0 - 2, B.z0, -8, 0); slab(B.x0, B.x1, B.z1, B.z1 + 2, -8, 0)
  add(37, 145, 17, 2.4, B.floor, B.floor + 4.4); slab(B.x0 - 1, B.x0 + 9.4, B.z0 - 1.6, B.z1 + 1.6, -.4, 1.1)     // the ship, and slabs still roofing one end
  for (let z = 106; z < RAMP.z0; z += 5) for (const s of [-1, 1]) add(RAMP.x + s * (RAMP.half - .5), z, .5, 2.5, -2, Math.max(.2, rampTop(z + 2.5) - .1))
}

/** Is a point inside the stone of a pyramid? The rooms in the great one are left out, and so is a margin that their walls fill. */
function inStone(x, y, z) {
  for (const p of PYRAMIDS) {
    if (Math.abs(x - p.cx) > p.halfBase || Math.abs(z - p.cz) > p.halfBase || y < -.5) continue
    if (pyramidSurface(p, x, z) > y + .33 && !(p === KHUFU && roomAt(x, y, z, 2.6))) return p
  }
}

/** The highest surface at or below height y (or the very top when y is left out). */
export function gizaFloor(x, z, y = Infinity) {
  const reach = y + .36
  let floor = outside.top(x, z, ground(x, z), reach)
  const step = height => { if (height > floor && height <= reach) floor = height }
  if (x >= CAUSEWAY.left && x <= CAUSEWAY.right && Math.abs(z) <= CAUSEWAY.half) step(causewayTop(x))
  if (Math.abs(x - RAMP.x) < RAMP.half && z < RAMP.z0 && z > RAMP.z1 - 6) step(rampTop(z))
  for (const p of PYRAMIDS) {
    const face = pyramidSurface(p, x, z)
    if (face === -Infinity) continue
    if (face <= reach || p !== KHUFU) { floor = Math.max(floor, face); continue }
    const room = insideFloor(x, z, reach) ?? roomAt(x, y, z, 2.6)?.floor(x, z)
    floor = room === undefined ? face : inner.top(x, z, Math.max(room, floor > reach ? -Infinity : floor), reach)
  }
  // the cut in the east face has no stone above it
  if (y === Infinity && x > INSIDE.court.x && x < 116 && Math.abs(z) < INSIDE.court.half) return INSIDE.court.floor
  return floor
}

export function traceGiza(from, to) {
  const a = gizaLocal(from), b = gizaLocal(to), dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
  let hit = outside.trace(a, b)
  if (Math.min(a.x, b.x) < 118 && Math.max(Math.abs(b.x), Math.abs(b.z)) < 125) { const wall = inner.trace(a, b); if (wall && !(hit && hit.fraction <= wall.fraction)) hit = wall }
  // walk along the way in short steps and ask whether it has entered a pyramid
  const steps = Math.max(2, Math.min(60, Math.ceil(Math.hypot(dx, dz) / 1.5)))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    if (hit && t >= hit.fraction) break
    const x = a.x + dx * t, z = a.z + dz * t, p = inStone(x, a.y + dy * t, z)
    if (!p) continue
    const east = Math.abs(x - p.cx) >= Math.abs(z - p.cz)
    hit = { fraction: (i - 1) / steps, normalEast: east ? Math.sign(x - p.cx) || 1 : 0, normalNorth: east ? 0 : -(Math.sign(z - p.cz) || 1) }
    break
  }
  return hit
}

export function resolveGiza(position) {
  const { x, y, z } = gizaLocal(position), bare = (px, pz) => inStone(px, y, pz) ? Infinity : ground(px, pz)
  for (const solids of [inner, outside]) {
    const out = solids.resolve({ x, y, z }, gizaFloor, bare)
    if (!out) continue
    const { normalEast, normalNorth } = out
    return { ...position, ...gizaPosition(out), ...(normalEast === undefined ? {} : { normalEast, normalNorth }) }
  }
  const p = inStone(x, y, z)
  if (!p) return undefined
  const reach = p.halfBase * (1 - Math.max(0, y) / p.height) + .65, ox = x - p.cx, oz = z - p.cz, side = Math.abs(ox) >= Math.abs(oz) ? Math.sign(ox) || 1 : Math.sign(oz) || 1
  return Math.abs(ox) >= Math.abs(oz) ? { ...gizaPosition({ x: p.cx + side * reach, y, z }), normalEast: side, normalNorth: 0 } : { ...gizaPosition({ x, y, z: p.cz + side * reach }), normalEast: 0, normalNorth: -side }
}

// Custom east-west return gate crossing helper (for Nile-side return portal facing West!)
export function crossGizaReturnGate(from, to) {
  const gate = GIZA_RETURN_GATE
  const a = from.x - gate.x
  const b = to.x - gate.x
  if (a === b || (a < 0 && b < 0) || (a > 0 && b > 0)) return undefined
  if (b - a <= 0) return undefined // only trigger when flying East out through the return mirage!
  const t = a / (a - b)
  const y = from.y + (to.y - from.y) * t
  const z = from.z + (to.z - from.z) * t
  const dz = (z - gate.z) / gate.radiusX
  const dy = (y - gate.y) / gate.radiusY
  if (dz * dz + dy * dy > 1) return undefined
  return { t, z: z - gate.z, rise: y - gate.y }
}

/** Crossing of the lower gate on the real plateau, in either direction. `height` is its middle above GIZA.base. */
export function crossGizaLowGate(from, to, height) {
  const turn = p => ({ x: p.z, y: p.y, z: p.x - GIZA.lowEast })
  return crossGate(turn(from), turn(to), { x: 0, y: height, z: 0, radiusX: GIZA.lowRadiusX, radiusY: GIZA.lowRadiusY })
}

export { crossGate }
