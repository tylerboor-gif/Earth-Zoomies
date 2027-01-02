import assert from 'node:assert/strict'
import test from 'node:test'
import { kindFor, NUMBERS, plantYards, treeRow, treesIn } from '../src/facts/yard-trees.js'
import { crownKinds, LOOKS, looksOf } from '../src/facts/winter-trees.js'
import { KIND, SPECIES } from '../src/plants/species.js'

function scanOf(things) {
  const east = [], north = [], kind = [], above = []
  let seed = 5
  const luck = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let i = 0; i < 60000; i++) {
    const x = luck() * 80 - 40, y = luck() * 80 - 40, z = Math.max(0, ...things.map(one => one(x, y, luck) ?? 0))
    east.push(x); north.push(y); kind.push(z ? 1 : 2); above.push(z || luck() * .05)
  }
  return [{ east: Float32Array.from(east), north: Float32Array.from(north), kind: Uint8Array.from(kind) }, Float32Array.from(above)]
}
const crown = (cx, cy, wide, tall, base) => (x, y, luck) => { const away = Math.hypot(x - cx, y - cy) / wide; return away < 1 ? base + (tall - base) * Math.sqrt(1 - away * away) * (.75 + luck() * .25) : undefined }
const house = [[-20, -10], [-6, -10], [-6, 0], [-20, 0]], roof = (x, y) => x > -20 && x < -6 && y > -10 && y < 0 ? 4 : undefined

test('finds each tree and bush of a yard with its height and width, and no house', () => {
  const found = treesIn(...scanOf([crown(10, 10, 5, 12, 3), crown(-10, 15, 1, 1.4, .6), roof]), [house], [], 40)
  assert.equal(found.length, 2, JSON.stringify(found.map(({ x, y, tall }) => [x, y, tall])))
  const [tree, bush] = found.sort((a, b) => b.tall - a.tall)
  assert.ok(Math.hypot(tree.x - 10, tree.y - 10) < .6 && Math.abs(tree.tall - 12) < .8 && Math.abs(tree.wide - 5) < .8, JSON.stringify(tree))
  assert.ok(Math.hypot(bush.x + 10, bush.y - 15) < .5 && bush.tall < 1.6 && bush.wide < 1.5, JSON.stringify(bush))
})

test('wires and fences are no trees', () => {
  const wire = (x, y, luck) => Math.abs(y - 5) < .05 ? 8 + luck() * .1 : undefined, fence = (x, y, luck) => Math.abs(x - 20) < .12 ? luck() * 1.8 : undefined
  assert.equal(treesIn(...scanOf([wire, fence]), [], [{ a: [20, -40], b: [20, 40] }], 40).length, 0)
})

test('a kind is as wide as the tree that the scan shows', () => {
  for (const [tall, width, green] of [[12, 11, 2], [18, 9, 2], [22, 9, 1], [6, 1.4, 1], [5, 2.5, 1], [9, 8, 0]]) {
    const { kind, tall: high } = kindFor(tall, width, KIND.maple, green, .4)
    assert.ok(Math.abs(high / tall - 1) < .36, `${tall} ${high}`)
    assert.ok(Math.abs(high * SPECIES[kind].spread / width - 1) < .4, `${SPECIES[kind].id} ${tall} by ${width}: ${high * SPECIES[kind].spread}`)
    if (green === 1) assert.ok(!SPECIES[kind].broad)
  }
})

test('yards get the trees of the scan, woods keep theirs, and a shadow on the lawn is none', () => {
  const ground = () => 100, old = [[10.5, 10, 100, 7, KIND.maple, .3, .5, .5], [-10, -10, 100, 8, KIND.maple, .3, .5, .5], [30, 30, 100, 15, KIND.oak, .3, .5, .5], [60, 60, 100, 15, KIND.oak, .3, .5, .5]]
  const rows = new Float32Array([treeRow({ x: 10, y: 10, tall: 12, wide: 5, slim: 1, turn: 0, base: 3, cone: .3 }), treeRow({ x: 0, y: 20, tall: 1.2, wide: 1.8, slim: .2, turn: 0, base: .6, cone: .3 }), treeRow({ x: 0, y: -20, tall: 1.4, wide: 1.5, slim: 1, turn: 0, base: .6, cone: .1 })].flat())
  assert.equal(rows.length, 3 * NUMBERS)
  const { trees, bushes } = plantYards(old, { rows, reach: 50, middle: [0, 0], crowns: [], years: 6, leaves: (x, y) => y < -15 ? 0 : 1, bare: (x, y) => x < 0 && y < 0, closed: x => x > 25, ground })
  assert.deepEqual(trees.map(([x]) => x), [30, 60, 10])
  assert.ok(Math.abs(trees.at(-1)[3] - 12) < 2.5)
  // The third is a car: nothing is green there.
  assert.ok(bushes.length > 1 && bushes.every(([, y, , tall, kind]) => Math.abs(y - 20) < .1 && tall < 2.2 && kind === KIND.shrub), JSON.stringify(bushes))
})

test('a tree that was felled since the scan goes when it stood alone', () => {
  const tree = (x, y, tall = 14) => treeRow({ x, y, tall, wide: 5, slim: 1, turn: 0, base: 3, cone: .3 }), rows = new Float32Array([tree(-30, 0), tree(20, 0), tree(25, 0), tree(20, 6), tree(0, 30, 5), tree(0, -30)].flat())
  const { trees } = plantYards([[-31, 1, 0, 8, KIND.maple, .3, .5, .5]], { rows, reach: 50, middle: [0, 0], crowns: [], years: 6, leaves: () => 1, gone: (x, y) => y > -20, bare: () => false, closed: () => false, ground: () => 0 })
  assert.deepEqual(trees.map(([x, y]) => [x, y]), [[20, 0], [25, 0], [20, 6], [0, 30], [0, -30]])
})

test('winter tells an evergreen from a bare tree', () => {
  const size = 400, rgb = new Uint8Array(size * size * 3)
  for (let i = 0; i < size * size; i++) { const x = i % size, y = Math.floor(i / size), luck = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, paint = y < 20 ? [150, 150, 150] : Math.hypot(x - 100, y - 200) < 9 ? [25 + luck * 30, 45 + luck * 40, 35 + luck * 25] : [150 + luck * 12, 145 + luck * 12, 110 + luck * 10]; rgb.set(paint, i * 3) }
  const spots = Array.from({ length: 100 }, (_, i) => [i * 3 + 10, 10]), winter = { size, rgb }
  assert.equal(looksOf(winter, 100, 200, 2, [1, 1, 150]).length, LOOKS.length)
  const kinds = crownKinds(winter, [{ x: .25, y: .5, radius: 4 }, { x: .75, y: .5, radius: 4 }, { x: .001, y: .5, radius: 4 }], spots, 200)
  assert.equal(kinds[0], 1)
  assert.notEqual(kinds[1], 1)
  assert.equal(kinds[2], 0, 'nobody knows at the edge')
})
