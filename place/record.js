import { Mesh, STRIDE } from '../src/city/tile.js'
import { tidy } from './tidy.js'

export const SIZE = STRIDE / 4
/** The kind of stroke for ground that the map knows nothing of. */
export const BANK = 35

/**
 * Takes down the same strokes that the browser game draws, but remembers which building each belongs to.
 * The small parts are kept in a mesh of their own, so that a building seen from afar can leave them out.
 */
export class PlaceMesh extends Mesh {
  constructor() {
    super()
    this.tiny = new Mesh()
    this.ranges = []
    // First and last corner of every box, one after the other.
    this.tiny.boxes = []
    this.boxes = []
    const box = Mesh.prototype.box
    for (const mesh of [this, this.tiny]) mesh.box = function (...values) {
      const from = this.count
      box.apply(this, values)
      this.boxes.push(from, this.count)
    }
  }

  get small() {
    return Object.assign(this.tiny, { anchor: this.anchor, seed: this.seed, sink: this.sink, unseen: this.unseen })
  }

  start(building) {
    const now = [this.coarse.length, this.fine.length, this.detailed.length, this.tiny.coarse.length, this.boxes.length, this.tiny.boxes.length]
    if (this.open) this.open.to = now
    this.open = { building, from: now }
    this.ranges.push(this.open)
    if (this.ranges.length % 64 === 0) tidy()
  }

  /** Beside a raised drive the lawn rises to its edge, p to q. outs: which way is off the drive at each end. */
  bank(p, q, outs, groundAt) {
    const [a, b] = [p, q].map((top, k) => {
      const reach = .25 + Math.max(0, top[2] - groundAt(top[0], top[1])) * 2.6, x = top[0] + outs[k][0] * reach, y = top[1] + outs[k][1] * reach
      return [x, y, groundAt(x, y) - .03]
    })
    const n = [outs[0][0] * .35, outs[0][1] * .35, .94], [i, j, k, l] = [p, q, b, a].map(([x, y, z], at) => this.vertex([x, y, at < 2 ? z - .02 : z], 0, 0, 0, 0, [92, 104, 66], n, BANK))
    this.indices.push(i, j, k, i, k, l)
  }

  /** The triangles are counted, so a dropped one stays as three times the same corner. */
  dropCliffs() {
    const before = this.coarse
    super.dropCliffs()
    const kept = this.coarse
    let k = 0
    for (let i = 0; i < before.length; i += 3) {
      if (kept[k] === before[i] && kept[k + 1] === before[i + 1] && kept[k + 2] === before[i + 2]) k += 3
      else before[i + 1] = before[i + 2] = before[i]
    }
    this.coarse = this.indices = before
  }

  finish() {
    this.start()
    this.ranges.pop()
    // A tile is kept for as long as he is near, so its lists give up their spare room.
    for (const mesh of [this, this.tiny]) {
      for (const name of ['coarse', 'fine', 'detailed']) mesh[name] = new Uint32Array(mesh[name])
      mesh.indices = mesh.coarse
      mesh.boxes = new Uint32Array(mesh.boxes)
      mesh.floats = mesh.floats.slice(0, mesh.count * SIZE)
      mesh.bytes = new Uint8Array(mesh.floats.buffer)
      mesh.room = mesh.count
    }
    return undefined
  }

  finishPatches() { return [] }
}

const wallKinds = new Set([1, 2, 3, 4, 5, 12, 19])

/** One corner as plain numbers. */
export function corner({ floats, bytes }, index) {
  const at = index * SIZE, b = index * STRIDE + 28
  return { p: [floats[at], floats[at + 1], floats[at + 2]], u: floats[at + 3], v: floats[at + 4], width: floats[at + 5], top: floats[at + 6],
    colour: [bytes[b], bytes[b + 1], bytes[b + 2]], seed: bytes[b + 3] / 255, n: [0, 1, 2].map(i => (bytes[b + 4 + i] - 128) / 127),
    kind: bytes[b + 8], flag: bytes[b + 9], sink: bytes[b + 10], family: bytes[b + 11] }
}

/** The strokes of one range: walls as rectangles, gables, and all other triangles. close: with the small parts. */
export function strokes(mesh, { from, to }, close = true) {
  const walls = [], faces = []
  const read = (source, list, first, last, small, boxes) => {
    // Boxes come in the order they were drawn, and so do most triangles.
    let next = 0
    const boxOf = index => {
      if (!(boxes[next] <= index)) next = 0
      while (next < boxes.length && boxes[next + 1] <= index) next += 2
      return next < boxes.length && boxes[next] <= index ? next >> 1 : -1
    }
    for (let i = first; i < last;) {
      const [a, b, c] = [list[i], list[i + 1], list[i + 2]]
      if (a === b) {
        i += 3
        continue
      }
      const one = corner(source, a), quad = i + 5 < last && list[i + 3] === a && list[i + 4] === c && b === a + 1 && c === a + 2 && list[i + 5] === a + 3
      const box = boxOf(a)
      const corners = [one, corner(source, b), corner(source, c)]
      if (quad) corners.push(corner(source, a + 3))
      const upright = Math.abs(corners[0].n[2]) < .02
      if (box < 0 && quad && upright && wallKinds.has(one.kind)) walls.push({ corners, ...one, small })
      else faces.push({ corners, kind: one.kind, flag: one.flag, family: one.family, seed: one.seed, colour: one.colour, n: one.n, small, box: box < 0 ? undefined : `${small ? 's' : 'c'}${box}` })
      i += quad ? 6 : 3
    }
  }
  read(mesh, mesh.coarse, from[0], to[0], false, mesh.boxes.subarray(from[4], to[4]))
  if (close) {
    read(mesh, mesh.fine, from[1], to[1], true, mesh.boxes.subarray(from[4], to[4]))
    read(mesh, mesh.detailed, from[2], to[2], true, mesh.boxes.subarray(from[4], to[4]))
    read(mesh.tiny, mesh.tiny.coarse, from[3], to[3], true, mesh.tiny.boxes.subarray(from[5], to[5]))
  }
  return { walls, faces }
}
