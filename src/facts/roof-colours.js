// The colour of every roof as a photograph from above has it. Whoever lives there knows whether the roof is slate blue, black or brown, and from the
// air it is most of what one sees of a house. Each camera and each day give other colours to the same roof, but the street in front of it is grey.

// How much of the light an old residential street throws back.
const STREET = .165
// Metres from the edge of a roof that say nothing: gutters, lawn, and map and photograph a little apart.
const EDGE = 1.1
// Squares to a side of the tile in which the streets are compared with the roofs, and spots that are needed in one.
const CELLS = 8, ENOUGH = 40
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const middle = list => list.sort((a, b) => a - b)[list.length >> 1]

/**
 * picture: { size, data, step: bytes of a pixel, red: where in it red stands, 0 or 2 }. rings: outlines one after the other, each its number of corners and then
 * these, across and down the picture from 0 to 1, ids: one for each. spots: pixels [across, down] in the middle of streets. wide: metres of the whole picture.
 * Returns { id: [red, green, blue] } from 0 to 255, as a painter would name them, for every roof that can be seen.
 */
export function roofColours({ size, data, step, red }, { rings, ids }, spots, wide) {
  // Haze lies over the whole picture. Nothing in it is darker than its darkest shadows.
  const bins = [0, 1, 2].map(() => new Uint32Array(256)), order = [red, 1, 2 - red]
  let many = 0
  for (let at = 0; at < size * size; at += 97) { for (let c = 0; c < 3; c++) bins[c][data[at * step + order[c]]]++; many++ }
  const tables = bins.map(bin => {
    let haze = 0
    for (let sum = bin[0]; sum < many * .004 && haze < 90;) sum += bin[++haze]
    haze *= .85
    return Float32Array.from({ length: 256 }, (_, value) => Math.max(0, (value - haze) / (255 - haze)) ** 2.2)
  })
  const light = (c, at) => tables[c][data[at * step + order[c]]]
  // Streets, without the trees that hang over them and the cars on them.
  const cells = Array.from({ length: CELLS * CELLS }, () => []), all = []
  for (const [x, y] of spots) {
    if (!(x >= 0 && y >= 0 && x < size && y < size)) continue
    const at = Math.floor(y) * size + Math.floor(x), own = [light(0, at), light(1, at), light(2, at)]
    if (own[1] < .02 || own[1] > Math.max(own[0], own[2]) * 1.12) continue
    cells[Math.floor(y / size * CELLS) * CELLS + Math.floor(x / size * CELLS)].push(own)
    all.push(own)
  }
  if (all.length < ENOUGH) return {}
  const usual = list => [0, 1, 2].map(c => middle(list.map(own => own[c]))), whole = usual(all), streets = cells.map((_, k) => {
    const near = [], i = k % CELLS, j = Math.floor(k / CELLS)
    for (let v = Math.max(0, j - 1); v <= Math.min(CELLS - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(CELLS - 1, i + 1); u++) near.push(...cells[v * CELLS + u])
    return near.length < ENOUGH ? whole : usual(near)
  })
  const found = {}, edge = EDGE * size / wide
  for (let from = 0, k = 0; from < rings.length; k++) {
    const count = rings[from++], ring = Array.from({ length: count }, (_, i) => [rings[from + i * 2] * size, rings[from + i * 2 + 1] * size])
    from += count * 2
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y), x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(size - 1, Math.ceil(Math.max(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(size - 1, Math.ceil(Math.max(...ys)))
    if (!(x1 > x0 && y1 > y0)) continue
    const seen = [], stride = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 600)))
    for (let y = y0; y <= y1; y += stride) for (let x = x0; x <= x1; x += stride) {
      if (!within(ring, x + .5, y + .5, edge)) continue
      const at = y * size + x, r = light(0, at), g = light(1, at), b = light(2, at)
      // A tree hangs over it. Leaves have little blue, and green sheet metal little red.
      if (g > r * 1.15 && g > b * 1.15 && !(g > r * 1.5 && g < b * 1.7)) continue
      seen.push([r * .3 + g * .59 + b * .11, r, g, b])
    }
    if (seen.length < 10) continue
    seen.sort((a, b) => a[0] - b[0])
    // One slope lies in the sun and the other away from it. Together they are as light as a flat roof would be. Vents and chimneys go.
    const some = seen.slice(Math.floor(seen.length * .1), Math.ceil(seen.length * .9)), street = streets[Math.min(CELLS - 1, Math.floor((y0 + y1) / 2 / size * CELLS)) * CELLS + Math.min(CELLS - 1, Math.floor((x0 + x1) / 2 / size * CELLS))]
    const own = [1, 2, 3].map(c => some.reduce((sum, spot) => sum + spot[c], 0) / some.length / street[c - 1] * STREET), grey = own[0] * .3 + own[1] * .59 + own[2] * .11, pale = clamp(grey, .035, .5)
    // A roof that lies under a blue sky shines a little of it back, which a street full of pebbles does not. So not all of its blue is paint.
    const paint = (value, c) => { const more = value / grey - 1; return 1 + more * (c === 2 && more > 0 ? .62 + .33 * clamp(more * 1.25 - .75, 0, 1) : .95) }
    found[ids[k]] = own.map((value, c) => Math.round(255 * Math.min(1, pale * clamp(paint(value, c), .2, 2.8)) ** (1 / 2.2)))
  }
  return found
}

/**
 * The paint of a roof of sheet metal, or nothing if it may as well be shingles, which are never bright red, green or blue, and never white.
 * Looked at: 45 such roofs in nine places. In a photograph they are so bright that the camera cuts them off, so some is given back.
 */
export function sheetMetal(tone) {
  const own = tone.map(value => (value / 255) ** 2.2), [r, g, b] = own, grey = r * .3 + g * .59 + b * .11, most = Math.max(r, g, b), least = Math.min(r, g, b)
  if (!(grey > .3 || most > least * (most === r ? 2.6 : 2.5) && most > (most === r ? .16 : .1))) return undefined
  const more = Math.min(1.45, .66 / most)
  return own.map(value => Math.round(255 * clamp((grey + (value - grey) * 1.2) * more, .012, .66) ** (1 / 2.2)))
}

const toneOf = ([r, g, b]) => r * .3 + g * .59 + b * .11
/** One colour out of two photographs of the same roofs. Where they differ much, a tree shaded it in the darker one, or a new roof came. */
export function sameRoofs(winter, summer) {
  const both = { ...summer }
  for (const [id, one] of Object.entries(winter)) {
    const two = summer[id], far = two && toneOf(one) / toneOf(two)
    both[id] = !two ? one : far > .62 && far < 1.6 ? one.map((value, c) => Math.round((value + two[c]) / 2)) : far > 1 || toneOf(one) > 50 ? one : two
  }
  return both
}

/** Whether a point lies in an outline and not near its edge. */
function within(ring, x, y, edge) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i], dx = bx - ax, dy = by - ay
    if (by > y !== ay > y && x < (ax - bx) * (y - by) / (ay - by) + bx) hit = !hit
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
    if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < edge) return false
  }
  return hit
}
