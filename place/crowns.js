// The trees of a tile out of its sharp photograph, down to the young ones in front of new houses. Infrared tells leaves from roofs, and the
// light on them tells trees from lawns: a crown is darker than grass and throws a shade next to it.
import { findCrowns } from '../src/plants/photo-crowns.js'
import { spread } from '../src/yards/spread.js'

// Metres. CLOSE: squares in which neighbours are counted.
const CLOSE = 9, RADII = [1.5, 2.1, 2.9, 3.9, 5.2, 7], LOWEST = .006, LAWN = 105
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low)); return t * t * (3 - 2 * t) }

/** Cells to a side of a tile in which the leaves are counted, about 10 m each. */
export const GRID = 192
/** And to a side of the picture that tells about spots a little under two metres wide, one bit each, in three layers: whether anything grows there, whether it is duller than grass in
 * the sun, and whether it lies in the shade. */
export const LEAFY = 1024
const DULL = .74, SHADE = .5
/** From here on a cell lies in a wood. */
export const CLOSED = 150

/** A byte for each cell: how much of it and of the cells around it lies under leaves. One big tree in a yard doesn't fill them, a wood does. */
function closedWoods(leafy) {
  return spread(Uint8Array, leafy, (_, at) => {
    const x = at % GRID, y = Math.floor(at / GRID)
    let sum = 0, many = 0
    for (let j = Math.max(0, y - 1); j <= Math.min(GRID - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(GRID - 1, x + 1); i++) sum += leafy[j * GRID + i], many++
    return Math.min(255, sum / many * 255)
  })
}

/** image: RGBA bytes, near: one byte of infrared a pixel, metre: pixels in a metre. Crowns as findCrowns() gives them, and where the leaves close, see closedWoods(). */
export function sharpCrowns(image, near, size, metre) {
  const count = size * size, step = 5, bins = Array.from({ length: 4 }, () => new Uint32Array(256)), values = new Uint8ClampedArray(count * 4), leaves = new Float32Array(count)
  let many = 0
  for (let i = 0; i < count; i += step) { for (let c = 0; c < 3; c++) bins[c][image[i * 4 + c]]++; bins[3][near[i]]++; many++ }
  const [r0, g0, b0, w0] = bins.map(list => { let value = 0; for (let seen = list[0]; value < 120 && seen < many * LOWEST;) seen += list[++value]; return value })
  const alive = new Float32Array(count), leafy = new Float32Array(GRID * GRID), room = (size / GRID) ** 2, greens = new Uint32Array(256)
  // See LEAFY.
  const grows = new Uint8Array(LEAFY * LEAFY / 8 * 3), dull = new Uint16Array(LEAFY * LEAFY), shade = new Uint16Array(LEAFY * LEAFY), some = (size / LEAFY) ** 2 * .4
  let green = 0
  for (let i = 0; i < count; i++) {
    const r = Math.max(0, image[i * 4] - r0), g = Math.max(0, image[i * 4 + 1] - g0), b = Math.max(0, image[i * 4 + 2] - b0), w = Math.max(0, near[i] - w0)
    values[i * 4] = r
    values[i * 4 + 1] = g
    values[i * 4 + 2] = b
    values[i * 4 + 3] = 255
    alive[i] = smooth(.07, .2, (w - r) / (w + r + 24))
    if (alive[i] > .5) { const at = Math.floor(Math.floor(i / size) * LEAFY / size) * LEAFY + Math.floor(i % size * LEAFY / size); grows[at >> 3] |= 1 << (at & 7) }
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
    if (alive[i] > .4 && tone < lawn * .86) leafy[Math.floor(Math.floor(i / size) * GRID / size) * GRID + Math.floor(i % size * GRID / size)] += 1 / room
    if (tone < lawn * DULL) {
      const spot = Math.floor(Math.floor(i / size) * LEAFY / size) * LEAFY + Math.floor(i % size * LEAFY / size)
      dull[spot]++
      if (tone < lawn * SHADE) shade[spot]++
    }
    // Darker than grass, but not as dark as what lies in the shade.
    leaves[i] = alive[i] * (1 - smooth(lawn * .74, lawn * .96, tone)) * smooth(lawn * .05, lawn * .22, tone)
  }
  for (let spot = 0; spot < dull.length; spot++) {
    if (dull[spot] > some) grows[dull.length / 8 + (spot >> 3)] |= 1 << (spot & 7)
    if (shade[spot] > some) grows[dull.length / 4 + (spot >> 3)] |= 1 << (spot & 7)
  }
  const { crowns } = findCrowns(values, size, 1 / metre, { leaves, dark: lawn * .42, radii: RADII }), cell = CLOSE * metre, near8 = new Map(), key = (x, y) => Math.floor(x / cell) * 4096 + Math.floor(y / cell)
  for (const { x, y } of crowns) near8.set(key(x, y), (near8.get(key(x, y)) ?? 0) + 1)
  // In a wood the small ones are only lumps of larger crowns.
  const closed = closedWoods(leafy), kept = crowns.filter(({ x, y, radius }) => {
    if (radius < 3 && closed[Math.floor(y * GRID / size) * GRID + Math.floor(x * GRID / size)] > CLOSED) return false
    if (radius > 2.5) return true
    let around = 0
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) around += near8.get(key(x + i * cell, y + j * cell)) ?? 0
    return around < 11
  })
  return { crowns: kept, closed, leafy: grows }
}
