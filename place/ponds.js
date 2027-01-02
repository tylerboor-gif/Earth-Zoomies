// Ponds that the street map lacks: those of suburbs, farms and golf courses, where a brown patch of ground lay until now. The sharp photograph shows
// them. Water throws back next to no infrared, and its surface is more even than anything else of that size.
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader, PbfWriter } from 'pbf'
import { fillShapes } from './cover.js'

const EXTENT = 4096
// Square metres of the smallest, metres from its middle to the shore at least, and how many a tile may have.
const LEAST = 450, REACH = 6, MOST = 24
const layersOf = streets => streets?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(streets))).layers : {}
const sizeOf = ring => ring.reduce((sum, [a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; return sum + a * d - b * c }, 0) / 2

/** How far each pixel is from the nearest one where off(i) holds, in pixels. Nothing beyond the rim counts. */
function distances(side, off) {
  const far = new Float32Array(side * side), D = Math.SQRT2
  for (let i = 0; i < far.length; i++) far[i] = off(i) ? 0 : 1e6
  for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i++) {
    if (x) far[i] = Math.min(far[i], far[i - 1] + 1)
    if (y) far[i] = Math.min(far[i], far[i - side] + 1, x ? far[i - side - 1] + D : 1e6, x < side - 1 ? far[i - side + 1] + D : 1e6)
  }
  for (let y = side - 1, i = side * side - 1; y >= 0; y--) for (let x = side - 1; x >= 0; x--, i--) {
    if (x < side - 1) far[i] = Math.min(far[i], far[i + 1] + 1)
    if (y < side - 1) far[i] = Math.min(far[i], far[i + side] + 1, x < side - 1 ? far[i + side + 1] + D : 1e6, x ? far[i + side - 1] + D : 1e6)
  }
  return far
}

/** The outer line around the pixels of one region, as corners of pixels. */
function outlineOf(label, number, side, pixels) {
  const has = (x, y) => x >= 0 && y >= 0 && x < side && y < side && label[y * side + x] === number, next = new Map(), at = (x, y) => y * (side + 1) + x
  const add = (a, b) => next.has(a) ? next.get(a).push(b) : next.set(a, [b])
  for (const i of pixels) {
    const x = i % side, y = Math.floor(i / side)
    if (!has(x, y - 1)) add(at(x, y), at(x + 1, y))
    if (!has(x + 1, y)) add(at(x + 1, y), at(x + 1, y + 1))
    if (!has(x, y + 1)) add(at(x + 1, y + 1), at(x, y + 1))
    if (!has(x - 1, y)) add(at(x, y + 1), at(x, y))
  }
  let best = []
  while (next.size) {
    const [start] = next.keys(), ring = []
    for (let here = start; ;) {
      const ways = next.get(here)
      if (!ways) break
      ring.push([here % (side + 1), Math.floor(here / (side + 1))])
      const to = ways.pop()
      if (!ways.length) next.delete(here)
      here = to
    }
    if (Math.abs(sizeOf(ring)) > Math.abs(sizeOf(best))) best = ring
  }
  return best
}

/** Only the corners that matter to within so many pixels. */
function simpler(ring, within) {
  const keep = new Uint8Array(ring.length), half = ring.length >> 1, work = [[0, half], [half, ring.length]]
  keep[0] = keep[half] = 1
  while (work.length) {
    const [from, to] = work.pop(), [ax, ay] = ring[from], [bx, by] = ring[to % ring.length], long = Math.hypot(bx - ax, by - ay) || 1
    let most = within, at = -1
    for (let k = from + 1; k < to; k++) {
      const off = Math.abs((ring[k][0] - ax) * (by - ay) - (ring[k][1] - ay) * (bx - ax)) / long
      if (off > most) { most = off; at = k }
    }
    if (at > 0) { keep[at] = 1; work.push([from, at], [at, to]) }
  }
  return ring.filter((_, k) => keep[k])
}

/** What the map knows to be no pond, or one that it has: 255 where a building, a street, a playing field or water lies. */
function knownOf({ rings, streets, wide }, side) {
  const built = [], water = [], { water: waters, landuse, transportation } = layersOf(streets)
  for (let at = 0; at < rings.length;) {
    const count = rings[at++], ring = []
    for (let k = 0; k < count; k++, at += 2) ring.push([rings[at] * side, rings[at + 1] * side])
    built.push([ring])
  }
  const roofs = fillShapes(built, side)
  const shapes = (layer, wanted, list) => {
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i)
      if (feature.type === 3 && wanted(feature.properties)) list.push(feature.loadGeometry().map(ring => ring.map(({ x, y }) => [x / layer.extent * side, y / layer.extent * side])))
    }
  }
  shapes(waters, () => true, water)
  shapes(landuse, ({ class: kind }) => ['pitch', 'track', 'stadium', 'playground'].includes(kind), built)
  for (let i = 0; i < (transportation?.length ?? 0); i++) {
    const feature = transportation.feature(i), half = 3 * side / wide
    if (feature.type !== 2 || ['rail', 'path', 'ferry', 'transit'].includes(feature.properties.class) || feature.properties.brunnel) continue
    for (const line of feature.loadGeometry()) for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]].map(({ x, y }) => [x / transportation.extent * side, y / transportation.extent * side]), long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, [p, q] = [(b[1] - a[1]) / long * half, (a[0] - b[0]) / long * half]
      built.push([[[a[0] + p, a[1] + q], [b[0] + p, b[1] + q], [b[0] - p, b[1] - q], [a[0] - p, a[1] - q]]])
    }
  }
  return { built: fillShapes(built, side), roofs, water: fillShapes(water, side) }
}

/**
 * image: RGBA bytes of the sharp photograph, size pixels to a side, infrared: one byte a pixel, both as developed, so that gray things are alike in both.
 * land: rings, streets and wide of the tile. Returns outlines across and down the tile, from 0 to 1, the largest first.
 */
export function findPonds({ image, infrared, size }, land, report) {
  const side = size >> 1, metre = side / land.wide, green = new Float32Array(side * side), warm = new Float32Array(side * side), red = new Float32Array(side * side)
  for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i++) for (const at of [0, 1, size, size + 1].map(more => (y * size + x) * 2 + more)) {
    red[i] += image[at * 4] / 4
    green[i] += image[at * 4 + 1] / 4
    warm[i] += infrared[at] / 4
  }
  const { built, water, roofs } = knownOf(land, side), dry = i => !(warm[i] > 0 && warm[i] < DARK && warm[i] < green[i] * LOW) || built[i] > 90
  // What is no water for a metre or two within it is a duck, a fountain or the glitter of the sun.
  const spread = distances(side, i => !dry(i)), shore = distances(side, i => spread[i] > 1.5 * metre), reach = REACH * metre, core = distances(side, i => shore[i] >= reach)
  // Between towers a lot in the shade looks just as dark and even.
  const label = new Int32Array(side * side), found = [], dense = land.rings.length && roofs.reduce((sum, value) => sum + (value > 90), 0) / roofs.length > DENSE
  for (let start = 0, number = 0; start < label.length; start++) {
    if (label[start] || core[start] >= reach) continue
    const pixels = [start]
    label[start] = ++number
    for (let k = 0; k < pixels.length; k++) {
      const i = pixels[k], x = i % side
      for (const to of [x ? i - 1 : -1, x < side - 1 ? i + 1 : -1, i - side, i + side]) if (to >= 0 && to < label.length && !label[to] && core[to] < reach) { label[to] = number; pixels.push(to) }
    }
    const area = pixels.length / metre ** 2
    if (area < LEAST) continue
    const inner = pixels.filter(i => shore[i] > 2 * metre), middle = (list, share = .5) => list[Math.floor(list.length * share)], lights = inner.map(i => green[i]).sort((a, b) => a - b), ratio = middle(inner.map(i => warm[i] / Math.max(1, green[i])).sort((a, b) => a - b))
    const known = pixels.reduce((sum, i) => sum + (water[i] > 90), 0) / pixels.length, rough = middle(lights, .85) - middle(lights, .15), light = middle(lights)
    const good = known < .05 && light > SHADE && (ratio < SURE && rough < EVEN * 2 || !dense && ratio < LIKELY && rough < EVEN)
    report?.({ x: pixels.reduce((sum, i) => sum + i % side, 0) / pixels.length / side, y: pixels.reduce((sum, i) => sum + Math.floor(i / side), 0) / pixels.length / side, area, ratio, rough, light, known, good })
    if (good) found.push({ area, ring: simpler(outlineOf(label, number, side, pixels), 1).map(([x, y]) => [x / side, y / side]) })
  }
  return found.sort((a, b) => b.area - a.area).slice(0, MOST).map(({ ring }) => ring)
}
// How dark water is in infrared and, at every spot, against green. How dark against green it is in the middle when nothing else is, and when it may be shade,
// which lies over curbs and cars and is never as even. How light it is at least, and how much of a tile lies under roofs between towers.
const DARK = 90, LOW = .6, SURE = .18, LIKELY = .38, EVEN = 11, SHADE = 25, DENSE = .2

/** The corners of an outline cut off once, as no bank has any. */
const rounded = ring => ring.flatMap((a, i) => { const b = ring[(i + 1) % ring.length]; return [.25, .75].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) })

/** A ring cut to the tile, in its own units. */
function clipped(ring) {
  let points = ring.map(([a, b]) => [a * EXTENT, b * EXTENT])
  for (const side of [p => p[0], p => EXTENT - p[0], p => p[1], p => EXTENT - p[1]]) {
    const next = []
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length], p = side(a), q = side(b)
      if (p >= 0) next.push(a)
      if (p >= 0 !== q >= 0) next.push([a[0] + (b[0] - a[0]) * p / (p - q), a[1] + (b[1] - a[1]) * p / (p - q)])
    })
    points = next
  }
  points = points.map(p => p.map(Math.round))
  return points.filter((p, i) => { const q = points[(i + 1) % points.length]; return p[0] !== q[0] || p[1] !== q[1] })
}

/** The street map's tile with these shapes among its waters, so that trees, yards and water all know them. Without streets: the shapes alone. */
export function withPonds(streets, ponds) {
  const shapes = ponds.map(ring => [clipped(rounded(ring))]).filter(([ring]) => ring.length > 2)
  if (!shapes.length) return streets
  const layer = layersOf(streets).water, scale = (layer?.extent ?? EXTENT) / EXTENT, out = new PbfWriter()
  let old
  if (streets?.byteLength) new PbfReader(new Uint8Array(streets)).readFields((tag, _, pbf) => {
    if (tag !== 3) return
    const part = pbf.readBytes(), name = new PbfReader(part).readFields((tag, found, pbf) => { if (tag === 1) found.name = pbf.readString() }, {}).name
    if (name === 'water') old = part
    else out.writeBytesField(3, part)
  }, undefined)
  out.writeMessage(3, (_, pbf) => {
    // A layer may be written in any order, so what it has stays as it is and the new shapes follow.
    if (old) for (const byte of old) { pbf.realloc(1); pbf.buf[pbf.pos++] = byte }
    else { pbf.writeVarintField(15, 2); pbf.writeStringField(1, 'water'); pbf.writeVarintField(5, EXTENT) }
    const key = layer?._keys.length ?? 0, value = layer?._values.length ?? 0
    pbf.writeStringField(3, 'class')
    pbf.writeMessage(4, (_, pbf) => pbf.writeStringField(1, 'lake'), undefined)
    for (const rings of shapes) pbf.writeMessage(2, (_, pbf) => {
      const commands = []
      let [px, py] = [0, 0]
      const turn = value => value << 1 ^ value >> 31
      rings.forEach((ring, k) => {
        // Outer lines run one way round and holes the other.
        const points = (k ? sizeOf(ring) < 0 : sizeOf(ring) > 0) ? ring : [...ring].reverse()
        points.map(p => p.map(value => Math.round(value * scale))).forEach(([a, b], i) => {
          if (i === 0) commands.push(9)
          if (i === 1) commands.push(points.length - 1 << 3 | 2)
          commands.push(turn(a - px), turn(b - py))
          ;[px, py] = [a, b]
        })
        commands.push(15)
      })
      pbf.writePackedVarint(2, [key, value])
      pbf.writeVarintField(3, 3)
      pbf.writePackedVarint(4, commands)
    }, undefined)
  }, undefined)
  const done = out.finish()
  return done.buffer.slice(done.byteOffset, done.byteOffset + done.byteLength)
}
