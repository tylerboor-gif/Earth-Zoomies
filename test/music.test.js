import assert from 'node:assert/strict'
import test from 'node:test'
import { shuffled } from '../src/flyer/music.js'

test('every track comes up once, and never twice in a row', () => {
  for (const count of [1, 2, 5, 12]) {
    for (let last = -1, round = 0; round < 300; round++) {
      const order = shuffled(count, last)
      assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: count }, (_, index) => index))
      if (count > 1) assert.notEqual(order[0], last)
      last = order.at(-1)
    }
  }
})
