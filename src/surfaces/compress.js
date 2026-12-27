// Packs pictures for the graphics card the way it reads them itself: blocks of four by four pixels in
// 8 or 16 bytes, a quarter of the memory. Quick rather than perfect, since a player waits for it.

/** Eight bytes for one channel of a block. values: 16 numbers from 0 to 255. */
function packChannel(values, out, at) {
  let high = 0, low = 255
  for (let i = 0; i < 16; i++) {
    if (values[i] > high) high = values[i]
    if (values[i] < low) low = values[i]
  }
  out[at] = high
  out[at + 1] = low
  const scale = high > low ? 7 / (high - low) : 0
  for (let half = 0; half < 2; half++) {
    let bits = 0
    for (let i = 7; i >= 0; i--) {
      const step = Math.round((high - values[half * 8 + i]) * scale)
      bits = bits << 3 | (step === 0 ? 0 : step === 7 ? 1 : step + 1)
    }
    out[at + 2 + half * 3] = bits & 255
    out[at + 3 + half * 3] = bits >> 8 & 255
    out[at + 4 + half * 3] = bits >> 16 & 255
  }
}

/** Eight bytes for the colour of a block. rgb: 16 colours of three numbers. */
function packColour(rgb, out, at) {
  const low = [255, 255, 255], high = [0, 0, 0], middle = [0, 0, 0]
  for (let i = 0; i < 48; i++) {
    const c = i % 3, v = rgb[i]
    if (v < low[c]) low[c] = v
    if (v > high[c]) high[c] = v
    middle[c] += v / 16
  }
  // The line through the block runs along whichever diagonal of its box the colours follow.
  let red = 0, blue = 0
  for (let i = 0; i < 48; i += 3) {
    const green = rgb[i + 1] - middle[1]
    red += (rgb[i] - middle[0]) * green
    blue += (rgb[i + 2] - middle[2]) * green
  }
  if (red < 0) [low[0], high[0]] = [high[0], low[0]]
  if (blue < 0) [low[2], high[2]] = [high[2], low[2]]
  const from = [], to = []
  for (let c = 0; c < 3; c++) {
    const inset = (high[c] - low[c]) / 16, most = c === 1 ? 63 : 31
    from[c] = Math.round((high[c] - inset) / 255 * most)
    to[c] = Math.round((low[c] + inset) / 255 * most)
  }
  const first = from[0] << 11 | from[1] << 5 | from[2], last = to[0] << 11 | to[1] << 5 | to[2]
  out[at] = first & 255
  out[at + 1] = first >> 8
  out[at + 2] = last & 255
  out[at + 3] = last >> 8
  const start = [from[0] / 31 * 255, from[1] / 63 * 255, from[2] / 31 * 255]
  const way = [to[0] / 31 * 255 - start[0], to[1] / 63 * 255 - start[1], to[2] / 31 * 255 - start[2]]
  const long = way[0] * way[0] + way[1] * way[1] + way[2] * way[2]
  const scale = long > 0 ? 3 / long : 0
  for (let row = 0; row < 4; row++) {
    let bits = 0
    for (let x = 3; x >= 0; x--) {
      const i = (row * 4 + x) * 3
      const along = ((rgb[i] - start[0]) * way[0] + (rgb[i + 1] - start[1]) * way[1] + (rgb[i + 2] - start[2]) * way[2]) * scale
      const step = Math.max(0, Math.min(3, Math.round(along)))
      bits = bits << 2 | (step === 0 ? 0 : step === 3 ? 1 : step + 1)
    }
    out[at + 4 + row] = bits
  }
}

/** Four channels in 16 bytes a block (BC3). */
export function packFour(pixels, size) {
  const blocks = Math.max(1, size >> 2), out = new Uint8Array(blocks * blocks * 16)
  const rgb = new Float32Array(48), alpha = new Float32Array(16)
  for (let by = 0, at = 0; by < blocks; by++) for (let bx = 0; bx < blocks; bx++, at += 16) {
    for (let i = 0; i < 16; i++) {
      const from = ((by * 4 + (i >> 2)) % size * size + (bx * 4 + (i & 3)) % size) * 4
      rgb[i * 3] = pixels[from]
      rgb[i * 3 + 1] = pixels[from + 1]
      rgb[i * 3 + 2] = pixels[from + 2]
      alpha[i] = pixels[from + 3]
    }
    packChannel(alpha, out, at)
    packColour(rgb, out, at + 8)
  }
  return out
}

/** Two channels in 16 bytes a block (BC5). */
export function packTwo(pixels, size) {
  const blocks = Math.max(1, size >> 2), out = new Uint8Array(blocks * blocks * 16)
  const one = new Float32Array(16), two = new Float32Array(16)
  for (let by = 0, at = 0; by < blocks; by++) for (let bx = 0; bx < blocks; bx++, at += 16) {
    for (let i = 0; i < 16; i++) {
      const from = ((by * 4 + (i >> 2)) % size * size + (bx * 4 + (i & 3)) % size) * 2
      one[i] = pixels[from]
      two[i] = pixels[from + 1]
    }
    packChannel(one, out, at)
    packChannel(two, out, at + 8)
  }
  return out
}

/** Half the size. squared: channels that hold brightness, which has to be averaged as light. */
export function halve(pixels, size, channels, squared = 0) {
  const half = size >> 1, out = new Uint8Array(half * half * channels)
  for (let y = 0, at = 0; y < half; y++) for (let x = 0; x < half; x++) for (let c = 0; c < channels; c++, at++) {
    const i = (y * 2 * size + x * 2) * channels + c, below = i + size * channels
    const a = pixels[i], b = pixels[i + channels], d = pixels[below], e = pixels[below + channels]
    out[at] = c < squared ? Math.sqrt((a * a + b * b + d * d + e * e) / 4) + .5 : (a + b + d + e + 2) >> 2
  }
  return out
}
