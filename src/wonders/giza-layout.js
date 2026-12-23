import { crossGate } from './babylon-layout.js'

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
  tilt: 20 * Math.PI / 180,
  range: 3600,
})

// Local ENU coordinates (meters): +X = East (toward Nile Canal), +Y = Up (plateau floor = 0), +Z = South.
// Great Pyramid of Khufu centered at (0, 0, 0) with 230m base and 146.6m height!
const PYRAMIDS = Object.freeze([
  // Great Pyramid of Khufu (main monument)
  { cx: 0, cz: 0, halfBase: 115, height: 146.6 },
  // Companion Pyramid of Khafre (southwest)
  { cx: -295, cz: 255, halfBase: 100, height: 136 },
  // Pyramid of Menkaure (far southwest)
  { cx: -520, cz: 470, halfBase: 54, height: 66 },
  // Three Queens' Pyramids flanking the eastern sanctuary plaza
  { cx: 156, cz: -66, halfBase: 22, height: 28 },
  { cx: 156, cz: 66, halfBase: 22, height: 28 },
  { cx: 156, cz: 118, halfBase: 20, height: 25 },
])

// Walkable stone terraces, causeway, Valley Temple quay & Sphinx sanctuary platform
export const GIZA_STRUCTURES = Object.freeze([
  // Eastern Mortuary Temple courtyard terrace right against the Great Pyramid
  { left: 114, right: 174, back: -36, front: 36, low: -2, top: () => 2.6 },
  // Grand Ceremonial Limestone Causeway running East toward the Nile harbor
  {
    left: 174, right: 342, back: -12, front: 12, low: -3,
    top: (x) => 2.6 - 4.4 * Math.max(0, Math.min(1, (x - 174) / 168)),
  },
  // Nile Valley Temple Quay & Royal Barge Landing Terrace
  { left: 324, right: 362, back: -78, front: 176, low: -5, top: () => -1.8 },
  // Great Sphinx Sanctuary terrace & plinth (East of Khafre causeway)
  { left: 202, right: 282, back: 102, front: 154, low: -2, top: () => 1.8 },
  // Sphinx sculpted body solid bounding core (so player lands on top or bounces cleanly off sides)
  { left: 212, right: 266, back: 118, front: 138, low: 1.8, top: () => 19.5 },
])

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

function pyramidSurface(p, x, z) {
  const dx = Math.abs(x - p.cx)
  const dz = Math.abs(z - p.cz)
  const d = Math.max(dx, dz)
  if (d > p.halfBase) return -Infinity
  return p.height * (1 - d / p.halfBase)
}

export function gizaDesertBase(x, z) {
  // Flat ceremonial plateau around the Great Pyramid & Sphinx, sloping gently east into the Nile river bed
  if (x > 356) {
    const t = Math.max(0, Math.min(1, (x - 356) / 28))
    return -2.0 * (1 - t) + -4.6 * t
  }
  if (x > 305) {
    const t = (x - 305) / 51
    return -2.0 * t
  }
  return 0
}

const within = (solid, x, z, padding = 0) =>
  x >= solid.left - padding && x <= solid.right + padding && z >= solid.back - padding && z <= solid.front + padding

const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
function hash(i, j) { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n) }
export function gizaNoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), u = smooth(x - i, 0, 1), v = smooth(z - j, 0, 1)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

// How open the ground is: 0 on the built-up plateau, 1 out in the dunes.
export function gizaOpenGround(x, z) {
  const clear = Math.min(
    Math.max(Math.abs(x), Math.abs(z)) - 150,
    Math.max(Math.abs(x + 295), Math.abs(z - 255)) - 122,
    Math.max(Math.abs(x + 520), Math.abs(z - 470)) - 70,
    Math.max(Math.abs(x - 238) - 70, Math.abs(z - 128) - 48),
    Math.max(Math.abs(x - 250) - 130, Math.abs(z) - 70),
    Math.max(Math.abs(x + 265) - 95, Math.abs(z + 20) - 135),
  )
  return smooth(clear, 0, 170)
}

export function gizaTerrain(x, z) {
  const base = gizaDesertBase(x, z)
  if (x > 300) {
    if (x < 356) return base - .25 * smooth(x, 330, 350)
    return x < 760 ? base - 1.2 : base + smooth(x, 760, 800) * (5.4 + 1.2 * gizaNoise(x / 90, z / 90))
  }
  const open = gizaOpenGround(x, z) * (1 - smooth(x, 200, 300))
  const wind = x * .8 + z * .6, across = z * .8 - x * .6
  // Wind-built dunes: long gentle windward backs, short steep lee faces.
  const crest = (scale, warp) => {
    const t = wind / scale + warp * gizaNoise(across / (scale * 1.7), wind / (scale * 4)) + 40
    const f = t - Math.floor(t)
    return f < .74 ? smooth(f, 0, .74) : 1 - smooth(f, .74, 1)
  }
  const dunes = crest(210, 2.3) * (9 + 17 * gizaNoise(x / 340 + 9, z / 340)) + crest(74, 1.8) * 4 * gizaNoise(x / 130, z / 130 + 5)
  const rough = (gizaNoise(x / 23, z / 23) - .5) * 1.1 + (gizaNoise(x / 7, z / 7) - .5) * .35
  return base + open * dunes + Math.min(1, open * 6) * rough
}

export function gizaFloor(x, z) {
  let y = Math.max(-4.2, gizaTerrain(x, z))
  for (const solid of GIZA_STRUCTURES) {
    if (within(solid, x, z)) y = Math.max(y, solid.top(x, z))
  }
  for (const p of PYRAMIDS) {
    const py = pyramidSurface(p, x, z)
    if (py > y) y = py
  }
  return y
}

export function traceGiza(from, to) {
  const a = gizaLocal(from)
  const b = gizaLocal(to)
  const dx = b.x - a.x
  const dz = b.z - a.z
  let hit

  // Check vertical masonry terraces & Sphinx core
  for (const solid of GIZA_STRUCTURES) {
    const faces = [
      { distance: solid.left - a.x, advance: dx, east: -1, north: 0 },
      { distance: a.x - solid.right, advance: -dx, east: 1, north: 0 },
      { distance: solid.back - a.z, advance: dz, east: 0, north: 1 },
      { distance: a.z - solid.front, advance: -dz, east: 0, north: -1 },
    ]
    for (const { distance, advance, east, north } of faces) {
      if (advance <= 0 || distance < -0.0001 || distance > advance) continue
      const fraction = Math.max(0, distance / advance)
      if (hit && hit.fraction <= fraction) continue
      const x = a.x + dx * fraction
      const z = a.z + dz * fraction
      const y = a.y + (b.y - a.y) * fraction
      if (!within(solid, x, z, 0.001) || y >= solid.top(x, z) - 0.14 || y + 1.5 < solid.low - 0.1) continue
      hit = { fraction, normalEast: east, normalNorth: north }
    }
  }

  // Check sloping Pyramid faces cleanly so flying straight into a pyramid face triggers solid impact!
  const dist2D = Math.hypot(dx, dz)
  const steps = Math.max(2, Math.min(18, Math.ceil(dist2D / 3.5)))
  for (let i = 1; i <= steps; i++) {
    const frac = i / steps
    if (hit && frac >= hit.fraction) break
    const x = a.x + dx * frac
    const z = a.z + dz * frac
    const y = a.y + (b.y - a.y) * frac
    for (const p of PYRAMIDS) {
      const py = pyramidSurface(p, x, z)
      if (py > y + 0.35 && y >= -0.5) {
        const ox = x - p.cx
        const oz = z - p.cz
        let normalEast = 0
        let normalNorth = 0
        if (Math.abs(ox) >= Math.abs(oz)) normalEast = ox >= 0 ? 1 : -1
        else normalNorth = oz >= 0 ? -1 : 1
        hit = { fraction: Math.max(0, (i - 1) / steps), normalEast, normalNorth }
        break
      }
    }
  }

  return hit
}

export function resolveGiza(position) {
  const { x, y, z } = gizaLocal(position)
  for (const p of PYRAMIDS) {
    const py = pyramidSurface(p, x, z)
    if (py > y + 0.32 && y >= -0.5) {
      const ox = x - p.cx
      const oz = z - p.cz
      const reqDist = p.halfBase * (1 - Math.max(0, y) / p.height) + 0.65
      if (Math.abs(ox) >= Math.abs(oz)) {
        const sign = ox >= 0 ? 1 : -1
        return { ...gizaPosition({ x: p.cx + sign * reqDist, y, z }), normalEast: sign, normalNorth: 0 }
      }
      const sign = oz >= 0 ? 1 : -1
      return { ...gizaPosition({ x, y, z: p.cz + sign * reqDist }), normalEast: 0, normalNorth: -sign }
    }
  }

  const inside = GIZA_STRUCTURES.filter(s => within(s, x, z) && y < s.top(x, z) - 0.14 && y + 1.5 >= s.low)
  if (!inside.length) return undefined
  const candidates = inside.flatMap(s => [
    { x: s.left - 0.45, z, normalEast: -1, normalNorth: 0 },
    { x: s.right + 0.45, z, normalEast: 1, normalNorth: 0 },
    { x, z: s.back - 0.45, normalEast: 0, normalNorth: 1 },
    { x, z: s.front + 0.45, normalEast: 0, normalNorth: -1 },
  ]).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  const clear = candidates.find(point => gizaFloor(point.x, point.z) <= Math.max(y, 0) + 0.14)
  if (clear) return { ...gizaPosition({ ...clear, y }), normalEast: clear.normalEast, normalNorth: clear.normalNorth }
  return { ...position, altitude: GIZA.base + gizaFloor(x, z) + 0.2 }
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

export { crossGate }
