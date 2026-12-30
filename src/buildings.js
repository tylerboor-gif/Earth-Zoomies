import { Cartesian3, Credit } from 'cesium'
import { largestBlock } from './city/blocks.js'
import { GRID_SIZE, ZOOM, contains, fromTilePosition, gridIndex, withThings } from './city/tile.js'
import { StreetLayer } from './city/layer.js'
import { heavyJob } from './lean-memory.js'
import { byTouch } from './phone/device.js'
import { SUNWARD } from './sun.js'
import { frontIn, frontUrl } from './riverfront/front.js'

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet'
const TILES = 2 ** ZOOM
const MAX_LATITUDE = 85.05112878
const MERCATOR_CIRCUMFERENCE = 40075016.6856
const STREAM_INTERVAL = 160
const WORKER_REST = 12000
const YARD_TILES = 24
const BUILDERS = !byTouch && globalThis.navigator?.hardwareConcurrency >= 6 ? 2 : 1
const MAX_REQUESTS = 4
const BODY_HEIGHT = 1.5
const WALL_CLEARANCE = 0.46
const ROOF_TOLERANCE = 0.1
// One cell for each pixel of the elevation map, so streets follow the same slopes as the ground.
const HEIGHT_CELLS = 128
const HEIGHT_GRID = HEIGHT_CELLS + 2
const QUALITY = {
  low: { radius: 1, tiles: 5, cache: 9, features: 2200, height: 3000, fine: 130 },
  balanced: { radius: 1, tiles: 9, cache: 13, features: 5500, height: 5000, fine: 225 },
  phone: { radius: 1, tiles: 5, cache: 6, features: 4000, height: 3600, fine: 170 },
  high: { radius: 2, tiles: 21, cache: 28, features: 9000, height: 6500, fine: 300 },
}
const SUN = new Cartesian3(...SUNWARD)
const BUILDING_CREDIT = 'Buildings and streets © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, Microsoft and others via <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps</a> · Roofs measured by <a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noopener">USGS 3DEP</a> and NOAA · Cars from the <a href="https://carla.org" target="_blank" rel="noopener">CARLA</a> simulator, CC BY 4.0, simplified, and based on "<a href="https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5" target="_blank" rel="noopener">Generic passenger car pack</a>" by <a href="https://sketchfab.com/comrade1280" target="_blank" rel="noopener">Comrade1280</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>'

const wrapped = x => ((x % TILES) + TILES) % TILES
const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

function toTile(lat, lon) {
  return {
    x: wrapped((lon + 180) / 360 * TILES),
    y: (1 - Math.asinh(Math.tan(clamp(lat, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI / 180)) / Math.PI) / 2 * TILES,
  }
}

function localX(x, tile) {
  const offset = x - tile.x
  return (offset - Math.round(offset / TILES) * TILES) * tile.extent
}

function roofHeightAt(building, x, y) {
  if (!building.gable) return building.roof
  // Wings overlap where their ridges meet, so the highest plane is the roof.
  let height = building.gable.eave
  for (const [a, b, c] of building.gable.triangles) {
    const divisor = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y)
    const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / divisor
    const v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / divisor
    const w = 1 - u - v
    if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) height = Math.max(height, u * a.z + v * b.z + w * c.z)
  }
  return height
}

function intersectsBody(building, altitude, x, y) {
  return altitude + BODY_HEIGHT > building.floor && altitude < roofHeightAt(building, x, y) - ROOF_TOLERANCE
}

function escapeCandidates(hit, point) {
  const { tile, building, x, y } = hit
  const meter = MERCATOR_CIRCUMFERENCE * Math.cos(point.lat * Math.PI / 180) / (TILES * tile.extent)
  const clearance = WALL_CLEARANCE / meter
  const options = []
  for (const ring of building.rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const edgeLength = Math.hypot(dx, dy)
      if (!edgeLength) continue
      const projection = clamp(((x - a.x) * dx + (y - a.y) * dy) / edgeLength ** 2, 0, 1)
      const onEdgeX = a.x + dx * projection
      const onEdgeY = a.y + dy * projection
      let nx = -dy / edgeLength
      let ny = dx / edgeLength
      if ((x - onEdgeX) * nx + (y - onEdgeY) * ny > 0) {
        nx = -nx
        ny = -ny
      }
      const exitX = onEdgeX + clearance * nx
      const exitY = onEdgeY + clearance * ny
      if (contains(building, exitX, exitY)) continue
      options.push({
        ...fromTilePosition(tile, exitX, exitY), altitude: point.altitude, normalEast: nx, normalNorth: -ny,
        distance: Math.hypot(exitX - x, exitY - y) * meter,
      })
    }
  }
  return options.sort((a, b) => a.distance - b.distance).slice(0, 5)
}

function intersectWall(building, ax, ay, bx, by, z0, z1, best) {
  if (contains(building, ax, ay)) return best
  const vx = bx - ax
  const vy = by - ay
  for (const ring of building.rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const wx = b.x - a.x
      const wy = b.y - a.y
      const denominator = vx * wy - vy * wx
      if (Math.abs(denominator) < 1e-8) continue
      const dx = a.x - ax
      const dy = a.y - ay
      const along = (dx * wy - dy * wx) / denominator
      const edge = (dx * vy - dy * vx) / denominator
      if (along < 0 || along > 1 || along >= (best?.fraction ?? Infinity) || edge < 0 || edge > 1) continue
      const altitude = z0 + (z1 - z0) * along
      if (!intersectsBody(building, altitude, ax + vx * along, ay + vy * along)) continue
      const after = along + 0.00001
      if (!contains(building, ax + vx * after, ay + vy * after)) continue
      const length = Math.hypot(wx, wy)
      // Orient the contact normal toward the exterior side the player approached from.
      const sign = -wy * vx + wx * vy > 0 ? -1 : 1
      best = { fraction: along, normalEast: -wy / length * sign, normalNorth: -wx / length * sign }
    }
  }
  return best
}

export class CityBuildings {
  constructor(scene, loadGroundSampler, photos, daylight, turns, uploads) {
    this.turns = turns
    this.scene = scene
    this.loadGroundSampler = loadGroundSampler
    this.layer = scene.primitives.add(new StreetLayer(SUN, photos, daylight, uploads))
    this.credit = new Credit(BUILDING_CREDIT, true)
    this.coverageKey = ''
    this.config = QUALITY.balanced
    this.tiles = new Map()
    this.wanted = new Set()
    this.pending = 0
    this.nextUpdate = 0
    this.builders = []
    this.nextJob = 0
    // The real drives of homes whose yards have been read from the photograph.
    this.yards = {}
  }

  setQuality(value) {
    const config = QUALITY[value] ?? QUALITY.balanced
    if (config === this.config) return
    this.config = config
    this.layer.fineReach = config.fine
    this.layer.detail = value === 'low' ? 0 : 1
    // Rebuild tiles only when the user changes the graphics profile.
    for (const tile of this.tiles.values()) this.remove(tile)
    this.nextUpdate = 0
  }

  /** Leave roads and trails out where a prepared place draws its own. */
  setPaved(area) {
    const [west, south, east, north] = (area ?? [0, 0, 0, 0]).map(value => value * Math.PI / 180)
    const { paved } = this.layer
    paved.x = west
    paved.y = south
    paved.z = east
    paved.w = north
  }

  setPhotoCoverage(regions) {
    const key = regions.join('|')
    if (key === this.coverageKey) return
    this.coverageKey = key
    const spots = this.layer.photoRegions.flat()
    spots.forEach((spot, i) => {
      ;[spot.x, spot.y, spot.z, spot.w] = regions[i] ?? [0, 0, 0, 0]
    })
    this.scene.requestRender()
  }

  async source() {
    if (!this.sourcePromise) {
      this.sourcePromise = fetch(import.meta.env?.VITE_OPENFREEMAP_TILEJSON || TILEJSON_URL,
        { signal: AbortSignal.timeout(8000) })
        .then(async response => {
          if (!response.ok) throw new Error('City tile metadata is unavailable')
          const { tiles } = await response.json()
          if (typeof tiles?.[0] !== 'string') throw new Error('City tile metadata is incomplete')
          return tiles[0]
        })
        .catch(error => { this.sourcePromise = undefined; throw error })
    }
    return this.sourcePromise
  }

  async bundledTiles() {
    if (!this.bundledPromise) {
      this.bundledPromise = fetch(`${import.meta.env.BASE_URL}world/buildings/tiles.json`)
        .then(async response => response.ok ? response.json() : undefined)
        .then(manifest => ({
          tiles: new Set(manifest?.zoom === ZOOM && Array.isArray(manifest.tiles) ? manifest.tiles : []),
          elevations: manifest?.elevations ?? {},
        }))
        .catch(() => ({ tiles: new Set(), elevations: {} }))
    }
    return this.bundledPromise
  }

  async loadVector(tile) {
    const manifest = await this.bundledTiles()
    const options = { signal: tile.controller.signal }
    if (manifest.tiles.has(tile.key)) {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}world/buildings/${tile.key}.pbf`, options)
        if (response.ok && !response.headers.get('Content-Type')?.includes('text/html')) {
          return { data: await response.arrayBuffer(), bundled: true, elevation: manifest.elevations[tile.key] }
        }
      } catch {
        if (tile.controller.signal.aborted) throw new Error('City tile loading canceled')
      }
    }
    const template = await this.source()
    const url = template.replace('{z}', ZOOM).replace('{x}', tile.x).replace('{y}', tile.y)
    const response = await fetch(url, options)
    // The map leaves out tiles where it knows of nothing. Homes can still stand there.
    if (response.status === 404) return { data: new ArrayBuffer(0), bundled: false }
    if (!response.ok) throw new Error('City tile is unavailable')
    return { data: await response.arrayBuffer(), bundled: false }
  }

  async load(tile) {
    this.pending++
    let terrainTimer
    try {
      const { data, bundled, elevation } = await this.loadVector(tile)
      const pendingSample = this.loadGroundSampler(tile.x, tile.y, ZOOM)
      // A bundled city stays playable while the live terrain provider is offline.
      const assumedElevation = Number.isFinite(elevation) ? elevation : 0
      const sample = bundled
        ? await Promise.race([pendingSample.catch(() => undefined), new Promise(resolve => {
          terrainTimer = setTimeout(resolve, 1100)
        })])
        : await pendingSample
      if (tile.controller.signal.aborted || !this.wanted.has(tile.key)) {
        this.remove(tile)
        return
      }
      await this.placeTile(tile, data, sample ?? (() => assumedElevation))
      if (!sample) {
        // A delayed DEM must move the original fallback mesh and its collision
        // index together. Rebuild only if the incoming surface is different.
        void pendingSample.then(loaded => {
          if (this.tiles.get(tile.key) !== tile || tile.controller.signal.aborted) return
          const changed = [[0.5, 0.5], [0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]]
            .some(([x, y]) => Math.abs(loaded(x, y) - assumedElevation) > 0.5)
          if (changed) return this.placeTile(tile, data, loaded)
        }).catch(() => {})
      }
    } catch (error) {
      if (!tile.controller?.signal.aborted) console.warn(`The streets of tile ${tile.key} could not be built.`, error)
      if (this.tiles.get(tile.key) === tile) tile.retryAfter = performance.now() + 25000
    } finally {
      clearTimeout(terrainTimer)
      this.pending--
    }
  }

  /** Hand the heights and the map to the worker, which sends back walls, roofs and roads. */
  async placeTile(tile, streets, sample, again = false) {
    // The time limit is for the network. A tile that waits its turn to be built must not be dropped.
    clearTimeout(tile.timeout)
    tile.source = { streets, sample }
    const grid = new Float32Array(HEIGHT_GRID * HEIGHT_GRID)
    for (let j = 0; j < HEIGHT_GRID; j++) for (let i = 0; i < HEIGHT_GRID; i++) grid[j * HEIGHT_GRID + i] = sample((i - .5) / HEIGHT_CELLS, (j - .5) / HEIGHT_CELLS)
    const corner = (u, v) => fromTilePosition({ x: tile.x, y: tile.y, extent: 1 }, u, v), first = corner(0, 0), last = corner(1, 1)
    const front = frontUrl(frontIn({ west: first.lon, north: first.lat, east: last.lon, south: last.lat }))
    const built = await heavyJob(1, () => this.tiles.get(tile.key) === tile && this.compose({ x: tile.x, y: tile.y, front, streets, grid, gridSize: HEIGHT_GRID, maximum: this.config.features, ground: this.groundWanted, refinements: { ...tile.refinements, yards: this.yards[tile.key] }, known: again ? tile.suburbBuildings.length : undefined, surveyed: again && tile.surveyed }))
    if (this.tiles.get(tile.key) !== tile || tile.controller.signal.aborted) return
    this.layer.renew(tile)
    if (built.changes) {
      // The same footprints with better roofs. The grid of the tile holds these very objects.
      const { changes, things, ...rest } = built
      Object.assign(tile, rest)
      // Once the drives are known, cars stand on them. They are as solid as those before.
      tile.cells = withThings(tile.cells, things, tile.extent)
      for (const [index, change] of changes) Object.assign(tile.suburbBuildings[index], change)
      this.layer.add(tile)
      this.scene.requestRender()
      return
    }
    Object.assign(tile, built, { ready: true, visible: this.wanted.has(tile.key), version: (tile.version ?? 0) + 1 })
    // Many homes come from a second map. When it did not answer, ask it again a few times.
    if (built.incomplete && (tile.repairs = (tile.repairs ?? 0) + 1) <= 3) tile.stale = performance.now() + 30000
    tile.sampleGround = (u, v) => sampleGrid(tile.groundGrid, tile.groundGridSize, u, v)
    this.layer.add(tile)
    this.scene.requestRender()
  }

  /** Homes whose drive the photograph shows. Their tiles are built again with the garage where it belongs. */
  setYards(homes) {
    const fresh = new Set()
    for (const { id, lat, lon, driveway } of homes) {
      if (!driveway) continue
      const { x, y } = toTile(lat, lon), key = `${Math.floor(x)}/${Math.floor(y)}`
      const known = this.yards[key] ??= {}
      if (known[id]) continue
      known[id] = driveway
      fresh.add(key)
    }
    for (const key of Object.keys(this.yards).slice(0, -YARD_TILES)) if (!this.tiles.has(key)) delete this.yards[key]
    for (const key of fresh) if (this.tiles.get(key)?.source) this.refine(key, {})
  }

  /**
   * Better knowledge about one tile, such as { surveys: { building id: survey } }. Every kind of
   * knowledge adds to what the tile already has, and the tile is built again when there is time.
   */
  refine(key, refinements) {
    const tile = this.tiles.get(key)
    if (!tile) return
    tile.refinements ??= {}
    for (const [kind, found] of Object.entries(refinements)) tile.refinements[kind] = { ...tile.refinements[kind], ...found }
    tile.stale = performance.now()
  }

  /** New streets come first, and nobody's roof changes under their feet. */
  rebuildStale(lat, lon, height) {
    // Once the photograph and the scan have both been read, one new building of the tile takes in all they found.
    if (this.pending || this.rebuilding || !this.turns.idle) return
    const over = height < 40 && [...this.footprintsAt(lat, lon)].length > 0
    const tile = this.tiles.get([...this.wanted].find(key => this.tiles.get(key)?.stale <= performance.now() && this.tiles.get(key).ready))
    if (!tile || over) return
    this.rebuilding = true
    const turn = this.turns.take(3)
    tile.stale = undefined
    void this.placeTile(tile, tile.source.streets, tile.source.sample, true).catch(() => { tile.stale = performance.now() + 20000 }).finally(async () => {
      (await turn)()
      this.rebuilding = false
    })
  }

  /** True once every wanted tile around the player is built. */
  get settled() {
    return Boolean(this.wanted?.size) && [...this.wanted].every(key => this.tiles.get(key)?.ready || this.tiles.get(key)?.retryAfter)
  }

  /** Google's ground needs the lawns, streets and trees as shapes too. Nothing else does, so tiles leave them out until then. */
  wantGround() {
    if (this.groundWanted) return
    this.groundWanted = true
    for (const tile of [...this.tiles.values()]) this.remove(tile)
    this.nextUpdate = 0
  }

  compose(job) {
    // Two builders side by side, so that a dense city stands as soon as a plain one used to.
    let builder = this.builders.reduce((a, b) => a && a.jobs.size <= b.jobs.size ? a : b, undefined)
    if (!builder || builder.jobs.size && this.builders.length < BUILDERS) this.builders.push(builder = this.startWorker())
    const id = this.nextJob++
    return new Promise((resolve, reject) => {
      builder.jobs.set(id, { resolve, reject })
      builder.worker.postMessage({ id, job })
    })
  }

  startWorker() {
    const worker = new Worker(new URL('./city/worker.js', import.meta.url), { type: 'module' })
    const builder = { worker, jobs: new Map() }
    const retire = () => { this.builders = this.builders.filter(other => other !== builder) }
    const settle = (id, action) => {
      const job = builder.jobs.get(id)
      builder.jobs.delete(id)
      if (job) action(job)
      // An idle worker keeps the scrap of its last tiles until it stops.
      clearTimeout(builder.rest)
      const stop = () => {
        if (builder.jobs.size) return
        worker.terminate()
        retire()
      }
      if (builder.jobs.size) return
      // A phone has no room for the scrap. There every tile gets a fresh worker.
      if (byTouch) stop()
      else builder.rest = setTimeout(stop, WORKER_REST)
    }
    worker.onmessage = ({ data: { id, tile, error } }) => settle(id, job => error ? job.reject(new Error(error)) : job.resolve(tile))
    worker.onerror = event => {
      retire()
      for (const id of [...builder.jobs.keys()]) settle(id, job => job.reject(new Error(event.message || 'The street builder stopped.')))
    }
    return builder
  }

  setRendering(render) {
    this.renderEnabled = render
    const visible = Boolean(render && this.inRange)
    if (visible && !this.surfaceTextures) {
      this.surfaceTextures = new Image()
      this.surfaceTextures.onload = () => {
        this.layer.surfaceImage = this.surfaceTextures
        this.scene.requestRender()
      }
      this.surfaceTextures.src = `${import.meta.env.BASE_URL}world/materials/city-surfaces.webp`
    }
    if (this.layer.show !== visible) {
      this.layer.show = visible
      const credits = this.scene.frameState.creditDisplay
      if (visible) credits.addStaticCredit(this.credit)
      else credits.removeStaticCredit(this.credit)
      this.scene.requestRender()
    }
  }

  update(lat, lon, height) {
    this.inRange = height <= this.config.height && Math.abs(lat) < MAX_LATITUDE
    this.setRendering(this.renderEnabled !== false)
    if (!this.inRange) return
    const now = performance.now()
    if (now < this.nextUpdate) return
    this.nextUpdate = now + STREAM_INTERVAL
    const center = toTile(lat, lon)
    const tileX = Math.floor(center.x)
    const tileY = Math.floor(center.y)
    const candidates = []
    for (let dy = -this.config.radius; dy <= this.config.radius; dy++) {
      const y = tileY + dy
      if (y < 0 || y >= TILES) continue
      for (let dx = -this.config.radius; dx <= this.config.radius; dx++) {
        const x = wrapped(tileX + dx)
        candidates.push({ x, y, key: `${x}/${y}`, distance: (tileX + dx + 0.5 - center.x) ** 2 + (y + 0.5 - center.y) ** 2 })
      }
    }
    candidates.sort((a, b) => a.distance - b.distance)
    candidates.length = Math.min(candidates.length, this.config.tiles)
    this.wanted = new Set(candidates.map(tile => tile.key))
    for (const tile of this.tiles.values()) {
      const wanted = this.wanted.has(tile.key)
      tile.visible = wanted
      if (!wanted && !tile.ready) this.remove(tile)
    }
    for (const tile of candidates) {
      const existing = this.tiles.get(tile.key)
      if (existing && !(existing.retryAfter <= now)) {
        existing.used = now
        continue
      }
      if (this.pending >= MAX_REQUESTS) continue
      if (existing) this.remove(existing)
      const controller = new AbortController()
      const record = { ...tile, used: now, controller, timeout: setTimeout(() => controller.abort(), 25000) }
      this.tiles.set(tile.key, record)
      void this.load(record).finally(() => clearTimeout(record.timeout))
    }
    this.rebuildStale(lat, lon, height)
    const cached = [...this.tiles.values()].filter(tile => !this.wanted.has(tile.key)).sort((a, b) => a.used - b.used)
    for (const tile of cached) {
      if (this.tiles.size <= this.config.cache) break
      this.remove(tile)
    }
  }

  /** Free every tile that is not around this spot. */
  keepOnly(lat, lon) {
    const center = toTile(lat, lon)
    for (const tile of this.tiles.values()) {
      const across = Math.abs(tile.x + .5 - center.x)
      if (Math.max(Math.min(across, TILES - across), Math.abs(tile.y + .5 - center.y)) > this.config.radius + 1) this.remove(tile)
    }
    this.nextUpdate = 0
  }

  remove(tile) {
    if (this.tiles.get(tile.key) !== tile) return
    tile.controller.abort()
    this.layer.remove(tile)
    this.tiles.delete(tile.key)
  }

  *footprintsAt(lat, lon) {
    if (!this.inRange) return
    const point = toTile(lat, lon)
    for (const tile of this.tiles.values()) {
      if (!tile.ready || !this.wanted.has(tile.key)) continue
      const x = localX(point.x, tile)
      const y = (point.y - tile.y) * tile.extent
      const buffer = tile.extent * 0.18
      if (x < -buffer || y < -buffer || x > tile.extent + buffer || y > tile.extent + buffer) continue
      const cell = tile.cells[gridIndex(y, tile.extent) * GRID_SIZE + gridIndex(x, tile.extent)]
      for (const building of cell) {
        if (contains(building, x, y)) yield { tile, building, x, y }
      }
    }
  }

  /** The highest roof here. From below a railway deck or a canopy, its top is not the ground: from is how high the player is. */
  getRoof(lat, lon, from = Infinity) {
    let roof
    for (const { building, x, y } of this.footprintsAt(lat, lon)) if (!(building.bottom > 2 && building.floor >= from + BODY_HEIGHT)) roof = Math.max(roof ?? -Infinity, roofHeightAt(building, x, y))
    return roof
  }

  /** Whether the street map shows a river, lake or sea here. Undefined where no tile is loaded, or its map (the packaged one of Sydney) leaves water out. */
  isWater(lat, lon) {
    if (!this.inRange) return undefined
    const point = toTile(lat, lon)
    const tile = this.tiles.get(`${Math.floor(point.x)}/${Math.floor(point.y)}`)
    if (!tile?.ready || !tile.groundWater) return undefined
    for (const { extent, rings } of tile.groundWater) {
      const x = (point.x - tile.x) * extent
      const y = (point.y - tile.y) * extent
      let inside = false
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i], b = ring[j]
          if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
        }
      }
      if (inside) return true
    }
    return false
  }

  resolveInterior(position) {
    const interiorsAt = point => [...this.footprintsAt(point.lat, point.lon)]
      .filter(({ building, x, y }) => intersectsBody(building, position.altitude, x, y))
    const initial = interiorsAt(position)
    if (!initial.length) return undefined
    // A doorway can be shared by multiple overlapping footprints. Try nearby
    // exits in distance order and keep going if an exit enters a second solid.
    const queue = initial.flatMap(hit => escapeCandidates(hit, position))
    const visited = new Set()
    for (let attempt = 0; queue.length && attempt < 36; attempt++) {
      queue.sort((a, b) => a.distance - b.distance)
      const candidate = queue.shift()
      const key = `${candidate.lat.toFixed(8)}/${candidate.lon.toFixed(8)}`
      if (visited.has(key)) continue
      visited.add(key)
      const inside = interiorsAt(candidate)
      if (!inside.length) {
        const { distance, ...resolved } = candidate
        return resolved
      }
      for (const hit of inside) {
        for (const exit of escapeCandidates(hit, candidate)) {
          queue.push({ ...exit, distance: candidate.distance + exit.distance })
        }
      }
    }
    return undefined
  }

  trace(from, to) {
    if (!this.inRange || (from.lat === to.lat && from.lon === to.lon)) return undefined
    const start = toTile(from.lat, from.lon)
    const end = toTile(to.lat, to.lon)
    let best
    for (const tile of this.tiles.values()) {
      if (!tile.ready || !this.wanted.has(tile.key) || Math.min(from.altitude, to.altitude) >= tile.maxRoof) continue
      const ax = localX(start.x, tile)
      const ay = (start.y - tile.y) * tile.extent
      const bx = localX(end.x, tile)
      const by = (end.y - tile.y) * tile.extent
      const buffer = tile.extent * 0.18
      if (Math.max(ax, bx) < -buffer || Math.max(ay, by) < -buffer
        || Math.min(ax, bx) > tile.extent + buffer || Math.min(ay, by) > tile.extent + buffer) continue
      const lowX = gridIndex(Math.min(ax, bx), tile.extent)
      const lowY = gridIndex(Math.min(ay, by), tile.extent)
      const highX = gridIndex(Math.max(ax, bx), tile.extent)
      const highY = gridIndex(Math.max(ay, by), tile.extent)
      const checked = new Set()
      for (let y = lowY; y <= highY; y++) {
        for (let x = lowX; x <= highX; x++) {
          for (const building of tile.cells[y * GRID_SIZE + x]) {
            if (checked.has(building)) continue
            checked.add(building)
            best = intersectWall(building, ax, ay, bx, by, from.altitude, to.altitude, best)
          }
        }
      }
    }
    return best
  }

  /**
   * The largest block of streets around the player that is fully drawn, in degrees. One tile that is
   * late or failed must not bring back the plain blocks on top of all the others.
   */
  get drawnArea() {
    if (!this.layer.show || !this.wanted.size) return undefined
    const wanted = [...this.wanted].map(key => key.split('/').map(Number))
    const drawn = (x, y) => {
      const tile = this.tiles.get(`${x}/${y}`)
      return this.wanted.has(`${x}/${y}`) && tile?.ready && (tile.former || !tile.mesh && tile.draw?.sent.done !== false)
    }
    const block = largestBlock(wanted, drawn)
    if (!block) return undefined
    const { left, right, top, bottom } = block
    const corner = (x, y) => fromTilePosition({ x: 0, y: 0, extent: 1 }, x, y)
    return { west: corner(left, 0).lon, east: right === TILES ? 180 : corner(right, 0).lon, north: corner(0, top).lat, south: corner(0, bottom).lat }
  }

  getReadyTiles() {
    const ready = []
    for (const tile of this.tiles.values()) {
      if (tile.ready && this.wanted.has(tile.key)) ready.push(tile)
    }
    return ready
  }

  dispose() {
    for (const tile of this.tiles.values()) this.remove(tile)
    if (this.layer.show) this.scene.frameState.creditDisplay.removeStaticCredit(this.credit)
    this.scene.primitives.remove(this.layer)
    for (const { worker, rest } of this.builders) {
      clearTimeout(rest)
      worker.terminate()
    }
  }
}

function sampleGrid(grid, size, u, v) {
  const fx = clamp(u, 0, 1) * (size - 1), fy = clamp(v, 0, 1) * (size - 1)
  const x = Math.min(size - 2, Math.floor(fx)), y = Math.min(size - 2, Math.floor(fy))
  const i = y * size + x
  const top = grid[i] + (grid[i + 1] - grid[i]) * (fx - x), bottom = grid[i + size] + (grid[i + size + 1] - grid[i + size]) * (fx - x)
  return top + (bottom - top) * (fy - y)
}
