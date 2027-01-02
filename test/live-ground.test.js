import test from 'node:test'
import assert from 'node:assert/strict'
import { degreeMetres, mercatorTiles, regionAt, treeRuns } from '../src/live-ground/recipe.js'
import { growth, treeLine } from '../src/plants/planting.js'

test('the ground square around any player holds them well inside', () => {
  for (const [lat, lon] of [[35.83, -78.66], [-33.86, 151.2], [64.1, -21.9], [0, 179.99], [-54.8, -68.3]]) {
    const region = regionAt(lat, lon), metres = degreeMetres(region.lat)
    const turn = ((lon - region.lon + 540) % 360) - 180
    assert.ok(Math.abs(turn) * metres.east < 1700, `${lat},${lon}`)
    assert.ok(Math.abs(lat - region.lat) * metres.north < 1700, `${lat},${lon}`)
    assert.ok(Math.abs((region.east - region.west) * metres.east - region.width) < 1)
    assert.equal(regionAt(region.lat, region.lon).id, region.id)
  }
  assert.equal(regionAt(86, 10), undefined)
})

test('map tiles cover the whole square and wrap at the date line', () => {
  const region = regionAt(-17, 179.98)
  const tiles = mercatorTiles(region, 13)
  assert.ok(tiles.length >= 9 && tiles.length <= 49)
  assert.ok(tiles.every(({ column }) => column >= 0 && column < 8192))
})

test('forest grows below the tree line and not above it', () => {
  const forest = { red: .02, green: .04, blue: .02, wood: 1, grass: 0, urban: 0, farm: 0, steep: .1, lat: 46 }
  assert.ok(growth({ ...forest, height: 400 }).chance > .4)
  assert.ok(growth({ ...forest, height: treeLine(46) + 700 }).chance < .05)
  // The top of Mount Fuji is bare from 2,500 metres on. In Colorado, as far south, trees grow up to 3,400.
  assert.ok(Math.abs(treeLine(35.36, 138.73) - 2500) < 150)
  assert.ok(treeLine(37, -106) > 3200)
  assert.ok(growth({ ...forest, lat: 35.36, lon: 138.73, height: 3200 }).chance < .01)
})

test('tree runs cover every tree and give the height of the tallest', () => {
  const trees = new Uint16Array([10, 10, 90 | 5 << 10, 0, 20, 20, 70 | 7 << 10, 0, 60000, 10, 210, 0, 60000, 60000, 33, 0])
  assert.deepEqual([...treeRuns(trees, 1000, 1000, 500)], [0, 0, 2, 90, 1, 2, 1, 210, 3, 3, 1, 33])
})
