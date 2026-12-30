// Turns open map data into the ground, forests and light of any 16 km square on
// Earth. Pure arithmetic, so it runs in a worker and in the tests.
import { SUN_AZIMUTH, SUN_ELEVATION } from '../sun.js'

export const REGION = 16384
export let CELLS = 2048
export let CELL = REGION / CELLS
export let COVER = 3072
/** Builds the next squares with this many cells across. A phone has no room for the full number. */
export function useCells(cells) {
  CELLS = cells
  CELL = REGION / cells
  COVER = cells * 1.5
}
export const TREE_CELL = 256
export const FAR_CELL = 1024
export const REGION_STEP = 3000
export const FAR_REGION = 98304
export const FAR_STEP = 18000
const RADIANS = Math.PI / 180

export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value))
export const smooth = (low, high, value) => {
  const t = clamp((value - low) / (high - low))
  return t * t * (3 - 2 * t)
}

export function noise(x, y) {
  let value = Math.imul(x | 0, 1597334677) ^ Math.imul(y | 0, 3812015801)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296
}

/** Metres in one degree of latitude and longitude on the WGS84 ellipsoid. */
export function degreeMetres(lat) {
  const s = Math.sin(lat * RADIANS), w = 1 - .00669437999 * s * s
  return { north: 6335439.327 / w ** 1.5 * RADIANS, east: 6378137 / Math.sqrt(w) * Math.cos(lat * RADIANS) * RADIANS }
}

/** The square to build for a player here. Centres sit on a fixed lattice, so neighbours agree. */
export function regionAt(lat, lon, far = false) {
  const size = far ? FAR_REGION : REGION, step = far ? FAR_STEP : REGION_STEP
  const stepLat = step / 111195
  const row = Math.round(lat / stepLat)
  const centreLat = row * stepLat
  if (Math.abs(centreLat) > 80) return undefined
  const metres = degreeMetres(centreLat)
  const columns = Math.round(360 * metres.east / step)
  const column = Math.round(lon / 360 * columns)
  const centreLon = column / columns * 360
  const halfLat = size / 2 / metres.north, halfLon = size / 2 / metres.east
  return {
    id: `${far ? 'far' : 'near'}/${row}/${column}`, name: 'Live ground', live: true, far, lat: centreLat, lon: centreLon,
    south: centreLat - halfLat, north: centreLat + halfLat, west: centreLon - halfLon, east: centreLon + halfLon,
    width: size, height: size, rootNode: size / 16, smallestNode: size / 128, treeCell: TREE_CELL, sunAzimuth: SUN_AZIMUTH, sunElevation: SUN_ELEVATION,
  }
}

export const mercatorX = lon => (lon + 180) / 360
export const mercatorY = lat => (1 - Math.asinh(Math.tan(lat * RADIANS)) / Math.PI) / 2

export function mercatorTiles({ west, east, south, north }, zoom, margin = 0) {
  const n = 2 ** zoom
  const tiles = []
  const top = Math.max(0, Math.floor(mercatorY(north) * n - margin)), bottom = Math.min(n - 1, Math.floor(mercatorY(south) * n + margin))
  for (let y = top; y <= bottom; y++) {
    for (let x = Math.floor(mercatorX(west) * n - margin); x <= Math.floor(mercatorX(east) * n + margin); x++) {
      tiles.push({ x, y, column: ((x % n) + n) % n, zoom })
    }
  }
  return tiles
}

/** Resample decoded elevation tiles onto the square grid of the region. */
export function gridHeights(place, tiles, zoom) {
  const lookup = new Map(tiles.map(tile => [`${tile.x}/${tile.y}`, tile.heights]))
  const size = 2 ** zoom * 256
  const heights = new Float32Array(CELLS * CELLS)
  const columns = Array.from({ length: CELLS }, (_, i) =>
    mercatorX(place.west + (i + .5) / CELLS * (place.east - place.west)) * size - .5)
  const pixel = (x, y) => {
    const tile = lookup.get(`${x >> 8}/${y >> 8}`)
    return tile ? tile[(y & 255) * 256 + (x & 255)] : 0
  }
  for (let j = 0; j < CELLS; j++) {
    const y = mercatorY(place.north - (j + .5) / CELLS * (place.north - place.south)) * size - .5
    const y0 = Math.floor(y), fy = y - y0
    let last, a, b, c, d
    for (let i = 0; i < CELLS; i++) {
      const x = columns[i], x0 = Math.floor(x), fx = x - x0
      if (x0 !== last) {
        a = pixel(x0, y0); b = pixel(x0 + 1, y0); c = pixel(x0, y0 + 1); d = pixel(x0 + 1, y0 + 1)
        last = x0
      }
      const top = a + (b - a) * fx
      heights[j * CELLS + i] = Math.max(0, top + (c + (d - c) * fx - top) * fy)
    }
  }
  return heights
}

/** A box blur in both directions, repeated edges, on a square grid. */
export function blur(source, size, radius) {
  const across = new Float32Array(source.length), result = new Float32Array(source.length)
  const scale = 1 / (radius * 2 + 1)
  for (const [from, to, step, stride] of [[source, across, 1, size], [across, result, size, 1]]) {
    for (let line = 0; line < size; line++) {
      const start = line * stride
      const at = i => from[start + Math.max(0, Math.min(size - 1, i)) * step]
      let sum = 0
      for (let i = -radius; i <= radius; i++) sum += at(i)
      for (let i = 0; i < size; i++) {
        to[start + i * step] = sum * scale
        sum += at(i + radius + 1) - at(i - radius)
      }
    }
  }
  return result
}

/**
 * Gullies that run down the slope, as rain cuts them. Each cell holds a few
 * ridges lined up with the fall of the land, and neighbours blend together.
 */
function gullies(scale, originX, originY) {
  const firstX = Math.floor(originX / scale) - 2, firstY = Math.floor((originY - CELLS) / scale) - 2
  const columns = Math.ceil(CELLS / scale) + 5
  const spots = new Float32Array(columns * columns * 2)
  for (let j = 0; j < columns; j++) {
    for (let i = 0; i < columns; i++) {
      spots[(j * columns + i) * 2] = i + noise(firstX + i, firstY + j)
      spots[(j * columns + i) * 2 + 1] = j + noise(firstY + j + 911, firstX + i)
    }
  }
  return (px, py, sx, sy, out) => {
    const x = px / scale - firstX, y = py / scale - firstY
    const cx = Math.floor(x), cy = Math.floor(y)
    let total = 1e-6, wave = 0, slope = 0
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const at = (j * columns + i) * 2
        const dx = x - spots[at], dy = y - spots[at + 1]
        let weight = 1 - (dx * dx + dy * dy) * .55
        if (weight <= 0) continue
        weight *= weight * weight
        const phase = (dx * sx + dy * sy) * 6.2832
        total += weight
        wave += Math.cos(phase) * weight
        slope -= Math.sin(phase) * weight
      }
    }
    out[0] = wave / total
    out[1] = slope / total * sx
    out[2] = slope / total * sy
  }
}

/** The direction of the surface with rain gullies added, and how open each hollow is. */
export function reliefMap(place, heights, calm) {
  const cell = place.width / CELLS
  const size = CELLS
  const ground = blur(heights, size, 1)
  const hollow = blur(blur(heights, size, 6), size, 6)
  const relief = new Uint8Array(size * size * 4)
  const originX = Math.round(place.lon * degreeMetres(place.lat).east / cell), originY = Math.round(place.lat * degreeMetres(place.lat).north / cell)
  const wide = gullies(24, originX, originY), narrow = gullies(9.5, originX, originY)
  const out = [0, 0, 0]
  for (let j = 0; j < size; j++) {
    const up = Math.max(0, j - 1) * size, down = Math.min(size - 1, j + 1) * size
    for (let i = 0; i < size; i++) {
      const at = j * size + i
      let east = (ground[j * size + Math.min(size - 1, i + 1)] - ground[j * size + Math.max(0, i - 1)]) / (2 * cell)
      let north = (ground[up + i] - ground[down + i]) / (2 * cell)
      const slope = Math.hypot(east, north)
      // Radar heights ripple by a metre or two on flat land, which is not real relief.
      const keep = smooth(.01, .10, slope) * (1 - .8 * calm[at])
      let wave = 0
      if (slope > .07) {
        const px = originX + i, py = originY - j
        const strength = smooth(.07, .5, slope)
        const ax = -north / slope, ay = east / slope
        wide(px, py, ax, ay, out)
        wave = out[0] * .6
        east += out[1] * strength * .30
        north += out[2] * strength * .30
        narrow(px, py, ax, ay, out)
        wave += out[0] * .4
        east += out[1] * strength * .26
        north += out[2] * strength * .26
        wave *= strength
      }
      east *= keep
      north *= keep
      const length = Math.sqrt(east * east + north * north + 1)
      const open = .5 + (heights[at] - hollow[at]) * .012 * keep + wave * .18
      relief[at * 4] = Math.round((.5 - east / length * .5) * 255)
      relief[at * 4 + 1] = Math.round((.5 - north / length * .5) * 255)
      relief[at * 4 + 2] = Math.round(clamp(open) * 255)
      relief[at * 4 + 3] = 255
    }
  }
  return relief
}

/** Red is sun after mountain shadows, green is open sky, blue is sun before trees shade it. */
export function lightMap(place, heights, canopy) {
  const size = CELLS, cell = place.width / CELLS
  const light = new Uint8Array(size * size * 4)
  const east = Math.sin(place.sunAzimuth), north = Math.cos(place.sunAzimuth)
  // March away from the sun, carrying the height of the shadow's top.
  const step = east < 0 ? 1 : -1
  const drift = north / Math.abs(east)
  const fall = cell * Math.hypot(1, drift) * Math.tan(place.sunElevation)
  let shadow = new Float32Array(size).fill(-1e4), next = new Float32Array(size)
  const sun = new Float32Array(size * size)
  for (let n = 0, i = step > 0 ? 0 : size - 1; n < size; n++, i += step) {
    for (let j = 0; j < size; j++) {
      const from = clamp(j - drift, 0, size - 1.001), k = Math.floor(from), f = from - k
      const top = shadow[k] + (shadow[k + 1] - shadow[k]) * f - fall
      const ground = heights[j * size + i]
      sun[j * size + i] = 1 - smooth(-.5 * cell, 1.1 * cell, top - ground)
      next[j] = Math.max(top, ground)
    }
    ;[shadow, next] = [next, shadow]
  }
  const small = size / 4
  const coarse = new Float32Array(small * small)
  for (let j = 0; j < small; j++) for (let i = 0; i < small; i++) coarse[j * small + i] = heights[(j * 4 + 2) * size + i * 4 + 2]
  const shut = new Float32Array(small * small)
  for (const [radius, reach] of [[3, 170], [10, 560], [30, 1700]]) {
    const wide = blur(coarse, small, radius)
    for (let i = 0; i < shut.length; i++) shut[i] += clamp((wide[i] - coarse[i]) / reach / (cell / CELL), 0, .5)
  }
  const sky = blur(shut, small, 1)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const at = j * size + i
      const open = clamp(1 - sky[(j >> 2) * small + (i >> 2)] * 1.5, .25, 1)
      light[at * 4] = Math.round(sun[at] * (1 - canopy[at] * .55) * 255)
      light[at * 4 + 1] = Math.round(open * (1 - canopy[at] * .35) * 255)
      light[at * 4 + 2] = Math.round(sun[at] * 255)
      light[at * 4 + 3] = 255
    }
  }
  return light
}

/** Take the morning light left in the satellite picture out, so that the game's own sun can replace it. */
export function flatten(place, colour, heights) {
  const size = CELLS, cell = place.width / CELLS
  const azimuth = (place.lat >= 0 ? 152 : 42) * RADIANS, elevation = 52 * RADIANS
  const sx = Math.sin(azimuth) * Math.cos(elevation), sy = Math.cos(azimuth) * Math.cos(elevation), sz = Math.sin(elevation)
  for (let j = 0; j < size; j++) {
    const up = Math.max(0, j - 1) * size, down = Math.min(size - 1, j + 1) * size
    for (let i = 0; i < size; i++) {
      const at = j * size + i
      const east = (heights[j * size + Math.min(size - 1, i + 1)] - heights[j * size + Math.max(0, i - 1)]) / (2 * cell)
      const north = (heights[up + i] - heights[down + i]) / (2 * cell)
      const facing = (sz - east * sx - north * sy) / Math.sqrt(1 + east * east + north * north)
      const gain = clamp((sz / Math.max(facing, .2)) ** .18, .85, 1.25)
      for (let k = 0; k < 3; k++) colour[at * 4 + k] = Math.min(255, colour[at * 4 + k] * gain)
    }
  }
}

/** Which square of the grid a tree stands in. */
export function cellOf(trees, tree, width, height, size) {
  const columns = width / size, rows = height / size
  return Math.min(rows - 1, Math.floor(trees[tree * 4 + 1] / 65535 * rows)) * columns
    + Math.min(columns - 1, Math.floor(trees[tree * 4] / 65535 * columns))
}

/** Runs of trees that share a square: its number, the first tree, how many, and the tallest in decimetres. */
export function treeRuns(trees, width, height, size) {
  const runs = []
  const count = trees.length / 4
  let index = 0
  while (index < count) {
    const start = index
    const cell = cellOf(trees, start, width, height, size)
    let tallest = 0
    while (index < count && cellOf(trees, index, width, height, size) === cell) tallest = Math.max(tallest, trees[index++ * 4 + 2] & 1023)
    runs.push(cell, start, index - start, tallest)
  }
  return new Uint32Array(runs)
}
