// A sidewalk is barely three pixels wide in the photograph, and trees hide most of it. But it runs beside
// its street for the whole block. So this adds up what the photograph shows along the street, for every
// distance from it: where a pale line keeps coming back at the same distance, there is a sidewalk.
import { spread } from './spread.js'

const STEP = .25
// From the kerb, in metres.
const NEAREST = .9, FARTHEST = 7.5
// A walk is paler than what lies this far to both sides of it.
const BESIDE = 1.5
const WINDOW = 22
// How much paler, on average along the window.
const CLEAR = 5
const SHOWN = .3

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/** Points every metre along a line, each with the way to its left: one list for each stretch inside the photograph. */
function pace(points, metre, width, height) {
  const stretches = []
  let left = 0, steps = []
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i], length = Math.hypot(bx - ax, by - ay)
    if (!length) continue
    const dx = (bx - ax) / length, dy = (by - ay) / length
    let at = left
    for (; at < length; at += metre) {
      const x = ax + dx * at, y = ay + dy * at
      if (x >= 0 && y >= 0 && x < width && y < height) steps.push({ x, y, nx: -dy, ny: dx })
      else if (steps.length) {
        stretches.push(steps)
        steps = []
      }
    }
    left = at - length
  }
  if (steps.length) stretches.push(steps)
  return stretches.filter(({ length }) => length >= WINDOW)
}

/** Running average over reach steps to both sides. */
function along(values, reach) {
  const result = new Float32Array(values.length)
  for (let i = 0, sum = 0, from = 0, to = 0; i < values.length; i++) {
    while (to < Math.min(values.length, i + reach + 1)) sum += values[to++]
    while (from < i - reach) sum -= values[from++]
    result[i] = sum / (to - from)
  }
  return result
}

/**
 * Lines along the middle of each sidewalk, in pixels, and the strips of grass between them and the street.
 * Streets are drawn as wide as their kind usually is. Where the real one is wider its rim would lie there as
 * a slab, so a strip is grass wherever no drive goes on behind the sidewalk.
 * paved: 0 to 255, how surely a spot is paved.
 * streets: { points, width, sides } with points in pixels and the width in metres. sides: [1] for the left hand side alone, as seen on a map upside down. image: RGBA. roads, roofs: 1 where the map has them.
 */
export function findSidewalks({ image, paved, streets, roads, roofs, width, height, metre }) {
  const tone = (x, y) => {
    const px = x | 0, py = y | 0
    if (px < 0 || py < 0 || px >= width || py >= height) return -1
    const i = (py * width + px) * 4
    return image[i] * .3 + image[i + 1] * .59 + image[i + 2] * .11
  }
  const walks = [], verges = []
  const stretches = streets.flatMap(street => pace(street.points, metre, width, height).map(steps => ({ street, steps })))
  for (const { street, steps } of stretches) {
    for (const side of street.sides ?? [1, -1]) {
      const first = street.width / 2 + NEAREST - BESIDE, lanes = Math.round((FARTHEST - NEAREST + BESIDE * 2) / STEP), gap = BESIDE / STEP
      const seen = Array.from({ length: lanes }, (_, lane) => spread(Float32Array, steps, ({ x, y, nx, ny }) => {
        const out = (first + lane * STEP) * metre * side
        return tone(x + nx * out, y + ny * out)
      }))
      const scores = []
      for (let lane = gap; lane < lanes - gap; lane++) {
        scores.push(along(seen[lane].map((value, i) => value < 0 ? 0 : clamp(value - Math.max(seen[lane - gap][i], seen[lane + gap][i]), -12, 28)), WINDOW))
      }
      const best = steps.map((_, i) => scores.reduce((top, score, lane) => score[i] > scores[top][i] ? lane : top, 0))
      const place = ({ x, y, nx, ny }, out) => [x + nx * out * metre * side, y + ny * out * metre * side]
      const behind = along(steps.map((step, i) => {
        const [x, y] = place(step, street.width / 2 + NEAREST + best[i] * STEP + 2.2)
        return x < 0 || y < 0 || x >= width || y >= height || paved[(y | 0) * width + (x | 0)] > 127 ? 1 : 0
      }), 1)
      // Where a good part of the block shows its walk, all of it has one, at the same distance from the kerb.
      const clear = best.filter((lane, i) => scores[lane][i] >= CLEAR), whole = clear.length > steps.length * SHOWN
      const usual = clear.sort((a, b) => a - b)[clear.length >> 1]
      let walk = [], from = 0
      const finish = end => {
        if (walk.length > 12) {
          walks.push(walk)
          for (let i = from + 1; i < end; i++) {
            if (behind[i] > .2 || behind[i - 1] > .2) continue
            const kerb = street.width / 2 - .3
            verges.push([place(steps[i - 1], kerb), place(steps[i], kerb), walk[i - from], walk[i - 1 - from]])
          }
        }
        walk = []
      }
      steps.forEach(({ x, y, nx, ny }, i) => {
        // The middle one of the distances found nearby, so that a single pale car moves nothing.
        const nearby = best.slice(Math.max(0, i - 8), i + 9).sort((a, b) => a - b), lane = whole ? usual : nearby[nearby.length >> 1]
        const out = (street.width / 2 + NEAREST + lane * STEP) * metre * side
        const px = x + nx * out, py = y + ny * out, at = (py | 0) * width + (px | 0)
        const jump = walk.length && Math.hypot(px - walk.at(-1)[0], py - walk.at(-1)[1]) > metre * 2.2
        if (jump) finish(i)
        if (!whole && scores[lane][i] < CLEAR || px < 0 || py < 0 || px >= width || py >= height || roads[at] || roofs[at]) finish(i)
        else {
          if (!walk.length) from = i
          walk.push([px, py])
        }
      })
      finish(steps.length)
    }
  }
  return { walks, verges }
}
