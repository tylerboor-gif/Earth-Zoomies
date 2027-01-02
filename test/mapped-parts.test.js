import { otherWall } from '../place/openings.js'
import { PlaceMesh } from '../place/record.js'
import { BARE, SLOTS, skinOf } from '../place/skin.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PbfWriter } from 'pbf'
import { identify, massOf } from '../src/city/identify.js'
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

test('the windows of a high church climb its whole wall, and those of a small one stay as they were', () => {
  const windows = (width, top, flag = 3) => otherWall({ kind: 12, flag, seed: .4, colour: [180, 170, 148], width, top }).openings.filter(({ type }) => type === 'window'), high = list => Math.max(...list.map(({ y, hy }) => y + hy))
  for (const [width, top] of [[40, 30], [12, 60], [60, 22]]) {
    const list = windows(width, top)
    assert.ok(high(list) > top * .6 && high(list) < top - 1, `${top} m: ${high(list)}`)
    for (const { x, hx } of list) assert.ok(x - hx > .3 && x + hx < width - .3)
  }
  const small = windows(20, 7)
  assert.equal(small.length, 5)
  assert.deepEqual([small[0].hx, Number(high(small).toFixed(2))], [.48, 5.04])
  // No window cuts into the door.
  for (const { x, hx } of windows(40, 30, 1).filter(({ y, hy }) => y - hy < 3)) assert.ok(Math.abs(x - 20) - hx > 1)
})

test('a bell tower of which the map knows the height but not the spire gets one', () => {
  const corners = drawn('tower', [box(1987, 1987, 2013, 2013)], [[{ height: 28 }, [box(1987, 1987, 2013, 2013)]], [{ height: 32, min_height: 28 }, [box(1985, 1985, 2015, 2015)]]])
  const high = Math.max(...corners.map(([, , up]) => up)), tip = corners.filter(([, , up]) => up > high - .5), wide = k => Math.max(...tip.map(p => p[k])) - Math.min(...tip.map(p => p[k]))
  assert.ok(high > GROUND + 43, `${high}`)
  assert.ok(wide(0) < 2 && wide(1) < 2, `${wide(0)} ${wide(1)}`)
})

test('a palace among the sights has windows, a castle, a statue and a hall of columns have none', () => {
  const setting = { neighbours: 30, bigger: 900, typical: 200 }, palace = { area: 5200, long: 150, wide: 50, height: 24, subtype: 'entertainment', hasParts: true, name: 'Procuratie Nuove', columns: 0 }
  assert.equal(identify(palace, setting), 'civic')
  for (const other of [{ columns: 46 }, { name: 'Castel Sant\'Angelo' }, { name: 'Statue of Liberty' }, { area: 170, height: 98 }]) assert.equal(identify({ ...palace, ...other }, setting), 'monument')
  assert.equal(identify({ ...palace, material: 'glass' }, setting), 'tower')
})

test('a building of which the map has only one corner as a part stands whole', () => {
  const whole = box(1900, 1900, 2100, 2100), corner = [{ height: 8 }, [box(1900, 1900, 1940, 1940)]]
  const width = corners => { const xs = corners.filter(p => p[2] > GROUND + 3).map(p => p[0]); return Math.max(...xs) - Math.min(...xs) }
  const corners = drawn('apartments', [whole], [corner])
  assert.ok(width(corners) > 85, `${width(corners)} m wide`)
  // As high as the map has the whole.
  assert.ok(Math.max(...corners.map(p => p[2])) > GROUND + 43)
  // A gate is open between its parts, and so is what stands on columns.
  assert.ok(width(drawn('temple', [whole], [corner])) < 30)
})

test('a room on the roof does not hang in the air', () => {
  const corners = drawn('office', [box(1900, 1900, 2100, 2100)], [[{ height: 47, min_height: 44 }, [box(1980, 1980, 2020, 2020)]]])
  assert.ok(Math.min(...corners.map(p => p[2])) < GROUND + 1)
})

test('parts that are the whole building get nothing added', () => {
  const halves = [[{ height: 12 }, [box(1900, 1900, 2000, 2100)]], [{ height: 44 }, [box(2000, 1900, 2100, 2100)]]]
  const corners = drawn('office', [box(1900, 1900, 2100, 2100)], halves), xs = corners.map(p => p[0]), west = Math.min(...xs)
  assert.ok(Math.max(...corners.filter(p => p[0] < west + 30).map(p => p[2])) < GROUND + 20)
})

test('a skyscraper of which the map knows only the lobby is one, and a palace with a tower is not', () => {
  const setting = { neighbours: 20, touching: true, bigger: 20, typical: 900, core: true }, whole = { area: 6000, long: 90, wide: 70, height: 7, type: 'office', hasParts: true }
  const tower = massOf(whole, [{ area: 5000, height: 220, bottom: 0 }, { area: 1000, height: 20, bottom: 0 }])
  assert.ok(tower > 150 && tower <= 220)
  assert.equal(identify({ ...whole, mass: tower }, setting), 'tower')
  const palace = massOf({ area: 20000 }, [{ area: 300, height: 96, bottom: 0 }, { area: 19000, height: 20, bottom: 0 }, { area: 300, height: 30, bottom: 20 }])
  assert.ok(palace < 25)
  assert.equal(identify({ area: 20000, long: 260, wide: 90, height: 11, subtype: 'entertainment', hasParts: true, mass: palace, name: 'Palace' }, setting), 'civic')
})

test('a dome is there from afar, too', () => {
  const part = (about, ring, i) => [{ id: `part ${i}`, building_id: 'whole', ...about }, [ring]]
  const buildings = tileOf({ building: [[{ id: 'whole', class: 'cathedral', height: 80, has_parts: true }, [round(90)]]],
    building_part: [part({ height: 30 }, round(90), 0), part({ height: 70, min_height: 30, roof_shape: 'dome', roof_height: 40 }, round(60), 1), part({ height: 80, min_height: 70 }, round(12), 2)] })
  const mesh = new PlaceMesh()
  composeTile({ x: X, y: Y, streets: tileOf({}), buildings, grid: new Float32Array(17 * 17).fill(GROUND), gridSize: 17, maximum: 50, ground: false, mesh })
  mesh.finish()
  const skin = skinOf(mesh, mesh.ranges.find(({ building }) => building?.id === 'whole'), BARE), ups = new Set()
  for (let i = 2; i < skin.position.length; i += 3) ups.add(Math.round((skin.position[i] - GROUND) / 5) * 5)
  for (const up of [30, 50, 60, 70, 80]) assert.ok(ups.has(up), `nothing ${up} metres up, only ${[...ups].sort((a, b) => a - b)}`)
})

test('a tower of which only the top is a part stands on the ground', () => {
  const corners = drawn('monument', [round(16)], [[{ height: 84, min_height: 80, roof_shape: 'pyramidal', roof_height: 2 }, [round(16)]]])
  assert.ok(Math.min(...corners.map(p => p[2])) < GROUND + 2 && Math.max(...corners.map(p => p[2])) > GROUND + 78)
  for (const up of [20, 50, 75]) assert.ok(corners.some((p, i) => { const three = corners.slice(i - i % 3, i - i % 3 + 3).map(q => q[2] - GROUND); return Math.min(...three) <= up && Math.max(...three) >= up }), `nothing ${up} metres up`)
})

test('a dome far higher than wide is a dome with a lantern', () => {
  const corners = drawn('cathedral', [round(60)], [[{ height: 114, roof_shape: 'dome', roof_height: 60 }, [round(60)]]]), middle = [0, 1].map(k => corners.reduce((sum, p) => sum + p[k], 0) / corners.length)
  const reach = (low, high) => Math.max(0, ...corners.filter(([, , up]) => up > GROUND + low && up < GROUND + high).map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1])))
  assert.ok(reach(93, 116) < 7 && reach(93, 116) > 1, `${reach(93, 116)} metres wide near the top`)
  assert.ok(reach(50, 60) > 20)
})

test('what is left between parts with gables ends below them', () => {
  // As the old town hall of Prague is mapped: 22 m with its roof, the parts only with their floors.
  const buildings = tileOf({ building: [[{ id: 'whole', class: 'public', height: 22, num_floors: 4, roof_shape: 'gabled', roof_height: 7, has_parts: true }, [box(1900, 1900, 2100, 2100)]]],
    building_part: [[{ id: 'wing', building_id: 'whole', num_floors: 4, roof_shape: 'gabled' }, [box(1900, 1900, 2100, 1960)]]] })
  const { mesh } = composeTile({ x: X, y: Y, streets: tileOf({}), buildings, grid: new Float32Array(17 * 17).fill(GROUND), gridSize: 17, maximum: 50, ground: false })
  const floats = new Float32Array(mesh.vertices.buffer ?? mesh.vertices), up = []
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [...floats.subarray(mesh.indices[i + k] * 11, mesh.indices[i + k] * 11 + 3)]), [u, v] = [b, c].map(p => p.map((value, k) => value - a[k]))
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    if (Math.abs(n[2]) > .5 * Math.hypot(...n)) for (const p of [a, b, c]) up.push([p[1], p[2] - GROUND])
  }
  const ups = up.map(([, z]) => z)
  assert.ok(Math.max(...ups) > 18 && Math.max(...ups) < 26, `the ridge at ${Math.max(...ups)}`)
  assert.ok(ups.filter(z => z > 14.5 && z < 16.1).length >= 6 && !ups.some(z => Math.abs(z - 22) < .05), 'the rest ends at 15 m')
})

test('the pyramid of the Louvre is made of panes', () => {
  const buildings = tileOf({ building: [[{ id: 'whole', class: 'museum', height: 21, roof_shape: 'pyramidal', facade_material: 'glass', '@name': 'Pyramide du Louvre' }, [box(1960, 1960, 2040, 2040)]]] }), mesh = new PlaceMesh()
  composeTile({ x: X, y: Y, streets: tileOf({}), buildings, grid: new Float32Array(17 * 17).fill(GROUND), gridSize: 17, maximum: 50, ground: false, mesh })
  mesh.finish()
  for (const [detail, least] of [[BARE, 30], [2, 200]]) {
    const skin = skinOf(mesh, mesh.ranges.find(({ building }) => building?.id === 'whole'), detail), panes = skin.sections.find(({ slot }) => SLOTS[slot] === 'Glass')
    assert.ok(panes?.count / 3 > least, `${panes?.count / 3} triangles of glass`)
    for (let k = panes.first; k < panes.first + panes.count; k++) {
      const i = skin.indices[k]
      for (const side of [0, 1]) assert.ok(Math.abs(skin.uv[i * 2 + side]) <= skin.colour[i * 4 + 1 + side] / 80 + .02, 'a corner lies outside its pane')
    }
  }
})

test('what is left between many parts is as high as most of them', () => {
  const wing = (ring, about = {}) => [{ num_floors: 3, ...about }, [ring]], whole = box(1900, 1900, 2100, 2100)
  const up = drawn('public', [whole], [wing(box(1900, 1900, 2100, 1930)), wing(box(1900, 2070, 2100, 2100)), wing(box(1900, 1930, 1930, 2070)), wing(box(2070, 1930, 2100, 2070), { num_floors: 8 })]).map(p => p[2] - GROUND)
  // 44 metres is what the map says about the whole, with its tower.
  assert.ok(!up.some(z => z > 31) && up.some(z => z > 28), `${Math.max(...up)}`)
})

test('the roof of a filling station stands on posts', () => {
  const buildings = tileOf({ building: [[{ id: 'whole', class: 'roof', height: 5.5 }, [box(1980, 1985, 2050, 2015)]]] })
  const { mesh } = composeTile({ x: X, y: Y, streets: tileOf({}), buildings, grid: new Float32Array(17 * 17).fill(GROUND), gridSize: 17, maximum: 50, ground: false })
  const floats = new Float32Array(mesh.vertices.buffer ?? mesh.vertices), feet = new Set()
  for (const i of mesh.indices) { const [x, y, z] = floats.subarray(i * 11, i * 11 + 3); if (z < GROUND + .5) feet.add(`${Math.round(x / 2)} ${Math.round(y / 2)}`) }
  assert.ok(feet.size >= 6 && feet.size <= 40, `${feet.size} feet`)
})
