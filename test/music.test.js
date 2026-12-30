import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { opening, shuffled, TRACKS } from '../src/flyer/music.js'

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

test('every track in the list is there and credited', () => {
  const credits = readFileSync(new URL('../assets/licenses/MUSIC.md', import.meta.url), 'utf8').toLowerCase()
  assert.ok(TRACKS.length >= 10)
  for (const { address } of TRACKS) {
    assert.ok(existsSync(new URL(address)), address)
    const title = address.split('/').at(-1).replace('.mp3', '').replaceAll('-', ' ')
    assert.ok(credits.includes(title), `${title} is not credited`)
  }
})

test('the first round opens with the favorite and still plays everything once', () => {
  for (let round = 0; round < 50; round++) {
    const order = opening(TRACKS.length)
    assert.equal(order[0], 0)
    assert.equal(new Set(order).size, TRACKS.length)
  }
  assert.deepEqual(opening(1), [0])
})
