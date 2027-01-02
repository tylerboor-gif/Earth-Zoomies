// Where land that another part of the game built ends, its ground stands a little higher or lower than ours, since both were measured by others.
// That part tells how high its ground is along the line (`edge` of a claim), and ours bends to meet it: gently over two cells of the grid, so that
// houses, trees and streets go along, and by what is then left over the last metres. There the line has the kerbs of their streets, and ours,
// which lie a hand above our ground, go down to theirs.
import { edgesOf } from './claims.js'

// Metres: our ground goes along fully as far as FULL and not at all beyond NONE, and the rest fades over NEAR. STEP: how fine the ground is there.
const FULL = 34, NONE = 80, NEAR = 10, STEP = 4, CELL = 16, LOW = .02, LAID = .4, DEEP = 80, GRAIN = .25, COVER = .015
const PARTS = [['position', 3], ['uv', 2], ['more', 2], ['normal', 3], ['colour', 4]]

/** How far two straight lines are from each other, each given by its two ends, seen from above. */
function between(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  if (side(a, b, c) > 0 !== side(a, b, d) > 0 && side(c, d, a) > 0 !== side(c, d, b) > 0) return 0
  const from = (p, q, r) => {
    const x = r[0] - q[0], y = r[1] - q[1], t = Math.max(0, Math.min(1, ((p[0] - q[0]) * x + (p[1] - q[1]) * y) / (x * x + y * y || 1)))
    return Math.hypot(p[0] - q[0] - x * t, p[1] - q[1] - y * t)
  }
  return Math.min(from(a, c, d), from(b, c, d), from(c, a, b), from(d, a, b))
}

/** area: { x, y, wide, deep } of a tile. Nothing if no line runs near it. */
export function edgeNear(area) {
  const { wide, deep } = area, lines = edgesOf(area, NONE)
  if (!lines.length) return undefined
  // Segments in metres from the middle of the tile, and for each square which of them are close.
  const cells = new Map(), key = (i, j) => i * 65536 + j
  lines.forEach((line, index) => {
    const [a, b] = line, low = [0, 1].map(k => Math.floor((Math.min(a[k], b[k]) - NEAR - STEP) / CELL)), high = [0, 1].map(k => Math.floor((Math.max(a[k], b[k]) + NEAR + STEP) / CELL))
    for (let i = low[0]; i <= high[0]; i++) for (let j = low[1]; j <= high[1]; j++) cells.has(key(i, j)) ? cells.get(key(i, j)).push(index) : cells.set(key(i, j), [index])
  })
  const nearest = (x, y, list, from = lines) => {
    let best
    for (const index of list) {
      const [a, b] = from[index], p = b[0] - a[0], q = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * p + (y - a[1]) * q) / (p * p + q * q || 1))), at = [a[0] + p * t, a[1] + q * t], away = Math.hypot(x - at[0], y - at[1])
      if (!best || away < best.away) best = { away, at, up: a[2] + (b[2] - a[2]) * t }
    }
    return best
  }
  const gentle = edgesOf(area, NONE, true), all = gentle.map((_, index) => index), close = (x, y) => nearest(x, y, cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) ?? [])
  const settle = (list, size, first, heightAt, laid) => {
    for (let i = first; i < list.length; i += size) {
      const found = close(list[i], list[i + 1])
      if (!found || found.away >= NEAR) continue
      const over = laid ? list[i + 2] - heightAt(list[i], list[i + 1]) : 0
      list[i + 2] += (found.up - heightAt(...found.at) - (over > LOW && over < LAID ? over - LOW : 0)) * (1 - found.away / NEAR)
    }
  }
  return {
    /** The ground as sample(u, v) gives it, across and down the tile, bent toward the line. The same for both tiles that share a spot. */
    bend: sample => (u, v) => {
      const own = sample(u, v), { away, at, up } = nearest((u - .5) * wide, (.5 - v) * deep, all, gentle) ?? { away: NONE }
      if (away >= NONE) return own
      const t = Math.min(1, (NONE - away) / (NONE - FULL))
      return own + (up - sample(at[0] / wide + .5, .5 - at[1] / deep)) * t * t * (3 - 2 * t)
    },
    /** Finer triangles along the line, in a mesh that lies on the ground. Neighbours split the edge they share alike. */
    refine(mesh) {
      if (!mesh.indices.length) return mesh
      const { position } = mesh, from = position.length / 3, lists = Object.fromEntries(PARTS.filter(([name]) => mesh[name]).map(([name]) => [name, []])), middles = new Map(), kept = [], sections = []
      const at = (i, k) => i < from ? position[i * 3 + k] : lists.position[(i - from) * 3 + k]
      let next = from
      const middle = (a, b) => {
        if (a > b) [a, b] = [b, a]
        const pair = a * 0x4000000 + b
        if (middles.has(pair)) return middles.get(pair)
        const p = [at(a, 0), at(a, 1)], q = [at(b, 0), at(b, 1)], long = Math.hypot(q[0] - p[0], q[1] - p[1])
        // The true distance between the two lines, not that of some points along ours: a side split although the longer side it lies on is not would be split for ever.
        let split = false, last
        if (long > STEP) for (let n = Math.ceil(long / STEP), i = 0; i <= n && !split; i++) {
          const list = cells.get(key(Math.floor((p[0] + (q[0] - p[0]) * i / n) / CELL), Math.floor((p[1] + (q[1] - p[1]) * i / n) / CELL)))
          if (list && list !== last) split = list.some(index => between(p, q, ...lines[index]) < NEAR + STEP / 2)
          last = list
        }
        if (split) for (const [name, size] of PARTS) if (mesh[name]) for (let k = 0; k < size; k++) {
          const value = i => i < from ? mesh[name][i * size + k] : lists[name][(i - from) * size + k]
          lists[name].push((value(a) + value(b)) / 2)
        }
        middles.set(pair, split ? next++ : -1)
        return middles.get(pair)
      }
      // Across the longest of the sides that are split. Three corners in a row, as some streets have them, would go on for ever otherwise.
      const long = (a, b) => Math.hypot(at(a, 0) - at(b, 0), at(a, 1) - at(b, 1))
      const cut = (a, b, c, deep = 0) => {
        const p = middle(a, b), q = middle(b, c), r = middle(c, a), x = p < 0 ? -1 : long(a, b), y = q < 0 ? -1 : long(b, c), z = r < 0 ? -1 : long(c, a), most = Math.max(x, y, z)
        // No triangle needs DEEP cuts. Should one ever ask for more, a hair of it stays as it is, rather than that the whole tile never comes.
        if (most < 0 || deep === DEEP) kept.push(a, b, c)
        else if (most === x) cut(a, p, c, deep + 1), cut(p, b, c, deep + 1)
        else if (most === y) cut(a, b, q, deep + 1), cut(a, q, c, deep + 1)
        else cut(a, b, r, deep + 1), cut(r, b, c, deep + 1)
      }
      for (const { slot, first, count } of mesh.sections) {
        const start = kept.length
        for (let i = first; i < first + count; i += 3) cut(mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2])
        sections.push({ slot, first: start, count: kept.length - start })
      }
      if (next === from) return mesh
      const grown = { ...mesh, indices: new Uint32Array(kept), sections }
      for (const name of Object.keys(lists)) {
        grown[name] = new mesh[name].constructor(mesh[name].length + lists[name].length)
        grown[name].set(mesh[name])
        grown[name].set(lists[name], mesh[name].length)
      }
      return grown
    },
    /** What is left between the two grounds at the line. heightAt: our ground as it is drawn, in metres from the middle of the tile. laid: a street or a path, which lies on it. */
    join(mesh, heightAt, laid = false) {
      settle(mesh.position, 3, 0, heightAt, laid)
      return mesh
    },
    /** The ground under what lies on it, near the line: there both bend to kerbs and gutters with different corners, and grass came up through the streets.
     * Lowers the ground until all of `laid`, meshes that lie on it, is COVER above. */
    under(mesh, laid) {
      const { position, indices } = mesh, tops = new Map(), flat = ({ position: P }, a, b, c) => (P[b * 3 + 1] - P[c * 3 + 1]) * (P[a * 3] - P[c * 3]) + (P[c * 3] - P[b * 3]) * (P[a * 3 + 1] - P[c * 3 + 1])
      const closeBy = ({ position: P }, corners) => corners.some(i => (close(P[i * 3], P[i * 3 + 1])?.away ?? Infinity) < NEAR)
      const shares = ({ position: P }, [a, b, c], x, y) => {
        const all = flat({ position: P }, a, b, c), u = ((P[b * 3 + 1] - P[c * 3 + 1]) * (x - P[c * 3]) + (P[c * 3] - P[b * 3]) * (y - P[c * 3 + 1])) / all, v = ((P[c * 3 + 1] - P[a * 3 + 1]) * (x - P[c * 3]) + (P[a * 3] - P[c * 3]) * (y - P[c * 3 + 1])) / all
        return [u, v, 1 - u - v]
      }
      const boxOf = ({ position: P }, corners) => [0, 1].flatMap(k => { const all = corners.map(i => P[i * 3 + k]); return [Math.min(...all), Math.max(...all)] })
      // The highest of them in each square of GRAIN.
      for (const top of laid) for (let i = 0; i < top.indices.length; i += 3) {
        const corners = [top.indices[i], top.indices[i + 1], top.indices[i + 2]]
        if (Math.abs(flat(top, ...corners)) < 1e-6 || !closeBy(top, corners)) continue
        const [west, east, south, north] = boxOf(top, corners)
        for (let column = Math.ceil(west / GRAIN); column * GRAIN <= east; column++) for (let row = Math.ceil(south / GRAIN); row * GRAIN <= north; row++) {
          const part = shares(top, corners, column * GRAIN, row * GRAIN)
          if (part.some(one => one < -1e-6)) continue
          const up = corners.reduce((sum, corner, k) => sum + top.position[corner * 3 + 2] * part[k], 0), spot = key(column, row)
          if (!(tops.get(spot) >= up)) tops.set(spot, up)
        }
      }
      if (!tops.size) return mesh
      for (let round = 0, again = true; again && round < 8; round++) {
        again = false
        for (let i = 0; i < indices.length; i += 3) {
          const corners = [indices[i], indices[i + 1], indices[i + 2]]
          if (Math.abs(flat(mesh, ...corners)) < 1e-6 || !closeBy(mesh, corners)) continue
          const [west, east, south, north] = boxOf(mesh, corners)
          for (let column = Math.ceil(west / GRAIN); column * GRAIN <= east; column++) for (let row = Math.ceil(south / GRAIN); row * GRAIN <= north; row++) {
            const top = tops.get(key(column, row))
            if (top === undefined) continue
            const part = shares(mesh, corners, column * GRAIN, row * GRAIN)
            if (part.some(one => one < -1e-6)) continue
            const over = corners.reduce((sum, corner, k) => sum + position[corner * 3 + 2] * part[k], 0) - top + COVER
            if (over < .001) continue
            const all = part.reduce((sum, one) => sum + one * one, 0)
            corners.forEach((corner, k) => { position[corner * 3 + 2] -= over * Math.max(0, part[k]) / all })
            again = true
          }
        }
      }
      return mesh
    },
    /** What stands on the streets and beside them goes along: rows of numbers, the second to fourth of which say where. The rows given stay as they are. */
    stand(rows, size, heightAt) {
      const moved = rows.slice()
      settle(moved, size, 1, heightAt, true)
      return moved
    },
  }
}
