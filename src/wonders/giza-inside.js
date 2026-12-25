import { Solids } from './solids.js'

// The way through the Great Pyramid, in plain numbers: a cut in the east face, a gabled passage, the
// Grand Gallery climbing west, the King's Chamber, and a steep shaft that breaks out of the south face.
// Local metres as in giza-layout.js. Shared by the drawn rooms and the walls you bump into.

export const KHUFU = Object.freeze({ cx: 0, cz: 0, halfBase: 115, height: 146.6 })
/** Height of the pyramid's smooth face above a point, and how far from the middle the face stands at a height. */
export const faceAbove = (x, z) => KHUFU.height * (1 - Math.max(Math.abs(x), Math.abs(z)) / KHUFU.halfBase)
export const faceAt = y => KHUFU.halfBase * (1 - y / KHUFU.height)

export const INSIDE = Object.freeze({
  court: { x: 96, half: 12, floor: 2.6 },                                    // the cut in the east face, open to the sky
  door: { half: 5.5, spring: 12.4, pitch: 1.06 },                            // gabled, and the passage behind it
  passage: { from: 96, to: 82 },
  gallery: { from: 82, to: 26, low: 2.6, high: 30, half: 5.7, bench: 3.5, rise: 1.0, plumb: 5.2, corbels: 7, step: .5, course: 1.95 },
  lintel: { x0: 22, x1: 26, half: 4.6, floor: 30, top: 41 },
  chamber: { x0: -14, x1: 22, half: 12.5, floor: 30, top: 52 },
  shaft: { x: 5, half: 5, from: 12.5, floor: 30, slope: .72, tall: 11 },
})
const { court, door, passage, gallery, lintel, chamber, shaft } = INSIDE
export const GALLERY_SLOPE = (gallery.high - gallery.low) / (gallery.from - gallery.to)
/** Where the shaft's floor and its roof meet the pyramid's face: distances from the middle. */
const breakout = lift => (KHUFU.halfBase - KHUFU.halfBase / KHUFU.height * (shaft.floor + lift - shaft.slope * shaft.from)) / (1 + KHUFU.halfBase / KHUFU.height * shaft.slope)
export const SHAFT_END = Object.freeze({ floor: breakout(0), roof: breakout(shaft.tall) })
export const galleryFloor = x => gallery.low + (gallery.from - x) * GALLERY_SLOPE
export const shaftFloor = z => shaft.floor + (z - shaft.from) * shaft.slope
/** Height of the gable over the passage, from side to side. */
export const gable = z => door.spring + (door.half - Math.abs(z)) * door.pitch
/** Half width of the gallery at a height over its floor. */
export const galleryHalf = h => h < gallery.plumb ? gallery.half : gallery.half - gallery.step * Math.min(gallery.corbels, 1 + Math.floor((h - gallery.plumb) / gallery.course))
export const galleryTall = gallery.plumb + gallery.corbels * gallery.course

/** The air inside, room by room. */
const VOIDS = [
  { x0: court.x, x1: 116, z0: -court.half, z1: court.half, floor: () => court.floor, roof: () => 400 },
  { x0: passage.to, x1: passage.from, z0: -door.half, z1: door.half, floor: () => court.floor, roof: (x, z) => gable(z) },
  { x0: gallery.to, x1: gallery.from, z0: -gallery.half, z1: gallery.half, floor: x => galleryFloor(x), roof: x => galleryFloor(x) + galleryTall },
  { x0: lintel.x0, x1: lintel.x1, z0: -lintel.half, z1: lintel.half, floor: () => lintel.floor, roof: () => lintel.top },
  { x0: chamber.x0, x1: chamber.x1, z0: -chamber.half, z1: chamber.half, floor: () => chamber.floor, roof: () => chamber.top },
  { x0: shaft.x - shaft.half, x1: shaft.x + shaft.half, z0: shaft.from, z1: 70, floor: (x, z) => shaftFloor(z), roof: (x, z) => shaftFloor(z) + shaft.tall },
]
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
/** The room a point is in, or within `margin` metres of. */
export function roomAt(x, y, z, margin = 0) {
  return VOIDS.find(r => {
    if (x < r.x0 - margin || x > r.x1 + margin || z < r.z0 - margin || z > r.z1 + margin) return false
    const cx = clamp(x, r.x0, r.x1), cz = clamp(z, r.z0, r.z1)
    return y > r.floor(cx, cz) - margin - .4 && y < r.roof(cx, cz) + margin
  })
}
/** The highest floor inside the pyramid at or below `reach`, or undefined where there is none. */
export function insideFloor(x, z, reach) {
  let best
  for (const r of VOIDS) {
    if (x < r.x0 - 3 || x > r.x1 + 3 || z < r.z0 - 3 || z > r.z1 + 3) continue
    const y = r.floor(clamp(x, r.x0, r.x1), clamp(z, r.z0, r.z1))
    if (y <= reach && (best === undefined || y > best)) best = y
  }
  return best
}

// ---- what stands in the chamber
/** Two rows of painted columns, set apart in the middle where the shaft opens. */
export const CHAMBER_COLUMNS = Object.freeze([-8.2, -1.8, 11.8, 18.2].flatMap(x => [[x, -8], [x, 8]]))
export const SHRINE = Object.freeze({ x: -8.4, halfX: 4.6, halfZ: 3.7, dais: .6, top: 10.4 })
export const THRONE = Object.freeze({ x: 5, z: -10.1, scale: 5.4 })
/** Two standing kings guard the door in the court: x, z. */
export const GUARDS = Object.freeze([[98.6, 8.4], [98.6, -8.4]])
/** Fire bowls: x, y of the bowl, z. Two in the court, four up the gallery on its benches, four in the chamber. */
export const FIRES = Object.freeze([
  [107, 5.0, 8.6], [107, 5.0, -8.6],
  ...[[74, 1], [60, -1], [46, 1], [33, -1]].map(([x, s]) => [x, galleryFloor(x) + gallery.rise + 1.7, s * 4.7]),
  [-3.6, 33.1, 5.6], [-3.6, 33.1, -5.6], [15, 33.1, 5.4], [15, 33.1, -5.4],
])
/** Light wells: thin beams that fall from the corbelled roof. x and z on the floor, and how wide. */
export const BEAMS = Object.freeze([
  ...[76, 65, 54, 43, 32].map((x, i) => ({ x, y: galleryFloor(x), z: i % 2 ? -1.1 : 1.1, dx: .16, dz: i % 2 ? .10 : -.10, tall: galleryTall + 1, wide: 1.5 })),
])

/** Walls, roofs and floors of all the rooms, as solid boxes. Nothing may stick out of the pyramid's face. */
export function insideSolids() {
  const solids = new Solids({ cell: 16 })
  const slab = (x0, x1, z0, z1, bottom, top) => {
    // the corner furthest out decides how high the stone may reach
    const cap = Math.min(...[x0, x1].flatMap(x => [z0, z1].map(z => faceAbove(x, z)))) - .1; top = Math.min(top, Math.max(cap, bottom + .2))
    if (cap > bottom + .2 && x1 > x0 && z1 > z0) solids.add((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, bottom, top)
  }
  const T = 4, both = make => { for (const s of [-1, 1]) make((a, b) => s > 0 ? [a, b] : [-b, -a]) }
  // the court: side walls that follow the slope, and the wall around the door
  for (let x = court.x; x < 114; x += 1.5) both(z => slab(x, x + 1.5, ...z(court.half, court.half + T), -2, 60))
  both(z => slab(court.x - T, court.x, ...z(door.half, court.half + T), -2, 60))
  for (let k = 0; k < 5; k++) both(z => { const a = k * door.half / 5, b = a + door.half / 5; slab(court.x - T, court.x, ...z(a, b), gable(b), 60) })
  slab(passage.to, 116, -court.half, court.half, -2, court.floor - .02)
  // the passage
  both(z => slab(passage.to, passage.from, ...z(door.half, door.half + T), -2, 24))
  for (let k = 0; k < 5; k++) both(z => { const a = k * door.half / 5, b = a + door.half / 5; slab(passage.to, passage.from, ...z(a, b), gable(b), gable(0) + T) })
  // the gallery, in slices: benches, plumb wall, corbels, roof
  const n = 28, dx = (gallery.from - gallery.to) / n
  for (let i = 0; i < n; i++) {
    const x1 = gallery.from - i * dx, x0 = x1 - dx, y = galleryFloor(x1), up = galleryFloor(x0)
    slab(x0, x1, -gallery.half, gallery.half, y - T, y)
    both(z => {
      slab(x0, x1, ...z(gallery.bench, gallery.half), y - T, y + gallery.rise)
      slab(x0, x1, ...z(gallery.half, gallery.half + T), y - T, up + galleryTall + T)
      for (let k = 1; k <= gallery.corbels; k++) slab(x0, x1, ...z(gallery.half - k * gallery.step, gallery.half - (k - 1) * gallery.step), up + gallery.plumb + (k - 1) * gallery.course, up + galleryTall + 1)
    })
    slab(x0, x1, -gallery.half, gallery.half, up + galleryTall, up + galleryTall + T)
  }
  // its lower end over the passage, its upper end around the chamber's door
  for (let k = 0; k < 5; k++) both(z => { const a = k * door.half / 5, b = a + door.half / 5; slab(gallery.from, gallery.from + 3, ...z(a, b), gable(b), 30) })
  both(z => slab(lintel.x0, lintel.x1, ...z(lintel.half, chamber.half + T), lintel.floor - T, chamber.top + T))
  slab(lintel.x0, lintel.x1, -lintel.half, lintel.half, lintel.top, chamber.top + T); slab(lintel.x0, lintel.x1, -lintel.half, lintel.half, lintel.floor - T, lintel.floor)
  // the chamber, with the shaft's mouth in the south wall
  const { x0, x1, half, floor, top } = chamber, s0 = shaft.x - shaft.half, s1 = shaft.x + shaft.half
  slab(x0 - T, x1, -half - T, half + T, floor - T, floor); slab(x0 - T, x1 + T, -half - T, half + T, top, top + T)
  slab(x0 - T, x0, -half - T, half + T, floor - T, top + T); slab(x0, x1, -half - T, -half, floor - T, top + T)
  slab(x0, s0, half, half + T, floor - T, top + T); slab(s1, x1, half, half + T, floor - T, top + T)
  slab(s0, s1, half, half + T, shaftFloor(half) + shaft.tall + 1, top + T)
  // the shaft
  for (let z = shaft.from; z < SHAFT_END.floor + 3; z += 1.6) {
    const low = shaftFloor(z), high = shaftFloor(z + 1.6)
    slab(s0, s1, z, z + 1.6, low - T, low - .05)
    slab(s0 - T, s0, z, z + 1.6, low - T, high + shaft.tall + T); slab(s1, s1 + T, z, z + 1.6, low - T, high + shaft.tall + T)
    slab(s0, s1, z, z + 1.6, high + shaft.tall, high + shaft.tall + T)
  }
  // furniture
  for (const [x, z] of CHAMBER_COLUMNS) solids.drum(x, z, 1.35, floor, top)
  const S = SHRINE; for (let i = 0; i < 2; i++) solids.add(S.x - i * .2, 0, S.halfX + .9 - i * .5, S.halfZ + 1.2 - i * .5, floor, floor + (i + 1) * .3)
  solids.add(S.x, 0, 3, 1.35, floor, floor + 3); solids.add(S.x - S.halfX + .2, 0, .3, S.halfZ, floor, floor + S.top); solids.add(S.x, 0, S.halfX + .6, S.halfZ + .6, floor + 7.8, floor + S.top)
  for (const a of [-1, 1]) for (const b of [-1, 0, 1]) solids.add(S.x + b * (S.halfX - .3), a * (S.halfZ - .3), .3, .3, floor, floor + 8)
  solids.add(THRONE.x, THRONE.z, 1.9, 2.3, floor, floor + 7.4)
  for (const [x, y, z] of FIRES.slice(6)) solids.drum(x, z, .7, floor, y + .3)
  for (const [x, y, z] of FIRES.slice(0, 2)) solids.add(x, z, 1.1, 1.1, court.floor, y + .4)
  for (const [x, z] of GUARDS) solids.add(x, z, 1.4, 1.3, court.floor, court.floor + 10)
  return solids
}
