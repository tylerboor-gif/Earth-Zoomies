import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PbfWriter } from 'pbf'
import { skylineOf } from '../place/skyline.js'

/** A street tile with square buildings: [left, top, width, height in metres, further properties]. */
function tileOf(homes) {
  const pbf = new PbfWriter()
  pbf.writeMessage(3, (_, layer) => {
    const keys = ['render_height', 'render_min_height', 'hide_3d'], values = []
    layer.writeVarintField(15, 2)
    layer.writeStringField(1, 'building')
    homes.forEach(([x, y, size, height, more = {}]) => layer.writeMessage(2, (_, feature) => {
      const tags = Object.entries({ render_height: height, ...more }).flatMap(([key, value]) => [keys.indexOf(key), values.push(value) - 1]), zig = value => value << 1 ^ value >> 31
      feature.writePackedVarint(2, tags)
      feature.writeVarintField(3, 3)
      feature.writePackedVarint(4, [9, zig(x), zig(y), 26, zig(size), 0, 0, zig(size), zig(-size), 0, 15])
    }, undefined))
    keys.forEach(key => layer.writeStringField(3, key))
    values.forEach(value => layer.writeMessage(4, (_, one) => typeof value === 'boolean' ? one.writeBooleanField(7, value) : one.writeDoubleField(3, value), undefined))
    layer.writeVarintField(5, 4096)
  }, undefined)
  return pbf.finish()
}
const make = (homes, taken) => skylineOf(tileOf(homes), () => 100, 2048, 2048, taken)

test('only tall buildings of this tile stand on the horizon', () => {
  assert.equal(make([[100, 100, 60, 120], [300, 100, 60, 12], [500, 100, 60, 90, { hide_3d: true }], [4090, 100, 60, 200]]).count, 1)
  assert.equal(skylineOf(undefined, () => 0, 2048, 2048).count, 0)
})

test('a tower stands on its ground, with its walls facing outwards', () => {
  const { mesh } = make([[100, 100, 60, 120]]), heights = Array.from({ length: mesh.position.length / 3 }, (_, i) => mesh.position[i * 3 + 2])
  assert.equal(Math.max(...heights), 220)
  assert.equal(Math.min(...heights), 94)
  // Its middle: 130 units in, half a metre each.
  const middle = [65 - 1024, 1024 - 65]
  for (let i = 0; i < heights.length; i++) {
    const [nx, ny] = [mesh.normal[i * 4], mesh.normal[i * 4 + 1]]
    if (Math.abs(nx) + Math.abs(ny) > 1) assert.ok((mesh.position[i * 3] - middle[0]) * nx + (mesh.position[i * 3 + 1] - middle[1]) * ny > 0)
  }
})

test('land that others build stays empty', () => assert.equal(make([[100, 100, 60, 120], [3000, 2000, 60, 120]], x => x < 0).count, 1))

test('a close town has its lower houses too, a suburb has none, and neither costs more than its room', () => {
  const rows = (step, height) => Array.from({ length: 4096 / step | 0 }, (_, i) => Array.from({ length: 4096 / step | 0 }, (_, j) => [i * step + 4, j * step + 4, 40, height])).flat()
  assert.equal(make(rows(200, 18)).count, 0)
  // Half a metre a unit, so each is 20 m wide. 46 rows of 46 stand closer.
  const close = make(rows(80, 18).map(home => [...home.slice(0, 2), 56, home[3]])), { mesh } = close
  assert.ok(close.count > 1000 && close.count <= 1500, `${close.count}`)
  const heights = Array.from({ length: mesh.position.length / 3 }, (_, i) => mesh.position[i * 3 + 2])
  assert.equal(Math.max(...heights), 118)
  // Five metres is what the map says when it doesn't know.
  const guessed = make(rows(80, 5).map(home => [...home.slice(0, 2), 56, home[3]])).mesh, top = Math.max(...Array.from({ length: guessed.position.length / 3 }, (_, i) => guessed.position[i * 3 + 2])) - 100
  assert.ok(top > 9 && top < 25, `${top}`)
})
