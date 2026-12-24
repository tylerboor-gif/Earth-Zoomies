import { gizaNoise, gizaOpenGround, gizaShore, gizaTerrain } from './giza-layout.js'
import { randomFrom } from './masonry.js'

// Where the many small things stand: tombs, houses, fields and trees. Worked out once, on first use, and
// shared by the scenery and the walls you bump into.

const once = make => { let made; return () => made ??= make() }

/** Streets of flat-topped tombs: { x, z, w, d, h, kind, y }. Built of three kinds of masonry, some half ruined. */
export const tombPlan = once(() => {
  const r = randomFrom(61), list = []
  const tomb = (x, z, w, d, h) => list.push({ x, z, w, d, h, kind: Math.floor(r() * 3), y: Math.min(gizaTerrain(x - w / 2, z), gizaTerrain(x + w / 2, z), gizaTerrain(x, z - d / 2), gizaTerrain(x, z + d / 2)) - .5 })
  // the eastern cemetery, both sides of the causeway: princes nearest the pyramid
  for (let i = 0; i < 6; i++) {
    const x = 207 + i * 19.4
    tomb(x, 34 + r(), 11.6 + r() * 1.5, 26 + r() * 3, 4.6 + r() * 1.4)
    if (i < 4) tomb(x, 63 + r(), 11 + r() * 1.6, 20 + r() * 2, 4 + r() * 1.3)
    for (let k = 0; k < 4; k++) if (r() < .93) tomb(x, -36 - k * 31 + r() * 1.4, 11.4 + r() * 1.6, 23 + r() * 3, 4 + r() * 1.7)
  }
  // the western cemetery: a grid of officials' tombs, with small late ones squeezed into the streets
  for (let i = 0; i < 9; i++) for (let k = 0; k < 8; k++) {
    if (r() < .07) continue
    const x = -144 - i * 21.5 + r(), z = -138 + k * 33 + r() * 1.4
    tomb(x, z, 11.5 + r() * 2, 23.5 + r() * 3, 3.5 + r() * 2 + (i === 2 && k === 3 ? 3 : 0))
    if (r() < .5) tomb(x + (r() - .5) * 6, z + 16.6, 4 + r() * 2, 3.2 + r(), 1.7 + r() * .8)
  }
  return list
})

/** Mud-brick houses. rooms: { x, z, w, d, h, base }, the first is the main one. */
export const HOUSE_KITS = Object.freeze(Array.from({ length: 7 }, (_, seed) => {
  const r = randomFrom(seed * 17 + 5), w = 7 + r() * 2.4, d = 6 + r() * 2, h = 3.3 + r() * .8, rooms = [{ x: 0, z: 0, w, d, h, base: 0 }]
  rooms.push({ x: w / 2 + 1.8, z: -d * .12, w: 4, d: d * .72, h: h * (.78 + r() * .12), base: 0 })
  if (seed % 3) rooms.push({ x: -w * .16, z: -d * .14, w: w * .62, d: d * .66, h: 2.8, base: h })
  if (seed % 3 === 2) rooms.push({ x: -w * .24, z: -d * .18, w: w * .36, d: d * .46, h: 2.4, base: h + 2.8 })
  if (seed % 2) rooms.push({ x: -w * .22, z: d / 2 + 1.7, w: w * .5, d: 3.6, h: h * .8, base: 0 })
  return { seed, rooms, yard: { x: 1.4, z: d / 2 + (seed % 2 ? 5.3 : 4.1), w: w + 4.6 } }
}))

/** The two quarters of the town, in rough streets: { kit, x, y, z, turn, s, tall }. */
export const townPlan = once(() => {
  const r = randomFrom(823), list = []
  for (const [x0, x1, z0, z1] of [[204, 308, -286, -166], [196, 312, 200, 306]]) {
    const rows = Math.round((z1 - z0) / 15), cols = Math.round((x1 - x0) / 14.6)
    for (let k = 0; k < rows; k++) for (let i = 0; i < cols; i++) {
      const edge = Math.min(i, cols - 1 - i, k, rows - 1 - k)
      if (i === 3 || r() < (edge ? .06 : .3)) continue                                              // the main street, and gaps for yards
      const x = x0 + (i + .5) * 14.6 + (r() - .5) * 2.4 + Math.sin(k * 1.3) * 1.6, z = z0 + (k + .5) * 15 + (r() - .5) * 2.4 + Math.sin(i * .9) * 2
      list.push({ kit: Math.floor(r() * HOUSE_KITS.length), x, z, y: gizaTerrain(x, z) - .3, turn: (k % 2 ? Math.PI : 0) + (r() < .3 ? (r() < .5 ? 1 : -1) * Math.PI / 2 : 0) + (r() - .5) * .16, s: .92 + r() * .2, tall: .95 + r() * .22 })
    }
  }
  return list
})

/** Strips of crops between ditches: { x0, x1, z0, z1, crop }. crop 0 green barley, 1 ripe emmer, 2 blue flax, 3 onions, 4 bare wet soil. */
export const fieldPlan = once(() => {
  const r = randomFrom(29), list = []
  const strips = (x0, x1, z0, z1, wide) => { for (let z = z0; z < z1 - 4; z += wide + 1.8) for (let x = x0; x < x1 - 8;) { const w = Math.min(x1 - x, 15 + r() * 17); list.push({ x0: x, x1: x + w, z0: z, z1: Math.min(z1, z + wide), crop: [0, 0, 1, 1, 2, 3, 4][Math.floor(r() * 7)] }); x += w + 1.6 } }
  strips(312, 352, -282, -92, 8.6); strips(226, 350, -420, -296, 9.4); strips(318, 352, 196, 306, 8.6); strips(214, 350, 318, 440, 9.4); strips(806, 940, -330, 360, 11)
  return list
})
const inField = (x, z, gap = 0) => fieldPlan().some(f => x > f.x0 - gap && x < f.x1 + gap && z > f.z0 - gap && z < f.z1 + gap)
/** Built or paved ground, where nothing grows wild. */
export const isBuilt = (x, z, gap = 0) => {
  const near = (a, b, c, d) => x > a - gap && x < b + gap && z > c - gap && z < d + gap
  return near(-119, 119, -119, 119) || near(112, 182, -39, 39) || near(174, 368, -13.5, 13.5) || near(322, 364, -80, 178) || near(198, 284, 98, 158) || near(2, 68, 134, 156) || near(-75, -57, 96, 208) || near(180, 194, -32, 32)
    || near(133, 179, -89, -43) || near(133, 179, 43, 139) || (Math.abs(x + 295) < 103 + gap && Math.abs(z - 255) < 103 + gap) || (Math.abs(x + 520) < 60 + gap && Math.abs(z - 480) < 112 + gap)
    || tombPlan().some(t => Math.abs(x - t.x) < t.w / 2 + 1 + gap && Math.abs(z - t.z) < t.d / 2 + 1 + gap) || townPlan().some(h => Math.hypot(x - h.x, z - h.z) < 7.5 + gap)
}

/** Date palms, sycamore figs and acacias: { palms, figs, acacias } of [x, y, z, size, turn]. */
export const grovePlan = once(() => {
  const r = randomFrom(4519), out = { palms: [], figs: [], acacias: [] }, taken = new Map(), key = (x, z) => `${Math.floor(x / 6)},${Math.floor(z / 6)}`
  const put = (list, x, z, s, gap) => {
    const y = gizaTerrain(x, z); if (y < -2.7 || isBuilt(x, z, gap)) return false
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const p of taken.get(key(x + i * 6, z + k * 6)) ?? []) if (Math.hypot(p[0] - x, p[1] - z) < gap + 1.6) return false
    const at = key(x, z); taken.has(at) ? taken.get(at).push([x, z]) : taken.set(at, [[x, z]]); list.push([x, y - .15, z, s, r() * 6.283]); return true
  }
  // clumps along the river, in the town's yards, on the dikes, and over the far bank
  for (let i = 0; i < 90; i++) {
    const east = i % 3 === 2, cz = (r() - .5) * (east ? 1300 : 980) + 30, cx = east ? 800 + r() * r() * 260 : gizaShore(cz) - 6 - r() ** 1.5 * 62, n = 3 + Math.floor(r() * 7)
    for (let k = 0; k < n; k++) { const x = cx + (r() - .5) * 21, z = cz + (r() - .5) * 21; if (!inField(x, z, .2) || r() < .1) put(out.palms, x, z, .74 + r() * .55, .6) }
  }
  for (let i = 0; i < 130; i++) { const north = i % 2, x = 196 + r() * 124, z = north ? -296 + r() * 136 : 190 + r() * 124; if (!inField(x, z, .4)) (r() < .68 ? put(out.palms, x, z, .7 + r() * .4, .3) : put(out.figs, x, z, .75 + r() * .4, 1.2)) }
  // shade for the procession: trees in pits along both sides of the causeway
  for (let x = 208; x < 322; x += 8.6) for (const s of [-1, 1]) if (r() < .84) (r() < .8 ? out.palms : out.figs).push([x + r() * 2, gizaTerrain(x, s * 16.6) - .15, s * (16.2 + r() * 1.2), .62 + r() * .36, r() * 6.283])
  for (const [x, z] of [[314, 24], [318, 30], [311, 33], [316, -22], [309, -27], [318, -34], [293, 172], [300, 168], [297, 178], [292, 92], [299, 86], [303, 95], [296, 100], [308, 60], [313, 66]]) put(out.palms, x, z, .9 + r() * .35, 0)
  for (const [x, z] of [[310, 48], [314, 82], [306, 112], [312, 140], [306, -52], [312, -74], [304, 192]]) put(out.figs, x, z, 1 + r() * .35, 1)
  for (let i = 0; i < 900 && out.acacias.length < 90; i++) {
    const wild = r() < .5, x = wild ? 180 + r() * 150 : -120 + r() * 300, z = wild ? (r() - .5) * 760 : 170 + r() * 330
    if (gizaOpenGround(x, z) < .7 && gizaNoise(x / 45 + 7, z / 45) > .52 && !inField(x, z, 2)) put(out.acacias, x, z, .62 + r() * .5, 1.5)
  }
  return out
})

/** Boxes of everything above: [x, z, halfX, halfZ, bottom, top, yaw]. */
export function plannedSolids() {
  const rows = []
  for (const { x, z, w, d, h, y } of tombPlan()) rows.push([x, z, w * .47, d * .47, y - 1, y + h])
  for (const h of townPlan()) {
    const c = Math.cos(h.turn), s = Math.sin(h.turn)
    for (const room of HOUSE_KITS[h.kit].rooms) { const x = room.x * h.s, z = room.z * h.s; rows.push([h.x + x * c + z * s, h.z - x * s + z * c, room.w / 2 * h.s, room.d / 2 * h.s, h.y - 1, h.y + (room.base + room.h) * h.tall, h.turn]) }
  }
  const { palms, figs, acacias } = grovePlan()
  for (const [x, y, z, s] of palms.concat(figs, acacias)) if (x < 400) rows.push([x, z, .34 * s, .34 * s, y, y + 6 * s])
  return rows
}
