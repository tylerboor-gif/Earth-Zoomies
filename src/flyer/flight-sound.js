import { hypersonicSurge, sonicBoom } from './boom-sound.js';

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (from, to, share) => from + (to - from) * share;
const ease = (start, end, value) => {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
};

// Every sound is made here in code, so there are no recordings to credit. The browser converts the rate.
const RATE = 44100;

function render(rate, seconds, sample) {
  const samples = new Float32Array(Math.round(rate * seconds));
  for (let index = 0; index < samples.length; index++) samples[index] = sample(index / rate);
  return samples;
}

function strikeEnvelope(time, rise, decay) {
  return (1 - Math.exp(-Math.max(0, time) * rise)) * Math.exp(-Math.max(0, time) * decay);
}

function groundThud(rate) {
  let rumble = 0;
  let previousNoise = 0;
  return render(rate, .43, t => {
    const noise = Math.random() * 2 - 1;
    rumble = rumble * .89 + noise * .11;
    const grit = noise - previousNoise;
    previousNoise = noise;
    const weight = Math.sin(t * TAU * (45 + 35 * Math.exp(-t * 25))) * strikeEnvelope(t, 550, 19) * .78;
    const smack = (rumble * .85 + grit * .11) * strikeEnvelope(t, 1550, 44);
    const scrape = (rumble * .7 + noise * .08) * strikeEnvelope(t - .045, 92, 26);
    return Math.tanh((weight + smack + scrape) * 1.7) * (1 - ease(.35, .43, t));
  });
}

function oof(rate) {
  let phase = 0;
  let previousNoise = 0;
  const resonance = (frequency, center, width) => 1 / (1 + ((frequency - center) / width) ** 2);
  return render(rate, .34, t => {
    // A pitch drop and moving vowel resonances make a short voiced exhale.
    const frequency = 97 + 45 * Math.exp(-t * 9) + 11 * Math.sin(t * 41) * Math.exp(-t * 18);
    phase += frequency * TAU / rate;
    const vowelEnd = ease(.12, .24, t);
    let voice = 0;
    for (let number = 1; number <= 19; number++) {
      const harmonic = number * frequency;
      const mouth = resonance(harmonic, 367 + vowelEnd * 102, 95)
        + .58 * resonance(harmonic, 860 + vowelEnd * 175, 134)
        + .20 * resonance(harmonic, 2240, 230);
      voice += Math.sin(phase * number + number * .24) * mouth / number ** .84;
    }
    const noise = Math.random() * 2 - 1;
    const breath = (noise - previousNoise * .72) * strikeEnvelope(t - .137, 90, 19);
    previousNoise = noise;
    const vowel = voice * strikeEnvelope(t, 93, 6.4) * (1 - vowelEnd);
    return Math.tanh(vowel * 2.6 + breath * .32) * (1 - ease(.28, .34, t));
  });
}

function wilhelmScream(rate) {
  let phase = 0;
  let prevNoise = 0;
  const resonance = (frequency, center, width) => 1 / (1 + ((frequency - center) / width) ** 2);
  return render(rate, 1.12, t => {
    // Classic 3-stage Wilhelm scream pitch contour:
    // sharp leap ("AAH!") -> strained high falsetto with frantic hitch -> dramatic plunging ("—AAUGH!")
    let pitch;
    if (t < 0.13) {
      const u = t / 0.13;
      pitch = 315 + 285 * (1 - (1 - u) * (1 - u));
    } else if (t < 0.44) {
      const u = (t - 0.13) / 0.31;
      const hitch = -54 * Math.exp(-Math.pow((t - 0.25) / 0.032, 2));
      pitch = 600 - 38 * u + hitch + Math.sin(t * TAU * 27) * 16;
    } else {
      const u = clamp((t - 0.44) / 0.62, 0, 1);
      pitch = 562 * Math.exp(-u * 1.18) + 32 * Math.sin(t * TAU * 19) * (1 - u);
    }
    const tremor = 1 + Math.sin(t * TAU * 34) * 0.022;
    const freq = Math.max(135, pitch * tremor);
    phase += freq * TAU / rate;

    // Vowel shifts from wide open panic "AA" -> strained "AE" -> falling "AW/UH"
    const fallBlend = ease(0.42, 0.96, t);
    const f1 = lerp(790, 510, fallBlend);
    const f2 = lerp(1380, 910, fallBlend);
    const f3 = lerp(2780, 2320, fallBlend);

    let voice = 0;
    for (let h = 1; h <= 16; h++) {
      const harm = h * freq;
      const formant = resonance(harm, f1, 130)
        + 0.78 * resonance(harm, f2, 185)
        + 0.42 * resonance(harm, f3, 290);
      // Slight odd-harmonic grit for classic vintage film-mic scream clipping
      const weight = (h % 2 === 1 ? 1.12 : 0.88) / Math.pow(h, 0.74);
      voice += Math.sin(phase * h + h * 0.31) * formant * weight;
    }

    const n = Math.random() * 2 - 1;
    const rasp = (n - prevNoise * 0.55) * (0.28 + 0.26 * ease(0.10, 0.65, t));
    prevNoise = n;

    const attack = 1 - Math.exp(-t * 68);
    const tail = 1 - ease(0.84, 1.10, t);
    const swell = 0.86 + 0.22 * Math.exp(-Math.pow((t - 0.34) / 0.16, 2));
    const env = attack * tail * swell;
    return Math.tanh((voice * 2.15 + rasp * 0.48) * env) * 0.78;
  });
}

// A slap, then the hiss of falling water over a low gulp.
function waterSplash(rate) {
  let low = 0, body = 0;
  return render(rate, 1.9, t => {
    const n = Math.random() * 2 - 1;
    low += (n - low) * (0.10 + 0.55 * Math.exp(-t * 5));
    body += (n - body) * 0.045;
    const slap = n * Math.exp(-t * 46) * 0.8;
    const rush = low * ease(0, 0.05, t) * Math.exp(-t * 2.7) * 1.25;
    const patter = n * (Math.random() < 0.035 ? 1 : 0) * ease(0.22, 0.5, t) * Math.exp(-t * 2.1) * 0.55;
    const gulp = Math.sin(TAU * (74 * t + 34 * Math.exp(-t * 9))) * Math.exp(-t * 8) * 0.75;
    return Math.tanh((slap + rush + patter + gulp + body * 2.4 * Math.exp(-t * 5)) * 1.3) * (1 - Math.exp(-t * 1500)) * (1 - ease(1.5, 1.9, t));
  });
}

function splatPop(rate) {
  let squelch = 0;
  return render(rate, 0.30, t => {
    const n = Math.random() * 2 - 1;
    squelch = squelch * 0.78 + n * 0.22;
    const popFreq = 165 + 480 * Math.exp(-t * 36) + 210 * Math.exp(-Math.max(0, t - 0.045) * 42);
    const bubble = Math.sin(t * TAU * popFreq) * strikeEnvelope(t, 420, 24);
    const wet = squelch * (strikeEnvelope(t, 650, 32) + strikeEnvelope(t - 0.055, 520, 28) * 0.75);
    return Math.tanh((bubble * 0.85 + wet * 1.45) * 1.55) * (1 - ease(0.24, 0.30, t));
  });
}

/**
 * Wind as one channel of noise that repeats without a seam: what follows the last sample
 * is blended into the first ones, so the loop point is as smooth as the rest.
 */
export function windLoop(rate, seconds = 7, blend = 1) {
  const length = Math.round(rate * seconds);
  const overlap = Math.round(rate * blend);
  const noise = new Float32Array(length + overlap);
  let brown = 0;
  for (let index = 0; index < noise.length; index++) {
    brown = brown * .962 + (Math.random() * 2 - 1) * .052;
    noise[index] = brown * 1.85 + (Math.random() * 2 - 1) * .13;
  }
  const loop = noise.slice(0, length);
  for (let index = 0; index < overlap; index++) {
    const turn = index / overlap * Math.PI / 2;
    loop[index] = noise[index] * Math.sin(turn) + noise[length + index] * Math.cos(turn);
  }
  return loop;
}

export const RECIPES = {
  windLeft: windLoop,
  windRight: windLoop,
  scream: wilhelmScream,
  thud: groundThud,
  oof,
  splat: splatPop,
  splash: waterSplash,
  boom: sonicBoom,
  surge: hypersonicSurge,
};

const breathe = () => new Promise(resolve => setTimeout(resolve, 30));
const MOST_VOICES = 28;
const OPEN_AIR = 20000;
const UNDERWATER = 700;
// The limiter raises quiet sound 1.15 times, measured in Chromium; this takes it back.
const LIMITER_LIFT = 1 / 1.15;

export class FlightSound {
  volume = 0.52;
  context = null;
  samples = {};
  buffers = {};
  voices = 0;
  hush = 0;

  sample(name) {
    return this.samples[name] ??= RECIPES[name](RATE);
  }

  buffer(...names) {
    return this.buffers[names[0]] ??= (() => {
      const channels = names.map(name => this.sample(name));
      const buffer = this.context.createBuffer(channels.length, channels[0].length, RATE);
      channels.forEach((samples, channel) => buffer.copyToChannel(samples, channel));
      return buffer;
    })();
  }

  /** Works the sounds out one at a time behind the title screen, so no landing has to wait for its thud. */
  async prepare() {
    for (const name of Object.keys(RECIPES)) {
      if (this.samples[name]) continue;
      this.sample(name);
      await breathe();
    }
  }

  async unlock() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!this.context) this.build(new Audio());
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      // The overlays still work with browser audio disabled.
    }
  }

  /** Everything meets in `mix`, then: water over the ears, a limiter, the player's volume. */
  build(audio) {
    this.context = audio;
    const gain = value => {
      const node = audio.createGain();
      node.gain.value = value;
      return node;
    };
    const filter = (type, frequency, q = .7) => {
      const node = audio.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      return node;
    };
    this.mix = gain(1);
    this.muffle = filter('lowpass', OPEN_AIR, .5);
    // A crash can stack a dozen sounds. This keeps the sum from clipping, which is heard as crackle.
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = .001;
    limiter.release.value = .18;
    this.master = gain(0);
    this.mix.connect(this.muffle).connect(limiter).connect(gain(LIMITER_LIFT)).connect(this.master).connect(audio.destination);

    this.source = audio.createBufferSource();
    this.source.buffer = this.buffer('windLeft', 'windRight');
    this.source.loop = true;
    // Slow, uneven gusts that run by themselves on the audio thread.
    const gusts = gain(1);
    for (const [frequency, depth] of [[.13, .10], [.37, .06]]) {
      const swing = audio.createOscillator();
      swing.frequency.value = frequency;
      swing.connect(gain(depth)).connect(gusts.gain);
      swing.start();
    }
    this.windFilter = filter('lowpass', 320, 1);
    this.windGain = gain(0);
    this.source.connect(this.windFilter).connect(gusts).connect(this.windGain).connect(this.mix);
    this.rushFilter = filter('bandpass', 1500, .8);
    this.rushGain = gain(0);
    this.source.connect(this.rushFilter).connect(this.rushGain).connect(this.mix);
    this.waterFilter = filter('bandpass', 1370, .6);
    this.waterGain = gain(0);
    this.source.connect(this.waterFilter).connect(this.waterGain).connect(this.mix);
    this.source.start();
  }

  /** Slides a dial toward a value. Asking again for much the same value costs nothing. */
  glide(name, dial, value, seconds) {
    const last = (this.dials ??= {})[name];
    if (last && last.seconds === seconds && Math.abs(value - last.value) <= Math.abs(last.value) * .004) return;
    this.dials[name] = { value, seconds };
    dial.setTargetAtTime(value, this.context.currentTime, seconds);
  }

  /** Quiet within a tenth of a second, without a click. */
  mute() {
    if (this.context) this.glide('master', this.master.gain, 0, .035);
  }

  update({ flow = 0, surge = 0, air = 1, aloft = false, water = 0, submerged = false, machNorm = 0, supersonic = 0 }) {
    if (!this.context) return;
    const now = this.context.currentTime;
    this.glide('master', this.master.gain, this.volume, .05);
    this.glide('muffle', this.muffle.frequency, submerged ? UNDERWATER : OPEN_AIR, .14);
    // Past Mach 1 he leaves his own noise behind, so the roar turns low and close.
    const close = lerp(1, .36, supersonic);
    this.glide('tone', this.windFilter.frequency, (190 + flow * 2650 + surge * 1350 + machNorm * 900) * close, .14);
    // A boom takes the wind away for a heartbeat, and it swells back instead of snapping on.
    const hushed = now < this.hush;
    const pace = hushed ? .018 : now < this.hush + 1.2 ? .4 : .14;
    const breeze = aloft ? .022 : 0;
    this.glide('wind', this.windGain.gain, hushed ? 0 : (breeze + flow * .34 + surge * .18 + machNorm * .10) * air, pace);
    // The hiss of fast air past the ears comes in late and rises in pitch with speed.
    this.glide('hiss', this.rushFilter.frequency, 1300 + flow * 2300, .2);
    this.glide('rush', this.rushGain.gain, hushed ? 0 : flow * flow * .30 * close * air, pace);
    this.glide('water', this.waterGain.gain, water * (1 - flow * .6), .32);
  }

  get audible() {
    return this.context?.state === 'running' && this.volume > 0;
  }

  play(name, amplitude, offset = 0, rate = 1) {
    if (this.voices >= MOST_VOICES) return;
    const audio = this.context;
    const source = audio.createBufferSource();
    source.buffer = this.buffer(name);
    source.playbackRate.value = rate;
    const gain = audio.createGain();
    gain.gain.value = amplitude;
    source.connect(gain).connect(this.mix);
    this.voices++;
    source.onended = () => {
      this.voices--;
      source.disconnect();
      gain.disconnect();
    };
    source.start(audio.currentTime + offset);
  }

  boom(strength, tier = 1) {
    if (!this.audible) return;
    if (tier >= 2) {
      this.play('surge', Math.min(1, strength * .9));
      return;
    }
    // The wind drops away for a heartbeat, then the crack lands.
    this.hush = this.context.currentTime + .34;
    this.play('boom', Math.min(1.1, strength * 1.1), .07);
  }

  hit(strength, tumble) {
    if (!this.audible) return;
    this.play('thud', .26 + strength * .64, 0, (1.12 - strength * .22) * (.96 + Math.random() * .08));
    if (tumble) {
      this.play('thud', strength * .34, .18, 1.12);
      this.play('thud', strength * .2, .36, 1.35);
    }
    if (tumble || strength >= .56) this.play('oof', .76 + strength * .22, .045, .99 - strength * .045);
  }

  bounceHit(strength) {
    if (!this.audible) return;
    this.play('thud', .24 + strength * .46, 0, .95 + Math.random() * .38);
    if (strength > .25) this.play('oof', .45 + strength * .35, .02, .92 + Math.random() * .26);
  }

  heroSlam(strength) {
    if (!this.audible) return;
    this.play('thud', .55 + strength * .45, 0, .68);
    this.boom(.55 + strength * .45);
  }

  wilhelm(strength = 1) {
    if (!this.audible) return false;
    this.play('scream', clamp(.62 * strength, .25, .88), 0, .96 + Math.random() * .08);
    return true;
  }

  splatMultiply(strength = 1) {
    if (!this.audible) return;
    this.play('splat', .56 + strength * .30, 0, .94 + Math.random() * .14);
    this.play('splat', .38 + strength * .20, .06, 1.18 + Math.random() * .18);
    // Comedic staggered chorus of mini-oofs as the 7 clones explode outward
    for (let i = 0; i < 4; i++) {
      this.play('oof', .26 + strength * .16, .04 + i * .065 + Math.random() * .03, .84 + Math.random() * .42);
    }
  }

  step(strength) {
    if (!this.audible) return;
    this.play('thud', .03 + strength * .11, 0, 2.3 + Math.random() * .35 - strength * .5);
  }

  splash(strength) {
    if (!this.audible) return;
    this.play('splash', .16 + strength * .84, 0, (1.42 - strength * .62) * (.95 + Math.random() * .1));
  }

  cloneThud(strength = .4) {
    if (!this.audible) return;
    this.play('thud', clamp(.14 + strength * .24, .08, .42), 0, 1.05 + Math.random() * .45);
  }

  dispose() {
    this.source?.stop();
    this.context?.close().catch(() => {});
  }
}
