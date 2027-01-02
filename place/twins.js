// Maps draw a tower and its lower wings with walls in one place. Both would be seen in turns, as dots. The lower one steps back.

const CELL = 60, APART = .06, NEARLY = .15

/** The outer walls of a building as lines with the way out of them. */
function linesOf(building) {
  const lines = []
  building.metres.forEach((ring, k) => {
    const around = ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y }, 0)
    // The rings after the first are courtyards.
    const turn = (around > 0) === (k === 0) ? 1 : -1
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], long = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (long > .5) lines.push({ a, b, long, along: [(b[0] - a[0]) / long, (b[1] - a[1]) / long], out: [(b[1] - a[1]) / long * turn, (a[0] - b[0]) / long * turn] })
    })
  })
  return lines
}

/** Gives every building whose wall lies in that of a higher one the walls that have to step back: building.steps. */
export function stepBack(buildings) {
  const known = buildings.filter(({ roof, metres }) => roof !== undefined && metres?.[0]?.length > 2).map(building => {
    const xs = building.metres[0].map(([x]) => x), ys = building.metres[0].map(([, y]) => y)
    return { building, foot: (building.floor ?? 0) + (building.bottom > 1 ? building.bottom : 0), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
  })
  const cells = new Map()
  const each = ([x0, y0, x1, y1], use) => { for (let i = Math.floor((x0 - 1) / CELL); i <= Math.floor((x1 + 1) / CELL); i++) for (let j = Math.floor((y0 - 1) / CELL); j <= Math.floor((y1 + 1) / CELL); j++) use(`${i}/${j}`) }
  known.forEach((one, i) => { one.i = i; each(one.box, key => cells.has(key) ? cells.get(key).push(one) : cells.set(key, [one])) })
  for (const low of known) {
    const near = new Set()
    each(low.box, key => cells.get(key).forEach(other => near.add(other)))
    const steps = []
    for (const high of near) {
      const higher = high.building.roof - low.building.roof
      if (high === low || higher < 0 || !higher && high.i > low.i || high.foot > low.building.roof - .3) continue
      if (high.box[0] > low.box[2] + 1 || high.box[2] < low.box[0] - 1 || high.box[1] > low.box[3] + 1 || high.box[3] < low.box[1] - 1) continue
      for (const line of low.lines ??= linesOf(low.building)) {
        for (const { a, long, along, out } of high.lines ??= linesOf(high.building)) {
          if (line.out[0] * out[0] + line.out[1] * out[1] < .999) continue
          const [one, two] = [line.a, line.b].map(([x, y]) => ({ before: (x - a[0]) * out[0] + (y - a[1]) * out[1], at: (x - a[0]) * along[0] + (y - a[1]) * along[1] }))
          const before = Math.max(one.before, two.before)
          if (before <= -APART || before > NEARLY || Math.min(long, Math.max(one.at, two.at)) - Math.max(0, Math.min(one.at, two.at)) < .5) continue
          steps.push({ ...line, step: before + APART })
        }
      }
    }
    if (steps.length) low.building.steps = steps
  }
}

const moved = (wall, way, step) => ({ ...wall, corners: wall.corners.map(corner => ({ ...corner, p: [corner.p[0] - way[0] * step, corner.p[1] - way[1] * step, corner.p[2]] })) })

/** A wall where it is drawn. */
export function stepped(wall, building) {
  const steps = building?.steps
  if (!steps) return wall
  const [[x0, y0], [x1, y1]] = wall.corners.map(({ p }) => p)
  let step = 0, way
  for (const { a, long, along, out, step: far } of steps) {
    if (far > step && [[x0, y0], [x1, y1]].every(([x, y]) => {
      const at = (x - a[0]) * along[0] + (y - a[1]) * along[1]
      return Math.abs((x - a[0]) * out[0] + (y - a[1]) * out[1]) < .03 && at > -.05 && at < long + .05
    })) step = far, way = out
  }
  return step ? moved(wall, way, step) : wall
}

const flatOf = ({ corners }) => {
  const [a, b] = corners.map(({ p }) => p), long = Math.hypot(b[0] - a[0], b[1] - a[1]), heights = corners.map(({ p }) => p[2])
  return { a, long, along: [(b[0] - a[0]) / long, (b[1] - a[1]) / long], foot: Math.min(...heights), top: Math.max(...heights) }
}

/** The same within one building: a tower drawn over the wall of its own foot. */
export function apart(walls) {
  const fronts = walls.filter(({ kind }) => kind === 19)
  if (fronts.length < 2) return walls
  // A dome from the laser scan has thousands of them, so each is held only against those that run its way: within .999 is less than one of 90 parts of a turn.
  const flats = fronts.map((wall, index) => ({ ...flatOf(wall), index })), result = new Map(), ways = Array.from({ length: 90 }, () => []), part = ({ along }) => Math.floor((Math.atan2(along[1], along[0]) / Math.PI + 1) * 45)
  for (const flat of flats) if (flat.long) ways[part(flat) % 90].push(flat)
  for (const low of flats) {
    const wall = fronts[low.index]
    let step = 0
    if (low.long) for (const near of [89, 90, 91]) for (const high of ways[(part(low) + near) % 90]) {
      if (high === low || high.top < low.top || high.top === low.top && high.index > low.index) continue
      if (low.along[0] * high.along[0] + low.along[1] * high.along[1] < .999 || Math.min(low.top, high.top) - Math.max(low.foot, high.foot) < .3) continue
      const ends = [0, low.long].map(t => [low.a[0] + low.along[0] * t - high.a[0], low.a[1] + low.along[1] * t - high.a[1]])
      const before = Math.max(...ends.map(([x, y]) => x * high.along[1] - y * high.along[0])), at = ends.map(([x, y]) => x * high.along[0] + y * high.along[1])
      if (before > -APART && before <= NEARLY && Math.min(high.long, at[1]) - Math.max(0, at[0]) > .5) step = Math.max(step, before + APART)
    }
    if (step) result.set(wall, moved(wall, [low.along[1], -low.along[0]], step))
  }
  return result.size ? walls.map(wall => result.get(wall) ?? wall) : walls
}
