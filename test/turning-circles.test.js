import assert from 'node:assert/strict'
import test from 'node:test'
import { circleAt, circleCurb, turningCircles } from '../src/city/turning-circles.js'

const house = ([x, y], size = 6) => ({ ring: [[x - size, y - size], [x + size, y - size], [x + size, y + size], [x - size, y + size]], area: size * size * 4 })
const around = (far, degrees) => degrees.map(angle => house([Math.cos(angle * Math.PI / 180) * far, Math.sin(angle * Math.PI / 180) * far]))

test('homes around the end of a street stand around a turning circle', () => {
  // The street comes from the west.
  const end = { p: [0, 0], back: [-50, 0] }
  assert.equal(circleAt(end, around(32, [120, 60, 0, 300, 240])), 12)
  assert.ok(circleAt(end, around(23, [120, 60, 0, 300, 240])) < 12)
  // A street that just stops, one among houses close by, and one that is older than such circles.
  assert.equal(circleAt(end, around(32, [150, 210])), undefined)
  assert.equal(circleAt(end, around(17, [120, 60, 0, 300, 240])), undefined)
  assert.equal(circleAt(end, around(32, [120, 60, 0, 300, 240]).map(home => ({ ...home, year: 1928 }))), undefined)
})

test('only real ends of streets count', () => {
  const layer = (...lines) => ({ extent: 4096, length: lines.length, feature: i => ({ type: 2, properties: { class: lines[i][0] }, loadGeometry: () => [lines[i].slice(1).map(([x, y]) => ({ x, y }))] }) })
  const place = (u, v) => [(u - .5) * 2000, (.5 - v) * 2000], homes = around(32, [150, 120, 60, 0, 300, 240, 210]), street = ['minor', [1000, 2048], [2048, 2048]]
  const [circle] = turningCircles(layer(street), place, homes)
  assert.deepEqual(circle.p, [0, 0])
  assert.equal(turningCircles(layer(street, ['minor', [2048, 2048], [2048, 3000]]), place, homes).length, 0)
  assert.equal(turningCircles(layer(street, ['minor', [2048, 1000], [2048, 3000]]), place, homes).length, 0)
  assert.equal(turningCircles(layer(street, ['path', [2048, 2048], [2048, 3000]]), place, homes).length, 1)
})

test('the curb of a circle runs from one side of its street to the other', () => {
  const { ring, out, mouth } = circleCurb({ p: [0, 0], r: 12 }, { way: [1, 0], half: 4, clear: 30 })
  assert.ok(Math.hypot(ring[0][0] - mouth, ring[0][1] - 4) < .01 && Math.hypot(ring.at(-1)[0] - mouth, ring.at(-1)[1] + 4) < .5)
  assert.ok(ring.every(([x, y]) => Math.hypot(x, y) > 11.99))
  // Always the same way around, each normal away from the street.
  ring.slice(1).forEach(([x, y], k) => assert.ok(ring[k][0] * y - ring[k][1] * x > 0))
  out.forEach(([x, y], k) => assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-9 && (ring[k][0] < mouth * .6 ? x * ring[k][0] + y * ring[k][1] > 0 : y * ring[k][1] > 0)))
})

test('a drive runs straight into the circle, or not at all where it would miss it', async () => {
  const { straightTo } = await import('../src/facts/drives.js'), road = { at: [0, -8], half: 4, round: { p: [0, 0], r: 12 } }
  const end = straightTo(road, [0, -30], [3, -25], [0, 1])
  assert.ok(Math.abs(Math.hypot(...end) - 12) < .01 && end[0] === 3)
  assert.equal(straightTo(road, [0, -30], [11, -25], [0, 1]), undefined)
})
