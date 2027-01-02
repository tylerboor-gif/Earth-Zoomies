import test from 'node:test'
import assert from 'node:assert/strict'
import { LAWN } from '../place/even.js'
import { calmYards } from '../place/calm.js'

const size = 512, wide = 1000
// One home of 14 by 14 m in the middle of the tile, and no streets.
const home = [[.493, .493], [.507, .493], [.507, .507], [.493, .507]]
const lots = { rings: new Float32Array([4, ...home.flat()]), ids: ['home'], streets: new Uint8Array(0), wide, circles: [] }
const sheet = (...colour) => { const pixels = new Uint8Array(size * size * 4); for (let i = 0; i < pixels.length; i += 4) pixels.set([...colour, 255], i); return { size, pixels } }
const at = ({ pixels }, x, y) => [...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)]

test('pale smears around a home become lawn, and what lies further off stays', () => {
  const photo = sheet(200, 210, 215)
  assert.ok(calmYards(photo, lots))
  const [b, g, r] = at(photo, 262, 262)
  assert.ok(g > r && r > b && Math.abs(g - LAWN[1]) < 40, `${r} ${g} ${b}`)
  assert.deepEqual(at(photo, 320, 256), [200, 210, 215])
})

test('a wood beside a home stays darker than its lawn', () => {
  const photo = sheet(35, 60, 40)
  calmYards(photo, lots)
  assert.ok(at(photo, 262, 262)[1] < LAWN[1] - 15)
})

test('the pale gravel of a desert and a tile without homes stay as they are', () => {
  for (const [where, bare] of [[lots, 1], [{ ...lots, rings: new Float32Array(0), ids: [] }, 0]]) {
    const photo = sheet(150, 170, 190), before = photo.pixels.slice()
    assert.equal(calmYards(photo, where, bare), false)
    assert.deepEqual(photo.pixels, before)
  }
})
