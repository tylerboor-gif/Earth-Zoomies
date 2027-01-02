import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { spread } from '../src/yards/spread.js'

// What the street map says about a tile, so many dots to a side, and the finer map of where grass grows, one bit a dot, north-west first.
export const DOTS = 2048, FINE = 4096
/**
 * The dots that streets, walks and drives cover, in the same form. meshes: metres from the middle of the tile.
 * lanes: also where nobody plants a tree, which is streets, drives and garden walks. City sidewalks have their trees, and their kinds start at 200.
 */
export function stoneOf(meshes, wide, deep) {
  const ROWS = 4, BAND = 512, all = new Float32Array(FINE * BAND), free = new Float32Array(FINE * BAND), stone = new Uint8Array(FINE * FINE / 8), lanes = new Uint8Array(FINE * FINE / 8)
  // A band of rows at a time, since the whole would take a hundred megabytes. A tile has a hundred thousand of these triangles, most of them a few dots high, so each is marked
  // without any list.
  for (let band = 0; band < FINE; band += BAND) {
    for (const { position, colour, indices } of meshes) for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
      const ay = (.5 - position[a + 1] / deep) * FINE, by = (.5 - position[b + 1] / deep) * FINE, cy = (.5 - position[c + 1] / deep) * FINE
      const last = Math.min((band + BAND) * ROWS - 1, Math.ceil(Math.max(ay, by, cy) * ROWS - .5) - 1)
      let row = Math.max(band * ROWS, Math.ceil(Math.min(ay, by, cy) * ROWS - .5))
      if (row > last) continue
      const ax = (position[a] / wide + .5) * FINE, bx = (position[b] / wide + .5) * FINE, cx = (position[c] / wide + .5) * FINE, lane = !colour || colour[indices[i] * 4 + 3] < 200
      for (; row <= last; row++) {
        const y = (row + .5) / ROWS, line = ((row >> 2) - band) * FINE
        let from = Infinity, to = -Infinity
        if (cy > y !== ay > y) { const x = cx + (ax - cx) * (y - cy) / (ay - cy); from = x; to = x }
        if (ay > y !== by > y) { const x = ax + (bx - ax) * (y - ay) / (by - ay); if (x < from) from = x; if (x > to) to = x }
        if (by > y !== cy > y) { const x = bx + (cx - bx) * (y - by) / (cy - by); if (x < from) from = x; if (x > to) to = x }
        if (from < 0) from = 0
        if (to > FINE) to = FINE
        for (let x = Math.floor(from); x < to; x++) {
          const share = ((to < x + 1 ? to : x + 1) - (from > x ? from : x)) / ROWS
          all[line + x] += share
          if (lane) free[line + x] += share
        }
      }
    }
    for (let k = 0, at = band * FINE; k < all.length; k++, at++) {
      if (all[k] > .3) stone[at >> 3] |= 1 << (at & 7)
      if (free[k] > .3) lanes[at >> 3] |= 1 << (at & 7)
    }
    all.fill(0)
    free.fill(0)
  }
  return { stone, lanes }
}

/** These lanes, and what the photograph has shown since. */
export function moreLanes(lanes, mesh, wide, deep) {
  const more = stoneOf([mesh], wide, deep).lanes
  for (let k = 0; k < more.length; k++) more[k] |= lanes?.[k] ?? 0
  return more
}

/** Tells whether a spot, across and down the tile from 0 to 1, is sand. */
export function sandOf(streets) {
  const size = 256, shapes = [], layer = streets?.byteLength ?? streets?.length ? new VectorTile(new PbfReader(new Uint8Array(streets))).layers.landcover : undefined
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i)
    if (feature.type === 3 && feature.properties.class === 'sand') shapes.push(feature.loadGeometry().map(ring => ring.map(({ x, y }) => [x / layer.extent * size, y / layer.extent * size])))
  }
  if (!shapes.length) return () => false
  const cover = fillShapes(shapes, size), last = value => Math.max(0, Math.min(size - 1, Math.floor(value * size)))
  return (u, v) => cover[last(v) * size + last(u)] > 127
}

/** Fills shapes that may lie over each other, each a list of rings with its holes. Returns how much of each pixel is covered, 0 to 255. */
export function fillShapes(shapes, size) {
  const ROWS = 4, cover = new Float32Array(size * size)
  for (const rings of shapes) {
    const crossings = new Map()
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      let [ax, ay] = ring[j], [bx, by] = ring[i]
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay]
      const last = Math.min(size * ROWS - 1, Math.ceil(by * ROWS - .5) - 1)
      for (let row = Math.max(0, Math.ceil(ay * ROWS - .5)); row <= last; row++) {
        const cut = ax + (bx - ax) * ((row + .5) / ROWS - ay) / (by - ay)
        crossings.has(row) ? crossings.get(row).push(cut) : crossings.set(row, [cut])
      }
    }
    for (const [row, cuts] of crossings) {
      cuts.sort((a, b) => a - b)
      const line = Math.floor(row / ROWS) * size
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const from = Math.max(0, cuts[k]), to = Math.min(size, cuts[k + 1])
        for (let x = Math.floor(from); x < to; x++) cover[line + x] = Math.min(1, cover[line + x] + (Math.min(to, x + 1) - Math.max(from, x)) / ROWS)
      }
    }
  }
  return spread(Uint8Array, cover, value => Math.round(value * 255))
}
