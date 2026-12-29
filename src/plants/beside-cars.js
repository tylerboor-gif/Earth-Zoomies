// Trees and cars are planned apart from each other, so now and then a trunk would stand in a parked car.
import { CARS, CAR_STRIDE } from '../cars/parking.js'

const TRUNK = .45
const CELL = 8
// Most trees are nowhere near a car. A coarse map of 4 m squares says so at once.
const SQUARE = 4
const MARKS = 1 << 18
const markOf = (column, row) => (Math.imul(column, 73856093) ^ Math.imul(row, 19349663)) & MARKS - 1

/** Looks up what is parked around a spot. cars: CAR_STRIDE numbers each. place turns their metres into those of the trees. */
export function parkedAround(cars, place = (x, y) => [x, y]) {
  const cells = new Map(), marks = new Uint8Array(MARKS), key = (x, y) => Math.floor(x / CELL) * 65536 + Math.floor(y / CELL)
  for (let i = 0; i < cars.length; i += CAR_STRIDE) {
    const [x, y] = place(cars[i + 1], cars[i + 2]), { long, wide } = CARS[cars[i]]
    const car = { x, y, dx: Math.cos(cars[i + 4]), dy: Math.sin(cars[i + 4]), long: long / 2 + TRUNK, wide: wide / 2 + TRUNK }
    if (!cells.has(key(x, y))) cells.set(key(x, y), [])
    cells.get(key(x, y)).push(car)
    const reach = Math.hypot(car.long, car.wide)
    for (let row = Math.floor((y - reach) / SQUARE); row <= Math.floor((y + reach) / SQUARE); row++) {
      for (let column = Math.floor((x - reach) / SQUARE); column <= Math.floor((x + reach) / SQUARE); column++) marks[markOf(column, row)] = 1
    }
  }
  return (x, y) => {
    if (!marks[markOf(Math.floor(x / SQUARE), Math.floor(y / SQUARE))]) return undefined
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      for (const car of cells.get(key(x + i * CELL, y + j * CELL)) ?? []) {
        const east = x - car.x, north = y - car.y, along = east * car.dx + north * car.dy, side = north * car.dx - east * car.dy
        if (Math.abs(along) < car.long && Math.abs(side) < car.wide) return { car, along, side }
      }
    }
    return undefined
  }
}

/** Where a trunk stands instead: beside the car. undefined: it can stay. false: there is no room, so it goes. */
export function besideCar(carAt, x, y) {
  const hit = carAt(x, y)
  if (!hit) return undefined
  const { car, along, side } = hit, near = side < 0 ? -1 : 1
  for (const way of [near, -near]) {
    // A tree is only placed to a quarter of a metre.
    const out = way * (car.wide + .2), spot = [car.x + car.dx * along - car.dy * out, car.y + car.dy * along + car.dx * out]
    if (!carAt(...spot)) return spot
  }
  return false
}
