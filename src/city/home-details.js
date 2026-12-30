import { COLONIAL, CRAFTSMAN, MODERN, RANCH, SPLIT } from './homes-style.js'

// What gives a plain house its age and use: vents and skylights in the roof, a bed of bark along the walls,
// the meter and the lamps on them. All of it is small, so it goes into mesh.small and is drawn from nearby only.
const PLAIN = 0, PAINTED = 5
/** Bark mulch, for fitting() in homes-shaders.js. */
export const MULCH = 8
const DARK = [58, 57, 55], LEAD = [128, 130, 131], METER = [150, 152, 150], GLASS = 24
const BARK = [[92, 66, 48], [78, 60, 48], [104, 72, 54]]
// Beds: how far they reach from the wall, how high they lie, and how long a piece may be on sloping ground.
const DEEP = 1.35, LIFT = .06, PIECE = 2.6

const roll = (seed, by) => seed * by % 1
const between = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)
const length = v => Math.hypot(...v)

/** Slopes with four corners, largest first: where they lie, and which way is up along them. */
function slopes(planes) {
  return planes.filter(plane => plane.length >= 3).map(plane => {
    const [a, b, c] = plane, u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i])
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const area = length(n) / 2
    n = n.map(value => value / (area * 2 || 1) * (n[2] < 0 ? -1 : 1))
    const flat = Math.hypot(n[0], n[1])
    // Along the eave, and up the slope.
    return { plane, n, area, flat, along: [-n[1] / flat, n[0] / flat, 0], up: [-n[0] * n[2] / flat, -n[1] * n[2] / flat, flat] }
  }).filter(({ flat, area }) => flat > .12 && area > 8).sort((a, b) => b.area - a.area)
}

function insidePlane(plane, [x, y]) {
  let inside = false
  for (let i = 0, j = plane.length - 1; i < plane.length; j = i++) {
    const [ax, ay] = plane[i], [bx, by] = plane[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
  }
  return inside
}

/** A low box that lies on a slope: half sizes along the eave and up the slope, and its height off the roof. */
function onSlope(mesh, { n, along, up }, spot, half, rise, colour, lid = colour, kind = PLAIN) {
  const at = (i, j, k) => spot.map((value, axis) => value + along[axis] * half[0] * i + up[axis] * half[1] * j + n[axis] * k)
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  const quad = (points, normal, paint, sort, flag) => {
    const start = mesh.count
    points.forEach((p, i) => mesh.vertex(p, i === 1 || i === 2 ? half[0] * 2 : 0, i > 1 ? half[1] * 2 : 0, half[0] * 2, half[1] * 2, paint, normal, sort, flag))
    mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  corners.forEach(([i, j], k) => {
    const [p, q] = corners[(k + 1) % 4], out = [(i + p) / 2, (j + q) / 2]
    quad([at(i, j, -.03), at(p, q, -.03), at(p, q, rise), at(i, j, rise)], along.map((value, axis) => value * out[0] + up[axis] * out[1]), colour, PLAIN, PAINTED)
  })
  quad(corners.map(([i, j]) => at(i, j, rise)), n, lid, kind, kind === PLAIN ? PAINTED : 16)
}

/** Box vents near the ridge, a vent along it, a boot around each pipe, and here and there a skylight. */
export function addRoofDetails(mesh, planes, front, { seed, era, over }) {
  const found = slopes(planes)
  if (!found.length) return
  const small = mesh.small
  // Vents go where the street does not see them, if there is such a slope.
  const away = found.filter(({ n }) => n[0] * front[0] + n[1] * front[1] < .1 * Math.hypot(n[0], n[1])).slice(0, 2)
  const place = (slope, t, high) => {
    const heights = slope.plane.map(p => p[2]), low = Math.min(...heights), top = Math.max(...heights), z = low + (top - low) * high
    // Where the slope is as high as this, from end to end.
    const cuts = []
    slope.plane.forEach((a, i) => {
      const b = slope.plane[(i + 1) % slope.plane.length]
      if ((a[2] > z) !== (b[2] > z)) cuts.push(between(a, b, (z - a[2]) / (b[2] - a[2])))
    })
    if (cuts.length < 2 || length(cuts[0].map((value, i) => value - cuts[1][i])) < 2) return undefined
    const spot = between(cuts[0], cuts[1], t)
    // Another roof may run over it.
    return insidePlane(slope.plane, spot) && !over([spot[0], spot[1], spot[2] + .12]) ? spot : undefined
  }
  const put = (slope, t, high, ...rest) => {
    const spot = slope && place(slope, t, high)
    if (spot) onSlope(small, slope, spot, ...rest)
  }
  const main = away[0] ?? found[0], vented = roll(seed, 317.3)
  if (vented < .55) for (let i = 0; i < 2 + Math.round(roll(seed, 53.1)); i++) put(main, .24 + i * .24, .80, [.20, .20], .13, DARK)
  for (let i = 0; i < 2; i++) {
    const t = .18 + roll(seed, 71.7 + i * 33) * .6, high = .35 + roll(seed, 19.3 + i * 51) * .3
    put(main, t, high, [.13, .16], .015, LEAD)
    put(main, t, high, [.04, .04], .34, [196, 194, 188])
  }
  if (era !== RANCH && roll(seed, 211.9) < (era === MODERN ? .5 : .2)) for (let i = 0; i < 2; i++) {
    put(main, .34 + i * .3, .55, [.36, .58], .10, DARK, [92, 104, 112], GLASS)
  }
}

/** A strip of bark along a wall, with a trimmed edge, that follows the ground. from and to lie on the wall. */
export function addBed(mesh, from, to, normal, seed, groundAt) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1])
  if (long < 1.6 || roll(seed, 47.3) > .86) return
  const { small } = mesh, colour = BARK[Math.floor(roll(seed, 97.1) * BARK.length)], pieces = Math.ceil((long - .3) / PIECE)
  const at = (t, out) => {
    const x = from[0] + (to[0] - from[0]) * t + normal[0] * out, y = from[1] + (to[1] - from[1]) * t + normal[1] * out
    return [x, y, groundAt(x, y) + LIFT * (out > .5 ? .35 : 1)]
  }
  // The edge swings a little, as a spade cuts it.
  const reach = t => DEEP * (.9 + .16 * Math.sin(t * long * .9 + seed * 40)) * Math.min(1, .55 + Math.min(t, 1 - t) * long * .5)
  const start = .15 / long, stop = 1 - start
  for (let i = 0; i < pieces; i++) {
    const t0 = start + (stop - start) * i / pieces, t1 = start + (stop - start) * (i + 1) / pieces
    const points = [at(t0, 0), at(t1, 0), at(t1, reach(t1)), at(t0, reach(t0))], first = small.count
    points.forEach((p, k) => small.vertex(p, (k === 1 || k === 2 ? t1 : t0) * long, k > 1 ? reach(k === 2 ? t1 : t0) : 0, long, DEEP, colour, [0, 0, 1], PLAIN, MULCH))
    small.indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
}

/** A box on a wall. at: metres along the wall. */
function onWall(mesh, spot, normal, z, half, deep, colour) {
  const dir = [-normal[1], normal[0]]
  mesh.box([spot[0] + normal[0] * deep / 2, spot[1] + normal[1] * deep / 2], half[0], deep / 2, dir, z - half[1], z + half[1], colour, PLAIN)
}

/** The electricity meter with its pipe, on a wall beside or behind the house. */
export function addMeter(mesh, spot, normal, floor, eave) {
  onWall(mesh.small, spot, normal, floor + 1.55, [.15, .24], .14, METER)
  onWall(mesh.small, spot, normal, (floor + 1.8 + eave - .15) / 2, [.025, Math.max(.1, (eave - .15 - floor - 1.8) / 2)], .06, METER)
}

/** A lantern on the wall, on each side of a wide door. */
export function addLamp(mesh, spot, normal, floor, era) {
  const dark = era === COLONIAL || era === CRAFTSMAN || era === MODERN || era === SPLIT ? [34, 33, 32] : [120, 100, 62], z = floor + 1.88
  onWall(mesh.small, spot, normal, z, [.055, .10], .035, dark)
  onWall(mesh.small, [spot[0] + normal[0] * .05, spot[1] + normal[1] * .05], normal, z - .02, [.075, .11], .15, [238, 226, 196])
  onWall(mesh.small, [spot[0] + normal[0] * .03, spot[1] + normal[1] * .03], normal, z + .12, [.10, .025], .20, dark)
}

/** How many windows the shader puts into a stretch of wall this wide, see house() in homes-shaders.js. */
const ROOMS = [2.9, 3.5, 2.5, 3.2, 3.3, 3.9, 2.9, 2.9]
const BRITISH = 6

/**
 * Which stretch of a front gets a bay window, and how it is built. stretch: { from, to } in metres along the wall.
 * taken: the same for the porch, which must stay clear of it. Nothing where the style or the space has none.
 */
export function bayFor(stretch, taken, { era, seed, storeys, kind }) {
  const share = { [RANCH]: .34, [COLONIAL]: .34, [SPLIT]: .38, [CRAFTSMAN]: .30, [BRITISH]: .72 }[era]
  if (!share || roll(seed, 557.3) > share) return undefined
  const long = stretch.to - stretch.from, slots = Math.max(1, Math.floor(long / ROOMS[era] + .3)), slot = long / slots
  if (slot < 2.1) return undefined
  const pick = Math.floor(roll(seed, 223.7) * slots), middle = stretch.from + (pick + .5) * slot
  // Beside a porch it is narrower, down to the width of the window it stands before.
  const room = taken ? Math.max(taken.from - middle, middle - taken.to) - .25 : Infinity, wide = Math.min(2.8, slot - .3, room * 2)
  if (wide < 1.7) return undefined
  const canted = era === BRITISH || roll(seed, 431.1) < .55
  const levels = storeys > 1 && (era === BRITISH ? roll(seed, 613.9) < (kind === 'rowhouse' ? .55 : .7) : false) ? 2 : 1
  return { middle, wide, canted, levels, deep: era === BRITISH ? .72 : .52 }
}

/** A window that stands out from the front, with its own walls and its own little roof. spot: on the wall. */
export function addBay(mesh, spot, normal, { wide, deep, canted, levels }, { floor, foot, wallTop, storey, eave, wall, colour, trim, roofColour, roofKind, bits }) {
  const dir = [-normal[1], normal[0]], cant = canted ? Math.min(.62, wide * .28) : .001
  const at = (along, out, z) => [spot[0] + dir[0] * along + normal[0] * out, spot[1] + dir[1] * along + normal[1] * out, z]
  const plan = [[-wide / 2, -.02], [-wide / 2 + cant, deep], [wide / 2 - cant, deep], [wide / 2, -.02]]
  const high = Math.min(eave - .22, floor + storey * levels - .22)
  for (let i = 0; i < 3; i++) {
    const [p, q] = [plan[i], plan[i + 1]], long = Math.hypot(q[0] - p[0], q[1] - p[1])
    const out = [(q[1] - p[1]) / -long, (q[0] - p[0]) / long], n = [dir[0] * out[0] + normal[0] * out[1], dir[1] * out[0] + normal[1] * out[1]]
    mesh.wall(at(...p), at(...q), floor, high, floor, wallTop, n, colour, wall, bits)
    mesh.wall(at(...p), at(...q), foot, floor, floor, wallTop, n, colour, wall, 4 + (bits & 224))
    // A band under its roof.
    const a = at(p[0] * 1.02, p[1] + .03, high - .2), b = at(q[0] * 1.02, q[1] + .03, high - .2)
    const first = mesh.small.count, { small } = mesh
    for (const [x, y, z] of [a, b, [b[0], b[1], high + .02], [a[0], a[1], high + .02]]) small.vertex([x, y, z], 0, 0, long, .2, trim, [...n, 0], PLAIN, PAINTED)
    small.indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  const over = .14, rise = Math.min(.55, eave - high - .02)
  const low = plan.map(([along, out], i) => at(along + (i < 2 ? -over : over), i % 3 ? out + over : out, high)), back = [at(-wide / 2 + .2, -.02, high + rise), at(wide / 2 - .2, -.02, high + rise)]
  mesh.polygon([low[1], low[2], back[1], back[0]], roofColour, roofKind, { up: true })
  mesh.polygon([low[0], low[1], back[0]], roofColour, roofKind, { up: true })
  mesh.polygon([low[2], low[3], back[1]], roofColour, roofKind, { up: true })
}

const STONE = [[150, 143, 130], [134, 124, 112], [160, 148, 128], [118, 114, 110]]
const STONES = 7
/** Do builders dress the foot of this front in stone? */
export const dressed = (seed, era) => roll(seed, 733.1) < ({ [RANCH]: .34, [COLONIAL]: .22, [SPLIT]: .40, [CRAFTSMAN]: .55, [MODERN]: .42 }[era] ?? 0)

/** Stone along the foot of a front, a hand's breadth proud of the wall, under a sill. */
export function addStoneFoot(mesh, from, to, normal, { seed, floor, groundAt }) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]), high = floor + .50, out = .07
  if (long < .25) return
  const push = (p, z, by = out) => [p[0] + normal[0] * by, p[1] + normal[1] * by, z], colour = STONE[Math.floor(roll(seed, 379.7) * STONE.length)], first = mesh.count
  const corners = [push(from, groundAt(...from) - .4), push(to, groundAt(...to) - .4), push(to, high), push(from, high)]
  corners.forEach((p, k) => mesh.vertex(p, k === 1 || k === 2 ? long : 0, k > 1 ? high - floor + .6 : 0, long, high - floor + .6, colour, [...normal, 0], PLAIN, STONES))
  mesh.indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
  const middle = between(from, to, .5)
  mesh.small.box([middle[0] + normal[0] * .06, middle[1] + normal[1] * .06], long / 2 + .02, .07, [-normal[1], normal[0]], high - .01, high + .06, [176, 171, 160], PLAIN)
}
