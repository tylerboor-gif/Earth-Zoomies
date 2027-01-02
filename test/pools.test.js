import test from 'node:test'
import assert from 'node:assert/strict'
import { findPools } from '../src/facts/pools.js'
import { dryRims, poolsOf } from '../place/pools.js'
import { leavePools } from '../place/grass.js'
import { FINE } from '../place/cover.js'

// A yard of 200 m in pixels of half a metre, with one house in its middle.
const SIZE = 400, WIDE = 200, HOUSE = [4, .45, .45, .55, .45, .55, .55, .45, .55]
const yard = () => { const data = new Uint8Array(SIZE * SIZE * 3); for (let i = 0; i < data.length; i += 3) data.set([104, 118, 84], i); return data }
const paint = (data, inside, colour) => { for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (inside((x + .5) / 2 - 100, 100 - (y + .5) / 2)) data.set(colour, (y * SIZE + x) * 3) }
const disc = (e, n, radius) => (x, y) => Math.hypot(x - e, y - n) < radius
const box = (e, n, long, deep) => (x, y) => Math.abs(x - e) < long / 2 && Math.abs(y - n) < deep / 2
const find = (data, known = [], rings = HOUSE) => findPools({ size: SIZE, data, step: 3, red: 0 }, rings, known, WIDE)
const WATER = [20, 190, 215], GLARE = [160, 233, 232]
const areaOf = ({ ring }) => ring.reduce((sum, far) => sum + far * far, 0) / ring.length * Math.PI

test('a round pool and a dug one are found in their places and sizes', () => {
  const data = yard()
  paint(data, disc(24, 10, 3.5), WATER)
  paint(data, box(-26, -12, 10, 5), WATER)
  const found = find(data).sort((a, b) => a.u - b.u)
  assert.equal(found.length, 2)
  const [dug, round] = found
  assert.ok(round.round && !dug.round)
  assert.ok(Math.hypot((round.u - .5) * WIDE - 24, (.5 - round.v) * WIDE - 10) < .6)
  assert.ok(Math.abs(round.ring[0] - 3.5) < .5)
  assert.ok(Math.abs(dug.ring[0] - 5) < .8 && Math.abs(dug.ring[6] - 2.5) < .8, 'long from west to east')
})

test('a pool in the glare of the sun keeps its whole size, and its neighbour stays another', () => {
  const data = yard()
  paint(data, disc(24, 10, 3.8), GLARE)
  paint(data, disc(25, 11, 2), WATER)
  paint(data, disc(24, 4.9, 1.7), WATER)
  const found = find(data).sort((a, b) => areaOf(b) - areaOf(a))
  assert.equal(found.length, 2)
  assert.ok(areaOf(found[0]) > 36 && areaOf(found[0]) < 56, `${areaOf(found[0])}`)
  assert.ok(areaOf(found[1]) < 16)
})

test('blue roofs, tarpaulins, shade, pools on the map and water far from homes are none', () => {
  const data = yard()
  paint(data, disc(0, 0, 3), WATER)
  paint(data, box(25, 20, 3, 4.4), WATER)
  paint(data, disc(-25, 0, 3), [62, 84, 110])
  paint(data, disc(0, 28, 3), WATER)
  paint(data, disc(88, -88, 3), WATER)
  assert.deepEqual(find(data, [[.5, .5 - 28 / WIDE]]), [])
})

test('the water stands over the ground, no blade grows in it, and no puddle lies beside it', () => {
  const pool = { u: .6, v: .4, round: true, ring: Array(24).fill(3.5) }, size = 9, grid = new Float32Array(size * size).fill(12)
  const mesh = poolsOf([pool], grid, size, WIDE, WIDE)
  assert.ok(mesh)
  const bits = new Uint8Array(FINE * FINE / 8).fill(255), at = (u, v) => { const k = Math.floor(v * FINE) * FINE + Math.floor(u * FINE); return bits[k >> 3] >> (k & 7) & 1 }
  leavePools(bits, [pool], WIDE, WIDE)
  assert.equal(at(.6, .4), 0)
  assert.equal(at(.6 + 3.9 / WIDE, .4), 0)
  assert.equal(at(.6 + 4.6 / WIDE, .4), 1)
  const pixels = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) pixels.set(Math.hypot((x + .5) / 2 - 120, (y + .5) / 2 - 80) < 5 ? [215, 190, 20, 255] : [84, 118, 104, 255], (y * SIZE + x) * 4)
  dryRims({ size: SIZE, pixels }, [pool], WIDE)
  assert.deepEqual([...pixels.slice((160 * SIZE + 248) * 4, (160 * SIZE + 248) * 4 + 3)], [84, 118, 104])
})
