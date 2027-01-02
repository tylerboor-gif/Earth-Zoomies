// Reads the public laser scan around one spot and measures the houses in it. Everything here is slow
// on purpose out of the way: the page only ever waits for messages.
import { createLazPerf } from 'laz-perf/lib/worker/index.js'
import wasm from 'laz-perf/lib/worker/laz-perf.wasm?url'
import { Bins, drift, fitRoof } from './fit.js'
import { groundFrom, heightGrid } from './grid.js'
import { blocksOf } from '../facts/blocks.js'
import { fenceRow, fencesIn } from '../facts/fences.js'
import { inside, unmapped } from '../facts/unmapped.js'
import { treeRow, treesIn } from '../facts/yard-trees.js'
import { filesOf, nodesNear, readPoints, withinBudget } from './octree.js'
import { planeAt, sourcesAt } from './sources.js'

const SPACING = 1 // metres between points in the finest files worth reading
const AT_ONCE = 6
const KEEP = 24e6 // bytes of packed files, so that a walk down the street reads few of them twice
const FEET = .3048
const files = new Map()
// The true forms of houses that were asked for already, and false for those that have none.
const forms = new Map()
let kept = 0, laz, index, scan, reading, begin

async function read(url, signal, as = 'json') {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) })
  if (!response.ok) throw new Error(`The scan answered ${response.status}.`)
  return response[as]()
}

async function file(url, signal, as = 'arrayBuffer') {
  const known = files.get(url)
  if (known) {
    files.delete(url)
    files.set(url, known)
    return known.data
  }
  const data = await read(url, signal, as), size = data.byteLength ?? 20000
  files.set(url, { data, size })
  kept += size
  for (const [name, { size: old }] of files) {
    if (kept <= KEEP) break
    files.delete(name)
    kept -= old
  }
  return data
}

/** Some old scans count their heights in feet. Next to the known height of the ground that is plain to see. */
function heightUnit(points, expected) {
  if (!(expected > 25)) return 1
  const ground = points.up.filter((_, i) => points.kind[i] === 2 && i % 7 === 0).sort((a, b) => a - b)
  const ratio = ground[ground.length >> 1] / expected
  return ratio > 2.7 && ratio < 3.9 ? FEET : 1
}

function turn(id, signal) {
  self.postMessage({ id, waiting: true })
  return new Promise((resolve, reject) => {
    begin = resolve
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

async function readScan(source, { id, lat, lon, reach, budget, close, expected }, signal) {
  const survey = await file(`${source.url}ept.json`, signal, 'json'), plane = planeAt(lat, lon, source.zone)
  const nodes = await nodesNear(survey, plane.at, reach * plane.unit, SPACING * plane.unit, key => file(`${source.url}ept-hierarchy/${key}.json`, signal, 'json'))
  const { nodes: chosen } = withinBudget(survey, plane.at, nodes, budget, (close ?? 0) * plane.unit)
  if (!chosen.length) return undefined
  laz ??= createLazPerf({ locateFile: () => wasm })
  const unpack = await laz
  const points = { east: [], north: [], up: [], kind: [], first: [], last: [] }
  // Fetching costs next to nothing. Unpacking keeps a core busy, so it waits until the page says so.
  const packed = await filesOf(chosen, AT_ONCE, async key => {
    const data = await file(`${source.url}ept-data/${key}.laz`, signal)
    signal.throwIfAborted()
    return data
  })
  const bytes = packed.reduce((sum, { byteLength }) => sum + byteLength, 0)
  await turn(id, signal)
  for (const data of packed) {
    readPoints(unpack, new Uint8Array(data), plane, reach, points)
    // A place that is no longer wanted is noticed between two files.
    await new Promise(resolve => setTimeout(resolve))
    signal.throwIfAborted()
  }
  const unit = heightUnit(points, expected)
  if (unit !== 1) points.up = points.up.map(value => value * unit)
  const ground = groundFrom(points, reach)
  if (!ground) return undefined
  const { east, north, up } = points
  const above = Float32Array.from(up, (z, i) => z - ground(east[i], north[i]))
  return { above, points, ground, bytes, year: source.year }
}

async function start(job) {
  reading?.abort()
  const controller = reading = new AbortController(), { signal } = controller
  scan = undefined
  const began = performance.now()
  try {
    index ??= await read(job.index, signal)
    for (const source of sourcesAt(index, job.lat, job.lon).slice(0, 3)) {
      // An outline can be wrong about one corner, and a scan can be broken. The next one may do.
      const found = await readScan(source, job, signal).catch(error => {
        if (signal.aborted) throw error
      })
      signal.throwIfAborted()
      if (!found) continue
      const { above, points, ground, bytes, year } = found
      const bins = new Bins(points, above), grid = heightGrid(points, above, job.reach)
      scan = { id: job.id, bins, reach: job.reach, close: job.close, ground, up: Float32Array.from(points.up), last: Uint8Array.from(points.last) }
      self.postMessage({ id: job.id, ready: true, year, bytes, points: above.length, time: performance.now() - began,
        grid: { ...grid, lat: job.lat, lon: job.lon, year } }, [grid.height.buffer, grid.marks.buffer])
      return
    }
    self.postMessage({ id: job.id, ready: false })
  } catch {
    if (!signal.aborted) self.postMessage({ id: job.id, ready: false, retry: true })
  }
}

// Points to a square metre that show the slopes of a roof.
const ENOUGH = 6
// Which share of the points has to lie on the blocks of a home, and of a large one, square metres.
const MOST = .78, SOME = .66, LARGE = 280
// So far around him fences are looked for, metres.
const FENCED = 260
const away = ring => Math.hypot(...ring[0])

/** The blocks of one house, counted from the first corner of its outline and the ground around it. */
function formOf(home, survey, homes) {
  const { bins, shift, up, last, ground } = scan, { above, kind } = bins.points, by = survey?.moved ?? [0, 0], moved = [shift[0] + by[0], shift[1] + by[1]]
  const ring = home.ring.map(([x, y]) => [x + moved[0], y + moved[1]]), [x0, y0, x1, y1] = ring.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity])
  const middle = [(x0 + x1) / 2, (y0 + y1) / 2], points = bins.select(x0 - 3.5, y0 - 3.5, x1 + 3.5, y1 + 3.5, k => [bins.points.east[k], bins.points.north[k], up[k], above[k], last[k] && kind[k] !== 2])
  const others = homes.filter(other => other !== home && other.ring.some(([x, y]) => Math.hypot(x + shift[0] - middle[0], y + shift[1] - middle[1]) < 45)).map(({ ring }) => ring.map(([x, y]) => [x + shift[0], y + shift[1]]))
  // New scans have far more points than slopes need, and the work grows with their square.
  const every = points.length / ((x1 - x0 + 7) * (y1 - y0 + 7) * ENOUGH)
  const found = blocksOf(ring, { middle, points, every }, others)
  const size = Math.abs(ring.reduce((sum, [x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + x * q - p * y }, 0)) / 2
  // A large home has so many gables and dormers that some are left out, and still nothing simpler comes as close.
  if (!found || found.on < (size > LARGE && found.blocks.length > 4 ? SOME : MOST)) return undefined
  const around = ring.reduce((sum, [x, y]) => sum + ground(x, y), 0) / ring.length
  return { angle: found.angle, at: [middle[0] - ring[0][0], middle[1] - ring[0][1]], on: found.on, parts: found.blocks.map(({ r, planes }) => ({ r, planes: planes.map(([a, b, c]) => [a, b, c - around]) })),
    chimneys: found.chimneys.map(([u, v, top]) => [u, v, top - around]), open: found.open }
}

/** A survey from the blocks alone, where no simple roof fitted. */
const surveyOf = ({ angle, parts }) => {
  const tops = parts.map(({ r: [x0, y0, x1, y1], planes }) => { const at = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, (y0 + y1) / 2]].map(([x, y]) => Math.min(...planes.map(([a, b, c]) => a * x + b * y + c))); return [(x1 - x0) * (y1 - y0), Math.min(...at), Math.max(...at)] })
  const [, eave] = tops.reduce((best, one) => one[0] > best[0] ? one : best)
  return { eave, ridge: Math.max(...tops.map(([,, high]) => high)), shape: 'gable', turn: angle, wings: [] }
}

const withForm = (survey, blocks) => { const all = survey ?? surveyOf(blocks); return { ...all, ridge: Math.max(all.ridge, surveyOf(blocks).ridge), blocks } }

/** The true forms, those nearest to him first. They take a while, so they come in a few lots. */
async function shape(id, homes, surveys, began, extra) {
  const { close } = scan, near = homes.filter(home => away(home.ring) < close + 60).sort((a, b) => away(a.ring) - away(b.ring))
  let lot = {}, sent = performance.now(), many = 0, size = 0
  for (const home of near) {
    if (forms.has(home.id)) continue
    await new Promise(resolve => setTimeout(resolve))
    if (scan?.id !== id) return
    let blocks
    try { blocks = formOf(home, surveys[home.id], scan.homes) } catch (error) { console.warn(`The form of a house: ${error.message}`) }
    // Further away the points are too few for a last word.
    if (blocks || away(home.ring) < close) forms.set(home.id, blocks ?? false)
    if (forms.size > 3000) forms.delete(forms.keys().next().value)
    if (!blocks) continue
    many++
    lot[home.id] = withForm(surveys[home.id], blocks)
    // First those around him, then rarely: each lot has the tiles put together again.
    if (++size < 14 || many > 14 && performance.now() - sent < 6000) continue
    self.postMessage({ id, surveys: lot, more: true, extra })
    lot = {}
    size = 0
    sent = performance.now()
  }
  self.postMessage({ id, surveys: lot, more: true, extra, done: true, asked: homes.length, shaped: many, time: performance.now() - began })
}

/** What the map does not have: fences, sheds, garages and homes around him, in metres from the middle of the scan, in line with the map. */
function look(id, homes) {
  const began = performance.now(), [dx, dy] = scan.shift, { points } = scan.bins, reach = Math.min(FENCED, scan.reach), back = ([x, y]) => [x - dx, y - dy]
  scan.looked = true
  try {
    // Homes that only an address tells of stand where nobody has measured them.
    const rings = homes.filter(({ id }) => !id.startsWith('address:')).map(({ ring }) => ring.map(([x, y]) => [x + dx, y + dy])), rows = fencesIn(points, points.above, rings, reach)
    const roofs = unmapped(points, points.above, rings, rows, reach), fences = rows.filter(one => !roofs.some(({ ring }) => isWallOf(one, ring))), added = roofs.map(({ ring, low, tall, box, area }) => ({ ring: ring.map(back).reverse(), low, tall, turn: box.angle, area }))
    const yards = treesIn(points, points.above, [...rings, ...roofs.map(({ ring }) => ring)], fences, reach).filter(({ wood }) => !wood).map(one => treeRow({ ...one, x: one.x - dx, y: one.y - dy }))
    self.postMessage({ id, fences: fences.map(one => fenceRow({ ...one, a: back(one.a), b: back(one.b) })), added, yards: { rows: new Float32Array(yards.flat()), reach }, time: performance.now() - began })
  } catch (error) {
    console.warn(`The yards in the scan: ${error.message}`)
  }
}

/** The wall of a shed looks like a short fence, as long as nobody knows of the shed. */
function isWallOf({ a, b }, ring) {
  const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length, y = ring.reduce((sum, p) => sum + p[1], 0) / ring.length, wider = ring.map(p => { const far = Math.hypot(p[0] - x, p[1] - y); return [x + (p[0] - x) * (1 + 1.3 / far), y + (p[1] - y) * (1 + 1.3 / far)] })
  return inside(wider, ...a) && inside(wider, ...b)
}

/** extra: homes that look() has found, after all others. */
function fit({ id, homes, blocks, extra }) {
  if (scan?.id !== id) return
  scan.homes = extra ? [...scan.homes, ...homes] : homes
  if (extra) for (const home of homes) forms.delete(home.id)
  const began = performance.now()
  if (!scan.shift) {
    const sample = homes.slice().sort((a, b) => away(a.ring) - away(b.ring)).slice(0, 24)
    scan.shift = drift(sample.map(home => home.ring), scan.bins)
  }
  const surveys = {}
  for (const home of homes) {
    const survey = fitRoof(home.ring, scan.bins, scan.shift)
    const form = blocks && forms.get(home.id)
    if (survey || form) surveys[home.id] = form ? withForm(survey, form) : survey
  }
  self.postMessage({ id, surveys, asked: homes.length, extra, time: performance.now() - began })
  if (blocks && !scan.looked) look(id, homes)
  if (blocks) void shape(id, homes, surveys, performance.now(), extra)
}

self.onmessage = ({ data }) => {
  if (data.homes) fit(data)
  else if (data.begin) begin?.()
  else if (data.stop) {
    reading?.abort()
    scan = undefined
  } else void start(data)
}
