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

test('a street that lies deeper beyond the line: ours sinks to it there, and the land further away does not', () => {
  // The line runs east, with a street of 8 m in its middle, 12 cm below the lawns beside it. Points stand close at its kerbs only, as they come.
  const metres = [...Array.from({ length: 30 }, (_, i) => -240 + i * 8), -4.25, -4, 4, 4.25, ...Array.from({ length: 30 }, (_, i) => 8 + i * 8)], up = m => 300 + (Math.abs(m) <= 4 ? 0 : .12), at = (m, north = 0) => [lonOf(x + .5 + m / wide), latOf(y + .5 - north / deep)]
  const corners = [at(-240), at(240), at(240, -240), at(-240, -240)], tell = list => setClaims([{ corners, ground: true, edge: list }])
  tell(metres.map(m => [...at(m), up(m)]))
  const near = edgeNear(area), bent = near.bend(() => 299), heightAt = groundAt(gridOf(bent), SIZE, wide, deep), lift = .15
  const road = (east, north) => near.join({ position: new Float32Array([east, north, heightAt(east, north) + lift]) }, heightAt, true).position[2]
  const land = (east, north) => near.join({ position: new Float32Array([east, north, heightAt(east, north)]) }, heightAt).position[2]
  assert.ok(Math.abs(land(0, 0) - 300) < .01 && Math.abs(land(30, 0) - 300.12) < .01, `${land(0, 0)} ${land(30, 0)}`)
  assert.ok(Math.abs(road(0, 0) - 300.02) < .01, `the street ends at ${road(0, 0)}`)
  assert.ok(Math.abs(road(0, 12) - heightAt(0, 12) - lift) < .001, 'and keeps its height further away')
  for (let north = 0; north < 12; north++) assert.ok(road(0, north) > land(0, north) + .015, `the ground stays below it, ${north} m away`)
  const cars = new Float32Array([2, 0, 1, heightAt(0, 1) + lift, 0, 0, 0, 2, 0, 40, heightAt(0, 40) + lift, 0, 0, 0]), stood = near.stand(cars, 7, heightAt)
  assert.ok(Math.abs(stood[3] - road(0, 1)) < .001 && stood[10] === cars[10], 'a parked car stands on the street')
  assert.ok(cars[3] !== stood[3], 'and the list it came from is left alone')
  const middle = bent(.5, .5 - 25 / deep), beside = bent(.5 + 60 / wide, .5 - 25 / deep)
  assert.ok(Math.abs(middle - beside) < .1, `a valley of ${beside - middle} m`)
  setClaims([])
})

test('three corners in a row end too', () => {
  const at = m => [lonOf(x + .5 + m / wide), latOf(y + .5)]
  setClaims([{ corners: [at(-240), at(240), [at(240)[0], latOf(y + .7)], [at(-240)[0], latOf(y + .7)]], ground: true, edge: Array.from({ length: 61 }, (_, i) => [...at(-240 + i * 8), 300]) }])
  const row = [[-3, .7], [2.0255, -.55], [4.5383, -1.18]], thin = [[-100, 3], [90, 3], [88, 3.01]]
  const made = edgeNear(area).refine({ position: new Float32Array([...row, ...thin].flatMap(([a, b]) => [a, b, 300])), indices: new Uint32Array([0, 1, 2, 3, 4, 5]), sections: [{ slot: 1, first: 0, count: 6 }] })
  assert.ok(made.indices.length / 3 > 50 && made.indices.length / 3 < 1000, `${made.indices.length / 3} triangles`)
  setClaims([])
})

test('thin triangles that only just touch a corner of the border end as well', () => {
  const at = (east, north) => [lonOf(x + .5 + east / wide), latOf(y + .5 - north / deep)], corners = [[0, 0], [-240, -240], [240, -240]].map(corner => at(...corner))
  setClaims([{ corners, ground: true, edge: [...Array.from({ length: 30 }, (_, i) => [...at(-240 + i * 8, -240 + i * 8), 300]), [...at(0, 0), 300], ...Array.from({ length: 30 }, (_, i) => [...at(8 + i * 8, -8 - i * 8), 300])] }])
  const near = edgeNear(area), position = [], indices = []
  let seed = 7
  const any = (low, high) => low + (high - low) * ((seed = seed * 48271 % 2147483647) / 2147483647)
  for (let i = 0; i < 20000; i++) {
    // One long side that passes the corner at the distance from which on sides are split, and the third corner of the triangle a hair beside it.
    const turn = any(-.5, .5), back = any(3, 30), ahead = any(3, 30), t = any(-back, ahead), low = any(11.9, 12.1), spot = (along, up) => [along * Math.cos(turn) - up * Math.sin(turn), along * Math.sin(turn) + up * Math.cos(turn)]
    for (const [east, north] of [spot(-back, low), spot(ahead, low), spot(t, low + any(-.01, .01))]) indices.push(position.push(east, north, 300) / 3 - 1)
  }
  const made = near.refine({ position: new Float32Array(position), indices: new Uint32Array(indices), sections: [{ slot: 1, first: 0, count: indices.length }] })
  assert.ok(made.indices.length / 3 < 20000 * 40, `${made.indices.length / 3} triangles`)
  setClaims([])
})

test('the ground stays below a street that bends to other kerbs', () => {
  setClaims([{ corners: [[.5, .5], [.9, .5], [.9, .9], [.5, .9]].map(([u, v]) => [lonOf(x + u), latOf(y + v)]), ground: true, edge: Array.from({ length: 400 }, (_, i) => [lonOf(x + .5), latOf(y + .5 + i * .001), 300 + (i % 7 < 3 ? .15 : 0)]) }])
  const near = edgeNear(area), level = () => 300, heightAt = groundAt(gridOf(level), SIZE, wide, deep)
  const plate = (up, step, shift) => {
    const position = [], indices = [], wideness = 20 / step, rows = 200 / step
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= wideness; i++) position.push(-20 + i * step, -250 + j * step + shift, 300 + up)
    for (let j = 0; j < rows; j++) for (let i = 0; i < wideness; i++) { const a = j * (wideness + 1) + i, b = a + wideness + 1; indices.push(a, a + 1, b + 1, a, b + 1, b) }
    return { position: new Float32Array(position), indices: new Uint32Array(indices), sections: [{ slot: 1, first: 0, count: indices.length }] }
  }
  const heights = ({ position, indices }, e, n) => {
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => [0, 1, 2].map(m => position[indices[i + k] * 3 + m])), det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
      const u = ((b[1] - c[1]) * (e - c[0]) + (c[0] - b[0]) * (n - c[1])) / det, v = ((c[1] - a[1]) * (e - c[0]) + (a[0] - c[0]) * (n - c[1])) / det
      if (u >= 0 && v >= 0 && u + v <= 1) return u * a[2] + v * b[2] + (1 - u - v) * c[2]
    }
  }
  const street = near.join(plate(.04, 4, 0), heightAt, true), ground = near.join(plate(0, 5, 0), heightAt)
  const above = () => { let most = -1; for (let e = -19; e < 0; e += .7) for (let n = -240; n < -60; n += 3.3) most = Math.max(most, heights(ground, e, n) - heights(street, e, n)); return most }
  assert.ok(above() > .03, `grass comes through, ${above()}`)
  near.under(ground, [street])
  assert.ok(above() < 0, `still ${above()} m above the street`)
  setClaims([])
})
