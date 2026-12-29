import './shims.js'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { composeTile, ZOOM } from '../src/city/tile.js'
import { surveyTile } from '../src/city/overture.js'
import { listsHomes } from '../src/city/new-homes.js'
import { levelTile } from '../src/level-ground.js'
import { PlaceMesh } from './record.js'
import { BARE, FLAT, FULL, SLOTS, skinOf } from './skin.js'
import { Packer, addMesh, keyOf } from './pack.js'

// Builds street tiles and keeps them, so that a building near the player can be asked for in full.
const TILEJSON = 'https://tiles.openfreemap.org/planet'
const HEIGHTS = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium'
const CELLS = 64, SIZE = CELLS + 2, BLOCKS = 8, MOST = 6000
const KINDS = ['other', 'house', 'rowhouse', 'garage', 'shed', 'barn', 'church', 'apartments', 'office', 'tower', 'shop', 'civic', 'warehouse', 'canopy', 'kiosk', 'pavilion', 'parking', 'greenhouse', 'silo', 'monument', 'arcade']
const kept = new Map(), heights = new Map()
let template

const latOf = row => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / 2 ** ZOOM))) * 180 / Math.PI
async function load(url, wait = 15000) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(wait) })
      if (response.status === 404 || response.status === 204) return undefined
      if (!response.ok) throw new Error(`The server answered ${response.status}.`)
      return response
    } catch (error) {
      if (attempt === 2) throw error
      await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt))
    }
  }
}
const streetsOf = async (x, y) => {
  template ??= load(TILEJSON).then(response => response.json()).then(({ tiles }) => tiles[0]).catch(error => { template = undefined; throw error })
  return (await load((await template).replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y)))?.arrayBuffer()
}

/** Metres above the sea in one tile of the elevation map, 256 by 256. */
function heightsOf(x, y) {
  const wide = 2 ** ZOOM, key = `${(x % wide + wide) % wide}/${y}`
  if (!heights.has(key)) {
    if (heights.size > 40) heights.delete(heights.keys().next().value)
    heights.set(key, load(`${HEIGHTS}/${ZOOM}/${key}.png`).then(response => response?.blob()).then(createImageBitmap).then(({ data }) => {
      const result = new Float32Array(65536)
      for (let i = 0; i < 65536; i++) result[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768
      levelTile(result, ZOOM, (x % wide + wide) % wide, y)
      return result
    }).catch(error => { heights.delete(key); throw error }))
  }
  return heights.get(key)
}

/** Heights across a tile and a little beyond its edges, so that neighbours meet. */
async function groundOf(x, y) {
  const around = await Promise.all([-1, 0, 1].flatMap(j => [-1, 0, 1].map(i => heightsOf(x + i, y + j).catch(error => { if (!i && !j) throw error }))))
  const pixel = (px, py) => {
    const i = px < 0 ? 0 : px > 255 ? 2 : 1, j = py < 0 ? 0 : py > 255 ? 2 : 1, sheet = around[j * 3 + i]
    return sheet ? sheet[(py - (j - 1) * 256) * 256 + px - (i - 1) * 256] : around[4][Math.max(0, Math.min(255, py)) * 256 + Math.max(0, Math.min(255, px))]
  }
  return (u, v) => {
    const px = u * 256 - .5, py = v * 256 - .5, x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0
    return (pixel(x0, y0) * (1 - fx) + pixel(x0 + 1, y0) * fx) * (1 - fy) + (pixel(x0, y0 + 1) * (1 - fx) + pixel(x0 + 1, y0 + 1) * fx) * fy
  }
}

/** Meshes of many buildings as one, with a note of which triangles belong to whom. */
function merge(skins) {
  const corners = skins.reduce((sum, { skin }) => sum + skin.position.length / 3, 0), total = skins.reduce((sum, { skin }) => sum + skin.indices.length, 0)
  const all = { position: new Float32Array(corners * 3), uv: new Float32Array(corners * 2), normal: new Float32Array(corners * 3), colour: new Uint8Array(corners * 4), indices: new Uint32Array(total), sections: [] }
  const ranges = [], starts = []
  let at = 0
  for (const { skin } of skins) {
    starts.push(at)
    all.position.set(skin.position, at * 3)
    all.uv.set(skin.uv, at * 2)
    all.normal.set(skin.normal, at * 3)
    all.colour.set(skin.colour, at * 4)
    at += skin.position.length / 3
  }
  let first = 0
  SLOTS.forEach((_, slot) => {
    const start = first
    skins.forEach(({ skin, index }, i) => {
      const section = skin.sections.find(one => one.slot === slot)
      if (!section) return
      for (let k = 0; k < section.count; k++) all.indices[first + k] = skin.indices[section.first + k] + starts[i]
      ranges.push([index, all.sections.length, first, section.count])
      first += section.count
    })
    if (first > start) all.sections.push({ slot, first: start, count: first - start })
  })
  return { mesh: all, ranges }
}

async function tile({ x, y, refinements }) {
  const began = performance.now(), lat = latOf(y + .5), lon = (x + .5) / 2 ** ZOOM * 360 - 180
  const old = kept.get(`${x}/${y}`)
  const source = old?.source ?? await (async () => {
    const wanted = listsHomes(lat, lon)
    const [streets, sample, buildings, addresses, places] = await Promise.all([streetsOf(x, y), groundOf(x, y), surveyTile('buildings', ZOOM, x, y),
      wanted ? surveyTile('addresses', ZOOM, x, y) : new ArrayBuffer(0), surveyTile('places', ZOOM, x, y)])
    const grid = new Float32Array(SIZE * SIZE)
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) grid[j * SIZE + i] = sample((i - .5) / CELLS, (j - .5) / CELLS)
    const busy = streets?.byteLength && (new VectorTile(new PbfReader(new Uint8Array(streets))).layers.poi?.length ?? 0) >= 120
    return { streets, buildings, addresses, places: busy ? undefined : places, grid, incomplete: !buildings || !addresses }
  })()
  const loaded = performance.now(), mesh = new PlaceMesh()
  const made = composeTile({ x, y, ...source, gridSize: SIZE, maximum: MOST, refinements, mesh })
  const composed = performance.now(), packer = new Packer(), rows = [], loops = [], points = [], blocks = Array.from({ length: BLOCKS * BLOCKS }, () => []), byKey = new Map()
  const ranges = mesh.ranges.filter(({ building }) => building)
  for (const range of ranges) {
    const { building } = range, { centre } = building, index = rows.length
    if (building.roof === undefined) continue
    const [low, high] = keyOf(building.key), cell = value => Math.max(0, Math.min(BLOCKS - 1, Math.floor((value / made.wide + .5) * BLOCKS)))
    const block = cell(centre[1]) * BLOCKS + cell(centre[0]), first = loops.length
    let reach = 0
    for (const ring of building.metres) {
      loops.push(points.length / 2, ring.length)
      for (const [east, north] of ring) {
        points.push(east, north)
        reach = Math.max(reach, Math.hypot(east - centre[0], north - centre[1]))
      }
    }
    byKey.set(`${high}/${low}`, { range, index })
    blocks[block].push({ range, index })
    rows.push({ key: [low, high], numbers: [...centre, building.base ?? building.floor, building.floor, building.roof, building.gable?.eave ?? building.roof, reach], kind: Math.max(0, KINDS.indexOf(building.kind)), block, first: first / 2, loops: building.metres.length })
  }
  // BLDG: 64 bytes each. Key; centre east and north, base, floor, roof, eave, reach; kind, block, first loop, loops; three spare.
  const table = new ArrayBuffer(rows.length * 64), view = new DataView(table)
  rows.forEach(({ key, numbers, kind, block, first, loops }, i) => {
    key.forEach((value, k) => view.setUint32(i * 64 + k * 4, value, true))
    numbers.forEach((value, k) => view.setFloat32(i * 64 + 8 + k * 4, value, true))
    ;[kind, block, first, loops].forEach((value, k) => view.setUint32(i * 64 + 36 + k * 4, value, true))
  })
  const north = made.wide * (latOf(y) - latOf(y + 1)) / (360 / 2 ** ZOOM) / Math.cos(lat * Math.PI / 180)
  packer.add('PLAC', new Int32Array([x, y, ZOOM, source.incomplete ? 1 : 0]), new Float64Array([lat, lon, made.wide, north]))
  packer.add('BLDG', new Uint8Array(table))
  packer.add('LOOP', new Uint32Array(loops))
  packer.add('PNTS', new Float32Array(points))
  // GRND: the heights of the ground on a square grid. The outer ones lie half a cell outside the tile.
  packer.add('GRND', new Uint32Array([SIZE, CELLS]), source.grid)
  const drawn = blocks.map(list => list.map(({ range, index }) => ({ skin: skinOf(mesh, range, BARE), index })))
  drawn.forEach((skins, block) => {
    if (!skins.length) return
    const { mesh, ranges } = merge(skins)
    addMesh(packer, 'FAR_', [block, 0], mesh, ranges)
  })
  const wires = [], street = skinOf(mesh, mesh.ranges.at(-1), FULL, wires), drives = merge(drawn.flat().map(({ skin }) => ({ skin: skin.paving, index: 0 })))
  addMesh(packer, 'ROAD', [0, 0], street.paving)
  addMesh(packer, 'ROAD', [1, 0], drives.mesh)
  addMesh(packer, 'THNG', [0, 0], street)
  packer.add('WIRE', new Float32Array(wires))
  // What stands here in many copies: seven numbers each, see Mesh.props, and the cars, see parkedCar().
  packer.add('PROP', made.props)
  packer.add('CARS', made.cars)
  packer.add('BUSH', made.shrubs)
  while (kept.size > 11) kept.delete(kept.keys().next().value)
  kept.delete(`${x}/${y}`)
  kept.set(`${x}/${y}`, { source, mesh, byKey, blocks })
  const bytes = packer.finish()
  return { bytes, buildings: rows.length, incomplete: source.incomplete, loading: loaded - began, composing: composed - loaded, packing: performance.now() - composed }
}

/** After a long flight a tile may be forgotten here while the game still shows it. */
async function keptTile(x, y) {
  if (!kept.has(`${x}/${y}`)) await tile({ x, y })
  return kept.get(`${x}/${y}`)
}

/** Blocks of buildings with their windows and doors, flat, for the middle distance. */
async function middle({ x, y, blocks }) {
  const known = await keptTile(x, y), packer = new Packer()
  for (const block of known ? blocks : []) {
    const { mesh, ranges } = merge((known.blocks[block] ?? []).map(({ range, index }) => ({ skin: skinOf(known.mesh, range, FLAT), index })))
    addMesh(packer, 'MID_', [block, 0], mesh, ranges)
  }
  return { bytes: packer.finish(), known: Boolean(known) }
}

/** Buildings in full, for near the player. keys: "high/low". */
async function near({ x, y, keys }) {
  const known = await keptTile(x, y), packer = new Packer()
  for (const key of known ? keys : []) {
    const found = known.byKey.get(key)
    if (found) addMesh(packer, 'NEAR', key.split('/').map(Number).reverse(), skinOf(known.mesh, found.range, FULL))
  }
  return { bytes: packer.finish(), known: Boolean(known) }
}

self.onmessage = async ({ data: { id, op, ...job } }) => {
  try {
    self.postMessage({ id, op, x: job.x, y: job.y, ...await ({ tile, middle, near })[op](job) })
  } catch (error) {
    self.postMessage({ id, op, x: job.x, y: job.y, error: error.message })
  }
}
