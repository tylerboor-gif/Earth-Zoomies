// How sharp the picture is, from the speed the frames really arrive at. The lower steps give up
// resolution. The upper ones spend spare power on smooth edges, and then on a high density screen's
// own pixels.
const STEPS = [
  { scale: .64, samples: 1 }, { scale: .74, samples: 1 }, { scale: .86, samples: 1 },
  { scale: .98, samples: 1 }, { scale: .98, samples: 4 }, { scale: 1.25, samples: 4 }, { scale: 1.5, samples: 4 },
]
const START = 3
const WINDOW = 2.3, QUICK_WINDOW = .6

export class PictureLadder {
  constructor(density = 1) {
    this.highest = STEPS.findLastIndex(step => step.scale <= Math.max(1, density))
    this.step = START
    this.clock = 0
    this.barredUntil = 0
    this.patience = 60
    // True once frames have kept up for a while, so that there is room for extras.
    this.calm = false
    this.restart()
  }

  get current() {
    return STEPS[this.step]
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
    if (this.fast > WINDOW * 1.9) this.calm = true
    if (slow) {
      this.calm = false
      this.fast = 0
      if (extra) {
        // The extras cost too much here: give them all back at once, and wait longer before the next try.
        this.step = START
        this.barredUntil = this.clock + this.patience
        this.patience *= 3
        return true
      }
      if (this.step === 0) return false
      this.step--
      return true
    }
    // An extra has to prove itself where frames are dearest, or it would be taken back in the next fall.
    const ready = this.step < START ? this.fast > WINDOW * 1.9
      : this.fast > WINDOW * 3 && busy && this.clock >= this.barredUntil && this.step < this.highest
    if (!ready) return false
    this.step++
    this.fast = 0
    return true
  }
}
