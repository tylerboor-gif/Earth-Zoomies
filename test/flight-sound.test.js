import assert from 'node:assert/strict'
import test from 'node:test'
import { RECIPES, windLoop } from '../src/flyer/flight-sound.js'

const RATE = 22050

test('the wind repeats without a step at the loop point', () => {
  for (let round = 0; round < 5; round++) {
    const loop = windLoop(RATE, 2, .5)
    let largest = 0
    for (let index = 1; index < loop.length; index++) largest = Math.max(largest, Math.abs(loop[index] - loop[index - 1]))
    assert.ok(Math.abs(loop[0] - loop.at(-1)) <= largest * 1.1)
  }
})

test('every single sound starts and ends in silence and stays in range', () => {
  for (const [name, make] of Object.entries(RECIPES)) {
    if (make === windLoop) continue
    const samples = make(RATE)
    assert.ok(Math.abs(samples[0]) < .02, `${name} starts with a click`)
    assert.ok(Math.abs(samples.at(-1)) < .01, `${name} is cut off`)
    assert.ok(samples.every(value => Math.abs(value) <= 1), `${name} is out of range`)
  }
})
