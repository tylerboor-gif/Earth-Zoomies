// Dry open woods, such as pinyon and juniper on the rim of a canyon: pale earth goes on between and under the trees. The photograph shows their crowns and
// shadows from above, and laid on the ground those look like mulch and moss. So they give way to the earth around them.
const CELLS = 256, REACH = 3
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low)); return t * t * (3 - 2 * t) }
const chance = (i, j) => { const value = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return value - Math.floor(value) }
function lumps(x, y) {
  const i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j, u = p * p * (3 - 2 * p), v = q * q * (3 - 2 * q)
  return (chance(i, j) * (1 - u) + chance(i + 1, j) * u) * (1 - v) + (chance(i, j + 1) * (1 - u) + chance(i + 1, j + 1) * u) * v
}

/** How dry a country is, from 0 to 1, out of its cover of green grass, dry grass, fern and desert, see src/plants/climate.js. */
export const drynessOf = ([green, straw, , desert]) => clamp(desert * 1.2 + Math.max(0, straw - green) * 1.6)

/** The mean of each cell with its neighbours, three times over. */
function soften(plane) {
  const row = new Float32Array(CELLS)
  for (let turn = 0; turn < 3; turn++) for (const [step, line] of [[1, CELLS], [CELLS, 1]]) for (let j = 0; j < CELLS; j++) {
    let sum = 0
    for (let i = -REACH; i <= REACH; i++) sum += plane[j * line + clamp(i, 0, CELLS - 1) * step]
    for (let i = 0; i < CELLS; i++) {
      row[i] = sum / (REACH * 2 + 1)
      sum += plane[j * line + Math.min(CELLS - 1, i + REACH + 1) * step] - plane[j * line + Math.max(0, i - REACH) * step]
    }
    for (let i = 0; i < CELLS; i++) plane[j * line + i * step] = row[i]
  }
}
const light = (r, g, b) => r * .3 + g * .59 + b * .11

/**
 * size, pixels: blue, green, red, 255, changed in place. wide: metres across. dry: see drynessOf(). done, stone: whether a spot, 0 to 1 across and down, is
 * finished already, or drawn as paving. Returns how open and pale the land is for CELLS by CELLS squares, from 0 to 1, or undefined where this is no dry country.
 */
export function layDry({ size, pixels }, wide, dry, done, stone) {
  const sure = smooth(.12, .3, dry)
  if (!sure) return undefined
  const cell = size / CELLS, step = Math.max(1, cell >> 2), sums = [0, 1, 2].map(() => new Float32Array(CELLS * CELLS)), many = new Float32Array(CELLS * CELLS), full = (cell / step) ** 2
  for (let y = 0; y < size; y += step) for (let x = 0; x < size; x += step) {
    const k = (y * size + x) * 4, b = pixels[k], g = pixels[k + 1], r = pixels[k + 2]
    // Sunlit earth, straw and rock, and neither snow nor concrete.
    if (r < g * 1.01 || g < b * 1.03 || light(r, g, b) < 92) continue
    const at = Math.floor(y / cell) * CELLS + Math.floor(x / cell)
    many[at]++
    sums[0][at] += r
    sums[1][at] += g
    sums[2][at] += b
  }
  for (const plane of [many, ...sums]) soften(plane)
  const pale = many.map(value => smooth(.06, .2, value / full) * sure), metre = wide / size
  for (let c = 0; c < 3; c++) for (let at = 0; at < many.length; at++) sums[c][at] /= many[at] || 1
  // Most of the land is brighter than that, and needs no closer look.
  let most = 0
  for (let at = 0; at < many.length; at++) if (pale[at] > .02) most = Math.max(most, light(sums[0][at], sums[1][at], sums[2][at]) * .92)
  for (let y = 0; y < size; y++) {
    const t = (y + .5) / size, v = clamp(t * CELLS - .5, 0, CELLS - 1.001), j = Math.floor(v), q = v - j
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4, own = light(pixels[k + 2], pixels[k + 1], pixels[k])
      if (own > most) continue
      const u = clamp((x + .5) / size * CELLS - .5, 0, CELLS - 1.001), i = Math.floor(u), p = u - i, at = j * CELLS + i, mean = plane => (plane[at] * (1 - p) + plane[at + 1] * p) * (1 - q) + (plane[at + CELLS] * (1 - p) + plane[at + CELLS + 1] * p) * q
      const open = mean(pale)
      if (open < .02) continue
      const r = mean(sums[0]), g = mean(sums[1]), b = mean(sums[2]), share = smooth(.92, .72, own / light(r, g, b)) * open
      if (share < .02 || done((x + .5) / size, t) || stone((x + .5) / size, t)) continue
      // Needles and dry grass: a little darker than the open earth, in soft patches.
      const px = x * metre, py = y * metre, tone = .74 + .2 * lumps(px / 2.3, py / 2.3) + .12 * lumps(px / .5 + 30, py / .5)
      pixels[k] += (b * tone - pixels[k]) * share
      pixels[k + 1] += (g * tone - pixels[k + 1]) * share
      pixels[k + 2] += (r * tone - pixels[k + 2]) * share
    }
  }
  return pale
}

/** Takes the floor of a green wood away again where the land is dry and open. map: size by size bytes, see woods.js. */
export function thinned(map, size, pale) {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) map[y * size + x] *= 1 - pale[Math.floor((y + .5) / size * CELLS) * CELLS + Math.floor((x + .5) / size * CELLS)]
}
