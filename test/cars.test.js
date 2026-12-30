import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { fileSize, Garage } from '../src/cars/fleet.js'
import { CARS, CAR_STRIDE, carSolids, parkedCar, pickCar } from '../src/cars/parking.js'
import { contains, GRID_SIZE, onlyChanges, withThings } from '../src/city/tile.js'

const FOLDER = new URL('../public/world/cars/', import.meta.url)

test('every car has the size of a real one, and its models are complete', () => {
  const far = fs.statSync(new URL('far.bin', FOLDER)).size
  for (const { name, long, wide, high, sizes } of CARS) {
    assert.ok(long > 3.7 && long < 5.7 && wide > 1.6 && wide < 2.05 && high > 1.35 && high < 2, name)
    const near = fs.statSync(new URL(`${name}.bin`, FOLDER)).size
    sizes.forEach(({ at, corners, indices, wide: large, glass }, size) => {
      assert.ok(at + corners * 20 + indices * (large ? 4 : 2) <= (size < 2 ? near : far), `${name} ${size}`)
      assert.ok(at % 4 === 0 && glass <= indices && indices % 3 === 0)
    })
    for (const picture of ['colour', 'shape', 'metal']) assert.ok(fs.existsSync(new URL(`${name}-${picture}.webp`, FOLDER)))
  }
})

test('taxis drive in New York only, and every number picks a car', () => {
  const taxi = CARS.findIndex(({ name }) => name === 'taxi'), kinds = city => new Set(Array.from({ length: 900 }, (_, i) => pickCar({ region: 'america', city }, i / 900, true).kind))
  assert.ok(kinds('york').has(taxi))
  assert.ok(!kinds('chicago').has(taxi))
  assert.equal(kinds('york').size, CARS.length)
})

test('a car is solid from bumper to bumper, with its cabin on top', () => {
  CARS.forEach(({ long, high }, kind) => {
    const boxes = carSolids(kind, [10, 20], [0, 1], 5), ends = side => boxes.map(({ middle, reach }) => middle[1] + side * reach)
    assert.ok(Math.abs(Math.max(...ends(1)) - Math.min(...ends(-1)) - long) < .05)
    assert.ok(boxes.every(({ low }) => low < 5))
    assert.ok(Math.abs(Math.max(...boxes.map(box => box.high)) - 5 - high) < .1)
  })
})

test('a car leans with the street', () => {
  const [, x, y, , heading, , pitch] = parkedCar(0, [3, 4], [1, 0], 0, [1, 2, 3], x => x * .1)
  assert.deepEqual([x, y, heading], [3, 4, 0])
  assert.ok(Math.abs(pitch - Math.atan(.1)) < 1e-6)
  assert.equal(parkedCar(0, [0, 0], [1, 0], 0, [0, 0, 0]).length, CAR_STRIDE)
})

test('cars that come with a better plan of a street are solid, and those that go are not', () => {
  const thing = x => ({ rings: [[[x, 100], [x + 20, 100], [x + 20, 110], [x, 110]].map(([a, b]) => ({ x: a, y: b }))], bounds: [x, 100, x + 20, 110], thing: true })
  const house = { rings: [[{ x: 0, y: 0 }]], bounds: [0, 0, 1, 1] }, empty = Array.from({ length: GRID_SIZE ** 2 }, () => [])
  empty[0].push(house)
  const first = withThings(empty, [thing(100)], 4096)
  const { things } = onlyChanges({ suburbBuildings: [], things: [thing(2000)] }, 0)
  const later = withThings(first, things, 4096).flat()
  assert.ok(later.includes(house))
  assert.ok(later.some(item => contains(item, 2010, 105)))
  assert.ok(!later.some(item => contains(item, 110, 105)))
})

test('a car file that arrives damaged is left out, and does not stop the game', async t => {
  const page = '<!doctype html>'
  t.mock.method(globalThis, 'fetch', async () => new Response(page))
  t.mock.method(console, 'warn', () => {})
  const garage = new Garage()
  await garage.want('far.bin', 1000, () => assert.fail('it was used'))
  assert.equal(garage.waiting.length, 0)
  await garage.want('far.bin', page.length, bytes => bytes.byteLength)
  assert.deepEqual(garage.waiting, [page.length])
})

test('the files have the size the game expects', () => {
  const real = name => fs.statSync(new URL(name, FOLDER)).size
  assert.equal(real('far.bin'), fileSize(CARS.flatMap(({ sizes }) => sizes.slice(2))))
  for (const { name, sizes } of CARS) assert.equal(real(`${name}.bin`), fileSize(sizes.slice(0, 2)), name)
})
