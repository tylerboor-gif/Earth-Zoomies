// Outside the United States the elevation map saw the roofs beside a river and smeared them over the water, so rivers ran over hills of ten metres.
// Water has no hills: whatever stands up from it and is shorter than some hundred metres goes. A river's own fall stays, and so does a weir.
import { classifyRings } from '@mapbox/vector-tile'
import { spread } from '../src/yards/spread.js'

// More than MOST is a hole in the map, not a roof.
const SIZE = 256, REACH = 400, BLEND = 60, SMOOTH = 5, MOST = 40, BED = .7, LEAST = 1e4
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

/** The lowest (way 1) or highest (way -1) of each value's neighbours within reach, along a line of `count` values `step` apart. Infinite values don't count. */
function slide(values, start, step, count, reach, way, out) {
  const queue = new Int32Array(count)
  let head = 0, tail = 0
  for (let i = 0; i < count + reach; i++) {
    if (i < count) {
      const value = values[start + i * step] * way
      while (tail > head && values[start + queue[tail - 1] * step] * way >= value) tail--
      queue[tail++] = i
    }
    const at = i - reach
    if (at < 0) continue
    while (queue[head] < at - reach) head++
    out[start + at * step] = values[start + queue[head] * step]
  }
}

/** Without what stands up from it and is narrower than twice the reach. values: wide by high, NaN where there is no water. */
export function opened(values, wide, high, reach) {
  let now = Float64Array.from(values)
  for (const way of [1, -1]) {
    for (let k = 0; k < now.length; k++) if (Number.isNaN(values[k])) now[k] = Infinity * way
    const next = new Float64Array(now.length), last = new Float64Array(now.length)
    for (let j = 0; j < high; j++) slide(now, j * wide, 1, wide, reach, way, next)
    for (let i = 0; i < wide; i++) slide(next, i, wide, high, reach, way, last)
    now = last
  }
  return now
}

/** Where a line of the raster lies in a shape: pairs of from and to. line: its y, or its x with turned. */
function spans(rings, line, turned) {
  const found = []
  for (const ring of rings) for (let n = 1; n < ring.length; n++) {
    const [[ax, ay], [bx, by]] = turned ? [[ring[n - 1][1], ring[n - 1][0]], [ring[n][1], ring[n][0]]] : [ring[n - 1], ring[n]]
    if (ay > line !== by > line) found.push(ax + (line - ay) / (by - ay) * (bx - ax))
  }
  return found.sort((a, b) => a - b)
}

/** The mean of the values around each spot, which reaches as far over the shore as around it. sums and counts change. */
function smoothed(values, wide, high) {
  let sums = Float64Array.from(values, value => Number.isNaN(value) ? 0 : value), counts = Float64Array.from(values, value => Number.isNaN(value) ? 0 : 1)
  const along = (from, start, step, count, out) => {
    let sum = 0
    for (let i = -SMOOTH; i < count; i++) {
      if (i + SMOOTH < count) sum += from[start + (i + SMOOTH) * step]
      if (i - SMOOTH - 1 >= 0) sum -= from[start + (i - SMOOTH - 1) * step]
      if (i >= 0) out[start + i * step] = sum
    }
  }
  const both = from => {
    const next = new Float64Array(from.length), last = new Float64Array(from.length)
    for (let j = 0; j < high; j++) along(from, j * wide, 1, wide, next)
    if (high === 1) return next
    for (let i = 0; i < wide; i++) along(next, i, wide, high, last)
    return last
  }
  sums = both(sums)
  counts = both(counts)
  return sums.map((sum, k) => counts[k] > .5 ? sum / counts[k] : NaN)
}

/**
 * sample: metres above the sea at u, v, across and down from 0 to 1. layer: the water of the street map. wide, deep: the tile in metres.
 * Returns undefined where the water is level already, and else { ground, water, isBed }: both heights at u, v, and whether water stands there. The bed lies a little under the water,
 * which runs on under the banks, so the ground itself draws the shore.
 */
export function levelWater(sample, layer, wide, deep) {
  const shapes = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { brunnel, intermittent, class: kind } = feature.properties
    if (feature.type !== 3 || brunnel || intermittent || kind === 'swimming_pool') continue
    for (const rings of classifyRings(feature.loadGeometry())) shapes.push(rings.map(ring => ring.map(({ x, y }) => [x / layer.extent * SIZE, y / layer.extent * SIZE])))
  }
  if (!shapes.length) return undefined
  const level = new Float64Array(SIZE * SIZE).fill(NaN), cell = wide / SIZE, reach = Math.round(REACH / cell)
  // Along the four edges only what both tiles know may count, so each edge is a line of its own: north, south, west, east.
  const edges = [0, 1, 2, 3].map(() => ({ level: new Float64Array(SIZE).fill(NaN), most: 0 }))
  const put = (into, at, value, was) => { into[at] = value < was - MOST ? was : Number.isNaN(into[at]) ? value : Math.min(into[at], value); return was - into[at] }
  let moved = 0
  for (const rings of shapes) {
    const xs = rings[0].map(([x]) => x), ys = rings[0].map(([, y]) => y), x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), w = Math.min(SIZE, Math.ceil(Math.max(...xs))) - x0, h = Math.min(SIZE, Math.ceil(Math.max(...ys))) - y0
    if (w > 0 && h > 0) {
      const values = new Float64Array(w * h).fill(NaN)
      for (let j = 0; j < h; j++) {
        const at = spans(rings, y0 + j + .5)
        for (let n = 1; n < at.length; n += 2) for (let i = Math.max(0, Math.ceil(at[n - 1] - .5) - x0); i < w && x0 + i + .5 < at[n]; i++) values[j * w + i] = sample((x0 + i + .5) / SIZE, (y0 + j + .5) / SIZE)
      }
      const low = opened(values, w, h, reach)
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!Number.isNaN(values[j * w + i]) && put(level, (y0 + j) * SIZE + x0 + i, low[j * w + i], values[j * w + i]) > 2) moved++
    }
    edges.forEach((edge, side) => {
      const turned = side > 1, at = spans(rings, side % 2 ? SIZE - 1e-3 : 1e-3, turned), line = new Float64Array(SIZE).fill(NaN)
      if (!at.length) return
      for (let n = 1; n < at.length; n += 2) for (let i = Math.max(0, Math.ceil(at[n - 1] - .5)); i < SIZE && i + .5 < at[n]; i++) line[i] = turned ? sample(side % 2, (i + .5) / SIZE) : sample((i + .5) / SIZE, side % 2)
      const low = opened(line, SIZE, 1, reach)
      for (let i = 0; i < SIZE; i++) if (!Number.isNaN(line[i])) edge.most = Math.max(edge.most, put(edge.level, i, low[i], line[i]))
    })
  }
  const inside = moved * cell * deep / SIZE > LEAST
  if (!inside && edges.every(({ most }) => most < 2)) return undefined
  // wet: 1 in the water, 0 on land. smooth: how high it stands there and a little beyond.
  const made = (values, high) => ({ wet: spread(Float32Array, values, value => Number.isNaN(value) ? 0 : 1), smooth: smoothed(values, SIZE, high) })
  const whole = inside ? made(level, SIZE) : undefined, lines = edges.map(({ level, most }) => most < 2 ? undefined : made(level, 1))
  /** [water, ground] as one of these says it, from the four values around a spot. */
  const read = (of, up, p, q) => {
    if (!of) return [up, up]
    const i = Math.min(SIZE - 2, Math.floor(p)), j = Math.min(SIZE - 2, Math.floor(q)), s = p - i, t = q - j
    let wet = 0, sum = 0, share = 0
    for (const [k, part] of [[j * SIZE + i, (1 - s) * (1 - t)], [j * SIZE + i + 1, s * (1 - t)], [(j + 1) * SIZE + i, (1 - s) * t], [(j + 1) * SIZE + i + 1, s * t]]) {
      if (!part || Number.isNaN(of.smooth[k])) continue
      wet += of.wet[k] * part
      sum += of.smooth[k] * part
      share += part
    }
    if (!share) return [up, up]
    const water = sum / share
    // Banks are steep, and the slope belongs on the land, where the photograph shows a quay and not the river.
    return [water, wet > .25 ? Math.min(up, water - BED) : up]
  }
  const at = (u, v) => {
    // Near an edge the line of that edge takes over.
    const up = sample(u, v), spot = value => clamp(value * SIZE - .5, 0, SIZE - 1)
    const far = [v * deep, (1 - v) * deep, u * wide, (1 - u) * wide].map(far => clamp(far / BLEND, 0, 1)), own = Math.min(...far), side = far.indexOf(own), one = own > 0 ? read(whole, up, spot(u), spot(v)) : [up, up]
    if (own === 1) return one
    const two = read(lines[side], up, spot(side > 1 ? v : u), 0)
    return one.map((value, k) => value * own + two[k] * (1 - own))
  }
  return { ground: (u, v) => at(u, v)[1], water: (u, v) => at(u, v)[0], isBed: (u, v) => { const [water, ground] = at(u, v); return ground < water - BED / 2 } }
}
