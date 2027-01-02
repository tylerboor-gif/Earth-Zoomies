// Finds single tree crowns in an aerial photograph: round patches that are dark, green and darker
// than any lawn. In closed forest crowns run together, so there it only says how far the forest reaches.
import { smallest } from '../yards/spread.js'

const RADII = [2.2, 3.1, 4.2, 5.5, 7.2]
const ENOUGH = .42
// Shade makes every difference smaller, so weigh dark pixels as if they stood in half light.
const HALF_LIGHT = 74, MOST_LIFT = 1.9

const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => {
  const t = clamp((value - low) / (high - low))
  return t * t * (3 - 2 * t)
}

/** How sure one pixel is to be leaves of a tree. */
export function leafiness(red, green, blue) {
  const lift = clamp(HALF_LIGHT / Math.max(green, 1), 1, MOST_LIFT)
  return smooth(2, 12, (green - Math.max(red * .97, blue * .92)) * lift) * (1 - smooth(104, 138, green)) * smooth(14, 26, green)
}

/** The colour of leaves in the photograph, as lightness and warmth from 0 to 1 around a usual .5. */
export function leafColour(red, green, blue) {
  return { light: clamp(.5 + (green - 80) / 90), warm: clamp(.5 + (red / Math.max(green, 1) - .84) * 2.6) }
}

/** How much the green changes from leaf to leaf around each pixel. The step from a lawn to its path does not count. */
function roughness(data, leaves, size) {
  const steps = new Float32Array(size * size), pairs = new Float32Array(size * size), result = new Float32Array(size * size)
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const at = y * size + x, green = data[at * 4 + 1]
      for (const next of [at + 1, at + size]) {
        const both = leaves[at] * leaves[next]
        pairs[at] += both
        steps[at] += both * Math.abs(green - data[next * 4 + 1])
      }
    }
  }
  const change = sums(steps, size), count = sums(pairs, size), row = size + 1
  for (let y = 0; y < size; y++) {
    const y0 = Math.max(0, y - 2) * row, y1 = Math.min(size, y + 3) * row
    for (let x = 0; x < size; x++) {
      const x0 = Math.max(0, x - 2), x1 = Math.min(size, x + 3)
      const seen = count[y1 + x1] - count[y0 + x1] - count[y1 + x0] + count[y0 + x0]
      // A patch this small is no lawn.
      result[y * size + x] = seen < 7 ? 4 : (change[y1 + x1] - change[y0 + x1] - change[y1 + x0] + change[y0 + x0]) / seen
    }
  }
  return result
}

/** Sums over squares in constant time. */
function sums(source, size) {
  const row = size + 1, total = new Float64Array(row * row)
  for (let y = 0; y < size; y++) {
    let line = 0
    for (let x = 0; x < size; x++) {
      line += source[y * size + x]
      total[(y + 1) * row + x + 1] = total[y * row + x + 1] + line
    }
  }
  return total
}

/**
 * data: RGBA, size: pixels on a side, scale: metres in a pixel.
 * Returns crowns as { x, y, radius, light, warm } with x and y in pixels, and leavesAt(x, y) from 0 to 1.
 * known: for a fine picture whose leaves were told apart by infrared: { leaves, dark, radii }, where dark is the tone that a tree's shady side has at most.
 */
export function findCrowns(data, size, scale, known) {
  const leaves = known?.leaves ?? new Float32Array(size * size), sizes = known?.radii ?? RADII
  if (!known) {
    for (let i = 0; i < leaves.length; i++) if (data[i * 4 + 3]) leaves[i] = leafiness(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])
    // A lawn can be as dark as a crown, but never as rough.
    const rough = roughness(data, leaves, size)
    for (let i = 0; i < leaves.length; i++) leaves[i] *= smooth(1.4, 3.6, rough[i])
  }
  const total = sums(leaves, size), row = size + 1
  // Crops are as green and as rough as trees, but a tree is dark on its shady side, against what the grass of this picture is like.
  const tone = new Float32Array(size * size), greens = new Uint32Array(256)
  let many = 0
  for (let i = 0; i < tone.length; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    tone[i] = r * .3 + g * .59 + b * .11
    if (data[i * 4 + 3] && g > Math.max(r * .97, b)) greens[tone[i] | 0]++, many++
  }
  let usual = 0
  for (let seen = 0; usual < 255 && seen < many * .7;) seen += greens[usual++]
  const dark = known?.dark ?? clamp(usual * .72, 78, 112)
  const shady = (cx, cy, radius) => {
    const reach = Math.max(2, Math.round(radius * 1.3)), around = []
    for (let y = Math.max(0, cy - reach); y <= Math.min(size - 1, cy + reach); y++) for (let x = Math.max(0, cx - reach); x <= Math.min(size - 1, cx + reach); x++) around.push(tone[y * size + x])
    const quarter = around.length >> 2
    smallest(around, quarter)
    let sum = 0
    for (let i = 0; i < quarter; i++) sum += around[i]
    return sum / quarter < dark
  }
  // The mean over a square whose half side need not be a whole number of pixels.
  const mean = (x, y, half) => {
    const x0 = Math.max(0, Math.round(x + .5 - half)), y0 = Math.max(0, Math.round(y + .5 - half))
    const x1 = Math.min(size, Math.max(x0 + 1, Math.round(x + .5 + half))), y1 = Math.min(size, Math.max(y0 + 1, Math.round(y + .5 + half)))
    return (total[y1 * row + x1] - total[y0 * row + x1] - total[y1 * row + x0] + total[y0 * row + x0]) / ((x1 - x0) * (y1 - y0))
  }
  const score = new Float32Array(size * size), widest = new Uint8Array(size * size)
  // A square as large as a circle has .89 of its radius for half a side.
  const halves = sizes.map(radius => radius * .886 / scale)
  const edge = Math.ceil(halves.at(-1) * 1.7) + 1
  // For every size the squares of mean() around a spot, the crown and what lies around it, as steps from there. Far from the edge they are the same everywhere.
  const squares = new Int32Array(halves.length * 8), areas = new Float64Array(halves.length * 2), count = halves.length
  halves.flatMap(half => [half, half * 1.62]).forEach((half, k) => {
    const middle = edge * 2, low = Math.max(0, Math.round(middle + .5 - half)) - middle, high = Math.max(low + 1, Math.round(middle + .5 + half) - middle)
    squares.set([high * row + high, low * row + high, high * row + low, low * row + low], k * 4)
    areas[k] = (high - low) * (high - low)
  })
  for (let y = edge; y < size - edge; y++) {
    for (let x = edge; x < size - edge; x++) {
      const at = y * size + x
      if (leaves[at] < .2 || mean(x, y, 1.5) < ENOUGH) continue
      let best = 0, which = 0
      const spot = y * row + x
      for (let i = 0, k = 0; i < count; i++, k += 8) {
        const inner = (total[spot + squares[k]] - total[spot + squares[k + 1]] - total[spot + squares[k + 2]] + total[spot + squares[k + 3]]) / areas[i * 2]
        const outer = (total[spot + squares[k + 4]] - total[spot + squares[k + 5]] - total[spot + squares[k + 6]] + total[spot + squares[k + 7]]) / areas[i * 2 + 1]
        // The ring around a crown that stands alone is bare.
        const ring = (outer * 2.62 - inner) / 1.62
        const value = (inner - ring * .55) * (1 + i * .11)
        if (value > best) {
          best = value
          which = i
        }
      }
      score[at] = best
      widest[at] = which
    }
  }
  const peaks = []
  for (let y = edge; y < size - edge; y++) {
    for (let x = edge; x < size - edge; x++) {
      const at = y * size + x, value = score[at]
      if (value < .2) continue
      if (value < score[at - 1] || value <= score[at + 1] || value < score[at - size] || value <= score[at + size]
        || value < score[at - size - 1] || value <= score[at + size + 1] || value < score[at - size + 1] || value <= score[at + size - 1]) continue
      peaks.push(at)
    }
  }
  peaks.sort((a, b) => score[b] - score[a])
  const crowns = [], cell = 8, columns = Math.ceil(size / cell), grid = new Map()
  const reach = Math.ceil(sizes.at(-1) * 1.8 / scale / cell)
  for (const at of peaks) {
    const x = at % size, y = Math.floor(at / size), radius = sizes[widest[at]] / scale
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell)
    let free = true
    for (let j = -reach; free && j <= reach; j++) {
      for (let i = -reach; free && i <= reach; i++) {
        for (const other of grid.get((cy + j) * columns + cx + i) ?? []) {
          if (Math.hypot(other.x - x, other.y - y) < other.reach + radius * .6 + .5) free = false
        }
      }
    }
    if (!free || !shady(x, y, radius)) continue
    let red = 0, green = 0, blue = 0, seen = 0
    const near = Math.max(1, Math.round(radius * .6))
    for (let j = -near; j <= near; j++) {
      for (let i = -near; i <= near; i++) {
        const pixel = ((y + j) * size + x + i) * 4
        red += data[pixel]
        green += data[pixel + 1]
        blue += data[pixel + 2]
        seen++
      }
    }
    const crown = { x: x + .5, y: y + .5, reach: radius, radius: radius * scale, ...leafColour(red / seen, green / seen, blue / seen) }
    crowns.push(crown)
    const key = cy * columns + cx
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key).push(crown)
  }
  return {
    crowns,
    /** The share of leaves within so many metres of a spot. */
    shareAt: (x, y, reach) => mean(Math.floor(x), Math.floor(y), reach / scale),
    /** How leafy the photograph is around a spot. Nothing outside it or where it has a gap. */
    leavesAt(x, y) {
      if (x < 2 || y < 2 || x >= size - 2 || y >= size - 2 || !data[(Math.floor(y) * size + Math.floor(x)) * 4 + 3]) return undefined
      const leafy = mean(Math.floor(x), Math.floor(y), 1.5)
      if (leafy < .1) return leafy
      let light = 0, seen = 0
      for (let j = Math.max(0, Math.floor(y) - 3); j <= Math.min(size - 1, Math.floor(y) + 3); j++) for (let i = Math.max(0, Math.floor(x) - 3); i <= Math.min(size - 1, Math.floor(x) + 3); i++) light += tone[j * size + i], seen++
      return leafy * (1 - smooth(dark * 1.05, dark * 1.3, light / seen))
    },
    colourAt(x, y) {
      const at = (Math.floor(y) * size + Math.floor(x)) * 4
      return leafColour(data[at], data[at + 1], data[at + 2])
    },
  }
}
