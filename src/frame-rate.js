// A small line of text with the speed of the last seconds and how rich the picture is. Off unless asked for in the settings.

/** Frames each second, the slowest frame in a hundred and the longest one, from the gaps between frames in seconds. */
export function frameFigures(gaps) {
  if (!gaps.length) return { rate: 0, slow: 0, longest: 0 }
  const sorted = [...gaps].sort((a, b) => a - b), sum = gaps.reduce((total, gap) => total + gap, 0)
  return { rate: gaps.length / sum, slow: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .99))] * 1000, longest: sorted.at(-1) * 1000 }
}

const SECONDS = 5, REFRESH = .5

export class FrameRate {
  constructor(parent) {
    this.line = parent.appendChild(document.createElement('output'))
    this.line.className = 'frame-rate'
    this.line.setAttribute('aria-live', 'off')
    this.line.hidden = true
    this.restart()
  }

  restart() {
    this.gaps = []
    this.sum = 0
    this.wait = 0
  }

  show(on) {
    if (this.line.hidden !== on) return
    this.line.hidden = !on
    this.restart()
  }

  /** picture: { quality, step, steps, width, height } as the world draws it. */
  frame(gap, picture) {
    if (this.line.hidden || !(gap > 0)) return
    this.gaps.push(gap)
    this.sum += gap
    while (this.sum > SECONDS && this.gaps.length > 1) this.sum -= this.gaps.shift()
    if ((this.wait -= gap) > 0) return
    this.wait = REFRESH
    const { rate, slow, longest } = frameFigures(this.gaps), { quality, step, steps, width, height } = picture
    const level = step === undefined ? quality : `${quality}, picture step ${step} of ${steps}`
    this.line.textContent = `${Math.round(rate)} frames a second · slowest 1%: ${Math.round(slow)} ms · longest: ${Math.round(longest)} ms · ${level} · ${width} × ${height}`
  }
}
