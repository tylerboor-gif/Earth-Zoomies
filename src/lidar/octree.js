// Reading Entwine Point Tiles: which small files hold the points around a spot.

/** Files smaller than this many metres across are worth reading for so few of their points. */
const WIDEST = 5

export function nodeBox({ bounds }, key) {
  const [depth, x, y] = key.split('-').map(Number)
  const size = (bounds[3] - bounds[0]) / 2 ** depth
  return { depth, size, x0: bounds[0] + x * size, y0: bounds[1] + y * size }
}

/** How far a node is from the spot, in scan units. Zero inside it. */
export function nodeDistance(survey, key, [x, y]) {
  const { x0, y0, size } = nodeBox(survey, key)
  return Math.hypot(Math.max(x0 - x, 0, x - x0 - size), Math.max(y0 - y, 0, y - y0 - size))
}

const children = key => {
  const [d, x, y, z] = key.split('-').map(Number)
  return Array.from({ length: 8 }, (_, i) => `${d + 1}-${x * 2 + (i & 1)}-${y * 2 + (i >> 1 & 1)}-${z * 2 + (i >> 2)}`)
}

/**
 * Every node that holds points within reach, as [key, points], down to the wanted spacing.
 * page(key) loads one page of the index. reach and spacing are in scan units.
 */
export async function nodesNear(survey, at, reach, spacing, page) {
  const counts = new Map(Object.entries(await page('0-0-0-0')))
  const found = []
  let level = ['0-0-0-0']
  while (level.length) {
    const next = []
    await Promise.all(level.map(async key => {
      let points = counts.get(key)
      if (points === undefined || nodeDistance(survey, key, at) > reach) return
      if (points === -1) {
        for (const [name, count] of Object.entries(await page(key))) counts.set(name, count)
        points = counts.get(key)
      }
      const { size } = nodeBox(survey, key)
      if (points > 0) found.push([key, points])
      // Each level halves the distance between points.
      if (size / survey.span > spacing) next.push(...children(key))
    }))
    level = next
  }
  // The coarsest files hold a few points for a whole county.
  return found.filter(([key]) => nodeBox(survey, key).size < reach * 2 * WIDEST).sort(([a], [b]) => a < b ? -1 : 1)
}

/**
 * The files of these nodes, a few at a time, in the order of their names whichever arrives first. Points in another order
 * make another house out of the same scan, and his street should look the same each time he comes back.
 */
export async function filesOf(nodes, atOnce, read) {
  const names = nodes.map(({ key }) => key).sort(), files = []
  let next = 0
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (next < names.length) {
      const place = next++
      files[place] = await read(names[place])
    }
  }))
  return files
}

/** The nodes to read within a budget of points: all the coarse ones, then the finest ones closest first. What is nearer than `close` comes before everything else. */
export function withinBudget(survey, at, nodes, budget, close = 0) {
  const order = nodes.map(([key, points]) => ({ key, points, depth: nodeBox(survey, key).depth, distance: nodeDistance(survey, key, at) }))
    .sort((a, b) => (b.distance < close) - (a.distance < close) || a.depth - b.depth || a.distance - b.distance)
  const chosen = []
  let total = 0
  for (const node of order) {
    if (total + node.points > budget && chosen.length) break
    chosen.push(node)
    total += node.points
  }
  return { nodes: chosen, total }
}

const IGNORED = new Set([7, 18])

/**
 * Unpacks one LAZ file into lists of metres around the spot.
 * into: { east, north, up, kind, first } arrays that grow, and `last` where one wants to know which points ended their pulse.
 */
export function readPoints(laz, bytes, plane, reach, into) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const scale = [131, 139, 147].map(at => view.getFloat64(at, true)), offset = [155, 163, 171].map(at => view.getFloat64(at, true))
  const file = laz._malloc(bytes.length)
  laz.HEAPU8.set(bytes, file)
  const reader = new laz.LASZip()
  let point = 0
  try {
    reader.open(file, bytes.length)
    point = laz._malloc(reader.getPointLength())
    const modern = (reader.getPointFormat() & 63) > 5, count = reader.getCount()
    for (let i = 0; i < count; i++) {
      reader.getPoint(point)
      const { HEAP32, HEAPU8 } = laz, word = point >> 2
      const kind = modern ? HEAPU8[point + 16] : HEAPU8[point + 15] & 31
      if (IGNORED.has(kind)) continue
      const [east, north] = plane.toMetres(HEAP32[word] * scale[0] + offset[0], HEAP32[word + 1] * scale[1] + offset[1])
      if (Math.abs(east) > reach || Math.abs(north) > reach) continue
      const order = HEAPU8[point + 14]
      into.east.push(east)
      into.north.push(north)
      into.up.push(HEAP32[word + 2] * scale[2] + offset[2])
      into.kind.push(kind)
      const nth = order & (modern ? 15 : 7), of = modern ? order >> 4 : order >> 3 & 7
      into.first.push(nth <= 1 ? of > 1 ? 2 : 1 : 0)
      into.last?.push(nth >= of ? 1 : 0)
    }
  } finally {
    reader.delete()
    if (point) laz._free(point)
    laz._free(file)
  }
}
