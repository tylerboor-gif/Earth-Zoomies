import { gizaNoise as noise } from './giza-layout.js'

// The town plan of Halicarnassus, "like the seats of a theatre" as Vitruvius says: level streets curve around
// the harbor one above the other, each held up by a wall, and stepped lanes run straight up between them.
// All in local metres. A place in town is (q, a): how far from the middle of the harbor, and in which direction.

export const TOWN = Object.freeze({ x: 20, z: 470, wide: 1.12, first: 170, band: 30, bands: 20, street: 5.2, lane: 2.1, from: -Math.PI * 1.13, to: Math.PI * .13, turn: .155 })
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

export const townSpot = (q, a) => [TOWN.x + Math.cos(a) * q * TOWN.wide, TOWN.z + Math.sin(a) * q]
export const townPlace = (x, z) => { const u = (x - TOWN.x) / TOWN.wide, v = z - TOWN.z; let a = Math.atan2(v, u); if (a > Math.PI / 2) a -= Math.PI * 2; return [Math.hypot(u, v), a] }
/** Where the houses end and the orchards begin. */
export const townEdge = a => 665 + 130 * (noise(a * 2.2 + 40, 3) - .4) + 60 * (noise(a * 9 + 40, 8) - .5)
/** Half as many metres again between lanes would be a long way round, so outer streets have twice as many. */
export const laneTurn = k => TOWN.first + k * TOWN.band > 420 ? TOWN.turn / 2 : TOWN.turn
/** Metres along the street to the middle of the nearest lane. */
export function laneGap(k, q, a) {
  const turn = laneTurn(k), n = Math.round((a - TOWN.from) / turn)
  return Math.abs(a - TOWN.from - n * turn) * q
}

/** Turns bare slopes into the town's terraces. bare(x, z) is the slope; room(x, z) the metres to the nearest place kept free, below zero inside it. */
export function createTerraces(bare, room) {
  const levels = new Map()
  /** The ground under band k at angle a. */
  const level = (k, a) => {
    const n = Math.floor(a * 400), f = a * 400 - n
    const at = i => { const key = k * 8192 + i + 4096; let y = levels.get(key); if (y === undefined) levels.set(key, y = bare(...townSpot(TOWN.first + (k + .5) * TOWN.band, i / 400))); return y }
    return at(n) * (1 - f) + at(n + 1) * f
  }
  /** Metres inside the town, below zero outside. */
  const inside = (x, z) => {
    const [q, a] = townPlace(x, z)
    if (a < TOWN.from || a > TOWN.to) return -20
    return Math.max(-20, Math.min(q - TOWN.first, townEdge(a) - q, TOWN.first + TOWN.bands * TOWN.band - 1 - q, (a - TOWN.from) * q, (TOWN.to - a) * q, room(x, z)))
  }
  const height = (x, z) => {
    const natural = bare(x, z)
    if (natural < 1) return natural
    const held = smooth(inside(x, z), 0, 3.5)
    if (!held) return natural
    const [q, a] = townPlace(x, z), k = Math.floor((q - TOWN.first) / TOWN.band), t = (q - TOWN.first) / TOWN.band - k
    let y = level(k, a)
    if (laneGap(k, q, a) < TOWN.lane) y += (level(k + 1, a) - y) * t
    else y += (level(k + 1, a) - y) * smooth(t * TOWN.band, TOWN.band - .5, TOWN.band - .05)
    return natural + (y - natural) * held
  }
  return { level, inside, height }
}
