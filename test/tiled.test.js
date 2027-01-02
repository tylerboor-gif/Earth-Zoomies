import { test } from 'node:test'
import assert from 'node:assert/strict'
import earcut from 'earcut'
import { cityAt, urbanLook } from '../src/city/urban.js'
import { slopedRoof, tiledShare, tilesOf } from '../src/city/tiled.js'

const wide = (planes, up) => planes.reduce((sum, plane) => { let twice = 0; plane.forEach(([x, y], i) => { const [p, q] = plane[(i + 1) % plane.length]; twice += x * q - p * y }); return sum + (up ? Math.abs(twice) : twice) / 2 }, 0)
const L = [[0, 0], [30, 0], [30, 12], [13, 12], [13, 28], [0, 28]], court = [[[0, 0], [40, 0], [40, 36], [0, 36]], [[12, 12], [12, 24], [28, 24], [28, 12]]]

test('an old town in Italy, Portugal or Bohemia is tiled, Athens, New York and London are not', () => {
  for (const [lat, lon] of [[43.77, 11.25], [38.71, -9.14], [50.087, 14.42], [45.44, 12.33]]) assert.ok(tiledShare(lat, lon) > .8)
  for (const [lat, lon] of [[37.98, 23.73], [40.75, -73.98], [51.5, -.12], [30, 31.2], [41.39, 2.17]]) assert.ok(tiledShare(lat, lon) < .2)
  assert.ok(tilesOf({ kind: 'apartments', height: 16, seed: .3 }, 1))
  assert.equal(tilesOf({ kind: 'apartments', height: 60, seed: .3 }, 1), undefined)
  assert.equal(tilesOf({ kind: 'apartments', height: 16, seed: .3, roofShape: 'flat' }, 1), undefined)
  assert.equal(tilesOf({ kind: 'apartments', height: 16, seed: .3 }, 1, false), undefined)
})

for (const turn of [false, true]) test(`the slopes cover a house of any form once, with a court, drawn ${turn ? 'one way' : 'the other way'}`, () => {
  for (const rings of [[L], court, [[[0, 0], [9, 1], [11, 14], [-1, 15]]]]) {
    const metres = rings.map(ring => turn ? [...ring].reverse() : ring), roof = slopedRoof(metres, earcut, { eave: 0 })
    const size = Math.abs(wide([metres[0]])) - metres.slice(1).reduce((sum, ring) => sum + Math.abs(wide([ring])), 0)
    assert.ok(roof && roof.rise > .4)
    assert.ok(Math.abs(wide(roof.planes, true) - size) < .5, `${wide(roof.planes, true)} of ${size}`)
    for (const plane of roof.planes) for (const point of plane) assert.ok(point.every(Number.isFinite) && point[2] >= 0 && point[2] <= roof.rise)
  }
})

test('with eaves it reaches over the walls, and a sliver has none', () => {
  const roof = slopedRoof([L], earcut), xs = roof.planes.flat().map(([x]) => x)
  assert.ok(Math.min(...xs) < -.3 && Math.max(...xs) > 30.3)
  assert.equal(slopedRoof([[[0, 0], [20, 0], [20, 2], [0, 2]]], earcut), undefined)
})

test('the middle of Rome has shutters, hardly a balcony, and no wall of glass', () => {
  const count = {}
  for (let i = 0; i < 400; i++) {
    const { family } = urbanLook({ kind: 'apartments', seed: i / 400, style: 'mediterranean', height: i % 2 ? 22 : 15 }, cityAt(41.8986, 12.4769))
    count[family] = (count[family] ?? 0) + 1
  }
  assert.ok(Math.max(...Object.values(count)) > 330 && Object.keys(count).length <= 3, JSON.stringify(count))
  assert.equal(cityAt(41.96, 12.48), undefined)
})
