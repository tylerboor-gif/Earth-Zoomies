import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import {
  HARBOR,
  RHODES,
  RHODES_RETURN_GATE,
  crossGate,
  harborFloor,
  islandHeight,
  resolveHarbor,
  rhodesApproach,
  rhodesLocal,
  rhodesPosition,
  templeColumns,
  traceHarbor,
  TEMPLE,
} from '../src/wonders/rhodes-layout.js'
import { STREETS, cityPlan } from '../src/wonders/rhodes-plan.js'
import { houseWings } from '../src/wonders/rhodes-house.js'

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

// ---- the way through: from the sea, between his legs, up the stair, through the hall and out at the round window
const F = TEMPLE.floor
const ROUTE = [[0, 24, -170], [0, 22, -20], [0, 22, 20], [0, 22, 60], [0, 28, 120], [0, F + 6, 160], [0, F + 7, 185], [0, F + 8, 200], [0, F + 16, 222], [0, F + 17.5, 240], [0, F + 14, 252], [0, F + 13.5, 266], [0, F + 14, 285], [0, 46, 330]]
const place = ([x, y, z]) => rhodesPosition({ x, y, z })

const surfaceFor = flight => (lat, lon) => { const { x, y, z } = rhodesLocal({ lat, lon, altitude: flight.altitude }); return RHODES.base + harborFloor(x, z, y) }

test('a flyer passes between the legs, through the temple and out behind the god without touching anything', () => {
  for (const [dx, dy] of [[0, 0], [-2.5, 0], [2.5, 0], [0, -2], [0, 2], [-2, 2], [2, -2]]) for (let i = 1; i < ROUTE.length; i++) {
    const [a, b] = [ROUTE[i - 1], ROUTE[i]].map(([x, y, z]) => [x + dx, y + dy, z])
    assert.equal(traceHarbor(place(a), place(b)), undefined, `leg ${i} offset ${dx},${dy}`)
    for (let t = 0; t <= 1; t += .05) { const p = a.map((v, k) => v + (b[k] - v) * t); assert.equal(resolveHarbor(place(p)), undefined, `inside something at ${p.map(v => v.toFixed(1))}`); assert.ok(harborFloor(p[0], p[2], p[1]) < p[1], 'above the floor') }
  }
})

test('the same way can be flown', () => {
  const flight = new Flight(), surface = surfaceFor(flight)
  const go = (from, until) => {
    flight.heading = flight.steeringHeading = flight.travelHeading = Math.PI; flight.pitch = flight.steeringPitch = 0
    flight.recover({ ...place(from), ground: RHODES.base }); flight.heading = flight.steeringHeading = flight.travelHeading = Math.PI
    for (let i = 0; i < 1500 && rhodesLocal(flight).z < until; i++) flight.step(1 / 60, { forward: 1 }, surface, traceHarbor, resolveHarbor)
    assert.ok(rhodesLocal(flight).z >= until, `stuck at ${JSON.stringify(rhodesLocal(flight))}`); assert.equal(flight.mode, 'flight')
  }
  go([0, 20, -150], 70); go([0, F + 7, 150], 205); go([0, F + 15.5, 215], 320)
})

test('the temple is solid where it is drawn and its hall is open to walk in', () => {
  // walls, columns, the wall around the round window, the god and his horses
  assert.ok(traceHarbor(place([0, F + 5, 224 - 18]), place([20, F + 5, 224 - 18])), 'side wall')
  assert.ok(traceHarbor(place([12, F + 5, 170]), place([12, F + 5, 200])), 'front wall beside the door')
  assert.ok(traceHarbor(place([11, F + 13.6, 250]), place([11, F + 13.6, 264])), 'wall beside the round window')
  assert.ok(traceHarbor(place([0, F + 3, 250]), place([0, F + 3, 264])), 'wall below the round window')
  assert.ok(resolveHarbor(place([0, F + 8, 240])), 'the god'); assert.ok(resolveHarbor(place([1.6, F + 5, 231])), 'a horse')
  for (const [x, z] of templeColumns()) assert.ok(resolveHarbor(place([x, F + 6, z])), `column ${x},${z}`)
  assert.equal(harborFloor(0, 210, F + 1), F); assert.equal(harborFloor(0, 224 - 40, F + 1), F)
  // someone on foot goes from the terrace up the steps, in at the door and all round the car
  const flight = new Flight(), surface = surfaceFor(flight)
  flight.drop({ ...rhodesPosition({ x: 0, y: 17.5, z: 162 }), ground: RHODES.base + 17.5, heading: Math.PI })
  for (let i = 0; i < 900 && rhodesLocal(flight).z < 214; i++) flight.step(1 / 60, { forward: 1, run: true }, surface, traceHarbor, resolveHarbor)
  assert.ok(rhodesLocal(flight).z > 213, 'walked into the hall'); assert.ok(Math.abs(rhodesLocal(flight).y - F) < .3, `stands on its floor, at ${rhodesLocal(flight).y}`)
})

test('the bronze body, the city wall, houses and moored works are solid; streets are open', () => {
  assert.ok(traceHarbor(place([14.5, 20, -30]), place([14.5, 20, 30])), 'his leg'); assert.ok(resolveHarbor(place([-1, 50, -2])), 'his body')
  const plan = cityPlan(); assert.ok(plan.houses.length > 200)
  for (const h of plan.houses.slice(0, 60)) { const [w] = houseWings(h.kit), c = Math.cos(h.turn), s = Math.sin(h.turn), x = w.x * h.s, z = w.z * h.s; assert.ok(resolveHarbor(place([h.x + x * c + z * s, h.y + 1, h.z - x * s + z * c])), 'house') }
  for (const [x, z0] of STREETS) for (let z = Math.max(z0, 160); z < 176; z += 4) assert.equal(resolveHarbor(place([x, harborFloor(x, z, islandHeight(x, z) + 1) + .1, z])), undefined, `street ${x},${z}`)
  assert.equal(harborFloor(-76, 95, 4), HARBOR.quay.top)
})
