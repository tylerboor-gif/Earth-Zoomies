// A sonic boom as heard close by: two hard pressure cracks from the bow and
// tail shocks, a chest-level thump, then thunder rolling away across the land.

const TAU = Math.PI * 2;

/** @returns {Float32Array} mono samples, peak near 1 */
export function sonicBoom(rate, seconds = 3.4) {
  const samples = new Float32Array(Math.round(rate * seconds));
  const gap = .118;
  const cracks = [[.004, 1], [.004 + gap, .82]];
  const echoes = [[.36, .30, .05], [.71, .22, .09], [1.18, .15, .14], [1.80, .09, .2]];
  let low = 0;
  let mid = 0;
  let deep = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const white = Math.random() * 2 - 1;
    low += (white - low) * .020;
    mid += (white - mid) * .16;
    deep += (low - deep) * .012;
    let value = 0;
    for (const [at, level] of cracks) {
      const u = t - at;
      if (u < 0) continue;
      // Near-instant rise, then the pressure sags below ambient.
      value += level * (Math.exp(-u * 210) - .42 * Math.exp(-u * 34) * (1 - Math.exp(-u * 160))) * 1.15;
      value += level * mid * 1.5 * Math.exp(-u * 48);
      value += level * Math.sin(TAU * (34 * u + 5.2 * (1 - Math.exp(-u * 17)))) * Math.exp(-u * 8.5) * .85;
    }
    for (const [at, level, spread] of echoes) {
      const u = t - at;
      if (u > 0) value += level * low * 11 * (1 - Math.exp(-u / spread * 3)) * Math.exp(-u * 3.1);
    }
    const roll = (1 - Math.exp(-Math.max(0, t - .1) * 9)) * Math.exp(-t * 1.25);
    value += (low * 3.2 + deep * 16) * roll * (.75 + .25 * Math.sin(t * 9.1) * Math.sin(t * 5.3 + 1));
    samples[i] = Math.tanh(value * 1.25) * Math.min(1, (seconds - t) * 3);
  }
  return samples;
}

/** The Mach 3 surge: no crack, just a deep swell of air giving way. */
export function hypersonicSurge(rate, seconds = 2.2) {
  const samples = new Float32Array(Math.round(rate * seconds));
  let low = 0;
  let mid = 0;
  let phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const white = Math.random() * 2 - 1;
    low += (white - low) * .03;
    mid += (white - mid) * (.05 + .22 * Math.exp(-((t - .32) ** 2) * 14));
    phase += (30 + 34 * Math.exp(-t * 2.4)) / rate;
    const swell = (1 - Math.exp(-t * 9)) * Math.exp(-t * 2.1);
    samples[i] = Math.tanh((Math.sin(phase * TAU) * .9 + low * 5 + mid * 1.1) * swell * 1.5) * Math.min(1, (seconds - t) * 4);
  }
  return samples;
}
