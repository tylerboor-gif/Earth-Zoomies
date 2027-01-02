import test from 'node:test'
import assert from 'node:assert/strict'
import { PbfWriter } from 'pbf'
import { identify } from '../src/city/identify.js'
import { composeTile } from '../src/city/tile.js'

// A map tile in Europe, where one unit is about 45 centimetres.
const X = 8759, Y = 6088, GROUND = 20

/** The map's own form of some buildings: [about, rings in units of the tile]. */
function tileOf(layers) {
  const pbf = new PbfWriter()
  for (const [name, list] of Object.entries(layers)) pbf.writeMessage(3, (_, layer) => {
    const keys = [], values = [], index = (all, one) => all.includes(one) ? all.indexOf(one) : all.push(one) - 1
    layer.writeVarintField(15, 2)
    layer.writeStringField(1, name)
    for (const [about, rings] of list) layer.writeMessage(2, (_, feature) => {
      feature.writePackedVarint(2, Object.entries(about).flatMap(([key, value]) => [index(keys, key), index(values, value)]))
      feature.writeVarintField(3, 3)
      let at = [0, 0]
      const zigzag = v => v << 1 ^ v >> 31, step = p => { const by = [zigzag(p[0] - at[0]), zigzag(p[1] - at[1])]; at = p; return by }
      feature.writePackedVarint(4, rings.flatMap(([first, ...rest]) => [9, ...step(first), rest.length << 3 | 2, ...rest.flatMap(step), 15]))
    }, undefined)
    for (const key of keys) layer.writeStringField(3, key)
    for (const value of values) layer.writeMessage(4, (_, one) => typeof value === 'string' ? one.writeStringField(1, value) : typeof value === 'boolean' ? one.writeBooleanField(7, value) : one.writeDoubleField(3, value), undefined)
    layer.writeVarintField(5, 4096)
  }, undefined)
  const bytes = pbf.finish()
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
}

const round = (radius, n = 24, turn = 1) => Array.from({ length: n }, (_, i) => [2000 + Math.round(Math.cos(turn * i / n * 2 * Math.PI) * radius), 2000 + Math.round(Math.sin(turn * i / n * 2 * Math.PI) * radius)])
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

/** Everything drawn for one building with these parts, as corners above the ground: [east, north, up]. */
function drawn(type, whole, parts) {
  const buildings = tileOf({ building: [[{ id: 'whole', class: type, height: 44, has_parts: true }, whole]], building_part: parts.map(([about, rings], i) => [{ id: `part ${i}`, building_id: 'whole', ...about }, rings]) })
  const { mesh } = composeTile({ x: X, y: Y, streets: tileOf({}), buildings, grid: new Float32Array(17 * 17).fill(GROUND), gridSize: 17, maximum: 50, ground: false })
  const floats = new Float32Array(mesh.vertices.buffer ?? mesh.vertices), corners = []
  for (const i of mesh.indices) corners.push([...floats.subarray(i * 11, i * 11 + 3)])
  return corners
}

test('a dome with an eye, as in the Pantheon, is a dome', () => {
  const corners = drawn('temple', [round(61)], [[{ height: 44, roof_shape: 'dome', roof_height: 40 }, [round(61), round(9, 12, -1)]]])
  const tops = corners.map(([, , up]) => up)
  const high = Math.max(...tops), middle = [0, 1].map(k => corners.reduce((sum, p) => sum + p[k], 0) / corners.length)
  const reach = low => Math.max(...corners.filter(([, , up]) => up > low).map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1])))
  assert.ok(high - Math.min(...tops) > 38)
  // Narrower towards the top, and as wide as its eye there.
  assert.ok(reach(high - 1) < reach(high - 20) * .6, `${reach(high - 1)} of ${reach(high - 20)}`)
})

test('a part with a ridge on the map has one, whichever way it runs', () => {
  const ridge = about => {
    const corners = drawn('church', [box(1900, 1950, 2100, 2050)], [[{ height: 20, roof_shape: 'gabled', roof_height: 6, ...about }, [box(1900, 1950, 2100, 2050)]]])
    const high = Math.max(...corners.map(p => p[2])), top = corners.filter(p => p[2] > high - .1)
    return [0, 1].map(k => Math.max(...top.map(p => p[k])) - Math.min(...top.map(p => p[k])))
  }
  const [east, north] = ridge({}), across = ridge({ roof_orientation: 'across' })
  assert.ok(east > 80 && north < 1, `${east} ${north}`)
  assert.ok(across[0] < 1 && across[1] > 40, across.join(' '))
  // Without a word of the map it stays flat.
  const flat = ridge({ roof_shape: 'flat' })
  assert.ok(flat[0] > 80 && flat[1] > 40)
})

test('a cap that hangs over a tower gets columns, and a top that stands on one gets none', () => {
  const tower = [{ height: 20 }, [round(12, 8)]], cap = bottom => [{ height: bottom + 4, min_height: bottom, roof_shape: 'dome', roof_height: 3.5 }, [round(12, 8)]]
  const between = bottom => drawn('mosque', [round(40)], [tower, cap(bottom)]).filter(([, , up]) => up > GROUND + 20.5 && up < GROUND + bottom - .5 || Math.abs(up - GROUND - 19.95) < .02)
  assert.ok(between(24).length >= 8 * 6)
  assert.equal(between(20).length, 0)
})

test('temples and arenas mapped in parts are stone or glass, not flats', () => {
  const setting = { neighbours: 30, bigger: 900, typical: 200 }, pantheon = { area: 2600, long: 60, wide: 58, height: 44, type: 'temple', hasParts: true }
  assert.equal(identify(pantheon, setting), 'monument')
  assert.equal(identify({ ...pantheon, type: 'stadium', material: 'glass' }, setting), 'tower')
  assert.equal(identify({ ...pantheon, hasParts: false }, setting), 'civic')
})
