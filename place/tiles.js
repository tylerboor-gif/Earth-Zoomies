import './shims.js'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { isListed, listUrl, readList } from '../src/facts/list.js'
import { composeTile, fromTilePosition, ZOOM } from '../src/city/tile.js'
import { surveyTile } from '../src/city/overture.js'
import { isUrban } from '../src/city/urban.js'
import { listsHomes } from '../src/city/new-homes.js'
import { claimed, rowsWithout, setClaims, without } from './claims.js'
import { latOf, load, loadSoon } from './load.js'
import { degreeMetres } from '../src/live-ground/recipe.js'
import { levelTile } from '../src/level-ground.js'
import { tidy } from './tidy.js'
import { PlaceMesh } from './record.js'
import { BARE, FLAT, FULL, SLOTS, Skin, skinOf } from './skin.js'
import { Packer, addMesh, addPieces, keyOf } from './pack.js'
import { namesOf } from './signs.js'
import { fillSeas, readSeas } from './seas.js'
import { waterOf } from './water.js'
import { withPonds } from './ponds.js'
import { moreLanes, sandOf, stoneOf } from './cover.js'
import { drape } from './drape.js'
import { edgeNear } from './edge.js'
import { skylineOf } from './skyline.js'
import { tiledShare } from '../src/city/tiled.js'
import { stepBack } from './twins.js'
import { parkingOf } from './parking.js'
import { gradedGround, gradedRoads } from './grade.js'
import { levelWater } from './level-water.js'
import { groundAt, pathsOf } from './paths.js'
import { landingsBeyond, layersOf } from './bridges.js'
import { poolsOf } from './pools.js'
import { PROP } from '../src/city/home-street.js'
import { PROPS } from '../src/city/props.js'
import { NUMBERS, unknownFences } from '../src/facts/fences.js'
import { onDrive } from '../src/facts/unmapped.js'

// Builds street tiles and keeps them, so that a building near the player can be asked for in full. Several of these run
// side by side, and builder.js shares the tiles out among them.
const TILEJSON = 'https://tiles.openfreemap.org/planet'
const HEIGHTS = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium'
const RIM = 256, BLOCKS = 8, MOST = 6000
const KINDS = ['other', 'house', 'rowhouse', 'garage', 'shed', 'barn', 'church', 'apartments', 'office', 'tower', 'shop', 'civic', 'warehouse', 'canopy', 'kiosk', 'pavilion', 'parking', 'greenhouse', 'silo', 'monument', 'arcade']
const kept = new Map(), heights = new Map()
// Every detail of a tile takes more than a hundred megabytes, so only the nearest few keep them. The rest keeps what its trees ask for, and its
// source, so that the details are made again within seconds should he come back. FAR, in tiles: beyond it lies another place.
const WHOLE = 3, KNOWN = 8, FAR = 8
// Metres from land that another part builds: no car of ours stands nearer, since one of theirs may stand just beyond the line.
const APART = 5
// latest: the tile made last, which somebody waits for.
let here, latest
const away = ({ x, y }) => here ? Math.hypot(x + .5 - here.x, y + .5 - here.y) : 0
function forget() {
  // Among equals the newest first.
  const near = [...kept].reverse().sort(([, a], [, b]) => away(a) - away(b))
  near.forEach(([key, one], i) => {
    if (key === latest) return
    if (i >= KNOWN || away(one) > FAR) kept.delete(key)
    else if (i >= WHOLE && one.mesh) kept.set(key, { ...one, mesh: undefined, byKey: undefined, blocks: undefined, pavings: undefined })
  })
}
/** A copy without the room that its lists had to grow. */
const snug = skin => Object.fromEntries(Object.entries(skin).map(([name, value]) => [name, ArrayBuffer.isView(value) ? value.slice() : value]))
let template, seas

const streetsOf = async (x, y) => {
  template ??= load(TILEJSON).then(response => response.json()).then(({ tiles }) => tiles[0]).catch(error => { template = undefined; throw error })
  return (await load((await template).replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y)))?.arrayBuffer()
}

/** Heights as colours. The game has the bare ground that the wide land around is made of; anywhere else, and if it fails, comes the older map, with roofs and crowns in it outside America. */
async function colouredHeights(key) {
  const bare = await load(`ground://${key}`, 25000, 0).then(response => response?.arrayBuffer()).catch(() => {})
  if (bare?.byteLength === 262144) return new Uint8Array(bare)
  return (await load(`${HEIGHTS}/${key}.png`).then(response => response?.blob()).then(createImageBitmap)).data
}

/** Metres above the sea in one tile of the elevation map, 256 by 256. */
function heightsOf(x, y, zoom = ZOOM) {
  const wide = 2 ** zoom, key = `${zoom}/${(x % wide + wide) % wide}/${y}`
  if (!heights.has(key)) {
    if (heights.size > 40) heights.delete(heights.keys().next().value)
    heights.set(key, colouredHeights(key).then(async data => {
      const result = new Float32Array(65536)
      for (let i = 0; i < 65536; i++) result[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768
      levelTile(result, zoom, (x % wide + wide) % wide, y)
      seas ??= load('game://seas.bin').then(response => response.arrayBuffer()).then(readSeas).catch(error => console.warn('No map of the seas, so their beds show.', String(error)))
      const floor = await seas
      if (floor) fillSeas(result, floor, zoom, (x % wide + wide) % wide, y)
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

/** The same from one tile of the elevation map alone, for single spots. */
async function pointsOf(x, y) {
  const sheet = await heightsOf(x, y), at = value => Math.max(0, Math.min(255, Math.floor(value * 256)))
  return (u, v) => sheet[at(v) * 256 + at(u)]
}

/** Meshes of many buildings as one, with a note of which triangles belong to whom. */
function merge(skins) {
  const corners = skins.reduce((sum, { skin }) => sum + skin.position.length / 3, 0), total = skins.reduce((sum, { skin }) => sum + skin.indices.length, 0)
  const all = { position: new Float32Array(corners * 3), uv: new Float32Array(corners * 2), more: new Float32Array(corners * 2), normal: new Float32Array(corners * 3), colour: new Uint8Array(corners * 4), indices: new Uint32Array(total), sections: [] }
  const ranges = [], starts = []
  let at = 0
  for (const { skin } of skins) {
    starts.push(at)
    all.position.set(skin.position, at * 3)
    all.uv.set(skin.uv, at * 2)
    all.more.set(skin.more, at * 2)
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

/** The heights along the four edges of a tile, 257 to each: north, south, west and east. */
function rimOf(sample) {
  const rim = new Float32Array((RIM + 1) * 4)
  for (let k = 0; k <= RIM; k++) [[k / RIM, 0], [k / RIM, 1], [0, k / RIM], [1, k / RIM]].forEach((at, side) => { rim[side * (RIM + 1) + k] = sample(...at) })
  return rim
}

/** The ground of a tile, bent exactly where the houses think it is. Only its last metre and a half runs to the exact heights of the edge,
 *  where the tile next door and the wide land around meet it. A skirt hides what is left of a step. */
const FLAP = .35
function landOf(grid, SIZE, rim, wide, deep, paved) {
  const CELLS = SIZE - 2, skin = new Skin(12000), at = Array.from({ length: SIZE }, (_, i) => Math.max(1.5 / wide, Math.min(1 - 1.5 / wide, (i - .5) / CELLS)))
  // As the houses read it. The outer samples lie half a cell outside.
  const height = (i, j) => {
    const x = at[i] * CELLS + .5, y = at[j] * CELLS + .5, x0 = Math.min(Math.floor(x), SIZE - 2), y0 = Math.min(Math.floor(y), SIZE - 2), tx = x - x0, ty = y - y0, [nw, ne, sw, se] = [0, 1, SIZE, SIZE + 1].map(step => grid[y0 * SIZE + x0 + step])
    return ty > tx ? nw + (sw - nw) * ty + (se - sw) * tx : nw + (ne - nw) * tx + (se - ne) * ty
  }
  const place = (u, v, up) => [(u - .5) * wide, (.5 - v) * deep, up], point = (i, j) => place(at[i], at[j], height(i, j))
  while (skin.room < SIZE * SIZE + (RIM + 1) * 4 + RIM * 32) skin.make(skin.room * 2)
  const corner = (position, uv, normal) => {
    const k = skin.count++
    skin.position.set(position, k * 3)
    skin.normal.set(normal, k * 3)
    skin.uv.set(uv, k * 2)
    skin.colour.set([92, 104, 66, 255 * paved(position[0], position[1])], k * 4)
    return k
  }
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const [west, east] = [point(Math.max(0, i - 1), j), point(Math.min(SIZE - 1, i + 1), j)], [north, south] = [point(i, Math.max(0, j - 1)), point(i, Math.min(SIZE - 1, j + 1))]
    const n = [-(east[2] - west[2]) / (east[0] - west[0]), -(north[2] - south[2]) / (north[1] - south[1]), 1], size = Math.hypot(...n)
    corner(point(i, j), [at[i], at[j]], n.map(value => value / size))
  }
  const list = skin.lists[SLOTS.indexOf('Ground')] = []
  for (let j = 0; j < SIZE - 1; j++) for (let i = 0; i < SIZE - 1; i++) {
    const a = j * SIZE + i
    list.push(a, a + SIZE, a + SIZE + 1, a, a + SIZE + 1, a + 1)
  }
  // Along each edge a strip joins the grid's outer row to the finer row of the edge itself.
  const last = SIZE - 1, sides = [[k => k, k => [k / RIM, 0], [0, 1, 0]], [k => last * SIZE + k, k => [k / RIM, 1], [0, -1, 0]], [k => k * SIZE, k => [0, k / RIM], [-1, 0, 0]], [k => k * SIZE + last, k => [1, k / RIM], [1, 0, 0]]]
  sides.forEach(([inner, uvOf, outward], side) => {
    const ends = Array.from({ length: RIM + 1 }, (_, k) => place(...uvOf(k), rim[side * (RIM + 1) + k])), nearest = k => Math.max(0, Math.min(last, Math.round(k / RIM * CELLS + .5)))
    const outer = ends.map((end, k) => corner(end, uvOf(k), [...skin.normal.subarray(inner(nearest(k)) * 3, inner(nearest(k)) * 3 + 3)]))
    // The north and east sides run the other way round than the south and west ones.
    const face = side === 0 || side === 3 ? (a, b, c) => list.push(a, b, c) : (a, b, c) => list.push(a, c, b)
    for (let i = 0, k = 0; i < last || k < RIM;) {
      if (i === last || k < RIM && (k + 1) / RIM <= at[i + 1]) face(outer[k], inner(i), outer[++k])
      else face(outer[k], inner(i), inner(++i))
    }
    for (let k = 0; k < RIM; k++) {
      const [a, b] = [ends[k], ends[k + 1]].map(([x, y, up]) => [x + outward[0] * FLAP, y + outward[1] * FLAP, up - .04])
      // Tiles are a little narrower toward the pole and drawn square, so a hair stays open between two. A flap just below the lawn closes it.
      skin.face('Ground', [ends[k], ends[k + 1], b, a], [0, 0, 1], [uvOf(k), uvOf(k + 1), uvOf(k + 1), uvOf(k)], [92, 104, 66], 0)
      skin.face('Ground', [a, b, [b[0], b[1], b[2] - 20], [a[0], a[1], a[2] - 20]], outward, [uvOf(k), uvOf(k + 1), uvOf(k + 1), uvOf(k)], [92, 104, 66], 0)
    }
  })
  return skin.finish()
}

/** How far the land around a spot is the paved ground of a centre, from 0 to 1: by how much of it city buildings cover, less what homes do. */
function pavedOf(buildings, wide, deep, sandy) {
  const step = 24, across = Math.ceil(wide / step) + 1, down = Math.ceil(deep / step) + 1, sums = new Float32Array(across * down)
  for (const building of buildings) {
    if (building.bottom > 3) continue
    const [x, y] = building.centre, reach = 55 + Math.sqrt(building.area) / 2, i0 = (x + wide / 2) / step, j0 = (y + deep / 2) / step, r = Math.ceil(reach / step), worth = building.area * (isUrban(building) || building.chalet && building.area > 220 ? 1 : building.chalet ? 0 : HOMELY.has(building.kind) ? -2 : 0)
    if (worth) for (let j = Math.max(0, Math.floor(j0 - r)); j <= Math.min(down - 1, j0 + r); j++) for (let i = Math.max(0, Math.floor(i0 - r)); i <= Math.min(across - 1, i0 + r); i++) {
      sums[j * across + i] += Math.min(worth, 5000) * Math.max(0, 1 - Math.hypot(i - i0, j - j0) * step / reach)
    }
  }
  return (x, y) => {
    // A beach in front of hotels stays a beach.
    if (sandy(x / wide + .5, .5 - y / deep)) return 0
    const i = Math.max(0, Math.min(across - 1, Math.round((x + wide / 2) / step))), j = Math.max(0, Math.min(down - 1, Math.round((y + deep / 2) / step)))
    return Math.max(0, Math.min(1, (sums[j * across + i] / 3770 - .10) / .15))
  }
}
const OF_HOMES = new Set(['mailbox', 'rollBin', 'hoop', 'cooler', 'flag', 'boards', 'pickets', 'wire'])
const HOMELY = new Set(['house', 'garage', 'shed', 'barn'])

/** Which square of a tile a building belongs to. */
function blockOf([east, north], wide) {
  const cell = value => Math.max(0, Math.min(BLOCKS - 1, Math.floor((value / wide + .5) * BLOCKS)))
  return cell(north) * BLOCKS + cell(east)
}

/** Wires as thin rods of three sides. lines: two ends each. The material thickens them with distance, or they would flicker. */
function wiresOf(lines) {
  const skin = new Skin(4096), thick = .011
  for (let i = 0; i < lines.length; i += 6) {
    const a = lines.slice(i, i + 3), b = lines.slice(i + 3, i + 6), way = b.map((value, k) => value - a[k]), long = Math.hypot(...way)
    if (long < .05) continue
    const flat = Math.hypot(way[0], way[1]), side = flat > 1e-3 * long ? [-way[1] / flat, way[0] / flat, 0] : [1, 0, 0]
    const up = [way[1] * side[2] - way[2] * side[1], way[2] * side[0] - way[0] * side[2], way[0] * side[1] - way[1] * side[0]].map(value => value / long)
    const around = [0, 1, 2].map(k => { const angle = k * Math.PI * 2 / 3 + Math.PI / 6; return side.map((value, n) => value * Math.cos(angle) + up[n] * Math.sin(angle)) })
    const first = skin.count, list = skin.lists[SLOTS.indexOf('Wire')] ??= []
    if (first + 6 > skin.room) skin.make(skin.room * 2)
    for (const [end, k] of [[a, 0], [b, 3]]) around.forEach((n, j) => {
      skin.position.set(end.map((value, m) => value + n[m] * thick), (first + k + j) * 3)
      skin.normal.set(n, (first + k + j) * 3)
      skin.colour.set([40, 40, 42, 255], (first + k + j) * 4)
    })
    skin.count += 6
    for (let j = 0; j < 3; j++) {
      const p = first + j, q = first + (j + 1) % 3
      list.push(p, q, q + 3, p, q + 3, p + 3)
    }
  }
  return skin.finish()
}

/** Only the tall buildings of a tile, for the horizon. Their ground may be coarse, so that a whole city needs few downloads. */
async function skyline({ x, y }) {
  const lat = latOf(y + .5), lon = (x + .5) / 2 ** ZOOM * 360 - 180, metres = degreeMetres(lat), wide = 360 / 2 ** ZOOM * metres.east, deep = (latOf(y) - latOf(y + 1)) * metres.north
  const less = 3, [streets, heights] = await Promise.all([streetsOf(x, y), heightsOf(x >> less, y >> less, ZOOM - less)])
  const at = (value, tile) => Math.max(0, Math.min(255, Math.floor((value + (tile & (1 << less) - 1)) * 256 / (1 << less))))
  const { count, mesh } = skylineOf(streets, (u, v) => heights[at(v, y) * 256 + at(u, x)], wide, deep, claimed({ x, y, wide, deep }), tiledShare(lat, lon)), packer = new Packer()
  packer.add('PLAC', new Int32Array([x, y, ZOOM, 0]), new Float64Array([lat, lon, wide, deep]))
  if (count) addMesh(packer, 'FAR_', [0, 0], mesh)
  return { bytes: packer.finish(), found: count }
}

async function tile({ x, y, refinements, only, walks, bays, pools, ponds, moved }) {
  const began = performance.now(), lat = latOf(y + .5), lon = (x + .5) / 2 ** ZOOM * 360 - 180
  const old = kept.get(`${x}/${y}`)
  const source = old?.source ?? await (async () => {
    const wanted = listsHomes(lat, lon), across = 360 / 2 ** ZOOM
    // Nobody waits long for it: without the list homes look like their neighbours.
    const known = isListed(lat, lon) ? loadSoon(listUrl(x * across - 180, latOf(y + 1), (x + 1) * across - 180, latOf(y)), 7000).then(response => response?.json()).then(readList).catch(error => void console.warn(`The list of buildings: ${error.message}`)) : undefined
    const metres = degreeMetres(lat), wide = 360 / 2 ** ZOOM * metres.east, deep = (latOf(y) - latOf(y + 1)) * metres.north, map = streetsOf(x, y)
    // Nobody waits long for the other bank of a river either.
    const spans = Promise.race([map.then(bytes => landingsBeyond(layersOf(bytes), { x, y, wide, deep, streetsOf, groundOf: pointsOf })), new Promise(done => setTimeout(done, 6000, []))])
      .catch(error => void console.warn(`Bridges: ${error.message}`))
    const [streets, sample, buildings, addresses, places, listed, bridges] = await Promise.all([map, groundOf(x, y), surveyTile('buildings', ZOOM, x, y),
      wanted ? surveyTile('addresses', ZOOM, x, y) : new ArrayBuffer(0), surveyTile('places', ZOOM, x, y), known, spans])
    const edge = edgeNear({ x, y, wide, deep }), layers = layersOf(streets)
    const flat = edge ? undefined : levelWater(sample, layers.water, wide, deep), bent = edge ? edge.bend(sample) : flat?.ground ?? sample
    const roads = edge ? [] : gradedRoads(layers, lat, lon, wide, deep)
    // Beside water that came down the banks are steep, and the large triangles would pull the water up with them.
    const { grid, size } = gradedGround(bent, roads, wide, deep, flat?.isBed)
    const busy = (layers.poi?.length ?? 0) >= 120
    return { streets, buildings, addresses, places: busy ? undefined : places, listed, bridges, grid, size, water: flat?.water, edge, rim: rimOf(bent), incomplete: !buildings || !addresses }
  })()
  const loaded = performance.now(), mesh = new PlaceMesh(), SIZE = source.size
  tidy()
  const made = composeTile({ x, y, ...source, gridSize: SIZE, folded: true, maximum: MOST, refinements, mesh })
  const composed = performance.now(), packer = new Packer(), rows = [], loops = [], points = [], blocks = Array.from({ length: BLOCKS * BLOCKS }, () => []), byKey = new Map()
  const ranges = mesh.ranges.filter(({ building }) => building)
  mesh.wide = made.wide
  mesh.deep = (latOf(y) - latOf(y + 1)) * degreeMetres(lat).north
  // Land that another part of the game builds by itself.
  stepBack(ranges.map(({ building }) => building))
  const area = { x, y, wide: made.wide, deep: mesh.deep }, taken = claimed(area), dug = claimed({ ...area, ground: true })
  mesh.parts = new Map()
  mesh.names = namesOf(made.signs)
  for (const { building } of ranges) if (building.parent) mesh.parts.has(building.parent) ? mesh.parts.get(building.parent).push(building) : mesh.parts.set(building.parent, [building])
  for (const range of ranges) {
    const { building } = range, { centre } = building, index = rows.length
    if (building.roof === undefined || taken?.(...centre)) continue
    const [low, high] = keyOf(building.key), block = building.block ?? blockOf(centre, made.wide), first = loops.length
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
  const north = mesh.deep, laid = (skin, above, below) => fine(drape(skin, source.grid, SIZE, made.wide, north, above, below))
  const together = skins => merge(skins.map(skin => ({ skin, index: 0 }))).mesh
  // Along finely built land of another part both grounds end at one height.
  const { edge } = source, fine = mesh => edge ? edge.refine(mesh) : mesh, heightAt = edge && groundAt(source.grid, SIZE, made.wide, north), met = (mesh, laid = false) => edge ? edge.join(mesh, heightAt, laid) : mesh, stood = (rows, beside) => { const left = rowsWithout(rows, 7, taken, beside); return edge ? edge.stand(left, 7, heightAt) : left }
  packer.add('PLAC', new Int32Array([x, y, ZOOM, source.incomplete ? 1 : 0]), new Float64Array([lat, lon, made.wide, north]))
  packer.add('BLDG', new Uint8Array(table))
  packer.add('LOOP', new Uint32Array(loops))
  packer.add('PNTS', new Float32Array(points))
  // GRND: the heights of the ground on a square grid. The outer ones lie half a cell outside the tile.
  packer.add('GRND', new Uint32Array([SIZE, SIZE - 2]), source.grid)
  // After a laser scan only the blocks with a better roof are sent again.
  const drawn = blocks.map((list, block) => only && !only.has(block) ? [] : list.map(({ range, index }) => ({ skin: skinOf(mesh, range, BARE), index })))
  tidy()
  drawn.forEach((skins, block) => {
    if (!skins.length) return
    tidy()
    const { mesh, ranges } = merge(skins)
    addMesh(packer, 'FAR_', [block, 0], mesh, ranges)
  })
  // What is paved, and where no tree may stand.
  let stone = old?.stone, lanes = old?.lanes
  // Drives that the photograph shows elsewhere take their cars, mailboxes and bins with them.
  const pavings = blocks.map((list, block) => drawn[block].length === list.length ? drawn[block].map(({ skin }) => ({ skin: snug(skin.paving), index: 0 })) : old?.pavings[block] ?? [])
  const parking = bays?.length ? parkingOf(bays, source.grid, SIZE, made.wide, north, { region: 'america' }) : undefined
  // Car parks keep their cars when more drives are shown later.
  const parkedCars = parking?.cars ?? old?.made.parkedCars ?? []
  if (parkedCars.length) made.cars = new Float32Array([...made.cars, ...parkedCars])
  if (moved) {
    const drives = merge(pavings.flat()).mesh, { early } = refinements
    lanes = moreLanes(lanes, drives, made.wide, north)
    addMesh(packer, 'ROAD', [1, 0], met(without(early ? together([laid(drives, .005, .03), laid(pathsOf(early.walks, source.grid, SIZE, made.wide, north)), ...early.pools?.length ? [poolsOf(early.pools, source.grid, SIZE, made.wide, north)] : []]) : laid(drives, .005, .03), taken), true))
    // The wires hang from the poles that stand already.
    const rows = (list, homely) => { const some = []; for (let i = 0; i < list.length; i += 7) if (OF_HOMES.has(PROPS[list[i]].name) === homely) some.push(...list.subarray(i, i + 7)); return some }
    made.props = new Float32Array([...rows(old.made.props, false), ...rows(made.props, true)])
    packer.add('PROP', stood(made.props))
    packer.add('CARS', stood(made.cars, APART))
  }
  if (only && (walks?.length || parking || pools?.length)) {
    const paths = pathsOf(walks ?? [], source.grid, SIZE, made.wide, north), flat = laid(parking ? together([paths, parking.lines]) : paths)
    // Water lies level, whatever the lawn around it does.
    addMesh(packer, 'ROAD', [2, 0], met(without(pools?.length ? together([flat, poolsOf(pools, source.grid, SIZE, made.wide, north)]) : flat, taken), true))
    lanes = moreLanes(lanes, paths, made.wide, north)
  }
  // What the street map has is drawn already.
  if (only && ponds?.length) addMesh(packer, 'WATR', [0, 0], without(waterOf(new VectorTile(new PbfReader(new Uint8Array(withPonds(undefined, ponds)))).layers.water, source.grid, SIZE, made.wide, north, source.water), taken))
  if (!only) {
    const wires = [], street = skinOf(mesh, mesh.ranges.at(-1), FULL, wires), drives = merge(pavings.flat())
    ;({ stone, lanes } = stoneOf([street.paving, drives.mesh], made.wide, north))
    tidy()
    // In pieces, so that several threads get them ready. Drives are ROAD 1 and walks ROAD 2.
    const roads = met(without(laid(street.paving, .04, .01), taken, .3), true), yards = met(without(laid(drives.mesh, .005, .03), taken), true)
    addPieces(packer, 'ROAD', roads, made.wide, north, 3, square => [0, square])
    addMesh(packer, 'ROAD', [1, 0], yards)
    addPieces(packer, 'THNG', without(street, taken), made.wide, north, BLOCKS / 2)
    addPieces(packer, 'WIRE', without(wiresOf(wires), taken), made.wide, north, BLOCKS)
    if (source.streets?.byteLength) addMesh(packer, 'WATR', [0, 0], without(waterOf(new VectorTile(new PbfReader(new Uint8Array(source.streets))).layers.water, source.grid, SIZE, made.wide, north, source.water), taken))
    // What stands here in many copies: seven numbers each, see Mesh.props, and the cars, see parkedCar().
    packer.add('PROP', stood(made.props))
    packer.add('CARS', stood(made.cars, APART))
    const land = met(without(fine(landOf(source.grid, SIZE, source.rim, made.wide, north, pavedOf(ranges.map(({ building }) => building), made.wide, north, sandOf(source.streets)))), dug, 4))
    addMesh(packer, 'LAND', [0, 0], edge ? edge.under(land, [roads, yards]) : land)
  }
  latest = `${x}/${y}`
  kept.delete(latest)
  kept.set(latest, { x, y, source, mesh, byKey, blocks, stone, lanes, pavings, made: { props: made.props, lat, lon, wide: made.wide, deep: north, x, y, extent: made.extent, circles: made.circles, suburbBuildings: made.suburbBuildings, shrubs: made.shrubs, cars: made.cars, parkedCars }, refinements })
  forget()
  const bytes = packer.finish()
  return { bytes, about: { lat, lon, wide: made.wide, middle: source.grid[SIZE * SIZE >> 1] }, buildings: rows.length, incomplete: source.incomplete, loading: loaded - began, composing: composed - loaded, packing: performance.now() - composed }
}

/** After a long flight a tile may be forgotten here while the game still shows it. */
async function keptTile(x, y) {
  const key = `${x}/${y}`, old = kept.get(key)
  if (old?.mesh) return old
  await tile({ x, y, refinements: old?.refinements })
  const known = kept.get(key)
  // Drives and walks that the photograph has shown since are not drawn again, but no tree may stand there.
  if (known && old) for (const name of ['stone', 'lanes', 'made']) known[name] = old[name]
  return known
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

// Homes that a laser scan may measure. The limits are those of src/lidar/survey.js.
const UNMEASURED = new Set(['tower', 'deco', 'monument', 'arcade', 'canopy', 'silo', 'office', 'parking'])

/** The homes of a tile within reach of a spot: their outlines in metres from it. */
function homes({ x, y, lat, lon, reach }) {
  const known = kept.get(`${x}/${y}`), metres = degreeMetres(lat), list = []
  for (const { id, rings, mapped, area, height, kind } of known?.made.suburbBuildings ?? []) {
    if (!id || rings.length > 1 || area > 1500 || height > 26 || UNMEASURED.has(kind)) continue
    const ring = (mapped ?? rings[0]).map(point => {
      const at = fromTilePosition(known.made, point.x, point.y)
      return [(at.lon - lon) * metres.east, (at.lat - lat) * metres.north]
    })
    if (Math.max(...ring[0].map(Math.abs)) < reach - 25) list.push({ id, ring })
  }
  return { list }
}

/** Where poles stand: metres east and north, one after the other. */
function polesOf(props) {
  const list = []
  for (let i = 0; i < props.length; i += 7) if (props[i] === PROP.pole || props[i] === PROP.transformer) list.push(props[i + 1], props[i + 2])
  return new Float32Array(list)
}

/** Where its homes and streets are, for the coarse photograph, which he waits for. */
async function lots({ x, y }) {
  const known = kept.get(`${x}/${y}`) ?? await keptTile(x, y)
  if (!known) throw new Error('This tile is not known.')
  return { lots: lotsOf(known) }
}

function lotsOf({ source, made }) {
  const rings = [], ids = [], shared = {}
  for (const { id, homes, rings: [ring], bottom } of made.suburbBuildings) if (ring && !(bottom > 3)) {
    // How many homes share this roof.
    if (homes > 1) shared[id] = homes
    ids.push(id)
    rings.push(ring.length, ...ring.flatMap(point => [point.x / made.extent, point.y / made.extent]))
  }
  return { rings: new Float32Array(rings), ids, shared, streets: source.streets, wide: made.wide, circles: made.circles.map(({ p: [east, north], r }) => [east / made.wide + .5, .5 - north / made.deep, r]) }
}

/** What the trees of a tile have to know about it. */
async function landscape({ x, y }) {
  const known = kept.get(`${x}/${y}`) ?? await keptTile(x, y)
  if (!known) throw new Error('This tile is not known.')
  const { source, made, stone, lanes } = known
  return { land: { ...lotsOf(known), ground: source.grid, gridSize: source.size, shrubs: made.shrubs, cars: made.cars, poles: polesOf(made.props), stone, lanes } }
}

/** Roofs that no outline has, each with the block where it stands. Where the game has made up a home for an address, that one moves there. */
function newRoofs(old, added) {
  const { wide, deep } = old.made, before = old.refinements?.added ?? [], taken = new Set(before.map(({ id }) => id))
  return added.filter(({ ring }) => !before.some(one => Math.hypot((one.ring[0][0] + one.ring[2][0] - ring[0][0] - ring[2][0]) * wide, (one.ring[0][1] + one.ring[2][1] - ring[0][1] - ring[2][1]) * deep) < 5)).map(one => {
    const [u, v] = [0, 1].map(k => (one.ring[0][k] + one.ring[2][k]) / 2), [east, north] = [(u - .5) * wide, (.5 - v) * deep]
    let id = `scan:${Math.round(u * 4096)},${Math.round(v * 4096)}`, least = 18, spot = [east, north]
    if (one.area > 55) for (const { range: { building } } of old.byKey.values()) {
      const away = Math.hypot(building.centre[0] - east, building.centre[1] - north)
      if (building.unseen && !taken.has(building.key) && away < least) { least = away; id = building.key; spot = building.centre }
    }
    taken.add(id)
    return { ...one, id, block: blockOf(spot, wide) }
  })
}

/** All fences of a tile once a scan has found `rows`, or nothing where it knew them. */
function newFences(known, rows, wide, deep) {
  const inMetres = row => ({ a: [row[0] * wide, row[1] * deep], b: [row[2] * wide, row[3] * deep], row }), old = Array.from({ length: (known?.length ?? 0) / NUMBERS }, (_, i) => inMetres([...known.subarray(i * NUMBERS, (i + 1) * NUMBERS)])), more = unknownFences(old, rows.map(inMetres))
  return more.length ? new Float32Array([...old, ...more].flatMap(({ row }) => row)) : undefined
}

/**
 * A tile again, with the roofs that a laser scan has measured, or the garages where the photograph shows a drive. Only the blocks that they change.
 * first: whether this is the first look at the homes around him. Its walks and pools lie among the drives, which change again, until those of the whole tile come.
 */
async function improve({ x, y, surveys = {}, drives = {}, walks = [], bays, parked, fences, added, white, pools, ponds, roofs: painted, first }) {
  const old = await keptTile(x, y), only = new Set()
  if (!old) return { gone: true }
  // Drives come from the aerial photograph, across and down the tile.
  const { lat, lon, wide } = old.made, metres = degreeMetres(lat)
  const spot = (u, v, width) => ({ width, lat: lat + (.5 - v) * old.mesh.deep / metres.north, lon: lon + (u - .5) * wide / metres.east })
  const yards = Object.fromEntries(Object.entries(drives).map(([id, [u, v, width, beside, pale, more, walk]]) => [id, width ? { ...spot(u, v, width), poured: true, beside: beside === 1, pale: pale === undefined ? undefined : pale === 1, ...more?.length && { more: more.map(one => spot(...one)) }, ...walk && { walk: walk.map(one => spot(...one)) } } : { none: true, ...walk && { walk: walk.map(one => spot(...one)) } }]))
  for (const [block, list] of old.blocks.entries()) if (list.some(({ range }) => surveys[range.building.key] || drives[range.building.key] || painted?.[range.building.key])) only.add(block)
  const roofs = newRoofs(old, added ?? [])
  for (const { block } of roofs) only.add(block)
  const known = old.refinements?.fences, more = fences?.length && newFences(known, fences, wide, old.made.deep)
  if (!only.size && !walks.length && !bays?.length && !pools?.length && !ponds?.length && !parked && !more && !(white && known)) {
    // For the fences that a scan may still find.
    if (white) old.refinements = { ...old.refinements, white }
    return { gone: true }
  }
  if (ponds?.length) old.source.streets = withPonds(old.source.streets, ponds)
  const early = first ? { walks, pools } : walks.length || parked || pools ? undefined : old.refinements?.early
  const refinements = { ...old.refinements, early, roofs: painted ? { ...old.refinements?.roofs, ...painted } : old.refinements?.roofs, added: [...old.refinements?.added ?? [], ...roofs], surveys: { ...old.refinements?.surveys, ...surveys, ...Object.fromEntries(roofs.map(({ id, low, tall, turn }) => [id, { eave: low, ridge: tall, shape: 'gable', turn, wings: [] }])) }, yards: { ...old.refinements?.yards, ...yards }, parked: parked ?? old.refinements?.parked, fences: more ?? known, white: white ?? old.refinements?.white, laid: walks.length ? walks.filter(({ half, pale }) => half && pale !== undefined) : old.refinements?.laid }
  // Vans among the sheds, now that the drives are known.
  const metresOf = ([u, v]) => [(u - .5) * wide, (.5 - v) * old.made.deep], lines = (refinements.laid ?? []).map(({ points, half }) => ({ half, points: points.map(metresOf) }))
  if (walks.length || roofs.length) for (const { ring, block } of refinements.added) if (onDrive(ring.map(metresOf), lines)) only.add(block)
  return { measured: Object.keys(surveys).length, fresh: roofs.map(({ id }) => id), ...await tile({ x, y, refinements, only, walks: first ? undefined : walks, bays, pools: first ? undefined : pools, ponds, moved: Boolean(first) || early !== old.refinements?.early || Object.keys(drives).length > 0 || bays?.length > 0 || Boolean(parked) || Boolean(more) || Boolean(white && known) }) }
}

const WORK = {
  tile, skyline, middle, near, homes, lots, landscape, improve,
  claims: ({ list }) => {
    const touched = setClaims(list)
    for (const [key, one] of kept) if (touched(one)) kept.delete(key)
  },
  here: spot => {
    here = spot
    forget()
  },
}
self.onmessage = async ({ data: { id, op, ...job } }) => {
  try {
    self.postMessage({ id, ...await WORK[op](job) })
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
