import assert from 'node:assert/strict'
import test from 'node:test'
import { claimed, setClaims, without } from '../place/claims.js'
import { edgeNear } from '../place/edge.js'
import { groundAt } from '../place/paths.js'

const x = 4350, y = 6300, across = 2 ** 14, wide = 1900, deep = 1902, area = { x, y, wide, deep }, CELLS = 64, SIZE = CELLS + 2
const lonOf = u => u / across * 360 - 180, latOf = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / across))) * 180 / Math.PI
const hill = (u, v) => 300 + 12 * Math.sin(u * 9) * Math.cos(v * 7), theirs = (u, v) => hill(u, v) - .5 + .2 * Math.sin(u * 200) * Math.cos(v * 190)
const ring = [[.4, .4], [.6, .42], [.62, .6], [.41, .58]]
const edge = [...ring, ring[0]].slice(1).flatMap((end, i) => { const from = ring[i]; return Array.from({ length: 48 }, (_, k) => from.map((value, n) => value + (end[n] - value) * k / 48)) })
const told = line => line.map(([u, v]) => [lonOf(x + u), latOf(y + v), theirs(u, v)])
const gridOf = sample => Float32Array.from({ length: SIZE * SIZE }, (_, k) => sample((k % SIZE - .5) / CELLS, (Math.floor(k / SIZE) - .5) / CELLS))
function sheet(grid) {
  const position = [], indices = []
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) position.push(((i - .5) / CELLS - .5) * wide, (.5 - (j - .5) / CELLS) * deep, grid[j * SIZE + i])
  for (let j = 0; j < SIZE - 1; j++) for (let i = 0; i < SIZE - 1; i++) { const a = j * SIZE + i; indices.push(a, a + SIZE, a + SIZE + 1, a, a + SIZE + 1, a + 1) }
  return { position: new Float32Array(position), indices: new Uint32Array(indices), sections: [{ slot: 1, first: 0, count: indices.length }] }
}

test('our ground ends at the height that the other side tells', () => {
  setClaims([{ corners: ring.map(([u, v]) => [lonOf(x + u), latOf(y + v)]), ground: true, edge: told([...edge, edge[0]]) }])
  const near = edgeNear(area), bent = near.bend(hill), grid = gridOf(bent), heightAt = groundAt(grid, SIZE, wide, deep), fine = near.refine(sheet(grid)), made = near.join(without(fine, claimed({ ...area, ground: true }), 4), heightAt)
  const line = [...edge, edge[0]].map(([u, v]) => [(u - .5) * wide, (.5 - v) * deep, theirs(u, v)])
  let found = 0, worst = 0
  for (let i = 0; i < made.position.length; i += 3) {
    const [px, py, up] = made.position.slice(i, i + 3)
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]], p = b[0] - a[0], q = b[1] - a[1], t = ((px - a[0]) * p + (py - a[1]) * q) / (p * p + q * q)
      if (t < 0 || t > 1 || Math.hypot(a[0] + p * t - px, a[1] + q * t - py) > .005) continue
      const off = Math.abs(a[2] + (b[2] - a[2]) * t - up)
      if (off < 2) found++, worst = Math.max(worst, off)
    }
  }
  assert.ok(found > 400, `${found} corners on the line`)
  assert.ok(worst < .02, `${worst} m off`)
  assert.ok(Math.abs(bent(.1, .1) - hill(.1, .1)) < 1e-9, 'far away nothing moves')
  // No cracks: each edge inside the ground is shared by two triangles.
  const seen = new Map(), { indices } = fine
  for (let i = 0; i < indices.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]].map(pair => pair.map(k => indices[i + k]))) seen.set(`${a}/${b}`, (seen.get(`${a}/${b}`) ?? 0) + 1)
  const open = [...seen.keys()].filter(key => !seen.has(key.split('/').reverse().join('/')))
  assert.equal(open.length, (SIZE - 1) * 4)
  assert.ok(indices.length / 3 < 60000, `${indices.length / 3} triangles`)
  setClaims([])
})

test('two tiles agree at the border they share, and a claim without an edge changes nothing', () => {
  const shift = .5, moved = edge.map(([u, v]) => [u + shift, v])
  setClaims([{ corners: ring.map(([u, v]) => [lonOf(x + u + shift), latOf(y + v)]), ground: true, edge: told(moved) }])
  const west = edgeNear(area).bend(hill), east = edgeNear({ ...area, x: x + 1 }).bend((u, v) => hill(u + 1, v))
  let most = 0
  for (let v = 0; v <= 1; v += .01) assert.ok(Math.abs(west(1, v) - east(0, v)) < .002), most = Math.max(most, Math.abs(west(1, v) - hill(1, v)))
  assert.ok(most > .2)
  setClaims([{ corners: ring.map(([u, v]) => [lonOf(x + u), latOf(y + v)]), ground: true }])
  assert.equal(edgeNear(area), undefined)
  setClaims([])
})
