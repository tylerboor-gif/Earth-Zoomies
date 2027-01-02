import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { composeTile } from '../src/city/tile.js'
import { PARAPET, addParapet, adobeHeight, adobeLook, adobeShare, isAdobe, isUpland, markAdobe } from '../src/city/adobe.js'

test('Santa Fe and Taos are adobe, Albuquerque in part, Denver, Phoenix and Texas not at all', () => {
  assert.ok(adobeShare(35.69, -105.94) > .9 && adobeShare(36.4, -105.57) > .9)
  assert.ok(adobeShare(35.08, -106.65) > .2 && adobeShare(35.08, -106.65) < .6)
  for (const [lat, lon] of [[39.74, -104.99], [33.45, -112.07], [31.76, -106.49], [35.2, -101.8]]) assert.equal(adobeShare(lat, lon), 0)
  assert.ok(isUpland(35.68, -105.93) && !isUpland(35.75, -105.75))
})

test('a scan that saw a pitched roof, and a roof that the map names, stay', () => {
  const home = (key, more) => ({ key, seed: .5, area: 150, ...more }), all = [home('a'), home('b'), home('c', { roofShape: 'gabled' }), home('d'), home('e', { height: 40 })]
  markAdobe(all, { b: { wings: [{ shape: 'gable' }] }, d: { wings: [{ shape: 'flat' }] } }, 35.69, -105.94)
  assert.deepEqual(all.map(({ adobe }) => Boolean(adobe)), [true, false, false, true, false])
  assert.ok(isAdobe({ adobe: true, kind: 'shop' }) && !isAdobe({ adobe: true, kind: 'church' }) && !isAdobe({ adobe: true, kind: 'shop', core: true }))
})

test('homes are low and flat, and beams end below the parapet and outside the wall', () => {
  assert.ok(adobeHeight({ kind: 'house', area: 120 }, .3) < 4 && adobeHeight({ kind: 'apartments', area: 900 }, .3) < 10)
  const look = adobeLook({ wall: 1, below: {}, pitch: .4, garage: true }, .3)
  assert.ok(look.shape === 'flat' && look.garage && !look.below && look.colour[0] > look.colour[2])
  const walls = [], beams = []
  addParapet({ box: (...one) => walls.push(one), small: { box: (...one) => beams.push(one) } }, [0, 0], [10, 0], [0, -1], { eave: 103, colour: [180, 140, 100], seed: .4, beams: true })
  assert.equal(walls.length, 1)
  assert.equal(walls[0][5], 103 + PARAPET)
  assert.ok(beams.length > 5 && beams.every(([at,,,, , high]) => at[1] < 0 && high < 103))
})

test('the same houses are flat in Santa Fe and pitched in Ohio', () => {
  const bytes = readFileSync(new URL('../public/world/buildings/15074/9831.pbf', import.meta.url)), streets = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
  const pitched = (x, y) => { const homes = composeTile({ x, y, streets, grid: new Float32Array(33 * 33).fill(20), gridSize: 33, maximum: 1500 }).suburbBuildings.filter(({ kind }) => kind === 'house'); assert.ok(homes.length > 20 && homes.every(({ roof, floor }) => roof > floor)); return homes.filter(({ gable }) => gable).length / homes.length }
  const [here, there] = [pitched(3371, 6451), pitched(4416, 6162)]
  assert.ok(here < .25 && there > .6, `${here} and ${there}`)
})
