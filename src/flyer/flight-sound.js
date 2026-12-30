import { hypersonicSurge, sonicBoom } from './boom-sound.js';
import { Music } from './music.js';

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (from, to, share) => from + (to - from) * share;
const ease = (start, end, value) => {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
};

// Every sound but the scream is made here in code. The browser converts the rate.
const RATE = 44100;

// Three takes of the original Wilhelm scream, the famous one first. See assets/licenses/WILHELM-SCREAM.md.
const RECORDINGS = {
  scream1: new URL('../../assets/sounds/scream-1.mp3', import.meta.url).href,
  scream2: new URL('../../assets/sounds/scream-2.mp3', import.meta.url).href,
  scream3: new URL('../../assets/sounds/scream-3.mp3', import.meta.url).href,
};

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

// Cloth rattling out of the pack, faster and faster, until the canopy fills with a thump.
function canopyOpening(rate) {
  let low = 0, body = 0, beat = 0, slap = 0;
  return render(rate, 1.7, t => {
    const n = Math.random() * 2 - 1;
    low += (n - low) * .30;
    body += (n - body) * .03;
    beat += (16 + 26 * ease(0, .55, t)) / rate;
    if (beat >= 1) { beat -= 1; slap = .5 + Math.random() * .5; }
    slap *= Math.exp(-85 / rate);
    const rattle = (low * 1.3 + n * .15) * slap * ease(0, .08, t) * (1 - ease(.5, .75, t));
    const thump = Math.sin(TAU * (52 * t + 3.2 * (1 - Math.exp(-(t - .56) * 14)))) * strikeEnvelope(t - .56, 260, 9) * .95;
    const gust = body * 5.5 * strikeEnvelope(t - .54, 60, 4.2) + low * .55 * strikeEnvelope(t - .55, 300, 13);
    const settle = low * .22 * ease(.65, .8, t) * (1 - ease(1.0, 1.7, t)) * (.6 + .4 * Math.sin(t * TAU * 9));
    return Math.tanh((rattle + (t > .54 ? thump + gust : 0) + settle) * 1.25) * (1 - ease(1.55, 1.7, t));
  });
}

// Two buckles let go, and the cloth snaps away.
function canopyCut(rate) {
  let low = 0;
  return render(rate, .7, t => {
    const n = Math.random() * 2 - 1;
    low += (n - low) * .35;
    const click = at => (n * .5 + Math.sin(TAU * 2350 * t) * .5) * strikeEnvelope(t - at, 3000, 170);
    const whip = low * strikeEnvelope(t - .06, 70, 9) * (.6 + .4 * Math.sin(TAU * 27 * t));
    return Math.tanh((click(0) * .8 + click(.045) * .6 + whip * 1.1) * 1.3) * (1 - ease(.55, .7, t));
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
  thud: groundThud,
  oof,
  chuteOpen: canopyOpening,
  chuteCut: canopyCut,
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
  screams = 0;
  music = new Music();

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
    const recordings = this.load();
    for (const name of Object.keys(RECIPES)) {
      if (this.samples[name]) continue;
      this.sample(name);
      await breathe();
    }
    await recordings;
  }

  /** Fetches the recordings and unpacks them, which works before the player's first click too. */
  async load() {
    const Offline = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
    if (!Offline) return;
    await Promise.all(Object.entries(RECORDINGS).map(async ([name, address]) => {
      try {
        const file = await (await fetch(address)).arrayBuffer();
        const decoded = await new Offline(1, 1, RATE).decodeAudioData(file);
        this.samples[name] = decoded.getChannelData(0);
      } catch (error) {
        console.warn('A scream could not be loaded.', error);
      }
    }));
  }

  async unlock() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!this.context) this.build(new Audio());
      this.music.settle();
      if (this.context.state !== 'running') await this.context.resume();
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

    // The music has its own way out, so a pause can silence the world and leave it playing.
    this.music.connect(audio);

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
    this.music.submerge(submerged);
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
    this.music.duck(strength);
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
    this.music.duck(strength * .7);
    this.play('thud', .26 + strength * .64, 0, (1.12 - strength * .22) * (.96 + Math.random() * .08));
    if (tumble) {
      this.play('thud', strength * .34, .18, 1.12);
      this.play('thud', strength * .2, .36, 1.35);
    }
    if (tumble || strength >= .56) this.play('oof', .76 + strength * .22, .045, .99 - strength * .045);
  }

  heroSlam(strength) {
    if (!this.audible) return;
    this.play('thud', .55 + strength * .45, 0, .68);
    this.boom(.55 + strength * .45);
  }

  wilhelm(strength = 1) {
    // The famous take comes first, then the three take turns.
    const name = `scream${this.screams % 3 + 1}`;
    if (!this.audible || !this.samples[name]) return false;
    this.screams++;
    this.play(name, clamp(.7 * strength, .3, .88));
    return true;
  }

  chuteOpen(strength) {
    if (!this.audible) return;
    this.play('chuteOpen', .42 + strength * .45, 0, .94 + Math.random() * .1);
  }

  chuteCut() {
    if (!this.audible) return;
    this.play('chuteCut', .6);
  }

  step(strength) {
    if (!this.audible) return;
    this.play('thud', .03 + strength * .11, 0, 2.3 + Math.random() * .35 - strength * .5);
  }

  splash(strength) {
    if (!this.audible) return;
    this.play('splash', .16 + strength * .84, 0, (1.42 - strength * .62) * (.95 + Math.random() * .1));
  }

  dispose() {
    this.music.dispose();
    this.source?.stop();
    this.context?.close().catch(() => {});
  }
}
