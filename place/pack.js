// The binary form in which a place reaches Unreal. PlaceFile.h reads it. Little-endian, every block starts at a
// multiple of eight: four letters, the size of the block in bytes, then the block.
const LETTERS = text => text.charCodeAt(0) | text.charCodeAt(1) << 8 | text.charCodeAt(2) << 16 | text.charCodeAt(3) << 24
export const VERSION = 1

export class Packer {
  constructor() {
    this.blocks = []
    this.add('ZPL1', new Uint32Array([VERSION, 0]))
  }

  /** parts: typed arrays that follow each other. */
  add(name, ...parts) {
    this.blocks.push({ name, parts, size: parts.reduce((sum, part) => sum + part.byteLength, 0) })
  }

  finish() {
    const padded = size => size + 7 & ~7
    const bytes = new Uint8Array(this.blocks.reduce((sum, { size }) => sum + 8 + padded(size), 0)), view = new DataView(bytes.buffer)
    let at = 0
    for (const { name, parts, size } of this.blocks) {
      view.setUint32(at, LETTERS(name), true)
      view.setUint32(at + 4, size, true)
      at += 8
      for (const part of parts) {
        bytes.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), at)
        at += part.byteLength
      }
      at = padded(at)
    }
    return bytes
  }
}

/** Two halves of a number that stays the same for a building in every visit. */
export function keyOf(text) {
  let low = 0x811c9dc5, high = 0x01000193
  for (let i = 0; i < text.length; i++) {
    low = Math.imul(low ^ text.charCodeAt(i), 0x01000193)
    high = Math.imul(high ^ text.charCodeAt(i) ^ low >>> 13, 0x5bd1e995)
  }
  return [low >>> 0, (high ^ high >>> 15) >>> 0]
}

/**
 * MESH: id low, id high, corners, indices, sections, ranges; then positions (3 floats), uv (2 floats), normals (4 bytes, -127 to 127),
 * colours (4 bytes), indices (4 bytes each), sections (slot, first, count), ranges (building, section, first, count).
 */
/** The same mesh in pieces, by where each triangle begins: across by across squares of a tile this wide and deep. Adds those that hold any. */
export function addPieces(packer, name, mesh, wide, deep, across) {
  const { position, uv, normal, colour, indices, sections } = mesh, squares = new Map()
  const at = (value, whole) => Math.max(0, Math.min(across - 1, Math.floor((value / whole + .5) * across)))
  for (const { slot, first, count } of sections) for (let i = first; i < first + count; i += 3) {
    const a = indices[i] * 3, square = at(-position[a + 1], deep) * across + at(position[a], wide)
    if (!squares.has(square)) squares.set(square, new Map())
    const lists = squares.get(square)
    if (!lists.has(slot)) lists.set(slot, [])
    lists.get(slot).push(indices[i], indices[i + 1], indices[i + 2])
  }
  for (const [square, lists] of [...squares].sort(([a], [b]) => a - b)) {
    const names = new Map(), list = [], parts = []
    for (const [slot, old] of lists) {
      parts.push({ slot, first: list.length, count: old.length })
      for (const i of old) {
        if (!names.has(i)) names.set(i, names.size)
        list.push(names.get(i))
      }
    }
    const piece = { position: new Float32Array(names.size * 3), uv: new Float32Array(names.size * 2), normal: new Float32Array(names.size * 3), colour: new Uint8Array(names.size * 4), indices: new Uint32Array(list), sections: parts }
    for (const [from, to] of names) {
      piece.position.set(position.subarray(from * 3, from * 3 + 3), to * 3)
      piece.normal.set(normal.subarray(from * 3, from * 3 + 3), to * 3)
      piece.uv.set(uv.subarray(from * 2, from * 2 + 2), to * 2)
      piece.colour.set(colour.subarray(from * 4, from * 4 + 4), to * 4)
    }
    addMesh(packer, name, [square, 0], piece)
  }
}

export function addMesh(packer, name, [low, high], { position, uv, normal, colour, indices, sections }, ranges = []) {
  const count = position.length / 3, leaning = new Int8Array(count * 4)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) leaning[i * 4 + k] = Math.round(normal[i * 3 + k] * 127)
  packer.add(name, new Uint32Array([low, high, count, indices.length, sections.length, ranges.length]), position, uv, leaning, colour, indices,
    new Uint32Array(sections.flatMap(({ slot, first, count }) => [slot, first, count])), new Uint32Array(ranges.flat()))
}
