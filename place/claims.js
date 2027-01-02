import { ZOOM } from './load.js'

// Pieces of the Earth that another part of the game builds by itself. Nothing of ours stands there, and where that part lays ground of
// its own, ours is cut away too. See UZoomiesStage::Claim.
let claims = []
// How far a border reaches into the tiles beside it, in tiles: about 150 m, and edge.js bends the ground for 80. ZoomiesPlaces.cpp counts with the same number.
const NEAR = .08

/** list: { corners: [[lon, lat], ...], ground, edge } with edge: [[lon, lat, metres above the sea], ...] along the sides where its ground ends, if it tells.
 * Answers with a question: does any claim that has come, gone or changed touch this tile? */
export function setClaims(list) {
  const across = 2 ** ZOOM, old = claims
  claims = list.filter(({ corners }) => corners?.length > 2).map(({ corners, ground, edge }) => {
    const inTiles = ([lon, lat]) => [(lon + 180) / 360 * across, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * across], ring = corners.map(inTiles), xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y)
    const line = ground && edge?.length > 1 ? edge.map(point => [...inTiles(point), point[2]]) : undefined
    return { text: JSON.stringify([corners, Boolean(ground), edge ?? []]), ring, edge: line, gentle: line && gentle(line, 40075017 / across * Math.cos(edge[0][1] * Math.PI / 180)), ground: Boolean(ground), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
  })
  const lacks = (all, { text }) => !all.some(one => one.text === text), changed = [...old.filter(one => lacks(claims, one)), ...claims.filter(one => lacks(old, one))]
  return ({ x, y }) => changed.some(({ box }) => box[0] - NEAR < x + 1 && box[2] + NEAR > x && box[1] - NEAR < y + 1 && box[3] + NEAR > y)
}

/** Whether a spot of this tile, in metres east and north of its middle, belongs to someone else. Nothing if none of it does. */
export function claimed({ x, y, wide, deep, ground = false }) {
  const here = claims.filter(({ box, ground: own }) => (own || !ground) && box[0] < x + 1 && box[2] > x && box[1] < y + 1 && box[3] > y)
  if (!here.length) return undefined
  return (east, north) => {
    const px = x + east / wide + .5, py = y + .5 - north / deep
    return here.some(({ ring, box }) => {
      if (px < box[0] || px > box[2] || py < box[1] || py > box[3]) return false
      let inside = false
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[j]
        if (ay > py !== by > py && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside
      }
      return inside
    })
  }
}

// Points of an edge that are further apart than this, in metres, belong to two different sides.
const GAP = 24
// The line without its kerbs and ditches, which are no wider than this to both sides, in metres, and how far apart its points are then.
const SOFT = 14, STRIDE = 8
/** The same line for what reaches far into our land: a street that lies a hand deeper shall not become a valley. line: in tiles, metre: how many make one tile. */
function gentle(line, metre) {
  const runs = [[line[0]]], made = [], long = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * metre
  for (let i = 1; i < line.length; i++) long(line[i - 1], line[i]) > GAP ? runs.push([line[i]]) : runs.at(-1).push(line[i])
  for (const run of runs) {
    const along = [0]
    for (let i = 1; i < run.length; i++) along.push(along[i - 1] + long(run[i - 1], run[i]))
    const all = along.at(-1), turns = (i, [px, py], [qx, qy], [rx, ry]) => Math.abs((qx - px) * (ry - qy) - (qy - py) * (rx - qx)) > .05 * Math.hypot(qx - px, qy - py) * Math.hypot(rx - qx, ry - qy)
    const at = spot => {
      let low = 0, high = along.length - 1
      while (high - low > 1) { const middle = low + high >> 1; along[middle] > spot ? high = middle : low = middle }
      const t = high > low ? Math.max(0, Math.min(1, (spot - along[low]) / (along[high] - along[low] || 1))) : 0
      return run[low].map((value, k) => value + (run[high][k] - value) * t)
    }
    const spots = Array.from({ length: Math.ceil(all / STRIDE) + 1 }, (_, i) => Math.min(all, i * STRIDE))
    for (let i = 1; i < run.length - 1; i++) if (turns(i, run[i - 1], run[i], run[i + 1])) spots.push(along[i])
    for (const spot of spots.sort((a, b) => a - b)) {
      // As far to one side as to the other, or the ends would hang.
      const reach = Math.min(SOFT, spot, all - spot)
      let sum = 0, count = 0
      for (let o = -Math.floor(reach); o <= reach; o++) sum += at(spot + o)[2], count++
      made.push([...at(spot).slice(0, 2), sum / count])
    }
  }
  return made
}
/** The pieces of the edges around a tile, each as its two ends: metres east and north of the middle of the tile, and above the sea. softly: without kerbs and ditches. */
export function edgesOf({ x, y, wide, deep }, margin, softly = false) {
  const lines = []
  for (const { edge: exact, gentle } of claims) for (const edge of [softly ? gentle : exact]) for (let i = 1, before; i < (edge?.length ?? 0); i++) {
    const place = ([u, v, up]) => [(u - x - .5) * wide, (y + .5 - v) * deep, up], a = before ?? place(edge[i - 1]), b = before = place(edge[i])
    if (Math.max(Math.min(Math.abs(a[0]), Math.abs(b[0])) - wide / 2, Math.min(Math.abs(a[1]), Math.abs(b[1])) - deep / 2) > margin || Math.hypot(a[0] - b[0], a[1] - b[1]) > GAP) continue
    lines.push([a, b])
  }
  return lines
}

const FINEST = 1.5, PARTS = [['position', 3], ['uv', 2], ['more', 2], ['normal', 3], ['colour', 4]]
/**
 * A mesh without what lies on claimed land. Triangles across the border are split until they are about a metre long, and those end right
 * on it. With a depth, the mesh goes down that far there: the other side's ground may lie lower, and nobody should look below ours.
 */
export function without(mesh, holds, depth = 0) {
  if (!holds || !mesh.indices.length) return mesh
  const { position, indices } = mesh, from = position.length / 3, lists = Object.fromEntries(PARTS.filter(([name]) => mesh[name]).map(([name]) => [name, []])), middles = new Map(), crossings = new Map(), lowered = new Map(), kept = [], sections = []
  let next = from
  const at = i => i < from ? [position[i * 3], position[i * 3 + 1]] : [lists.position[(i - from) * 3], lists.position[(i - from) * 3 + 1]]
  const between = (known, a, b, share) => {
    if (a > b) [a, b] = [b, a]
    const key = a * 0x4000000 + b
    let i = known.get(key)
    if (i === undefined) {
      known.set(key, i = next++)
      const t = share(a, b)
      for (const [name, size] of PARTS) if (mesh[name]) for (let k = 0; k < size; k++) {
        const value = one => one < from ? mesh[name][one * size + k] : lists[name][(one - from) * size + k]
        lists[name].push(value(a) + (value(b) - value(a)) * t)
      }
    }
    return i
  }
  const middle = (a, b) => between(middles, a, b, () => .5)
  // Where an edge with one end on claimed land crosses the border, to the millimetre.
  const crossing = (a, b) => between(crossings, a, b, (a, b) => {
    const p = at(a), q = at(b), own = holds(...p)
    let low = 0, high = 1
    for (let i = 0; i < 12; i++) {
      const t = (low + high) / 2
      if (holds(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) === own) low = t
      else high = t
    }
    return (low + high) / 2
  })
  const below = i => between(lowered, i, i, () => 0)
  const wall = (a, b) => {
    if (!depth) return
    const [c, d] = [a, b].map(i => {
      const known = lowered.size, low = below(i)
      if (lowered.size > known) lists.position[(low - from) * 3 + 2] -= depth
      return low
    })
    kept.push(c, d, b, c, b, a)
  }
  const trim = (a, b, c) => {
    const states = [a, b, c].map(i => holds(...at(i))), odd = states.findIndex((state, i) => state !== states[(i + 1) % 3] && state !== states[(i + 2) % 3])
    if (odd < 0) return holds(...[0, 1].map(k => (at(a)[k] + at(b)[k] + at(c)[k]) / 3)) || kept.push(a, b, c)
    const [one, two, three] = [a, b, c, a, b].slice(odd), p = crossing(one, two), q = crossing(one, three)
    if (states[odd]) kept.push(p, two, three, p, three, q), wall(q, p)
    else kept.push(one, p, q), wall(p, q)
  }
  const cut = (a, b, c) => {
    const p = at(a), q = at(b), r = at(c), ab = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], bc = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2], ca = [(r[0] + p[0]) / 2, (r[1] + p[1]) / 2], centre = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3]
    const own = holds(...centre)
    if ([p, q, r, ab, bc, ca].every(spot => holds(...spot) === own)) return own || kept.push(a, b, c)
    const [x, y, z] = [Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(q[0] - r[0], q[1] - r[1]), Math.hypot(r[0] - p[0], r[1] - p[1])], most = Math.max(x, y, z)
    if (most < FINEST) return trim(a, b, c)
    // Always across the longest side, so that slivers stay few.
    if (most === x) { const m = middle(a, b); cut(a, m, c); cut(m, b, c) }
    else if (most === y) { const m = middle(b, c); cut(a, b, m); cut(a, m, c) }
    else { const m = middle(c, a); cut(a, b, m); cut(m, b, c) }
  }
  for (const { slot, first, count } of mesh.sections) {
    const start = kept.length
    for (let i = first; i < first + count; i += 3) cut(indices[i], indices[i + 1], indices[i + 2])
    if (kept.length > start) sections.push({ slot, first: start, count: kept.length - start })
  }
  // Only the corners that are still in use.
  const names = new Int32Array(next).fill(-1), old = [], list = new Uint32Array(kept.length)
  kept.forEach((i, k) => {
    if (names[i] < 0) names[i] = old.push(i) - 1
    list[k] = names[i]
  })
  const made = { ...mesh, indices: list, sections }
  for (const [name, size] of PARTS) if (mesh[name]) {
    const to = made[name] = new mesh[name].constructor(old.length * size)
    old.forEach((i, n) => { for (let k = 0; k < size; k++) to[n * size + k] = i < from ? mesh[name][i * size + k] : lists[name][(i - from) * size + k] })
  }
  return made
}

/** Rows of so many numbers, east and north in the second and third, without those on claimed land, or so many metres beside it. */
export function rowsWithout(rows, size, holds, beside = 0) {
  if (!holds) return rows
  const kept = [], around = beside ? [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4) * beside, Math.sin(i * Math.PI / 4) * beside])] : [[0, 0]]
  for (let i = 0; i < rows.length; i += size) if (!around.some(([east, north]) => holds(rows[i + 1] + east, rows[i + 2] + north))) for (let k = 0; k < size; k++) kept.push(rows[i + k])
  return new Float32Array(kept)
}
