import assert from 'node:assert/strict'
import test from 'node:test'
import { Flight } from '../src/flight.js'
import {
  ALTAR, ARTEMIS, ARTEMIS_ENTRY, ARTEMIS_RETURN_GATE, CAUSEWAY, LONE, TEMPLE, artemisApproach, artemisFloor, artemisLocal, artemisPosition, artemisTerrain, artemisWater,
  crossArtemisReturnGate, crossGate, gardenColumns, gardenHeight, resolveArtemis, roofHeight, templeColumns, traceArtemis, woodsPlan, seesCourt } from '../src/wonders/artemis-layout.js'

const surfaceFor = flight => (lat, lon) => {
  const { x, z } = artemisLocal({ lat, lon, altitude: ARTEMIS.base })
  return ARTEMIS.base + artemisFloor(x, z, flight.altitude - ARTEMIS.base)
}
const trace = (a, b) => traceArtemis(artemisPosition(a), artemisPosition(b))
const F = TEMPLE.floor

test('the Temple of Artemis sky gate, low gate and return mirage cross cleanly', () => {
  const sky = { x: 0, y: ARTEMIS.gateHeight, z: 0, radiusX: ARTEMIS.radiusX, radiusY: ARTEMIS.radiusY, tilt: ARTEMIS.tilt }
  const low = { x: 0, y: ARTEMIS.lowGateHeight, z: 0, radiusX: ARTEMIS.lowRadiusX, radiusY: ARTEMIS.lowRadiusY, tilt: 0 }
  assert.ok(crossGate({ x: 0, y: sky.y, z: -120 }, { x: 0, y: sky.y, z: 120 }, sky))
  assert.ok(crossGate({ x: 4, y: low.y, z: 14 }, { x: 4, y: low.y, z: -14 }, low))
  const { x, y, z } = ARTEMIS_RETURN_GATE, away = { x: x * .02, z: z * .02 }
  assert.ok(crossArtemisReturnGate({ x: x - away.x, y, z: z - away.z }, { x: x + away.x, y, z: z + away.z }), 'flying away from the temple leaves')
  assert.equal(crossArtemisReturnGate({ x: x + away.x, y, z: z + away.z }, { x: x - away.x, y, z: z - away.z }), undefined)
  assert.ok(Math.hypot(ARTEMIS_ENTRY.x, ARTEMIS_ENTRY.z) < Math.hypot(x, z) - 60, 'the way in never lands beyond the way out')
})

test('forward flight from the approach reaches the Artemis gate', () => {
  const approach = artemisApproach(ARTEMIS.base + ARTEMIS.gateHeight), flight = new Flight()
  flight.heading = Math.PI
  flight.recover({ ...approach, ground: ARTEMIS.base })
  flight.pitch = flight.steeringPitch = approach.pitch
  const gate = { x: 0, y: ARTEMIS.gateHeight, z: 0, radiusX: ARTEMIS.radiusX, radiusY: ARTEMIS.radiusY, tilt: ARTEMIS.tilt }
  let hit
  for (let i = 0; i < 600 && !hit; i++) {
    const from = artemisLocal(flight)
    flight.step(1 / 60, { forward: 1 }, ARTEMIS.base)
    hit = crossGate(from, artemisLocal(flight), gate)
  }
  assert.ok(hit)
})

test('a pilot can fly between the columns into the garden, up, and out of the great window', () => {
  const flight = new Flight(), surface = surfaceFor(flight)
  const go = (done, input, limit = 1500) => {
    for (let i = 0; i < limit && !done(artemisLocal(flight)); i++) flight.step(1 / 60, input, surface, traceArtemis, resolveArtemis)
    assert.ok(done(artemisLocal(flight)), `stuck at ${JSON.stringify(artemisLocal(flight))} (${flight.mode})`)
  }
  const place = (heading, at) => { flight.heading = flight.steeringHeading = flight.travelHeading = heading; flight.recover({ ...artemisPosition(at), ground: ARTEMIS.base }) }
  place(Math.PI / 2, { x: -150, y: F + 8, z: 0 })           // up the front, between the columns and in at the door
  go(p => p.x > -20, { forward: 1 })
  place(Math.PI / 2, { x: 0, y: F + 8, z: 0 })
  go(p => p.y > TEMPLE.beam.top + 5, { ascend: true })
  place(-Math.PI / 2, { x: -20, y: (TEMPLE.window.y0 + TEMPLE.window.y1) / 2 - .8, z: 0 })   // west through the attic
  go(p => p.x < -115, { forward: 1 })
  assert.equal(flight.mode, 'flight')
  for (const z of [37.5, -37.5]) { place(Math.PI / 2, { x: -130, y: F + 14, z }); go(p => p.x > 120, { forward: 1 }) }   // the long walks between two rows of columns
})

test('the temple is solid where it looks solid', () => {
  const { column, cella, garden, window: win, steps, shrine } = TEMPLE
  assert.equal(templeColumns().length + gardenColumns().length, 126)
  assert.ok(templeColumns().filter(c => c[2]).length >= 30)
  for (const [x, z] of templeColumns()) assert.ok(trace({ x: x - 4, y: F + 12, z: z - 4 }, { x: x + 4, y: F + 12, z: z + 4 }), 'column')
  assert.ok(trace({ x: 0, y: F + 10, z: 26 }, { x: 0, y: F + 10, z: 0 }), 'wall of the court')
  assert.equal(trace({ x: -110, y: F + 8, z: 0 }, { x: 20, y: F + 8, z: 0 }), undefined, 'the way in is clear')
  assert.equal(trace({ x: -110, y: win.y0 + 3, z: 0 }, { x: -40, y: win.y0 + 3, z: 0 }), undefined, 'the window is open')
  assert.ok(trace({ x: -110, y: win.y0 + 3, z: 25 }, { x: -90, y: win.y0 + 3, z: 25 }), 'the gable beside it is not')
  assert.ok(trace({ x: 20, y: F + 5, z: 0 }, { x: 60, y: F + 5, z: 0 }), 'the goddess')
  assert.ok(Math.abs(artemisFloor(-80, 0, F + 2) - F) < .1, 'the floor')
  assert.ok(Math.abs(artemisFloor(0, 9, F) - gardenHeight(0, 9)) < .1, 'the garden')
  assert.ok(Math.abs(artemisFloor(0, 30) - roofHeight(30)) < .8, 'the roof')
  assert.ok(artemisFloor(0, 0) < garden.y + 1, 'no roof over the garden')
  assert.ok(artemisFloor(shrine.x, 0) > shrine.top && artemisFloor(LONE.x, LONE.z) >= LONE.top)
  // the steps up from the water, and down into the garden, are a walk
  const walk = (from, to, z) => { const s = Math.sign(to - from); let last = artemisFloor(from, z, 12); for (let x = from; s * (to - x) > 0; x += s * .1) { const y = artemisFloor(x, z, last + .3); assert.ok(Math.abs(y - last) < .37, `step of ${y - last} at ${x}`); last = y } return last }
  assert.ok(Math.abs(walk(-steps.halfX - 20, -80, 0) - F) < .1)
  assert.ok(walk(garden.x0 - 2, garden.x0 + 14, 5) < 2.4)
  assert.ok(cella.x1 < column.x)
})

test('the marsh around it', () => {
  assert.ok(artemisWater(-150, 80) && artemisWater(0, 100) && !artemisWater(0, 0) && !artemisWater(ALTAR.x, 0))
  assert.ok(Math.abs(artemisFloor(-140, 0, 4) - CAUSEWAY.y) < .1)
  assert.ok(artemisFloor(ALTAR.x + 14, 0) > ALTAR.y + ALTAR.h)
  const { almonds, willows, pines, court } = woodsPlan()
  assert.ok(almonds.length > 300 && willows.length > 60 && pines.length > 500 && court.length === 6)
  for (const [x, y, z] of almonds) assert.ok(Math.abs(y - artemisTerrain(x, z)) < .5 && y > -.5 && !(Math.abs(x) < 120 && Math.abs(z) < 68), 'no tree in the temple or the water')
})

test('the garden court is drawn wherever it can be seen, and not from beside the temple', () => {
  const { door, garden, cella } = TEMPLE
  assert.ok(seesCourt({ x: 0, y: 12, z: 0 }), 'inside')
  assert.ok(seesCourt({ x: -300, y: 20, z: 0 }), 'through the open door')
  assert.ok(seesCourt({ x: 30, y: cella.top + 20, z: 90 }), 'over the walls')
  assert.ok(!seesCourt({ x: 30, y: 6, z: 90 }), 'behind a side wall')
  assert.ok(!seesCourt({ x: 150, y: 20, z: 0 }), 'behind the back wall')
  // every line from the front that passes the door into the garden starts where the court is drawn
  for (let x = -400; x < cella.x0 - 1; x += 9) for (let z = -200; z <= 200; z += 7) {
    let shows = false
    for (const edge of [-door.half, 0, door.half]) {
      const slope = (edge - z) / (cella.x0 - x), deep = edge + slope * cella.thick
      if (Math.abs(deep) < door.half && garden.x0 > cella.x0) shows = true
    }
    if (shows) assert.ok(seesCourt({ x, y: 15, z }), `${x} ${z}`)
  }
})
