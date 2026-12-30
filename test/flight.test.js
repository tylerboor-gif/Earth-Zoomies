import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Flight,
  FLIGHT_TIME_SCALE,
  MAX_ALTITUDE,
  bearingBetween,
  distanceBetween,
  CHUTE,
} from '../src/flight.js';

const raleigh = { lat: 35.7796, lon: -78.6382 };
const chicago = { lat: 41.8781, lon: -87.6298 };
const frame = 1 / 60;

function westFaceAt(lon) {
  return (from, to) => from.lon < lon && to.lon >= lon
    ? { fraction: (lon - from.lon) / (to.lon - from.lon), normalEast: -1, normalNorth: 0 }
    : undefined;
}

function advance(player, seconds, input = {}, groundHeight = player.ground) {
  for (let index = 0; index < Math.round(seconds / frame); index += 1) {
    player.step(frame, input, groundHeight);
  }
}

function takeOff(player) {
  advance(player, 0.5, { run: true, forward: 1 });
  player.step(frame, { run: true, forward: 1, jump: true });
  assert.equal(player.mode, 'flight');
}

test('initial drop, terrain correction, walk, jump, and running takeoff', () => {
  const player = new Flight({ ...raleigh, ground: 100, altitude: 650 });
  assert.equal(player.mode, 'drop');
  advance(player, 10);
  assert.equal(player.mode, 'ground');
  assert.equal(player.hasLanded, true);
  assert.equal(player.altitude, 100);
  assert.ok(player.wear > 0);
  assert.equal(player.impactCount, 1);

  const wearAfterDrop = player.wear;
  player.step(frame, {}, 148);
  advance(player, 1, { forward: 1 });
  assert.equal(player.altitude, 148);
  assert.ok(distanceBetween(raleigh, player) > 2);
  player.step(frame, { jump: true });
  assert.equal(player.mode, 'jump');
  assert.ok(player.altitude > 148);
  advance(player, 2, { jump: true });
  assert.equal(player.mode, 'ground');
  assert.equal(player.wear, wearAfterDrop);

  takeOff(player);
  assert.ok(player.altitude > 148);
});

test('flight accelerates through Mach one and uses the pilot clock for travel and ETA', () => {
  const player = new Flight({ ...raleigh, ground: 100, altitude: 100, heading: bearingBetween(raleigh, chicago) });
  player.recover({ altitude: 600 });
  advance(player, 20, { run: true, forward: 1 });

  assert.ok(player.mach > 5.0);
  assert.equal(player.boomCount, 2);
  assert.equal(player.secondBoomCount, 1);
  assert.equal(player.boomTier, 2);
  const start = { lat: player.lat, lon: player.lon };
  player.step(frame, { run: true, forward: 1 });
  assert.equal(player.travelTimeScale, 1);
  player.recover({ altitude: 9000 });
  advance(player, 14, { run: true, forward: 1 });
  Object.assign(start, { lat: player.lat, lon: player.lon });
  player.step(frame, { run: true, forward: 1 });
  assert.equal(player.travelTimeScale, FLIGHT_TIME_SCALE);
  const expectedDistance = player.groundSpeed * frame * FLIGHT_TIME_SCALE;
  assert.ok(Math.abs(distanceBetween(start, player) - expectedDistance) < 0.001);
  assert.equal(player.etaTo(chicago), distanceBetween(player, chicago) / (player.groundSpeed * FLIGHT_TIME_SCALE));

  const cruiseSpeed = player.forwardSpeed;
  advance(player, 2, { cruiseSpeed });
  assert.equal(player.forwardSpeed, cruiseSpeed);

  advance(player, 8, { brake: true });
  assert.equal(player.mode, 'flight');
  assert.ok(player.speed < 0.1);
  assert.equal(player.etaTo(chicago), Infinity);
  player.recover({ altitude: player.ground + 300 });
  advance(player, 40, { brake: true, descend: true });
  assert.equal(player.mode, 'ground');
});

test('close flight and descent use real-time travel with smoothly blended cruise and ETA', () => {
  const levelFlight = (clearance, cruiseSpeed) => {
    const ground = 145;
    const player = new Flight({ ...raleigh, ground, altitude: ground, heading: 0.3 });
    player.recover({ altitude: ground + clearance });
    advance(player, 14, { cruiseSpeed });
    const start = { lat: player.lat, lon: player.lon };
    player.step(frame, { cruiseSpeed });
    const moved = distanceBetween(start, player);
    assert.ok(Math.abs(moved - player.groundSpeed * frame * player.travelTimeScale) < 0.001);
    assert.equal(player.etaTo(chicago), distanceBetween(player, chicago) / (player.groundSpeed * player.travelTimeScale));
    return player;
  };

  const sidewalk = levelFlight(10, 9);
  assert.equal(sidewalk.travelTimeScale, 1);
  // A swoop from a skyscraper's height down to the street must never lose speed over the ground.
  for (const clearance of [20, 115, 400, 1100]) assert.equal(levelFlight(clearance, 300).travelTimeScale, 1);
  const lower = levelFlight(2500, 500).travelTimeScale;
  const upper = levelFlight(4000, 500).travelTimeScale;
  assert.ok(lower > 1 && upper > lower && upper < FLIGHT_TIME_SCALE);
  assert.equal(levelFlight(8000, 700).travelTimeScale, FLIGHT_TIME_SCALE);
  assert.equal(levelFlight(8000, 95).travelTimeScale, 1);

  sidewalk.recover({ altitude: sidewalk.ground + 8 });
  const startAltitude = sidewalk.altitude;
  advance(sidewalk, 1, { brake: true, descend: true });
  assert.equal(sidewalk.travelTimeScale, 1);
  assert.ok(sidewalk.altitude < startAltitude - 2 && sidewalk.altitude > startAltitude - 5);
  assert.equal(sidewalk.mode, 'flight');
});

test('the ceiling holds and WGS84 distances handle international boundaries', () => {
  const ground = MAX_ALTITUDE - 200;
  const player = new Flight({ lat: 89.99, lon: 42, altitude: ground, ground });
  takeOff(player);
  player.look(0, 0.6);
  advance(player, 10, { run: true, forward: 1 });
  assert.equal(player.altitude, MAX_ALTITUDE);
  assert.equal(player.verticalSpeed, 0);
  assert.ok(Math.abs(player.lon - -138) < 0.001);
  assert.ok(Math.abs(player.heading - Math.PI) < 0.001);

  const dateLine = distanceBetween({ lat: 0, lon: 179.9 }, { lat: 0, lon: -179.9 });
  assert.ok(Math.abs(dateLine - 22263.898) < 0.01);
  assert.ok(Math.abs(distanceBetween(raleigh, chicago) - 1032363.235) < 0.01);
  assert.ok(distanceBetween({ lat: 0, lon: 0 }, { lat: 0, lon: 180 }) > 20_000_000);
});

test('held throttle builds gradually, heading follows the look with inertia, and brake settles to hover', () => {
  const player = new Flight({ ...raleigh, ground: 100, altitude: 100, heading: 0.3 });
  takeOff(player);
  player.look(0, -player.pitch);
  advance(player, 0.25, { forward: 1 });
  const launchSpeed = player.forwardSpeed;
  assert.ok(launchSpeed > 8 && launchSpeed < 18);
  assert.ok(player.launchProgress > 0 && player.launchProgress < 0.6);
  advance(player, 2.75, { forward: 1 });
  assert.ok(player.forwardSpeed > launchSpeed * 3);

  const initialHeading = player.travelHeading;
  player.look(Math.PI / 2, 0);
  player.step(frame, { forward: 1 });
  assert.ok(player.travelHeading > initialHeading);
  assert.ok(player.travelHeading - initialHeading < 0.06);
  assert.ok(player.turnRate > 0);
  // Momentum: he faces the new way before he travels it.
  advance(player, 0.3, { forward: 1 });
  assert.ok(player.steeringHeading > player.travelHeading + 0.1);
  advance(player, 1.3, { forward: 1, strafe: 1 });
  assert.ok(player.travelHeading > initialHeading + 1.1);
  advance(player, 2, { forward: 1 });
  assert.ok(Math.abs(player.steeringHeading - player.travelHeading) < 0.02);

  const cruiseSpeed = player.forwardSpeed;
  advance(player, 0.5);
  assert.ok(player.forwardSpeed < cruiseSpeed && player.forwardSpeed > cruiseSpeed * 0.93);
  advance(player, 4, { brake: true });
  assert.equal(player.mode, 'flight');
  assert.equal(player.groundSpeed, 0);
  const hoverAltitude = player.altitude;
  player.look(Math.PI / 3, -0.4);
  advance(player, 2);
  assert.equal(player.altitude, hoverAltitude);
  assert.equal(player.speed, 0);
});

test('both launch shortcuts work without a run-up and a soft opening preserves the suit', () => {
  const player = new Flight({ ...raleigh, ground: 100, altitude: 620, soft: true });
  advance(player, 12);
  assert.equal(player.mode, 'ground');
  assert.equal(player.wear, 0);

  player.step(frame, { run: true, forward: 1, jump: true });
  assert.equal(player.mode, 'flight');
  assert.ok(player.altitude > 100);

  player.drop({ ...raleigh, ground: 100, altitude: 100 });
  player.step(frame, { jump: true });
  assert.equal(player.mode, 'jump');
  advance(player, 0.15);
  player.step(frame, { jump: true });
  assert.equal(player.mode, 'flight');

  player.drop({ ...raleigh, altitude: 520, soft: true });
  advance(player, 3);
  const lateRoof = player.altitude + 0.1;
  player.step(frame, {}, () => lateRoof);
  assert.equal(player.mode, 'ground');
  assert.equal(player.wear, 0);
});

test('a head-on wall causes one crash, recoils outside the wall, and restores hover after recovery', () => {
  const player = new Flight({ lat: 0, lon: 0, ground: 0, altitude: 0, heading: Math.PI / 2 });
  player.recover({ altitude: 60 });
  const wallLongitude = 0.002;
  const trace = (from, to) => {
    if (from.lon < wallLongitude && to.lon >= wallLongitude) {
      return { fraction: (wallLongitude - from.lon) / (to.lon - from.lon) };
    }
    return undefined;
  };

  for (let step = 0; step < 400 && player.impactCount === 0; step += 1) {
    player.step(frame, { run: true, forward: 1 }, 0, trace);
  }
  assert.equal(player.mode, 'crash');
  assert.equal(player.crashPhase, 'rebound');
  assert.equal(player.impactCount, 1);
  assert.equal(player.impactKind, 'wall');
  assert.ok(player.impactSpeed > 60);
  assert.equal(player.groundSpeed, 0);
  assert.equal(player.altitude, 60);
  assert.ok(player.lon < wallLongitude && player.lon > wallLongitude - 0.00001);
  assert.ok(player.wear > 0.025 && player.wear < 0.06);

  const wearAfterContact = player.wear;
  const contactLongitude = player.lon;
  for (let step = 0; step < 30; step += 1) player.step(frame, { run: true, forward: 1 }, 0, trace);
  assert.equal(player.crashPhase, 'stunned');
  assert.ok(player.lon < contactLongitude);
  for (let step = 0; step < 20; step += 1) player.step(frame, { run: true, forward: 1 }, 0, trace);
  assert.equal(player.crashPhase, 'recovering');
  for (let step = 0; step < 92; step += 1) player.step(frame, { run: true, forward: 1 }, 0, trace);
  assert.equal(player.mode, 'flight');
  assert.equal(player.crashPhase, null);
  assert.equal(player.impactCount, 1);
  assert.equal(player.wear, wearAfterContact);
  assert.equal(player.groundSpeed, 0);

  const reboundLongitude = player.lon;
  for (let step = 0; step < 30; step += 1) player.step(frame, { forward: -1 }, 0, trace);
  assert.ok(player.lon < reboundLongitude - 0.000015);
  for (let step = 0; step < 400 && player.impactCount === 1; step += 1) {
    player.step(frame, { run: true, forward: 1 }, 0, trace);
  }
  assert.equal(player.impactCount, 2);

  player.drop({ ...raleigh, altitude: 0 });
  assert.ok(player.wear > wearAfterContact);
});

test('a hard dive crashes once and holds movement through the ground recovery', () => {
  const player = new Flight({ ...raleigh, altitude: 0 });
  player.recover({ altitude: 470 });
  player.look(0, -0.8);
  for (let step = 0; step < 480 && player.mode === 'flight'; step += 1) {
    player.step(frame, { run: true, forward: 1 });
  }
  assert.equal(player.mode, 'crash');
  assert.equal(player.crashPhase, 'rebound');
  assert.equal(player.impactKind, 'landing');
  assert.equal(player.altitude, 0);
  assert.ok(player.impactSpeed > 90);
  const wear = player.wear;
  assert.ok(wear > 0 && wear < 0.03);
  assert.equal(player.crashStyle, 'hero');

  advance(player, 0.6, { run: true, forward: 1 });
  assert.equal(player.crashPhase, 'stunned');
  advance(player, 1.6, { run: true, forward: 1 });
  assert.equal(player.mode, 'ground');
  assert.equal(player.crashPhase, null);
  assert.equal(player.groundSpeed, 0);
  assert.equal(player.impactCount, 1);
  assert.equal(player.wear, wear);

  player.step(frame);
  advance(player, 0.5, { forward: 1 });
  assert.ok(player.groundSpeed > 2);
});

test('fast oblique flight keeps tangential momentum and records only the inward impact', () => {
  const player = new Flight({ lat: 0, lon: 0, altitude: 0, heading: 0.16 });
  player.recover({ altitude: 300 });
  player.forwardSpeed = 250;
  const wallLongitude = 0.0004;
  const trace = westFaceAt(wallLongitude);

  for (let step = 0; step < 600 && player.impactCount === 0; step += 1) {
    player.step(frame, { run: true, forward: 1 }, 0, trace);
  }
  assert.equal(player.impactCount, 1);
  assert.ok(player.impactSpeed > 30 && player.impactSpeed < 60);
  assert.ok(player.groundSpeed > 250);

  const contactLatitude = player.lat;
  const wearAfterContact = player.wear;
  for (let step = 0; step < 180; step += 1) player.step(frame, { run: true, forward: 1 }, 0, trace);
  assert.ok(player.lat > contactLatitude + 0.01);
  assert.ok(player.lon < wallLongitude);
  assert.equal(player.impactCount, 1);
  assert.equal(player.wear, wearAfterContact);
});

test('a newly loaded Chicago building ejects a stationary player without wear or rooftop snapping', () => {
  const ground = 54;
  const player = new Flight({ lat: 41.8827, lon: -87.6374, altitude: ground, ground, heading: Math.PI / 2 });
  const wallLongitude = -87.63745;
  const trace = westFaceAt(wallLongitude);
  const groundHeight = (lat, lon) => lon >= wallLongitude ? ground + 40 : ground;
  const resolveInterior = point => point.lon >= wallLongitude && point.altitude < ground + 40
    ? { lat: point.lat, lon: wallLongitude - 0.000008 }
    : undefined;

  player.step(frame, {}, groundHeight, trace, resolveInterior);
  assert.ok(player.lon < wallLongitude);
  assert.equal(player.altitude, ground);
  assert.equal(player.impactCount, 0);
  assert.equal(player.wear, 0);

  for (let step = 0; step < 180; step += 1) player.step(frame, { run: true, forward: 1 }, groundHeight, trace, resolveInterior);
  assert.ok(player.lon < wallLongitude);
  assert.ok(player.groundSpeed < 0.0001);
  assert.equal(player.impactCount, 0);
  const stoppedLongitude = player.lon;

  for (let step = 0; step < 60; step += 1) player.step(frame, { forward: -1 }, groundHeight, trace, resolveInterior);
  assert.ok(player.lon < stoppedLongitude - 0.00002);
  assert.equal(player.mode, 'ground');
});

test('the cinematic fall drifts onto its target and ends in a superhero landing', () => {
  const ground = 100;
  const player = new Flight({ ...raleigh, ground, altitude: ground + 1400, heading: 1.19, cinematic: true });
  assert.ok(distanceBetween(raleigh, player) >= 160);
  assert.ok(player.groundSpeed > 1 && player.groundSpeed < 4);

  let frames = 0;
  while (player.mode === 'drop' && frames * frame < 14) {
    player.step(frame, { forward: -1, brake: true });
    frames += 1;
  }
  assert.ok(frames * frame > 11 && frames * frame < 13.5);
  assert.equal(player.mode, 'crash');
  assert.equal(player.hasLanded, true);
  assert.equal(player.altitude, ground);
  assert.equal(player.impactCount, 1);
  assert.equal(player.impactKind, 'landing');
  assert.ok(player.impactSpeed > 120);
  assert.ok(player.crashStrength > 0.9);
  assert.equal(player.crashStyle, 'hero');
  assert.ok(player.wear > 0 && player.wear < 0.03);
  assert.ok(distanceBetween(raleigh, player) < 0.5);

  const wear = player.wear;
  for (let index = 0; index < 70; index += 1) {
    player.step(frame, { forward: 1, run: true, jump: true });
    assert.equal(player.mode, 'crash');
    assert.equal(player.altitude, ground);
  }
  advance(player, 0.35);
  assert.equal(player.mode, 'ground');
  assert.equal(player.altitude, ground);
  assert.equal(player.crashProgress, 1);
  assert.equal(player.impactCount, 1);
  assert.equal(player.wear, wear);
  assert.ok(distanceBetween(raleigh, player) < 10);
  takeOff(player);
});

test('ground that loads late keeps the full height of the drop', () => {
  const player = new Flight({ ...raleigh, ground: 0, altitude: 1430, cinematic: true });
  advance(player, 4, {}, () => undefined);
  const left = player.altitude, speed = player.verticalSpeed;
  assert.equal(player.correctDropGround(0, 1205), true);
  assert.ok(Math.abs(player.altitude - 1205 - left) < 1e-6);
  assert.equal(player.verticalSpeed, speed);
  advance(player, 1, {}, () => 1205);
  assert.equal(player.mode, 'drop');
  player.mode = 'flight';
  assert.equal(player.correctDropGround(1205, 0), false);
});

test('a roof arriving during the cinematic drop arrests the fall at the loaded surface', () => {
  const player = new Flight({ ...raleigh, altitude: 1400, cinematic: true });
  advance(player, 9);
  assert.equal(player.mode, 'drop');
  const roof = player.altitude + 2;
  player.step(frame, {}, () => roof);
  assert.equal(player.altitude, roof);
  assert.equal(player.mode, 'crash');
  assert.ok(player.impactSpeed > 115);
  advance(player, 1.9, {}, () => roof);
  assert.equal(player.mode, 'ground');
  assert.equal(player.altitude, roof);

  player.drop({ ...raleigh, altitude: 520, soft: true, cinematic: true });
  assert.equal(distanceBetween(raleigh, player), 0);
  advance(player, 12);
  assert.equal(player.mode, 'ground');
  assert.equal(player.impactCount, 1);
});

test('the skid of a hard landing stops short of a wall', () => {
  const player = new Flight({ lat: 0, lon: 0, altitude: 1400, heading: Math.PI / 2, cinematic: true });
  while (player.mode === 'drop') player.step(frame);
  assert.equal(player.mode, 'crash');
  const wallLongitude = player.lon + 0.000002;
  const wall = (from, to) => from.lon < wallLongitude && to.lon >= wallLongitude
    ? { fraction: (wallLongitude - from.lon) / (to.lon - from.lon) }
    : undefined;

  for (let index = 0; index < 24; index += 1) player.step(frame, {}, 0, wall);
  assert.ok(player.lon < wallLongitude);
  assert.equal(player.impactCount, 1);
  for (let index = 0; index < 96; index += 1) player.step(frame, {}, 0, wall);
  assert.equal(player.mode, 'ground');
  assert.equal(player.altitude, 0);
  assert.ok(player.lon < wallLongitude);
});

test('manual recovery clears crash motion and keeps heading and suit wear', () => {
  const player = new Flight({ ...raleigh, altitude: 1400, heading: 0.25, cinematic: true });
  advance(player, 13.3);
  assert.equal(player.mode, 'crash');
  const savedHeading = player.heading;
  const savedWear = player.wear;
  const position = { lat: raleigh.lat, lon: raleigh.lon + 0.002, ground: 100, altitude: 150 };

  player.recover(position);
  advance(player, 2);
  assert.equal(player.mode, 'flight');
  assert.equal(player.hasLanded, true);
  assert.equal(player.heading, savedHeading);
  assert.equal(player.pitch, 0);
  assert.equal(player.speed, 0);
  assert.equal(player.altitude, position.altitude);
  assert.ok(distanceBetween(position, player) < 0.001);
  assert.equal(player.wear, savedWear);
  assert.equal(player.impactCount, 1);
  assert.equal(player.crashProgress, 0);
});

test('handling is the same at any frame rate', () => {
  const fly = rate => {
    const player = new Flight({ lat: 0, lon: 0, altitude: 0 });
    player.recover({ altitude: 400 });
    for (let step = 0; step < 9 * rate; step += 1) {
      const time = step / rate;
      if (time >= 4 && time < 6) player.look(0.7 / rate, 0);
      player.step(1 / rate, { forward: 1, run: time >= 3 && time < 6 });
    }
    return player;
  };
  const reference = fly(60);
  for (const rate of [20, 30, 144]) {
    const player = fly(rate);
    assert.ok(Math.abs(player.speed / reference.speed - 1) < 0.03);
    assert.ok(distanceBetween(player, reference) < distanceBetween({ lat: 0, lon: 0 }, reference) * 0.03);
  }
});

test('he hovers on water, skims it when flying low, and never walks on it', () => {
  const isWater = () => true;
  const player = new Flight({ lat: 0, lon: 0, altitude: 0 });
  advance(player, 4, { isWater });
  assert.equal(player.mode, 'flight');
  assert.ok(player.altitude > 0.7 && player.altitude < 1.7);
  advance(player, 3, { isWater, descend: true });
  assert.equal(player.mode, 'flight');
  assert.ok(player.altitude > 0.4);

  player.recover({ altitude: 9 });
  player.look(0, -0.05);
  advance(player, 5, { isWater, forward: 1 });
  assert.equal(player.mode, 'flight');
  assert.equal(player.impactCount, 0);
  assert.ok(player.altitude < 2 && player.speed > 50);

  // Drifting ashore, he can land as usual.
  player.recover({ altitude: 1.2 });
  advance(player, 3, { brake: true, descend: true });
  assert.equal(player.mode, 'ground');
});

test('a steep dive goes under and pops back up, and a flat one skips first', () => {
  const isWater = () => true;
  const dive = (altitude, speed, pitch) => {
    const player = new Flight({ lat: 0, lon: 0, altitude: 0 });
    player.recover({ altitude });
    player.look(0, pitch);
    Object.assign(player, { forwardSpeed: speed, steeringPitch: pitch });
    let skips = 0;
    let under = false;
    for (let step = 0; step < 600 && !(under && player.mode === 'flight'); step += 1) {
      player.step(frame, { isWater, forward: 1 });
      skips = Math.max(skips, player.waterSkips);
      under ||= player.submerged > 0;
      assert.ok(player.altitude >= player.ground);
    }
    assert.equal(under, true);
    assert.equal(player.mode, 'flight');
    assert.equal(player.impactKind, 'water');
    assert.equal(player.impactCount, 1);
    assert.ok(player.wear < 0.05);
    return { skips, player };
  };
  assert.equal(dive(60, 150, -1.2).skips, 0);
  const flat = dive(30, 200, -0.25);
  assert.ok(flat.skips >= 2);
  assert.ok(flat.player.splashCount > flat.skips);
});

test('he lands running, and scuffs along when he is too fast to', () => {
  const landing = (speed, pitch) => {
    const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 3 });
    player.recover();
    player.altitude = 3;
    player.forwardSpeed = speed;
    player.look(0, pitch - player.pitch);
    player.steeringPitch = pitch;
    for (let frame = 0; frame < 240 && player.mode === 'flight' && !player.scuffCount; frame += 1) {
      player.step(1 / 60, { forward: 0, descend: speed < 14 });
    }
    return player;
  };
  const jogging = landing(9, 0);
  assert.equal(jogging.mode, 'ground');
  assert.ok(jogging.forwardSpeed > 4, `kept only ${jogging.forwardSpeed} m/s`);
  const fast = landing(110, -.09);
  assert.equal(fast.mode, 'flight');
  assert.equal(fast.scuffCount, 1);
  assert.ok(fast.forwardSpeed > 90 && fast.verticalSpeed > 0);
});

test('a running jump keeps its speed when he comes down', () => {
  const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 0 });
  for (let frame = 0; frame < 60; frame += 1) player.step(1 / 60, { forward: 1 });
  const before = player.forwardSpeed;
  player.step(1 / 60, { forward: 1, jump: true, jumpPressed: true });
  assert.equal(player.mode, 'jump');
  for (let frame = 0; frame < 180 && player.mode === 'jump'; frame += 1) player.step(1 / 60, { forward: 1 });
  assert.equal(player.mode, 'ground');
  assert.ok(player.forwardSpeed > before * .9);
});

test('taps nudge him, and letting go when slow settles him into a hover', () => {
  const hovering = () => {
    const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 30 });
    player.recover();
    return player;
  };
  const press = (player, seconds, input) => {
    for (let frame = 0; frame < Math.round(seconds * 60); frame += 1) player.step(1 / 60, input);
  };
  const tapped = hovering();
  press(tapped, .1, { ascend: true });
  press(tapped, 3, {});
  assert.ok(tapped.altitude > 30.2 && tapped.altitude < 31.2, `a tap moved him ${tapped.altitude - 30} m`);

  const held = hovering();
  press(held, 1, { ascend: true });
  assert.ok(held.altitude > 40, 'holding still climbs briskly');

  const slow = hovering();
  press(slow, .5, { forward: 1 });
  press(slow, 2, {});
  assert.ok(slow.speed < .5, `still drifting at ${slow.speed} m/s`);

  const fast = hovering();
  fast.altitude = 300;
  fast.forwardSpeed = 150;
  press(fast, 2, {});
  assert.ok(fast.speed > 110, 'speed still carries');
});

test('he can place a jump but not stop it dead', () => {
  const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 0 });
  for (let frame = 0; frame < 60; frame += 1) player.step(1 / 60, { forward: 1 });
  player.step(1 / 60, { forward: 1, jump: true, jumpPressed: true });
  for (let frame = 0; frame < 15; frame += 1) player.step(1 / 60, { forward: -1 });
  assert.equal(player.mode, 'jump');
  assert.ok(player.forwardSpeed > 1 && player.forwardSpeed < 2.6);
});

test('skipping off the water onto a beach ends on his feet', () => {
  for (const shore of [.0004, .0008, .0012, .0016, .002]) {
    const isWater = (lat) => lat < shore;
    const player = new Flight({ lat: 0, lon: 0, altitude: 0 });
    player.recover({ altitude: 12, heading: 0 });
    player.look(0, -.12);
    Object.assign(player, { forwardSpeed: 170, steeringPitch: -.12 });
    for (let step = 0; step < 60 * 25; step += 1) player.step(frame, { isWater });
    assert.notEqual(player.mode, 'crash');
  }
});

test('the parachute opens by itself on the opening drop and sets him down softly on the spot', () => {
  for (const rate of [20, 60, 144]) {
    const player = new Flight({ ...raleigh, ground: 0, altitude: 1420, heading: 1.2, cinematic: true, maxDropDrift: 38 });
    let fastest = 0, seconds = 0, opened = null;
    while (player.mode !== 'ground' && seconds < 90) {
      player.step(1 / rate, { autoChute: true });
      seconds += 1 / rate;
      fastest = Math.max(fastest, -player.verticalSpeed);
      if (player.mode === 'chute') opened ??= player.altitude;
      assert.notEqual(player.mode, 'crash');
    }
    assert.ok(fastest > 165, `fell at ${fastest}`);
    assert.ok(opened > 280 && opened <= CHUTE.opensAt);
    assert.ok(seconds > 20 && seconds < 40, `took ${seconds}`);
    assert.equal(player.impactCount, 0);
    assert.equal(player.wear, 0);
    assert.ok(distanceBetween(raleigh, player) < 3, `${distanceBetween(raleigh, player)} m off`);
  }
});

test('he cuts the parachute, opens it again, and picks his landing', () => {
  const player = new Flight({ ...raleigh, ground: 0, altitude: 1420, cinematic: true });
  advance(player, 3, { autoChute: true });
  assert.equal(player.toggleParachute(), 'open');
  advance(player, 4, { autoChute: true });
  assert.ok(player.verticalSpeed > -40);
  for (let round = 0; round < 3; round += 1) {
    assert.equal(player.toggleParachute(), 'cut');
    advance(player, 1.5, { autoChute: true });
    assert.equal(player.mode, 'drop');
    assert.equal(player.toggleParachute(), 'open');
    advance(player, 2);
  }
  assert.equal(player.chuteCount, 4);
  // Cut for good: it stays shut, and he lands like a superhero.
  player.toggleParachute();
  for (let step = 0; step < 60 * 40 && player.mode === 'drop'; step += 1) player.step(frame, { autoChute: true });
  assert.equal(player.mode, 'crash');
  assert.equal(player.crashStyle, 'hero');
  assert.equal(player.toggleParachute(), undefined);
});

test('opened late the parachute still saves him, and it steers', () => {
  const late = new Flight({ ...raleigh, ground: 0, altitude: 1420, cinematic: true });
  while (late.altitude > 120) late.step(frame);
  late.toggleParachute();
  while (late.mode === 'chute') late.step(frame);
  assert.equal(late.mode, 'ground');

  const steer = input => {
    const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 400 });
    player.recover();
    player.toggleParachute();
    advance(player, 6, input, 0);
    return player;
  };
  const idle = steer({}), ahead = steer({ forward: 1 }), back = steer({ forward: -1 }), right = steer({ strafe: 1 });
  assert.ok(ahead.lat > idle.lat + 0.0003);
  assert.ok(ahead.altitude < idle.altitude && back.altitude > idle.altitude);
  assert.ok(right.heading > 2 && Math.abs(right.steeringHeading - right.heading) < 1);
});

test('he flies out from under the parachute, and hovers when it brings him down on water', () => {
  const player = new Flight({ lat: 40, lon: -100, ground: 0, altitude: 400 });
  player.recover();
  Object.assign(player, { forwardSpeed: 900 });
  assert.equal(player.toggleParachute(), 'open');
  // Shift + W was still held from flying: it steers, until it is pressed anew.
  advance(player, 5, { forward: 1, run: true }, 0);
  assert.equal(player.mode, 'chute');
  assert.ok(player.groundSpeed < 40);
  advance(player, 0.2, {}, 0);
  advance(player, 0.2, { forward: 1, run: true }, 0);
  assert.equal(player.mode, 'flight');

  player.toggleParachute();
  for (let step = 0; step < 60 * 90 && player.mode === 'chute'; step += 1) player.step(frame, { isWater: () => true }, 0);
  assert.equal(player.mode, 'flight');
  advance(player, 2, { isWater: () => true }, 0);
  assert.ok(player.altitude > 0.5 && player.altitude < 3);
  assert.equal(player.submerged, 0);
  assert.equal(player.toggleParachute(), undefined);
});

test('the opening fall starts gently and gains speed all the way down', () => {
  const player = new Flight({ ...raleigh, ground: 0, altitude: 1420, cinematic: true });
  const speeds = [];
  for (let index = 0; player.mode === 'drop' && index < 900; index += 1) {
    if (index % 60 === 0) speeds.push(-player.verticalSpeed);
    player.step(frame);
  }
  assert.ok(speeds[0] < 20 && speeds.at(-1) > 170);
  for (let index = 1; index < speeds.length; index += 1) assert.ok(speeds[index] > speeds[index - 1] + 5);
});
