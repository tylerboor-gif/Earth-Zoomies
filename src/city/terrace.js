import earcut from 'earcut'

// British terraces. Each house is far deeper than it is wide, but its roof does not run back over it: one long
// roof runs along the whole street, with a wall between the neighbours that stands up through the slates and
// carries the chimneys. Behind the ridge a lower wing reaches into the garden.
const PLAIN = 0, PAINTED = 5, BRICKS = 6
const COPING = [168, 164, 154], POTS = [168, 104, 76]
// The house itself, from the street to the garden wall, in metres.
const RANGE = 9.2

const between = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)

/** What of a loop lies where along * value + shift >= 0. Loops are flat lists of [x, y]. */
function clip(ring, value) {
  const kept = []
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], from = value(a), to = value(b)
    if (from >= 0) kept.push(a)
    if (from >= 0 !== to >= 0) kept.push(between(a, b, from / (from - to)))
  })
  return kept
}

/** Where roof and party walls go, with heights over the eaves. normal looks out of the front, a lies on it. */
export function terraceRoof(ring, a, normal, { pitch }) {
  const depthOf = ([x, y]) => (a[0] - x) * normal[0] + (a[1] - y) * normal[1], alongOf = ([x, y]) => (x - a[0]) * -normal[1] + (y - a[1]) * normal[0]
  const depths = ring.map(depthOf), alongs = ring.map(alongOf), deep = Math.max(...depths), wide = Math.max(...alongs) - Math.min(...alongs)
  if (deep < 6 || wide < 3 || wide > 10 || Math.min(...depths) < -1.5) return undefined
  const range = deep < RANGE + 2.5 ? deep : RANGE, ridge = range / 2, slope = Math.min(.85, Math.max(.58, pitch)), rise = ridge * slope
  // The eave reaches a little over the street.
  const height = depth => depth <= ridge ? depth * slope : Math.max(0, range - depth) * slope
  const strips = [[-9, ridge], [ridge, range], [range, 1e3]], planes = []
  for (const [from, to] of strips) {
    const piece = clip(clip(ring, p => depthOf(p) - from), p => to - depthOf(p))
    if (piece.length < 3) continue
    const flat = piece.flat(), indices = earcut(flat)
    for (let i = 0; i < indices.length; i += 3) planes.push([0, 1, 2].map(k => piece[indices[i + k]]).map(p => [...p, height(Math.min(depthOf(p), from >= range ? 1e3 : range))]))
  }
  const walls = []
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], from = depthOf(p), to = depthOf(q)
    const cuts = [0, 1, ...[0, ridge, range].map(at => (at - from) / (to - from)).filter(t => t > .001 && t < .999)].sort((x, y) => x - y)
    for (let k = 1; k < cuts.length; k++) {
      const s = between(p, q, cuts[k - 1]), e = between(p, q, cuts[k]), low = height(depthOf(s)), high = height(depthOf(e))
      if (Math.max(low, high) > .05 && Math.hypot(e[0] - s[0], e[1] - s[1]) > .05) walls.push([[...s, low], [...e, high]])
    }
  })
  return { terrace: { ridge, range, depthOf }, planes, walls, gables: [], rise, whole: true }
}

/** The walls between neighbours, the gutter, and a chimney stack with its pots. lift: the height of the eaves. */
export function addTerrace(mesh, { walls, rise, terrace: { ridge, depthOf } }, { a, b, normal, eave, colour, trim, seed, outward }) {
  const { small } = mesh, quad = (target, points, n, paint, flag, long, tall) => {
    const start = target.count
    points.forEach((p, k) => target.vertex(p, k === 1 || k === 2 ? long : 0, k > 1 ? tall : 0, long, tall, paint, n, PLAIN, flag))
    target.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  const half = .16
  for (const [p, q] of walls) {
    // Only the walls between neighbours stand up through the slates. The rest just close the gap below them.
    const up = Math.abs(depthOf(p) - depthOf(q)) > .5 ? .24 : 0
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]), n = outward(p, q), into = n.map(value => -value * half * 2)
    const at = (point, out, z) => [point[0] + (out ? into[0] : 0), point[1] + (out ? into[1] : 0), eave + z]
    // Outside from the eaves to the coping, the coping itself, and the inside down to the slates.
    quad(mesh, [at(p, 0, -.05), at(q, 0, -.05), at(q, 0, q[2] + up), at(p, 0, p[2] + up)], [...n, 0], colour, BRICKS, long, Math.max(p[2], q[2]) + up)
    if (!up) continue
    quad(mesh, [at(p, 0, p[2] + up), at(q, 0, q[2] + up), at(q, 1, q[2] + up), at(p, 1, p[2] + up)], [0, 0, 1], COPING, PAINTED, long, half * 2)
    quad(mesh, [at(p, 1, p[2] - .1), at(q, 1, q[2] - .1), at(q, 1, q[2] + up), at(p, 1, p[2] + up)], n.map(value => -value).concat(0), colour, BRICKS, long, up)
  }
  // Gutter and moulded band along the street.
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [-normal[1], normal[0]], push = (p, out, z) => [p[0] + normal[0] * out, p[1] + normal[1] * out, eave + z]
  quad(mesh, [push(a, .14, -.34), push(b, .14, -.34), push(b, .20, .03), push(a, .20, .03)], [...normal, 0], trim, PAINTED, long, .37)
  quad(mesh, [push(a, .20, .03), push(b, .20, .03), push(b, -.05, .06), push(a, -.05, .06)], [0, 0, 1], [70, 68, 66], PAINTED, long, .25)
  // The stack stands on one of the party walls, at the ridge.
  const side = walls.filter(([p, q]) => Math.abs(depthOf(p) - depthOf(q)) > 1).find(([p, q]) => Math.min(depthOf(p), depthOf(q)) < ridge + .1 && Math.max(depthOf(p), depthOf(q)) > ridge - .1)
  if (!side) return
  const n = outward(...side), foot = depthOf(side[0]), t = (ridge * .72 - foot) / (depthOf(side[1]) - foot), spot = between(side[0], side[1], Math.max(0, Math.min(1, t)))
  const middle = [spot[0] - n[0] * .34, spot[1] - n[1] * .34], top = eave + rise + 1.15 + seed * .3
  mesh.box(middle, .74, .34, normal, eave + rise * .4, top, colour, PLAIN)
  small.box(middle, .82, .42, normal, top - .22, top - .08, COPING, PLAIN)
  for (let i = 0; i < 4; i++) small.box([middle[0] + normal[0] * (i - 1.5) * .36, middle[1] + normal[1] * (i - 1.5) * .36], .10, .10, dir, top, top + .42, POTS, PLAIN)
}
