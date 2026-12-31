import assert from 'node:assert/strict'
import test from 'node:test'
import { apart, stepBack, stepped } from '../place/twins.js'

const box = (x0, y0, x1, y1, roof) => ({ metres: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]], floor: 0, bottom: 0, roof })
const wallOf = ({ metres: [ring], roof }, i) => { const [a, b] = [ring[i], ring[(i + 1) % 4]]; return { corners: [[...a, 0], [...b, 0], [...b, roof], [...a, roof]].map(p => ({ p })) } }

test('the wall of a wing steps back from that of its tower', () => {
  const tower = box(0, 0, 20, 20, 90), wing = box(0, .02, 40, 30, 20)
  stepBack([wing, tower])
  assert.equal(tower.steps, undefined)
  assert.ok(Math.abs(stepped(wallOf(wing, 0), wing).corners[0].p[1] - .06) < 1e-6)
  assert.equal(stepped(wallOf(wing, 1), wing).corners[0].p[0], 40)
})

test('neighbours wall to wall stay where they are', () => {
  const left = box(0, 0, 10, 12, 9), right = box(10, 0, 20, 12, 12)
  stepBack([left, right])
  assert.equal(left.steps, undefined)
  assert.equal(right.steps, undefined)
})

test('of two equal walls only one moves, whichever way the outlines turn', () => {
  const one = box(0, 0, 10, 12, 9), two = box(2, 0, 8, 12, 9)
  two.metres[0].reverse()
  stepBack([one, two])
  assert.equal(one.steps, undefined)
  assert.equal(two.steps.length, 2)
})

test('a foot steps back from the tower on it', () => {
  const tower = { ...wallOf(box(0, 0, 20, 20, 90), 0), kind: 19 }, foot = { ...wallOf(box(-5, 0, 30, 20, 20), 0), kind: 19 }, side = { ...wallOf(box(-5, 0, 30, 20, 20), 1), kind: 19 }
  const [a, b, c] = apart([foot, tower, side])
  assert.ok(a.corners.every(({ p }) => Math.abs(p[1] - .06) < 1e-9))
  assert.equal(b, tower)
  assert.equal(c, side)
})
