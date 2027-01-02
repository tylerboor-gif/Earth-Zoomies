// Streets as builders lay them out: carriageways that meet in clean junctions, raised pavements up
// to the house fronts, and the lamps, signals, cars and benches along them.
// A street's own coordinates run across it (positive on the right hand side) and along it. Along
// starts at the stop line zone of its first junction, so the shader knows how far the next one is.
import { carSolids, parkedCar, pickCar } from '../cars/parking.js'
import { circleCurb } from './turning-circles.js'
import { layDecks } from './decks.js'
import { bench, bin, highLamp, hydrant, lantern, signalHead, turned } from './ironwork.js'
import { rectangle } from './elevated.js'
import { furnishHomes } from './home-street.js'
import { roadWidths } from './road-widths.js'

const DRIVEN = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'])
const CARRIAGE = 37, PAVEMENT = 38, JUNCTION = 39
const SHINY = 6
const GLASS = 1, METAL = 3
// How the shader tells the upright side of a kerb from other plain walls.
const KERB_FACE = 4
const ROAD_LIFT = .12, KERB = .13, SERVICE_LIFT = .09
const PIECE = 16
const BUILDING = 1, ROAD = 2, CROSSING = 4, TAKEN = 8
const CITY_KINDS = new Set(['apartments', 'shop', 'office', 'tower', 'civic', 'rowhouse', 'pavilion', 'deco', 'parking', 'arcade', 'church'])
const HOME_KINDS = new Set(['house', 'garage', 'shed'])
// The most small things in one tile, so that a dense city stays light.
const LIMITS = { cars: 320, lamps: 220, signals: 110, things: 180 }

export const REGIONS = { america: 0, britain: 1, europe: 2, mediterranean: 3, japan: 4, other: 5 }
const LEFT_HAND = [[49.8, 60.9, -11, 1.9], [30, 46, 128, 146], [-48, -10, 110, 180], [-35, -8, 25, 41], [5, 30, 68, 89.9], [5, 21, 97, 106], [-11, 6, 95, 141], [22.1, 22.6, 113.8, 114.5], [17.6, 18.6, -78.5, -76]]

/** How streets are paved, painted and driven here. */
export function streetStyle(lat, lon, style) {
  const left = LEFT_HAND.some(([south, north, west, east]) => lat > south && lat < north && lon > west && lon < east)
  const region = lon > -170 && lon < -50 && lat > 14 ? 'america' : style === 'britain' ? 'britain' : style === 'japan' ? 'japan' : style === 'mediterranean' ? 'mediterranean'
    : style === 'europe' || style === 'nordic' ? 'europe' : 'other'
  const within = (y, x, reach) => Math.hypot(lat - y, (lon - x) * Math.cos(lat * Math.PI / 180)) < reach
  const city = within(40.75, -73.97, .2) ? 'york' : within(51.51, -.1, .25) ? 'london' : within(48.86, 2.34, .12) ? 'paris' : undefined
  return { left, region, code: REGIONS[region], city, widths: roadWidths(lat, lon) }
}

const clamp = (value, min, max) => Math.max(min, Math.min(value, max))
const mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const chance = (a, b = 0) => {
  let h = Math.imul(Math.round(a * 8) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 8) + 0x7f4a7c15, 0xc2b2ae35)
  h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d)
  h = Math.imul(h ^ h >>> 12, 0x297a2d39)
  return ((h ^ h >>> 15) >>> 0) / 4294967296
}

/** One byte for each square metre of the tile: what already stands or runs there. */
class Plot {
  constructor(wide) {
    this.size = Math.ceil(wide) + 80
    this.cells = new Uint8Array(this.size * this.size)
  }

  at(x, y) {
    const i = Math.floor(x + this.size / 2), j = Math.floor(y + this.size / 2)
    return i < 0 || j < 0 || i >= this.size || j >= this.size ? 0 : this.cells[j * this.size + i]
  }

  mark(x, y, bit) {
    const i = Math.floor(x + this.size / 2), j = Math.floor(y + this.size / 2)
    if (i >= 0 && j >= 0 && i < this.size && j < this.size) this.cells[j * this.size + i] |= bit
  }

  fill(rings, bit) {
    const { size, cells } = this, half = size / 2
    let low = Infinity, high = -Infinity
    const hits = []
    for (const point of rings[0]) {
      if (point[1] < low) low = point[1]
      if (point[1] > high) high = point[1]
    }
    for (let j = Math.max(0, Math.floor(low + half)); j <= Math.min(size - 1, Math.floor(high + half)); j++) {
      const y = j - half + .5
      hits.length = 0
      for (const ring of rings) {
        for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
          const a = ring[i], b = ring[k]
          if ((a[1] > y) !== (b[1] > y)) hits.push((b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])
        }
      }
      if (hits.length === 2) {
        if (hits[0] > hits[1]) hits.reverse()
      } else hits.sort((a, b) => a - b)
      for (let k = 1; k < hits.length; k += 2) {
        const end = Math.min(size, Math.round(hits[k] + half)) + j * size
        for (let i = Math.max(0, Math.round(hits[k - 1] + half)) + j * size; i < end; i++) cells[i] |= bit
      }
    }
  }

  /** A straight strip of ground between two points. */
  strip(a, b, half, bit) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const nx = (a[1] - b[1]) / length * half, ny = (b[0] - a[0]) / length * half
    this.fill([[[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]]], bit)
  }
}

/** Roads as edges between junctions. Lines are cut wherever another road starts, ends or crosses. */
/** carried: whether the ground here is a street or bridge with a height of its own, so that nothing on it needs raising. */
export function network(layer, extent, toMetres, carried, widths = roadWidths(0, 0)) {
  const lines = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), tags = feature.properties, width = DRIVEN.has(tags.class) && widths[tags.class]
    if (feature.type !== 2 || !width || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    if (['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(tags.surface)) continue
    const bridge = tags.brunnel === 'bridge'
    for (const loop of feature.loadGeometry()) {
      const points = loop.map(({ x, y }) => toMetres(x * extent / layer.extent, y * extent / layer.extent)).filter((p, k, all) => !k || Math.hypot(p[0] - all[k - 1][0], p[1] - all[k - 1][1]) > .3)
      if (tags.oneway === -1) points.reverse()
      const raised = bridge && !(carried && points.filter(p => carried(...p)).length * 2 > points.length)
      if (points.length > 1) lines.push({ points, cls: tags.class, width, bridge, raised, oneway: Boolean(tags.oneway), layer: raised ? Number(tags.layer) || 1 : 0 })
    }
  }
  // Every place where two lines meet, as a cut on a segment of each.
  const SIZE = 40, cells = new Map(), segments = []
  lines.forEach((line, owner) => {
    for (let k = 1; k < line.points.length; k++) {
      const a = line.points[k - 1], b = line.points[k], segment = { a, b, owner, k, cuts: [] }
      segments.push(segment)
      for (let j = Math.floor((Math.min(a[1], b[1]) - 1) / SIZE); j <= Math.floor((Math.max(a[1], b[1]) + 1) / SIZE); j++) {
        for (let i = Math.floor((Math.min(a[0], b[0]) - 1) / SIZE); i <= Math.floor((Math.max(a[0], b[0]) + 1) / SIZE); i++) {
          const key = i * 4096 + j
          if (!cells.has(key)) cells.set(key, [])
          cells.get(key).push(segment)
        }
      }
    }
  })
  const near = (p, segment) => {
    const { a, b } = segment, dx = b[0] - a[0], dy = b[1] - a[1]
    const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy), 0, 1)
    return [t, Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])]
  }
  const done = new Set()
  for (const list of cells.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const s = list[i], q = list[j]
        if (s.owner === q.owner && Math.abs(s.k - q.k) < 2) continue
        const key = s.owner * 4e9 + s.k * 1e6 + q.owner * 1e3 + q.k + q.owner / 1e4
        if (done.has(key)) continue
        done.add(key)
        const level = lines[s.owner].layer === lines[q.owner].layer
        // Roads on different levels only join where one of them ends.
        for (const [p, other, end] of [[s.a, q, s.k === 1], [s.b, q, s.k === lines[s.owner].points.length - 1], [q.a, s, q.k === 1], [q.b, s, q.k === lines[q.owner].points.length - 1]]) {
          if (!level && !end) continue
          const [t, gap] = near(p, other)
          if (gap > .9) continue
          other.cuts.push({ t, p })
          const mine = other === q ? s : q
          mine.cuts.push({ t: p === mine.a ? 0 : 1, p })
        }
        if (!level) continue
        const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], ex = q.b[0] - q.a[0], ey = q.b[1] - q.a[1], cross = dx * ey - dy * ex
        if (Math.abs(cross) < 1e-6) continue
        const t = ((q.a[0] - s.a[0]) * ey - (q.a[1] - s.a[1]) * ex) / cross, u = ((q.a[0] - s.a[0]) * dy - (q.a[1] - s.a[1]) * dx) / cross
        if (t <= .001 || t >= .999 || u <= .001 || u >= .999) continue
        const p = [s.a[0] + dx * t, s.a[1] + dy * t]
        s.cuts.push({ t, p })
        q.cuts.push({ t: u, p })
      }
    }
  }
  const nodes = [], places = new Map()
  const nodeAt = p => {
    const x = Math.round(p[0] / 1.6), y = Math.round(p[1] / 1.6)
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const node = places.get(`${x + i}/${y + j}`)
      if (node && Math.hypot(node.p[0] - p[0], node.p[1] - p[1]) < 1.5) return node
    }
    const node = { p, arms: [] }
    places.set(`${x}/${y}`, node)
    nodes.push(node)
    return node
  }
  const edges = []
  const finish = (line, points) => {
    let length = 0
    for (let k = 1; k < points.length; k++) length += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1])
    const from = nodeAt(points[0]), to = nodeAt(points.at(-1))
    if (length < .5 || from === to && length < 12) return
    points[0] = from.p
    points[points.length - 1] = to.p
    edges.push({ ...line, line, points, length, from, to, half: line.width / 2, trims: [[0, 0], [0, 0]], cuts: [undefined, undefined], full: [false, false] })
  }
  let index = 0
  for (const line of lines) {
    let points = [line.points[0]]
    for (let k = 1; k < line.points.length; k++) {
      const { cuts, b } = segments[index++]
      cuts.sort((m, n) => m.t - n.t)
      for (const { p } of cuts) {
        const last = points.at(-1)
        if (points.length === 1 && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1.5) continue
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) > .3) points.push(p)
        finish(line, points)
        points = [p]
      }
      const last = points.at(-1)
      if (Math.hypot(b[0] - last[0], b[1] - last[1]) > .3) points.push(b)
    }
    if (points.length > 1) finish(line, points)
  }
  for (const edge of edges) {
    for (const [end, node] of [[0, edge.from], [1, edge.to]]) {
      const [a, b] = end ? [edge.points.at(-1), edge.points.at(-2)] : edge.points
      node.arms.push({ edge, end, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), real: edge.cls !== 'service' })
    }
  }
  for (const node of nodes) node.arms.sort((a, b) => a.angle - b.angle)
  return { edges, nodes }
}

/** Where two kerbs meet: how far along the first street, for lines this far from its middle and from the next one's. */
function meeting(own, other, turn, limit) {
  const s = Math.sin(turn)
  if (Math.abs(s) < .2) return Math.cos(turn) < 0 ? 0 : limit
  return clamp((other + own * Math.cos(turn)) / s, -own * 1.6, limit)
}

/** Cut every street back to where the others start. Sides: 0 left and 1 right, looking away from the junction. */
function shapeJunctions({ nodes }) {
  for (const node of nodes) {
    const { arms } = node
    const real = arms.filter(arm => arm.real)
    node.main = real.length > 1 ? real : arms
    node.full = node.main.length > 2
    for (const arm of arms) {
      const set = node.main.includes(arm) ? node.main : arms
      arm.half = arm.edge.half
      arm.trim = [0, 0]
      arm.pave = [0, 0]
      if (set.length < 2) continue
      const at = set.indexOf(arm), limit = arm.edge.length * (arm.edge.from === arm.edge.to ? .3 : .48)
      const left = set[(at + 1) % set.length], right = set[(at + set.length - 1) % set.length]
      arm.turn = [left.angle - arm.angle, arm.angle - right.angle].map(value => value <= 1e-6 ? value + 2 * Math.PI : value)
      arm.next = left
      arm.trim = [left, right].map((other, side) => meeting(arm.edge.half, other.edge.half, arm.turn[side], limit))
      arm.edge.full[arm.end] = node.full && set === node.main
    }
  }
}

/** Walk along an edge: the point, its left hand side and the slant that keeps the width through a bend. */
function walk({ points }) {
  const stations = [], sides = []
  for (let k = 1; k < points.length; k++) {
    const dx = points[k][0] - points[k - 1][0], dy = points[k][1] - points[k - 1][1], length = Math.hypot(dx, dy) || 1
    sides.push([-dy / length, dx / length, length])
  }
  let travel = 0
  points.forEach((p, k) => {
    const a = sides[Math.max(0, k - 1)], b = sides[Math.min(sides.length - 1, k)]
    const x = a[0] + b[0], y = a[1] + b[1], size = Math.hypot(x, y)
    const across = size < .5 ? [b[0], b[1]] : [x, y].map(value => value / Math.max(size * .65, x * b[0] + y * b[1]))
    stations.push({ p, across, s: travel })
    travel += sides[k]?.[2] ?? 0
  })
  return s => {
    let k = 1
    while (k < stations.length - 1 && stations[k].s < s) k++
    const a = stations[k - 1], b = stations[k], span = b.s - a.s || 1, t = (s - a.s) / span
    const [nx, ny] = sides[k - 1]
    // Only the bend itself is slanted.
    const across = t <= 1e-4 && k > 1 ? a.across : t >= 1 - 1e-4 && k < stations.length - 1 ? b.across : [nx, ny]
    return { p: mix2(a.p, b.p, t), across, normal: [nx, ny] }
  }
}

function stops(edge, from, to, step = PIECE) {
  const list = [from]
  let s = 0
  for (let k = 1; k < edge.points.length - 1; k++) {
    s += Math.hypot(edge.points[k][0] - edge.points[k - 1][0], edge.points[k][1] - edge.points[k - 1][1])
    if (s > from + .2 && s < to - .2) list.push(s)
  }
  list.push(to)
  return list.flatMap((value, i) => {
    if (!i) return [value]
    const pieces = Math.max(1, Math.ceil((value - list[i - 1]) / step))
    return Array.from({ length: pieces }, (_, n) => list[i - 1] + (value - list[i - 1]) * (n + 1) / pieces)
  })
}

// As in place/yards.js: beside a building of so many square metres a wide paved block is a car park. Beside a shop or an office it is, too.
const LARGE = 900
function boxOf(ring) {
  const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), area: Math.abs(ring.reduce((sum, [x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + x * q - p * y }, 0)) / 2 }
}

/**
 * The street surfaces of one tile. Returns the plan that furnish() needs.
 * place: { groundAt, toMetres, extent, wide, style, buildings, crowded, bridges: see landingsBeyond() in place/bridges.js, circles: see turning-circles.js }
 */
export function layStreets(mesh, layer, place) {
  const { groundAt, toMetres, extent, wide, buildings, crowded, style, carried, overWater, rounded, wet = () => false, bridges = [], circles = [] } = place
  const web = network(layer, extent, toMetres, carried, style.widths)
  const plot = new Plot(wide)
  const settled = new Map(), lots = []
  for (const { metres, kind, bottom, centre, garden } of buildings) {
    const box = boxOf(metres[0])
    if (box.area > LARGE || box.area > 250 && CITY_KINDS.has(kind)) lots.push(box)
    if (!(bottom > 3)) plot.fill(metres, BUILDING)
    const weight = garden ? -1 : CITY_KINDS.has(kind) ? 1 : HOME_KINDS.has(kind) ? -1 : 0
    if (!weight) continue
    const key = `${Math.floor(centre[0] / 50)}/${Math.floor(centre[1] / 50)}`
    const count = settled.get(key) ?? [0, 0]
    count[weight > 0 ? 0 : 1]++
    settled.set(key, count)
  }
  const builtUp = ([x, y]) => {
    let city = 0, homes = 0
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const count = settled.get(`${Math.floor(x / 50) + i}/${Math.floor(y / 50) + j}`)
      city += count?.[0] ?? 0
      homes += count?.[1] ?? 0
    }
    return city > 2 && city > homes * .7 ? city : 0
  }
  const { edges, nodes } = web
  const middles = new Map()
  for (const edge of edges) {
    edge.at = walk(edge)
    // For Unreal's paving: the lanes of a car park are one pour with its bays, those among homes are streets.
    const [mx, my] = edge.at(edge.length / 2).p
    edge.lot = rounded && edge.cls === 'service' && lots.some(({ x0, y0, x1, y1 }) => mx > x0 - 45 && my > y0 - 45 && mx < x1 + 45 && my < y1 + 45)
    const around = crowded ? builtUp(edge.at(edge.length / 2).p) : 0
    edge.city = around > 0
    edge.dense = around > 7
    edge.paved = edge.city && !edge.raised && !['motorway', 'trunk', 'service'].includes(edge.cls)
    edge.points.forEach((p, k) => {
      if (k) for (let s = 0; s < 1; s += 4 / Math.max(4, Math.hypot(p[0] - edge.points[k - 1][0], p[1] - edge.points[k - 1][1]))) {
        const [x, y] = mix2(edge.points[k - 1], p, s), key = Math.floor(x / 5) * 8192 + Math.floor(y / 5)
        if (edge.cls !== 'service') middles.set(key, edge)
      }
    })
  }
  // Maps give a class but no width. In a city the gap between the house fronts tells the rest.
  const room = (edge, s, side, reach) => {
    const { p, normal } = edge.at(s), sign = side ? -1 : 1
    for (let d = 2; d <= reach; d += .5) {
      const x = p[0] + normal[0] * d * sign, y = p[1] + normal[1] * d * sign
      if (plot.at(x, y) & BUILDING) return d
      if (d > 4) {
        const other = middles.get(Math.floor(x / 5) * 8192 + Math.floor(y / 5))
        if (other && other.line !== edge.line && other.from !== edge.from && other.to !== edge.to && other.from !== edge.to && other.to !== edge.from) return Math.max(edge.width / 2 + .6, d / 2 + .3)
      }
    }
    return reach + 2
  }
  const rooms = new Map()
  for (const edge of edges) {
    if (!edge.paved) continue
    if (!rooms.has(edge.line)) rooms.set(edge.line, [])
    for (let s = Math.min(8, edge.length / 2); s < edge.length; s += 14) rooms.get(edge.line).push(Math.min(room(edge, s, 0, 18), room(edge, s, 1, 18)))
  }
  for (const [line, found] of rooms) {
    found.sort((a, b) => a - b)
    const gap = found[found.length >> 2], usual = line.width / 2
    line.half = clamp(gap - clamp(gap * .3, 1.2, 4), Math.min(usual, 2.1), usual + (gap > 18 ? .5 : line.width > 7 ? 4 : 2))
  }
  for (const edge of edges) edge.half = edge.paved ? edge.line.half ?? edge.half : edge.half
  shapeJunctions(web)

  const angles = new Map()
  for (const edge of edges) {
    const { normal } = edge.at(edge.length / 2)
    edge.lay = ((Math.atan2(normal[1], normal[0]) / (Math.PI / 2)) % 1 + 1) % 1
    const key = Math.round(edge.lay * 24) % 24
    angles.set(key, (angles.get(key) ?? 0) + edge.length)
  }
  const main = ([...angles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0) / 24
  for (const edge of edges) if (Math.min(Math.abs(edge.lay - main), 1 - Math.abs(edge.lay - main)) < .09) edge.lay = main

  mesh.anchor = [0, 0]
  mesh.sink = 0
  const own = ([x, y]) => Math.abs(x) <= wide / 2 && Math.abs(y) <= wide / 2
  const up = [0, 0, 1]
  const tone = [86, 87, 88]
  const paveTone = { america: style.city === 'york' ? [150, 147, 140] : [166, 162, 152], britain: [158, 150, 134], europe: style.city === 'paris' ? [118, 118, 118] : [146, 143, 137],
    mediterranean: [160, 152, 140], japan: [158, 146, 134], other: [156, 150, 140] }[style.region]
  const level = edge => edge.cls === 'service' ? SERVICE_LIFT : ROAD_LIFT
  layDecks(web, { groundAt, own, wet, bridges })
  const decks = new Map()
  for (const edge of edges) if (edge.raised) for (let s = 0; s <= edge.length; s += 2) {
    const { p } = edge.at(s), key = `${Math.floor(p[0] / 16)}/${Math.floor(p[1] / 16)}`
    if (!decks.has(key)) decks.set(key, [])
    decks.get(key).push({ edge, p, reach: edge.half + 5, height: edge.deck(...p, s) })
  }
  const decksBy = (x, y) => {
    const i = Math.floor(x / 16), j = Math.floor(y / 16), list = []
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) for (const one of decks.get(`${i + u}/${j + v}`) ?? []) {
      const far = Math.hypot(one.p[0] - x, one.p[1] - y)
      if (far < one.reach) list.push({ ...one, far })
    }
    return list
  }
  /** Whether another bridge runs below this one here. */
  const lower = (edge, p, top) => decksBy(...p).some(one => one.edge !== edge && one.height < top - 2)

  // Pavements are cut only by real streets. They run on across alleys and drives.
  for (const node of nodes) {
    const streets = node.arms.filter(arm => arm.real)
    streets.forEach((arm, i) => {
      if (streets.length < 2) return
      const left = streets[(i + 1) % streets.length], right = streets[(i + streets.length - 1) % streets.length]
      const { edge } = arm, limit = edge.length * .48
      const turns = [left.angle - arm.angle, arm.angle - right.angle].map(value => value <= 1e-6 ? value + 2 * Math.PI : value)
      arm.neighbours = [left, right]
      arm.turns = turns
      arm.pave = [left, right].map((other, side) => meeting(edge.half, other.edge.half, turns[side], limit))
      arm.limit = limit
    })
  }
  const armOf = (edge, end) => (end ? edge.to : edge.from).arms.find(arm => arm.edge === edge && arm.end === end)
  // A suburban street has a narrow concrete gutter instead of a pavement.
  for (const edge of edges) edge.rim = edge.half + (edge.paved || edge.raised || edge.cls === 'service' || !crowded ? 0 : .32)
  // The street that leads to a round end stops where its curbs begin to open.
  const rounds = []
  for (const circle of circles) {
    const node = own(circle.p) && nodes.find(({ p }) => Math.hypot(p[0] - circle.p[0], p[1] - circle.p[1]) < 1.6), arms = node ? node.arms.filter(arm => arm.real) : []
    if (arms.length !== 1 || arms[0].edge.paved || arms[0].edge.raised || circle.r < arms[0].edge.rim + 1) continue
    const [{ edge, end }] = arms, spot = s => edge.at(end ? edge.length - s : s).p, first = spot(Math.min(6, edge.length / 2)), long = Math.hypot(first[0] - node.p[0], first[1] - node.p[1]) || 1
    const way = [0, 1].map(k => (first[k] - node.p[k]) / long)
    // As far as the street runs straight, its curbs can bend out to the circle.
    let clear = 0
    while (clear + 1 < edge.length * .7 && clear < 24) { const [x, y] = spot(clear + 1); if (Math.abs((x - node.p[0]) * way[1] - (y - node.p[1]) * way[0]) > .35) break; clear++ }
    const round = circleCurb({ p: node.p, r: circle.r }, { way, half: edge.rim, clear })
    if (round.mouth > edge.length * .8) continue
    rounds.push({ edge, node, way, ...round })
    edge.mouths = [edge.mouths?.[0] ?? 0, edge.mouths?.[1] ?? 0]
    edge.mouths[end] = round.mouth
  }

  for (const edge of edges) {
    const { half, length } = edge, ends = [armOf(edge, 0), armOf(edge, 1)]
    // Left of the way along is the right hand side as seen from the far end.
    const cut = [ends[0].trim, [ends[1].trim[1], ends[1].trim[0]]]
    for (const end of [0, 1]) if (edge.mouths?.[end]) cut[end] = [edge.mouths[end], edge.mouths[end]]
    const start = [Math.max(...cut[0]), Math.max(...cut[1])]
    edge.start = edge.full[0] || edge.mouths?.[0] ? Math.max(0, start[0]) : 0
    edge.stop = edge.full[1] || edge.mouths?.[1] ? length - Math.max(0, start[1]) : length
    edge.clear = edge.stop - edge.start
    const major = ({ arms }) => arms.filter(arm => arm.real && arm.edge.width >= 8 && arm.edge.city).length > 1
    edge.signals = [edge.from, edge.to].map((node, end) => edge.full[end] && edge.city && major(node))
    const widest = node => Math.max(...node.main.map(arm => arm.edge.width))
    const crossing = [edge.from, edge.to].map((node, end) => edge.full[end] && edge.paved && half >= 2.8 && edge.clear > 16
      && (edge.signals[end] || (style.region === 'britain' ? false : style.region === 'america' || chance(...node.p) < .75)))
    const halt = [edge.from, edge.to].map((node, end) => edge.full[end] && edge.clear > 12 && (edge.signals[end] || edge.width < widest(node) || node.main.length > 3))
    edge.crossing = crossing
    const parkable = edge.city && !edge.raised && ['minor', 'tertiary', 'secondary', 'primary'].includes(edge.cls)
      && !(overWater && overWater(...edge.at(edge.length / 2).p))
    const spare = half * 2 - (edge.oneway ? 3 : 5.4)
    edge.parking = [parkable && spare >= 4.4, parkable && spare >= 2.2].map(Boolean)
    if (style.left) edge.parking.reverse()
    const lanesWide = half * 2 - (edge.parking[0] ? 2.2 : 0) - (edge.parking[1] ? 2.2 : 0)
    let lanes = Math.max(1, Math.round(lanesWide / 3.35))
    if (!edge.oneway) lanes = Math.max(2, lanes - lanes % 2)
    if (edge.cls === 'service') lanes = 1
    mesh.seed = chance(...edge.points[0])
    mesh.sink = lanes
    mesh.family = style.code + (style.left ? 8 : 0) + (edge.city ? 16 : 0) + (edge.cls === 'service' ? 32 : 0) + (edge.cls === 'motorway' || edge.cls === 'trunk' ? 64 : 0)
    const flags = (crossing[0] ? 1 : 0) + (crossing[1] ? 2 : 0) + (halt[0] ? 4 : 0) + (halt[1] ? 8 : 0) + (edge.oneway ? 16 : 0) + (edge.parking[0] ? 32 : 0) + (edge.parking[1] || edge.lot ? 64 : 0)
    const lift = level(edge)
    const height = edge.deck ?? ((x, y) => groundAt(x, y) + lift)
    edge.height = height

    const low = Math.max(cut[0][0], cut[0][1]), high = length - Math.max(cut[1][0], cut[1][1])
    if (high > low) {
      const { rim } = edge
      edge.look = { seed: mesh.seed, sink: lanes, family: mesh.family, flags }
      const list = stops(edge, low, high)
      let last
      list.forEach((s, i) => {
        const first = i === 0, final = i === list.length - 1
        const row = [0, 1].map(side => {
          const at = first ? cut[0][side] : final ? length - cut[1][side] : s
          const { p, across } = edge.at(at), sign = side ? -1 : 1
          const x = p[0] + across[0] * rim * sign, y = p[1] + across[1] * rim * sign
          return mesh.vertex([x, y, height(x, y, clamp(at, 0, length))], -rim * sign, at - edge.start, half, edge.clear, tone, up, CARRIAGE, flags)
        })
        if (last && own(edge.at((s + list[i - 1]) / 2).p)) {
          mesh.indices.push(last[0], last[1], row[1], last[0], row[1], row[0])
          if (edge.raised) for (const side of [0, 1]) {
            const a = mesh.point(last[side]), b = mesh.point(row[side]), n = edge.at((s + list[i - 1]) / 2).normal.map(value => side ? -value : value)
            mesh.wall(a, b, [a[2] - .9, b[2] - .9], [a[2] + .85, b[2] + .85], a[2], 1, n, [158, 156, 150], 0, 3)
          }
          // From below one sees its slab, not the sky.
          if (edge.raised) {
            const under = [last[0], last[1], row[1], row[0]].map(index => { const [x, y, z] = mesh.point(index); return [x, y, z - .9] })
            mesh.polygon(under, [122, 120, 115], 0)
          }
        }
        last = row
      })
    }
    if (!edge.raised) {
      const list = stops(edge, 0, length)
      for (let i = 1; i < list.length; i++) plot.strip(edge.at(list[i - 1]).p, edge.at(list[i]).p, half + .2, ROAD)
      for (const end of [0, 1]) if (edge.full[end]) {
        const s = end ? edge.stop : edge.start, reach = crossing[end] ? 4.6 : 1.5
        plot.strip(edge.at(clamp(s - (end ? reach : 0), 0, length)).p, edge.at(clamp(s + (end ? 0 : reach), 0, length)).p, half + 4, CROSSING)
      }
    }
  }

  // What carries a bridge: a beam across on round columns, closer together over land than over water, and never on a street below.
  const standing = (x, y) => !(plot.at(x, y) & (ROAD | CROSSING | BUILDING))
  for (const edge of edges) if (edge.raised && edge.rim) {
    const wide = edge.rim > 6.5 ? edge.rim * .55 : 0, thick = edge.rim > 6.5 ? .75 : .6
    for (let s = 14, next; s < edge.length - 6; s += next) {
      const { p, normal } = edge.at(s), feet = wide ? [-wide, wide].map(off => [p[0] + normal[0] * off, p[1] + normal[1] * off]) : [p]
      next = wet(...p) ? 62 : 34
      const top = edge.height(...p, s) - .9, lows = feet.map(foot => groundAt(...foot))
      if (!own(p) || top - Math.max(...lows) < 3.2 || lower(edge, p, top)) { next = 6; continue }
      if (!feet.every(foot => standing(...foot))) { next = 5; continue }
      const way = [normal[1], -normal[0]]
      mesh.box(p, thick, edge.rim * .92, way, top - 1.3, top, [150, 148, 142])
      feet.forEach((foot, k) => post(mesh, foot, thick, lows[k] - 1, top - 1.3, [146, 144, 138], 8))
    }
  }

  // The asphalt inside each junction, from kerb corner to kerb corner.
  mesh.sink = 0
  for (const node of nodes) {
    if (node.main.length < 2 || !own(node.p)) continue
    const ring = []
    for (const arm of node.main) {
      const { edge, end } = arm, sign = end ? -1 : 1
      for (const side of [1, 0]) {
        const at = end ? edge.length - arm.trim[side] : arm.trim[side]
        const { p, across } = edge.at(at), out = (side ? -1 : 1) * sign * (edge.rim ?? edge.half)
        ring.push([p[0] + across[0] * out, p[1] + across[1] * out])
      }
    }
    if (node.main.length === 2 && node.main.every(arm => Math.max(...arm.trim) < .3)) continue
    const [{ edge }] = node.main
    mesh.seed = .5
    mesh.family = style.code + (edge.city ? 16 : 0)
    const height = (x, y) => edge.height(x, y, edge.from === node ? 0 : edge.length)
    // Whether only the lanes of a car park meet here, for Unreal's paving.
    const lot = Number(node.main.every(arm => arm.edge.lot))
    const middle = mesh.vertex([...node.p, height(...node.p)], 0, 0, lot, 0, tone, up, JUNCTION)
    const around = ring.map(p => mesh.vertex([...p, height(...p)], 0, 0, lot, 0, tone, up, JUNCTION))
    around.forEach((index, i) => {
      const a = ring[i], b = ring[(i + 1) % ring.length]
      if ((a[0] - node.p[0]) * (b[1] - node.p[1]) - (a[1] - node.p[1]) * (b[0] - node.p[0]) > .02) mesh.indices.push(middle, index, around[(i + 1) % ring.length])
    })
    if (rounded) for (const arm of node.main) {
      const other = arm.next, turn = arm.turn?.[0]
      if (!other || [arm, other].some(({ edge }) => edge.paved || edge.raised || !edge.look) || !(turn > .45 && turn < 2.75)) continue
      // The lines of both curbs meet here, and the lawn begins between them.
      const [one, two] = [arm, other].map(({ edge, end, trim }, k) => {
        const sign = end ? -1 : 1, { p, normal } = edge.at(end ? edge.length - trim[k] : trim[k]), left = normal.map(value => value * sign)
        return { edge, way: [left[1], -left[0]], foot: [0, 1].map(axis => p[axis] + left[axis] * edge.rim * (k ? -1 : 1)) }
      })
      const corner = mix2(one.foot, two.foot, .5), half = turn / 2, t = Math.min(5.5 / Math.tan(half), 8, one.edge.length * .4, two.edge.length * .4), r = t * Math.tan(half)
      if (Math.hypot(one.foot[0] - two.foot[0], one.foot[1] - two.foot[1]) > 1.5 || r < .8) continue
      const along = ({ way }, far) => [0, 1].map(axis => corner[axis] + way[axis] * far), [from, to] = [along(one, t), along(two, t)]
      const middle = mix2(from, to, .5), lean = Math.hypot(middle[0] - corner[0], middle[1] - corner[1]) || 1, hub = [0, 1].map(axis => corner[axis] + (middle[axis] - corner[axis]) / lean * r / Math.sin(half))
      const begin = Math.atan2(from[1] - hub[1], from[0] - hub[0]), sweep = Math.atan2(to[1] - hub[1], to[0] - hub[0]) - begin, swing = sweep > Math.PI ? sweep - 2 * Math.PI : sweep < -Math.PI ? sweep + 2 * Math.PI : sweep, parts = Math.max(3, Math.ceil(r * Math.abs(swing) / .9))
      const gutter = one.edge.rim > one.edge.half && two.edge.rim > two.edge.half ? .32 : 0, arc = Array.from({ length: parts + 1 }, (_, k) => [Math.cos(begin + swing * k / parts), Math.sin(begin + swing * k / parts)])
      const ringAt = far => arc.map(([x, y]) => [hub[0] + x * far, hub[1] + y * far]), into = (p, { way }, sign) => [p[0] + way[1] * .4 * sign, p[1] - way[0] * .4 * sign]
      // The fill covers the sharp corner and its gutters.
      const inner = [0, 1].map(axis => corner[axis] - (middle[axis] - corner[axis]) / lean * .4 / Math.sin(half)), outline = [into(from, one, 1), ...ringAt(r + gutter), into(to, two, -1)]
      const z = ([x, y], up) => [x, y, height(x, y) + up]
      mesh.seed = .5
      mesh.sink = 0
      const start = mesh.vertex(z(inner, .012), 0, 0, lot, 0, tone, up, JUNCTION), line = outline.map(p => mesh.vertex(z(p, .012), 0, 0, lot, 0, tone, up, JUNCTION))
      for (let k = 1; k < line.length; k++) mesh.indices.push(start, ...swing < 0 ? [line[k - 1], line[k]] : [line[k], line[k - 1]])
      if (!gutter) continue
      const { look, half: wideHalf } = one.edge, inside = ringAt(r), outside = ringAt(r + gutter)
      Object.assign(mesh, { seed: look.seed, sink: look.sink, family: look.family })
      let last
      inside.forEach((p, k) => {
        const far = k / parts * r * Math.abs(swing), row = [[outside[k], wideHalf], [p, one.edge.rim]].map(([q, across]) => mesh.vertex(z(q, .014), across, 20 + far, wideHalf, 400, tone, up, CARRIAGE, 0))
        if (last) mesh.indices.push(...swing < 0 ? [last[1], row[1], row[0], last[1], row[0], last[0]] : [last[0], row[0], row[1], last[0], row[1], last[1]])
        last = row
      })
      mesh.sink = 0
      mesh.seed = .5
      mesh.family = style.code + (edge.city ? 16 : 0)
    }
    if (!edge.raised) for (const arm of node.main) plot.strip(node.p, arm.edge.at(arm.end ? arm.edge.length - Math.max(.1, ...arm.trim) : Math.max(.1, ...arm.trim)).p, arm.edge.half + .5, ROAD | CROSSING)
  }

  // Round ends, with one gutter around it all.
  for (const { edge, node, ring, out, mouth, way } of rounds) if (edge.look) {
    const gutter = edge.rim - edge.half, within = ring.map((p, k) => [p[0] - out[k][0] * gutter, p[1] - out[k][1] * gutter])
    const at = ([x, y], up) => [x, y, groundAt(x, y) + level(edge) + up], middle = [0, 1].map(k => node.p[k] + way[k] * Math.min(2, mouth / 4))
    Object.assign(mesh, { seed: .5, sink: 0, family: style.code })
    // In rings, so that it follows the ground.
    let last
    for (const share of [.34, .67, 1]) {
      const row = within.map(p => mesh.vertex(at(mix2(middle, p, share), 0), 0, 0, 0, 0, tone, up, JUNCTION))
      if (!last) { const hub = mesh.vertex(at(middle, 0), 0, 0, 0, 0, tone, up, JUNCTION); for (let k = 1; k < row.length; k++) mesh.indices.push(hub, row[k - 1], row[k]); mesh.indices.push(hub, row.at(-1), row[0]) }
      else for (let k = 0; k < row.length; k++) { const before = (k || row.length) - 1; mesh.indices.push(last[before], row[before], row[k], last[before], row[k], last[k]) }
      last = row
    }
    if (gutter) {
      Object.assign(mesh, { seed: edge.look.seed, sink: edge.look.sink, family: edge.look.family })
      let far = 20, before
      ring.forEach((p, k) => {
        if (k) far += Math.hypot(p[0] - ring[k - 1][0], p[1] - ring[k - 1][1])
        const row = [[within[k], edge.half], [p, edge.rim]].map(([q, across]) => mesh.vertex(at(q, 0), across, far, edge.half, 400, tone, up, CARRIAGE, 0))
        if (before) mesh.indices.push(before[0], before[1], row[1], before[0], row[1], row[0])
        before = row
      })
    }
    plot.fill([ring], ROAD)
  }

  // Pavements, as wide as the space in front of the buildings.
  mesh.sink = 0
  const kerbTone = style.region === 'america' ? [168, 165, 156] : [150, 148, 144]
  // from, to: how far along the street, so that its stones run on from one piece to the next.
  const kerb = (a, b, normal, from, to) => mesh.upClose(() => {
    const drop = KERB + .05, n = [normal[0], normal[1], 0], start = mesh.count
    for (const [p, along, up] of [[a, from, -drop], [b, to, -drop], [b, to, 0], [a, from, 0]]) mesh.vertex([p[0], p[1], p[2] + up], along, up, 1, 1, kerbTone, n, 0, KERB_FACE)
    mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  })
  const slab = (p, u, v, size) => {
    const z = groundAt(...p) + ROAD_LIFT + KERB
    return mesh.vertex([p[0], p[1], z], u, v, size, 0, paveTone, up, PAVEMENT)
  }
  for (const edge of edges) {
    edge.walks = [undefined, undefined]
    if (!edge.paved) continue
    const { half, length } = edge
    const ends = [armOf(edge, 0), armOf(edge, 1)]
    mesh.family = style.code + (style.city === 'paris' ? 8 : 0) + (style.city === 'york' ? 16 : 0)
    for (const side of [0, 1]) {
      const sign = side ? -1 : 1
      const inner = [ends[0].pave[side], length - ends[1].pave[1 - side]]
      const corner = [0, 1].map(end => {
        const arm = ends[end], seen = end ? 1 - side : side, other = arm.neighbours?.[seen], turn = arm.turns?.[seen]
        const round = other && other.edge.paved && turn > .85 && turn < 2.4 && arm.pave[seen] < arm.limit - .5
        return { arm, seen, other, turn, round }
      })
      // A scrap of pavement between two crossings reads as a slab lying in the road.
      if (inner[1] - inner[0] < 6) continue
      const list = stops(edge, inner[0], inner[1], 13)
      const widths = list.map((s, i) => {
        const probe = clamp(s, inner[0] + (i ? 0 : 2), inner[1] - (i === list.length - 1 ? 2 : 0))
        const free = room(edge, probe, side, half + 12)
        return free > half + 12 ? NaN : clamp(free - half + .5, 0, 12)
      })
      // Where nothing stands near by, go on as before, up to the usual width of a pavement.
      const known = widths.filter(value => value >= 0), typical = known.length ? Math.min(5, known.reduce((sum, value) => sum + value, 0) / known.length) : edge.dense ? 4.5 : 2.6
      widths.forEach((value, i) => { if (!(value >= 0)) widths[i] = typical })
      const raw = widths.slice()
      for (let i = 1; i < raw.length - 1; i++) widths[i] = raw.slice(i - 1, i + 2).sort((a, b) => a - b)[1]
      const usual = widths.slice().sort((a, b) => a - b)[widths.length >> 1]
      edge.walks[side] = { from: inner[0], to: inner[1], width: usual }
      // Round corners start this far back from where the kerbs would meet.
      const radius = Math.min(style.region === 'america' ? 4 : 2.6, usual, (inner[1] - inner[0]) * .3)
      corner.forEach(item => { item.radius = item.round && radius > .8 ? radius : 0 })
      let last, lastAt, previous
      list.forEach((s, i) => {
        const end = i === 0 ? 0 : i === list.length - 1 ? 1 : -1, width = widths[i]
        const place = off => {
          let at = s
          if (end >= 0) {
            const { arm, seen, other, turn, radius } = corner[end]
            let back = arm.pave[seen]
            if (other && off > half) {
              // Inside a corner the pavement ends at the other kerb. Outside a bend the two meet at their outer edges.
              back = meeting(off, other.edge.half + (turn > Math.PI && other.edge.paved ? off - half : 0), turn, arm.limit)
            }
            if (off === half) back += radius
            at = end ? length - back : back
          }
          const { p, across } = edge.at(at)
          return [[p[0] + across[0] * off * sign, p[1] + across[1] * off * sign], at]
        }
        const [a, sa] = place(half), [b, sb] = place(half + Math.max(width, .05))
        mesh.seed = edge.lay
        const row = [slab(a, 0, sa, width), slab(b, width, sb, width)]
        if (last && Math.max(width, previous) > .35 && own(edge.at((s + list[i - 1]) / 2).p)) {
          mesh.indices.push(last[0], last[1], row[1], last[0], row[1], row[0])
          const n = edge.at((s + list[i - 1]) / 2).normal.map(value => -value * sign)
          kerb(mesh.point(last[0]), mesh.point(row[0]), n, lastAt, sa)
        }
        last = row
        lastAt = sa
        previous = width
      })
      corner.forEach(({ arm, seen, radius }, end) => {
        const at = end ? length - arm.pave[seen] : arm.pave[seen]
        const { p, across } = edge.at(at), { p: q, across: over } = edge.at(end ? at - radius : at + radius)
        arm.corner ??= []
        arm.corner[seen] = { radius, p: [p[0] + across[0] * half * sign, p[1] + across[1] * half * sign], q: [q[0] + over[0] * half * sign, q[1] + over[1] * half * sign], lay: edge.lay }
      })
    }
  }
  for (const node of nodes) {
    if (!own(node.p)) continue
    for (const arm of node.arms) {
      const other = arm.neighbours?.[0], a = arm.corner?.[0], b = other?.corner?.[1]
      if (!a?.radius || !b?.radius) continue
      const p = mix2(a.p, b.p, .5), centre = [a.q[0] + b.q[0] - p[0], a.q[1] + b.q[1] - p[1]]
      mesh.seed = .5
      mesh.family = style.code + (arm.edge.city ? 16 : 0)
      const z = point => [...point, groundAt(...point) + ROAD_LIFT]
      const wedge = [p, a.q, b.q].map(point => mesh.vertex(z(point), 0, 0, 0, 0, tone, up, JUNCTION))
      mesh.indices.push(...wedge)
      mesh.seed = a.lay
      mesh.family = style.code + (style.city === 'paris' ? 8 : 0) + (style.city === 'york' ? 16 : 0)
      const hub = slab(centre, 2, 0, 3)
      let last, before
      for (let k = 0; k <= 4; k++) {
        const point = mix2(mix2(a.q, p, k / 4), mix2(p, b.q, k / 4), k / 4), index = slab(point, 0, k * 1.1, 3)
        if (last !== undefined) {
          mesh.indices.push(hub, last, index)
          const dx = point[0] - before[0], dy = point[1] - before[1], size = Math.hypot(dx, dy) || 1
          const out = [p[0] - centre[0], p[1] - centre[1]], sign = -dy * out[0] + dx * out[1] > 0 ? 1 : -1
          kerb(mesh.point(last), mesh.point(index), [-dy / size * sign, dx / size * sign], (k - 1) * 1.1, k * 1.1)
        }
        last = index
        before = point
      }
      plot.strip(a.q, b.q, 2.2, CROSSING)
    }
  }
  mesh.family = 0
  /** How high the road of the bridge is that runs here or right beside, or nothing. */
  const deckAt = decks.size ? (x, y) => decksBy(x, y).reduce((best, one) => one.far < best.far ? one : best, { far: Infinity }).height : undefined
  return { ...web, plot, own, deckAt, onRoad: (x, y) => Boolean((plot.at(x, y) | plot.at(x + .8, y) | plot.at(x - .8, y) | plot.at(x, y + .8) | plot.at(x, y - .8)) & ROAD) }
}

/* ---------- Things that stand in the street ---------- */

/** A thin upright with a few sides. */
function post(mesh, [x, y], radius, low, high, colour, sides = 5, narrow = radius, family) {
  const kind = family === undefined ? 0 : SHINY
  mesh.family = family ?? 0
  for (let k = 0; k < sides; k++) {
    const a = k / sides * 2 * Math.PI, b = (k + 1) / sides * 2 * Math.PI, middle = (a + b) / 2, start = mesh.count
    const n = [Math.cos(middle), Math.sin(middle), 0]
    for (const [angle, r, z] of [[a, radius, low], [b, radius, low], [b, narrow, high], [a, narrow, high]]) mesh.vertex([x + Math.cos(angle) * r, y + Math.sin(angle) * r, z], angle, z - low, 0, 9, colour, n, kind, 3)
    mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  mesh.family = 0
}

function plate(mesh, points, normal, colour, family) {
  const start = mesh.count
  mesh.family = family ?? 0
  points.forEach((p, i) => mesh.vertex(p, i === 0 || i === 3 ? 0 : 1, i < 2 ? 0 : 1, 1, 9, colour, normal, family === undefined ? 0 : SHINY, 3))
  mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  mesh.family = 0
}

const DARK = [44, 46, 48], STEEL = [128, 131, 133]

function lamp(mesh, spot, toRoad, z, style, old) {
  if (style.region === 'america' && !old) {
    mesh.swap(() => highLamp(mesh, spot, toRoad, z), () => {
      post(mesh, spot, .1, z - .3, z + 8.6, STEEL, 5, .06)
      const end = [spot[0] + toRoad[0] * 1.9, spot[1] + toRoad[1] * 1.9]
      mesh.box(mix2(spot, end, .5), .95, .04, toRoad, z + 8.5, z + 8.6, STEEL)
      mesh.box(end, .38, .15, toRoad, z + 8.42, z + 8.58, [92, 95, 97])
    })
    return
  }
  if (style.region === 'japan' || style.region === 'other') {
    post(mesh, spot, .08, z - .3, z + 6.8, [146, 148, 148], 5, .055)
    mesh.box([spot[0] + toRoad[0] * .55, spot[1] + toRoad[1] * .55], .6, .13, toRoad, z + 6.72, z + 6.86, [120, 122, 122])
    return
  }
  // A lantern on an iron column.
  const iron = style.region === 'britain' ? [30, 32, 34] : style.city === 'paris' ? [48, 58, 52] : DARK
  mesh.swap(() => lantern(mesh, spot, z, iron), () => {
    post(mesh, spot, .16, z - .3, z + .7, iron, 6, .12)
    post(mesh, spot, .07, z + .7, z + 4.1, iron, 5, .05)
    post(mesh, spot, .13, z + 4.1, z + 4.62, [222, 218, 200], 5, .24)
    post(mesh, spot, .27, z + 4.62, z + 4.86, iron, 5, .03)
  })
}

function lights(mesh, spot, facing, low, shown, colour) {
  mesh.swap(() => signalHead(mesh, spot, facing, low, shown, colour), () => plainLights(mesh, spot, facing, low, shown, colour))
}

function plainLights(mesh, [x, y], facing, low, shown, colour) {
  mesh.box([x, y], .13, .17, facing, low, low + .98, colour)
  const side = [-facing[1], facing[0]], n = [facing[0], facing[1], 0]
  ;[[70, 14, 12], [70, 48, 8], [10, 54, 34]].forEach((dim, i) => {
    const tint = i === shown ? [[255, 48, 34], [255, 170, 30], [60, 240, 160]][i] : dim, z = low + .82 - i * .3
    const at = (s, up) => [x + facing[0] * .15 + side[0] * s, y + facing[1] * .15 + side[1] * s, z + up]
    plate(mesh, [at(-.1, -.1), at(.1, -.1), at(.1, .1), at(-.1, .1)], n, tint)
  })
}

const near8 = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)])

/** Lamps, signals, parked cars and what the map knows about benches, stops and bins. */
export function furnish(mesh, plan, poi, { groundAt, toMetres, extent, style }) {
  const { edges, plot, own } = plan
  mesh.anchor = [0, 0]
  mesh.sink = 0
  mesh.seed = .5
  const counts = { cars: 0, lamps: 0, signals: 0, things: 0 }
  // What the player bumps into, as { ring, low, high } in metres.
  const solids = counts.solids = []
  const block = (spot, along, reach, across, low, high) => solids.push({ ring: rectangle(spot, along, reach, across), low, high })
  const stand = (spot, along, z, high = 4.2, reach = .28) => block(spot, along, reach, reach, z - .5, z + high)
  const pavement = (x, y) => groundAt(x, y) + ROAD_LIFT + KERB
  const clear = (x, y, reach, bits = BUILDING | ROAD | CROSSING | TAKEN) => {
    if (plot.at(x, y) & bits) return false
    for (const [i, j] of near8) if (plot.at(x + i * reach, y + j * reach) & bits) return false
    return true
  }
  // Take streets in a mixed order, so that a limit thins the whole tile and not one corner of it.
  const order = edges.filter(edge => !edge.raised && !['motorway', 'trunk'].includes(edge.cls)).map(edge => [chance(edge.points[0][1], edge.points[0][0]), edge]).sort((a, b) => a[0] - b[0]).map(([, edge]) => edge)
  let kerbside = 0, lit = 0
  for (const edge of order) if (edge.city) {
    kerbside += (Number(edge.parking[0]) + Number(edge.parking[1])) * Math.max(0, edge.clear - 16)
    lit += edge.length
  }
  const share = Math.min(.8, LIMITS.cars * 6.2 / Math.max(1, kerbside)), gap = Math.max(34, lit / LIMITS.lamps)
  mesh.upClose(() => {
    if (mesh.yards) furnishHomes(mesh, mesh.yards, order, { groundAt, plot, own, clear, chance, stand, block, style, bits: { TAKEN, BUILDING, ROAD, CROSSING }, liftOf: (x, y) => groundAt(x, y) + ROAD_LIFT })
    for (const edge of order) {
      const { half, length } = edge
      const place = (s, off) => {
        const { p, normal } = edge.at(s)
        return { spot: [p[0] + normal[0] * off, p[1] + normal[1] * off], normal, along: [normal[1], -normal[0]] }
      }
      const parked = edge.city ? edge.parking : [false, false]
      for (const side of [0, 1]) {
        if (!parked[side]) continue
        const sign = side ? -1 : 1
        // Cars face the way they drive: along on the right, or on the left where people drive there.
        const forward = edge.oneway || (side === 1) !== style.left
        for (let s = edge.start + 9.5; s < edge.stop - 9.5 && counts.cars < LIMITS.cars; s += 6.2) {
          const roll = chance(s + sign * 3, edge.points[0][0] + edge.points[0][1])
          if (roll > share) continue
          const { spot, along } = place(s + (roll * 97 % 1 - .5) * .5, (half - 1.08) * sign)
          if (!own(spot) || plot.at(...spot) & (CROSSING | BUILDING | TAKEN)) continue
          const { kind, paint } = pickCar(style, roll, true), [x, y] = spot
          const dir = along.map(value => forward ? value : -value), heightAt = (east, north) => groundAt(east, north) + ROAD_LIFT, z = heightAt(x, y)
          mesh.cars.push(...parkedCar(kind, spot, dir, z, paint, heightAt))
          for (const { middle, reach, across, low, high } of carSolids(kind, spot, dir, z)) block(middle, dir, reach, across, low, high)
          counts.cars++
          plot.mark(x, y, TAKEN)
        }
      }
      mesh.seed = .5
      if (!edge.city) {
        // Streets whose wires hang on poles have their lamps on them too.
        if (edge.cls !== 'service' && length > 50 && lit < 2000 && !edge.poles) for (let s = 25; s < length - 10 && counts.lamps < 90; s += 62) {
          const { spot, normal } = place(s, -(half + 1.2))
          if (!own(spot) || !clear(...spot, .7)) continue
          lamp(mesh, spot, normal, groundAt(...spot), style, false)
          stand(spot, normal, groundAt(...spot))
          counts.lamps++
        }
        continue
      }
      if (!edge.paved) continue
      let side = Math.round(chance(edge.points[0][0]))
      for (let s = edge.start + 6 + chance(edge.points[0][1]) * 12; s < edge.stop - 5 && counts.lamps < LIMITS.lamps; s += gap, side = 1 - side) {
        if (!(edge.walks[side]?.width > 1.3)) continue
        const sign = side ? -1 : 1, { spot, normal } = place(s, (half + .55) * sign)
        if (!own(spot) || plot.at(...spot) & (BUILDING | CROSSING | TAKEN)) continue
        lamp(mesh, spot, normal.map(value => -value * sign), pavement(...spot), style, half < 4 && style.region === 'america')
        stand(spot, normal, pavement(...spot))
        counts.lamps++
        plot.mark(...spot, TAKEN)
        // A hydrant and a bin keep the lamp company here and there.
        const luck = chance(s, edge.points[0][1])
        const beside = place(s + 2.2, (half + .6) * sign).spot
        if (luck > .55 || counts.things >= LIMITS.things || plot.at(...beside) & (BUILDING | CROSSING | TAKEN)) continue
        const z = pavement(...beside)
        stand(beside, normal, z, .85)
        if (style.region === 'america' && luck < .3) {
          const red = style.city === 'york' ? [40, 42, 44] : [186, 38, 30]
          const cap = style.city === 'york' ? [170, 172, 172] : red
          mesh.swap(() => hydrant(mesh, beside, normal, z, red, cap), () => {
            post(mesh, beside, .13, z, z + .62, red, 6, .12)
            post(mesh, beside, .14, z + .62, z + .8, cap, 6, .03)
            mesh.box([beside[0], beside[1]], .23, .06, normal, z + .4, z + .52, red)
          })
        } else {
          const tint = style.city === 'paris' ? [92, 116, 92] : [58, 62, 60]
          mesh.swap(() => bin(mesh, beside, z, tint), () => post(mesh, beside, .24, z, z + .95, tint, 6, .28))
        }
        counts.things++
      }
      // Signals stand on the driver's side, just before the crossing.
      for (const end of [0, 1]) {
        if (!edge.signals[end] || edge.clear < 14 || counts.signals >= LIMITS.signals || edge.oneway && !end) continue
        const far = style.region === 'america'
        // Which side a driver who comes up to this end keeps to.
        const side = (end === 1) !== style.left ? 1 : 0, sign = side ? -1 : 1
        const { spot, normal, along } = place(end ? edge.stop - .3 : edge.start + .3, (half + .6) * sign)
        if (!own(spot) || plot.at(...spot) & (BUILDING | TAKEN) || !(edge.walks[side]?.width > 1)) continue
        const z = pavement(...spot), facing = along.map(value => end ? -value : value), over = normal.map(value => -value * sign)
        const shown = Math.abs(along[0]) > Math.abs(along[1]) ? 2 : 0
        stand(spot, normal, z, 3.4)
        const shell = far ? style.city === 'york' ? [206, 160, 36] : [36, 38, 40] : [30, 32, 34]
        if (far && half > 3.6) {
          const reach = Math.min(half * .9, 6.5), tip = [spot[0] + over[0] * reach, spot[1] + over[1] * reach]
          mesh.swap(() => turned(mesh, [...spot, z - .2], [[.2, 0], [.2, .5], [.13, .56], [.09, 6.3]], STEEL), () => post(mesh, spot, .13, z - .2, z + 6.1, STEEL, 5, .09))
          mesh.box(mix2(spot, tip, .5), reach / 2, .06, over, z + 5.7, z + 5.82, STEEL)
          lights(mesh, tip, facing, z + 5.1, shown, shell)
          lights(mesh, [spot[0] + facing[0] * .2, spot[1] + facing[1] * .2], facing, z + 2.7, shown, shell)
        } else {
          const tint = far ? STEEL : [52, 54, 56]
          mesh.swap(() => turned(mesh, [...spot, z - .2], [[.13, 0], [.13, .45], [.07, .5], [.07, 3.66], [.05, 3.7]], tint), () => post(mesh, spot, .07, z - .2, z + 3.5, tint, 5))
          lights(mesh, [spot[0] + facing[0] * .16, spot[1] + facing[1] * .16], facing, z + 2.4, shown, shell)
        }
        counts.signals++
        plot.mark(...spot, TAKEN)
      }
    }
    mapped(mesh, plan, poi, { groundAt, toMetres, extent, style, clear, pavement, counts, block, stand })
  })
  return counts
}

/** What the map marks by itself, each at its own spot, or a step aside when that is in the road. */
function mapped(mesh, { edges, plot, own }, poi, { groundAt, toMetres, extent, style, clear, pavement, counts, block, stand }) {
  const roads = new Map()
  for (const edge of edges) {
    if (edge.cls === 'service') continue
    for (let s = 0; s < edge.length; s += 8) {
      const { p } = edge.at(s), key = `${Math.floor(p[0] / 25)}/${Math.floor(p[1] / 25)}`
      if (!roads.has(key)) roads.set(key, [])
      roads.get(key).push([edge, s, p])
    }
  }
  const streetBy = ([x, y]) => {
    let best, gap = 26
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const item of roads.get(`${Math.floor(x / 25) + i}/${Math.floor(y / 25) + j}`) ?? []) {
      const d = Math.hypot(item[2][0] - x, item[2][1] - y)
      if (d < gap) {
        gap = d
        best = item
      }
    }
    return best
  }
  const wanted = /^(bench|waste_basket|recycling|bus_stop|bicycle_parking|bollard|post_box|telephone)$/
  const items = []
  for (let i = 0; i < (poi?.length ?? 0); i++) {
    const feature = poi.feature(i), { subclass } = feature.properties
    if (feature.type !== 1 || !wanted.test(subclass)) continue
    const [{ x, y }] = feature.loadGeometry()[0]
    const spot = toMetres(x * extent / poi.extent, y * extent / poi.extent)
    if (own(spot)) items.push([chance(...spot), subclass, spot])
  }
  items.sort((a, b) => a[0] - b[0])
  for (const [roll, name, wish] of items) {
    if (counts.things >= LIMITS.things) break
    const size = { bus_stop: 1.1, bicycle_parking: .9, bench: .8 }[name] ?? .4
    let spot
    for (let ring = 0; ring < 5 && !spot; ring++) for (const [i, j] of ring ? near8 : [[0, 0]]) {
      const x = wish[0] + i * ring * 1.1, y = wish[1] + j * ring * 1.1
      if (clear(x, y, size)) {
        spot = [x, y]
        break
      }
    }
    if (!spot) continue
    const by = streetBy(spot)
    let along = [1, 0], out = [0, 1], walked = false
    if (by) {
      const { p, normal } = by[0].at(by[1])
      along = [normal[1], -normal[0]]
      const toRoad = (p[0] - spot[0]) * normal[0] + (p[1] - spot[1]) * normal[1] > 0 ? 1 : -1
      out = normal.map(value => value * toRoad)
      const offset = Math.abs((spot[0] - p[0]) * normal[0] + (spot[1] - p[1]) * normal[1]), walk = by[0].walks[toRoad > 0 ? 1 : 0]
      walked = Boolean(walk) && offset < by[0].half + walk.width
    }
    const z = walked ? pavement(...spot) : groundAt(...spot) + .06
    const move = (a, b) => [spot[0] + along[0] * a + out[0] * b, spot[1] + along[1] * a + out[1] * b]
    const { region, city } = style
    if (name === 'bench') {
      block(spot, along, .9, .3, z - .3, z + .46)
      const wood = [128, 92, 60]
      mesh.swap(() => bench(mesh, move, along, z), () => {
        mesh.box(spot, .85, .22, along, z + .4, z + .46, wood)
        mesh.box(move(0, -.24), .85, .03, along, z + .55, z + .88, wood)
        for (const a of [-.65, .65]) mesh.box(move(a, 0), .04, .2, along, z, z + .4, DARK)
      })
    } else if (name === 'waste_basket' || name === 'recycling') {
      stand(spot, along, z, name === 'recycling' ? 1.35 : .95, name === 'recycling' ? .45 : .3)
      const tint = city === 'paris' ? [92, 116, 92] : name === 'recycling' ? [44, 92, 74] : [58, 62, 60]
      const plain = () => post(mesh, spot, name === 'recycling' ? .42 : .24, z, z + (name === 'recycling' ? 1.35 : .95), tint, 6, .27)
      if (name === 'recycling') plain()
      else mesh.swap(() => bin(mesh, spot, z, tint), plain)
    } else if (name === 'bollard') {
      stand(spot, along, z, .95, .2)
      post(mesh, spot, .08, z, z + .95, region === 'europe' || region === 'mediterranean' ? [74, 76, 78] : [38, 40, 42], 6, .07)
    } else if (name === 'post_box') {
      stand(spot, along, z, 1.4, .32)
      if (region === 'britain') {
        post(mesh, spot, .24, z, z + 1.45, [186, 24, 28], 8)
        post(mesh, spot, .28, z + 1.45, z + 1.62, [186, 24, 28], 8, .05)
      } else {
        const tint = region === 'america' ? [38, 66, 124] : region === 'japan' ? [196, 32, 32] : city === 'paris' || region === 'mediterranean' ? [240, 200, 40] : [236, 190, 30]
        mesh.box(spot, .28, .24, along, z + .2, z + 1.25, tint)
        for (const a of [-.2, .2]) mesh.box(move(a, 0), .04, .2, along, z, z + .2, DARK)
      }
    } else if (name === 'telephone') {
      if (region !== 'britain') continue
      stand(spot, along, z, 2.45, .5)
      mesh.box(spot, .45, .45, along, z, z + 2.45, [170, 20, 24])
      for (const [a, b] of [[along, out], [out, along], [along.map(v => -v), out], [out.map(v => -v), along]]) {
        const at = (s, up) => [spot[0] + a[0] * .46 + b[0] * s, spot[1] + a[1] * .46 + b[1] * s, z + up]
        plate(mesh, [at(-.32, .5), at(.32, .5), at(.32, 2.05), at(-.32, 2.05)], [...a, 0], [70, 80, 84], GLASS)
      }
    } else if (name === 'bicycle_parking') {
      const steel = [150, 153, 155], count = 2 + Math.floor(roll * 97 % 1 * 3)
      for (let k = 0; k < count; k++) {
        const a = (k - (count - 1) / 2) * .9
        if (!clear(...move(a, 0), .3)) continue
        block(move(a, 0), along, .15, .36, z - .3, z + .81)
        for (const b of [-.32, .32]) mesh.box(move(a, b), .025, .025, along, z, z + .78, steel)
        mesh.box(move(a, 0), .025, .34, along, z + .76, z + .81, steel)
      }
    } else {
      // A shelter where there is space for one, and else a sign on a pole.
      const pole = move(1.9, .3)
      if (clear(...pole, .3)) {
        stand(pole, along, z, 2.7, .2)
        post(mesh, pole, .035, z, z + 2.7, STEEL, 4)
        mesh.box(pole, .22, .025, out, z + 2.2, z + 2.7, region === 'britain' ? [190, 28, 34] : region === 'america' ? [34, 74, 142] : [40, 88, 120])
      }
      if (!walked || !clear(...move(-1.4, 0), 1) || !clear(...move(1.3, 0), .8) || !clear(...move(0, -.6), .4)) continue
      mesh.box(move(0, -.1), 1.75, .75, along, z + 2.35, z + 2.45, [70, 74, 78])
      for (const a of [-1.65, 1.65]) mesh.box(move(a, -.7), .04, .04, along, z, z + 2.35, [70, 74, 78])
      const at = (a, b, up) => [...move(a, b), z + up]
      block(move(0, -.7), along, 1.7, .12, z - .3, z + 2.35)
      block(move(-1.65, -.1), out, .6, .12, z - .3, z + 2.35)
      block(move(0, -.1), along, 1.75, .75, z + 2.35, z + 2.45)
      plate(mesh, [at(-1.65, -.7, .25), at(1.65, -.7, .25), at(1.65, -.7, 2.25), at(-1.65, -.7, 2.25)], [...out, 0], [150, 170, 176], GLASS)
      plate(mesh, [at(-1.65, -.7, .25), at(-1.65, .5, .25), at(-1.65, .5, 2.25), at(-1.65, -.7, 2.25)], [...along, 0], [150, 170, 176], GLASS)
      mesh.box(move(.2, -.5), .9, .16, along, z + .42, z + .47, [118, 90, 64])
    }
    counts.things++
    plot.mark(...spot, TAKEN)
  }
}
