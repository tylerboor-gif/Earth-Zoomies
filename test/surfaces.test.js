import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { SURFACES } from '../src/surfaces/catalog.js'
import { halve, packFour, packTwo } from '../src/surfaces/compress.js'
import { order } from '../src/surfaces/library.js'
import { surfacesShared } from '../src/surfaces/shader.js'

const five = (word, at) => [(word >> 11 & 31) / 31, (word >> 5 & 63) / 63, (word & 31) / 31][at] * 255

function unpackChannel(bytes, at) {
  const high = bytes[at], low = bytes[at + 1], steps = [high, low]
  for (let i = 1; i < 7; i++) steps.push(((7 - i) * high + i * low) / 7)
  return Array.from({ length: 16 }, (_, i) => {
    const bit = i * 3, half = bit >= 24 ? 5 : 2, shift = bit % 24
    const word = bytes[at + half] | bytes[at + half + 1] << 8 | bytes[at + half + 2] << 16
    return steps[word >> shift & 7]
  })
}

function unpackColour(bytes, at) {
  const first = bytes[at] | bytes[at + 1] << 8, last = bytes[at + 2] | bytes[at + 3] << 8
  return Array.from({ length: 16 }, (_, i) => {
    const step = [0, 1, 1 / 3, 2 / 3][bytes[at + 4 + (i >> 2)] >> (i & 3) * 2 & 3]
    return [0, 1, 2].map(c => five(first, c) * (1 - step) + five(last, c) * step)
  })
}

test('a packed block comes back close to what went in', () => {
  const pixels = new Uint8Array(64)
  for (let i = 0; i < 16; i++) pixels.set([40 + i * 9, 60 + i * 8, 200 - i * 7, i * 17], i * 4)
  const packed = packFour(pixels, 4)
  assert.equal(packed.length, 16)
  const heights = unpackChannel(packed, 0), colours = unpackColour(packed, 8)
  for (let i = 0; i < 16; i++) {
    assert.ok(Math.abs(heights[i] - pixels[i * 4 + 3]) <= 20)
    colours[i].forEach((v, c) => assert.ok(Math.abs(v - pixels[i * 4 + c]) <= 28, `pixel ${i} channel ${c}: ${v} for ${pixels[i * 4 + c]}`))
  }
  const flat = packTwo(new Uint8Array(32).fill(128), 4)
  assert.ok([...unpackChannel(flat, 0), ...unpackChannel(flat, 8)].every(v => v === 128))
})

test('smaller sizes keep the brightness', () => {
  assert.deepEqual([...halve(new Uint8Array([0, 200, 200, 0]), 2, 1)], [100])
  assert.ok(Math.abs(halve(new Uint8Array([0, 200, 200, 0]), 2, 1, 1)[0] - 141) <= 1)
})

test('every surface has its pictures and its name in the shader', () => {
  assert.equal(new Set(order().map(([, layer]) => layer)).size, SURFACES.length)
  assert.ok(SURFACES.length <= 30, 'one bit of an integer says whether a layer is there')
  for (const { name, metres } of SURFACES) {
    for (const kind of ['colour', 'form']) assert.ok(fs.existsSync(`public/world/surfaces/${name}-${kind}.webp`), name)
    assert.ok(metres > 0)
  }
  assert.match(surfacesShared, /const int SCAN_LAWN = 0;/)
  assert.match(surfacesShared, /const int SCAN_OLD_ASPHALT = /)
  assert.doesNotMatch(surfacesShared, /\/\*/)
})
