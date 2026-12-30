import test from 'node:test'
import assert from 'node:assert/strict'
import { FAMILY } from '../src/city/facade-shaders.js'
import { cityAt, urbanLook, wallRuns } from '../src/city/urban.js'

const flats = { kind: 'apartments', style: 'europe', height: 21, area: 400 }
const seeds = Array.from({ length: 200 }, (_, i) => (i * 61 % 200) / 200)

test('each city builds in its own way', () => {
  const share = (lat, lon, building, family) => seeds.filter(seed => urbanLook({ ...building, seed }, cityAt(lat, lon)).family === family).length / seeds.length
  assert.ok(share(48.87, 2.33, flats, FAMILY.paris) > .7)
  assert.ok(share(40.72, -74, { ...flats, style: 'america' }, FAMILY.paris) === 0)
  assert.ok(share(51.51, -.1, { ...flats, style: 'britain', height: 11 }, FAMILY.georgian) > .6)
  assert.equal(cityAt(44, -100), undefined)
})

test('what the map says about a wall wins over the usual style', () => {
  const tower = { kind: 'tower', style: 'america', height: 180, seed: .3 }
  assert.equal(urbanLook({ ...tower, material: 'glass' }).family, FAMILY.curtain)
  assert.equal(urbanLook({ ...tower, material: 'brick' }).family, FAMILY.sash)
  const [r, g, b] = urbanLook({ ...tower, paint: [180, 120, 90] }).colour
  assert.ok(r > g && g > b && r - b < 90, 'the colour of the map, a little weathered')
  assert.equal(urbanLook({ ...tower, name: 'Willis Tower' }).family, FAMILY.steel)
})

test('a round tower is one unbroken wall and a square one has four', () => {
  const round = Array.from({ length: 24 }, (_, i) => [Math.cos(i * Math.PI / 12) * 15, Math.sin(i * Math.PI / 12) * 15])
  assert.equal(wallRuns(round).length, 1)
  const square = [[0, 0], [0, 20], [20, 20], [20, 0]]
  for (const ring of [square, square.slice().reverse()]) {
    const runs = wallRuns(ring)
    assert.equal(runs.length, 4)
    // Walls face away from the middle, whichever way the map drew them, and inwards around a courtyard.
    for (const { sides: [{ a, b, n }] } of runs) assert.ok(((a[0] + b[0]) / 2 - 10) * n[0] + ((a[1] + b[1]) / 2 - 10) * n[1] > 0)
    for (const { sides: [{ a, b, n }] } of wallRuns(ring, true)) assert.ok(((a[0] + b[0]) / 2 - 10) * n[0] + ((a[1] + b[1]) / 2 - 10) * n[1] < 0)
  }
})
