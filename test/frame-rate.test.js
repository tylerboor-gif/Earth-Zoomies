import assert from 'node:assert/strict'
import test from 'node:test'
import { frameFigures } from '../src/frame-rate.js'

test('the frame rate line counts frames and keeps the slow ones apart', () => {
  const { rate, slow, longest } = frameFigures([...Array(196).fill(.016), ...Array(3).fill(.05), .2])
  assert.ok(Math.abs(rate - 200 / (196 * .016 + .35)) < .01)
  assert.equal(Math.round(slow), 50)
  assert.equal(Math.round(longest), 200)
  assert.deepEqual(frameFigures([]), { rate: 0, slow: 0, longest: 0 })
})
