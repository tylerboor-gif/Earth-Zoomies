// Parked cars seen from close by: bodies with rounded corners, a cabin with a curved roof, and round
// wheels. Every corner carries its own normal, so that light rolls over the metal without an edge.
// Further away the plain car of street-life.js stands in.
const SHINY = 6, PAINT = 0, GLASS = 1, WHEEL = 2, METAL = 3, SIGN = 6
const ARC = 8, SPOKES = 18

const blend = (a, b, t) => a + (b - a) * t
const smooth = t => t * t * (3 - 2 * t)

/** One outline seen from above, all the way round: the nose from left to right, a side, the tail and the other side. */
function outline(nose, tail, half, { bow, round, flanks }) {
  const points = [], arc = (at, sign) => {
    for (let i = 0; i <= ARC; i++) {
      const t = (i / ARC * 2 - 1) * sign, angle = t * Math.PI / 2, side = Math.sign(t) * Math.abs(Math.sin(angle)) ** .55
      points.push([at + sign * (bow * t * t + round * (1 - Math.cos(angle)) ** 1.6), side * half * (sign > 0 ? .93 : .94)])
    }
  }
  arc(nose, 1)
  for (const s of flanks) points.push([blend(nose, tail, s), half * (s < .2 || s > .85 ? .985 : 1)])
  arc(tail, -1)
  for (const s of flanks.slice().reverse()) points.push([blend(nose, tail, s), -half * (s < .2 || s > .85 ? .985 : 1)])
  return points
}

/** model: see CARS in street-life.js. sign: the colour of a taxi's roof sign, or nothing. */
export function closeCar(mesh, spot, dir, z, model, colour, sign) {
  const { long, wide, hood, roof, tail, heights: [bonnet, belt, top], boot } = model, half = wide / 2
  const at = (along, across, up) => {
    const a = long / 2 - along
    return [spot[0] + dir[0] * a - dir[1] * across, spot[1] + dir[1] * a + dir[0] * across, z + up]
  }
  const turned = ([a, b, c]) => {
    const size = Math.hypot(a, b, c) || 1
    return [(-dir[0] * a - dir[1] * b) / size, (-dir[1] * a + dir[0] * b) / size, c / size]
  }
  const mark = sign ? 1 : 0
  /** Skin between rings of points. style(row, column) gives [family, side, panel], or nothing for a gap. */
  const skin = (rings, closed, up, style) => {
    const wideCount = rings[0].length, cache = new Map()
    const normal = (r, c) => {
      const pick = (i, j) => rings[Math.max(0, Math.min(rings.length - 1, i))][closed ? (j + wideCount) % wideCount : Math.max(0, Math.min(wideCount - 1, j))]
      const a = pick(r, c - 1), b = pick(r, c + 1), d = pick(r - 1, c), e = pick(r + 1, c)
      const u = [0, 1, 2].map(k => b[k] - a[k]), v = [0, 1, 2].map(k => e[k] - d[k])
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const p = rings[r][c], out = up ? n[2] : n[0] * (p[0] - long / 2) / long + n[1] * p[1] / wide
      return turned(out < 0 ? n.map(value => -value) : n)
    }
    const corner = (r, c, look) => {
      const key = `${r}/${c}/${look}`
      if (!cache.has(key)) {
        const [family, side, panel] = look, [along, across, height] = rings[r][c]
        mesh.family = family
        cache.set(key, mesh.vertex(at(along, across, height), side ? along : across, height, long, side, colour, normal(r, c), SHINY, panel))
      }
      return cache.get(key)
    }
    for (let r = 1; r < rings.length; r++) for (let c = 0; c < (closed ? wideCount : wideCount - 1); c++) {
      const look = style(r - 1, c), next = (c + 1) % wideCount
      if (!look) continue
      const [a, b, d, e] = [corner(r - 1, c, look), corner(r - 1, next, look), corner(r, next, look), corner(r, c, look)]
      mesh.indices.push(a, b, d, a, d, e)
    }
  }
  // The height of the shoulder along the car: low at the nose, up over the hood, level to the boot.
  const shoulder = along => along < hood ? blend(bonnet - .17, belt - .03, smooth(Math.min(1, along / hood)) * .55 + .45 * Math.min(1, along / hood))
    : along < tail ? blend(belt - .03, boot, (along - hood) / (tail - hood)) : blend(boot, boot - .11, smooth(Math.min(1, (along - tail) / Math.max(.05, long - tail))))
  const flanks = [.12, .2, hood / long, .42, .56, .7, .8, .88]
  const rows = [[0, .075], [.13, .02], [.40, 0], [.66, .012], [.88, .035], [.97, .062], [1, .10]]
  const plan = outline(0, long, half, { bow: .07, round: .19, flanks }), count = plan.length, side = flanks.length
  const hull = rows.map(([share, inset]) => plan.map(([along, across], i) => {
    const near = i <= ARC ? 1 : i > ARC + side && i <= ARC * 2 + side + 1 ? -1 : 0, high = shoulder(along)
    return [along + near * inset * .8, across * (1 - inset / half * (near ? .7 : 1)), blend(.19, high, share)]
  }))
  const zone = c => c > 0 && c < ARC - 1 ? 2 : c > ARC + side + 1 && c < ARC * 2 + side ? 6 : 0
  skin(hull, true, false, (r, c) => zone(c) ? [PAINT, 0, zone(c)] : [PAINT, 1, mark])
  // The hood and the boot, slightly domed.
  const rim = hull.at(-1), across = Array.from({ length: ARC + 1 }, (_, i) => i / ARC * 2 - 1)
  const lid = (left, right) => across.map(t => [blend(left[0], right[0], (t + 1) / 2), blend(left[1], right[1], (t + 1) / 2), left[2] + .045 * (1 - t * t)])
  const pair = i => [rim[count - 1 - i], rim[ARC + 1 + i]]
  const front = [rim.slice(0, ARC + 1).map((p, i) => [...p.slice(0, 2), p[2] + .02 * (1 - across[i] ** 2)]), ...[0, 1, 2, 3].map(i => lid(...pair(i)))]
  skin(front, false, true, () => [PAINT, 0, 4])
  const last = rim.slice(ARC + side + 1, ARC * 2 + side + 2).reverse()
  skin([...[side - 3, side - 2, side - 1].map(i => lid(...pair(i))), last.map((p, i) => [...p.slice(0, 2), p[2] + .02 * (1 - across[i] ** 2)])], false, true, () => [PAINT, 0, 4])

  // The cabin: glass leaning in to a roof with soft edges.
  const flat = [.12, .3, .5, .7, .88], cabin = [0, .45, .86, .95, 1].map((share, k) => {
    const slope = share + .10 * Math.sin(share * Math.PI) * .5, pull = k === 4 ? .10 : 0
    const low = blend(hood - .06, roof[0], slope) + pull, high = blend(Math.min(tail, long - .16), roof[1], slope) - pull
    const reach = blend(half - .085, half - .25, share ** 1.35) - (k === 4 ? .09 : 0)
    return outline(low, high, reach, { bow: .13 * (1 - share * .4), round: .09, flanks: flat })
      .map(([along, x]) => [along, x, blend(belt - .07, top - .05, share) + (k === 4 ? .015 : 0) - (share < .1 && along > tail - .5 ? Math.max(0, belt - boot) : 0)])
  })
  const around = cabin[0].length, sides = flat.length, pillars = new Set([0, ARC - 1, ARC, ARC + sides + 1, ARC * 2 + sides, ARC * 2 + sides + 1, ARC + sides, around - 1])
  skin(cabin, true, false, (r, c) => {
    const ahead = c < ARC, behind = c > ARC + sides && c <= ARC * 2 + sides
    if (r > 1 || pillars.has(c)) return [PAINT, 0, 4]
    return ahead ? [GLASS, 0, 8] : behind ? [GLASS, 0, 10] : [GLASS, 2, mark]
  })
  const edge = cabin.at(-1), crown = k => [edge[around - 1 - k], edge[ARC + 1 + k]]
  const dome = (list, lift) => list.map((p, i) => [p[0], p[1], p[2] + lift * (1 - across[i] ** 2)])
  const rung = k => {
    const [left, right] = crown(k)
    return dome(across.map(t => [blend(left[0], right[0], (t + 1) / 2), blend(left[1], right[1], (t + 1) / 2), left[2]]), .055)
  }
  skin([dome(edge.slice(0, ARC + 1), .03), ...flat.map((_, k) => rung(k)), dome(edge.slice(ARC + sides + 1, ARC * 2 + sides + 2).reverse(), .03)], false, true, () => [PAINT, 0, 4])

  const quad = (points, normal, tint, family, st, size = 0) => {
    mesh.family = family
    const n = turned(normal), start = mesh.count
    points.forEach((p, i) => mesh.vertex(at(...p), ...(st?.[i] ?? [0, 0]), size, 0, tint, n, SHINY))
    mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  for (const s of [-1, 1]) {
    // A mirror on its foot.
    const m = hood + .40, x0 = half - .10, x1 = half + .13, y0 = belt + .01, y1 = belt + .15
    quad([[m, x0, y0 + .03], [m + .03, x1, y0], [m + .03, x1, y1], [m, x0, y1 - .02]].map(([a, b, c]) => [a, b * s, c]), [-1, s * .35, .25], colour, METAL)
    quad([[m + .03, x1, y0], [m + .13, x1 - .02, y0], [m + .13, x1 - .02, y1], [m + .03, x1, y1]].map(([a, b, c]) => [a, b * s, c]), [0, s, .1], colour, METAL)
    quad([[m + .13, x0, y0 + .03], [m + .13, x1 - .02, y0], [m + .13, x1 - .02, y1], [m + .13, x0, y1 - .02]].map(([a, b, c]) => [a, b * s, c]), [1, 0, 0], [40, 44, 50], METAL)
    quad([[m, x0, y1 - .02], [m + .03, x1, y1], [m + .13, x1 - .02, y1], [m + .13, x0, y1 - .02]].map(([a, b, c]) => [a, b * s, c]), [0, 0, 1], colour, METAL)
    for (const axle of [.82, long - .86]) {
      const face = (half + .012) * s, inner = (half - .2) * s, R = .335
      mesh.family = WHEEL
      const middle = mesh.vertex(at(axle, face - .02 * s, R), 0, 0, 0, 0, [30, 30, 31], turned([0, s, 0]), SHINY), disc = [], tread = []
      for (let k = 0; k < SPOKES; k++) {
        const angle = k / SPOKES * Math.PI * 2, c = Math.cos(angle), v = Math.sin(angle)
        disc.push(mesh.vertex(at(axle + c * R, face, R + v * R), c, v, 0, 0, [30, 30, 31], turned([0, s, 0]), SHINY))
        tread.push([face, inner].map(x => mesh.vertex(at(axle + c * R, x, R + v * R), 0, .97, 0, 0, [24, 24, 25], turned([c, 0, v]), SHINY)))
      }
      for (let k = 0; k < SPOKES; k++) {
        const n = (k + 1) % SPOKES
        mesh.indices.push(middle, disc[k], disc[n])
        // The arch hides the upper half.
        if (k >= SPOKES / 2) mesh.indices.push(tread[k][0], tread[n][0], tread[n][1], tread[k][0], tread[n][1], tread[k][1])
      }
    }
  }
  if (sign) {
    // The lit box on the roof, a little narrower at the top.
    const a = (roof[0] + roof[1]) / 2 - .25, low = top + .035, high = low + .19, w = .40, v = .35
    const box = [[a - .11, -w, low], [a - .11, w, low], [a - .07, v, high], [a - .07, -v, high]], back = [[a + .11, w, low], [a + .11, -w, low], [a + .07, -v, high], [a + .07, v, high]]
    quad(box, [-1, 0, .2], sign, SIGN, [[-1, 0], [1, 0], [1, 1], [-1, 1]])
    quad(back, [1, 0, .2], sign, SIGN, [[-1, 0], [1, 0], [1, 1], [-1, 1]])
    quad([box[3], box[2], back[3], back[2]], [0, 0, 1], sign, METAL)
    quad([box[1], back[0], back[3], box[2]], [0, 1, .2], sign, METAL)
    quad([back[1], box[0], box[3], back[2]], [0, -1, .2], sign, METAL)
  }
  mesh.family = 0
}
