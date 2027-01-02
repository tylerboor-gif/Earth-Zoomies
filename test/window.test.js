import test from 'node:test'
import assert from 'node:assert/strict'
import { cutLand, pieceAt, settled, uncut, wholeOnes } from '../place/window.js'

const box = (u, v, half) => [4, u - half, v - half, u + half, v - half, u + half, v + half, u - half, v + half]
const streets = { layers: { transportation: { extent: 4096, length: 1, feature: () => ({ type: 2, properties: { class: 'minor' }, loadGeometry: () => [[{ x: 2048, y: 2048 }, { x: 3072, y: 2048 }]] }) } } }
const land = { rings: new Float32Array([...box(.55, .6, .002), ...box(.1, .1, .002), ...box(.52, .6, .002)]), ids: ['here', 'far', 'rim'], streets, wide: 1800, circles: [[.6, .6, 12], [.1, .1, 12]] }

test('the piece lies around the spot, on the steps of the photograph, and never outside the tile', () => {
  assert.deepEqual(pieceAt([.5, .5], 4096, 1024, 256, 260), { u: .375, v: .375, share: .25 })
  assert.deepEqual(pieceAt([.01, .99], 4096, 1024, 256, 260), { u: 0, v: .75, share: .25 })
  // A little beyond the edge its homes are still near, further out none is.
  assert.deepEqual(pieceAt([1.05, .5], 4096, 1024, 256, 260), { u: .75, v: .375, share: .25 })
  assert.equal(pieceAt([1.1, .5], 4096, 1024, 256, 260), undefined)
})

test('a piece is a small tile of its own, and what is found in it goes back to its place', () => {
  const piece = { u: .5, v: .5, share: .25 }, own = cutLand(land, piece)
  assert.deepEqual(own.ids, ['here', 'rim'])
  assert.equal(own.wide, 450)
  assert.equal(own.circles.length, 1)
  assert.ok(Math.abs(own.circles[0][0] - .4) < 1e-6)
  const { transportation: roads } = own.streets.layers, [line] = roads.feature(0).loadGeometry()
  assert.deepEqual(line, [{ x: 0, y: 0 }, { x: 4096, y: 0 }])
  const back = uncut({ drives: { here: [.2, .4, 3, 0, 1], none: [0, 0, 0] }, walks: [{ id: 'here', half: 1.5, points: [[0, 0], [1, 1]] }], parked: new Float32Array([.5, .5, 7, 8]), pools: [{ u: .5, v: .5, round: true }], told: { here: { point: [.2, .4], width: 3, sure: true, front: { along: [1, 0], out: [0, 1], wall: .4 } }, none: { none: true } }, roofs: { here: [1, 2, 3] } }, piece)
  assert.deepEqual(back.drives, { here: [.55, .6, 3, 0, 1], none: [0, 0, 0] })
  assert.deepEqual(back.walks[0].points, [[.5, .5], [.75, .75]])
  assert.deepEqual([...back.parked], [.625, .625, 7, 8])
  assert.deepEqual([back.pools[0].u, back.pools[0].v, back.pools[0].round], [.625, .625, true])
  assert.deepEqual(back.roofs, { here: [1, 2, 3] })
  assert.deepEqual([back.told.here.point, back.told.here.front.wall, back.told.here.width, back.told.none], [[.55, .6], .6, 3, { none: true }])
})

test('homes at a cut side wait for the whole tile, those at the edge of the tile do not', () => {
  const piece = { u: .5, v: .5, share: .25 }, own = cutLand(land, piece), found = { drives: { here: [0, 0, 3], rim: [0, 0, 3] }, walks: [{ id: 'rim' }, { id: 'here' }, { points: [] }] }
  const left = wholeOnes(found, own, piece, 45)
  assert.deepEqual(Object.keys(left.drives), ['here'])
  assert.deepEqual(left.walks, [{ id: 'here' }, { points: [] }])
  const edge = cutLand({ ...land, rings: new Float32Array(box(.01, .6, .002)), ids: ['edge'] }, { u: 0, v: .5, share: .25 })
  assert.deepEqual(Object.keys(wholeOnes({ drives: { edge: [0, 0, 3] }, walks: [] }, edge, { u: 0, v: .5, share: .25 }, 45).drives), ['edge'])
})

test('no drive and no parked car of the first look changes when the whole tile comes', () => {
  const first = { piece: { u: .5, v: .5, share: .25 }, drives: { a: [.6, .6, 3] }, walks: [{ id: 'a', at: 'first' }, { at: 'first walk' }], parked: new Float32Array([.6, .6, 1, 1]) }
  const all = { drives: { a: [.61, .6, 5], b: [.1, .1, 3] }, walks: [{ id: 'a', at: 'later' }, { id: 'b', at: 'later' }, { at: 'walk' }], parked: new Float32Array([.61, .61, 2, 2, .1, .1, 3, 3]) }
  const both = settled(all, first)
  assert.deepEqual(both.drives, { a: [.6, .6, 3], b: [.1, .1, 3] })
  assert.deepEqual(both.walks, [{ id: 'b', at: 'later' }, { at: 'walk' }, { id: 'a', at: 'first' }])
  assert.deepEqual([...both.parked].map(value => Math.round(value * 10) / 10), [.1, .1, 3, 3, .6, .6, 1, 1])
  assert.equal(settled(all, undefined).drives, all.drives)
})
