import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fillShapes } from '../place/trees.js'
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
