// Drives and paths of American homes where the photograph doesn't show them: as builders lay them. A drive leaves the house square and runs straight to the
// street, and a path leads from the front door to the drive. Only old or narrow lots have a walk from the door down to the street.
const AMERICAN = new Set(['america', 'south'])
const wrap = value => (value % 1 + 1) % 1

/** Where a straight drive from here ends at the edge of the road, or undefined where the wall doesn't look at it. */
export function straightTo({ at, half, round }, centre, start, normal) {
  if (round) {
    // Around the end of a street the drives run towards its middle, more or less.
    const far = (round.p[0] - start[0]) * normal[0] + (round.p[1] - start[1]) * normal[1], aside = Math.abs((round.p[0] - start[0]) * normal[1] - (round.p[1] - start[1]) * normal[0])
    const reach = far - Math.sqrt(Math.max(0, round.r ** 2 - aside ** 2))
    return aside < round.r * .8 && reach > 2 && reach < 150 ? [start[0] + normal[0] * reach, start[1] + normal[1] * reach] : undefined
  }
  const away = Math.hypot(at[0] - centre[0], at[1] - centre[1]) || 1, road = [(at[0] - centre[0]) / away, (at[1] - centre[1]) / away], facing = normal[0] * road[0] + normal[1] * road[1]
  if (facing < .7) return undefined
  const reach = ((at[0] - start[0]) * road[0] + (at[1] - start[1]) * road[1] - half) / facing
  return reach > 2 && reach < 150 ? [start[0] + normal[0] * reach, start[1] + normal[1] * reach] : undefined
}

/** Does the door of this home have a walk of its own down to the street? */
export function walksToStreet({ style, year, seed }, distance) {
  if (!AMERICAN.has(style)) return true
  return year < 1948 || distance < 13 || wrap(seed * 389.7) < .12
}

/**
 * Where a home without a garage keeps its car: { start, width }, the start of a drive along `normal`, the way its front looks. In front of the carport if the scan
 * shows one, else beside the lower end of the house. line: [a, b], the front wall.
 */
export function driveBeside({ style, kind, year, house, seed, area }, ring, [a, b], normal) {
  if (kind !== 'house' || !AMERICAN.has(style) || year < 1925 || area < 70) return undefined
  const wide = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide], put = (s, t) => [a[0] + dir[0] * s + normal[0] * t, a[1] + dir[1] * s + normal[1] * t]
  const along = p => (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1], ahead = p => (p[0] - a[0]) * normal[0] + (p[1] - a[1]) * normal[1]
  for (const { floor, wide, deep } of house?.porches ?? []) {
    if (deep < 2.6 || wide < 4.4) continue
    const s = floor.map(along), t = floor.map(ahead)
    if (Math.max(...t) < -4) continue
    return { start: put((Math.min(...s) + Math.max(...s)) / 2, Math.max(...t) - .2), width: Math.min(5.4, Math.max(2.9, Math.max(...s) - Math.min(...s) - .6)), carport: true }
  }
  const s = ring.map(along), low = Math.min(...s), high = Math.max(...s)
  let end = wrap(seed * 171.3) < .5 ? -1 : 1
  if (house) {
    // The side without bedrooms is the lower one.
    const tops = [0, 0], sizes = [0, 0]
    for (const { at, top, wide } of house.walls) { const k = along(at) > (low + high) / 2 ? 1 : 0; tops[k] += top * wide; sizes[k] += wide }
    if (Math.abs(tops[0] / sizes[0] - tops[1] / sizes[1]) > .4) end = tops[0] / sizes[0] < tops[1] / sizes[1] ? -1 : 1
  }
  return { start: put(end < 0 ? low - 2 : high + 2, -3), width: 3 }
}

/** The path from the door to the drive, as corners: out of the door, then along the house. */
export function pathToDrive(door, normal, drive, width) {
  const dir = [-normal[1], normal[0]], side = (drive[0] - door[0]) * dir[0] + (drive[1] - door[1]) * dir[1], long = Math.abs(side) - width / 2
  if (long < .6 || long > 26) return undefined
  const turn = [door[0] + normal[0] * .9, door[1] + normal[1] * .9], way = Math.sign(side)
  return [door, turn, [turn[0] + dir[0] * way * long, turn[1] + dir[1] * way * long]]
}

/**
 * Where the front door stands that a walk leads to: { side, at }, the index of the wall and how many metres along it. Nothing where that is the garage door.
 * ring: corners in metres. walk: { at: its end at the house, foot: at the street }. garage: { side, from, to } along its wall.
 */
export function doorAtWalk(ring, { at, foot }, garage) {
  const long = Math.hypot(at[0] - foot[0], at[1] - foot[1]), dir = [(at[0] - foot[0]) / long, (at[1] - foot[1]) / long]
  let best
  ring.forEach((a, side) => {
    const b = ring[(side + 1) % ring.length], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), along = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide], across = dir[0] * along[1] - dir[1] * along[0]
    // Into a corner, or along a wall, leads no walk.
    if (wide < 2 || Math.abs(across) < .7) return
    const x = a[0] - foot[0], y = a[1] - foot[1], far = (x * along[1] - y * along[0]) / across, spot = (x * dir[1] - y * dir[0]) / across
    if (far > 0 && far < long + 12 && spot > -.6 && spot < wide + .6 && !(far > best?.far)) best = { side, far, at: Math.max(1, Math.min(wide - 1, spot)), wide }
  })
  if (!best || garage?.side === best.side && (best.wide - garage.to + garage.from <= 3.2 || best.at > garage.from - .6 && best.at < garage.to + .6)) return undefined
  return { side: best.side, at: best.at }
}
