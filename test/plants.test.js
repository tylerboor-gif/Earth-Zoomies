import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { regionAt, REGION } from '../src/live-ground/recipe.js'
import { FLORA, floraAt, pick, unpackFlora } from '../src/plants/climate.js'
import { readTags } from '../src/plants/mapped-trees.js'
import { findCrowns } from '../src/plants/photo-crowns.js'
import { bakedKind, gatherSites, plantTrees, streetRows } from '../src/plants/planting.js'
import { KIND, SPECIES, grownKind, heightOf, kindOf, packTree, seedOf, upgradeTrees } from '../src/plants/species.js'

const cells = await unpackFlora(readFileSync(new URL('../public/world/plants/ecoregions.bin', import.meta.url)))
const forest = { red: 35, green: 55, blue: 32, wood: 1, urban: 0, farm: 0, grass: 0, height: 100, steep: 0, sun: 1 }
const paving = { red: 178, green: 178, blue: 178, wood: 0, urban: 0, farm: 0, grass: 0, height: 100, steep: 0, sun: 1 }

test('well-known cities get the plants of their climate', () => {
  for (const [flora, lat, lon] of [['southeast', 35.83, -78.66], ['midwest', 41.88, -87.62], ['northeast', 40.78, -73.97], ['florida', 25.77, -80.19],
    ['pacific-northwest', 47.6, -122.33], ['california', 34.05, -118.25], ['sonoran', 33.45, -112.07], ['europe', 48.858, 2.294], ['europe', 51.5, -.12],
    ['mediterranean', 41.89, 12.49], ['hot-desert', 29.98, 31.13], ['east-australia', -33.86, 151.2], ['japan', 35.68, 139.76], ['savanna', -1.29, 36.82],
    ['rainforest', 1.35, 103.82], ['taiga', 61.2, -149.9], ['new-zealand', -36.85, 174.76]]) assert.equal(floraAt(cells, lat, lon).id, flora, `${lat}, ${lon}`)
  // Without the map there is still an answer.
  assert.equal(floraAt(undefined, 62, 20).id, 'taiga')
})

test('every mix picks a real plant for any roll', () => {
  for (const { wood, town, open, alpine, cover } of FLORA) {
    for (const mix of [wood, town, open, alpine]) for (const roll of [0, .3, .999999, 1]) assert.ok(SPECIES[pick(mix, roll)])
    assert.equal(cover.length, 4)
  }
})

test('a tree survives packing', () => {
  const [x, y, size, last] = packTree(12, 65535, { height: 23.4, kind: KIND.blossom, seed: .5, sun: 1, light: 1, warm: 0 })
  assert.deepEqual([x, y, heightOf(size), kindOf(last), seedOf(last), last & 31, size >> 10 & 7, size >> 13], [12, 65535, 23.4, KIND.blossom, .5, 31, 7, 0])
})

test('the map names kinds by genus and gives heights in metres or feet', () => {
  assert.equal(readTags({ species: 'Tilia tomentosa' }).kind, KIND.linden)
  assert.equal(readTags({ genus: 'Quercus' }).kind, KIND.oak)
  assert.equal(readTags({ leaf_type: 'palm' }).kind, KIND.palm)
  assert.deepEqual(readTags({ leaf_type: 'needleleaved', height: '40 ft' }), { kind: undefined, needles: true, height: 12.192, crown: undefined })
  assert.equal(readTags({ height: '900' }).height, undefined)
})

test('crowns are found in a photograph, and lawns are not', () => {
  const size = 200, data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tree = [[60, 60, 3], [120, 90, 2]].some(([u, v, r]) => Math.hypot(x - u, y - v) <= r)
      const shade = tree ? (x * 7 + y * 13) % 5 * 5 : 0
      data.set(tree ? [44 + shade, 62 + shade, 36 + shade, 255] : x > 140 ? [70, 88, 60, 255] : [150, 148, 140, 255], (y * size + x) * 4)
    }
  }
  const { crowns, leavesAt } = findCrowns(data, size, 2)
  assert.deepEqual(crowns.map(({ x, y }) => [Math.round(x / 10), Math.round(y / 10)]).toSorted(), [[12, 9], [6, 6]])
  const [big] = crowns.toSorted((a, b) => b.radius - a.radius)
  assert.ok(Math.hypot(big.x - 60.5, big.y - 60.5) < 2 && big.radius > 4 && big.radius < 8)
  assert.ok(leavesAt(170, 100) < .3)
  assert.equal(leavesAt(-5, 5), undefined)
})

test('known trees keep their place, and guesses stay away from them', () => {
  const place = regionAt(41.88, -87.62)
  const mapped = [{ u: .5, v: .5, kind: KIND.oak, height: 14 }, { u: .5, v: .5 }]
  const crowns = [{ u: .5 + 2 / REGION, v: .5, radius: 5, light: .8, warm: .2 }, { u: .51, v: .5, radius: 5, light: .8, warm: .2 }]
  const sites = gatherSites({ mapped, crowns })
  assert.equal(sites.length, 2)
  assert.equal(sites[0].radius, 5)
  const { trees, farTrees } = plantTrees(place, u => Math.abs(u - .5) < .02 ? forest : undefined, 1e6, { sites, cells })
  assert.equal(trees.length, farTrees.length)
  let oak = 0
  for (let i = 0; i < trees.length; i += 4) {
    const away = Math.hypot(trees[i] / 65535 - .5, trees[i + 1] / 65535 - .5) * REGION
    if (away < 1) {
      oak++
      assert.equal(kindOf(trees[i + 3]), KIND.oak)
      assert.equal(heightOf(trees[i + 2]), 14)
    } else assert.ok(away > 5.5)
  }
  assert.equal(oak, 1)
})

test('nothing grows on bare paving, and a budget thins a forest evenly', () => {
  const place = regionAt(60, 25)
  assert.equal(plantTrees(place, () => paving, 1e6, { cells }).trees.length, 0)
  const { trees } = plantTrees(place, (u, v) => u < .25 && v < .25 ? forest : undefined, 20000, { cells })
  assert.ok(Math.abs(trees.length / 4 - 20000) < 1200)
})

test('street rows stand beside their street', () => {
  const rows = streetRows([{ points: [[100, 100], [300, 100]], half: 4.5, seed: .1 }, { points: [[0, 0], [90, 0]], half: 4, seed: .9 }])
  assert.ok(rows.length > 20)
  assert.ok(rows.every(({ v }) => Math.abs(Math.abs(v * REGION - 100) - 7.1) < .01))
})

test('the trees of the prepared places get kinds of their own', () => {
  const old = new Uint16Array([5, 6, 2500, 200 | 40 << 9, 7, 8, 900, 255 | 1 << 8 | 90 << 9])
  upgradeTrees(old, bakedKind('yosemite'))
  assert.deepEqual([kindOf(old[3]), heightOf(old[2]), kindOf(old[7]), heightOf(old[6])], [KIND.pine, 25, KIND.oak, 9])
})

test('a tree that a laser scan finds tall is never a kind that stays small', () => {
  assert.equal(grownKind(KIND.blossom, 8), KIND.blossom)
  assert.equal(grownKind(KIND.oak, 35), KIND.oak)
  for (const id of ['blossom', 'olive', 'cypress', 'shrub']) assert.ok(SPECIES[grownKind(KIND[id], 25)].height[1] > 20, id)
})

test('every kind has a model whose triangles stay inside its own points', () => {
  const { trees } = JSON.parse(readFileSync(new URL('../public/world/plants/trees.json', import.meta.url)))
  const bytes = readFileSync(new URL('../public/world/plants/trees.bin', import.meta.url))
  assert.deepEqual(trees.map(tree => tree.id), SPECIES.map(tree => tree.id))
  for (const { id, full, plain } of trees) {
    for (const { vertices: [, size], indices: [from, count] } of [full, plain]) {
      const points = size / 24, indices = new Uint16Array(bytes.buffer.slice(bytes.byteOffset + from, bytes.byteOffset + from + count * 2))
      assert.ok(count > 0 && indices.every(index => index < points), id)
    }
    assert.ok(plain.indices[1] < full.indices[1], id)
  }
})

test('no photograph plants a tree among the rocks far above the tree line', () => {
  const place = regionAt(45.9795, 7.671), high = { ...paving, height: 3347 }
  const sites = [{ u: .25, v: .25, radius: 3 }, { u: .75, v: .75, mapped: true }]
  const photo = { sites, photoBox: [0, 0, 1, 1], leavesAt: () => 1, colourAt: () => ({ light: .5, warm: .5 }), cells }
  // Only the one that somebody put on the map.
  assert.equal(plantTrees(place, () => high, 1e6, photo).trees.length / 4, 1)
  assert.ok(plantTrees(place, () => ({ ...high, height: 1900 }), 1e6, photo).trees.length / 4 > 100)
  // A mapped wood may stand higher than the rule of thumb says.
  assert.ok(plantTrees(place, () => ({ ...high, wood: 1 }), 1e6, photo).trees.length / 4 > 100)
})
