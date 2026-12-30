// Turns the points of a laser scan into the ground, and the height of everything on it.

const GROUND = new Set([2, 8, 20])
const GROUND_CELL = 3

function fill(values, size) {
  // Holes under roofs take the mean of what lies around them, from coarser and coarser copies.
  const known = values.map(value => Number.isFinite(value) ? 1 : 0)
  const levels = [{ size, sum: values.map((value, i) => known[i] ? value : 0), weight: Float32Array.from(known) }]
  while (levels.at(-1).size > 1) {
    const { size: from, sum, weight } = levels.at(-1), to = Math.ceil(from / 2)
    const next = { size: to, sum: new Float32Array(to * to), weight: new Float32Array(to * to) }
    for (let y = 0; y < from; y++) for (let x = 0; x < from; x++) {
      const i = y * from + x, j = (y >> 1) * to + (x >> 1)
      next.sum[j] += sum[i]
      next.weight[j] += weight[i]
    }
    levels.push(next)
  }
  const top = levels.at(-1)
  let above = Float32Array.of(top.weight[0] ? top.sum[0] / top.weight[0] : 0), wide = 1
  for (let level = levels.length - 2; level >= 0; level--) {
    const { size: here, sum, weight } = levels[level]
    const smooth = new Float32Array(here * here)
    for (let y = 0; y < here; y++) for (let x = 0; x < here; x++) {
      const i = y * here + x
      if (weight[i]) {
        smooth[i] = sum[i] / weight[i]
        continue
      }
      const fx = Math.max(0, Math.min(wide - 1, x / 2 - .25)), fy = Math.max(0, Math.min(wide - 1, y / 2 - .25))
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(wide - 1, x0 + 1), y1 = Math.min(wide - 1, y0 + 1)
      const low = above[y0 * wide + x0] * (1 - fx + x0) + above[y0 * wide + x1] * (fx - x0)
      const high = above[y1 * wide + x0] * (1 - fx + x0) + above[y1 * wide + x1] * (fx - x0)
      smooth[i] = low * (1 - fy + y0) + high * (fy - y0)
    }
    above = smooth
    wide = here
  }
  return above
}

/** The bare ground on a grid, as a function of metres east and north. Undefined when the scan never sorted out its ground. */
export function groundFrom({ east, north, up, kind }, reach) {
  const size = Math.ceil(reach * 2 / GROUND_CELL)
  const sum = new Float32Array(size * size), count = new Uint16Array(size * size)
  let seen = 0
  for (let i = 0; i < up.length; i++) {
    if (!GROUND.has(kind[i])) continue
    const x = Math.floor((east[i] + reach) / GROUND_CELL), y = Math.floor((north[i] + reach) / GROUND_CELL)
    if (x < 0 || y < 0 || x >= size || y >= size) continue
    sum[y * size + x] += up[i]
    count[y * size + x]++
    seen++
  }
  if (seen < size * size * .01) return undefined
  const values = fill(sum.map((value, i) => count[i] ? value / count[i] : NaN), size)
  return (x, y) => {
    const fx = Math.max(0, Math.min(size - 1.001, (x + reach) / GROUND_CELL - .5)), fy = Math.max(0, Math.min(size - 1.001, (y + reach) / GROUND_CELL - .5))
    const x0 = Math.floor(fx), y0 = Math.floor(fy), i = y0 * size + x0, tx = fx - x0, ty = fy - y0
    return (values[i] * (1 - tx) + values[i + 1] * tx) * (1 - ty) + (values[i + size] * (1 - tx) + values[i + size + 1] * tx) * ty
  }
}

export const NOTHING = 0, BUILDING = 1, LEAFY = 2, WATER = 4

/**
 * What stands around the spot, on a grid of one metre cells. Rows run from south to north and
 * columns from west to east, and the spot is the middle corner of the grid.
 * height: decimetres above the ground (0 to 25.5 m, 255 is anything higher), marks: BUILDING where the
 * scan itself says so, LEAFY where the laser passed through, WATER.
 */
export function heightGrid({ east, north, kind, first }, above, reach) {
  const size = Math.round(reach * 2)
  const height = new Uint8Array(size * size), marks = new Uint8Array(size * size)
  const hits = new Uint8Array(size * size), soft = new Uint8Array(size * size)
  for (let i = 0; i < above.length; i++) {
    const x = Math.floor(east[i] + reach), y = Math.floor(north[i] + reach)
    if (x < 0 || y < 0 || x >= size || y >= size) continue
    const cell = y * size + x
    height[cell] = Math.max(height[cell], Math.min(255, Math.round(above[i] * 10)))
    if (kind[i] === 6) marks[cell] |= BUILDING
    else if (kind[i] === 9) marks[cell] |= WATER
    if (above[i] < 1) continue
    if (hits[cell] < 255) hits[cell]++
    if (first[i] !== 1 && soft[cell] < 255) soft[cell]++
  }
  for (let i = 0; i < size * size; i++) if (hits[i] && soft[i] > hits[i] * .4 && !(marks[i] & BUILDING)) marks[i] |= LEAFY
  return { size, reach, height, marks }
}
