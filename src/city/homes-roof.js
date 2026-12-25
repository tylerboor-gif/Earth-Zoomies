import { COLONIAL, CRAFTSMAN, EUROPEAN, MODERN, RANCH, SPANISH } from './homes-style.js'

// The parts that give a home its body: boards and gutters along the edge of the roof, ridge caps,
// dormers, chimneys, pipes, porches and steeples. A few triangles each, and none that nobody can see.
const PLAIN = 0, WINDOWS = 0, BLANK = 3
export const PAINTED = 5, BRICKS = 6, STONES = 7
const GUTTER = .11
const CHIMNEY = [122, 78, 66], CONCRETE = [158, 154, 146]

const between = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)
const offset = ([x, y, z], [dx, dy], far, up = 0) => [x + dx * far, y + dy * far, z + up]

function inRing(ring, x, y) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
  }
  return inside
}

/** A flat piece with one colour and one normal, with its two coordinates in metres. */
function panel(mesh, points, normal, colour, flag, kind = PLAIN) {
  const start = mesh.count
  const wide = Math.hypot(...points[1].map((value, i) => value - points[0][i])), tall = Math.hypot(...points.at(-1).map((value, i) => value - points[0][i]))
  points.forEach((p, i) => mesh.vertex(p, i === 1 || i === 2 ? wide : 0, i > 1 ? tall : 0, wide, tall, colour, normal, kind, flag))
  for (let i = 2; i < points.length; i++) mesh.indices.push(start, start + i - 1, start + i)
}

/** The four sides of an upright post, and a lid only where one can be seen. */
function post(mesh, [x, y], along, across, [dx, dy], low, high, colour, flag, { lid = false, taper = 1 } = {}) {
  const at = (i, j, z, s) => [x + dx * along * i * s - dy * across * j * s, y + dy * along * i * s + dx * across * j * s, z]
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  corners.forEach(([i, j], k) => {
    const [i1, j1] = corners[(k + 1) % 4], out = [(i + i1) / 2, (j + j1) / 2]
    panel(mesh, [at(i, j, low, 1), at(i1, j1, low, 1), at(i1, j1, high, taper), at(i, j, high, taper)],
      [dx * out[0] - dy * out[1], dy * out[0] + dx * out[1], 0], colour, flag)
  })
  if (lid) panel(mesh, corners.map(([i, j]) => at(i, j, high, taper)), [0, 0, 1], colour, PAINTED)
}

/** The edges of a roof, from its planes alone: which are eaves, which run up a gable, and which are ridges and hips. */
export function roofEdges(planes, ring) {
  const edges = new Map()
  const name = p => p.map(value => Math.round(value * 50)).join('/')
  for (const plane of planes) {
    const middle = [0, 1].map(i => plane.reduce((sum, p) => sum + p[i], 0) / plane.length)
    plane.forEach((a, i) => {
      const b = plane[(i + 1) % plane.length]
      const wide = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (wide < .3) return
      const key = [name(a), name(b)].sort().join(' ')
      if (edges.has(key)) {
        edges.get(key).planes.push(plane)
        return
      }
      let out = [(b[1] - a[1]) / wide, (a[0] - b[0]) / wide]
      if ((a[0] - middle[0]) * out[0] + (a[1] - middle[1]) * out[1] < 0) out = out.map(value => -value)
      edges.set(key, { a, b, out, wide, planes: [plane] })
    })
  }
  const result = { eaves: [], rakes: [], ridges: [] }
  for (const edge of edges.values()) {
    if (edge.planes.length > 1) {
      result.ridges.push(edge)
      continue
    }
    // Where a wing runs into the house its edge is out of sight. Keep the longest part that is not.
    const steps = Math.max(4, Math.min(24, Math.round(edge.wide / .6)))
    let from = 0, best = [0, 0]
    for (let i = 0; i <= steps; i++) {
      const [x, y] = offset(between(edge.a, edge.b, (i + .5) / steps), edge.out, .03)
      if (i < steps && !inRing(ring, x, y)) continue
      if (i - from > best[1] - best[0]) best = [from, i]
      from = i + 1
    }
    if ((best[1] - best[0]) * edge.wide / steps < .5) continue
    const a = between(edge.a, edge.b, best[0] / steps), b = between(edge.a, edge.b, best[1] / steps)
    result[Math.abs(a[2] - b[2]) < .02 ? 'eaves' : 'rakes'].push({ ...edge, a, b, wide: Math.hypot(b[0] - a[0], b[1] - a[1]) })
  }
  return result
}

function normalOf([a, b, c]) {
  const u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i])
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const length = Math.hypot(...n) || 1
  return n.map(value => value / length * (n[2] < 0 ? -1 : 1))
}

/** Does any slope pass over this spot? */
export function roofOver(planes, [x, y, z]) {
  return planes.some(plane => {
    if (!inRing(plane, x, y)) return false
    const n = normalOf(plane), [a] = plane
    return a[2] - (n[0] * (x - a[0]) + n[1] * (y - a[1])) / Math.max(.05, n[2]) > z
  })
}

/** Boards, gutters and caps for a pitched roof whose planes already stand at their height. */
export function edgeRoof(mesh, planes, ring, { kind, roofKind, colour, trim, eave, ground }) {
  const { eaves, rakes, ridges } = roofEdges(planes, ring)
  const { small: fine } = mesh
  const deep = kind === 'shed' ? .11 : kind === 'barn' ? .16 : .19
  const guttered = kind === 'house' || kind === 'rowhouse' || kind === 'church'
  for (const { a, b, out, wide } of eaves) {
    const n = [...out, 0], down = (p, far, by) => offset(p, out, far, -by)
    panel(mesh, [down(a, 0, deep), down(b, 0, deep), b, a], n, trim, PAINTED)
    if (!guttered || wide < 1.5) continue
    // Open on top, so from above it is a dark line along the edge.
    panel(fine, [down(a, 0, .155), down(b, 0, .155), down(b, GUTTER, .02), down(a, GUTTER, .02)], [out[0] * .85, out[1] * .85, -.52], trim, PAINTED)
    panel(fine, [down(a, .0, .05), down(b, .0, .05), down(b, GUTTER, .04), down(a, GUTTER, .04)], [0, 0, 1], [64, 62, 58], PAINTED)
    if (kind !== 'house' || wide < 6 || eave < .1) continue
    // One pipe takes the water down the wall, near the corner.
    const at = offset(between(a, b, 1 - (eave + .22) / wide), out, .05 - eave)
    const way = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide]
    if (inRing(ring, ...offset(at, out, -.2)) && !inRing(ring, ...offset(at, out, .1))) {
      const left = offset(at, way, -.04), right = offset(at, way, .04), low = ground(at[0], at[1]) + .1, high = a[2] - .05
      const nose = offset(at, out, .07)
      const upright = (p, q, side) => panel(fine, [[p[0], p[1], low], [q[0], q[1], low], [q[0], q[1], high], [p[0], p[1], high]], [out[0] * .8 + way[0] * side * .6, out[1] * .8 + way[1] * side * .6, 0], trim, PAINTED)
      upright(left, nose, -1)
      upright(nose, right, 1)
    }
  }
  for (const { a, b, out } of rakes) {
    panel(mesh, [offset(a, out, .015, -deep - .02), offset(b, out, .015, -deep - .02), offset(b, out, .015, .02), offset(a, out, .015, .02)], [...out, 0], trim, PAINTED)
  }
  if (![20, 21].includes(roofKind)) return
  const wide = roofKind === 21 ? .12 : .15, high = roofKind === 21 ? .07 : .022
  const cap = colour.map(value => value * .93)
  for (const { a, b, planes: sides } of ridges) {
    if (sides.length !== 2) continue
    const run = b.map((value, i) => value - a[i]), length = Math.hypot(...run)
    for (const plane of sides) {
      const n = normalOf(plane), middle = plane.reduce((sum, p) => sum.map((value, i) => value + p[i] / plane.length), [0, 0, 0])
      // Square to the ridge, down over this side.
      let way = [run[1] * n[2] - run[2] * n[1], run[2] * n[0] - run[0] * n[2], run[0] * n[1] - run[1] * n[0]].map(value => value / length)
      if (way.reduce((sum, value, i) => sum + value * (middle[i] - a[i]), 0) < 0) way = way.map(value => -value)
      const over = (p, far, up) => p.map((value, i) => value + way[i] * far + (i === 2 ? up : 0))
      fine.polygon([over(a, wide, .008), over(b, wide, .008), over(b, 0, high), over(a, 0, high)], cap, roofKind, { up: true,
        // The caps lie across the ridge, one over the next.
        coordinates: [[0, 0], [0, length], [wide, length], [wide, 0]] })
    }
  }
}

/** The slope of the roof that looks most the way asked for. */
function slopeTowards(planes, way) {
  let best, most = .55
  for (const plane of planes) {
    if (plane.length !== 4) continue
    const n = normalOf(plane), flat = Math.hypot(n[0], n[1])
    if (flat < .1) continue
    const score = (n[0] * way[0] + n[1] * way[1]) / flat + Math.hypot(plane[1][0] - plane[0][0], plane[1][1] - plane[0][1]) * .002
    if (score > most) {
      most = score
      // Low edge first, whichever way round the plane was written.
      const level = [[0, 1, 2, 3], [2, 3, 0, 1], [1, 2, 3, 0], [3, 0, 1, 2]].filter(([i, j]) => Math.abs(plane[i][2] - plane[j][2]) < .02).sort((s, t) => plane[s[0]][2] - plane[t[0]][2])[0]
      if (!level) continue
      const [a, b, c, d] = level.map(i => plane[i])
      best = { a, b, c, d, n, out: [n[0] / flat, n[1] / flat], fall: flat / n[2] }
    }
  }
  return best
}

/** Small gabled windows in the slope that faces the street. */
export function addDormers(mesh, planes, towards, { count, wall, colour, roofKind, roofColour, bits }) {
  const slope = slopeTowards(planes, towards)
  if (!slope) return 0
  const { a, b, c, d, out, fall } = slope
  const rise = d[2] - a[2], face = 1.28, half = .74, peak = .52
  if (rise < face + peak + .5 || fall < .42) return 0
  const start = .30, wide = Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - d[0], c[1] - d[1]) + 1.6)
  const fits = Math.min(count, Math.floor(wide / 2.7))
  const way = [(b[0] - a[0]), (b[1] - a[1])].map(value => value / Math.hypot(b[0] - a[0], b[1] - a[1]))
  for (let i = 0; i < fits; i++) {
    const t = (i + 1) / (fits + 1)
    const foot = between(between(a, b, t), between(d, c, t), start)
    if (foot[2] + face + peak > d[2] - .1) return i
    const [left, right] = [-half, half].map(by => offset(foot, way, by))
    const up = (p, z) => [p[0], p[1], p[2] + z]
    mesh.wall(left, right, foot[2] - .05, foot[2] + face, foot[2] - .92, 2.22, out, colour, wall, WINDOWS + bits)
    const top = up(foot, face + peak)
    panel(mesh, [up(left, face), up(right, face), top], [...out, 0], colour, BLANK + bits, 15)
    // Its roof runs back until the big roof swallows it.
    const back = (p, z) => offset(p, out, -z / fall, z)
    for (const [side, by] of [[left, -1], [right, 1]]) {
      const low = up(offset(offset(side, way, by * .16), out, .16), face - .11), high = up(offset(foot, out, .16), face + peak)
      const lowBack = back(offset(side, way, by * .16), face - .11)
      mesh.polygon([low, high, back(foot, face + peak), lowBack], roofColour, roofKind, { up: true })
      panel(mesh, [side, up(side, face), back(side, face)], [way[0] * by, way[1] * by, 0], colour, BLANK + bits, 15)
    }
  }
  return fits
}

/** A chimney against a gable end where the style has one, or else through the roof by the ridge. */
export function addChimney(mesh, { planes, gables, ring, centre, angle, seed, era, eave, rise, floor, ground, front, brick }) {
  const colour = brick ?? CHIMNEY, stones = era === CRAFTSMAN && seed * 47 % 1 < .5
  const flag = stones ? STONES : BRICKS, paint = stones ? [146, 138, 124] : colour
  let spot, dir = [Math.cos(angle), Math.sin(angle)], half = [.46, .36], low = eave
  const top = eave + rise + .75
  if ([COLONIAL, CRAFTSMAN, RANCH].includes(era) && seed * 149 % 1 < .6) {
    for (const [a, b, peak] of gables) {
      const wide = Math.hypot(b[0] - a[0], b[1] - a[1])
      let out = [(b[1] - a[1]) / wide, (a[0] - b[0]) / wide]
      if (inRing(ring, ...offset(peak, out, .4))) out = out.map(value => -value)
      if (inRing(ring, ...offset(peak, out, .4)) || !inRing(ring, ...offset(peak, out, -.4)) || out[0] * front[0] + out[1] * front[1] > .4 || peak[2] < rise * .8) continue
      spot = offset(peak, out, .30)
      dir = [-out[1], out[0]]
      half = [.80, .34]
      low = ground(spot[0], spot[1]) - .4
      break
    }
  }
  if (!spot) {
    const by = (seed - .5) * 5
    spot = [centre[0] + dir[0] * by, centre[1] + dir[1] * by]
    if (!inRing(ring, ...spot)) return
  } else {
    // A broad hearth below narrows to the stack.
    const shoulder = Math.min(eave - .3, floor + 2.7)
    post(mesh, spot, half[0], half[1], dir, low, shoulder, paint, flag, { lid: true })
    low = shoulder
    half = [.46, .30]
  }
  post(mesh, spot, half[0], half[1], dir, low, top, paint, flag)
  post(mesh.small, spot, half[0] + .07, half[1] + .07, dir, top - .09, top, CONCRETE, PAINTED, { lid: true })
  post(mesh.small, spot, .13, .13, dir, top, top + .24, [150, 92, 70], PAINTED)
}

/** A plumbing vent, on the slope away from the street. */
export function addPipes(mesh, planes, front, seed) {
  const slope = slopeTowards(planes, front.map(value => -value))
  if (!slope) return
  const { a, b, c, d } = slope
  const t = .24 + seed * .5
  const p = between(between(a, b, t), between(d, c, t), .62)
  post(mesh.small, p, .045, .045, [1, 0], p[2] - .1, p[2] + .34, [196, 194, 188], PAINTED)
}

/** The roof, posts and beams in front of the door. Its floor and steps are there already. */
export function addPorch(mesh, { middle, n, dir, half, out, floor, era, seed, trim, roofColour, roofKind, wall, colour, brick, bits }) {
  const { small: fine } = mesh
  const corner = (i, j, z) => [middle[0] + dir[0] * half * i + n[0] * j, middle[1] + dir[1] * half * i + n[1] * j, z]
  const deep = out * 2, stand = deep - .18
  const beam = 2.36
  const posts = half < 2 ? [-1, 1] : era === CRAFTSMAN ? [-1, .4, 1] : [-1, -.34, .34, 1]
  const at = i => corner(i * (half - .16) / half, stand, 0)
  if (era === MODERN) {
    // A thin flat canopy on slender steel.
    for (const i of [-1, 1]) post(fine, at(i), .045, .045, dir, floor - .05, floor + 2.5, trim, PAINTED)
    const spot = [middle[0] + n[0] * (out + .1), middle[1] + n[1] * (out + .1)]
    post(mesh, spot, half + .2, out + .1, dir, floor + 2.5, floor + 2.72, trim, PAINTED, { lid: true })
    panel(fine, [corner(-1, 0, floor + 2.5), corner(1, 0, floor + 2.5), corner(1, deep, floor + 2.5), corner(-1, deep, floor + 2.5)], [0, 0, -1], [168, 128, 88], PAINTED)
    return
  }
  for (const i of posts) {
    if (era === CRAFTSMAN) {
      post(fine, at(i), .23, .23, dir, floor - .05, floor + .92, brick ?? [142, 134, 120], brick ? BRICKS : STONES)
      post(fine, at(i), .27, .27, dir, floor + .92, floor + .98, CONCRETE, PAINTED, { lid: true })
      post(fine, at(i), .17, .17, dir, floor + .98, floor + beam, trim, PAINTED, { taper: .68 })
    } else if (era === COLONIAL) {
      post(fine, at(i), .15, .15, dir, floor - .02, floor + .10, trim, PAINTED, { lid: true })
      post(fine, at(i), .115, .115, dir, floor + .1, floor + beam - .08, trim, PAINTED, { taper: .86 })
      post(fine, at(i), .15, .15, dir, floor + beam - .08, floor + beam, trim, PAINTED)
    } else if (era === SPANISH) post(fine, at(i), .19, .19, dir, floor - .02, floor + beam, colour, PAINTED)
    else post(fine, at(i), era === EUROPEAN ? .07 : .055, era === EUROPEAN ? .07 : .055, dir, floor - .02, floor + beam, trim, PAINTED)
  }
  // Beams along the front and back to the wall.
  const high = floor + 2.62
  const strip = (p, q, normal) => panel(fine, [[p[0], p[1], floor + beam], [q[0], q[1], floor + beam], [q[0], q[1], high], [p[0], p[1], high]], [...normal, 0], trim, PAINTED)
  strip(corner(-1, deep - .04, 0), corner(1, deep - .04, 0), n)
  for (const i of [-1, 1]) strip(corner(i, 0, 0), corner(i, deep - .04, 0), dir.map(value => value * i))
  const over = 1 + .28 / half, edge = deep + .28
  if (era === COLONIAL && half < 2.7 || era === CRAFTSMAN && seed * 89 % 1 < .5) {
    // A little gable that looks at the street.
    const peak = high + (half + .28) * (era === COLONIAL ? .52 : .40), low = high - .10
    for (const i of [-1, 1]) {
      mesh.polygon([corner(over * i, 0, low), corner(over * i, edge, low), corner(0, edge, peak), corner(0, 0, peak)], roofColour, roofKind, { up: true })
      panel(fine, [corner(over * i, edge + .01, low - .15), corner(0, edge + .01, peak - .15), corner(0, edge + .01, peak + .02), corner(over * i, edge + .01, low + .02)], [...n, 0], trim, PAINTED)
      panel(fine, [corner(over * i, 0, low - .12), corner(over * i, edge, low - .12), corner(over * i, edge, low), corner(over * i, 0, low)], [dir[0] * i, dir[1] * i, 0], trim, PAINTED)
    }
    panel(mesh, [corner(-1, deep - .04, high), corner(1, deep - .04, high), corner(0, deep - .04, peak - .08)], [...n, 0], era === COLONIAL ? trim : colour, BLANK + bits, 15)
    return
  }
  const back = Math.min(.62, edge * .30)
  const points = [corner(-over, 0, high + back), corner(over, 0, high + back), corner(over, edge, high - .02), corner(-over, edge, high - .02)]
  mesh.polygon(points, roofColour, roofKind, { up: true })
  panel(fine, [offset(points[3], n, 0, -.16), offset(points[2], n, 0, -.16), points[2], points[3]], [...n, 0], trim, PAINTED)
  for (const [i, p, q] of [[-1, points[0], points[3]], [1, points[1], points[2]]]) {
    panel(fine, [offset(p, n, 0, -.16), offset(q, n, 0, -.16), q, p], [dir[0] * i, dir[1] * i, 0], trim, PAINTED)
  }
}

/** The white tower and spire of an American church, over the gable that has the door. */
export function addSteeple(mesh, { gables, ring, front, eave, rise, floor, colour, roofColour, seed }) {
  let best, most = -Infinity
  for (const [a, b, peak] of gables) {
    if (peak[2] < rise * .9) continue
    const wide = Math.hypot(b[0] - a[0], b[1] - a[1])
    let out = [(b[1] - a[1]) / wide, (a[0] - b[0]) / wide]
    if (inRing(ring, ...offset(peak, out, .4))) out = out.map(value => -value)
    const score = out[0] * front[0] + out[1] * front[1]
    if (score > most) {
      most = score
      best = { out, peak }
    }
  }
  if (!best) return
  const { out, peak } = best, half = 1.25 + seed * .5
  const spot = offset(peak, out, -half - .5), dir = [-out[1], out[0]], top = eave + rise + 2.6 + seed * 1.4
  if (!inRing(ring, spot[0], spot[1])) return
  post(mesh, spot, half, half, dir, floor + 2, top, colour, PAINTED)
  post(mesh, spot, half + .16, half + .16, dir, top, top + .22, colour, PAINTED, { lid: true })
  post(mesh, spot, half * .66, half * .66, dir, top + .22, top + 1.9, colour, PAINTED)
  // Louvres round the bell.
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const way = [dir[0] * x + out[0] * y, dir[1] * x + out[1] * y], side = [-way[1], way[0]], at = offset(spot, way, half * .66 + .015)
    const point = (i, z) => [at[0] + side[0] * i * half * .38, at[1] + side[1] * i * half * .38, z]
    panel(mesh, [point(-1, top + .5), point(1, top + .5), point(1, top + 1.6), point(-1, top + 1.6)], [...way, 0], [74, 74, 72], PAINTED)
  }
  const tip = [spot[0], spot[1], top + 1.9 + half * 3.6]
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const way = [dir[0] * x + out[0] * y, dir[1] * x + out[1] * y], side = [-way[1], way[0]], at = offset(spot, way, half * .80)
    const point = i => [at[0] + side[0] * i * half * .80, at[1] + side[1] * i * half * .80, top + 1.9]
    mesh.polygon([point(-1), point(1), tip], roofColour, 20, { up: true })
  }
}
