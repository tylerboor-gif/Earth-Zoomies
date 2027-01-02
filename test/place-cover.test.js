import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fillShapes } from '../place/cover.js'
import { waterOf } from '../place/water.js'

const square = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]]

test('a river that the map gives twice is still water, and islands stay land', () => {
  const mask = fillShapes([[square(0, 0, 8), square(2, 2, 2)], [square(0, 0, 8), square(2, 2, 2)]], 16)
  assert.equal(mask[0], 255)
  assert.equal(mask[3 * 16 + 3], 0)
  assert.equal(mask[10 * 16 + 10], 0)
})

test('a tidal river that is also sea gets one surface', () => {
  const river = kind => ({ type: 3, properties: { class: kind }, loadGeometry: () => [square(0, 0, 2048).map(([x, y]) => ({ x, y }))] })
  const surface = (...kinds) => waterOf({ extent: 4096, length: kinds.length, feature: i => river(kinds[i]) }, new Float32Array(66 * 66).fill(5), 66, 2000, 2000).indices.length
  assert.ok(surface('ocean') > 0)
  assert.equal(surface('river', 'ocean'), surface('ocean'))
  assert.equal(surface('river'), surface('ocean'))
})

test('a lake that goes on in the next tile has a hem there, and none at its shore', () => {
  const lake = { type: 3, properties: { class: 'lake' }, loadGeometry: () => [[[-64, 1000], [2000, 1000], [2000, 3000], [-64, 3000], [-64, 1000]].map(([x, y]) => ({ x, y }))] }
  const { position, indices } = waterOf({ extent: 4096, length: 1, feature: () => lake }, new Float32Array(66 * 66).fill(5), 66, 2000, 2000)
  const points = Array.from({ length: position.length / 3 }, (_, i) => Array.from(position.subarray(i * 3, i * 3 + 3))), xs = points.map(([x]) => x)
  assert.ok(Math.abs(Math.min(...xs) + 1000.4) < .01)
  assert.ok(Math.max(...xs) < 0)
  // All of it is seen from above or from outside, which is the west.
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map(n => points[indices[k + n]]), [u, v] = [b, c].map(p => p.map((value, i) => value - a[i]))
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    assert.ok(Math.abs(n[2]) > 1e-3 ? n[2] > 0 : n[0] < 0, `${n}`)
  }
})
