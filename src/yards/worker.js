import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { surveyTile } from '../city/overture.js'
import { SATELLITE_URL, toneSatellite } from '../satellite.js'
import { findDriveways } from './driveways.js'
import { ORDER, groundOf, lay, mappedYards, pathWidth } from './mapped.js'
import { fillShapes } from './outline.js'
import { findSidewalks } from './sidewalks.js'
import { calmLawns, layOut } from './plan.js'
import { blur } from '../live-ground/recipe.js'
import { GROUND, roofShift, yardMap } from './yard-map.js'

// Turns the aerial photograph of a neighbourhood into its yards, away from the main thread.
const ZOOM = 14
const TILES = 2 ** ZOOM
const ROADS = { motorway: 11, trunk: 10, primary: 10, secondary: 9, tertiary: 8, minor: 6.5, service: 4 }
// Streets that may have a sidewalk, and how wide it is.
const WALKED = ['secondary', 'tertiary', 'minor']
const SIDEWALK = 1.4
const HOME_AREA = [55, 900]

const rowOf = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * TILES
const columnOf = lon => (lon + 180) / 360 * TILES
const latOf = row => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / TILES))) * 180 / Math.PI

const pixels = async (blob, width, height) => {
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none' })
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0, width, height)
  image.close()
  return context.getImageData(0, 0, width, height).data
}

const tilesOver = ([west, south, east, north]) => {
  const tiles = []
  for (let y = Math.floor(rowOf(north)); y <= Math.floor(rowOf(south)); y++) {
    for (let x = Math.floor(columnOf(west)); x <= Math.floor(columnOf(east)); x++) tiles.push({ x, y })
  }
  return tiles
}
const layers = data => data?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(data))).layers : {}
const streetTile = (streets, { x, y }) => fetch(streets.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(12000) })
  .then(response => response.ok ? response.arrayBuffer() : undefined).catch(() => undefined)
/** Turns the points of a tile into pixels of the picture. */
const placer = ({ x, y }, [west, south, east, north], width, height) => extent => point => [
  (((x + point.x / extent) / TILES * 360 - 180) - west) / (east - west) * width, (north - latOf(y + point.y / extent)) / (north - south) * height]

/** The broad colour of the satellite picture, as a function of the place in the picture. The live ground has loaded these tiles too. */
async function satelliteTint([west, south, east, north]) {
  const size = 64, zoom = 13, span = 180 / 2 ** zoom
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  context.fillStyle = '#6a6c58'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingQuality = 'high'
  const jobs = []
  for (let y = Math.floor((90 - north) / span); y <= Math.floor((90 - south) / span); y++) {
    for (let x = Math.floor((west + 180) / span); x <= Math.floor((east + 180) / span); x++) {
      jobs.push(fetch(SATELLITE_URL.replace('{z}', zoom).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(12000) }).then(async response => {
        const image = await createImageBitmap(await response.blob())
        const across = size / (east - west), down = size / (north - south)
        context.drawImage(image, (x * span - 180 - west) * across, (north - 90 + y * span) * down, span * across + .1, span * down + .1)
        image.close()
      }).catch(() => undefined))
    }
  }
  await Promise.all(jobs)
  const data = toneSatellite(context.getImageData(0, 0, size, size).data)
  const parts = [0, 1, 2].map(k => blur(Float32Array.from({ length: size * size }, (_, i) => data[i * 4 + k]), size, 1))
  return (u, v) => {
    const x = Math.min(size - 1.001, Math.max(0, u * size - .5)), y = Math.min(size - 1.001, Math.max(0, v * size - .5))
    const i = (y | 0) * size + (x | 0), fx = x % 1, fy = y % 1
    return parts.map(part => (part[i] * (1 - fx) + part[i + 1] * fx) * (1 - fy) + (part[i + size] * (1 - fx) + part[i + size + 1] * fx) * fy)
  }
}

/** Where no free photograph exists: the same maps, from the street map alone. */
async function buildMapped({ streets, bounds, width, height }) {
  const [west, south, east, north] = bounds
  const metre = width / ((east - west) * 111195 * Math.cos((north + south) / 2 * Math.PI / 180))
  const [tint, maps] = await Promise.all([satelliteTint(bounds),
    Promise.all(tilesOver(bounds).map(async tile => ({ ...tile, street: layers(await streetTile(streets, tile)) })))])
  if (!maps.some(({ street }) => street.transportation || street.building)) return undefined
  const started = performance.now()
  const filled = Object.fromEntries(ORDER.map(name => [name, new Path2D()])), stroked = new Map(), lakes = new Path2D()
  const stroke = (name, wide) => {
    const key = `${name} ${wide}`
    if (!stroked.has(key)) stroked.set(key, new Path2D())
    return stroked.get(key)
  }
  for (const tile of maps) {
    const place = placer(tile, bounds, width, height)
    const follow = (path, feature, at, closed) => {
      for (const line of feature.loadGeometry()) {
        line.forEach((point, k) => path[k ? 'lineTo' : 'moveTo'](...at(point)))
        if (closed) path.closePath()
      }
    }
    const each = (name, draw) => {
      const layer = tile.street[name], at = layer && place(layer.extent)
      for (let i = 0; i < (layer?.length ?? 0); i++) draw(layer.feature(i), at)
    }
    for (const name of ['landuse', 'landcover']) {
      each(name, (feature, at) => {
        const ground = feature.type === 3 && groundOf(name, feature.properties)
        if (ground) follow(filled[ground], feature, at, true)
      })
    }
    each('water', (feature, at) => { if (feature.type === 3 && feature.properties.brunnel !== 'tunnel') follow(lakes, feature, at, true) })
    each('building', (feature, at) => { if (feature.type === 3) follow(filled.roof, feature, at, true) })
    each('transportation', (feature, at) => {
      const tags = feature.properties
      if (tags.brunnel === 'tunnel') return
      if (feature.type === 3) {
        const ground = groundOf('transportation', tags)
        if (ground) follow(filled[ground], feature, at, true)
      } else if (feature.type === 2) {
        const road = ROADS[tags.class], path = pathWidth(tags)
        if (road) follow(stroke('road', road), feature, at)
        if (road > 5 && road < 11 && !tags.brunnel) follow(stroke('walk', road + 5), feature, at)
        if (path) follow(stroke('path', path), feature, at)
      }
    })
  }
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  context.lineCap = context.lineJoin = 'round'
  const read = () => context.getImageData(0, 0, width, height).data
  const sheets = { ground: new Uint8Array(width * height), edges: new Uint8Array(width * height) }
  let built
  for (const name of ORDER) {
    context.clearRect(0, 0, width, height)
    // Shapes that overlap at the edge of two tiles must not cancel out, and holes run the other way round.
    context.fill(filled[name], 'nonzero')
    for (const [key, path] of stroked) {
      const [kind, wide] = key.split(' ')
      if (kind !== name) continue
      context.lineWidth = Math.max(1, wide * metre)
      context.stroke(path)
    }
    const drawn = read()
    if (name === 'roof') built = Uint8Array.from({ length: width * height }, (_, i) => drawn[i * 4 + 3] > 127 ? 1 : 0)
    lay(name, drawn, sheets)
  }
  context.clearRect(0, 0, width, height)
  context.fill(lakes, 'nonzero')
  const wet = read(), water = Uint8Array.from({ length: width * height }, (_, i) => wet[i * 4 + 3] > 127 ? 1 : 0)
  return { width, height, ...mappedYards({ ...sheets, built, water, tint, width, height, metre }), homes: [], seconds: (performance.now() - started) / 1000 }
}

async function build({ photo, infrared, streets, bounds, width, height }) {
  const [west, south, east, north] = bounds
  const metre = width / ((east - west) * 111195 * Math.cos((north + south) / 2 * Math.PI / 180))
  const [image, near, maps] = await Promise.all([
    pixels(photo, width, height),
    infrared && fetch(infrared, { signal: AbortSignal.timeout(30000), credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(async response => response.ok ? pixels(await response.blob(), width, height) : undefined).catch(() => undefined),
    Promise.all(tilesOver(bounds).map(async ({ x, y }) => {
      const [street, survey] = await Promise.all([streetTile(streets, { x, y }), surveyTile('buildings', ZOOM, x, y)])
      return { x, y, street: layers(street), survey: layers(survey) }
    })),
  ])
  const started = performance.now()
  const sheet = () => {
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    context.lineCap = context.lineJoin = 'round'
    return context
  }
  const roofSheet = sheet(), roadSheet = sheet()
  const homes = [], rings = [], large = [], avenues = []
  for (const { x, y, street, survey } of maps) {
    const place = placer({ x, y }, bounds, width, height)
    const buildings = survey.building ?? street.building
    // Eaves hang over the walls, and footprints are never quite where the photograph has them.
    roofSheet.lineWidth = metre * 1.3
    for (let i = 0; i < (buildings?.length ?? 0); i++) {
      const feature = buildings.feature(i)
      if (feature.type !== 3) continue
      const at = place(buildings.extent)
      for (const polygon of classifyRings(feature.loadGeometry())) {
        const ring = polygon[0].slice(0, -1).map(at)
        if (ring.length < 3 || ring.every(([px, py]) => px < 0 || py < 0 || px > width || py > height)) continue
        rings.push(ring)
        let area = 0
        for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) area += ring[j][0] * ring[k][1] - ring[k][0] * ring[j][1]
        area = Math.abs(area / 2) / metre ** 2
        const id = feature.properties.id ?? String(feature.id ?? i)
        const middle = [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length]
        if (area > HOME_AREA[1]) large.push(ring)
        if (area > HOME_AREA[0] && area < HOME_AREA[1]) homes.push({ id, ring, middle })
      }
    }
    const roads = street.transportation
    for (let i = 0; i < (roads?.length ?? 0); i++) {
      const feature = roads.feature(i), size = ROADS[feature.properties.class]
      if (feature.type !== 2 || !size || feature.properties.brunnel === 'tunnel' || /driveway|parking/.test(feature.properties.service ?? '')) continue
      const at = place(roads.extent)
      roadSheet.lineWidth = size * metre
      roadSheet.beginPath()
      for (const line of feature.loadGeometry()) {
        const points = line.map(at)
        points.forEach(([px, py], k) => k ? roadSheet.lineTo(px, py) : roadSheet.moveTo(px, py))
        if (WALKED.includes(feature.properties.class)) avenues.push({ points, width: size })
      }
      roadSheet.stroke()
    }
  }
  const flag = context => {
    const { data } = context.getImageData(0, 0, width, height), result = new Uint8Array(width * height)
    for (let i = 0; i < result.length; i++) result[i] = data[i * 4 + 3] > 127 ? 1 : 0
    return result
  }
  const single = near && Uint8Array.from({ length: width * height }, (_, i) => near[i * 4])
  for (const ring of rings) {
    const [east_, south_] = roofShift(ring, { image, infrared: single, width, height, metre })
    for (const [dx, dy] of [[0, 0], [east_, south_]]) {
      roofSheet.beginPath()
      ring.forEach(([px, py], k) => k ? roofSheet.lineTo(px + dx, py + dy) : roofSheet.moveTo(px + dx, py + dy))
      roofSheet.closePath()
      roofSheet.fill()
      roofSheet.stroke()
    }
  }
  const roofs = flag(roofSheet), roads = flag(roadSheet)
  // Beside a school or a shop a wide paved block is a car park.
  const homely = new Uint8Array(width * height).fill(1), around = 45 * metre
  for (const ring of large) {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y)
    const from = Math.max(0, Math.floor(Math.min(...xs) - around)), to = Math.min(width, Math.ceil(Math.max(...xs) + around))
    for (let y = Math.max(0, Math.floor(Math.min(...ys) - around)); y < Math.min(height, Math.max(...ys) + around); y++) homely.fill(0, y * width + from, y * width + Math.max(from, to))
  }
  const map = yardMap({ image, infrared: single, roofs, roads, homely, width, height, metre })
  const drives = findDriveways({ ...map, roads, metre }, homes)
  const { walks, verges } = findSidewalks({ image, paved: map.paved, streets: avenues, roads, roofs, width, height, metre })
  fillShapes(verges, width, height).forEach((sure, i) => { if (sure && !roofs[i]) map.paved[i] *= 1 - sure })
  const { lots } = layOut({ paved: map.paved, hard: map.hard, roads, width, height, metre }, homes, drives, walks, SIDEWALK)
  calmLawns({ ...map, metre }, lots, GROUND)
  const spot = ([px, py]) => ({ lat: north - py / height * (north - south), lon: west + px / width * (east - west) })
  return {
    width, height, soft: map.soft, hard: map.hard, paved: map.paved, ...self.name === 'debug' ? { kind: map.kind } : {},
    homes: homes.map(({ id, middle }) => {
      const drive = drives.get(id)
      return { id, ...spot(middle), driveway: drive && { side: drive.side, along: drive.along, width: drive.width, ...spot(drive.point) } }
    }),
    seconds: (performance.now() - started) / 1000,
  }
}

self.onmessage = async ({ data }) => {
  try {
    const yards = await (data.photo ? build : buildMapped)(data)
    if (!yards) throw new Error('Nothing is mapped here.')
    self.postMessage({ yards }, [yards.soft.buffer, yards.hard.buffer, yards.paved.buffer])
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
