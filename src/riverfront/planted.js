// Trees along the banks. The ground builder plants them like any other tree that is known to be there, so they are the
// same trees as everywhere else. Metres east and north of the origin of the plan, and how tall.
import { QUAY } from './front.js'

const chance = value => {
  const long = Math.sin(value * 127.1) * 43758.5453
  return long - Math.floor(long)
}

export function plantedOn(front) {
  if (front.name !== 'chicago') return []
  const found = [], put = (x, y, tall) => { if (front.kind(x, y) === QUAY) found.push([x, y, tall]) }
  const row = (x0, x1, y, step) => { for (let x = x0 + step / 2; x < x1; x += step) put(x, y, 8 + 2.4 * chance(x)) }
  // The broad steps, The Cove and The Jetty.
  for (const [x, y] of [[-500, -124], [-487, -128], [-474, -124.5], [-461, -129], [-450, -125], [-466, -122.6], [-495, -130.5]]) put(x, y, 9 + 2 * chance(x))
  row(-360, -314, -126.8, 11)
  row(-770, -680, -127.6, 15)
  // The Boardwalk.
  for (let s = 5; s < 104; s += 10.5) put(-812 - .7607 * s + .649 * 5, -141 - .6494 * s - .761 * 5 + 7.6, 7.5 + 2.4 * chance(s))
  // East of Michigan Avenue, in the shade of the street.
  for (let x = 172; x < 960; x += 13) for (let y = 34; y > -60; y--) {
    if (front.kind(x, y) !== QUAY || front.kind(x, y - 7) !== QUAY) continue
    if (chance(x + .3) < .62) put(x, y - 6.4, 8 + 3 * chance(x))
    break
  }
  // The green banks of the north side.
  for (let x = 172; x < 960; x += 9) for (let y = 125; y > 40; y--) {
    if (front.kind(x, y) !== QUAY || front.kind(x, y - 9) === QUAY) continue
    put(x, y + 1 + 8 * chance(x), 8 + 5 * chance(x * 3))
    break
  }
  // And the slopes below the towers further west.
  for (let x = -160; x < 100; x += 8) for (let y = -20; y < 130; y += 9) {
    const px = x + 5 * chance(x + y * 3), py = y + 6 * chance(y + x * 7)
    if (front.kind(px, py) === QUAY && front.quay(px, py) > front.water + 3.2 && front.kind(px, py + 4) === QUAY) put(px, py, 6 + 5 * chance(px))
  }
  return found
}
