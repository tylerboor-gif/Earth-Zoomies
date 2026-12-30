import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ROOMS, fillRooms, roomsFor, skipEmpty, steadyShadows } from '../src/steady-shaders.js'
import { Uploads, budgetFor } from '../src/uploads.js'

/** Stands in for a buffer on the graphics card. */
function target() {
  return { bytes: [], gone: false, isDestroyed() { return this.gone }, copyFromArrayView(view, at) { this.bytes.push([at, view.length]) } }
}

function queued(uploads, batch, size) {
  const buffer = target()
  batch.fill(buffer, new Uint8Array(size))
  return buffer
}

test('a big mesh goes to the graphics card in slices, and is only shown once it is whole', () => {
  const uploads = new Uploads(), batch = uploads.batch(), first = queued(uploads, batch, 250), second = queued(uploads, batch, 30)
  assert.equal(batch.done, false)
  uploads.step(100)
  uploads.step(100)
  assert.deepEqual(first.bytes, [[0, 100], [100, 100]])
  assert.equal(second.bytes.length, 0)
  assert.equal(batch.done, false)
  uploads.step(100)
  assert.deepEqual([first.bytes.at(-1), second.bytes, batch.done, uploads.busy], [[200, 50], [[0, 30]], true, false])
})

test('what was thrown away on its way does not hold up the rest', () => {
  const uploads = new Uploads(), lost = uploads.batch(), kept = uploads.batch()
  queued(uploads, lost, 500).gone = true
  const buffer = queued(uploads, kept, 50)
  uploads.step(100)
  assert.deepEqual([buffer.bytes, kept.done, lost.done, uploads.busy], [[[0, 50]], true, true, false])
})

test('behind the title screen everything goes at once', () => {
  const uploads = new Uploads(), batch = uploads.batch()
  for (let i = 0; i < 5; i++) queued(uploads, batch, 1e6)
  uploads.step(Infinity)
  assert.equal(batch.done, true)
})

test('ground tiles share a shader whatever number of pictures they wear', () => {
  assert.deepEqual([0, 1, 5, 8].map(roomsFor), [8, 8, 8, 8])
  assert.deepEqual([9, 15].map(roomsFor), [15, 15])
  assert.equal(roomsFor(16), 16)
  const names = ['Alpha', 'NightAlpha', 'DayAlpha', 'Brightness', 'Contrast', 'Hue', 'Saturation', 'OneOverGamma', 'Split']
  const properties = Object.fromEntries([...names.map(name => `dayTexture${name}`), 'dayTextures', 'dayTextureTranslationAndScale',
    'dayTextureTexCoordsRectangle', 'dayTextureUseWebMercatorT', 'dayTextureCutoutRectangles', 'colorsToAlpha'].map(name => [name, []]))
  properties.dayTextures.push('photo')
  properties.dayTextureAlpha.push(.7)
  fillRooms(properties, 1, ROOMS[0], 'blank')
  assert.deepEqual([properties.dayTextures.length, properties.dayTextures[0], properties.dayTextureAlpha[0]], [8, 'photo', .7])
  assert.ok(properties.dayTextureAlpha.slice(1).every(alpha => alpha === 0))
})

test('the part of Cesium that is changed is still there', async () => {
  const { default: source } = await import('@cesium/engine/Source/Shaders/GlobeFS.js')
  assert.notEqual(skipEmpty(source), source)
})

test('shadows on the ground come in one shader, and those on buildings are left alone', () => {
  const seen = [], shaders = {
    getShadowReceiveShaderKeyword: (map, casts, terrain, normal) => seen.push([terrain, normal]),
    createShadowReceiveVertexShader: (source, terrain, normal) => seen.push([terrain, normal]),
    createShadowReceiveFragmentShader: (source, map, casts, terrain, normal) => seen.push([terrain, normal]),
  }
  steadyShadows(shaders)
  shaders.getShadowReceiveShaderKeyword({}, false, true, true)
  shaders.createShadowReceiveVertexShader({}, true, true)
  shaders.createShadowReceiveFragmentShader({}, {}, false, true, true)
  shaders.createShadowReceiveVertexShader({}, false, true)
  assert.deepEqual(seen, [[true, false], [true, false], [true, false], [false, true]])
})

test('a slow frame may send more, but never everything', () => {
  assert.equal(budgetFor(1 / 60), 4 * 2 ** 20)
  assert.equal(budgetFor(.05), 12 * 2 ** 20)
  assert.equal(budgetFor(3), 14 * 2 ** 20)
  assert.ok(Number.isInteger(budgetFor(.0213)), 'half a byte cannot be sent')
})
