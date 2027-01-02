import test from 'node:test'
import assert from 'node:assert/strict'
import { addBalconies, chaletLook, isAlpine, isChalet } from '../src/city/alpine.js'

test('mountain towns are alpine, the large valleys and other ranges are not', () => {
  for (const seed of [.1, .5, .9]) {
    assert.ok(isAlpine(46.02, 7.75, 1600, seed))
    assert.ok(!isAlpine(47.05, 8.3, 435, seed))
    assert.ok(!isAlpine(39.5, -106, 2700, seed))
  }
  assert.ok(isChalet({ kind: 'apartments', area: 700, height: 17 }))
  assert.ok(!isChalet({ kind: 'church', area: 300 }) && !isChalet({ kind: 'apartments', area: 2400 }))
})

test('a chalet keeps its look, and its balconies stand below the eaves and outside the wall', () => {
  assert.deepEqual(chaletLook({}, .37), chaletLook({}, .37))
  const boxes = []
  addBalconies({ box: (spot, along, across, dir, low, high) => boxes.push({ spot, low, high }) }, [0, 0], [10, 0], [0, -1], { floor: 100, top: 8.4, colour: [90, 70, 50], seed: .4 })
  assert.ok(boxes.length > 10)
  assert.ok(boxes.every(({ spot, low, high }) => spot[1] < 0 && low > 102 && high < 108.4))
})
