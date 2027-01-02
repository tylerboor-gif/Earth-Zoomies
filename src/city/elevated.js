// Railways that run above the street, such as the Chicago "L": a deck on columns, its tracks, and the
// stations that stand on it. Maps draw each track as a line, and a station as a roof on level 1 to 3.
import { mainAngle } from './roofs.js'

const SHINY = 6, METAL = 3, TRACK = 4
// Tops of the deck and of a platform, in metres above the street.
const DECK = 6.4, PLATFORM = DECK + 1.05, ROOF = PLATFORM + 3.3
const HALF = 2.1, DEPTH = .95, PIECE = 14, BESIDE = 6.5, CLEAR = 1.75
const STEEL = [92, 84, 74], STONE = [150, 146, 138], BOARDS = [138, 128, 112]
const STATION_KINDS = new Set(['shelter', 'transportation', 'train_station', 'roof'])

const mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** The tracks above the street, cut into short straight pieces in metres. */
export function readTracks(layer, toMetres, extent) {
  const pieces = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { class: kind, brunnel, layer: level } = feature.properties
    if (feature.type !== 2 || kind !== 'transit' || brunnel !== 'bridge' || level < 1) continue
    for (const line of feature.loadGeometry()) {
      const points = line.map(({ x, y }) => toMetres(x * extent / layer.extent, y * extent / layer.extent))
      let travel = 0
      for (let k = 1; k < points.length; k++) {
        const a = points[k - 1], b = points[k], length = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (length < .2) continue
        const count = Math.ceil(length / PIECE), dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
        for (let n = 0; n < count; n++) pieces.push({ a: mix2(a, b, n / count), b: mix2(a, b, (n + 1) / count), dir, from: travel + length * n / count, size: length / count })
        travel += length
      }
    }
  }
  return pieces
}

const toSide = ([ax, ay], [bx, by], x, y) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y) }
const inside = (ring, x, y) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > y !== ring[j][1] > y && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit; return hit }

// How far beside the track of the map the bridge of a photograph may lie, and how wide one is at most on average.
const ASIDE = 7, SLENDER = 17
/** Whether tracks run along a long and narrow outline, over most of its length. */
function isBridge(ring, pieces) {
  const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], long = Math.hypot(x1 - x0, y1 - y0)
  let area = 0
  ring.forEach(([x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; area += (x * v - u * y) / 2 })
  if (long < 40 || Math.abs(area) / long > SLENDER) return false
  let along = 0
  for (const { a, b, size } of pieces) { const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; if (x > x0 - ASIDE && x < x1 + ASIDE && y > y0 - ASIDE && y < y1 + ASIDE && (inside(ring, x, y) || ring.some((p, i) => toSide(p, ring[(i + 1) % ring.length], x, y) < ASIDE))) along += size }
  return along > long * .6
}

/** Takes the station roofs that belong on the tracks out of the list of buildings. */
export function takeStations(whole, pieces) {
  if (!pieces.length) return []
  const stations = []
  for (let i = whole.length - 1; i >= 0; i--) {
    const { level, area, type, metres: [ring] } = whole[i]
    // Somebody took the bridge itself for a building, seen from above.
    if (!type && !level && isBridge(ring, pieces)) { whole.splice(i, 1); continue }
    if (!(level >= 2) && !(level >= 1 && type === 'shelter') || area > 4000 || type && !STATION_KINDS.has(type)) continue
    const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length, y = ring.reduce((sum, p) => sum + p[1], 0) / ring.length
    let near
    for (const { a, b, dir } of pieces) {
      const gap = Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y)
      if (gap < (near?.gap ?? 16)) near = { gap, dir }
    }
    if (!near) continue
    whole.splice(i, 1)
    // The smallest ones are huts and lifts on the platform, too small to matter from the street.
    if (area < 40) continue
    const angle = mainAngle(ring), c = Math.cos(angle), s = Math.sin(angle), us = ring.map(p => p[0] * c + p[1] * s), vs = ring.map(p => p[1] * c - p[0] * s)
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)], u = (u0 + u1) / 2, v = (v0 + v1) / 2
    const long = u1 - u0 >= v1 - v0
    const dir = long ? [c, s] : [-s, c], middle = [u * c - v * s, u * s + v * c], reach = Math.max(u1 - u0, v1 - v0) / 2, half = Math.min(u1 - u0, v1 - v0) / 2
    // One roof often covers both platforms and the tracks. The trains need their gap in the middle.
    let left = Infinity, right = -Infinity
    for (const { a, b } of pieces) {
      const dx = (a[0] + b[0]) / 2 - middle[0], dy = (a[1] + b[1]) / 2 - middle[1], across = dir[0] * dy - dir[1] * dx
      if (Math.abs(dx * dir[0] + dy * dir[1]) > reach || Math.abs(across) > half + CLEAR) continue
      left = Math.min(left, across - CLEAR)
      right = Math.max(right, across + CLEAR)
    }
    for (const [from, to] of left < right ? [[-half, left], [right, half]] : [[-half, half]]) {
      if (to - from < 1.4) continue
      const off = (from + to) / 2
      stations.push({ middle: [middle[0] - dir[1] * off, middle[1] + dir[0] * off], dir, long: reach, wide: (to - from) / 2 })
    }
  }
  return stations
}

function quad(mesh, points, normal, colour, coordinates, family = METAL) {
  const start = mesh.count
  mesh.family = family
  points.forEach((p, i) => mesh.vertex(p, ...coordinates[i], 1, 9, colour, normal, SHINY))
  mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  mesh.family = 0
}

/**
 * Decks, columns and stations. Returns what the player can touch: { ring, low, high } in metres.
 * place: { groundAt, own, steel, blocked } where blocked tells of a spot that a column must not take.
 */
export function buildElevated(mesh, pieces, stations, { groundAt, own, steel, blocked = () => false }) {
  const solids = [], colour = steel ? STEEL : STONE, cells = new Map(), CELL = 16
  const keyOf = (x, y) => Math.floor(x / CELL) * 8192 + Math.floor(y / CELL)
  for (const piece of pieces) {
    piece.middle = mix2(piece.a, piece.b, .5)
    const key = keyOf(...piece.middle)
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(piece)
  }
  // Another track right beside this one shares its columns.
  const beside = ({ middle: [x, y], dir }, side) => {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const { middle, dir: other } of cells.get(keyOf(x + i * CELL, y + j * CELL)) ?? []) {
      const dx = middle[0] - x, dy = middle[1] - y, across = (dir[0] * dy - dir[1] * dx) * side
      if (Math.abs(dir[0] * other[0] + dir[1] * other[1]) > .9 && across > 1.5 && across < BESIDE && Math.abs(dx * dir[0] + dy * dir[1]) < PIECE) return across
    }
    return 0
  }
  // Streets have dips that a railway does not follow.
  const level = (x, y) => (groundAt(x, y) * 2 + groundAt(x + 18, y) + groundAt(x - 18, y) + groundAt(x, y + 18) + groundAt(x, y - 18)) / 6
  mesh.anchor = [0, 0]
  mesh.sink = 0
  mesh.seed = .5
  for (const piece of pieces) {
    if (!own(piece.middle)) continue
    const { a, b, dir, from, size } = piece, n = [-dir[1], dir[0]]
    const top = [a, b].map(p => level(...p) + DECK)
    const gaps = [1, -1].map(side => beside(piece, side))
    // Where a second track runs close by, the two decks meet halfway.
    const reach = gaps.map(gap => gap ? Math.max(1.5, Math.min(gap / 2 + .02, 3.4)) : HALF)
    const at = (p, off, z) => [p[0] + n[0] * off, p[1] + n[1] * off, z]
    const [left, right] = [reach[0], -reach[1]]
    quad(mesh, [at(a, left, top[0]), at(a, right, top[0]), at(b, right, top[1]), at(b, left, top[1])], [0, 0, 1], [96, 84, 70],
      [[left, from], [right, from], [right, from + size], [left, from + size]], TRACK)
    quad(mesh, [at(a, left, top[0] - .3), at(a, right, top[0] - .3), at(b, right, top[1] - .3), at(b, left, top[1] - .3)], [0, 0, -1], colour.map(value => value * .8),
      [[left, from], [right, from], [right, from + size], [left, from + size]], steel ? TRACK : METAL)
    gaps.forEach((gap, k) => {
      if (gap) return
      const side = k ? -1 : 1, off = reach[k] * side, low = DEPTH
      quad(mesh, [at(a, off, top[0] - low), at(b, off, top[1] - low), at(b, off, top[1] + .22), at(a, off, top[0] + .22)], [n[0] * side, n[1] * side, 0], colour,
        [[from, 0], [from + size, 0], [from + size, 1.2], [from, 1.2]])
      const foot = at(a, off - side * .3, 0), ground = groundAt(foot[0], foot[1])
      if (size < 6 || blocked(foot[0], foot[1])) return
      const thick = steel ? .2 : .5
      mesh.box(foot, thick, thick, dir, ground - .3, top[0] - low + .1, colour)
      solids.push({ ring: rectangle(foot, dir, thick + .15, thick + .15), low: ground - 1, high: top[0] - low })
      // The beam from column to column under the tracks.
      const span = HALF * 2 + gaps[1 - k]
      mesh.upClose(() => mesh.box(at(a, off - side * span / 2, 0), .16, span / 2, dir, top[0] - low - .35, top[0] - .3, colour))
    })
    const half = (left - right) / 2, middle = at(piece.middle, (left + right) / 2, 0)
    solids.push({ ring: rectangle(middle, dir, size / 2, half), low: Math.min(...top) - DEPTH, high: Math.max(...top) })
  }
  for (const { middle, dir, long, wide } of stations) {
    if (!own(middle)) continue
    const base = level(...middle), n = [-dir[1], dir[0]]
    const spot = (along, across) => [middle[0] + dir[0] * along + n[0] * across, middle[1] + dir[1] * along + n[1] * across]
    mesh.box(middle, long + 1.5, wide, dir, base + PLATFORM - .5, base + PLATFORM, BOARDS)
    mesh.box(middle, long, wide + .15, dir, base + ROOF, base + ROOF + .28, steel ? [98, 112, 104] : [120, 124, 126])
    const under = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    for (const [z, l, w, tone] of [[PLATFORM - .5, long + 1.5, wide, colour], [ROOF, long, wide + .15, [176, 172, 160]]]) {
      quad(mesh, under.map(([i, j]) => [...spot(i * l, j * w), base + z]), [0, 0, -1], tone, under.map(([i, j]) => [i * l, j * w]))
    }
    const bays = Math.max(1, Math.round(long * 2 / 7))
    for (let k = 0; k <= bays; k++) for (const side of [-1, 1]) {
      const along = (k / bays - .5) * 2 * (long - .4), foot = spot(along, side * (wide - .35))
      mesh.box(foot, .09, .09, dir, base + PLATFORM, base + ROOF, steel ? [74, 88, 80] : STONE)
      if (k % 2 || blocked(...foot)) continue
      const ground = groundAt(...foot)
      mesh.box(foot, .17, .17, dir, ground - .3, base + PLATFORM - .5, colour)
      solids.push({ ring: rectangle(foot, dir, .3, .3), low: ground - 1, high: base + PLATFORM - .5 })
    }
    mesh.upClose(() => {
      // Benches down the middle, and lamps under the roof.
      for (let along = -long + 4; along < long - 3; along += 9) {
        mesh.box(spot(along, 0), .9, .24, dir, base + PLATFORM + .4, base + PLATFORM + .47, [124, 90, 58])
        mesh.box(spot(along, 0), .9, .03, dir, base + PLATFORM + .47, base + PLATFORM + .9, [124, 90, 58])
        mesh.box(spot(along + 4, 0), .7, .1, dir, base + ROOF - .16, base + ROOF, [250, 244, 222])
      }
    })
    solids.push({ ring: rectangle(middle, dir, long + 1.5, wide), low: base + PLATFORM - .5, high: base + PLATFORM },
      { ring: rectangle(middle, dir, long, wide + .15), low: base + ROOF, high: base + ROOF + .28 })
  }
  return solids
}

/** The four corners of an upright box, as box() of the mesh takes it. */
export function rectangle([x, y], [dx, dy], along, across) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + dx * along * i - dy * across * j, y + dy * along * i + dx * across * j])
}
