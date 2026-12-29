import assert from 'node:assert/strict'
import test from 'node:test'
import { CAR, CARS, CAR_STRIDE } from '../src/cars/parking.js'
import { besideCar, parkedAround } from '../src/plants/beside-cars.js'

const car = (x, y, heading = 0) => [CAR.sedan, x, y, 0, heading, 0, 0]

test('a trunk in a parked car moves beside it, and others stay', () => {
  for (const heading of [0, .7, 2.4, -1.9]) {
    const carAt = parkedAround([...car(100, 50, heading), ...car(140, 50)])
    assert.equal(car(0, 0).length, CAR_STRIDE)
    assert.equal(besideCar(carAt, 100 + 6, 50 + 6), undefined)
    for (const [east, north] of [[0, 0], [.4, .3], [-.6, .2]]) {
      const [x, y] = besideCar(carAt, 100 + east, 50 + north)
      assert.equal(carAt(x, y), undefined)
      assert.ok(Math.hypot(x - 100, y - 50) < CARS[CAR.sedan].wide / 2 + 1.8)
    }
  }
})

test('between cars that stand close together a tree finds the outer side, or goes', () => {
  const pair = parkedAround([...car(0, 0), ...car(0, 2.4)])
  const [, y] = besideCar(pair, 0, .3)
  assert.ok(y < -1)
  assert.equal(besideCar(parkedAround([...car(0, 0), ...car(0, 2.4), ...car(0, -2.4)]), 0, 0), false)
})
