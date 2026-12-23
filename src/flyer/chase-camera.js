const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (start, end, value) => {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Chase framing for flight. It sits close and level while he finds his feet,
 * climbs above his back as he flattens out, falls behind when he surges, and
 * catches up again.
 */
export class ChaseCamera {
  constructor() { this.reset(); }

  reset() {
    this.surge = 0;
    this.lag = 0;
    this.wasBoosting = false;
    this.lastBoom = null;
  }

  /** @returns {{ distance: number, height: number, shoulder: number, pivot: number, roll: number }} */
  frame(flight, dt, verticalFov = 45, motion = true) {
    const { speed } = flight;
    if (this.lastBoom === null) this.lastBoom = flight.boomCount;
    if (motion && flight.boosting && !this.wasBoosting) this.surge = Math.max(this.surge, .75);
    if (motion && flight.boomCount !== this.lastBoom) this.surge = 1.5;
    this.wasBoosting = flight.boosting;
    this.lastBoom = flight.boomCount;
    this.surge *= Math.exp(-dt * 1.7);
    const pull = motion ? clamp((flight.acceleration || 0) / 110, -.45, .8) + this.surge : 0;
    this.lag += (pull - this.lag) * (1 - Math.exp(-dt * 4.5));

    const fast = ease(55, 260, speed);
    // Hold his size on screen as the lens widens.
    const lens = clamp(Math.tan(22.5 * Math.PI / 180) / Math.tan(verticalFov * Math.PI / 360), .62, 1.3);
    return {
      distance: (lerp(4.6, 3.8, fast) + this.lag * 1.35) * lerp(1, lens, .85) + (flight.braking ? .45 : 0),
      height: lerp(.30, 1.28, fast),
      shoulder: lerp(.34, .12, fast),
      pivot: lerp(1.08, 1.02, fast),
      roll: lerp(.42, .72, fast),
    };
  }
}
