import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GATE, WAY } from './babylon-site.js'
import { ANIMALS, GLAZE, Parts, archRing, archedWall, buttresses, friezeBand, merlonRing, merlonRow, relief, steppedMerlon } from './babylon-kit.js'
import { Masonry } from './masonry.js'
import { pave } from './town-kit.js'
import { scatterByDistance } from './detail.js'
import { scatter } from './flora.js'

// The Processional Way between its blue walls of lions, and the double gate of Ishtar with its rows of
// bulls and dragons, all in glazed brick raised out of the wall.

const { lapis, deep, gold, white, teal } = GLAZE
const TURN = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }

/** Remembers where animals go and puts them up as three weights of relief. */
export class Herd {
  constructor() { this.rows = new Map() }
  /** face: the side of the wall it looks out of. ahead 1 strides to the right as you look at it, -1 to the left. */
  add(kind, x, y, z, face, ahead = 1, size = 1) { const key = `${kind}${ahead}`; if (!this.rows.has(key)) this.rows.set(key, []); this.rows.get(key).push([x, y, z, size, size, size, TURN[face]]) }
  build(group, material, { low = false, reach = 1, name = 'Relief' } = {}) {
    const sets = []
    for (const [key, rows] of this.rows) {
      const kind = key.replace(/-?1$/, ''), mirror = key.endsWith('-1'), make = fine => relief(ANIMALS[kind], fine, .62, mirror)
      sets.push(scatterByDistance(group, [...low ? [] : [{ geometry: make(26), within: 30 * reach, most: 10 }], { geometry: make(13), within: (low ? 30 : 75) * reach, most: 60 }, { geometry: make(6.5) }], material, rows, { name: `${name}: ${kind}`, shadow: false }))
    }
    return { update: eye => { for (const s of sets) s.update(eye) } }
  }
}
export const whiteMerlon = () => { const g = steppedMerlon(); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); return g }

/** Lines of gold, white and turquoise bricks that divide a glazed wall. */
export function courses(parts, material, x0, x1, z0, z1, y, sides = 'nsew', out = .1) {
  for (const [at, h, tint] of [[0, .16, gold], [.18, .1, white], [.3, .16, teal]]) for (const side of sides) {
    if (side === 's') parts.box(material, x0 - out, x1 + out, y + at, y + at + h, z1 - .2, z1 + out, 0, tint); if (side === 'n') parts.box(material, x0 - out, x1 + out, y + at, y + at + h, z0 - out, z0 + .2, 0, tint)
    if (side === 'e') parts.box(material, x1 - .2, x1 + out, y + at, y + at + h, z0 - out, z1 + out, 0, tint); if (side === 'w') parts.box(material, x0 - out, x0 + .2, y + at, y + at + h, z0 - out, z1 + out, 0, tint)
  }
}

/** A glazed gate tower: a plinth, rows of beasts between coloured courses, a rosette crown and battlements. */
export function glazedTower(parts, mats, merlons, herd, { x0, x1, z0, z1, y = 0, top, ahead, faces = 'ns', rowsFrom = 3.6, row = 3.7, across = 2, size = 1.12, kinds = ['bull', 'dragon'] }) {
  const m = mats.enamel, cx = (x0 + x1) / 2, w = x1 - x0
  parts.box(m, x0, x1, y - 1, top, z0, z1, 0, lapis); parts.box(m, x0 - .25, x1 + .25, y - 1, y + 1.5, z0 - .25, z1 + .25, 0, deep)
  courses(parts, m, x0 - .06, x1 + .06, z0 - .06, z1 + .06, y + 1.6)
  // corner strips stand out so that the panels lie in shadow
  for (const a of [x0, x1]) for (const b of [z0, z1]) parts.box(m, a - .45, a + .45, y + 1.4, top - 2.6, b - .3, b + .3, 0, deep)
  const n = Math.round((top - 6.2 - y - rowsFrom) / row) + 1, gap = (top - 5.6 - y - rowsFrom) / Math.max(1, n - 1)
  for (let i = 0; i < n; i++) {
    const at = y + rowsFrom + i * Math.min(gap, row * 1.25)
    courses(parts, m, x0, x1, z0, z1, at - .95, 'nsew', .06)
    for (const face of faces) for (let k = 0; k < across; k++) { const u = (k + .5) / across * w - w / 2, s = face === 's' ? 1 : -1; herd.add(kinds[i % kinds.length], cx + u, at - .35, face === 's' ? z1 : z0, face, ahead * s, size) }
  }
  parts.box(m, x0 - .3, x1 + .3, top - 2.5, top, z0 - .3, z1 + .3, 0, lapis); friezeBand(parts, mats.frieze, x0 - .3, x1 + .3, z0 - .3, z1 + .3, top - 2, 1.25)
  parts.box(m, x0 - .6, x1 + .6, top, top + .35, z0 - .6, z1 + .6, 0, white)
  merlonRing(merlons, x0 - .2, x1 + .2, z0 - .2, z1 + .2, top + .35, 2.1, 1.05)
}

/** A great arched opening, trimmed with rosettes and coloured rings, cut through a glazed wall along x. */
export function glazedArch(parts, mats, { half, spring, z0, z1, x0, x1, y = 0, top, rings = 'ns' }) {
  const m = mats.enamel, g = archedWall(x0, x1, y, top, z1 - z0, [{ x: 0, half, spring }]).translate(0, 0, (z0 + z1) / 2)
  parts.add(m, g, lapis)
  for (const side of rings) for (const [r, w, d, tint] of [[half, .35, .3, gold], [half + .35, .9, .2, deep], [half + 1.25, .22, .3, white], [half + 1.47, .3, .22, teal]]) {
    const ring = archRing(r, w, d); if (side === 'n') ring.rotateY(Math.PI)
    parts.add(m, ring.translate(0, spring, side === 's' ? z1 : z0), tint)
    for (const s of [-1, 1]) { const a = s > 0 ? r : -r - w; if (y + .01 < spring) parts.box(m, a, a + w, y, spring, side === 's' ? z1 : z0 - d, side === 's' ? z1 + d : z0, 0, tint) }
  }
  // rosettes riding round the arch
  for (const side of rings) for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI, R = half + .8; rosette(parts, m, Math.cos(a) * R, spring + Math.sin(a) * R, side === 's' ? z1 + .2 : z0 - .2, side === 's' ? 0 : Math.PI, .36, i % 2 ? gold : white) }
}
export function rosette(parts, material, x, y, z, yaw, size, tint = white) {
  const list = [], n = 10
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; list.push(new THREE.CircleGeometry(.24, 5).scale(1, 1.7, 1).translate(0, .62, 0).rotateZ(a)) }
  parts.add(material, mergeGeometries(list).scale(size, size, size).translate(0, 0, .05).rotateY(yaw).translate(x, y, z), tint)
  parts.add(material, new THREE.CircleGeometry(.26, 8).scale(size, size, size).translate(0, 0, .1).rotateY(yaw).translate(x, y, z), tint === white ? gold : white)
}

/** A leaf of a cedar door, bound in bronze: along z from z0 to z1, its face to +x or -x. */
export function doorLeaf(parts, mats, x, z0, z1, y, height, face) {
  const t = .34, wide = z1 - z0
  parts.box(mats.timber, x - t / 2, x + t / 2, y, y + height, z0, z1, 0, '#c9905c')
  for (let i = 1; i < 5; i++) parts.box(mats.timber, x + face * t / 2 - .03, x + face * t / 2 + .03, y, y + height, z0 + wide * i / 5 - .04, z0 + wide * i / 5 + .04, 0, '#6b4526')
  const n = Math.max(3, Math.round(height / 1.9))
  for (let i = 0; i < n; i++) {
    const Y = y + .3 + i * (height - 1) / (n - 1); parts.box(mats.bronze, x - t / 2 - .07, x + t / 2 + .07, Y, Y + .42, z0 - .02, z1 + .02)
    for (let k = 0; k < 7; k++) parts.add(mats.bronze, new THREE.SphereGeometry(.11, 8, 5).translate(x + face * (t / 2 + .07), Y + .21, z0 + (k + .5) / 7 * wide))
  }
  parts.add(mats.bronze, new THREE.TorusGeometry(.42, .06, 6, 16).rotateY(Math.PI / 2).translate(x + face * (t / 2 + .16), y + height * .32, z0 + wide * .82))
}

export function createIshtarGate(group, mats, { low = false } = {}) {
  const parts = new Parts(), herd = new Herd(), blue = [], pale = [], floor = new Masonry(31), edge = new Masonry(33)
  const { outer, inner, court, arch } = GATE, m = mats.enamel

  // ---- the two gates
  for (const g of [outer, inner]) {
    const t = g.tower, big = g === inner
    glazedArch(parts, mats, { ...arch, z0: g.z0, z1: g.z1, x0: -t.x0, x1: t.x0, top: g.top })
    for (const s of [-1, 1]) glazedTower(parts, mats, blue, herd, { x0: s > 0 ? t.x0 : -t.x1, x1: s > 0 ? t.x1 : -t.x0, z0: t.z0, z1: t.z1, top: t.top, ahead: -s, across: big ? 3 : 2, size: big ? 1.0 : 1.04, row: big ? 3.65 : 3.5 })
    // above the arch: a band of rosettes, a pair of dragons, the battlements
    const y = arch.spring + arch.half
    if (big) for (const s of [-1, 1]) { herd.add('dragon', s * 3.1, y + 2.5, g.z1, 's', -s, 1.05); herd.add('dragon', s * 3.1, y + 2.5, g.z0, 'n', -s, 1.05) }
    if (big) courses(parts, m, -t.x0, t.x0, g.z0, g.z1, y + 1.8, 'ns')
    friezeBand(parts, mats.frieze, -t.x0, t.x0, g.z0, g.z1, g.top - (big ? 1.7 : 1.0), big ? 1.2 : .8, .16, 'ns')
    parts.box(m, -t.x0, t.x0, g.top, g.top + .35, g.z0 - .4, g.z1 + .4, 0, white); merlonRow(blue, -t.x0, g.z1, t.x0, g.z1, g.top + .35, 2.1, 1.05); merlonRow(blue, -t.x0, g.z0, t.x0, g.z0, g.top + .35, 2.1, 1.05)
    // the passage: beasts on its walls and the doors folded back against them
    const deep_ = big ? 5 : 4.6, from = big ? g.z1 - 6 : g.z0 - 5
    for (const s of [-1, 1]) {
      doorLeaf(parts, mats, s * (arch.half - .3), from, from + deep_, 0, 9.4, -s)
      parts.box(m, s * arch.half - .12, s * arch.half + .12, 0, 1.3, g.z0, g.z1, 0, deep)
      if (big) for (const [kind, y0] of [['bull', 2], ['dragon', 5.2]]) for (const z of [g.z0 + 2.4, g.z0 + 5.6]) herd.add(kind, s * arch.half, y0, z, s > 0 ? 'w' : 'e', s > 0 ? 1 : -1, .92)
    }
  }
  // the court between them
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? court.x0 : -court.x1, x1 = s > 0 ? court.x1 : -court.x0, z0 = inner.tower.z1, z1 = outer.tower.z0
    parts.box(m, x0, x1, 0, court.top, z0, z1, 0, lapis); merlonRow(blue, s * (court.x0 + .4), z0, s * (court.x0 + .4), z1, court.top)
    for (const y of [2.2, 5.6, 9]) { courses(parts, m, x0, x1, z0, z1, y - .8, s > 0 ? 'w' : 'e'); herd.add(y > 5 && y < 6 ? 'dragon' : 'bull', s * court.x0, y, (z0 + z1) / 2, s > 0 ? 'w' : 'e', s > 0 ? 1 : -1, 1) }
  }

  // ---- the Processional Way
  const { half, z0, z1, wall } = WAY, bay = 24, n = Math.round((z1 - z0) / bay)
  for (const s of [-1, 1]) {
    const a = s > 0 ? half : -half - wall.thick, b = s > 0 ? half + wall.thick : -half, side = s > 0 ? 'w' : 'e', inside = s * half
    parts.box(mats.brick, a + (s > 0 ? .3 : 0), b - (s > 0 ? 0 : .3), -1.5, wall.top, z0, z1); buttresses(parts, mats.brick, a, b, z0, z1, -1.5, wall.top - 1.2, { step: 4.2, sides: s > 0 ? 'e' : 'w' })
    parts.box(m, Math.min(inside, inside + s * .5), Math.max(inside, inside + s * .5), 0, wall.top, z0, z1, 0, lapis)
    parts.box(m, Math.min(inside - s * .22, inside), Math.max(inside - s * .22, inside), 0, 1.35, z0, z1, 0, deep)
    courses(parts, m, a, b, z0, z1, 1.5, side); courses(parts, m, a, b, z0, z1, 5.5, side); friezeBand(parts, mats.frieze, a, b, z0, z1, wall.top - 2.3, 1.1, .12, side)
    parts.box(m, a - .3, b + .3, wall.top - .5, wall.top - .1, z0, z1, 0, white); parts.box(mats.trim, a - .1, b + .1, wall.top - .15, wall.top, z0, z1)
    merlonRow(blue, inside + s * .4, z0 + 1, inside + s * .4, z1, wall.top); merlonRow(pale, inside + s * (wall.thick - .4), z0 + 1, inside + s * (wall.thick - .4), z1, wall.top)
    for (let i = 0; i < n; i++) {
      // shallow towers divide the wall into bays of four lions
      const z = z0 + (i + .5) * (z1 - z0) / n, w = (z1 - z0) / n, p0 = z + w / 2 - 1.5, lo = Math.min(inside - s * .55, inside + s * 1.6), hi = Math.max(inside - s * .55, inside + s * 1.6)
      parts.box(m, lo, hi, 0, wall.top + 1.9, p0, p0 + 3, 0, lapis); parts.box(m, lo - .12, hi + .12, 0, 1.4, p0 - .12, p0 + 3.12, 0, deep); friezeBand(parts, mats.frieze, lo, hi, p0, p0 + 3, wall.top + .5, .8, .1); parts.box(m, lo - .2, hi + .2, wall.top + 1.9, wall.top + 2.2, p0 - .2, p0 + 3.2, 0, white)
      merlonRow(blue, inside + s * .5, p0, inside + s * .5, p0 + 3, wall.top + 2.2, 1.5, .8)
      for (const q of [1.5, 3.1, 4.7, 6.3]) courses(parts, m, lo, hi, p0, p0 + 3, q, side, .05)
      for (let k = 0; k < 4; k++) herd.add('lion', inside, 2.35, z - w / 2 + 3.4 + k * 5.15, side, s > 0 ? 1 : -1, 1.32)
    }
    // a raised kerb of red stone, and the stone lips of the gutters
    for (let z = z0; z < z1 - .5; z += 2.2) edge.block(s * (half - .75), .1, z + 1.1, 0, 1, 1.1, .5, 2.17)
  }
  pave(floor, { left: -half + 1.3, right: half - 1.3, back: 36.4, front: z1 + 24, y: WAY.y, slab: 2.1 })
  pave(floor, { left: -court.x0, right: -half + 1.3, back: 74, front: 84, y: WAY.y, slab: 1.7 }); pave(floor, { left: half - 1.3, right: court.x0, back: 74, front: 84, y: WAY.y, slab: 1.7 })

  parts.build(group, { name: 'Ishtar Gate' })
  group.add(floor.mesh(mats.paving, { name: 'Processional Way', shadow: false }), edge.mesh(mats.steps, { name: 'Kerbs', shadow: false }))
  const cap = whiteMerlon(), paint = new THREE.Color(lapis), c = cap.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, paint.r * 1.25, paint.g * 1.25, paint.b * 1.25)
  group.add(scatter(cap, m, blue, { name: 'Blue battlements' }), scatter(steppedMerlon(), mats.brick, pale, { name: 'Battlements' }))
  return herd.build(group, m, { low, reach: low ? .6 : 1, name: 'Ishtar beasts' })
}
