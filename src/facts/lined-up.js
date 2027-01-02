// In a photograph from the air, roofs lean away from the middle of the picture, and on a hill the ground lies a little beside where the map has it. So every town has its
// roofs one to three metres off, in a way of its own. Who looks for a drive between two houses, or before a wall, has to know that. Roofs have clear edges, so the
// outlines are pushed about until most of them lie on edges of the photograph.

// Metres: how far they are pushed at most, in what steps, and how far around a house its neighbours have a say, who are all off by about the same.
const FAR = 4, STEP = .5, AROUND = 130
// How much more a house itself counts than a neighbour next door, how many of them have to agree, and how much clearer the edges have to be there than elsewhere.
const OWN = 2, LEAST = 8, CLEARER = 1.15
// What each metre takes from it, since most are off by little.
const DOUBT = .02
// Ways that are so nearly as good as the best one, and so near to it in metres, count as much.
const LIKE = .97, NEAR = 2.9
// Metres from the edge of a street, inside and outside, that are compared, and between two spots along it.
const BESIDE = 1.4, ALONG = 4
const SIDE = Math.round(FAR / STEP) * 2 + 1, STILL = (SIDE * SIDE - 1) / 2, MOST = 90
const wayOf = i => [i % SIDE * STEP - FAR, Math.floor(i / SIDE) * STEP - FAR]

/** How much the colours of a photograph differ between pairs of spots, for every way of pushing them: how clear the edge between them is. pairs: x, y of one spot and how far the other is from it. */
function edgesAt({ size, rgb }, pairs, unit) {
  const sums = new Float32Array(SIDE * SIDE)
  for (let i = 0; i < sums.length; i++) {
    const [right, down] = wayOf(i).map(value => value * unit)
    let sum = 0
    for (let k = 0; k < pairs.length; k += 4) {
      const ax = Math.floor(pairs[k] + right), ay = Math.floor(pairs[k + 1] + down), bx = Math.floor(pairs[k] + right + pairs[k + 2]), by = Math.floor(pairs[k + 1] + down + pairs[k + 3])
      if (ax < 0 || ay < 0 || bx < 0 || by < 0 || ax >= size || ay >= size || bx >= size || by >= size) continue
      const a = (ay * size + ax) * 3, b = (by * size + bx) * 3
      sum += Math.min(MOST, Math.abs(rgb[a] - rgb[b]) + Math.abs(rgb[a + 1] - rgb[b + 1]) + Math.abs(rgb[a + 2] - rgb[b + 2]))
    }
    sums[i] = sum * 4 / (pairs.length || 1)
  }
  return sums
}

/** The way with the clearest edges, in metres, or none where no way is much clearer than the others. */
function clearest(sums) {
  let best = STILL
  const sure = sums.map((sum, i) => sum * (1 - DOUBT * Math.hypot(...wayOf(i))))
  for (let i = 0; i < sure.length; i++) if (sure[i] > sure[best]) best = i
  if (sums[best] < sums.reduce((sum, one) => sum + one, 0) / sums.length * CLEARER) return [0, 0]
  // An edge lies between its pairs of spots for some way, so the middle of those that are about as good is the true one.
  const [x, y] = wayOf(best), most = sums[best], middle = [0, 0]
  let many = 0
  sums.forEach((sum, i) => {
    const way = wayOf(i)
    if (sum < most * LIKE || Math.hypot(way[0] - x, way[1] - y) > NEAR) return
    middle[0] += way[0]
    middle[1] += way[1]
    many++
  })
  return middle.map(value => value / many)
}

/**
 * photo: { size, rgb }. homes: { ring, middle } in pixels of a map whose corner lies at x0, y0 of the photograph, which has `scale` pixels for each of the map's.
 * Returns how far to the right and down the photograph has the roof of each of them, in pixels of the map.
 */
export function roofsAside(photo, homes, { x0, y0, scale, metre }) {
  const reach = AROUND * metre, edges = homes.map(({ ring }) => {
    const pairs = []
    ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % ring.length], long = Math.hypot(bx - ax, by - ay) / metre
      if (long < 2) return
      const nx = (by - ay) / long * scale, ny = (ax - bx) / long * scale
      for (let t = .5; t < long; t++) pairs.push((ax + (bx - ax) * t / long + x0) * scale + nx, (ay + (by - ay) * t / long + y0) * scale + ny, -2 * nx, -2 * ny)
    })
    return edgesAt(photo, pairs, metre * scale)
  })
  return homes.map(({ middle: [x, y] }) => {
    const sums = new Float32Array(SIDE * SIDE)
    let many = 0
    homes.forEach((other, k) => {
      const away = Math.hypot(other.middle[0] - x, other.middle[1] - y) / reach
      if (away >= 1) return
      const weight = away ? 1 - away : OWN, own = edges[k]
      for (let i = 0; i < sums.length; i++) sums[i] += own[i] * weight
      many++
    })
    return many < LEAST ? [0, 0] : clearest(sums).map(value => value * metre)
  })
}

/** The same for the streets there, all at once: how far the photograph has the ground aside. streets: { points, width }, points in pixels of the map and the width in metres. */
export function streetsAside(photo, streets, { x0, y0, scale, metre }) {
  // A street differs from what lies beside it, and not in itself.
  const pairs = [], inner = [], unit = metre * scale
  for (const { points, width } of streets) for (let k = 1; k < points.length; k++) {
    const [ax, ay] = points[k - 1], [bx, by] = points[k], long = Math.hypot(bx - ax, by - ay) / metre
    if (long < ALONG) continue
    const nx = (by - ay) / long / metre * unit, ny = (ax - bx) / long / metre * unit
    for (let t = ALONG / 2; t < long; t += ALONG) for (const side of [1, -1]) {
      const x = (ax + (bx - ax) * t / long + x0) * scale, y = (ay + (by - ay) * t / long + y0) * scale, out = side * (width / 2 + BESIDE)
      pairs.push(x + nx * out, y + ny * out, -side * nx * BESIDE * 2, -side * ny * BESIDE * 2)
      inner.push(x, y, nx * (out - side * BESIDE * 2), ny * (out - side * BESIDE * 2))
    }
  }
  if (pairs.length < 800) return [0, 0]
  const same = edgesAt(photo, inner, unit)
  return clearest(edgesAt(photo, pairs, unit).map((value, i) => Math.max(0, value - same[i]))).map(value => value * metre)
}

/** What of a roof's way the ground shares: it lies aside by what both have in common, and the rest is the lean of the roof. */
export const groundUnder = (roof, street) => roof.map((value, k) => value * street[k] > 0 ? Math.sign(value) * Math.min(Math.abs(value), Math.abs(street[k])) : 0)
