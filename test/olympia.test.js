import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import {
  HERA, OLYMPIA, OLYMPIA_ENTRY, OLYMPIA_RETURN_GATE, RIVER_LEVEL, TEMPLE, TREASURIES, VICTORY, crossGate, crossOlympiaReturnGate, grovePlan,
  naveColumns, olympiaApproach, olympiaFloor, olympiaLocal, olympiaPosition, olympiaTerrain, olympiaWater, resolveOlympia, templeColumns, traceOlympia,
} from '../src/wonders/olympia-layout.js'

const surfaceFor = flight => (lat, lon) => {
  const { x, z } = olympiaLocal({ lat, lon, altitude: OLYMPIA.base })
  return OLYMPIA.base + olympiaFloor(x, z, flight.altitude - OLYMPIA.base)
}
const trace = (a, b) => traceOlympia(olympiaPosition(a), olympiaPosition(b))

test('the Olympia sky gate, low gate and return mirage cross cleanly', () => {
  const sky = { x: 0, y: OLYMPIA.gateHeight, z: 0, radiusX: OLYMPIA.radiusX, radiusY: OLYMPIA.radiusY, tilt: OLYMPIA.tilt }
  const low = { x: 0, y: OLYMPIA.lowGateHeight, z: 0, radiusX: OLYMPIA.lowRadiusX, radiusY: OLYMPIA.lowRadiusY, tilt: 0 }
  assert.ok(crossGate({ x: 0, y: sky.y, z: -120 }, { x: 0, y: sky.y, z: 120 }, sky))
  assert.ok(crossGate({ x: 4, y: low.y, z: 14 }, { x: 4, y: low.y, z: -14 }, low))
  const { x, y, z } = OLYMPIA_RETURN_GATE
  assert.ok(crossOlympiaReturnGate({ x: x - 6, y, z }, { x: x + 6, y, z }), 'flying away from the temple leaves')
  assert.equal(crossOlympiaReturnGate({ x: x + 6, y, z }, { x: x - 6, y, z }), undefined)
  assert.ok(OLYMPIA_ENTRY.x < x - 60, 'the way in never lands beyond the way out')
})

test('forward flight from the approach reaches the Olympia gate', () => {
  const approach = olympiaApproach(OLYMPIA.base + OLYMPIA.gateHeight), flight = new Flight()
  flight.heading = Math.PI
  flight.recover({ ...approach, ground: OLYMPIA.base })
  flight.pitch = flight.steeringPitch = approach.pitch
  const gate = { x: 0, y: OLYMPIA.gateHeight, z: 0, radiusX: OLYMPIA.radiusX, radiusY: OLYMPIA.radiusY, tilt: OLYMPIA.tilt }
  let hit
  for (let i = 0; i < 600 && !hit; i++) {
    const from = olympiaLocal(flight)
    flight.step(1 / 60, { forward: 1 }, OLYMPIA.base)
    hit = crossGate(from, olympiaLocal(flight), gate)
  }
  assert.ok(hit)
})

test('a pilot can fly between the columns, in the door and out through the roof', () => {
  const flight = new Flight(), surface = surfaceFor(flight)
  flight.heading = -Math.PI / 2
  flight.recover({ ...olympiaPosition({ x: 120, y: 16, z: 0 }), ground: OLYMPIA.base })
  const go = (done, input, limit = 1500) => {
    for (let i = 0; i < limit && !done(olympiaLocal(flight)); i++) flight.step(1 / 60, input, surface, traceOlympia, resolveOlympia)
    assert.ok(done(olympiaLocal(flight)), `stuck at ${JSON.stringify(olympiaLocal(flight))} (${flight.mode})`)
  }
  go(p => p.x < 20, { forward: 1 })
  // settle over the pool, then rise through the opening
  Object.assign(flight, olympiaPosition({ x: 2, y: 16, z: 0 })); flight.forwardSpeed = flight.sideSpeed = 0
  go(p => p.y > 56, { ascend: true })
  assert.equal(flight.mode, 'flight')
})

test('the temple is solid where it looks solid', () => {
  assert.ok(trace({ x: 30, y: 46, z: 60 }, { x: 30, y: 46, z: 0 }), 'roof')
  assert.ok(olympiaFloor(2, 0, 60) < 6, 'the opening over the pool')
  assert.ok(olympiaFloor(30, 0, 60) > 48, 'the roof beside it')
  assert.ok(trace({ x: 20, y: 20, z: 60 }, { x: 20, y: 20, z: 0 }), 'long wall')
  assert.ok(trace({ x: 20, y: 20, z: 0 }, { x: -40, y: 20, z: 0 }), 'the god himself')
  for (const [x, z] of templeColumns()) assert.ok(trace({ x: x - 4, y: 15, z: z - 4 }, { x: x + 4, y: 15, z: z + 4 }), 'outer column')
  for (const [x, z] of naveColumns()) assert.ok(resolveOlympia(olympiaPosition({ x, y: 12, z })), 'inner column')
  assert.equal(templeColumns().length, 34)
  // floors under a pilot inside and on top
  assert.ok(Math.abs(olympiaFloor(25, 0, 12) - TEMPLE.floor) < .2)
  assert.ok(olympiaFloor(25, 0) > 48, 'the ridge')
  // the ramp is a walk, not a climb
  let last = olympiaFloor(100, 0, 2)
  for (let x = 100; x > 70; x -= .1) { const y = olympiaFloor(x, 0, last); assert.ok(y - last < .36 && y >= last - .1, `step at ${x}`); last = y }
  assert.ok(last > 4)
})

test('the sanctuary, its rivers and its trees', () => {
  assert.ok(olympiaFloor(HERA.x, HERA.z) > 12)
  assert.ok(olympiaFloor(TREASURIES[3].x, TREASURIES[3].z) > 10)
  assert.ok(Math.abs(olympiaFloor(VICTORY.x, VICTORY.z) - VICTORY.top) < .1)
  let wet = 0
  for (let z = 300; z < 560; z += 5) if (olympiaWater(0, z)) { wet++; assert.ok(olympiaTerrain(0, z) < RIVER_LEVEL) }
  assert.ok(wet > 8)
  assert.equal(olympiaWater(0, 80), false)
  const { olives, planes, pines } = grovePlan()
  assert.ok(olives.length > 300 && planes.length > 150 && pines.length > 400)
  for (const [x, y, z] of olives.concat(planes)) assert.ok(Math.abs(y - olympiaTerrain(x, z)) < 1 && !(Math.abs(x) < 97 && Math.abs(z) < 48), 'no tree in the temple')
})
