// Sheds, garages and homes that stand in the laser scan and on no map. What a beam meets on a roof lies on
// one slope or two, within right angles. A bush and a tree have neither.

// Two vans beside each other and the longest camper, in metres, how much of them lies on a drive, and how far from its end at the house.
const VANS = [6, 9.5], ON = .2, ENDS = 1.5
const CELL = .6
// Metres: the lowest and the highest roof, and how far from what the map has.
const LOW = 1.55, HIGH = 11, APART = .8, BESIDE = 1.25
// Square metres.
const LEAST = 4, MOST = 420
// How far a point may lie off its slope, metres, and how steep that is at most.
const OFF = .1, STEEP = 1.35

export function inside(ring, x, y) {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j]
    if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) odd = !odd
  }
  return odd
}

function toLine([ax, ay], [bx, by], x, y) {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(ax + dx * t - x, ay + dy * t - y)
}

/** The smallest box around points: { angle, r: [x0, y0, x1, y1] in its own directions, size }. One point in thirty may stick out on each side. */
export function boxOf(points) {
  const skip = Math.floor(points.length / 30), us = new Float64Array(points.length), vs = new Float64Array(points.length)
  let best
  for (let k = 0; k < 45; k++) {
    const angle = k * Math.PI / 90, c = Math.cos(angle), s = Math.sin(angle)
    points.forEach(([x, y], i) => { us[i] = x * c + y * s; vs[i] = y * c - x * s })
    us.sort()
    vs.sort()
    const r = [us[skip], vs[skip], us[us.length - 1 - skip], vs[vs.length - 1 - skip]], size = (r[2] - r[0]) * (r[3] - r[1])
    if (!best || size < best.size) best = { angle, r, size }
  }
  return best
}

const cornersOf = ({ angle, r: [x0, y0, x1, y1] }) => { const c = Math.cos(angle), s = Math.sin(angle); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([u, v]) => [u * c - v * s, u * s + v * c]) }

/** The slope that most points lie on: which ones do. */
function slopeThrough(points) {
  let best = [], seed = 1
  const luck = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = () => points[Math.floor(luck() * points.length)]
  for (let go = 0; go < 70; go++) {
    const p = pick(), q = pick(), r = pick(), ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2], det = ax * by - ay * bx
    if (Math.abs(det) < .5) continue
    const a = (az * by - bz * ay) / det, b = (bz * ax - az * bx) / det
    if (Math.hypot(a, b) > STEEP) continue
    const on = points.filter(([x, y, z]) => Math.abs(z - p[2] - a * (x - p[0]) - b * (y - p[1])) < OFF)
    if (on.length > best.length) { best = on; best.steep = Math.hypot(a, b) }
  }
  return best
}

/** What a group of points looks like. */
function looksOf(points, dense) {
  const box = boxOf(points), [short, long] = [box.r[2] - box.r[0], box.r[3] - box.r[1]].sort((a, b) => a - b), cells = new Set(points.map(([x, y]) => `${Math.floor(x / .8)},${Math.floor(y / .8)}`))
  const one = slopeThrough(points), rest = points.filter(point => !one.includes(point)), two = rest.length > 5 ? slopeThrough(rest) : []
  const heights = points.map(([, , z]) => z).sort((a, b) => a - b), at = share => heights[Math.floor((heights.length - 1) * share)]
  // How evenly the box is filled, its corners too: a round crown leaves those out.
  const c = Math.cos(box.angle), s = Math.sin(box.angle), [x0, y0, x1, y1] = box.r, corner = .2
  let corners = 0
  for (const [x, y] of points) { const u = (x * c + y * s - x0) / (x1 - x0), v = (y * c - x * s - y0) / (y1 - y0); if (Math.min(u, 1 - u) < corner && Math.min(v, 1 - v) < corner && u > -.02 && u < 1.02 && v > -.02 && v < 1.02) corners++ }
  return { ring: cornersOf(box), box, short, long, area: box.size, count: points.length, dense: points.length / Math.max(1, box.size) / dense, on: (one.length + two.length) / points.length, first: one.length / points.length, steep: one.steep ?? 9, corners: corners / points.length / (4 * corner * corner), low: at(.1), tall: at(.96), cells: cells.size }
}

/**
 * Roofs that no outline covers: [{ ring, tall, … }] in metres of the scan. fences: what fencesIn() found.
 * points: { east, north, kind }, above: their heights over the ground, homes: the outlines of the map.
 */
export function unmapped({ east, north, kind }, above, homes, fences, reach, all = false) {
  const side = Math.ceil(reach * 2 / CELL), cells = new Map(), near = homes.filter(ring => Math.abs(ring[0][0]) < reach + 40 && Math.abs(ring[0][1]) < reach + 40), TILE = 12, around = new Map()
  const index = (from, to, what, which) => { for (let y = Math.floor((from[1] - 1) / TILE); y <= Math.floor((to[1] + 1) / TILE); y++) for (let x = Math.floor((from[0] - 1) / TILE); x <= Math.floor((to[0] + 1) / TILE); x++) { const key = x * 4096 + y; if (!around.has(key)) around.set(key, { homes: [], fences: [] }); around.get(key)[which].push(what) } }
  for (const ring of near) index([Math.min(...ring.map(([x]) => x)), Math.min(...ring.map(([, y]) => y))], [Math.max(...ring.map(([x]) => x)), Math.max(...ring.map(([, y]) => y))], ring, 'homes')
  for (const { a, b } of fences) index([Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])], [a, b], 'fences')
  let ground = 0, inner = 0
  for (let i = 0; i < above.length; i++) {
    const x = east[i], y = north[i], z = above[i]
    if (!(Math.abs(x) < reach && Math.abs(y) < reach)) continue
    if (Math.hypot(x, y) < 90) inner++
    if (kind[i] === 2 || z < LOW || z > HIGH) { ground++; continue }
    const here = around.get(Math.floor(x / TILE) * 4096 + Math.floor(y / TILE))
    if (here && (here.homes.some(ring => inside(ring, x, y) || ring.some((point, k) => toLine(point, ring[(k + 1) % ring.length], x, y) < APART)) || z < 2.3 && here.fences.some(([a, b]) => toLine(a, b, x, y) < .4))) continue
    const k = Math.floor((y + reach) / CELL) * side + Math.floor((x + reach) / CELL), list = cells.get(k)
    if (list) list.push([x, y, z])
    else cells.set(k, [[x, y, z]])
  }
  const dense = inner / (Math.PI * 90 * 90), found = [], seen = new Set()
  for (const first of cells.keys()) {
    if (seen.has(first)) continue
    const group = [first]
    seen.add(first)
    for (const k of group) for (const d of [-1, 1, -side, side, -side - 1, -side + 1, side - 1, side + 1]) if (cells.has(k + d) && !seen.has(k + d)) { seen.add(k + d); group.push(k + d) }
    if (group.length * CELL * CELL < LEAST * .5 || group.length * CELL * CELL > MOST) continue
    const points = group.flatMap(k => cells.get(k))
    if (points.length < 12) continue
    const looks = looksOf(points, dense)
    if (looks.area < LEAST || looks.area > MOST) continue
    // What touches a house of the map belongs to it: the edge of its roof, or its porch.
    const { ring } = looks, marks = ring.flatMap(([x, y], k) => { const [p, q] = ring[(k + 1) % 4]; return [[x, y], [(x + p) / 2, (y + q) / 2]] })
    if (near.some(home => home.some((point, k) => marks.some(([x, y]) => toLine(point, home[(k + 1) % home.length], x, y) < BESIDE)))) continue
    if (all || isRoof(looks)) found.push(looks)
  }
  return found
}

/** Whether a group of points is a roof, and none of a car, a van or a camper. */
function isRoof({ short, long, on, first, steep, dense, corners, tall }) {
  if (short < 2 || on < .8 || dense < .55 || corners < .6 || tall < 1.9) return false
  // Neither a pole with its lamp nor a trailer.
  if (tall > 1 + short * 1.25 || short < 3.2 && long > short * 2.6) return false
  const level = first > .6 && steep < .14
  return !(short < 2.35 && long > 3.7 && long < 6.8 && tall < 2.35) && !(short < 2.95 && long > 4.6 && level && tall < 4.4)
}

/**
 * Whether what looks like a shed is a van or a camper that stood on a drive that day, or two side by side: a part of it lies on the drive, between the house and the street, where nobody builds.
 * A garage stands where its drive ends. ring: its four corners. lines: [{ points: from the house to the street, half: half as wide }], all in metres.
 */
export function onDrive(ring, lines) {
  const sides = [0, 1].map(k => Math.hypot(ring[k][0] - ring[k + 1][0], ring[k][1] - ring[k + 1][1]))
  if (Math.min(...sides) > VANS[0] || Math.max(...sides) > VANS[1]) return false
  return lines.some(({ points, half }) => {
    let on = 0
    for (let i = 0; i < 25; i++) {
      const s = (i % 5 + .5) / 5, t = (Math.floor(i / 5) + .5) / 5, [x, y] = [0, 1].map(k => ring[0][k] + (ring[1][k] - ring[0][k]) * s + (ring[3][k] - ring[0][k]) * t)
      let gone = 0
      for (let j = 1; j < points.length; j++) {
        const [a, b] = [points[j - 1], points[j]], far = Math.hypot(b[0] - a[0], b[1] - a[1]), along = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / (far || 1)
        if (along >= 0 && along <= far && gone + along > ENDS && toLine(a, b, x, y) < half) { on++; break }
        gone += far
      }
    }
    return on > 25 * ON
  })
}
