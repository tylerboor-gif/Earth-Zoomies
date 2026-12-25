const PATIENCE = 8000

/**
 * Slow work in the background takes turns, because during a fall every processor core that is busy with
 * a finer roof is missing for the picture. The ground and the first streets do not wait here at all:
 * while they are being built clear is false, and nobody gets a turn before they stand or patience runs out.
 */
export class Turns {
  constructor(now = () => performance.now()) {
    this.now = now
    this.clear = true
    this.waiting = []
    this.taken = false
  }

  /** Resolves to a function that gives the turn back. The lowest rank goes first. */
  take(rank) {
    return new Promise(resolve => {
      this.waiting.push({ rank, resolve, since: this.now() })
      this.next()
    })
  }

  /** True when nobody works or waits, so that a job which can start at any time may start now. */
  get idle() {
    return this.clear && !this.taken && !this.waiting.length
  }

  next() {
    if (this.taken || !this.waiting.length) return
    if (!this.clear && !this.waiting.some(({ since }) => this.now() - since > PATIENCE)) return
    this.waiting.sort((a, b) => a.rank - b.rank)
    this.taken = true
    let held = true
    this.waiting.shift().resolve(() => {
      if (!held) return
      held = this.taken = false
      this.next()
    })
  }
}
