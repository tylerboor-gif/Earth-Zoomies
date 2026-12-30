import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { composeTile, fromTilePosition } from '../src/city/tile.js'
import { findDriveways, wallOfDrive } from '../src/yards/driveways.js'
import { tidyFronts } from '../src/yards/tidy.js'
import { GROUND, classifyGround, fillGaps, roofShift, yardMap } from '../src/yards/yard-map.js'

const SIZE = 160, METRE = 2
const LOOKS = {
  lawn: [104, 128, 84, 190], street: [150, 150, 148, 120], concrete: [196, 192, 184, 170], car: [190, 30, 30, 90],
  water: [70, 170, 200, 40], roof: [120, 116, 112, 105], shade: [30, 40, 46, 24], field: [190, 160, 120, 190],
}

/** A house on a lawn with a drive to the street, a pool behind it and a red car on the drive. */
function lot(extra = () => undefined) {
  const image = new Uint8ClampedArray(SIZE * SIZE * 4), infrared = new Uint8Array(SIZE * SIZE)
  const roofs = new Uint8Array(SIZE * SIZE), roads = new Uint8Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x, inside = (x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1
      let look = 'lawn'
      if (y >= 130) { look = 'street'; roads[i] = 1 }
      if (inside(84, 90, 96, 130)) look = 'concrete'
      if (inside(88, 106, 92, 114)) look = 'car'
      if (inside(60, 14, 84, 28)) look = 'water'
      if (inside(50, 60, 100, 90)) { look = 'roof'; roofs[i] = 1 }
      look = extra(x, y) ?? look
      const [r, g, b, near] = LOOKS[look], noise = (x * 7 + y * 13) % 5 - 2
      image.set([r + noise, g + noise, b + noise, 255], i * 4)
      infrared[i] = near + noise
    }
  }
  return { image, infrared, roofs, roads, width: SIZE, height: SIZE, metre: METRE }
}
const house = { id: 'home', ring: [[50, 60], [100, 60], [100, 90], [50, 90]] }
const at = (plane, x, y) => [...plane.slice(((y >> 1) * (SIZE >> 1) + (x >> 1)) * 4).slice(0, 4)]

test('gaps take the colours around them and known spots keep theirs', () => {
  const plane = new Float32Array(64), known = new Float32Array(64)
  plane[0] = 100
  plane[63] = 200
  known[0] = known[63] = 1
  const [filled] = fillGaps([plane], known, 8, 8)
  assert.equal(filled[0], 100)
  assert.equal(filled[63], 200)
  assert.ok(filled.every(value => value >= 99.9 && value <= 200.1))
  assert.ok(filled[9] < filled[54])
  assert.equal(fillGaps([plane], new Float32Array(64), 8, 8), undefined)
})

test('a photograph is sorted into lawn, paving, pool and roof', () => {
  const { kind } = classifyGround(lot())
  const look = (x, y) => kind[y * SIZE + x]
  assert.equal(look(20, 40), GROUND.growing)
  assert.equal(look(90, 122), GROUND.paved)
  assert.equal(look(70, 20), GROUND.pool)
  assert.equal(look(70, 75), GROUND.roof)
  assert.equal(look(20, 145), GROUND.paved)
})

test('cars, roofs and pools leave no colour behind, and lawns keep their own', () => {
  const { soft, hard, paved } = yardMap(lot())
  assert.ok(paved[110 * SIZE + 90] > 200, 'the drive runs on under the car')
  assert.ok(paved[40 * SIZE + 20] < 60)
  const [r, , b] = at(hard, 90, 110)
  assert.ok(r - b < 25, 'no red from the car')
  assert.ok(at(hard, 72, 20)[3] > 195, 'water in the pool')
  for (const [x, y] of [[20, 40], [75, 75], [56, 20]]) {
    const colour = at(soft, x, y)
    LOOKS.lawn.slice(0, 3).forEach((value, c) => assert.ok(Math.abs(colour[c] - value) < 12, `${x}, ${y}: ${colour}`))
  }
})

test('two neighbours keep the difference between their lawns', () => {
  const { soft, paved } = yardMap(lot((x, y) => x < 40 && y < 120 ? 'field' : undefined))
  assert.ok(at(soft, 15, 60)[0] > at(soft, 130, 60)[0] + 60)
  assert.ok(paved[60 * SIZE + 15] < 100, 'a dry field is not paving')
})

test('without infrared or anything known the map still holds together', () => {
  const blank = { ...lot(() => 'shade'), infrared: undefined, roofs: new Uint8Array(SIZE * SIZE), roads: new Uint8Array(SIZE * SIZE) }
  const { soft } = yardMap(blank)
  assert.ok(soft.every(Number.isFinite))
  assert.ok(at(soft, 80, 80)[1] > 20)
})

test('a footprint that was drawn beside its roof finds it', () => {
  const input = lot(), off = house.ring.map(([x, y]) => [x - 5, y + 3])
  const [dx, dy] = roofShift(off, input)
  assert.ok(Math.abs(dx - 5) < 2.5 && Math.abs(dy + 3) < 2.5, `${dx}, ${dy}`)
})

test('the real drive is found, and only where it reaches the street', () => {
  const input = lot(), found = findDriveways({ ...yardMap(input), roads: input.roads, metre: METRE }, [house])
  const drive = found.get('home')
  assert.equal(drive.side, 2)
  assert.ok(Math.abs(drive.point[0] - 90) < 4 && drive.point[1] === 90, `${drive.point}`)
  assert.ok(drive.width > 4 && drive.width < 8.5)
  const patio = lot((x, y) => y >= 116 && y < 130 ? 'lawn' : undefined)
  assert.equal(findDriveways({ ...yardMap(patio), roads: patio.roads, metre: METRE }, [house]).size, 0)
})

test('the garage door goes on the wall that the drive meets', () => {
  const ring = [[0, 0], [14, 0], [14, 9], [0, 9]]
  const double = wallOfDrive(ring, { point: [12, -.4], width: 6 })
  assert.equal(double.side, 0)
  assert.ok(Math.abs(double.to - double.from - 5.6) < 1e-9 && double.to <= 14)
  assert.equal(wallOfDrive(ring, { point: [14.3, 5], width: 3 }).side, 1)
  assert.equal(wallOfDrive(ring, { point: [30, 5], width: 3 }), undefined)
})

test('a home with a known drive loses the made-up one, and every other home stays as it was', () => {
  const folder = new URL('../public/world/buildings/', import.meta.url)
  const names = readdirSync(folder, { recursive: true }).filter(path => /\.pbf$/.test(path))
    .sort((a, b) => statSync(new URL(a, folder)).size - statSync(new URL(b, folder)).size)
  let tried = 0
  for (const name of names) {
    const [y, x] = name.replace('.pbf', '').split(/[\\/]/).map(Number).reverse()
    const bytes = readFileSync(new URL(name, folder))
    const compose = drives => composeTile({ x, y, streets: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      grid: new Float32Array(33 * 33).fill(20), gridSize: 33, maximum: 1500, refinements: drives && { yards: drives } })
    const plain = compose()
    if (!plain.suburbBuildings.some(({ kind }) => kind === 'garage')) continue
    // The ids are those of the map, so give every number it could have a drive at the same garage.
    const garage = plain.suburbBuildings.find(({ kind }) => kind === 'garage'), [a, b] = garage.rings[0]
    const spot = fromTilePosition(plain, (a.x + b.x) / 2, (a.y + b.y) / 2)
    const drives = new Proxy({}, { get: () => ({ ...spot, width: 5.5 }) })
    const known = compose(drives)
    assert.ok(known.mesh.indices.length < plain.mesh.indices.length)
    assert.equal(known.suburbBuildings.length, plain.suburbBuildings.length)
    assert.deepEqual(compose({}).mesh.indices.length, plain.mesh.indices.length)
    if (++tried === 1) break
  }
  assert.equal(tried, 1)
})

test('trees that hang over the street do not turn dry lawns into concrete', () => {
  // Grass this dry is only a little greener than the street.
  LOOKS.dry = [150, 147, 136, 172]
  LOOKS.leaves = [96, 118, 84, 190]
  const { kind } = classifyGround(lot((x, y) => y >= 130 ? x < 70 ? 'leaves' : undefined : y > 95 && x > 105 ? 'dry' : undefined))
  assert.notEqual(kind[115 * SIZE + 130], GROUND.paved)
  assert.equal(kind[125 * SIZE + 90], GROUND.paved)
})

test('wavy drives come out straight, and round or paved yards are left alone', () => {
  const W = 120, metre = 2, ring = [[40, 20], [80, 20], [80, 40], [40, 40]]
  const roads = Uint8Array.from({ length: W * W }, (_, i) => (i / W | 0) >= 76 ? 1 : 0)
  const draw = look => Uint8Array.from({ length: W * W }, (_, i) => look(i % W, i / W | 0) || roads[i] ? 255 : 0)
  // Three metres wide, and its edges wander by a metre.
  const paved = draw((x, y) => y >= 40 && Math.abs(x - 70 - Math.sin(y / 4) * 1.6) < 3.5)
  assert.equal(tidyFronts({ paved, roads, width: W, height: W, metre }, [{ ring }]), 1)
  const edges = Array.from({ length: 24 }, (_, k) => paved.subarray((44 + k) * W, (45 + k) * W).findIndex(value => value > 127))
  assert.equal(new Set(edges).size, 1)
  assert.ok(Math.abs(edges[0] - 67) <= 2)
  for (const look of [(x, y) => y >= 40, (x, y) => Math.abs(Math.hypot(x - 60, y - 58) - 14) < 4]) {
    const other = draw(look), before = other.slice()
    tidyFronts({ paved: other, roads, width: W, height: W, metre }, [{ ring }])
    assert.deepEqual(other, before)
  }
})

test('ragged paving gets straight edges, and holes and neighbours stay apart', async () => {
  const { corners, fillRings, outlines, straighten } = await import('../src/yards/outline.js')
  const width = 60, height = 40, mask = new Uint8Array(width * height)
  const set = (x0, y0, x1, y1, value = 1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * width + x] = value }
  set(5, 10, 45, 24)
  // A wavy edge, a flower bed inside, and a second slab that touches the first with one corner only.
  for (let x = 5; x < 45; x++) if (x % 5 < 2) mask[24 * width + x] = 1
  set(15, 14, 25, 20, 0)
  set(45, 25, 55, 35)
  mask[24 * width + 44] = 1
  const rings = outlines(mask, width, height)
  assert.equal(rings.length, 3)
  // Unchanged outlines fill to the very same mask.
  assert.deepEqual([...fillRings(rings, width, height)], [...mask].map(value => value * 255))
  assert.ok(corners(rings[0], 1.5).length <= 6)
  const paved = straighten(mask, width, height, 1.5)
  assert.ok(paved[17 * width + 20] < 20 && paved[12 * width + 20] > 235 && paved[30 * width + 50] > 235 && paved[30 * width + 20] === 0)
  const along = Array.from({ length: 30 }, (_, i) => paved[23 * width + 8 + i] + paved[24 * width + 8 + i])
  assert.ok(Math.max(...along) - Math.min(...along) < 120, 'the wavy edge is straight')
})

test('a sidewalk half hidden by trees is found, with grass between it and the street', async () => {
  const { findSidewalks } = await import('../src/yards/sidewalks.js')
  const metre = 2, width = 400, height = 120, image = new Uint8Array(width * height * 4)
  const roads = new Uint8Array(width * height), roofs = new Uint8Array(width * height), paved = new Uint8Array(width * height)
  const middle = 60
  let seed = 7
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x, away = (y + .5 - middle) / metre, drive = x > 180 && x < 192 && away > 0
      if (Math.abs(away) < 3.25) roads[i] = 1
      // The real street is 4.5 m wide on each side, and the sidewalk lies 7 m from its middle, on one side only.
      const laid = Math.abs(away) < 4.5 || drive || Math.abs(away - 7) < .7
      if (Math.abs(away) < 4.5 || drive) paved[i] = 255
      let tone = (laid ? 170 : 90) + noise() * 14
      if (away > 5 && !drive && x % 70 < 30) tone = 40 + noise() * 60
      image.set([tone, tone, tone, 255], i * 4)
    }
  }
  const { walks, verges } = findSidewalks({ image, paved, roads, roofs, width, height, metre, streets: [{ points: [[0, middle], [width, middle]], width: 6.5 }] })
  assert.ok(walks.length > 0)
  for (const [, y] of walks.flat()) assert.ok(Math.abs((y - middle) / metre - 7) < .8, `a sidewalk at ${(y - middle) / metre} m`)
  assert.ok(walks.reduce((sum, walk) => sum + walk.length, 0) > 150)
  assert.ok(verges.length > 100)
  assert.ok(verges.every(shape => shape.every(([x]) => x < 180 || x > 192)), 'the drive stays open')
})

test('infrared tells a dry lawn from bare earth', () => {
  const W = 120, count = W * W, build = shine => {
    const image = new Uint8ClampedArray(count * 4), infrared = new Uint8Array(count), roads = new Uint8Array(count)
    for (let i = 0; i < count; i++) {
      const road = i / W < 20
      image.set(road ? [140, 140, 140, 255] : [150, 134, 96, 255], i * 4)
      infrared[i] = road ? 110 : shine
      roads[i] = road ? 1 : 0
    }
    const { soft } = yardMap({ image, infrared, roofs: new Uint8Array(count), roads, width: W, height: W, metre: 2 })
    return soft[(45 * (W / 2) + 30) * 4 + 3]
  }
  assert.ok(build(240) < 30)
  assert.ok(build(140) > 200)
})
