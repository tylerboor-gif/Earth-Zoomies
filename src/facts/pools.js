// Swimming pools behind homes, as the photograph of summer shows them. In many suburbs every tenth garden has one, hardly any is on a map, and from the
// air nothing else tells one yard from the next as quickly. Water over a light blue floor has a colour that nothing else in a garden has: no red at all.

// Square metres of the smallest and of the largest, and how far from the walls of a home one lies at most, in metres.
const LEAST = 9, MOST = 130, FAR = 45
// A round one stands on the lawn in a wall of steel or plastic, and is never wider than this. Others are dug.
const ROUND = 9.4
const RAYS = 24

const isWater = (r, g, b) => b > 96 && b > r * 1.34 && g > r * 1.26 && g > b * .74 && g < b * 1.16
// Where the sun glares on it a pool is nearly white. That counts beside water only.
const isPale = (r, g, b) => b > 150 && b > r * 1.13 && g > r * 1.13 && g > b * .8 && g < b * 1.16

/**
 * picture: { size, data, step: bytes of a pixel, red: where in it red stands, 0 or 2 }. rings: outlines of buildings one after the other, each its number of corners and then these, from 0 to 1.
 * known: pools on the map, [u, v]. wide: metres of the whole picture. Returns [{ u, v, round, ring: RAYS distances in metres from its middle, beginning in the east and turning north }].
 */
export function findPools({ size, data, step, red }, rings, known, wide) {
  const metre = size / wide, seen = new Set(), found = [], blue = 2 - red, test = rule => at => rule(data[at * step + red], data[at * step + 1], data[at * step + blue]), wet = test(isWater), pale = test(isPale), most = MOST * metre * metre, cells = new Map(), CELL = 32 * metre, homes = []
  const isPool = at => wet(at) || pale(at), inner = at => isPool(at) && isPool(at - 1) && isPool(at + 1) && isPool(at - size) && isPool(at + size)
  for (let y = 2; y < size - 2; y += 2) for (let x = 2; x < size - 2; x += 2) {
    const first = y * size + x
    if (!wet(first) || seen.has(first) || !inner(first)) continue
    // Two that touch in the photograph hang together by a pixel or two. So first what has water on all sides, and then its rim.
    const core = [first], all = []
    seen.add(first)
    for (let k = 0; k < core.length && core.length < most * 1.5; k++) for (const next of [core[k] - 1, core[k] + 1, core[k] - size, core[k] + size]) if (next > size * 2 && next < size * (size - 2) && !seen.has(next) && inner(next)) { seen.add(next); core.push(next) }
    const own = new Set()
    for (const at of core) for (const next of [at, at - 1, at + 1, at - size, at + size]) if (!own.has(next)) { own.add(next); all.push(next) }
    // Shade on a street or on a white roof is as blue, but never bright.
    if (all.reduce((sum, at) => sum + (wet(at) && data[at * step + 1] > 150 ? 1 : 0), 0) < all.length * .06) continue
    for (const part of apart(all, size, metre)) {
      const area = part.length / metre ** 2, one = area < LEAST * .8 || area > MOST ? undefined : shapeOf(part, size, metre)
      if (one) found.push(one)
    }
  }
  if (!found.length) return []
  for (let at = 0; at < rings.length;) {
    const count = rings[at++], ring = Array.from({ length: count }, (_, i) => [rings[at + i * 2] * size, rings[at + i * 2 + 1] * size])
    at += count * 2
    const home = { ring, x: ring.reduce((sum, [x]) => sum + x, 0) / count, y: ring.reduce((sum, [, y]) => sum + y, 0) / count }, key = Math.floor(home.x / CELL) * 4096 + Math.floor(home.y / CELL)
    homes.push(home)
    cells.set(key, [...cells.get(key) ?? [], home])
  }
  return found.filter(({ x, y, area }) => {
    let near = 0
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const { ring } of cells.get((Math.floor(x / CELL) + i) * 4096 + Math.floor(y / CELL) + j) ?? []) {
      // A blue roof is none.
      if (inside(ring, x, y)) return false
      if (ring.some(([p, q]) => Math.hypot(p - x, q - y) < FAR * metre)) near++
    }
    return near && !known.some(([u, v]) => Math.hypot(u * size - x, v * size - y) < (Math.sqrt(area) + 3) * metre)
  }).map(({ x, y, round, ring }) => ({ u: x / size, v: y / size, round, ring }))
}

/** Two pools side by side run into one in the photograph, over a neck that no single pool has. */
function apart(all, size, metre) {
  // Pixels from the edge, up to half the widest neck.
  const depth = Math.max(2, Math.round(metre * 1.1)), around = at => [at - 1, at + 1, at - size, at + size]
  let inner = new Set(all)
  for (let i = 0; i < depth; i++) inner = new Set([...inner].filter(at => around(at).every(next => inner.has(next))))
  const owner = new Map(), rows = []
  for (const first of inner) {
    if (owner.has(first)) continue
    const part = [first]
    owner.set(first, part)
    for (let k = 0; k < part.length; k++) for (const next of around(part[k])) if (inner.has(next) && !owner.has(next)) { owner.set(next, part); part.push(next) }
    rows.push(part)
  }
  if (rows.length < 2) return [all]
  // Each grows back, all at the same pace.
  const left = new Set(all), queue = rows.flat()
  for (let k = 0; k < queue.length; k++) for (const next of around(queue[k])) if (left.has(next) && !owner.has(next)) { const part = owner.get(queue[k]); owner.set(next, part); part.push(next); queue.push(next) }
  return rows
}

/** One patch of water as distances from its middle, or nothing where no pool has such a shape. */
function shapeOf(all, size, metre) {
  const xs = all.map(at => at % size + .5), ys = all.map(at => Math.floor(at / size) + .5), mean = list => list.reduce((sum, value) => sum + value, 0) / list.length, x = mean(xs), y = mean(ys)
  let a = 0, b = 0, c = 0
  for (let i = 0; i < xs.length; i++) { const dx = xs[i] - x, dy = ys[i] - y; a += dx * dx; b += dx * dy; c += dy * dy }
  const turn = .5 * Math.atan2(2 * b, a - c), cos = Math.cos(turn), sin = Math.sin(turn), us = xs.map((px, i) => (px - x) * cos + (ys[i] - y) * sin).sort((p, q) => p - q), vs = xs.map((px, i) => (ys[i] - y) * cos - (px - x) * sin).sort((p, q) => p - q)
  // The outermost pixels are half lawn.
  const span = list => (list.at(-1) - list[0] + 1) / metre, long = span(us), across = span(vs), area = all.length / metre ** 2, fill = area / (long * across)
  if (across < 2.6 || long > 17 || fill < .5 || long / across > 3.6) return undefined
  const round = long / across < 1.32 && fill < .93 && long < ROUND
  // A small one with corners is a tarpaulin or a car.
  if (!round && area < 17) return undefined
  const inks = new Set(all), ring = Array.from({ length: RAYS }, (_, k) => {
    const angle = k / RAYS * 2 * Math.PI, dx = Math.cos(angle), dy = -Math.sin(angle)
    let far = 0
    for (let s = 0; s < 18 * metre; s += .5) if (inks.has(Math.floor(y + dy * s) * size + Math.floor(x + dx * s))) far = s
    return (far + .3) / metre
  })
  const radius = Math.sqrt(area / Math.PI), even = ring.map((value, k) => (ring.at(k - 1) + value * 2 + ring[(k + 1) % RAYS]) / 4)
  return { x, y, area, round, ring: round ? ring.map(() => Math.round(radius * 20) / 20) : even.map(value => Math.max(1, value)) }
}

const inside = (ring, x, y) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > y !== ring[j][1] > y && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit; return hit }
