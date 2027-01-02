import test from 'node:test'
import assert from 'node:assert/strict'
import { ownLawns } from '../src/yards/lawns.js'

const box = (x, y) => [[x - 8, y - 6], [x + 8, y - 6], [x + 8, y + 6], [x - 8, y + 6]]

test('two lawns side by side each get a tone of their own, with an edge half way between the houses', () => {
  const width = 200, height = 100, soft = new Uint8Array(100 * 50 * 4)
  // The left one is a little darker in the photograph, with blotches.
  for (let y = 0; y < 50; y++) for (let x = 0; x < 100; x++) { const light = x < 50 ? 0 : 20, k = (y * 100 + x) * 4; soft[k] = 80 + light + (x * 7 + y) % 9; soft[k + 1] = 100 + light; soft[k + 2] = 60 + light }
  const mown = ownLawns({ soft, width, height, metre: 1.5 }, [{ id: 'one', ring: box(70, 50) }, { id: 'two', ring: box(130, 50) }], new Uint8Array(width * height).fill(1), () => true)
  const at = (x, y) => soft[(y * 100 + x) * 4 + 1], tone = (x, y) => mown[y * 100 + x]
  assert.equal(tone(40, 25), tone(48, 25))
  assert.notEqual(tone(48, 25), tone(51, 25))
  assert.ok(tone(40, 25) <= 1 && tone(40, 25) >= .8)
  assert.ok(Math.abs(at(49, 25) - at(50, 25)) > 5)
})

test('a garage shares the lawn of its house, and nothing changes without homes', () => {
  const map = { soft: new Uint8Array(50 * 50 * 4).fill(90), width: 100, height: 100, metre: 1 }, homely = new Uint8Array(10000).fill(1)
  const garage = [[60, 40], [66, 40], [66, 46], [60, 46]]
  assert.equal(ownLawns(map, [{ id: 'garage', ring: garage }], homely, () => true), undefined)
  const mown = ownLawns(map, [{ id: 'house', ring: box(40, 40) }, { id: 'garage', ring: garage }], homely, () => true)
  assert.equal(mown[20 * 50 + 20], mown[21 * 50 + 31])
})
