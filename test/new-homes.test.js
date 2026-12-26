import test from 'node:test'
import assert from 'node:assert/strict'
import { listsHomes, missingHomes } from '../src/city/new-homes.js'

// A straight street along x, six metres wide.
const roadNear = (x, y, reach) => Math.abs(y) < reach ? { at: [x, 0], distance: Math.abs(y), half: 3 } : undefined
const box = (x, y, w, d) => ({ ring: [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]], area: w * d })
const door = (id, x, y) => ({ id: `door-${id}`, x, y })
const row = count => Array.from({ length: count }, (_, i) => door(i, i * 18, 20))

test('a new street gets a home at every door, and they stand clear of each other and of the road', () => {
  const homes = missingHomes({ doors: row(8), buildings: [], roadNear })
  assert.equal(homes.length, 8)
  homes.forEach(({ ring, drive }, i) => {
    assert.ok(ring.every(([, y]) => y > 5.5))
    // The garage looks at the street.
    assert.ok(Math.abs(drive.point[1] - Math.min(...ring.map(p => p[1]))) < .01)
    if (i) assert.ok(Math.min(...ring.map(p => p[0])) - Math.max(...homes[i - 1].ring.map(p => p[0])) > 1.8)
  })
})

test('homes that are on the map keep their doors, and only the gap between them is filled', () => {
  const doors = row(5), buildings = [0, 1, 3, 4].map(i => box(i * 18 + 3, 22, 12, 12))
  const homes = missingHomes({ doors, buildings, roadNear })
  assert.deepEqual(homes.map(({ id }) => id), ['door-2'])
})

test('no home is made up for a country letter box, for flats, for shops or for a door inside a big building', () => {
  assert.equal(missingHomes({ doors: [door('box', 0, 6)], buildings: [box(20, 110, 14, 12)], roadNear }).length, 0)
  assert.equal(missingHomes({ doors: [1, 2, 3, 4].map(i => door(i, i, 20)), buildings: [], roadNear }).length, 0)
  assert.equal(missingHomes({ doors: row(3), buildings: [], roadNear, landAt: () => 'retail' }).length, 0)
  assert.equal(missingHomes({ doors: row(4), buildings: [box(27, 26, 80, 20)], roadNear }).length, 0)
  assert.equal(missingHomes({ doors: [door('far', 0, 500)], buildings: [], roadNear }).length, 0)
})

test('only countries where an address is usually a house of its own are asked', () => {
  assert.ok(listsHomes(33.2, -111.6) && listsHomes(-33.8, 151.2))
  assert.ok(!listsHomes(48.86, 2.35) && !listsHomes(35.7, 139.7))
})
