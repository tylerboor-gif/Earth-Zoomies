import test from 'node:test'
import assert from 'node:assert/strict'
import { groundUnder, roofsAside, streetsAside } from '../src/facts/lined-up.js'

// Two pixels a metre, lawn all over, with some noise as in any photograph.
const SIZE = 400, map = { x0: 0, y0: 0, scale: 1, metre: 2 }
function lawn() {
  const rgb = new Uint8Array(SIZE * SIZE * 3)
  for (let i = 0; i < SIZE * SIZE; i++) { const more = i * 7919 % 13; rgb[i * 3] = 90 + more; rgb[i * 3 + 1] = 110 + more; rgb[i * 3 + 2] = 70 + more }
  return { size: SIZE, rgb }
}
const fill = ({ rgb }, x0, y0, x1, y1, tone) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgb.fill(tone, (y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3) }
const homes = Array.from({ length: 12 }, (_, k) => { const x = 40 + k % 4 * 80, y = 60 + Math.floor(k / 4) * 100; return { ring: [[x, y], [x + 26, y], [x + 26, y + 18], [x, y + 18]], middle: [x + 13, y + 9] } })

test('roofs that the photograph has aside are found there, also one that it does not show', () => {
  const photo = lawn()
  homes.forEach(({ ring: [[x, y]] }, k) => { if (k !== 5) fill(photo, x + 4, y + 2, x + 30, y + 20, 160) })
  for (const [right, down] of roofsAside(photo, homes, map)) {
    assert.ok(Math.abs(right - 4) <= 1, `to the right by ${right}`)
    assert.ok(Math.abs(down - 2) <= 1, `down by ${down}`)
  }
})

test('without clear edges, or with few homes around, everything stays', () => {
  assert.ok(roofsAside(lawn(), homes, map).every(way => way.every(value => value === 0)))
  const photo = lawn()
  fill(photo, 44, 62, 70, 80, 160)
  assert.deepEqual(roofsAside(photo, homes.slice(0, 1), map), [[0, 0]])
})

test('streets tell how far the ground lies aside', () => {
  const photo = lawn(), streets = [{ width: 8, points: [[0, 100], [399, 100]] }, { width: 8, points: [[200, 0], [200, 399]] }, { width: 8, points: [[300, 0], [300, 399]] }]
  // Three metres wide on either side of the middle, one metre to the right and one up.
  fill(photo, 0, 98 - 8, 400, 98 + 8, 140)
  for (const x of [200, 300]) fill(photo, x + 2 - 8, 0, x + 2 + 8, 400, 140)
  const [right, down] = streetsAside(photo, streets, map)
  assert.ok(Math.abs(right - 2) <= 1 && Math.abs(down + 2) <= 1, `${right}, ${down}`)
})

test('the ground shares of the way of a roof what its street agrees with', () => {
  assert.deepEqual(groundUnder([3, -1], [1, -2]), [1, -1])
  assert.deepEqual(groundUnder([3, 1], [-1, 0]), [0, 0])
})
