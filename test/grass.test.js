import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FINE, sandOf, stoneOf } from '../place/cover.js'
import { SQUARE, layLawns, turf } from '../place/grass.js'

const grown = (bits, x, y) => bits[y * FINE + x >> 3] >> (y * FINE + x & 7) & 1

test('grass grows where the ground is green, not on homes or on land of others', () => {
  const pixels = new Uint8Array(256 * 256 * 4).fill(120)
  for (let i = 0; i < pixels.length / 2; i += 4) pixels.set([64, 112, 94, 255], i)
  const bits = layLawns({ size: 256, pixels }, { rings: new Float32Array([4, .2, .2, .3, .2, .3, .3, .2, .3]), wide: 2000, deep: 2000 }, east => east > 500)
  assert.equal(bits.length, FINE * FINE / 8)
  assert.equal(grown(bits, 200, 200), 1)
  assert.equal(grown(bits, 200, 3000), 0)
  assert.equal(grown(bits, 1024, 1024), 0)
  assert.equal(grown(bits, 3400, 200), 0)
})

test('grass has fewer blades the further it is away, and stands on its square', () => {
  const counts = [0, 1, 2].map(form => {
    const { position, indices } = turf(form)
    for (let i = 0; i < position.length; i += 3) assert.ok(Math.abs(position[i]) < SQUARE && position[i + 2] < .09)
    return indices.length / 3
  })
  assert.ok(counts[0] > counts[1] * 4 && counts[1] > counts[2] * 3, counts.join())
})

test('no grass grows on a street as it is drawn', () => {
  const road = { position: new Float32Array([-1000, 10, 5, 1000, 10, 5, 1000, -10, 5, -1000, -10, 5]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }, { stone: bits } = stoneOf([road], 2000, 2000)
  assert.equal(grown(bits, 1000, 2048), 1)
  assert.equal(grown(bits, 1000, 2080), 0)
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let i = 0; i < pixels.length; i += 4) pixels.set([64, 112, 94, 255], i)
  const grass = layLawns({ size: 64, pixels }, { rings: new Float32Array(0), wide: 2000, deep: 2000, stone: bits })
  assert.equal(grown(grass, 1000, 2048), 0)
  assert.equal(grown(grass, 1000, 2080), 1)
})

test('a place without a map has no sand', () => assert.equal(sandOf(undefined)(.5, .5), false))
