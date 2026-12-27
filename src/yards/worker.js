import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { surveyTile } from '../city/overture.js'
import { findDriveways } from './driveways.js'
import { findSidewalks } from './sidewalks.js'
import { tidyFronts } from './tidy.js'
import { roofShift, yardMap } from './yard-map.js'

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

async function build({ photo, infrared, streets, bounds: [west, south, east, north], width, height }) {
  const metre = width / ((east - west) * 111195 * Math.cos((north + south) / 2 * Math.PI / 180))
  const layers = data => data?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(data))).layers : {}
  const tiles = []
  for (let y = Math.floor(rowOf(north)); y <= Math.floor(rowOf(south)); y++) {
    for (let x = Math.floor(columnOf(west)); x <= Math.floor(columnOf(east)); x++) tiles.push({ x, y })
  }
  const [image, near, maps] = await Promise.all([
    pixels(photo, width, height),
    fetch(infrared, { signal: AbortSignal.timeout(30000), credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(async response => response.ok ? pixels(await response.blob(), width, height) : undefined).catch(() => undefined),
    Promise.all(tiles.map(async ({ x, y }) => {
      const [street, survey] = await Promise.all([
        fetch(streets.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(12000) })
          .then(response => response.ok ? response.arrayBuffer() : undefined).catch(() => undefined),
        surveyTile('buildings', ZOOM, x, y),
      ])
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
    const place = extent => point => [(((x + point.x / extent) / TILES * 360 - 180) - west) / (east - west) * width,
      (north - latOf(y + point.y / extent)) / (north - south) * height]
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
  tidyFronts({ paved: map.paved, roads, width, height, metre }, homes)
  const { walks, verges } = findSidewalks({ image, paved: map.paved, streets: avenues, roads, roofs, width, height, metre })
  // Strips of grass in green, sidewalks over them in red.
  const verge = sheet()
  verge.lineWidth = SIDEWALK * metre
  verge.lineCap = 'butt'
  verge.fillStyle = '#0f0'
  verge.strokeStyle = '#f00'
  for (const shape of verges) {
    verge.beginPath()
    shape.forEach(([px, py], k) => k ? verge.lineTo(px, py) : verge.moveTo(px, py))
    verge.fill()
  }
  for (const walk of walks) {
    verge.beginPath()
    walk.forEach(([px, py], k) => k ? verge.lineTo(px, py) : verge.moveTo(px, py))
    verge.stroke()
  }
  const laid = verge.getImageData(0, 0, width, height).data
  for (let i = 0; i < map.paved.length; i++) {
    const sure = laid[i * 4 + 3] / 255
    if (sure && !roofs[i]) map.paved[i] = map.paved[i] * (1 - sure) + laid[i * 4] * sure
  }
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
    const yards = await build(data)
    self.postMessage({ yards }, [yards.soft.buffer, yards.hard.buffer, yards.paved.buffer])
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
