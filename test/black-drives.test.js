import test from 'node:test'
import assert from 'node:assert/strict'
import { drivesInWinter } from '../src/facts/winter-drives.js'

const SIDE = 400, SIZE = SIDE * 2, STREET = [134, 132, 130], LAWN = [84, 86, 62], BLACK = [66, 69, 76]
/** Homes in two rows above their streets, two pixels a metre, in a photograph where the lawn is as dark as fresh tarmac. paint(x, y, k) adds what lies before home k, in metres from the middle of its front. */
function photograph(paint) {
  const rgb = new Uint8Array(SIZE * SIZE * 3), roads = new Uint8Array(SIDE * SIDE), homes = []
  let seed = 7
  const roll = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) homes.push({ id: row * 6 + i, ring: [[i * 64 + 24, row * 150 + 60], [i * 64 + 40, row * 150 + 60], [i * 64 + 40, row * 150 + 72], [i * 64 + 24, row * 150 + 72]] })
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const mx = x / 2, my = y / 2, row = Math.floor(my / 150), down = my - row * 150 - 72, street = down >= 26 && down < 34 && row < 2, k = row * 6 + Math.floor(mx / 64)
    const tone = street ? STREET : row < 2 && mx < 384 && paint(mx % 64 - 32, down, k) || LAWN, noise = (roll() - .5) * 10
    tone.forEach((value, c) => { rgb[(y * SIZE + x) * 3 + c] = value + noise })
    if (street) roads[Math.floor(my) * SIDE + Math.floor(mx)] = 1
  }
  return drivesInWinter({ size: SIZE, rgb }, homes, { roads, width: SIDE, height: SIDE, metre: 1, side: SIDE })
}

test('a drive of fresh tarmac shows on a lawn that is as dark, and it is black', () => {
  const drives = photograph((x, down, k) => k !== 3 && down >= 0 && down < 26 && Math.abs(x - 5) < 1.5 ? BLACK : undefined)
  for (let k = 0; k < 12; k++) {
    const drive = drives.get(k)
    if (k === 3) assert.ok(!drive?.point)
    else assert.ok(drive.sure && !drive.pale && Math.abs(drive.point[0] - (k % 6 * 64 + 37)) < 1.1, `home ${k}`)
  }
})

test('dark shade before a house is no drive', () => {
  // As dark, and as yellow for its light as the lawn in the sun.
  const drives = photograph((x, down) => down >= 0 && down < 26 && Math.abs(x - 5) < 1.5 ? LAWN.map(value => value * .8) : undefined)
  assert.equal([...drives.values()].filter(({ point }) => point).length, 0)
})

test('where many are black, one that winds is found as well', () => {
  // It leaves the east side of house 2 and turns down to the street.
  const winds = (x, down) => down > -8 && down < -4 && x >= 8 && x < 22 || down > -8 && down < 26 && x >= 18 && x < 22
  const some = (x, down, k) => k === 2 ? winds(x, down) ? BLACK : undefined : down >= 0 && down < 26 && Math.abs(x - 5) < 1.5 ? BLACK : undefined
  const { traced, pale } = photograph(some).get(2)
  assert.ok(!pale && Math.abs(traced[0][0] - (2 * 64 + 40)) < 2 && Math.abs(traced.at(-1)[0] - (2 * 64 + 52)) < 2 && traced.at(-1)[1] > 97)
  assert.ok(!photograph((x, down, k) => k === 2 ? some(x, down, k) : undefined).get(2)?.point)
})
