import assert from 'node:assert/strict'
import test from 'node:test'
import { boxOf, onDrive, unmapped } from '../src/facts/unmapped.js'

/** A lawn as a scan sees it, with what stands on it: [x, y] to its height, or nothing where it isn't. */
function scanOf(heightAt) {
  const east = [], north = [], kind = [], above = []
  let seed = 11
  const luck = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let i = 0; i < 32000; i++) {
    const x = luck() * 80 - 40, y = luck() * 80 - 40, z = heightAt(x, y, luck)
    east.push(x); north.push(y); kind.push(z === undefined ? 2 : 1); above.push(z ?? luck() * .05)
  }
  return [{ east: Float32Array.from(east), north: Float32Array.from(north), kind: Uint8Array.from(kind) }, Float32Array.from(above)]
}
const turned = (x, y, angle) => [x * Math.cos(angle) + y * Math.sin(angle), y * Math.cos(angle) - x * Math.sin(angle)]
const shed = (wide, deep, eave, pitch) => (x, y, luck) => { const [u, v] = turned(x - 10, y - 8, .4); return Math.abs(u) < wide / 2 && Math.abs(v) < deep / 2 ? eave + (deep / 2 - Math.abs(v)) * pitch + luck() * .04 : undefined }
const house = [[-20, -10], [-6, -10], [-6, 0], [-20, 0]]

test('finds a shed behind a house, where it stands and how it is turned', () => {
  const found = unmapped(...scanOf(shed(4, 3, 2, .5)), [house], [], 40)
  assert.equal(found.length, 1)
  const [{ ring, tall, low }] = found, x = (ring[0][0] + ring[2][0]) / 2, y = (ring[0][1] + ring[2][1]) / 2
  assert.ok(Math.hypot(x - 10, y - 8) < .4, `${x}, ${y}`)
  assert.ok(tall > 2.5 && tall < 2.9 && low > 1.95 && low < 2.3)
  const sides = [0, 1].map(k => Math.hypot(ring[k + 1][0] - ring[k][0], ring[k + 1][1] - ring[k][1])).sort()
  assert.ok(Math.abs(sides[0] - 3) < .5 && Math.abs(sides[1] - 4) < .5, sides.join())
})

test('a bush, a van and a house of the map are no sheds', () => {
  const bush = (x, y, luck) => { const away = Math.hypot(x - 10, y - 8); return away < 2 ? Math.sqrt(4 - away * away) * (.9 + luck() * .5) + .6 : undefined }
  assert.equal(unmapped(...scanOf(bush), [house], [], 40).length, 0)
  const van = (x, y) => { const [u, v] = turned(x - 10, y - 8, .4); return Math.abs(u) < 2.6 && Math.abs(v) < 1 ? 2.1 : undefined }
  assert.equal(unmapped(...scanOf(van), [house], [], 40).length, 0)
  const own = (x, y) => x > -20 && x < -6 && y > -10 && y < 0 ? 3.5 : undefined
  assert.equal(unmapped(...scanOf(own), [house], [], 40).length, 0)
})

test('the smallest box lies along the walls', () => {
  const points = Array.from({ length: 400 }, (_, i) => { const [x, y] = [i % 20 / 19 * 6, Math.floor(i / 20) / 19 * 3]; return turned(x, y, -.5) }), { angle, r } = boxOf(points)
  assert.ok(Math.abs(Math.sin((angle - .5) * 2)) < .1)
  assert.ok((r[2] - r[0]) * (r[3] - r[1]) < 19)
})

test('a van on a drive is no shed, but the garage at its end is one, and so is a shed in the yard', () => {
  const box = (x, y, wide, deep) => [[x - wide / 2, y - deep / 2], [x + wide / 2, y - deep / 2], [x + wide / 2, y + deep / 2], [x - wide / 2, y + deep / 2]]
  // The drive leads from the house to the south, and another one turns.
  const lines = [{ points: [[0, 0], [0, -18]], half: 1.5 }, { points: [[30, 0], [30, -10], [45, -10]], half: 1.5 }]
  assert.ok(onDrive(box(.6, -9, 2.4, 6), lines))
  assert.ok(onDrive(box(40, -10.5, 6, 2.4), lines))
  assert.ok(!onDrive(box(0, 2, 3.4, 6), lines))
  assert.ok(!onDrive(box(0, 1.5, 3.4, 6), lines))
  assert.ok(!onDrive(box(4, -9, 2.4, 3), lines))
  assert.ok(!onDrive(box(0, -9, 6.5, 7), lines))
})
