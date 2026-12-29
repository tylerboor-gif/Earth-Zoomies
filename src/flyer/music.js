// The soundtrack: recordings played one after another in a shuffled order, each melting into the next.
// Each is streamed from its packed file, because three minutes unpacked would take about 60 MB.

export const TRACKS = [];

const CROSSFADE = 4;
const FETCH_AHEAD = 25;
// With both sliders at the same place, the music sits under the wind.
const LEVEL = .6;
const UNDERWATER = 700;
const OPEN_AIR = 20000;

/** Every track once, in chance order, never opening with the one that has just played. */
export function shuffled(count, last = -1, random = Math.random) {
  const order = Array.from({ length: count }, (_, index) => index);
  for (let index = count - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  if (count > 1 && order[0] === last) order.push(order.shift());
  return order;
}

export class Music {
  volume = .5;
  on = true;
  context = null;
  current = null;
  next = null;
  queue = [];
  last = -1;
  failures = 0;
  resting = false;

  constructor(tracks = TRACKS) {
    this.tracks = tracks;
  }

  connect(audio) {
    this.context = audio;
    this.water = audio.createBiquadFilter();
    this.water.type = 'lowpass';
    this.water.frequency.value = OPEN_AIR;
    this.water.Q.value = .5;
    this.ducker = audio.createGain();
    this.master = audio.createGain();
    this.master.gain.value = 0;
    this.water.connect(this.ducker).connect(this.master).connect(audio.destination);
  }

  get wanted() {
    return this.on && this.volume > 0 && !this.resting;
  }

  /** Follows the switch, the slider and the tab. Music that nobody hears is stopped, so it costs nothing. */
  settle() {
    if (!this.context) return;
    const { wanted } = this;
    this.master.gain.setTargetAtTime(wanted ? this.volume * LEVEL : 0, this.context.currentTime, .05);
    clearTimeout(this.stopping);
    if (wanted) {
      if (this.current) this.resume(this.current);
      else void this.advance();
    } else if (this.resting) this.halt();
    else this.stopping = setTimeout(() => this.halt(), 300);
  }

  setVolume(on, volume) {
    this.on = on;
    this.volume = volume;
    this.settle();
  }

  /** A hidden tab or a closed app goes silent. */
  rest(resting) {
    this.resting = resting;
    this.settle();
  }

  halt() {
    this.current?.element.pause();
    this.leaving?.element.pause();
  }

  resume(deck) {
    if (deck.element.paused && !deck.element.ended) deck.element.play().catch(() => {});
    if (this.leaving?.element.paused) this.drop(this.leaving);
  }

  /** Gets the next track ready without playing it. The whole file comes at once: the iPhone app cannot send parts of one. */
  fetchNext() {
    return this.next ??= (async () => {
      if (!this.queue.length) this.queue = shuffled(this.tracks.length, this.last);
      const index = this.queue.shift();
      this.last = index;
      const answer = await fetch(this.tracks[index].address);
      if (!answer.ok) throw new Error(`Music answered ${answer.status}`);
      const address = URL.createObjectURL(await answer.blob());
      const element = new Audio();
      element.preload = 'auto';
      element.src = address;
      const gain = this.context.createGain();
      gain.gain.value = 0;
      const source = this.context.createMediaElementSource(element);
      source.connect(gain).connect(this.water);
      const deck = { element, gain, source, address };
      element.addEventListener('timeupdate', () => this.watch(deck));
      element.addEventListener('ended', () => {
        if (deck === this.current) void this.advance();
      });
      return deck;
    })();
  }

  watch(deck) {
    if (deck !== this.current) return;
    const left = deck.element.duration - deck.element.currentTime;
    if (left < FETCH_AHEAD) this.fetchNext().catch(() => {});
    if (left < CROSSFADE) void this.advance();
  }

  async advance() {
    if (this.advancing || !this.tracks.length) return;
    this.advancing = true;
    try {
      const deck = await this.fetchNext();
      this.next = null;
      const old = this.current;
      const now = this.context.currentTime;
      if (this.leaving) this.drop(this.leaving);
      if (old) {
        this.leaving = old;
        old.gain.gain.setTargetAtTime(0, now, CROSSFADE / 4);
        setTimeout(() => this.drop(old), CROSSFADE * 1500);
      }
      this.current = deck;
      deck.gain.gain.setTargetAtTime(1, now, old ? CROSSFADE / 6 : .4);
      if (this.wanted) await deck.element.play();
      this.failures = 0;
    } catch (error) {
      this.next = null;
      // One missing track is skipped. If none of them plays, the game goes on without music.
      if (++this.failures <= this.tracks.length) setTimeout(() => { if (this.wanted) void this.advance(); }, 2000);
      else console.warn('The music could not be played.', error);
    } finally {
      this.advancing = false;
    }
  }

  drop(deck) {
    if (this.leaving === deck) this.leaving = null;
    if (!deck.address) return;
    deck.element.pause();
    deck.source.disconnect();
    deck.gain.disconnect();
    deck.element.removeAttribute('src');
    deck.element.load();
    URL.revokeObjectURL(deck.address);
    deck.address = null;
  }

  /** Steps back for a boom or a hard landing, then swells in again. */
  duck(strength) {
    if (!this.context) return;
    const dial = this.ducker.gain;
    const now = this.context.currentTime;
    dial.cancelScheduledValues(now);
    dial.setTargetAtTime(1 - .75 * Math.min(1, strength), now, .025);
    dial.setTargetAtTime(1, now + .5 + strength * .5, .7);
  }

  submerge(under) {
    if (!this.context || under === this.under) return;
    this.under = under;
    this.water.frequency.setTargetAtTime(under ? UNDERWATER : OPEN_AIR, this.context.currentTime, .14);
  }

  dispose() {
    clearTimeout(this.stopping);
    this.on = false;
    for (const deck of [this.current, this.leaving]) if (deck) this.drop(deck);
    this.current = null;
  }
}
