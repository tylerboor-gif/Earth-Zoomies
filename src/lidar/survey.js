// Real roofs for American homes: follows the player, has the laser scan around them read in a worker,
// and hands what it measures to the street tiles. Where there is no scan, nothing happens at all.
import { degreeMetres } from '../live-ground/recipe.js'
import { Turns } from '../turns.js'
import { fromTilePosition } from '../city/tile.js'

const REACH = 330
const BUDGET = 1.4e6 // points, some ten megabytes
const HEIGHT = 3000 // starts this far above the ground, so that a drop finds the houses measured
const STEP = 150 // metres to walk before the next piece of the scan
const CALM = 60 // metres a second over the ground. Whoever flies faster is not looking at roofs, but a fall counts as calm.
const CHECK = 700
const REST = 30000
const RETRY = 60000
const LARGEST = 1500, TALLEST = 26
const UNMEASURED = new Set(['tower', 'deco', 'monument', 'arcade', 'canopy', 'silo', 'office', 'parking'])
const inAmerica = (lat, lon) => lat > 17.5 && lat < 71.5 && lon > -179 && lon < -64.5

/**
 * onSurveys(tileKey, surveys) gets { building id: survey } for one street tile.
 * onGrid(grid) gets the height of everything above the ground, on one metre cells:
 *   { lat, lon, reach, size, height, marks, year }, see heightGrid() in grid.js and heightAt() below.
 */
export class LaserSurvey {
  constructor({ onSurveys, onGrid = () => {}, turns = new Turns() }) {
    this.turns = turns
    this.giveBack = () => {}
    this.onSurveys = onSurveys
    this.onGrid = onGrid
    this.nextCheck = 0
    this.nextJob = 0
  }

  update(lat, lon, height, ground, tiles) {
    const now = performance.now()
    if (now < this.nextCheck) return
    this.nextCheck = now + CHECK
    const { last } = this
    this.last = { lat, lon, now }
    const speed = last ? this.distance(last, lat, lon) / Math.max(.1, (now - last.now) / 1000) : Infinity
    if (height > HEIGHT || !inAmerica(lat, lon)) {
      if (this.worker && now > this.used + REST) this.stop()
      return
    }
    this.used = now
    const { spot } = this
    const far = spot ? this.distance(spot, lat, lon) : Infinity
    if (speed < CALM && (far > STEP || now > this.retryAfter)) this.begin(lat, lon, ground, now)
    else if (spot && far > REACH * 2 && !this.ready) this.cancel()
    if (this.ready) this.ask(tiles)
  }

  distance(spot, lat, lon) {
    const metres = degreeMetres(spot.lat)
    return Math.hypot((lat - spot.lat) * metres.north, (lon - spot.lon) * metres.east)
  }

  begin(lat, lon, expected, now) {
    try {
      this.worker ??= this.startWorker()
    } catch {
      this.nextCheck = Infinity
      return
    }
    this.giveBack()
    this.spot = { lat, lon, id: this.nextJob++ }
    this.ready = false
    this.asked = new Set()
    this.retryAfter = Infinity
    this.worker.postMessage({ ...this.spot, expected, reach: REACH, budget: BUDGET, index: new URL(`${import.meta.env.BASE_URL}world/lidar/sources.json`, document.baseURI).href })
  }

  /** Waits for a turn, and then has the worker do this. The turn ends with its answer. */
  async whenFree(message) {
    const { spot, worker } = this, release = await this.turns.take(2)
    if (this.spot !== spot || this.worker !== worker) return release()
    this.giveBack = release
    worker.postMessage(message)
  }

  cancel() {
    this.giveBack()
    this.worker?.postMessage({ stop: true })
    this.spot = undefined
    this.ready = false
  }

  startWorker() {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    this.homes = new Map()
    worker.onmessage = ({ data }) => {
      if (data.id !== this.spot?.id) return
      this.giveBack()
      if (data.waiting) return void this.whenFree({ begin: true })
      if (data.surveys) this.deliver(data)
      else if (data.ready) {
        this.ready = true
        this.nextCheck = 0
        const { grid, ...facts } = data
        this.facts = facts
        this.grid = grid
        this.onGrid(grid)
      } else if (data.retry) this.retryAfter = performance.now() + RETRY
    }
    worker.onerror = () => {
      this.stop()
      this.nextCheck = performance.now() + RETRY
    }
    return worker
  }

  /** Send the footprints that the scan covers and that nobody asked about yet, nearest street first. */
  ask(tiles) {
    const { spot, asked } = this
    const metres = degreeMetres(spot.lat), homes = []
    for (const tile of tiles) {
      const mark = `${tile.key}/${tile.suburbBuildings.length}`
      if (asked.has(mark)) continue
      asked.add(mark)
      for (const { id, rings, area, height, kind } of tile.suburbBuildings) {
        if (!id || rings.length > 1 || area > LARGEST || height > TALLEST || UNMEASURED.has(kind)) continue
        const at = fromTilePosition(tile, rings[0][0].x, rings[0][0].y)
        if (Math.max(Math.abs(at.lat - spot.lat) * metres.north, Math.abs(at.lon - spot.lon) * metres.east) > REACH - 25) continue
        this.homes.set(id, tile.key)
        homes.push({ id, ring: rings[0].map(({ x, y }) => {
          const { lat, lon } = fromTilePosition(tile, x, y)
          return [(lon - spot.lon) * metres.east, (lat - spot.lat) * metres.north]
        }) })
      }
    }
    if (homes.length) void this.whenFree({ id: spot.id, homes })
  }

  deliver({ surveys, asked, time }) {
    const byTile = new Map()
    for (const [id, survey] of Object.entries(surveys)) {
      const key = this.homes.get(id)
      if (!byTile.has(key)) byTile.set(key, {})
      byTile.get(key)[id] = survey
    }
    Object.assign(this.facts, { asked: (this.facts.asked ?? 0) + asked, measured: (this.facts.measured ?? 0) + Object.keys(surveys).length, fitting: time })
    for (const [key, found] of byTile) this.onSurveys(key, found)
  }

  stop() {
    this.giveBack()
    this.worker?.terminate()
    this.worker = this.spot = this.grid = this.homes = undefined
    this.ready = false
  }
}

/** Metres above the ground at a place, and its marks, or undefined off the grid. */
export function heightAt(grid, lat, lon) {
  const metres = degreeMetres(grid.lat)
  const x = Math.floor((lon - grid.lon) * metres.east + grid.reach), y = Math.floor((lat - grid.lat) * metres.north + grid.reach)
  if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) return undefined
  return { height: grid.height[y * grid.size + x] / 10, marks: grid.marks[y * grid.size + x] }
}
