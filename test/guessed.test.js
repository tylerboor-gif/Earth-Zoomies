import test from 'node:test'
import assert from 'node:assert/strict'
import { guessedForm, partsOf, withGuesses } from '../src/facts/guessed.js'
import { houseOf } from '../src/facts/house.js'

const turned = (ring, angle) => ring.map(([x, y]) => [x * Math.cos(angle) - y * Math.sin(angle) + 40, x * Math.sin(angle) + y * Math.cos(angle) - 70])
const sizeOf = ring => Math.abs(ring.reduce((sum, [a, b], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + a * q - p * b }, 0)) / 2
// Four homes in a row, each a step behind the one before, with a garage that juts out.
const row = [], back = []
for (let i = 0; i < 4; i++) {
  const x = i * 12, y = i * 2.9
  row.push([x, y], [x + 5.5, y], [x + 5.5, y - 5], [x + 11, y - 5], [x + 11, y + .9], [x + 12, y + .9])
  back.unshift([x + 12, y + 13], [x + 7, y + 13], [x + 7, y + 15.5], [x + 2, y + 15.5], [x + 2, y + 14], [x, y + 14])
}
const home = { key: 1, listed: true, facts: { home: true, floors: 2, year: 2004 }, metres: [turned([...row, ...back], .4)], rings: [[]], seed: .3 }

test('a row of homes with many corners gets gables instead of a flat roof', () => {
  const form = withGuesses([home], undefined)[1], { parts, angle } = form.blocks, [[x, y]] = home.metres[0]
  assert.ok(parts.length >= 3)
  const c = Math.cos(angle), s = Math.sin(angle), house = houseOf(parts, (u, v) => [x + u * c - v * s, y + u * s + v * c])
  assert.ok(Math.abs(sizeOf(house.ring) / sizeOf(home.metres[0]) - 1) < .15, `${sizeOf(house.ring)} of ${sizeOf(home.metres[0])}`)
  assert.ok(house.rise > 1.5 && house.rise < 6)
  assert.ok(form.eave > 5 && form.eave < 7.5)
})

test('simple houses, barns and what a scan has shaped are left alone', () => {
  const plain = { ...home, metres: [[[0, 0], [18, 0], [18, 11], [0, 11]]] }, seen = { eave: 3, blocks: { parts: [] } }
  assert.deepEqual(withGuesses([plain], undefined), {})
  assert.deepEqual(withGuesses([{ ...home, facts: { home: false } }], undefined), {})
  assert.deepEqual(withGuesses([{ ...home, roofShape: 'flat' }], undefined), {})
  assert.equal(withGuesses([home], { 1: seen })[1], seen)
  // The scan knew how high the walls are, but not the roof.
  assert.equal(withGuesses([home], { 1: { eave: 4.4, ridge: 7, wings: [] } })[1].eave, 4.4)
})

test('a wing that runs through the main block ends under its ridge', () => {
  const { rectangles } = partsOf([[0, 0], [30, 0], [30, 12], [20, 12], [20, 18], [12, 18], [12, 12], [0, 12]])
  assert.deepEqual(rectangles.map(r => r.map(value => Math.round(value) + 0)), [[0, 0, 30, 12], [12, 6, 20, 18]])
  assert.ok(guessedForm({ metres: [[[0, 0], [30, 0], [30, 12], [20, 12], [20, 18], [12, 18], [12, 12], [0, 12]]] }))
})

test('a small court in a home gets a roof, a large one stays open', () => {
  const court = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]], outer = [[0, 0], [24, 0], [24, 20], [0, 20]]
  const small = { ...home, metres: [outer, court(8, 8, 6)], rings: [[], []] }, large = { ...home, metres: [outer, court(5, 5, 11)], rings: [[], []] }
  withGuesses([small, large], undefined)
  assert.equal(small.metres.length, 1)
  assert.equal(small.rings.length, 1)
  assert.equal(large.metres.length, 2)
})
