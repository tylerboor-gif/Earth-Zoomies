// The binary form in which a place reaches Unreal. PlaceFile.h reads it. Little-endian, every block starts at a
// multiple of eight: four letters, the size of the block in bytes, then the block.
const LETTERS = text => text.charCodeAt(0) | text.charCodeAt(1) << 8 | text.charCodeAt(2) << 16 | text.charCodeAt(3) << 24
export const VERSION = 2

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

/** The same mesh in pieces, by where each triangle begins: across by across squares of a tile this wide and deep. Adds those that hold any. */
export function addPieces(packer, name, mesh, wide, deep, across, nameOf = square => [square, 0]) {
  const { position, uv, more, normal, colour, indices, sections } = mesh, total = indices.length / 3
  const at = (value, whole) => Math.max(0, Math.min(across - 1, Math.floor((value / whole + .5) * across)))
  // Triangles sorted by their square. Within one they keep their order, and so stay sorted by what they are made of.
  const squareOf = new Uint16Array(total), starts = new Uint32Array(across * across + 1), order = new Uint32Array(total)
  for (let i = 0; i < total; i++) {
    const a = indices[i * 3] * 3
    starts[(squareOf[i] = at(-position[a + 1], deep) * across + at(position[a], wide)) + 1]++
  }
  for (let i = 0; i < across * across; i++) starts[i + 1] += starts[i]
  const next = starts.slice()
  for (let i = 0; i < total; i++) order[next[squareOf[i]]++] = i
  // What a corner is called in the square that is being made, and which square gave it that name.
  const names = new Uint32Array(position.length / 3), named = new Uint16Array(names.length)
  for (let square = 0; square < across * across; square++) {
    const first = starts[square], count = starts[square + 1] - first
    if (!count) continue
    const list = new Uint32Array(count * 3), old = new Uint32Array(count * 3), parts = []
    let corners = 0, section = 0
    for (let k = 0; k < count; k++) {
      const triangle = order[first + k] * 3
      while (triangle >= sections[section].first + sections[section].count) section++
      if (parts.at(-1)?.slot !== sections[section].slot) parts.push({ slot: sections[section].slot, first: k * 3, count: 0 })
      parts.at(-1).count += 3
      for (let j = 0; j < 3; j++) {
        const i = indices[triangle + j]
        if (named[i] !== square + 1) {
          named[i] = square + 1
          names[i] = corners
          old[corners++] = i
        }
        list[k * 3 + j] = names[i]
      }
    }
    const taken = (source, size) => {
      const part = new source.constructor(corners * size)
      for (let i = 0; i < corners; i++) for (let j = 0; j < size; j++) part[i * size + j] = source[old[i] * size + j]
      return part
    }
    addMesh(packer, name, nameOf(square), { position: taken(position, 3), uv: taken(uv, 2), more: more && taken(more, 2), normal: taken(normal, 3), colour: taken(colour, 4), indices: list, sections: parts })
  }
}

/**
 * MESH: id low, id high, corners, indices, sections, ranges, 1 if there is a second uv, 0; then positions (3 floats), uv (2 floats), second uv, normals (4 bytes, -127 to 127),
 * colours (4 bytes), indices (4 bytes each), sections (slot, first, count), ranges (building, section, first, count).
 */
export function addMesh(packer, name, [low, high], { position, uv, more, normal, colour, indices, sections }, ranges = []) {
  const second = more?.some(Boolean), count = position.length / 3, leaning = new Int8Array(count * 4)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) leaning[i * 4 + k] = Math.round(normal[i * 3 + k] * 127)
  packer.add(name, new Uint32Array([low, high, count, indices.length, sections.length, ranges.length, second ? 1 : 0, 0]), position, uv, ...second ? [more] : [], leaning, colour, indices,
    new Uint32Array(sections.flatMap(({ slot, first, count }) => [slot, first, count])), new Uint32Array(ranges.flat()))
}
