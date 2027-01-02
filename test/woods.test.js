import test from 'node:test'
import assert from 'node:assert/strict'
import { WOODS, bushes, floorAt, layFloor } from '../place/woods.js'

const half = new Uint8Array(WOODS * WOODS).map((_, i) => i % WOODS < WOODS / 2 ? 255 : 0)

test('bushes stand in the wood alone, most of them at its edge', () => {
  const found = bushes(half, 1000, 1000)
  assert.ok(found.length > 300 && found.length < 12000, `${found.length}`)
  assert.ok(found.every(([east, north, tall]) => east < 3 && Math.abs(north) <= 500 && tall >= .5 && tall < 2.7))
  const rim = found.filter(([east]) => east > -16).length / 16, deep = found.filter(([east]) => east < -100).length / 400
  assert.ok(rim > deep * 1.25, `${rim} against ${deep} a metre`)
})

test('the floor is brown where it is laid, and nothing else changes', () => {
  const size = 256, pixels = new Uint8Array(size * size * 4).fill(120)
  layFloor({ size, pixels }, half, 1000, () => false, (s, t) => t < .1)
  const at = (x, y) => [...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)]
  assert.deepEqual(at(200, 100), [120, 120, 120])
  assert.deepEqual(at(20, 5), [120, 120, 120])
  const [blue, , red] = at(20, 100)
  assert.ok(red > blue + 10)
  // Red of green: no blades of a lawn grow there, but for some moss.
  let brown = 0
  for (let i = 0; i < 400; i++) { const [r, g] = floorAt(i * 3.7, i * 5.3, []); if (r >= g) brown++ }
  assert.ok(brown > 240, `${brown} of 400`)
})
