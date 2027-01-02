import assert from 'node:assert/strict'
import { test } from 'node:test'
import { raiseSpan, sortRoads, spanNear } from '../src/city/spans.js'

const lat = 37.8197, lon = -122.4785, EAST = 87900, NORTH = 110990, local = (a, b) => [(b - lon) * EAST, (a - lat) * NORTH]
const gate = (ground = 30) => spanNear(lat, lon, local, () => ground)

test('only tiles near the bridge have one', () => {
  assert.equal(spanNear(40.7, -74, local, () => 0), undefined)
  assert.ok(Math.abs(gate().to - gate().from - 1280) < 8)
})

test('the road hangs as high as the real one and meets the land at both ends', () => {
  const span = gate(62), height = at => span.road(...span.spot(at).p)
  assert.ok(Math.abs(height(span.from) - 75) < .5 && height((span.from + span.to) / 2) > 77.5)
  assert.ok(Math.abs(height(0) - 62) < .5 && Math.abs(height(span.total) - 62) < .5)
  // No step anywhere along it.
  for (let at = 0; at < span.total - 5; at += 5) assert.ok(Math.abs(height(at + 5) - height(at)) < 1.6, `${at}`)
})

test('the cables run from the tops of the towers down to the road, and nothing hangs into the water', () => {
  for (const side of [0, 1]) {
    const points = [], mesh = { count: 0, indices: [], vertex(p) { points.push(p); return this.count++ }, polygon(list) { for (const p of list) this.vertex(p) } }, span = gate()
    const { ring, low, high } = raiseSpan(mesh, span, side), heights = points.map(p => p[2])
    assert.ok(points.every(p => p.every(Number.isFinite)) && mesh.indices.every(i => i < points.length))
    assert.ok(Math.max(...heights) > 222 && Math.max(...heights) < 226)
    const [x, y] = span.towers[side], over = points.filter(p => span.along(...p).at > span.from && span.along(...p).at < span.to)
    assert.ok(Math.min(...over.map(p => p[2])) > 65)
    assert.ok(points.some(p => p[2] > 222 && Math.hypot(p[0] - x, p[1] - y) < 16))
    assert.ok(ring.length === 14 && high > low)
  }
})

test('roads on the bridge are told from those below it', () => {
  const extent = 4096, toMetres = (px, py) => [px - 2048, 2048 - py], span = gate(), [a, b] = [span.spot(span.from + 100).p, span.spot(span.from + 400).p]
  const unit = ([east, north]) => ({ x: east + 2048, y: 2048 - north }), road = (brunnel, points) => ({ type: 2, properties: { class: 'motorway', brunnel }, loadGeometry: () => [points.map(unit)] })
  const all = [road('bridge', [a, b]), road(undefined, [a, b]), road('bridge', [[a[0] + 300, a[1]], [b[0] + 300, b[1]]])], [mine, others] = sortRoads({ length: 3, extent, feature: i => all[i] }, span, toMetres, extent)
  assert.deepEqual([mine.length, others.length], [1, 2])
  assert.equal(mine.feature(0), all[0])
})
