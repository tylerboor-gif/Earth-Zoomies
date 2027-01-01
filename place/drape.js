// Lays streets, drives and walks onto the ground as it is drawn, or every brow of a hill would come through the asphalt.

// What stands higher over the ground than this at one of its corners is a bridge, a ramp or a step.
const LOW = -.35, HIGH = .8

/**
 * mesh: as Skin.finish() makes it. grid: heights as in tiles.js, size to a side with half a cell beyond each edge. Triangles are cut where the
 * ground bends, and each corner keeps the height over the ground that the surface has there. above, below: metres that
 * a triangle may lie beside its true height before it is cut. Cities are nearly even, and with every cut their streets took seconds to get ready.
 */
export function drape(mesh, grid, size, wide, deep, above = .01, below = .01) {
  const { position, uv, more, normal, colour, indices, sections } = mesh, cells = size - 2, count = position.length / 3
  // Corners as [across, down, lift, weight of each of the triangle's three corners].
  const across = new Float64Array(count), down = new Float64Array(count), lift = new Float64Array(count)
  const inCell = (x, y, i, j, way) => {
    const at = j * size + i, tx = x - i, ty = y - j, nw = grid[at], ne = grid[at + 1], sw = grid[at + size], se = grid[at + size + 1]
    return way > 0 ? nw + (sw - nw) * ty + (se - sw) * tx : nw + (ne - nw) * tx + (se - ne) * ty
  }
  const cellOf = value => Math.max(0, Math.min(size - 2, Math.floor(value)))
  for (let k = 0; k < count; k++) {
    const x = across[k] = (position[k * 3] / wide + .5) * cells + .5, y = down[k] = (.5 - position[k * 3 + 1] / deep) * cells + .5, i = cellOf(x), j = cellOf(y)
    lift[k] = position[k * 3 + 2] - inCell(x, y, i, j, y - j > x - i ? 1 : -1)
  }
  const added = { position: [], uv: [], more: [], normal: [], colour: [] }, list = []
  let total = count
  const cut = (points, side) => {
    const result = []
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], p = side(a), q = side(b)
      if (p >= 0) result.push(a)
      if (p > 0 && q < 0 || p < 0 && q > 0) result.push(a.map((value, n) => value + (b[n] - value) * p / (p - q)))
    }
    return result
  }
  const parts = sections.map(({ slot, first, count: long }) => {
    const start = list.length
    for (let k = first; k < first + long; k += 3) {
      const three = [indices[k], indices[k + 1], indices[k + 2]], xs = three.map(n => across[n]), ys = three.map(n => down[n])
      const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], i0 = Math.floor(west + 1e-4), i1 = Math.ceil(east - 1e-4), j0 = Math.floor(north + 1e-4), j1 = Math.ceil(south - 1e-4)
      const sides = three.map((_, n) => ys[n] - j0 - xs[n] + i0), whole = i1 - i0 <= 1 && j1 - j0 <= 1 && (sides.every(side => side > -1e-4) || sides.every(side => side < 1e-4))
      if (whole || i0 < 0 || j0 < 0 || i1 > size - 1 || j1 > size - 1 || three.some(n => lift[n] < LOW || lift[n] > HIGH)) {
        list.push(...three)
        continue
      }
      const heightsOf = three.map(n => position[n * 3 + 2]), pieces = []
      let off = false
      const shape = three.map((n, at) => [xs[at], ys[at], lift[n], at === 0 ? 1 : 0, at === 1 ? 1 : 0, at === 2 ? 1 : 0])
      for (let j = j0; j < j1; j++) {
        const strip = cut(cut(shape, ([, y]) => y - j), ([, y]) => j + 1 - y)
        if (strip.length > 2) for (let i = i0; i < i1; i++) {
          const square = cut(cut(strip, ([x]) => x - i), ([x]) => i + 1 - x)
          if (square.length > 2) for (const way of [1, -1]) {
            const part = cut(square, ([x, y]) => (y - j - x + i) * way)
            if (part.length < 3) continue
            const heights = part.map(([x, y, over]) => inCell(x, y, i, j, way) + over)
            part.forEach(([, , , ...share], n) => { const over = share[0] * heightsOf[0] + share[1] * heightsOf[1] + share[2] * heightsOf[2] - heights[n]; off ||= over > above || over < -below })
            pieces.push({ part, heights })
          }
        }
      }
      if (!off) {
        list.push(...three)
        continue
      }
      for (const { part, heights } of pieces) {
        part.forEach(([x, y, , ...share], n) => {
          added.position.push(((x - .5) / cells - .5) * wide, (.5 - (y - .5) / cells) * deep, heights[n])
          const blend = (from, wideness, to, tidy = value => value) => { for (let c = 0; c < wideness; c++) to.push(tidy(from[three[0] * wideness + c] * share[0] + from[three[1] * wideness + c] * share[1] + from[three[2] * wideness + c] * share[2])) }
          blend(uv, 2, added.uv)
          if (more) blend(more, 2, added.more)
          blend(normal, 3, added.normal)
          blend(colour, 4, added.colour, Math.round)
        })
        for (let n = 2; n < part.length; n++) list.push(total, total + n - 1, total + n)
        total += part.length
      }
    }
    return { slot, first: start, count: list.length - start }
  })
  const joined = (Type, before, after) => { const all = new Type(before.length + after.length); all.set(before); all.set(after, before.length); return all }
  return { ...mesh, position: joined(Float32Array, position, added.position), uv: joined(Float32Array, uv, added.uv), more: more && joined(Float32Array, more, added.more), normal: joined(Float32Array, normal, added.normal), colour: joined(Uint8Array, colour, added.colour), indices: Uint32Array.from(list), sections: parts }
}
