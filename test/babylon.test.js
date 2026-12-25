import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import { BABYLON, GATE, HALL, PALACE, RETURN_GATE, SHAFT, STAIRS, TEMPLES, TERRACES, WAY, WELLS, ZIGGURAT, babylonApproach, babylonLocal, babylonPosition, crossGate,
  gardenFloor, gardenWater, traceGarden, resolveGarden, zigguratTop } from '../src/wonders/babylon-layout.js'
import { gardenBeds, gardenPlan } from '../src/wonders/babylon-plan.js'

const surfaceFor = flight => (lat, lon) => {
  const { x, z } = babylonLocal({ lat, lon, altitude: BABYLON.base })
  return BABYLON.base + gardenFloor(x, z, flight.altitude - BABYLON.base)
}
const trace = (a, b) => traceGarden(babylonPosition(a), babylonPosition(b))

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

/** Steer a flight with `input` until `done`, with the game's own controls and collisions. */
function pilot() {
  const flight = new Flight(), surface = surfaceFor(flight)
  const place = (heading, at) => { flight.heading = flight.steeringHeading = flight.travelHeading = heading; flight.recover({ ...babylonPosition(at), ground: BABYLON.base }) }
  const go = (done, input, limit = 2400) => {
    for (let i = 0; i < limit && !done(babylonLocal(flight)); i++) flight.step(1 / 60, input, surface, traceGarden, resolveGarden)
    assert.ok(done(babylonLocal(flight)), `stuck at ${JSON.stringify(babylonLocal(flight))} (${flight.mode})`)
    assert.equal(flight.mode, 'flight')
  }
  return { flight, place, go }
}

test('a pilot can fly down the Processional Way, through the gates and the hall, up the shaft and out through the throne hall', () => {
  const { place, go } = pilot()
  place(0, { x: 0, y: 6, z: 280 })
  go(p => p.z < -68, { forward: 1 })
  place(0, { x: 0, y: 6, z: -71 })
  go(p => p.y > PALACE.y + 5, { ascend: true })
  place(0, { x: 0, y: PALACE.y + 5, z: -76 })
  go(p => p.z < -160, { forward: 1 })
})

test('the route has a few metres of slack all the way', () => {
  const clear = (a, b, wide, high) => { for (const x of [-wide, 0, wide]) for (const y of [-high, 0, high]) assert.equal(trace({ x: a[0] + x, y: a[1] + y, z: a[2] }, { x: b[0] + x, y: b[1] + y, z: b[2] }), undefined, `${a} to ${b}, off by ${x}, ${y}`) }
  clear([0, 6, 290], [0, 6, 7], 4, 3)
  clear([0, 6, 7], [0, 6, -78], 4.5, 3)
  clear([0, PALACE.y + 5, -76], [0, PALACE.y + 5, -200], 3.5, 3)
  for (const x of [-4, 0, 4]) for (const z of [SHAFT.z0 + 3, SHAFT.z1 - 3]) assert.equal(trace({ x, y: 4, z }, { x, y: 60, z }), undefined, 'the shaft is open to the sky')
  for (const s of [-1, 1]) assert.equal(trace({ x: s * HALL.aisle.x, y: 5, z: 0 }, { x: s * HALL.aisle.x, y: 5, z: -60 }), undefined, 'the aisles are open too')
  for (const w of WELLS) assert.equal(trace({ x: w.x, y: 5, z: (w.z0 + w.z1) / 2 }, { x: w.x, y: 24, z: (w.z0 + w.z1) / 2 }), undefined, 'a well of light')
})

test('the walking controls climb the staircases to the top terrace, and no step is too high', () => {
  const flight = new Flight(), surface = surfaceFor(flight), side = STAIRS[1]
  flight.drop({ ...babylonPosition({ x: side.x, y: 0, z: side.z1 + 4 }), ground: BABYLON.base, heading: 0 })
  const walk = (done, heading) => {
    flight.heading = flight.steeringHeading = flight.travelHeading = heading
    for (let i = 0; i < 3000 && !done(babylonLocal(flight)); i++) flight.step(1 / 60, { forward: 1, run: true }, surface, traceGarden, resolveGarden)
    assert.ok(done(babylonLocal(flight)), `stuck at ${JSON.stringify(babylonLocal(flight))} heading ${heading}`)
  }
  walk(p => p.z < 2, 0)
  walk(p => p.x < .3, -Math.PI / 2)
  walk(p => p.z < SHAFT.z1 + 4, 0)
  walk(p => p.x > 8.4, Math.PI / 2)
  walk(p => p.z < SHAFT.z0 - 1.6, 0)
  walk(p => p.x < 2, -Math.PI / 2)
  walk(p => p.z < PALACE.front - 6, 0)
  assert.equal(flight.mode, 'ground')
  assert.ok(Math.abs(babylonLocal(flight).y - TERRACES.at(-1).y) < .5)
  for (const f of STAIRS) { let last = f.y0; for (let z = f.z1 + .5; z > f.z0 - .5; z -= .1) { const y = gardenFloor(f.x, z, last + .1); assert.ok(Math.abs(y - last) < .37, `step of ${y - last}`); last = y } assert.ok(Math.abs(last - f.y1) < .05) }
})

test('floors are found below and above the vaults', () => {
  assert.ok(Math.abs(gardenFloor(5, -36, 6) - HALL.floor) < .1, 'hall')
  assert.ok(gardenFloor(0, -36, 6) < HALL.floor, 'pool')
  assert.ok(gardenFloor(5, -36) >= TERRACES[1].y, 'terrace over it')
  assert.ok(Math.abs(gardenFloor(0, -94, PALACE.y + 3) - PALACE.y) < .1, 'throne hall')
  assert.ok(gardenFloor(0, -94) > PALACE.y + PALACE.ceiling, 'its roof')
  assert.ok(gardenFloor(0, (SHAFT.z0 + SHAFT.z1) / 2) < HALL.floor + 1, 'nothing over the shaft')
  assert.ok(gardenFloor(ZIGGURAT.x, ZIGGURAT.z) >= zigguratTop)
})

test('Babylon is solid where it looks solid', () => {
  const { inner, outer } = GATE, mid = t => (t.x0 + t.x1) / 2
  for (const g of [inner, outer]) for (const s of [-1, 1]) assert.ok(trace({ x: s * mid(g.tower), y: 8, z: g.z1 + 20 }, { x: s * mid(g.tower), y: 8, z: g.z0 - 6 }), 'gate tower')
  assert.ok(trace({ x: 0, y: 18, z: 80 }, { x: 0, y: 18, z: 50 }), 'wall over the arch')
  assert.ok(trace({ x: 0, y: 5, z: 200 }, { x: 20, y: 5, z: 200 }), `wall of the way, ${WAY.half} m out`)
  for (const z of HALL.walls) assert.ok(trace({ x: 9, y: 4, z: z + 4 }, { x: 9, y: 4, z: z - 4 }), 'pier')
  for (const t of TERRACES) assert.ok(trace({ x: t.half + 9, y: t.y - 4, z: t.z }, { x: t.half - 9, y: t.y - 4, z: t.z }), 'side of a terrace')
  assert.ok(trace({ x: 0, y: 47, z: -94 }, { x: -20, y: 47, z: -94 }), 'throne')
  assert.ok(trace({ x: 15, y: 50, z: -76 }, { x: 15, y: 50, z: -90 }), 'palace')
  assert.ok(trace({ x: 200, y: 6, z: 90 }, { x: 200, y: 6, z: 50 }), 'city wall')
  let y = 0; for (const [half, up] of ZIGGURAT.stages) { assert.ok(trace({ x: ZIGGURAT.x + half + 5, y: y + up / 2, z: ZIGGURAT.z }, { x: ZIGGURAT.x + half - 5, y: y + up / 2, z: ZIGGURAT.z }), 'ziggurat'); y += up }
  for (const t of TEMPLES) assert.ok(gardenFloor(t.x + t.w - 3, t.z) >= t.h, t.name)
  assert.ok(resolveGarden(babylonPosition({ x: 40, y: 4, z: -40 })), 'pushed out of the terrace')
})

test('trees and beds stay clear of the stairs and the shaft, and water is where the river and moat are', () => {
  for (const b of gardenBeds()) {
    for (const f of STAIRS) if (b.y >= f.y0 - 1 && b.y <= f.y1 + 1) assert.ok(b.x1 <= f.x - f.half || b.x0 >= f.x + f.half || b.z1 <= f.z0 || b.z0 >= f.z1, 'bed on a stair')
    assert.ok(b.x1 <= -SHAFT.half || b.x0 >= SHAFT.half || b.z1 <= SHAFT.z0 || b.z0 >= SHAFT.z1, 'bed in the shaft')
  }
  for (const [x, , z] of Object.values(gardenPlan()).flat()) assert.ok(Math.abs(x) > 6.5 || z < -104 || z > 90, `tree in the way at ${x}, ${z}`)
  assert.equal(gardenWater(-236, 0, 1), -.75)
  assert.equal(gardenWater(200, 103, 1), -.75)
  assert.equal(gardenWater(0, 103, 1), undefined, 'the way crosses the moat on dry ground')
  assert.equal(gardenWater(0, -36, 3), undefined)
})
