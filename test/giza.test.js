import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GIZA,
  GIZA_RETURN_GATE,
  crossGate,
  crossGizaReturnGate,
  gizaFloor,
  gizaLocal,
  gizaPosition,
  resolveGiza,
  traceGiza,
} from '../src/wonders/giza-layout.js';

test('Great Pyramid of Giza floor heights match pyramid apex, causeway slope, Sphinx core, and Nile harbor', () => {
  assert.ok(Math.abs(gizaFloor(0, 0) - 146.6) < 0.05);
  assert.ok(gizaFloor(57.5, 0) > 70 && gizaFloor(57.5, 0) < 76);
  assert.ok(gizaFloor(140, 0) > 2.4 && gizaFloor(140, 0) < 2.8);
  assert.ok(gizaFloor(260, 0) > -0.2 && gizaFloor(260, 0) < 1.2);
  assert.ok(gizaFloor(240, 128) > 19.0);
  assert.ok(gizaFloor(345, 0) < -1.5);
  assert.ok(gizaFloor(420, 0) < -4.0);
});

test('Giza collision traces and ejects from sloping pyramid faces and Sphinx sanctuary', () => {
  const outside = gizaPosition({ x: 130, y: 20, z: 0 });
  const insidePyramid = gizaPosition({ x: 40, y: 20, z: 0 });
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
