import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Flight, PACE } from '../src/flight.js';
import { sonicBoom } from '../src/flyer/boom-sound.js';
import { BodyHeading, ChaseCamera, FramingHandoff } from '../src/flyer/chase-camera.js';
import { GroundPose } from '../src/flyer/ground-pose.js';
import { findFloor, meetWall } from '../src/flyer/splat-landing.js';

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

test('Shift builds speed exponentially, the same at any frame rate, up to the top speed', () => {
  const climb = rate => {
    const player = cruising(0);
    const at = [];
    for (let second = 1; second <= 14; second += 1) {
      for (let i = 0; i < rate; i += 1) player.step(1 / rate, { forward: 1, run: true });
      at.push(player.forwardSpeed);
    }
    return at;
  };
  const speeds = climb(60);
  const gains = speeds.map((speed, i) => speed - (speeds[i - 1] ?? 0));
  for (let i = 1; i < 8; i += 1) assert.ok(gains[i] > gains[i - 1] * 1.2, `second ${i + 1} gains ${gains[i]}`);
  const doubling = gains[7] / gains[7 - PACE.boostDoubling];
  assert.ok(Math.abs(doubling - 2) < .15, `gains grow ${doubling} times`);
  assert.ok(speeds.at(-1) >= PACE.boost);
  climb(20).forEach((speed, i) => assert.ok(Math.abs(speed - speeds[i]) < speeds[i] * .06 + 2));
  climb(144).forEach((speed, i) => assert.ok(Math.abs(speed - speeds[i]) < speeds[i] * .06 + 2));
});

test('Shift is never slower than flying without it', () => {
  const [plain, fast] = [cruising(0), cruising(0)];
  for (let i = 0; i < 600; i += 1) {
    plain.step(1 / 60, { forward: 1 });
    fast.step(1 / 60, { forward: 1, run: true });
    assert.ok(fast.forwardSpeed >= plain.forwardSpeed - .01);
  }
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

function standIn() {
  const node = parent => { const joint = new THREE.Object3D(); parent?.add(joint); return joint; };
  const pair = () => [node(), node()];
  const body = node();
  const torso = node(body);
  const legs = [-1, 1].map(side => {
    const thigh = node(body), calf = node(thigh), foot = node(calf), ball = node(foot), heel = node(foot);
    thigh.position.set(side * .107, -.004, .009);
    calf.position.y = -.418;
    foot.position.y = -.433;
    ball.position.set(0, -.038, -.139); // the joint, which sits .027 above the sole
    heel.position.set(0, -.065, .055);
    return { thigh, calf, foot, ball, heel };
  });
  const chaseArms = [0, 1].map(() => ({ upper: node(torso), fore: node() }));
  return { body, torso, head: node(torso), legs, chaseArms, extra: { chest: node(), neck: node(), clavicles: pair(), hands: pair(), toes: pair(), fist: 0, alarm: 0, strain: 0 } };
}

function run(speed, seconds, watch) {
  const suit = standIn();
  const pose = new GroundPose(suit, -1.2);
  const spot = new THREE.Vector3();
  let steps = 0;
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    if (pose.update(1 / 60, frame / 60, { speed, heading: 0, travel: 0, pitch: 0 })) steps += 1;
    suit.body.updateMatrixWorld(true);
    watch?.(frame, suit.legs.flatMap(leg => [[leg.ball, .027], [leg.heel, 0]].map(([point, sole]) => { point.getWorldPosition(spot); spot.y -= sole; return spot.toArray(); })), pose, suit);
  }
  return steps;
}

test('he takes as many steps a second as a person does', () => {
  assert.ok(Math.abs(run(1.4, 10) / 10 - 2) < .25);
  assert.ok(Math.abs(run(3.2, 10) / 10 - 2.7) < .3);
  assert.ok(Math.abs(run(7.2, 10) / 10 - 4.1) < .4);
});

test('feet stay on the ground without sinking or sliding', () => {
  for (const speed of [1.4, 3.2, 7.2, 13, 21.6]) {
    let before = null, slid = 0, planted = 0, airborne = 0, frames = 0;
    run(speed, 5, (frame, points) => {
      if (frame < 120) return;
      frames += 1;
      assert.ok(Math.min(...points.map(point => point[1])) > -1.2 - .035, `${speed} m/s sinks`);
      if (points.every(point => point[1] > -1.2 + .02)) airborne += 1;
      if (before) points.forEach((point, i) => {
        if (point[1] > -1.2 + .004 || before[i][1] > -1.2 + .004) return;
        planted += 1;
        slid += Math.abs(point[2] - before[i][2] - speed / 60) * 60;
      });
      before = points;
    });
    assert.ok(planted > 20 && slid / planted < speed * .12 + .1, `${speed} m/s slides ${slid / planted}`);
    if (speed > 3) assert.ok(airborne / frames > .1, `${speed} m/s never leaves the ground`);
    else assert.equal(airborne, 0);
  }
});

test('no joint snaps while he starts, turns round and stops', () => {
  const suit = standIn();
  const pose = new GroundPose(suit, -1.2);
  const joints = suit.legs.flatMap(leg => [leg.thigh, leg.calf, leg.foot]);
  let before = null, worst = 0, speed = 0;
  for (let frame = 0; frame < 420; frame += 1) {
    const goal = frame > 60 && frame < 330 ? 21.6 : 0;
    speed += Math.max(-.33, Math.min(.25, goal - speed));
    pose.update(1 / 60, frame / 60, { speed, heading: 0, travel: frame > 200 ? Math.PI : 0, pitch: 0 });
    const now = joints.map(joint => joint.rotation.x);
    if (before) now.forEach((angle, i) => { worst = Math.max(worst, Math.abs(angle - before[i])); });
    before = now;
  }
  assert.ok(worst < .75, `a joint moved ${worst} radians in one frame`);
  assert.ok(Math.abs(Math.abs(pose.facing) - Math.PI) < .1 || Math.abs(pose.facing) < 1);
});

test('he settles after a landing however slowly the frames come', () => {
  for (const dt of [1 / 144, 1 / 30, .05, .08]) {
    const suit = standIn();
    const pose = new GroundPose(suit, -1.2);
    for (let time = 0; time < 90; time += dt) {
      pose.update(dt, time, { speed: 0, heading: 0, travel: 0, pitch: 0, landing: true });
      assert.ok(Math.abs(suit.body.position.y) < .6, `${dt} s frames put him ${suit.body.position.y} m off`);
    }
    assert.ok(Math.abs(pose.dip) < .001);
  }
});

test('he never flips round when his drift changes in a hover or on landing', () => {
  for (const dt of [1 / 60, .05, .08]) {
    const body = new BodyHeading()
    const flight = { mode: 'flight', heading: 0, steeringHeading: 0, travelHeading: 0, groundSpeed: 0 }
    body.follow(flight, dt)
    let last = body.value
    const steps = [
      { groundSpeed: 9, travelHeading: Math.PI / 2 }, { groundSpeed: 9, travelHeading: Math.PI },
      { groundSpeed: 9, travelHeading: -Math.PI / 2 }, { mode: 'ground', travelHeading: 1.5 },
    ]
    for (const change of steps) {
      Object.assign(flight, change)
      for (let i = 0; i < 12; i++) {
        body.follow(flight, dt)
        assert.ok(Math.abs(body.value - last) < .4, `${body.value} after ${last}`)
        last = body.value
      }
    }
    assert.ok(Math.abs(last) < .1)
  }
})

test('the camera carries its framing over from one move to the next', () => {
  const flying = { pivot: 1.06, distance: 6, shoulder: .34, rise: .24 }
  const standing = { pivot: 1.24, distance: 4.7, shoulder: .42, rise: .34 }
  for (const dt of [1 / 60, .08]) {
    const handoff = new FramingHandoff()
    handoff.settle('flight', { ...flying }, dt)
    let last = 6
    for (let time = 0; time < 2; time += dt) {
      const { distance } = handoff.settle('foot', { ...standing }, dt)
      assert.ok(Math.abs(distance - last) < 5 * dt, `moved ${last - distance}`)
      last = distance
    }
    assert.ok(Math.abs(last - 4.7) < .01)
  }
})

test('a splat copy measures its height from what is under it, and turns back from a wall', () => {
  const east = lon => lon * 111195
  const copy = {
    anchorLat: 0, anchorLon: 0, groundAlt: 106, east: 0, north: 0, up: .3, vEast: 6, vNorth: 0,
    // A small flat roof 6 m above the yard, and a wall further east.
    sampleFloor: (lat, lon) => (east(lon) < 1 ? 106 : 100),
    traceWalls: (from, to) => (east(from.lon) < 5 && east(to.lon) >= 5 ? { fraction: .5 } : undefined),
  }
  findFloor(copy)
  assert.equal(copy.groundAlt, 106)
  let furthest = 0
  for (let i = 0; i < 60; i++) {
    const { east: x, north, up } = copy
    copy.east += copy.vEast / 30
    meetWall(copy, x, north, up)
    findFloor(copy)
    furthest = Math.max(furthest, copy.east)
  }
  assert.ok(furthest > 3.5 && furthest < 4.5, `reached ${furthest}`)
  assert.ok(copy.vEast < 0)
  assert.equal(copy.groundAlt, 100)
  assert.ok(Math.abs(copy.groundAlt + copy.up - 106.3) < 1e-6, 'he moved when the floor changed')
})
