// Streets on steep land are cut into the slope, level from side to side. Heights 30 m apart can't show that: the road folds with the large triangles of the ground.
import { styleAt } from '../src/city/identify.js'
import { roadWidths } from '../src/city/road-widths.js'
import { AMERICA, turningCircles } from '../src/city/turning-circles.js'

/** Cells to a side of a tile whose ground is even, and of one in the hills: 30 m and 7.5 m near the middle latitudes. */
export const EVEN = 64, HILLY = 256
const STEP = 4, SHOULDER = 2.2, BANK = 15, MOST = 7, RIM = 14
// How steep a street has to lean to the side, and which share of a tile's streets has to.
const TILT = .15, SHARE = .02
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t) }

/** Middle lines of the streets that lie on the ground, as [east, north] in metres from the middle of the tile, with half their width. */
export function gradedRoads({ transportation: layer, building: homes }, lat, lon, wide, deep) {
  const widths = roadWidths(lat, lon), roads = [], place = (u, v) => [(u - .5) * wide, (.5 - v) * deep]
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { class: kind, brunnel } = feature.properties
    if (feature.type !== 2 || !widths[kind] || brunnel || kind === 'path') continue
    for (const line of feature.loadGeometry()) if (line.length > 1) roads.push({ half: widths[kind] / 2, line: line.map(({ x, y }) => [(x / layer.extent - .5) * wide, (.5 - y / layer.extent) * deep]) })
  }
  if (!AMERICA.includes(styleAt(lat, lon))) return roads
  // A circle is level, too.
  const rings = []
  for (let i = 0; i < (homes?.length ?? 0); i++) for (const line of homes.feature(i).loadGeometry()) {
    const ring = line.slice(0, -1).map(({ x, y }) => place(x / homes.extent, y / homes.extent))
    if (ring.length > 2) rings.push({ ring, area: Math.abs(ring.reduce((sum, [x, y], k) => { const [p, q] = ring[(k + 1) % ring.length]; return sum + x * q - p * y }, 0)) / 2 })
  }
  for (const { p, r } of turningCircles(layer, place, rings)) roads.push({ half: r, line: [p, [p[0] + .1, p[1]]] })
  return roads
}

/** The road as spots every few metres: east, north, which way is across, and the height along its middle, without the small waves. */
function spotsOf({ line }, height) {
  const spots = []
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], long = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(long / STEP)
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) spots.push([a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps, (a[1] - b[1]) / (long || 1), (b[0] - a[0]) / (long || 1)])
  }
  const raw = spots.map(([x, y]) => height(x, y)), last = raw.length - 1
  // The window is narrower near both ends, so that streets that meet keep one height there.
  return spots.map((spot, n) => {
    const reach = Math.min(5, n, last - n)
    let sum = 0
    for (let k = -reach; k <= reach; k++) sum += raw[n + k]
    return [...spot, sum / (reach * 2 + 1)]
  })
}

/** Heights of a tile on a square grid, half a cell beyond each edge: { grid, size }. sample: metres above the sea at u, v, across and down from 0 to 1. isBed: whether water stands at u, v, where no bank may rise; with it the cells are small whatever the streets do. */
export function gradedGround(sample, roads, wide, deep, isBed) {
  const gridOf = cells => { const size = cells + 2, grid = new Float32Array(size * size); for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) grid[j * size + i] = sample((i - .5) / cells, (j - .5) / cells); return { grid, size } }
  const height = (x, y) => sample(x / wide + .5, .5 - y / deep), inside = (x, y) => Math.abs(x) < wide / 2 && Math.abs(y) < deep / 2
  const lines = roads.map(road => ({ ...road, spots: spotsOf(road, height).filter(([x, y]) => inside(x, y)) }))
  let tilted = 0
  for (const { half, spots } of lines) for (const [x, y, p, q] of spots) if (Math.abs(height(x + p * half, y + q * half) - height(x - p * half, y - q * half)) > half * 2 * TILT) tilted++
  const even = gridOf(EVEN)
  // A finer ground costs half a second and twice the triangles in the streets, so a few ramps in a flat city are no reason for it.
  if (!isBed && (tilted < 30 || tilted < lines.reduce((sum, { spots }) => sum + spots.length, 0) * SHARE)) return even
  const { grid, size } = gridOf(HILLY), cell = Math.max(wide, deep) / HILLY, sums = new Float32Array(size * size), shares = new Float32Array(size * size), near = new Float32Array(size * size)
  for (const { half, spots } of lines) {
    const level = half + SHOULDER + cell, reach = Math.ceil((level + BANK) / cell)
    for (const [x, y, , , up] of spots) {
      const u = (x / wide + .5) * HILLY + .5, v = (.5 - y / deep) * HILLY + .5
      for (let j = Math.max(0, Math.floor(v) - reach); j <= Math.min(size - 1, v + reach); j++) for (let i = Math.max(0, Math.floor(u) - reach); i <= Math.min(size - 1, u + reach); i++) {
        const away = Math.hypot((i - u) * wide, (j - v) * deep) / HILLY, k = j * size + i, share = 1 / (away * away + 9) ** 3
        sums[k] += up * share
        shares[k] += share
        near[k] = Math.max(near[k], 1 - smooth(level, level + BANK, away))
      }
    }
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i
    if (!near[k]) continue
    // The tile next door has to meet this one.
    const rim = Math.min(i - .5, HILLY + .5 - i) * wide / HILLY, edge = Math.min(rim, Math.min(j - .5, HILLY + .5 - j) * deep / HILLY)
    grid[k] += clamp(sums[k] / shares[k] - grid[k], -MOST, isBed?.((i - .5) / HILLY, (j - .5) / HILLY) ? 0 : MOST) * near[k] * smooth(2, RIM, edge)
  }
  return { grid, size }
}
