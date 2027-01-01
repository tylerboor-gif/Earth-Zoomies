import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { fillShapes as fillConvex } from '../src/yards/outline.js'

// What the street map says about a tile, so many dots to a side, and the finer map of where grass grows, one bit a dot, north-west first.
export const DOTS = 2048, FINE = 4096
/** The dots that streets, walks and drives cover, in the same form. meshes: metres from the middle of the tile. */
export function stoneOf(meshes, wide, deep, counts) {
  const shapes = []
  for (const { position, colour, indices } of meshes) for (let i = 0; i < indices.length; i += 3) if (!counts || counts(colour[indices[i] * 4 + 3])) shapes.push([0, 1, 2].map(k => { const at = indices[i + k] * 3; return [(position[at] / wide + .5) * FINE, (.5 - position[at + 1] / deep) * FINE] }))
  const bits = new Uint8Array(FINE * FINE / 8)
  fillConvex(shapes, FINE, FINE).forEach((share, k) => { if (share > .3) bits[k >> 3] |= 1 << (k & 7) })
  return bits
}

/** Where nobody plants a tree: streets, drives and garden walks. City sidewalks have their trees, and their kinds start at 200. */
export const lanesOf = (meshes, wide, deep) => stoneOf(meshes, wide, deep, kind => kind < 200)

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
  return Uint8Array.from(cover, value => Math.round(value * 255))
}
