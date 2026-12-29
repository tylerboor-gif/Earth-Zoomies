import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PlaceHeights, RealPlaces } from '../src/real-places.js'
import { regionAt } from '../src/live-ground/recipe.js'

const folderOf = id => new URL(`../public/world/places/${id}/`, import.meta.url)
const placeOf = id => JSON.parse(readFileSync(new URL('place.json', folderOf(id))))
const place = placeOf('yosemite')

test('surveyed heights interpolate between samples and stop at the border', () => {
  const small = { west: 0, east: 1, south: 0, north: 1, width: 8, height: 8, minHeight: 100, heightStep: .5 }
  const heights = new PlaceHeights(small, new Uint16Array([0, 20, 40, 60]), 2, 2)
  assert.equal(heights.at(-2, 2), 100)
  assert.ok(Math.abs(heights.at(0, 0) - 115) < .05)
  assert.ok(Math.abs(heights.geographic(.5, .5) - 115) < .05)
  assert.equal(heights.geographic(1.1, .5), undefined)
  assert.equal(heights.geographic(.5, -.1), undefined)
})

test('Yosemite is found only near Yosemite', () => {
  const places = new RealPlaces({})
  assert.equal(places.covers(place.lat, place.lon), true)
  assert.equal(places.covers(48.85837, 2.29448), false)
  assert.equal(places.placeNear(place.lat, place.east + .1, 22000)?.id, 'yosemite')
  assert.equal(places.placeNear(place.lat, place.east + 1, 22000), undefined)
  assert.equal(places.ground(place.lat, place.lon), undefined)
})

test('each prepared place is found inside its own borders', () => {
  const places = new RealPlaces({})
  for (const id of ['yosemite', 'canyon']) {
    const { west, east, south, north } = placeOf(id)
    for (const lat of [south + .001, north - .001]) for (const lon of [west + .001, east - .001]) assert.equal(places.placeNear(lat, lon, 1)?.id, id)
  }
})

for (const id of ['yosemite', 'canyon']) test(`the packed trees of ${id} are complete and sorted by cell`, () => {
  const place = placeOf(id)
  const bytes = readFileSync(new URL('trees.bin', folderOf(id)))
  const trees = new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  assert.equal(trees.length, place.trees * 4)
  const columns = place.width / place.treeCell, rows = place.height / place.treeCell
  let last = -1
  for (let i = 0; i < trees.length; i += 4) {
    const cell = Math.min(rows - 1, Math.floor(trees[i + 1] / 65535 * place.height / place.treeCell)) * columns
      + Math.min(columns - 1, Math.floor(trees[i] / 65535 * place.width / place.treeCell))
    if (cell < last) assert.fail(`tree ${i / 4} is out of order`)
    last = cell
    if (trees[i + 2] < 100 || trees[i + 2] > 9000) assert.fail(`tree ${i / 4} is ${trees[i + 2] / 100} m tall`)
  }
})

test('waterfalls run downhill inside the place', () => {
  assert.ok(place.falls.length >= 6)
  for (const { name, path } of place.falls) {
    for (let i = 1; i < path.length; i++) assert.ok(path[i][2] <= path[i - 1][2], name)
    assert.ok(path.every(([x, y]) => Math.abs(x) < place.width / 2 && Math.abs(y) < place.height / 2), name)
  }
})

test('old places are let go when the player goes somewhere else', () => {
  const removed = []
  const places = new RealPlaces({ primitives: { add: view => view, remove: view => removed.push(view) }, globe: {}, requestRender() {} })
  const square = far => {
    const region = regionAt(36.06, -112.11, far)
    return { id: region.id, region, view: { place: region, show: true } }
  }
  const canyon = { show: true, place: { id: 'canyon', lat: 36.088, west: -112.1862, south: 36.0465, east: -112.0498, north: 36.1295, width: 12288, height: 9216 } }
  const near = square(false), far = square(true)
  let stopped = 0
  places.current = { id: 'canyon', view: canyon }
  Object.assign(places.live, { near, far })
  places.next.near = square(false)
  places.workers.near = { stop: () => stopped++ }

  places.keepOnly(36.07, -112.10)
  assert.deepEqual(removed, [], 'everything around the player stays')
  places.keepOnly(31.214, 29.8856)
  assert.equal(places.current, undefined)
  assert.deepEqual([places.live.near, places.live.far, places.next.near], [undefined, undefined, undefined])
  assert.equal(removed.length, 4)
  assert.equal(stopped, 1, 'a half-built square stops too')
  assert.equal(places.scene.globe.clippingPolygons, undefined)
})
