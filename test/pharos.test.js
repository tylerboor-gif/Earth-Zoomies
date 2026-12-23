import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import {
  PHAROS, PHAROS_ENTRY, PHAROS_RETURN_GATE, TOWER, cityHouses, cityPlan, crossGate, crossPharosReturnGate, pharosApproach,
  pharosFloor, pharosLocal, pharosPosition, rampHeight, resolvePharos, tracePharos,
} from '../src/wonders/pharos-layout.js'

const surfaceFor = flight => (lat, lon) => {
  const { x, z } = pharosLocal({ lat, lon, altitude: PHAROS.base })
  return PHAROS.base + pharosFloor(x, z, flight.altitude - PHAROS.base)
}

test('the lighthouse sky gate, harbor archway and return mirage cross cleanly', () => {
  const sky = { x: 0, y: PHAROS.gateHeight, z: 0, radiusX: PHAROS.radiusX, radiusY: PHAROS.radiusY, tilt: PHAROS.tilt }
  const low = { x: 0, y: PHAROS.lowGateHeight, z: 0, radiusX: PHAROS.lowRadiusX, radiusY: PHAROS.lowRadiusY, tilt: 0 }
  assert.ok(crossGate({ x: 0, y: sky.y, z: -120 }, { x: 0, y: sky.y, z: 120 }, sky))
  assert.ok(crossGate({ x: 4, y: low.y, z: 14 }, { x: 4, y: low.y, z: -14 }, low))
  assert.equal(crossGate({ x: 70, y: sky.y, z: -9 }, { x: 70, y: sky.y, z: 9 }, sky), undefined)

  const { x, y, z, yaw } = PHAROS_RETURN_GATE, out = { x: Math.sin(yaw), z: Math.cos(yaw) }
  const at = d => ({ x: x + out.x * d, y, z: z + out.z * d })
  assert.ok(crossPharosReturnGate(at(-6), at(6)), 'flying away from the tower leaves')
  assert.equal(crossPharosReturnGate(at(6), at(-6)), undefined)
  // The way in never lands beyond the way out.
  assert.ok((PHAROS_ENTRY.x - x) * out.x + (PHAROS_ENTRY.z - z) * out.z < -60)
})

test('forward flight from the approach reaches the lighthouse mirage', () => {
  const approach = pharosApproach(PHAROS.base + PHAROS.gateHeight), flight = new Flight()
  flight.heading = Math.PI
  flight.recover({ ...approach, ground: PHAROS.base })
  flight.pitch = flight.steeringPitch = approach.pitch
  const gate = { x: 0, y: PHAROS.gateHeight, z: 0, radiusX: PHAROS.radiusX, radiusY: PHAROS.radiusY, tilt: PHAROS.tilt }
  let hit
  for (let i = 0; i < 600 && !hit; i++) {
    const from = pharosLocal(flight)
    flight.step(1 / 60, { forward: 1 }, PHAROS.base)
    hit = crossGate(from, pharosLocal(flight), gate)
  }
  assert.ok(hit)
})

test('a pilot can fly in the door, up the shaft and out between the lantern columns', () => {
  const flight = new Flight(), surface = surfaceFor(flight)
  flight.heading = -Math.PI / 2
  flight.recover({ ...pharosPosition({ x: 44, y: 19, z: 0 }), ground: PHAROS.base + 9 })
  const go = (done, input, limit = 1200) => {
    for (let i = 0; i < limit && !done(pharosLocal(flight)); i++) flight.step(1 / 60, input, surface, tracePharos, resolvePharos)
    assert.ok(done(pharosLocal(flight)), `stuck at ${JSON.stringify(pharosLocal(flight))} (${flight.mode})`)
  }
  go(p => p.x < 1.5, { forward: 1 })
  // settle over the middle of the hall, then rise straight up
  Object.assign(flight, pharosPosition({ x: 0, y: 24, z: 0 })); flight.forwardSpeed = flight.sideSpeed = 0
  go(p => p.y > 133, { ascend: true })
  assert.equal(flight.mode, 'flight')
  const a = 0
  const from = pharosPosition({ x: 0, y: 134, z: 0 }), to = pharosPosition({ x: Math.cos(a) * 14, y: 134, z: Math.sin(a) * 14 })
  assert.equal(tracePharos(from, to), undefined, 'the gap between two columns is open')
  const post = Math.PI / TOWER.lantern.columns
  assert.ok(tracePharos(from, pharosPosition({ x: Math.cos(post) * 14, y: 134, z: Math.sin(post) * 14 })), 'a column is not')
})

test('tower walls, windows, floors and houses are solid where they look solid', () => {
  const trace = (a, b) => tracePharos(pharosPosition(a), pharosPosition(b))
  assert.equal(trace({ x: 40, y: 45, z: 0 }, { x: 0, y: 45, z: 0 })?.normalEast, 1)
  assert.equal(trace({ x: 40, y: 20, z: 0 }, { x: 0, y: 20, z: 0 }), undefined, 'through the great door')
  assert.equal(trace({ x: -40, y: 30, z: 0 }, { x: 0, y: 30, z: 0 }), undefined, 'through the west window')
  assert.ok(trace({ x: 0, y: 92, z: -30 }, { x: 0, y: 92, z: 0 }))
  assert.equal(pharosFloor(0, 0, 60), TOWER.square.from)
  assert.equal(pharosFloor(14, 14), TOWER.square.to)
  assert.ok(resolvePharos(pharosPosition({ x: 14, y: 50, z: 0 })), 'nobody can stand inside a wall')
  assert.equal(resolvePharos(pharosPosition({ x: 0, y: 50, z: 0 })), undefined)
  // under the bridge, but not through the causeway
  assert.equal(trace({ x: -330, y: 2, z: 163 }, { x: -270, y: 2, z: 163 }), undefined)
  assert.ok(trace({ x: -330, y: 2, z: 220 }, { x: -270, y: 2, z: 220 }))

  const { houses } = cityPlan()
  assert.ok(houses.length > 1000)
  for (const h of houses.filter((_, i) => i % 97 === 0)) {
    const y = h.y + 1.5
    assert.ok(trace({ x: h.x + 60, y: y + 300, z: h.z }, { x: h.x + 60, y: y + 300, z: h.z + 1 }) === undefined)
    assert.ok(resolvePharos(pharosPosition({ x: h.x, y, z: h.z })), 'inside a house')
    assert.ok(pharosFloor(h.x, h.z) > h.y + cityHouses()[h.kit].wings[0].h * .9, 'you can land on its roof')
  }
})

test('the ramp climbs from the hall towards the octagon', () => {
  let last = TOWER.square.from
  // follow the middle of the ramp one step at a time, as a walker would
  for (let i = 0; i < 4 * 400; i++) {
    const turn = Math.floor(i / 400), t = (i % 400 + .5) / 400, side = Math.floor(t * 4), u = (t * 4 % 1) * 2 - 1, k = 9
    const x = [-u, -1, u, 1][side] * k, z = [1, -u, -1, u][side] * k, h = rampHeight(x, z, turn)
    if (h > TOWER.square.to - 5) break
    const floor = pharosFloor(x, z, last)
    assert.ok(floor >= last - .02 && floor - last < .36, `step from ${last} to ${floor}`)
    last = floor
  }
  assert.ok(last > 68)
})
