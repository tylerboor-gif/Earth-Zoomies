import test from 'node:test'
import assert from 'node:assert/strict'
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader, PbfWriter } from 'pbf'
import { findPonds, withPonds } from '../place/ponds.js'

const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const layersOf = bytes => new VectorTile(new PbfReader(new Uint8Array(bytes))).layers
const other = () => { const out = new PbfWriter(); out.writeMessage(3, (_, p) => { p.writeVarintField(15, 2); p.writeStringField(1, 'landcover'); p.writeVarintField(5, 4096); p.writeMessage(2, (_, q) => { q.writeVarintField(3, 1); q.writePackedVarint(4, [9, 2, 2]) }, undefined) }, undefined); return out.finish().slice().buffer }

test('ponds join the waters of a tile, with or without others there, and nothing else changes', () => {
  const one = withPonds(other(), [square(.1, .1, .2, .2)]), two = withPonds(one, [square(.5, .5, .7, .7), square(.9, .9, 1.2, 1.1).reverse()]), { water, landcover } = layersOf(two)
  assert.ok(landcover)
  assert.equal(water.length, 3)
  for (let i = 0; i < 3; i++) { assert.equal(water.feature(i).type, 3); assert.equal(water.feature(i).properties.class, 'lake'); assert.equal(classifyRings(water.feature(i).loadGeometry()).length, 1) }
  // Cut off at the rim of the tile.
  for (const { x, y } of water.feature(2).loadGeometry().flat()) assert.ok(x <= 4096 && y <= 4096)
  assert.equal(Math.min(...water.feature(0).loadGeometry()[0].map(({ x }) => x)), Math.round(.1 * 4096))
})

test('without streets there is a tile of ponds alone', () => {
  const layers = layersOf(withPonds(undefined, [square(.1, .1, .2, .2)]))
  assert.deepEqual(Object.keys(layers), ['water'])
  assert.equal(layers.water.length, 1)
})

// A lawn of 400 m with things on it: [x0, y0, x1, y1, green, infrared, how much its light changes].
const size = 400, photo = things => {
  const image = new Uint8Array(size * size * 4).fill(120), infrared = new Uint8Array(size * size).fill(200)
  for (const [x0, y0, x1, y1, green, warm, rough = 0] of things) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const light = green + ((x >> 3) + (y >> 3)) % 2 * rough
    image.fill(light, (y * size + x) * 4, (y * size + x) * 4 + 3)
    infrared[y * size + x] = warm
  }
  return { image, infrared, size }
}
const land = (rings = [], streets = other()) => ({ rings, streets, wide: 400 }), POND = [100, 100, 160, 150, 77, 20]

test('a pond that the map lacks is found with its shore', () => {
  const [ring, ...more] = findPonds(photo([POND]), land())
  assert.equal(more.length, 0)
  const xs = ring.map(([x]) => x * 400), ys = ring.map(([, y]) => y * 400)
  for (const [found, real] of [[Math.min(...xs), 100], [Math.max(...xs), 160], [Math.min(...ys), 100], [Math.max(...ys), 150]]) assert.ok(Math.abs(found - real) <= 4, `${found} for ${real}`)
})

test('roofs, asphalt, shade, small puddles and water that the map has are no new ponds', () => {
  const at = (x0, y0, x1, y1) => square(x0 / 400, y0 / 400, x1 / 400, y1 / 400)
  assert.equal(findPonds(photo([POND]), land([4, ...at(95, 95, 165, 155).flat()])).length, 0)
  assert.equal(findPonds(photo([POND]), land([], withPonds(other(), [at(98, 98, 162, 152)]))).length, 0)
  assert.equal(findPonds(photo([[100, 100, 160, 150, 90, 84]]), land()).length, 0)
  assert.equal(findPonds(photo([[100, 100, 160, 150, 50, 20, 40]]), land()).length, 0)
  assert.equal(findPonds(photo([[100, 100, 112, 112, 77, 20]]), land()).length, 0)
  assert.equal(findPonds(photo([]), land()).length, 0)
})
