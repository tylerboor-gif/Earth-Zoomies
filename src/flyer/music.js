// The soundtrack: recordings played one after another in a shuffled order, each melting into the next.
// Each is streamed from its packed file, because three minutes unpacked would take about 60 MB.

// Soft lofi jazz by Purrple Cat, all cut to the same loudness. See assets/licenses/MUSIC.md.
// The first was picked by ear and opens every game. The others measure closest to it.
export const TRACKS = [
  new URL('../../assets/music/cardboard-box-adventure.mp3', import.meta.url).href,
  new URL('../../assets/music/wispy-whiskers.mp3', import.meta.url).href,
  new URL('../../assets/music/ball-of-yarn.mp3', import.meta.url).href,
  new URL('../../assets/music/purr-box.mp3', import.meta.url).href,
  new URL('../../assets/music/cat-nip-daze.mp3', import.meta.url).href,
  new URL('../../assets/music/the-red-dot.mp3', import.meta.url).href,
  new URL('../../assets/music/bird-watching.mp3', import.meta.url).href,
  new URL('../../assets/music/treat-time.mp3', import.meta.url).href,
  new URL('../../assets/music/tiny-ballerina.mp3', import.meta.url).href,
  new URL('../../assets/music/dancing-shadows.mp3', import.meta.url).href,
  new URL('../../assets/music/wish-you-were-here.mp3', import.meta.url).href,
].map(address => ({ address }));

const CROSSFADE = 4;
const FETCH_AHEAD = 25;
// With both sliders where they start, the music measures -30 LUFS: over the wind at 170 mph (-38), level with it at Mach 1.
const LEVEL = .6;
// How long the music takes to swell back after a boom.
const SWELL = .7;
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

/** The first round: the favorite, then the others in chance order. */
export function opening(count, random = Math.random) {
  return [0, ...shuffled(count - 1, -1, random).map(index => index + 1)];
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
  floor = 1;
  duckedUntil = 0;

  constructor(tracks = TRACKS) {
    this.tracks = tracks;
  }

  connect(audio) {
    this.context = audio;
    // An iPhone would otherwise play over its silent switch and stop the player's own music.
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    this.water = audio.createBiquadFilter();
    this.water.type = 'lowpass';
    this.water.frequency.value = OPEN_AIR;
    this.water.Q.value = .5;
    this.ducker = audio.createGain();
    this.master = audio.createGain();
    this.master.gain.value = 0;
    this.water.connect(this.ducker).connect(this.master).connect(audio.destination);
    // Safari lets an element play later only if it was made or loaded inside a click, so two are made now and take turns.
    this.decks = [0, 1].map(() => {
      const element = new Audio();
      element.preload = 'auto';
      element.load();
      const gain = audio.createGain();
      gain.gain.value = 0;
      audio.createMediaElementSource(element).connect(gain).connect(this.water);
      const deck = { element, gain, address: null };
      element.addEventListener('timeupdate', () => this.watch(deck));
      for (const type of ['ended', 'error']) element.addEventListener(type, () => { if (deck === this.current && deck.address) void this.advance(); });
      return deck;
    });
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
      const deck = this.current;
      if (deck && !deck.element.ended && !deck.element.error) this.resume(deck);
      else {
        clearTimeout(this.retry);
        this.retry = null;
        this.failures = 0;
        void this.advance();
      }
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
      if (!this.queue.length) this.queue = this.last < 0 ? opening(this.tracks.length) : shuffled(this.tracks.length, this.last);
      const index = this.queue.shift();
      this.last = index;
      const answer = await fetch(this.tracks[index].address);
      if (!answer.ok) throw new Error(`Music answered ${answer.status}`);
      return URL.createObjectURL(await answer.blob());
    })();
  }

  watch(deck) {
    if (deck !== this.current) return;
    const left = deck.element.duration - deck.element.currentTime;
    if (left < FETCH_AHEAD) this.fetchNext().catch(() => {});
    if (left < CROSSFADE) void this.advance();
  }

  async advance() {
    if (this.advancing || this.retry || !this.tracks.length) return;
    this.advancing = true;
    try {
      const address = await this.fetchNext();
      this.next = null;
      if (this.closed) return URL.revokeObjectURL(address);
      const old = this.current;
      const now = this.context.currentTime;
      if (this.leaving) this.drop(this.leaving);
      if (old) {
        this.leaving = old;
        old.gain.gain.setTargetAtTime(0, now, CROSSFADE / 4);
        this.dropping = setTimeout(() => this.drop(old), CROSSFADE * 1500);
      }
      const deck = this.decks.find(each => each !== old);
      deck.address = address;
      deck.element.src = address;
      this.current = deck;
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setTargetAtTime(1, now, old ? CROSSFADE / 6 : .4);
      if (this.wanted) await deck.element.play();
      this.failures = 0;
    } catch (error) {
      // Stopped by the switch or a hidden tab before it began. settle() picks it up again.
      if (error.name === 'AbortError') return;
      this.next = null;
      // One missing track is skipped. If none of them plays, the game goes on without music and asks again now and then.
      if (++this.failures === this.tracks.length) console.warn('The music could not be played.', error);
      this.retry = setTimeout(() => {
        this.retry = null;
        if (this.wanted) void this.advance();
      }, this.failures < this.tracks.length ? 2000 : 10000);
    } finally {
      this.advancing = false;
    }
  }

  drop(deck) {
    if (this.leaving === deck) {
      this.leaving = null;
      clearTimeout(this.dropping);
    }
    if (!deck.address) return;
    deck.element.pause();
    deck.gain.gain.cancelScheduledValues(0);
    deck.gain.gain.value = 0;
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
    let floor = 1 - .75 * Math.min(1, strength);
    let until = now + .5 + strength * .5;
    // A soft landing must not lift the music back up while it is still low from a boom.
    const left = (1 - this.floor) * Math.exp(-Math.max(0, now - this.duckedUntil) / SWELL);
    if (1 - left < floor) {
      floor = 1 - left;
      until = Math.max(until, this.duckedUntil);
    }
    this.floor = floor;
    this.duckedUntil = until;
    dial.cancelScheduledValues(now);
    dial.setTargetAtTime(floor, now, .025);
    dial.setTargetAtTime(1, until, SWELL);
  }

  submerge(under) {
    if (!this.context || under === this.under) return;
    this.under = under;
    this.water.frequency.setTargetAtTime(under ? UNDERWATER : OPEN_AIR, this.context.currentTime, .14);
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.stopping);
    clearTimeout(this.retry);
    this.next?.then(address => URL.revokeObjectURL(address), () => {});
    this.on = false;
    for (const deck of [this.current, this.leaving]) if (deck) this.drop(deck);
    this.current = null;
  }
}
