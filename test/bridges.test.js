import test from 'node:test'
import assert from 'node:assert/strict'
import { crossings, landingsBeyond } from '../place/bridges.js'

const line = (kind, brunnel, ...points) => ({ type: 2, properties: { class: kind, ...(brunnel ? { brunnel, layer: 1 } : {}) }, loadGeometry: () => [points.map(([x, y]) => ({ x, y }))] })
const layer = features => ({ extent: 4096, length: features.length, feature: i => features[i] })
// A river runs north to south along the edge of two tiles of 1000 metres. Its western bank is 20 metres high, the eastern one 30.
const west = layer([line('primary', undefined, [0, 2000], [3000, 2000]), line('primary', 'bridge', [3000, 2000], [3600, 2000]), line('primary', 'bridge', [3600, 2000], [4160, 2000])])
const east = layer([line('primary', 'bridge', [-64, 2000], [1096, 2000]), line('primary', undefined, [1096, 2000], [4096, 2000])])

test('a bridge that leaves the map over two pieces is followed to where it lands', () => {
  const [one, ...more] = crossings(west, () => 20, 1000, 1000)
  assert.equal(more.length, 0)
  assert.equal(one.side, 'east')
  assert.ok(Math.abs(one.long - 1096 / 4.096) < 1)
  assert.equal(one.height, 20)
})

test('both tiles find the same height for a bridge where it crosses from one to the other', async () => {
  const water = { extent: 4096, length: 1, feature: () => ({ type: 3, loadGeometry: () => [[[-100, -100], [4200, -100], [4200, 4200], [-100, 4200], [-100, -100]].map(([x, y]) => ({ x, y }))] }) }
  // streetsOf() brings bytes in the game. Here the other tile's streets come ready made.
  const of = { wide: 1000, deep: 1000, groundOf: async x => () => x ? 30 : 20 }
  const other = (x, layers) => ({ ...of, x, y: 0, streetsOf: async () => layers })
  const a = await landingsBeyond({ transportation: west, water }, other(0, { transportation: east }))
  const b = await landingsBeyond({ transportation: east, water }, other(1, { transportation: west }))
  assert.equal(a.length, 1)
  assert.ok(Math.abs(a[0].height - b[0].height) < .01)
  assert.ok(a[0].height > 24 && a[0].height < 26)
  assert.ok(a[0].p[0] === 500 && b[0].p[0] === -500)
})

test('a long bridge is followed through a whole piece of open water', async () => {
  const over = layer([line('primary', 'bridge', [-64, 2000], [4160, 2000])]), maps = [west, over, east], water = { extent: 4096, length: 1, feature: () => ({ type: 3, loadGeometry: () => [[[-100, -100], [4200, -100], [4200, 4200], [-100, 4200], [-100, -100]].map(([x, y]) => ({ x, y }))] }) }
  const of = { wide: 1000, deep: 1000, y: 0, groundOf: async x => () => [20, 0, 30][x], streetsOf: async x => ({ transportation: maps[x] }) }
  const [first, middle, last] = await Promise.all([0, 1, 2].map(x => landingsBeyond({ transportation: maps[x], water }, { ...of, x })))
  const heights = [first[0], ...middle.sort((a, b) => a.p[0] - b.p[0]), last[0]].map(({ height }) => height)
  assert.ok(Math.abs(heights[0] - heights[1]) < .01 && Math.abs(heights[2] - heights[3]) < .01, `${heights}`)
  assert.ok(heights[0] > 21 && heights[0] < heights[2] && heights[2] < 29, `${heights}`)
})
