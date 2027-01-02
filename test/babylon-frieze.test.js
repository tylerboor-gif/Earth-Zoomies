import { test } from 'node:test'
import assert from 'node:assert/strict'
import { friezeBand } from '../src/wonders/babylon-kit.js'

const boxes = sides => {
  const all = []
  friezeBand({ add: (_, g) => { g.computeBoundingBox(); all.push(g.boundingBox) } }, null, -10, 10, -4, 4, 20, 1.2, .12, sides)
  return all
}

test('the bands of a frieze meet at the corners without lying in each other', () => {
  const all = boxes('nsew')
  assert.equal(all.length, 4)
  for (const a of all) for (const b of all) {
    if (a === b) continue
    const inside = axis => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis])
    assert.ok(inside('x') < 1e-6 || inside('z') < 1e-6, 'two bands in one place flicker')
  }
  assert.ok(Math.abs(Math.max(...all.map(b => b.max.z)) - 4.12) < 1e-6)
  assert.ok(Math.abs(Math.max(...all.map(b => b.max.x)) - 10.12) < 1e-6)
})

test('a side without a front beside it keeps its full length', () => {
  const [east] = boxes('e')
  assert.ok(Math.abs(east.max.z - 4.12) < 1e-6 && Math.abs(east.min.z + 4.12) < 1e-6)
})
