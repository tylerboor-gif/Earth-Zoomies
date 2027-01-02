import test from 'node:test'
import assert from 'node:assert/strict'
import { gradedGround } from '../place/grade.js'
import { levelWater, opened } from '../place/level-water.js'

// A river 90 m wide from north to south through the middle of a tile, which falls a little.
const wide = 1900, deep = 1900, ring = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => ({ x, y }))
const layerOf = (...rings) => ({ extent: 4096, length: rings.length, feature: i => ({ type: 3, properties: { class: 'river' }, loadGeometry: () => [rings[i]] }) })
const river = layerOf(ring(1950, -64, 2146, 4160)), fall = v => 50 - v * 4, hump = (u, v) => 11 * Math.exp(-(((v - .4) * deep / 70) ** 2)) * (u < .505 ? 1 : .6)

test('a river no longer runs over the roofs that the map smeared on it', () => {
  const made = levelWater((u, v) => fall(v) + hump(u, v), river, wide, deep)
  for (const v of [.2, .36, .4, .44, .7]) {
    assert.ok(Math.abs(made.water(.5, v) - fall(v)) < 1.3, `${v}: ${made.water(.5, v)}, not ${fall(v)}`)
    assert.ok(made.ground(.5, v) < made.water(.5, v) - .3)
  }
  assert.equal(made.ground(.56, .4), fall(.4) + hump(.56, .4), 'the land stays')
})

test('a river without hills, a waterfall and land without water stay as they are', () => {
  assert.equal(levelWater((u, v) => fall(v), river, wide, deep), undefined)
  assert.equal(levelWater((u, v) => v < .5 ? 80 : 50, river, wide, deep), undefined)
  assert.equal(levelWater(() => 5, undefined, wide, deep), undefined)
})

test('two tiles agree along the edge between them', () => {
  // The roofs stand along one bank.
  const height = (u, v) => 50 + 9 * Math.exp(-(((v - 1) * deep / 200) ** 2)) * Math.max(0, Math.min(1, (.505 - u) * 100))
  const north = levelWater(height, river, wide, deep), south = levelWater((u, v) => height(u, v + 1), river, wide, deep)
  for (const u of [.47, .49, .5, .51]) for (const kind of ['water', 'ground']) assert.ok(Math.abs(north[kind](u, 1) - south[kind](u, 0)) < .01)
})

test('what stands up goes, and steps and slopes stay', () => {
  const line = Array.from({ length: 60 }, (_, i) => i < 30 ? 20 : 5), bump = line.map((value, i) => value + (i > 10 && i < 15 ? 8 : 0))
  assert.deepEqual([...opened(bump, 60, 1, 6)], line)
})

test('a street along the quay lifts no bank out of the river', () => {
  const made = levelWater((u, v) => fall(v) + hump(u, v), river, wide, deep), quay = { half: 5, line: [[58, -900], [58, 900]] }
  const { grid, size } = gradedGround(made.ground, [quay], wide, deep, made.isBed), at = (u, v) => grid[Math.round(v * 256 + .5) * size + Math.round(u * 256 + .5)]
  assert.equal(size, 258)
  for (const v of [.3, .4, .45]) for (const u of [.5, .515]) assert.ok(at(u, v) < made.water(u, v) - .3)
})
