import assert from 'node:assert/strict'
import test from 'node:test'
import { shapeTowns } from '../src/live-ground/plot-colours.js'
import { GROUND, ORDER, groundOf, lay, mappedYards, pathWidth } from '../src/yards/mapped.js'

const WIDE = 64
const sheets = () => ({ ground: new Uint8Array(WIDE * WIDE), edges: new Uint8Array(WIDE * WIDE) })
/** One drawn layer that covers the columns from `west` to `east`. */
const columns = (west, east) => Uint8ClampedArray.from({ length: WIDE * WIDE * 4 }, (_, i) => i % 4 === 3 && (i >> 2) % WIDE >= west && (i >> 2) % WIDE < east ? 255 : 0)
const draw = (layers, options = {}) => {
  const map = sheets()
  for (const [name, west, east] of layers) lay(name, columns(west, east), map)
  return mappedYards({ ...map, built: new Uint8Array(WIDE * WIDE), water: new Uint8Array(WIDE * WIDE), tint: () => [112, 112, 96], width: WIDE, height: WIDE, metre: .7, ...options })
}
const soft = (map, x) => map.soft.slice((16 * WIDE / 2 + (x >> 1)) * 4, (16 * WIDE / 2 + (x >> 1)) * 4 + 4)

test('the map says what a place is made of', () => {
  assert.equal(groundOf('landcover', { class: 'grass', subclass: 'park' }), 'lawn')
  assert.equal(groundOf('landcover', { class: 'wood' }), 'wood')
  assert.equal(groundOf('transportation', { class: 'path', subclass: 'pedestrian' }), 'square')
  assert.equal(groundOf('landuse', { class: 'residential' }), undefined)
  assert.ok(pathWidth({ class: 'path', subclass: 'footway' }) > 1)
  assert.equal(pathWidth({ class: 'path', subclass: 'footway', brunnel: 'tunnel' }), 0)
  for (const name of ORDER) assert.ok(GROUND[name], name)
})

test('a path across a park is paved, and the lawn beside it is green', () => {
  const map = draw([['lawn', 0, 64], ['path', 30, 36]]), row = 32 * WIDE
  assert.equal(map.paved[row + 32], 255)
  assert.equal(map.paved[row + 10], 0)
  const [r, g, b, bare] = soft(map, 10)
  assert.ok(g > r && g > b && bare < 40)
})

test('between the walls of a city the ground is paved, in a suburb it grows', () => {
  const city = draw([], { built: Uint8Array.from({ length: WIDE * WIDE }, (_, i) => i % 2) }), suburb = draw([], { built: Uint8Array.from({ length: WIDE * WIDE }, (_, i) => i % 10 ? 0 : 1) })
  assert.equal(city.paved[32 * WIDE + 32], 255)
  assert.equal(suburb.paved[32 * WIDE + 32], 0)
})

test('no lawn hides water', () => {
  const map = draw([['square', 0, 64]], { water: new Uint8Array(WIDE * WIDE).fill(1) })
  assert.equal(Math.max(...map.paved), 0)
})

test('towns lose the blotches of the satellite, and open country keeps its picture', () => {
  const cells = 128, photo = new Uint8ClampedArray(cells * cells * 4)
  // An orange and a black half, as a town looks when it is drawn too large.
  for (let i = 0; i < cells * cells; i++) photo.set(i % 8 < 4 ? [190, 110, 50, 255] : [20, 24, 30, 255], i * 4)
  const sheet = fill => { const data = new Uint8ClampedArray(cells * cells * 4); for (let i = 0; i < cells * cells; i++) data.set(fill, i * 4); return data }
  const none = sheet([0, 0, 0, 255])
  const spread = data => Math.abs(data[(64 * cells + 64) * 4] - data[(64 * cells + 68) * 4])
  const country = shapeTowns(photo.slice(), { cover: none, kinds: none, roofs: none }, cells, cells)
  assert.deepEqual(country, photo)
  const town = shapeTowns(photo.slice(), { cover: none, kinds: sheet([0, 255, 0, 255]), roofs: none }, cells, cells)
  assert.ok(spread(town) < spread(photo) * .3)
  const [r, , b] = town.slice((64 * cells + 64) * 4)
  assert.ok(r - b < 40)
})
