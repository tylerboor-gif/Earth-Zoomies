import assert from 'node:assert/strict'
import test from 'node:test'
import { carsInWinter } from '../src/facts/winter-cars.js'

const SIZE = 400, METRE = 2, GRASS = [126, 118, 84], STREET = [150, 150, 148]
/** A street of 9 m from west to east through brown grass, two pixels to a metre, and whatever else is painted: [x, y, wide, high, colour], metres. */
function photo(things) {
  const rgb = new Uint8Array(SIZE * SIZE * 3)
  const paint = (x, y, wide, high, colour) => {
    for (let j = Math.round(y * METRE); j < (y + high) * METRE; j++) for (let i = Math.round(x * METRE); i < (x + wide) * METRE; i++) for (let c = 0; c < 3; c++) rgb[(j * SIZE + i) * 3 + c] = colour[c]
  }
  paint(0, 0, 200, 200, GRASS)
  paint(0, 95.5, 200, 9, STREET)
  // What is as large as a car gets its glass: a strip before the roof and one behind it.
  for (const [x, y, wide, high, colour] of things) {
    paint(x, y, wide, high, colour)
    if (wide < 5 && high < 2) for (const at of [1.2, 3.4]) paint(x + at, y, .6, high, colour[0] > 100 ? [40, 44, 52] : [110, 118, 128])
  }
  return { size: SIZE, rgb }
}
const street = [{ points: [[20, 200], [380, 200]], half: 3.65 }], find = things => { const list = carsInWinter(photo(things), street, METRE); return Array.from({ length: list.length / 4 }, (_, i) => [...list.subarray(i * 4, i * 4 + 4)]).sort((a, b) => a[0] - b[0]) }

test('cars along the curb are found where they stand, and on their side of the street', () => {
  const cars = find([[40, 102, 4.6, 1.8, [30, 30, 34]], [46.5, 102, 4.6, 1.8, [236, 236, 236]], [120, 96.2, 4.6, 1.8, [140, 30, 30]]])
  assert.equal(cars.length, 3)
  for (const [i, [x, side]] of [[42.3, 1], [48.8, 1], [122.3, -1]].entries()) {
    assert.ok(Math.abs(cars[i][0] / METRE - x) < 1.2, `car ${i} at ${cars[i][0] / METRE}`)
    assert.ok(Math.abs(cars[i][3] - side) < .01 && Math.abs(cars[i][2]) < .01, `side of car ${i}`)
  }
})

test('grass, a sidewalk and the shadow of a tree across the street are no cars', () => {
  assert.deepEqual(find([]), [])
  assert.deepEqual(find([[0, 104.5, 200, 1.5, [215, 212, 205]], [0, 94, 200, 1.5, [215, 212, 205]]]), [])
  assert.deepEqual(find([[70, 90, 3, 20, [70, 72, 80]], [150, 90, 5, 20, [70, 72, 80]]]), [])
})
