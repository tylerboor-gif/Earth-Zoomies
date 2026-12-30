import * as THREE from 'three';
import { GAITS } from './gait-data.js';

// Standing, walking, jogging and sprinting. The moves are recordings of real
// people. Whichever foot is down is then pinned to the ground, so that it rolls
// from heel to toe and never slides at speeds between the recorded ones.

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ease = (start, end, value) => THREE.MathUtils.smoothstep(value, start, end);
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const TAU = Math.PI * 2;
const SIDES = [-1, 1];

// The model's own measurements in metres, seen from the hip and the ankle.
const HIP = { x: .107, y: -.004, z: .009 };
const THIGH = .418;
const SHIN = .433;
const REACH = THIGH + SHIN - .006;
const ANKLE = .065;
const HEEL = .055;
const BALL = { ahead: .139, below: .038, sole: .027 };
const STAND = .92;

// Speed in m/s, metres in a full cycle of two steps, share of it each foot is down.
const PACE = [[0, .6, .66], [.6, .86, .64], [1.44, 1.39, .60], [2.1, 1.72, .46], [2.99, 2.18, .32], [3.52, 2.42, .305], [5, 2.95, .26], [7.2, 3.5, .22], [13, 6, .145], [21.6, 9.6, .096]];

// Above the fastest recording, how much of the hurry falls on the moment a foot is down.
const HURRY = .7;

function table(rows, at, column) {
  let i = 1;
  while (i < rows.length - 1 && at > rows[i][0]) i++;
  const [a, b] = [rows[i - 1], rows[i]];
  return lerp(a[column], b[column], clamp((at - a[0]) / (b[0] - a[0]), 0, 1));
}

const PARTS = ['pelvis', 'torso', 'chest', 'head', 'place', 'thigh', 'ankle', 'foot', 'clavicle', 'arm', 'elbow'];
const WHOLE = PARTS.slice(0, 5);
const LIMB = PARTS.slice(5);
const LEG = LIMB.slice(0, 3);
const ARM = LIMB.slice(3);
const emptyPose = () => Object.fromEntries(PARTS.map(name => [name, new Float64Array(GAITS.walk[name].length)]));

/** Adds a share of one recording to a pose, at a point in its cycle. */
function addGait(pose, gait, names, phase, weight) {
  if (weight < .001) return;
  const waves = addGait.waves ??= new Float64Array(11);
  waves[0] = weight;
  for (let k = 1; k <= 5; k++) {
    waves[k * 2 - 1] = weight * Math.cos(TAU * phase * k);
    waves[k * 2] = weight * Math.sin(TAU * phase * k);
  }
  for (const name of names) {
    const rows = gait[name];
    for (let row = 0; row < rows.length; row++) {
      let sum = 0;
      for (let k = 0; k < 11; k++) sum += rows[row][k] * waves[k];
      pose[name][row] += sum;
    }
  }
}

const axis = new THREE.Vector3();
/** A turn from its rotation vector; the right side is the mirror of the left. */
function turnOf(target, [x, y, z], mirror = 1, size = 1) {
  axis.set(x, y * mirror, z * mirror);
  const angle = axis.length();
  return target.setFromAxisAngle(angle > 1e-6 ? axis.divideScalar(angle) : axis.set(1, 0, 0), angle * size);
}

export const strideLength = speed => table(PACE, speed, 1);

export class GroundPose {
  constructor(suit, footLevel) {
    this.suit = suit;
    this.floor = footLevel;
    this.phase = 0;
    this.speed = 0;
    this.go = 0;
    this.push = 0;
    this.lean = 0;
    this.bend = 0;
    this.facing = null;
    this.turning = false;
    this.dip = 0;
    this.dipSpeed = 0;
    this.march = 0;
    this.active = false;
    this.fade = 1;
    this.from = new Map();
    this.fromPlace = new THREE.Vector3();
    this.fromTurn = new THREE.Quaternion();
    this.pelvis = new THREE.Quaternion();
    this.inverse = new THREE.Quaternion();
    this.turn = new THREE.Quaternion();
    this.place = new THREE.Vector3();
    this.spot = new THREE.Vector3();
    this.euler = new THREE.Euler();
    this.pose = emptyPose();
    this.legs = [0, 1].map(() => ({ foot: new THREE.Quaternion(), slip: new THREE.Vector2(), pin: new THREE.Vector2(), touch: null }));
    // Turns of every joint, standing and moving, before they are mixed.
    this.still = new Map(this.joints.map(node => [node, new THREE.Quaternion()]));
    this.moves = new Map(this.joints.map(node => [node, new THREE.Quaternion()]));
    this.world = new THREE.Quaternion();
    this.gaze = new THREE.Quaternion();
    this.tilt = new THREE.Quaternion();
    this.basis = new THREE.Matrix4();
    this.hinge = new THREE.Vector3();
    this.down = new THREE.Vector3();
    this.back = new THREE.Vector3();
  }

  get joints() {
    const { torso, head, chaseArms, legs, extra } = this.suit;
    return [torso, head, extra.chest, extra.neck, ...extra.clavicles, ...extra.hands, ...extra.toes,
      ...chaseArms.flatMap(arm => [arm.upper, arm.fore]), ...legs.flatMap(leg => [leg.thigh, leg.calf, leg.foot])];
  }

  /** Remember whatever he was doing, and melt out of it. */
  begin(heading, landing, speed = 0) {
    const { body } = this.suit;
    for (const node of this.joints) this.from.set(node, node.quaternion.clone());
    this.fromPlace.copy(body.position);
    this.fromTurn.copy(body.quaternion);
    this.fade = 0;
    this.facing = heading;
    this.speed = speed;
    this.go = speed > 1 ? 1 : 0;
    this.phase = .5;
    this.turning = false;
    this.dip = 0;
    this.dipSpeed = landing ? -1.5 : 0;
    for (const leg of this.legs) { leg.slip.set(0, 0); leg.touch = null; }
    this.active = true;
  }

  end() { this.active = false; }

  /**
   * @param {object} state speed over the ground, heading he looks along, travel (the direction
   *   he moves in), pitch of his gaze, impact and wall for a knock
   * @returns {number} how hard a foot came down this frame, or 0
   */
  update(dt, time, { speed, heading, travel, pitch, impact = 0, wall = false, landing = false }) {
    if (!this.active) this.begin(heading, landing, speed);
    if (dt <= 0) return 0;
    const { body, torso, head, chaseArms, legs, extra } = this.suit;
    const settle = rate => 1 - Math.exp(-dt * rate);
    this.fade = Math.min(1, this.fade + dt / .24);

    const before = this.speed;
    this.speed += (speed - this.speed) * settle(14);
    const pace = this.speed;
    this.push += (clamp((this.speed - before) / dt, -16, 13) - this.push) * settle(7);

    // He runs the way he is going, not the way the camera looks.
    const moving = speed > .25;
    const goal = moving ? travel : heading;
    const off = wrap(goal - this.facing);
    if (moving) this.turning = false;
    else if (Math.abs(off) > .95) this.turning = true;
    else if (Math.abs(off) < .06) this.turning = false;
    const swing = moving || this.turning ? off * settle(moving ? 10 : 6) : 0;
    this.facing = wrap(this.facing + clamp(swing, -dt * 11, dt * 11));
    const turned = clamp(swing / dt, -5, 5);
    this.bend += (clamp(turned * pace * .045, -.30, .30) - this.bend) * settle(8);

    this.march += ((this.turning ? 1 : 0) - this.march) * settle(8);
    const { march } = this;
    this.go += ((moving || this.turning ? 1 : 0) - this.go) * settle(moving ? 13 : 9);
    const jog = ease(1.7, 2.7, pace);
    const run = ease(3.2, 4.2, pace);
    const sprint = ease(3.6, 7, pace);
    const bound = ease(8, 21, pace); // faster than people run: he leans in and leaps from step to step
    const weights = [1 - jog, jog * (1 - run), jog * run];
    const blend = (walk, easy, hard) => weights[0] * walk + weights[1] * easy + weights[2] * hard;
    const share = table(PACE, pace, 2);
    const stride = table(PACE, pace, 1);
    const last = this.phase;
    let rate = pace / stride;
    if (this.turning) rate = Math.max(rate, 1.25);
    else if (!moving && this.go > .03) {
      // Finish the step he is on instead of freezing with a foot in the air.
      const left = Math.ceil(this.phase * 2 + .001) / 2 - this.phase;
      rate = Math.min(left / dt, Math.max(rate, 1.2));
    }
    this.phase = (this.phase + rate * dt) % 1;
    const phase = this.phase;
    const strike = this.go > .4 && (phase < last || (last < .5 && phase >= .5)) ? blend(.25, .55, 1) * lerp(1, .4, march) : 0;

    // Knees soak up a landing. In one long step this spring would overshoot
    // further every frame and fling him out of sight, so it takes short ones.
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) {
      this.dipSpeed += (-this.dip * 210 - this.dipSpeed * 17) * dt / steps;
      this.dip += this.dipSpeed * dt / steps;
    }

    const leanGoal = (sprint * .09 + bound * .16) * this.go + clamp(this.push * .026, -.26, .28);
    this.lean += (leanGoal - this.lean) * settle(9);
    const lean = this.lean + (wall ? -.38 : .30) * impact;
    const breath = Math.sin(time * 1.75);
    const shift = Math.sin(time * .31) + .35 * Math.sin(time * .83 + 1);
    const { go, pose, still, moves } = this;
    const rest = 1 - go;
    const mix = (walk, easy, hard, names, at) => {
      addGait(pose, GAITS.walk, names, at, walk);
      addGait(pose, GAITS.jog, names, at, easy);
      addGait(pose, GAITS.run, names, at, hard);
    };
    for (const name of PARTS) pose[name].fill(0);
    mix(...weights, WHOLE, phase);

    // Hips. A shift of weight while he stands, the recording while he moves.
    const small = lerp(ease(0, 1.44, pace) * .8 + .2, .3, march);
    this.pelvis.setFromEuler(this.euler.set(-lean * .42 * rest, 0, -shift * .022 * rest));
    this.tilt.setFromEuler(this.euler.set(-lean * .8, 0, -this.bend, 'YXZ'));
    this.euler.order = 'XYZ';
    this.pelvis.slerp(this.tilt.multiply(turnOf(this.turn, pose.pelvis, 1, small)), go);
    const height = lerp(STAND - .008 + breath * .002, lerp(STAND - .02, pose.place[1], Math.max(small, jog)) - sprint * .012 - bound * .03, go);
    this.place.set(
      pose.place[0] * small * go + shift * .020 * rest,
      this.floor + height + this.dip - impact * .15,
      pose.place[2] * small * go + clamp(this.push * .006, -.07, .06),
    );

    turnOf(moves.get(torso), pose.torso, 1, lerp(1, 1.1, sprint) * small);
    turnOf(moves.get(extra.chest), pose.chest, 1, small);
    still.get(torso).setFromEuler(this.euler.set(-lean * .36 + breath * .008, 0, shift * .014));
    still.get(extra.chest).setFromEuler(this.euler.set(-lean * .22 + breath * .014, 0, shift * .007));
    torso.quaternion.slerpQuaternions(still.get(torso), moves.get(torso), go);
    extra.chest.quaternion.slerpQuaternions(still.get(extra.chest), moves.get(extra.chest), go);

    // His head looks where the camera does and rides out most of the bounce of his shoulders.
    const wander = (Math.sin(time * .53) * .16 + Math.sin(time * .23 + 1.4) * .12) * rest;
    const glance = clamp(-wrap(heading - this.facing), -1.15, 1.15) * (moving ? .55 : .85) + wander;
    this.gaze.setFromEuler(this.euler.set(clamp(pitch, -.7, .5) * .45 - lean * .1, glance, this.bend * .3, 'YXZ'));
    this.euler.order = 'XYZ';
    pose.head[0] = 0;
    this.gaze.multiply(turnOf(this.turn, pose.head, 1, .5 * go));
    this.world.copy(this.pelvis).multiply(torso.quaternion).multiply(extra.chest.quaternion).invert().multiply(this.gaze);
    extra.neck.quaternion.identity().slerp(this.world, .45);
    head.quaternion.copy(extra.neck.quaternion).invert().multiply(this.world);

    for (let index = 0; index < 2; index++) {
      const side = SIDES[index];
      const mirror = -side;
      const at = (phase + index * .5) % 1;
      // Past the fastest recording his feet leave the ground sooner and he floats longer.
      // This hurries the recording's legs through the time on the ground and slows them in the air,
      // without a jolt. His arms keep an even beat.
      const stood = Math.max(share, blend(.60, .315, .305));
      const rush = (stood - share * (1 - HURRY)) / HURRY;
      const quick = Math.tan(Math.PI * rush / 2) / Math.tan(Math.PI * share / 2);
      const middle = at - share / 2;
      const hurried = Math.atan2(quick * Math.sin(Math.PI * middle), Math.cos(Math.PI * middle)) / Math.PI;
      const beat = middle + stood / 2;
      for (const name of LIMB) pose[name].fill(0);
      mix(...weights, LEG, beat + (hurried - middle) * HURRY);
      mix(...weights, ARM, beat);

      const leg = this.legs[index];
      const [arm, limb] = [chaseArms[index], legs[index]];
      // The ankle hangs from the hip as recorded, a little further out at a sprint.
      const reach = lerp(stride / 1.39, 1, ease(1.2, 1.44, pace)) * (1 - march) * lerp(1, 1.12, sprint) * lerp(1, 1.14, bound);
      this.spot.set(side * HIP.x, HIP.y, HIP.z).applyQuaternion(this.pelvis).add(this.place);
      const ankle = this.down.set(pose.ankle[0] * mirror, pose.ankle[1], pose.ankle[2] * reach);
      if (small < 1) ankle.y = lerp(-(height - ANKLE), ankle.y, lerp(small, 1, .35));
      ankle.add(this.spot);
      turnOf(leg.foot, pose.foot, mirror, lerp(small, 1, .3) * lerp(1, .5, march));
      this.#pin(leg, ankle, at < share && this.go > .3, pace * dt, settle(11));
      this.#legTo(limb, leg.foot, ankle, index, turnOf(this.turn, pose.thigh, mirror), moves);

      // Standing, his feet are flat and a little apart.
      ankle.set(side * .115, this.floor + ANKLE, index ? .045 : -.040);
      this.#legTo(limb, this.world.identity(), ankle, index, this.turn.identity(), still);

      const loose = 1 + .06 * Math.sin(time * .9 + index * 2.1);
      const swing = lerp(small, 1, jog) * lerp(1, 1.18, sprint) * loose;
      turnOf(moves.get(arm.upper), pose.arm, mirror, swing);
      moves.get(arm.fore).setFromEuler(this.euler.set(clamp(pose.elbow[0] * lerp(.5, 1, small) - sprint * .12, .05, 2.3), 0, 0));
      turnOf(moves.get(extra.clavicles[index]), pose.clavicle, mirror, small);
      moves.get(extra.hands[index]).setFromEuler(this.euler.set(-.06, 0, 0));
      const jolt = impact * .8;
      still.get(arm.upper).setFromEuler(this.euler.set(.05 + breath * .012 + jolt, side * .10, side * (.10 + breath * .010 + impact * .30)));
      still.get(arm.fore).setFromEuler(this.euler.set(.24 + index * .05 + impact * .3, 0, 0));
      still.get(extra.clavicles[index]).identity();
      still.get(extra.hands[index]).setFromEuler(this.euler.set(-.05, 0, side * .05));
      const toes = extra.toes[index];
      moves.get(toes).setFromEuler(this.euler.set(leg.toes, 0, 0));
      still.get(toes).identity();
      for (const node of [arm.upper, arm.fore, extra.clavicles[index], extra.hands[index], limb.thigh, limb.calf, limb.foot, toes]) {
        node.quaternion.slerpQuaternions(still.get(node), moves.get(node), go);
      }
    }

    this.turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -wrap(this.facing - heading));
    this.place.applyQuaternion(this.turn);
    body.position.copy(this.place);
    body.quaternion.copy(this.turn).multiply(this.pelvis);

    if (this.fade < 1) {
      const mixed = ease(0, 1, this.fade);
      body.position.lerpVectors(this.fromPlace, this.place, mixed);
      body.quaternion.slerpQuaternions(this.fromTurn, this.turn.multiply(this.pelvis), mixed);
      for (const node of this.joints) node.quaternion.slerpQuaternions(this.from.get(node), this.turn.copy(node.quaternion), mixed);
    }
    extra.fist += (lerp(.22, blend(.30, .55, .62), this.go) - extra.fist) * settle(8);
    extra.alarm += (0 - extra.alarm) * settle(8);
    extra.strain += (weights[2] * .55 * this.go - extra.strain) * settle(4);
    return strike;
  }

  /** Holds a foot that is down to one spot of the ground, and keeps any foot out of it. */
  #pin(leg, ankle, down, travel, settle) {
    const heel = this.hinge.set(0, -ANKLE, HEEL).applyQuaternion(leg.foot);
    const ball = this.back.set(0, -BALL.below, -BALL.ahead).applyQuaternion(leg.foot);
    const heelUp = ankle.y + heel.y - this.floor;
    const ballUp = ankle.y + ball.y - BALL.sole - this.floor;
    const low = Math.min(heelUp, ballUp);
    if (down) {
      // He turns over the heel first, then over the ball.
      const touch = heelUp < ballUp - .004 ? 'heel' : 'ball';
      const point = touch === 'heel' ? heel : ball;
      if (leg.touch !== touch) leg.pin.set(ankle.x + point.x + leg.slip.x, ankle.z + point.z + leg.slip.y);
      else leg.pin.y += travel;
      leg.touch = touch;
      leg.slip.set(clamp(leg.pin.x - ankle.x - point.x, -.08, .08), clamp(leg.pin.y - ankle.z - point.z, -.22, .22));
    } else {
      leg.touch = null;
      leg.slip.multiplyScalar(1 - settle);
    }
    leg.drop = down ? low : leg.drop * (1 - settle) || 0;
    leg.toes = lerp(leg.toes ?? 0, down ? clamp(Math.asin(clamp(-ball.y - BALL.below, 0, .13) / BALL.ahead), 0, .9) : -.12, down ? .6 : settle);
    ankle.x += leg.slip.x;
    ankle.z += leg.slip.y;
    ankle.y -= down ? low : Math.min(low, leg.drop);
  }

  /** Two-bone leg from the hip to that ankle. The knee bends about the hinge the recording had. */
  #legTo(limb, foot, ankle, index, thigh, turns) {
    const hip = this.spot.set(SIDES[index] * HIP.x, HIP.y, HIP.z).applyQuaternion(this.pelvis).add(this.place);
    const down = ankle.sub(hip);
    // Ease into a straight leg, or the knee would snap the last few degrees.
    const reach = down.length();
    const length = clamp(reach > REACH - .03 ? REACH - .03 + .03 * Math.tanh((reach - REACH + .03) / .03) : reach, .3, REACH);
    down.divideScalar(reach);
    const hinge = this.hinge.set(1, 0, 0).applyQuaternion(thigh).applyQuaternion(this.pelvis);
    hinge.addScaledVector(down, -hinge.dot(down)).normalize();
    const knee = Math.PI - Math.acos(clamp((THIGH ** 2 + SHIN ** 2 - length ** 2) / (2 * THIGH * SHIN), -1, 1));
    const lead = Math.acos(clamp((THIGH ** 2 + length ** 2 - SHIN ** 2) / (2 * THIGH * length), -1, 1));
    down.applyAxisAngle(hinge, lead).negate();
    this.back.crossVectors(hinge, down);
    const upper = turns.get(limb.thigh).setFromRotationMatrix(this.basis.makeBasis(hinge, down, this.back));
    upper.premultiply(this.inverse.copy(this.pelvis).invert());
    const lower = turns.get(limb.calf).setFromAxisAngle(axis.set(1, 0, 0), -knee);
    turns.get(limb.foot).copy(this.pelvis).multiply(upper).multiply(lower).invert().multiply(foot);
  }
}
