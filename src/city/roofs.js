// Pitched roofs for real footprints. A house with wings is split into the
// rectangles it was built from, and each one gets its own ridge.

const area = ring => {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  return sum / 2
}

function inside(ring, x, y) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
  }
  return hit
}

/** The direction that most of the wall length follows, folded into a quarter turn. */
export function mainAngle(ring) {
  let c = 0, s = 0
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length]
    const length = Math.hypot(bx - ax, by - ay), angle = Math.atan2(by - ay, bx - ax) * 4
    c += Math.cos(angle) * length
    s += Math.sin(angle) * length
  }
  return Math.atan2(s, c) / 4
}

function levels(values, tolerance) {
  const result = []
  for (const value of values.sort((a, b) => a - b)) {
    if (!result.length || value - result.at(-1) > tolerance) result.push(value)
  }
  return result
}

/** Overlapping rectangles that together fill the ring, largest first, in the ring's own turned frame. Corners closer to each other than `step` metres lie on one line. */
export function wings(ring, step = .7) {
  const angle = mainAngle(ring)
  const c = Math.cos(angle), s = Math.sin(angle)
  const turned = ring.map(([x, y]) => [x * c + y * s, y * c - x * s])
  const xs = levels(turned.map(p => p[0]), step), ys = levels(turned.map(p => p[1]), step)
  const whole = Math.abs(area(turned))
  const box = { x0: xs[0], x1: Math.max(...turned.map(p => p[0])), y0: ys[0], y1: Math.max(...turned.map(p => p[1])) }
  const boxed = (box.x1 - box.x0) * (box.y1 - box.y0)
  const result = { angle, whole, box, rectangles: [box], fit: whole / boxed }
  if (whole / boxed > .93 || xs.length > 14 || ys.length > 14) return result
  xs[xs.length - 1] = box.x1
  ys[ys.length - 1] = box.y1
  const columns = xs.length - 1, rows = ys.length - 1
  const full = Array.from({ length: rows }, (_, j) => Array.from({ length: columns }, (_, i) =>
    inside(turned, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)))
  const open = full.map(row => row.slice())
  const rectangles = []
  let covered = 0
  while (rectangles.length < 8) {
    let best
    for (let j0 = 0; j0 < rows; j0++) {
      for (let i0 = 0; i0 < columns; i0++) {
        let limit = columns
        for (let j1 = j0; j1 < rows && limit > i0; j1++) {
          let i1 = i0
          while (i1 < limit && full[j1][i1]) i1++
          limit = i1
          if (i1 === i0) break
          let fresh = 0
          for (let j = j0; j <= j1; j++) for (let i = i0; i < i1; i++) if (open[j][i]) fresh += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j])
          const size = (xs[i1] - xs[i0]) * (ys[j1 + 1] - ys[j0])
          // Prefer new ground, but let a wing run on into the main body so the ridges meet.
          const score = fresh + size * .15
          if (fresh > 0 && (!best || score > best.score)) best = { score, fresh, i0, i1, j0, j1: j1 + 1 }
        }
      }
    }
    if (!best || best.fresh < whole * .02 || best.fresh < 3) break
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) open[j][i] = false
    covered += best.fresh
    rectangles.push({ x0: xs[best.i0], x1: xs[best.i1], y0: ys[best.j0], y1: ys[best.j1] })
  }
  if (!rectangles.length) return result
  return { ...result, rectangles, fit: Math.min(1, covered / whole) }
}

/**
 * Roof planes and gable ends for a footprint in metres. Returns undefined when
 * the shape is too odd for a pitched roof. Heights are above the eaves.
 * measured: what a laser scan found for each rectangle, as in fitRoof(). The wings of a real house
 * have eaves of their own, so each ring edge then gets its height from edgeTop().
 * tall, across: what the map says of the ridge, its height above the eaves and that it runs over the short way.
 */
export function pitchedRoof(ring, { shape, pitch, eave, limit = 6, measured, tall, across }) {
  const { angle, rectangles, fit } = wings(ring)
  if (fit < .80) return undefined
  const c = Math.cos(angle), s = Math.sin(angle)
  const back = (x, y, z) => [x * c - y * s, x * s + y * c, z]
  const planes = [], gables = [], skirts = []
  let rise = 0
  const known = measured?.[0]
  let main
  const parts = rectangles.map((rectangle, index) => {
    const { x0, x1, y0, y1 } = rectangle, own = measured?.[index]
    const alongX = own?.alongX ?? (x1 - x0 >= y1 - y0) !== Boolean(across && !index)
    const half = (alongX ? y1 - y0 : x1 - x0) / 2
    main ??= half
    if (own) return { rectangle, alongX, half, shape: own.shape, high: own.high, level: clampLevel(own.eave - known.eave), top: own.ridge - own.eave }
    // A wing that nobody could measure follows the main roof.
    const slope = known ? (known.ridge - known.eave) / ((known.alongX ? rectangles[0].y1 - rectangles[0].y0 : rectangles[0].x1 - rectangles[0].x0) / 2) : pitch
    const style = known ? (known.shape === 'shed' ? 'gable' : known.shape) : shape
    return { rectangle, alongX, half, shape: style, level: 0, top: style === 'flat' ? 0 : tall ? tall * Math.min(1, half / main) : Math.min(limit, half * slope, known ? known.ridge - known.eave : Infinity) }
  })
  const lowest = Math.min(...parts.map(({ level }) => level))
  for (const { rectangle: { x0, x1, y0, y1 }, alongX, half, shape: style, level, top, high } of parts) {
    // Work with the ridge along u, then swap back.
    const [u0, u1, v0, v1] = alongX ? [x0, x1, y0, y1] : [y0, y1, x0, x1]
    const at = (u, v, z) => alongX ? back(u, v, z + level) : back(v, u, z + level)
    const middle = (v0 + v1) / 2
    rise = Math.max(rise, level + top)
    const flip = !alongX
    const add = (list, ...corners) => {
      // Where a hipped roof has no ridge its two ends are one point. Kept twice, the slope would face nowhere and turn black.
      const points = corners.filter((p, i) => i === 0 || Math.hypot(...p.map((value, k) => value - corners[i - 1][k])) > .02)
      if (points.length > 2) list.push(flip ? points.reverse() : points)
    }
    if (level > lowest + .05) {
      // The walls of a taller part go on above the roofs that lean against it.
      const inset = .03, down = lowest - level
      const corners = [[u0 + inset, v0 + inset], [u1 - inset, v0 + inset], [u1 - inset, v1 - inset], [u0 + inset, v1 - inset]]
      corners.forEach((p, i) => skirts.push([at(...p, down), at(...corners[(i + 1) % 4], down), at(...corners[(i + 1) % 4], 0), at(...p, 0), at((u0 + u1) / 2, middle, 0)]))
    }
    if (style === 'flat') {
      const out = Math.min(eave, .3)
      add(planes, at(u0 - out, v0 - out, 0), at(u1 + out, v0 - out, 0), at(u1 + out, v1 + out, 0), at(u0 - out, v1 + out, 0))
      continue
    }
    if (style === 'shed') {
      const slope = top / (half * 2), up = v => (high > 0 ? v - v0 : v1 - v) * slope
      add(planes, at(u0 - eave, v0 - eave, up(v0 - eave)), at(u1 + eave, v0 - eave, up(v0 - eave)), at(u1 + eave, v1 + eave, up(v1 + eave)), at(u0 - eave, v1 + eave, up(v1 + eave)))
      const tall = high > 0 ? v1 : v0
      for (const u of [u0, u1]) add(gables, at(u, v0, 0), at(u, v1, 0), at(u, tall, top))
      add(gables, at(u0, tall, 0), at(u1, tall, 0), at(u1, tall, top))
      add(gables, at(u0, tall, 0), at(u1, tall, top), at(u0, tall, top))
      continue
    }
    const slope = top / half
    const low = -eave * slope
    const cut = style === 'hip' ? Math.min(half, (u1 - u0) / 2) : 0
    const a = at(u0 - eave, v0 - eave, low), b = at(u1 + eave, v0 - eave, low)
    const d = at(u0 - eave, v1 + eave, low), e = at(u1 + eave, v1 + eave, low)
    const r0 = at(style === 'hip' ? u0 + cut : u0 - eave, middle, top), r1 = at(style === 'hip' ? u1 - cut : u1 + eave, middle, top)
    add(planes, a, b, r1, r0)
    add(planes, e, d, r0, r1)
    if (style === 'hip') {
      add(planes, d, a, r0)
      add(planes, b, e, r1)
    } else {
      add(gables, at(u0, v1, 0), at(u0, v0, 0), at(u0, middle, top))
      add(gables, at(u1, v0, 0), at(u1, v1, 0), at(u1, middle, top))
    }
  }
  /** Where the wall between two corners of the ring ends, above the main eaves. */
  const edgeTop = (a, b) => {
    const px = (a[0] + b[0]) / 2, py = (a[1] + b[1]) / 2
    const x = px * c + py * s, y = py * c - px * s
    let best
    for (const { rectangle: { x0, x1, y0, y1 }, level } of parts) {
      if (x > x0 - .8 && x < x1 + .8 && y > y0 - .8 && y < y1 + .8) best = Math.max(best ?? level, level)
    }
    return best ?? lowest
  }
  return { planes, gables, skirts, rise, lowest, edgeTop, rectangles: rectangles.length, angle, whole: fit > .985 }
}

const clampLevel = value => Math.max(-6, Math.min(6, value))
