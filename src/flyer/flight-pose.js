import * as THREE from 'three';

// The flying pose: a nervous beginner at walking pace who settles into a clean
// line as he speeds up. Every joint is a spring. Low confidence means a loose,
// underdamped body that overshoots and grabs for balance; high confidence
// means a tight one. None of this touches the controls.

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ease = (start, end, value) => THREE.MathUtils.smoothstep(value, start, end);
const TAU = Math.PI * 2;
const SIDES = [-1, 1];
const LEAD = 1; // the arm that punches ahead

class Spring {
  constructor(value = 0) { this.x = value; this.v = 0; }

  /** Frequency in hertz; damping 1 settles without overshoot. */
  to(target, dt, frequency, damping) {
    const w = TAU * frequency;
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.v += (w * w * (target - this.x) - 2 * damping * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

const mix = (weights, values) => {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i] * values[i];
  return total;
};

export class FlightPose {
  constructor(suit) {
    this.suit = suit;
    this.springs = new Map();
    this.age = 0;
    this.practice = 0;
    this.nextSlip = .9;
    this.paddle = 0;
    this.flare = 0;
    this.tilt = new Spring();
    this.roll = new Spring();
    this.yaw = new Spring();
    this.offset = [new Spring(), new Spring(), new Spring()];
    this.quaternions = [0, 1, 2, 3].map(() => new THREE.Quaternion());
    this.euler = new THREE.Euler();
    this.confidence = 0;
    this.active = false;
  }

  /** Take over from whichever pose came before, without a pop. */
  begin(fromGround) {
    const { body } = this.suit;
    this.springs.clear();
    this.euler.setFromQuaternion(body.quaternion, 'YXZ');
    this.tilt = new Spring(this.euler.x);
    this.roll = new Spring(this.euler.z);
    this.yaw = new Spring(this.euler.y);
    this.offset = [body.position.x, body.position.y, body.position.z].map(value => new Spring(value));
    this.age = fromGround ? 0 : .6;
    // Every takeoff teaches him something.
    if (fromGround) this.practice = Math.min(1, this.practice + .12);
    this.nextSlip = .55;
    this.active = true;
  }

  end() { this.active = false; }

  joint(node, axis, target, dt, frequency, damping, low = -Infinity, high = Infinity) {
    const key = `${node.id}${axis}`;
    let spring = this.springs.get(key);
    if (!spring) this.springs.set(key, spring = new Spring(node.rotation[axis]));
    spring.to(target, dt, frequency, damping);
    if (spring.x < low || spring.x > high) {
      spring.x = clamp(spring.x, low, high);
      spring.v *= -.2;
    }
    node.rotation[axis] = spring.x;
  }

  update(dt, time, state) {
    const { speed, travelPitch, verticalSpeed, acceleration, turnRate, bank, braking, boosting, liftInput, mach, firstFlight, height = Infinity } = state;
    if (!this.active) this.begin(firstFlight);
    if (dt <= 0) return;
    const { body, torso, head, chaseArms, legs, extra } = this.suit;
    this.age += dt;
    this.practice = Math.min(1, this.practice + dt / 300);

    const sure = ease(24, 150, speed);
    this.confidence += (sure - this.confidence) * (1 - Math.exp(-dt * 2.2));
    const nerve = (1 - this.confidence) * (1 - .45 * this.practice);
    const hover = 1 - ease(9, 48, speed);
    const boost = ease(190, 400, speed) * (boosting ? 1 : .55 + .45 * ease(500, 800, speed));
    const cruise = ease(62, 148, speed) * (1 - boost);
    const learn = Math.max(0, 1 - hover - boost - cruise);
    const blend = [hover, learn, cruise, boost];
    const total = hover + learn + cruise + boost;
    for (let i = 0; i < 4; i++) blend[i] /= total;
    const launch = 1 - ease(.22, .62, this.age);
    const panic = ease(.30, .55, this.age) * (1 - ease(1.0, 2.3, this.age)) * (1 - .85 * this.practice);
    // Coming down slowly he sits back and reaches for the ground with his feet.
    this.flare += ((1 - ease(1.5, 9, height)) * ease(1, 4, -verticalSpeed) * (1 - ease(30, 60, speed)) - this.flare) * (1 - Math.exp(-dt * 7));
    const brake = Math.max(braking ? clamp(speed / 40, 0, 1) : 0, this.flare * .62);

    // He loses his balance now and then, then overcorrects the other way.
    this.nextSlip -= dt;
    if (this.nextSlip <= 0) {
      const side = Math.random() < .5 ? -1 : 1;
      const size = nerve * (.65 + Math.random() * .7);
      this.roll.v += side * size * 4.6;
      this.tilt.v += (Math.random() - .35) * size * 4.2;
      this.yaw.v -= side * size * 1.6;
      this.offset[1].v -= size * .55;
      this.nextSlip = lerp(1.5, 3.4, this.confidence) + Math.random() * 1.7;
    }

    const loose = lerp(1.0, .24, nerve);
    const drift = nerve * (.5 * Math.sin(time * 1.31) + .32 * Math.sin(time * 2.17 + 1.3) + .18 * Math.sin(time * 3.7 + .4));
    const sway = nerve * (.6 * Math.sin(time * 1.03 + 2) + .4 * Math.sin(time * 2.63));
    const buffet = (blend[3] * .5 + Math.exp(-(((mach - .97) / .09) ** 2)) * 1.5) * (Math.sin(time * 71) * .6 + Math.sin(time * 113 + 1) * .4);

    // Attitude: lean into acceleration, lie along the line of flight at speed.
    const push = clamp(acceleration / 70, -1, 1);
    const along = clamp(travelPitch, -1.35, 1.35);
    const lean = mix(blend, [-.10 - push * .30, -.70 - push * .16, -1.30, -1.50]);
    const follow = mix(blend, [.10, .55, .96, 1]);
    const tiltGoal = lerp(lean + sway * .16 + panic * .22 * Math.sin(this.age * 9), .42, brake) + launch * .10;
    const pathPitch = along * follow * (1 - brake * .7);
    this.tilt.to(tiltGoal, dt, lerp(1.15, 2.5, this.confidence), lerp(.30, .92, 1 - nerve));
    const carve = clamp(bank * lerp(.8, 1.75, this.confidence) + turnRate * lerp(.20, .55, this.confidence), -1.25, 1.25);
    this.roll.to(-carve + drift * .30 + panic * .35 * Math.sin(this.age * 7.3), dt, lerp(1.0, 2.1, this.confidence), lerp(.22, .85, 1 - nerve));
    this.roll.x = clamp(this.roll.x, -1.5, 1.5);
    this.yaw.to(-turnRate * .10 + sway * .22, dt, 1.2, lerp(.35, .95, this.confidence));

    const [yawTurn, pathTurn, rollTurn, leanTurn] = this.quaternions;
    yawTurn.setFromEuler(this.euler.set(0, this.yaw.x, 0, 'XYZ'));
    pathTurn.setFromEuler(this.euler.set(pathPitch, 0, 0, 'XYZ'));
    rollTurn.setFromEuler(this.euler.set(0, 0, this.roll.x + buffet * .012, 'XYZ'));
    leanTurn.setFromEuler(this.euler.set(this.tilt.x + buffet * .008, 0, 0, 'XYZ'));
    body.quaternion.copy(yawTurn).multiply(pathTurn).multiply(rollTurn).multiply(leanTurn);

    const bob = nerve * (Math.sin(time * 2.3) * .055 + Math.sin(time * 3.9 + 1) * .025);
    const place = [
      drift * .16 - carve * .10,
      mix(blend, [-.27, -.24, -.16, -.14]) + bob - brake * .03 + buffet * .006,
      -push * (.10 + this.confidence * .20) + brake * .12,
    ];
    place.forEach((goal, axis) => this.offset[axis].to(goal, dt, lerp(1.3, 1.9, this.confidence), lerp(.45, .95, this.confidence)));
    body.position.set(this.offset[0].x, this.offset[1].x, this.offset[2].x);

    // How badly he is off balance drives how hard the arms and legs work.
    const wobble = clamp((Math.abs(this.roll.v) * .34 + Math.abs(this.tilt.v) * .30 + Math.abs(this.roll.x + carve) * .8) * nerve + panic * .9, 0, 1.2);
    this.paddle += dt * (3.0 + wobble * 9 + Math.abs(liftInput) * nerve * 3);
    const spine = lerp(1.6, 3.0, this.confidence);
    const tight = lerp(.42, .95, 1 - nerve);

    const arch = mix(blend, [.02, .10, .10, .15]) + brake * -.20;
    this.joint(torso, 'x', arch - push * .08 * hover, dt, spine, tight, -.6, .5);
    this.joint(torso, 'y', -carve * .14 + sway * .12, dt, spine, tight, -.5, .5);
    this.joint(torso, 'z', -this.roll.x * .16 * nerve, dt, spine, tight, -.4, .4);
    this.joint(extra.chest, 'x', arch * .9, dt, spine, tight, -.4, .4);
    this.joint(extra.chest, 'y', blend[3] * -.14 - carve * .10, dt, spine, tight, -.4, .4);
    this.joint(extra.chest, 'z', -this.roll.x * .12 * nerve, dt, spine, tight, -.3, .3);

    // Eyes stay on the horizon ahead whatever the body does.
    const gaze = clamp(-this.tilt.x - arch * 1.9 + brake * .1, -.45, 1.22);
    const level = clamp(-this.roll.x * .55, -.5, .5);
    const glance = hover * nerve * Math.sin(time * .9 + Math.sin(time * .43) * 2) * .30 - carve * .22;
    // A beginner keeps checking the ground.
    const peek = nerve * (1 - blend[3]) * Math.max(0, Math.sin(time * .61 + 1)) ** 4 * .55;
    this.joint(extra.neck, 'x', (gaze - peek) * .40, dt, 2.4, .8, -.5, .6);
    this.joint(head, 'x', (gaze - peek) * .56, dt, 2.4, .8, -.6, .8);
    this.joint(head, 'y', glance, dt, 1.9, .8, -.8, .8);
    this.joint(head, 'z', level * lerp(1, .3, this.confidence), dt, 2.2, .7, -.5, .5);

    for (let index = 0; index < 2; index++) {
      const side = SIDES[index];
      const arm = chaseArms[index];
      const leg = legs[index];
      const lead = index === LEAD;
      const stroke = this.paddle + index * 2.2;
      // The arm on the falling side shoots out first.
      const dropping = clamp(-side * this.roll.x * 1.3 - side * this.roll.v * .22, -1, 1) * nerve;
      const climb = Math.max(0, liftInput) * (1 - blend[3]);
      const punch = lead ? 1 : 0;

      let armX = mix(blend, [.20 + index * .10, .34 - index * .12, -.42, punch ? 2.98 : -.16]);
      let armY = mix(blend, [-side * .18, 0, side * .30, punch ? side * .05 : -side * .15]);
      let spread = mix(blend, [.52, 1.12, .34 + Math.abs(carve) * .12, punch ? .10 : .20]);
      let elbow = mix(blend, [.52, .30, .14, punch ? .06 : .52]);
      armX += wobble * Math.sin(stroke) * .75 + dropping * .20;
      spread += dropping * .55 + wobble * (.38 + .30 * Math.cos(stroke));
      elbow += wobble * .30 * (1 + Math.sin(stroke + 1));
      // Trim the arms against the turn, like flaps.
      armX -= side * carve * .30 * blend[2];
      spread += Math.max(0, side * carve) * .55 * (blend[2] + blend[3] * (1 - punch) * .6);
      if (climb && punch) {
        const reach = climb * (blend[0] + blend[1]) * (1 - wobble * .5) * .75;
        armX = lerp(armX, 2.75, reach);
        spread = lerp(spread, .10, reach);
        elbow = lerp(elbow, .18, reach);
      }
      armX = lerp(armX, 1.02, brake);
      spread = lerp(spread, .78, brake);
      elbow = lerp(elbow, .38, brake);
      const leap = launch * (1 - brake);
      armX = lerp(armX, punch ? 2.9 : -.45, leap);
      spread = lerp(spread, punch ? .08 : .30, leap);
      elbow = lerp(elbow, punch ? .06 : .25, leap);

      const armRate = lerp(1.9, 2.7, this.confidence) + wobble * 1.6 + leap * 3;
      const armDamping = lerp(.45, .88, 1 - nerve);
      this.joint(arm.upper, 'x', armX, dt, armRate, armDamping, -.75, 3.1);
      this.joint(arm.upper, 'y', armY, dt, armRate, .9, -.7, .7);
      this.joint(arm.upper, 'z', side * spread, dt, armRate, armDamping, side < 0 ? -1.75 : -.05, side < 0 ? .05 : 1.75);
      this.joint(arm.fore, 'x', elbow, dt, armRate * 1.15, armDamping, .03, 1.9);
      const raised = Math.max(0, arm.upper.rotation.x - 1.2) * .16 + Math.max(0, spread - .7) * .22;
      this.joint(extra.clavicles[index], 'z', side * raised, dt, 2.6, .9, -.45, .45);
      // Hands trail the forearms: palms push on the air until they make fists.
      const hand = extra.hands[index];
      this.joint(hand, 'x', mix(blend, [-.18, -.12, -.10, 0]) - brake * .65 + wobble * .4 * Math.sin(stroke * 1.3), dt, 2.6, .55, -.9, .6);
      this.joint(hand, 'z', side * mix(blend, [.32, .20, .04, 0]) * (1 - brake), dt, 2.6, .55, -.6, .6);

      const kick = Math.sin(this.paddle * .8 + index * Math.PI);
      const treading = (blend[0] * .22 + blend[1] * .30) * (nerve * .8 + .2) + wobble * .32;
      const flutterKick = blend[2] * .035 * Math.sin(time * 5.1 + index * 2.6) + buffet * .010;
      let thigh = mix(blend, [index ? .02 : .38, index ? -.12 : .22, index ? -.05 : .07, index ? -.06 : -.02]) + kick * treading + flutterKick;
      let knee = mix(blend, [index ? -.30 : -.85, index ? -.46 : -.74, index ? -.10 : -.32, index ? -.05 : -.09])
        - Math.max(0, -kick) * treading * .9;
      let straddle = mix(blend, [.09, .13, .035, .012]) + Math.abs(this.roll.x) * nerve * .22 + wobble * .10;
      thigh = lerp(thigh, .92 - index * .16, brake);
      knee = lerp(knee, -.42 - index * .22, brake);
      straddle = lerp(straddle, .13, brake);
      thigh = lerp(thigh, index ? -.16 : .50, leap);
      knee = lerp(knee, index ? -.10 : -.95, leap);

      const legRate = lerp(1.5, 2.5, this.confidence) + wobble * .9 + leap * 2.5;
      const legDamping = lerp(.42, .85, 1 - nerve);
      // Legs swing out behind a turn.
      const trail = carve * .16 * (blend[1] + blend[2]);
      this.joint(leg.thigh, 'x', thigh, dt, legRate, legDamping, -.42, 1.25);
      this.joint(leg.thigh, 'y', side * hover * .06, dt, legRate, .9, -.4, .4);
      this.joint(leg.thigh, 'z', side * straddle + trail, dt, legRate, legDamping, side < 0 ? -.55 : -.16, side < 0 ? .16 : .55);
      // A leg kicked out behind stays fairly straight, or his heel comes up past his hips.
      const bend = -1.0 - Math.max(0, leg.thigh.rotation.x) * .8;
      this.joint(leg.calf, 'x', Math.max(knee, bend + .1), dt, legRate * 1.1, legDamping, bend, -.02);
      this.joint(leg.foot, 'x', mix(blend, [-.45, -.50, -.82, -.95]) * (1 - brake) + brake * .28 + kick * treading * .4, dt, 2.6, .7, -1.05, .5);
      this.joint(leg.foot, 'z', 0, dt, 2.6, .8, -.4, .4);
      this.joint(extra.toes[index], 'x', (blend[2] + blend[3]) * -.25, dt, 2.6, .9, -.4, .3);
    }
    const grip = clamp(mix(blend, [.18, .10, .78, 1]) + launch * .9 - wobble * .5, 0, 1) * (1 - brake);
    extra.alarm += (clamp(wobble * .8 * nerve + panic * .9 + launch * nerve * .7, 0, 1) - extra.alarm) * (1 - Math.exp(-dt * 7));
    extra.strain += (clamp(blend[3] * .85 + brake * .6 + Math.abs(carve) * .35, 0, 1) - extra.strain) * (1 - Math.exp(-dt * 5));
    extra.fist += (grip - extra.fist) * (1 - Math.exp(-dt * 9));
  }
}
