import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dress, identify } from '../src/city/identify.js'
import { stonePyramid } from '../src/city/landmarks.js'
import { pitchedRoof, wings } from '../src/city/roofs.js'
import { composeTile } from '../src/city/tile.js'

const suburb = { land: 'residential', neighbours: 30, bigger: 18, typical: 190 }
const country = { neighbours: 1, bigger: 200, typical: 200 }
const home = { area: 210, long: 19, wide: 11 }

test('an ordinary home with no tags is a house, in a suburb and in the country', () => {
  assert.equal(identify(home, suburb), 'house')
  assert.equal(identify(home, country), 'house')
  // Long ranch houses used to turn into white office blocks on landing.
  assert.equal(identify({ area: 380, long: 34, wide: 12 }, suburb), 'house')
  assert.equal(identify({ area: 380, long: 34, wide: 12 }, country), 'house')
})

test('other buildings are told apart by size, height and surroundings', () => {
  assert.equal(identify({ area: 38, long: 7, wide: 5.5 }, suburb), 'garage')
  assert.equal(identify({ area: 900, long: 45, wide: 20 }, country), 'barn')
  assert.equal(identify({ area: 5200, long: 90, wide: 60 }, { land: 'industrial', neighbours: 12, bigger: 100, typical: 900 }), 'warehouse')
  assert.equal(identify({ area: 1800, long: 50, wide: 36, height: 28 }, { land: 'commercial', neighbours: 20, bigger: 300, typical: 800 }), 'office')
  assert.equal(identify({ area: 2400, long: 60, wide: 40, height: 210 }, { land: 'commercial', neighbours: 20, bigger: 300, typical: 800 }), 'tower')
})

test('a name tells a seat of government, a palace, a hotel or a gate from a shop, a warehouse or a barn', () => {
  const town = { land: 'commercial', neighbours: 20, bigger: 300, typical: 800, core: true, touching: false }
  assert.equal(identify({ area: 21700, long: 200, wide: 150, height: 15, place: 'gift_shop', name: 'Rayburn House Office Building' }, town), 'civic')
  assert.equal(identify({ area: 4900, long: 90, wide: 60, height: 10, name: 'Palazzo Venezia' }, { ...country, neighbours: 20 }), 'civic')
  assert.equal(identify({ area: 1290, long: 45, wide: 30, name: 'Darwaza-i-Rauza' }, country), 'civic')
  assert.equal(identify({ area: 1290, long: 45, wide: 30, hasParts: true }, country), 'civic')
  assert.equal(identify({ area: 640, long: 40, wide: 16, name: 'Hotel Alpenblick' }, country), 'apartments')
  // And what they are not.
  assert.equal(identify({ area: 900, long: 45, wide: 20, name: 'Miller Farm Barn 2' }, country), 'barn')
  assert.equal(identify({ area: 5900, long: 90, wide: 66, height: 10, place: 'casino_shop', name: 'The Forum Shops at Caesars Palace Hotel' }, town), 'shop')
  assert.equal(identify({ area: 300, long: 20, wide: 15, name: 'Palazzo Rossi', height: 18 }, { ...town, touching: true }), identify({ area: 300, long: 20, wide: 15, height: 18 }, { ...town, touching: true }))
})

test('no houses, sheds or garages stand among the towers or in a city park', () => {
  const centre = { ...suburb, land: undefined, core: true }, park = { ...suburb, land: 'park' }
  const small = { area: 38, long: 7, wide: 5.5 }, hut = { area: 9, long: 3, wide: 3 }
  for (const setting of [centre, park]) {
    assert.equal(identify(home, setting), 'pavilion')
    assert.equal(identify(small, setting), 'kiosk')
    assert.equal(identify(hut, setting), 'kiosk')
  }
  // A lone home beside a country park is still a home.
  assert.equal(identify(home, { ...country, land: 'park' }), 'house')
})

test('a home gets a pitched roof wherever it is, and a tower never does', () => {
  for (const style of ['america', 'europe']) {
    for (const seed of [.1, .4, .8]) assert.notEqual(dress('house', style, seed, { height: 6 }).shape, 'flat')
  }
  assert.equal(dress('tower', 'america', .3, { height: 200 }).shape, 'flat')
})

test('an old house below the towers stays a house, unless it is a lone one between large blocks', () => {
  const house = { area: 266, long: 21, wide: 15, height: 11.6, type: 'house' }
  assert.equal(identify(house, { core: true, neighbours: 25, bigger: 30, typical: 230 }), 'house')
  assert.equal(identify(house, { core: true, neighbours: 25, bigger: 10, typical: 900 }), 'rowhouse')
  assert.equal(identify(house, { core: true, neighbours: 25, bigger: 30, typical: 230, touching: true }), 'rowhouse')
})

test('an L-shaped house gets one ridge for each wing', () => {
  const ring = [[0, 0], [18, 0], [18, 8], [8, 8], [8, 17], [0, 17]]
  assert.equal(wings(ring).rectangles.length, 2)
  const roof = pitchedRoof(ring, { shape: 'gable', pitch: .5, eave: .4 })
  assert.equal(roof.rectangles, 2)
  assert.ok(roof.rise > 1.5 && roof.rise < 5)
  assert.ok(roof.planes.flat(2).every(Number.isFinite))
})

test('a bundled city tile becomes complete, finite geometry', () => {
  const folder = new URL('../public/world/buildings/', import.meta.url)
  const [name] = readdirSync(folder, { recursive: true }).filter(path => /\.pbf$/.test(path))
    .sort((a, b) => statSync(new URL(b, folder)).size - statSync(new URL(a, folder)).size)
  const [y, x] = name.replace('.pbf', '').split(/[\\/]/).map(Number).reverse()
  const bytes = readFileSync(new URL(name, folder))
  const tile = composeTile({ x, y, streets: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    grid: new Float32Array(129 * 129).fill(20), gridSize: 129, maximum: 1500 })
  assert.ok(tile.suburbBuildings.length > 50)
  assert.ok(tile.mesh.indices.length > 10000)
  const vertices = tile.mesh.vertices.byteLength / 44
  assert.ok(tile.mesh.indices.every(index => index < vertices))
  // The blocks hold every triangle once, and each one lies inside its block's bounds.
  const { blocks, indices } = tile.mesh, floats = new Float32Array(tile.mesh.vertices.buffer ?? tile.mesh.vertices)
  let next = 0
  for (const { start, count, low, high } of blocks) {
    assert.equal(start, next)
    next += count
    for (let i = start; i < start + count; i++) {
      for (let axis = 0; axis < 3; axis++) {
        const value = floats[indices[i] * 11 + axis]
        assert.ok(value >= low[axis] - .01 && value <= high[axis] + .01)
      }
    }
  }
  assert.equal(next, indices.length)
  assert.ok(tile.suburbBuildings.every(({ roof, floor }) => Number.isFinite(roof) && roof > floor - 1))
})

test('the pyramids at Giza are pyramids, not office blocks', () => {
  const khufu = { area: 52900, long: 230, wide: 230, height: 138.8, floors: 40, subtype: 'entertainment', roofShape: 'pyramidal', roofHeight: 138 }
  assert.equal(identify(khufu, { land: undefined, neighbours: 3, bigger: 900, typical: 100 }), 'monument')
  assert.notEqual(identify({ ...khufu, roofHeight: 12 }, { land: 'commercial', neighbours: 30, bigger: 900, typical: 900 }), 'monument')
  // A small one without a height is known by its name.
  assert.equal(identify({ area: 350, long: 21, wide: 17, name: 'Subsidiary pyramid', roofShape: 'pyramidal' }, country), 'monument')
  // Stone from the ground to the point, with no wall under it.
  const vertices = [], mesh = { indices: [], get count() { return vertices.length }, vertex: (p, u, v, width, top, colour, normal) => vertices.push({ p, normal }) }
  const sides = stonePyramid(mesh, [[0, 0], [230, 0], [230, 230], [0, 230]], 58, 60, 138)
  assert.equal(sides.length, 4)
  for (const [a, b, peak] of sides) {
    assert.deepEqual(peak, [115, 115, 198])
    assert.ok(a[2] === 58 && b[2] === 58)
  }
  for (const { p, normal } of vertices) assert.ok(normal[2] > .4 && normal[0] * (p[0] - 115) + normal[1] * (p[1] - 115) >= 0)
})
