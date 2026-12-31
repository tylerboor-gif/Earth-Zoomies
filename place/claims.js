import { ZOOM } from './load.js'

// Pieces of the Earth that another part of the game builds by itself. Nothing of ours stands there, and where that part lays ground of
// its own, ours is cut away too. See UZoomiesStage::Claim.
let claims = []

/** list: { corners: [[lon, lat], ...], ground } */
export function setClaims(list) {
  const across = 2 ** ZOOM
  claims = list.filter(({ corners }) => corners?.length > 2).map(({ corners, ground }) => {
    const ring = corners.map(([lon, lat]) => [(lon + 180) / 360 * across, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * across]), xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y)
    return { ring, ground: Boolean(ground), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
  })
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

const FINEST = 1.5, PARTS = [['position', 3], ['uv', 2], ['more', 2], ['normal', 3], ['colour', 4]]
/** A mesh without what lies on claimed land. Triangles across the border are split until the rest of the step is about a metre. */
export function without(mesh, holds) {
  if (!holds || !mesh.indices.length) return mesh
  const { position, indices } = mesh, from = position.length / 3, lists = Object.fromEntries(PARTS.filter(([name]) => mesh[name]).map(([name]) => [name, []])), middles = new Map(), kept = [], sections = []
  let next = from
  const at = i => i < from ? [position[i * 3], position[i * 3 + 1]] : [lists.position[(i - from) * 3], lists.position[(i - from) * 3 + 1]]
  const middle = (a, b) => {
    const key = a < b ? a * 0x4000000 + b : b * 0x4000000 + a
    let i = middles.get(key)
    if (i === undefined) {
      middles.set(key, i = next++)
      for (const [name, size] of PARTS) if (mesh[name]) for (let k = 0; k < size; k++) {
        const value = one => one < from ? mesh[name][one * size + k] : lists[name][(one - from) * size + k]
        lists[name].push((value(a) + value(b)) / 2)
      }
    }
    return i
  }
  const cut = (a, b, c) => {
    const p = at(a), q = at(b), r = at(c), ab = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], bc = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2], ca = [(r[0] + p[0]) / 2, (r[1] + p[1]) / 2], centre = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3]
    const own = holds(...centre)
    if ([p, q, r, ab, bc, ca].every(spot => holds(...spot) === own)) return own || kept.push(a, b, c)
    const [x, y, z] = [Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(q[0] - r[0], q[1] - r[1]), Math.hypot(r[0] - p[0], r[1] - p[1])], most = Math.max(x, y, z)
    if (most < FINEST) return own || kept.push(a, b, c)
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

/** Rows of so many numbers, east and north in the second and third, without those on claimed land. */
export function rowsWithout(rows, size, holds) {
  if (!holds) return rows
  const kept = []
  for (let i = 0; i < rows.length; i += size) if (!holds(rows[i + 1], rows[i + 2])) for (let k = 0; k < size; k++) kept.push(rows[i + k])
  return new Float32Array(kept)
}
