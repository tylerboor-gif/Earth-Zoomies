import assert from 'node:assert/strict'
import test from 'node:test'
import { PbfWriter } from 'pbf'
import { clearBays, findBays, parkingOf } from '../place/parking.js'

/** A street map with one line in it: what it is, and two ends out of 4096. */
function streetTile(about, [[x, y], [u, v]]) {
  const pbf = new PbfWriter(), zig = value => value << 1 ^ value >> 31
  pbf.writeMessage(3, (_, layer) => {
    layer.writeVarintField(15, 2)
    layer.writeStringField(1, 'transportation')
    layer.writeMessage(2, (_, feature) => {
      feature.writePackedVarint(2, Object.keys(about).flatMap((_, i) => [i, i]))
      feature.writeVarintField(3, 2)
      feature.writePackedVarint(4, [9, zig(x), zig(y), 10, zig(u - x), zig(v - y)])
    }, undefined)
    for (const key of Object.keys(about)) layer.writeStringField(3, key)
    for (const value of Object.values(about)) layer.writeMessage(4, (_, one) => one.writeStringField(1, value), undefined)
    layer.writeVarintField(5, 4096)
  }, undefined)
  return pbf.finish()
}

// A lot of grey tarmac 200 m wide with one lane through its middle, cars in every third place, and grass around it.
const size = 1024, wide = 512, metre = size / wide
const photo = () => {
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) pixels.set(Math.abs(x - 512) < 200 && Math.abs(y - 512) < 40 ? [150, 150, 150, 255] : [50, 110, 60, 255], (y * size + x) * 4)
  return pixels
}
const streets = streetTile({ class: 'service', service: 'parking_aisle' }, [[1348, 2048], [2748, 2048]])

test('bays line the lanes of a car park and leave the grass alone', () => {
  const pixels = photo(), empty = findBays({ size, pixels }, undefined, { rings: new Float32Array(0), streets, wide })
  assert.ok(empty.length / 6 > 100, `${empty.length / 6} bays`)
  for (let i = 0; i < empty.length; i += 6) {
    assert.equal(empty[i + 4], 0)
    assert.ok(Math.abs(empty[i] * size - 512) < 200 && Math.abs(empty[i + 1] * size - 512) < 40)
  }
  // A dark car in one of them.
  const [u, v] = [empty[60] * size, empty[61] * size]
  for (let y = Math.round(v - 2.2 * metre); y < v + 2.2 * metre; y++) for (let x = Math.round(u - .9 * metre); x < u + .9 * metre; x++) pixels.set([40, 38, 36, 255], (y * size + x) * 4)
  const bays = findBays({ size, pixels }, undefined, { rings: new Float32Array(0), streets, wide }), full = bays.filter((_, i) => i % 6 === 4 && bays[i])
  assert.equal(full.length, 1)
  clearBays({ size, pixels }, bays, wide)
  assert.ok(pixels[(Math.round(v) * size + Math.round(u)) * 4] > 100, 'the flat car is gone')
  const { lines, cars } = parkingOf(bays, new Float32Array(66 * 66).fill(7), 66, wide, wide, { region: 'america' })
  assert.ok(cars.length === 7 || cars.length === 0)
  assert.ok(lines.position.length / 12 >= 100)
})

test('beside a lane that is no aisle cars stand only near a large building', () => {
  const pixels = photo(), lane = streetTile({ class: 'service' }, [[1248, 2048], [2848, 2048]])
  // Cars in every other place along the whole lane, as furrows look.
  for (let x = 312; x < 712; x++) for (const y of [512 - 6.15 * metre, 512 + 6.15 * metre]) if (Math.floor((x - 314.9) / metre / 2.7) % 2) for (let k = -4; k < 5; k++) pixels.set([40, 38, 36, 255], (Math.round(y + k) * size + x) * 4)
  const bays = rings => findBays({ size, pixels }, undefined, { rings: new Float32Array(rings), streets: lane, wide })
  assert.equal(bays([]).length, 0)
  // A house is not enough, a shop is, and only for what lies near it.
  assert.equal(bays([4, .33, .4, .35, .4, .35, .42, .33, .42]).length, 0)
  const some = bays([4, .3, .37, .36, .37, .36, .43, .3, .43])
  assert.ok(some.length > 0 && some.every((value, i) => i % 6 || value < .6), `${some.length / 6} bays`)
})

test('no bays where a house stands', () => {
  const rings = new Float32Array([4, .3, .45, .7, .45, .7, .55, .3, .55])
  assert.equal(findBays({ size, pixels: photo() }, undefined, { rings, streets, wide }).length, 0)
})
