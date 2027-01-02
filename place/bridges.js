// Where the bridges land that leave a tile over water. Each tile knows its own bank only, and so the road of a wide river's bridge sank
// toward the water in the middle of it. The next tile's piece of the street map knows the other bank.
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { withinRing } from '../src/city/tile.js'

const DRIVEN = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'])
const SIDES = { west: [-1, 0], east: [1, 0], north: [0, -1], south: [0, 1] }
/** Metres between the middle lines of two roads on one deck, at most. */
const DECK = 18
const OTHER = { west: 'east', east: 'west', north: 'south', south: 'north' }

export const layersOf = bytes => bytes?.transportation ? bytes : bytes?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(bytes))).layers : {}

/** The streets of a piece of the map in shares of it: { bridges: lines, ends: where other streets end, along: where they have a corner }. */
function streetsIn(layer) {
  const bridges = [], ends = new Set(), along = new Set()
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { class: kind, brunnel, layer: level, indoor } = feature.properties
    if (feature.type !== 2 || !DRIVEN.has(kind) || brunnel === 'tunnel' || indoor || level < 0) continue
    for (const line of feature.loadGeometry()) {
      if (line.length < 2) continue
      const points = line.map(({ x, y }) => [x / layer.extent, y / layer.extent])
      if (brunnel === 'bridge') bridges.push(points)
      else {
        points.forEach(p => along.add(keyOf(p)))
        for (const p of [points[0], points.at(-1)]) ends.add(keyOf(p))
      }
    }
  }
  return { bridges, ends, along }
}
const keyOf = ([u, v]) => `${Math.round(u * 4096)}/${Math.round(v * 4096)}`
const inside = ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1

/**
 * Every place where a bridge crosses the edge of a piece of the map: { side, at: how far along that side, long: metres on to where it lands in
 * this piece, height: of the ground there }. Without the last two it leaves again, or nobody knows. sample: metres above the sea at u, v.
 */
export function crossings(layer, sample, wide, deep) {
  const { bridges, ends, along } = streetsIn(layer), near = new Map(), tips = new Map(), result = []
  const metres = (a, b) => Math.hypot((a[0] - b[0]) * wide, (a[1] - b[1]) * deep), link = (a, b) => { const key = keyOf(a); if (!near.has(key)) near.set(key, { p: a, to: [] }); near.get(key).to.push(b) }
  for (const line of bridges) {
    for (let i = 1; i < line.length; i++) { link(line[i - 1], line[i]); link(line[i], line[i - 1]) }
    for (const p of [line[0], line.at(-1)]) tips.set(keyOf(p), true)
  }
  const lands = key => ends.has(key) || tips.has(key) && (along.has(key) || near.get(key).to.length < 2)
  const from = (start, first) => {
    const far = new Map([[keyOf(first), metres(start, first)]]), open = [first], done = new Set()
    while (open.length) {
      open.sort((a, b) => far.get(keyOf(b)) - far.get(keyOf(a)))
      const p = open.pop(), key = keyOf(p)
      if (done.has(key) || !inside(p)) continue
      done.add(key)
      if (lands(key)) return { long: far.get(key), height: sample(...p) }
      for (const q of near.get(key).to) {
        const long = far.get(key) + metres(p, q), other = keyOf(q)
        if (long < (far.get(other) ?? Infinity)) { far.set(other, long); open.push(q) }
      }
    }
  }
  for (const line of bridges) for (let i = 1; i < line.length; i++) for (const [a, b] of [[line[i - 1], line[i]], [line[i], line[i - 1]]]) {
    if (!inside(a) || inside(b)) continue
    for (const [side, k, edge] of [['west', 0, 0], ['east', 0, 1], ['north', 1, 0], ['south', 1, 1]]) {
      if (a[k] === b[k] || (edge ? b[k] <= 1 : b[k] >= 0)) continue
      const t = (edge - a[k]) / (b[k] - a[k]), at = a[1 - k] + (b[1 - k] - a[1 - k]) * t
      if (at < 0 || at > 1) continue
      const p = k ? [at, edge] : [edge, at]
      result.push({ side, at, p, ...from(p, a) })
    }
  }
  return result
}

/**
 * For all bridges that leave this tile over water: [{ p: metres from the middle of the tile, height: of the line between both banks there,
 * long: metres to the nearer bank }]. streetsOf(x, y) brings a piece of the street map, groundOf(x, y) the heights in it.
 */
export async function landingsBeyond(layers, sample, { x, y, wide, deep, streetsOf, groundOf }) {
  const water = []
  for (let i = 0; i < (layers.water?.length ?? 0); i++) { const feature = layers.water.feature(i); if (feature.type === 3) water.push(feature) }
  // Rings that lie in others are islands, so an odd number of them means water.
  const wet = ([u, v]) => water.some(feature => feature.loadGeometry().filter(ring => withinRing(ring, u * layers.water.extent, v * layers.water.extent)).length % 2)
  const mine = crossings(layers.transportation, sample, wide, deep).filter(({ p }) => wet(p)), result = []
  await Promise.all([...new Set(mine.map(({ side }) => side))].map(async side => {
    const [i, j] = SIDES[side], [streets, ground] = await Promise.all([streetsOf(x + i, y + j), groundOf(x + i, y + j)])
    const list = [], theirs = crossings(layersOf(streets).transportation, ground, wide, deep).filter(one => one.side === OTHER[side])
    for (const one of mine) if (one.side === side) {
      const other = theirs.filter(({ at }) => Math.abs(at - one.at) * wide < 4).sort((a, b) => Math.abs(a.at - one.at) - Math.abs(b.at - one.at))[0], known = [one, other].filter(end => end?.height !== undefined)
      if (!known.length) continue
      const [a, b] = known, [u, v] = one.p
      list.push({ at: one.at, p: [(u - .5) * wide, (.5 - v) * deep], long: Math.min(...known.map(({ long }) => long)), height: b ? (a.height * b.long + b.height * a.long) / Math.max(1, a.long + b.long) : a.height })
    }
    // Both ways of a street, and all lanes of a great bridge, lie on one deck.
    list.sort((a, b) => a.at - b.at)
    for (let from = 0, to = 1; from < list.length; from = to++) {
      while (to < list.length && (list[to].at - list[to - 1].at) * wide < DECK) to++
      const one = list.slice(from, to), height = one.reduce((sum, other) => sum + other.height, 0) / one.length
      for (const { p, long } of one) result.push({ p, long, height })
    }
  }))
  return result
}
