// Long and winding drives in the photograph taken while the trees are bare, see winter.js. Where no straight stripe leads from a home to its street, see
// winter-drives.js, the greyest way between them is looked for, step by step: a drive in the country runs around a garden, or to a garage behind the house.

// Metres: how far a home may lie from its street, the shortest such drive, how far to each side its edge is looked for, from which width on two cars stand side by side. Narrower ones are walks to a door, and wider ones yards.
const FARTHEST = 95, SHORTEST = 6, WIDEST = 5, TWO_CARS = 4.6, WALK = 2, YARD = 7.5
// So much less like paving than its middle is what lies beside a drive.
const DROP = .25
// Metres that a drive may stray from a straight line and is poured straight all the same.
const STRAY = 1.5
// A way costs this much a metre on paving and that much more where nothing is paved, and nobody looks further than MOST.
const PAVED = .12, ROUGH = 2.6, MOST = 20, WINDING = 2.1
// A row of trees or a fence is a grey line, too. What tells a drive from them is how grey it is, how much greyer than both its sides, and that it is as light as a street. Found by comparing with what one sees.
const sureOf = ({ score, ahead, light }) => score * .5 + ahead * .6 + (Math.min(1.4, light) - 1) * .8
const SURE = .7
// Fresh tarmac is as dark as a lawn, and told from it by being less yellow. Darker than this is deep shade, paler no fresh tarmac.
const DEEPEST = .36, PALEST = .86
// Shade under trees has the same color, but it is darker, as uneven as its trees, and the way through it turns at every trunk. Shares of the light, and radians. Found by comparing with what one sees.
const SURE_IF_FRESH = .66, DIM = .47, UNEVEN = .28, TURNS = 2.2, GAP = .7, LONG_IF_FRESH = 10
/** Whether a way is one of fresh tarmac and no shade. lights, middles: how light and how much like tarmac each of its spots is. */
function isFresh({ points, score, ahead, long }, lights, middles, metre) {
  const at = (list, share) => list[Math.floor(list.length * share)], light = [...lights].sort((a, b) => a - b), turns = corners(points, STRAY * metre)
  const bend = turns.slice(1, -1).reduce((sum, [x, y], i) => { const [a, b] = [turns[i], turns[i + 2]], turn = Math.abs(Math.atan2(y - a[1], x - a[0]) - Math.atan2(b[1] - y, b[0] - x)); return sum + Math.min(turn, 2 * Math.PI - turn) }, 0)
  return long >= LONG_IF_FRESH && score * .5 + ahead * .6 >= SURE_IF_FRESH && at(light, .5) > DIM && at(light, .8) - at(light, .2) <= UNEVEN * at(light, .5) && bend <= TURNS && at([...middles].sort((a, b) => a - b), .2) >= GAP
}

/** How much every spot of the map looks like paving, from 0 to 1, against the street's own grey. Two spots of the photograph make one of the map. */
function pavedness({ size, rgb }, grey, { roads, roofs, width, height, x0, y0, scale }, fresh) {
  const plane = new Float32Array(width * height), light = new Float32Array(width * height), lawn = [], [kr, kg, kb] = grey.map(value => 1 / value), step = Math.max(1, Math.round(scale))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px = Math.min(size - step, Math.floor((x + x0) * scale)), py = Math.min(size - step, Math.floor((y + y0) * scale))
    let red = 0, green = 0, blue = 0
    for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) { const at = ((py + j) * size + px + i) * 3; red += rgb[at]; green += rgb[at + 1]; blue += rgb[at + 2] }
    red *= kr / step ** 2; green *= kg / step ** 2; blue *= kb / step ** 2
    const here = (red + green + blue) / 3
    light[y * width + x] = here
    if (fresh) {
      plane[y * width + x] = (Math.max(red, green) - blue) / (here + .05)
      if (x % 4 === 0 && y % 4 === 0 && !roads[y * width + x] && !(roofs[y * width + x] > .5) && here > DEEPEST) lawn.push(plane[y * width + x])
    } else plane[y * width + x] = Math.max(0, Math.min(1, (.4 * Math.min(1.5, here) - 2.5 * Math.min(.5, (Math.max(red, green, blue) - Math.min(red, green, blue)) / (here + .05)) + .12) / .4))
  }
  if (fresh) {
    const usual = lawn.sort((a, b) => a - b)[Math.floor(lawn.length * .6)] ?? 0
    for (let i = 0; i < plane.length; i++) plane[i] = light[i] < DEEPEST || light[i] > PALEST ? 0 : Math.max(0, Math.min(1, (usual - .02 - plane[i]) / .14))
  }
  return { plane, light }
}

/** A queue that gives the cheapest first. */
class Queue {
  constructor() { this.cost = []; this.what = [] }
  push(cost, what) {
    let at = this.cost.length
    for (; at > 0; ) { const up = at - 1 >> 1; if (this.cost[up] <= cost) break; this.cost[at] = this.cost[up]; this.what[at] = this.what[up]; at = up }
    this.cost[at] = cost; this.what[at] = what
  }
  pop() {
    const first = this.what[0], cost = this.cost.pop(), what = this.what.pop(), size = this.cost.length
    if (!size) return first
    let at = 0
    for (;;) { let next = at * 2 + 1; if (next >= size) break; if (next + 1 < size && this.cost[next + 1] < this.cost[next]) next++; if (this.cost[next] >= cost) break; this.cost[at] = this.cost[next]; this.what[at] = this.what[next]; at = next }
    this.cost[at] = cost; this.what[at] = what
    return first
  }
}
const ROUND = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]

// Metres that a lane of the map may lie beside where the photograph shows it.
const ASTRAY = 3.6
/** For every spot right beside a lane the nearest spot of that lane, as its number and one more. lanes: 1 where the map has one. */
export function besideLanes(lanes, { width, height, metre }) {
  const beside = new Int32Array(width * height), far = ASTRAY * metre
  let edge = []
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const at = y * width + x
    if (!lanes[at]) continue
    beside[at] = at + 1
    if (!(lanes[at - 1] && lanes[at + 1] && lanes[at - width] && lanes[at + width])) edge.push(at)
  }
  while (edge.length) {
    const next = []
    for (const at of edge) for (const [dx, dy] of ROUND) {
      const x = at % width + dx, y = Math.floor(at / width) + dy, spot = y * width + x, source = beside[at] - 1
      if (x < 0 || y < 0 || x >= width || y >= height || beside[spot] || Math.hypot(source % width - x, Math.floor(source / width) - y) > far) continue
      beside[spot] = source + 1
      next.push(spot)
    }
    edge = next
  }
  return beside
}

/** The corners that matter of a line: it never lies farther than this from the whole one. */
function corners(line, far) {
  const a = line[0], b = line.at(-1), long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  let most = far, at = 0
  for (let i = 1; i < line.length - 1; i++) { const away = Math.abs((line[i][0] - a[0]) * (b[1] - a[1]) - (line[i][1] - a[1]) * (b[0] - a[0])) / long; if (away > most) { most = away; at = i } }
  return at ? [...corners(line.slice(0, at + 1), far), ...corners(line.slice(at), far).slice(1)] : [a, b]
}

/** The line as people pour it: straight where it is nearly straight, from the wall to a little over the curb, with a point every metre. */
function poured(line, ring, metre) {
  const turns = corners(line, STRAY * metre), [x, y] = turns[0], [p, q] = turns.at(-1), [s, t] = turns.at(-2)
  let wall, least = Infinity
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], share = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))), at = [a[0] + dx * share, a[1] + dy * share], away = Math.hypot(at[0] - x, at[1] - y)
    if (away < least) { least = away; wall = at }
  })
  // A short step to the wall is no corner.
  const long = Math.hypot(p - s, q - t) || 1, all = [wall, ...turns.slice(1, -1), [p + (p - s) / long * .6 * metre, q + (q - t) / long * .6 * metre]], points = [all[0]]
  for (let i = 1; i < all.length; i++) {
    const [a, b] = [all[i - 1], all[i]], steps = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / metre))
    for (let k = 1; k <= steps; k++) points.push([a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps])
  }
  return points
}

/**
 * photo: { size, rgb } of the whole tile. homes: { id, ring } in pixels of a map, see winter-drives.js, and only those without a drive. grey: of its streets in the photograph. roofs, roads: one value a pixel.
 * beside: see besideLanes(). Who comes to a lane has arrived, also where the photograph shows it a little beside the map: or else the same lane would be there twice.
 * lines: drives that are known, [from, to]: another one may end there. fresh: looks for fresh tarmac instead of concrete and old grey tarmac. Returns a Map from id to { points: from the house to the street, width, light, score }.
 */
export function tracedDrives(photo, homes, grey, { roads, roofs, beside, width, height, metre, x0, y0, scale }, lines = [], fresh = false) {
  const found = new Map()
  if (!homes.length || !grey) return found
  const { plane, light } = pavedness(photo, grey, { roads, roofs, width, height, x0, y0, scale }, fresh), ways = new Uint8Array(width * height), reach = Math.ceil(FARTHEST * metre), box = reach * 2 + 1, cost = new Float32Array(box * box), from = new Int32Array(box * box)
  for (const [a, b] of lines) for (let k = 0, steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); k <= steps; k++) {
    const x = Math.floor(a[0] + (b[0] - a[0]) * k / steps), y = Math.floor(a[1] + (b[1] - a[1]) * k / steps)
    if (x >= 0 && y >= 0 && x < width && y < height) ways[y * width + x] = 1
  }
  for (const { id, ring } of homes) {
    const [mx, my] = ring.reduce(([x, y], [p, q]) => [x + p / ring.length, y + q / ring.length], [0, 0]).map(Math.round), left = mx - reach, top = my - reach, queue = new Queue()
    cost.fill(Infinity); from.fill(-1)
    // It begins anywhere along the walls.
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]), out = [(b[1] - a[1]) / (long || 1), (a[0] - b[0]) / (long || 1)]
      for (let s = .5; s < long; s++) for (const way of [1, -1]) {
        const x = Math.floor(a[0] + (b[0] - a[0]) * s / long + out[0] * way * 1.6 * metre), y = Math.floor(a[1] + (b[1] - a[1]) * s / long + out[1] * way * 1.6 * metre), at = y * width + x
        if (x < 0 || y < 0 || x >= width || y >= height || roofs[at] > .5) continue
        const k = (y - top) * box + x - left
        if (k >= 0 && k < cost.length && cost[k] > 0) { cost[k] = 0; queue.push(0, k) }
      }
    })
    let end = -1
    while (queue.what.length) {
      const k = queue.pop(), i = k % box, j = (k - i) / box, at = (j + top) * width + i + left
      if (roads[at] || ways[at] || beside?.[at]) { end = k; break }
      if (cost[k] < 0) continue
      const here = cost[k]
      cost[k] = -1 - here
      if (here > MOST * metre) break
      for (const [dx, dy, far] of ROUND) {
        const p = i + dx, q = j + dy, x = p + left, y = q + top
        if (p < 0 || q < 0 || p >= box || q >= box || x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue
        const next = q * box + p, spot = y * width + x
        if (cost[next] < 0 || roofs[spot] > .5) continue
        const all = here + far * (PAVED + ROUGH * (1 - (plane[spot] * 2 + plane[spot - 1] + plane[spot + 1] + plane[spot - width] + plane[spot + width]) / 6) ** 2)
        if (all < cost[next]) { cost[next] = all; from[next] = k; queue.push(all, next) }
      }
    }
    if (end < 0) continue
    const points = []
    for (let k = end; k >= 0; k = from[k]) points.push([k % box + left + .5, (k - k % box) / box + top + .5])
    points.reverse()
    const last = (Math.floor(points.at(-1)[1])) * width + Math.floor(points.at(-1)[0]), lane = roads[last] || ways[last] ? 0 : beside?.[last]
    if (lane) points.push([(lane - 1) % width + .5, Math.floor((lane - 1) / width) + .5])
    const long = points.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0, 0) / metre, straight = Math.hypot(points.at(-1)[0] - points[0][0], points.at(-1)[1] - points[0][1]) / metre
    if (long < SHORTEST || long > straight * WINDING) continue
    // Grey along its middle, and greyer than what lies beyond its edges. Those are found at every step, and the line moves between them.
    const middles = [], edges = [], lights = [], widths = [], look = (x, y) => { const px = Math.floor(x), py = Math.floor(y); return px < 0 || py < 0 || px >= width || py >= height ? 0 : roofs[py * width + px] > .5 || roads[py * width + px] ? undefined : plane[py * width + px] }
    const line = points.map(([x, y], i) => {
      const a = points[Math.max(0, i - 4)], b = points[Math.min(points.length - 1, i + 4)], far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / far * metre, ny = (b[0] - a[0]) / far * metre, here = look(x, y) ?? 0
      const reach = [1, -1].map(way => { for (let s = 1; s <= WIDEST; s += .5) if ((look(x + nx * s * way, y + ny * s * way) ?? 0) < here - DROP) return s; return WIDEST })
      middles.push(here)
      lights.push(light[Math.floor(y) * width + Math.floor(x)])
      widths.push(reach[0] + reach[1] - .5)
      const sides = [1, -1].map((way, k) => look(x + nx * (reach[k] + 1) * way, y + ny * (reach[k] + 1) * way))
      edges.push(here - Math.max(...sides.map(side => side ?? 0)), here - Math.min(...sides.map(side => side ?? 1)))
      return [x + nx * (reach[0] - reach[1]) / 2, y + ny * (reach[0] - reach[1]) / 2]
    })
    const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length, middle = list => list.sort((a, b) => a - b)[list.length >> 1], wide = middle(widths)
    const way = { points: poured(line, ring, metre), width: wide > TWO_CARS ? 5.4 : 3, light: middle(lights), score: mean(middles), ahead: mean(edges), wide, long, straight: long < straight * 1.08 }
    if (wide < WALK || wide > YARD || !(fresh ? isFresh({ ...way, points }, lights, middles, metre) : sureOf(way) >= SURE)) continue
    for (const [x, y] of points) ways[Math.floor(y) * width + Math.floor(x)] = 1
    found.set(id, way)
  }
  return found
}
