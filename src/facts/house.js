// Walls and roof of a house from the blocks that the laser scan shows, see blocks.js. The walls stand a little inside the edge of the roof,
// each up to the slope over it, and a taller part goes on above the roofs that lean against it.
const OVERHANG = .4, CLOSE = .02

const heightOf = (planes, x, y) => {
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
      let covered = true
      for (let i = 0; i < 7 && covered; i++) for (const by of [.03, OVERHANG + .1]) {
        const at = [0, 0]
        at[k] = part.r[side] + way * by
        at[o] = part.r[o] + .05 + (part.r[o + 2] - part.r[o] - .1) * i / 6
        if (!others.some(({ r, planes }) => holds(r, ...at) && heightOf(planes, ...at) > heightOf(part.planes, ...at))) covered = false
      }
      if (covered) r[side] += way * (OVERHANG + .1)
    }
    return { ...part, r }
  })
}

/** Where the walls stand: the land under the roofs without their overhang, as a grid of uneven cells. */
function floorOf(parts, overhang) {
  const lines = k => sorted(parts.flatMap(({ r }) => [r[k], r[k] + overhang, r[k] - overhang, r[k + 2], r[k + 2] + overhang, r[k + 2] - overhang])), xs = lines(0), ys = lines(1)
  const wide = xs.length - 1, deep = ys.length - 1, roofed = new Uint8Array(wide * deep), full = new Uint8Array(wide * deep)
  for (let j = 0; j < deep; j++) for (let i = 0; i < wide; i++) roofed[j * wide + i] = parts.some(({ r }) => holds(r, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) ? 1 : 0
  for (let j = 0; j < deep; j++) for (let i = 0; i < wide; i++) {
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2
    if (!roofed[j * wide + i] || x - overhang < xs[0] || x + overhang > xs[wide] || y - overhang < ys[0] || y + overhang > ys[deep]) continue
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

/**
 * parts: [{ r: [u0, v0, u1, v1], planes: [[a, b, c], ...] }], to the edge of the roof, heights above the ground around the house. place turns a spot of theirs
 * into metres east and north. Returns { ring, eave, planes, gables, inner, skirts, tops, rise, lowest, top }, heights above `eave`, or undefined.
 */
export function houseOf(blocks, place) {
  const plain = blocks.filter(({ r }) => Math.min(r[2] - r[0], r[3] - r[1]) > 1.1)
  let parts, floor, piece
  for (const overhang of [OVERHANG, .15]) {
    parts = tuckedIn(plain).map(part => ({ ...part, over: overhang }))
    floor = floorOf(parts, overhang)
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
  for (let i = runs.length - 1; i >= 0 && runs.length > 4; i--) {
    const run = runs[i], before = runs.at(i - 1), after = runs[(i + 1) % runs.length]
    if (long(run) > .55) continue
    if (same(run, before) && (!same(run, after) || long(before) > long(after))) before.b = run.b
    else if (same(run, after)) after.a = run.a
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
  parts.forEach((part, n) => {
    const roof = part.planes.map((_, k) => slopeArea(part.r, part.planes, k)).filter(corners => corners.length > 2).map(corners => corners.map(([x, y, z]) => at(x, y, z)))
    planes.push(...roof)
    const others = parts.filter((_, k) => k !== n)
    roofs.push({ planes: roof, hidden: (u, v) => others.some(({ r, planes }) => holds(r, u, v) && heightOf(planes, u, v) > heightOf(part.planes, u, v) - .02) })
    // Its own walls, where they stand on the roof of another part.
    const { r } = part, inset = Math.min(part.over, Math.min(r[2] - r[0], r[3] - r[1]) * .12), low = [r[0] + inset, r[1] + inset], high = [r[2] - inset, r[3] - inset]
    for (const [a, b, out] of [[low, [high[0], low[1]], [0, -1]], [[high[0], low[1]], high, [1, 0]], [high, [low[0], high[1]], [0, 1]], [[low[0], high[1]], low, [-1, 0]]]) {
      const k = out[0] ? 1 : 0, wide = Math.abs(b[k] - a[k]), cuts = [0, 1, ...profile(part.planes, a, b).map(({ t }) => t)]
      for (const { r, planes } of others) {
        for (const edge of [r[k], r[k + 2]]) { const t = (edge - a[k]) / (b[k] - a[k]); if (t > 0 && t < 1) cuts.push(t) }
        for (const mine of part.planes) for (const theirs of planes) {
          const over = ([x, y]) => (mine[0] - theirs[0]) * x + (mine[1] - theirs[1]) * y + mine[2] - theirs[2], from = over(a), to = over(b)
          if (from * to < 0) cuts.push(from / (from - to))
        }
      }
      const stops = sorted(cuts)
      for (let i = 1; i < stops.length; i++) {
        if ((stops[i] - stops[i - 1]) * wide < .04) continue
        const spot = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], middle = spot((stops[i] + stops[i - 1]) / 2), beside = [middle[0] + out[0] * .05, middle[1] + out[1] * .05]
        if (!standing(...beside)) continue
        const below = at => Math.max(-Infinity, ...others.filter(({ r }) => holds(r, ...middle, .02)).map(({ planes }) => heightOf(planes, ...at)))
        if (below(middle) > heightOf(part.planes, ...middle) - .03) continue
        const line = [stops[i - 1], stops[i]].map(t => ({ t, at: spot(t), z: heightOf(part.planes, ...spot(t)) })), base = Math.min(...line.map(({ z }) => z)), foot = Math.min(base - .05, ...line.map(({ at }) => Math.max(below(at), base - 4))) - .2
        skirts.push([at(...line[0].at, foot), at(...line[1].at, foot), at(...line[1].at, base), at(...line[0].at, base), at(...middle.map((value, k) => value - out[k]), base)])
        over(inner, line, base, turned(out))
      }
    }
  })
  return { ring: runs.map(({ a }) => place(...a)), tops: runs.map(({ top }) => top - eave), eave, planes, roofs, gables, inner, skirts, parts, rise: Math.max(...planes.flat().map(([,, z]) => z)), lowest: Math.min(...runs.map(({ top }) => top)) - eave, top: Math.max(...planes.flat().map(([,, z]) => z)) + eave }
}

/** What raise() in city/tile.js asks of a pitched roof. */
export function blockRoof(ring, { house, angle }) {
  return { ...house, angle, whole: true, rectangles: house.parts.length, edgeTop: a => house.tops[ring.indexOf(a)] ?? house.lowest }
}

/**
 * Houses whose true form the laser scan knows take it: their walls stand where it has them, not where the map does. The map's outline stays in `mapped`,
 * because a later scan starts from it again. Heights of a survey's blocks count from the ground around that outline.
 */
export function takeHouses(buildings, surveys, toUnits, boundsOf) {
  for (const building of buildings) {
    const survey = building.hasParts || building.rings.length > 1 ? undefined : surveys?.[building.key], known = survey?.blocks
    if (!known) continue
    const [ring] = building.metres, [x, y] = [ring[0][0] + known.at[0], ring[0][1] + known.at[1]], c = Math.cos(known.angle), s = Math.sin(known.angle)
    const house = houseOf(known.parts, (u, v) => [x + u * c - v * s, y + u * s + v * c])
    if (!house) continue
    Object.assign(building, { house, mapped: building.rings[0], around: ring, turn: known.angle })
    building.metres = [house.ring]
    building.rings = [house.ring.map(([east, up]) => toUnits(east, up))]
    building.bounds = boundsOf(building.rings[0])
    building.area = Math.abs(house.ring.reduce((sum, [a, b], i) => { const [p, q] = house.ring[(i + 1) % house.ring.length]; return sum + a * q - p * b }, 0) / 2)
  }
}
