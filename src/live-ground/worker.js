import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { aerialMosaic, inPhotoArea } from '../aerial-tiles.js'
import earcut from 'earcut'
import { levelTile } from '../level-ground.js'
import {
  CELL, CELLS, COVER, REGION, blur, clamp, flatten, gridHeights, lightMap, mercatorTiles, mercatorX, mercatorY,
  degreeMetres, noise, reliefMap, smooth, treeRuns, useCells, FAR_CELL, TREE_CELL,
} from './recipe.js'
import { shapeTowns } from './plot-colours.js'
import { floraAt, loadFlora } from '../plants/climate.js'
import { plantedOn } from '../riverfront/planted.js'
import { mappedTrees } from '../plants/mapped-trees.js'
import { toneSatellite } from '../satellite.js'
import { findCrowns } from '../plants/photo-crowns.js'
import { gatherSites, plantTrees, streetRows } from '../plants/planting.js'
import { loadFront } from '../riverfront/front.js'
import { SPECIES, heightOf, kindOf } from '../plants/species.js'
import { ROAD_RADIUS, makeRoadClearance } from '../vegetation-sites.js'

// Builds one square of the living Earth away from the main thread.
const HEIGHT_ZOOM = 13
const MAP_ZOOM = 13
const PHOTO_ZOOM = 13
const FAR_HEIGHT_ZOOM = 11
const FAR_MAP_ZOOM = 9
const FAR_PHOTO_ZOOM = 10
const DETAIL_ZOOM = 14
const AERIAL_ZOOM = 14
const FAR_AERIAL_ZOOM = 11
const TREE_ZOOM = 16
const TREE_REACH = 1400
// Mapped trees are a bonus, never worth a long wait.
const MAPPED_LIMIT = 9000
// How far away water counts as close by, as a share of the square.
const SHORE = 22 / REGION
const ROADS = { motorway: 22, trunk: 16, primary: 12, secondary: 10, tertiary: 9, minor: 7.5, service: 6, track: 5 }
const URBAN = ['commercial', 'retail', 'industrial', 'railway', 'hospital', 'stadium', 'residential', 'university']

async function pooled(items, work, width = 8) {
  const results = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await work(items[index]).catch(() => undefined)
    }
  }))
  return results
}

async function download(url, type) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (response.status === 404 || response.status === 204) return undefined
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return await response[type]()
    } catch (error) {
      if (attempt === 2) throw error
      await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt))
    }
  }
}

const sheet = size => {
  const canvas = new OffscreenCanvas(size, size)
  return canvas.getContext('2d', { willReadFrequently: true })
}

async function loadHeights(place, template) {
  const zoom = place.far ? FAR_HEIGHT_ZOOM : HEIGHT_ZOOM
  const tiles = mercatorTiles(place, zoom, .02)
  const context = sheet(256)
  let missing = 0
  await pooled(tiles, async tile => {
    const blob = await download(template.replace('{z}', tile.zoom).replace('{x}', tile.column).replace('{y}', tile.y), 'blob').catch(() => undefined)
    if (!blob) {
      missing++
      return
    }
    const image = await createImageBitmap(blob, { colorSpaceConversion: 'none' })
    context.drawImage(image, 0, 0)
    image.close()
    const { data } = context.getImageData(0, 0, 256, 256)
    tile.heights = new Float32Array(65536)
    for (let i = 0; i < 65536; i++) tile.heights[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768
    levelTile(tile.heights, zoom, tile.x, tile.y)
  }, 10)
  // Even one would be a pit down to sea level. The square is asked for again a little later.
  if (missing) throw new Error(`${missing} of ${tiles.length} elevation tiles are missing.`)
  return gridHeights(place, tiles, zoom)
}

async function loadPhoto(place, template) {
  // Where aerial photographs lie on top, the satellite only gives the colour behind them. A quarter of the
  // tiles is enough for that, and the ground is there seconds earlier on the first drop.
  const zoom = place.far ? FAR_PHOTO_ZOOM : inPhotoArea(place.lat, place.lon) || CELL > 8 ? PHOTO_ZOOM - 1 : PHOTO_ZOOM
  const span = 180 / 2 ** zoom
  const tiles = []
  for (let y = Math.floor((90 - place.north) / span); y <= Math.floor((90 - place.south) / span); y++) {
    for (let x = Math.floor((place.west + 180) / span); x <= Math.floor((place.east + 180) / span); x++) tiles.push({ x, y })
  }
  const context = sheet(CELLS)
  context.imageSmoothingQuality = 'high'
  const across = CELLS / (place.east - place.west), down = CELLS / (place.north - place.south)
  const columns = 2 ** (zoom + 1)
  let missing = 0
  await pooled(tiles, async ({ x, y }) => {
    const blob = await download(template.replace('{z}', zoom).replace('{x}', ((x % columns) + columns) % columns).replace('{y}', y), 'blob').catch(() => undefined)
    if (!blob) {
      missing++
      return
    }
    const image = await createImageBitmap(blob)
    // Overlap each tile by a sliver, so that smoothing never leaves a pale seam.
    context.drawImage(image, (x * span - 180 - place.west) * across - .4, (place.north - 90 + y * span) * down - .4, span * across + .8, span * down + .8)
    image.close()
  }, 10)
  if (missing > tiles.length * .1) throw new Error(`${missing} of ${tiles.length} satellite tiles are missing.`)
  return toneSatellite(context.getImageData(0, 0, CELLS, CELLS).data)
}

const loadAerial = async (place, zoom) => inPhotoArea(place.lat, place.lon)
  ? aerialMosaic(place, zoom, CELLS, CELLS).catch(() => undefined) : undefined

/** The trees in the photograph around the player. Its pixels lie on one grid for the whole country. */
async function loadCrowns(place, spot) {
  if (!inPhotoArea(spot.lat, spot.lon)) return undefined
  const size = 1400, scale = 2 * TREE_REACH / size
  const down = scale / 111195, across = down / Math.cos(Math.round(spot.lat) * Math.PI / 180)
  const west = (Math.round(spot.lon / across) - size / 2) * across, north = (Math.round(spot.lat / down) + size / 2) * down
  const context = await aerialMosaic({ west, north, east: west + size * across, south: north - size * down }, TREE_ZOOM, size, size).catch(() => undefined)
  if (!context) return undefined
  const { crowns, leavesAt, colourAt } = findCrowns(context.getImageData(0, 0, size, size).data, size, scale)
  const { east, north: up } = degreeMetres(place.lat)
  const toU = x => (west + x * across - place.lon) * east / REGION + .5, toV = y => .5 - (north - y * down - place.lat) * up / REGION
  const x0 = toU(0), y0 = toV(0), wide = toU(1) - x0, high = toV(1) - y0
  return {
    crowns: crowns.map(({ x, y, radius, light, warm }) => ({ u: toU(x), v: toV(y), radius, light, warm })),
    leavesAt: (u, v) => leavesAt((u - x0) / wide, (v - y0) / high), colourAt: (u, v) => colourAt((u - x0) / wide, (v - y0) / high),
    photoBox: [x0, y0, toU(size), toV(size)],
  }
}

/** Moves trunks off roads and roofs, up to a few metres, and finds the streets that could have trees. */
function readStreets(place, detail, { cover, roofs, kinds }) {
  const n = 2 ** DETAIL_ZOOM, tiles = new Map()
  const west = mercatorX(place.west), wide = mercatorX(place.east) - west
  const streets = []
  const pixel = (x, y) => (clamp(Math.floor(y / REGION * COVER), 0, COVER - 1) * COVER + clamp(Math.floor(x / REGION * COVER), 0, COVER - 1)) * 4
  for (const tile of detail) {
    const layer = tile?.layers.transportation
    if (!layer) continue
    tiles.set(tile.x * n + tile.y, { tile, onRoad: makeRoadClearance(layer, { x: tile.x, y: tile.y, extent: 4096 }, DETAIL_ZOOM) })
    const at = projector(place, tile, layer.extent)
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i), { class: kind, brunnel } = feature.properties
      if (feature.type !== 2 || brunnel || !['minor', 'tertiary', 'secondary'].includes(kind)) continue
      for (const line of feature.loadGeometry()) {
        const points = line.map(({ x, y }) => [at.x(x) * REGION, at.y(y) * REGION])
        if (kinds[pixel(...points[0]) + 1] > 80) streets.push({ points, half: ROAD_RADIUS[kind], seed: noise(tile.x * 4096 + line[0].x, tile.y * 4096 + line[0].y) })
      }
    }
  }
  const blocked = (u, v, mapped) => {
    const at = pixel(u * REGION, v * REGION)
    // The map puts trees in paved squares and close to walls, and is right.
    if (!mapped && (roofs[at] > 90 || cover[at] > 100)) return true
    const x = (west + u * wide) * n, y = mercatorY(place.north - v * (place.north - place.south)) * n
    const found = tiles.get(Math.floor(x) * n + Math.floor(y))
    return found ? found.onRoad(x % 1 * 4096, y % 1 * 4096) : false
  }
  return {
    streets,
    settle(site) {
      if (!blocked(site.u, site.v, site.mapped)) return site
      for (const step of site.mapped ? [1.5, 3] : [2, 4, 6]) {
        for (let turn = 0; turn < 8; turn++) {
          const u = site.u + Math.cos(turn * Math.PI / 4) * step / REGION, v = site.v + Math.sin(turn * Math.PI / 4) * step / REGION
          if (!blocked(u, v, site.mapped)) return { ...site, u, v }
        }
      }
      return undefined
    },
  }
}

const loadMaps = (place, template, zoom, tiles = mercatorTiles(place, zoom)) => pooled(tiles, async tile => {
  const data = await download(template.replace('{z}', zoom).replace('{x}', tile.column).replace('{y}', tile.y), 'arrayBuffer')
  return data?.byteLength ? { ...tile, layers: new VectorTile(new PbfReader(data)).layers } : undefined
})

/** Turn tile units into fractions of the region, east and south from its north-west corner. */
function projector(place, tile, extent) {
  const n = 2 ** tile.zoom
  const west = mercatorX(place.west), wide = mercatorX(place.east) - west
  const latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI
  return {
    x: x => ((tile.x + x / extent) / n - west) / wide,
    y: y => (place.north - latOf(tile.y + y / extent)) / (place.north - place.south),
  }
}

function trace(context, place, tile, layer, feature, closed) {
  context.beginPath()
  follow(context, projector(place, tile, layer.extent), feature, closed)
}

function follow(context, at, feature, closed) {
  for (const line of feature.loadGeometry()) {
    line.forEach((point, i) => {
      const x = at.x(point.x) * COVER, y = at.y(point.y) * COVER
      if (i) context.lineTo(x, y)
      else context.moveTo(x, y)
    })
    if (closed) context.closePath()
  }
}

/** Water, roads and open grass in one sheet; woods, town and fields in another. */
function drawMaps(place, maps, detail) {
  const cover = sheet(COVER), kinds = sheet(COVER)
  for (const context of [cover, kinds]) {
    context.fillStyle = '#000'
    context.fillRect(0, 0, COVER, COVER)
    context.globalCompositeOperation = 'lighten'
    context.lineCap = context.lineJoin = 'round'
  }
  const fill = (context, colour, ...rest) => {
    context.fillStyle = colour
    trace(context, ...rest, true)
    context.fill('evenodd')
  }
  const perPixel = place.width / COVER
  for (const tile of maps) {
    if (!tile) continue
    const each = (name, draw) => {
      const layer = tile.layers[name]
      for (let i = 0; i < (layer?.length ?? 0); i++) {
        const feature = layer.feature(i)
        draw(feature, feature.properties, layer)
      }
    }
    each('landuse', (feature, tags, layer) => {
      if (feature.type !== 3) return
      if (tags.class === 'residential') fill(kinds, '#006000', place, tile, layer, feature)
      else if (URBAN.includes(tags.class)) fill(kinds, '#0f0', place, tile, layer, feature)
      if (['cemetery', 'pitch', 'school'].includes(tags.class)) fill(cover, '#0000a0', place, tile, layer, feature)
    })
    each('landcover', (feature, tags, layer) => {
      if (feature.type !== 3) return
      if (tags.class === 'wood') fill(kinds, '#f00', place, tile, layer, feature)
      if (tags.class === 'farmland') fill(kinds, '#00f', place, tile, layer, feature)
      if (tags.class === 'grass' && tags.subclass !== 'scrub' && tags.subclass !== 'heath') fill(cover, '#0000e0', place, tile, layer, feature)
    })
    each('water', (feature, tags, layer) => {
      if (feature.type === 3 && !tags.intermittent && tags.brunnel !== 'tunnel') fill(cover, '#f00', place, tile, layer, feature)
    })
    each('waterway', (feature, tags, layer) => {
      if (feature.type !== 2 || tags.intermittent || tags.brunnel === 'tunnel') return
      if (place.far && tags.class !== 'river') return
      cover.strokeStyle = place.far ? '#a00000' : '#f00'
      cover.lineWidth = place.far ? 1 : tags.class === 'river' ? 3 : 1.2
      trace(cover, place, tile, layer, feature)
      cover.stroke()
    })
    const streets = new Map()
    each('transportation', (feature, tags, layer) => {
      const width = ROADS[tags.class]
      if (place.far || feature.type !== 2 || !width || ['tunnel', 'bridge'].includes(tags.brunnel)) return
      const dirt = tags.class === 'track' || tags.surface === 'unpaved'
      // Thousands of short streets stroke far faster as a few long paths.
      const style = `${dirt ? '#005000' : '#0f0'} ${Math.max(1.5, width / perPixel)}`
      const path = streets.get(style) ?? new Path2D()
      streets.set(style, path)
      follow(path, projector(place, tile, layer.extent), feature)
    })
    for (const [style, path] of streets) {
      ;[cover.strokeStyle, cover.lineWidth] = style.split(' ')
      cover.stroke(path)
    }
    each('building', (feature, _, layer) => {
      if (feature.type === 3) fill(kinds, '#0f0', place, tile, layer, feature)
    })
  }
  // Roofs block trees. Only the middle has separate buildings, and further out whole blocks do.
  const roofs = sheet(COVER)
  roofs.fillStyle = '#f00'
  for (const tile of [...maps, ...detail]) {
    const layer = tile?.layers.building
    if (!layer) continue
    const at = projector(place, tile, layer.extent)
    roofs.beginPath()
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i)
      if (feature.type === 3) follow(roofs, at, feature, true)
    }
    // Squares and other paving for people on foot, where only mapped trees stand.
    const paving = tile.layers.transportation
    const over = paving && projector(place, tile, paving.extent)
    for (let i = 0; i < (paving?.length ?? 0); i++) {
      const feature = paving.feature(i)
      if (feature.type === 3) follow(roofs, over, feature, true)
    }
    roofs.fill()
  }
  const read = context => context.getImageData(0, 0, COVER, COVER).data
  return { cover: read(cover), kinds: read(kinds), roofs: read(roofs) }
}

const inside = (ring, x, y) => {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd
  }
  return odd
}

// Squares along one side of the ground that hold the plain blocks.
const BLOCK_SQUARES = 8
/** Plain blocks for the city beyond the detailed streets, so the skyline does not stop. */
function buildBlocks(place, maps, detail, heights, front) {
  // A riverfront draws some buildings itself, at any distance.
  const drawn = (front?.replaced ?? []).map(({ at: [x, y] }) => {
    const [lat, lon] = front.place(x, y)
    return [(lon - place.west) / (place.east - place.west), (place.north - lat) / (place.north - place.south)]
  })
  // Learn how tall this town is from its detailed middle.
  let area = 0, tall = 0
  for (const tile of detail) {
    const layer = tile?.layers.building
    for (let i = 0; i < (layer?.length ?? 0); i += 3) {
      const feature = layer.feature(i)
      const height = Number(feature.properties.render_height) || 6
      if (feature.type !== 3 || height > 60) continue
      const rings = feature.loadGeometry()
      let count = 0
      for (const ring of rings) count += Math.abs(ringArea(ring))
      area += count
      tall += count * height
    }
  }
  const typical = clamp(area ? tall / area : 9, 5, 26)
  const vertices = []
  // By square kilometres, so that only the squares in view need drawing.
  const squares = Array.from({ length: BLOCK_SQUARES ** 2 }, () => ({ indices: [], low: Infinity, high: -Infinity, reach: 0 }))
  for (const tile of maps) {
    const layer = tile?.layers.building
    if (!layer) continue
    const at = projector(place, tile, layer.extent)
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i)
      if (feature.type !== 3) continue
      for (const polygon of classifyRings(feature.loadGeometry())) {
        if (vertices.length > 9e6) return pack()
        const rings = polygon.map(ring => ring.slice(0, -1).map(({ x, y }) => [at.x(x), at.y(y)])).filter(ring => ring.length > 2)
        if (!rings.length) continue
        const [first] = rings
        let u = 0, v = 0
        for (const [x, y] of first) {
          u += x / first.length
          v += y / first.length
        }
        if (u <= .02 || v <= .02 || u >= .98 || v >= .98) continue
        if (drawn.some(([x, y]) => Math.hypot(x - u, y - v) < 150 / REGION && inside(first, x, y))) continue
        const size = Math.sqrt(Math.abs(ringArea(first.map(([x, y]) => ({ x, y }))))) * REGION
        // On a coarse ground, houses too small to make out from here only cost memory.
        if (CELL > 8 && size < 22 && Math.hypot(u - .5, v - .5) > .12 && !(feature.properties.render_height > 20)) continue
        const seed = noise(Math.round((place.lon + u) * 1e5), Math.round((place.lat + v) * 1e5))
        const outside = 1 - .55 * smooth(.16, .5, Math.hypot(u - .5, v - .5))
        const height = Number(feature.properties.render_height) || typical * outside * (.72 + seed * .56) * (size < 14 ? .75 : 1)
        const ground = heights[Math.floor(v * CELLS) * CELLS + Math.floor(u * CELLS)]
        block(rings, ground, height, u, v, seed)
      }
    }
  }
  return pack()

  function block(rings, ground, height, u, v, seed) {
    const square = squares[Math.floor(v * BLOCK_SQUARES) * BLOCK_SQUARES + Math.floor(u * BLOCK_SQUARES)], { indices } = square
    square.low = Math.min(square.low, ground - 3)
    square.high = Math.max(square.high, ground + height)
    for (const [x, y] of rings[0]) square.reach = Math.max(square.reach, Math.abs(x - u), Math.abs(y - v))
    const push = (x, y, z, along, kind) => {
      vertices.push((x - .5) * REGION, (.5 - y) * REGION, z, along, kind, u, v, seed)
      return vertices.length / 8 - 1
    }
    const flat = [], holes = []
    const start = vertices.length / 8
    rings.forEach((ring, index) => {
      if (index) holes.push(flat.length / 2)
      for (const [x, y] of ring) {
        flat.push(x, y)
        push(x, y, ground + height, 0, -1)
      }
    })
    for (const index of earcut(flat, holes)) indices.push(start + index)
    for (const ring of rings) {
      let along = 0
      ring.forEach(([x, y], i) => {
        const [nx, ny] = ring[(i + 1) % ring.length]
        const length = Math.hypot(nx - x, ny - y) * REGION
        const a = push(x, y, ground - 3, along, -3)
        push(nx, ny, ground - 3, along + length, -3)
        push(nx, ny, ground + height, along + length, height)
        push(x, y, ground + height, along, height)
        indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
        along += length
      })
    }
  }

  function pack() {
    const total = squares.reduce((sum, square) => sum + square.indices.length, 0)
    if (!total) return undefined
    const all = new Uint32Array(total), runs = []
    let offset = 0
    squares.forEach(({ indices, low, high, reach }, i) => {
      if (!indices.length) return
      all.set(indices, offset)
      runs.push({ column: i % BLOCK_SQUARES, row: Math.floor(i / BLOCK_SQUARES), offset, count: indices.length, low, high, reach: reach * REGION })
      offset += indices.length
    })
    return { vertices: new Float32Array(vertices), indices: all, runs, squares: BLOCK_SQUARES }
  }
}

function ringArea(ring) {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j].x - ring[i].x) * (ring[i].y + ring[j].y)
  return sum / 2
}

/** The wider country around the square: relief, colour, shadow and water, without trees. */
async function buildFar({ place, urls }) {
  const [aerial, heights, photo, maps] = await Promise.all([loadAerial(place, FAR_AERIAL_ZOOM), loadHeights(place, urls.heights), loadPhoto(place, urls.photo), loadMaps(place, urls.maps, FAR_MAP_ZOOM)])
  const { cover } = drawMaps(place, maps, [])
  const calm = new Float32Array(CELLS * CELLS)
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) calm[j * CELLS + i] = cover[(Math.floor(j * COVER / CELLS) * COVER + Math.floor(i * COVER / CELLS)) * 4] / 255
  }
  flatten(place, photo, heights)
  for (let i = 0; i < cover.length; i += 4) cover[i + 3] = 255
  return finish(place, heights, { trees: new Uint16Array(0), farTrees: new Uint16Array(0) },
    reliefMap(place, heights, calm), lightMap(place, heights, new Float32Array(CELLS * CELLS)), cover, photo, aerial)
}

function bytesOf(context) {
  const { width, height } = context.canvas
  return { size: width, data: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer) }
}

function finish(place, heights, plants, relief, light, cover, colour, aerial) {
  let low = Infinity, high = -Infinity
  for (const height of heights) {
    if (height < low) low = height
    if (height > high) high = height
  }
  const heightStep = Math.max(.02, (high - low) / 65000)
  const levels = new Uint16Array(heights.length)
  const metres = new Float32Array(heights.length)
  for (let i = 0; i < levels.length; i++) {
    levels[i] = Math.round((heights[i] - low) / heightStep)
    metres[i] = low + levels[i] * heightStep
  }
  return {
    place: { ...place, minHeight: low, heightStep }, levels, metres, ...plants,
    treeRuns: treeRuns(plants.trees, place.width, place.height, TREE_CELL), farRuns: treeRuns(plants.farTrees, place.width, place.height, FAR_CELL),
    sheets: { relief: { size: CELLS, data: relief }, light: { size: CELLS, data: light }, cover: { size: COVER, data: cover }, colour: { size: CELLS, data: colour },
      ...(aerial && { airWide: bytesOf(aerial) }) },
  }
}

/** Behind river walls the real streets bring their own ground. What lies under them must stay out of sight. */
function lowerBanks(front, place, heights, cover) {
  const [x0, y0, wide, high] = front.area
  const across = (place.east - place.west) * front.metres.east, down = (place.north - place.south) * front.metres.north
  const west = (place.west - front.lon) * front.metres.east, north = (place.north - front.lat) * front.metres.north
  const each = (size, visit) => {
    const row = y => clamp(Math.round((north - y) / down * size), 0, size), column = x => clamp(Math.round((x - west) / across * size), 0, size)
    for (let j = row(y0 + high); j < row(y0); j++) for (let i = column(x0); i < column(x0 + wide); i++) visit(j * size + i, west + (i + .5) / size * across, north - (j + .5) / size * down)
  }
  each(CELLS, (at, x, y) => { heights[at] = front.terrain(x, y, heights[at]) })
  each(COVER, (at, x, y) => {
    if (front.wet(x, y)) cover.set([255, 0, 0], at * 4)
  })
}

async function build({ place, spot, urls, budget }) {
  const middle = { zoom: DETAIL_ZOOM, tiles: [] }
  const n = 2 ** DETAIL_ZOOM
  const cx = Math.floor(mercatorX(place.lon) * n), cy = Math.floor(mercatorY(place.lat) * n)
  for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) middle.tiles.push({ x, y, column: ((x % n) + n) % n, zoom: DETAIL_ZOOM })
  const [aerial, photographed, mapped, cells, heights, photo, maps, detail] = await Promise.all([
    loadAerial(place, AERIAL_ZOOM), loadCrowns(place, spot),
    Promise.race([mappedTrees(spot, TREE_REACH), new Promise(resolve => setTimeout(resolve, MAPPED_LIMIT, []))]), loadFlora(urls.flora),
    loadHeights(place, urls.heights), loadPhoto(place, urls.photo),
    loadMaps(place, urls.maps, MAP_ZOOM), loadMaps(place, urls.maps, DETAIL_ZOOM, middle.tiles),
  ])
  const { cover, kinds, roofs } = drawMaps(place, maps, detail)
  const front = await loadFront(urls.front)
  if (front) {
    lowerBanks(front, place, heights, cover)
    for (const [x, y, height] of plantedOn(front)) {
      const [lat, lon] = front.place(x, y)
      mapped.push({ lat, lon, height })
    }
  }
  const coverAt = (u, v) => (Math.min(COVER - 1, Math.floor(v * COVER)) * COVER + Math.min(COVER - 1, Math.floor(u * COVER))) * 4

  const calm = new Float32Array(CELLS * CELLS)
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const at = coverAt((i + .5) / CELLS, (j + .5) / CELLS)
      calm[j * CELLS + i] = Math.max(cover[at] / 255, kinds[at + 1] / 255)
    }
  }
  flatten(place, photo, heights)
  const relief = reliefMap(place, heights, calm)
  const bare = lightMap(place, heights, new Float32Array(CELLS * CELLS))

  const blocked = (u, v, at) => {
    if (cover[at] > 60 || cover[at + 1] > 100 || roofs[at] + roofs[at + 4] + roofs[Math.max(0, at - 4)] > 40) return true
    // Nothing grows on a breakwater or a pier: water on both sides, close by.
    const wet = (east, south) => cover[coverAt(clamp(u + east * SHORE, 0, 1), clamp(v + south * SHORE, 0, 1))] > 60
    return wet(-1, 0) && wet(1, 0) || wet(0, -1) && wet(0, 1)
  }
  // Trees that are known to stand somewhere do not have to ask whether they may.
  const sample = (u, v, known) => {
    const at = coverAt(u, v)
    if (!known && blocked(u, v, at)) return undefined
    const x = Math.min(CELLS - 1, Math.floor(u * CELLS)), y = Math.min(CELLS - 1, Math.floor(v * CELLS))
    const cell = y * CELLS + x
    const right = Math.min(CELLS - 1, x + 1), below = Math.min(CELLS - 1, y + 1)
    const height = heights[cell]
    return {
      red: photo[cell * 4], green: photo[cell * 4 + 1], blue: photo[cell * 4 + 2],
      wood: kinds[at] / 255, urban: kinds[at + 1] / 255, farm: kinds[at + 2] / 255, grass: cover[at + 2] / 255,
      height, steep: Math.hypot(heights[y * CELLS + right] - height, heights[below * CELLS + x] - height) / CELL,
      sun: bare[cell * 4] / 255,
    }
  }
  const metres = degreeMetres(place.lat)
  const { streets, settle } = readStreets(place, detail, { cover, roofs, kinds })
  const sites = gatherSites({ settle, crowns: photographed?.crowns, rows: photographed ? [] : streetRows(streets),
    mapped: mapped.map(({ lat, lon, ...tree }) => ({ ...tree, u: (lon - place.lon) * metres.east / REGION + .5, v: .5 - (lat - place.lat) * metres.north / REGION })) })
  const { trees, farTrees } = plantTrees(place, sample, budget, { ...photographed, sites, cells })

  // The shade under the trees, from where they really stand.
  const canopy = new Float32Array(CELLS * CELLS)
  for (let i = 0; i < trees.length; i += 4) {
    const size = heightOf(trees[i + 2]) * Math.min(1.1, SPECIES[kindOf(trees[i + 3])].spread * 1.15)
    const x = clamp(Math.floor((trees[i] / 65535) * CELLS + size * .05), 0, CELLS - 1), y = clamp(Math.floor((trees[i + 1] / 65535) * CELLS - size * .02), 0, CELLS - 1)
    canopy[y * CELLS + x] += size * size * .0042
  }
  for (let i = 0; i < canopy.length; i++) canopy[i] = Math.min(1, canopy[i])
  const light = lightMap(place, heights, blur(canopy, CELLS, 1))
  const blocks = buildBlocks(place, maps, detail, heights, front)

  // Last, since the trees still ask the real picture what grows where.
  if (!aerial) shapeTowns(photo, { cover, kinds, roofs }, CELLS, COVER)

  // Alpha says how built-up the ground is, so town ground can look paved.
  for (let i = 0; i < cover.length; i += 4) cover[i + 3] = 255 - kinds[i + 1]
  return finish({ ...place, groundCover: floraAt(cells, spot.lat, spot.lon).cover }, heights, { trees, farTrees, blocks }, relief, light, cover, photo, aerial)
}

self.onmessage = async ({ data }) => {
  try {
    const started = performance.now()
    if (data.cells) useCells(data.cells)
    const result = await (data.place.far ? buildFar : build)(data)
    result.seconds = (performance.now() - started) / 1000
    const transfer = [result.levels, result.metres, result.trees, result.farTrees, result.treeRuns, result.farRuns, ...Object.values(result.sheets).filter(({ data: bytes }) => bytes).map(({ data: bytes }) => bytes),
      ...(result.blocks ? [result.blocks.vertices, result.blocks.indices] : [])].map(array => array.buffer)
    self.postMessage({ id: data.id, result }, transfer)
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message })
  }
}
