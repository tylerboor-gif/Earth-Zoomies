import test from 'node:test'
import assert from 'node:assert/strict'
import { buildElevated, readTracks, takeStations } from '../src/city/elevated.js'

const layerOf = roads => ({ extent: 1000, length: roads.length, feature: i => ({ type: 2, properties: roads[i].tags, loadGeometry: () => [roads[i].line.map(([x, y]) => ({ x: x + 500, y: 500 - y }))] }) })
const toMetres = (x, y) => [x / 4096 * 1000 - 500, 500 - y / 4096 * 1000]
const bridge = { class: 'transit', brunnel: 'bridge', layer: 2 }
const tracks = [{ tags: bridge, line: [[0, -100], [0, 100]] }, { tags: bridge, line: [[4, -100], [4, 100]] }, { tags: { class: 'transit' }, line: [[50, -100], [50, 100]] }]
const box = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]

class Recorder {
  constructor() { this.count = 0; this.indices = [] }
  vertex(p, u, v) { assert.ok([...p, u, v].every(Number.isFinite)); return this.count++ }
  box() {}
  upClose(build) { build() }
}

test('only tracks on a bridge stand above the street', () => {
  const pieces = readTracks(layerOf(tracks), toMetres, 4096)
  assert.ok(pieces.length > 20)
  assert.ok(pieces.every(({ a }) => a[0] < 10))
})

test('a station roof leaves the buildings and gets a platform on each side of the tracks', () => {
  const pieces = readTracks(layerOf(tracks), toMetres, 4096)
  const shop = { level: 0, area: 300, metres: box(12, -10, 30, 10) }
  const whole = [shop, { level: 3, type: 'shelter', area: 1000, metres: box(-6, -50, 10, 50) }]
  const stations = takeStations(whole, pieces)
  assert.deepEqual(whole, [shop])
  assert.equal(stations.length, 2)
  for (const { middle, wide } of stations) for (const track of [0, 4]) assert.ok(Math.abs(middle[0] - track) - wide > 1.5)
})

test('the outline of the bridge itself is no building', () => {
  const pieces = readTracks(layerOf(tracks), toMetres, 4096), shop = { level: 0, area: 300, metres: box(12, -10, 30, 10) }, whole = [shop, { level: 0, area: 900, metres: box(-4, -50, 8, 50) }]
  assert.equal(takeStations(whole, pieces).length, 0)
  assert.deepEqual(whole, [shop])
})

test('the street under the deck stays open, apart from the columns', () => {
  const pieces = readTracks(layerOf(tracks), toMetres, 4096)
  const solids = buildElevated(new Recorder(), pieces, [], { groundAt: () => 10, own: () => true, steel: true })
  const decks = solids.filter(({ low }) => low > 11), columns = solids.filter(({ low }) => low < 11)
  assert.ok(decks.length === pieces.length && decks.every(({ low, high }) => low - 10 > 4.5 && high > low))
  assert.ok(columns.length > 10 && columns.every(({ ring }) => Math.abs(ring[0][0] - ring[1][0]) < 1.2))
})
