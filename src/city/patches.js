// The small parts of homes, packed tight. A dense tile has a hundred thousand of them, and all but
// the few around the player only wait in memory. Each flat piece of three or four corners takes 60 bytes
// instead of 188, and unfolds into the layout of tile.js when the player comes near.
const RECORD = 60
const STRIDE = 44
// Wall coordinates are kept in steps of half a centimetre.
const STEP = 200
// Long coordinates start again after a distance that every material repeats at closely enough.
const AGAIN = 18

export function packPatch({ floats, bytes, indices, count }) {
  if (!indices.length) return undefined
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const value = floats[i * STRIDE / 4 + k]
      low[k] = Math.min(low[k], value)
      high[k] = Math.max(high[k], value)
    }
  }
  const pieces = []
  for (let i = 0; i < indices.length; i += 3) {
    if (pieces.at(-1)?.[0] === indices[i]) pieces.at(-1).push(indices[i + 2])
    else pieces.push([indices[i], indices[i + 1], indices[i + 2]])
  }
  const packed = new Uint8Array(pieces.length * RECORD), view = new DataView(packed.buffer)
  const size = low.map((value, k) => Math.max(.01, high[k] - value))
  let corners = 0
  pieces.forEach((piece, n) => {
    const at = n * RECORD, first = piece[0] * STRIDE
    corners += piece.length
    const from = [3, 4].map(k => Math.floor(Math.min(...piece.map(index => floats[index * STRIDE / 4 + k])) / AGAIN) * AGAIN)
    for (let c = 0; c < 4; c++) {
      const p = (piece[c] ?? piece[2]) * STRIDE / 4
      for (let k = 0; k < 3; k++) view.setUint16(at + c * 10 + k * 2, Math.round((floats[p + k] - low[k]) / size[k] * 65535), true)
      for (let k = 0; k < 2; k++) view.setInt16(at + c * 10 + 6 + k * 2, Math.max(-32768, Math.min(32767, Math.round((floats[p + 3 + k] - from[k]) * STEP))), true)
    }
    for (let k = 0; k < 2; k++) view.setUint16(at + 40 + k * 2, Math.max(0, Math.min(65535, Math.round(floats[first / 4 + 5 + k] * STEP))), true)
    packed.set(bytes.subarray(first + 28, first + 44), at + 44)
    // The spare byte beside the normal tells the number of corners.
    packed[at + 51] = piece.length
  })
  return { packed, low, high, corners, triangles: indices.length / 3 }
}

export function unpackPatch({ packed, low, high, corners, triangles }) {
  const view = new DataView(packed.buffer, packed.byteOffset), size = low.map((value, k) => Math.max(.01, high[k] - value))
  const vertices = new Float32Array(corners * STRIDE / 4), bytes = new Uint8Array(vertices.buffer), indices = new Uint32Array(triangles * 3)
  let next = 0, last = 0
  for (let at = 0; at < packed.length; at += RECORD) {
    const count = packed[at + 51], start = next
    for (let c = 0; c < count; c++, next++) {
      const p = next * STRIDE / 4
      for (let k = 0; k < 3; k++) vertices[p + k] = low[k] + view.getUint16(at + c * 10 + k * 2, true) / 65535 * size[k]
      for (let k = 0; k < 2; k++) vertices[p + 3 + k] = view.getInt16(at + c * 10 + 6 + k * 2, true) / STEP
      for (let k = 0; k < 2; k++) vertices[p + 5 + k] = view.getUint16(at + 40 + k * 2, true) / STEP
      for (let k = 0; k < 16; k++) bytes[p * 4 + 28 + k] = packed[at + 44 + k]
      bytes[p * 4 + 35] = 0
    }
    for (let c = 2; c < count; c++) {
      indices[last++] = start
      indices[last++] = start + c - 1
      indices[last++] = start + c
    }
  }
  return { vertices, indices }
}
