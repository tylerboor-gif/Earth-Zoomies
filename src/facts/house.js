// Walls and roof of a house from the blocks that the laser scan shows, see blocks.js. The walls stand a little inside the edge of the roof,
// each up to the slope over it, and a taller part goes on above the roofs that lean against it.
import { oldPorch } from './porches.js'

const OVERHANG = .4, CLOSE = .02

export const heightOf = (planes, x, y) => {
  let low = Infinity
  for (const [a, b, c] of planes) low = Math.min(low, a * x + b * y + c)
  return low
}
const holds = ([x0, y0, x1, y1], x, y, more = 0) => x > x0 - more && x < x1 + more && y > y0 - more && y < y1 + more
const sizeOf = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0)
const sorted = values => values.sort((a, b) => a - b).filter((value, i, all) => !i || value - all[i - 1] > 1e-6)

/** A roof that ends at a taller part goes on below its eaves, up to its wall. */
function tuckedIn(parts) {
  return parts.map((part, n) => {
    const r = part.r.slice(), others = parts.filter((_, k) => k !== n)
    for (let side = 0; side < 4; side++) {
      const k = side % 2, o = 1 - k, way = side > 1 ? 1 : -1
      let covered = 0
      for (let i = 0; i < 7; i++) for (const by of [.03, OVERHANG + .1]) {
        const at = [0, 0]
        at[k] = part.r[side] + way * by
        at[o] = part.r[o] + .05 + (part.r[o + 2] - part.r[o] - .1) * i / 6
        if (others.some(({ r, planes }) => holds(r, ...at) && heightOf(planes, ...at) > heightOf(part.planes, ...at))) covered++
      }
      // A porch may be a little wider than the front of the house that it leans against.
      if (covered > 9) r[side] += way * (OVERHANG + .1)
    }
    return { ...part, r }
  })
}

/** Roofs that leave a narrow gap between them belong to one house: the lower one goes on to the other. */
function closedUp(parts) {
  const made = parts.map(part => ({ ...part, r: part.r.slice() }))
  for (const one of made) for (const two of made) for (const k of [0, 1]) {
    const o = 1 - k, gap = two.r[k] - one.r[k + 2], shared = Math.min(one.r[o + 2], two.r[o + 2]) - Math.max(one.r[o], two.r[o])
    if (one === two || gap < -.1 || gap > .9 || shared < 1.5) continue
    const at = [0, 0]
    at[o] = (Math.min(one.r[o + 2], two.r[o + 2]) + Math.max(one.r[o], two.r[o])) / 2
    at[k] = one.r[k + 2]
    const first = heightOf(one.planes, ...at)
    at[k] = two.r[k]
    if (first < heightOf(two.planes, ...at)) one.r[k + 2] = two.r[k] + .1
    else two.r[k] = one.r[k + 2] - .1
  }
  return made
}

/** Where the walls stand: the land under the roofs without their overhang and without open porches, as a grid of uneven cells. */
function floorOf(parts, overhang, open) {
  const lines = k => sorted([...parts.flatMap(({ r }) => [r[k], r[k] + overhang, r[k] - overhang, r[k + 2], r[k + 2] + overhang, r[k + 2] - overhang]), ...open.flatMap(r => [r[k], r[k + 2]])]), xs = lines(0), ys = lines(1)
  const wide = xs.length - 1, deep = ys.length - 1, roofed = new Uint8Array(wide * deep), full = new Uint8Array(wide * deep)
  for (let j = 0; j < deep; j++) for (let i = 0; i < wide; i++) roofed[j * wide + i] = parts.some(({ r }) => holds(r, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) ? 1 : 0
  for (let j = 0; j < deep; j++) for (let i = 0; i < wide; i++) {
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2
    if (!roofed[j * wide + i] || open.some(r => holds(r, x, y)) || x - overhang < xs[0] || x + overhang > xs[wide] || y - overhang < ys[0] || y + overhang > ys[deep]) continue
    let whole = 1
    for (let q = 0; q < deep && whole; q++) if (ys[q + 1] > y - overhang + 1e-6 && ys[q] < y + overhang - 1e-6) for (let p = 0; p < wide; p++) if (xs[p + 1] > x - overhang + 1e-6 && xs[p] < x + overhang - 1e-6 && !roofed[q * wide + p]) whole = 0
    full[j * wide + i] = whole
  }
  return { xs, ys, wide, deep, full }
}

/** The one piece of it that matters, and how much of everything that is. */
function onePiece({ xs, ys, wide, deep, full }) {
  const seen = new Uint8Array(full.length), area = at => (xs[at % wide + 1] - xs[at % wide]) * (ys[Math.floor(at / wide) + 1] - ys[Math.floor(at / wide)])
  let best = [], most = 0, all = 0
  for (let start = 0; start < full.length; start++) {
    if (!full[start] || seen[start]) continue
    const list = [start]
    let size = 0
    seen[start] = 1
    for (let n = 0; n < list.length; n++) {
      const at = list[n], i = at % wide, j = Math.floor(at / wide)
      size += area(at)
      for (const [p, q] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const next = q * wide + p
        if (p < 0 || q < 0 || p >= wide || q >= deep || !full[next] || seen[next]) continue
        seen[next] = 1
        list.push(next)
      }
    }
    all += size
    if (size > most) {
      most = size
      best = list
    }
  }
  const one = new Uint8Array(full.length)
  for (const at of best) one[at] = 1
  return { one, share: most / (all || 1), size: most }
}

/** The outer line of the floor, counter-clockwise, one step for each cell along it. */
function lineAround({ xs, ys, wide, deep }, one) {
  const is = (i, j) => i >= 0 && j >= 0 && i < wide && j < deep && one[j * wide + i], steps = new Map(), corner = (i, j) => j * (wide + 1) + i
  const step = (a, b, out) => { const from = corner(...a); steps.has(from) ? steps.get(from).push({ a, b, out }) : steps.set(from, [{ a, b, out }]) }
  for (let j = 0; j < deep; j++) for (let i = 0; i < wide; i++) {
    if (!is(i, j)) continue
    if (!is(i, j - 1)) step([i, j], [i + 1, j], [0, -1])
    if (!is(i + 1, j)) step([i + 1, j], [i + 1, j + 1], [1, 0])
    if (!is(i, j + 1)) step([i + 1, j + 1], [i, j + 1], [0, 1])
    if (!is(i - 1, j)) step([i, j + 1], [i, j], [-1, 0])
  }
  let best = [], most = 0
  while (steps.size) {
    const [[start, list]] = steps, loop = []
    let now = list.pop()
    if (!list.length) steps.delete(start)
    while (now) {
      loop.push(now)
      const at = corner(...now.b), next = steps.get(at)
      if (!next || at === start) break
      // Where two cells touch at a corner only, turn off so that the line never crosses itself.
      const turn = next.length > 1 ? next.findIndex(({ out }) => out[0] * now.out[1] - out[1] * now.out[0] < 0) : 0, [one] = next.splice(Math.max(0, turn), 1)
      if (!next.length) steps.delete(at)
      now = one
    }
    const area = loop.reduce((sum, { a, b }) => sum + xs[a[0]] * ys[b[1]] - xs[b[0]] * ys[a[1]], 0) / 2
    if (area > most) {
      most = area
      best = loop
    }
  }
  return best.map(({ a, b, out }) => ({ a: [xs[a[0]], ys[a[1]]], b: [xs[b[0]], ys[b[1]]], out }))
}

/** Where along a wall the roof over it bends, with its height at each of these places. */
function profile(planes, a, b) {
  const wide = Math.hypot(b[0] - a[0], b[1] - a[1]), at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ends = planes.map(([p, q, c]) => [p * a[0] + q * a[1] + c, p * b[0] + q * b[1] + c]), cuts = [0, 1]
  for (let i = 0; i < ends.length; i++) for (let k = 0; k < i; k++) {
    const from = ends[i][0] - ends[k][0], to = ends[i][1] - ends[k][1]
    if (from * to < 0) cuts.push(from / (from - to))
  }
  const points = sorted(cuts).filter((t, i, all) => t === 0 || t === 1 || t * wide > .05 && (1 - t) * wide > .05).map(t => ({ t, at: at(t), z: heightOf(planes, ...at(t)) }))
  // Where nothing bends there is nothing to keep.
  return points.filter(({ t, z }, i) => !i || i === points.length - 1 || Math.abs(points[i - 1].z + (points[i + 1].z - points[i - 1].z) * (t - points[i - 1].t) / (points[i + 1].t - points[i - 1].t) - z) > .02)
}

/** The part of a rectangle where this slope is the lowest, which is where it is the roof. */
function slopeArea([x0, y0, x1, y1], planes, n) {
  let corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  const [a, b, c] = planes[n]
  planes.forEach(([p, q, s], k) => {
    if (k === n) return
    const over = ([x, y]) => (a - p) * x + (b - q) * y + c - s, next = []
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length], f = over(from), g = over(to)
      if (f <= 0) next.push(from)
      if (f < 0 && g > 0 || f > 0 && g < 0) next.push([0, 1].map(i => from[i] + (to[i] - from[i]) * f / (f - g)))
    })
    corners = next
  })
  return corners.filter((p, i) => Math.hypot(p[0] - corners[(i + 1) % corners.length][0], p[1] - corners[(i + 1) % corners.length][1]) > CLOSE).map(([x, y]) => [x, y, a * x + b * y + c])
}

/** Which roof a wall at this spot holds up: that of the part whose own walls are here, or the lowest one over it. */
function ownerAt(parts, x, y) {
  let best = -1, most = -Infinity
  parts.forEach(({ r, planes, over }, i) => {
    if (!holds(r, x, y, .03 - over)) return
    const z = heightOf(planes, x, y)
    if (z > most) { most = z; best = i }
  })
  if (best >= 0) return best
  let least = Infinity
  parts.forEach(({ r, planes }, i) => {
    if (!holds(r, x, y, .03)) return
    const z = heightOf(planes, x, y)
    if (z < least) { least = z; best = i }
  })
  return best
}

/** An open porch or carport: where its posts stand, the beams on them, and the boards under its roof. */
function porchUnder(r, parts, at) {
  const middle = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], owner = parts.filter(({ r }) => holds(r, ...middle)).sort((a, b) => heightOf(a.planes, ...middle) - heightOf(b.planes, ...middle))[0]
  if (!owner) return undefined
  // A side is open where the roof ends, and elsewhere a wall carries it.
  const side = k => Math.abs(owner.r[k] - r[k]) < .3, inner = r.map((value, k) => side(k) ? value + (k > 1 ? -.45 : .45) : value), [x0, y0, x1, y1] = inner, posts = [], beams = []
  const under = (x, y) => heightOf(owner.planes, x, y) - .1
  // Each side with the one before it.
  for (const [a, b, k, before] of [[[x0, y0], [x1, y0], 1, 0], [[x1, y0], [x1, y1], 2, 1], [[x1, y1], [x0, y1], 3, 2], [[x0, y1], [x0, y0], 0, 3]]) {
    if (!side(k)) continue
    const many = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.9)), low = Math.min(under(...a), under(...b))
    // Under a slope the roof rises from the beam towards the house.
    beams.push([at(...a, low), at(...b, low), [at(...a, under(...a))[2], at(...b, under(...b))[2]]])
    for (let i = 0; i <= many; i++) {
      // Two open sides share the post at their corner, and where a wall begins none is needed.
      if (i === 0 && !side(before) || i === many) continue
      posts.push(at(a[0] + (b[0] - a[0]) * i / many, a[1] + (b[1] - a[1]) * i / many, low))
    }
  }
  if (!beams.length) return undefined
  return { posts, beams, floor: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => at(x, y, 0).slice(0, 2)), wide: Math.max(x1 - x0, y1 - y0), deep: Math.min(x1 - x0, y1 - y0),
    ceiling: owner.planes.map((_, k) => slopeArea(r, owner.planes, k)).filter(corners => corners.length > 2).map(corners => corners.map(([x, y, z]) => at(x, y, z - .08))) }
}

/**
 * parts: [{ r: [u0, v0, u1, v1], planes: [[a, b, c], ...] }], to the edge of the roof, heights above the ground around the house. place turns a spot of theirs
 * into metres east and north. Returns { ring, eave, planes, gables, inner, skirts, tops, rise, lowest, top, porches, chimneys }, heights above `eave`, or undefined.
 * open: rectangles without walls, and chimneys: [u, v, top], both as the scan shows them. old: the one of `open` that is the front porch of an old house.
 */
export function houseOf(blocks, place, { open = [], chimneys = [], old } = {}) {
  const plain = closedUp(blocks.filter(({ r }) => Math.min(r[2] - r[0], r[3] - r[1]) > 1.1))
  let parts, floor, piece
  for (const overhang of [OVERHANG, .15]) {
    parts = tuckedIn(plain).map(part => ({ ...part, over: overhang }))
    floor = floorOf(parts, overhang, open)
    piece = onePiece(floor)
    if (piece.share > .97) break
  }
  if (piece.size < 9) return undefined
  const standing = (x, y) => { const i = floor.xs.findIndex((value, k) => x >= value && x < floor.xs[k + 1]), j = floor.ys.findIndex((value, k) => y >= value && y < floor.ys[k + 1]); return i >= 0 && j >= 0 && piece.one[j * floor.wide + i] === 1 }
  // What is left of a roof whose walls stand apart belongs to something else.
  parts = parts.filter(({ r, over }) => { for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) if (standing(r[0] + (r[2] - r[0]) * i / 6, r[1] + (r[3] - r[1]) * j / 6)) return true; return false })
  // Walls: one for each stretch under one roof.
  const runs = []
  for (const step of lineAround(floor, piece.one)) {
    const owner = ownerAt(parts, (step.a[0] + step.b[0]) / 2 - step.out[0] * .02, (step.a[1] + step.b[1]) / 2 - step.out[1] * .02), last = runs.at(-1)
    if (last && last.out[0] === step.out[0] && last.out[1] === step.out[1] && last.owner === owner) last.b = step.b
    else runs.push({ ...step, owner })
  }
  const long = ({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]), same = (one, two) => one.out[0] === two.out[0] && one.out[1] === two.out[1]
  if (runs.length > 1 && same(runs[0], runs.at(-1)) && runs[0].owner === runs.at(-1).owner) runs[0].a = runs.pop().a
  // A short step goes to the wall beside it, unless one of them is much higher: that would put a piece of wall into the air, or leave a hole.
  const topOf = ({ a, b, owner }) => Math.min(...profile(parts[owner]?.planes ?? parts[0].planes, a, b).map(({ z }) => z)), alike = (one, two) => long(one) < .06 || Math.abs(topOf(one) - topOf(two)) < .4
  for (let i = runs.length - 1; i >= 0 && runs.length > 4; i--) {
    const run = runs[i], before = runs.at(i - 1), after = runs[(i + 1) % runs.length]
    if (long(run) > .55) continue
    if (same(run, before) && alike(run, before) && (!same(run, after) || long(before) > long(after))) before.b = run.b
    else if (same(run, after) && alike(run, after)) after.a = run.a
    else continue
    runs.splice(i, 1)
  }
  if (runs.length < 4) return undefined
  for (const run of runs) {
    run.line = profile(parts[run.owner]?.planes ?? parts[0].planes, run.a, run.b)
    run.top = Math.min(...run.line.map(({ z }) => z))
  }
  // The main eaves are those of the largest part.
  const main = parts.reduce((best, part) => sizeOf(part.r) > sizeOf(best.r) ? part : best), own = runs.filter(({ owner }) => parts[owner] === main), eave = Math.min(...(own.length ? own : runs).map(({ top }) => top))
  const at = (x, y, z) => [...place(x, y), z - eave], turned = ([x, y]) => { const [a, b] = place(0, 0), [c, d] = place(x, y); return [c - a, d - b] }
  const planes = [], roofs = [], gables = [], inner = [], skirts = []
  // From metres east and north back to the house's own two directions.
  const [x0, y0] = place(0, 0), one = turned([1, 0]), two = turned([0, 1]), unplace = (x, y) => [(x - x0) * one[0] + (y - y0) * one[1], (x - x0) * two[0] + (y - y0) * two[1]]
  const over = (list, line, base, out) => {
    // The roof over a wall never sags, so a fan from one corner fills what is above the base.
    const ring = [at(...line[0].at, base), at(...line.at(-1).at, base), ...line.filter(({ z }) => z > base + .03).reverse().map(({ at: [x, y], z }) => at(x, y, z))]
    for (let i = 2; i < ring.length; i++) {
      const gable = [ring[0], ring[i - 1], ring[i]], [a, b, c] = gable
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < .05) gable.splice(0, 3, a, c, b)
      if (Math.hypot(gable[0][0] - gable[1][0], gable[0][1] - gable[1][1]) < .05) continue
      gable.out = out
      list.push(gable)
    }
  }
  for (const { line, top, out } of runs) over(gables, line, top, turned(out))
  // Inside the house a wall may reach far down, since nobody sees its foot.
  const lowest = Math.min(...runs.map(({ top }) => top))
  // Where the walls of a part stand, a little inside its roof. Those close to a wall of the house stand in one line with it, and those close to a corner where
  // the part's own stretch of it ends begin there, or a slit would open between the two.
  const stand = new Map(parts.map((part, n) => {
    const { r, over } = part, inset = Math.min(over, Math.min(r[2] - r[0], r[3] - r[1]) * .12)
    return [part, r.map((value, side) => {
      const k = side % 2, out = side < 2 ? -1 : 1, mine = value - out * inset, across = 1 - k
      const lines = runs.filter(({ a, b, out: way }) => way[k] === out && Math.abs(a[k] - mine) < .3 && Math.min(Math.max(a[across], b[across]), r[across + 2]) - Math.max(Math.min(a[across], b[across]), r[across]) > .05).map(({ a }) => a[k])
      if (!lines.length) lines.push(...runs.filter(({ owner, out: way }) => owner === n && !way[k]).flatMap(({ a, b }) => [a[k], b[k]]).filter(line => Math.abs(line - mine) < .3))
      return lines.length ? lines.reduce((best, line) => Math.abs(line - mine) < Math.abs(best - mine) ? line : best) : mine
    })]
  })), wallsOf = part => stand.get(part)
  parts.forEach((part, n) => {
    const roof = part.planes.map((_, k) => slopeArea(part.r, part.planes, k)).filter(corners => corners.length > 2).map(corners => corners.map(([x, y, z]) => at(x, y, z)))
    planes.push(...roof)
    const others = parts.filter((_, k) => k !== n)
    roofs.push({ planes: roof, hidden: (x, y, out, level) => {
      const under = ([u, v], more) => others.some(({ r, planes }) => holds(r, u, v) && heightOf(planes, u, v) > heightOf(part.planes, u, v) + more)
      // No gutter hangs where the roof goes on right below it. And two gables may stand in one line: then the wall of the higher one is where the board of the lower one would go on.
      return under(unplace(x, y), level ? -.25 : -.02) || !level && under(unplace(x - out[0] * .3, y - out[1] * .3), .05)
    } })
    // Its own walls, where they stand on the roof of another part.
    const own = wallsOf(part), low = own.slice(0, 2), high = own.slice(2)
    for (const [a, b, out] of [[low, [high[0], low[1]], [0, -1]], [[high[0], low[1]], high, [1, 0]], [high, [low[0], high[1]], [0, 1]], [[low[0], high[1]], low, [-1, 0]]]) {
      const k = out[0] ? 1 : 0, wide = Math.abs(b[k] - a[k]), cuts = [0, 1, ...profile(part.planes, a, b).map(({ t }) => t), ...(k ? floor.ys : floor.xs).map(edge => (edge - a[k]) / (b[k] - a[k])).filter(t => t > 0 && t < 1)]
      for (const other of others) {
        const { r, planes } = other
        for (const edge of [r[k], r[k + 2], ...[0, 2].map(side => wallsOf(other)[k + side])]) { const t = (edge - a[k]) / (b[k] - a[k]); if (t > 0 && t < 1) cuts.push(t) }
        for (const mine of part.planes) for (const theirs of planes) {
          const over = ([x, y]) => (mine[0] - theirs[0]) * x + (mine[1] - theirs[1]) * y + mine[2] - theirs[2], from = over(a), to = over(b)
          if (from * to < 0) cuts.push(from / (from - to))
        }
      }
      const stops = []
      for (const t of sorted(cuts)) if (!stops.length || (t - stops.at(-1)) * wide > .04) stops.push(t)
      stops[stops.length - 1] = 1
      const spot = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], line = []
      let foot = Infinity
      // One wall as far as nothing interrupts it.
      const finish = () => {
        if (line.length < 2) return
        const base = Math.min(...line.map(({ z }) => z)), low = Math.min(base - .05, foot) - .2, from = line[0], to = line.at(-1), within = spot((from.t + to.t) / 2).map((value, k) => value - out[k])
        skirts.push([at(...from.at, low), at(...to.at, low), at(...to.at, base), at(...from.at, base), at(...within, base)])
        over(inner, line, base, turned(out))
      }
      for (let i = 1; i < stops.length; i++) {
        const middle = spot((stops[i] + stops[i - 1]) / 2), beside = [middle[0] + out[0] * .05, middle[1] + out[1] * .05]
        // No wall goes on past the floor. One at the floor's outer line begins where the wall of the house ends, and one around an open court on the ground.
        if (!standing(middle[0] - out[0] * .05, middle[1] - out[1] * .05)) continue
        const edge = !standing(...beside), run = edge && runs.find(run => same(run, { out }) && Math.abs(run.a[1 - k] - middle[1 - k]) < .1 && (run.a[k] - middle[k]) * (run.b[k] - middle[k]) < 0)
        const onEdge = at => run ? heightOf((parts[run.owner] ?? parts[0]).planes, ...at) : 0
        // It begins on the roof just outside it. A part whose own wall runs in the same line closes nothing there, and of such walls only the highest is drawn.
        const top = heightOf(part.planes, ...middle), outside = parts.filter((other, k) => k !== n && holds(wallsOf(other), ...beside)), roofsBeside = others.filter(({ r }) => holds(r, ...beside, .02)),
          below = at => edge ? onEdge(at) : outside.length ? Math.max(...outside.map(({ planes }) => heightOf(planes, ...at))) : Math.min(lowest, ...roofsBeside.map(({ planes }) => heightOf(planes, ...at)))
        if ((edge || outside.length) && below(middle) > top - .03) continue
        if (parts.some((other, k) => { const z = k !== n && !outside.includes(other) && holds(wallsOf(other), ...middle, .04) && heightOf(other.planes, ...middle); return z !== false && (z > top + .005 || z > top - .005 && k < n) })) continue
        const ends = [stops[i - 1], stops[i]].map(t => ({ t, at: spot(t), z: heightOf(part.planes, ...spot(t)) })), reach = Math.min(...ends.map(({ at }) => below(at)))
        // The roof below hides a foot that reaches a little too far down.
        if (line.at(-1)?.t !== stops[i - 1] || Math.abs(reach - foot) > 1) {
          finish()
          line.splice(0, Infinity, ends[0])
          foot = reach
        }
        // Where the edge above goes straight on, no corner is needed.
        if (line.length > 1) { const [p, q] = line.slice(-2); if (Math.abs(p.z + (ends[1].z - p.z) * (q.t - p.t) / (ends[1].t - p.t) - q.z) < .005) line.pop() }
        line.push(ends[1])
        foot = Math.min(foot, reach)
      }
      finish()
    }
  })
  const porches = open.map(r => ({ r, porch: porchUnder(r, parts, at) })).filter(({ porch }) => porch).map(({ r, porch }) => r === old ? { ...porch, old: true } : porch)
  return { porches, chimneys: chimneys.map(([x, y, top]) => at(x, y, top)), ring: runs.map(({ a }) => place(...a)), walls: runs.map(({ a, b, top, owner }) => ({ part: owner, wide: long({ a, b }), top, at: place((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) })), tops: runs.map(({ top }) => top - eave), eave, planes, roofs, gables, inner, skirts, parts, rise: Math.max(...planes.flat().map(([,, z]) => z)), lowest: Math.min(...runs.map(({ top }) => top)) - eave, top: Math.max(...planes.flat().map(([,, z]) => z)) + eave }
}

/** What raise() in city/tile.js asks of a pitched roof. */
export function blockRoof(ring, { house, angle }) {
  return { ...house, angle, whole: true, rectangles: house.parts.length, edgeTop: a => house.tops[ring.indexOf(a)] ?? house.lowest }
}

/**
 * Houses whose true form the laser scan knows take it: their walls stand where it has them, not where the map does. The map's outline stays in `mapped`,
 * because a later scan starts from it again. Heights of a survey's blocks count from the ground around that outline.
 */
export function takeHouses(buildings, surveys, toUnits, boundsOf, roadNear) {
  for (const building of buildings) {
    const survey = building.hasParts || building.rings.length > 1 ? undefined : surveys?.[building.key], known = survey?.blocks
    if (!known) continue
    const [ring] = building.metres, [x, y] = [ring[0][0] + known.at[0], ring[0][1] + known.at[1]], c = Math.cos(known.angle), s = Math.sin(known.angle)
    const centre = [0, 1].map(k => ring.reduce((sum, point) => sum + point[k], 0) / ring.length), road = roadNear?.(...centre, 60), old = road && oldPorch(building, known, [road.at[0] - centre[0], road.at[1] - centre[1]])
    const house = houseOf(known.parts, (u, v) => [x + u * c - v * s, y + u * s + v * c], { ...known, open: [...known.open ?? [], ...old ? [old] : []], old })
    if (!house) continue
    Object.assign(building, { house, mapped: building.rings[0], around: ring, turn: known.angle })
    building.metres = [house.ring]
    building.rings = [house.ring.map(([east, up]) => toUnits(east, up))]
    building.bounds = boundsOf(building.rings[0])
    building.area = Math.abs(house.ring.reduce((sum, [a, b], i) => { const [p, q] = house.ring[(i + 1) % house.ring.length]; return sum + a * q - p * b }, 0) / 2)
  }
}
