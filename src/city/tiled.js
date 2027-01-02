// Roofs of old towns in Europe. From the air Rome, Lisbon and Prague are red: nearly every house has a roof of clay tiles. Here all but those of Paris
// were flat like New York's, with air conditioners on them, because few outlines there are simple enough for one ridge.

const TILES = ['a0593c', 'b06a47', '94502f', 'a8644a', '8a4b34', 'b47c58', '9c6246'].map(text => [0, 2, 4].map(i => parseInt(text.slice(i, i + 2), 16)))
// Towns where most roofs are terraces, or another share is tiled than around them: latitude, longitude, reach in kilometres, share.
const OWN = [[41.395, 2.17, 12, .12], [41.9, 12.48, 12, .72], [52.52, 13.4, 18, .6], [37.98, 23.73, 30, 0], [43.3, 5.38, 8, .9]]

/** Which share of the old houses there has a tiled roof, 0 to 1. */
export function tiledShare(lat, lon) {
  if (lat < 36.5 || lat > 54.8 || lon < -10 || lon > 41 || lat > 49.8 && lon < 1.9) return 0
  const near = OWN.find(([north, east, reach]) => Math.hypot((lat - north) * 111, (lon - east) * 111 * Math.cos(lat * Math.PI / 180)) < reach)
  if (near) return near[3]
  // Greece and its islands, the coast of the Levant, and the south of Italy live on their roofs.
  if (lat < 41 && lon > 19.4 && lon < 27.5 || lat < 37.5 && lon > 27) return .05
  if (lat < 41.1 && lon > 8 && lon < 19.4) return .25
  return .88
}

// Old fronts. Nobody puts tiles on a curtain wall.
const KINDS = ['apartments', 'rowhouse', 'shop', 'office', 'civic']
// The highest that has one, in metres, and the steepness.
const HIGHEST = 27, PITCH = .36

/** The colour of its tiles, or nothing if it has none. share: see tiledShare(). old: whether its front is one. */
export function tilesOf({ kind, height, seed, roofShape, material, parent, bottom = 0 }, share, old = true) {
  if (!share || !old || parent || bottom > 1 || !KINDS.includes(kind) || height > HIGHEST || roofShape === 'flat' || ['glass', 'concrete', 'metal'].includes(material)) return undefined
  return seed * 61 % 1 < share ? TILES[Math.floor(seed * 7919 % 1 * TILES.length)].map(value => Math.round(value * (.92 + seed * 131 % 1 * .16))) : undefined
}

const areaOf = ring => ring.reduce((sum, [x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + x * q - p * y }, 0) / 2

/** The ring moved inwards by so many metres, outwards if negative. Nothing, if an edge would turn around. inner: which side of it is the house. */
function moved(ring, by, sign) {
  const ways = ring.map(([x, y], i) => { const [p, q] = ring[(i + 1) % ring.length], long = Math.hypot(p - x, q - y); return [(p - x) / long, (q - y) / long, long] })
  const result = ring.map(([x, y], i) => {
    const [a, b] = ways[(i + ring.length - 1) % ring.length], [c, d] = ways[i], turn = a * d - b * c, along = a * c + b * d
    // Both edges move along their normal. In a nearly straight line there is no corner to cut.
    if (Math.abs(turn) < .08) return along > 0 ? [x - (b + d) / 2 * sign * by, y + (a + c) / 2 * sign * by] : undefined
    const u = (-b * sign) * by, v = (a * sign) * by, p = (-d * sign) * by, q = (c * sign) * by, s = ((p - u) * d - (q - v) * c) / turn
    return Math.abs(s) > Math.abs(by) * 4 + .01 ? undefined : [x + u + a * s, y + v + b * s]
  })
  if (result.includes(undefined)) return undefined
  return result.every(([x, y], i) => { const [p, q] = result[(i + 1) % ring.length]; return (p - x) * ways[i][0] + (q - y) * ways[i][1] > .05 }) ? result : undefined
}

const clean = ring => ring.filter(([x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return Math.hypot(p - x, q - y) > .35 })

/**
 * A roof for an outline of any form, with courts: slopes of tiles along every wall, and where the house is deep a flat top between them.
 * rings in metres, triangulate: earcut. In the form of pitchedRoof(): corners as [x, y, metres over the eaves].
 */
export function slopedRoof(metres, triangulate, { eave = .35, pitch = PITCH } = {}) {
  const rings = metres.map(clean)
  if (rings.some(ring => ring.length < 3)) return undefined
  const inner = (ring, i) => (areaOf(ring) > 0) === (i === 0) ? 1 : -1, size = rings.reduce((sum, ring, i) => sum + Math.abs(areaOf(ring)) * (i ? -1 : 1), 0)
  const foot = rings.map((ring, i) => moved(ring, -eave, inner(ring, i)) ?? ring)
  for (const deep of [5, 4, 3, 2.2, 1.5]) {
    const tops = rings.map((ring, i) => moved(ring, deep, inner(ring, i)))
    if (tops.includes(undefined)) continue
    const left = tops.reduce((sum, ring, i) => sum + Math.abs(areaOf(ring)) * (i ? -1 : 1), 0)
    // The slopes of two walls that meet before the top would run through each other.
    if (left < size * .04 || left > size || tops.some((ring, i) => (areaOf(ring) > 0) !== (areaOf(rings[i]) > 0)) || crossing(tops)) continue
    const rise = deep * pitch, planes = []
    rings.forEach((ring, i) => ring.forEach((_, k) => {
      const n = (k + 1) % ring.length, plane = [[...foot[i][k], foot[i] === ring ? 0 : -eave * pitch], [...foot[i][n], foot[i] === ring ? 0 : -eave * pitch], [...tops[i][n], rise], [...tops[i][k], rise]]
      planes.push(inner(ring, i) > 0 === (i === 0) || i ? plane : plane.reverse())
    }))
    const flat = tops.flat(2), holes = [], all = tops.flat()
    for (let i = 1, at = 0; i < tops.length; i++) holes.push(at += tops[i - 1].length)
    const indices = triangulate(flat, holes)
    for (let k = 0; k < indices.length; k += 3) planes.push([0, 1, 2].map(n => [...all[indices[k + n]], rise]))
    return { planes, gables: [], skirts: [], rise, lowest: 0, whole: true, sloped: true }
  }
  return undefined
}

/** Whether any two edges of these rings cut each other. */
function crossing(rings) {
  const edges = rings.flatMap((ring, r) => ring.map((a, i) => [a, ring[(i + 1) % ring.length], r, i, ring.length]))
  const side = ([ax, ay], [bx, by], [x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax)
  return edges.some(([a, b, r, i, n], at) => edges.slice(at + 1).some(([c, d, q, j]) => (r !== q || (i + 1) % n !== j && (j + 1) % n !== i) && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0))
}
