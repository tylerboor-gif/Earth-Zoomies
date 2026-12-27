import assert from 'node:assert/strict'
import test from 'node:test'
import { furnishHomes, HomeYards, PROP } from '../src/city/home-street.js'

/** One straight street of 200 metres, furnished. Returns how many things of each sort stand on it. */
function furnished({ bridge = false, downtown = false, homes = true } = {}) {
  const yards = new HomeYards(), props = []
  if (homes) for (let x = 20; x < 200; x += 20) yards.home([x, 15], [0, -1], 3, .5)
  const mesh = { downtown, indices: [], vertex: () => 0, props: { push: (...prop) => props.push(prop) } }
  const edge = {
    points: [[0, 0], [200, 0]], line: { width: 8, bridge }, cls: 'minor', city: false,
    half: 4, length: 200, start: 0, stop: 200, clear: 200, at: s => ({ p: [s, 0], normal: [0, 1] }),
  }
  furnishHomes(mesh, yards, [edge], {
    groundAt: () => 0, plot: { at: () => 0, mark() {} }, own: () => true, clear: () => true, chance: () => .1, liftOf: () => 0,
    stand() {}, block() {}, style: { region: 'america' }, bits: { TAKEN: 1, BUILDING: 2, ROAD: 4 },
    models: Array(4).fill({ long: 4.6, wide: 1.9, heights: [1, 1.5] }), colours: [[0, 0, 0]],
  })
  return { cars: props.filter(([prop]) => prop < 4).length, poles: props.filter(([prop]) => prop === PROP.pole || prop === PROP.transformer).length }
}

test('a street of homes has parked cars, and poles with wires', () => {
  const { cars, poles } = furnished()
  assert.ok(cars > 0 && poles > 1, `${cars} cars, ${poles} poles`)
})

test('bridges, downtowns and streets without homes have neither', () => {
  for (const place of [{ bridge: true }, { downtown: true }, { homes: false }]) assert.deepEqual(furnished(place), { cars: 0, poles: 0 }, JSON.stringify(place))
})
