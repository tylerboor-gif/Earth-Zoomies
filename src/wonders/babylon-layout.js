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

export const TERRACES = Object.freeze([
  { width: 132, depth: 86, z: -10, y: 7.5, stairWidth: 18, stairRun: 22 },
  { width: 102, depth: 66, z: -17, y: 16, stairWidth: 14, stairRun: 17 },
  { width: 70, depth: 44, z: -23, y: 24.5, stairWidth: 11, stairRun: 17 },
  { width: 43, depth: 28, z: -27, y: 31, stairWidth: 8.4, stairRun: 12 },
])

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

const solids = TERRACES.flatMap((tier, index) => {
  const halfWidth = tier.width / 2
  const front = tier.z + tier.depth / 2
  const low = TERRACES[index - 1]?.y ?? 0
  return [
    { left: -halfWidth, right: halfWidth, back: tier.z - tier.depth / 2, front, low, top: () => tier.y },
    { left: -tier.stairWidth / 2, right: tier.stairWidth / 2, back: front, front: front + tier.stairRun, low,
      top: z => tier.y - (tier.y - low) * Math.max(0, Math.min(1, (z - front) / tier.stairRun)) },
  ]
})

const within = (solid, x, z, padding = 0) => x >= solid.left - padding && x <= solid.right + padding
  && z >= solid.back - padding && z <= solid.front + padding

export function gardenFloor(x, z) {
  let y = 0
  for (const solid of solids) {
    if (within(solid, x, z)) y = Math.max(y, solid.top(z))
  }
  return y
}

export function traceGarden(from, to) {
  const a = babylonLocal(from)
  const b = babylonLocal(to)
  const dx = b.x - a.x
  const dz = b.z - a.z
  let hit
  for (const solid of solids) {
    // Each plane has an outward normal. A ramp's low edge can be walked onto
    // because its contact height agrees with the preceding terrace.
    const faces = [
      { distance: solid.left - a.x, advance: dx, east: -1, north: 0 },
      { distance: a.x - solid.right, advance: -dx, east: 1, north: 0 },
      { distance: solid.back - a.z, advance: dz, east: 0, north: 1 },
      { distance: a.z - solid.front, advance: -dz, east: 0, north: -1 },
    ]
    for (const { distance, advance, east, north } of faces) {
      if (advance <= 0 || distance < -.0001 || distance > advance) continue
      const fraction = Math.max(0, distance / advance)
      if (hit && hit.fraction <= fraction) continue
      const x = a.x + dx * fraction
      const z = a.z + dz * fraction
      const y = a.y + (b.y - a.y) * fraction
      if (!within(solid, x, z, .001) || y >= solid.top(z) - .13 || y + 1.5 < solid.low - .1) continue
      hit = { fraction, normalEast: east, normalNorth: north }
    }
  }
  return hit
}

export function resolveGarden(position) {
  const { x, y, z } = babylonLocal(position)
  const inside = solids.filter(s => within(s, x, z) && y < s.top(z) - .14 && y + 1.5 >= s.low)
  if (!inside.length) return undefined
  const candidates = inside.flatMap(s => [
    { x: s.left - .45, z, normalEast: -1, normalNorth: 0 },
    { x: s.right + .45, z, normalEast: 1, normalNorth: 0 },
    { x, z: s.back - .45, normalEast: 0, normalNorth: 1 },
    { x, z: s.front + .45, normalEast: 0, normalNorth: -1 },
  ]).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  const clear = candidates.find(point => gardenFloor(point.x, point.z) <= Math.max(y, 0) + .13)
  if (clear) return { ...babylonPosition({ ...clear, y }), normalEast: clear.normalEast, normalNorth: clear.normalNorth }
  return { ...position, altitude: BABYLON.base + gardenFloor(x, z) + .2 }
}
