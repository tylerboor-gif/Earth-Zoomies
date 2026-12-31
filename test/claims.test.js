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

test('a mesh loses what lies on claimed land, and nothing else', () => {
  setClaims([box(.4, .4, .6, .6, true)])
  const holds = claimed({ x, y, wide, deep, ground: true }), whole = square(400), left = without(whole, holds), hole = .2 * wide * .2 * deep
  assert.ok(Math.abs(areaOf(whole) - areaOf(left) - hole) < hole * .01, `${areaOf(whole) - areaOf(left)} of ${hole}`)
  assert.equal(left.sections[0].count, left.indices.length)
  assert.ok(left.more.every(value => value === 33333) && left.colour.every(value => value === 37), 'packed numbers stay exact')
  for (let i = 0; i < left.position.length / 3; i++) assert.ok(Math.abs(left.uv[i * 2] - (left.position[i * 3] / 800 + .5)) < 1e-4)
  assert.ok(left.indices.length < 60000, `${left.indices.length / 3} triangles`)
  assert.equal(without(square(100), holds).indices.length, 0)
  assert.equal(without(whole, undefined), whole)
  assert.deepEqual([...rowsWithout([1, 0, 0, 1, 600, 0], 3, holds)], [1, 600, 0])
  setClaims([])
})
