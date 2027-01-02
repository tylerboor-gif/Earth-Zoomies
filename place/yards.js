// Turns the aerial photograph into the ground as it is without what stands on it: lawns run on under trees, shade and roofs, and drives,
// walks and patios keep straight edges. The trees and houses of the game stand there instead, and throw their own shade.
import { classifyRings } from '@mapbox/vector-tile'
import { FINE } from './cover.js'
import { LAWN } from './even.js'
import { layDry, thinned } from './dry.js'
import { layersOf } from './window.js'
import { WOODS, floorAt, layFloor, wildWoods } from './woods.js'
import { circleCurb } from '../src/city/turning-circles.js'
import { fillRings, fillShapes } from '../src/yards/outline.js'
import { carsInWinter } from '../src/facts/winter-cars.js'
import { groundUnder, roofsAside, streetsAside } from '../src/facts/lined-up.js'
import { drivesInWinter } from '../src/facts/winter-drives.js'
import { isSeen } from '../src/facts/winter.js'
import { findDriveways } from '../src/yards/driveways.js'
import { ownLawns } from '../src/yards/lawns.js'
import { calmLawns, layOut } from '../src/yards/plan.js'
import { findSidewalks } from '../src/yards/sidewalks.js'
import { GROUND, blur, dropSpecks, roofShift, yardMap } from '../src/yards/yard-map.js'
import { spread } from '../src/yards/spread.js'

// Where people leave their cars along the curb.
const PARKED = ['minor', 'tertiary']
// Cars stand at most this far from a building, metres from the middle of their street.
const DOORS = 24
// Square metres: a yard of paving around a drive, and the largest patch in a lawn that is none.
const MOST_PAVED = 1200, ISLAND = 600
const ROADS = { motorway: 11, trunk: 10, primary: 10, secondary: 10, tertiary: 9, minor: 7.3, service: 4 }
// Streets that may have a sidewalk, and how wide it is.
const WALKED = ['secondary', 'tertiary', 'minor'], SIDEWALK = 1.4
// Square metres of what counts as a home. Anything larger keeps its roof as the photograph shows it.
const SMALLEST = 55, LARGEST = 900
// The floor of a wood at the spot of the moment, see woods.js.
const LITTER = [0, 0, 0]
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t) }

/**
 * How to take the haze and the tint of one camera out of its picture: the darkest spots become dark, and grey things grey, so that pictures of
 * two years or two states fit together. data: RGBA bytes. order: where red, green and blue are. Gives a table for each, or nothing.
 */
export function gradeOf({ width, height, data }, [red, green, blue] = [0, 1, 2]) {
  const places = [red, green, blue]
  const count = width * height, bins = [0, 1, 2].map(() => new Uint32Array(256)), step = Math.max(1, Math.round(count / 2e5))
  let total = 0
  for (let i = 0; i < count; i += step) {
    const r = data[i * 4 + red], g = data[i * 4 + green], b = data[i * 4 + blue]
    if (r + g + b < 9) continue
    bins[0][r]++
    bins[1][g]++
    bins[2][b]++
    total++
  }
  if (total < 1000) return undefined
  const at = (list, share) => { let seen = 0; for (let v = 0; v < 256; v++) if ((seen += list[v]) >= total * share) return v; return 255 }
  const black = bins.map(list => Math.min(at(list, .006), 95)), half = bins.reduce((sum, list, c) => sum + at(list, .5) - black[c], 0)
  const sums = [0, 0, 0]
  let grey = 0
  for (let i = 0; i < count; i += step) {
    const p = [0, 1, 2].map(c => data[i * 4 + places[c]] - black[c]), most = Math.max(...p), least = Math.min(...p)
    // Paving and roofs. What is green is alive, and what is very blue is a pool.
    if (p[0] + p[1] + p[2] < half * 1.15 || most - least > most * .32 || p[1] > Math.max(p[0], p[2]) * 1.10) continue
    for (let c = 0; c < 3; c++) sums[c] += p[c]
    grey++
  }
  // Paving is a little warm, not dead grey.
  const middle = (sums[0] + sums[1] + sums[2]) / 3, gains = grey > total * .01 ? [1.025, 1, .965].map((want, c) => clamp(want * middle / sums[c], .72, 1.38)) : [1, 1, 1]
  const top = Math.max(60, bins.reduce((sum, list, c) => sum + (at(list, .95) - black[c]) * gains[c], 0) / 3), lift = clamp(196 / top, .8, 1.5)
  return black.map((low, c) => Uint8Array.from({ length: 256 }, (_, v) => { const x = Math.max(0, v - low) * gains[c] * lift + 9; return x < 205 ? x : 205 + 50 * (1 - Math.exp((205 - x) / 50)) }))
}

/**
 * The same for its infrared band, by what every camera sees alike: paving and roofs throw back about as much infrared as red, and shade next to
 * none. image: the picture before it is developed, warm: RGBA bytes of its infrared, just as large, tables: from gradeOf().
 */
export function warmthOf({ width, height, data }, warm, [reds, greens, blues]) {
  const count = width * height, step = Math.max(1, Math.round(count / 2e5)), bins = new Uint32Array(256), shares = []
  let total = 0
  for (let i = 0; i < count; i += step) if (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] > 8) bins[warm.data[i * 4]]++, total++
  let low = 0
  for (let seen = bins[0]; low < 95 && seen < total * .006;) seen += bins[++low]
  for (let i = 0; i < count; i += step) {
    const r = reds[data[i * 4]], g = greens[data[i * 4 + 1]], b = blues[data[i * 4 + 2]], most = Math.max(r, g, b)
    if (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] > 8 && most > 110 && most < 235 && most - Math.min(r, g, b) < most * .2 && g <= Math.max(r, b) * 1.06) shares.push((r - 9) / Math.max(1, warm.data[i * 4] - low))
  }
  const gain = shares.length > total * .002 ? clamp(shares.sort((a, b) => a - b)[shares.length >> 1] * .93, .6, 2.2) : 1
  return Uint8Array.from({ length: 256 }, (_, v) => Math.min(255, Math.max(0, v - low) * gain + 9))
}

/** Develops a picture in place, as its own colours ask for or as gradeOf() said about a larger one. */
export function grade({ width, height, data }, order = [0, 1, 2], tables = gradeOf({ width, height, data }, order)) {
  if (!tables) return
  const [red, green, blue] = order
  for (let i = 0; i < width * height * 4; i += 4) {
    if (data[i] + data[i + 1] + data[i + 2] < 9) continue
    const ruddy = data[i + red] / Math.max(1, data[i + green])
    data[i + red] = tables[0][data[i + red]]
    data[i + green] = tables[1][data[i + green]]
    data[i + blue] = tables[2][data[i + blue]]
    // Next to nothing on the ground is purple. Where a picture is, a camera saw the sky in it.
    const least = Math.min(data[i + red], data[i + blue])
    if (data[i + green] < least) data[i + green] = least
    // Bare fields are brown. Without the haze they would come out as red as brick.
    data[i + red] = Math.min(data[i + red], data[i + green] * Math.max(1.12, ruddy * 1.03))
  }
}

/** What stands and runs in one part of the tile: its homes, and where roofs and streets lie, one byte a pixel. */
export function partOf({ rings, ids, shared, streets, wide, circles = [] }, side, x0, y0, width, height) {
  const place = (u, v) => [u * side - x0, v * side - y0], all = [], homes = [], large = [], avenues = [], metre = side / wide
  for (let at = 0, index = 0; at < rings.length; index++) {
    const count = rings[at++], ring = []
    let area = 0
    for (let k = 0; k < count; k++, at += 2) ring.push(place(rings[at], rings[at + 1]))
    ring.forEach(([x, y], k) => { const [p, q] = ring[(k + 1) % count]; area += x * q - p * y })
    area = Math.abs(area) / 2 / metre ** 2
    if (ring.every(([x, y]) => x < -90 || y < -90 || x > width + 90 || y > height + 90)) continue
    if (area > LARGEST) large.push(ring)
    if (ring.every(([x, y]) => x < 0 || y < 0 || x > width || y > height)) continue
    all.push(ring)
    if (area > SMALLEST && area < LARGEST) homes.push({ id: ids?.[index] ?? `unnamed ${index}`, homes: shared?.[ids?.[index]] ?? 1, ring, middle: ring.reduce(([x, y], [p, q]) => [x + p / count, y + q / count], [0, 0]) })
  }
  const parts = [], lanes = [], mapped = [], painted = [], roads = layersOf(streets).transportation
  for (let i = 0; i < (roads?.length ?? 0); i++) {
    const feature = roads.feature(i), size = ROADS[feature.properties.class], half = size / 2 * metre
    if (feature.type !== 2 || !half || feature.properties.brunnel === 'tunnel' || /parking/.test(feature.properties.service ?? '')) continue
    // A drive on the map is drawn like a lane, but the yards keep what the photograph shows of it.
    const own = feature.properties.service === 'driveway'
    for (const line of feature.loadGeometry()) {
      const points = line.map(({ x, y }) => place(x / roads.extent, y / roads.extent))
      if (points.every(([x, y]) => x < -20 || y < -20 || x > width + 20 || y > height + 20)) continue
      if (!own && WALKED.includes(feature.properties.class)) avenues.push({ points, width: size })
      for (let k = 1; k < points.length; k++) {
        (own ? mapped : feature.properties.class === 'service' ? lanes : parts).push(strip(points[k - 1], points[k], half))
        // Painted a little narrower than it is drawn, or its tone shows on the grass beside it.
        if (feature.properties.class === 'service') painted.push(strip(points[k - 1], points[k], half - .35 * metre))
      }
    }
  }
  // Round ends: the sidewalk goes around them, and not on along the middle of the street.
  const inner = [], circled = []
  for (const [u, v, r] of circles) {
    const [x, y] = place(u, v), reach = r * metre
    if (x < -reach || y < -reach || x > width + reach || y > height + reach) continue
    const disk = far => Array.from({ length: 40 }, (_, k) => [x + Math.cos(k * Math.PI / 20) * far, y + Math.sin(k * Math.PI / 20) * far])
    parts.push(disk(reach))
    circled.push([x, y, reach])
    inner.push(disk(reach - .8 * metre))
    const index = avenues.findIndex(({ points }) => [points[0], points.at(-1)].some(p => Math.hypot(p[0] - x, p[1] - y) < 2 * metre))
    if (index < 0) continue
    const avenue = avenues[index], line = Math.hypot(avenue.points[0][0] - x, avenue.points[0][1] - y) < 2 * metre ? avenue.points : avenue.points.toReversed(), stop = reach + 5 * metre
    const k = line.findIndex(p => Math.hypot(p[0] - x, p[1] - y) > stop)
    if (k < 1) { avenues.splice(index, 1); continue }
    const [a, b] = [line[k - 1], line[k]], from = Math.hypot(a[0] - x, a[1] - y), share = clamp((stop - from) / (Math.hypot(b[0] - x, b[1] - y) - from || 1), 0, 1), foot = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]
    avenues[index] = { ...avenue, points: [foot, ...line.slice(k)] }
    const long = Math.hypot(foot[0] - x, foot[1] - y), { ring } = circleCurb({ p: [0, 0], r: r - .8 }, { way: [(foot[0] - x) / long, (foot[1] - y) / long], half: avenue.width / 2 - .8, clear: 20 })
    inner.push(ring.map(([east, south]) => [x + east * metre, y + south * metre]))
    const toStreet = Math.atan2(foot[1] - y, foot[0] - x), open = Math.asin(Math.min(1, (avenue.width / 2 + 3) / r)), turn = 2 * (Math.PI - open), middle = reach - avenue.width / 2 * metre
    avenues.push({ width: avenue.width, sides: [1], points: Array.from({ length: 41 }, (_, i) => { const at = toStreet - open - turn * i / 40; return [x + Math.cos(at) * middle, y + Math.sin(at) * middle] }) })
  }
  const homely = new Uint8Array(width * height).fill(1), around = 45 * metre
  // Beside a school or a shop a wide paved block is a car park.
  for (const ring of large) {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y), from = clamp(Math.floor(Math.min(...xs) - around), 0, width), to = clamp(Math.ceil(Math.max(...xs) + around), from, width)
    for (let y = Math.max(0, Math.floor(Math.min(...ys) - around)); y < Math.min(height, Math.max(...ys) + around); y++) homely.fill(0, y * width + from, y * width + to)
  }
  // Sand is neither a lawn nor paving, and a large building keeps its roof: here the photograph shows it best.
  const kept = new Uint8Array(width * height), layer = layersOf(streets).landcover, sands = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i)
    if (feature.type === 3 && feature.properties.class === 'sand') sands.push(feature.loadGeometry().map(ring => ring.map(({ x, y }) => place(x / layer.extent, y / layer.extent))))
  }
  // So is water, and the wet sand along the sea, which would turn into dry lawns.
  const water = layersOf(streets).water, shore = 14 * metre
  for (let i = 0; i < (water?.length ?? 0); i++) {
    const feature = water.feature(i), { class: kind, brunnel, intermittent } = feature.properties
    if (feature.type !== 3 || kind === 'swimming_pool' || brunnel === 'tunnel' || intermittent) continue
    const shape = feature.loadGeometry(), placed = ring => ring.map(({ x, y }) => place(x / water.extent, y / water.extent))
    for (const rings of classifyRings(shape)) sands.push(rings.map(placed))
    if (kind === 'ocean') for (const ring of shape.map(placed)) for (let k = 1; k < ring.length; k++) {
      const [a, b] = [ring[k - 1], ring[k]]
      if (Math.max(a[0], b[0]) > -shore && Math.max(a[1], b[1]) > -shore && Math.min(a[0], b[0]) < width + shore && Math.min(a[1], b[1]) < height + shore) stamp(kept, width, height, [strip(a, b, shore)])
    }
  }
  for (const rings of [...sands, ...large.map(ring => [ring])]) stamp(kept, width, height, rings)
  for (let i = 0; i < kept.length; i++) if (kept[i] > 127) homely[i] = 0
  const roadsOf = parts => spread(Uint8Array, fillShapes(parts, width, height), value => value > .5 ? 1 : 0), streetsOnly = roadsOf(parts), narrow = roadsOf(lanes), driven = roadsOf(mapped)
  // The lanes between the cars of a car park are one pour with the bays.
  return { kept, all, homes, avenues, circled, narrow: narrow.map((value, i) => value || driven[i]), painted: fillShapes(painted, width, height), homely, metre, rounds: roadsOf(inner), roads: streetsOnly.map((value, i) => value || narrow[i]), trimmed: streetsOnly.map((value, i) => value || narrow[i] && homely[i]) }
}

/** Bare earth, running tracks and painted courts: too strong a colour for paving or dry grass, and large. The photograph shows them best. */
function vivid({ image, infrared, roofs, roads, width, height, metre }) {
  const spots = spread(Uint8Array, roofs, (roof, i) => {
    const r = image[i * 4], g = image[i * 4 + 1], b = image[i * 4 + 2]
    if (roof || roads[i] || r + g + b < 200 || infrared && infrared[i] > r * 1.3 + 12) return 0
    return r > g * 1.15 && r > b * 1.32 || b > r * 1.35 && b > g * 1.08 ? 1 : 0
  })
  const reach = Math.max(1, Math.round(metre * 1.5)), dense = blur(blur(spots, width, height, reach), width, height, reach), large = spread(Uint8Array, dense, value => value > .45 ? 1 : 0)
  dropSpecks(large, width, height, 260 * metre * metre)
  return blur(large, width, height, Math.max(1, Math.round(metre)))
}

/** Adds one shape with its holes to a mask, 0 to 255. */
function stamp(mask, width, height, rings) {
  const xs = rings[0].map(([x]) => x), ys = rings[0].map(([, y]) => y), left = clamp(Math.floor(Math.min(...xs)), 0, width), top = clamp(Math.floor(Math.min(...ys)), 0, height)
  const wide = clamp(Math.ceil(Math.max(...xs)), left, width) - left, tall = clamp(Math.ceil(Math.max(...ys)), top, height) - top
  if (!wide || !tall) return
  const cover = fillRings(rings.map(ring => ring.map(([x, y]) => [x - left, y - top])), wide, tall)
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
    const at = (y + top) * width + x + left
    mask[at] = Math.max(mask[at], cover[y * wide + x])
  }
}

/** Eaves hang over the walls, and footprints are never quite where the photograph has the house. */
function roofsOf(rings, picture) {
  const { width, height, metre } = picture, shifts = new Map(rings.map(ring => [ring, roofShift(ring, picture)]))
  const moved = rings.flatMap(ring => {
    const [x, y] = shifts.get(ring)
    return x || y ? [ring, ring.map(([p, q]) => [p + x, q + y])] : [ring]
  })
  const roofs = spread(Uint8Array, fillShapes(moved.flatMap(ring => ring.map((a, k) => strip(a, ring[(k + 1) % ring.length], .65 * metre))), width, height), value => value > .5 ? 1 : 0)
  fillRings(moved, width, height).forEach((value, i) => { if (value > 127) roofs[i] = 1 })
  return { roofs, shifts }
}

/** Among homes grass runs on under trees and shade, and two pictures of one street agree on its green. Dry lawns stay dry. */
function evenLawns({ soft, kind, width, height, metre }, homely) {
  const w = width >> 1, h = height >> 1, size = w * h, open = new Float32Array(size), planes = [0, 1, 2].map(() => new Float32Array(size)), sums = [0, 0, 0]
  let count = 0, dead = 0
  for (let at = 0; at < size; at++) {
    const spot = (at / w | 0) * 2 * width + at % w * 2
    if (homely[spot] && kind[spot] === GROUND.bare && soft[at * 4 + 3] > 128) dead++
    if (homely[spot] && kind[spot] === GROUND.growing) count++
  }
  // In dry country yards are gravel, and gravel runs on under trees and shade there.
  const dry = smooth(.18, .42, dead / (dead + count + 1))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = y * w + x, spot = y * 2 * width + x * 2, grows = kind[spot] === GROUND.growing
    if (!grows && !(kind[spot] === GROUND.bare && dry > 0) || !homely[spot]) continue
    open[at] = grows ? 1 : dry
    for (let c = 0; c < 3; c++) {
      planes[c][at] = soft[at * 4 + c] * open[at]
      if (grows) sums[c] += soft[at * 4 + c]
    }
  }
  if (count + dead < size * .01) return
  const mean = count > size * .003 ? sums.map(sum => sum / count) : LAWN, green = smooth(-6, 10, mean[1] - mean[0]), gains = mean.map((value, c) => clamp((LAWN[c] / value) ** (.25 + .5 * green), .7, 1.4))
  const reach = Math.max(2, Math.round(metre * 6)), twice = plane => blur(blur(plane, w, h, reach), w, h, reach), known = twice(open), around = planes.map(twice)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = y * w + x, spot = y * 2 * width + x * 2, what = kind[spot], alive = 1 - soft[at * 4 + 3] / 255 * dry
    const hidden = (what === GROUND.canopy || what === GROUND.shade || what === GROUND.roof ? .8 : what === GROUND.bare ? .45 * (1 - dry) : 0) * (homely[spot] ? 1 : .8), near = clamp(known[at] / .08, 0, 1)
    for (let c = 0; c < 3; c++) {
      const usual = mean[c] + ((known[at] > .001 ? around[c][at] / known[at] : mean[c]) - mean[c]) * near
      soft[at * 4 + c] = clamp((soft[at * 4 + c] + (usual - soft[at * 4 + c]) * hidden) * (1 + (gains[c] - 1) * alive), 0, 255)
    }
  }
  // What lies open shows the photograph itself as well, which is lifted in the same way.
  return Object.assign(gains, { dry })
}
function strip(a, b, half) {
  const x = b[0] - a[0], y = b[1] - a[1], size = Math.hypot(x, y) || 1, p = x / size * half, q = y / size * half
  return [[a[0] - p - q, a[1] - q + p], [b[0] + p - q, b[1] + q + p], [b[0] + p + q, b[1] + q - p], [a[0] - p + q, a[1] - q - p]]
}

/**
 * photo: { size, pixels: blue, green, red, 255 }, changed in place. near: infrared, half as fine. land: rings, ids, streets and wide of the tile.
 * winter: { size, rgb } of the same tile while the trees are bare, if there is such a photograph.
 * piece: for a quick look at a piece of a tile, see window.js: with how many homes summer's photograph is asked as well as winter's. first: what such a look has `told` about the drives, which then stay. rest: awaited between the steps, so that others get their turn; it throws once nobody needs this any more. Returns how many parts were cleared, the drives of the homes: { id: [u, v, width in metres, 1 if it goes on beside the house] }, with no width where there is none and no room for one, and the middles of the sidewalks and patios:
 * { points, half: half as wide, in metres }, all across and down the tile from 0 to 1. A sidewalk is too fine for the photograph, so the ground below it is grass.
 */
export async function clearYards({ size, pixels }, near, land, rest, closed, winter, dry = 0, piece = 0, first = {}) {
  const side = size >> 1, parts = piece ? 1 : 2, few = piece || 25, rim = 48, share = side / parts, drives = {}, paths = [], told = {}
  if (!(land?.streets?.byteLength ?? land?.streets?.length)) {
    if (land) layDry({ size, pixels }, land.wide, dry, () => false, () => false)
    return { done: 0, drives, walks: paths }
  }
  // Every part reads the photograph as it was, also where the one before has changed it.
  const seen = new Uint8Array(pixels ? side * side * 4 : 0)
  if (pixels) for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const to = (y * side + x) * 4, a = (y * 2 * size + x * 2) * 4, b = a + size * 4
    for (let c = 0; c < 3; c++) seen[to + 2 - c] = pixels[a + c] + pixels[a + 4 + c] + pixels[b + c] + pixels[b + 4 + c] >> 2
    seen[to + 3] = 255
  }
  const woods = new Uint8Array(WOODS * WOODS), made = new Set(), ready = (s, t) => made.has(Math.floor(t * parts) * parts + Math.floor(s * parts))
  const stones = []
  let done = 0, sure = 0
  for (let j = 0; j < parts; j++) for (let i = 0; i < parts; i++) {
    const x0 = Math.max(0, i * share - rim), y0 = Math.max(0, j * share - rim), width = Math.min(side, (i + 1) * share + rim) - x0, height = Math.min(side, (j + 1) * share + rim) - y0
    const { kept, all, homes, avenues, circled, narrow, painted, homely, metre, roads, trimmed, rounds } = partOf(land, side, x0, y0, width, height)
    const from = [i * share, j * share], to = [(i + 1) * share, (j + 1) * share], within = ([x, y]) => x + x0 >= from[0] && y + y0 >= from[1] && x + x0 < to[0] && y + y0 < to[1], put = ([x, y]) => [(x + x0) / side, (y + y0) / side]
    /** found: what is known about the drives of these homes. */
    const keep = found => {
      for (const { id, middle } of homes) {
        const drive = found.get(id)
        if (drive?.none) drives[id] = [0, 0, 0]
        else if (drive && within(middle)) drives[id] = [...put(drive.point), drive.width, drive.beside ? 1 : 0, ...(drive.sure ? [drive.pale ? 1 : 0] : []), ...(drive.sure && drive.more ? [drive.more.map(one => [...put(one.point), one.width])] : [])]
        if (drive?.traced && within(middle)) paths.push({ id, half: drive.width / 2, pale: drive.pale, grey: drive.grey, points: drive.traced.map(put) })
      }
    }
    // In the measure of the whole photograph, and back. A front is a line: how far out it lies changes with the corner that it is counted from.
    const abroad = ({ point, foot, traced, front, more, ...drive }) => ({ ...drive, ...more && { more: more.map(one => ({ ...one, point: put(one.point) })) }, point: put(point), foot: foot && put(foot), traced: traced?.map(put), front: front && { ...front, wall: (front.wall + x0 * front.out[0] + y0 * front.out[1]) / side } })
    const own = ([u, v]) => [u * side - x0, v * side - y0], part = ({ point, foot, traced, front, more, ...drive }) => ({ ...drive, ...more && { more: more.map(one => ({ ...one, point: own(one.point) })) }, point: own(point), ...foot && { foot: own(foot) }, ...traced && { traced: traced.map(own) }, ...front && { front: { ...front, wall: front.wall * side - x0 * front.out[0] - y0 * front.out[1] } } })
    /** The drives in the photograph of bare trees. Its roofs lie a little beside those of the map, and the ground less so: that is made good before and after. */
    const look = walks => {
      const map = { x0, y0, scale: winter.size / side, metre }, aside = roofsAside(winter, homes, map), street = streetsAside(winter, avenues, map)
      const found = drivesInWinter(winter, homes.map((home, k) => ({ ...home, ring: home.ring.map(([x, y]) => [x + aside[k][0], y + aside[k][1]]) })), { roads, lanes: narrow, width, height, metre, x0, y0, side, walks, circles: circled })
      homes.forEach(({ id }, k) => { if (found.get(id)?.point) found.set(id, pushed(found.get(id), aside[k], groundUnder(aside[k], street))) })
      return found
    }
    /** What a first look at these homes has told stays, and the ground shows the same drives. */
    const agree = found => { for (const { id } of homes) if (first[id]) found.set(id, first[id].none ? first[id] : part(first[id])) }
    /** For whoever looks at the whole tile later. */
    const tell = (found, patios) => { for (const [id, drive] of found) told[id] = drive.none ? drive : abroad({ pale: patios.find(slab => slab.id === id)?.pale, ...drive, sure: true }) }
    const pour = patios => { for (const { near, far, ...slab } of patios) if (within(near)) paths.push({ ...slab, points: [near, far].map(put) }) }
    if (homes.length < few) {
      // Among fields the photograph stays as it is, but the few homes there have drives as well, and long ones.
      if (winter && homes.length) {
        // How pale its sidewalks are tells concrete.
        const walks = piece ? findSidewalks({ image: halved(winter), paved: new Uint8Array(width * height), streets: avenues, roads, roofs: fillShapes(all, width, height), width, height, metre }).walks : []
        const found = look(walks)
        agree(found)
        for (const { none } of found.values()) if (!none) sure++
        if (piece) {
          // The ground doesn't show them yet.
          const patios = []
          layOut({ paved: new Uint8Array(width * height), hard: new Uint8Array((width >> 1) * (height >> 1) * 4), roads, width, height, metre }, homes, found, [], SIDEWALK, patios, true)
          pour(patios)
          tell(found, patios)
        }
        keep(found)
        await rest()
      }
      continue
    }
    const image = new Uint8Array(width * height * 4), infrared = near && new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      image.set(seen.subarray(((y + y0) * side + x0) * 4, ((y + y0) * side + x0 + width) * 4), y * width * 4)
      infrared?.set(near.subarray((y + y0) * side + x0, (y + y0) * side + x0 + width), y * width)
    }
    await rest()
    const area = { width, height, metre }, { roofs, shifts } = roofsOf(all, { image, infrared, ...area }), map = yardMap({ image, infrared, roofs, roads, homely, ...area })
    vivid({ image, infrared, roofs, roads, ...area }).forEach((share, k) => { if (share > .05) { kept[k] = Math.max(kept[k], share * 255); if (share > .5) homely[k] = 0 } })
    await rest()
    const { lots: parks } = map, whole = parks && map.paved.slice()
    // Nothing of a garden is looked for in a car park.
    if (parks) for (let k = 0; k < parks.length; k++) if (parks[k]) homely[k] = 0
    trimStreets({ ...map, homely, roads: trimmed, ...area })
    // Between close old houses summer's photograph takes every shadow for a drive, so the one of winter decides alone.
    const { walks, verges } = findSidewalks({ image, paved: map.paved, streets: avenues, roads, roofs, ...area })
    const found = winter ? look(walks) : findDriveways({ ...map, roads, metre }, homes)
    agree(found)
    if (winter) for (const { none } of found.values()) if (!none) sure++
    fillShapes(verges, width, height).forEach((sure, k) => { if (sure && !roofs[k]) map.paved[k] *= 1 - sure })
    // Along a sidewalk the photograph has shade, cars and dry grass, which would fray its edges. Drives are laid out again next.
    const beside = walks.flatMap(walk => walk.slice(1).map((point, k) => strip(walk[k], point, 2.6 * metre)))
    fillShapes(beside, width, height).forEach((sure, k) => {
      if (!sure || !homely[k] || roofs[k]) return
      map.paved[k] *= 1 - sure
      if (sure > .5 && (map.kind[k] === GROUND.paved || map.kind[k] === GROUND.bare)) map.kind[k] = GROUND.shade
    })
    await rest()
    if (winter) dropLawns({ ...map, homely, roads, winter, x0, y0, side, ...area })
    // A drive that winds is poured along its own way, and the ragged one of the photograph goes.
    const traced = homes.filter(({ id }) => found.get(id)?.traced)
    for (const { id } of traced) clearFrom(map, roads, found.get(id).traced, width, MOST_PAVED * metre * metre)
    smoothEdges({ ...map, homely, roads, ...area })
    const patios = []
    const { lots } = layOut({ paved: map.paved, hard: map.hard, roads, ...area }, homes, found, [], SIDEWALK, patios, Boolean(winter))
    keep(found)
    pour(patios)
    for (const walk of walks) {
      let path = []
      for (const spot of [...walk, [-1e6, 0]]) {
        if (within(spot)) path.push(put(spot))
        else {
          if (path.length > 6) paths.push({ points: path })
          path = []
        }
      }
    }
    // Of a piece only its drives and walks are wanted, and not the ground.
    if (piece) {
      tell(found, patios)
      done++
      continue
    }
    if (parks) for (let k = 0; k < parks.length; k++) if (parks[k]) map.paved[k] = whole[k]
    dropShreds({ ...map, homely, lots, roads: trimmed, ...area })
    dropIslands({ ...map, homely, roads, ...area })
    calmLawns({ ...map, metre }, lots, GROUND)
    await rest()
    const gains = evenLawns({ ...map, metre }, homely) ?? [1, 1, 1], floor = woodland({ ...map, metre }), mown = gains.dry > .3 ? undefined : ownLawns({ ...map, ...area }, homes, homely, spot => map.kind[spot] === GROUND.growing)
    for (let y = j * WOODS / parts; y < (j + 1) * WOODS / parts; y++) for (let x = i * WOODS / parts; x < (i + 1) * WOODS / parts; x++) woods[y * WOODS + x] = floor[Math.min((height >> 1) - 1, Math.floor(((y + .5) * side / WOODS - y0) / 2)) * (width >> 1) + Math.min((width >> 1) - 1, Math.floor(((x + .5) * side / WOODS - x0) / 2))] * 255
    made.add(j * parts + i)
    await rest()
    lay(pixels, size, { ...map, kept, mown, floor, metre, gains, tones: roadTones({ image, roads, narrow, painted, rounds, kind: map.kind, winter, walks, patios, stones, x0, y0, side, ...area }) }, { x0, y0, from, to })
    for (const { ring } of homes) roof(pixels, size, ring, shifts.get(ring), { image, infrared, width, height }, { x0, y0 })
    done++
  }
  if (closed) {
    const { stone } = land, hard = (s, t) => { const k = Math.floor(t * FINE) * FINE + Math.floor(s * FINE); return stone && stone[k >> 3] >> (k & 7) & 1 }
    wildWoods(woods, closed, ready)
    await rest()
    const pale = layDry({ size, pixels }, land.wide, dry, ready, hard)
    if (pale) thinned(woods, WOODS, pale)
    await rest()
    layFloor({ size, pixels }, woods, land.wide, ready, hard)
  }
  return { done, drives, walks: paths, woods, sure, told }
}

/** A drive of the photograph on the map, where its house stands `roof` and the ground around it `ground` further to the left and up. Where it meets the street it stays. */
const pushed = ({ point: [x, y], traced, front, more, ...drive }, roof, ground) => ({
  ...drive, point: [x - ground[0], y - ground[1]],
  ...more && { more: more.map(({ point: [x, y], ...one }) => ({ ...one, point: [x - ground[0], y - ground[1]] })) },
  ...traced && { traced: traced.map(([x, y], k) => { const share = 1 - k / (traced.length - 1 || 1); return [x - ground[0] * share, y - ground[1] * share] }) },
  ...front && { front: { ...front, wall: front.wall - roof[0] * front.out[0] - roof[1] * front.out[1] } },
})

/** A photograph of three bytes for each pixel half as fine, with four. */
function halved({ size, rgb }) {
  const side = size >> 1, image = new Uint8Array(side * side * 4)
  for (let y = 0, to = 0; y < side; y++) for (let x = 0; x < side; x++, to += 4) {
    const a = (y * 2 * size + x * 2) * 3, b = a + size * 3
    for (let c = 0; c < 3; c++) image[to + c] = rgb[a + c] + rgb[a + 3 + c] + rgb[b + c] + rgb[b + 3 + c] >> 2
    image[to + 3] = 255
  }
  return image
}

/**
 * The streets of the photograph are often wider than the drawn ones, and off by a metre or two. What is left of them beside the drawn street is a
 * ragged pale strip, and becomes grass. Paving that goes on, such as a drive, a car park or a sidewalk, stays.
 */
function trimStreets({ paved, kind, hard, homely, roads, width, height, metre }) {
  const reach = Math.max(1, Math.round(1.5 * metre)), grown = (mask, times) => {
    // Three narrow means come close to a round spread.
    let plane = new Float32Array(mask)
    for (let i = 0; i < times; i++) plane = spread(Float32Array, blur(plane, width, height, reach), value => value > .004 ? 1 : 0)
    return plane
  }
  const near = grown(roads, 3), wide = grown(roads, 5), beyond = grown(spread(Uint8Array, paved, (value, i) => value > 140 && !near[i] && wide[i] ? 1 : 0), 3)
  // New tarmac that mirrors the sky is as blue as a pool, but nobody digs one within a car's length of the street.
  for (let i = 0; i < paved.length; i++) if (near[i] && kind[i] === GROUND.pool) {
    kind[i] = GROUND.shade
    paved[i] = 0
    hard[((i / width | 0) >> 1) * (width >> 1) * 4 + (i % width >> 1) * 4 + 3] = 0
  }
  for (let i = 0; i < paved.length; i++) if (near[i] && !beyond[i]) {
    paved[i] = 0
    // Its tarmac and the dirt beside it are no sign of a dry lawn either.
    if (homely[i] && !roads[i] && (kind[i] === GROUND.paved || kind[i] === GROUND.bare)) kind[i] = GROUND.shade
  }
}

/** All paving that hangs together with these spots becomes a lawn, unless that is a whole yard. */
function clearFrom({ paved, kind }, roads, points, width, most) {
  const list = [], seen = new Set(), look = at => { if (paved[at] > 127 && !roads[at] && !seen.has(at)) { seen.add(at); list.push(at) } }
  for (const [x, y] of points) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) look((Math.floor(y) + j) * width + Math.floor(x) + i)
  for (let n = 0; n < list.length && n < most; n++) for (const step of [1, -1, width, -width]) look(list[n] + step)
  for (const at of list) {
    paved[at] = 0
    if (kind[at] === GROUND.paved || kind[at] === GROUND.bare) kind[at] = GROUND.shade
  }
}

/** Nobody paves a patch in the middle of a lawn: dry grass, a shed or a trampoline looked like paving there. What touches neither a street nor water becomes a lawn. */
export function dropIslands({ paved, kind, homely, roads, width, height, metre }) {
  const seen = new Uint8Array(paved.length), list = [], most = ISLAND * metre * metre
  for (let start = 0; start < paved.length; start++) {
    if (seen[start] || paved[start] <= 127 || roads[start]) continue
    list.length = 0
    list.push(start)
    seen[start] = 1
    let keeps = false
    for (let n = 0; n < list.length; n++) {
      const at = list[n], x = at % width
      if (!homely[at] || kind[at] === GROUND.pool) keeps = true
      for (const next of [x ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next < 0 || next >= paved.length || seen[next]) continue
        if (roads[next] || kind[next] === GROUND.pool) keeps = true
        if (paved[next] <= 127 || roads[next]) continue
        seen[next] = 1
        list.push(next)
      }
    }
    if (keeps || list.length > most) continue
    for (const at of list) {
      paved[at] = 0
      if (kind[at] === GROUND.paved || kind[at] === GROUND.bare) kind[at] = GROUND.shade
    }
  }
}

/** Dry grass is as pale as gravel in summer's photograph. In the one of winter it is still green or straw, and paving as grey as the streets. */
function dropLawns({ paved, kind, homely, roads, winter, x0, y0, side, width, height, metre }) {
  const scale = winter.size / side, mid = Math.floor(scale / 2), spot = i => (Math.min(winter.size - 1, Math.floor((Math.floor(i / width) + y0) * scale) + mid) * winter.size + Math.min(winter.size - 1, Math.floor((i % width + x0) * scale) + mid)) * 3
  // Every camera has a tint of its own, which the streets tell.
  const tints = [[], []]
  for (let i = 0; i < roads.length; i += 7) if (roads[i]) { const at = spot(i), [r, g, b] = winter.rgb.subarray(at, at + 3); if (g > 90 && isSeen(winter.rgb, at)) { tints[0].push(r / g); tints[1].push(b / g) } }
  if (tints[0].length < 100) return
  const [red, blue] = tints.map(list => list.sort((a, b) => a - b)[list.length >> 1]), grass = new Float32Array(paved.length)
  for (let i = 0; i < grass.length; i++) { const at = spot(i), r = winter.rgb[at] / red, g = winter.rgb[at + 1], b = winter.rgb[at + 2] / blue; grass[i] = g > 50 && (g > Math.max(r, b) * 1.05 || b < g * .89) ? 1 : 0 }
  const share = blur(grass, width, height, Math.max(1, Math.round(metre * .8)))
  for (let i = 0; i < paved.length; i++) if (paved[i] && homely[i] && !roads[i] && kind[i] !== GROUND.pool && share[i] > .6) {
    paved[i] = 0
    if (kind[i] === GROUND.paved || kind[i] === GROUND.bare) kind[i] = GROUND.shade
  }
}

/** The photograph gives paving in steps of its own pixels. Gravel ends in curves, and what is narrower than any path goes. */
function smoothEdges({ paved, kind, homely, roads, width, height, metre }) {
  const reach = Math.max(1, Math.round(metre * .9)), twice = plane => blur(blur(plane, width, height, reach), width, height, reach)
  // The street itself says nothing, or paving would draw back from the curb.
  const sums = twice(spread(Float32Array, paved, (value, i) => roads[i] ? 0 : value)), known = twice(spread(Float32Array, roads, road => road ? 0 : 1))
  for (let i = 0; i < paved.length; i++) if (homely[i] && !roads[i] && kind[i] !== GROUND.pool) paved[i] = smooth(92, 164, sums[i] / Math.max(.05, known[i])) * 255
}

/** A lane that lies a few metres beside its place on the map leaves shreds of itself along the drawn one: paving along a street, narrower than any drive. */
function dropShreds({ paved, kind, homely, lots, roads, width, height, metre }) {
  const mean = (plane, metres) => blur(plane, width, height, Math.max(1, Math.round(metres * metre)))
  const along = mean(mean(new Float32Array(roads), 3.5), 3.5), sure = spread(Float32Array, paved, value => value > 127 ? 1 : 0)
  // Full circles of paving only, grown back to their size.
  const full = spread(Float32Array, mean(sure, 1.3), value => value > .93 ? 1 : 0), whole = mean(full, 2)
  for (let i = 0; i < paved.length; i++) if (paved[i] && !roads[i] && !lots[i] && homely[i] && along[i] > .002 && whole[i] < .01) {
    paved[i] = 0
    if (kind[i] === GROUND.paved || kind[i] === GROUND.bare) kind[i] = GROUND.shade
  }
}

/** The middles of the pools that the map has, [across, down] from 0 to 1. */
export function mappedPools(streets) {
  const water = layersOf(streets).water, list = []
  for (let i = 0; i < (water?.length ?? 0); i++) {
    const feature = water.feature(i)
    if (feature.type === 3 && feature.properties.class === 'swimming_pool') for (const ring of feature.loadGeometry()) list.push(['x', 'y'].map(key => (Math.min(...ring.map(p => p[key])) + Math.max(...ring.map(p => p[key]))) / 2 / water.extent))
  }
  return list
}

/** Spots in the middle of residential streets, [across, down] in pixels of a picture of the tile, which tell the light and the tint of its camera. */
export function streetSpots(streets, size) {
  const spots = [], roads = layersOf(streets).transportation
  for (let i = 0; i < (roads?.length ?? 0); i++) {
    const feature = roads.feature(i), { class: kind, brunnel } = feature.properties
    if (feature.type === 2 && !brunnel && (PARKED.includes(kind) || kind === 'secondary')) for (const line of feature.loadGeometry()) for (let k = 1; k < line.length; k++) for (let t = 0; t < 1; t += .1)
      spots.push([(line[k - 1].x + (line[k].x - line[k - 1].x) * t) / roads.extent * size, (line[k - 1].y + (line[k].y - line[k - 1].y) * t) / roads.extent * size])
  }
  return spots
}

/** The cars along the curbs of a tile in the photograph of winter, four numbers each: across and down the tile, and which way the car is from the middle of its street, east and north. */
export function curbCars(winter, { streets, wide, rings = [] }) {
  if (!(streets?.byteLength ?? streets?.length)) return new Float32Array(0)
  const roads = layersOf(streets).transportation, lines = []
  for (let i = 0; i < (roads?.length ?? 0); i++) {
    const feature = roads.feature(i), { class: kind, brunnel } = feature.properties
    if (feature.type === 2 && !brunnel && PARKED.includes(kind)) for (const line of feature.loadGeometry()) lines.push({ half: ROADS[kind] / 2, points: line.map(({ x, y }) => [x / roads.extent * winter.size, y / roads.extent * winter.size]) })
  }
  // Nobody parks along a road through woods and fields: what looks like cars there are the shadows of trees.
  const near = DOORS / wide, doors = []
  for (let at = 0; at < rings.length;) {
    const count = rings[at++], us = [], vs = []
    for (let k = 0; k < count; k++, at += 2) { us.push(rings[at]); vs.push(rings[at + 1]) }
    const box = [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)]
    if ((box[2] - box[0]) * (box[3] - box[1]) * wide * wide > SMALLEST) doors.push([box[0] - near, box[1] - near, box[2] + near, box[3] + near])
  }
  const found = carsInWinter(winter, lines, winter.size / wide), cars = []
  for (let i = 0; i < found.length; i += 4) {
    const u = found[i] / winter.size, v = found[i + 1] / winter.size
    if (doors.some(([west, north, east, south]) => u > west && u < east && v > north && v < south)) cars.push(u, v, found[i + 2], -found[i + 3])
  }
  return new Float32Array(cars)
}

/**
 * The photograph keeps the usual shade of every street below the drawn one, without its cars and shadows: old tarmac is pale and new tarmac black.
 * How pale tells the sidewalk beside it, in the photograph of winter if there is one: every camera makes another grey of the same street.
 */
function roadTones({ image, roads, narrow, painted, rounds, kind, winter, walks, patios, stones, width, height, metre, x0, y0, side }) {
  const greys = [], grey = new Float32Array(width * height), sure = new Float32Array(width * height), reach = Math.max(2, Math.round(metre * 7)), scale = winter && winter.size / side
  const spot = (x, y) => (Math.min(winter.size - 1, Math.floor((y + y0 + .5) * scale)) * winter.size + Math.min(winter.size - 1, Math.floor((x + x0 + .5) * scale))) * 3
  const bare = (x, y) => { const i = spot(x, y); return winter.rgb[i] * .3 + winter.rgb[i + 1] * .59 + winter.rgb[i + 2] * .11 }
  // Maps are often some metres beside a lane, and the grass there says nothing of it.
  const grass = (x, y) => { const i = spot(x, y); return winter.rgb[i + 1] > Math.max(winter.rgb[i], winter.rgb[i + 2]) + 4 || winter.rgb[i + 2] < winter.rgb[i + 1] * .85 }
  const slabs = winter ? walks.flat().filter(([x, y]) => x >= 0 && y >= 0 && x < width && y < height).map(([x, y]) => bare(x, y)).filter(value => value > 90) : []
  // Where no sidewalk runs, the concrete of drives tells it, and where there is none of that either, what the rest of the tile has.
  if (winter && slabs.length <= 150) for (const { near, far, pale } of patios) if (pale) for (let t = .25; t < .8; t += .05) { const [x, y] = [0, 1].map(k => near[k] + (far[k] - near[k]) * t), value = x >= 0 && y >= 0 && x < width && y < height ? bare(x, y) : 0; if (value > 90) slabs.push(value) }
  if (slabs.length > 150) stones.push(slabs.sort((a, b) => a - b)[Math.floor(slabs.length * .8)])
  const concrete = stones.at(-1)
  for (let i = 0; i < grey.length; i++) if ((roads[i] || narrow[i]) && (concrete || kind[i] !== GROUND.canopy && kind[i] !== GROUND.shade)) {
    if (concrete) {
      if (narrow[i] && grass(i % width, Math.floor(i / width))) continue
      grey[i] = bare(i % width, Math.floor(i / width))
    } else {
      const r = image[i * 4], g = image[i * 4 + 1], b = image[i * 4 + 2]
      if (g > Math.max(r, b) + 5) continue
      grey[i] = r * .3 + g * .59 + b * .11
    }
    greys.push(grey[i])
    sure[i] = 1
  }
  if (greys.length < 200) return
  const usual = greys.sort((a, b) => a - b)[Math.floor(greys.length * .6)]
  for (let i = 0; i < grey.length; i++) if (!sure[i] || Math.abs(grey[i] - usual) > usual * .4) grey[i] = sure[i] = 0
  const twice = plane => blur(blur(plane, width, height, reach), width, height, reach), sums = twice(grey), known = twice(sure)
  // Not up to the edge, where a drawn street may be narrower than its map says. But nearly: from the air the game sees spots of 4 m, and grass in them darkens a street. A lane is too narrow to lose anything.
  const inner = blur(new Float32Array(roads), width, height, Math.max(1, Math.round(metre * .7)))
  // Round ends are drawn as wide as they are here.
  const firm = inner.map((value, i) => value > .985 && !narrow[i] || rounds[i] ? 1 : 0)
  return { green: concrete ? MEASURED : 1, firm, painted, shades: sums.map((value, i) => firm[i] || narrow[i] || painted[i] ? shadeOf((value + usual * .02) / (known[i] + .02), concrete) : 0) }
}

// Paving.hlsl knows a tone that was measured by this share of the green it should have, which no raw photograph of tarmac lacks: only such a street may be very pale.
const MEASURED = .92, LEFT = 1 - .59 * (1 - MEASURED ** 2.2)

/** The grey that makes Paving.hlsl draw a street so pale against its sidewalk: from fresh tarmac, .55 of the concrete's light in a photograph, to worn and dusty tarmac with .93 of it. */
function shadeOf(grey, concrete) {
  return concrete ? 255 * ((.39 * (.82 + .93 * clamp((grey / concrete - .55) / .38, 0, 1))) ** (1 / .68) / LEFT) ** (1 / 2.2) : grey
}

/** Roofs are grey or brown, red at most: no purple, and a faint tint is the sky's rather than theirs. colour: blue, green, red, changed in place. */
function plain(colour) {
  colour[1] = Math.max(colour[1], Math.min(colour[0], colour[2]))
  // What is warm at all is brown shingle or clay, and those are never pink. Clay is red, though, and not orange.
  const warm = colour[2] - colour[1]
  if (warm > colour[1] * .03) colour[0] = Math.min(colour[0], Math.max(colour[1] - warm * .75, colour[1] * .84))
  const most = Math.max(...colour), keep = .35 + .65 * smooth(.06, .22, (most - Math.min(...colour)) / Math.max(1, most)), grey = colour[2] * .3 + colour[1] * .59 + colour[0] * .11
  for (let c = 0; c < 3; c++) colour[c] = grey + (colour[c] - grey) * keep
}

/** Nobody sees the ground under a home, so the photograph keeps the colour of its roof there, as one flat patch. */
function roof(pixels, size, ring, shift, { image, infrared, width, height }, { x0, y0 }) {
  const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y), left = Math.floor(Math.min(...xs)), top = Math.floor(Math.min(...ys)), wide = Math.ceil(Math.max(...xs)) - left + 1, tall = Math.ceil(Math.max(...ys)) - top + 1
  const inside = fillRings([ring.map(([x, y]) => [x - left, y - top])], wide, tall), spots = []
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
    const px = x + left + Math.round(shift[0]), py = y + top + Math.round(shift[1])
    if (inside[y * wide + x] < 250 || px < 0 || py < 0 || px >= width || py >= height) continue
    const at = (py * width + px) * 4, r = image[at], g = image[at + 1], b = image[at + 2]
    // Trees reach over many a roof.
    if (g > Math.max(r, b) + 6 || infrared && infrared[at / 4] > 1.35 * r + 25) continue
    spots.push([r * .3 + g * .59 + b * .11, r, g, b])
  }
  if (spots.length < 12) return
  // The sunny side, without the glare of vents and skylights.
  spots.sort((p, q) => p[0] - q[0])
  const some = spots.slice(Math.floor(spots.length * .45), Math.ceil(spots.length * .85)), colour = [3, 2, 1].map(c => some.reduce((sum, spot) => sum + spot[c], 0) / some.length)
  plain(colour)
  const X = (left + x0) * 2, Y = (top + y0) * 2, whole = fillRings([ring.map(([x, y]) => [(x - left) * 2, (y - top) * 2])], wide * 2, tall * 2)
  for (let y = 0; y < tall * 2; y++) for (let x = 0; x < wide * 2; x++) {
    if (whole[y * wide * 2 + x] < 128 || x + X < 0 || y + Y < 0 || x + X >= size || y + Y >= size) continue
    for (let c = 0; c < 3; c++) pixels[((y + Y) * size + x + X) * 4 + c] = colour[c]
  }
}

/** Under closed woods lie old leaves and not a lawn. How closed, half as fine, 0 to 1. */
function woodland({ kind, width, height, metre }) {
  const w = width >> 1, h = height >> 1, leaves = new Float32Array(w * h), reach = Math.round(metre * 2.5)
  for (let i = 0; i < leaves.length; i++) { const what = kind[(i / w | 0) * 2 * width + i % w * 2]; leaves[i] = what === GROUND.canopy || what === GROUND.shade ? 1 : 0 }
  // Around a house somebody rakes, and grass grows between the trees.
  const roofs = spread(Float32Array, leaves, (_, i) => kind[(i / w | 0) * 2 * width + i % w * 2] === GROUND.roof ? 1 : 0), far = Math.round(metre * 5), near = blur(blur(roofs, w, h, far), w, h, far)
  return blur(blur(leaves, w, h, reach), w, h, reach).map((value, i) => smooth(.62, .9, value) * smooth(.06, .005, near[i]))
}

/** Puts the cleared ground into the photograph, and leaves alone what the photograph shows well. */
function lay(pixels, size, { kept, mown, floor, metre, width, height, soft, hard, paved, kind, lots, gains, tones }, { x0, y0, from, to }) {
  const w = width >> 1, h = height >> 1, colour = [0, 0, 0], own = [0, 0, 0]
  // How much of the photograph itself shows, softly from one kind of ground to the next.
  const grown = blur(spread(Float32Array, kind, what => what === GROUND.growing ? .55 : what === GROUND.bare ? .35 : 0), width, height, 1), slabs = blur(spread(Float32Array, kind, (what, k) => lots?.[k] ? .8 : what === GROUND.paved ? .35 : 0), width, height, 1)
  for (let Y = from[1] * 2; Y < to[1] * 2; Y++) for (let X = from[0] * 2; X < to[0] * 2; X++) {
    const x = (X + .5) / 2 - x0 - .5, y = (Y + .5) / 2 - y0 - .5, xi = clamp(Math.floor(x), 0, width - 2), yi = clamp(Math.floor(y), 0, height - 2), fx = clamp(x - xi, 0, 1), fy = clamp(y - yi, 0, 1), k = yi * width + xi
    const edge = (paved[k] * (1 - fx) + paved[k + 1] * fx) * (1 - fy) + (paved[k + width] * (1 - fx) + paved[k + width + 1] * fx) * fy, stone = smooth(104, 152, edge)
    const u = clamp((x - .5) / 2, 0, w - 1.001), v = clamp((y - .5) / 2, 0, h - 1.001), ui = Math.floor(u), vi = Math.floor(v), gx = u - ui, gy = v - vi, m = (vi * w + ui) * 4
    const mix = (list, c) => (list[m + c] * (1 - gx) + list[m + 4 + c] * gx) * (1 - gy) + (list[m + w * 4 + c] * (1 - gx) + list[m + w * 4 + 4 + c] * gx) * gy
    const at = (Y * size + X) * 4, what = kind[Math.round(y) * width + Math.round(x)], pool = stone > .5 && mix(hard, 3) > 150
    const change = 1 - (kept[k] * (1 - fx) * (1 - fy) + kept[k + 1] * fx * (1 - fy) + kept[k + width] * (1 - fx) * fy + kept[k + width + 1] * fx * fy) / 255
    if (pool || what === GROUND.pool || change < .01) continue
    const spot = Math.round(y) * width + Math.round(x)
    if (tones?.shades[spot] > 0 && (tones.firm[spot] || (tones.painted[k] * (1 - fx) + tones.painted[k + 1] * fx) * (1 - fy) + (tones.painted[k + width] * (1 - fx) + tones.painted[k + width + 1] * fx) * fy > .5)) {
      pixels[at] = pixels[at + 2] = tones.shades[spot]
      pixels[at + 1] = pixels[at] * tones.green
      continue
    }
    const alive = 1 - mix(soft, 3) / 255 * (gains.dry ?? 0)
    const n = vi * w + ui, litter = (floor[n] * (1 - gx) + floor[n + 1] * gx) * (1 - gy) + (floor[n + w] * (1 - gx) + floor[n + w + 1] * gx) * gy
    if (litter > .01) floorAt((X + .5) / 2 / metre, (Y + .5) / 2 / metre, LITTER)
    let grey = 0
    for (let c = 0; c < 3; c++) {
      own[c] = pixels[at + 2 - c] * (1 + (gains[c] - 1) * (1 - stone) * alive) * (1 - .12 * stone) * (mown ? 1 + (mown[n] - 1) * (1 - stone) : 1)
      const lawn = mix(soft, c) + (LITTER[c] - mix(soft, c)) * litter * .92, slab = mix(hard, c) * .88
      colour[c] = lawn + (slab - lawn) * stone
      grey += slab / 3
    }
    // Paving is grey, and grass has to read as grass from close by too.
    for (let c = 0; c < 3; c++) colour[c] += (grey * [1.02, 1, .96][c] - colour[c]) * stone * .6
    const open = (1 - stone) * grown[spot] * (1 - litter) + stone * slabs[spot]
    for (let c = 0; c < 3; c++) pixels[at + 2 - c] = clamp(pixels[at + 2 - c] + (colour[c] + (own[c] - colour[c]) * open - pixels[at + 2 - c]) * change, 0, 255)
  }
}
