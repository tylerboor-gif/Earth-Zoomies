import test from 'node:test'
import assert from 'node:assert/strict'
import { ATLAS_WIDTH, ROW, SignAtlas, coverage } from '../src/city/sign-atlas.js'
import { addSigns, signText, streetFronts } from '../src/city/signs.js'

test('a sign says what a shop paints over its door', () => {
  assert.equal(signText('Blue Bottle Coffee (Shibuya)'), 'Blue Bottle Coffee')
  assert.equal(signText('CityMD - West Side'), 'CityMD')
  assert.equal(signText('ガガナラーメン極 渋谷店'), 'ガガナラーメン極')
  assert.equal(signText('Northwestern Medicine Immediate Care South Loop'), 'Northwestern Medicine')
  for (const name of [undefined, '', '7', '123', 'www.example.com']) assert.equal(signText(name), undefined)
})

test('names never overlap in the picture, and one name is drawn once', () => {
  const atlas = new SignAtlas(), rows = new Map()
  const first = atlas.place('Corner Deli', 0)
  assert.equal(atlas.place('Corner Deli', 0), first)
  let refused = 0
  for (let i = 0; i < 4000; i++) if (!atlas.place(`Shop number ${i}`, i % 5, i % 9 === 0)) refused++
  assert.ok(refused > 0)
  assert.ok(atlas.height <= 2048)
  for (const { x, y, width } of atlas.cells.values()) {
    assert.ok(x >= 0 && x + width <= ATLAS_WIDTH && y + ROW <= atlas.height)
    if (!rows.has(y)) rows.set(y, [])
    rows.get(y).push([x, x + width])
  }
  for (const row of rows.values()) row.sort((a, b) => a[0] - b[0]).forEach(([start], i) => assert.ok(!i || start >= row[i - 1][1]))
})

test('lettering keeps inside its own cell', () => {
  const width = 64, height = 64, data = new Uint8ClampedArray(width * height * 4).fill(255)
  const soft = coverage({ data, width, height }, [{ x: 4, y: 0, width: 20 }])
  assert.equal(soft[10 * width + 10], 255)
  assert.equal(soft[10 * width + 40], 0)
  assert.equal(soft[40 * width + 10], 0)
})

const EXTENT = 4096
function street(names, options = {}) {
  const building = { kind: 'shop', bottom: 0, height: 9, floor: 5, roof: 14, area: 400, x: 20, y: 10, seed: .3, metres: [[[0, 0], [40, 0], [40, 10], [0, 10]]], ...options }
  const written = [], fine = []
  const mesh = {
    fine, indices: [], family: 0, get count() { return written.length },
    vertex(point, u, v, cell, width, colour, normal, kind, flag) {
      written.push({ point, cell, width, kind, flag })
      return written.length - 1
    },
    upClose(build) { this.indices = fine; build() },
  }
  const poi = { length: names.length, extent: EXTENT, feature: i => ({ type: 1, properties: names[i], loadGeometry: () => [[{ x: names[i].x ?? 20, y: 1 }]] }) }
  const signs = addSigns(mesh, [building], {
    street: { poi }, extent: EXTENT, toMetres: (x, y) => [x, y], near: () => [building], inside: () => true, prepare() {},
    roadNear: x => ({ at: [x, -8], distance: 7 }), region: { eastern: false, british: false },
  })
  return { signs, written, mesh, building }
}

test('shops get a sign on the wall that faces the street, and never share a bay', () => {
  const names = Array.from({ length: 30 }, (_, i) => ({ name: `Cafe ${'abcdefghijklmnopqrstuvwxyzABCD'[i]}lpha`, class: 'cafe', subclass: 'cafe' }))
  const { signs, written, mesh, building } = street(names)
  assert.equal(building.fronts.length, 1)
  assert.deepEqual(building.fronts[0].n.map(Math.abs), [0, 1])
  // There is only room for some of them.
  assert.ok(signs.count > 3 && signs.count <= building.fronts[0].taken.length)
  assert.ok(written.every(({ point, kind }) => kind === 7 && point.every(Number.isFinite) && point[1] < 0 && point[2] > 5 && point[2] < 14))
  assert.ok(mesh.fine.every(index => index < written.length))
})

test('bus stops, art and basements get no sign', () => {
  const { signs, written } = street([
    { name: 'Main & 1st', class: 'bus', subclass: 'bus_stop' }, { name: 'Big Horse', class: 'art_gallery', subclass: 'artwork' },
    { name: 'Deep Bar', class: 'bar', subclass: 'bar', level: -1 }, { name: 'High Bar', class: 'bar', subclass: 'bar', level: 9 },
  ])
  assert.equal(signs, undefined)
  assert.equal(written.length, 0)
})

test('homes and upper parts of a building have no shop fronts', () => {
  const ring = [[[0, 0], [9, 0], [9, 9], [0, 9]]], roadNear = () => ({ at: [4, -5], distance: 5 })
  assert.equal(streetFronts({ kind: 'house', bottom: 0, height: 6, metres: ring }, roadNear).length, 0)
  assert.equal(streetFronts({ kind: 'office', bottom: 30, height: 60, metres: ring }, roadNear).length, 0)
})
