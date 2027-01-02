import assert from 'node:assert/strict'
import test from 'node:test'
import { heightOf, trueHeights } from '../src/facts/true-heights.js'

const home = (i, height, floors, more = {}) => ({ id: i, centre: [i % 6 * 25, Math.floor(i / 6) * 30], area: 150, height, listed: true, facts: { home: true, floors }, ...more })
const street = (height, floors) => Array.from({ length: 24 }, (_, i) => home(i, height, floors))
const put = whole => { trueHeights(whole, () => whole); return whole }

test('a home of two floors is not as low as the map says', () => {
  const [one] = put(street(4.5, 2))
  assert.equal(one.height, heightOf(2))
  assert.equal(one.storeys, 2)
})

test('a height that fits the floors stays', () => assert.equal(put(street(7.1, 2))[0].height, 7.1))

test('one home as high as a tower becomes a home, and so does the garage behind it', () => {
  const whole = [...street(4.9, 1), home(24, 15.7, 1), home(25, 12.4, 0, { listed: false, facts: undefined, area: 60 })]
  put(whole)
  assert.equal(whole[24].height, heightOf(1))
  assert.equal(whole[25].height, undefined)
})

test('where the whole map is off by some metres, shops and schools come down with the homes', () => {
  const whole = [...street(11.2, 1), home(24, 13.6, 1, { area: 2400, facts: { home: false, floors: 1 } })]
  put(whole)
  assert.ok(Math.abs(whole[24].height - 7.3) < .01)
  assert.equal(whole[0].height, 4.9)
})

test('what somebody measured in an old city stays: row houses, and a small tower without homes around it', () => {
  const rows = street(11.5, 3).map(one => ({ ...one, touching: true })), tower = { id: 99, centre: [2000, 0], area: 120, height: 14 }
  put([...rows, tower])
  assert.equal(rows[0].height, 11.5)
  assert.equal(rows[0].storeys, undefined)
  assert.equal(tower.height, 14)
})

test('abroad there is no list, and nothing changes', () => {
  const whole = street(4.5, 2).map(({ facts, listed, ...one }) => one)
  put(whole)
  assert.ok(whole.every(({ height }) => height === 4.5))
})
