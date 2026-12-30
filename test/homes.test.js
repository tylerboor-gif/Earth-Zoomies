import test from 'node:test'
import assert from 'node:assert/strict'
import { pitchedRoof } from '../src/city/roofs.js'
import { roofEdges, roofOver } from '../src/city/homes-roof.js'
import { BRITISH, CRAFTSMAN, EUROPEAN, MODERN, RANCH, SPANISH, eraOf, styleHome, trimOf } from '../src/city/homes-style.js'
import { dress } from '../src/city/identify.js'
import { homesShader } from '../src/city/homes-shaders.js'

const box = [[0, 0], [14, 0], [14, 8], [0, 8]]

test('a gable roof has two eaves, four rakes and one ridge', () => {
  const { planes } = pitchedRoof(box, { shape: 'gable', pitch: .5, eave: .5 })
  const { eaves, rakes, ridges } = roofEdges(planes, box)
  assert.deepEqual([eaves.length, rakes.length, ridges.length], [2, 4, 1])
  for (const { out, a } of eaves) assert.ok((a[1] - 4) * out[1] > 0, 'an eave looks away from the house')
})

test('a hip roof has eaves all round and nothing up a gable', () => {
  const { planes } = pitchedRoof(box, { shape: 'hip', pitch: .5, eave: .5 })
  const { eaves, rakes, ridges } = roofEdges(planes, box)
  assert.deepEqual([eaves.length, rakes.length, ridges.length], [4, 0, 5])
})

test('gutters stop where a wing runs into the house', () => {
  const ring = [[0, 0], [16, 0], [16, 8], [9, 8], [9, 14], [2, 14], [2, 8], [0, 8]]
  const { planes } = pitchedRoof(ring, { shape: 'gable', pitch: .5, eave: .5 })
  for (const { a, b } of [...roofEdges(planes, ring).eaves]) {
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2
    assert.ok(!(x > 2.5 && x < 8.5 && y > 1 && y < 7.5), 'no gutter inside the house')
  }
})

test('a roof covers the spots under it and no others', () => {
  const { planes } = pitchedRoof(box, { shape: 'gable', pitch: .5, eave: .5 })
  assert.ok(roofOver(planes, [7, 4, .5]))
  assert.ok(!roofOver(planes, [7, 4, 3]))
  assert.ok(!roofOver(planes, [30, 4, 0]))
})

test('homes suit their region and never change', () => {
  const home = seed => ({ kind: 'house', seed, centre: [seed * 900, 0], area: 160, height: 5 })
  const eras = (style, where) => new Set(Array.from({ length: 300 }, (_, i) => eraOf(home(i / 300), style, where)))
  assert.deepEqual([...eras('britain', [51, 0])], [BRITISH])
  assert.deepEqual([...eras('southwest', [33, -112])], [SPANISH])
  assert.deepEqual([...eras('nordic', [60, 10])], [EUROPEAN])
  assert.ok(eras('america', [40, -83]).size >= 4, 'an American town has homes of many kinds')
  for (let i = 0; i < 40; i++) {
    const building = { ...home(i / 40), style: 'america' }
    const once = styleHome(dress('house', 'america', building.seed), building, [40, -83])
    assert.deepEqual(once, styleHome(dress('house', 'america', building.seed), building, [40, -83]))
    assert.ok(once.era >= RANCH && once.era <= MODERN && once.colour.length === 3 && once.pitch > .2 && once.pitch < 1.2)
    if (once.dormers) assert.equal(once.shape, 'gable')
    assert.equal(trimOf(CRAFTSMAN, building.seed).length, 3)
  }
})

test('homes wear scanned materials that the library has', async () => {
  const { SURFACES } = await import('../src/surfaces/catalog.js')
  const layers = SURFACES.map(({ name }) => name.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase())
  const worn = [...homesShader.matchAll(/SCAN_(\w+)/g)].map(([, name]) => name)
  assert.ok(new Set(worn).size >= 7)
  for (const name of worn) assert.ok(layers.includes(name), name)
})

test('the small parts of homes come out of their packing as they went in', async () => {
  const { packPatch, unpackPatch } = await import('../src/city/patches.js')
  const floats = new Float32Array(7 * 11), bytes = new Uint8Array(floats.buffer)
  for (let i = 0; i < 7; i++) {
    floats.set([i * 3 - 100, i * i, 50 + i / 4, 700 + i, i / 10, 2.5, 3], i * 11)
    for (let k = 28; k < 44; k++) bytes[i * 44 + k] = k === 35 ? 0 : (i < 4 ? 1 : 2) * k
  }
  const { vertices, indices } = unpackPatch(packPatch({ floats, bytes, count: 7, indices: [0, 1, 2, 0, 2, 3, 4, 5, 6] }))
  assert.deepEqual([...indices], [0, 1, 2, 0, 2, 3, 4, 5, 6])
  const out = new Uint8Array(vertices.buffer)
  for (let i = 0; i < 7; i++) {
    for (const k of [0, 1, 2, 5, 6]) assert.ok(Math.abs(vertices[i * 11 + k] - floats[i * 11 + k]) < .006)
    assert.ok(Math.abs((floats[i * 11 + 3] - vertices[i * 11 + 3]) % 18) < .006)
    for (let k = 28; k < 44; k++) assert.equal(out[i * 44 + k], bytes[i * 44 + k])
  }
})

test('a hipped roof whose ends meet in one point has no slope without a direction', () => {
  // Square, and longer across its ridge than along it, as a laser scan sometimes has it.
  for (const [ring, alongX] of [[[[0, 0], [10, 0], [10, 10], [0, 10]], false], [[[0, 0], [16, 0], [16, 8], [0, 8]], false], [[[0, 0], [8, 0], [8, 16], [0, 16]], true]]) {
    const { planes } = pitchedRoof(ring, { shape: 'hip', pitch: .5, eave: .4, measured: [{ alongX, shape: 'hip', eave: 3, ridge: 6 }] })
    assert.equal(planes.length, 4)
    for (const [a, b, c] of planes) {
      const u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i])
      assert.ok(Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > 1)
    }
  }
})
