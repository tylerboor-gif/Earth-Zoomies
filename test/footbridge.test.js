import test from 'node:test'
import assert from 'node:assert/strict'
import { deckRise, deckShape } from '../src/city/footbridge.js'

const steepest = (length, under) => {
  let most = 0
  for (let s = .1; s <= length; s += .1) most = Math.max(most, Math.abs(deckShape(s, length) - deckShape(s - .1, length)) * deckRise(length, under) / .1)
  return most
}

test('a short bridge over a stream is nearly flat', () => {
  for (const length of [5, 15, 40]) assert.ok(deckRise(length) < length * .02 && deckRise(length) <= .5)
})

test('no bridge is steeper than a ramp, and a long one clears the street below', () => {
  for (const length of [4, 15, 40, 120]) for (const under of [undefined, 0, 1]) assert.ok(steepest(length, under) < .23, `${length} m`)
  assert.ok(deckRise(80, 0) >= 4.5)
})

test('the deck starts and ends on the ground', () => {
  assert.equal(deckShape(0, 20), 0)
  assert.equal(deckShape(20, 20), 0)
  assert.equal(deckShape(10, 20), 1)
})
