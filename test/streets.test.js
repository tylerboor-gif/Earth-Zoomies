import test from 'node:test'
import assert from 'node:assert/strict'
import { furnish, layStreets, network, streetStyle } from '../src/city/street-life.js'

/** A transportation layer in metres around the middle, for a tile of 1000 m. */
const layerOf = (roads, type = 2) => ({ extent: 1000, length: roads.length, feature: i => ({ type, properties: roads[i].tags, loadGeometry: () => [roads[i].line.map(([x, y]) => ({ x: x + 500, y: 500 - y }))] }) })
const toMetres = (x, y) => [x / 4096 * 1000 - 500, 500 - y / 4096 * 1000]
const cross = [{ tags: { class: 'secondary' }, line: [[-200, 0], [200, 0]] }, { tags: { class: 'secondary' }, line: [[0, -200], [0, 200]] }]

class Recorder {
  constructor() {
    this.vertices = []
    this.indices = []
    this.fine = []
    this.coarse = this.indices
  }

  get count() { return this.vertices.length }

  vertex(p, u, v, width, top, colour, normal, kind, flag = 0) {
    assert.ok([...p, u, v, width, top].every(Number.isFinite))
    return this.vertices.push({ p, u, v, kind, flag, width, clear: top }) - 1
  }

  point(i) { return this.vertices[i].p }
  wall() {}
  box(spot) { (this.boxes ??= []).push(spot) }
  swap(detailed, plain) {
    detailed()
    plain()
  }

  upClose(build) {
    this.indices = this.fine
    build()
    this.indices = this.coarse
  }
}

const shop = (x, y) => ({ kind: 'shop', bottom: 0, centre: [x, y], metres: [[[x - 12, y - 12], [x + 12, y - 12], [x + 12, y + 12], [x - 12, y + 12]]] })
const lay = (roads, style = streetStyle(41.88, -87.63, 'america')) => {
  const mesh = new Recorder(), buildings = []
  for (let k = 25; k < 200; k += 30) for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) buildings.push(shop(k * i, 22 * j), shop(22 * i, k * j))
  const place = { groundAt: () => 0, toMetres, extent: 4096, wide: 1000, buildings, crowded: true, style }
  return { mesh, plan: layStreets(mesh, layerOf(roads), place), place }
}

test('roads that cross without a shared point still meet in one junction', () => {
  const { edges, nodes } = network(layerOf(cross), 4096, toMetres)
  assert.equal(edges.length, 4)
  assert.equal(nodes.filter(node => node.arms.length === 4).length, 1)
  // A bridge passes over without one.
  const over = network(layerOf([cross[0], { ...cross[1], tags: { class: 'secondary', brunnel: 'bridge', layer: 1 } }]), 4096, toMetres)
  assert.equal(over.edges.length, 2)
})

test('no pavement lies on a crossing road', () => {
  const { mesh, plan } = lay(cross)
  const [edge] = plan.edges
  assert.ok(edge.paved && edge.half > 3)
  let checked = 0
  for (let i = 0; i < mesh.coarse.length; i += 3) {
    const corners = mesh.coarse.slice(i, i + 3).map(index => mesh.vertices[index])
    if (corners[0].kind !== 38) continue
    checked++
    const [x, y] = [0, 1].map(axis => corners.reduce((sum, { p }) => sum + p[axis], 0) / 3)
    assert.ok(Math.abs(x) > edge.half - .1 && Math.abs(y) > edge.half - .1, `${x}, ${y}`)
  }
  assert.ok(checked > 20)
})

test('cars park at the kerb and clear of the junction, on the side of the country', () => {
  const { mesh, plan, place } = lay(cross)
  mesh.vertices.length = 0
  const counts = furnish(mesh, plan, undefined, place)
  assert.ok(counts.cars > 5 && counts.lamps > 3 && counts.signals === 4)
  // Hull and cabin of every car, and at least one post for each lamp and signal, stop the player.
  assert.ok(counts.solids.length >= counts.cars * 2 + counts.lamps + counts.signals)
  assert.ok(counts.solids.every(({ ring, low, high }) => ring.length === 4 && high > low && ring.flat().every(Number.isFinite)))
  // Panels of cars carry the length of the car. Lamps and hydrants share the material, and stand on the pavement.
  const panels = mesh.vertices.filter(({ kind, width }) => kind === 6 && width > 3)
  assert.ok(panels.length > counts.cars * 40)
  for (const { p: [x, y] } of panels) assert.ok(Math.min(Math.abs(x), Math.abs(y)) < plan.edges[0].half + .4 && Math.max(Math.abs(x), Math.abs(y)) > 12)
  assert.equal(streetStyle(51.5, -.1, 'britain').left, true)
  assert.equal(streetStyle(35.66, 139.7, 'japan').left, true)
  assert.equal(streetStyle(48.86, 2.34, 'europe').left, false)
})
