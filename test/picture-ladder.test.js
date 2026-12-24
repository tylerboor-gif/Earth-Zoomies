import test from 'node:test'
import assert from 'node:assert/strict'
import { PictureLadder } from '../src/picture-ladder.js'

const play = (ladder, seconds, dt, busy = true) => {
  for (let t = 0; t < seconds; t += dt) ladder.frame(dt, busy)
  return ladder.current
}

test('a slow computer gives up resolution step by step, and gets it back when it keeps up', () => {
  const ladder = new PictureLadder(2)
  assert.equal(ladder.calm, false)
  assert.deepEqual(play(ladder, 20, 1 / 25), { scale: .64, samples: 1 })
  assert.equal(ladder.calm, false)
  assert.equal(play(ladder, 20, 1 / 60, false).scale, .98)
  assert.equal(ladder.calm, true)
})

test('spare power buys smooth edges, but only once it is proven near the ground', () => {
  const ladder = new PictureLadder(2)
  assert.equal(play(ladder, 60, 1 / 60, false).samples, 1)
  assert.deepEqual(play(ladder, 60, 1 / 60), { scale: 1.5, samples: 4 })
  assert.deepEqual(play(new PictureLadder(1), 60, 1 / 60), { scale: .98, samples: 4 })
})

test('extras that slow the game go within a second, and stay away for a while', () => {
  const ladder = new PictureLadder(2)
  play(ladder, 60, 1 / 60)
  assert.deepEqual(play(ladder, 1.3, 1 / 40), { scale: .98, samples: 1 })
  assert.equal(play(ladder, 50, 1 / 60).samples, 1)
  assert.equal(play(ladder, 30, 1 / 60).samples, 4)
})
