import test from 'node:test'
import assert from 'node:assert/strict'
import { largestBlock } from '../src/city/blocks.js'

const tiles = [4, 5, 6].flatMap(x => [7, 8, 9].map(y => [x, y]))

test('one missing street tile hides only its own side of the detailed streets', () => {
  assert.deepEqual(largestBlock(tiles, () => true), { left: 4, right: 7, top: 7, bottom: 10 })
  assert.deepEqual(largestBlock(tiles, (x, y) => !(x === 6 && y === 9)), { left: 4, right: 6, top: 7, bottom: 10 })
  assert.equal(largestBlock(tiles, () => false), undefined)
})
