import test from 'node:test'
import assert from 'node:assert/strict'
import { houseOf } from '../src/facts/house.js'
import { roofEdges } from '../src/city/homes-roof.js'

// A tall gabled house with a lower wing that runs into its long side, standing somewhere on the map and turned.
const PITCH = .8
const parts = [
  { r: [-5, -8, 5, 8], planes: [[PITCH, 0, 8 + 5 * PITCH - 0], [-PITCH, 0, 8 + 5 * PITCH]] },
  { r: [2, -3, 12, 3], planes: [[0, PITCH, 4 + 3 * PITCH], [0, -PITCH, 4 + 3 * PITCH]] },
]
const turn = .7, c = Math.cos(turn), s = Math.sin(turn), at = [310, -95]
const place = (u, v) => [at[0] + u * c - v * s, at[1] + u * s + v * c]
const back = ([x, y]) => [(x - at[0]) * c + (y - at[1]) * s, -(x - at[0]) * s + (y - at[1]) * c]

test('boards and gutters end where another roof covers them, wherever the house stands and however it is turned', () => {
  const house = houseOf(parts, place)
  assert.ok(house)
  const wing = house.roofs.find(({ planes }) => Math.max(...planes.flat().map(p => back(p)[0])) > 10), edges = roofEdges(wing.planes, house.ring, wing.hidden)
  const all = [...edges.eaves, ...edges.rakes]
  assert.ok(edges.eaves.length >= 2 && edges.rakes.length >= 2)
  for (const { a, b } of all) for (const p of [a, b]) assert.ok(back(p)[0] > 4.3, `an edge of the wing goes on inside the house, to ${back(p)[0].toFixed(1)}`)
  // Its eaves reach the wall of the house.
  for (const { a, b } of edges.eaves) assert.ok(Math.min(back(a)[0], back(b)[0]) < 5.7)
})

test('an edge that another roof crosses in its middle shows on both sides of it', () => {
  const plane = [[0, 0, 3], [12, 0, 3], [12, 4, 6], [0, 4, 6]]
  const { eaves } = roofEdges([plane], [], x => x > 4 && x < 7)
  const low = eaves.filter(({ a, b }) => a[1] === 0 && b[1] === 0).map(({ a, b }) => [Math.min(a[0], b[0]), Math.max(a[0], b[0])]).sort((p, q) => p[0] - q[0])
  assert.equal(low.length, 2)
  assert.ok(Math.abs(low[0][1] - 4) < .4 && Math.abs(low[1][0] - 7) < .4)
})

test('of two gables in one line, the lower one has no board across the wall of the higher one', () => {
  const pair = [
    { r: [-5, 0, 5, 12], planes: [[PITCH, 0, 7 + 5 * PITCH], [-PITCH, 0, 7 + 5 * PITCH]] },
    { r: [2, 0, 10, 12], planes: [[PITCH, 0, 5 - 2 * PITCH], [-PITCH, 0, 5 + 10 * PITCH]] },
  ]
  const house = houseOf(pair, place), low = house.roofs.find(({ planes }) => Math.max(...planes.flat().map(p => back(p)[0])) > 8), high = a => 7 + 5 * PITCH - PITCH * Math.abs(a)
  const { rakes } = roofEdges(low.planes, house.ring, low.hidden)
  assert.ok(rakes.length)
  for (const { a, b } of rakes) for (const p of [a, b]) { const [u] = back(p); assert.ok(u > 4.7 || p[2] + house.eave > high(u) - .4, `a board at ${u.toFixed(1)} lies on the other wall`) }
})
