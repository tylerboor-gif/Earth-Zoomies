import test from 'node:test'
import assert from 'node:assert/strict'
import { drynessOf, layDry, thinned } from '../place/dry.js'
import { dryTree } from '../place/trees.js'
import { floraNamed } from '../src/plants/climate.js'
import { KIND } from '../src/plants/species.js'

const size = 512, wide = 600, never = () => false
// Blue, green, red: pale earth with a dark crown every 14 m, or a closed wood.
const photo = closed => { const pixels = new Uint8Array(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) pixels.set(closed || Math.hypot(x % 12 - 6, y % 12 - 6) < 2.6 ? [40, 52, 45, 255] : [120, 150, 175, 255], (y * size + x) * 4); return { size, pixels } }
const at = ({ pixels }, x, y) => [...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)]

test('dry country is where the map of plants has straw and desert', () => {
  const dry = id => drynessOf(floraNamed(id).cover)
  for (const id of ['northeast', 'midwest', 'southeast', 'europe', 'plains', 'rockies']) assert.ok(dry(id) < .1, id)
  for (const id of ['sierra', 'great-basin', 'sonoran']) assert.ok(dry(id) > .25, id)
})

test('the print of a crown on pale earth becomes earth, and a closed wood keeps its floor', () => {
  const open = photo(false), pale = layDry(open, wide, .35, never, never), [b, g, r] = at(open, 258, 258)
  assert.ok(r > 120 && r > g && g > b, `${r} ${g} ${b}`)
  const wood = photo(true), none = layDry(wood, wide, .35, never, never)
  assert.deepEqual(at(wood, 258, 258), [40, 52, 45])
  const map = new Uint8Array(384 * 384).fill(200), same = map.slice()
  thinned(map, 384, pale)
  thinned(same, 384, none)
  assert.ok(map[70000] < 20 && same[70000] === 200)
})

test('a green country and what is finished stay as they are', () => {
  const green = photo(false), before = green.pixels.slice()
  assert.equal(layDry(green, wide, 0, never, never), undefined)
  layDry(green, wide, 1, () => true, never)
  assert.deepEqual(green.pixels, before)
})

test('low trees of dry country are pinyon and juniper, tall pines and street trees stay', () => {
  assert.equal(dryTree({ kind: KIND.pine, tall: 5 }, 4, true, true).kind, KIND.olive)
  assert.equal(dryTree({ kind: KIND.pine, tall: 18 }, 5, true, true).kind, KIND.pine)
  assert.equal(dryTree({ kind: KIND.maple, tall: 5 }, 4, false, true).kind, KIND.maple)
  assert.ok(dryTree({ kind: KIND.spruce, tall: 14 }, 5, true, false).tall < 6)
})
