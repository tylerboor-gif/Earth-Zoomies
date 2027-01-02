import assert from 'node:assert/strict'
import test from 'node:test'
import { fenceRow, fencesIn, goesOn, NUMBERS, unknownFences, whiteLines, whiteShare } from '../src/facts/fences.js'
import { panelsOf, PROP } from '../src/city/home-street.js'

/** A yard of 40 m behind a house: boards 1.8 m tall on three sides, points as a scan would find them. */
function yard() {
  const east = [], north = [], kind = [], above = []
  const point = (x, y, z, k = 1) => { east.push(x); north.push(y); above.push(z); kind.push(k) }
  let seed = 7
  const luck = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let i = 0; i < 9000; i++) point(luck() * 60 - 30, luck() * 60 - 30, luck() * .06, 2)
  const side = (a, b) => { const long = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < long; s += .22) point(a[0] + (b[0] - a[0]) * s / long + luck() * .1, a[1] + (b[1] - a[1]) * s / long + luck() * .1, luck() < .3 ? .2 + luck() * 1.4 : 1.7 + luck() * .1) }
  side([-12, 0], [-12, 18]); side([-12, 18], [12, 18]); side([12, 18], [12, 0])
  return { points: { east: Float32Array.from(east), north: Float32Array.from(north), kind: Uint8Array.from(kind) }, above: Float32Array.from(above) }
}
const house = [[-8, -10], [8, -10], [8, 0], [-8, 0]]

test('finds the fence around a yard, its height and its corners', () => {
  const { points, above } = yard(), found = fencesIn(points, above, [house], 40)
  const long = found.reduce((sum, { a, b }) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0)
  assert.ok(long > 54 && long < 66, `${long} m`)
  assert.ok(found.every(({ tall }) => tall > 1.5 && tall < 2), JSON.stringify(found.map(({ tall }) => tall)))
  assert.equal(new Set(found.map(({ seed }) => seed)).size, 1, 'one yard, one paint')
  assert.ok(found.every(one => fenceRow(one).length === NUMBERS && fenceRow(one).every(Number.isFinite)))
})

test('an empty lawn has none', () => {
  const { points, above } = yard(), only = above.map((z, i) => points.kind[i] === 2 ? z : .1)
  assert.equal(fencesIn(points, only, [house], 40).length, 0)
})

test('a second scan adds only what the first did not see', () => {
  const one = { a: [0, 0], b: [20, 0] }, again = { a: [.4, .5], b: [18, .6] }, other = { a: [0, 12], b: [20, 12] }
  assert.deepEqual(unknownFences([one], [again, other]), [other])
})

test('white fences are told from the others in the photograph', () => {
  const size = 2048, rgb = new Uint8Array(size * size * 3).fill(95)
  for (let x = 400; x < 700; x++) for (let c = 0; c < 3; c++) rgb[(900 * size + x) * 3 + c] = 220
  const bits = whiteLines({ size, rgb })
  assert.ok(whiteShare(bits, [400 / size, 901 / size], [700 / size, 901 / size]) > .9)
  assert.ok(whiteShare(bits, [400 / size, 1200 / size], [700 / size, 1200 / size]) < .05)
})

test('a fence is made of whole panels from end to end', () => {
  const base = { a: [3, 4], b: [3, 14], seed: .4, dense: 3, solid: .4 }, tall = panelsOf({ ...base, tall: 1.78 })
  assert.ok(tall.every(([, dir, prop]) => prop === PROP.boards && dir[1] === 1))
  assert.ok(tall.length * 2.44 >= 9.5 && tall.length <= 5)
  assert.equal(panelsOf({ ...base, tall: 1.1, solid: 0, dense: .8 })[0][2], PROP.wire)
  assert.equal(panelsOf({ ...base, tall: 1.1, white: true })[0][2], PROP.pickets)
  assert.ok(Math.abs(tall[0][4]) < .01, 'a fence of six feet stands on the ground')
  assert.ok(panelsOf({ ...base, tall: 1.5 })[0][4] < -.2, 'a lower one stands deeper')
})

test('a fence goes on as far as its line in the photograph, and stops at a wall', () => {
  const size = 4096, wide = 1000, rgb = new Uint8Array(size * size * 3).fill(120), at = metre => Math.round((metre / wide + .5) * size)
  // A dark line from 20 m west to 30 m east of the middle.
  for (let x = at(-20); x < at(30); x++) for (let c = 0; c < 6; c++) rgb[((2048 + (c > 2)) * size + x) * 3 + c % 3] = 80
  const bits = whiteLines({ size, rgb }), fence = { a: [0, -.2], b: [9, -.2] }, free = goesOn(fence, bits, wide, wide, () => false)
  assert.ok(Math.abs(free.a[0] + 20) < 2.5 && Math.abs(free.b[0] - 30) < 2.5, JSON.stringify(free))
  assert.ok(Math.abs(goesOn(fence, bits, wide, wide, x => x > 15).b[0] - 15) < 1.5)
  assert.equal(goesOn({ a: [0, 50], b: [9, 50] }, bits, wide, wide, () => false).longer, 0)
})
