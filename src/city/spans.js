// Bridges that hang from cables. The map has their towers and the lines of their roads, but not their cables, nor how high the roads are:
// the Golden Gate lay a few metres over the water, since each tile only knew its own piece of it, from shore to open sea.

const smooth = (low, high, value) => { const t = Math.max(0, Math.min(1, (value - low) / (high - low))); return t * t * (3 - 2 * t) }

/** axis: from south to north, [lat, lon, height of the road over the sea]. Only its ends may bend. */
const GOLDEN_GATE = {
  name: 'Golden Gate Bridge', middle: [37.81975, -122.47859], half: 13.7, deep: 7.6, over: 3.2, top: 223.5, thick: .47, hangers: 15.24, paint: [179, 93, 79], stone: [196, 189, 174],
  towers: [[37.814006, -122.477918], [37.825494, -122.47926]], feet: [[37.810957, -122.477518], [37.828592, -122.479599]],
  axis: [[37.80808, -122.47652, 55], [37.80850, -122.47687, 60], [37.80872, -122.47703, 63], [37.80912, -122.47724, 68], [37.80955, -122.47737, 72], [37.814006, -122.477918, 75], [37.825494, -122.47926, 75], [37.82855, -122.47960, 74],
    [37.82952, -122.47971, 73.5], [37.83029, -122.47982, 73], [37.83074, -122.47986, 73], [37.83113, -122.47997, 72.5], [37.83158, -122.48017, 72], [37.83183, -122.48034, 72], [37.83212, -122.48058, 71.5], [37.83232, -122.48079, 71]],
  // The map's buildings that belong to it: pylons reach over the road, and anchorages carry it.
  known: /^(pylon [ns][12]|(north|south) anchor(age)?)$/i,
}
const SPANS = [GOLDEN_GATE]

/** The bridge that touches this tile, or nothing. local: metres from the middle of the tile, for a latitude and longitude. */
export function spanNear(lat, lon, local, groundAt, reach = 2600) {
  const facts = SPANS.find(({ middle }) => Math.hypot((lat - middle[0]) * 111e3, (lon - middle[1]) * 111e3 * Math.cos(lat * Math.PI / 180)) < reach)
  if (!facts) return
  const line = facts.axis.map(([a, b, height]) => [...local(a, b), height]), runs = [0]
  for (let i = 1; i < line.length; i++) runs.push(runs[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
  const towers = facts.towers.map(([a, b]) => local(a, b)), feet = facts.feet.map(([a, b]) => local(a, b)), total = runs.at(-1)
  /** How far along the bridge a spot is, and how far beside its middle. */
  const along = (x, y) => {
    let best = { beside: Infinity }
    for (let i = 1; i < line.length; i++) {
      const [ax, ay, low] = line[i - 1], [bx, by, high] = line[i], long = runs[i] - runs[i - 1], t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long / long))
      const beside = Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t)
      if (beside < best.beside) best = { beside, at: runs[i - 1] + long * t, height: low + (high - low) * t, way: [(bx - ax) / long, (by - ay) / long] }
    }
    return best
  }
  const [from, to] = towers.map(([x, y]) => along(x, y).at)
  const arch = at => at > from && at < to ? facts.over * (1 - ((at - from) / (to - from) * 2 - 1) ** 2) : 0
  /** Height of the road. Near both ends it meets the ground. */
  const road = (x, y) => {
    const { at, height } = along(x, y), held = smooth(0, 70, Math.min(at, total - at))
    return held < 1 ? groundAt(x, y) * (1 - held) + (height + arch(at)) * held : height + arch(at)
  }
  const spot = at => {
    let i = 1
    while (i < runs.length - 1 && runs[i] < at) i++
    const t = (at - runs[i - 1]) / (runs[i] - runs[i - 1]), [a, b] = [line[i - 1], line[i]], long = runs[i] - runs[i - 1]
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], way: [(b[0] - a[0]) / long, (b[1] - a[1]) / long] }
  }
  return { facts, along, road, spot, ground: groundAt, towers, feet, total, from, to, on: (x, y) => along(x, y).beside < facts.half + 4 }
}

/** The lines of a street map in two lists: those that lie on the bridge, and all others. */
export function sortRoads(layer, span, toMetres, extent) {
  const mine = [], others = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), points = feature.properties.brunnel === 'bridge' && feature.type === 2 ? feature.loadGeometry().flat().map(({ x, y }) => toMetres(x * extent / layer.extent, y * extent / layer.extent)) : []
    ;(points.length && points.filter(p => span.on(...p)).length * 2 > points.length ? mine : others).push(i)
  }
  return [mine, others].map(list => ({ length: list.length, extent: layer?.extent, feature: i => layer.feature(list[i]) }))
}

/** One half of everything under and over the road, from the middle to an end: 0 the south, 1 the north. Returns its outline. */
export function raiseSpan(mesh, span, side) {
  const { facts, road, spot, from, to, total, ground } = span, { half, deep, top, thick, hangers, paint } = facts, middle = (from + to) / 2, tower = side ? to : from
  const along = span.along(...span.feet[side]).at, outer = side ? total - 12 : 12, toward = side ? 1 : -1
  const at = (s, beside, height) => { const { p, way } = spot(s); return [p[0] + way[1] * beside, p[1] - way[0] * beside, height] }
  const deck = s => { const { p } = spot(s); return road(...p) }
  const beam = (a, b, wide, tall = wide) => {
    const d = a.map((value, i) => b[i] - value), flat = Math.hypot(d[0], d[1]), long = Math.hypot(flat, d[2]) || 1, across = flat > .01 ? [-d[1] / flat, d[0] / flat, 0] : [1, 0, 0]
    const other = [d[1] * across[2] - d[2] * across[1], d[2] * across[0] - d[0] * across[2], d[0] * across[1] - d[1] * across[0]].map(value => value / long)
    for (const [way, way2, far, near] of [[across, other, wide, tall], [other, across, tall, wide]]) for (const sign of [-1, 1]) {
      const n = way.map(value => value * sign), start = mesh.count
      for (const [end, k] of [[a, -1], [a, 1], [b, 1], [b, -1]]) mesh.vertex(end.map((value, i) => value + n[i] * far / 2 + way2[i] * near / 2 * k), 0, 0, 0, 0, paint, n, 0, 3)
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
  }
  // The stiffening truss under both edges of the road, and the floor between them.
  const panel = 7.62 * 2, count = Math.round(Math.abs(outer - middle) / panel), stop = i => middle + (outer - middle) * i / count
  for (let i = 0; i < count; i++) {
    const [s, t] = [stop(i), stop(i + 1)], [hs, ht] = [deck(s) - .35, deck(t) - .35]
    for (const beside of [-half, half]) {
      beam(at(s, beside, hs), at(t, beside, ht), .6, .9)
      // Beyond the anchorages the road runs close over the land.
      const low = (side ? s > along + 105 : s < along - 105) ? 1.8 : deep
      beam(at(s, beside, hs - low), at(t, beside, ht - low), .6, .8)
      beam(at(s, beside, hs), at(s, beside, hs - low), .35)
      beam(i % 2 ? at(s, beside, hs) : at(s, beside, hs - low), i % 2 ? at(t, beside, ht - low) : at(t, beside, ht), .4)
      // The railing.
      beam(at(s, beside, hs + 1.55), at(t, beside, ht + 1.55), .12, .16)
      for (let k = 0; k < 4; k++) { const u = s + (t - s) * k / 4, h = hs + (ht - hs) * k / 4; beam(at(u, beside, h), at(u, beside, h + 1.5), .12) }
    }
    mesh.polygon([at(s, -half, hs + .32), at(s, half, hs + .32), at(t, half, ht + .32), at(t, -half, ht + .32)], [96, 96, 95], 0, { up: true })
    mesh.polygon([at(s, -half, hs - .3), at(t, -half, ht - .3), at(t, half, ht - .3), at(s, half, hs - .3)], [112, 84, 76], 0)
    beam(at(s, -half, hs - 1), at(s, half, hs - 1), .4, 1.2)
  }
  // The cables: a curve over the main span, a flatter one over the side span, and down to the anchorage.
  const lowest = deck(middle) + 3, main = s => lowest + (top - lowest) * ((s - middle) / (tower - middle)) ** 2
  const foot = deck(along) + 8, outside = s => { const t = (s - tower) / (along - tower); return top + (foot - top) * t - 4 * 13 * t * (1 - t) }
  for (const beside of [-half, half]) {
    const points = []
    for (let i = 0; i <= 24; i++) points.push([middle + (tower - middle) * i / 24, main])
    for (let i = 1; i <= 10; i++) points.push([tower + (along - tower) * i / 10, outside])
    const ends = points.map(([s, height]) => at(s, beside, height(s)))
    ends.push(at(along + toward * 95, beside, deck(along + toward * 95) - 2))
    for (let i = 1; i < ends.length; i++) round(mesh, ends[i - 1], ends[i], thick, paint)
    for (let s = middle + toward * hangers / 2; toward * (tower - s) > 6; s += toward * hangers) beam(at(s, beside, main(s)), at(s, beside, deck(s)), .16)
    for (let s = tower + toward * hangers; toward * (along - s) > 6; s += toward * hangers) if (outside(s) > deck(s) + 1) beam(at(s, beside, outside(s)), at(s, beside, deck(s)), .16)
  }
  // Fort Point lies under an arch of steel, and the way to the toll plaza on steel legs.
  if (!side) {
    const [low, high] = [along - 108, along - 7], bow = s => 17 + (deck(s) - deep - 2 - 17) * (1 - ((s - low) / (high - low) * 2 - 1) ** 2), step = (high - low) / 12
    for (const beside of [-half + 1, half - 1]) for (let i = 0; i < 12; i++) {
      const [s, u] = [low + step * i, low + step * (i + 1)]
      beam(at(s, beside, bow(s)), at(u, beside, bow(u)), .9, 1.6)
      if (i) beam(at(s, beside, bow(s)), at(s, beside, deck(s) - deep), .45)
    }
    for (let i = 1; i < 12; i++) beam(at(low + step * i, -half + 1, bow(low + step * i)), at(low + step * i, half - 1, bow(low + step * i)), .5)
  }
  for (let s = along + toward * 130; toward * (outer - s) > 15; s += toward * 46) {
    const top = deck(s) - 2, feetAt = [-half + 1, half - 1].map(beside => { const [x, y] = at(s, beside * 1.15, 0); return [x, y, ground(x, y) - 2] })
    if (top - feetAt[0][2] < 7 && top - feetAt[1][2] < 7) continue
    feetAt.forEach((foot, k) => beam(foot, at(s, (k ? 1 : -1) * (half - 1), top), 1, 1.3))
    beam(at(s, -half + 1, top), feetAt[1], .4)
    beam(at(s, half - 1, top), feetAt[0], .4)
  }
  const edge = beside => Array.from({ length: 7 }, (_, i) => at(middle + (outer - middle) * i / 6, beside, 0).slice(0, 2))
  return { ring: [...edge(-half), ...edge(half).reverse()], low: deck(middle) - deep, high: deck(middle), centre: spot((middle + outer) / 2).p }
}

/** A cable with six sides. */
function round(mesh, a, b, radius, colour) {
  const d = a.map((value, i) => b[i] - value), flat = Math.hypot(d[0], d[1]) || 1, long = Math.hypot(flat, d[2]), across = [-d[1] / flat, d[0] / flat, 0]
  const other = [d[1] * across[2] - d[2] * across[1], d[2] * across[0] - d[0] * across[2], d[0] * across[1] - d[1] * across[0]].map(value => value / long)
  const out = turn => across.map((value, i) => value * Math.cos(turn) + other[i] * Math.sin(turn)), put = (end, way) => end.map((value, i) => value + way[i] * radius)
  for (let k = 0; k < 6; k++) {
    const [one, two, n] = [k, k + 1, k + .5].map(value => out(value * Math.PI / 3)), start = mesh.count
    for (const point of [put(a, one), put(a, two), put(b, two), put(b, one)]) mesh.vertex(point, 0, 0, 0, 0, colour, n, 0, 3)
    mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
}
