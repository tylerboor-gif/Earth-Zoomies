// Cars along the curb in a photograph taken while the trees are bare, see winter.js. How full a street is of them says as much about a neighbourhood as its houses do.
// Every street is unrolled into a strip. A car is a patch as long and as wide as one that differs from the street, ends again, and has the usual street beside it.

// Metres: one step along and across, a car, the room it takes up, how much of a street is compared with itself, and the shortest street with cars.
const STEP = .5, LONG = 4.5, ROOM = 5.6, BLOCK = 12, LEAST = 30
// Cars stand no closer to the middle of the street, and no curb lies farther from it than this, metres.
const FROM = 2, CURB = 6
// Shares of the street's light: how much a car differs from it, and how much what lies beyond the curb does. Grass is that much yellower, also in winter.
const SURE = .2, EDGE = .1, GRASS = .07
// The shadow of a tree lies across the whole street, and a car is not followed by more of the same.
const ACROSS = .8, ENDS = .4, VERGE = .15
// Most of what differs from a street is no car: the mouth of a drive, a verge, the shadow of a tree. What tells a car from them was learned from 155 spots that one had looked at:
// it has glass and a roof and so many lights, a colour or is white, and ends at both ends and before the curb. So much does each of these say, and the sum has to be above
// nothing. Of 58 spots found that way in six towns 41 are cars, and of 120 that only differ from their street 16 were.
const WEIGHTS = { glass: 3.1, rough: 6.1, ends: 5.3, curb: 2, lane: -2.3, darkest: -2.6, palest: 2.2, colour: 6.1, plain: 1.4, score: 5.6 }, LEAST_LIKE = 9.5
// Under trees nobody can tell: how much the middle of the street may differ from itself beside a car.
const CLEAR = .1

const middle = list => list.sort((a, b) => a - b)[list.length >> 1]

/** What the street and its sides look like against the street itself: how much each spot differs, and where grass is. Rows go along it, columns across it. */
function unroll({ size, rgb }, points, metre, reach) {
  const spots = [], wide = reach * 2 + 1
  for (let k = 1, left = 0; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]], long = Math.hypot(b[0] - a[0], b[1] - a[1]) / metre
    if (long < .01) continue
    const x = (b[0] - a[0]) / long, y = (b[1] - a[1]) / long
    let s = left
    for (; s < long; s += STEP) spots.push([a[0] + x * s, a[1] + y * s, x / metre, y / metre])
    left = s - long
  }
  const rows = spots.length, off = new Float32Array(rows * wide), lawn = new Uint8Array(rows * wide)
  if (rows * STEP < LEAST) return
  const strip = new Int16Array(rows * wide * 3).fill(-1)
  spots.forEach(([x, y, dx, dy], j) => {
    for (let i = -reach, to = j * wide * 3; i <= reach; i++, to += 3) {
      const px = Math.round(x - dy * i * STEP * metre), py = Math.round(y + dx * i * STEP * metre), from = (py * size + px) * 3
      if (px < 0 || py < 0 || px >= size || py >= size) continue
      strip[to] = rgb[from]; strip[to + 1] = rgb[from + 1]; strip[to + 2] = rgb[from + 2]
    }
  })
  const block = Math.round(BLOCK / STEP)
  for (let from = 0; from < rows; from += block) {
    const tones = [[], [], []]
    for (let j = Math.max(0, from - block); j < Math.min(rows, from + 2 * block); j++) for (let i = reach - 2; i <= reach + 2; i += 2) {
      const at = (j * wide + i) * 3
      if (strip[at] >= 0) for (let c = 0; c < 3; c++) tones[c].push(strip[at + c])
    }
    if (!tones[0].length) continue
    const [red, green, blue] = tones.map(middle), light = red + green + blue + 60, yellow = (green - blue) / (green + 20)
    for (let k = from * wide, end = Math.min(rows, from + block) * wide, at = k * 3; k < end; k++, at += 3) {
      if (strip[at] < 0) continue
      if ((strip[at + 1] - strip[at + 2]) / (strip[at + 1] + 20) - yellow > GRASS) lawn[k] = 1
      else off[k] = Math.min(1, (Math.abs(strip[at] - red) + Math.abs(strip[at + 1] - green) + Math.abs(strip[at + 2] - blue)) / light)
    }
  }
  return { spots, rows, wide, off, lawn, strip }
}

/** How much the patch that begins in this row looks like a car from above: above 0 it is one. way: to the curb. */
function carLike({ strip, wide, rows }, from, column, way, window, plain, score) {
  const sum = () => ({ tone: [0, 0, 0], count: 0 }), own = sum(), street = sum(), curb = sum(), lane = sum(), ends = [sum(), sum()], lights = [], along = []
  const add = (to, j, i) => { const k = (Math.max(0, Math.min(rows - 1, j)) * wide + i) * 3; for (let c = 0; c < 3; c++) to.tone[c] += strip[k + c]; to.count++; return (strip[k] + strip[k + 1] + strip[k + 2]) / 3 }
  for (let j = from + 1; j < from + window - 1; j++) {
    const row = [-1, 0, 1].map(i => add(own, j, column + i))
    lights.push(...row)
    along.push((row[0] + row[1] + row[2]) / 3)
    for (let i = -2; i <= 2; i++) add(street, j, (wide >> 1) + i)
    for (const d of [3, 4, 5]) { add(curb, j, column + way * d); add(lane, j, column - way * d) }
  }
  for (const d of [2, 3, 4]) for (let i = -1; i <= 1; i++) { add(ends[0], from - d, column + i); add(ends[1], from + window - 1 + d, column + i) }
  // The photograph ends here.
  if (Math.min(...lights, curb.tone[0], lane.tone[0]) < 0) return -1
  const mean = ({ tone, count }) => tone.map(value => value / count), me = mean(own), light = (me[0] + me[1] + me[2]) / 3, usual = mean(street).reduce((all, value) => all + value / 3, 1)
  const differs = other => mean(other).reduce((all, value, c) => all + Math.abs(value - me[c]), 0) / (light * 3 + 60)
  const signs = {
    glass: Math.min(.8, (Math.max(...along) - Math.min(...along)) / (light + 20)), rough: Math.min(.5, Math.sqrt(lights.reduce((all, value) => all + (value - light) ** 2, 0) / lights.length) / (light + 20)),
    ends: Math.min(.6, ...ends.map(differs)), curb: Math.min(.5, differs(curb)), lane: Math.min(.6, differs(lane)),
    darkest: Math.min(.7, Math.min(...lights) / usual), palest: Math.min(1.5, Math.max(...lights) / usual), colour: Math.abs(me[2] - me[0]) / (light + 10), plain, score: Math.min(.5, score),
  }
  return Object.entries(WEIGHTS).reduce((all, [name, weight]) => all + weight * signs[name], -LEAST_LIKE)
}

/**
 * photo: { size, rgb } of the whole tile. lines: { points: in its pixels, half: from the middle of the street to its curb as it is drawn, metres }. metre: a metre in its pixels.
 * Returns the cars, four numbers each: where the middle of the street is beside one, in pixels, and which way the car is from there.
 */
export function carsInWinter(photo, lines, metre) {
  const cars = [], reach = Math.ceil((CURB + 4) / STEP), window = Math.round(LONG / STEP), apart = Math.round(ROOM / STEP)
  for (const { points, half } of lines) {
    const seen = unroll(photo, points, metre, reach)
    if (!seen) continue
    const { spots, rows, wide, off, lawn } = seen, shade = new Float32Array(rows)
    for (let j = 0; j < rows; j++) for (let i = reach - 2; i <= reach + 2; i++) shade[j] += off[j * wide + i] / 5
    const calm = new Float32Array(rows + 1)
    for (let j = 0; j < rows; j++) calm[j + 1] = calm[j] + shade[j]
    for (const way of [-1, 1]) {
      // The curb lies where even the emptiest quarter of this side differs from the street: beyond it are grass and sidewalks.
      let edge = Math.round(FROM / STEP)
      for (; edge * STEP < Math.min(CURB, half + 1.5); edge++) {
        let plain = 0
        for (let j = 0, k = reach + way * edge; j < rows; j++, k += wide) if (!lawn[k] && off[k] - shade[j] <= EDGE) plain++
        if (plain < rows * .25) break
      }
      // The map's line is seldom quite in the middle, and where a side is full of cars the curb seems to lie where they begin. So the lane that explains most is taken.
      let best = { total: 0, taken: [] }
      for (let out = Math.max(Math.round(FROM / STEP), edge - 5); out <= edge + 1; out++) {
        const column = reach + way * out, sums = new Float32Array(rows + 1), lane = new Float32Array(rows), found = [], taken = []
        let grown = 0, total = 0
        for (let j = 0; j < rows; j++) {
          const k = j * wide + column
          lane[j] = (off[k - 1] + off[k] + off[k + 1]) / 3 - shade[j] * ACROSS
          sums[j + 1] = sums[j] + lane[j]
          grown += lawn[k]
        }
        if (grown > rows * VERGE) break
        for (let j = 0; j + window <= rows; j++) { const score = (sums[j + window] - sums[j]) / window; if (score > SURE) found.push([j, score]) }
        let plain = 0
        for (let j = 0, k = column; j < rows; j++, k += wide) if (!lawn[k] && off[k] - shade[j] <= EDGE) plain++
        const least = from => Math.min(lane[from] ?? 1, lane[from + 1] ?? 1, lane[from + 2] ?? 1)
        for (const [j, score] of found.sort((a, b) => b[1] - a[1])) {
          if (taken.some(other => Math.abs(other - j) < apart) || Math.min(least(j - 4), least(j + window + 1)) > score * ENDS || calm[j + window] - calm[j] > CLEAR * window || carLike(seen, j, column, way, window, plain / rows, score) < 0) continue
          taken.push(j)
          total += score
        }
        if (total > best.total) best = { total, taken }
      }
      for (const j of best.taken) { const [x, y, dx, dy] = spots[j + (window >> 1)]; cars.push(x, y, -dy * way, dx * way) }
    }
  }
  return new Float32Array(cars)
}
