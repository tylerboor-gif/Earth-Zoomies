import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { frontNear, Riverfront } from '../src/riverfront/front.js'
import { buildFront } from '../src/riverfront/build.js'
import { STRIDE } from '../src/riverfront/solid.js'
import { contains } from '../src/city/tile.js'
import { searchLocalPlaces } from '../src/places.js'

const front = new Riverfront(JSON.parse(await readFile(new URL('../public/world/riverfront/chicago.json', import.meta.url))))

test('the river lies between quays, and streets stand above both', () => {
  assert.equal(front.surface(-478, -80), front.water)
  const quay = front.surface(-240, -121), street = front.surface(-240, -145)
  assert.ok(quay > front.water + .8 && quay < front.water + 4, `quay at ${quay}`)
  assert.ok(street > quay + 4, `street at ${street}`)
})

test('every bridge is a roof over the water', () => {
  for (const [name, { a, b }] of Object.entries(front.bridges)) {
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, over = front.overhead(x, y)
    assert.ok(over, name)
    assert.ok(over.under > front.water + 3, `${name} leaves ${over.under - front.water} m`)
    assert.equal(front.bottom(x, y), front.water, name)
  }
})

test('the broad steps climb from the quay to the street without a jump', () => {
  const [west, east, foot, head] = front.steps, x = (west + east) / 2
  let last = front.surface(x, foot + .5)
  for (let y = foot; y > head - 1; y -= .5) {
    const next = front.surface(x, y)
    assert.ok(Math.abs(next - last) < .8, `${next - last} m at ${y}`)
    last = next
  }
  assert.ok(last - front.surface(x, foot + .5) > 4)
})

test('the mesh is whole: finite corners and indices in range', () => {
  const built = buildFront(front)
  for (const { vertices, indices } of [built, ...built.boats]) {
    const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength), count = vertices.byteLength / STRIDE
    for (let i = 0; i < count; i++) for (let k = 0; k < 5; k++) if (!Number.isFinite(view.getFloat32(i * STRIDE + k * 4, true))) assert.fail(`corner ${i}, value ${k}`)
    assert.ok(indices.every(index => index < count))
  }
})

test('the river can be searched, and its drop is over the plan', () => {
  for (const query of ['Chicago River', 'riverwalk', 'Marina City']) assert.equal(searchLocalPlaces(query)[0].id, 'chicago-river')
  const { spawnLatitude: lat, spawnLongitude: lon } = searchLocalPlaces('chicago river')[0]
  assert.equal(frontNear(lat, lon)?.name, 'chicago')
})

test('a map building that the plan leaves without walls holds nobody and stops no tile', () => {
  const { a } = front.bridges.state
  assert.equal(front.replaces(a[0] + 12, a[1], 40).solid, false)
  assert.equal(contains({ bounds: [0, 0, 10, 10], rings: [] }, 5, 5), false)
})
