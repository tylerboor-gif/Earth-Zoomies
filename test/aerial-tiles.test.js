import assert from 'node:assert/strict'
import test from 'node:test'
import { aerialMosaic, inPhotoArea, photoSource } from '../src/aerial-tiles.js'

const HOME = { west: -78.67, south: 35.825, east: -78.65, north: 35.835 }

/** Stand-ins for the browser parts, with a photo server that answers as told. */
function browser(t, answer) {
  const drawn = [], asked = []
  const before = { fetch: globalThis.fetch, OffscreenCanvas: globalThis.OffscreenCanvas, createImageBitmap: globalThis.createImageBitmap }
  globalThis.fetch = async url => {
    asked.push(url)
    return answer(asked.length)
  }
  globalThis.OffscreenCanvas = class { getContext() { return { drawImage: (image, ...box) => drawn.push(box) } } }
  globalThis.createImageBitmap = async () => ({ close() {} })
  t.after(() => Object.assign(globalThis, before))
  return { drawn, asked }
}
const photo = size => ({ ok: true, blob: async () => ({ size }) })

test('each country is asked for its own photographs, and nobody for anywhere else', () => {
  const places = { us: [35.83, -78.66], france: [48.86, 2.29], spain: [41.40, 2.17], switzerland: [46.02, 7.75], japan: [35.68, 139.77] }
  for (const [id, [lat, lon]] of Object.entries(places)) assert.equal(photoSource(lat, lon)?.id, id)
  for (const [lat, lon] of [[51.50, -.12], [50.85, 4.35], [45.46, 9.19], [38.72, -9.14], [37.57, 126.98], [48.14, 11.58], [-33.86, 151.21]]) assert.equal(inPhotoArea(lat, lon), false)
})

test('every survey but the one the globe already names is credited, and none needs a key', () => {
  for (const [lat, lon] of [[48.86, 2.29], [41.40, 2.17], [46.02, 7.75], [35.68, 139.77]]) {
    const source = photoSource(lat, lon)
    assert.ok(source.credit && source.name)
    assert.match(source.url(16, 7, 9), /^https:/)
    assert.doesNotMatch(source.url(16, 7, 9), /key|token/i)
  }
})

test('tiles cover the whole picture without gaps', async t => {
  const { drawn, asked } = browser(t, () => photo(30000))
  assert.ok(await aerialMosaic(HOME, 16, 1000, 600))
  assert.equal(drawn.length, asked.length)
  assert.equal(new Set(asked).size, asked.length)
  assert.ok(Math.min(...drawn.map(([x]) => x)) <= 0)
  assert.ok(Math.min(...drawn.map(([, y]) => y)) <= 0)
  assert.ok(Math.max(...drawn.map(([x, , width]) => x + width)) >= 1000)
  assert.ok(Math.max(...drawn.map(([, y, , height]) => y + height)) >= 600)
})

test('missing and blank tiles leave a clear patch, and no tiles means no picture', async t => {
  const some = browser(t, count => count === 1 ? { ok: false } : count === 2 ? photo(900) : photo(30000))
  assert.ok(await aerialMosaic(HOME, 16, 1000, 600))
  assert.equal(some.drawn.length, some.asked.length - 2)
  browser(t, () => { throw new Error('offline') })
  assert.equal(await aerialMosaic(HOME, 16, 1000, 600), undefined)
})
