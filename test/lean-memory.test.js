import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { heavyJob, shrinkModelPictures, SingleFile, within } from '../src/lean-memory.js'

test('big jobs run one at a time, the most urgent first, and a failure does not stop the rest', async () => {
  const file = new SingleFile(), order = []
  let running = 0, most = 0
  const job = (name, fails) => async () => {
    most = Math.max(most, ++running)
    await new Promise(resolve => setTimeout(resolve, 1))
    running--
    order.push(name)
    if (fails) throw new Error(name)
    return name
  }
  const first = file.run(1, job('street')), second = file.run(1, job('country', true)), third = file.run(0, job('ground'))
  assert.equal(await first, 'street')
  await assert.rejects(second, /country/)
  assert.equal(await third, 'ground')
  assert.deepEqual(order, ['street', 'ground', 'country'])
  assert.equal(most, 1)
})

test('without a touch screen a job starts at once, beside the others', () => {
  let started = 0
  heavyJob(1, () => { started++; return new Promise(() => {}) })
  heavyJob(1, () => { started++ })
  assert.equal(started, 2)
})

test('pictures keep their shape and never grow', () => {
  assert.deepEqual(within(4096, 2048, 1024), [1024, 512])
  assert.deepEqual(within(300, 200, 1024), [300, 200])
  assert.deepEqual(within(4096, 1, 1024), [1024, 1])
})

test('large pictures of models are made smaller and let go, packed and small ones stay', async t => {
  globalThis.OffscreenCanvas = class { constructor(width, height) { Object.assign(this, { width, height }) } getContext() { return { drawImage() {} } } }
  t.after(() => { delete globalThis.OffscreenCanvas })
  class Loader { constructor(image) { this.found = image } async load() { this._image = this.found; return this } }
  shrinkModelPictures(Loader, 1024)
  let closed = 0
  const large = new Loader({ width: 4096, height: 2048, close() { closed++ } })
  assert.equal(await large.load(), large)
  assert.deepEqual([large._image.width, large._image.height, closed], [1024, 512, 1])
  for (const image of [{ width: 512, height: 512 }, { width: 4096, height: 4096, internalFormat: 1, bufferView: new Uint8Array(1) }, undefined]) {
    const loader = new Loader(image)
    await loader.load()
    assert.equal(loader._image, image)
  }
})

test('every file that asks for a heavy job also imports it', () => {
  for (const name of ['buildings.js', 'real-places.js']) {
    const source = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
    assert.match(source, /await heavyJob\(/)
    assert.match(source, /import \{ heavyJob \} from '\.\/lean-memory\.js'/)
  }
})
