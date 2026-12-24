import { gizaNoise as noise } from './giza-layout.js'
import { riverCenter, riverWidth } from './babylon-life.js'

// The plan of Babylon. Local metres: +x east, +y up, +z south. A visitor comes from the south along the
// Processional Way, through the Ishtar Gate in the double city wall, and stands before the Hanging Gardens.
// Under the lowest terrace lies a vaulted hall; a shaft of light rises from it through all the terraces to
// the blue palace on top, and behind that the ziggurat fills the north.

export const TERRACES = Object.freeze([
  { width: 150, depth: 136, z: -62, y: 15 },
  { width: 118, depth: 104, z: -72, y: 26 },
  { width: 88, depth: 76, z: -80, y: 36 },
  { width: 62, depth: 54, z: -87, y: 45 },
].map(t => Object.freeze({ ...t, half: t.width / 2, front: t.z + t.depth / 2, back: t.z - t.depth / 2 })))

/** Flights of steps: they rise from z1 (at height y0) to z0 (at y1). The first flight is doubled, left and right of the way in. */
export const STAIRS = Object.freeze([
  { x: -28, half: 6, z0: 6, z1: 36, y0: 0, y1: 15 }, { x: 28, half: 6, z0: 6, z1: 36, y0: 0, y1: 15 },
  { x: 0, half: 7, z0: -20, z1: -3, y0: 15, y1: 26 },
  { x: 0, half: 6, z0: -42, z1: -26, y0: 26, y1: 36 },
  { x: 0, half: 5.5, z0: -60, z1: -46, y0: 36, y1: 45 },
])

/** The hall inside the lowest terrace: a nave between two aisles, crossed by thick walls with three arches each. */
export const HALL = Object.freeze({
  floor: 1, top: 13, half: 21, z0: -93, z1: 2,
  portal: { half: 7, spring: 6.4, z: 6 },
  nave: { half: 7, spring: 5.5 }, aisle: { x: 15.75, half: 4.75, spring: 5.5 },
  wall: 1.2, walls: [-9, -20, -31, -42, -53, -64, -82],           // half thickness and middles of the cross walls
  pool: { half: 3.2, z0: -60, z1: -12, level: .55 },               // sunk into the floor of the nave
  basin: { half: 6, z0: -77.6, z1: -67, level: .7 },                 // under the shaft
})
export const SHAFT = Object.freeze({ half: 7, z0: -76.6, z1: -66 })
/** Wells of light over the aisles, open to the lowest terrace. */
export const WELLS = Object.freeze([-1, 1].flatMap(s => [[-7.4, -.6], [-18.4, -10.4]].map(([z0, z1]) => ({ x: s * 15.75, half: 4.2, z0, z1 }))))

/** The palace on the top terrace: a broad throne hall behind a gate with two towers, open again to the north. */
export const PALACE = Object.freeze({
  y: 45, half: 23, front: -84, back: -104, thick: 2.2, height: 13.4, ceiling: 12.2,
  door: { half: 5, spring: 6.6 }, tower: { x: 9.6, half: 3.7, deep: 3.4, height: 21 }, crown: 17,
  throne: { x: -17, z: -94 },
})

/** The double gate of Ishtar: a lower outer gate, a walled court, and the great inner gate. */
export const GATE = Object.freeze({
  outer: { z0: 84, z1: 90, tower: { x0: 6.4, x1: 14, z0: 82.6, z1: 92, top: 18 }, top: 14.6 },
  inner: { z0: 60, z1: 74, tower: { x0: 6.8, x1: 17, z0: 57.4, z1: 76.6, top: 28 }, top: 22 },
  court: { x0: 8.4, x1: 11.4, top: 13 },
  arch: { half: 5.6, spring: 8.4 },
})
export const WAY = Object.freeze({ half: 10, z0: 92, z1: 296, wall: { thick: 3.6, top: 9 }, y: .06 })

// ---- the city
export const CITY = Object.freeze({
  west: -188, east: 402, north: -470, south: 63.5,
  wall: { half: 3.4, top: 15 }, outer: { out: 21, half: 2.4, top: 10 }, tower: { step: 27, half: 4.4, inner: 21, outer: 14 },
  moat: { from: 29, to: 50, level: -.75 },                        // measured outwards from the inner wall
})
export const ZIGGURAT = Object.freeze({
  x: 122, z: -312,
  stages: [[56, 26], [46.5, 15], [38, 9], [31, 9], [24, 9], [17, 9]], shrine: { half: 10.5, height: 15 },
  stair: { half: 5.4, run: 62 },
  precinct: { halfX: 104, halfZ: 92, top: 9, thick: 3 },
})
export const zigguratTop = ZIGGURAT.stages.reduce((y, [, h]) => y + h, 0)
export const BRIDGE = Object.freeze({ z: -168, half: 5, top: 4.6, piers: 7, x0: -290, x1: -176 })

/** Large buildings: middle, half sizes, height, court in the middle, and which side the door is on. */
export const TEMPLES = Object.freeze([
  { x: 136, z: 4, w: 38, d: 44, h: 13, name: 'southern palace', door: 'w', courts: 2 },
  { x: -129, z: 24, w: 28, d: 24, h: 11, name: 'temple of Ninmah', door: 'e', courts: 1 },
  { x: 40, z: -418, w: 44, d: 30, h: 14, name: 'Esagila', door: 's', courts: 2 },
  { x: 312, z: -40, w: 25, d: 28, h: 11, name: 'temple of Nabu', door: 'w', courts: 1 },
  { x: 330, z: -318, w: 27, d: 24, h: 11, name: 'temple of Gula', door: 'w', courts: 1 },
])
export const MARKET = Object.freeze({ x0: 190, x1: 262, z0: -146, z1: -92 })

const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
export { smooth }

/** Metres outside the inner city wall; negative within it. The river closes the west side. */
export const outsideCity = (x, z) => Math.max(x - CITY.east, CITY.north - z, z - CITY.south)
/** Metres from the edge of the river: negative in the water. */
export const fromRiver = (x, z) => Math.abs(x - riverCenter(z)) - riverWidth(z) * .5
/** Whether a point lies in the moat, and how deep: 0 at its lip. */
export function moatDepth(x, z) {
  const out = outsideCity(x, z), { from, to } = CITY.moat
  if (out < from || out > to || (Math.abs(x) < WAY.half + 8 && z > 0) || x < riverCenter(z)) return 0
  return Math.min(out - from, to - out)
}

/** Height of the open ground. */
export function babylonTerrain(x, z) {
  const river = fromRiver(x, z)
  if (river < 7) { const k = smooth(river, -8, 7); return -3 + 3.2 * k }
  const moat = moatDepth(x, z); if (moat > 0) return -2.6 * smooth(moat, 0, 5)
  const out = Math.max(outsideCity(x, z), riverCenter(z) - x - 20), away = Math.hypot(x, z)
  const levee = .9 * Math.exp(-(((river - 13) / 8) ** 2)) * noise(x / 21, z / 21)
  const rough = smooth(out, 55, 90) * (.9 * noise(x / 34, z / 34) - .2)
  const far = smooth(away, 560, 1500) * smooth(river, 40, 260)
  return levee + Math.max(0, rough) * (Math.abs(x) < WAY.half + 14 && z > 0 && z < 420 ? 0 : 1) + far * (9 * noise(x / 210, z / 210) + 24 * noise(x / 620 + 3, z / 620) ** 2)
}
