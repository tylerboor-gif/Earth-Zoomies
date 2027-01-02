// The drives of homes in a photograph taken while the trees are bare, see winter.js. A drive is a stripe from the house to the street that is greyer and mostly
// lighter than the lawn on either side of it, all the way. Branches, cars and shadows hide parts of it, so what most of its length says counts.
import { fillShapes } from '../yards/outline.js'
import { besideLanes, tracedDrives } from './traced-drives.js'
import { isSeen } from './winter.js'

const ONE_CAR = 3, TWO_CARS = 5.6, REACH = 5.5, FARTHEST = 38
const STEP = .5, ROW = 1, MARGIN = 2.4
// Found by comparing with what one sees: from here on a stripe is a drive, if it also stands out from the next best.
const SURE = .115, AHEAD = 1.4
// What ends before a wall and not beside it is often only the walk to the front door. A drive is as grey near its edges as in its middle.
const FULL = .1, SURE_IN_FRONT = .3
// As grey as this near its edges, or less, and it is a walk.
const WALK = .05
// Far from the street nearly every home has a drive, so less will do there. Near it one would see a drive, and before a wall that stands closer still no car has room. Metres.
const DEEP = 15, NEAR = 11, SHORT = 7.5, LIKELY = .16
// A stripe this faint gives way to a drive that winds.
const WEAK = .2
// One up to this faint does so too, if the winding one is this clear.
const FAINT = .3, CLEAR = .9
// A way that winds for so many metres is a drive, however narrow it looks. Shorter ones are walks to a door up to this width.
const WINDS = 20, DRIVEN = 2.5
// Clean concrete, so much paler than the street over the whole width of a car, is a drive however short it is: new homes stand a car's length from it.
const WHITE = 1.2, SURE_IF_WHITE = .2, STUB = 3.5
// Two such drives before a front this wide belong to twin homes, also where no list knows of them. Metres.
const TWIN = 14
// In a row, a stripe this clear is a drive, though a car stands at its edge.
const PARKED = .25
// A walk to a door is this much greyer than the lawn on both sides, and nothing else before the front comes so near to it. How far it stays from the edge of a drive, in metres:
// closer by, it is the edge of one that was taken for narrower than it is.
const SEEN = .22, ALONE = .7, ASIDE = 1.2
// Shorter ones may be a car, or a step. Metres.
const PACES = 6
// Fresh tarmac is as dark as the lawn and a little blue: only how much less yellow it is than the lawn on both sides tells it. A stripe of it is so long in metres, and no darker shade.
const BLACK = .05, BLACK_LONG = 9, BLACK_GREY = -.2, BLACK_LIGHT = .85
// Winding ones are looked for where more than this share of the drives is as black.
const MANY = .05
// What a car needs between two houses.
const ROOM = 2.5
// Light against that of the street: what is darker may be asphalt or shade, a lawn that dark lies in the shade, and what is paler than worn asphalt is concrete.
const DARK = .72, DARK_LAWN = .6, PALE = 1.04

/** How a street looks in this photograph: every state develops its pictures in its own way, and worn asphalt is the same grey everywhere. */
function greyOf({ size, rgb }, { roads, width, height, x0, y0, scale }) {
  const lists = [[], [], []]
  for (let y = 2; y < height; y += 5) for (let x = 2; x < width; x += 5) {
    if (!roads[y * width + x]) continue
    const px = Math.floor((x + x0 + .5) * scale), py = Math.floor((y + y0 + .5) * scale), i = (py * size + px) * 3
    if (px < 0 || py < 0 || px >= size || py >= size || rgb[i] + rgb[i + 1] + rgb[i + 2] < 90 || !isSeen(rgb, i)) continue
    for (let c = 0; c < 3; c++) lists[c].push(rgb[i + c])
  }
  return lists[0].length > 30 ? lists.map(list => Math.max(20, list.sort((a, b) => a - b)[list.length >> 1])) : undefined
}

/** The main direction of an outline, from 0 to a quarter turn. */
function turnOf(ring) {
  let x = 0, y = 0
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]), at = Math.atan2(b[1] - a[1], b[0] - a[0]) * 4; x += Math.cos(at) * long; y += Math.sin(at) * long })
  return Math.atan2(y, x) / 4
}

/** The stripes before one side of a house, the best first. */
function stripes(photo, grey, home, out, { roads, roofs, width, height, metre, x0, y0, scale }) {
  const along = [-out[1], out[0]], us = home.ring.map(([x, y]) => x * along[0] + y * along[1]), wall = Math.max(...home.ring.map(([x, y]) => x * out[0] + y * out[1]))
  const west = Math.min(...us) / metre, east = Math.max(...us) / metre, front = wall / metre, from = west - REACH - TWO_CARS / 2 - MARGIN, columns = Math.ceil((east + REACH + TWO_CARS / 2 + MARGIN - from) / STEP)
  const place = (u, v) => [(u * along[0] + v * out[0]) * metre, (u * along[1] + v * out[1]) * metre]
  // The street before it, from a few places first: most sides look at other gardens.
  const streetAt = i => {
    const u = (from + i * STEP) * metre
    for (let v = (front + .6) * metre, end = (front + FARTHEST) * metre; v < end; v += .6) {
      const x = Math.floor(u * along[0] + v * out[0]), y = Math.floor(u * along[1] + v * out[1])
      if (x < 0 || y < 0 || x >= width || y >= height) return Infinity
      if (roads[y * width + x]) return v / metre
    }
    return Infinity
  }
  if ([.3, .5, .7].filter(share => streetAt(Math.floor(columns * share)) < Infinity).length < 2) return undefined
  const street = Array.from({ length: columns }, (_, i) => streetAt(i))
  const reached = street.filter(v => v < Infinity).sort((a, b) => a - b)
  if (reached.length < columns * .6) return undefined
  const rows = Math.ceil((reached.at(-1) - front) / ROW), sums = new Float32Array(rows * (columns + 1)), lights = new Float32Array(rows * (columns + 1)), warmths = new Float32Array(rows * (columns + 1)), { size, rgb } = photo
  const [kr, kg, kb] = grey.map(value => 1 / value), sx = along[0] * STEP * metre * scale, sy = along[1] * STEP * metre * scale, below = size * 3
  for (let j = 0; j < rows; j++) {
    const [x, y] = place(from, front + .8 + j * ROW)
    let px = (x + x0) * scale - .5, py = (y + y0) * scale - .5, sum = 0, all = 0, warm = 0
    for (let i = 0, to = j * (columns + 1) + 1; i < columns; i++, to++, px += sx, py += sy) {
      const cx = Math.max(0, Math.min(size - 2, Math.floor(px))), cy = Math.max(0, Math.min(size - 2, Math.floor(py))), fx = Math.max(0, Math.min(1, px - cx)), fy = Math.max(0, Math.min(1, py - cy)), at = (cy * size + cx) * 3
      const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy
      const red = (rgb[at] * a + rgb[at + 3] * b + rgb[at + below] * c + rgb[at + below + 3] * d) * kr, green = (rgb[at + 1] * a + rgb[at + 4] * b + rgb[at + below + 1] * c + rgb[at + below + 4] * d) * kg, blue = (rgb[at + 2] * a + rgb[at + 5] * b + rgb[at + below + 2] * c + rgb[at + below + 5] * d) * kb
      const light = (red + green + blue) / 3
      sums[to] = sum += .4 * Math.min(1.5, light) - 2.5 * Math.min(.5, (Math.max(red, green, blue) - Math.min(red, green, blue)) / (light + .05))
      lights[to] = all += light
      warmths[to] = warm += Math.max(-.2, Math.min(.5, (Math.max(red, green) - blue) / (light + .05)))
    }
  }
  const mean = (list, j, a, b) => (list[j * (columns + 1) + b] - list[j * (columns + 1) + a]) / (b - a), found = []
  for (let u = west - REACH; u <= east + REACH; u += STEP) for (const wide of [ONE_CAR, TWO_CARS]) {
    const middle = Math.round((u - from) / STEP), half = Math.round((wide / 2 - .3) / STEP), edge = Math.round((wide / 2 + .4) / STEP), side = Math.round(1.3 / STEP), end = Math.min(street[middle], reached[reached.length >> 1] + 4) - .6, values = [], bright = [], cools = [], tones = []
    for (let j = 0; front + .8 + j * ROW < end && j < rows; j++) {
      const inside = mean(sums, j, middle - half, middle + half + 1), left = inside - mean(sums, j, middle - edge - side, middle - edge), right = inside - mean(sums, j, middle + edge, middle + edge + side)
      values.push(Math.max(-.4, Math.min(.5, Math.min(left, right) * .6 + (left + right) * .2)))
      const here = mean(lights, j, middle - half, middle + half + 1), around = (mean(lights, j, middle - edge - side, middle - edge) + mean(lights, j, middle + edge, middle + edge + side)) / 2
      // Where the lawn beside it is dark as well, a shadow lies over both, and nobody can tell concrete from asphalt.
      if (here > DARK || around > DARK_LAWN) bright.push(here)
      tones.push(here)
      cools.push(Math.min(mean(warmths, j, middle - edge - side, middle - edge), mean(warmths, j, middle + edge, middle + edge + side)) - mean(warmths, j, middle - half, middle + half + 1))
    }
    if (values.length < 4) continue
    const some = values.sort((a, b) => a - b).slice(Math.floor(values.length / 5)), past = Math.max(0, west - u, u - east)
    // What lies far beside the house is more likely the neighbour's.
    cools.sort((a, b) => a - b)
    tones.sort((a, b) => a - b)
    found.push({ u, wide, past, end, cool: cools[Math.floor(cools.length * .3)] - Math.max(0, past - 3) * .02 - (wide === TWO_CARS ? .01 : 0), tone: tones[tones.length >> 1], score: some.reduce((sum, value) => sum + value, 0) / some.length - Math.max(0, past - 3) * .02 - (wide === TWO_CARS ? .03 : 0), light: bright.length > 2 ? bright.sort((a, b) => a - b)[bright.length >> 1] : undefined })
  }
  found.sort((a, b) => b.score - a.score)
  /** How much greyer a stripe is half a metre inside its edges than what lies beside it: nothing, where a narrow walk runs down its middle. */
  const edgeOf = ({ u, wide, end }) => {
    const middle = Math.round((u - from) / STEP), half = Math.round((wide / 2 - .3) / STEP), edge = Math.round((wide / 2 + .4) / STEP), side = Math.round(1.3 / STEP), values = []
    for (let j = 0; front + .8 + j * ROW < end && j < rows; j++) {
      values.push(Math.min(mean(sums, j, middle - half, middle - half + 1) - mean(sums, j, middle - edge - side, middle - edge), mean(sums, j, middle + half, middle + half + 1) - mean(sums, j, middle + edge, middle + edge + side)))
    }
    return values.sort((a, b) => a - b)[values.length >> 1]
  }
  /** The free ground beside the house on this side, up to the next one. */
  const roomBeside = way => {
    const free = [1, 2.5, 4, 5.5].map(back => {
      for (let away = .8; away < 4; away += .4) {
        const [x, y] = place(way < 0 ? west - away : east + away, front - back).map(Math.floor)
        if (x >= 0 && y >= 0 && x < width && y < height && roofs[y * width + x] > .5) return away
      }
      return 4
    })
    return free.sort((a, b) => a - b)[1]
  }
  /** The walk to the front door: a line as wide as one or two people, paler than the lawn on both sides of it, from the wall to the street. */
  const walks = []
  for (let u = west + .8; u <= east - .8; u += STEP / 2) {
    const middle = Math.round((u - from) / STEP), end = Math.min(street[middle], reached[reached.length >> 1] + 4) - .6, values = []
    for (let j = 0; front + .8 + j * ROW < end && j < rows; j++) {
      const inside = mean(sums, j, middle - 1, middle + 1)
      values.push(inside - Math.max(mean(sums, j, middle - 5, middle - 3), mean(sums, j, middle + 3, middle + 5)))
    }
    if (values.length < 4) continue
    // Steps, a tree or a shadow hide a third of it.
    const score = values.sort((a, b) => a - b)[Math.floor(values.length * .35)]
    if (score > SEEN * ALONE) walks.push({ u, score, point: place(u, front), foot: place(u, end) })
  }
  walks.sort((a, b) => b.score - a.score)
  const rooms = [roomBeside(-1), roomBeside(1)], best = [], most = Math.max(3, Math.ceil((east - west) / 4))
  for (const one of found) if (best.length < most && best.every(({ u }) => Math.abs(u - one.u) > 3.5)) best.push(one)
  const list = best.map(one => ({ ...one, edge: edgeOf(one), long: one.end - front, room: rooms[one.u < west ? 0 : 1], rooms, across: east - west, beside: one.u < west - .5 || one.u > east + .5, front: { along, out, wall }, point: place(one.u, front), foot: place(one.u, one.end), home }))
    // What comes next. The walk to the front door, however clear, is no rival of a stripe as wide as a car.
    .map((one, i, all) => ({ ...one, next: Math.max(0, ...all.slice(i + 1).filter(({ edge }) => one.edge < FULL || edge > WALK).map(({ score }) => score)) }))
  // The one that looks most like fresh tarmac.
  const [first, ...others] = found.sort((a, b) => b.cool - a.cool), black = first && { ...first, next: others.find(({ u }) => Math.abs(u - first.u) > 3.5)?.cool ?? 0, long: first.end - front, room: rooms[first.u < west ? 0 : 1], beside: first.u < west - .5 || first.u > east + .5, light: first.tone, front: { along, out, wall }, point: place(first.u, front), foot: place(first.u, first.end), home }
  return { list, out, walks, black }
}

// Around a turning circle drives run slanted over the front yard, but never by more than this, as a cosine, against the wall and against the curb. Degrees and metres between two tries.
const SLANT = .76, AROUND = 60, TURN = 6, BESIDE = 2.5, FAR = 36
// So many more stripes are tried here that the best one has to be that much better.
const LUCK = .03

/** The best stripe from a home to the curb of the turning circle before it, in any direction. circle: [x, y, r] in pixels of the map. */
function slantedStripe({ size, rgb }, grey, home, [cx, cy, r], turn, { roads, roofs, width, height, metre, x0, y0, scale }) {
  const [kr, kg, kb] = grey.map(value => 1 / value), seen = { value: 0, light: 0 }, holds = (x, y) => x >= 0 && y >= 0 && x < width && y < height
  const look = (x, y) => {
    const px = Math.max(0, Math.min(size - 1, Math.floor((x + x0) * scale))), py = Math.max(0, Math.min(size - 1, Math.floor((y + y0) * scale))), at = (py * size + px) * 3, red = rgb[at] * kr, green = rgb[at + 1] * kg, blue = rgb[at + 2] * kb, light = (red + green + blue) / 3
    seen.value += .4 * Math.min(1.5, light) - 2.5 * Math.min(.5, (Math.max(red, green, blue) - Math.min(red, green, blue)) / (light + .05))
    seen.light += light
  }
  const mean = (x, y, ax, ay, from, to) => {
    seen.value = seen.light = 0
    for (let k = 0; k < 3; k++) { const s = (from + (to - from) * k / 2) * metre; look(x + ax * s, y + ay * s) }
    seen.light /= 3
    return seen.value / 3
  }
  let best
  for (let side = 0; side < 4; side++) {
    const out = [Math.cos(turn + side * Math.PI / 2), Math.sin(turn + side * Math.PI / 2)], along = [-out[1], out[0]], us = home.ring.map(([x, y]) => x * along[0] + y * along[1]), vs = home.ring.map(([x, y]) => x * out[0] + y * out[1])
    const west = Math.min(...us), east = Math.max(...us), wall = Math.max(...vs), u0 = cx * along[0] + cy * along[1], v0 = cx * out[0] + cy * out[1]
    if (v0 - wall < .5 * Math.hypot(u0 - (west + east) / 2, v0 - wall)) continue
    for (let u = west - BESIDE * metre; u <= east + BESIDE * metre; u += metre) {
      const past = Math.max(0, west - u, u - east) / metre, crossings = past ? [] : us.flatMap((from, i) => { const j = (i + 1) % us.length, t = (u - from) / (us[j] - from); return t >= 0 && t <= 1 ? [vs[i] + (vs[j] - vs[i]) * t] : [] }), face = crossings.length ? Math.max(...crossings) : wall
      const start = [0, 1].map(k => along[k] * u + out[k] * face), base = Math.atan2(start[1] - cy, start[0] - cx)
      for (let degrees = -AROUND; degrees <= AROUND; degrees += TURN) {
        const a = base + degrees * Math.PI / 180, foot = [cx + Math.cos(a) * r, cy + Math.sin(a) * r], dx = foot[0] - start[0], dy = foot[1] - start[1], far = Math.hypot(dx, dy), long = far / metre
        if (long < SHORT || long > FARTHEST || (dx * out[0] + dy * out[1]) / far < SLANT || -(dx * Math.cos(a) + dy * Math.sin(a)) / far < SLANT) continue
        const x = dx / far * metre, y = dy / far * metre
        let free = true
        for (let j = 1.5; j < long - 1 && free; j += 2) { const px = Math.floor(start[0] + x * j), py = Math.floor(start[1] + y * j); free = holds(px, py) && !(roofs[py * width + px] > .5) && !(j < long - 2.5 && roads[py * width + px]) }
        if (!free) continue
        for (const wide of [ONE_CAR, TWO_CARS]) {
          const ax = -y / metre, ay = x / metre, half = wide / 2, values = [], edges = [], bright = []
          for (let j = .8; j < long - .6; j += ROW) {
            const px = start[0] + x * j, py = start[1] + y * j, inside = mean(px, py, ax, ay, .3 - half, half - .3), here = seen.light, left = mean(px, py, ax, ay, -half - 1.7, -half - .4), one = seen.light, right = mean(px, py, ax, ay, half + .4, half + 1.7)
            values.push(Math.max(-.4, Math.min(.5, Math.min(inside - left, inside - right) * .6 + (inside * 2 - left - right) * .2)))
            edges.push(Math.min(mean(px, py, ax, ay, .3 - half, .5 - half) - left, mean(px, py, ax, ay, half - .5, half - .3) - right))
            if (here > DARK || (one + seen.light) / 2 > DARK_LAWN) bright.push(here)
          }
          const some = values.sort((a, b) => a - b).slice(Math.floor(values.length / 5)), score = some.reduce((sum, value) => sum + value, 0) / some.length - (wide === TWO_CARS ? .03 : 0) - past * .02
          if (!best || score > best.score) best = { slant: true, score, wide, past, long, point: start, foot, edge: edges.sort((a, b) => a - b)[edges.length >> 1], beside: past > .5, light: bright.length > 2 ? bright.sort((a, b) => a - b)[bright.length >> 1] : undefined, front: { along, out, wall } }
        }
      }
    }
  }
  return best
}

/** How pale paving has to be for concrete, against the streets. Those are concrete themselves in some towns, so sidewalks tell it better. */
function concreteFrom({ size, rgb }, grey, walks, { x0, y0, scale }, drives) {
  const lights = []
  for (const walk of walks) for (const [x, y] of walk) {
    const px = Math.floor((x + x0) * scale), py = Math.floor((y + y0) * scale), i = (py * size + px) * 3, light = px >= 0 && py >= 0 && px < size && py < size ? (rgb[i] / grey[0] + rgb[i + 1] / grey[1] + rgb[i + 2] / grey[2]) / 3 : 0
    if (light > DARK) lights.push(light)
  }
  if (lights.length >= 60) return Math.max(.84, Math.min(PALE, lights.sort((a, b) => a - b)[lights.length >> 1] * .85))
  // Without any, the palest drives tell it, if they are paler than the streets.
  const palest = drives.sort((a, b) => a - b)[Math.floor(drives.length * .85)]
  return drives.length > 11 && palest > PALE * 1.04 ? Math.max(.84, Math.min(PALE, palest * .85)) : PALE
}

/** What most of the eight nearest drives are, concrete or not, or nothing where fewer than four are near. list: [{ point, pale }]. */
export function mostly(list, [x, y], reach) {
  const near = list.map(({ point, pale }) => ({ pale, far: Math.hypot(point[0] - x, point[1] - y) })).filter(({ far }) => far < reach).sort((a, b) => a.far - b.far).slice(0, 8)
  return near.length < 4 ? undefined : near.filter(({ pale }) => pale).length * 2 >= near.length
}

/** The walk to the door, [at the wall, at the street], where one clearly sees it. fronts: what stripes() found before the sides of this house. taken: [x, y, width] where drives meet the street. */
function frontWalk(fronts, taken, { roofs, width, metre }) {
  // Down the middle of a drive it looks the same.
  const all = fronts.flatMap(({ walks }) => walks).filter(({ foot: [p, q] }) => !taken.some(([a, b, wide]) => Math.hypot(a - p, b - q) < (wide / 2 + ASIDE) * metre)).sort((a, b) => b.score - a.score), [best] = all
  if (!(best?.score >= SEEN)) return undefined
  const { point: [x, y], foot: [p, q] } = best, long = Math.hypot(p - x, q - y)
  if (long < PACES * metre || all.some(({ point, score }) => score > best.score * ALONE && Math.hypot(point[0] - x, point[1] - y) > 1.6 * metre)) return undefined
  for (let at = 1.5 * metre; at < long; at += metre) if (roofs[Math.floor(y + (q - y) * at / long) * width + Math.floor(x + (p - x) * at / long)] > .5) return undefined
  return [[x, y], [p, q]]
}

/** Beside the house there has to be room for a car, and before it the stripe has to be more than a walk. */
const isDrive = ({ score, past, room, edge, long, wide, light }) => light >= WHITE && past <= .5 && score >= SURE_IF_WHITE && edge >= WALK && long >= STUB || score >= SURE && (past > .5 ? room >= ROOM && (edge > .01 || score > .2 || long > DEEP || wide === TWO_CARS && room > 3.5)
  : long >= SHORT && (edge >= FULL && score + edge / 2 >= SURE_IN_FRONT || long >= DEEP && score >= LIKELY && edge > .02))

const isBlack = ({ cool, next, long, tone, score, past, room }) => cool >= BLACK && cool >= next * AHEAD && long >= BLACK_LONG && tone < BLACK_LIGHT && score >= BLACK_GREY && (past <= .5 || room >= ROOM)

const isSlanted = ({ score, edge }) => score >= SURE + LUCK && edge > .02

/**
 * photo: { size, rgb } of the whole tile. homes: { id, ring, homes: how many share its roof } in pixels of a map whose corner lies at x0, y0 of the tile, which is `side` such pixels wide.
 * lanes: 1 where the map has a lane or a drive.
 * walks: the sidewalks there, lists of points: they are concrete, and show how pale it is in this photograph. circles: the round ends of streets, [x, y, r] in pixels.
 * Returns a Map from id to { point, width, beside, pale, grey: of its tarmac, sure, front, foot: where a slanted one ends, traced: the points of one that winds, walk: to the front door, [at the wall, at the street], more: { point, width, pale, grey } of the other homes under its roof }, for the homes whose drive one clearly sees, and { none: true } for those without one where there is no room for it, or where one would see it.
 */
export function drivesInWinter(photo, homes, { roads, lanes, width, height, metre, x0 = 0, y0 = 0, side, walks = [], circles = [] }) {
  const roofs = fillShapes(homes.map(({ ring }) => ring), width, height), nearLane = lanes?.includes(1) ? besideLanes(lanes, { width, height, metre }) : undefined, map = { roads, roofs, beside: nearLane, width, height, metre, x0, y0, scale: photo.size / side }, grey = greyOf(photo, map), drives = new Map(), claims = [], rows = [], cramped = [], faces = []
  if (!grey) return drives
  for (const home of homes) {
    const turn = turnOf(home.ring), fronts = [0, 1, 2, 3].map(k => stripes(photo, grey, home, [Math.cos(turn + k * Math.PI / 2), Math.sin(turn + k * Math.PI / 2)], map)).filter(Boolean), sides = fronts.map(({ list }) => list).filter(list => list.length)
    const [mx, my] = home.ring.reduce(([x, y], [p, q]) => [x + p / home.ring.length, y + q / home.ring.length], [0, 0]), circle = circles.find(([x, y, r]) => Math.hypot(x - mx, y - my) < r + FAR * metre), straight = Math.max(0, ...sides.flat().filter(isDrive).map(({ score }) => score))
    if (!(home.homes > 1)) faces.push({ home, fronts })
    const slanted = circle && slantedStripe(photo, grey, home, circle, turn, map)
    if (slanted && slanted.score > straight + LUCK && isSlanted(slanted)) {
      claims.push({ ...slanted, home, rank: slanted.score })
      continue
    }
    // The best of each side, and what comes next anywhere on that side.
    for (const list of sides) for (const one of list.slice(0, 3)) if (isDrive(one) && (one !== list[0] || one.score >= one.next * AHEAD)) claims.push({ ...one, all: list, rank: one.score - one.past * .03 - (one === list[0] ? 0 : .1) })
    for (const { black } of fronts) if (black && isBlack(black)) claims.push({ ...black, fresh: true, rank: black.cool, score: Math.max(black.score, WEAK + black.cool) })
    if (sides.length && (sides.every(([{ rooms }]) => Math.max(...rooms) < ROOM) || sides.some(([{ long }]) => long < NEAR))) cramped.push(home.id)
  }
  claims.sort((a, b) => b.rank - a.rank)
  // A stripe that runs along a lane is that lane.
  const isLane = ({ point: [x, y], foot: [p, q] }) => { let along = 0; for (let k = 0; k < 12; k++) if (nearLane[Math.floor(y + (q - y) * k / 12) * width + Math.floor(x + (p - x) * k / 12)]) along++; return along > 7 }
  const taken = [], clash = (foot, reach = 3.5) => taken.some(([x, y]) => Math.hypot(x - foot[0], y - foot[1]) < reach * metre)
  for (const { home, foot, point, wide, beside, light, front, score, slant, fresh, all } of claims) {
    if (drives.has(home.id) || nearLane && isLane({ point, foot }) || clash(foot)) continue
    taken.push([...foot, wide])
    drives.set(home.id, { point, width: wide === TWO_CARS ? 5.4 : 3, beside, light, sure: true, score, front, ...slant && { foot }, ...fresh && { fresh } })
    if (all) rows.push({ home, all, light, beside })
  }
  // Homes that share a roof have a drive each, side by side.
  for (const { home, all, ...first } of rows) {
    const more = [], white = !first.beside && first.light >= WHITE && all[0].across >= TWIN
    for (const { point, foot, wide, past, edge, light, score, long } of all) {
      if (past > .5 || long < STUB || clash(foot, 3.3) || !(home.homes > 1 ? score >= SURE && (edge >= WALK || score >= PARKED) : white && light >= WHITE && score >= SURE_IF_WHITE * .7 && edge >= WALK)) continue
      taken.push([...foot, wide])
      more.push({ point, width: wide === TWO_CARS ? 5.4 : 3, light })
    }
    if (more.length) drives.get(home.id).more = more
  }
  // No stripe leads to the others: their drives wind, or are hidden.
  const weak = ({ id }) => !drives.has(id) || drives.get(id).score < FAINT && !drives.get(id).foot, lines = claims.filter(({ home, foot }) => !weak(home) && taken.some(([x, y]) => x === foot[0] && y === foot[1])).map(({ point, foot }) => [point, foot])
  for (const [id, { points, width, light, score, wide, long, straight }] of tracedDrives(photo, homes.filter(weak), grey, map, lines)) {
    // Before a house without room for one, a short way is the front walk with its steps, or a neighbour's drive, but for a wide straight one.
    if (drives.get(id)?.score >= WEAK && !(score >= CLEAR && long >= WINDS)) continue
    if (long < WINDS && (wide < DRIVEN || cramped.includes(id) && !(wide >= 4 && score >= .9 && long >= 9 && straight))) continue
    drives.set(id, { point: points[0], width, beside: false, light, sure: true, score, traced: points })
  }
  // Nor does any way of a pale grey. Where many drives are of fresh tarmac, such a one may wind, too. Elsewhere it would be shade under trees.
  const black = [...drives.values()].filter(({ fresh }) => fresh).length
  if (black > 1 && black > drives.size * MANY) {
    const known = [...lines, ...[...drives.values()].flatMap(({ traced = [] }) => traced.slice(1).map((point, i) => [traced[i], point]))]
    for (const [id, { points, width, light, score }] of tracedDrives(photo, homes.filter(({ id }) => !drives.has(id) && !cramped.includes(id)), grey, map, known, true)) drives.set(id, { point: points[0], width, beside: false, light: Math.min(light, BLACK_LIGHT), sure: true, score, traced: points })
  }
  // Concrete or tarmac, and how worn that is, from fresh to as grey as an old street.
  const from = concreteFrom(photo, grey, walks, map, [...drives.values()].map(({ light }) => light).filter(Boolean))
  const every = () => [...drives.values()].flatMap(drive => [drive, ...drive.more ?? []])
  for (const drive of every()) if (drive.light) {
    drive.pale = drive.light > from
    drive.grey = Math.round(92 + 58 * Math.max(0, Math.min(1, (drive.light / from * .85 - .55) / .3)))
  }
  // In the shade, drives are what most of their neighbours are.
  const clear = [...drives.values()].filter(({ pale }) => pale !== undefined)
  for (const drive of every()) if (!drive.none && drive.pale === undefined) drive.pale = mostly(clear, drive.point, 200 * metre) ?? true
  for (const id of cramped) if (!drives.has(id)) drives.set(id, { none: true })
  for (const { home, fronts } of faces) {
    const drive = drives.get(home.id)
    if (!drive || drive.more) continue
    const walk = frontWalk(fronts.filter(({ out }) => !drive.front || out[0] * drive.front.out[0] + out[1] * drive.front.out[1] > .9), taken, map)
    if (walk) drive.walk = walk
  }
  return drives
}
