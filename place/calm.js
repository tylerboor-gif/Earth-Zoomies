// The coarse photograph lies beneath a suburb until the sharp one is ready, and always further out. In it the roofs, drives and streets are
// pale smears a few metres from where the game puts its own, so the ground around homes and along their streets takes the tone of a lawn.
import { LAWN } from './even.js'
import { partOf } from './yards.js'
import { blur } from '../src/yards/yard-map.js'

// Metres around a home and along a street that count as its yard, and over how many the edge of that runs out.
const YARD = 11, VERGE = 4, EDGE = 8, AROUND = 34
// Beyond its yard, AROUND a home, only what is pale goes.
// OWN: how much of the light and dark of the photograph stays in a yard. CROWN: how much of a tree that it shows.
const OWN = .45, CROWN = .7
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t) }

/** Every spot within so many pixels of one that is set, as a square, which is round enough once its edge is soft. */
function widen(mask, size, reach) {
  for (const [step, line] of [[1, size], [size, 1]]) {
    const row = new Uint8Array(size)
    for (let j = 0; j < size; j++) {
      const from = j * line
      let last = -Infinity
      for (let i = 0; i < size; i++) { if (mask[from + i * step]) last = i; row[i] = i - last <= reach ? 1 : 0 }
      last = Infinity
      for (let i = size - 1; i >= 0; i--) { if (mask[from + i * step]) last = i; if (last - i <= reach) row[i] = 1 }
      for (let i = 0; i < size; i++) mask[from + i * step] = row[i]
    }
  }
  return mask
}

/** size: pixels across, pixels: blue, green, red, 255, changed in place. lots: the homes and streets of the tile. bare: how far this is desert, where yards are pale. */
export function calmYards({ size, pixels }, lots, bare = 0) {
  const strength = 1 - smooth(.2, .7, bare)
  if (!lots.rings.length || !strength) return false
  // He waits for this photograph, and the edges are soft, so all but the painting is done at half the size.
  const half = size / 2, count = half * half, { kept, homes, homely, roads, metre } = partOf(lots, half, 0, 0, half, half)
  if (!homes.length) return false
  const near = new Uint8Array(count), reach = metres => Math.max(1, Math.round(metres * metre))
  for (const { ring, middle } of homes) for (const [x, y] of [...ring, middle]) if (x >= 0 && y >= 0 && x < half && y < half) near[Math.floor(y) * half + Math.floor(x)] = 1
  // Streets among homes only: what lies along a country road is a field or a wood.
  const far = widen(near.slice(), half, reach(AROUND)), verge = widen(roads.map((value, i) => value && far[i] ? 1 : 0), half, reach(VERGE))
  widen(near, half, reach(YARD))
  const soft = (mask, metres) => blur(mask, half, half, reach(metres)), yard = new Float32Array(count), around = new Float32Array(count), light = new Float32Array(count), crown = new Float32Array(count)
  for (let y = 0, i = 0; y < half; y++) for (let x = 0; x < half; x++, i++) {
    const a = (y * 2 * size + x * 2) * 4, c = a + size * 4, mean = k => (pixels[a + k] + pixels[a + 4 + k] + pixels[c + k] + pixels[c + 4 + k]) / 4, b = mean(0), g = mean(1), r = mean(2)
    light[i] = clamp((b + g + r) / 3, 35, 110)
    crown[i] = smooth(1, 1.15, g / Math.max(1, r, b)) * smooth(115, 85, g)
    if (!homely[i] || kept[i] > 127) continue
    yard[i] = near[i] || verge[i]
    around[i] = far[i]
  }
  // A single dark spot is shade. Many of them are a tree.
  const yards = soft(yard, EDGE / 2), rounds = soft(around, EDGE / 2), trees = soft(crown, 3), wide = soft(light, 12), usual = (LAWN[0] + LAWN[1] + LAWN[2]) / 3
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y >> 1) * half + (x >> 1)
    if (rounds[i] < .01 && yards[i] < .01 || kept[i] > 127) continue
    // A quarter of the neighbours on either side, or the edge would show steps.
    const beside = x & 1 ? x < size - 1 ? i + 1 : i : x ? i - 1 : i, below = y & 1 ? y < size - 1 ? half : 0 : y ? -half : 0
    const between = plane => plane[i] * .5625 + (plane[beside] + plane[i + below]) * .1875 + plane[beside + below] * .0625
    const at = (y * size + x) * 4, b = pixels[at], g = pixels[at + 1], r = pixels[at + 2], bright = (r + g + b) / 3
    const pale = smooth(95, 135, bright) * smooth(1.18, 1.06, g / Math.max(1, r, b)), share = Math.max(between(yards) * (1 - CROWN * smooth(.35, .8, trees[i]) * (1 - pale)), between(rounds) * pale) * strength
    if (share < .004) continue
    const tone = (wide[i] / usual) ** OWN * clamp(clamp(bright, 35, 110) / wide[i], .7, 1.25) ** .3
    for (let c = 0; c < 3; c++) pixels[at + 2 - c] += (LAWN[c] * tone - pixels[at + 2 - c]) * share
  }
  return true
}
