import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import {
  RHODES,
  RHODES_RETURN_GATE,
  crossGate,
  harborFloor,
  resolveHarbor,
  rhodesApproach,
  rhodesLocal,
  rhodesPosition,
  traceHarbor,
} from '../src/wonders/rhodes-layout.js'

test('Rhodes sky gate, lower harbor archway, and return mirage gate cross cleanly', () => {
  const skyGate = {
    x: 0, y: RHODES.gateHeight, z: 0,
    radiusX: RHODES.radiusX, radiusY: RHODES.radiusY, tilt: RHODES.tilt,
  }
  const lowGate = {
    x: 0, y: RHODES.lowGateHeight, z: 0,
    radiusX: RHODES.lowRadiusX, radiusY: RHODES.lowRadiusY, tilt: 0,
  }

  // Stationary or wide misses do not trigger
  assert.equal(crossGate({ x: 0, y: skyGate.y, z: -8 }, { x: 0, y: skyGate.y, z: -8 }, skyGate), undefined)
  assert.equal(crossGate({ x: 60, y: skyGate.y, z: -8 }, { x: 60, y: skyGate.y, z: 8 }, skyGate), undefined)

  // Both high sky gate and low harbor archway trigger from either direction
  assert.equal(crossGate({ x: 0, y: skyGate.y, z: -120 }, { x: 0, y: skyGate.y, z: 120 }, skyGate)?.fromSouth, false)
  assert.equal(crossGate({ x: 4, y: lowGate.y, z: 14 }, { x: 4, y: lowGate.y, z: -14 }, lowGate)?.fromSouth, true)
  assert.equal(crossGate({ x: -6, y: lowGate.y, z: -14 }, { x: -6, y: lowGate.y, z: 14 }, lowGate)?.fromSouth, false)

  // Return gate only opens flying north out of Mandraki Harbor (direction = -1)
  const inside = { x: 0, y: RHODES_RETURN_GATE.y, z: RHODES_RETURN_GATE.z + 6 }
  const outside = { x: 0, y: RHODES_RETURN_GATE.y, z: RHODES_RETURN_GATE.z - 6 }
  assert.ok(crossGate(inside, outside, RHODES_RETURN_GATE, -1))
  assert.equal(crossGate(outside, inside, RHODES_RETURN_GATE, -1), undefined)
})

test('forward flight from the Rhodes approach reaches the sky mirage gate', () => {
  const altitude = RHODES.base + RHODES.gateHeight
  const approach = rhodesApproach(altitude)
  const flight = new Flight()
  flight.heading = Math.PI
  flight.recover({ ...approach, ground: RHODES.base })
  flight.pitch = flight.steeringPitch = approach.pitch
  const skyGate = {
    x: 0, y: RHODES.gateHeight, z: 0,
    radiusX: RHODES.radiusX, radiusY: RHODES.radiusY, tilt: RHODES.tilt,
  }
  let hit
  for (let i = 0; i < 600 && !hit; i++) {
    const from = rhodesLocal(flight)
    flight.step(1 / 60, { forward: 1 }, RHODES.base)
    hit = crossGate(from, rhodesLocal(flight), skyGate)
  }
  assert.ok(hit, 'flying south crosses the Rhodes sky mirage')
  assert.equal(flight.mode, 'flight')
})

test('Mandraki Harbor piers, Colossus pedestals, Acropolis steps, and walls behave physically', () => {
  // Open harbor channel between the Colossus legs is clear water at y = 0
  assert.equal(harborFloor(0, 0), 0)
  // Twin marble piers and Colossus pedestals rise cleanly
  assert.equal(harborFloor(-45, 0), 4.2)
  assert.equal(harborFloor(18, 0), 11.2)
  assert.equal(harborFloor(0, 165), 17.5)

  // Walking south up the ceremonial Acropolis stairs climbs onto the upper terrace
  const flight = new Flight()
  const surface = (lat, lon) => {
    const { x, z } = rhodesLocal({ lat, lon, altitude: RHODES.base })
    return RHODES.base + harborFloor(x, z)
  }
  flight.drop({ ...rhodesPosition({ x: 0, y: 3.4, z: 100 }), ground: RHODES.base + 3.4, heading: Math.PI })
  for (let i = 0; i < 900 && rhodesLocal(flight).y < 17.45; i++) {
    flight.step(1 / 60, { forward: 1, run: true }, surface, traceHarbor, resolveHarbor)
  }
  assert.equal(flight.mode, 'ground')
  assert.ok(rhodesLocal(flight).y >= 17.4, 'climbed onto the Acropolis sanctuary terrace')

  // Pedestal marble walls block horizontal passage from the harbor channel
  const channel = rhodesPosition({ x: 6, y: 6, z: 0 })
  const insidePedestal = rhodesPosition({ x: 14, y: 6, z: 0 })
  assert.equal(traceHarbor(channel, insidePedestal)?.normalEast, -1)
  assert.ok(resolveHarbor(insidePedestal))
})
