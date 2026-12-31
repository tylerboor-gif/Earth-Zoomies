import assert from 'node:assert/strict'
import test from 'node:test'
import { pathsOf } from '../place/paths.js'

test('a sidewalk becomes even slabs just above the ground', () => {
  const size = 34, grid = Float32Array.from({ length: size * size }, (_, i) => 100 + i % size), wide = 1000, walk = Array.from({ length: 60 }, (_, i) => [.5 + i / 1000, .5 + (i % 2) * .0004])
  const { position, indices, sections } = pathsOf([{ points: walk.slice(0, 28) }, { points: walk.slice(31).reverse() }], grid, size, wide, wide)
  assert.equal(sections.length, 1)
  assert.ok(indices.length / 6 > 45 && indices.length / 6 < 52, `${indices.length / 6} slabs`)
  for (let i = 0; i < position.length; i += 3) {
    const ground = 100 + (position[i] / wide + .5) * 32 + .5
    assert.ok(Math.abs(position[i + 2] - ground - .125) < .002)
    assert.ok(Math.abs(position[i + 1] + .2) < 1.1)
  }
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => indices[i + k] * 3)
    assert.ok((position[b] - position[a]) * (position[c + 1] - position[a + 1]) - (position[b + 1] - position[a + 1]) * (position[c] - position[a]) > 0, 'seen from above')
  }
})
