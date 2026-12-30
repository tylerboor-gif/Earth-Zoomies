const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (start, end, value) => {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
};

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * The way his body faces. At speed he lies along his line of travel. Slow, he
 * faces where he is steering, so sidestepping or backing up never spins him.
 */
export class BodyHeading {
  constructor() { this.reset(); }

  reset() { this.value = null; }

  follow(flight, dt) {
    const { mode, heading } = flight;
    let goal = heading;
    if (mode === 'crash') goal = flight.crashHeading ?? heading;
    else if (mode === 'flight') {
      const steering = flight.steeringHeading ?? heading;
      const drift = wrap((flight.travelHeading ?? steering) - steering);
      goal = steering + (Math.abs(drift) < 2 ? drift : 0) * ease(6, 30, flight.groundSpeed ?? 0);
    } else if (mode === 'chute') goal = flight.steeringHeading ?? heading;
    else if (mode === 'drop') goal = flight.travelHeading ?? heading;
    // Landing, taking off and glancing off a wall all change the goal in one frame. He takes a moment.
    this.value = this.value === null ? goal : this.value + wrap(goal - this.value) * (1 - Math.exp(-dt * 11));
    return this.value;
  }
}

/** Under his parachute the camera falls back to take in the whole canopy, and comes close again for the landing. */
export function parachuteFraming({ chute, altitude, ground }) {
  const wide = ease(.1, 1, chute) * lerp(.42, 1, ease(2, 30, altitude - ground));
  return { pivot: lerp(1.1, 4.1, wide), distance: lerp(5.6, 14.5, wide), shoulder: lerp(.34, 0, wide), rise: .25 };
}

/** Carries the camera's framing over from one kind of move to the next instead of cutting. */
export class FramingHandoff {
  constructor() { this.reset(); }

  reset() {
    this.kind = null;
    this.last = null;
    this.left = null;
    this.age = 0;
  }

  settle(kind, framing, dt) {
    const keys = Object.keys(framing);
    if (this.last && kind !== this.kind) {
      this.left = Object.fromEntries(keys.map(key => [key, this.last[key] - framing[key]]));
      this.age = 0;
    }
    this.kind = kind;
    this.last = framing;
    if (this.left) {
      // Starts from rest as well as ending at rest.
      this.age += dt;
      const fade = (1 + 8 * this.age) * Math.exp(-8 * this.age);
      for (const key of keys) framing[key] += this.left[key] * fade;
      if (fade < .001) this.left = null;
    }
    return framing;
  }
}

/**
 * Chase framing for flight. It sits close and level while he finds his feet,
 * climbs above his back as he flattens out, falls behind when he surges, and
 * catches up again.
 */
export class ChaseCamera {
  constructor() { this.reset(); }

  reset() {
    this.surge = 0;
    this.swing = 0;
    this.heave = 0;
    this.water = 0;
    this.climb = null;
    this.lag = 0;
    this.wasBoosting = false;
    this.lastBoom = null;
  }

  /** @returns {{ distance: number, height: number, tilt: number, shoulder: number, rush: number, pivot: number, roll: number }} */
  frame(flight, dt, verticalFov = 45, motion = true) {
    const { speed } = flight;
    if (this.lastBoom === null) this.lastBoom = flight.boomCount;
    if (motion && flight.boosting && !this.wasBoosting) this.surge = Math.max(this.surge, lerp(.12, .75, ease(20, 300, speed)));
    if (motion && flight.boomCount !== this.lastBoom) this.surge = 1.5;
    this.wasBoosting = flight.boosting;
    this.lastBoom = flight.boomCount;
    this.surge *= Math.exp(-dt * 1.7);
    const pull = motion ? clamp((flight.acceleration || 0) / 160, -.4, .38) + this.surge : 0;
    this.lag += (pull - this.lag) * (1 - Math.exp(-dt * 4.5));

    // The camera has weight too: he slides across the frame in a turn and up it as he climbs.
    const settle = rate => 1 - Math.exp(-dt * rate);
    const turning = clamp((flight.turnRate || 0) * ease(10, 120, speed), -1.2, 1.2);
    this.swing += (turning * .62 - this.swing) * settle(3.2);
    const climbing = flight.verticalSpeed || 0;
    this.climb ??= climbing;
    this.climb += (climbing - this.climb) * settle(2.2);
    this.heave += (clamp((climbing - this.climb) * .016, -.55, .55) - this.heave) * settle(7);

    // Close to the ground, speed should be frightening.
    const clearance = Math.max(0, (flight.altitude ?? Infinity) - (flight.ground ?? 0));
    const rush = motion ? ease(30, 190, speed) * (1 - ease(8, 110, clearance)) : 0;

    const fast = ease(55, 260, speed);
    // Over water the camera rises to look down into the dish he presses into it.
    const water = flight.overWater ? (1 - ease(2, 14, clearance)) * (1 - ease(20, 90, speed) * .6) : 0;
    this.water += (water - this.water) * settle(1.6);
    // Hold his size on screen as the lens widens.
    const lens = clamp(Math.tan(22.5 * Math.PI / 180) / Math.tan(verticalFov * Math.PI / 360), .62, 1.3);
    return {
      distance: (lerp(4.6, 3.8, fast) + this.lag * 1.35) * lerp(1, lens, .85) + (flight.braking ? .45 : 0) + this.water * 1.5,
      height: lerp(.30, 1.00, fast) - rush * .34 - this.heave + this.water * .12,
      tilt: this.water * .36,
      shoulder: lerp(.34, .12, fast) - this.swing,
      rush,
      pivot: lerp(1.08, 1.02, fast),
      roll: lerp(.42, .72, fast),
    };
  }
}
