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

/** Overlapping rectangles that together fill the ring, largest first, in the ring's own turned frame. */
export function wings(ring) {
  const angle = mainAngle(ring)
  const c = Math.cos(angle), s = Math.sin(angle)
  const turned = ring.map(([x, y]) => [x * c + y * s, y * c - x * s])
  const xs = levels(turned.map(p => p[0]), .7), ys = levels(turned.map(p => p[1]), .7)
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
 */
export function pitchedRoof(ring, { shape, pitch, eave, limit = 6 }) {
  const { angle, rectangles, fit } = wings(ring)
  if (fit < .80) return undefined
  const c = Math.cos(angle), s = Math.sin(angle)
  const back = (x, y, z) => [x * c - y * s, x * s + y * c, z]
  const planes = [], gables = []
  let rise = 0
  for (const { x0, x1, y0, y1 } of rectangles) {
    const alongX = x1 - x0 >= y1 - y0
    // Work with the ridge along u, then swap back.
    const [u0, u1, v0, v1] = alongX ? [x0, x1, y0, y1] : [y0, y1, x0, x1]
    const at = (u, v, z) => alongX ? back(u, v, z) : back(v, u, z)
    const half = (v1 - v0) / 2, middle = (v0 + v1) / 2
    const top = Math.min(limit, half * pitch)
    const slope = top / half
    rise = Math.max(rise, top)
    const low = -eave * slope
    const cut = shape === 'hip' ? Math.min(half, (u1 - u0) / 2) : 0
    const a = at(u0 - eave, v0 - eave, low), b = at(u1 + eave, v0 - eave, low)
    const d = at(u0 - eave, v1 + eave, low), e = at(u1 + eave, v1 + eave, low)
    const r0 = at(shape === 'hip' ? u0 + cut : u0 - eave, middle, top), r1 = at(shape === 'hip' ? u1 - cut : u1 + eave, middle, top)
    const flip = !alongX
    const add = (list, ...points) => list.push(flip ? points.reverse() : points)
    add(planes, a, b, r1, r0)
    add(planes, e, d, r0, r1)
    if (shape === 'hip') {
      add(planes, d, a, r0)
      add(planes, b, e, r1)
    } else {
      add(gables, at(u0, v1, 0), at(u0, v0, 0), at(u0, middle, top))
      add(gables, at(u1, v0, 0), at(u1, v1, 0), at(u1, middle, top))
    }
  }
  return { planes, gables, rise, rectangles: rectangles.length, angle, whole: fit > .985 }
}
