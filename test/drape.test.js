import assert from 'node:assert/strict'
import test from 'node:test'
import { drape } from '../place/drape.js'

test('a street over the brow of a hill stays above the ground', () => {
  const size = 6, wide = 120, grid = Float32Array.from({ length: size * size }, (_, k) => 10 - Math.abs(k % size - 2) * 3 - Math.abs(Math.floor(k / size) - 3) * 2)
  const height = (x, y) => {
    const u = (x / wide + .5) * 4 + .5, v = (.5 - y / wide) * 4 + .5, i = Math.min(4, Math.floor(u)), j = Math.min(4, Math.floor(v)), tx = u - i, ty = v - j, [nw, ne, sw, se] = [0, 1, size, size + 1].map(step => grid[j * size + i + step])
    return ty > tx ? nw + (sw - nw) * ty + (se - sw) * tx : nw + (ne - nw) * tx + (se - ne) * ty
  }
  const corners = [[-55, -10], [50, 5], [50, 13], [-55, -2]], position = new Float32Array(corners.flatMap(([x, y]) => [x, y, height(x, y) + .12]))
  const mesh = { position, uv: new Float32Array(corners.flat()), more: new Float32Array(8).fill(300), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), colour: new Uint8Array(16).fill(37), indices: new Uint32Array([0, 1, 2, 0, 2, 3]), sections: [{ slot: 5, first: 0, count: 6 }] }
  const made = drape(mesh, grid, size, wide, wide)
  assert.equal(made.sections[0].count, made.indices.length)
  assert.ok(made.indices.length > 30)
  let area = 0
  for (let k = 0; k < made.indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map(n => made.position.subarray(made.indices[k + n] * 3, made.indices[k + n] * 3 + 3)), size = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    assert.ok(size > -.001, 'seen from above')
    area += size / 2
    const middle = [0, 1, 2].map(axis => (a[axis] + b[axis] + c[axis]) / 3)
    assert.ok(Math.abs(middle[2] - height(middle[0], middle[1]) - .12) < .002)
  }
  assert.ok(Math.abs(area - 105 * 8) < .1)
  assert.ok(made.more.every(value => Math.abs(value - 300) < .001) && made.colour.every(value => value === 37))
  assert.ok(made.uv.every((value, k) => Math.abs(value - made.position[(k >> 1) * 3 + k % 2]) < .001))
})
