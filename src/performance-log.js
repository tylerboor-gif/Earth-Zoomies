// Remembers how smoothly the last minutes ran, and why a frame was late, so that a player can save it and send it on.
// It never holds a place, an address or a key: only times, heights above the ground and what the graphics card was given.

export const LATE = 40
const SECONDS_KEPT = 900, LATE_KEPT = 500, EVENTS_KEPT = 200

const round = (value, digits = 0) => Number(value.toFixed(digits))
const empty = () => ({ links: 0, linkMs: 0, sentMB: 0, sentMs: 0, world: 0, flyer: 0, work: 0 })

/** How many bytes one call hands to the graphics card. */
export function bytesOf(values) {
  let bytes = 0
  for (const value of values) {
    if (value?.byteLength) bytes = Math.max(bytes, value.byteLength)
    else if (value?.width && value?.height) bytes = Math.max(bytes, value.width * value.height * 4)
  }
  return bytes
}

export class PerformanceLog {
  constructor(clock = () => performance.now()) {
    this.clock = clock
    this.began = clock()
    this.seconds = []
    this.late = []
    this.events = []
    this.tally = empty()
    this.second = undefined
  }

  /** Counts new shaders and what is sent. Only calls that are rare or big are watched, so that watching costs nothing. */
  watch(prototype) {
    if (!prototype) return
    const wrap = (name, count) => {
      const original = prototype[name], log = this
      if (typeof original !== 'function') return
      prototype[name] = function (...values) {
        const start = log.clock(), result = original.apply(this, values)
        count(log.tally, log.clock() - start, values)
        return result
      }
    }
    wrap('linkProgram', (tally, ms) => { tally.links++; tally.linkMs += ms })
    wrap('getProgramParameter', (tally, ms) => { tally.linkMs += ms })
    for (const name of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'bufferData', 'bufferSubData', 'generateMipmap']) {
      wrap(name, (tally, ms, values) => {
        tally.sentMs += ms
        tally.sentMB += bytesOf(values) / 2 ** 20
      })
    }
  }

  get at() {
    return (this.clock() - this.began) / 1000
  }

  /** Something the player did, such as a drop. */
  event(name) {
    this.events.push([round(this.at, 1), name])
    if (this.events.length > EVENTS_KEPT) this.events.shift()
  }

  /** Runs a part of the frame and remembers how long it took. */
  time(part, run) {
    const start = this.clock()
    try {
      return run()
    } finally {
      this.tally[part] += this.clock() - start
    }
  }

  /** Once a frame, first thing. gap: milliseconds since the last one. info: { mode, height, step, draws } as they are now. */
  frame(gap, info) {
    const { tally } = this, at = this.at
    this.tally = empty()
    if (!(gap > 0) || gap > 5000) return
    if (gap > LATE) {
      this.late.push({ at: round(at, 2), gap: round(gap), ...info, ...Object.fromEntries(Object.entries(tally).map(([name, value]) => [name, round(value, 1)])) })
      if (this.late.length > LATE_KEPT) this.late.shift()
    }
    const key = Math.floor(at)
    if (this.second?.at !== key) {
      this.second = { at: key, frames: 0, worst: 0, work: 0, sentMB: 0, links: 0 }
      this.seconds.push(this.second)
      if (this.seconds.length > SECONDS_KEPT) this.seconds.shift()
    }
    const { second } = this
    second.frames++
    second.worst = Math.max(second.worst, round(gap))
    second.work += tally.work
    second.sentMB += tally.sentMB
    second.links += tally.links
    Object.assign(second, info)
  }

  /** The whole log as text. about: what is known of the browser, the screen and the settings. */
  text(about) {
    const names = ['at', 'mode', 'height', 'step', 'frames', 'worst', 'work', 'draws', 'sentMB', 'links']
    const row = second => names.map(name => name === 'work' ? round(second.work / Math.max(1, second.frames), 1) : typeof second[name] === 'number' ? round(second[name], 1) : second[name] ?? '').join('\t')
    const late = ['at', 'gap', 'mode', 'height', 'step', 'draws', 'work', 'world', 'flyer', 'links', 'linkMs', 'sentMB', 'sentMs']
    return [
      'Earth Zoomies performance log. It holds no places and no addresses.',
      ...Object.entries(about).map(([name, value]) => `${name}: ${value}`),
      '', 'What happened (seconds since the game opened)', ...this.events.map(event => event.join('\t')),
      '', `Late frames (over ${LATE} ms; gap, work and all parts in ms)`, late.join('\t'), ...this.late.map(item => late.map(name => item[name] ?? '').join('\t')),
      '', 'Each second (work: ms of our own code in a frame)', names.join('\t'), ...this.seconds.map(row), '',
    ].join('\n')
  }
}

/** Browser, chip and screen, for the top of the log. */
export function describeMachine(gl) {
  const chip = gl?.getExtension('WEBGL_debug_renderer_info')
  return {
    browser: navigator.userAgent,
    chip: gl ? gl.getParameter(chip ? chip.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'unknown',
    screen: `${innerWidth} x ${innerHeight}, ${devicePixelRatio} pixels to a point`,
    'shader preparation in the background': gl?.getExtension('KHR_parallel_shader_compile') ? 'offered' : 'not offered',
  }
}

/** Hands the text to the player as a file. */
export function saveText(name, text) {
  const link = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
