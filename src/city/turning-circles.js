// The round ends of suburban streets. The map knows only the line of a street, and that line ends in the middle of the circle.
// Measured on aerial photographs of 90 dead ends in North Carolina, Ohio and Pennsylvania: among homes that stand around the end the circle is there,
// nearly always with 12 m to the curb's far side. Streets that just stop, lanes between rows of town houses and old hillside streets have none.

/** Styles of identify.js where such streets are common. */
export const AMERICA = ['america', 'south', 'southwest']
const WIDE = 12, LEAST = 7.5
// Metres from the middle of the circle to the nearest home, how far homes count, how many there have to be, and the widest gap between them in degrees.
const CLOSEST = 14.5, AROUND = 34, HOMES = 3, GAP = 130, FAR = 18.5, WIDER = 175
// Square metres. Sheds count for nothing, and around a circle stand houses, no rows of homes or shops.
const SHED = 55, ROW = 400, LARGE = 700
// Older streets end without one.
const SINCE = 1950

const distance = ([x, y], a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y)
}

/**
 * How wide the circle around a street's end is, in metres from its middle, or undefined where there is none.
 * end: { p, back: [x, y] any spot the street comes from }. homes: [{ ring, area, year }], any that could be near, in metres.
 */
export function circleAt({ p, back }, homes) {
  const from = Math.atan2(back[1] - p[1], back[0] - p[0]), near = []
  for (const { ring, area, year } of homes) {
    if (area < SHED || Math.abs(ring[0][0] - p[0]) > 90 || Math.abs(ring[0][1] - p[1]) > 90) continue
    const away = ring.reduce((least, a, i) => Math.min(least, distance(p, a, ring[(i + 1) % ring.length])), Infinity)
    if (away > AROUND) continue
    const [x, y] = [0, 1].map(k => ring.reduce((sum, a) => sum + a[k], 0) / ring.length - p[k])
    near.push({ away, area, year, turn: ((Math.atan2(y, x) - from) * 180 / Math.PI + 720) % 360 })
  }
  if (near.length < HOMES) return undefined
  const middle = list => list.sort((a, b) => a - b)[list.length >> 1], closest = Math.min(...near.map(({ away }) => away)), turns = [0, ...near.map(({ turn }) => turn).sort((a, b) => a - b), 360]
  const gap = Math.max(...turns.slice(1).map((turn, i) => turn - turns[i])), years = near.map(({ year }) => year).filter(Boolean)
  if (closest < CLOSEST || gap > (closest < FAR ? GAP : WIDER) || middle(near.map(({ area }) => area)) > (closest < FAR ? ROW : LARGE) || years.length && middle(years) < SINCE) return undefined
  return Math.max(LEAST, Math.min(WIDE, closest - 4))
}

/** Only such streets have them, and none of these may go on from the end. Footpaths and drives may. */
const ENDS = ['minor', 'tertiary'], GOES_ON = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'busway', 'raceway', 'track']

/**
 * The circles of one tile: [{ p: [x, y], r }] in metres.
 * layer: the streets of the vector tile. place(x, y): metres for a spot from 0 to 1 across and down. homes: see circleAt().
 */
export function turningCircles(layer, place, homes) {
  const size = layer?.extent, lines = [], count = new Map(), found = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { class: kind, brunnel, surface } = feature.properties
    if (feature.type !== 2 || !GOES_ON.includes(kind) || brunnel === 'tunnel') continue
    for (const line of feature.loadGeometry()) if (line.length > 1) {
      lines.push({ line, ends: ENDS.includes(kind) && !brunnel && !['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(surface), box: [0, 1].map(k => line.reduce(([low, high], p) => [Math.min(low, k ? p.y : p.x), Math.max(high, k ? p.y : p.x)], [Infinity, -Infinity])) })
      line.forEach((p, k) => count.set(p.x * 65536 + p.y, (count.get(p.x * 65536 + p.y) ?? 0) + (k && k < line.length - 1 ? 2 : 1)))
    }
  }
  const rim = size / 120
  for (const { line, ends } of lines) if (ends) for (const [end, next] of [[line[0], line[1]], [line.at(-1), line.at(-2)]]) {
    // Beyond the tile's edge lines are cut off, which is no end.
    if (count.get(end.x * 65536 + end.y) !== 1 || end.x < -rim || end.y < -rim || end.x > size + rim || end.y > size + rim) continue
    // A street may also end on another one between two of its corners.
    const near = 1.5 * size / 2400
    if (lines.some(({ line: other, box: [[left, right], [top, bottom]] }) => other !== line && end.x > left - near && end.x < right + near && end.y > top - near && end.y < bottom + near
      && other.some((b, k) => k && distance([end.x, end.y], [other[k - 1].x, other[k - 1].y], [b.x, b.y]) < near))) continue
    const p = place(end.x / size, end.y / size), r = circleAt({ p, back: place(next.x / size, next.y / size) }, homes)
    if (r) found.push({ p, r })
  }
  return found
}

/**
 * The curb of a circle with the two round corners where its street comes in, in order around the middle.
 * street: { way: the direction it goes from the middle, half, clear: metres along which it runs straight }.
 * Returns { ring: [[x, y], ...], out: for each of them the way out of the street, mouth: how far along the street it begins }.
 */
export function circleCurb({ p, r }, { way, half, clear }) {
  const left = [-way[1], way[0]], at = (along, side) => [p[0] + way[0] * along + left[0] * side, p[1] + way[1] * along + left[1] * side]
  const along = bend => Math.sqrt(Math.max(0, (r + bend) ** 2 - (half + bend) ** 2)), bend = [10, 7, 5, 3, 1.5, 0].find(value => along(value) < clear) ?? 0
  const mouth = along(bend), hub = [mouth, half + bend], corner = [], from = -Math.PI / 2, to = Math.atan2(-hub[1], -hub[0]), steps = bend ? Math.max(2, Math.ceil(bend * (from - to) / 1.2)) : 0
  // One corner from the street to the circle, as metres along the street and to its left. The other one is its mirror.
  for (let k = 0; k < steps; k++) { const turn = from + (to - from) * k / steps, x = Math.cos(turn), y = Math.sin(turn); corner.push([hub[0] + x * bend, hub[1] + y * bend, x, y]) }
  const begin = Math.atan2(hub[1], hub[0]), sweep = 2 * (Math.PI - begin), parts = Math.ceil(r * sweep / 1.6), round = Array.from({ length: parts + 1 }, (_, k) => { const turn = begin + sweep * k / parts, x = Math.cos(turn), y = Math.sin(turn); return [x * r, y * r, x, y] })
  const all = [...corner, ...round, ...corner.toReversed().map(([x, y, i, j]) => [x, -y, i, -j])]
  return { mouth, ring: all.map(([x, y]) => at(x, y)), out: all.map(([, , i, j], k) => { const sign = k < corner.length || k >= corner.length + round.length ? -1 : 1, x = i * sign, y = j * sign; return [way[0] * x + left[0] * y, way[1] * x + left[1] * y] }) }
}
