// Reads the public laser scan around one spot and measures the houses in it. Everything here is slow
// on purpose out of the way: the page only ever waits for messages.
import { createLazPerf } from 'laz-perf/lib/worker/index.js'
import wasm from 'laz-perf/lib/worker/laz-perf.wasm?url'
import { Bins, drift, fitRoof } from './fit.js'
import { groundFrom, heightGrid } from './grid.js'
import { nodesNear, readPoints, withinBudget } from './octree.js'
import { planeAt, sourcesAt } from './sources.js'

const SPACING = 1 // metres between points in the finest files worth reading
const AT_ONCE = 6
const KEEP = 24e6 // bytes of packed files, so that a walk down the street reads few of them twice
const FEET = .3048
const files = new Map()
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

async function readScan(source, { id, lat, lon, reach, budget, expected }, signal) {
  const survey = await file(`${source.url}ept.json`, signal, 'json'), plane = planeAt(lat, lon, source.zone)
  const nodes = await nodesNear(survey, plane.at, reach * plane.unit, SPACING * plane.unit, key => file(`${source.url}ept-hierarchy/${key}.json`, signal, 'json'))
  const { nodes: chosen } = withinBudget(survey, plane.at, nodes, budget)
  if (!chosen.length) return undefined
  laz ??= createLazPerf({ locateFile: () => wasm })
  const unpack = await laz
  const points = { east: [], north: [], up: [], kind: [], first: [] }
  // Fetching costs next to nothing. Unpacking keeps a core busy, so it waits until the page says so.
  const queue = [...chosen], packed = []
  let bytes = 0
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) {
      const data = await file(`${source.url}ept-data/${queue.shift().key}.laz`, signal)
      signal.throwIfAborted()
      bytes += data.byteLength
      packed.push(data)
    }
  }))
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
  return { above, points, bytes, year: source.year }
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
      const { above, points, bytes, year } = found
      const bins = new Bins(points, above), grid = heightGrid(points, above, job.reach)
      scan = { id: job.id, bins, reach: job.reach }
      self.postMessage({ id: job.id, ready: true, year, bytes, points: above.length, time: performance.now() - began,
        grid: { ...grid, lat: job.lat, lon: job.lon, year } }, [grid.height.buffer, grid.marks.buffer])
      return
    }
    self.postMessage({ id: job.id, ready: false })
  } catch {
    if (!signal.aborted) self.postMessage({ id: job.id, ready: false, retry: true })
  }
}

const away = ring => Math.hypot(...ring[0])

function fit({ id, homes }) {
  if (scan?.id !== id) return
  const began = performance.now()
  if (!scan.shift) {
    const sample = homes.slice().sort((a, b) => away(a.ring) - away(b.ring)).slice(0, 24)
    scan.shift = drift(sample.map(home => home.ring), scan.bins)
  }
  const surveys = {}
  for (const home of homes) {
    const survey = fitRoof(home.ring, scan.bins, scan.shift)
    if (survey) surveys[home.id] = survey
  }
  self.postMessage({ id, surveys, asked: homes.length, time: performance.now() - began })
}

self.onmessage = ({ data }) => {
  if (data.homes) fit(data)
  else if (data.begin) begin?.()
  else if (data.stop) {
    reading?.abort()
    scan = undefined
  } else void start(data)
}
