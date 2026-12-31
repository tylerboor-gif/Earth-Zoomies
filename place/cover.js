import { fillShapes as fillConvex } from '../src/yards/outline.js'

// The map of where grass grows, so many dots to a side of a tile, one bit each, north-west first.
export const DOTS = 2048
/** The dots that streets, walks and drives cover, in the same form. meshes: metres from the middle of the tile. */
export function stoneOf(meshes, wide, deep) {
  const shapes = []
  for (const { position, indices } of meshes) for (let i = 0; i < indices.length; i += 3) shapes.push([0, 1, 2].map(k => { const at = indices[i + k] * 3; return [(position[at] / wide + .5) * DOTS, (.5 - position[at + 1] / deep) * DOTS] }))
  const bits = new Uint8Array(DOTS * DOTS / 8)
  fillConvex(shapes, DOTS, DOTS).forEach((share, k) => { if (share > .12) bits[k >> 3] |= 1 << (k & 7) })
  return bits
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
