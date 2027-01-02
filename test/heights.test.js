import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heightsAround } from '../src/city/heights.js'

const street = (heights, more = {}) => heights.map((height, i) => ({ id: `${i}`, key: `${i}`, centre: [i * 14, 0], area: 200, bottom: 0, touching: true, seed: i / 20, height, ...more }))

test('a house without a height in a street of five storeys is as high as its neighbours', () => {
  const whole = street([19.6, 16.5, 22.7, undefined, 19.6, 19.6, 16.5, 22.7])
  const tall = heightsAround(whole)(whole[3], 'shop')
  assert.ok(tall >= 16.5 && tall <= 22.7, `${tall}`)
})

test('storeys count where the map has no metres', () => {
  const whole = street([1, 2, 3, 4, 5, 6, 7]).map((one, i) => ({ ...one, height: undefined, floors: i === 3 ? undefined : 6 }))
  assert.ok(Math.abs(heightsAround(whole)(whole[3], 'apartments') - 19.6) < .01)
})

test('in a low street, in a court, and for churches and garages its own use says more', () => {
  const low = street([4.5, 5, 4, undefined, 4.6, 5, 6]), high = street([19, 20, 19, undefined, 19, 20, 19])
  assert.equal(heightsAround(low)(low[3], 'house'), undefined)
  assert.equal(heightsAround(high)({ ...high[3], touching: false }, 'shop'), undefined)
  assert.equal(heightsAround(high)({ ...high[3], area: 40 }, 'shop'), undefined)
  for (const kind of ['church', 'garage', 'pavilion', 'warehouse']) assert.equal(heightsAround(high)(high[3], kind), undefined)
  assert.ok(heightsAround(high)({ ...high[3], touching: false, area: 2000 }, 'civic') >= 19)
})

test('where nobody around has a height, the town has', () => {
  const far = street(Array(24).fill(16)), lone = { ...far[0], id: 'x', key: 'x', centre: [900, 900], height: undefined }
  const tall = heightsAround([...far, lone])(lone, 'rowhouse')
  assert.ok(tall > 11 && tall < 16, `${tall}`)
  assert.equal(heightsAround([...far.slice(0, 10), lone])(lone, 'rowhouse'), undefined)
})

test('a tower over a whole block, and what a laser measured with its own rules, say nothing about the street', () => {
  const whole = [...street([undefined]), ...street(Array(8).fill(160), { hasParts: true })].map((one, i) => ({ ...one, id: `${i}` }))
  assert.equal(heightsAround(whole)(whole[0], 'shop'), undefined)
})
