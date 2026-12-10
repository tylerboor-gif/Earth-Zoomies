import { crossGate } from './babylon-layout.js'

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

// Walkable marble piers, octagonal Colossus pedestals, and grand harbor promenade quays.
// Coordinates in local ENU meters: +X = East, +Y = Up (above sea level), +Z = South.
// The harbor channel runs North-South at x = 0; the Colossus straddles x = -18 (West) and x = +18 (East) at z = 0!
export const HARBOR_STRUCTURES = Object.freeze([
  // West & East colossal marble pier breakwaters flanking the harbor mouth
  { left: -92, right: -11, back: -14, front: 18, low: -2, top: () => 4.2 },
  { left: 11, right: 92, back: -14, front: 18, low: -2, top: () => 4.2 },
  // Monumental stepped marble plinth pedestals supporting Helios's feet
  { left: -27, right: -10.5, back: -8.5, front: 8.5, low: 4.2, top: () => 11.2 },
  { left: 10.5, right: 27, back: -8.5, front: 8.5, low: 4.2, top: () => 11.2 },
  // Ramp stairs climbing up to each Colossus pedestal deck from the south harbor quay
  {
    left: -21, right: -15, back: 8.5, front: 22, low: 4.2,
    top: z => 11.2 - 7.0 * Math.max(0, Math.min(1, (z - 8.5) / 13.5)),
  },
  {
    left: 15, right: 21, back: 8.5, front: 22, low: 4.2,
    top: z => 11.2 - 7.0 * Math.max(0, Math.min(1, (z - 8.5) / 13.5)),
  },
  // South crescent harbor waterfront quay & marble promenade (inside the protected bay, z = 62..138)
  { left: -135, right: 135, back: 78, front: 155, low: -2, top: () => 3.4 },
  // West & East crescent seawall arms connecting the piers to the southern harbor quay
  { left: -128, right: -82, back: -12, front: 95, low: -2, top: () => 4.0 },
  { left: 82, right: 128, back: -12, front: 95, low: -2, top: () => 4.0 },
  // Upper Acropolis sanctuary terrace overlooking the harbor from the south
  { left: -56, right: 56, back: 135, front: 205, low: 3.4, top: () => 17.5 },
  // Grand ceremonial marble steps climbing from the harbor promenade up to the Acropolis terrace
  {
    left: -13, right: 13, back: 106, front: 135, low: 3.4,
    top: z => 3.4 + 14.1 * Math.max(0, Math.min(1, (z - 106) / 29)),
  },
])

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

const within = (solid, x, z, padding = 0) =>
  x >= solid.left - padding && x <= solid.right + padding && z >= solid.back - padding && z <= solid.front + padding

export function harborFloor(x, z) {
  let y = 0
  for (const solid of HARBOR_STRUCTURES) {
    if (within(solid, x, z)) y = Math.max(y, solid.top(z))
  }
  return y
}

export function traceHarbor(from, to) {
  const a = rhodesLocal(from)
  const b = rhodesLocal(to)
  const dx = b.x - a.x
  const dz = b.z - a.z
  let hit
  for (const solid of HARBOR_STRUCTURES) {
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
      if (!within(solid, x, z, 0.001) || y >= solid.top(z) - 0.13 || y + 1.5 < solid.low - 0.1) continue
      hit = { fraction, normalEast: east, normalNorth: north }
    }
  }
  return hit
}

export function resolveHarbor(position) {
  const { x, y, z } = rhodesLocal(position)
  const inside = HARBOR_STRUCTURES.filter(s => within(s, x, z) && y < s.top(z) - 0.14 && y + 1.5 >= s.low)
  if (!inside.length) return undefined
  const candidates = inside.flatMap(s => [
    { x: s.left - 0.45, z, normalEast: -1, normalNorth: 0 },
    { x: s.right + 0.45, z, normalEast: 1, normalNorth: 0 },
    { x, z: s.back - 0.45, normalEast: 0, normalNorth: 1 },
    { x, z: s.front + 0.45, normalEast: 0, normalNorth: -1 },
  ]).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  const clear = candidates.find(point => harborFloor(point.x, point.z) <= Math.max(y, 0) + 0.13)
  if (clear) return { ...rhodesPosition({ ...clear, y }), normalEast: clear.normalEast, normalNorth: clear.normalNorth }
  return { ...position, altitude: RHODES.base + harborFloor(x, z) + 0.2 }
}

export { crossGate }
