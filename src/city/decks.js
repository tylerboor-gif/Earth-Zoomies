// How high the roads of bridges lie. The map only says that a road is a bridge, and on which level. Every piece of one used to run between
// the ground under its own two ends. Where a bridge is split in two over a river, or crosses the edge of a tile, that is the river bed:
// its road dived into the water there, and two pieces on different levels met with a step.

/** Metres a bridge rises over the line between its ends for each level, and within how many it does so. */
const LEVEL = 4.2, RAMP = 60
/** What a deck has more over water, at the edge of a tile, when nobody knows the banks. Each tile has to come to the same there. */
const OVER_WATER = 5
/** How far beyond its edge a tile knows the streets of the next one. */
const KNOWN = 20
const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

/**
 * Gives every raised edge `deck(x, y, s)`, the height of its road after s metres.
 * web: the edges and nodes of network(), each edge with at(s). own: whether a spot lies in this tile. wet: whether it is water.
 * bridges: what is known about those that leave the tile, [{ p: where, height: of the line between both banks there, long: to the nearer one }].
 */
export function layDecks({ edges, nodes }, { groundAt, own, wet, bridges = [] }) {
  const raised = edges.filter(edge => edge.raised)
  if (!raised.length) return
  // A bridge lands where another street takes over, or where it ends.
  const lands = new Map(), lift = edge => LEVEL * edge.layer
  for (const node of nodes) if (node.arms.some(({ edge }) => edge.raised)) lands.set(node, node.arms.length < 2 || node.arms.some(({ edge }) => !edge.raised))
  const landings = [...lands].filter(([, lands]) => lands).map(([{ p }]) => p)
  for (const edge of raised) {
    // Where it crosses the edge of the tile, from either end, and how high the next tile has it there.
    edge.cross = [edge.from, edge.to].map((node, end) => {
      if (own(node.p)) return
      let s = 0
      while (s < edge.length && !own(edge.at(end ? edge.length - s : s).p)) s += 1
      if (s >= edge.length) return
      const { p } = edge.at(end ? edge.length - s : s), known = bridges.filter(one => Math.hypot(one.p[0] - p[0], one.p[1] - p[1]) < 5).sort((a, b) => Math.hypot(a.p[0] - p[0], a.p[1] - p[1]) - Math.hypot(b.p[0] - p[0], b.p[1] - p[1]))[0]
      if (known) return { s, base: Math.max(known.height, groundAt(...p)), rise: lift(edge) * clamp(known.long / RAMP, .06, 1) }
      const near = Math.min(...landings.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))
      const most = near < KNOWN ? near * .1 : Infinity, rise = Math.min(lift(edge), most), more = wet(...p) ? clamp(most - rise, 0, OVER_WATER) : 0
      return { s, base: groundAt(...p) + more, rise }
    })
  }
  // What only bridges meet hangs between the places where they land, like a string that is pulled tight over the ground.
  const loose = [...lands].filter(([, lands]) => !lands).map(([node]) => node), base = new Map(), far = new Map()
  for (const node of lands.keys()) { base.set(node, groundAt(...node.p)); far.set(node, lands.get(node) ? 0 : Infinity) }
  const arms = new Map(loose.map(node => [node, node.arms.map(({ edge, end }) => {
    const cross = edge.cross[end ? 0 : 1]
    return { edge, other: end ? edge.from : edge.to, cross, long: Math.max(1, edge.length - (cross?.s ?? 0)) }
  })]))
  for (let round = 0; round < 400; round++) {
    let moved = 0
    for (const node of loose) {
      let sum = 0, weight = 0, near = far.get(node)
      for (const { other, cross, long } of arms.get(node)) {
        sum += (cross?.base ?? base.get(other)) / long
        weight += 1 / long
        near = Math.min(near, cross ? long + RAMP : far.get(other) + long)
      }
      const next = Math.max(groundAt(...node.p), sum / weight)
      moved = Math.max(moved, Math.abs(next - base.get(node)))
      base.set(node, next)
      far.set(node, near)
    }
    if (moved < .01) break
  }
  const rise = node => node.arms.reduce((sum, { edge }) => sum + lift(edge), 0) / node.arms.length * clamp(far.get(node) / RAMP, .06, 1)
  for (const edge of raised) {
    const full = lift(edge), ends = [edge.from, edge.to].map((node, end) => edge.cross[end] ?? { s: 0, base: base.get(node), rise: lands.get(node) ? full * .06 : rise(node), lands: lands.get(node) })
    const [a, b] = ends, length = Math.max(.1, edge.length - a.s - b.s)
    // A short bridge between two streets never gets to its full height. Otherwise both ends are where the next piece has them.
    const ramp = a.lands && b.lands ? RAMP : Math.min(RAMP, length)
    edge.deck = (x, y, s) => {
      const at = clamp(s - a.s, 0, length), one = (a.rise - full) * (1 - clamp(at / ramp, 0, 1)), two = (b.rise - full) * (1 - clamp((length - at) / ramp, 0, 1))
      const off = one * two > 0 ? Math.abs(one) > Math.abs(two) ? one : two : one + two
      return Math.max(groundAt(x, y) + .3, a.base + (b.base - a.base) * at / length + full + off)
    }
  }
}
