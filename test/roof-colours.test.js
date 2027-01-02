import test from 'node:test'
import assert from 'node:assert/strict'
import { roofColours, sameRoofs, sheetMetal } from '../src/facts/roof-colours.js'

const SIZE = 512, WIDE = 234
// A street and three homes as a camera sees them that makes everything a little yellow and hazy: brown, slate blue, nearly white.
const albedo = { lawn: [.06, .09, .035], street: [.165, .165, .165], brown: [.14, .09, .06], slate: [.07, .085, .12], white: [.45, .45, .45], shade: [0, 0, 0] }
const homes = [['brown', 60, 60], ['slate', 180, 60], ['white', 300, 60]]
function picture({ step = 3, red = 0, gain = [1.5, 1.35, 1.1], haze = 20, hidden } = {}) {
  const data = new Uint8Array(SIZE * SIZE * step).fill(255)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const home = homes.find(([, left, top]) => x >= left && x < left + 40 && y >= top && y < top + 30)
    let of = albedo[y > 200 && y < 222 ? 'street' : y > 480 ? 'shade' : home ? home[0] : 'lawn'], sun = home ? y < home[2] + 15 ? 1.3 : .7 : 1
    if (home && home[0] === hidden) of = albedo.lawn
    const at = (y * SIZE + x) * step, order = [red, 1, 2 - red]
    for (let c = 0; c < 3; c++) data[at + order[c]] = Math.round(haze + (255 - haze) * Math.min(1, of[c] * sun * gain[c]) ** (1 / 2.2))
  }
  return { size: SIZE, data, step, red }
}
const land = { rings: new Float32Array(homes.flatMap(([, x, y]) => [4, ...[[x, y], [x + 40, y], [x + 40, y + 30], [x, y + 30]].flat().map(value => value / SIZE)])), ids: homes.map(([name]) => name) }
const spots = Array.from({ length: 500 }, (_, i) => [i, 211])
const linear = value => (value / 255) ** 2.2

test('The colour of a roof is told against the grey street, whatever the camera makes of it', () => {
  for (const camera of [{}, { step: 4, red: 2, gain: [1.1, 1.3, 1.6], haze: 45 }]) {
    const found = roofColours(picture(camera), land, spots, WIDE)
    for (const [name] of homes) {
      const grey = found[name].reduce((sum, value) => sum + linear(value), 0) / 3, real = albedo[name].reduce((sum, value) => sum + value, 0) / 3
      assert.ok(grey > real * .75 && grey < real * 1.3, `${name}: ${grey.toFixed(3)} for ${real.toFixed(3)}`)
    }
    assert.ok(found.brown[0] > found.brown[1] + 15 && found.brown[1] > found.brown[2], String(found.brown))
    assert.ok(found.slate[2] > found.slate[0] + 10, String(found.slate))
    assert.ok(Math.max(...found.white) - Math.min(...found.white) < 12, String(found.white))
  }
})

test('A roof under leaves has no colour, and without a street nobody can tell one', () => {
  assert.deepEqual(Object.keys(roofColours(picture({ hidden: 'brown' }), land, spots, WIDE)), ['slate', 'white'])
  assert.deepEqual(roofColours(picture(), land, [], WIDE), {})
})

test('Two photographs of one roof give its middle, unless a tree shaded it in one', () => {
  assert.deepEqual(sameRoofs({ a: [100, 100, 100], b: [30, 30, 30], c: [90, 80, 70] }, { a: [110, 120, 130], b: [120, 110, 100], d: [60, 60, 60] }),
    { a: [105, 110, 115], b: [120, 110, 100], c: [90, 80, 70], d: [60, 60, 60] })
})

test('Bright red, blue and white roofs are sheet metal, slate blue, brown and grey ones shingles', () => {
  for (const tone of [[116, 75, 73], [62, 108, 130], [80, 115, 126], [172, 177, 183], [148, 152, 162]]) {
    const paint = sheetMetal(tone)
    assert.ok(paint && Math.max(...paint) > Math.max(...tone) && Math.max(...paint) <= 212, `${tone}: ${paint}`)
    assert.equal(paint.indexOf(Math.max(...paint)), tone.indexOf(Math.max(...tone)))
  }
  for (const tone of [[46, 54, 82], [107, 70, 64], [85, 62, 55], [98, 52, 54], [120, 118, 116], [40, 40, 42]]) assert.equal(sheetMetal(tone), undefined, String(tone))
})
