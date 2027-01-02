import { storeyOf } from './storeys.js'
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import earcut from 'earcut'
import { degreeMetres, smooth } from '../live-ground/recipe.js'
import { makeRoadClearance, treeSites } from '../vegetation-sites.js'
import { heightsAround } from './heights.js'
import { slopedRoof, tiledShare, tilesOf } from './tiled.js'
import { dress, identify, isOpen, massOf, styleAt, usualHeight } from './identify.js'
import { addTerrace, terraceRoof } from './terrace.js'
import { addParapet, adobeHeight, adobeLook, isAdobe, markAdobe } from './adobe.js'
import { addBalconies, chaletHeight, chaletLook, isAlpine, isChalet } from './alpine.js'
import { addChimney, addDormers, addPorch, addSteeple, edgeRoof, roofOver } from './homes-roof.js'
import { blackDrive, CRAFTSMAN, HOMES, COLONIAL, styleHome, trimOf } from './homes-style.js'
import { addBay, addBed, addLamp, addMeter, addRoofDetails, addStoneFoot, bayFor, dressed } from './home-details.js'
import { CLOCK_TOWER, CURVES, OPERA_HOUSE, PARTHENON, clockTower, eiffelTower, isPyramid, operaHouse, parthenon, stonePyramid } from './landmarks.js'
import { FAMILY, ROLE } from './facade-shaders.js'
import { CITY_WALL, cityAt, isUrban, raiseCity, urbanLook, weathered } from './urban.js'
import { addSigns } from './signs.js'
import { buildElevated, readTracks, takeStations } from './elevated.js'
import { mainAngle, pitchedRoof } from './roofs.js'
import { HomeYards } from './home-street.js'
import { furnish, layStreets, streetStyle } from './street-life.js'
import { AMERICA, turningCircles } from './turning-circles.js'
import { packPatch } from './patches.js'
import { BRIDGE } from '../riverfront/front.js'
import { deckRise, deckShape } from './footbridge.js'
import { raiseSpan, sortRoads, spanNear } from './spans.js'
import { missingHomes, readDoors } from './new-homes.js'
import { roadWidths } from './road-widths.js'
import { wallOfDrive } from '../yards/driveways.js'
import { doorAtWalk, driveBeside, pathToDrive, straightTo, walksToStreet } from '../facts/drives.js'
import { addOpenRoofs, addTrueChimneys } from '../facts/fittings.js'
import { goesOn, isWire, NUMBERS, toCorners, whiteShare } from '../facts/fences.js'
import { sheetMetal } from '../facts/roof-colours.js'
import { inside, onDrive } from '../facts/unmapped.js'
import { withGuesses } from '../facts/guessed.js'
import { garagesOf, rowOfDoors } from './row-of-homes.js'
import { blockRoof, takeHouses } from '../facts/house.js'
import { takeList } from '../facts/list.js'
import { porchBefore } from '../facts/porches.js'
import { dressBy, judge } from '../facts/style.js'
import { mostly } from '../facts/winter-drives.js'

// One street tile: what every building is, its walls and roof, the roads and
// the driveways. Pure data in and out, so that it runs in a worker.
export const ZOOM = 14
export const GRID_SIZE = 16
export const STRIDE = 44
const SOLID_BLOCKS = 6
const FLAT_BLOCKS = 4
// The small parts of homes lie in this many by this many patches.
const PATCHES = 8
// Awnings, lamps and parked cars are drawn only near the player, so their blocks are small.
const FINE_BLOCKS = 10
// Things that come in a detailed and a plain version lie in smaller blocks, so that few are drawn in full.
const SWAP_BLOCKS = 20
const TILES = 2 ** ZOOM
const EXTENT = 4096
const MERCATOR_CIRCUMFERENCE = 40075016.6856
const GROUND_GRID_SIZE = 33
const ROAD_WIDTHS = roadWidths(0, 0)
const FOOTPATH_WIDTHS = { pedestrian: 4.2, footway: 1.55, cycleway: 2.45, path: 1.20, steps: 1.30 }
const WINDOWS = 0, DOOR = 1, GARAGE = 2, BLANK = 3, FOOTING = 4
const PLAIN = 0
// Roofs that need their own height above the floors the map counts.
const RIDGED = new Set(['gabled', 'gambrel', 'hipped', 'half_hipped'])
// Fronts from before the time of flat roofs, see tiled.js.
const OLD_FRONTS = new Set(['sash', 'frame', 'paris', 'georgian', 'shutters', 'classical'].map(name => FAMILY[name]))
const BUILDING_COLORS = [
  [162, 162, 151], [179, 170, 155], [158, 170, 174], [143, 154, 155],
  [168, 154, 145], [184, 172, 151], [143, 142, 138], [173, 179, 172],
]
const NAMED = { white: 'e6e4de', black: '333333', gray: '8e8e8c', grey: '8e8e8c', red: '8e4438', brown: '7a5a44', beige: 'd8c9a8', yellow: 'd8bc74', green: '6f8462', blue: '6c86a0', orange: 'c08050', silver: 'b8bcbe', tan: 'c4a67c' }

const clamp = (value, min, max) => Math.max(min, Math.min(value, max))
const wrapped = x => ((x % TILES) + TILES) % TILES

function colourOf(text) {
  if (typeof text !== 'string') return undefined
  const code = NAMED[text.toLowerCase()] ?? /^#([0-9a-f]{6})$/i.exec(text)?.[1]
  if (!code) return undefined
  // Painted walls are never as pure as a tag says.
  return [0, 2, 4].map(i => Math.round(34 + parseInt(code.slice(i, i + 2), 16) * .76))
}

export function gridIndex(point, extent) {
  return clamp(Math.floor(point / extent * GRID_SIZE), 0, GRID_SIZE - 1)
}

export function withinRing(ring, x, y) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function contains(building, x, y) {
  return x >= building.bounds[0] && y >= building.bounds[1] && x <= building.bounds[2] && y <= building.bounds[3]
    // What a riverfront draws itself, and does not make solid, has no rings left.
    && building.rings.length > 0 && withinRing(building.rings[0], x, y)
    && !building.rings.slice(1).some(ring => withinRing(ring, x, y))
}

export function fromTilePosition(tile, x, y) {
  const tileX = wrapped(tile.x + x / tile.extent)
  const tileY = tile.y + y / tile.extent
  return {
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * tileY / TILES))) * 180 / Math.PI,
    lon: tileX / TILES * 360 - 180,
  }
}

function footprintBounds(ring) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of ring) {
    bounds[0] = Math.min(bounds[0], x)
    bounds[1] = Math.min(bounds[1], y)
    bounds[2] = Math.max(bounds[2], x)
    bounds[3] = Math.max(bounds[3], y)
  }
  return bounds
}

function roadJoin(normal, adjacent) {
  if (!adjacent) return normal
  const x = normal.x + adjacent.x
  const y = normal.y + adjacent.y
  const scale = Math.hypot(x, y)
  if (scale < 0.5) return normal
  const miter = Math.max(scale * 0.65, x * normal.x + y * normal.y)
  return { x: x / miter, y: y / miter }
}

function suburbanYardTrees(buildings, tile, metersPerUnit, groundAt, occupied, existingTrees, budget) {
  if (budget <= 0 || !buildings.length) return []
  const extras = []
  const seen = new Set()
  for (const t of existingTrees) {
    seen.add(`${Math.floor(t.x * metersPerUnit / 10)}/${Math.floor(t.y * metersPerUnit / 10)}`)
  }
  const extent = tile.extent
  for (let i = 0; i < buildings.length && extras.length < budget; i++) {
    const b = buildings[i]
    if (b.height > 12) continue
    const halfW = (b.bounds[2] - b.bounds[0]) * 0.5
    const halfH = (b.bounds[3] - b.bounds[1]) * 0.5
    const spanMeters = Math.max(halfW, halfH) * 2 * metersPerUnit
    if (spanMeters < 5 || spanMeters > 34) continue
    // Deterministically scatter 1-2 yard trees around each suburban home footprint.
    const count = b.seed > 0.38 ? 2 : 1
    for (let k = 0; k < count && extras.length < budget; k++) {
      const angle = (b.seed * 19.7 + k * 2.65 + (i % 7) * 0.89) % (Math.PI * 2)
      const distMeters = Math.max(halfW, halfH) * metersPerUnit + 4.8 + ((b.seed * 31 + k * 13) % 1) * 7.5
      const distUnits = distMeters / metersPerUnit
      const tx = b.x + Math.cos(angle) * distUnits
      const ty = b.y + Math.sin(angle) * distUnits
      if (tx < 4 || ty < 4 || tx > extent - 4 || ty > extent - 4) continue
      const cellKey = `${Math.floor(tx * metersPerUnit / 10)}/${Math.floor(ty * metersPerUnit / 10)}`
      if (seen.has(cellKey) || occupied(tx, ty)) continue
      seen.add(cellKey)
      const seed = ((b.seed * 73.1 + k * 0.37 + i * 0.013) % 1 + 1) % 1
      extras.push({
        x: tx,
        y: ty,
        ground: groundAt(tx / extent, ty / extent),
        seed,
        woodland: false,
        yard: true,
      })
    }
  }
  return extras
}

function buildGroundGrid(groundAt) {
  const n = GROUND_GRID_SIZE
  const grid = new Float32Array(n * n)
  for (let gy = 0; gy < n; gy++) {
    const v = gy / (n - 1)
    for (let gx = 0; gx < n; gx++) {
      const u = gx / (n - 1)
      grid[gy * n + gx] = groundAt(u, v)
    }
  }
  return { grid }
}

function decodeGroundStreets(layer, streetDensity, northAmericanPaint) {
  if (!layer) return []
  const streets = []
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const walking = tags.class === 'path'
    const width = walking ? FOOTPATH_WIDTHS[tags.subclass] : ROAD_WIDTHS[tags.class]
    if (feature.type !== 2 || !Number.isFinite(width) || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    const isBridge = tags.brunnel === 'bridge'
    const raise = isBridge ? clamp(Number(tags.layer) * 4.2 || 4.2, 3.6, 14) : 0
    const isDirt = tags.class === 'track' || ['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(tags.surface)
    const shoulder = !isBridge && !isDirt && !walking && width >= 6 && !['motorway', 'trunk'].includes(tags.class)
      ? (streetDensity > 80 ? Math.min(2.6, 1.15 + width * 0.11) : 0.85)
      : 0
    const lines = feature.loadGeometry()
    if (!lines.length) continue
    streets.push({
      cls: tags.class,
      subclass: tags.subclass || '',
      width,
      shoulder,
      raise,
      isBridge,
      isDirt,
      isPath: walking,
      oneway: Boolean(tags.oneway),
      northAmericanPaint,
      lines,
    })
  }
  return streets
}

function classifyLandcoverKind(layerName, tags) {
  const cls = tags.class || ''
  const sub = tags.subclass || ''
  if (layerName === 'park') return 'grass'
  if (layerName === 'landcover') {
    if (cls === 'wood' || sub === 'forest' || sub === 'wood') return 'wood'
    if (cls === 'grass' || ['grass', 'grassland', 'meadow', 'park', 'garden', 'village_green'].includes(sub)) return 'grass'
    if (cls === 'sand' || ['sand', 'beach'].includes(sub)) return 'sand'
    if (cls === 'rock' || cls === 'ice' || ['bare_rock', 'scree', 'cliff'].includes(sub)) return 'rock'
    if (cls === 'farmland' || cls === 'wetland') return 'grass'
    return null
  }
  if (layerName === 'landuse') {
    if (['park', 'cemetery', 'grass', 'meadow', 'recreation_ground', 'pitch', 'golf_course', 'garden', 'village_green'].includes(cls)) return 'grass'
    if (['commercial', 'retail', 'industrial', 'railway', 'hospital', 'university', 'school', 'stadium', 'plaza', 'pedestrian'].includes(cls)) return 'plaza'
    if (['residential', 'suburb', 'neighbourhood'].includes(cls)) return 'yard'
    return null
  }
  return null
}

function decodeGroundPolygons(vector) {
  const landcover = []
  const water = []
  const maxPolys = 420
  for (const name of ['landuse', 'park', 'landcover']) {
    const layer = vector.layers[name]
    if (!layer) continue
    const ext = layer.extent || 4096
    for (let i = 0; i < layer.length && landcover.length < maxPolys; i++) {
      const feature = layer.feature(i)
      if (feature.type !== 3) continue
      const kind = classifyLandcoverKind(name, feature.properties)
      if (!kind) continue
      const polys = classifyRings(feature.loadGeometry())
      for (const poly of polys) {
        const rings = poly.map(r => r.length > 3 ? r : null).filter(Boolean)
        if (!rings.length) continue
        landcover.push({ kind, extent: ext, rings })
        if (landcover.length >= maxPolys) break
      }
    }
  }
  const waterLayer = vector.layers.water
  if (waterLayer) {
    const ext = waterLayer.extent || 4096
    for (let i = 0; i < waterLayer.length && water.length < 180; i++) {
      const feature = waterLayer.feature(i)
      if (feature.type !== 3) continue
      const polys = classifyRings(feature.loadGeometry())
      for (const poly of polys) {
        const rings = poly.map(r => r.length > 3 ? r : null).filter(Boolean)
        if (!rings.length) continue
        water.push({ extent: ext, rings })
        if (water.length >= 180) break
      }
    }
  }
  return { landcover, water }
}

/** Growing vertex storage: position, wall coordinates, colour, normal, kind and the building's own spot. */
export class Mesh {
  constructor(room = 4096) {
    this.room = room
    this.count = 0
    this.floats = new Float32Array(this.room * STRIDE / 4)
    this.bytes = new Uint8Array(this.floats.buffer)
    this.coarse = this.indices = []
    this.fine = []
    this.detailed = []
    this.plain = []
    // Triangles spent on fire escapes.
    this.escapes = 0
    this.anchor = [0, 0]
    this.seed = 0
    // How deep to go to be out of sight under the photograph, in metres. Towers never go.
    this.sink = 0
    this.downtown = false
    // How a city front is built, for the shader. See urban.js.
    this.family = 0
    this.top = -Infinity
    this.patches = new Map()
    // The square of the tile that the home of the moment stands in, for its patch.
    this.corner = [0, 0]
    // What stands here in many copies, seven numbers each: which one, x, y, z, its turn, its colour and a number of its own.
    this.props = []
    this.cars = []
  }

  /**
   * The small parts of a home, such as gutters, posts and pipes, are kept apart in patches of the tile.
   * Only the patches around the player ever reach the graphics card.
   */
  get small() {
    const key = this.corner.join()
    if (!this.patches.has(key)) this.patches.set(key, new Mesh(512))
    return Object.assign(this.patches.get(key), { anchor: this.anchor, seed: this.seed, sink: this.sink })
  }

  /** What follows belongs to this building, or to the street. Only place/ keeps count, for the Unreal game. */
  start() {}

  finishPatches() {
    return [...this.patches.values()].map(packPatch).filter(Boolean)
  }

  vertex([x, y, z], u, v, width, top, colour, normal, kind, flag = 0) {
    if (this.count === this.room) {
      this.room *= 2
      const floats = new Float32Array(this.room * STRIDE / 4)
      floats.set(this.floats)
      this.floats = floats
      this.bytes = new Uint8Array(floats.buffer)
    }
    const at = this.count * STRIDE / 4
    const { floats, bytes } = this
    floats[at] = x
    floats[at + 1] = y
    floats[at + 2] = z
    floats[at + 3] = u
    floats[at + 4] = v
    floats[at + 5] = width
    floats[at + 6] = top
    const b = at * 4 + 28
    bytes[b] = colour[0]
    bytes[b + 1] = colour[1]
    bytes[b + 2] = colour[2]
    bytes[b + 3] = Math.floor(this.seed * 255)
    for (let i = 0; i < 3; i++) bytes[b + 4 + i] = Math.round(normal[i] * 127) + 128
    bytes[b + 8] = kind
    // A home newer than the photograph has no picture of its roof.
    bytes[b + 9] = this.unseen && kind >= 20 && kind < 30 ? flag | 16 : flag
    bytes[b + 10] = this.sink
    bytes[b + 11] = this.family
    bytes[b + 12] = this.anchor[0] & 255
    bytes[b + 13] = this.anchor[0] >> 8
    bytes[b + 14] = this.anchor[1] & 255
    bytes[b + 15] = this.anchor[1] >> 8
    if (z > this.top) this.top = z
    return this.count++
  }

  /** Everything that `build` adds is small, and drawn only from nearby. */
  upClose(build) {
    this.indices = this.fine
    build()
    this.indices = this.coarse
  }

  /** The same thing twice: the first is drawn right beside the player, the second from further away. */
  swap(detailed, plain) {
    const before = this.indices
    this.indices = this.detailed
    detailed()
    this.indices = this.plain
    plain()
    this.indices = before
  }

  /** Pieces of road that run up a wall between two levels, which no road does. */
  dropCliffs() {
    const { floats, bytes } = this, size = STRIDE / 4
    this.coarse = this.indices = this.coarse.filter((_, i, all) => {
      const three = [0, 1, 2].map(k => all[i - i % 3 + k])
      if (bytes[three[0] * STRIDE + 36] < 30) return true
      const [a, b, c] = three.map(index => index * size), u = [0, 1, 2].map(k => floats[b + k] - floats[a + k]), v = [0, 1, 2].map(k => floats[c + k] - floats[a + k])
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      return Math.abs(n[2]) > .93 * Math.hypot(...n) || Math.max(Math.abs(u[2]), Math.abs(v[2])) < .5
    })
  }

  point(index) {
    return Array.from(this.floats.subarray(index * STRIDE / 4, index * STRIDE / 4 + 3))
  }

  polygon(points, colour, kind, { up = false, away, coordinates } = {}) {
    const [a, b, c] = points
    let n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])]
    const length = Math.hypot(...n) || 1
    const wrong = up ? n[2] < 0 : away && n[0] * (a[0] - away[0]) + n[1] * (a[1] - away[1]) < 0
    n = n.map(value => value / length * (wrong ? -1 : 1))
    const start = this.count
    // Roof coordinates run along the eave and up the slope, so shingles lie the right way.
    const along = Math.hypot(n[0], n[1]) > .05 ? [-n[1], n[0]] : [1, 0]
    const size = Math.hypot(...along)
    points.forEach((p, i) => {
      const [u, v] = coordinates?.[i] ?? [(p[0] * along[0] + p[1] * along[1]) / size, (p[1] * along[0] - p[0] * along[1]) / size / Math.max(.2, n[2])]
      this.vertex(p, u, v, 0, 0, colour, n, kind)
    })
    for (let i = 2; i < points.length; i++) this.indices.push(start, start + i - 1, start + i)
  }

  /** Low and high are heights, or pairs of heights where an edge follows the slope of the ground. */
  wall(a, b, low, high, floor, top, normal, colour, kind, flag) {
    const width = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = [normal[0], normal[1], 0]
    const [lowA, lowB] = low.length ? low : [low, low], [highA, highB] = high.length ? high : [high, high]
    const start = this.vertex([a[0], a[1], lowA], 0, lowA - floor, width, top, colour, n, kind, flag)
    this.vertex([b[0], b[1], lowB], width, lowB - floor, width, top, colour, n, kind, flag)
    this.vertex([b[0], b[1], highB], width, highB - floor, width, top, colour, n, kind, flag)
    this.vertex([a[0], a[1], highA], 0, highA - floor, width, top, colour, n, kind, flag)
    this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }

  /** An upright box: centre, half sizes, turned to face along [dx, dy]. */
  box([x, y], along, across, [dx, dy], low, high, colour, kind = PLAIN, step = false) {
    const at = (i, j) => [x + dx * along * i - dy * across * j, y + dy * along * i + dx * across * j]
    const corners = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
    corners.forEach((p, i) => {
      // Nobody sees the back of a step.
      if (step && i === 0) return
      const q = corners[(i + 1) % 4]
      const mx = (p[0] + q[0]) / 2 - x, my = (p[1] + q[1]) / 2 - y, length = Math.hypot(mx, my) || 1
      this.wall(p, q, low, high, low, high - low, [mx / length, my / length], colour, kind, BLANK)
    })
    this.polygon(corners.map(p => [...p, high]), colour, kind, { up: true })
  }

  /**
   * Triangles sorted into square blocks, so that a frame draws only what it shows. First the solid
   * blocks, which cast shadows, then the flat ones with the roads. Small details get buffers of their
   * own, so that they reach the graphics card only when the player comes near.
   */
  finish(wide) {
    const { coarse, fine, floats, bytes } = this
    if (!coarse.length) return undefined
    const { detailed, plain } = this, first = fine.length, second = first + detailed.length
    const pack = (indices, close) => {
      const lists = new Map()
      for (let i = 0; i < indices.length; i += 3) {
        const at = indices[i] * STRIDE
        const flat = !close && bytes[at + 36] >= 30, swapped = close && i >= first, across = swapped ? SWAP_BLOCKS : close ? FINE_BLOCKS : flat ? FLAT_BLOCKS : SOLID_BLOCKS
        const cell = value => clamp(Math.floor((value / wide + .5) * across), 0, across - 1)
        const key = (swapped ? i >= second ? 4000 : 2000 : flat ? 1000 : 0) + cell(floats[at / 4 + 1]) * across + cell(floats[at / 4])
        if (!lists.has(key)) lists.set(key, [])
        lists.get(key).push(indices[i], indices[i + 1], indices[i + 2])
      }
      // Each buffer holds only the corners that it uses.
      const places = new Int32Array(this.count).fill(-1), sorted = new Uint32Array(indices.length), blocks = []
      const words = new Uint32Array(floats.buffer), size = STRIDE / 4
      let start = 0, used = 0
      for (const [key, list] of [...lists].sort(([a], [b]) => a - b)) {
        const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
        for (const index of list) {
          for (let k = 0; k < 3; k++) {
            const value = floats[index * size + k]
            if (value < low[k]) low[k] = value
            if (value > high[k]) high[k] = value
          }
        }
        // The longest edge of a triangle, in metres.
        let long = 0
        for (let i = 0; i < list.length; i++) {
          const a = list[i] * size, b = list[i % 3 === 2 ? i - 2 : i + 1] * size
          long = Math.max(long, Math.hypot(floats[a] - floats[b], floats[a + 1] - floats[b + 1], floats[a + 2] - floats[b + 2]))
        }
        const block = { start, count: list.length, solid: key < 1000 || key >= 2000, low, high, long }
        if (key >= 2000) {
          // Both versions of a block measure their distance to the same square.
          const cell = key % 2000, [i, j] = [cell % SWAP_BLOCKS, Math.floor(cell / SWAP_BLOCKS)], edge = value => (value / SWAP_BLOCKS - .5) * wide
          block.swap = { detailed: key < 4000, low: [edge(i), edge(j), -Infinity], high: [edge(i + 1), edge(j + 1), Infinity] }
        }
        blocks.push(block)
        for (const index of list) {
          if (places[index] < 0) places[index] = used++
          sorted[start++] = places[index]
        }
      }
      const vertices = new Uint32Array(used * size)
      for (let i = 0; i < places.length; i++) {
        if (places[i] < 0) continue
        for (let k = 0; k < size; k++) vertices[places[i] * size + k] = words[i * size + k]
      }
      return { vertices: new Float32Array(vertices.buffer), indices: sorted, blocks }
    }
    return { ...pack(coarse, false), fine: second ? pack([...fine, ...detailed, ...plain], true) : undefined }
  }
}

class Cells {
  constructor(size) {
    this.size = size
    this.cells = new Map()
  }

  put(x, y, item) {
    const key = Math.floor(x / this.size) * 65536 + Math.floor(y / this.size)
    const cell = this.cells.get(key)
    if (cell) cell.push(item)
    else this.cells.set(key, [item])
  }

  around(x, y, reach) {
    const { size, cells } = this, found = []
    for (let j = Math.floor((y - reach) / size); j <= Math.floor((y + reach) / size); j++) {
      for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i++) {
        const cell = cells.get(i * 65536 + j)
        if (cell) for (const item of cell) found.push(item)
      }
    }
    return found
  }
}

/** Buildings from Overture where it answers, else from the street tile, in one common form. */
function readBuildings(street, survey, maximum, toMetres) {
  const layer = survey?.building ?? street.building
  const parts = new Map()
  const found = []
  const read = (source, i, part) => {
    const feature = source.feature(i)
    const tags = feature.properties
    if (feature.type !== 3 || tags.hide_3d === true || tags.is_underground === true) return
    const id = tags.id ?? String(feature.id ?? i)
    const shape = {
      id, type: tags.class, subtype: tags.subtype, floors: Number(tags.num_floors) || undefined,
      height: Number(survey?.building ? tags.height : tags.render_height) || undefined,
      bottom: Number(survey?.building ? tags.min_height : tags.render_min_height) || 0,
      paint: colourOf(survey?.building ? tags.facade_color : tags.colour), cap: aged(colourOf(tags.roof_color)), roofShape: tags.roof_shape, roofHeight: Number(tags.roof_height) || undefined, roofAcross: tags.roof_orientation === 'across', name: tags['@name'], material: tags.facade_material,
      level: Number(tags.level) || 0,
      hasParts: !part && tags.has_parts === true, parent: tags.building_id,
    }
    if (shape.height > 1100) return
    // A small porch at the foot of a tower was measured at the wall above it.
    const porch = shape.type === 'roof' && shape.height > 15
    // OpenMapTiles writes 5 m when nobody measured the building.
    if (!survey?.building && shape.height === 5) shape.height = undefined
    let piece = 0
    for (const polygon of classifyRings(feature.loadGeometry())) {
      // The pieces of one feature stand apart, and each has a roof of its own.
      // In the street tile many features share one id, so there the place in the list has to do.
      const name = `${tags.id ?? `street ${i}`}${piece++ ? `#${piece}` : ''}`
      const rings = polygon.map(ring => ring.slice(0, -1).map(({ x, y }) => ({ x: x * EXTENT / source.extent, y: y * EXTENT / source.extent }))).filter(ring => ring.length > 2)
      if (!rings.length) continue
      const bounds = footprintBounds(rings[0])
      const x = (bounds[0] + bounds[2]) / 2, y = (bounds[1] + bounds[3]) / 2
      // Adjacent tiles overlap a little. Each footprint belongs to the tile that holds its middle.
      if (x < 0 || x >= EXTENT || y < 0 || y >= EXTENT) continue
      let hash = 7
      for (let k = 0; k < id.length; k++) hash = Math.imul(hash, 31) + id.charCodeAt(k) | 0
      // Plain numbers that follow each other would dress a whole street alike.
      if (id.length < 20) for (const shift of [16, 13, 16]) hash = Math.imul(hash ^ hash >>> shift, 0x45d9f3b)
      const metres = rings.map(ring => ring.map(point => toMetres(point.x, point.y)))
      let size = 0
      const outer = metres[0]
      for (let k = 0, j = outer.length - 1; k < outer.length; j = k++) size += outer[j][0] * outer[k][1] - outer[k][0] * outer[j][1]
      size = Math.abs(size / 2)
      // Columns are parts of their own.
      if (size < (part ? .5 : 4)) continue
      found.push({ ...shape, ...(porch && size < 400 ? { height: undefined } : {}), key: name, rings, bounds, x, y, metres, area: size, seed: (hash >>> 0) % 9973 / 9973 })
    }
  }
  for (let i = 0; i < (layer?.length ?? 0); i++) read(layer, i, false)
  const whole = found.splice(0)
  for (let i = 0; i < (survey?.building_part?.length ?? 0); i++) read(survey.building_part, i, true)
  for (const part of found) {
    if (!parts.has(part.parent)) parts.set(part.parent, [])
    parts.get(part.parent).push(part)
  }
  for (const building of whole) {
    const pieces = building.hasParts && parts.get(building.id)
    if (!pieces) continue
    building.mass = massOf(building, pieces)
    building.columns = pieces.filter(({ area, height = 0, bottom }) => area < 6 && height - bottom > 3).length
    // Many mappers draw only what differs as a part: one lower corner, a room on the roof. The rest stands as the map has the whole.
    // In the middle of Paris one building in ten with parts was there, and the Louvre was a handful of pavilions.
    // Gates, temples and whatever else hangs over open ground is meant to.
    const sum = list => list.reduce((all, { area }) => all + area, 0), standing = pieces.filter(({ bottom }) => bottom <= 1)
    const own = building.area - building.metres.slice(1).reduce((all, ring) => all + Math.abs(ring.reduce((twice, [x1, y1], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return twice + x1 * y2 - x2 * y1 }, 0)) / 2, 0)
    // Where no part reaches the ground, only the top was drawn as one: Giotto's bell tower in Florence was a roof 80 m up in the air.
    const hangs = !standing.length && Math.min(...pieces.map(({ bottom }) => bottom)) > 3
    if (own > 60 && (sum(pieces) < own * .85 || hangs) && building.columns < 6 && building.type !== 'roof' && !isOpen(building)) {
      const tops = pieces.map(piece => piece.height ?? (piece.floors ?? 0) * 3.6).filter(Boolean), walls = standing.map(({ height, floors, roofHeight = 0 }) => height ? height - roofHeight : floors ? floors * 3.6 + 1 : 0).filter(tall => tall > 3).sort((a, b) => a - b)
      const counted = building.floors ? building.floors * (building.subtype === 'entertainment' ? 5.4 : 3.6) + 1 : undefined
      const low = walls.filter(tall => tall < 30)
      let height = building.height
      // What the map calls the height of the whole may be that of its tower.
      if (!height || Math.abs(Math.max(0, ...tops) / height - 1) < .05) height = Math.min(height ?? Infinity, counted ?? (low.length > 2 ? low[low.length >> 1] : height > 30 ? 15.4 : Infinity))
      if (hangs) height = Math.min(...pieces.map(({ bottom }) => bottom))
      else if (!standing.length) height = Math.min(height, ...pieces.map(({ bottom }) => bottom))
      // Most of it is drawn as parts: then the gaps between them are courts and passages, no higher than the usual part. Gables stuck out of the walls of Prague's new town hall.
      if (standing.length > 3 && sum(standing) > own * .45) {
        const list = standing.map(({ height: top, floors, roofHeight = 0, area }) => [top ? top - roofHeight : floors ? floors * 3.6 + 1 : 0, area]).filter(([tall]) => tall > 3).sort(([a], [b]) => a - b)
        let half = list.reduce((all, [, area]) => all + area, 0) / 2
        const usual = list.find(([, area]) => (half -= area) <= 0)?.[0]
        if (usual) height = Math.min(height ?? Infinity, usual)
      }
      // Where its roofs are drawn as parts, what is left ends below them, or gables stick out of its walls, as at Prague's old town hall.
      const roofed = RIDGED.has(building.roofShape) && pieces.some(({ roofShape }) => RIDGED.has(roofShape))
      if (roofed && height === building.height) height -= building.roofHeight ?? 0
      pieces.push({ ...building, id: `${building.id} rest`, key: `${building.key} rest`, parent: building.id, hasParts: false, bottom: 0, roofShape: roofed ? 'flat' : building.roofShape, height: height < Infinity ? height : undefined })
    }
    // Maps often know how high a bell tower is, but not its spire: the campanile of St. Mark's would end in a flat slab.
    const top = pieces.reduce((high, piece) => (piece.height ?? 0) > (high.height ?? 0) ? piece : high), rest = building.height - top.height
    if (rest > 5 && rest < 45 && building.height < 160 && building.area < 900 && top.height > 20 && top.area > 12 && !top.roofShape && !['commercial', 'residential'].includes(building.subtype))
      Object.assign(top, { height: building.height, roofShape: 'pyramidal', roofHeight: rest })
  }
  if (whole.length > maximum) {
    whole.sort((a, b) => b.area * (b.height ?? 6) - a.area * (a.height ?? 6))
    whole.length = maximum
  }
  return { whole, parts }
}

/** A home that no map has an outline of yet, in the form that readBuildings() gives. */
function newHome(id, ring, outer, bounds, x, y) {
  let hash = 7
  for (let k = 0; k < id.length; k++) hash = Math.imul(hash, 31) + id.charCodeAt(k) | 0
  let area = 0
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) area += ring[j][0] * ring[k][1] - ring[k][0] * ring[j][1]
  return { id, key: id, type: 'house', bottom: 0, level: 0, hasParts: false, rings: [outer], bounds, x, y, metres: [ring], area: Math.abs(area / 2), seed: (hash >>> 0) % 9973 / 9973 }
}

const PARK = 'park'
const BUSY_LAND = ['industrial', 'retail', 'commercial', 'school', 'university', 'hospital', 'residential']

function readLand(street) {
  const areas = []
  const layer = street.landuse
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i)
    if (feature.type !== 3 || !BUSY_LAND.includes(feature.properties.class)) continue
    for (const [ring] of classifyRings(feature.loadGeometry())) {
      areas.push({ kind: feature.properties.class, rank: BUSY_LAND.indexOf(feature.properties.class), ring, bounds: footprintBounds(ring), scale: layer.extent / EXTENT })
    }
  }
  for (const [layer, open] of [[street.park, () => true], [street.landcover, tags => tags.class === 'grass' && ['park', 'garden', 'village_green'].includes(tags.subclass)]]) {
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i)
      if (feature.type !== 3 || !open(feature.properties)) continue
      for (const [ring] of classifyRings(feature.loadGeometry())) areas.push({ kind: PARK, rank: BUSY_LAND.length, ring, bounds: footprintBounds(ring), scale: layer.extent / EXTENT })
    }
  }
  areas.sort((a, b) => a.rank - b.rank)
  return (x, y) => areas.find(({ ring, bounds, scale }) => x * scale >= bounds[0] && y * scale >= bounds[1] && x * scale <= bounds[2] && y * scale <= bounds[3]
    && withinRing(ring, x * scale, y * scale))?.kind
}

function readPlaces(street, places) {
  const cells = new Cells(64)
  for (const [layer, name] of [[street.poi, tags => `${tags.class}/${tags.subclass}`], [places?.place, tags => tags.basic_category ?? '']]) {
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i)
      if (feature.type !== 1) continue
      const [{ x, y }] = feature.loadGeometry()[0]
      cells.put(x * EXTENT / layer.extent, y * EXTENT / layer.extent, { x: x * EXTENT / layer.extent, y: y * EXTENT / layer.extent, name: name(feature.properties).toLowerCase() })
    }
  }
  return building => {
    const [left, top, right, bottom] = building.bounds
    for (const place of cells.around(building.x, building.y, Math.max(right - left, bottom - top) / 2)) {
      if (contains(building, place.x, place.y)) return place.name
    }
    return undefined
  }
}

function readRoads(layer, toMetres, widths) {
  const cells = new Cells(60)
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    if (feature.type !== 2 || !widths[tags.class] || ['motorway', 'trunk'].includes(tags.class) || tags.brunnel) continue
    for (const line of feature.loadGeometry()) {
      for (let k = 1; k < line.length; k++) {
        const a = toMetres(line[k - 1].x * EXTENT / layer.extent, line[k - 1].y * EXTENT / layer.extent)
        const b = toMetres(line[k].x * EXTENT / layer.extent, line[k].y * EXTENT / layer.extent)
        const pieces = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 50) || 1
        for (let n = 0; n < pieces; n++) {
          const p = [a[0] + (b[0] - a[0]) * n / pieces, a[1] + (b[1] - a[1]) * n / pieces]
          const q = [a[0] + (b[0] - a[0]) * (n + 1) / pieces, a[1] + (b[1] - a[1]) * (n + 1) / pieces]
          cells.put((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { p, q, half: widths[tags.class] / 2, dirt: tags.class === 'track' || tags.surface === 'unpaved' })
        }
      }
    }
  }
  // Round ends, once somebody knows them: whoever lives there looks at the middle of the circle, and the street begins at its curb.
  const rounds = new Cells(60)
  const near = (x, y, reach) => {
    let best
    for (const { p, q, half, dirt } of cells.around(x, y, reach + 30)) {
      const dx = q[0] - p[0], dy = q[1] - p[1]
      const t = clamp(((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      const at = [p[0] + dx * t, p[1] + dy * t]
      const distance = Math.hypot(at[0] - x, at[1] - y)
      if (distance < reach && !(distance >= best?.distance)) best = { at, distance, half, dirt }
    }
    for (const { p, r } of rounds.around(x, y, reach + 30)) {
      const half = 4, away = Math.hypot(x - p[0], y - p[1]) || 1, distance = Math.max(.1, away - r + half)
      if (distance < reach && !(distance - half >= best?.distance - best?.half)) best = { at: [x + (p[0] - x) * distance / away, y + (p[1] - y) * distance / away], distance, half, dirt: false, round: { p, r } }
    }
    return best
  }
  near.circles = circles => { for (const circle of circles) rounds.put(...circle.p, circle) }
  return near
}

/** Sort every footprint into a kind, using its neighbours as well as its own size. */
function classify(whole, street, places, lat, lon, surveys, groundAt) {
  const landAt = readLand(street), placeIn = readPlaces(street, places)
  const near = new Cells(120), corners = new Map()
  whole.forEach((building, index) => {
    const [middle] = building.metres
    building.centre = [middle.reduce((sum, p) => sum + p[0], 0) / middle.length, middle.reduce((sum, p) => sum + p[1], 0) / middle.length]
    near.put(...building.centre, building)
    for (const [x, y] of middle) {
      const key = Math.round(x / 1.2) * 65536 + Math.round(y / 1.2)
      const other = corners.get(key)
      if (other !== undefined && other !== index) building.touching = whole[other].touching = true
      corners.set(key, index)
    }
  })
  const style = styleAt(lat, lon), american = ['america', 'south', 'southwest'].includes(style)
  const towers = new Cells(200)
  let count = 0
  for (const building of whole) {
    if (!(building.height >= 24 || building.floors >= 7)) continue
    towers.put(...building.centre, building)
    count++
  }
  const city = count >= 6
  // "From the first floor up" says a map of shops and arches too, often with no word of what is below. Walls that hang in the air are wrong anywhere.
  for (const building of whole) if (building.bottom > 0 && building.bottom < 4.6 && !['roof', 'bridge'].includes(building.type)) {
    const ring = building.rings[0], below = near.around(...building.centre, 120).filter(other => other !== building && other.bottom < building.bottom)
    if (ring.filter(({ x, y }) => below.some(other => contains(other, (x * 3 + building.x) / 4, (y * 3 + building.y) / 4))).length * 2 <= ring.length) building.bottom = 0
  }
  const likely = heightsAround(whole, surveys)
  for (const building of whole) {
    const [x, y] = building.centre
    const areas = []
    let bigger = Infinity
    for (const other of near.around(x, y, 120)) {
      if (other === building) continue
      const distance = Math.hypot(other.centre[0] - x, other.centre[1] - y)
      if (distance > 130) continue
      if (other.area > 62) areas.push(other.area)
      if (other.area > Math.max(70, building.area * 1.5)) bigger = Math.min(bigger, distance)
    }
    areas.sort((a, b) => a - b)
    let long = 0, wide = Infinity
    const [ring] = building.metres
    for (let turn = 0; turn < 6; turn++) {
      const c = Math.cos(turn * Math.PI / 12), s = Math.sin(turn * Math.PI / 12)
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
      for (const [px, py] of ring) {
        const a = px * c + py * s, b = py * c - px * s
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b)
      }
      if (Math.min(a1 - a0, b1 - b0) < wide) {
        wide = Math.min(a1 - a0, b1 - b0)
        long = Math.max(a1 - a0, b1 - b0)
      }
    }
    let tall = 0
    for (const other of towers.around(x, y, 350)) if (other !== building && Math.hypot(other.centre[0] - x, other.centre[1] - y) < 350) tall++
    building.core = tall >= 6
    // Many blocks of flats are on no map but as a shape. What tells them from barns and shops is the homes around them.
    let homes = 0
    if (building.area > 430 && building.area < 2600) for (const other of near.around(x, y, 300)) if (other.area > 90 && other.area < 430 && Math.hypot(other.centre[0] - x, other.centre[1] - y) < 300) homes++
    const blocks = areas.filter(area => area > 430).length
    // A measured height beats every guess. A steep roof is not another storey, though.
    const survey = building.hasParts || building.rings.length > 1 ? undefined : surveys?.[building.key]
    if (survey) {
      building.survey = survey
      building.height = survey.ridge
      building.floors = undefined
    }
    const taken = () => identify({ ...building, ...(survey ? { height: Math.min(survey.ridge, survey.eave + 2) } : {}), long, wide, place: placeIn(building) },
      { land: landAt(building.x, building.y), neighbours: city ? Math.max(7, areas.length) : areas.length, typical: areas[areas.length >> 1] ?? 0, touching: building.touching, bigger, core: building.core, suburb: american && homes >= 20 && blocks > 1, blocks })
    building.kind = taken()
    if (!survey && !building.height && !building.floors) {
      building.height = likely(building, building.kind)
      // What looked like a hut with a shop is a block of flats.
      if (building.height) building.kind = taken()
    }
    building.style = style
    // Flats in an American suburb stand on their own among lawns, under shingles like the houses. In the old towns they have flat roofs.
    building.garden = building.kind === 'apartments' && american && !building.core && !building.touching && wide < 34 && areas.length < 40 && (building.height ?? 0) < 15
    // Maps of roofs often know no heights, or that of a porch.
    if (building.garden) building.height = Math.max(building.height ?? (building.seed < .45 ? 8.4 : 11.3), 6.4)
    // Most of the smaller pyramids have no height on the map. Their sides usually rise at about 50 degrees.
    if (isPyramid(building)) building.height ??= wide * .6
    if (isAlpine(lat, lon, groundAt(x, y), building.seed)) building.style = 'alpine'
    if (building.style === 'alpine' && isChalet(building)) {
      building.kind = 'house'
      building.chalet = true
      building.height ??= building.floors ? building.floors * 2.75 + 2.2 : chaletHeight(building.area, building.seed)
    }
    building.adobe = isAdobe(building)
    if (building.adobe) {
      if (!survey) building.height = Math.min(building.height ?? Infinity, adobeHeight(building, building.seed) + (building.height ? 3 : 0))
      building.garden = false
    }
    building.height ??= building.floors ? building.floors * 3.1 + 1 : usualHeight(building.kind, building.area, building.seed)
    building.height = Math.max(building.height, building.bottom + .5, 2.2)
  }
}

/** Fences from the laser scan in metres, and whether the photograph shows them white: those that meet are of one colour. */
function fencesOf({ fences, white }, wide, deep, homes, roadNear) {
  const all = Array.from({ length: fences.length / NUMBERS }, (_, i) => {
    const [a, b, c, d, tall, solid, dense, seed] = fences.subarray(i * NUMBERS, (i + 1) * NUMBERS)
    return { a: [(a - .5) * wide, (.5 - b) * deep], b: [(c - .5) * wide, (.5 - d) * deep], tall, solid, dense, seed }
  }), sums = new Map(), onRoad = road => road && road.distance < road.half + .8, apart = ({ a, b }, x, y) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) }
  const boxes = homes.map(({ metres: [ring] }) => ({ ring, box: footprintBounds(ring.map(([x, y]) => ({ x, y }))) })), stops = (one, x, y) =>
    all.some(two => two !== one && apart(two, x, y) < .7) || boxes.some(({ ring, box }) => x > box[0] && y > box[1] && x < box[2] && y < box[3] && inside(ring, x, y)) || onRoad(roadNear(x, y, 14))
  if (white) {
    const longer = all.map(one => goesOn(one, white, wide, deep, (x, y) => stops(one, x, y)))
    all.forEach((one, i) => Object.assign(one, { a: longer[i].a, b: longer[i].b, seen: longer[i].seen }))
    toCorners(all)
  }
  // A short one that meets no other and that the photograph doesn't show is the rail of a porch.
  const alone = one => !one.met && Math.hypot(one.a[0] - one.b[0], one.a[1] - one.b[1]) < (isWire(one) ? 16 : 11) && !all.some(two => two !== one && [[one, two], [two, one]].some(([p, q]) => apart(p, ...q.a) < 1 || apart(p, ...q.b) < 1))
  // One of wire goes on, on both sides, and only looks like a lonely piece because the scan hardly sees it. Without the rest it looks forgotten on the lawn.
  const list = all.map(one => ({ ...one, long: Math.hypot(one.a[0] - one.b[0], one.a[1] - one.b[1]), share: white ? whiteShare(white, ...[one.a, one.b].map(([x, y]) => [x / wide + .5, .5 - y / deep])) : one.seed * 91 % 1 < .15 ? 1 : 0 })).filter(one => !alone(one) || (one.share > .5 || !isWire(one)) && one.seen !== false)
  for (const { seed, long, share } of list) { const [all, pale] = sums.get(seed) ?? [0, 0]; sums.set(seed, [all + long, pale + long * share]) }
  return list.map(one => { const [all, pale] = sums.get(one.seed); return { ...one, white: pale > all * .5 } })
}

const aged = paint => paint && weathered(paint)
const isHome = kind => kind === 'house' || kind === 'rowhouse' || kind === 'garage'

/** The wall with the front door, where the garage of a drive may leave no room for it in the wall that faces the street. */
function doorBeside(ring, { side, from, to }, front, outward) {
  const ends = i => [ring[i], ring[(i + 1) % ring.length]], wide = i => { const [a, b] = ends(i); return Math.hypot(b[0] - a[0], b[1] - a[1]) }
  if (side !== front || wide(side) - (to - from) > 3.2) return front
  const way = outward(...ends(side), false), turned = i => { const n = outward(...ends(i), false); return n[0] * way[0] + n[1] * way[1] }, others = ring.map((_, i) => i).filter(i => i !== side && wide(i) > 2.4)
  const beside = others.filter(i => turned(i) > .7), near = beside.length ? beside : others.filter(i => turned(i) > -.3 && (i === (side + 1) % ring.length || side === (i + 1) % ring.length))
  return near.length ? near.reduce((best, i) => wide(i) > wide(best) ? i : best) : front
}

/** Which side is the front: the one that faces the street. */
function facing({ kind, centre }, ring, roadNear) {
  const home = isHome(kind)
  const road = home || kind === 'shop' || kind === 'barn' || kind === 'church' ? roadNear(centre[0], centre[1], home ? 170 : 90) : undefined
  let clockwise = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) clockwise += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  let front = 0, best = -Infinity
  const toRoad = road && [road.at[0] - centre[0], road.at[1] - centre[1]].map(value => value / (road.distance || 1))
  const outward = (a, b, hole) => {
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const sign = (clockwise > 0) !== hole ? 1 : -1
    return [(b[1] - a[1]) / width * sign, (a[0] - b[0]) / width * sign]
  }
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]), n = outward(a, b, false)
    const score = (toRoad ? n[0] * toRoad[0] + n[1] * toRoad[1] : 0) * 9 + Math.min(width, 12)
    if (width > 2.4 && score > best) {
      best = score
      front = i
    }
  })
  return { front, outward, road }
}

function raise(mesh, building, groundAt, roadNear, toUnits, town) {
  const { metres, kind, seed, centre } = building
  const [ring] = metres
  const homely = HOMES.includes(kind)
  if (homely) judge(building, mesh.where, groundAt)
  const usual = homely ? dressBy(styleHome(dress(kind, building.style, seed, building), building, mesh.where), building, mesh.where) : dress(kind, building.style, seed, building), own = building.chalet ? chaletLook(usual, seed) : building.adobe ? adobeLook(usual, seed) : usual
  const metal = building.roofTone && !building.cap && (own.roof === 20 || own.roof === 22) && sheetMetal(building.roofTone), look = metal ? { ...own, roof: 22 } : own
  const era = (look.era ?? 0) * 32, trim = look.timber ?? (homely ? trimOf(look.era, seed) : [226, 223, 214])
  const urban = !building.adobe && isUrban(building) ? urbanLook(building, town.city) : undefined
  const tiles = urban && !urban.mansard && building.style !== 'alpine' ? tilesOf(building, town.tiled, OLD_FRONTS.has(urban.family)) : undefined
  const colour = urban?.colour ?? (building.adobe ? undefined : isHome(kind) ? building.paint : aged(building.paint)) ?? look.colour
  // The spires of a great church are stone to the tip.
  const roofColour = building.cap ?? tiles ?? (metal || building.roofTone) ?? (kind === 'church' && building.height > 60 || building.domed && building.roofShape in CURVES ? colour : look.roofColour)
  mesh.corner = [building.x, building.y].map(value => Math.floor(clamp(value / EXTENT, 0, .999) * PATCHES))
  mesh.seed = seed
  mesh.unseen = Boolean(building.unseen)
  // Where the roof finds its own colour in the aerial photograph.
  mesh.anchor = [building.x, building.y].map(value => Math.round(clamp(value / EXTENT, 0, 1) * 65535))
  let lowest = Infinity, highest = -Infinity
  for (const point of ring) {
    const z = groundAt(...point)
    lowest = Math.min(lowest, z)
    highest = Math.max(highest, z)
  }
  mesh.sink = mesh.downtown || building.parent || building.height > 45 ? 0 : Math.min(255, Math.ceil(building.height + highest - lowest + 7))
  building.sink = mesh.sink
  if (isPyramid(building)) {
    const base = building.base = (lowest + highest) / 2, low = lowest - 1.5
    building.floor = low
    building.roof = base + building.height
    building.gable = { eave: low, triangles: stonePyramid(mesh, ring, low, base, building.height, building.material === 'glass' || /louvre/i.test(building.name ?? '')).map(points => points.map(([x, y, z]) => ({ ...toUnits(x, y), z }))) }
    return
  }
  const small = ['house', 'rowhouse', 'garage', 'shed'].includes(kind)
  const { front: faces, outward, road } = facing(building, ring, roadNear)
  let front = faces
  // The front door is level with the ground outside, as builders do it. On a slope the back of
  // the house sits a little into the hill, and the foundation reaches down where the ground falls away.
  const [doorA, doorB] = [ring[front], ring[(front + 1) % ring.length]], step = outward(doorA, doorB, false)
  const atFront = groundAt((doorA[0] + doorB[0]) / 2 + step[0], (doorA[1] + doorB[1]) / 2 + step[1])
  const base = building.base ?? (small ? clamp(atFront + (kind === 'house' || kind === 'rowhouse' ? .22 : .08), highest - 1, highest + .25) : Math.min(highest, lowest + 2.4))
  building.base = base
  const floor = base + building.bottom
  let shape = urban && look.shape === 'mansard' && !urban.mansard ? 'flat' : urban?.mansard ? 'mansard' : look.shape
  if (tiles) shape = 'hip'
  // Snow slides off large hotels too.
  if (building.style === 'alpine' && urban && building.height < 30) shape = 'gable'
  if (building.roofShape === 'flat' || building.adobe) shape = 'flat'
  else if (['gabled', 'gambrel'].includes(building.roofShape) && shape !== 'cone') shape = 'gable'
  else if (['hipped', 'pyramidal', 'half_hipped'].includes(building.roofShape)) shape = 'hip'
  // A building that is mapped piece by piece has a pitched roof only where a piece says so.
  const ridged = building.parent && metres.length === 1 && RIDGED.has(building.roofShape)
  if (building.parent && !ridged || metres.length > 1) shape = shape === 'mansard' ? shape : 'flat'
  // The scan knows better than the tags, which mostly guess as well.
  const survey = !building.parent && metres.length === 1 ? building.survey : undefined
  const house = survey && building.house, flat = house ? house.rise < .3 : survey?.wings.every(wing => !wing || wing.shape === 'flat')
  if (survey) shape = flat && !small && !house ? 'flat' : 'gable'
  const limit = kind === 'church' ? 9 : kind === 'barn' ? 5.5 : building.area > 450 ? 4 : 5
  const terrace = look.terraced && !survey && !building.parent && metres.length === 1 && ['gable', 'hip'].includes(shape) && building.bottom <= 0
    ? terraceRoof(ring, doorA, step, { pitch: look.pitch || .7 }) : undefined
  let pitched = terrace ?? (house ? blockRoof(ring, { house, angle: building.turn }) : ['gable', 'hip'].includes(shape) ? pitchedRoof(ring, { shape, pitch: look.pitch || .4, eave: ridged ? .15 : look.eave || .3, measured: survey?.wings, limit: Math.min(ridged ? 14 : limit, building.height * .55),
    ...ridged && { tall: building.roofHeight && Math.min(building.roofHeight, building.height - building.bottom), across: building.roofAcross } }) : undefined)
  // Hardly any outline in an old town is simple enough for one ridge.
  if (tiles && !pitched?.whole) pitched = slopedRoof(metres, earcut) ?? pitched
  let wallTop = building.height - building.bottom
  const curve = CURVES[building.roofShape === 'round' ? 'dome' : building.roofShape]
  // A round eye in the middle, as in Rome's Pantheon, leaves the dome a dome.
  const eye = curve && metres.length === 2 ? eyeOf(metres) : 0
  if (curve && building.parent && (metres.length === 1 || eye)) {
    const reach = Math.sqrt(building.area / Math.PI), rise = Math.min(wallTop, building.roofHeight ?? reach * (building.roofShape === 'onion' ? 1.6 : 1))
    // Maps count the lantern on top as a part of the dome: Florence's would be an egg of 60 m.
    const lantern = curve === CURVES.dome && !eye && reach > 4 && rise > reach * 1.5 ? rise - reach * 1.35 : 0, middle = centreOf(ring)
    crownOver(mesh, ring, floor + wallTop - rise, rise - lantern, curve, roofColour, eye)
    if (lantern) crownOver(mesh, ring.map(([x, y]) => [middle[0] + (x - middle[0]) * .15, middle[1] + (y - middle[1]) * .15]), floor + wallTop - lantern - reach * .02, lantern + reach * .02, LANTERN, colour)
    wallTop -= rise
    building.crowned = rise
  }
  if (survey) {
    // Eaves are measured from the ground around the house, and the floor lies a little above it.
    const spots = house ? building.around : ring
    let around = 0
    for (const point of spots) around += groundAt(...point) / spots.length
    wallTop = Math.max(kind === 'shed' ? 1.7 : 2.1, around + (house?.eave ?? survey.eave) - floor)
  } else if (ridged && pitched) wallTop = Math.max(.1, wallTop - pitched.rise)
  else if (tiles && pitched) wallTop = Math.max(2.6, wallTop - pitched.rise * .7)
  else if (pitched) {
    // A style may change the pitch, but never how many floors the house has.
    wallTop = Math.max(kind === 'shed' ? 1.9 : kind === 'church' ? 3.9 : 2.3, wallTop - pitched.rise * (look.usualPitch ?? look.pitch) / (look.pitch || 1))
    if (small && kind !== 'shed') wallTop = Math.max(1, Math.round(wallTop / look.floor)) * look.floor - (kind === 'garage' ? .3 : 0)
  }
  const eave = floor + wallTop
  building.floor = floor
  building.roof = eave + (pitched?.rise ?? building.crowned ?? 0)
  building.gable = undefined
  const mansard = shape === 'mansard' && wallTop > 9
  const roofKind = !pitched || flat ? 23 : tiles ? 21 : look.roof === 23 ? 20 : look.roof
  const triangles = []
  if (pitched) {
    const lift = ([x, y, z]) => [x, y, eave + z]
    for (const plane of pitched.planes) {
      const points = plane.map(lift)
      mesh.polygon(points, roofColour, roofKind, { up: true })
      for (let i = 2; i < points.length; i++) {
        triangles.push([points[0], points[i - 1], points[i]].map(([x, y, z]) => ({ ...toUnits(x, y), z })))
      }
    }
    const roofs = pitched.planes.map(plane => plane.map(lift))
    if (terrace) addTerrace(mesh, terrace, { a: doorA, b: doorB, normal: step, eave, colour: look.wall === 2 ? colour : [128, 104, 80], trim: [222, 218, 206], seed, outward: (p, q) => outward(p, q, false) })
    else if (house) for (const part of pitched.roofs) edgeRoof(mesh, part.planes.map(plane => plane.map(lift)), ring, { kind, roofKind, colour: roofColour, trim, eave: .4, ground: groundAt, hidden: part.hidden })
    else if (kind !== 'greenhouse' && !pitched.sloped) edgeRoof(mesh, roofs, ring, { kind, roofKind, colour: roofColour, trim, eave: look.eave, ground: groundAt })
    const gableWall = urban ? { wall: CITY_WALL, colour } : look.gable ?? { wall: look.wall, colour }
    for (const gable of pitched.inner ? [...pitched.gables, ...pitched.inner] : pitched.gables) {
      const points = gable.map(lift)
      const [a, b] = points, width = Math.hypot(b[0] - a[0], b[1] - a[1])
      const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const normal = [(b[1] - a[1]) / width, (a[0] - b[0]) / width]
      const out = gable.out ?? [middle[0] - centre[0], middle[1] - centre[1]], sign = out[0] * normal[0] + out[1] * normal[1] > 0 ? 1 : -1
      const start = mesh.count
      const along = points.map(p => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / width)
      const first = Math.min(...along), across = Math.max(...along) - first
      const spot = [middle[0] + normal[0] * sign * .25, middle[1] + normal[1] * sign * .25, eave + .9]
      // A piece above an inner wall may begin anywhere along its slope: a board at its foot would climb in steps.
      const flag = urban ? ROLE.party : BLANK + era + (homely && (pitched.inner?.includes(gable) || roofOver(roofs, spot)) ? 8 : 0)
      points.forEach((p, i) => mesh.vertex(p, along[i] - first, p[2] - floor, across, wallTop, gableWall.colour, [normal[0] * sign, normal[1] * sign, 0], gableWall.wall, flag))
      mesh.indices.push(start, start + 1, start + 2)
    }
    for (const [a, b, d,, inside] of pitched.skirts ?? []) {
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]), normal = [(b[1] - a[1]) / width, (a[0] - b[0]) / width]
      const out = (a[0] - inside[0]) * normal[0] + (a[1] - inside[1]) * normal[1] > 0 ? 1 : -1
      // Without boards at its ends, because most of these walls go on in the next piece.
      mesh.wall(a, b, eave + a[2], eave + d[2], floor, wallTop + d[2], normal.map(value => value * out), colour, look.wall, BLANK + (homely ? era + 24 : 0))
    }
    building.gable = { eave: eave + (pitched.lowest ?? 0), triangles }
  }
  // Small notches can miss the pitched roof, so close them at the eaves.
  if (!pitched?.whole) {
    const flat = [], holes = []
    const start = mesh.count
    metres.forEach((loop, index) => {
      if (index) holes.push(flat.length / 2)
      for (const [x, y] of loop) {
        flat.push(x, y)
        mesh.vertex([x, y, eave + (pitched?.lowest ?? 0)], x, y, 0, 0, mansard ? [116, 123, 130] : roofColour, [0, 0, 1], pitched ? 23 : roofKind)
      }
    })
    for (const index of earcut(flat, holes)) mesh.indices.push(start + index)
  }

  const home = isHome(kind), mainEave = eave, mainWall = wallTop
  // Where the photograph shows the real drive, the garage opens onto it and none is made up.
  // A home newer than the photograph needs its drive and path drawn.
  const laid = building.drive && !building.unseen, slab = building.drive?.poured && (() => .125)
  const drive = home && building.drive && !building.drive.beside && wallOfDrive(ring, building.drive)
  const carport = building.house?.porches.some(({ wide, deep }) => deep > 2.6 && wide > 4.4)
  // A drive that ends at the front of a house leads to a garage door, not to a wall.
  const garage = drive && !carport && (look.garage || building.drive.width > 5 || kind === 'house' && drive.side === front)
  // Where the garage takes the whole of the foremost wing, the front door is in the wall behind it, or round its corner.
  if (garage && kind === 'house') front = doorBeside(ring, drive, front, outward)
  // Homes under one roof have a garage each, and a door beside it.
  const row = kind === 'house' && !carport && building.bottom <= 0 && building.drive?.more ? garagesOf(ring, [building.drive, ...building.drive.more]) : undefined
  // Where the photograph shows the walk to the front door, the door stands at its end.
  const walk = kind === 'house' && building.walk && !row && building.bottom <= 0 ? doorAtWalk(ring, building.walk, garage ? drive : undefined) : undefined
  if (walk) front = walk.side
  const gableEnds = pitched?.gables ?? []
  const foot = building.bottom > 0 ? floor : lowest - 1.2
  if (urban) {
    raiseCity(mesh, building, { floor, foot, eave, wallTop, mansard, pitched: Boolean(pitched) }, town)
    return
  }
  // Tells the shader that these walls belong to a terrace.
  mesh.family = terrace ? 1 : look.below ? 2 + look.below.index : 0
  const doorsteps = {}
  if (building.chalet && building.bottom <= 0 && seed * 59.3 % 1 < .82) {
    const way = outward(ring[front], ring[(front + 1) % ring.length], false)
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], n = outward(a, b, false)
      if (i === front || Math.abs(n[0] * way[0] + n[1] * way[1]) > .9 && atGable(gableEnds, a, b, n)) addBalconies(mesh, a, b, n, { floor, top: wallTop, colour: look.timber, seed: seed + i * .17 })
    })
  }
  const ownParapet = building.adobe && !pitched
  const parapet = pitched || small || building.parent || ownParapet ? 0 : Math.min(1, .3 + building.height * .03)
  metres.forEach((loop, index) => loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length]
    const width = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (width < .05) return
    const n = outward(a, b, index > 0)
    if (ownParapet) addParapet(mesh, a, b, n, { eave: mainEave, colour, seed, beams: !index && Math.abs(n[0] * step[0] + n[1] * step[1]) > .9 })
    const own = pitched?.edgeTop?.(a, b) ?? 0, eave = mainEave + own, wallTop = mainWall + own
    // Footprints are never quite square. Under an eave the wall ends a little lower, so that it cannot poke through the roof.
    const under = pitched && small && look.eave > .15 && !atGable(gableEnds, a, b, n) ? eave - .12 : eave
    // Brick below and boards above: a wall of one storey is brick all the way up.
    const face = !index && i === front && look.front || look.below && wallTop < 3.9 && look.below || { wall: look.wall, colour }
    const add = (from, to, flag) => {
      // A wall in several pieces has its corner boards at its true ends only.
      if (homely) flag += era + (from > .02 ? 8 : 0) + (to < width - .02 ? 16 : 0)
      const p = mix2(a, b, from / width), q = mix2(a, b, to / width)
      if (!small || building.bottom > 0) {
        mesh.wall(p, q, foot, eave + parapet, floor, wallTop, n, colour, look.wall, flag + (mansard ? 16 : 0))
        return
      }
      // The siding follows the slope down, and only a low strip of foundation shows under it.
      const ground = [p, q].map(point => groundAt(...point)), sill = ground.map(z => Math.min(floor, z + .32))
      mesh.wall(p, q, sill, under, floor, wallTop, n, face.colour, face.wall, flag)
      mesh.wall(p, q, ground.map(z => z - 1.2), sill, floor, wallTop, n, face.colour, face.wall, FOOTING + era)
    }
    const gates = !index && row?.get(i)
    if (!gates && garage && !index && i === drive.side && (i !== front || kind === 'garage') && building.bottom <= 0) {
      // A strip too narrow for a wall of its own goes to the door, or one would look into the house there.
      if (drive.from > .3) add(0, drive.from, drive.from < 1.7 ? BLANK : WINDOWS)
      add(drive.from > .3 ? drive.from : 0, width - drive.to > .3 ? drive.to : width, GARAGE)
      doorsteps.drive = { at: mix2(a, b, (drive.from + drive.to) / 2 / width), width: drive.to - drive.from }
      const rise = road && !laid && driveway(mesh, mix2(a, b, (drive.from + drive.to) / 2 / width), n, road, groundAt, drive.to - drive.from > 4 ? 5.2 : 3.1, building, floor)
      if (road) mesh.yards?.drive(mix2(a, b, (drive.from + drive.to) / 2 / width), n, road, drive.to - drive.from, seed, rise || slab, !rise)
      if (width - drive.to > .3) add(drive.to, width, width - drive.to < 1.7 ? BLANK : WINDOWS)
      return
    }
    if (!gates && (index || i !== front || !(home || kind === 'barn' || kind === 'church') || building.bottom > 0)) {
      add(0, width, width < 1.7 ? BLANK : WINDOWS)
      if (kind === 'house' && !index && building.bottom <= 0 && width > 3) {
        mesh.yards?.bed(a, b, n, seed, true)
        addBed(mesh, a, b, n, seed, groundAt)
        // The wall beside the front carries the meter, and what cools the house stands next to it.
        if (i === (front + 1) % loop.length) {
          addMeter(mesh, mix2(a, b, .16), n, floor, eave)
          mesh.yards?.cooler(mix2(a, b, .72), n, seed)
        }
      }
      return
    }
    if (kind === 'garage') {
      add(0, width, drive ? WINDOWS : GARAGE)
      if (road && !building.drive && !building.driveless) driveway(mesh, mix2(a, b, .5), n, road, groundAt, Math.min(width * .7, 5), building, floor)
      return
    }
    if (kind === 'barn' || kind === 'church') {
      add(0, width, DOOR)
      return
    }
    // The front of a home: a garage at one end, then a door, then windows.
    const turned = seed * 61 % 1 < .5
    const bays = gates ? rowOfDoors(width, gates, { garage: GARAGE, door: DOOR, window: WINDOWS, blank: BLANK }) : []
    const doorWidth = Math.min(width, 2.6), doors = []
    let rest = gates ? 3 : width
    const beside = garage && drive.side === i && width - (drive.to - drive.from) > 3.2
    if (!gates && (beside || !building.drive && !building.driveless && look.garage && width > 10.5)) {
      const size = beside ? drive.to - drive.from : width > 13.5 ? 6 : 3.7
      bays.push([size, GARAGE])
      rest -= size
    }
    const ahead = beside ? drive.from + drive.to <= width : !turned
    const before = Math.max(0, walk ? Math.min(rest - doorWidth, (ahead ? walk.at : width - walk.at) - (width - rest) - doorWidth / 2) : (rest - doorWidth) * (.25 + seed * 71 % 1 * .5))
    if (!gates) {
      if (before > .3) bays.push([before, before < 1.7 ? BLANK : WINDOWS])
      bays.push([doorWidth, DOOR])
      if (rest - before - doorWidth > .05) bays.push([rest - before - doorWidth, rest - before - doorWidth < 1.7 ? BLANK : WINDOWS])
    }
    if (!gates && !ahead) bays.reverse()
    // Together they fill the wall from corner to corner.
    bays.at(-1)[0] += width - bays.reduce((sum, [size]) => sum + size, 0)
    // The porch stands in front of the door. A bay window goes where it leaves room for one.
    const half = look.porch ? look.era === COLONIAL ? 1.45 : Math.min(3.4, Math.max(1.3, rest / 2 - .4)) : 1
    let bay, reached = 0, porch
    const stretches = bays.map(([size, flag]) => ({ from: reached, to: reached += size, flag }))
    for (const { from, to, flag } of stretches) if (flag === DOOR) porch = { from: (from + to) / 2 - half - .3, to: (from + to) / 2 + half + .3 }
    const storey = storeyOf(wallTop)
    if (home && small && !building.chalet && !gates) for (const stretch of stretches) {
      if (stretch.flag !== WINDOWS || stretch.to > width + .1) continue
      bay ??= bayFor(stretch, porch, { era: look.era, seed, storeys: Math.round(wallTop / storey), kind })
    }
    if (bay) {
      const spot = mix2(a, b, bay.middle / width)
      // Bays of a terrace are dressed in painted stone.
      addBay(mesh, spot, n, bay, { floor, foot: groundAt(spot[0] + n[0] * bay.deep, spot[1] + n[1] * bay.deep) - .5, wallTop, storey, eave: under, wall: terrace ? 3 : face.wall, colour: terrace ? [226, 221, 208] : face.colour, trim, roofColour, roofKind: look.roof === 23 ? 20 : look.roof, bits: era })
    }
    const stone = home && small && face.wall !== 2 && dressed(seed, look.era)
    let at = 0
    for (const [size, flag] of bays) {
      if (stone && flag !== DOOR) {
        const stop = Math.min(width, at + size), gap = flag === GARAGE ? (size - Math.min(size * .84, 4.9)) / 2 - .13 : 0
        const foot = (from, to) => to > from && addStoneFoot(mesh, mix2(a, b, from / width), mix2(a, b, to / width), n, { seed, floor, groundAt })
        if (flag === GARAGE) {
          foot(at, at + gap)
          foot(stop - gap, stop)
        } else foot(at, stop)
      }
      const middle = mix2(a, b, (at + size / 2) / width)
      add(at, Math.min(width, at + size), flag)
      if (flag === GARAGE) doorsteps.drive = { at: middle, width: size > 4 ? 5.2 : 3.1 }
      const rise = flag === GARAGE && road && !(drive && laid) && driveway(mesh, middle, n, road, groundAt, size > 4 ? 5.2 : 3.1, building, floor)
      // Neighbours in a row don't all drive the same car.
      if (flag === GARAGE && road) mesh.yards?.drive(middle, n, road, size, gates ? (seed + at * .379) % 1 : seed, rise || slab, !rise)
      if (flag === WINDOWS && kind === 'house' && size > 2) {
        const from = mix2(a, b, at / width), to = mix2(a, b, (at + size) / width)
        mesh.yards?.bed(from, to, n, seed)
        addBed(mesh, from, to, n, seed, groundAt)
      }
      if (flag === GARAGE && kind === 'house') {
        const half = Math.min(size * .84, 4.9) / 2 + .28
        if (half < size / 2 - .05) for (const way of [-1, 1]) addLamp(mesh, mix2(a, b, (at + size / 2 + way * half) / width), n, floor, look.era)
      }
      if (flag === DOOR && kind === 'house' && !doors.length) {
        mesh.yards?.home(mix2(a, b, .12), n, eave, seed)
        if (building.driveless && road) mesh.yards?.curb(middle, road, seed)
      }
      if (flag === DOOR) {
        const drop = floor - groundAt(middle[0] + n[0] * 1.5, middle[1] + n[1] * 1.5)
        const dir = [-n[1], n[0]]
        // Under the roof of a porch the steps begin at its edge.
        const before = porchBefore(building.house?.porches, middle, n), out = before ? before / 2 : look.porch ? look.era === CRAFTSMAN ? 1.3 : 1.05 : .55
        const spot = [middle[0] + n[0] * out, middle[1] + n[1] * out]
        mesh.box(spot, half, out, dir, floor - Math.max(.3, drop + .4), floor - .02, [150, 146, 138])
        if (look.porch) {
          addPorch(mesh, { middle, n, dir, half, out, floor, era: look.era, seed, trim, roofColour, roofKind: look.roof, colour, bits: era,
            brick: face.wall === 2 ? face.colour : undefined })
        }
        // Steps down to the lawn, and a path to the street.
        const treads = Math.min(9, Math.ceil(drop / .19) - 1)
        for (let k = 1; k <= treads; k++) {
          mesh.small.box([middle[0] + n[0] * (out * 2 + .3 * k - .15), middle[1] + n[1] * (out * 2 + .3 * k - .15)], Math.min(half, .9), .15, dir, floor - drop - .5, floor - .02 - k * .19, [158, 154, 146], PLAIN, true)
        }
        const foot = [middle[0] + n[0] * (out * 2 + .3 * Math.max(0, treads)), middle[1] + n[1] * (out * 2 + .3 * Math.max(0, treads))]
        doorsteps.door = { foot, normal: n, line: [a, b] }
        doors.push(foot)
      }
      at += size
    }
    // Each front walk of a row goes to the drive beside its door.
    if (gates) for (const door of doors) {
      const paths = gates.map(({ from, to }) => pathToDrive(door, n, mix2(a, b, (from + to) / 2 / width), to - from)).filter(Boolean), long = ([, turn, end]) => Math.hypot(end[0] - turn[0], end[1] - turn[1])
      if (paths.length) pathway(mesh, paths.reduce((best, path) => long(path) < long(best) ? path : best), 1.1, groundAt)
    }
  }))
  if (doorsteps.door && !row && kind === 'house' && road && road.distance < 60) {
    const { foot, normal, line } = doorsteps.door
    let known = doorsteps.drive ?? (building.drive ? { at: building.drive.point, width: building.drive.width } : undefined)
    if (!known && !building.driveless) {
      const made = driveBeside(building, ring, line, normal)
      if (made && driveway(mesh, made.start, normal, road, groundAt, made.width, building)) known = { at: made.start, width: made.width }
    }
    if (walk) pathway(mesh, [foot, building.walk.foot], 1.1, groundAt)
    else if (walksToStreet(building, road.distance)) {
      if (road.distance < 45) driveway(mesh, foot, normal, road, groundAt, 1.2, building)
    } else {
      const path = known && pathToDrive(foot, normal, known.at, known.width)
      if (path) pathway(mesh, path, 1.1, groundAt)
    }
  }
  if (pitched && !building.parent && (kind === 'house' || kind === 'church')) {
    const planes = pitched.planes.map(plane => plane.map(([x, y, z]) => [x, y, eave + z])), gables = pitched.gables
    if (kind === 'house') {
      if (house) {
        const brick = look.wall === 2 ? colour : look.below?.colour ?? look.front?.colour
        addTrueChimneys(mesh, house.chimneys, { ring, angle: pitched.angle, eave, floor, ground: groundAt, brick })
        addOpenRoofs(mesh, house.porches, { angle: pitched.angle, eave, ground: groundAt, trim, floor, brick, seed, door: doorsteps.door })
      } else if (look.chimney && !terrace) addChimney(mesh, { planes, gables, ring, centre, angle: pitched.angle, seed, era: look.era, eave, rise: pitched.rise, floor, ground: groundAt, front: step,
        brick: look.wall === 2 ? colour : look.front?.colour })
      if (!terrace) addRoofDetails(mesh, planes, step, { seed, era: look.era, over: spot => roofOver(planes, spot) })
      if (look.dormers && !house) addDormers(mesh, planes, step, { count: look.dormers, wall: 1, colour: look.gable?.colour ?? (look.wall === 1 ? colour : [228, 225, 216]), roofKind, roofColour, bits: era })
    } else if (building.style === 'america' || building.style === 'south') {
      if (building.area > 150 && building.area < 1500) addSteeple(mesh, { gables, ring, front: step, eave, rise: pitched.rise, floor, colour: [232, 230, 223], roofColour, seed })
    }
  }
  mesh.family = 0
  if (!pitched && building.area > 260 && !building.parent) {
    // Air handlers and stair heads, so that flat roofs are not bare.
    const count = Math.min(7, 1 + Math.floor(building.area / 420))
    const reach = Math.sqrt(building.area) * .42
    for (let i = 0; i < count; i++) {
      const angle = seed * 40 + i * 2.4, distance = reach * Math.sqrt((i + .4) / count)
      const spot = [centre[0] + Math.cos(angle) * distance, centre[1] + Math.sin(angle) * distance]
      const size = 1.1 + (seed * 17 + i * .37) % 1 * 2.2
      if (inRing(ring, spot) && inRing(ring, [spot[0] + size, spot[1] + size]) && inRing(ring, [spot[0] - size, spot[1] - size])) {
        mesh.box(spot, size, size * .7, [Math.cos(seed * 6), Math.sin(seed * 6)], eave, eave + 1.3 + (i ? .4 : 1.6), [152, 152, 148])
      }
    }
  }
}

/** Does this wall carry one of the gables? */
function atGable(gables, a, b, n) {
  const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2
  return gables.some(([p, q]) => {
    const wide = Math.hypot(q[0] - p[0], q[1] - p[1]), along = [(q[0] - p[0]) / wide, (q[1] - p[1]) / wide]
    return Math.abs(along[0] * n[0] + along[1] * n[1]) < .4 && Math.abs((x - p[0]) * along[1] - (y - p[1]) * along[0]) < 1.2
  })
}

/** A cap that the map leaves hanging over the top of something, such as the kiosk on a minaret, gets the columns that nobody mapped. */
function posts(mesh, piece, pieces) {
  const [ring] = piece.metres, middle = centreOf(ring)
  if (!(piece.bottom > 2) || piece.area > 160) return
  let under = -Infinity
  for (const other of pieces) {
    if (other === piece || !inRing(other.metres[0], middle)) continue
    // Something stands through it, or holds it.
    if (other.bottom < piece.bottom - .3 && other.height > piece.bottom - .3) return
    if (other.height <= piece.bottom) under = Math.max(under, other.height)
  }
  const gap = piece.bottom - under, thick = clamp(gap * .05, .12, .4)
  if (!(gap > .6 && gap < 9)) return
  const colour = piece.paint ?? [204, 198, 186], step = Math.max(1, Math.round(ring.length / 8))
  for (let i = 0; i < ring.length; i += step) {
    const spot = [0, 1].map(k => middle[k] + (ring[i][k] - middle[k]) * .84), way = [0, 1].map(k => spot[k] - middle[k]), far = Math.hypot(...way) || 1
    mesh.box(spot, thick, thick, way.map(value => value / far), piece.base + under - .05, piece.base + piece.bottom + .05, colour)
  }
}

/** The posts of a roof without walls: over the pumps of a filling station, parked cars, a platform. The map knows only the roof, and it hung in the air. taken: what stands at a spot already. */
function legs(mesh, { metres, base, bottom, area }, groundAt, taken) {
  const [ring] = metres, under = base + bottom
  let edge = [1, 0], longest = 0
  ring.forEach(([x, y], i) => { const [p, q] = ring[(i + 1) % ring.length], long = Math.hypot(p - x, q - y); if (long > longest) { longest = long; edge = [(p - x) / long, (q - y) / long] } })
  const along = ring.map(([x, y]) => x * edge[0] + y * edge[1]), across = ring.map(([x, y]) => y * edge[0] - x * edge[1])
  const spread = (list, most) => { const low = Math.min(...list), wide = Math.max(...list) - low, inset = Math.min(1.1, wide * .16), n = Math.min(14, Math.max(1, Math.ceil((wide - 2 * inset) / most))); return Array.from({ length: n + 1 }, (_, i) => low + inset + (wide - 2 * inset) * i / n) }
  const thick = area > 120 ? .16 : .07
  for (const a of spread(along, 8.5)) for (const b of spread(across, 13)) {
    const spot = [a * edge[0] - b * edge[1], a * edge[1] + b * edge[0]]
    if (!inRing(ring, spot) || metres.slice(1).some(hole => inRing(hole, spot)) || taken(spot)) continue
    const ground = groundAt(...spot)
    if (under - ground > 1.2) mesh.box(spot, thick, thick, edge, ground - .3, under + .05, [176, 177, 174])
  }
}

const centreOf = ring => [0, 1].map(k => ring.reduce((sum, p) => sum + p[k], 0) / ring.length)

/** How wide the opening in the middle of a dome is, as a part of the whole. 0 if it is no such opening. */
function eyeOf([ring, hole]) {
  const middle = centreOf(ring), away = loop => loop.reduce((sum, p) => sum + Math.hypot(p[0] - middle[0], p[1] - middle[1]), 0) / loop.length
  const wide = away(hole) / away(ring), off = centreOf(hole)
  return wide < .4 && Math.hypot(off[0] - middle[0], off[1] - middle[1]) < away(ring) * .15 ? wide : 0
}

// The little house of light on top of a dome: how wide, how high.
const LANTERN = [[1, 0], [1, .6], [1.3, .6], [0, 1]]

function crownOver(mesh, ring, base, rise, curve, colour, eye = 0) {
  const middle = centreOf(ring)
  if (eye) {
    // The curve ends at the rim of its eye, and a dark floor lies right below.
    const k = curve.findIndex(([wide]) => wide < eye), [a, b] = [curve[k - 1], curve[k]], t = (a[0] - eye) / (a[0] - b[0]), top = a[1] + (b[1] - a[1]) * t
    curve = [...curve.slice(0, k), [eye, top]]
    const start = mesh.count, at = p => [0, 1].map(k => middle[k] + (p[k] - middle[k]) * eye)
    for (const p of ring) mesh.vertex([...at(p), base + rise * top - .4], ...at(p), 0, 0, [38, 36, 34], [0, 0, 1], PLAIN, BLANK)
    for (const index of earcut(ring.flatMap(at))) mesh.indices.push(start + index)
  }
  curve.forEach(([wide, up], level) => {
    if (!level) return
    const [below, down] = curve[level - 1]
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]
      const at = (p, k, z) => [middle[0] + (p[0] - middle[0]) * k, middle[1] + (p[1] - middle[1]) * k, base + rise * z]
      const lean = (below - wide) * Math.hypot(a[0] - middle[0], a[1] - middle[1]), steep = rise * (up - down)
      const start = mesh.count
      for (const [p, k, z] of [[a, below, down], [b, below, down], [b, wide, up], [a, wide, up]]) {
        const out = [p[0] - middle[0], p[1] - middle[1]], reach = Math.hypot(...out) || 1, size = Math.hypot(steep, lean) || 1
        mesh.vertex(at(p, k, z), i * 2, z * rise, 0, 0, colour, [out[0] / reach * steep / size, out[1] / reach * steep / size, lean / size], PLAIN, BLANK)
      }
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    })
  })
}

const mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

function inRing(ring, [x, y]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
  }
  return inside
}

/**
 * A drive or path from the house to the edge of its road. A sill is the height it leaves the house at.
 * Tells how high above the ground its surface lies, so many metres from the wall.
 */
function driveway(mesh, start, normal, nearRoad, groundAt, width, building, sill) {
  const { at, half, dirt } = nearRoad
  const length = Math.hypot(at[0] - start[0], at[1] - start[1]) - half
  if (length < 2 || length > 150) return
  const straight = ['america', 'south'].includes(building.style) && straightTo(nearRoad, building.centre, start, normal), end = straight || mix2(start, at, length / (length + half))
  // Leave square to the wall, then bend towards the road.
  const bend = straight ? mix2(start, end, .5) : [start[0] + normal[0] * length * .45, start[1] + normal[1] * length * .45]
  const steps = Math.max(5, Math.ceil(length / 3))
  const point = t => mix2(mix2(start, bend, t), mix2(bend, end, t), t)
  const colour = dirt || length > 70 ? [134, 118, 96] : width < 2 || !(mesh.blackDrives?.(start) ?? blackDrive(start, mesh.where, building.style, building.seed)) ? [168, 164, 154] : [92, 92, 92]
  const kind = dirt || length > 70 ? 33 : colour[0] > 150 ? 36 : 32
  const lift = sill === undefined ? 0 : sill - groundAt(start[0] + normal[0] * .5, start[1] + normal[1] * .5) - .11
  const ramp = Math.min(length * .8, Math.max(3, lift * 8))
  const rise = away => .11 + Math.max(0, lift) * (1 - smooth(0, 1, away / ramp))
  const slab = length / steps, surface = away => {
    const row = Math.floor(away / slab) * slab
    return rise(row) + (rise(row + slab) - rise(row)) * (away - row) / slab
  }
  let last, before, travel = 0
  for (let i = 0; i <= steps; i++) {
    const p = point(i / steps), q = point(Math.min(1, i / steps + .02)), r = point(Math.max(0, i / steps - .02))
    const dx = q[0] - r[0], dy = q[1] - r[1], size = Math.hypot(dx, dy) || 1
    const row = [-1, 1].map(side => {
      const x = p[0] - dy / size * width / 2 * side, y = p[1] + dx / size * width / 2 * side
      return mesh.vertex([x, y, groundAt(x, y) + rise(travel)], side * width / 2, travel, width / 2, 0, colour, [0, 0, 1], kind)
    })
    if (last && lift > .2 && travel - length / steps < ramp) {
      // The raised start has solid sides.
      row.forEach((index, k) => {
        const p = mesh.point(last[k]), q = mesh.point(index), out = [-dy / size * (k ? 1 : -1), dx / size * (k ? 1 : -1)]
        if (mesh.bank) return mesh.bank(p, q, [before.map(value => value * (k ? 1 : -1)), out], groundAt)
        mesh.wall(p, q, [groundAt(p[0], p[1]) - .4, groundAt(q[0], q[1]) - .4], [p[2], q[2]], p[2], 1, out, [140, 136, 128], PLAIN, BLANK)
      })
    }
    if (last) mesh.indices.push(last[0], last[1], row[1], last[0], row[1], row[0])
    last = row
    before = [-dy / size, dx / size]
    travel += length / steps
  }
  return surface
}

/** A path of concrete along a few corners, on the lawn. */
function pathway(mesh, corners, width, groundAt) {
  let travel = 0
  corners.slice(1).forEach((b, i) => {
    const a = corners[i], long = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / long, (b[1] - a[1]) / long], from = i ? -width / 2 : 0, steps = Math.max(1, Math.ceil((long - from) / 1.5))
    let last
    for (let k = 0; k <= steps; k++) {
      const s = from + (long - from) * k / steps, row = [-1, 1].map(side => {
        const x = a[0] + dir[0] * s - dir[1] * width / 2 * side, y = a[1] + dir[1] * s + dir[0] * width / 2 * side
        return mesh.vertex([x, y, groundAt(x, y) + .1], side * width / 2, travel + s, width / 2, 0, [168, 164, 154], [0, 0, 1], 36)
      })
      if (last) mesh.indices.push(last[0], last[1], row[1], last[0], row[1], row[0])
      last = row
    }
    travel += long
  })
}

/** Paths, tracks and steps. The streets themselves are laid by street-life.js. */
function addStreets(layer, mesh, groundAt, toMetres, crowded, american, laid, stations, carried) {
  mesh.anchor = [0, 0]
  mesh.seed = .5
  mesh.sink = 0
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const walking = tags.class === 'path'
    const width = walking ? FOOTPATH_WIDTHS[tags.subclass] : ROAD_WIDTHS[tags.class]
    if (feature.type !== 2 || !Number.isFinite(width) || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    if (!walking && tags.class !== 'track' && !['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(tags.surface)) continue
    const bridge = tags.brunnel === 'bridge'
    const dirt = tags.class === 'track' || ['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(tags.surface)
    const role = dirt ? 3 : walking ? 4 : width < 8 ? 2 : american && !tags.oneway ? 1 : 5
    const shoulder = crowded && !bridge && !dirt && width >= 6 && !['motorway', 'trunk'].includes(tags.class) ? Math.min(2.2, .65 + width * .105) : 0
    const colour = dirt ? [122, 106, 85] : walking ? [150, 146, 136] : [84, 86, 88]
    for (const line of feature.loadGeometry()) {
      const raised = bridge && !(carried && line.filter(({ x, y }) => carried(...toMetres(x * EXTENT / layer.extent, y * EXTENT / layer.extent))).length * 2 > line.length)
      // The footbridges of a railway above the street are part of its platforms.
      if (walking && raised && line.some(({ x, y }) => {
        const [east, up] = toMetres(x * EXTENT / layer.extent, y * EXTENT / layer.extent)
        return stations.some(({ middle, dir, long }) => {
          const dx = east - middle[0], dy = up - middle[1]
          return Math.abs(dx * dir[0] + dy * dir[1]) < long + 12 && Math.abs(dir[0] * dy - dir[1] * dx) < 14
        })
      })) continue
      street(mesh, line.map(({ x, y }) => ({ x: x * EXTENT / layer.extent, y: y * EXTENT / layer.extent })), { width, shoulder, lift: .12 + width * .004, raised, colour, role }, groundAt, toMetres, walking && !raised ? laid : undefined, carried, laid?.onRoad, laid?.deckAt)
    }
  }
}

/** The stretches of a path that are not on a street, each at most 16 m long, as shares of its length. */
function clearRuns(a, b, distance, onRoad) {
  const steps = Math.ceil(distance / 1.6), runs = []
  let from = 0
  for (let k = 0; k <= steps; k++) {
    const taken = k === steps || onRoad(...mix2(a, b, (k + .5) / steps))
    if (!taken && (k + 1 - from) * distance / steps <= 16) continue
    if (k > from) runs.push([from / steps, k / steps])
    from = taken ? k + 1 : k
  }
  return runs
}

function street(mesh, line, { width, shoulder, lift, raised, colour, role }, groundAt, toMetres, laid, carried, onRoad, deckAt) {
  const half = width / 2 + shoulder
  const points = line.map(({ x, y }) => toMetres(x, y))
  const normals = points.slice(1).map((b, i) => {
    const a = points[i], length = Math.hypot(b[0] - a[0], b[1] - a[1])
    return length ? { x: (a[1] - b[1]) / length, y: (b[0] - a[0]) / length } : undefined
  })
  // A bridge deck runs straight between its ends instead of following the river bed.
  const total = normals.reduce((sum, _, i) => sum + Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]), 0) || 1
  const from = groundAt(...points[0]), to = groundAt(...points.at(-1))
  let travel = 0, under
  if (raised && onRoad) for (let i = 1, s = 0; i < points.length; i++) {
    const a = points[i - 1], b = points[i], distance = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(distance / 2)
    for (let k = 0; k < steps; k++) {
      const share = (s + distance * (k + .5) / steps) / total, p = mix2(a, b, (k + .5) / steps)
      // Right at its ends it meets the pavement of a street that it does not cross.
      if (share > .2 && share < .8 && onRoad(...p)) under = Math.max(under ?? -Infinity, groundAt(...p) - from - (to - from) * share)
    }
    s += distance
  }
  const rise = raised ? deckRise(total, under) : 0
  // The walk of a bridge lies as high as its road, not on a deck of its own down by the water.
  const along = raised && deckAt ? points.slice(1).flatMap((b, i) => [0, .25, .5, .75].map(t => deckAt(...mix2(points[i], b, t)))) : []
  const beside = along.filter(height => height !== undefined).length > along.length * .6
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], normal = normals[i - 1]
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (!distance) continue
    // Cut a footpath where it meets a street: it stops right at the kerb.
    const parts = laid ? clearRuns(a, b, distance, laid.onRoad) : Array.from({ length: Math.ceil(distance / (raised ? 2.4 : 16)) }, (_, k, steps = Math.ceil(distance / (raised ? 2.4 : 16))) => [k, k + 1].map(value => value / steps))
    for (const [t0, t1] of parts) {
      const middleX = line[i - 1].x + (line[i].x - line[i - 1].x) * (t0 + t1) / 2
      const middleY = line[i - 1].y + (line[i].y - line[i - 1].y) * (t0 + t1) / 2
      if (middleX < 0 || middleY < 0 || middleX >= EXTENT || middleY >= EXTENT) continue
      const p = mix2(a, b, t0), q = mix2(a, b, t1)
      const n0 = t0 === 0 ? roadJoin(normal, normals[i - 2]) : normal
      const n1 = t1 === 1 ? roadJoin(normal, normals[i]) : normal
      const s0 = travel + distance * t0, s1 = travel + distance * t1
      const level = (x, y, s) => raised ? (beside ? deckAt(x, y) : undefined) ?? Math.max(groundAt(x, y) + .06, from + (to - from) * s / total + .12 + rise * deckShape(s, total)) : groundAt(x, y) + lift
      const edge = (point, n, side, s) => {
        const x = point[0] + n.x * half * side, y = point[1] + n.y * half * side
        return [x, y, level(x, y, s)]
      }
      // Riverfronts bring their own paving.
      if (role === 4 && carried?.(...mix2(p, q, .5))) continue
      // Maps also trace climbing routes and stairs up cliffs.
      if (!raised && (role === 4 || role === 3) && Math.abs(groundAt(...p) - groundAt(...q)) > distance * (t1 - t0) * .6) continue
      const corners = [edge(p, n0, 1, s0), edge(p, n0, -1, s0), edge(q, n1, -1, s1), edge(q, n1, 1, s1)]
      const start = mesh.count
      corners.forEach((corner, k) => mesh.vertex(corner, k === 0 || k === 3 ? -half : half, k < 2 ? s0 : s1, width / 2, shoulder, colour, [0, 0, 1], 30 + role))
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      if (!raised) continue
      const sheet = (four, normal, paint) => {
        for (const [order, way] of [[four, 1], [four.toReversed(), -1]]) {
          const low = mesh.count
          for (const point of order) mesh.vertex(point, 0, 0, 0, 0, paint, normal.map(value => value * way), PLAIN, BLANK)
          mesh.indices.push(low, low + 1, low + 2, low, low + 2, low + 3)
        }
      }
      const over = ([x, y, z], more) => [x, y, z + more]
      sheet([corners[1], corners[0], corners[3], corners[2]].map(corner => over(corner, -.32)), [0, 0, -1], [104, 98, 90])
      // Edge beams, and a handrail on posts: one sees through to the water.
      for (const [c, d, sign] of [[corners[0], corners[3], 1], [corners[1], corners[2], -1]]) {
        const side = [normal.x * sign, normal.y * sign, 0], along = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1, post = mix2(c, d, .07 / along)
        for (const [below, above, paint] of [[-.34, .1, [112, 104, 94]], [.99, 1.07, [70, 72, 70]], [.66, .69, [78, 80, 78]], [.36, .39, [78, 80, 78]]]) {
          sheet([over(c, below), over(d, below), over(d, above), over(c, above)], side, paint)
        }
        sheet([over(c, 1.07), over(d, 1.07), over(d, 1.07), over(c, 1.07)].map(([x, y, z], k) => [x - side[0] * (k > 1 ? .07 : 0), y - side[1] * (k > 1 ? .07 : 0), z]), [0, 0, 1], [70, 72, 70])
        const foot = [...post, c[2]], inner = [c[0] - side[0] * .07, c[1] - side[1] * .07, c[2]]
        sheet([over(c, 0), over(foot, 0), over(foot, 1), over(c, 1)], side, [70, 72, 70])
        sheet([over(c, 0), over(inner, 0), over(inner, 1), over(c, 1)], [(d[0] - c[0]) / along, (d[1] - c[1]) / along, 0], [70, 72, 70])
      }
    }
    travel += distance
  }
}

/** Finds the buildings around a spot in metres, and whether a point of the tile is inside one. */
function signSpots(buildings) {
  const cells = new Cells(40)
  for (const building of buildings) {
    const seen = building.metres[0], xs = seen.map(p => p[0]), ys = seen.map(p => p[1])
    for (let i = Math.floor((Math.min(...xs) - 12) / 40); i <= Math.floor((Math.max(...xs) + 12) / 40); i++) {
      for (let j = Math.floor((Math.min(...ys) - 12) / 40); j <= Math.floor((Math.max(...ys) + 12) / 40); j++) cells.put(i * 40 + 1, j * 40 + 1, building)
    }
  }
  return { near: (x, y) => cells.around(x, y, 0), inside: contains }
}

/**
 * Everything the game needs to draw a street tile and to walk around in it.
 * refinements: what was learned about this place since the tile was first built.
 *   surveys: { id in suburbBuildings: { eave, ridge, shape, turn, wings } }, see fitRoof() in lidar/fit.js.
 *   yards: { id of the footprint on the map: { lat, lon, width } }, the spot where its real drive meets it.
 */
export function composeTile({ x, y, streets, buildings, places, addresses, listed, bridges, grid, gridSize, folded, maximum, ground = true, refinements, front, mesh = new Mesh() }) {
  const open = data => data?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(data))).layers : undefined
  const street = open(streets) ?? {}, survey = open(buildings), spots = open(places)
  const latOf = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + v) / TILES))) * 180 / Math.PI
  const lat = latOf(.5), lon = (x + .5) / TILES * 360 - 180
  const metres = degreeMetres(lat)
  const wide = 360 / TILES * metres.east
  const toMetres = (px, py) => [(px / EXTENT - .5) * wide, (latOf(py / EXTENT) - lat) * metres.north]
  const deep = (latOf(0) - latOf(1)) * metres.north
  const north = (latOf(0) - lat) * metres.north
  const toUnits = (east, up) => ({ x: (east / wide + .5) * EXTENT, y: (north - up) / deep * EXTENT })
  const groundUv = (u, v) => {
    // The outer samples lie half a cell outside the tile.
    const fx = clamp(u, 0, 1) * (gridSize - 2) + .5, fy = clamp(v, 0, 1) * (gridSize - 2) + .5
    const x0 = Math.min(gridSize - 2, Math.floor(fx)), y0 = Math.min(gridSize - 2, Math.floor(fy))
    const tx = fx - x0, ty = fy - y0, i = y0 * gridSize + x0
    // Ground of two triangles for each square, which meet from north-west to south-east.
    if (folded) return ty > tx ? grid[i] + (grid[i + gridSize] - grid[i]) * ty + (grid[i + gridSize + 1] - grid[i + gridSize]) * tx : grid[i] + (grid[i + 1] - grid[i]) * tx + (grid[i + gridSize + 1] - grid[i + 1]) * ty
    const top = grid[i] + (grid[i + 1] - grid[i]) * tx, bottom = grid[i + gridSize] + (grid[i + gridSize + 1] - grid[i + gridSize]) * tx
    return top + (bottom - top) * ty
  }
  // Beside a river with walls, streets and bridges have heights that no elevation map knows.
  const onFront = front && ((east, up) => front.local(lat + up / metres.north, lon + east / metres.east))
  const groundAt = (east, up) => (front && front.surface(...onFront(east, up))) ?? groundUv(east / wide + .5, (north - up) / deep)
  const carried = front && ((east, up) => front.kind(...onFront(east, up)) > 0)
  const overWater = front && ((east, up) => front.kind(...onFront(east, up)) === BRIDGE)

  const tile = { x, y, extent: EXTENT }
  const { whole, parts } = readBuildings(street, survey, maximum, toMetres)
  const roadNear = readRoads(street.transportation, toMetres, roadWidths(lat, lon))
  // Without the survey far more than the new homes would seem to be missing.
  const doors = buildings ? readDoors(open(addresses)?.address, EXTENT, toMetres) : []
  if (doors.length) {
    const landAt = readLand(street)
    const homes = missingHomes({ doors, buildings: whole.map(({ metres: [ring], area }) => ({ ring, area })), roadNear, landAt: (east, up) => { const at = toUnits(east, up); return landAt(at.x, at.y) } })
    for (const { id, ring, drive } of homes) {
      const outer = ring.map(([east, up]) => toUnits(east, up)), bounds = footprintBounds(outer)
      const px = (bounds[0] + bounds[2]) / 2, py = (bounds[1] + bounds[3]) / 2
      if (px < 0 || px >= EXTENT || py < 0 || py >= EXTENT) continue
      whole.push({ ...newHome(`address:${id}`, ring, outer, bounds, px, py), drive, unseen: true })
    }
  }
  // And those that only a laser scan knows. The list of homes tells nothing about a shed.
  const sheds = new Set(), poured = (refinements?.laid ?? []).map(({ points, half }) => ({ half, points: points.map(([u, v]) => toMetres(u * EXTENT, v * EXTENT)) }))
  for (const { id, ring: corners, area, block } of refinements?.added ?? []) {
    const ring = corners.map(([u, v]) => toMetres(u * EXTENT, v * EXTENT)), outer = corners.map(([u, v]) => ({ x: u * EXTENT, y: v * EXTENT })), bounds = footprintBounds(outer), invented = whole.find(one => one.id === id)
    // A lorry on a street looks like a shed.
    if (!invented && roadNear((ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2, 5)) continue
    const home = { ...newHome(id, ring, outer, bounds, (bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2), block, type: area < 24 ? 'shed' : area < 62 ? 'garage' : 'house' }
    // Outlines run clockwise, as those of the map do.
    if (invented) Object.assign(invented, home, { unseen: false, drive: undefined, centre: undefined })
    else whole.push(home)
    if (!invented && onDrive(ring, poured)) home.parked = true
    if (area < 62) { home.driveless = true; sheds.add(invented ?? home) }
  }
  const tracks = readTracks(street.transportation, toMetres, EXTENT), stations = takeStations(whole, tracks)
  if (listed) takeList(sheds.size ? whole.filter(one => !sheds.has(one)) : whole, listed, (a, b) => toUnits((b - lon) * metres.east, (a - lat) * metres.north), EXTENT / wide)
  const circles = AMERICA.includes(styleAt(lat, lon)) ? turningCircles(street.transportation, (u, v) => toMetres(u * EXTENT, v * EXTENT), whole.map(({ metres: [ring], area, facts }) => ({ ring, area, year: facts?.year }))) : []
  roadNear.circles(circles)
  markAdobe(whole, refinements?.surveys, lat, lon)
  const surveys = listed ? withGuesses(whole, refinements?.surveys) : refinements?.surveys
  takeHouses(whole, surveys, toUnits, footprintBounds, roadNear)
  classify(whole, street, spots, lat, lon, surveys, groundAt)
  mesh.yards = new HomeYards()
  if (refinements?.laid) mesh.yards.laid = refinements.laid.map(({ points, half }) => ({ half, line: points.map(([u, v]) => [(u - .5) * wide, (.5 - v) * deep]) }))
  if (refinements?.fences) mesh.yards.fences = fencesOf(refinements, wide, deep, whole, roadNear)
  // Where the photograph of winter shows cars along the curb: nowhere else, then.
  if (refinements?.parked) mesh.yards.parked = Array.from({ length: refinements.parked.length / 4 }, (_, i) => {
    const [u, v, east, up] = refinements.parked.subarray(i * 4, i * 4 + 4), road = roadNear((u - .5) * wide + east, (.5 - v) * deep + up, 6)
    return road && { road, home: [east, up] }
  }).filter(Boolean)
  // Between towers a flat photograph never looks right, so a downtown stands at any height.
  mesh.where = [lat, lon]
  mesh.downtown = whole.filter(({ height }) => height > 45).length >= 6
  // Drives that nobody could see are like those around them that one can.
  const clear = Object.values(refinements?.yards ?? {}).filter(({ pale }) => pale !== undefined).map(({ lat: north, lon: east, pale }) => ({ point: [(east - lon) * metres.east, (north - lat) * metres.north], pale }))
  if (clear.length) mesh.blackDrives = spot => { const pale = mostly(clear, spot, 200); return pale === undefined ? undefined : !pale }
  const solid = [], spotted = signSpots(whole)
  const town = { roadNear, near: spotted.near, city: cityAt(lat, lon), tiled: tiledShare(lat, lon) }
  const landmarkAt = ({ lat: north_, lon: east_ }) => Math.hypot(lat - north_, lon - east_) < .03 && [(east_ - lon) * metres.east, (north_ - lat) * metres.north]
  const opera = landmarkAt(OPERA_HOUSE), temple = landmarkAt(PARTHENON), clock = landmarkAt(CLOCK_TOWER)
  const span = front ? undefined : spanNear(lat, lon, (north_, east_) => [(east_ - lon) * metres.east, (north_ - lat) * metres.north], groundAt)
  for (const building of span ? whole : []) if (span.facts.known.test(building.name ?? '')) {
    // Pylons rise over the road that runs between them, and anchorages lie far under it.
    Object.assign(building, { kind: 'monument', paint: span.facts.stone, height: Math.max(4, (span.road(...building.centre) - groundAt(...building.centre)) * (/pylon/i.test(building.name) ? 1 : .45) + (/pylon/i.test(building.name) ? 9 : 0)) })
  }
  for (const building of whole) {
    mesh.start(building)
    // A van that the laser scan took for a shed. It may have stood there as one, and the game wants every building again, so this one is under the ground.
    if (building.parked) {
      building.base = building.floor = groundAt(...building.centre) - 4
      building.roof = building.base + 1
      building.rings = []
      continue
    }
    // Its own shape is drawn with the riverfront. Here it only stays solid.
    const replaced = front?.replaces(...onFront(...building.centre), building.area)
    if (replaced) {
      building.base = building.floor = groundAt(...building.centre)
      building.roof = building.base + (replaced.roof ?? building.height)
      building.rings = replaced.solid === false ? [] : building.rings
      if (building.rings.length) solid.push(building)
      continue
    }
    building.roofTone = refinements?.roofs?.[building.id]
    const drive = refinements?.yards?.[building.id], spotOf = spot => [(spot.lon - lon) * metres.east, (spot.lat - lat) * metres.north]
    // Old houses side by side have none, and nobody makes one up for them.
    if (drive?.walk) building.walk = { at: spotOf(drive.walk[0]), foot: spotOf(drive.walk[1]) }
    if (drive?.none) building.driveless = true
    else if (drive) building.drive = { width: drive.width, poured: drive.poured, beside: drive.beside, point: spotOf(drive), ...drive.more && { more: drive.more.map(one => ({ width: one.width, point: spotOf(one) })) } }
    if (/eiffel/i.test(building.name ?? '') && Math.abs(lat - 48.858) < .03 && Math.abs(lon - 2.294) < .03) {
      // The pillars and pavilions share its name.
      if (building.height < 200) continue
      const { centre } = building
      mesh.anchor = [0, 0]
      mesh.sink = 0
      building.base = building.floor = groundAt(...centre)
      building.bottom = 115
      building.floor += 115
      building.roof = building.base + eiffelTower(mesh, centre, mainAngle(building.metres[0]), building.base)
      // Only the slender top is solid. The player can fly between the legs.
      building.rings = [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => toUnits(centre[0] + i * 9, centre[1] + j * 9))]
      building.bounds = footprintBounds(building.rings[0])
      solid.push(building)
      continue
    }
    // Big Ben. One of the two maps has no names, and cuts the tower into slices that all stand on this spot.
    if (clock && Math.hypot(building.centre[0] - clock[0], building.centre[1] - clock[1]) < 7.5 && building.area < 500) {
      if (clock.drawn) continue
      clock.drawn = true
      const [half, c, s] = [6.4, Math.cos(CLOCK_TOWER.angle), Math.sin(CLOCK_TOWER.angle)]
      mesh.anchor = [0, 0]
      mesh.sink = 0
      building.base = building.floor = groundAt(...clock)
      building.bottom = 0
      clockTower(mesh, clock, CLOCK_TOWER.angle, building.base)
      building.roof = building.base + 77
      building.rings = [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => toUnits(clock[0] + (i * c - j * s) * half, clock[1] + (i * s + j * c) * half))]
      building.bounds = footprintBounds(building.rings[0])
      solid.push(building)
      continue
    }
    if (temple && building.area > 300 && Math.hypot(building.centre[0] - temple[0], building.centre[1] - temple[1]) < 14) {
      if (temple.drawn) continue
      temple.drawn = true
      mesh.anchor = [0, 0]
      mesh.sink = 0
      building.base = building.floor = Math.max(...building.metres[0].map(point => groundAt(...point)))
      building.bottom = 0
      building.roof = building.base + parthenon(mesh, temple, PARTHENON.angle, building.base)
      solid.push(building)
      continue
    }
    if (opera && Math.hypot(building.centre[0] - opera[0], building.centre[1] - opera[1]) < 95) {
      // The other map cuts it up. The largest piece stands for all of them.
      if (opera.drawn || whole.some(other => other.area > building.area && Math.hypot(other.centre[0] - opera[0], other.centre[1] - opera[1]) < 95)) continue
      opera.drawn = true
      mesh.anchor = [0, 0]
      mesh.sink = 0
      building.base = building.floor = Math.max(1, groundAt(...building.centre))
      operaHouse(mesh, opera, building.base)
      building.bottom = 0
      // The podium is solid. The player may fly between the sails.
      building.roof = building.base + 11
      solid.push(building)
      continue
    }
    const pieces = building.hasParts && parts.get(building.id)
    if (pieces?.length) {
      let lowest = Infinity
      for (const point of building.metres[0]) lowest = Math.min(lowest, groundAt(...point))
      // Its towers are as high over the sea as the map says, whatever rock they stand on.
      if (span?.towers.some(([tx, ty]) => Math.hypot(building.centre[0] - tx, building.centre[1] - ty) < 20)) lowest = Math.min(lowest, 0)
      // Palaces, and seats of government, museums and courts under a dome: white stone everywhere.
      const domed = building.kind === 'civic' && (building.subtype === 'entertainment' || /^(library|museum|government|parliament|palace|courthouse|townhall)$/.test(building.type) || pieces.some(piece => CURVES[piece.roofShape === 'round' ? 'dome' : piece.roofShape] && piece.roofShape !== 'pyramidal' && piece.area > 80))
      for (const piece of pieces) {
        Object.assign(piece, { kind: building.kind, style: building.style, centre: building.centre, base: lowest, paint: piece.paint ?? building.paint, name: building.name, domed,
          material: piece.material ?? building.material,
          // One seed for the whole building keeps its parts in one material.
          seed: building.seed, height: piece.height ?? (piece.floors ? piece.floors * 3.6 + 1 + (RIDGED.has(piece.roofShape) ? piece.roofHeight ?? Math.min(9, Math.sqrt(piece.area) * .25) : 0) : building.height), area: piece.area })
        if (piece.height <= piece.bottom) continue
        if (piece.bottom <= 1) piece.fronts = building.fronts ??= []
        const [ring] = piece.metres, drawn = front?.replaces(...onFront(...[0, 1].map(k => (Math.min(...ring.map(p => p[k])) + Math.max(...ring.map(p => p[k]))) / 2)), piece.area, piece.height)
        if (drawn) Object.assign(piece, { floor: lowest, roof: lowest + piece.height })
        else {
          raise(mesh, piece, groundAt, roadNear, toUnits, town)
          posts(mesh, piece, pieces)
        }
        solid.push(piece)
        if (piece.bottom <= 1) building.floor = piece.floor
        building.roof = Math.max(building.roof ?? -Infinity, piece.roof)
        if (piece.crowned) building.crowned = Math.max(building.crowned ?? 0, piece.crowned)
      }
      // Nothing of it may touch the ground, like a big wheel.
      building.floor ??= lowest
    } else {
      if (building.kind === 'canopy') {
        // A canopy mapped over a kiosk rests on it instead of cutting through its walls.
        for (const under of spotted.near(...building.centre)) {
          if (under.kind !== 'canopy' && under.height < 12 && building.rings[0].some(({ x: px, y: py }) => contains(under, px, py))) building.height = Math.max(building.height, under.height + 1)
        }
        building.bottom = Math.max(building.bottom, building.height - .6)
      }
      raise(mesh, building, groundAt, roadNear, toUnits, town)
      if (building.kind === 'canopy' && building.bottom > 1.8) legs(mesh, building, groundAt, spot => { const { x: px, y: py } = toUnits(...spot); return spotted.near(...spot).some(other => other !== building && other.kind !== 'canopy' && contains(other, px, py)) })
      solid.push(building)
    }
  }
  // Cables, truss and floor of a great bridge, each half with the tower that holds it.
  span?.towers.forEach(([tx, ty], side) => {
    const spot = toUnits(tx, ty)
    if (!(spot.x >= 0 && spot.x < EXTENT && spot.y >= 0 && spot.y < EXTENT)) return
    const half = { id: `span ${side}`, key: `span ${span.facts.name} ${side}`, name: span.facts.name, type: 'bridge_structure', subtype: 'transportation', kind: 'monument', hasParts: false, seed: .5, bottom: 2, level: 0 }
    mesh.start(half)
    mesh.anchor = [0, 0]
    mesh.seed = half.seed
    mesh.sink = 0
    const { ring, low, high, centre } = raiseSpan(mesh, span, side), outer = ring.map(point => toUnits(...point))
    Object.assign(half, { metres: [ring], rings: [outer], bounds: footprintBounds(outer), ...toUnits(...centre), centre, area: 27 * 1000, height: high - low, base: low, floor: low, roof: high })
  })
  mesh.start()
  const signs = addSigns(mesh, whole, { street, extent: EXTENT, toMetres, roadNear, ...spotted,
    prepare(building) {
      mesh.anchor = [building.x, building.y].map(value => Math.round(clamp(value / EXTENT, 0, 1) * 65535))
      mesh.seed = building.seed
      mesh.sink = building.sink ?? 0
    },
    region: { eastern: lon > 100 && lon < 146 && lat > 18 && lat < 46, british: styleAt(lat, lon) === 'britain' } })
  const american = lon > -135 && lon < -54 && lat > 14 && lat < 70
  const crowded = whole.length > 190, paving = streetStyle(lat, lon, styleAt(lat, lon))
  let lakes
  const wet = (east, up) => {
    lakes ??= decodeGroundPolygons({ layers: { water: street.water } }).water
    const { x, y } = toUnits(east, up)
    return lakes.some(({ extent, rings }) => { const [u, v] = [x * extent / EXTENT, y * extent / EXTENT]; return withinRing(rings[0], u, v) && !rings.slice(1).some(ring => withinRing(ring, u, v)) })
  }
  const [hung, roads] = span ? sortRoads(street.transportation, span, toMetres, EXTENT) : [undefined, street.transportation]
  const laid = layStreets(mesh, roads, { groundAt, toMetres, extent: EXTENT, wide, buildings: solid, crowded, style: paving, carried, overWater, rounded: folded, wet, bridges, circles })
  addStreets(roads, mesh, groundAt, toMetres, crowded, american, laid, stations, carried)
  // Its own roads lie as high as the bridge.
  if (hung?.length) {
    const own = layStreets(mesh, hung, { groundAt: span.road, toMetres, extent: EXTENT, wide, buildings: [], crowded: false, style: paving, carried: () => true, rounded: folded })
    addStreets(hung, mesh, span.road, toMetres, false, american, own, [], () => true)
  }
  const things = tracks.length ? buildElevated(mesh, tracks, stations, { groundAt: carried ? (east, up) => carried(east, up) ? front.street(...onFront(east, up)) : groundAt(east, up) : groundAt, own: laid.own, steel: american,
    blocked(east, up) {
      const { x: px, y: py } = toUnits(east, up)
      return spotted.near(east, up).some(building => !(building.bottom > 3) && contains(building, px, py))
    } }) : []
  if (crowded) things.push(...furnish(mesh, laid, street.poi, { groundAt, toMetres, extent: EXTENT, style: paving }).solids)

  if (front) mesh.dropCliffs()

  const suburbBuildings = solid.map(({ key, parent, hasParts, survey, mapped, homes, rings, bounds, x: bx, y: by, seed, height, bottom, floor, roof, gable, kind, area }, i) =>
    ({ id: parent || hasParts ? undefined : key, measured: Boolean(survey), ...(mapped ? { mapped } : {}), ...(homes > 1 ? { homes } : {}), rings, bounds, x: bx, y: by, seed, height, bottom, floor, roof, gable, kind, area, color: BUILDING_COLORS[i % BUILDING_COLORS.length] }))
  const cells = Array.from({ length: GRID_SIZE * GRID_SIZE }, () => [])
  for (const building of suburbBuildings) {
    const [left, top, right, bottom] = building.bounds.map(value => gridIndex(value, EXTENT))
    for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) cells[j * GRID_SIZE + i].push(building)
  }
  // Cars, posts and railway decks are solid too, but only for the player: no tree or sign asks about them.
  const standing = things.map(({ ring, low, high }) => {
    const corners = ring.map(([east, up]) => toUnits(east, up))
    return { rings: [corners], bounds: footprintBounds(corners), floor: low, roof: high, bottom: low - groundAt(...ring[0]), thing: true }
  })
  const highest = standing.reduce((top, { roof }) => Math.max(top, roof), -Infinity)
  const nearRoad = makeRoadClearance(street.transportation, tile, ZOOM)
  const occupied = (px, py) => nearRoad(px, py) || cells[gridIndex(py, EXTENT) * GRID_SIZE + gridIndex(px, EXTENT)].some(building => contains(building, px, py))
  const metersPerUnit = MERCATOR_CIRCUMFERENCE / (TILES * EXTENT) * Math.cos(lat * Math.PI / 180)
  const woods = ground && street.landcover ? treeSites(street.landcover, tile, metersPerUnit, Math.min(340, Math.floor(maximum / 9)), occupied)
    .map(site => ({ ...site, ground: groundUv(site.x / EXTENT, site.y / EXTENT), yard: false })) : []
  const yards = !ground ? [] : suburbanYardTrees(suburbBuildings, tile, metersPerUnit, groundUv, occupied, woods, Math.min(180, Math.max(0, 380 - woods.length)))
  const { landcover, water } = decodeGroundPolygons({ layers: street })
  let tallest = 0
  for (const { height } of suburbBuildings) tallest = Math.max(tallest, height)
  const kinds = {}
  for (const { kind } of whole) kinds[kind] = (kinds[kind] ?? 0) + 1
  return {
    ...tile, circles, signs, cells: withThings(cells, standing, EXTENT), things: standing, suburbBuildings, kinds, lat, lon, wide, mesh: mesh.finish(wide), patches: mesh.finishPatches(), props: new Float32Array(mesh.props), cars: new Float32Array(mesh.cars), shrubs: ground ? mesh.yards.shrubs() : new Float32Array(0), top: mesh.top,
    maxRoof: suburbBuildings.reduce((top, { roof }) => Math.max(top, roof), highest),
    groundGrid: buildGroundGrid(groundUv).grid, groundGridSize: GROUND_GRID_SIZE,
    urbanProfile: { buildingCount: suburbBuildings.length, tallCount: suburbBuildings.filter(({ height }) => height >= 24).length, maxHeight: tallest,
      residentialCount: suburbBuildings.filter(({ height }) => height <= 12).length },
    northAmericanPaint: american, groundStreets: ground ? decodeGroundStreets(street.transportation, suburbBuildings.length, american) : [],
    groundLandcover: ground ? landcover : [], groundWater: street.water ? water : undefined, suburbTrees: woods.concat(yards),
  }
}

/** The grid of what is solid in a tile, with other cars, posts and decks in it than before. */
export function withThings(cells, things, extent) {
  const all = cells.map(list => list.filter(({ thing }) => !thing))
  for (const thing of things) {
    const [left, top, right, bottom] = thing.bounds.map(value => gridIndex(value, extent))
    for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) all[j * GRID_SIZE + i].push(thing)
  }
  return all
}

/**
 * A tile that is built again with refinements, without what the page has already. Copying thousands of
 * footprints to the page takes long enough to be felt. known: how many buildings the page knows of.
 */
export function onlyChanges(tile, known) {
  if (tile.suburbBuildings.length !== known) return tile
  const changes = []
  tile.suburbBuildings.forEach(({ measured, floor, roof, gable, height, kind }, index) => {
    if (measured) changes.push([index, { measured, floor, roof, gable, height, kind }])
  })
  return { mesh: tile.mesh, patches: tile.patches, props: tile.props, cars: tile.cars, things: tile.things, shrubs: tile.shrubs, signs: tile.signs, top: tile.top, maxRoof: tile.maxRoof, changes }
}
