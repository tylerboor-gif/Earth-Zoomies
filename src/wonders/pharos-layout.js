import { crossGate } from './babylon-layout.js'
import { gizaNoise as noise } from './giza-layout.js'
import { house as houseKit } from './town-kit.js'

// The Lighthouse of Alexandria. Local metres: +x east, +y up from sea level, +z south.
// The tower stands at the origin on the eastern tip of Pharos island, open sea to the north,
// the Great Harbor and the city to the south, joined to the island by a long arched causeway.
export const PHAROS = Object.freeze({
  id: 'lighthouse-of-alexandria',
  name: 'Lighthouse of Alexandria',
  lat: 31.2140,
  lon: 29.8856,
  base: 2,
  gateHeight: 160,
  lowGateHeight: 26,
  radiusX: 52,
  radiusY: 36,
  lowRadiusX: 28,
  lowRadiusY: 24,
  tilt: 22 * Math.PI / 180,
  range: 3400,
})

const northMeters = 111195
const eastMeters = northMeters * Math.cos(PHAROS.lat * Math.PI / 180)

export function pharosLocal({ lat, lon, altitude }) {
  return { x: (lon - PHAROS.lon) * eastMeters, y: altitude - PHAROS.base, z: (PHAROS.lat - lat) * northMeters }
}

export function pharosPosition({ x, y, z }) {
  return { lat: PHAROS.lat - z / northMeters, lon: PHAROS.lon + x / eastMeters, altitude: PHAROS.base + y }
}

export function pharosApproach(gateAltitude) {
  return { ...pharosPosition({ x: 0, y: gateAltitude - PHAROS.base + 60, z: -140 }), pitch: -Math.atan2(60, 140) }
}

// ---- entry and return: both on the line from the open sea to the tower door
const OUT = { x: .894, z: -.447 }
export const PHAROS_ENTRY = Object.freeze({ x: 262, y: 50, z: -131, heading: Math.atan2(-OUT.x, OUT.z) })
export const PHAROS_RETURN_GATE = Object.freeze({ x: 354, y: 58, z: -177, radiusX: 36, radiusY: 29, yaw: Math.atan2(OUT.x, OUT.z) })

/** True when the pilot flies out through the return mirage, away from the tower. */
export function crossPharosReturnGate(from, to) {
  const flat = p => {
    const dx = p.x - PHAROS_RETURN_GATE.x, dz = p.z - PHAROS_RETURN_GATE.z
    return { x: dx * OUT.z - dz * OUT.x, y: p.y, z: dx * OUT.x + dz * OUT.z }
  }
  return crossGate(flat(from), flat(to), { x: 0, y: PHAROS_RETURN_GATE.y, z: 0, radiusX: PHAROS_RETURN_GATE.radiusX, radiusY: PHAROS_RETURN_GATE.radiusY }, 1)
}

// ---- the tower
export const COURT = Object.freeze({ half: 52, top: 9, wall: 13.4, gate: 9 })
export const PODIUM = Object.freeze({ half: 28, top: 15, stair: 7.5, run: 15 })
export const TOWER = Object.freeze({
  // square storey: outer half width at the foot, how fast it leans in, straight inner half width
  square: { from: 15, to: 77, half: 19, batter: .039, inner: 10.5 },
  octagon: { from: 77, to: 111, half: 11.4, batter: .03, inner: 7.6 },
  round: { from: 111, to: 129, half: 7.9, batter: .02, inner: 5.4 },
  lantern: { from: 129, to: 140, radius: 6.9, columns: 8, roof: 143, tip: 150 },
  door: { half: 4.6, foot: 15, spring: 22.4 },      // in the east face
  window: { half: 3.6, foot: 26, spring: 30.4 },    // in the west face, in line with the sunset
  ramp: { inner: 7.7, outer: 10.4, pitch: 15.5, turns: 4 },
})
const halfAt = (tier, y) => tier.half - (y - tier.from) * tier.batter

/** Height of the ramp that winds up inside the square storey, on its given turn. */
export function rampHeight(x, z, turn) {
  // Starts in the south-east corner, then climbs along the south, west, north and east walls.
  const a = Math.abs(x) >= Math.abs(z)
  const side = a ? (x < 0 ? 1 : 3) : (z > 0 ? 0 : 2), k = Math.max(Math.abs(x), Math.abs(z), .01)
  const along = side === 0 ? -x : side === 1 ? -z : side === 2 ? x : z
  return TOWER.square.from + (turn + (side + (along / k + 1) / 2) / 4) * TOWER.ramp.pitch
}

// ---- land
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const segment = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
  return [Math.hypot(x - ax - dx * t, z - az - dz * t), t]
}
const ridge = (x, z) => 1 - Math.abs(noise(x, z) * 2 - 1)
export const QUAY = Object.freeze({ left: -250, right: 430, back: 470, front: 500, top: 3.6 })
export const CAUSEWAY = Object.freeze({ x: -300, half: 11, from: 40, to: 520, top: 7.2 })
export const HILL = Object.freeze({ x: 40, z: 735, radius: 74, height: 38 })

function shores(x, z) {
  const wobble = (noise(x / 58 + 3, z / 58) - .5) * 40 + (noise(x / 17, z / 17 + 8) - .5) * 13
  const [i, t] = segment(x, z, 14, 0, -640, -36)
  const island = 60 + 62 * smooth(t, .12, .5) - 40 * smooth(t, .8, 1) - i + wobble * (.45 + .55 * smooth(i, 20, 60))
  const [l, u] = segment(x, z, 640, 640, 470, 205)
  const cape = 110 - 62 * u - l + wobble
  const coast = z - 486 - 20 * Math.sin(x / 190) + wobble * smooth(Math.abs(x - 90), 330, 420)
  return { island, city: Math.max(cape, coast) }
}

/** Ground height, below zero under the sea. */
export function pharosTerrain(x, z) {
  const { island, city } = shores(x, z), d = Math.max(island, city)
  if (d < 0) return Math.max(-13, d * .2)
  const rock = island > city
  const craggy = rock ? smooth(d, 0, 9) * (1 - .75 * smooth(d, 26, 60)) : smooth(d, 0, 8) * (1 - smooth(d, 14, 40)) * .5
  const crags = (ridge(x / 21, z / 17) ** 2 * 3.6 + ridge(x / 8.3 + 4, z / 7.1) ** 2 * 1.9 + ridge(x / 3.1, z / 3.4) * .7) * craggy
  if (rock) return 4.4 * (1 - Math.exp(-d / 6)) + crags + 3.4 * smooth(d, 40, 100) * noise(x / 120, z / 120)
  const hill = Math.hypot(x - HILL.x, z - HILL.z), mound = smooth(HILL.radius - hill, 0, HILL.radius * .82) * HILL.height
  return 3.6 * (1 - Math.exp(-d / 5)) + crags + smooth(z, 520, 1100) * 16 * (.6 + .6 * noise(x / 240, z / 240)) + mound
}

// ---- solids: upright boxes, turned by yaw, with a flat top
const solids = []
const add = (x, z, halfX, halfZ, bottom, top, yaw = 0) => solids.push({ x, z, halfX, halfZ, bottom, top, c: Math.cos(yaw), s: Math.sin(yaw) })
const drum = (x, z, r, bottom, top) => { add(x, z, r * .92, r * .4, bottom, top); add(x, z, r * .4, r * .92, bottom, top); add(x, z, r * .68, r * .68, bottom, top) }

/** Ring of wall segments between an inner and outer apothem. */
const ring = (sides, inner, outer, bottom, top) => {
  const mid = (inner + outer) / 2
  for (let i = 0; i < sides; i++) {
    const a = i / sides * Math.PI * 2
    // each box's x axis points outwards
    add(Math.cos(a) * mid, Math.sin(a) * mid, (outer - inner) / 2, outer * Math.tan(Math.PI / sides), bottom, top, -a)
  }
}
export const COURT_TOWERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * COURT.half, b * COURT.half])

{
  const { half, top, wall, gate } = COURT
  add(0, 0, half, half, -14, top)
  for (const s of [-1, 1]) {
    add(0, s * (half - 1.4), half, 1.4, top, wall)
    // openings in the middle of the east and west walls
    for (const e of [-1, 1]) add(e * (half - 1.4), s * (half + gate) / 2, 1.4, (half - gate) / 2, top, wall)
  }
  for (const [x, z] of COURT_TOWERS) drum(x, z, 7.4, -3, 23)
  add(0, 0, PODIUM.half, PODIUM.half, top, PODIUM.top)

  const { square, octagon, round, lantern, door, window } = TOWER
  const bands = [square.from, 24, 34, 44, 55, 66, square.to]
  for (let i = 0; i + 1 < bands.length; i++) {
    const [y0, y1] = [bands[i], bands[i + 1]], outer = halfAt(square, (y0 + y1) / 2), mid = (outer + square.inner) / 2, thick = (outer - square.inner) / 2
    for (const s of [-1, 1]) add(0, s * mid, outer, thick, y0, y1)
    for (const [s, hole] of [[1, door], [-1, window]]) {
      const crown = hole.spring + hole.half
      if (y1 <= hole.foot || y0 >= crown) { add(s * mid, 0, thick, square.inner, y0, y1); continue }
      for (const e of [-1, 1]) add(s * mid, e * (square.inner + hole.half) / 2, thick, (square.inner - hole.half) / 2, y0, y1)
      if (y1 > crown) add(s * mid, 0, thick, hole.half, crown, y1)
      if (y0 < hole.foot) add(s * mid, 0, thick, hole.half, y0, hole.foot)
    }
  }
  const lid = (outer, inner, bottom, top) => {
    for (const s of [-1, 1]) { add(0, s * (outer + inner) / 2, outer, (outer - inner) / 2, bottom, top); add(s * (outer + inner) / 2, 0, (outer - inner) / 2, inner, bottom, top) }
  }
  lid(halfAt(square, square.to) + .9, octagon.inner - .4, square.to - 4, square.to)
  for (const y of [77, 94]) ring(8, octagon.inner, halfAt(octagon, y + 8), y, y + 17)
  lid(halfAt(octagon, octagon.to) + .3, round.inner - .4, octagon.to - 3, octagon.to)
  ring(12, round.inner, halfAt(round, 120), round.from, round.to)
  ring(8, round.inner - .2, halfAt(round, round.to) + .5, round.to - 2, round.to)
  for (let i = 0; i < lantern.columns; i++) { const a = (i + .5) / lantern.columns * Math.PI * 2; add(Math.cos(a) * lantern.radius, Math.sin(a) * lantern.radius, .62, .62, lantern.from, lantern.to, -a) }
  drum(0, 0, 8.6, lantern.to, lantern.roof); drum(0, 0, 5.4, lantern.roof, 146.5); drum(0, 0, 2, 146.5, 158)
}

// Quays and the causeway, with two bridges wide enough to fly under.
export const BRIDGES = Object.freeze([[150, 176], [330, 356]])
add((QUAY.left + QUAY.right) / 2, (QUAY.back + QUAY.front) / 2, (QUAY.right - QUAY.left) / 2, (QUAY.front - QUAY.back) / 2, -14, QUAY.top)
{
  let at = CAUSEWAY.from
  for (const [a, b] of [...BRIDGES, [CAUSEWAY.to, CAUSEWAY.to]]) { add(CAUSEWAY.x, (at + a) / 2, CAUSEWAY.half, (a - at) / 2, -14, CAUSEWAY.top); at = b }
  for (const [a, b] of BRIDGES) add(CAUSEWAY.x, (a + b) / 2, CAUSEWAY.half, (b - a) / 2, 5.9, CAUSEWAY.top)
}
// Breakwater from Cape Lochias, with a small beacon tower at the harbor mouth
export const MOLE = Object.freeze({ ax: 452, az: 226, bx: 236, bz: 128, half: 6.5, top: 3.4 })
{
  const { ax, az, bx, bz, half, top } = MOLE, dx = bx - ax, dz = bz - az
  add((ax + bx) / 2, (az + bz) / 2, Math.hypot(dx, dz) / 2, half, -14, top, -Math.atan2(dz, dx))
  drum(bx, bz, 5.4, top, 21)
}

// ---- the city: straight streets, as Alexander's planners drew it
function sequence(seed) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
}
export const HOUSE_SEEDS = Object.freeze([5, 18, 31, 44, 57, 70, 83, 96, 109])
/** Temples and halls: centre, half sizes, column height, ground, which way the front looks. */
export const HALLS = Object.freeze([
  { x: 40, z: 735, w: 21, d: 14, h: 10, y: 38.4, columns: [9, 6] },      // shrine on the hill of Pan
  { x: 300, z: 545, w: 27, d: 16, h: 12, y: 5.2, columns: [11, 6] },     // Caesareum, on the harbor front
  { x: -90, z: 560, w: 23, d: 14, h: 10.5, y: 5.4, columns: [10, 6] },   // Museum
  { x: 556, z: 468, w: 19, d: 13, h: 9, y: 8, columns: [8, 6] },         // royal palace on the cape
  { x: -430, z: -28, w: 15, d: 10.5, h: 8, y: 9, columns: [7, 5] },      // Isis Pharia, on the island
])
export const OBELISKS = Object.freeze([[272, 512], [328, 512]])
for (const { x, z, w, d, h, y } of HALLS) {
  add(x, z, w, d, y - 9, y); add(x, z, w - 5, d - 5, y, y + h); add(x, z, w, d, y + h, y + h + 3.2); add(x, z, w, d * .45, y + h + 3.2, y + h + 6)
}
for (const [x, z] of OBELISKS) add(x, z, 1.3, 1.3, QUAY.top, 25)

let plan
/** Where every house and tree stands. Shared by the scenery and the walls you bump into. */
export function cityPlan() {
  if (plan) return plan
  const r = sequence(5113), houses = [], palms = [], trees = []
  const clear = (x, z, gap) => !HALLS.some(h => Math.abs(x - h.x) < h.w + gap && Math.abs(z - h.z) < h.d + gap)
    && Math.hypot(x - HILL.x, z - HILL.z) > HILL.radius + 4 && Math.abs(x - CAUSEWAY.x) > 11 + gap * .7
  const steep = (x, z) => Math.hypot(pharosTerrain(x + 5, z) - pharosTerrain(x - 5, z), pharosTerrain(x, z + 5) - pharosTerrain(x, z - 5)) / 10
  const house = (x, z, turn, tall = 1) => {
    const y = pharosTerrain(x, z)
    if (y < 3 || steep(x, z) > .5) return
    const s = .95 + r() * .25
    houses.push({ kit: Math.floor(r() * HOUSE_SEEDS.length), x, y: y - .3, z, s, tall: s * (.95 + r() * .4) * tall, turn })
  }
  // blocks of eight houses between streets; every fifth street is a broad avenue with trees
  for (let row = 0, z = 522; z < 980; row++) {
    const broad = row % 8 === 5
    for (let col = 0, x = -640; x < 760; col++) {
      const avenue = col % 12 === 6
      if (broad || avenue) { if (clear(x, z, 3) && r() < .55 && pharosTerrain(x, z) > 3) (r() < .7 ? palms : trees).push([x + (r() - .5) * 5, z + (r() - .5) * 3, .8 + r() * .5, r() * 6.283]) } else {
        const px = x + (r() - .5) * 1.6, pz = z + (r() - .5) * 1.6
        if (clear(px, pz, 8) && r() < .97 - smooth(z, 640, 960) * .55 - smooth(Math.abs(x - 90), 330, 640) * .45) house(px, pz, Math.floor(r() * 4) * Math.PI / 2, 1 + .3 * (1 - smooth(z, 520, 620)))
        else if (clear(px, pz, 5) && r() < .5 && pharosTerrain(px, pz) > 3) (r() < .5 ? palms : trees).push([px, pz, .8 + r() * .5, r() * 6.283])
      }
      x += avenue || col % 4 === 3 ? 16.5 : 12.4
    }
    z += broad || row % 2 ? 16 : 11.4
  }
  // villages and gardens on the island, and villas on the cape
  for (let i = 0; i < 1500; i++) {
    const x = -90 - r() * 540, z = -95 + r() * 190
    if (!clear(x, z, 9) || (i % 3 && noise(x / 60 + 2, z / 60) < .38) || houses.some(h => Math.abs(h.x - x) < 13 && Math.abs(h.z - z) < 12)) continue
    if (i % 3) house(x, z, Math.floor(r() * 4) * Math.PI / 2 + (r() - .5) * .3)
    else if (pharosTerrain(x, z) > 3.5 && noise(x / 34, z / 34 + 5) > .45) (r() < .6 ? palms : trees).push([x, z, .75 + r() * .5, r() * 6.283])
  }
  for (let i = 0; i < 220; i++) {
    const x = 440 + r() * 260, z = 215 + r() * 300
    if (pharosTerrain(x, z) < 3.4 || !clear(x, z, 9) || houses.some(h => Math.abs(h.x - x) < 14 && Math.abs(h.z - z) < 13)) continue
    if (i % 2) house(x, z, Math.floor(r() * 4) * Math.PI / 2, 1.1)
    else (r() < .55 ? palms : trees).push([x, z, .8 + r() * .5, r() * 6.283])
  }
  for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283, q = 50 + (i % 2) * 9; trees.push([HILL.x + Math.cos(a) * q, HILL.z + Math.sin(a) * q, .8 + r() * .4, a]) }
  for (let x = -236; x < 420; x += 19) if (Math.abs(x - 300) > 34) palms.push([x, 496, .8 + r() * .25, r() * 6.283])
  // nothing grows through a roof
  const open = ([x, z]) => !houses.some(h => Math.hypot(h.x - x, h.z - z) < 9.5)
  plan = { houses, palms: palms.filter(open).map(([x, z, s, a]) => [x, ground(x, z) - .2, z, s, a]), trees: trees.filter(open).map(([x, z, s, a]) => [x, ground(x, z) - .2, z, s, a]) }
  return plan
}
const ground = (x, z) => x > QUAY.left && x < QUAY.right && z > QUAY.back && z < QUAY.front ? QUAY.top : pharosTerrain(x, z)

let kits
export const cityHouses = () => (kits ??= HOUSE_SEEDS.map(houseKit))

const CELL = 32
let grid
function near(x, z) {
  if (!grid) {
    grid = new Map()
    const { houses, palms, trees } = cityPlan()
    for (const h of houses) {
      const c = Math.cos(h.turn), s = Math.sin(h.turn)
      for (const wing of cityHouses()[h.kit].wings) {
        const x = wing.x * h.s, z = wing.z * h.s
        add(h.x + x * c + z * s, h.z - x * s + z * c, wing.w / 2 * h.s, wing.d / 2 * h.s, h.y - 3, h.y + (wing.h + .6) * h.tall, h.turn)
      }
    }
    for (const [x, y, z, s] of palms) add(x, z, .34, .34, y, y + 9.4 * s)
    for (const [x, y, z, s] of trees) add(x, z, .4, .4, y, y + 4.6 * s)
    for (const solid of solids) {
      const ex = Math.abs(solid.c) * solid.halfX + Math.abs(solid.s) * solid.halfZ, ez = Math.abs(solid.s) * solid.halfX + Math.abs(solid.c) * solid.halfZ
      for (let i = Math.floor((solid.x - ex - 1) / CELL); i <= Math.floor((solid.x + ex + 1) / CELL); i++)
        for (let k = Math.floor((solid.z - ez - 1) / CELL); k <= Math.floor((solid.z + ez + 1) / CELL); k++) {
          const key = i * 4096 + k
          grid.has(key) ? grid.get(key).push(solid) : grid.set(key, [solid])
        }
    }
  }
  return grid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) ?? []
}
const inX = (o, x, z) => (x - o.x) * o.c - (z - o.z) * o.s
const inZ = (o, x, z) => (x - o.x) * o.s + (z - o.z) * o.c

/** The highest surface at or below height y (or the very top when y is left out). */
export function pharosFloor(x, z, y = Infinity) {
  let floor = Math.max(0, pharosTerrain(x, z))
  const reach = y + .36
  for (const o of near(x, z)) {
    if (o.top <= floor || o.top > reach) continue
    if (Math.abs(inX(o, x, z)) <= o.halfX && Math.abs(inZ(o, x, z)) <= o.halfZ) floor = o.top
  }
  const step = height => { if (height > floor && height <= reach) floor = height }
  const ax = Math.abs(x), az = Math.abs(z), k = Math.max(ax, az)
  // stairs up from the court to the podium, east and west
  if (az < PODIUM.stair && ax >= PODIUM.half && ax < PODIUM.half + PODIUM.run) step(COURT.top + (PODIUM.top - COURT.top) * (1 - (ax - PODIUM.half) / PODIUM.run))
  if (k > TOWER.ramp.inner && k < TOWER.ramp.outer + .2 && y < TOWER.square.to + 1) for (let i = 0; i < TOWER.ramp.turns; i++) { const h = rampHeight(x, z, i); if (h < TOWER.square.to - 4) step(h) }
  return floor
}

export function tracePharos(from, to) {
  const a = pharosLocal(from), b = pharosLocal(to), seen = new Set()
  const reach = Math.hypot(b.x - a.x, b.z - a.z), stops = Math.max(1, Math.ceil(reach / (CELL * .5)))
  let hit
  for (let i = 0; i <= stops; i++) for (const o of near(a.x + (b.x - a.x) * i / stops, a.z + (b.z - a.z) * i / stops)) {
    if (seen.has(o)) continue
    seen.add(o)
    const ax = inX(o, a.x, a.z), az = inZ(o, a.x, a.z), dx = inX(o, b.x, b.z) - ax, dz = inZ(o, b.x, b.z) - az
    let enter = -Infinity, leave = Infinity, side = 0
    for (const [p, d, h, axis] of [[ax, dx, o.halfX, 1], [az, dz, o.halfZ, 2]]) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) leave = -Infinity; continue }
      const near = ((d > 0 ? -h : h) - p) / d, far = ((d > 0 ? h : -h) - p) / d
      if (near > enter) { enter = near; side = d > 0 ? -axis : axis }
      leave = Math.min(leave, far)
    }
    if (enter > leave || enter < -1e-6 || enter > 1 || (hit && hit.fraction <= enter)) continue
    const y = a.y + (b.y - a.y) * enter
    if (y >= o.top - .3 || y + 1.5 < o.bottom) continue
    const nx = Math.abs(side) === 1 ? Math.sign(side) : 0, nz = Math.abs(side) === 2 ? Math.sign(side) : 0
    hit = { fraction: Math.max(0, enter), normalEast: nx * o.c + nz * o.s, normalNorth: nx * o.s - nz * o.c }
  }
  return hit
}

export function resolvePharos(position) {
  const { x, y, z } = pharosLocal(position)
  const holds = (o, px, pz, pad = 0) => Math.abs(inX(o, px, pz)) < o.halfX + pad && Math.abs(inZ(o, px, pz)) < o.halfZ + pad && y < o.top - .3 && y + 1.5 > o.bottom
  const inside = near(x, z).filter(o => holds(o, x, z))
  if (!inside.length) return undefined
  // Rising into a ceiling: stay just below it.
  const ceiling = Math.min(...inside.map(o => o.bottom))
  if (y + 1.5 - ceiling < 3 && ceiling - 1.6 > pharosFloor(x, z, y)) return { ...position, altitude: PHAROS.base + ceiling - 1.6 }
  const ways = inside.flatMap(o => {
    const u = inX(o, x, z), v = inZ(o, x, z)
    return [[1, 0, o.halfX - u], [-1, 0, o.halfX + u], [0, 1, o.halfZ - v], [0, -1, o.halfZ + v]].map(([nx, nz, gap]) => {
      const wx = nx * o.c + nz * o.s, wz = -nx * o.s + nz * o.c, distance = gap + .45
      return { x: x + wx * distance, z: z + wz * distance, distance, normalEast: wx, normalNorth: -wz }
    })
  }).sort((a, b) => a.distance - b.distance)
  const way = ways.find(p => !near(p.x, p.z).some(o => holds(o, p.x, p.z)) && pharosFloor(p.x, p.z) !== undefined && Math.max(0, pharosTerrain(p.x, p.z)) <= Math.max(0, y) + .4)
  if (way) return { ...pharosPosition({ x: way.x, y, z: way.z }), normalEast: way.normalEast, normalNorth: way.normalNorth }
  return { ...position, altitude: PHAROS.base + Math.max(...inside.map(o => o.top)) + .2 }
}

export { crossGate }
