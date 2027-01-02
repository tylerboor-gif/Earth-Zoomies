// The floor of a wood: leaves and earth with some moss instead of a mown lawn, and bushes below the trees.
import { CLOSED, GRID } from './crowns.js'

/** Cells to a side of a tile in the map of its woods, some 5 m each: 255 deep in a wood, 0 outside. */
export const WOODS = 384
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low)); return t * t * (3 - 2 * t) }
const chance = (i, j) => { const value = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return value - Math.floor(value) }
/** Soft lumps about so many steps wide as the whole numbers of x and y lie apart. */
function lumps(x, y) {
  const i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j, u = p * p * (3 - 2 * p), v = q * q * (3 - 2 * q)
  return (chance(i, j) * (1 - u) + chance(i + 1, j) * u) * (1 - v) + (chance(i, j + 1) * (1 - u) + chance(i + 1, j + 1) * u) * v
}

// Gray rather than warm: in a low sun a warmer brown turns to orange sand.
const LEAVES = [84, 77, 66], EARTH = [42, 38, 31], MOSS = [50, 59, 37]
/** The colour of the floor at a spot in metres, red, green and blue, into out. */
export function floorAt(x, y, out) {
  const broad = lumps(x / 7, y / 7), fine = lumps(x / 1.1 + 40, y / 1.1), moss = smooth(.5, .72, lumps(x / 4 + 90, y / 4 + 17) * .75 + fine * .25) * .8
  const dark = clamp(broad * .5 + (fine - .5) * 1.1 + (chance(Math.floor(x * 2), Math.floor(y * 2)) - .5) * .5 + .3)
  for (let c = 0; c < 3; c++) { const leaf = LEAVES[c] + (EARTH[c] - LEAVES[c]) * dark; out[c] = leaf + (MOSS[c] - leaf) * moss }
  return out
}

/** Woods far from homes, out of the map of closed leaves in crowns.js, where map has nothing yet. done: whether a spot, 0 to 1 across and down, was worked out before. */
export function wildWoods(map, closed, done) {
  for (let y = 0; y < WOODS; y++) for (let x = 0; x < WOODS; x++) {
    const s = (x + .5) / WOODS, t = (y + .5) / WOODS
    if (done(s, t)) continue
    const u = clamp(s * GRID - .5, 0, GRID - 1.001), v = clamp(t * GRID - .5, 0, GRID - 1.001), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, at = j * GRID + i
    map[y * WOODS + x] = smooth(CLOSED - 25, CLOSED + 35, (closed[at] * (1 - p) + closed[at + 1] * p) * (1 - q) + (closed[at + GRID] * (1 - p) + closed[at + GRID + 1] * p) * q) * 255
  }
  return map
}

/** Lays that floor into the photograph, blue, green, red, where done is false. The photograph there shows the tops of the trees. stone: whether a spot is drawn as paving. */
export function layFloor({ size, pixels }, map, wide, done, stone) {
  const metre = wide / size, colour = [0, 0, 0]
  for (let y = 0; y < size; y++) {
    const t = (y + .5) / size, v = clamp(t * WOODS - .5, 0, WOODS - 1.001), j = Math.floor(v), q = v - j
    for (let x = 0; x < size; x++) {
      const s = (x + .5) / size, u = clamp(s * WOODS - .5, 0, WOODS - 1.001), i = Math.floor(u), at = j * WOODS + i
      if (!(map[at] | map[at + 1] | map[at + WOODS] | map[at + WOODS + 1]) || done(s, t) || stone(s, t)) continue
      const p = u - i, share = ((map[at] * (1 - p) + map[at + 1] * p) * (1 - q) + (map[at + WOODS] * (1 - p) + map[at + WOODS + 1] * p) * q) / 255 * .9, k = (y * size + x) * 4
      floorAt(x * metre, y * metre, colour)
      for (let c = 0; c < 3; c++) pixels[k + 2 - c] += (colour[c] - pixels[k + 2 - c]) * share
    }
  }
}

// Bushes stand where light comes in: thick along the edge of a wood, here and there inside. CELL: metres.
const CELL = 3.6, MOST = 11000
/** lived: whether somebody lives or drives near a spot, 0 to 1 across and down. Far from there nobody sees a bush below the trees.
 * Bushes of a tile, as [east, north, how tall, a number of its own] in metres from its middle. */
export function bushes(map, wide, deep, lived = () => true) {
  const columns = Math.floor(wide / CELL), rows = Math.floor(deep / CELL), found = []
  const at = (s, t) => map[Math.floor(clamp(t, 0, .9999) * WOODS) * WOODS + Math.floor(clamp(s, 0, .9999) * WOODS)], reach = 16 / wide
  let sum = 0
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const s = (i + .15 + chance(i, j + 7) * .7) / columns, t = (j + .15 + chance(i + 9, j) * .7) / rows, here = at(s, t)
    if (here < 110) continue
    let open = 0
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(s + x * reach, t + y * reach) < 90) open++
    const share = (open ? .9 : .6) * smooth(.2, .5, lumps(i / 3.1 + 5, j / 3.1)) * (lived(s, t) ? 1 : .05)
    if (share > 0) sum += share, found.push([s, t, share, chance(i + 3, j + 5), chance(i + 31, j + 11)])
  }
  const less = Math.min(1, MOST / Math.max(1, sum))
  return found.filter(([, , share, luck]) => luck < share * less).map(([s, t, , , seed]) => [(s - .5) * wide, (.5 - t) * deep, .5 + seed ** 2 * 2.1, seed * 7.31 % 1])
}
