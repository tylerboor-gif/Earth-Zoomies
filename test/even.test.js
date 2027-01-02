import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evenGrass, LAWN } from '../place/even.js'

const picture = (size, colourAt) => {
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const [r, g, b] = colourAt(x, y); pixels.set([b, g, r, 255], (y * size + x) * 4) }
  return { size, pixels }
}
const at = ({ size, pixels }, x, y) => [2, 1, 0].map(c => pixels[(y * size + x) * 4 + c])

test('two tiles whose lawns were photographed in different light agree on their green', () => {
  const one = picture(512, () => [70, 95, 70]), two = picture(512, () => [120, 126, 92])
  const before = Math.max(...[0, 1, 2].map(c => Math.abs(at(one, 500, 200)[c] - at(two, 10, 200)[c])))
  evenGrass(one); evenGrass(two)
  const a = at(one, 500, 200), b = at(two, 10, 200)
  assert.ok(Math.max(...a.map((value, c) => Math.abs(value - b[c]))) < before * .6, `${a} and ${b}`)
  assert.ok(Math.abs(a[0] / a[1] - LAWN[0] / LAWN[1]) < .06)
})

test('roofs, sand and water keep their colour', () => {
  const colours = [[150, 140, 130], [205, 185, 150], [40, 60, 90]], drawn = picture(256, (x, y) => y < 128 ? [80, 105, 66] : colours[x % 3])
  evenGrass(drawn)
  for (const x of [30, 31, 32]) assert.deepEqual(at(drawn, x, 200), colours[x % 3])
})

test('emerald and yellow patches of one lawn come close to each other, as light and as dark as before', () => {
  const patches = [[62, 104, 68], [108, 112, 48]], drawn = picture(512, x => patches[x >> 4 & 1]), light = ([r, g, b]) => r * .3 + g * .59 + b * .11, tint = ([r, g]) => r / g
  const spread = list => Math.abs(tint(list[0]) - tint(list[1]))
  evenGrass(drawn)
  const after = [at(drawn, 264, 200), at(drawn, 280, 200)]
  assert.ok(spread(after) < spread(patches) * .5, after.join(' and '))
  assert.ok(light(after[1]) > light(after[0]))
})
