import test from 'node:test'
import assert from 'node:assert/strict'
import { terraceRoof } from '../src/city/terrace.js'
import { bayFor } from '../src/city/home-details.js'
import { BRITISH, styleHome } from '../src/city/homes-style.js'
import { dress } from '../src/city/identify.js'

// Five metres wide, the front on the south side, and a narrower wing behind.
const ring = [[0, 0], [5, 0], [5, 9], [3, 9], [3, 16], [0, 16]]
const area = plane => plane.reduce((sum, [x, y], i) => { const [u, v] = plane[(i + 1) % plane.length]; return sum + (x * v - u * y) / 2 }, 0)

test('the roof of a terrace runs along the street and covers the whole house', () => {
  const roof = terraceRoof(ring, [0, 0], [0, -1], { pitch: .7 })
  const covered = roof.planes.reduce((sum, plane) => sum + Math.abs(area(plane)), 0)
  assert.ok(Math.abs(covered - 66) < .01, `covers ${covered}`)
  for (const plane of roof.planes) for (const [, y, z] of plane) {
    assert.ok(z >= -1e-9 && z <= roof.rise + 1e-9)
    if (y < 1e-9) assert.ok(z < 1e-9, 'the eave lies along the street')
  }
  assert.ok(roof.planes.some(plane => plane.some(([, y, z]) => Math.abs(y - roof.terrace.ridge) < 1e-6 && Math.abs(z - roof.rise) < 1e-6)))
  for (const [p, q] of roof.walls) assert.ok(Math.abs(p[0] - q[0]) < 1e-6 ? Math.max(p[1], q[1]) <= 9.3 : Math.max(p[2], q[2]) < .3, 'only party walls rise over the eaves')
})

test('a broad or shallow house is no terrace', () => {
  assert.equal(terraceRoof([[0, 0], [14, 0], [14, 9], [0, 9]], [0, 0], [0, -1], { pitch: .7 }), undefined)
  assert.equal(terraceRoof([[0, 0], [5, 0], [5, 4], [0, 4]], [0, 0], [0, -1], { pitch: .7 }), undefined)
})

test('one street of a terrace has one brick and one kind of roof', () => {
  const homes = Array.from({ length: 12 }, (_, i) => ({ kind: 'rowhouse', style: 'britain', seed: (i * .37 + .11) % 1, centre: [20 + i * 5, 30], area: 80, height: 9 }))
  const looks = homes.map(home => styleHome(dress('rowhouse', 'britain', home.seed, home), home, [51.47, -.2]))
  const far = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])))
  for (const look of looks) assert.ok(far(look.roofColour, looks[0].roofColour) < 24)
  const bricks = looks.filter(({ wall }) => wall === 2)
  assert.ok(bricks.length > 6)
  for (const look of bricks) assert.ok(far(look.colour, bricks[0].colour) < 26)
})

test('a bay window keeps clear of the porch and stays inside its stretch', () => {
  let some = 0
  for (let i = 0; i < 200; i++) {
    const stretch = { from: 2.6, to: 6 }, porch = { from: .1, to: 2.7 }, bay = bayFor(stretch, porch, { era: BRITISH, seed: i / 200, storeys: 2, kind: 'rowhouse' })
    if (!bay) continue
    some++
    assert.ok(bay.middle - bay.wide / 2 >= porch.to && bay.middle + bay.wide / 2 <= stretch.to)
  }
  assert.ok(some > 60)
})
