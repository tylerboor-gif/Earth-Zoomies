import test from 'node:test'
import assert from 'node:assert/strict'
import { PictureLadder } from '../src/picture-ladder.js'

const play = (ladder, seconds, dt, busy = true) => {
  for (let t = 0; t < seconds; t += dt) ladder.frame(dt, busy)
  return ladder.current
}

test('a slow computer gives up effects and then resolution, and gets them back when it keeps up', () => {
  const ladder = new PictureLadder(2)
  const slow = play(ladder, 25, 1 / 25)
  assert.equal(slow.scale, .64)
  assert.equal(slow.rich, 0)
  const back = play(ladder, 30, 1 / 60, false)
  assert.equal(back.scale, .98)
  assert.equal(back.rich, 0)
  assert.equal(play(ladder, 6, 1 / 60).rich, 1)
})

test('effects go before the picture loses sharpness', () => {
  const ladder = new PictureLadder(2)
  assert.equal(play(ladder, 13, 1 / 60).rich, 2)
  const step = play(ladder, 1.3, 1 / 25)
  assert.equal(step.rich, 0)
  assert.equal(step.scale, .98)
})

test('spare power buys clouds, beams and smooth edges, but only once it is proven near the ground', () => {
  const ladder = new PictureLadder(2)
  assert.equal(play(ladder, 60, 1 / 60, false).rich, 0)
  assert.equal(play(ladder, 6, 1 / 60).rich, 1)
  const best = play(ladder, 60, 1 / 60)
  assert.deepEqual([best.scale, best.samples, best.rich], [1.5, 4, 3])
  const plain = play(new PictureLadder(1), 90, 1 / 60)
  assert.deepEqual([plain.scale, plain.samples, plain.rich], [.98, 4, 3])
})

test('extras that clearly slow the game all go within a second, and stay away for a while', () => {
  const ladder = new PictureLadder(2)
  play(ladder, 90, 1 / 60)
  const after = play(ladder, 1.3, 1 / 30)
  assert.deepEqual([after.scale, after.samples, after.rich], [.98, 1, 0])
  assert.equal(play(ladder, 50, 1 / 60).rich, 0)
  assert.equal(play(ladder, 60, 1 / 60).samples, 4)
})

test('an extra that is only a little too much goes alone', () => {
  const ladder = new PictureLadder(1)
  play(ladder, 90, 1 / 60)
  const after = play(ladder, .7, 1 / 45)
  assert.deepEqual([after.samples, after.rich], [1, 3])
  assert.deepEqual([play(ladder, 40, 1 / 60).samples], [1])
})
