import './shims.js'
import { degreeMetres } from '../src/live-ground/recipe.js'
import { FRESH, Held, middlesOf } from './held.js'

// Shares the work out: tiles among a few workers that build and keep them, photographs and trees between two more,
// and the laser scan to one. The game asks for the nearest tile first.
const TILERS = 2, PAINTERS = 2, REACH = 330, CLOSE = 140, BUDGET = 2.4e6

const URGENT = new Set(['tile', 'lots', 'sheet', 'claims', 'here', 'skyline', 'models', 'first']), SOON = new Set(['near', 'middle'])
// Work for a place that he has left is dropped. The newest tile asked for tells where he is, or will be.
const FAR = 8
let centre
const gone = ({ x, y }) => centre && x !== undefined && Math.hypot(x - centre.x, y - centre.y) > FAR

/** A worker that answers questions. Only what it keeps to itself comes with its tile. */
class Helper {
  waiting = new Map()
  line = []
  last = 0
  constructor(script) {
    this.worker = new Worker(script)
    this.worker.addEventListener('message', ({ data: { id, error, ...answer } }) => {
      const { resolve, reject } = this.waiting.get(id)
      this.waiting.delete(id)
      error ? reject(new Error(error)) : resolve(answer)
    })
  }

  /** What the player waits for goes to the worker at once. Everything else stands in line here, one at a time, so that it never waits behind that. */
  ask(op, job) {
    return new Promise((resolve, reject) => {
      if (URGENT.has(op) || op === 'photo' && job.zoom < 18) return this.send(op, job, resolve, reject)
      const place = SOON.has(op) ? this.line.findIndex(one => !SOON.has(one.op)) : -1
      this.line.splice(place < 0 ? this.line.length : place, 0, { op, job, resolve, reject })
      this.next()
    })
  }

  send(op, job, resolve, reject) {
    const id = ++this.last
    this.waiting.set(id, { resolve, reject })
    this.worker.postMessage({ id, op, ...job })
  }

  next() {
    while (!this.busy && this.line.length) {
      const { op, job, resolve, reject } = this.line.shift()
      if (gone(job)) {
        reject(new Error('He has left this place.'))
        continue
      }
      this.busy = true
      const done = use => value => {
        this.busy = false
        use(value)
        this.next()
      }
      this.send(op, job, done(resolve), done(reject))
    }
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
  return painterOf((x + y) % PAINTERS).ask('trees', { x, y, ...land, sharp: place.sharp, closed: place.closed, woods: place.woods, kinds: place.kinds, leafy: place.leafy, yards: scan?.yards && touches(place, scan.yards.reach, .71) ? scan.yards : undefined, grid: scan?.grid && touches(place, REACH * 1.42, .71) ? scan.grid : undefined })
}

async function homesNear() {
  const { lat, lon, id } = scan, found = await Promise.all([...tiles.values()].filter(place => touches(place, REACH, 1)).map(async ({ x, y }) => (await ask('homes', { x, y, lat, lon, reach: REACH })).list.map(home => ({ ...home, tile: keyOf(x, y) }))))
  return scan.id === id ? found.flat() : undefined
}

/** Where the measured homes stand, and how large they are. */
function remember(homes) {
  const metres = degreeMetres(scan.lat)
  for (const { id, tile, ring } of homes) {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y), [west, east, south, north] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    scan.homes.set(id, { tile, lat: scan.lat + (south + north) / 2 / metres.north, lon: scan.lon + (west + east) / 2 / metres.east, size: Math.hypot(east - west, north - south) / 2 })
  }
}

/**
 * The photographs of a whole tile take half a minute, and he lands before that. So the homes around the spot get their drives, cars, roofs and pools by themselves first.
 * Those of a tile that lies close beside the spot as well.
 */
async function first({ lat, lon }) {
  const began = performance.now(), column = (lon + 180) / 360 * 16384, row = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 16384
  await Promise.all([...tiles.values()].filter(({ x, y, wide, through, looked }) => wide && !through && !looked && Math.hypot(Math.max(x - column, column - x - 1, 0), Math.max(y - row, row - y - 1, 0)) * wide < 110).map(async place => {
    const { x, y } = place
    place.looked = true
    try {
      const { land } = await ask('landscape', { x, y }), { drives, walks, parked, white, roofs, pools } = await painterOf((x + y) % PAINTERS).ask('first', { x, y, spot: [column - x, row - y], land: { rings: land.rings, ids: land.ids, shared: land.shared, streets: land.streets, wide: land.wide, circles: land.circles } })
      // The whole of it may have been faster.
      if (!drives || place.through) return
      const spots = middlesOf(land, place), better = await ask('improve', { x, y, drives: gates.sift(drives, id => spots.get(id), performance.now()), walks, parked, white, roofs, pools, first: true })
      if (better.gone) return
      self.postMessage({ op: 'better', x, y, ...better })
      console.log(`The homes around him stand as their photograph shows them, ${((performance.now() - began) / 1000).toFixed(1)} s after the first look began.`)
    } catch (error) {
      console.warn(`First look at ${keyOf(x, y)}: ${error.message}`)
    }
  }))
}

/** Measures the homes around a spot. Answers once for each tile that has better roofs now. */
function measure({ id, lat, lon, whole }) {
  scan = { id: ++order, lat, lon, answer: id, whole }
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
        remember(homes)
        scanner.postMessage({ id: scan.id, homes, blocks: true })
      } else if (data.added) void fill(data)
      else if (data.surveys) void improve(data)
      else self.postMessage({ id: scan.answer, op: 'measure', found: 0, retry: Boolean(data.retry) })
    })
  }
  const known = [...tiles.values()].find(place => Math.abs(place.lat - lat) * 111195 < place.wide / 2 && touches(place, 0, .71))
  scanner.postMessage({ id: scan.id, lat, lon, expected: known?.middle ?? 0, reach: REACH, budget: BUDGET, close: CLOSE, index: 'game://sources.json' })
}

/** What the scan shows and the map has not goes to the tiles where it stands, counted across and down them. */
async function fill({ fences, added, yards, time }) {
  // Trees and bushes are planted by who has the photograph.
  scan.yards = { ...yards, lat: scan.lat, lon: scan.lon }
  const metres = degreeMetres(scan.lat), lists = new Map(), listOf = key => lists.get(key) ?? lists.set(key, { fences: [], added: [] }).get(key), at = ([east, north]) => { const lat = (scan.lat + north / metres.north) * Math.PI / 180; return [(scan.lon + east / metres.east + 180) / 360 * 16384, (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * 16384] }
  for (const [ax, ay, bx, by, ...rest] of fences) {
    const a = at([ax, ay]), b = at([bx, by]), x = Math.floor((a[0] + b[0]) / 2), y = Math.floor((a[1] + b[1]) / 2), key = `${x}/${y}`
    if (tiles.has(key)) listOf(key).fences.push([a[0] - x, a[1] - y, b[0] - x, b[1] - y, ...rest])
  }
  for (const { ring, ...one } of added) {
    const corners = ring.map(at), [x, y] = [0, 1].map(k => Math.floor(corners.reduce((sum, corner) => sum + corner[k], 0) / corners.length)), key = `${x}/${y}`
    if (tiles.has(key)) listOf(key).added.push({ ...one, ring: corners.map(([u, v]) => [u - x, v - y]) })
  }
  console.log(`Laser scan: ${fences.length} fences, ${added.length} roofs that the map has not and ${yards.rows.length / 8} trees and bushes, in ${Math.round(time)} ms.`)
  const { id } = scan, fresh = new Set((await show(lists)).flat())
  if (scan?.id !== id) return
  for (const { x, y, planted } of tiles.values()) if (planted && touches(placeOf(x, y), yards.reach, .71)) void trees({ x, y })
    .then(answer => self.postMessage({ op: 'trees', x, y, ...answer })).catch(() => {})
  if (!fresh.size) return
  // Now that they stand there, they are measured as all others are.
  const homes = (await homesNear())?.filter(home => fresh.has(home.id))
  if (!homes?.length || scan.id !== id) return
  remember(homes)
  scanner.postMessage({ id, homes, blocks: true, extra: true })
}

// What is new about the houses that he looks at from close by.
const held = new Held(), gates = new Held()
let shown = 0

/** Puts tiles together again with what the scan says about their houses, or a photograph about their drives: a Map from tile to { id: what is new }. */
const show = (found, what) => Promise.all([...found].map(async ([key, news]) => {
  const [x, y] = key.split('/').map(Number)
  try {
    const { fresh = [], ...better } = await ask('improve', { x, y, ...what ? { [what]: news } : news })
    if (!better.gone) self.postMessage({ op: 'better', x, y, ...better })
    return fresh
  } catch (error) {
    console.warn(`The measured roofs of ${key}: ${error.message}`)
    return []
  }
}))

// He tells where he looks as long as he is low. Once he has flown up nothing more comes, and then nobody looks at them from close by.
let quiet
function look(job) {
  const now = performance.now()
  held.look(job, now)
  gates.look(job, now)
  release(now)
  clearTimeout(quiet)
  if (held.waiting.size || gates.waiting.size) quiet = setTimeout(() => release(performance.now()), FRESH + 100)
}

function release(now) {
  // Each time a tile is put together again, so rather a few houses at once.
  if (!held.waiting.size && !gates.waiting.size || now - shown < 3000) return
  const free = held.release(now), moved = gates.release(now)
  if (!free.size && !moved.size) return
  shown = now
  void show(free, 'surveys')
  void show(moved, 'drives')
}

/** The simple roofs come first. The true forms of the houses follow in a few lots, those around him first. */
async function improve({ surveys, more, done, shaped, time, extra }) {
  const { homes, answer, whole } = scan, found = new Map()
  for (const [id, survey] of Object.entries(held.sift(surveys, id => homes.get(id), performance.now()))) {
    const key = homes.get(id)?.tile
    if (!key) continue
    if (!found.has(key)) found.set(key, {})
    found.get(key)[id] = survey
  }
  await show(found, 'surveys')
  if (done && shaped) console.log(`Laser scan: the true forms of ${shaped} houses took ${(time / 1000).toFixed(1)} s.`)
  // Who asks for the whole of it waits for the last lot.
  if (!extra && (whole ? done : !more)) self.postMessage({ id: answer, op: 'measure', found: Object.keys(surveys).length })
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
    centre = placed(job)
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
    const land = job.zoom > 17 ? (await ask('landscape', job).catch(() => undefined))?.land : undefined, lots = land ? undefined : (await ask('lots', job).catch(() => undefined))?.lots
    const { drives: seen, walks, bays, parked, white, roofs, pools, crowns, kinds, leafy, closed, woods, ponds, ...picture } = await painterOf((job.x + job.y) % PAINTERS).ask('photo', { ...job, lots, land: land && { rings: land.rings, ids: land.ids, shared: land.shared, streets: land.streets, wide: land.wide, stone: land.stone, circles: land.circles } })
    // Garages move to where the real drives end, so that the drive of the house and the one in the photograph are one.
    if (crowns?.length) Object.assign(placeOf(job.x, job.y), { sharp: crowns, kinds, leafy, closed, woods })
    // A door that turns into a garage while he looks at it would look like a fault, so that waits as the true forms do.
    const place = Object.assign(placeOf(job.x, job.y), seen && { through: true }), spots = seen && place.wide && middlesOf(land, place), drives = spots ? gates.sift(seen, id => spots.get(id), performance.now()) : seen
    const more = drives && Object.keys(drives).length || walks?.length || bays?.length || parked || white || pools?.length || roofs && Object.keys(roofs).length || ponds?.length
    const came = performance.now()
    if (more || crowns?.length) void (more ? ask('improve', { ...placed(job), drives, walks, bays, parked, white, roofs, pools, ponds }) : Promise.resolve()).then(async better => {
      if (better?.gone) return
      if (better) self.postMessage({ op: 'better', ...placed(job), ...better })
      // Before this line every drive, parked car, fence and roof has a guessed place or colour. Whoever takes pictures waits for it.
      if (better) console.log(`Tile ${keyOf(job.x, job.y)} stands as its photograph shows it, ${((performance.now() - came) / 1000).toFixed(1)} s after that came.`)
      // Trees that stood where the drives and walks are now move aside, and the sharp photograph knows more of them.
      if (placeOf(job.x, job.y).planted) self.postMessage({ op: 'trees', ...placed(job), ...await trees(job) })
    }).catch(error => console.warn(`The drives of ${keyOf(job.x, job.y)}: ${error.message}`))
    return picture
  },
  models: job => painterOf(0).ask('models', job),
  trees: job => {
    placeOf(job.x, job.y).planted = true
    return trees(job)
  },
}
self.onmessage = async ({ data: { id, op, ...job } }) => {
  if (op === 'measure') {
    void first(job)
    return measure({ id, ...job })
  }
  if (op === 'claims') {
    claims = job.list
    return [...tilers, ...painters.filter(Boolean)].forEach(tell)
  }
  // Where he is or will land, in tiles. No answer.
  if (op === 'eye') return look(job)
  if (op === 'here') return tilers.forEach(helper => void helper.ask('here', job).catch(() => {}))
  const { x, y, zoom } = job
  try {
    self.postMessage({ id, op, x, y, zoom, ...await WORK[op](job) })
  } catch (error) {
    self.postMessage({ id, op, x, y, zoom, error: error.message })
  }
}
