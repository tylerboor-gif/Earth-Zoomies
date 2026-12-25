import { classifyRings } from '@mapbox/vector-tile'

// Where trees can stand among mapped woods, parks and roads.
const CIRCUMFERENCE = 40075016.69
export const ROAD_RADIUS = { motorway: 10, trunk: 8, primary: 7, secondary: 6, tertiary: 5.5, minor: 4.5, service: 2.3, track: 1.8, path: 1.35 }

function noise(x, y) {
  let value = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296
}

function inside(ring, x, y) {
  let result = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result
  }
  return result
}

export function treeSites(layer, tile, metersPerUnit, budget, occupied) {
  const sites = new Map()
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const { class: kind, subclass } = feature.properties
    const woodland = kind === 'wood' || ['wood', 'forest'].includes(subclass)
    if (feature.type !== 3 || (!woodland && !['park', 'garden'].includes(subclass))) continue
    for (const [ring, ...holes] of classifyRings(feature.loadGeometry())) {
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
      for (const { x, y } of ring) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
      const step = Math.max((woodland ? 15 : 22) / metersPerUnit,
        Math.sqrt((right - left) * (bottom - top) / (budget * .9)))
      for (let row = Math.floor(Math.max(0, top) / step); row * step < Math.min(tile.extent, bottom); row++) {
        for (let col = Math.floor(Math.max(0, left) / step); col * step < Math.min(tile.extent, right); col++) {
          const seedX = tile.x * 6481 + col
          const seedY = tile.y * 7691 + row
          const seed = noise(seedX, seedY)
          const x = (col + .18 + .64 * seed) * step
          const y = (row + .18 + .64 * noise(seedY, seedX)) * step
          if (x < 3 || y < 3 || x > tile.extent - 3 || y > tile.extent - 3 || !inside(ring, x, y)
            || holes.some(hole => inside(hole, x, y)) || occupied(x, y)) continue
          const key = `${Math.floor(x * metersPerUnit / 12)}/${Math.floor(y * metersPerUnit / 12)}`
          if (!sites.has(key)) sites.set(key, { x, y, seed, woodland })
        }
      }
    }
  }
  return [...sites.values()].sort((a, b) => a.seed - b.seed).slice(0, budget)
}

function projectScale(tile, zoom) {
  const scale = 1 / (2 ** zoom * tile.extent)
  const latitude = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y * scale)))
  return { scale, latitude, metersPerUnit: scale * CIRCUMFERENCE * Math.cos(latitude((tile.y + .5) * tile.extent)) }
}

export function makeRoadClearance(layer, tile, zoom) {
  if (!layer?.length) return () => false
  const cells = 20
  const ranges = Array.from({ length: cells * cells }, () => [])
  const { metersPerUnit } = projectScale(tile, zoom)
  const index = value => Math.min(cells - 1, Math.max(0, Math.floor(value / tile.extent * cells)))
  const scale = tile.extent / layer.extent
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const width = ROAD_RADIUS[tags.class]
    if (feature.type !== 2 || !width || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    const margin = (width + 2.1) / metersPerUnit
    for (const line of feature.loadGeometry()) {
      for (let j = 1; j < line.length; j++) {
        const a = line[j - 1]
        const b = line[j]
        const ax = a.x * scale, ay = a.y * scale, bx = b.x * scale, by = b.y * scale
        const dx = bx - ax, dy = by - ay
        const length = dx * dx + dy * dy
        if (length === 0) continue
        const segment = { ax, ay, dx, dy, length, radiusSquared: margin * margin }
        const left = index(Math.min(ax, bx) - margin), right = index(Math.max(ax, bx) + margin)
        const top = index(Math.min(ay, by) - margin), bottom = index(Math.max(ay, by) + margin)
        for (let y = top; y <= bottom; y++) {
          for (let x = left; x <= right; x++) ranges[y * cells + x].push(segment)
        }
      }
    }
  }
  return (x, y) => ranges[index(y) * cells + index(x)].some(({ ax, ay, dx, dy, length, radiusSquared }) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length))
    return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 < radiusSquared
  })
}
