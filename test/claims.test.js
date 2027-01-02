import assert from 'node:assert/strict'
import test from 'node:test'
import { claimed, rowsWithout, setClaims, without } from '../place/claims.js'

const x = 4350, y = 6300, across = 2 ** 14, wide = 1900, deep = 1902
const lonOf = u => u / across * 360 - 180, latOf = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / across))) * 180 / Math.PI
const box = (u0, v0, u1, v1, ground) => ({ ground, corners: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [lonOf(x + u), latOf(y + v)]) })
const areaOf = ({ position: p, indices }) => {
  let sum = 0
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => indices[i + k] * 3)
    sum += ((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])) / 2
  }
  return sum
}
const square = size => ({
  position: new Float32Array([-size, -size, 5, size, -size, 5, size, size, 5, -size, size, 5]), uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), more: new Float32Array(8).fill(33333),
  normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), colour: new Uint8Array(16).fill(37), indices: new Uint32Array([0, 1, 2, 0, 2, 3]), sections: [{ slot: 21, first: 0, count: 6 }],
})

test('claimed land is found by its corners, and only where it lies', () => {
  setClaims([box(.5, .25, 1.5, .5, false)])
  const holds = claimed({ x, y, wide, deep })
  assert.equal(holds(100, 300), true)
  assert.equal(holds(-100, 300), false)
  assert.equal(holds(100, -300), false)
  assert.equal(claimed({ x: x - 1, y, wide, deep }), undefined)
  assert.equal(claimed({ x: x + 1, y, wide, deep })(-900, 300), true)
  assert.equal(claimed({ x, y, wide, deep, ground: true }), undefined, 'its ground stays ours')
})

test('only tiles at a claim that has changed are touched', () => {
  setClaims([])
  const left = box(.1, .1, .4, .4, true), right = box(.6, .1, .97, .4, true), at = (i, j) => ({ x: x + i, y: y + j })
  const first = setClaims([left, right])
  assert.equal(first(at(0, 0)), true)
  assert.equal(first(at(1, 0)), true, 'the ground bends beyond the border')
  assert.equal(first(at(-1, 0)), false)
  assert.equal(first(at(0, 1)), false)
  assert.equal(setClaims([right, left].map(one => structuredClone(one)))(at(0, 0)), false, 'the same claims change nothing')
  const second = setClaims([left])
  assert.equal(second(at(1, 0)), true)
  assert.equal(setClaims([{ ...left, edge: [[...left.corners[0], 300], [...left.corners[1], 301]] }])(at(0, 0)), true, 'another edge bends the ground another way')
  assert.equal(setClaims([])(at(1, 0)), false)
})

test('a mesh loses what lies on claimed land, and nothing else', () => {
  setClaims([box(.4, .4, .6, .6, true)])
  const holds = claimed({ x, y, wide, deep, ground: true }), whole = square(400), left = without(whole, holds), hole = .2 * wide * .2 * deep
  assert.ok(Math.abs(areaOf(whole) - areaOf(left) - hole) < hole * 1e-4, `${areaOf(whole) - areaOf(left)} of ${hole}`)
  assert.equal(left.sections[0].count, left.indices.length)
  assert.ok(left.more.every(value => value === 33333) && left.colour.every(value => value === 37), 'packed numbers stay exact')
  for (let i = 0; i < left.position.length / 3; i++) assert.ok(Math.abs(left.uv[i * 2] - (left.position[i * 3] / 800 + .5)) < 1e-4)
  assert.ok(left.indices.length < 60000, `${left.indices.length / 3} triangles`)
  assert.equal(without(square(100), holds).indices.length, 0)
  assert.equal(without(whole, undefined), whole)
  assert.deepEqual([...rowsWithout([1, 0, 0, 1, 600, 0], 3, holds)], [1, 600, 0])
  const line = [...Array(600).keys()].find(east => !holds(east, 0))
  assert.equal(rowsWithout([1, line + 2, 0], 3, holds).length, 3, 'two metres beside it there is room')
  assert.equal(rowsWithout([1, line + 2, 0], 3, holds, 5).length, 0, 'but not for what needs five')
  setClaims([])
})

test('claimed land ends in a straight line, without notches', () => {
  setClaims([box(.4, .4, .6, .6, true)])
  const holds = claimed({ x, y, wide, deep, ground: true }), { position, indices } = without(square(400), holds), border = .1 * wide
  let nearest = Infinity
  for (const i of indices) {
    const [east, north] = [position[i * 3], position[i * 3 + 1]]
    if (Math.abs(north) < 150) nearest = Math.min(nearest, Math.abs(east)), assert.ok(Math.abs(east) > border - .02, `${east} lies on claimed land`)
  }
  assert.ok(nearest < border + .02)
  // Along the border every metre has a corner right on it.
  const on = [...indices].map(i => [position[i * 3], position[i * 3 + 1]]).filter(([east, north]) => Math.abs(east - border) < .02 && Math.abs(north) < 150).map(([, north]) => north).sort((a, b) => a - b)
  assert.ok(on.length > 100 && on.every((north, i) => !i || north - on[i - 1] < 2.2), 'the border is whole')

  // With a depth, the ground goes down there, so that nobody looks below it from the other side.
  const walled = without(square(400), holds, 3), at = i => walled.position.slice(i * 3, i * 3 + 3)
  let wall = 0
  for (let i = 0; i < walled.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => at(walled.indices[i + k])), u = b.map((value, k) => value - a[k]), v = c.map((value, k) => value - a[k])
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], middle = [0, 1].map(k => (a[k] + b[k] + c[k]) / 3)
    if (Math.abs(normal[2]) > 1e-3) continue
    wall += Math.hypot(...normal) / 2
    assert.ok(normal[0] * middle[0] + normal[1] * middle[1] < 0, 'it faces the claimed land')
  }
  const around = 2 * (.2 * wide + .2 * deep)
  assert.ok(Math.abs(wall - around * 3) < around * .03, `${wall} of ${around * 3}`)
  assert.equal(walled.sections[0].count, walled.indices.length)
  setClaims([])
})
