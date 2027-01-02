// Neighbouring tiles must agree on the green of their lawns, or a town seen from above falls apart into squares. Every tile is worked out by
// itself, so all of them go for the same green, each spot by what lies within some fifty metres of it.

// A tended lawn on a bright day, red, green and blue.
export const LAWN = [80, 97, 67]
// OWN: how much a field keeps of what sets it apart from the rest of its tile. HUE: how far each spot goes from emerald or yellow to the green
// of a lawn, without getting lighter or darker, since in the sun of the game a slight tint of the photograph becomes a patch of paint.
const CELLS = 256, REACH = 3, OWN = .55, HUE = .6
const LOOK = LAWN[0] * .3 + LAWN[1] * .59 + LAWN[2] * .11
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t) }
/** How much a colour is that of grass: no roof, no paving, no sand, no water. */
const grassy = (r, g, b, bare) => g * 100 <= b * 106 || r * 100 >= g * 110 ? 0 : smooth(1.06 + .18 * bare, 1.22 + .20 * bare, g / Math.max(1, b)) * smooth(1.10 - .11 * bare, 1.01 - .09 * bare, r / g)

/** The mean of each cell with its neighbours, three times over, which is as good as round. */
function soften(plane, side) {
  for (let turn = 0; turn < 3; turn++) for (const [step, line] of [[1, side], [side, 1]]) {
    const row = new Float32Array(side)
    for (let j = 0; j < side; j++) {
      const from = j * line
      let sum = 0
      for (let i = -REACH; i <= REACH; i++) sum += plane[from + clamp(i, 0, side - 1) * step]
      for (let i = 0; i < side; i++) {
        row[i] = sum / (2 * REACH + 1)
        sum += plane[from + Math.min(side - 1, i + REACH + 1) * step] - plane[from + Math.max(0, i - REACH) * step]
      }
      for (let i = 0; i < side; i++) plane[from + i * step] = row[i]
    }
  }
}

/** size: pixels across, pixels: blue, green, red, 255, changed in place. bare: how far this is desert, from 0 to 1, where grey gravel is no lawn. */
export function evenGrass({ size, pixels }, bare = 0) {
  const side = Math.min(CELLS, size), cell = size / side, step = Math.max(1, cell >> 2), known = new Float32Array(side * side), sums = [0, 1, 2].map(() => new Float32Array(side * side))
  for (let y = 0; y < size; y += step) for (let x = 0; x < size; x += step) {
    const i = (y * size + x) * 4, b = pixels[i], g = pixels[i + 1], r = pixels[i + 2], sure = grassy(r, g, b, bare)
    if (!sure) continue
    // What lies in the sun says more about a lawn than the crowns and the shade beside it.
    const weight = sure * (g / 128) ** 3, at = Math.floor(y / cell) * side + Math.floor(x / cell)
    known[at] += weight
    sums[0][at] += weight * r
    sums[1][at] += weight * g
    sums[2][at] += weight * b
  }
  for (const plane of [known, ...sums]) soften(plane, side)
  const wanted = (LAWN[0] + LAWN[1] + LAWN[2]) / 3, enough = (cell / step) ** 2 * .01, gains = new Float32Array(side * side * 3).fill(1)
  const gainOf = mean => {
    const light = (mean[0] + mean[1] + mean[2]) / 3, lift = (wanted / light) ** (.8 * smooth(45, 72, light))
    return mean.map((value, c) => clamp(((LAWN[c] / wanted) / (value / light)) ** .85 * lift, .6, 1.6))
  }
  const all = known.reduce((sum, value) => sum + value, 0), usual = all ? gainOf(sums.map(plane => plane.reduce((sum, value) => sum + value, 0) / all)) : [1, 1, 1]
  for (let at = 0; at < side * side; at++) {
    if (known[at] < enough * .01) continue
    const mean = sums.map(plane => plane[at] / known[at]), gain = gainOf(mean)
    // Where it rains little the grass is straw, and stays so. Woods stay darker than lawns.
    const sure = smooth(1.09, 1.03, mean[0] / mean[1]) * known[at] / (known[at] + enough)
    for (let c = 0; c < 3; c++) gains[at * 3 + c] = 1 + (gain[c] ** (1 - OWN) * usual[c] ** OWN - 1) * sure
  }
  const row = new Float32Array((side + 1) * 3)
  for (let y = 0; y < size; y++) {
    const v = clamp((y + .5) / cell - .5, 0, side - 1), j = Math.min(side - 2, Math.floor(v)), q = v - j
    for (let k = 0; k < side * 3; k++) row[k] = gains[j * side * 3 + k] * (1 - q) + gains[(j + 1) * side * 3 + k] * q
    for (let x = 0, i = y * size * 4; x < size; x++, i += 4) {
      const b = pixels[i], g = pixels[i + 1], r = pixels[i + 2], sure = grassy(r, g, b, bare)
      if (!sure) continue
      const u = clamp((x + .5) / cell - .5, 0, side - 1), k = Math.min(side - 2, Math.floor(u)), p = u - k, a = k * 3
      const blue = b * (1 + (row[a + 2] + (row[a + 5] - row[a + 2]) * p - 1) * sure), green = g * (1 + (row[a + 1] + (row[a + 4] - row[a + 1]) * p - 1) * sure), red = r * (1 + (row[a] + (row[a + 3] - row[a]) * p - 1) * sure)
      // By how bright it looks. What is dark is a wood, and straw stays straw.
      const look = red * .3 + green * .59 + blue * .11, tone = look / LOOK, pull = HUE * sure * smooth(40, 75, look) * (1 - bare)
      pixels[i] = Math.min(255, blue + (LAWN[2] * tone - blue) * pull + .5)
      pixels[i + 1] = Math.min(255, green + (LAWN[1] * tone - green) * pull + .5)
      pixels[i + 2] = Math.min(255, red + (LAWN[0] * tone - red) * pull + .5)
    }
  }
}
