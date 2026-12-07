import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import { BABYLON, RETURN_GATE, TERRACES, babylonApproach, babylonLocal, babylonPosition, crossGate,
  gardenFloor, traceGarden, resolveGarden } from '../src/wonders/babylon-layout.js'

test('a moving pilot must cross the sky mirage opening', () => {
  const gate = { x: 0, y: BABYLON.gateHeight, z: 0, radiusX: BABYLON.radiusX, radiusY: BABYLON.radiusY, tilt: BABYLON.tilt }
  const near = { x: 0, y: gate.y, z: 8 }
  assert.equal(crossGate(near, near, gate), undefined)
  assert.equal(crossGate({ ...near, x: 53 }, { ...near, x: 53, z: -8 }, gate), undefined)
  assert.equal(crossGate({ ...near, z: 450 }, { ...near, z: -350 }, gate)?.fromSouth, true)
  const inside = { x: 0, y: RETURN_GATE.y, z: RETURN_GATE.z - 4 }
  const outside = { ...inside, z: RETURN_GATE.z + 4 }
  assert.ok(crossGate(inside, outside, RETURN_GATE, 1))
  assert.equal(crossGate(outside, inside, RETURN_GATE, 1), undefined)
})

test('normal forward flight reaches the mirage from the Babylon drop point', () => {
  const altitude = BABYLON.base + BABYLON.gateHeight
  const approach = babylonApproach(altitude)
  const flight = new Flight()
  flight.recover({ ...approach, ground: BABYLON.base })
  flight.pitch = flight.steeringPitch = approach.pitch
  let hit
  for (let i = 0; i < 600 && !hit; i++) {
    const from = babylonLocal(flight)
    flight.step(1 / 60, { forward: 1 }, BABYLON.base)
    hit = crossGate(from, babylonLocal(flight), { x: 0, y: BABYLON.gateHeight, z: 0, radiusX: BABYLON.radiusX,
      radiusY: BABYLON.radiusY, tilt: BABYLON.tilt })
  }
  assert.ok(hit, 'holding W crosses the aperture')
  assert.ok(flight.speed > 0)
  assert.equal(flight.mode, 'flight')
})

test('the original walking controls climb the garden staircases and walls remain solid', () => {
  const flight = new Flight()
  const surface = (lat, lon) => {
    const { x, z } = babylonLocal({ lat, lon, altitude: BABYLON.base })
    return BABYLON.base + gardenFloor(x, z)
  }
  flight.drop({ ...babylonPosition({ x: 0, y: 0, z: 58 }), ground: BABYLON.base, heading: 0 })
  for (let i = 0; i < 1700 && babylonLocal(flight).y < TERRACES.at(-1).y - .003; i++) {
    flight.step(1 / 60, { forward: 1, run: true }, surface, traceGarden, resolveGarden)
  }
  assert.equal(flight.mode, 'ground')
  assert.ok(babylonLocal(flight).y >= TERRACES.at(-1).y - .003)
  const start = babylonPosition({ x: 28, y: 0, z: 40 })
  const end = babylonPosition({ x: 28, y: 0, z: 28 })
  assert.equal(traceGarden(start, end)?.normalNorth, -1)
  assert.ok(resolveGarden(end))
})
