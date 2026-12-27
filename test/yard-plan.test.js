import assert from 'node:assert/strict'
import test from 'node:test'
import { calmLawns, layOut } from '../src/yards/plan.js'
import { GROUND } from '../src/yards/yard-map.js'

// A house of 12 by 10 m, 12 m from a street along the south, at two pixels a metre.
const metre = 2, width = 120, height = 120, w = 60, h = 60
const ring = [[48, 40], [72, 40], [72, 60], [48, 60]]
const filled = (size, value) => new Uint8ClampedArray(size).fill(value)

function lot() {
  const roads = new Uint8Array(width * height), paved = filled(width * height, 0), hard = filled(w * h * 4, 90)
  for (let i = 0; i < w * h; i++) hard[i * 4 + 3] = 0
  for (let y = 84; y < 100; y++) for (let x = 0; x < width; x++) roads[y * width + x] = paved[y * width + x] = 1
  for (let i = 0; i < paved.length; i++) if (roads[i]) paved[i] = 255
  return { roads, paved, hard, width, height, metre }
}

test('a pool behind the house and its deck outlive the drawn yard', () => {
  const map = lot()
  // Paved ground right behind the house, with water in the middle of it.
  for (let y = 24; y < 40; y++) for (let x = 48; x < 72; x++) map.paved[y * width + x] = 255
  const water = []
  for (let y = 15; y < 18; y++) for (let x = 27; x < 33; x++) {
    water.push((y * w + x) * 4 + 3)
    map.hard[water.at(-1)] = 255
  }
  const { planned } = layOut(map, [{ id: 'a', ring }], new Map(), [], 1.5)
  assert.equal(planned, 1)
  assert.ok(water.every(at => map.hard[at] === 255))
  assert.equal(map.paved[32 * width + 60], 255)
})

test('a dry lawn stays dry beside a green one, without its blotches', () => {
  const soft = filled(w * h * 4, 0), kind = new Uint8Array(width * height), lots = new Uint8Array(width * height).fill(1)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dry = x >= 30, spot = (x + y) % 2 ? 12 : -12, at = y * w + x
    soft.set(dry ? [150 + spot, 132 + spot, 92 + spot, 180] : [80 + spot, 110 + spot, 60 + spot, 0], at * 4)
    kind[y * 2 * width + x * 2] = dry ? GROUND.bare : GROUND.growing
  }
  calmLawns({ soft, kind, width, height, metre }, lots, GROUND)
  const green = (30 * w + 10) * 4, dry = (30 * w + 50) * 4
  assert.ok(soft[green + 1] > soft[green] + 20 && soft[green + 3] < 20)
  assert.ok(soft[dry] > soft[dry + 1] + 10 && soft[dry + 3] > 160)
  assert.ok(Math.abs(soft[dry] - soft[dry + 4]) < 10)
})
