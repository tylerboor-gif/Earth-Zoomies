import assert from 'node:assert/strict';
import test from 'node:test';
import { Flight } from '../src/flight.js';
import { sonicBoom } from '../src/flyer/boom-sound.js';
import { ChaseCamera } from '../src/flyer/chase-camera.js';

function cruising(forwardSpeed, pitch = 0) {
  const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 3000 });
  player.recover();
  player.forwardSpeed = forwardSpeed;
  player.look(0, pitch - player.pitch);
  player.steeringPitch = pitch;
  return player;
}

function fly(player, seconds, input) {
  for (let frame = 0; frame < seconds * 60; frame += 1) player.step(1 / 60, input);
  return player;
}

const turned = player => Math.atan2(Math.sin(player.heading), Math.cos(player.heading));

test('A and D carve turns at speed and only sidestep in a hover', () => {
  assert.ok(turned(fly(cruising(250), 1, { forward: 1, strafe: 1 })) > .3);
  assert.ok(turned(fly(cruising(250), 1, { forward: 1, strafe: -1 })) < -.3);
  assert.ok(Math.abs(turned(fly(cruising(0), 1, { strafe: 1 }))) < .001);
});

test('dives gather speed and climbs spend it', () => {
  const level = fly(cruising(250), 1, { forward: 1 }).forwardSpeed;
  assert.ok(fly(cruising(250, -.7), 1, { forward: 1 }).forwardSpeed > level + 4);
  assert.ok(fly(cruising(250, .7), 1, { forward: 1 }).forwardSpeed < level - 4);
});

test('boost starts with a shove that fades while the button is held', () => {
  const player = fly(cruising(150), .2, { forward: 1 });
  fly(player, 1 / 60, { forward: 1, run: true });
  assert.ok(player.boostKick > .9);
  fly(player, 2.5, { forward: 1, run: true });
  assert.equal(player.boostKick, 0);
});

test('the boom opens with two cracks and dies away without clipping', () => {
  const rate = 16000;
  const samples = sonicBoom(rate);
  const peak = (from, to) => samples.slice(from * rate, to * rate).reduce((top, value) => Math.max(top, Math.abs(value)), 0);
  assert.ok(peak(0, .03) > .7 && peak(.118, .15) > .6);
  assert.ok(peak(0, 3.4) <= 1 && peak(3.3, 3.4) < .1);
});

test('the camera drops back on a boom and settles to its cruising distance', () => {
  const camera = new ChaseCamera();
  const flight = { speed: 340, acceleration: 0, boosting: true, braking: false, boomCount: 0 };
  for (let i = 0; i < 400; i += 1) camera.frame(flight, 1 / 60);
  const before = camera.frame(flight, 1 / 60).distance;
  flight.boomCount = 1;
  let farthest = 0;
  for (let i = 0; i < 40; i += 1) farthest = Math.max(farthest, camera.frame(flight, 1 / 60).distance);
  assert.ok(farthest > before + .5);
  for (let i = 0; i < 400; i += 1) camera.frame(flight, 1 / 60);
  assert.ok(Math.abs(camera.frame(flight, 1 / 60).distance - before) < .05);
});
