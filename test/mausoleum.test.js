import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import {
  COURT, HALLS, MAUSOLEUM, MAUSOLEUM_ENTRY, MAUSOLEUM_RETURN_GATE, PALACE, QUAY, STAIR, TOMB, betweenColumns, cityPlan, crossGate, crossMausoleumReturnGate,
  mausoleumApproach, mausoleumFloor, mausoleumLocal, mausoleumPosition, mausoleumTerrain, mausoleumWater, resolveMausoleum, tombColumns, traceMausoleum,
} from '../src/wonders/mausoleum-layout.js'

const surfaceFor = flight => (lat, lon) => {
  const { x, z } = mausoleumLocal({ lat, lon, altitude: MAUSOLEUM.base })
  return MAUSOLEUM.base + mausoleumFloor(x, z, flight.altitude - MAUSOLEUM.base)
}
const trace = (a, b) => traceMausoleum(mausoleumPosition(a), mausoleumPosition(b))

test('the Mausoleum sky gate, low gate and return mirage cross cleanly', () => {
  const sky = { x: 0, y: MAUSOLEUM.gateHeight, z: 0, radiusX: MAUSOLEUM.radiusX, radiusY: MAUSOLEUM.radiusY, tilt: MAUSOLEUM.tilt }
  const low = { x: 0, y: MAUSOLEUM.lowGateHeight, z: 0, radiusX: MAUSOLEUM.lowRadiusX, radiusY: MAUSOLEUM.lowRadiusY, tilt: 0 }
  assert.ok(crossGate({ x: 0, y: sky.y, z: -120 }, { x: 0, y: sky.y, z: 120 }, sky))
  assert.ok(crossGate({ x: 4, y: low.y, z: 14 }, { x: 4, y: low.y, z: -14 }, low))
  const { x, y, z } = MAUSOLEUM_RETURN_GATE, away = { x: x * .02, z: z * .02 }
  assert.ok(crossMausoleumReturnGate({ x: x - away.x, y, z: z - away.z }, { x: x + away.x, y, z: z + away.z }), 'flying away from the tomb leaves')
  assert.equal(crossMausoleumReturnGate({ x: x + away.x, y, z: z + away.z }, { x: x - away.x, y, z: z - away.z }), undefined)
  assert.ok(Math.hypot(MAUSOLEUM_ENTRY.x, MAUSOLEUM_ENTRY.z) < Math.hypot(x, z) - 60, 'the way in never lands beyond the way out')
})

test('forward flight from the approach reaches the Mausoleum gate', () => {
  const approach = mausoleumApproach(MAUSOLEUM.base + MAUSOLEUM.gateHeight), flight = new Flight()
  flight.heading = Math.PI
  flight.recover({ ...approach, ground: MAUSOLEUM.base })
  flight.pitch = flight.steeringPitch = approach.pitch
  const gate = { x: 0, y: MAUSOLEUM.gateHeight, z: 0, radiusX: MAUSOLEUM.radiusX, radiusY: MAUSOLEUM.radiusY, tilt: MAUSOLEUM.tilt }
  let hit
  for (let i = 0; i < 600 && !hit; i++) {
    const from = mausoleumLocal(flight)
    flight.step(1 / 60, { forward: 1 }, MAUSOLEUM.base)
    hit = crossGate(from, mausoleumLocal(flight), gate)
  }
  assert.ok(hit)
})

test('a pilot can fly in the tomb door, up the shaft and out between the columns', () => {
  const flight = new Flight(), surface = surfaceFor(flight), C = COURT.y
  const go = (done, input, limit = 1500) => {
    for (let i = 0; i < limit && !done(mausoleumLocal(flight)); i++) flight.step(1 / 60, input, surface, traceMausoleum, resolveMausoleum)
    assert.ok(done(mausoleumLocal(flight)), `stuck at ${JSON.stringify(mausoleumLocal(flight))} (${flight.mode})`)
  }
  const place = (heading, at) => { flight.heading = flight.steeringHeading = flight.travelHeading = heading; flight.recover({ ...mausoleumPosition(at), ground: MAUSOLEUM.base }) }
  place(0, { x: 0, y: C + 7, z: 150 })                      // through the gatehouse, the court and the door
  go(p => p.z < 14, { forward: 1 })
  place(0, { x: 0, y: C + 8, z: 3 })
  go(p => p.y > TOMB.floor + 7, { ascend: true })
  place(-Math.PI / 2, { x: 0, y: TOMB.floor + 7, z: 0 })    // out by the west door
  go(p => p.x < -60, { forward: 1 })
  assert.equal(flight.mode, 'flight')
})

test('the tomb is solid where it looks solid', () => {
  const { tiers, floor, car, chamber } = TOMB, C = COURT.y
  assert.ok(trace({ x: 30, y: C + 8, z: 90 }, { x: 30, y: C + 8, z: 20 }), 'lowest tier')
  assert.equal(trace({ x: 0, y: C + 7, z: 90 }, { x: 0, y: C + 7, z: 12 }), undefined, 'the door is open')
  assert.ok(trace({ x: 0, y: C + 25, z: 90 }, { x: 0, y: C + 25, z: 0 }), 'the wall above the door')
  assert.ok(trace({ x: 60, y: C + 90, z: 0 }, { x: -60, y: C + 90, z: 0 }), 'pyramid')
  for (const [x, z] of tombColumns()) assert.ok(trace({ x: x - 4, y: floor + 12, z: z - 4 }, { x: x + 4, y: floor + 12, z: z + 4 }), 'column')
  assert.equal(tombColumns().length, 36)
  assert.ok(betweenColumns().length > 12)
  assert.ok(Math.abs(mausoleumFloor(0, 0, chamber.floor + 2) - chamber.floor) < .3, 'the chamber floor')
  assert.ok(Math.abs(mausoleumFloor(12, 8, floor + 2) - floor) < .3, 'the hall floor')
  assert.ok(mausoleumFloor(0, 0) > car.y, 'the chariot on top')
  assert.ok(mausoleumFloor(43, 0) >= tiers[0].to - .1, 'the first ledge')
  // the stair up to the terrace is a walk, not a climb
  let last = mausoleumFloor(0, STAIR.z1 + 6, 60)
  for (let z = STAIR.z1 + 6; z > 60; z -= .1) { const y = mausoleumFloor(0, z, last + .3); assert.ok(y - last < .36 && y >= last - .4, `step of ${y - last} at ${z}`); last = y }
  assert.ok(Math.abs(last - C) < .5)
})

test('the harbor city', () => {
  assert.ok(mausoleumWater(40, 500) && !mausoleumWater(0, 0))
  assert.ok(Math.abs(mausoleumFloor(60, 335) - QUAY.top) < .2)
  assert.ok(mausoleumFloor(PALACE.x, PALACE.z) > PALACE.y + 10)
  for (const h of HALLS) assert.ok(mausoleumFloor(h.x, h.z) > h.y + 5)
  const { houses, trees } = cityPlan()
  assert.ok(houses.length > 700 && trees.filter(t => t.kind === 'cypress').length > 100)
  for (const { x, y, z } of houses) assert.ok(Math.abs(y - mausoleumTerrain(x, z)) < 2 && !(Math.abs(x) < COURT.halfX && Math.abs(z) < COURT.halfZ), 'no house on the terrace')
})
