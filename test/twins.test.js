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

test('a scanned dome of thousands of walls is held apart within a second, each lap where it lies', () => {
  const walls = [], ring = (radius, turn, top) => {
    const at = k => [Math.cos((k + turn) / 720 * 2 * Math.PI) * radius, Math.sin((k + turn) / 720 * 2 * Math.PI) * radius]
    for (let k = 0; k < 720; k++) walls.push({ kind: 19, corners: [[...at(k), 0], [...at(k + 1), 0], [...at(k + 1), top], [...at(k), top]].map(p => ({ p })) })
  }
  for (let lap = 0; lap < 5; lap++) ring(60 + lap * 2, 0, 30)
  // Two on the same line, once over: the later one moves.
  const [first] = walls, twin = { kind: 19, corners: first.corners.map(({ p }) => ({ p: [...p] })) }
  walls.push(twin)
  const began = performance.now(), drawn = apart(walls)
  assert.ok(performance.now() - began < 1000)
  assert.deepEqual(drawn.map((wall, i) => wall === walls[i] ? -1 : i).filter(i => i >= 0), [3600])
})
