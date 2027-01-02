import test from 'node:test'
import assert from 'node:assert/strict'
import { doorAtWalk } from '../src/facts/drives.js'
import { moved } from '../src/facts/moved.js'
import { drivesInWinter } from '../src/facts/winter-drives.js'

/** Homes above a street in a winter photograph of two pixels a metre, each with concrete before it: [[x, width], ...]. */
function photograph(concrete, { height = 60, wide = 60 } = {}) {
  const side = concrete.length * wide, size = side * 2, rgb = new Uint8Array(size * size * 3), roads = new Uint8Array(side * side)
  const fill = (x0, y0, x1, y1, tone) => { for (let y = y0 * 2; y < y1 * 2; y++) for (let x = Math.round(x0 * 2); x < x1 * 2; x++) rgb.set(tone, (y * size + x) * 3) }
  fill(0, 0, side, side, [118, 112, 84])
  const homes = concrete.map((_, k) => ({ id: k, ring: [[k * wide + 20, 30], [k * wide + 36, 30], [k * wide + 36, 42], [k * wide + 20, 42]] }))
  concrete.forEach((list, k) => { for (const [x, width] of list) fill(k * wide + x - width / 2, 42, k * wide + x + width / 2, height, [172, 168, 160]) })
  fill(0, height, side, height + 8, [130, 130, 130])
  for (let y = height; y < height + 8; y++) roads.fill(1, y * side, (y + 1) * side)
  return drivesInWinter({ size, rgb }, homes, { roads, width: side, height: side, metre: 1, side })
}

test('the walk to the front door shows beside the drive, and a wide drive is none', () => {
  const drives = photograph([[[22, 3], [31, 1]], [[22, 3]], [[24, 5.5]]])
  const { walk, point } = drives.get(0)
  assert.ok(Math.abs(point[0] - 22) < 1)
  assert.ok(Math.abs(walk[0][0] - 31) < .8 && Math.abs(walk[0][1] - 42) < 1 && walk[1][1] > 58 && Math.abs(walk[1][0] - 31) < .8)
  assert.equal(drives.get(1).walk, undefined)
  assert.equal(drives.get(2).walk, undefined)
})

test('of two lines nobody knows which one is the walk', () => {
  assert.equal(photograph([[[21.5, 3], [28, 1], [34, 1]], [], []]).get(0).walk, undefined)
})

test('the front door stands at the end of its walk, but never in the garage door', () => {
  const ring = [[0, 0], [12, 0], [12, 8], [0, 8]], from = (x, garage) => doorAtWalk(ring, { at: [x, .4], foot: [x, -9] }, garage)
  assert.deepEqual(from(3), { side: 0, at: 3 })
  assert.deepEqual(from(8, { side: 0, from: 0, to: 3.5 }), { side: 0, at: 8 })
  assert.equal(from(3, { side: 0, from: 0, to: 3.5 }), undefined)
  assert.equal(from(-2), undefined)
  // Of a house with a wing, the wall that the walk reaches first.
  assert.deepEqual(doorAtWalk([[0, 0], [6, 0], [6, 3], [12, 3], [12, 8], [0, 8]], { at: [9, 0], foot: [9, -9] }), { side: 2, at: 3 })
})

test('a walk goes along into another measure, also where the home has no drive', () => {
  const put = ([x, y]) => [x / 2, y / 2]
  assert.deepEqual(moved({ none: true, walk: [[2, 4], [2, 8]] }, put), { none: true, walk: [[1, 2], [1, 4]] })
  const drive = moved({ width: 3, point: [2, 2], front: { out: [0, 1], wall: 6 } }, put, ({ wall }) => wall / 2)
  assert.deepEqual(drive, { width: 3, point: [1, 1], front: { out: [0, 1], wall: 3 } })
})
