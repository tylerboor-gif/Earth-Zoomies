import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { composeTile, onlyChanges } from '../src/city/tile.js'
import { pitchedRoof } from '../src/city/roofs.js'
import { Bins, drift, fitRoof } from '../src/lidar/fit.js'
import { BUILDING, groundFrom, heightGrid } from '../src/lidar/grid.js'
import { filesOf, nodeBox, nodesNear, withinBudget } from '../src/lidar/octree.js'
import { planeAt, sourcesAt, utm } from '../src/lidar/sources.js'
import { heightAt } from '../src/lidar/survey.js'

const index = JSON.parse(readFileSync(new URL('../public/world/lidar/sources.json', import.meta.url)))
let seed = 5
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
const turned = (points, angle, [dx, dy] = [0, 0]) => points.map(([x, y]) => [x * Math.cos(angle) - y * Math.sin(angle) + dx, x * Math.sin(angle) + y * Math.cos(angle) + dy])
const box = (w, d) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]

/** A scan of a field with whatever height(x, y) stands on it, turned and moved. */
function scanOf(height, { angle = 0, at = [0, 0], tree } = {}) {
  const points = { east: [], north: [], up: [], kind: [], first: [] }, above = []
  for (let x = -20; x < 20; x += .7) for (let y = -20; y < 20; y += .7) {
    const u = x + random() * .5, v = y + random() * .5
    const leafy = tree?.(u, v) && random() < .7, z = leafy ? 6 + random() * 6 : height(u, v) + (random() - .5) * .08
    const [[east, north]] = turned([[u, v]], angle, at)
    points.east.push(east); points.north.push(north); points.up.push(z + 100); points.kind.push(z < .3 ? 2 : 1); points.first.push(leafy ? 2 : 1)
    above.push(z)
  }
  return { points, above: Float32Array.from(above), bins: new Bins(points, Float32Array.from(above)) }
}
const gable = (w, d, eave, rise, out = .4) => (x, y) => Math.abs(x) < w / 2 + out && Math.abs(y) < d / 2 + out ? eave + rise * (1 - Math.abs(y) / (d / 2)) : 0
const near = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not within ${by} of ${b}`)

test('the list of laser scans is small and knows American suburbs, and nothing abroad', () => {
  assert.ok(readFileSync(new URL('../public/world/lidar/sources.json', import.meta.url)).length < 300000)
  assert.match(sourcesAt(index, 35.5732, -78.7884)[0].url, /noaa.*6209/)
  for (const [lat, lon] of [[47.68, -122.31], [40.81, -81.93], [33.5405, -112.0655], [40.7259, -73.5143], [39.7, -104.93]]) assert.ok(sourcesAt(index, lat, lon).length, `${lat}, ${lon}`)
  assert.equal(sourcesAt(index, 48.8584, 2.2945).length, 0)
})

test('scan coordinates turn into the metres of the street tiles', () => {
  const [east, north] = utm(40, -75, 18)
  near(east, 500000, .01)
  near(north, 4427757.2, .3)
  for (const zone of [0, 17]) {
    const plane = planeAt(35.57, -78.79, zone), other = planeAt(35.571, -78.788, zone)
    const [x, y] = plane.toMetres(...other.at)
    near(x, 181.2, .5)
    near(y, 110.9, .5)
  }
})

test('only the files around the spot are read, coarse ones first and within the budget', async () => {
  const survey = { bounds: [0, 0, 0, 1024, 1024, 1024], span: 128 }
  const pages = { '0-0-0-0': { '0-0-0-0': 10, '1-0-0-0': -1, '1-1-0-0': 10 }, '1-0-0-0': { '1-0-0-0': 10, '2-0-0-0': 10, '2-1-1-0': 10 } }
  const read = []
  const nodes = await nodesNear(survey, [100, 100], 120, 2, async key => { read.push(key); return pages[key] })
  assert.deepEqual(read, ['0-0-0-0', '1-0-0-0'])
  assert.deepEqual(nodes.map(([key]) => key).sort(), ['0-0-0-0', '1-0-0-0', '2-0-0-0'].filter(key => nodeBox(survey, key).size < 1200))
  assert.deepEqual(withinBudget(survey, [100, 100], nodes, 20).nodes.map(node => node.depth), [0, 1])
})

test('heights are counted from the ground, also under a roof', () => {
  const { points } = scanOf(gable(14, 9, 3, 2))
  const ground = groundFrom(points, 20)
  near(ground(0, 0), 100, .15)
  const above = Float32Array.from(points.up, (z, i) => z - ground(points.east[i], points.north[i]))
  points.kind = points.kind.map((kind, i) => above[i] > 2 ? 6 : kind)
  const grid = { ...heightGrid(points, above, 20), lat: 40, lon: -80 }
  assert.ok(heightAt(grid, 40, -80).height > 4)
  assert.equal(heightAt(grid, 40.0001, -80).height < 1, true)
  assert.ok(grid.marks.some(mark => mark & BUILDING))
  assert.equal(heightAt(grid, 41, -80), undefined)
})

test('a gable roof is measured to a hand, however it is turned and wherever its footprint was drawn', () => {
  for (const angle of [0, .5, 1.3]) {
    const { bins } = scanOf(gable(14, 9, 2.8, 2.4), { angle, at: [1.4, -.9] })
    const roof = fitRoof(turned(box(14, 9), angle), bins)
    assert.equal(roof.shape, 'gable')
    near(roof.eave, 2.8, .3)
    near(roof.ridge, 5.2, .3)
    near(Math.abs(Math.sin(roof.turn - angle)), 0, .02)
  }
})

test('hips, flat roofs and ridges across the short side are told apart', () => {
  const hip = (x, y) => Math.abs(x) < 7.4 && Math.abs(y) < 4.9 ? 3 + 2.5 * Math.min(4.5 - Math.abs(y), 7 - Math.abs(x)) / 4.5 : 0
  assert.equal(fitRoof(box(14, 9), scanOf(hip).bins).shape, 'hip')
  assert.equal(fitRoof(box(14, 9), scanOf((x, y) => Math.abs(x) < 7 && Math.abs(y) < 4.5 ? 3.4 : 0).bins).shape, 'flat')
  const across = fitRoof(box(11, 9), scanOf((x, y) => gable(9, 11, 3, 3)(y, x)).bins)
  assert.equal(across.shape, 'gable')
  near(Math.abs(Math.cos(across.turn)), 0, .02)
})

test('leaves over a corner do not lift the roof', () => {
  const { bins } = scanOf(gable(14, 9, 2.8, 2.4), { tree: (x, y) => x > 3 && y > 0 })
  const roof = fitRoof(box(14, 9), bins)
  near(roof.eave, 2.8, .4)
  near(roof.ridge, 5.2, .5)
})

test('nothing is made up where the scan shows bare ground or only a tree', () => {
  assert.equal(fitRoof(box(14, 9), scanOf(() => 0).bins), undefined)
  assert.equal(fitRoof(box(14, 9), scanOf(() => 0, { tree: () => true }).bins), undefined)
})

test('a whole street that lies a little off is found again', () => {
  const at = [2, -2], { bins } = scanOf(gable(14, 9, 3, 2), { at })
  const [x, y] = drift([box(14, 9)], bins)
  near(x, 2, 1.1)
  near(y, -2, 1.1)
})

test('wings of different heights each get their own eaves, and walls up to them', () => {
  const ring = [[0, 0], [16, 0], [16, 8], [6, 8], [6, 14], [0, 14]]
  const measured = [{ eave: 5.5, ridge: 8, shape: 'gable', alongX: true }, { eave: 2.6, ridge: 4, shape: 'hip', alongX: false }]
  const roof = pitchedRoof(ring, { shape: 'gable', pitch: .5, eave: .4, measured })
  near(roof.rise, 2.5, .01)
  near(roof.lowest, -2.9, .01)
  near(roof.edgeTop([0, 0], [16, 0]), 0, .01)
  near(roof.edgeTop([6, 14], [0, 14]), -2.9, .01)
  assert.equal(roof.skirts.length, 4)
  for (const shape of ['flat', 'shed']) {
    const { planes } = pitchedRoof(ring, { shape: 'gable', pitch: .5, eave: .4, measured: [{ eave: 3, ridge: shape === 'flat' ? 3 : 4, shape, alongX: true, high: 1 }] })
    assert.ok(planes.flat(2).every(Number.isFinite))
  }
})

test('a gable with its ridge off the middle does not become half a roof', () => {
  const offMiddle = (x, y) => Math.abs(x) < 6.3 && Math.abs(y) < 4.8 ? (y < 1.5 ? 5 + 4.4 * (y + 4.5) / 6 : 5 + 4.4 * (4.5 - y) / 3) : 0
  const scan = scanOf(offMiddle), roof = fitRoof(box(12, 9), new Bins(scan.points, scan.above))
  assert.notEqual(roof?.shape, 'shed')
  const low = scanOf((x, y) => Math.abs(x) < 6.3 && Math.abs(y) < 4.8 ? 3 + 1.4 * (y + 4.5) / 9 : 0)
  assert.equal(fitRoof(box(12, 9), new Bins(low.points, low.above)).shape, 'shed', 'a low slope over all of it stays one')
})

test('a street tile takes measured roofs in, and leaves the other houses alone', () => {
  const folder = new URL('../public/world/buildings/', import.meta.url)
  const names = readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.pbf'))
  const [x, y] = names[0].replace('.pbf', '').split(/[/\\]/).map(Number)
  const bytes = readFileSync(new URL(names[0], folder))
  const job = { x, y, streets: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), grid: new Float32Array(9).fill(200), gridSize: 3, maximum: 3000, ground: false }
  const before = composeTile(job)
  const homes = before.suburbBuildings.filter(({ id, rings, height, area }) => id && rings.length === 1 && height < 15 && area < 400)
  const chosen = homes.find(({ id }) => before.suburbBuildings.filter(other => other.id === id).length === 1)
  const survey = { eave: 4.2, ridge: 7.1, shape: 'gable', turn: 0, wings: [{ eave: 4.2, ridge: 7.1, shape: 'gable', alongX: true }] }
  const after = composeTile({ ...job, refinements: { surveys: { [chosen.id]: survey, 'no such house': survey } } })
  assert.equal(after.suburbBuildings.length, before.suburbBuildings.length)
  assert.equal(after.suburbBuildings.filter(({ measured }) => measured).length, 1)
  const house = after.suburbBuildings.find(({ id }) => id === chosen.id)
  near(house.roof, 207.1, .6)
  const other = homes.find(({ id }) => id !== chosen.id)
  assert.equal(after.suburbBuildings.find(({ id }) => id === other.id).roof, other.roof)
  const { changes, mesh, cells } = onlyChanges(after, before.suburbBuildings.length)
  assert.equal(changes.length, 1)
  assert.equal(before.suburbBuildings[changes[0][0]].id, chosen.id)
  assert.ok(mesh.vertices.length && !cells)
  assert.equal(onlyChanges(after, 3), after)
  const ids = before.suburbBuildings.map(({ id }) => id).filter(Boolean)
  assert.equal(new Set(ids).size, ids.length)
})

test('a shed and a fence that only the scan knows come after all other buildings, so that those keep their numbers', () => {
  const folder = new URL('../public/world/buildings/', import.meta.url)
  const names = readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.pbf'))
  const [x, y] = names[0].replace('.pbf', '').split(/[/\\]/).map(Number)
  const bytes = readFileSync(new URL(names[0], folder))
  const job = { x, y, streets: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), grid: new Float32Array(9).fill(200), gridSize: 3, maximum: 3000, ground: false }
  const before = composeTile(job), size = 3 / before.wide, ring = [[.5, .5], [.5 + size, .5], [.5 + size, .5 + size], [.5, .5 + size]]
  const after = composeTile({ ...job, refinements: { added: [{ id: 'scan:1,1', ring, area: 9, block: 27 }], fences: new Float32Array([.5, .5, .5 + 4 * size, .5, 1.8, .4, 3, .5]), surveys: { 'scan:1,1': { eave: 2, ridge: 2.9, shape: 'gable', turn: 0, wings: [] } } } })
  const ids = ({ suburbBuildings }) => suburbBuildings.map(({ id }) => id)
  assert.deepEqual(ids(after), [...ids(before), 'scan:1,1'])
  const shed = after.suburbBuildings.at(-1)
  // This tile lies in the middle of a city, where nobody has a garden shed.
  assert.equal(shed.kind, 'pavilion')
  assert.ok(shed.roof > 201.9 && shed.roof < 203)
  const fences = list => { let many = 0; for (let i = 0; i < list.length; i += 7) if (list[i] === 8) many++; return many }
  assert.equal(fences(before.props), 0)
  assert.equal(fences(after.props), 5)
})

test('wings with dormers over them share the eaves of the house, and a plain low wing keeps its own', async () => {
  const { agree } = await import('../src/lidar/fit.js')
  const rectangles = [{ x0: 0, x1: 9, y0: 0, y1: 18 }, { x0: 9, x1: 16, y0: 0, y1: 8 }, { x0: 9, x1: 11, y0: 8, y1: 12 }, { x0: -6, x1: 0, y0: 0, y1: 7 }]
  const [main, garage, corner, porch] = agree([
    { eave: 5.2, ridge: 9.4, shape: 'hip', alongX: false, share: .38, rough: true },
    { eave: 6.9, ridge: 8.1, shape: 'shed', high: 1, alongX: true, share: .35, rough: true },
    { eave: 3.9, ridge: 9.2, shape: 'gable', alongX: false, share: .13, rough: true },
    { eave: 2.6, ridge: 3.4, shape: 'shed', high: 1, alongX: true, share: .8, rough: false },
  ], rectangles)
  assert.equal(garage.eave, main.eave)
  assert.equal(garage.shape, 'hip')
  assert.equal(corner, undefined)
  assert.equal(porch.eave, 2.6)
})

test('a tree that the laser scan did not meet is no taller than a sapling grown since', async () => {
  const { measuredHeight } = await import('../src/plants/species.js')
  assert.equal(measuredHeight(10.5, 14.2, 2014), 14.2)
  assert.ok(measuredHeight(10.5, 0, 2024) < 2.2)
  assert.ok(measuredHeight(10.5, 1.2, 2014) < 4)
  assert.equal(measuredHeight(1.8, 0, 2014), 1.8)
  assert.equal(measuredHeight(10.5, 0, 2014, 12), 10.5, 'a bare winter crown keeps its size')
  assert.equal(measuredHeight(10.5, 0, 2014, 6), 6)
  assert.ok(measuredHeight(10.5, 0, undefined) < 3.5)
})

test('a house comes out of the scan the same, whichever file arrives first and wherever he lands', async () => {
  const nodes = ['3-1-0-0', '2-0-0-0', '3-0-1-0', '1-0-0-0'].map(key => ({ key })), late = order => key => new Promise(resolve => setTimeout(() => resolve(key), order.indexOf(key) * 3))
  const names = nodes.map(({ key }) => key), one = await filesOf(nodes, 3, late(names)), two = await filesOf([...nodes].reverse(), 2, late([...names].reverse()))
  assert.deepEqual(one, two)
  assert.deepEqual(one, [...names].sort())
  const spots = Array.from({ length: 300 }, (_, i) => [i * 37 % 41 / 2, i * 53 % 43 / 2])
  const seen = ([x, y]) => new Bins({ east: spots.map(([a]) => a - x), north: spots.map(([, b]) => b - y), first: [], kind: [] }, spots.map(() => 3)).select(2 - x, 3 - y, 17 - x, 18 - y, k => k)
  assert.ok(seen([0, 0]).length > 50)
  assert.deepEqual(seen([0, 0]), seen([5, 3]))
})
