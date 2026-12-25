import * as THREE from 'three';

// Standing, walking, jogging and sprinting. Hip, knee and ankle follow the
// curves that gait labs publish for people at each pace. Whichever foot is down
// is then pinned to the ground, so it rolls from heel to toe and never slides.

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
const HEEL = -.055;
const BALL = { ahead: .139, below: .038 };
const STAND = .92;

// Degrees at every tenth of a cycle, from one foot strike to the next. Hip and
// knee bend are positive, and so is a raised toe.
const CURVES = {
  walk: {
    hip: [30, 25, 17, 8, -2, -10, -6, 14, 27, 32],
    knee: [5, 16, 17, 10, 6, 10, 36, 62, 50, 18],
    ankle: [0, -4, 4, 7, 10, 7, -14, -8, 1, 2],
  },
  jog: {
    hip: [36, 31, 16, 0, -12, -6, 14, 34, 43, 42],
    knee: [16, 36, 38, 25, 30, 64, 90, 92, 64, 27],
    ankle: [4, 14, 20, 4, -22, -14, -2, 3, 4, 5],
  },
  sprint: {
    hip: [36, 18, -10, -20, -10, 14, 44, 66, 68, 53],
    knee: [20, 30, 22, 40, 84, 116, 122, 100, 62, 28],
    ankle: [2, 14, -18, -30, -18, -6, 2, 6, 5, 2],
  },
};
// How the foot that is down tips, in radians, against its share of the stance.
const ROLL = {
  walk: [[0, .34], [.16, 0], [.55, 0], [.78, -.26], [1, -.95]],
  jog: [[0, .13], [.14, 0], [.45, -.03], [.72, -.42], [1, -1.05]],
  sprint: [[0, -.10], [.25, -.07], [.5, -.25], [.75, -.68], [1, -1.12]],
};
// Speed in m/s, metres in a full cycle of two steps, share of it each foot is down.
const PACE = [[0, .55, .68], [.5, .75, .66], [1.4, 1.42, .62], [2, 1.75, .56], [2.6, 2.05, .42], [3.2, 2.4, .36], [5, 3.4, .26], [8.6, 4.75, .18], [13, 6.3, .14]];

function table(rows, at, column) {
  let i = 1;
  while (i < rows.length - 1 && at > rows[i][0]) i++;
  const [a, b] = [rows[i - 1], rows[i]];
  return lerp(a[column], b[column], clamp((at - a[0]) / (b[0] - a[0]), 0, 1));
}

/** A smooth closed curve through ten evenly spaced samples. */
function around(samples, phase) {
  const at = (phase - Math.floor(phase)) * 10;
  const i = Math.floor(at);
  const t = at - i;
  const [a, b, c, d] = [samples[(i + 9) % 10], samples[i % 10], samples[(i + 1) % 10], samples[(i + 2) % 10]];
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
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
    this.sag = 0;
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
    this.legs = [0, 1].map(() => ({ thigh: 0, roll: 0, knee: 0, foot: 0, toes: 0, down: 0 }));
    this.still = [0, 1].map(() => ({ thigh: 0, roll: 0, knee: 0, foot: 0, toes: 0, down: 1 }));
  }

  get joints() {
    const { torso, head, chaseArms, legs, extra } = this.suit;
    return [torso, head, extra.chest, extra.neck, ...extra.clavicles, ...extra.hands, ...extra.toes,
      ...chaseArms.flatMap(arm => [arm.upper, arm.fore]), ...legs.flatMap(leg => [leg.thigh, leg.calf, leg.foot])];
  }

  /** Remember whatever he was doing, and melt out of it. */
  begin(heading, landing, speed = 0) {
    const { body } = this.suit;
    for (const node of this.joints) this.from.set(node, node.rotation.toArray().slice(0, 3));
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
    const jog = ease(2.05, 2.9, pace);
    const sprint = ease(3.6, 8.2, pace);
    const weights = [1 - jog, jog * (1 - sprint), jog * sprint];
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

    const leanGoal = blend(.05, .13, .22) * this.go + clamp(this.push * .026, -.26, .28);
    this.lean += (leanGoal - this.lean) * settle(9);
    const lean = this.lean + (wall ? -.38 : .30) * impact;
    const wave = shift => Math.cos(TAU * (phase - shift));
    const middle = share * .5;
    const breath = Math.sin(time * 1.75);
    const shift = Math.sin(time * .31) + .35 * Math.sin(time * .83 + 1);
    const rest = 1 - this.go;

    const pitchPelvis = -lean * .42;
    const yawPelvis = -wave(0) * blend(.075, .11, .15) * this.go;
    const listPelvis = -wave(middle) * blend(.055, .06, .05) * this.go - this.bend - shift * .022 * rest;
    this.pelvis.setFromEuler(this.euler.set(pitchPelvis, yawPelvis, listPelvis, 'YXZ'));
    this.place.set(
      -wave(middle) * blend(.024, .016, .010) * this.go + shift * .020 * rest,
      0,
      clamp(this.push * .006, -.07, .06),
    );
    const bounce = -Math.cos(2 * TAU * (phase - middle));
    let height = lerp(STAND - .008 + breath * .002, blend(.905, .874, .870) + bounce * blend(-.012, .046, .036), this.go);

    // Where each foot belongs, and how low that keeps his hips.
    const stepped = stride * share * (1 - march);
    let sag = 0;
    const center = blend(-.075, -.10, -.13);
    for (let index = 0; index < 2; index++) {
      const leg = this.legs[index];
      leg.phase = (phase + index * .5) % 1;
      const lift = ease(share - .03, share + .06, leg.phase);
      const land = ease(blend(.90, .90, .88), .985, leg.phase);
      leg.down = leg.phase < share - .03 ? 1 : Math.max(1 - lift, land);
      leg.part = leg.phase > .76 ? Math.max(-.2, (leg.phase - 1) / share) : Math.min(1, leg.phase / share);
      leg.tip = weights[0] * table(ROLL.walk, leg.part, 1) + weights[1] * table(ROLL.jog, leg.part, 1) + weights[2] * table(ROLL.sprint, leg.part, 1);
      leg.tip *= lerp(1, .4, march);
      leg.ahead = center * (1 - march) + stepped * (.5 - leg.part);
      leg.wide = SIDES[index] * blend(.070, .045, .030);
      const planted = leg.phase < share ? this.go * ease(0, .12, leg.part) * (1 - ease(.88, 1, leg.part)) : 0;
      sag = Math.max(sag, (height - this.#standOn(leg, leg.tip)) * planted);
    }
    // He sinks into a long stride rather than dropping into it.
    this.sag += (sag - this.sag) * settle(16);
    height -= this.sag;
    this.place.y = this.floor + height + this.dip - impact * .15;

    const shoulder = wave(0) * blend(.07, .15, .20) * this.go;
    for (let index = 0; index < 2; index++) {
      const side = SIDES[index];
      const leg = this.legs[index];
      this.#standOn(leg, leg.tip);
      // The curves carry the foot through the air, and hand it over to the ground.
      const angle = joint => THREE.MathUtils.degToRad(blend(around(CURVES.walk[joint], leg.phase), around(CURVES.jog[joint], leg.phase), around(CURVES.sprint[joint], leg.phase)));
      const small = lerp(ease(0, 1.1, pace) * .5 + .5, .55, march);
      const thigh = angle('hip') * small;
      const shin = thigh - Math.max(.05, angle('knee') * small);
      const air = 1 - leg.down;
      leg.tilt = lerp(leg.tilt, shin + angle('ankle'), air);
      leg.front = lerp(leg.front, THIGH * Math.sin(thigh) + SHIN * Math.sin(shin), air);
      leg.up = lerp(leg.up, height + HIP.y - THIGH * Math.cos(thigh) - SHIN * Math.cos(shin), air);
      const clear = Math.max(ANKLE - BALL.below - BALL.ahead * Math.sin(leg.tilt) + BALL.below * Math.cos(leg.tilt),
        -HEEL * Math.sin(leg.tilt) + ANKLE * Math.cos(leg.tilt));
      leg.up = Math.max(leg.up, clear + .03 * Math.min(1, air * 4));
      this.#solve(leg, side, pitchPelvis);
      leg.toes = lerp(leg.toes, -.12, air);

      const still = this.still[index];
      still.ahead = index ? -.045 : .040;
      still.wide = side * .115;
      this.#standOn(still, 0);
      this.#solve(still, side, pitchPelvis);

      const pose = legs[index];
      const go = this.go;
      pose.thigh.rotation.set(lerp(still.thigh, leg.thigh, go), side * -.10 * rest, lerp(still.roll, leg.roll, go));
      pose.calf.rotation.set(-lerp(still.knee, leg.knee, go), 0, 0);
      pose.foot.rotation.set(lerp(still.foot, leg.foot, go), 0, lerp(-still.roll - listPelvis, (-leg.roll - listPelvis) * leg.down, go));
      extra.toes[index].rotation.set(leg.toes * go, 0, 0);

      // Arms swing against the legs, and mostly behind him.
      const ahead = -Math.cos(TAU * leg.phase - .12);
      const swinging = go * lerp(ease(0, 1.2, pace), .35, march);
      const arm = chaseArms[index];
      arm.upper.rotation.set(
        lerp(.05 + breath * .012, blend(.02, -.14, -.13) + ahead * blend(.34, .46, .84), swinging) + impact * .8,
        side * lerp(.10, -blend(.05, .30, .22) - Math.max(0, ahead) * blend(.05, .22, .20), swinging),
        side * (lerp(.10 + breath * .010, blend(.09, .17, .15), swinging) + impact * .30),
      );
      arm.fore.rotation.set(clamp(lerp(.24 + index * .05, blend(.30, 1.42, 1.58) + ahead * blend(.14, .14, .34), swinging) + impact * .3, .05, 1.95), 0, 0);
      extra.hands[index].rotation.set(lerp(-.05, blend(.02, .04, 0) - ahead * .10, swinging), 0, side * .05 * rest);
      extra.clavicles[index].rotation.set(0, side * ahead * -.05 * go, side * blend(0, .02, .05) * go);
    }

    // His shoulders answer his hips, and his head stays level and looks where the camera does.
    torso.rotation.set(-lean * .36 + breath * .008 * rest, (shoulder - yawPelvis) * .5, -listPelvis * .62 + this.bend * -.10);
    extra.chest.rotation.set(-lean * .22 + breath * .014 * rest, (shoulder - yawPelvis) * .5, -listPelvis * .30);
    const wander = (Math.sin(time * .53) * .16 + Math.sin(time * .23 + 1.4) * .12) * rest;
    const glance = clamp(-wrap(heading - this.facing), -1.15, 1.15) * (moving ? .55 : .85) + wander - shoulder;
    const nod = lean * .86 + clamp(pitch, -.7, .5) * .45;
    extra.neck.rotation.set(nod * .45, glance * .42, 0);
    head.rotation.set(nod * .5, glance * .58, this.bend * .55);

    this.place.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -wrap(this.facing - heading));
    this.turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -wrap(this.facing - heading));
    body.position.copy(this.place);
    body.quaternion.copy(this.turn).multiply(this.pelvis);

    if (this.fade < 1) {
      const mix = ease(0, 1, this.fade);
      body.position.lerpVectors(this.fromPlace, this.place, mix);
      body.quaternion.copy(this.fromTurn).slerp(this.turn.multiply(this.pelvis), mix);
      for (const node of this.joints) {
        const [x, y, z] = this.from.get(node);
        node.rotation.set(lerp(x, node.rotation.x, mix), lerp(y, node.rotation.y, mix), lerp(z, node.rotation.z, mix));
      }
    }
    extra.fist += (lerp(.22, blend(.30, .55, .62), this.go) - extra.fist) * settle(8);
    extra.alarm += (0 - extra.alarm) * settle(8);
    extra.strain += (weights[2] * .55 * this.go - extra.strain) * settle(4);
    return strike;
  }

  /**
   * Ankle position over a planted foot: it pivots on the heel, then on the ball.
   * Returns how high the hips may sit before the leg runs out.
   */
  #standOn(leg, tip) {
    const sin = Math.sin(tip);
    const cos = Math.cos(tip);
    if (tip > 0) {
      leg.front = leg.ahead + HEEL - HEEL * cos - ANKLE * sin;
      leg.up = -HEEL * sin + ANKLE * cos;
    } else {
      leg.front = leg.ahead + BALL.ahead - BALL.ahead * cos - BALL.below * sin;
      leg.up = ANKLE - BALL.below - BALL.ahead * sin + BALL.below * cos;
    }
    leg.tilt = tip;
    const across = Math.hypot(leg.front, Math.abs(leg.wide) - HIP.x);
    return leg.up - HIP.y + Math.sqrt(Math.max(.2, REACH ** 2 - across ** 2));
  }

  /** Two-bone leg from the hip to that ankle, knee forward. */
  #solve(leg, side, pitch) {
    const spot = this.spot.set(leg.wide, this.floor + leg.up, -leg.front).sub(this.place)
      .applyQuaternion(this.inverse.copy(this.pelvis).invert());
    spot.x -= side * HIP.x;
    spot.y -= HIP.y;
    spot.z -= HIP.z;
    // Ease into a straight leg, or the knee would snap the last few degrees.
    const reach = spot.length();
    const length = clamp(reach > REACH - .03 ? REACH - .03 + .03 * Math.tanh((reach - REACH + .03) / .03) : reach, .3, REACH);
    const knee = Math.PI - Math.acos(clamp((THIGH ** 2 + SHIN ** 2 - length ** 2) / (2 * THIGH * SHIN), -1, 1));
    const lead = Math.acos(clamp((THIGH ** 2 + length ** 2 - SHIN ** 2) / (2 * THIGH * length), -1, 1));
    leg.thigh = Math.atan2(-spot.z, -spot.y) + lead;
    leg.roll = Math.asin(clamp(spot.x / length, -1, 1));
    leg.knee = knee;
    leg.foot = leg.tilt - pitch - leg.thigh + knee;
    leg.toes = Math.max(0, -leg.tilt);
  }
}
