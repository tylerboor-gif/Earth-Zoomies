import './shims.js'
import { degreeMetres } from '../src/live-ground/recipe.js'

// Shares the work out: tiles among a few workers that build and keep them, photographs and trees between two more,
// and the laser scan to one. The game asks for the nearest tile first.
const TILERS = 2, PAINTERS = 2, REACH = 330, BUDGET = 1.4e6

/** A worker that answers questions. Only what it keeps to itself comes with its tile. */
class Helper {
  waiting = new Map()
  last = 0
  constructor(script) {
    this.worker = new Worker(script)
    this.worker.addEventListener('message', ({ data: { id, error, ...answer } }) => {
      const { resolve, reject } = this.waiting.get(id)
      this.waiting.delete(id)
      error ? reject(new Error(error)) : resolve(answer)
    })
  }

  ask(op, job) {
    const id = ++this.last
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.worker.postMessage({ id, op, ...job })
    })
  }
}
const tilers = Array.from({ length: TILERS }, () => new Helper('tiles.js')), painters = Array.from({ length: PAINTERS }, () => undefined)
// Pieces of the Earth that others build. Every worker knows them, also one that starts later.
let claims = []
const tell = helper => void helper.ask('claims', { list: claims }).catch(error => console.warn(`Claimed land: ${error.message}`))
const painterOf = number => {
  if (!painters[number]) {
    painters[number] = new Helper('photo.js')
    if (claims.length) tell(painters[number])
  }
  return painters[number]
}

// Which worker has a tile, and what the tile is like: its middle, its width, the height of its ground.
const tiles = new Map(), keyOf = (x, y) => `${x}/${y}`
function placeOf(x, y) {
  const key = keyOf(x, y)
  let place = tiles.get(key)
  if (!place) {
    const load = tilers.map((_, i) => [...tiles.values()].filter(one => one.tiler === i && one.busy).length), least = Math.min(...load)
    // Among equals the one with the fewest tiles, so that each keeps about as many.
    const count = i => [...tiles.values()].filter(one => one.tiler === i).length
    place = { x, y, tiler: load.map((busy, i) => [busy, i]).filter(([busy]) => busy === least).sort((a, b) => count(a[1]) - count(b[1]))[0][1], busy: 0 }
    tiles.set(key, place)
    while (tiles.size > 40) tiles.delete([...tiles].find(([, one]) => !one.busy)?.[0])
  }
  return place
}
async function ask(op, { x, y, ...job }) {
  const place = placeOf(x, y)
  place.busy++
  try {
    const { about, ...answer } = await tilers[place.tiler].ask(op, { x, y, ...job })
    Object.assign(place, about)
    return answer
  } finally {
    place.busy--
  }
}

// The laser scan around the player, which gives homes their true roofs. One spot at a time.
let scanner, scan, order = 0

/** Whether a tile lies within so many metres of the scan. */
const touches = ({ lat, lon, wide }, more, share) => {
  const metres = degreeMetres(scan.lat)
  return wide && Math.hypot((lat - scan.lat) * metres.north, (lon - scan.lon) * metres.east) < wide * share + more
}

const placed = ({ x, y }) => ({ x, y })

async function trees({ x, y }) {
  const { land } = await ask('landscape', { x, y }), place = placeOf(x, y)
  return painterOf((x + y) % PAINTERS).ask('trees', { x, y, ...land, grid: scan?.grid && touches(place, REACH * 1.42, .71) ? scan.grid : undefined })
}

async function homesNear() {
  const { lat, lon, id } = scan, found = await Promise.all([...tiles.values()].filter(place => touches(place, REACH, 1)).map(async ({ x, y }) => (await ask('homes', { x, y, lat, lon, reach: REACH })).list.map(home => ({ ...home, tile: keyOf(x, y) }))))
  return scan.id === id ? found.flat() : undefined
}

/** Measures the homes around a spot. Answers once for each tile that has better roofs now. */
function measure({ id, lat, lon }) {
  scan = { id: ++order, lat, lon, answer: id }
  if (!scanner) {
    scanner = new Worker('lidar.js')
    scanner.addEventListener('message', async ({ data }) => {
      if (data.id !== scan?.id) return
      if (data.waiting) scanner.postMessage({ begin: true })
      else if (data.ready) {
        scan.homes = new Map()
        scan.grid = data.grid
        // Trees learn their true height.
        if (data.grid) for (const { x, y, planted } of tiles.values()) if (planted && touches(placeOf(x, y), REACH * 1.42, .71)) void trees({ x, y }).then(answer => self.postMessage({ op: 'trees', x, y, ...answer })).catch(() => {})
        const homes = await homesNear()
        if (!homes) return
        for (const { id, tile } of homes) scan.homes.set(id, tile)
        scanner.postMessage({ id: scan.id, homes })
      } else if (data.surveys) void improve(data.surveys)
      else self.postMessage({ id: scan.answer, op: 'measure', found: 0, retry: Boolean(data.retry) })
    })
  }
  const known = [...tiles.values()].find(place => Math.abs(place.lat - lat) * 111195 < place.wide / 2 && touches(place, 0, .71))
  scanner.postMessage({ id: scan.id, lat, lon, expected: known?.middle ?? 0, reach: REACH, budget: BUDGET, index: 'game://sources.json' })
}

async function improve(surveys) {
  const { homes, answer } = scan, found = new Map()
  for (const [id, survey] of Object.entries(surveys)) {
    const key = homes.get(id)
    if (!found.has(key)) found.set(key, {})
    found.get(key)[id] = survey
  }
  await Promise.all([...found].map(async ([key, surveys]) => {
    const [x, y] = key.split('/').map(Number)
    try {
      const better = await ask('improve', { x, y, surveys })
      if (!better.gone) self.postMessage({ op: 'better', x, y, ...better })
    } catch (error) {
      console.warn(`The measured roofs of ${key}: ${error.message}`)
    }
  }))
  self.postMessage({ id: answer, op: 'measure', found: Object.keys(surveys).length })
}

// Without its own compiler the script engine is some five times slower. The log should say so.
{
  const began = performance.now()
  let sum = 0
  for (let i = 0; i < 3e6; i++) sum = (sum + i * 7) % 1013
  const spent = performance.now() - began
  console.log(`Place builder: the engine test took ${Math.round(spent)} ms${spent > 60 ? ', which means homes will come slowly' : ''}, WebAssembly ${globalThis.WebAssembly ? 'is there' : 'is missing'}${sum < 0 ? '.' : ''}`)
}

const WORK = {
  tile: job => {
    // Its photograph is fetched at the same time, since the tile will not show without it.
    void painterOf((job.x + job.y) % PAINTERS).ask('sheet', { x: job.x, y: job.y }).catch(() => {})
    return ask('tile', job)
  },
  // Any worker can do it, and none has to remember it.
  skyline: ({ x, y }) => tilers[(x + y) % tilers.length].ask('skyline', { x, y }),
  middle: job => ask('middle', job),
  near: job => ask('near', job),
  photo: async job => {
    // The sharp photograph shows the ground without its trees and houses, and has to know where they are.
    const land = job.zoom > 17 ? (await ask('landscape', job).catch(() => undefined))?.land : undefined
    const { drives, walks, ...picture } = await painterOf((job.x + job.y) % PAINTERS).ask('photo', { ...job, land: land && { rings: land.rings, ids: land.ids, streets: land.streets, wide: land.wide, stone: land.stone } })
    // Garages move to where the real drives end, so that the drive of the house and the one in the photograph are one.
    if (drives && Object.keys(drives).length || walks?.length) void ask('improve', { ...placed(job), drives, walks }).then(better => { if (!better.gone) self.postMessage({ op: 'better', ...placed(job), ...better }) }).catch(error => console.warn(`The drives of ${keyOf(job.x, job.y)}: ${error.message}`))
    return picture
  },
  models: job => painterOf(0).ask('models', job),
  trees: job => {
    placeOf(job.x, job.y).planted = true
    return trees(job)
  },
}
self.onmessage = async ({ data: { id, op, ...job } }) => {
  if (op === 'measure') return measure({ id, ...job })
  if (op === 'claims') {
    claims = job.list
    return [...tilers, ...painters.filter(Boolean)].forEach(tell)
  }
  const { x, y, zoom } = job
  try {
    self.postMessage({ id, op, x, y, zoom, ...await WORK[op](job) })
  } catch (error) {
    self.postMessage({ id, op, x, y, zoom, error: error.message })
  }
}
