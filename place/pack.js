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
export function addMesh(packer, name, [low, high], { position, uv, normal, colour, indices, sections }, ranges = []) {
  const count = position.length / 3, leaning = new Int8Array(count * 4)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) leaning[i * 4 + k] = Math.round(normal[i * 3 + k] * 127)
  packer.add(name, new Uint32Array([low, high, count, indices.length, sections.length, ranges.length]), position, uv, leaning, colour, indices,
    new Uint32Array(sections.flatMap(({ slot, first, count }) => [slot, first, count])), new Uint32Array(ranges.flat()))
}
