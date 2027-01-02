// Car parks: the bays along the lanes that the map calls parking aisles, and which of them had a car in the photograph. The flat cars are painted
// over there, and real ones stand in their place.
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { CARS, parkedCar, pickCar } from '../src/cars/parking.js'
import { fillRings, fillShapes } from '../src/yards/outline.js'
import { groundAt } from './paths.js'
import { Skin } from './skin.js'
import { spread } from '../src/yards/spread.js'

// Metres: a bay, and how far from the middle of its lane it begins.
const WIDE = 2.7, DEEP = 5.3, AWAY = 3.5, LANE = 1.6
const ROADS = { motorway: 13, trunk: 11, primary: 12, secondary: 10, tertiary: 9, minor: 7.5, service: 4 }
// How many bays side by side make a row, how full a lane has to be that the map does not call an aisle, and how many cars stand in a tile at most.
const ROW = 4, BUSY = .3, MOST = 1400
// Where the map does not call it an aisle, cars stand in rows only this close to a building of some size, metres and square metres: a lane through fields has furrows beside it.
const BY = 60, LARGE = 600

/**
 * photo: { size, pixels: blue, green, red, 255 } as it came, near: its infrared, half as fine. land: see clearYards().
 * Returns six numbers for each bay: across and down the tile from 0 to 1, which way it points, away from the lane, in metres east and north, whether a car stands in it, and a number of its own.
 */
export function findBays({ size, pixels }, near, { rings, streets, wide }) {
  if (!(streets?.byteLength ?? streets?.length)) return new Float32Array(0)
  const metre = size / wide, side = size >> 1, roads = new VectorTile(new PbfReader(new Uint8Array(streets))).layers.transportation, lanes = [], lines = [], found = []
  for (let i = 0; i < (roads?.length ?? 0); i++) {
    const feature = roads.feature(i), { class: kind, service, brunnel } = feature.properties
    if (feature.type !== 2 || !ROADS[kind] || brunnel === 'tunnel') continue
    for (const line of feature.loadGeometry()) {
      const points = line.map(({ x, y }) => [x / roads.extent * size, y / roads.extent * size])
      if (kind === 'service' && !brunnel && (!service || service === 'parking_aisle')) lanes.push({ points, aisle: Boolean(service) })
      if (service !== 'driveway') lines.push({ points, wide: ROADS[kind] * metre })
    }
  }
  if (!lanes.length) return new Float32Array(0)
  // What is taken: streets, roofs, and bays that were found before.
  const parts = lines.flatMap(({ points, wide: across }) => points.slice(1).map((b, k) => {
    const a = points[k], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, p = (b[0] - a[0]) / long * across / 4, q = (b[1] - a[1]) / long * across / 4
    return [[a[0] / 2 - p - q, a[1] / 2 - q + p], [b[0] / 2 + p - q, b[1] / 2 + q + p], [b[0] / 2 + p + q, b[1] / 2 + q - p], [a[0] / 2 - p + q, a[1] / 2 - q - p]]
  }))
  const taken = spread(Uint8Array, fillShapes(parts, side, side), value => value > .5 ? 1 : 0), large = []
  for (let i = 0; i < rings.length; i += rings[i] * 2 + 1) {
    const ring = Array.from({ length: rings[i] }, (_, k) => [rings[i + 1 + k * 2] * side, rings[i + 2 + k * 2] * side]), xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y)
    const left = Math.max(0, Math.floor(Math.min(...xs))), top = Math.max(0, Math.floor(Math.min(...ys))), across = Math.min(side, Math.ceil(Math.max(...xs)) + 1) - left, down = Math.min(side, Math.ceil(Math.max(...ys)) + 1) - top
    if (ring.reduce((sum, [x, y], k) => { const [p, q] = ring[(k + 1) % ring.length]; return sum + x * q - p * y }, 0) ** 2 > (2 * LARGE * (metre / 2) ** 2) ** 2) large.push([xs, ys].flatMap(list => [Math.min(...list) * 2 - BY * metre, Math.max(...list) * 2 + BY * metre]))
    if (across < 1 || down < 1) continue
    fillRings([ring.map(([x, y]) => [x - left, y - top])], across, down).forEach((value, k) => { if (value > 127) taken[(top + (k / across | 0)) * side + left + k % across] = 1 })
  }
  const free = (x, y) => x > 1 && y > 1 && x < size - 2 && y < size - 2 && !taken[(y >> 1) * side + (x >> 1)]
  const grows = (x, y) => {
    const i = (Math.floor(y) * size + Math.floor(x)) * 4, b = pixels[i], g = pixels[i + 1], r = pixels[i + 2], warm = near?.[(y >> 1) * side + (x >> 1)]
    return warm ? (warm - r) / (warm + r + 24) > .13 : g > Math.max(r, b) * 1.07 + 2
  }
  const toneAt = (x, y) => { const i = (Math.floor(y) * size + Math.floor(x)) * 4; return [pixels[i + 2], pixels[i + 1], pixels[i]] }
  // A lane through a field has crops beside it, which look like one long row of cars. In a car park some bays are empty, and look like the lane.
  const lot = row => { const full = row.filter(bay => bay.full).length / row.length; return full >= BUSY && full <= 1 - BUSY }
  const visited = ({ x, y }) => large.some(([west, east, north, south]) => x > west && x < east && y > north && y < south)
  const middle = list => list.sort((a, b) => a - b)[list.length >> 1]
  for (const { points, aisle } of lanes) for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]], long = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / long, dy = (b[1] - a[1]) / long
    const count = Math.floor((long / metre - 1) / WIDE)
    if (count < ROW) continue
    const start = (long - count * WIDE * metre) / 2
    // The lane itself is mostly empty, and tells what the ground looks like without cars.
    const seen = []
    for (let s = 0; s < long; s += metre) for (const t of [-1.5, 0, 1.5]) { const x = a[0] + dx * s - dy * t * metre, y = a[1] + dy * s + dx * t * metre; if (x > 0 && y > 0 && x < size && y < size) seen.push(toneAt(x, y)) }
    if (seen.length < 9) continue
    const usual = [0, 1, 2].map(c => middle(seen.map(tone => tone[c]))), light = (usual[0] + usual[1] + usual[2]) / 3
    for (const way of [-1, 1]) {
      const nx = -dy * way, ny = dx * way
      let row = []
      const finish = () => {
        const real = aisle ? row : row.length >= ROW && lot(row) ? row.filter(visited) : []
        if (real.length >= ROW) {
          for (const { x, y, full } of real) {
            found.push(x / size, y / size, nx, -ny, full ? 1 : 0, (x * 12.9898 + y * 78.233) % 1)
            for (let s = -WIDE / 2; s <= WIDE / 2; s += .5) for (let t = -DEEP / 2; t <= DEEP / 2; t += .5) taken[Math.floor((y + (dy * s + ny * t) * metre) / 2) * side + Math.floor((x + (dx * s + nx * t) * metre) / 2)] = 1
          }
        }
        row = []
      }
      for (let n = 0; n < count; n++) {
        const s = start + (n + .5) * WIDE * metre, x = a[0] + dx * s + nx * (AWAY + DEEP / 2) * metre, y = a[1] + dy * s + ny * (AWAY + DEEP / 2) * metre
        const spot = (along, across) => [x + (dx * across + nx * along) * metre, y + (dy * across + ny * along) * metre]
        const open = [[-2.3, -1], [-2.3, 1], [0, -1], [0, 0], [0, 1], [2.3, -1], [2.3, 1]].every(([along, across]) => free(...spot(along, across)))
        if (!open || [[-1.8, 0], [0, 0], [1.8, 0], [0, .8], [0, -.8]].filter(([along, across]) => grows(...spot(along, across))).length > 1) { finish(); continue }
        let off = 0, many = 0
        for (let along = -1.8; along <= 1.81; along += .6) for (const across of [-.6, 0, .6]) { const tone = toneAt(...spot(along, across)); off += Math.abs(tone[0] - usual[0]) + Math.abs(tone[1] - usual[1]) + Math.abs(tone[2] - usual[2]); many += 3 }
        row.push({ x, y, full: off / many > 9 + light * .13 })
      }
      finish()
    }
  }
  return new Float32Array(found)
}

/** The ground of the bays, without the cars that the photograph shows there: as the lot is beside them. */
export function clearBays({ size, pixels }, bays, wide) {
  const metre = size / wide, cells = new Map(), key = (x, y) => `${Math.floor(x / metre / 40)}/${Math.floor(y / metre / 40)}`
  const each = (i, use) => {
    const x = bays[i] * size, y = bays[i + 1] * size, nx = bays[i + 2], ny = -bays[i + 3], reach = Math.ceil((DEEP + WIDE) / 2 * metre)
    for (let Y = Math.max(0, Math.floor(y - reach)); Y <= Math.min(size - 1, y + reach); Y++) for (let X = Math.max(0, Math.floor(x - reach)); X <= Math.min(size - 1, x + reach); X++) {
      // As far as the lane, whose edge runs there.
      const deep = ((X + .5 - x) * nx + (Y + .5 - y) * ny) / metre, along = deep < 0 ? Math.max(0, -deep - LANE) : deep, across = Math.abs((Y + .5 - y) * nx - (X + .5 - x) * ny) / metre
      if (along < DEEP / 2 + .5 && across < WIDE / 2 + .1) use((Y * size + X) * 4, Math.min(1, (DEEP / 2 + .5 - along) * 2))
    }
  }
  // Empty bays say what the ground is like, and so do full ones where there are no others.
  for (const full of [0, 1]) for (let i = 0; i < bays.length; i += 6) if (bays[i + 4] === full) {
    const at = key(bays[i] * size, bays[i + 1] * size)
    if (!cells.has(at)) cells.set(at, { full, tones: [[], [], []] })
    const cell = cells.get(at)
    if (cell.full === full) each(i, k => { if (k % 12 === 0) for (let c = 0; c < 3; c++) cell.tones[c].push(pixels[k + c]) })
  }
  for (const cell of cells.values()) {
    const tone = cell.tones.map(list => list.sort((a, b) => a - b)[list.length >> 1] ?? 128), grey = (tone[0] + tone[1] + tone[2]) / 3
    // Tarmac that the sun has bleached is grey, whatever the haze of that day made of it, and a little darker than it looks from an airplane.
    cell.usual = tone.map((value, c) => (grey + (value - grey) * .35 + [-1, 0, 1][c]) * .86)
  }
  for (let i = 0; i < bays.length; i += 6) {
    const { usual } = cells.get(key(bays[i] * size, bays[i + 1] * size)), strong = bays[i + 4] ? .94 : .8
    each(i, (k, share) => { for (let c = 0; c < 3; c++) pixels[k + c] += (usual[c] - pixels[k + c]) * share * strong })
  }
}

// How far the ground beside a lane reaches under it.
const PAINT = .03, LINE = .055
/** The painted lines between the bays, and the cars in them as parkedCar() has them. */
export function parkingOf(bays, grid, size, wide, deep, style) {
  const skin = new Skin(4096), heightAt = groundAt(grid, size, wide, deep), cars = [], full = []
  for (let i = 0; i < bays.length; i += 6) {
    const x = (bays[i] - .5) * wide, y = (.5 - bays[i + 1]) * deep, nx = bays[i + 2], ny = bays[i + 3], luck = bays[i + 5]
    for (const side of [-1, 1]) {
      const at = (along, across) => { const u = x + nx * along - ny * across, v = y + ny * along + nx * across; return [u, v, heightAt(u, v) + PAINT] }, edge = side * WIDE / 2
      // Two neighbours share a line, which lies in one place twice.
      if (side > 0) skin.face('Paving', [at(-DEEP / 2, edge + LINE), at(-DEEP / 2, edge - LINE), at(DEEP / 2, edge - LINE), at(DEEP / 2, edge + LINE)], [0, 0, 1], [[LINE, 0], [-LINE, 0], [-LINE, DEEP], [LINE, DEEP]], [255, 255, 252], 32, [LINE, luck])
    }
    if (bays[i + 4]) full.push(i)
  }
  const keep = Math.min(1, MOST / Math.max(1, full.length))
  for (const i of full) {
    const luck = bays[i + 5]
    if (luck * 7919 % 1 > keep) continue
    const { kind, paint } = pickCar(style, luck), { long } = CARS[kind]
    if (long > 6.4) continue
    const way = luck * 53 % 1 < .78 ? 1 : -1, nx = bays[i + 2], ny = bays[i + 3], turn = (luck * 29 % 1 - .5) * .07, dx = (nx - ny * turn) * way, dy = (ny + nx * turn) * way
    // The nose stands near the end of the bay.
    const along = (DEEP - long) / 2 - .25 - (luck * 17 % 1) * .3, across = (luck * 41 % 1 - .5) * .3
    const x = (bays[i] - .5) * wide + nx * along - ny * across, y = (.5 - bays[i + 1]) * deep + ny * along + nx * across
    cars.push(...parkedCar(kind, [x, y], [dx, dy], heightAt(x, y) + .01, paint, heightAt))
  }
  return { lines: skin.finish(), cars }
}
