import assert from 'node:assert/strict'
import test from 'node:test'
import { clockTower, operaHouse, parthenon } from '../src/city/landmarks.js'
import { PLACES } from '../src/places.js'

const metres = place => 111195 * Math.hypot(place.spawnLatitude - place.latitude, (place.spawnLongitude - place.longitude) * Math.cos(place.latitude * Math.PI / 180))
// Mountains, bridges and falls are seen from a view point. A building is seen from beside it.
const BUILDINGS = ['big-ben', 'eiffel-tower', 'sagrada-familia', 'colosseum', 'acropolis', 'sydney-opera', 'tokyo-station', 'taj-mahal', 'burj-khalifa', 'rockefeller-center', 'cloud-gate',
  'helsinki-cathedral', 'statue-of-liberty', 'great-pyramid', 'angkor-wat', 'chichen-itza', 'shinjuku']

test('a drop on a famous building lands beside it', () => {
  for (const id of BUILDINGS) {
    const place = PLACES.find(({ id: name }) => name === id)
    assert.ok(place, id)
    assert.ok(metres(place) < 360, `${id} is ${Math.round(metres(place))} m away`)
  }
  assert.ok(metres(PLACES.find(({ id }) => id === 'big-ben')) < 130)
})

/** A stand-in for the city mesh that only counts. */
const mesh = () => ({ family: 0, count: 0, indices: [], highest: 0, note(points) { for (const [x, y, z] of points) { assert.ok([x, y, z].every(Number.isFinite)); this.highest = Math.max(this.highest, z) } },
  vertex(point) { this.note([point]); return this.count++ }, wall(a, b, low, high) { this.note([[...a, low], [...b, high]]); this.count += 4 }, polygon(points) { this.note(points); this.count += points.length },
  box([x, y], a, b, turn, low, high) { this.note([[x, y, high]]); this.count += 20 } })

test('the famous buildings that no map describes have their real height', () => {
  for (const [build, tall] of [[m => clockTower(m, [0, 0], 0, 0), 96], [m => operaHouse(m, [0, 0], 0), 61], [m => parthenon(m, [0, 0], 0, 0), 17.7]]) {
    const drawn = mesh()
    build(drawn)
    assert.ok(Math.abs(drawn.highest - tall) < 2, `${drawn.highest} m`)
    assert.ok(drawn.count < 12000)
  }
})
