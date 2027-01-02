// The drives of homes in a photograph taken while the trees are bare, see winter.js. A drive is a stripe from the house to the street that is greyer and mostly
// lighter than the lawn on either side of it, all the way. Branches, cars and shadows hide parts of it, so what most of its length says counts.
import { fillShapes } from '../yards/outline.js'

const ONE_CAR = 3, TWO_CARS = 5.6, REACH = 5.5, FARTHEST = 38
const STEP = .5, ROW = 1, MARGIN = 2.4
// Found by comparing with what one sees: from here on a stripe is a drive, if it also stands out from the next best.
const SURE = .115, AHEAD = 1.4
// What ends before a wall and not beside it is often only the walk to the front door. A drive is as grey near its edges as in its middle.
const FULL = .1, SURE_IN_FRONT = .3
// Far from the street nearly every home has a drive, so less will do there. Near it one would see a drive, and before a wall that stands closer still no car has room. Metres.
const DEEP = 15, NEAR = 11, SHORT = 7.5, LIKELY = .16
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
    if (px < 0 || py < 0 || px >= size || py >= size || rgb[i] + rgb[i + 1] + rgb[i + 2] < 90) continue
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
  const rows = Math.ceil((reached.at(-1) - front) / ROW), sums = new Float32Array(rows * (columns + 1)), lights = new Float32Array(rows * (columns + 1)), { size, rgb } = photo
  const [kr, kg, kb] = grey.map(value => 1 / value), sx = along[0] * STEP * metre * scale, sy = along[1] * STEP * metre * scale, below = size * 3
  for (let j = 0; j < rows; j++) {
    const [x, y] = place(from, front + .8 + j * ROW)
    let px = (x + x0) * scale - .5, py = (y + y0) * scale - .5, sum = 0, all = 0
    for (let i = 0, to = j * (columns + 1) + 1; i < columns; i++, to++, px += sx, py += sy) {
      const cx = Math.max(0, Math.min(size - 2, Math.floor(px))), cy = Math.max(0, Math.min(size - 2, Math.floor(py))), fx = Math.max(0, Math.min(1, px - cx)), fy = Math.max(0, Math.min(1, py - cy)), at = (cy * size + cx) * 3
      const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy
      const red = (rgb[at] * a + rgb[at + 3] * b + rgb[at + below] * c + rgb[at + below + 3] * d) * kr, green = (rgb[at + 1] * a + rgb[at + 4] * b + rgb[at + below + 1] * c + rgb[at + below + 4] * d) * kg, blue = (rgb[at + 2] * a + rgb[at + 5] * b + rgb[at + below + 2] * c + rgb[at + below + 5] * d) * kb
      const light = (red + green + blue) / 3
      sums[to] = sum += .4 * Math.min(1.5, light) - 2.5 * Math.min(.5, (Math.max(red, green, blue) - Math.min(red, green, blue)) / (light + .05))
      lights[to] = all += light
    }
  }
  const mean = (list, j, a, b) => (list[j * (columns + 1) + b] - list[j * (columns + 1) + a]) / (b - a), found = []
  for (let u = west - REACH; u <= east + REACH; u += STEP) for (const wide of [ONE_CAR, TWO_CARS]) {
    const middle = Math.round((u - from) / STEP), half = Math.round((wide / 2 - .3) / STEP), edge = Math.round((wide / 2 + .4) / STEP), side = Math.round(1.3 / STEP), end = Math.min(street[middle], reached[reached.length >> 1] + 4) - .6, values = [], bright = []
    for (let j = 0; front + .8 + j * ROW < end && j < rows; j++) {
      const inside = mean(sums, j, middle - half, middle + half + 1), left = inside - mean(sums, j, middle - edge - side, middle - edge), right = inside - mean(sums, j, middle + edge, middle + edge + side)
      values.push(Math.max(-.4, Math.min(.5, Math.min(left, right) * .6 + (left + right) * .2)))
      const here = mean(lights, j, middle - half, middle + half + 1), around = (mean(lights, j, middle - edge - side, middle - edge) + mean(lights, j, middle + edge, middle + edge + side)) / 2
      // Where the lawn beside it is dark as well, a shadow lies over both, and nobody can tell concrete from asphalt.
      if (here > DARK || around > DARK_LAWN) bright.push(here)
    }
    if (values.length < 4) continue
    const some = values.sort((a, b) => a - b).slice(Math.floor(values.length / 5)), past = Math.max(0, west - u, u - east)
    // What lies far beside the house is more likely the neighbour's.
    found.push({ u, wide, past, end, score: some.reduce((sum, value) => sum + value, 0) / some.length - Math.max(0, past - 3) * .02 - (wide === TWO_CARS ? .03 : 0), light: bright.length > 2 ? bright.sort((a, b) => a - b)[bright.length >> 1] : undefined })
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
  const rooms = [roomBeside(-1), roomBeside(1)], best = []
  for (const one of found) if (best.length < 3 && best.every(({ u }) => Math.abs(u - one.u) > 3.5)) best.push(one)
  return best.map((one, i) => ({ ...one, edge: edgeOf(one), long: one.end - front, room: rooms[one.u < west ? 0 : 1], rooms, next: Math.max(0, best[i + 1]?.score ?? 0), beside: one.u < west - .5 || one.u > east + .5, front: { along, out, wall }, point: place(one.u, front), foot: place(one.u, one.end), home }))
}

/** How pale paving has to be for concrete, against the streets. Those are concrete themselves in some towns, so sidewalks tell it better. */
function concreteFrom({ size, rgb }, grey, walks, { x0, y0, scale }) {
  const lights = []
  for (const walk of walks) for (const [x, y] of walk) {
    const px = Math.floor((x + x0) * scale), py = Math.floor((y + y0) * scale), i = (py * size + px) * 3, light = px >= 0 && py >= 0 && px < size && py < size ? (rgb[i] / grey[0] + rgb[i + 1] / grey[1] + rgb[i + 2] / grey[2]) / 3 : 0
    if (light > DARK) lights.push(light)
  }
  return lights.length < 60 ? PALE : Math.max(.84, Math.min(PALE, lights.sort((a, b) => a - b)[lights.length >> 1] * .85))
}

/** What most of the eight nearest drives are, concrete or not, or nothing where fewer than four are near. list: [{ point, pale }]. */
export function mostly(list, [x, y], reach) {
  const near = list.map(({ point, pale }) => ({ pale, far: Math.hypot(point[0] - x, point[1] - y) })).filter(({ far }) => far < reach).sort((a, b) => a.far - b.far).slice(0, 8)
  return near.length < 4 ? undefined : near.filter(({ pale }) => pale).length * 2 >= near.length
}

/** Beside the house there has to be room for a car, and before it the stripe has to be more than a walk. */
const isDrive = ({ score, past, room, edge, long, wide }) => score >= SURE && (past > .5 ? room >= ROOM && (edge > .01 || score > .2 || long > DEEP || wide === TWO_CARS && room > 3.5)
  : long >= SHORT && (edge >= FULL && score + edge / 2 >= SURE_IN_FRONT || long >= DEEP && score >= LIKELY && edge > .02))

/**
 * photo: { size, rgb } of the whole tile. homes: { id, ring } in pixels of a map whose corner lies at x0, y0 of the tile, which is `side` such pixels wide.
 * walks: the sidewalks there, lists of points: they are concrete, and show how pale it is in this photograph.
 * Returns a Map from id to { point, width, beside, pale, sure, front }, for the homes whose drive one clearly sees, and { none: true } for those without one where there is no room for it, or where one would see it.
 */
export function drivesInWinter(photo, homes, { roads, width, height, metre, x0 = 0, y0 = 0, side, walks = [] }) {
  const roofs = fillShapes(homes.map(({ ring }) => ring), width, height), map = { roads, roofs, width, height, metre, x0, y0, scale: photo.size / side }, grey = greyOf(photo, map), drives = new Map(), claims = [], cramped = []
  if (!grey) return drives
  for (const home of homes) {
    const turn = turnOf(home.ring), sides = [0, 1, 2, 3].map(k => stripes(photo, grey, home, [Math.cos(turn + k * Math.PI / 2), Math.sin(turn + k * Math.PI / 2)], map)).filter(list => list?.length)
    // The best of each side, and what comes next anywhere on that side.
    for (const list of sides) for (const one of list) if (isDrive(one) && (one !== list[0] || one.score >= one.next * AHEAD)) claims.push({ ...one, rank: one.score - one.past * .03 - (one === list[0] ? 0 : .1) })
    if (sides.length && (sides.every(([{ rooms }]) => Math.max(...rooms) < ROOM) || sides.some(([{ long }]) => long < NEAR))) cramped.push(home.id)
  }
  claims.sort((a, b) => b.rank - a.rank)
  const taken = [], from = concreteFrom(photo, grey, walks, map)
  for (const { home, foot, point, wide, beside, light, front, score } of claims) {
    if (drives.has(home.id) || taken.some(([x, y]) => Math.hypot(x - foot[0], y - foot[1]) < 3.5 * metre)) continue
    taken.push(foot)
    drives.set(home.id, { point, width: wide === TWO_CARS ? 5.4 : 3, beside, pale: light && light > from, sure: true, score, front })
  }
  // In the shade, drives are what most of their neighbours are.
  const clear = [...drives.values()].filter(({ pale }) => pale !== undefined)
  for (const drive of drives.values()) if (drive.pale === undefined) drive.pale = mostly(clear, drive.point, 200 * metre) ?? true
  for (const id of cramped) if (!drives.has(id)) drives.set(id, { none: true })
  return drives
}
