import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Held, middlesOf } from '../place/held.js'

const NORTH = 111195, at = (east, north) => ({ tile: 'a', size: 8, lat: 40 + north / NORTH, lon: -80 + east / NORTH / Math.cos(40 * Math.PI / 180) })
const eye = (east, north, toEast, toNorth) => { const a = at(east, north), b = at(toEast, toNorth); return { lat: a.lat, lon: a.lon, toLat: b.lat, toLon: b.lon } }
const homes = { before: at(0, 40), behind: at(0, -40), far: at(0, 200), here: at(4, 0) }, news = { before: 1, behind: 2, far: 3, here: 4 }

test('a house does not change its shape while he looks at it from close by', () => {
  const held = new Held()
  held.look(eye(0, 0, 0, 50), 1000)
  assert.deepEqual(held.sift(news, id => homes[id], 1500), { behind: 2, far: 3 })
  assert.equal(held.release(2000).size, 0)
  // He turns round: the one that was before him changes, the one right beside him still waits.
  held.look(eye(0, 0, 0, -50), 3000)
  assert.deepEqual([...held.release(3100)], [['a', { before: 1 }]])
  held.look(eye(0, 300, 0, 350), 5000)
  assert.deepEqual([...held.release(5100)], [['a', { here: 4 }]])
  assert.equal(held.waiting.size, 0)
})

test('while he falls, and for an older game that does not tell where he looks, nothing waits', () => {
  const held = new Held()
  assert.deepEqual(held.sift(news, id => homes[id], 1500), news)
  held.look(eye(0, 0, 0, 50), 1000)
  assert.deepEqual(held.sift(news, id => homes[id], 9000), news)
})

test('newer news replaces what waits', () => {
  const held = new Held()
  held.look(eye(0, 0, 0, 50), 1000)
  held.sift({ before: 1 }, id => homes[id], 1100)
  held.sift({ before: 5 }, id => homes[id], 1200)
  assert.deepEqual([...held.release(9000)], [['a', { before: 5 }]])
  held.look(eye(0, 0, 0, 50), 10000)
  held.sift({ before: 6 }, id => homes[id], 10100)
  held.look(eye(0, 0, 0, -50), 11000)
  assert.deepEqual(held.sift({ before: 7 }, id => homes[id], 11100), { before: 7 })
  assert.equal(held.release(11200).size, 0)
})

test('the homes of a tile are found by their outlines', () => {
  // Two homes of 20 by 10 m in a tile of 1000 m: one in its middle, one 100 m east and 200 m north of that.
  const box = (u, v) => [4, u - .01, v - .005, u + .01, v - .005, u + .01, v + .005, u - .01, v + .005], spots = middlesOf({ rings: new Float32Array([...box(.5, .5), ...box(.6, .3)]), ids: ['one', 'two'] }, { x: 3, y: 4, lat: 40, lon: -80, wide: 1000 })
  const { tile, lat, lon, size } = spots.get('two'), there = at(100, 200)
  assert.equal(tile, '3/4')
  assert.ok(Math.abs(lat - there.lat) * NORTH < .1 && Math.abs(lon - there.lon) * NORTH < .1 && Math.abs(size - Math.hypot(20, 10) / 2) < .01)
  assert.ok(Math.abs(spots.get('one').lat - 40) < 1e-7)
})
