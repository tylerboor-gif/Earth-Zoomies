import assert from 'node:assert/strict'
import test from 'node:test'
import { homeWall } from '../place/openings.js'

test('a wall of almost two storeys has windows on both, below its eaves', () => {
  for (const era of [1, 2, 3, 4, 5]) for (const top of [4.25, 4.5, 4.7, 4.8, 5.4]) {
    const { openings } = homeWall({ kind: 1, flag: era << 5, seed: .37, colour: [200, 200, 200], width: 9, top, n: [0, 1], family: 0 }), windows = openings.filter(({ type }) => type === 'window')
    assert.ok(windows.some(({ y }) => y < 2) && windows.some(({ y }) => y > 2.4), `era ${era}, ${top} m`)
    for (const { y, hy } of windows) assert.ok(y + hy < top + .05, `${y + hy} of ${top}`)
  }
  const low = homeWall({ kind: 1, flag: 1 << 5, seed: .37, colour: [200, 200, 200], width: 9, top: 3.6, n: [0, 1], family: 0 })
  assert.ok(low.openings.every(({ y }) => y < 2), 'one storey stays one')
})
