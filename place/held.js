// A house that learns its true form changes its shape. From far away, or while he falls, nobody sees it happen. From close by it would look like a fault, so what is
// new about the houses that he looks at from there waits until he looks elsewhere or has gone on.
const CLOSE = 60
// For how long it counts where he looked, in milliseconds.
export const FRESH = 4000
// Half of what he sees, and a little more: the cosine of 62 degrees.
const WIDE = .47
const NORTH = 111195

export class Held {
  constructor() {
    this.waiting = new Map()
  }

  /** Where he is and a spot before him, in degrees. Only told while he is free and low above the ground. */
  look({ lat, lon, toLat, toLon }, now) {
    const east = NORTH * Math.cos(lat * Math.PI / 180), dir = [(toLon - lon) * east, (toLat - lat) * NORTH], long = Math.hypot(...dir)
    this.eye = { lat, lon, east, now, dir: dir.map(value => value / (long || 1)) }
  }

  /** at: { lat, lon, size }, the middle of a house and how far it reaches, in metres. */
  sees({ lat, lon, size }, now) {
    const { eye } = this
    if (!eye || now - eye.now > FRESH) return false
    const x = (lon - eye.lon) * eye.east, y = (lat - eye.lat) * NORTH, away = Math.hypot(x, y)
    return away < size + 8 || away < CLOSE + size && (x * eye.dir[0] + y * eye.dir[1]) / away > WIDE
  }

  /** news: { id: what is new }. whereOf(id): { tile, lat, lon, size }. Keeps those that he looks at, and returns the others. */
  sift(news, whereOf, now) {
    const open = {}
    for (const [id, one] of Object.entries(news)) {
      const where = whereOf(id)
      if (where && this.sees(where, now)) this.waiting.set(id, { one, where })
      else {
        this.waiting.delete(id)
        open[id] = one
      }
    }
    while (this.waiting.size > 400) this.waiting.delete(this.waiting.keys().next().value)
    return open
  }

  /** Those that nobody looks at any more, by tile: Map from tile to { id: what is new }. */
  release(now) {
    const free = new Map()
    for (const [id, { one, where }] of this.waiting) {
      if (this.sees(where, now)) continue
      this.waiting.delete(id)
      if (!free.has(where.tile)) free.set(where.tile, {})
      free.get(where.tile)[id] = one
    }
    return free
  }
}

/** The middles of the homes of a tile, for Held: by their names, from their outlines across and down the tile. */
export function middlesOf({ rings, ids }, { x, y, lat, lon, wide }) {
  const east = NORTH * Math.cos(lat * Math.PI / 180), spots = new Map()
  for (let at = 0, index = 0; at < rings.length; index++) {
    const us = [], vs = []
    for (let k = rings[at++]; k > 0; k--, at += 2) { us.push(rings[at]); vs.push(rings[at + 1]) }
    const [left, right, top, bottom] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)]
    spots.set(ids[index], { tile: `${x}/${y}`, lat: lat + (.5 - (top + bottom) / 2) * wide / NORTH, lon: lon + ((left + right) / 2 - .5) * wide / east, size: Math.hypot(right - left, bottom - top) / 2 * wide })
  }
  return spots
}
