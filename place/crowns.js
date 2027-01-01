// The trees of a tile out of its sharp photograph, down to the young ones in front of new houses. Infrared tells leaves from roofs, and the
// light on them tells trees from lawns: a crown is darker than grass and throws a shade next to it.
import { findCrowns } from '../src/plants/photo-crowns.js'

// Metres. CLOSE: squares in which neighbours are counted.
const CLOSE = 9, RADII = [1.5, 2.1, 2.9, 3.9, 5.2, 7], LOWEST = .006, LAWN = 105
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low)); return t * t * (3 - 2 * t) }

/** image: RGBA bytes, near: one byte of infrared a pixel, metre: pixels in a metre. Crowns as findCrowns() gives them. */
export function sharpCrowns(image, near, size, metre) {
  const count = size * size, step = 5, bins = Array.from({ length: 4 }, () => new Uint32Array(256)), values = new Uint8ClampedArray(count * 4), leaves = new Float32Array(count)
  let many = 0
  for (let i = 0; i < count; i += step) { for (let c = 0; c < 3; c++) bins[c][image[i * 4 + c]]++; bins[3][near[i]]++; many++ }
  const [r0, g0, b0, w0] = bins.map(list => { let value = 0; for (let seen = list[0]; value < 120 && seen < many * LOWEST;) seen += list[++value]; return value })
  const alive = new Float32Array(count), greens = new Uint32Array(256)
  let green = 0
  for (let i = 0; i < count; i++) {
    const r = Math.max(0, image[i * 4] - r0), g = Math.max(0, image[i * 4 + 1] - g0), b = Math.max(0, image[i * 4 + 2] - b0), w = Math.max(0, near[i] - w0)
    values[i * 4] = r
    values[i * 4 + 1] = g
    values[i * 4 + 2] = b
    values[i * 4 + 3] = 255
    alive[i] = smooth(.07, .2, (w - r) / (w + r + 24))
    if (i % step === 0 && alive[i] > .5) greens[(r * .3 + g * .59 + b * .11) | 0]++, green++
  }
  // Grass in the sun.
  let lawn = 0
  for (let seen = 0; lawn < 255 && seen < green * .85;) seen += greens[lawn++]
  // Every picture is brought to the same light, so that leaves come out in their usual colours.
  const lift = LAWN / clamp(lawn, 36, 130)
  lawn = LAWN
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) values[i * 4 + c] *= lift
    const tone = values[i * 4] * .3 + values[i * 4 + 1] * .59 + values[i * 4 + 2] * .11
    // Darker than grass, but not as dark as what lies in the shade.
    leaves[i] = alive[i] * (1 - smooth(lawn * .74, lawn * .96, tone)) * smooth(lawn * .05, lawn * .22, tone)
  }
  const { crowns } = findCrowns(values, size, 1 / metre, { leaves, dark: lawn * .42, radii: RADII }), cell = CLOSE * metre, near8 = new Map(), key = (x, y) => Math.floor(x / cell) * 4096 + Math.floor(y / cell)
  // In a wood the small ones are only lumps of larger crowns.
  for (const { x, y } of crowns) near8.set(key(x, y), (near8.get(key(x, y)) ?? 0) + 1)
  return crowns.filter(({ x, y, radius }) => {
    if (radius > 2.5) return true
    let around = 0
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) around += near8.get(key(x + i * cell, y + j * cell)) ?? 0
    return around < 11
  })
}
