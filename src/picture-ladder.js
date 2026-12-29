// How rich the picture is, from the speed the frames really arrive at. The lower steps give up
// shadow detail and then resolution. The upper ones spend spare power on contact shade, clouds
// and reflections, beams of light, and last on a high density screen's own pixels.
// samples stays 1 on all steps: another number makes the graphics card prepare every shader afresh, in mid-flight.
// rich: how much of picture.js runs. sharp: scanned surfaces stay crisp at a slant. grass: share of the blades. shadow: the side of each shadow map. soft: samples for each soft shadow.
const STEPS = [
  { scale: .64, samples: 1, rich: 0, shadow: 1024, soft: 4, sharp: false, grass: .4 },
  { scale: .74, samples: 1, rich: 0, shadow: 1024, soft: 4, sharp: false, grass: .4 },
  { scale: .86, samples: 1, rich: 0, shadow: 1024, soft: 5, sharp: false, grass: .7 },
  { scale: .98, samples: 1, rich: 0, shadow: 1536, soft: 5, sharp: false, grass: .9 },
  { scale: .98, samples: 1, rich: 1, shadow: 2048, soft: 8, sharp: true, grass: 1 },
  { scale: .98, samples: 1, rich: 2, shadow: 2048, soft: 8, sharp: true, grass: 1 },
  { scale: .98, samples: 1, rich: 3, shadow: 2048, soft: 8, sharp: true, grass: 1 },
  { scale: 1.25, samples: 1, rich: 3, shadow: 2048, soft: 10, sharp: true, grass: 1 },
  { scale: 1.5, samples: 1, rich: 3, shadow: 2048, soft: 10, sharp: true, grass: 1 },
]
// A phone packs three pixels into each point, so the same numbers look coarser there and cost less.
export const PHONE_STEPS = [
  { scale: .75, samples: 1, rich: 0, shadow: 1024, soft: 4, sharp: false, grass: .2 },
  { scale: .9, samples: 1, rich: 0, shadow: 1024, soft: 4, sharp: false, grass: .4 },
  { scale: 1.05, samples: 1, rich: 0, shadow: 1024, soft: 4, sharp: false, grass: .5 },
  { scale: 1.2, samples: 1, rich: 0, shadow: 1024, soft: 4, sharp: false, grass: .7 },
  { scale: 1.35, samples: 1, rich: 1, shadow: 1024, soft: 5, sharp: false, grass: .8 },
  { scale: 1.5, samples: 1, rich: 1, shadow: 1024, soft: 5, sharp: true, grass: 1 },
  { scale: 1.7, samples: 1, rich: 2, shadow: 1024, soft: 8, sharp: true, grass: 1 },
]
const START = 3
const WINDOW = 2.3, QUICK_WINDOW = .6
export const FINEST = { ...STEPS.at(-1), samples: 4, soft: 12 }
export const PLAINEST = STEPS[2]

export class PictureLadder {
  constructor(density = 1, steps = STEPS) {
    this.steps = steps
    this.richest = Math.max(...steps.map(({ rich }) => rich))
    this.highest = steps.findLastIndex(step => step.scale <= Math.max(1, density))
    this.step = START
    this.clock = 0
    // When each extra may be tried again, and how long to wait after its next failure.
    this.barredUntil = steps.map(() => 0)
    this.patience = steps.map(() => 60)
    this.restart()
  }

  get current() {
    return this.steps[this.step]
  }

  restart() {
    this.seconds = 0
    this.intervals = []
    this.fast = 0
  }

  /** Counts a frame. busy: close to the ground, where a frame is dearest. Returns true when the step changes. */
  frame(dt, busy) {
    if (!(dt > 0)) return false
    this.clock += dt
    this.seconds += Math.min(dt, .09)
    this.intervals.push(dt)
    const extra = this.step > START
    if (this.seconds < (extra ? QUICK_WINDOW : WINDOW)) return false
    // The middle frame, so that a few pauses while ground loads do not blur the picture.
    const interval = this.intervals.sort((a, b) => a - b)[this.intervals.length >> 1]
    const fast = interval <= .019, slow = interval > (extra ? .021 : .029)
    this.fast = fast ? this.fast + this.seconds : 0
    this.seconds = 0
    this.intervals = []
    if (slow) {
      this.fast = 0
      if (extra) {
        // A little slow: give back the last extra. Clearly slow: give them all back at once.
        const to = interval > .029 ? START : this.step - 1
        for (let step = to + 1; step <= this.step; step++) this.barredUntil[step] = this.clock + this.patience[step]
        this.patience[this.step] *= 3
        this.step = to
        return true
      }
      if (this.step === 0) return false
      this.step--
      return true
    }
    // An extra has to prove itself where frames are dearest, or it would be taken back in the next fall.
    const next = this.step + 1
    const ready = this.step < START ? this.fast > WINDOW * 1.9
      : this.fast > WINDOW * (this.step === START ? 2 : 3) && busy && next <= this.highest && this.clock >= this.barredUntil[next]
    if (!ready) return false
    this.step++
    this.fast = 0
    return true
  }
}
