import test from 'node:test'
import assert from 'node:assert/strict'
import { levelTile } from '../src/level-ground.js'

const zoom = 13, tiles = 2 ** zoom
const pixel = (lat, lon) => {
  const y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * tiles, x = (lon + 180) / 360 * tiles
  return { x: Math.floor(x), y: Math.floor(y), at: Math.floor((y % 1) * 256) * 256 + Math.floor((x % 1) * 256) }
}

test('the plaza under Cloud Gate is level, and the hills around it are left alone', () => {
  const gate = pixel(41.88265, -87.6233)
  const slope = () => Float32Array.from({ length: 65536 }, (_, i) => 170 + i % 256 * .08)
  const before = slope(), heights = levelTile(slope(), zoom, gate.x, gate.y)
  for (const [lat, lon] of [[41.88265, -87.6233], [41.8828, -87.6230], [41.8825, -87.6235]]) {
    assert.ok(Math.abs(heights[pixel(lat, lon).at] - 178.9) < .01)
  }
  const changed = heights.filter((height, i) => height !== before[i]).length
  assert.ok(changed > 20 && changed < 200)
  assert.deepEqual(levelTile(slope(), zoom, gate.x + 1, gate.y + 1), slope())
})
