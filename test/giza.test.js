import assert from 'node:assert/strict';
import test from 'node:test';
import { Flight } from '../src/flight.js';
import {
  GIZA,
  GIZA_RETURN_GATE,
  crossGate,
  crossGizaLowGate,
  crossGizaReturnGate,
  gizaFloor,
  gizaLocal,
  gizaPosition,
  resolveGiza,
  traceGiza,
  BOAT_PIT,
  COLOSSI,
  RAMP,
  TEMPLE_COLUMNS,
  gizaTerrain,
  rampTop,
} from '../src/wonders/giza-layout.js';
import { CHAMBER_COLUMNS, INSIDE, SHAFT_END, faceAbove, galleryFloor, shaftFloor } from '../src/wonders/giza-inside.js';
import { grovePlan, tombPlan, townPlan } from '../src/wonders/giza-plan.js';

const trace = (a, b) => traceGiza(gizaPosition(a), gizaPosition(b));

test('Great Pyramid of Giza floor heights match pyramid apex, causeway slope, Sphinx core, and Nile harbor', () => {
  assert.ok(Math.abs(gizaFloor(0, 0) - 146.6) < 0.05);
  assert.ok(gizaFloor(57.5, 0) > 70 && gizaFloor(57.5, 0) < 76);
  assert.ok(gizaFloor(140, 0) > 2.4 && gizaFloor(140, 0) < 2.8);
  assert.ok(gizaFloor(260, 0) > -0.2 && gizaFloor(260, 0) < 1.2);
  assert.ok(gizaFloor(246, 128) > 19.0);
  assert.ok(gizaFloor(345, 0) < -1.5);
  assert.ok(gizaFloor(420, 0) < -4.0);
});

test('Giza collision traces and ejects from sloping pyramid faces and Sphinx sanctuary', () => {
  const outside = gizaPosition({ x: 130, y: 20, z: 50 });
  const insidePyramid = gizaPosition({ x: 60, y: 20, z: 50 });
  const hit = traceGiza(outside, insidePyramid);
  assert.ok(hit, 'flying straight into the Great Pyramid east face should register a hit');
  assert.equal(hit.normalEast, 1);
  assert.equal(hit.normalNorth, 0);

  const ejected = resolveGiza(insidePyramid);
  assert.ok(ejected, 'being inside the pyramid should eject outward');
  const ejectedLocal = gizaLocal(ejected);
  assert.ok(ejectedLocal.x > 99, 'ejected point should sit cleanly outside the east slope at y=20');

  const insideSphinx = gizaPosition({ x: 240, y: 10, z: 128 });
  const sphinxEject = resolveGiza(insideSphinx);
  assert.ok(sphinxEject, 'inside Sphinx solid core should resolve cleanly');
});

test('Giza open-world portal entry and Nile-side return portal crossings work in both directions', () => {
  const skyGate = {
    x: 0,
    y: GIZA.gateHeight,
    z: 0,
    radiusX: GIZA.radiusX,
    radiusY: GIZA.radiusY,
    tilt: GIZA.tilt,
  };
  const enterHit = crossGate(
    { x: 5, y: GIZA.gateHeight, z: 25 },
    { x: 5, y: GIZA.gateHeight, z: -25 },
    skyGate,
  );
  assert.ok(enterHit, 'crossing the real-world Giza sky portal should enter the wonder');

  const returnHit = crossGizaReturnGate(
    { x: GIZA_RETURN_GATE.x - 18, y: GIZA_RETURN_GATE.y, z: 4 },
    { x: GIZA_RETURN_GATE.x + 18, y: GIZA_RETURN_GATE.y, z: 4 },
  );
  assert.ok(returnHit, 'flying East through the Nile return portal should exit cleanly');

  const wrongDir = crossGizaReturnGate(
    { x: GIZA_RETURN_GATE.x + 18, y: GIZA_RETURN_GATE.y, z: 4 },
    { x: GIZA_RETURN_GATE.x - 18, y: GIZA_RETURN_GATE.y, z: 4 },
  );
  assert.equal(wrongDir, undefined, 'flying West past the return portal should not exit');
});

test('a pilot can fly in at the temple court, up the Grand Gallery, through the King\'s Chamber and out of the south face', () => {
  const flight = new Flight();
  const surface = (lat, lon, from = flight.altitude) => {
    const { x, z } = gizaLocal({ lat, lon, altitude: GIZA.base });
    return GIZA.base + gizaFloor(x, z, from - GIZA.base);
  };
  const at = () => gizaLocal(flight);
  const { gallery, chamber, shaft } = INSIDE;
  // the pilot looks at a spot a little further along the way, as a player would
  const way = [[210, 8, 0], [88, 8, 0], [gallery.to, galleryFloor(gallery.to) + 7, 0], [shaft.x, chamber.floor + 5.5, 0], [shaft.x, chamber.floor + 6, 12], [shaft.x, shaftFloor(80) + 7, 80], [shaft.x, 100, 130]];
  const long = way.slice(1).map((p, i) => Math.hypot(p[0] - way[i][0], p[2] - way[i][2]));
  const spot = d => { for (let i = 0; i < long.length; i++) { if (d < long[i]) return way[i].map((v, k) => v + (way[i + 1][k] - v) * d / long[i]); d -= long[i]; } return way.at(-1); };
  flight.heading = flight.steeringHeading = flight.travelHeading = -Math.PI / 2;
  flight.recover({ ...gizaPosition({ x: 210, y: 8, z: 0 }), ground: GIZA.base });
  let along = 0;
  for (let i = 0; i < 6000 && at().z < 90; i++) {
    const p = at();
    while (along < 400 && Math.hypot(spot(along)[0] - p.x, spot(along)[2] - p.z) < 9) along += .5;
    const [x, y, z] = spot(along);
    flight.heading = Math.atan2(x - p.x, p.z - z);
    flight.pitch = Math.atan2(y - p.y, Math.hypot(x - p.x, z - p.z));
    const turning = Math.abs(Math.sin((flight.heading - flight.steeringHeading) / 2)) > .12;
    flight.step(1 / 60, turning ? { brake: true } : { forward: .2 }, surface, traceGiza, resolveGiza);
    assert.equal(flight.mode, 'flight', `touched something at ${JSON.stringify(at())}`);
  }
  assert.ok(at().y > faceAbove(at().x, at().z) + 4, `out in the open air above the south face, not at ${JSON.stringify(at())}`);
});

test('the way through the pyramid keeps several metres clear on every side', () => {
  const { chamber, shaft } = INSIDE;
  const route = [[200, 8, 0], [96, 8, 0], [84, 7.5, 0], [70, galleryFloor(70) + 6, 0], [30, galleryFloor(30) + 6, 0], [24, 35.5, 0], [shaft.x, 35.5, 0], [shaft.x, 35, 11], [shaft.x, shaftFloor(20) + 5.5, 20], [shaft.x, shaftFloor(75) + 5.5, 75], [shaft.x, 95, 110]];
  for (const side of [-2.4, 0, 2.4]) for (const lift of [-2.5, 0, 3]) for (let i = 1; i < route.length; i++) {
    const move = ([x, y, z]) => i < 7 ? { x, y: y + lift, z: z + side } : { x: x + side, y: y + lift, z };
    assert.equal(trace(move(route[i - 1]), move(route[i])), undefined, `leg ${i}, ${side} aside, ${lift} up`);
  }
  assert.ok(Math.abs(gizaFloor(10, 0, chamber.floor + 3) - chamber.floor) < .1, 'the chamber has a floor');
  assert.ok(Math.abs(gizaFloor(50, 0, galleryFloor(50) + 3) - galleryFloor(50)) < .7, 'so has the gallery');
  assert.ok(gizaFloor(10, 0) > 130, 'from outside the pyramid is whole');
});

test('the rooms are solid where they look solid', () => {
  const { chamber, court } = INSIDE;
  assert.ok(trace({ x: 125, y: 20, z: 0 }, { x: 85, y: 20, z: 0 }), 'the leaning blocks over the door');
  assert.ok(trace({ x: 105, y: 8, z: 0 }, { x: 105, y: 8, z: 20 }), 'the wall of the court');
  assert.ok(trace({ x: 50, y: galleryFloor(50) + 4, z: 0 }, { x: 50, y: galleryFloor(50) + 4, z: 9 }), 'the wall of the gallery');
  assert.ok(trace({ x: 50, y: galleryFloor(50) + 6, z: 0 }, { x: 50, y: galleryFloor(50) + 26, z: 0 }), 'its roof');
  assert.ok(trace({ x: 0, y: 36, z: 0 }, { x: -20, y: 36, z: 11 }), 'the west wall of the chamber');
  assert.ok(trace({ x: 5, y: 36, z: 0 }, { x: 5, y: 60, z: 0 }), 'the ceiling of stars');
  for (const [x, z] of CHAMBER_COLUMNS) assert.ok(trace({ x: x - 3, y: 38, z }, { x: x + 3, y: 38, z }), `column at ${x}, ${z}`);
  assert.ok(court.half > 10 && chamber.top - chamber.floor > 20);
});

test('tombs, houses, trees and monuments stand on the ground and stop a pilot', () => {
  assert.ok(tombPlan().length > 100 && townPlan().length > 60 && grovePlan().palms.length > 250);
  for (const t of tombPlan().filter((_, i) => i % 9 === 0)) assert.ok(gizaFloor(t.x, t.z) > t.y + 1.2, 'tomb');
  for (const h of townPlan().filter((_, i) => i % 7 === 0)) assert.ok(gizaFloor(h.x, h.z) > h.y + 2, 'house');
  for (const { palms, figs } of [grovePlan()]) for (const [x, y, z] of palms.concat(figs)) assert.ok(Math.abs(y - gizaTerrain(x, z)) < .4, 'tree on the ground');
  for (const [x, z] of TEMPLE_COLUMNS.concat(COLOSSI)) assert.ok(trace({ x: x + 6, y: 8, z }, { x: x - 1, y: 8, z }), 'column or statue');
  assert.ok(gizaFloor(60, 141, -2) < -6, 'the ship\'s pit is open');
  assert.ok(trace({ x: 60, y: -3, z: 145 }, { x: 60, y: -3, z: BOAT_PIT.z1 + 1 }), 'and has walls');
  assert.ok(Math.abs(gizaFloor(RAMP.x, 150) - rampTop(150)) < .1, 'the old ramp can be walked');
});

test('the lower gate at Giza stands beside the real pyramid and opens to the west and the east', () => {
  const y = GIZA.lowGateHeight, at = x => ({ x: GIZA.lowEast + x, y, z: 4 });
  assert.ok(GIZA.lowEast - 115 > 20);
  assert.ok(crossGizaLowGate(at(20), at(-20), y));
  assert.ok(crossGizaLowGate(at(-20), at(20), y));
  assert.equal(crossGizaLowGate({ x: 20, y, z: 0 }, { x: -20, y, z: 0 }, y), undefined);
  assert.equal(crossGizaLowGate({ ...at(20), z: 40 }, { ...at(-20), z: 40 }, y), undefined);
});

test('nobody slips out of the King\'s Chamber above the mouth of the shaft', () => {
  const { chamber, shaft } = INSIDE;
  const hit = traceGiza(gizaPosition({ x: shaft.x, y: chamber.top - 1.5, z: chamber.half - 1 }), gizaPosition({ x: shaft.x, y: chamber.top - 1.5, z: chamber.half + 1 }));
  assert.ok(hit);
});
