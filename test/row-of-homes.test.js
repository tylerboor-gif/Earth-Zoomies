import test from 'node:test'
import assert from 'node:assert/strict'
import { garagesOf, rowOfDoors } from '../src/city/row-of-homes.js'

const FLAGS = { garage: 'G', door: 'D', window: 'W', blank: 'B' }, RING = [[0, 0], [30, 0], [30, 11], [0, 11]]

test('every garage of a row has a door beside it, and together they fill the wall', () => {
  const walls = garagesOf(RING, [{ point: [4, 0], width: 3 }, { point: [26, 0], width: 3 }, { point: [14, -.5], width: 3 }])
  assert.deepEqual([...walls.keys()], [0])
  assert.deepEqual(walls.get(0).map(({ from, to }) => (from + to) / 2), [4, 14, 26])
  const bays = rowOfDoors(30, walls.get(0), FLAGS)
  assert.ok(Math.abs(bays.reduce((sum, [size]) => sum + size, 0) - 30) < .01)
  assert.equal(bays.filter(([, flag]) => flag === 'G').length, 3)
  assert.equal(bays.filter(([, flag]) => flag === 'D').length, 3)
  bays.forEach(([, flag], i) => { if (flag === 'D') assert.ok(bays[i - 1]?.[1] === 'G' || bays[i + 1]?.[1] === 'G') })
})

test('garages that would overlap are one, and a wall full of them has no room for a door', () => {
  const walls = garagesOf(RING, [{ point: [4, 0], width: 3 }, { point: [5, 0], width: 3 }, { point: [20, 11], width: 5.4 }, { point: [15, 0], width: 3, beside: true }])
  assert.equal(walls.get(0).length, 1)
  assert.equal(walls.get(2).length, 1)
  assert.deepEqual(rowOfDoors(4, [{ from: .4, to: 3.6 }], FLAGS).map(([, flag]) => flag), ['B', 'G', 'B'])
})
