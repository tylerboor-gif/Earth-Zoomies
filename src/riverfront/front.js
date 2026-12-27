import { degreeMetres } from '../live-ground/recipe.js'
import { REPLACED } from './replaced.js'

// Rivers with built-up banks: streets high above the water, quays far below them, and bridges between.
// No elevation map has walls in it, so these places bring their own heights, measured by a laser scan and
// baked by tools/riverfront/bake.py. Everything that asks how high the ground is there asks here first.
export const FRONTS = [
  { name: 'chicago', west: -87.6399, east: -87.6121, south: 41.8851, north: 41.8944, reach: .03 },
]

/** Which kind of place a spot is. OPEN: outside of the banks, where only the lie of the land is known. */
export const OPEN = 0, QUAY = 1, STREET = 2, BRIDGE = 3, WATER = 4, ARCADE = 5
// A street over another street, or over the water, is this thick with its girders.
export const DECK = 1.1
const BLEND = 60
// The hidden ground stays this far under the paving, and is never higher than the lowest thing nearby.
const UNDER = .4, NEARBY = 9
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

export const frontNear = (lat, lon, more = 0) => FRONTS.find(({ west, east, south, north }) => lon > west - more && lon < east + more && lat > south - more && lat < north + more)
export const frontIn = ({ west, east, south, north }) => FRONTS.find(front => west < front.east && east > front.west && south < front.north && north > front.south)

export class Riverfront {
  constructor(data) {
    // The plan's triangles are for the builder. surface() asks for heights.
    const { surface: skin, ...rest } = data
    Object.assign(this, rest, { skin })
    const [lat, lon] = data.origin
    this.lat = lat
    this.lon = lon
    this.metres = degreeMetres(lat)
    const [, , wide, high] = data.area
    this.kinds = new Uint8Array(wide * high)
    for (let i = 0, at = 0; i < data.mask.length; i += 2) {
      this.kinds.fill(data.mask[i], at, at + data.mask[i + 1])
      at += data.mask[i + 1]
    }
  }

  /** Buildings of the map that the plan draws itself. */
  get replaced() { return REPLACED[this.name] ?? [] }

  /** Metres east and north of the origin of the plan. */
  local(lat, lon) {
    return [(lon - this.lon) * this.metres.east, (lat - this.lat) * this.metres.north]
  }

  place(x, y) {
    return [this.lat + y / this.metres.north, this.lon + x / this.metres.east]
  }

  kind(x, y) {
    const [x0, y0, wide, high] = this.area, i = Math.floor(x - x0), j = Math.floor(y - y0)
    return i < 0 || j < 0 || i >= wide || j >= high ? OPEN : this.kinds[j * wide + i]
  }

  read(list, columns, step, x, y) {
    const [x0, y0] = this.area, rows = list.length / columns
    const fx = clamp((x - x0) / step, 0, columns - 1.001), fy = clamp((y - y0) / step, 0, rows - 1.001), i = Math.floor(fx), j = Math.floor(fy)
    const u = fx - i, v = fy - j, at = j * columns + i
    return ((list[at] * (1 - u) + list[at + 1] * u) * (1 - v) + (list[at + columns] * (1 - u) + list[at + columns + 1] * u) * v) / 100 + 170
  }

  /** The building of the map here that has a shape of its own in this plan. part: how high it is, when it is part of a larger building. */
  replaces(x, y, area, part = 0) {
    const found = this.replaced.find(({ at, reach, tall = 0 }) => (part ? tall > 0 && part >= tall : !tall) && Math.hypot(at[0] - x, at[1] - y) < reach)
    if (found || part || area > 160) return found
    // The map draws the bridge tenders' houses as well.
    return Object.values(this.bridges).some(({ a, b, wide }) => [a, b].some(end => Math.hypot(end[0] - x, end[1] - y) < wide / 2 + 13)) ? { solid: false } : undefined
  }

  /** How far up the broad steps a spot is, from 0 at their foot to 1 at the street. Undefined beside them. */
  climb(x, y) {
    const [west, east, foot, head] = this.steps ?? []
    return x > west && x < east && y < foot && y > head - 1.5 ? Math.min(1, (foot - y) / (foot - head)) : undefined
  }

  quay(x, y) { return this.read(this.low, this.columns, this.step, x, y) }
  street(x, y) { return this.read(this.high, this.columns, this.step, x, y) }

  /** What one stands on when nothing is overhead: streets, bridges, quays, or the water. Undefined off the banks. */
  surface(x, y) {
    const kind = this.kind(x, y)
    return kind === OPEN ? undefined : kind === WATER ? this.water : kind === QUAY ? this.ascent(x, y) : this.street(x, y)
  }

  ascent(x, y) {
    const low = this.quay(x, y), up = this.climb(x, y)
    return up === undefined ? low : low + (this.street(x, y) - low) * up
  }

  /** The lowest of them, under bridges and in the lower street. */
  bottom(x, y) {
    const kind = this.kind(x, y)
    return kind === OPEN ? undefined : kind === WATER || kind === BRIDGE ? this.water : kind === STREET ? this.street(x, y) : kind === QUAY ? this.ascent(x, y) : this.quay(x, y)
  }

  /** The street or bridge that spans this spot, with nothing solid under it. */
  overhead(x, y) {
    const kind = this.kind(x, y)
    if (kind !== BRIDGE && kind !== ARCADE) return undefined
    const top = this.street(x, y)
    return { top, under: top - DECK }
  }

  around(x, y, height, found) {
    const [x0, y0, wide, high] = this.area, edge = Math.min(x - x0, y - y0, x0 + wide - x, y0 + high - y)
    if (edge <= 0) return height
    const share = clamp(edge / BLEND, 0, 1)
    return height + ((found ?? this.read(this.land, this.landColumns, this.landStep, x, y)) - height) * share * share * (3 - 2 * share)
  }

  /** How high streets and buildings stand in a place where the map says `height`. */
  built(lat, lon, height) {
    const [x, y] = this.local(lat, lon)
    return this.around(x, y, height, this.surface(x, y))
  }

  /** The lowest floor there. Anything over it is overhead(). */
  floor(lat, lon, height) {
    const [x, y] = this.local(lat, lon)
    return this.around(x, y, height, this.bottom(x, y))
  }

  /** The hidden ground in a place where the map says `height`: level with the water around it, and under all paving. */
  terrain(x, y, height) {
    if (this.kind(x, y) === OPEN) return this.around(x, y, height)
    let found = Infinity
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const other = this.bottom(x + i * NEARBY, y + j * NEARBY)
      if (other !== undefined && other < found) found = other
    }
    return this.around(x, y, height, found > this.water ? found - UNDER : found)
  }

  /** Whether water should be painted on the hidden ground here. */
  wet(x, y) {
    if (this.kind(x, y) === OPEN) return false
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (this.bottom(x + i * NEARBY, y + j * NEARBY) === this.water) return true
    return false
  }
}

export const frontUrl = front => front && new URL(`${import.meta.env?.BASE_URL ?? './'}world/riverfront/${front.name}.json`, document.baseURI).href

const loading = new Map()

/** The plan of a riverfront by its address, read once. Undefined when it does not arrive. */
export function loadFront(url) {
  if (!url) return Promise.resolve(undefined)
  if (!loading.has(url)) {
    loading.set(url, fetch(url).then(answer => {
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
      return answer.json()
    }).then(data => new Riverfront(data)).catch(error => {
      console.warn('A riverfront could not load.', error)
      loading.delete(url)
      return undefined
    }))
  }
  return loading.get(url)
}
