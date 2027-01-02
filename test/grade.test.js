import test from 'node:test'
import assert from 'node:assert/strict'
import { EVEN, HILLY, gradedGround } from '../place/grade.js'

const wide = 1900, deep = 1900, road = { half: 4, line: [[0, -900], [0, 900]] }
// A hillside that climbs to the east, and a height anywhere on the grid.
const slope = steep => u => 100 + (u - .5) * wide * steep
const heightOn = ({ grid, size }) => (x, y) => { const cells = size - 2, u = (x / wide + .5) * cells + .5, v = (.5 - y / deep) * cells + .5, i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, at = (a, b) => grid[(j + b) * size + i + a]; return (at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q }

test('even land keeps its coarse grid', () => {
  assert.equal(gradedGround(slope(.03), [road], wide, deep).size, EVEN + 2)
  assert.equal(gradedGround(slope(.5), [], wide, deep).size, EVEN + 2)
  // One ramp among flat streets.
  const bump = u => u > .52 ? 100 + (u - .52) * wide * .5 : 100, flat = Array.from({ length: 30 }, (_, i) => ({ half: 4, line: [[-900 + i * 20, -900], [-900 + i * 20, 900]] }))
  assert.equal(gradedGround(bump, [...flat, { half: 4, line: [[200, 0], [200, 300]] }], wide, deep).size, EVEN + 2)
})

test('a street along a slope lies level from side to side, and the land beyond it stays', () => {
  const made = gradedGround(slope(.5), [road], wide, deep), height = heightOn(made)
  assert.equal(made.size, HILLY + 2)
  for (const y of [-300, 0, 411]) {
    assert.ok(Math.abs(height(5, y) - height(-5, y)) < .3, `${height(5, y) - height(-5, y)}`)
    assert.ok(Math.abs(height(0, y) - 100) < .3)
    assert.ok(Math.abs(height(60, y) - 130) < .01)
  }
})

test('the edge of the tile keeps its heights, so that neighbours meet', () => {
  const height = heightOn(gradedGround(slope(.5), [road], wide, deep))
  assert.ok(Math.abs(height(8, 949) - 104) < .01)
})
