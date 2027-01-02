import assert from 'node:assert/strict'
import test from 'node:test'
import { CAR_STRIDE } from '../src/cars/parking.js'
import { furnishHomes, HomeYards, PROP } from '../src/city/home-street.js'

/** One straight street of 200 metres, furnished. Returns how many things of each sort stand on it. */
function furnished({ bridge = false, downtown = false, homes = true } = {}) {
  const yards = new HomeYards(), props = []
  if (homes) for (let x = 20; x < 200; x += 20) yards.home([x, 15], [0, -1], 3, .5)
  const mesh = { downtown, cars: [], indices: [], vertex: () => 0, props: { push: (...prop) => props.push(prop) } }
  const edge = {
    points: [[0, 0], [200, 0]], line: { width: 8, bridge }, cls: 'minor', city: false,
    half: 4, length: 200, start: 0, stop: 200, clear: 200, at: s => ({ p: [s, 0], normal: [0, 1] }),
  }
  furnishHomes(mesh, yards, [edge], {
    groundAt: () => 0, plot: { at: () => 0, mark() {} }, own: () => true, clear: () => true, chance: () => .1, liftOf: () => 0,
    stand() {}, block() {}, style: { region: 'america' }, bits: { TAKEN: 1, BUILDING: 2, ROAD: 4 },
  })
  return { cars: mesh.cars.length / CAR_STRIDE, poles: props.filter(([prop]) => prop === PROP.pole || prop === PROP.transformer).length }
}

test('a street of homes has parked cars, and poles with wires', () => {
  const { cars, poles } = furnished()
  assert.ok(cars > 0 && poles > 1, `${cars} cars, ${poles} poles`)
})

test('bridges, downtowns and streets without homes have neither', () => {
  for (const place of [{ bridge: true }, { downtown: true }, { homes: false }]) assert.deepEqual(furnished(place), { cars: 0, poles: 0 }, JSON.stringify(place))
})

test('a home without a drive leaves its car at the kerb, unless one stands there', () => {
  const taken = new Set(), yards = new HomeYards(), mesh = { cars: [], indices: [], vertex: () => 0, props: { push() {} } }
  for (const [x, seed] of [[20, .1], [29, .1], [31, .1]]) yards.curb([x, 15], { at: [x, 0], half: 4, distance: 15 }, seed)
  furnishHomes(mesh, yards, [], {
    groundAt: () => 0, plot: { at: (x, y) => taken.has(`${Math.round(x)}/${Math.round(y)}`) ? 1 : 0, mark: (x, y) => taken.add(`${Math.round(x)}/${Math.round(y)}`) }, own: () => true, clear: () => true, chance: () => .1, liftOf: () => 0,
    stand() {}, block() {}, style: { region: 'america' }, bits: { TAKEN: 1, BUILDING: 2, ROAD: 4, CROSSING: 8 },
  })
  assert.equal(mesh.cars.length / CAR_STRIDE, 2)
  // North of the street they stand heading west, on the right side.
  assert.ok(Math.abs(mesh.cars[4] - Math.PI) < .01)
})

test('cars stand along the drive that the photograph shows, and never on the lawn beside it', () => {
  const stood = laid => {
    const yards = new HomeYards(), mesh = { cars: [], indices: [], vertex: () => 0, props: { push() {} } }
    yards.laid = laid
    for (let i = 0; i < 30; i++) yards.drive([i * 50, 30], [0, -1], { at: [i * 50, 0], half: 4, distance: 30 }, 3, .013 + i * .0329, undefined, true)
    furnishHomes(mesh, yards, [], {
      groundAt: () => 0, plot: { at: () => 0, mark() {} }, own: () => true, clear: () => true, chance: () => .9, liftOf: () => 0,
      stand() {}, block() {}, style: { region: 'america' }, bits: { TAKEN: 1, BUILDING: 2, ROAD: 4, CROSSING: 8 },
    })
    return Array.from({ length: mesh.cars.length / CAR_STRIDE }, (_, i) => mesh.cars.slice(i * CAR_STRIDE, (i + 1) * CAR_STRIDE))
  }
  // Every drive leaves its door to the east.
  const cars = stood(Array.from({ length: 30 }, (_, i) => ({ half: 1.5, line: [[i * 50, 30.5], [i * 50 + 20, 30.5], [i * 50 + 20, 4]] })))
  assert.ok(cars.length > 10, `${cars.length} cars`)
  for (const [, x, y, , heading] of cars) assert.ok(Math.abs(y - 30.5) < .01 && x % 50 > 2 && Math.abs(Math.sin(heading)) < .01, `${x} ${y} ${heading}`)
  assert.equal(stood([]).length, 0)
})
