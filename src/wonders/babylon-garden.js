import * as THREE from 'three'
import { GATE, HALL, SHAFT, STAIRS, TERRACES, WELLS } from './babylon-site.js'
import { gardenBeds } from './babylon-plan.js'
import { around } from './babylon-layout.js'
import { GLAZE, Parts, archRing, archedWall, brickTower, friezeBand, steppedMerlon } from './babylon-kit.js'
import { Herd, courses, rosette } from './babylon-gate.js'
import { createFalls, lotusFlower, lotusPad } from './babylon-water.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave } from './town-kit.js'
import { scatter } from './flora.js'

// The Hanging Gardens: four terraces on vaulted brick arches, water stepping down between them, and beds of
// deep earth behind every parapet. The planting itself is in babylon-plants.js, the hall inside in babylon-hall.js.

const { lapis, deep, gold, white, teal } = GLAZE, TAU = Math.PI * 2
/** Middles of the falls on each side of the axis. */
export const FALL_X = 15.75

export function createBabylonGarden(scene, mats, clock, { low = false } = {}) {
  const group = new THREE.Group(); group.name = 'Hanging Gardens of Babylon'; scene.add(group)
  const parts = new Parts(), merlons = [], floor = new Masonry(12), stairs = new Masonry(13), falls = [], herd = new Herd(), r = randomFrom(71)
  const drapes = [], pads = [], flowers = []
  const lotus = (x0, x1, z0, z1, y, n) => { for (let i = 0; i < n; i++) { const s = .26 + r() * .5, x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0); pads.push([x, y + .015 + r() * .02, z, s, s, s, r() * TAU]); if (r() < .3) { const q = .5 + r() * .45; flowers.push([x + s * .7, y + .03, z + s * .4, q, q, q, r() * TAU]) } } }
  /** A pool with a stone lip: outer edges, water level y. */
  const pool = (x0, x1, z0, z1, y, lip = .5, n = 0) => {
    for (const [a, b, c, d] of around(x0, x1, z0, z1, [[x0 + lip, x1 - lip, z0 + lip, z1 - lip]])) parts.box(mats.trim, a, b, y - .5, y + .22, c, d)
    parts.box(mats.pool, x0 + lip, x1 - lip, y - .45, y, z0 + lip, z1 - lip); if (n) lotus(x0 + lip + .5, x1 - lip - .5, z0 + lip + .5, z1 - lip - .5, y, low ? n * .5 : n)
  }

  TERRACES.forEach((tier, index) => {
    const base = TERRACES[index - 1]?.y ?? 0, next = TERRACES[index + 1], h = tier.y - base, X = tier.half, F = tier.front, B = tier.back, y = tier.y, deck = .95
    const cuts = [...index ? [] : WELLS.map(w => [w.x - w.half, w.x + w.half, w.z0, w.z1]), [-SHAFT.half, SHAFT.half, SHAFT.z0, SHAFT.z1]]
    // vaulted substructure: open arches in front of a shadowed inner wall, every pier with a brick strip up its face
    const span = index === 3 ? 4 : 5, pier = 2.1, spring = Math.max(1.4, h - deck - span / 2 - 1.5)
    const run = (length, place) => {
      const n = Math.max(1, Math.round((length - pier) / (span + pier))), step = length / n, half = (step - pier) / 2
      parts.add(mats.brick, place(archedWall(-length / 2, length / 2, 0, h - deck, 2.6, Array.from({ length: n }, (_, i) => ({ x: -length / 2 + (i + .5) * step, half, spring })), { segments: 14 })))
      for (let i = 0; i < n; i++) parts.add(mats.brick, place(archRing(half, .7, .24, 14).translate(-length / 2 + (i + .5) * step, spring, 1.3)))
      for (let i = 0; i <= n; i++) { const w = i % n ? .62 : .5; parts.add(mats.brick, place(new THREE.BoxGeometry(w * 2, h - deck - .7, .5).translate(-length / 2 + i * step, (h - deck - .7) / 2, 1.45))); parts.add(mats.trim, place(new THREE.BoxGeometry(w * 2 + .3, .34, .72).translate(-length / 2 + i * step, spring - .1, 1.5))) }
      parts.add(mats.trim, place(new THREE.BoxGeometry(length, .32, .6).translate(0, h - deck - .5, 1.45)))
    }
    const open = index ? STAIRS[index + 1].half + 1.5 : 35.5
    for (const s of [-1, 1]) {
      const from = open, to = X - 3
      run(to - from, g => g.translate(s * (from + to) / 2, base, F - 1.4)); run(tier.depth - 6, g => g.rotateY(s * Math.PI / 2).translate(s * (X - 1.4), base, tier.z))
    }
    run(tier.width - 6, g => g.rotateY(Math.PI).translate(0, base, B + 1.4))
    const core = index ? [[-X + 5, X - 5, B + 5, F - 5]] : [[-X + 5, -HALL.half - 1, B + 5, F - 5], [HALL.half + 1, X - 5, B + 5, F - 5], [-HALL.half - 1, HALL.half + 1, B + 5, HALL.z0 - 1]]
    for (const [a, b, c, d] of core) for (const [p, q, u, v] of index ? around(a, b, c, d, [cuts.at(-1)]) : [[a, b, c, d]]) parts.box(mats.brick, p, q, base, y - deck, u, v)
    for (const [a, b, c, d] of around(-X + .1, X - .1, B + .1, F - .1, cuts)) parts.box(mats.brick, a, b, y - deck, y - .3, c, d)
    friezeBand(parts, mats.frieze, -X, X, B, F, y - deck, .8)
    for (const [a, b, c, d] of around(-X, X, B, F, cuts)) { const N = next; if (N && a > -N.half && b < N.half && c > N.back && d < N.front) continue; pave(floor, { left: a, right: b, back: c, front: N && a > -N.half && b < N.half ? Math.min(d, d) : d, y, slab: index ? 1.9 : 2.1 }) }

    for (const s of [-1, 1]) for (const z of [F - 2.6, B + 2.6]) brickTower(parts, mats, merlons, { x: s * (X - 2.6), z, w: 6.4, d: 6.4, y: base, height: h + 2.6 })
    // parapets, broken where the stairs arrive and the water leaves
    const rail = (x0, x1, z0, z1) => { if (x1 - x0 < .05 || z1 - z0 < .05) return; parts.box(mats.brick, x0, x1, y - .3, y + .75, z0, z1); parts.box(mats.trim, x0 - .12, x1 + .12, y + .75, y + .92, z0 - .12, z1 + .12) }
    for (const s of [-1, 1]) {
      const across = (a, b) => rail(s > 0 ? a : -b, s > 0 ? b : -a, F - .8, F)
      if (index) { across(open - 1.2, FALL_X - 2.4); across(FALL_X + 2.4, X - 6) } else { across(0, FALL_X - 2.4); across(FALL_X + 2.4, 21.2); across(34.8, X - 6) }
      rail(s > 0 ? X - .8 : -X, s > 0 ? X : -X + .8, B + 6, F - 6)
    }
    rail(-X + 6, X - 6, B, B + .8)

    // water: a rill from the wall above to the lip, then a free fall into the pool below
    const wall = next ? next.front : -70
    for (const s of [-1, 1]) {
      const x = s * FALL_X, from = index ? wall : -.1
      for (const q of [-1, 1]) parts.box(mats.trim, x + q * 2.1 - .3, x + q * 2.1 + .3, y - .1, y + .5, from, F - .1)
      parts.box(mats.pool, x - 1.9, x + 1.9, y - .1, y + .3, from, F - .02)
      if (index) falls.push({ x, z: F - .05, y0: base + .35, y1: y + .3, width: 3.3, run: 1.1 + h * .05 })
      else { falls.push({ x, z: F - .05, y0: .5, y1: y + .3, width: 3.3, run: 1.7 }); pool(x - 3.4, x + 3.4, F + .3, F + 5.8, .5, .5, 5) }
      if (index === 1) { pool(x - 3.4, x + 3.4, F + .1, F + 1.55, y - h + .45, .22); falls.push({ x, z: WELLS[1].z0 + .1, y0: HALL.floor + .5, y1: base + .3, width: 2.8, run: 1.5, light: .8 }) }
      if (index > 1) pool(x - 3.2, x + 3.2, F + .1, F + 3.4, base + .45, .4, 3)
    }

    // what hangs over the edges, thickest in the corners of the arches
    if (index < 4) for (const s of [-1, 1]) {
      for (let x = open + .6; x < X - 5.8; x += .85 + r() * .6) if (Math.abs(x - FALL_X) > 2.7) drapes.push([s * x, y + .85, F + .12, 0, h, 1])
      if (!index) for (let x = 1; x < 34; x += .9 + r() * .7) if (Math.abs(x - FALL_X) > 2.4 && (x < 20.6 || x > 34)) drapes.push([s * x, y + .85, F + .12, 0, x < 9.4 ? 1.2 : 6, .95])
      for (let z = B + 6; z < F - 6; z += 1 + r() * .7) drapes.push([s * (X + .12), y + .85, z, s * Math.PI / 2, h, .9])
    }
    for (let x = -X + 7; x < X - 7; x += 1.2 + r() * .8) drapes.push([x, y + .85, B - .12, Math.PI, h, .8])
  })

  // ---- stairs between solid cheeks
  for (const f of STAIRS) {
    const h = f.y1 - f.y0, run = f.z1 - f.z0, n = Math.round(h / .3), rise = h / n, tread = run / n, m = 6
    for (let i = 0; i < n; i++) for (let x = -f.half; x < f.half - .05;) { const w = Math.min(1.8 + r() * 2.2, f.half - x); stairs.block(f.x + x + w / 2, f.y1 - (i + .5) * rise - .35, f.z0 + (i + .5) * tread, 0, 1, w - .02, rise + .7, tread + .05); x += w }
    for (const s of [-1, 1]) for (let i = 0; i < m; i++) {
      const a = f.z0 + i * run / m, b = f.z0 + (i + 1) * run / m, top = f.y1 - i * h / m + .9, x0 = s > 0 ? f.x + f.half : f.x - f.half - 1.5
      parts.box(mats.brick, x0, x0 + 1.5, f.y0 - .5, top - .2, a, b); parts.box(mats.trim, x0 - .12, x0 + 1.62, top - .2, top, a - .05, b + .1)
      if (f.y0 === 0) courses(parts, mats.enamel, x0, x0 + 1.5, a, b, top - .85, s > 0 ? 'e' : 'w', .03)
    }
    // an arched passage shows under the tall end of the first flight
  }

  // ---- the front of the hall: a great arch in blue between two shallow towers
  {
    const { portal } = HALL, F = TERRACES[0].front, m = mats.enamel, top = TERRACES[0].y - .95
    parts.add(m, archedWall(-20.6, 20.6, 0, top, 4, [{ x: 0, half: portal.half, spring: portal.spring }], { segments: 28 }).translate(0, 0, F - 2), lapis)
    for (const [rr, w, d, tint] of [[portal.half, .4, .5, gold], [portal.half + .4, 1.1, .3, deep], [portal.half + 1.5, .25, .45, white], [portal.half + 1.75, .35, .3, teal]]) {
      parts.add(m, archRing(rr, w, d, 30).translate(0, portal.spring, F), tint)
      for (const s of [-1, 1]) parts.box(m, s > 0 ? rr : -rr - w, s > 0 ? rr + w : -rr, 0, portal.spring, F - .1, F + d, 0, tint)
    }
    for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI, R = portal.half + .95; rosette(parts, m, Math.cos(a) * R, portal.spring + Math.sin(a) * R, F + .3, 0, .42, i % 2 ? gold : white) }
    for (const s of [-1, 1]) {
      const a = s > 0 ? 9.4 : -12.4, b = a + 3; parts.box(m, a, b, 0, top, F - .5, F + .9, 0, lapis); parts.box(m, a - .15, b + .15, 0, 1.4, F - .5, F + 1.05, 0, deep); parts.box(mats.trim, a - .2, b + .2, top - .1, top + .2, F - .5, F + 1.1)
      for (const [y, kind] of [[1.9, 'bull'], [5.3, 'dragon'], [8.7, 'bull']]) { courses(parts, m, a, b, F - .5, F + .9, y - .45, 's', .04); herd.add(kind, a + 1.5, y, F + .9, 's', -s, .82) }
    }
    courses(parts, m, -20.6, 20.6, F - 4, F, 1.6, 's', .05)
  }

  // ---- forecourt: a square inside the gate, two long pools with lotus on the way to the arch
  const z1 = GATE.inner.tower.z0
  pave(floor, { left: -76, right: 76, back: 5.9, front: z1 + 8, y: .02, slab: 2.2 })
  for (const s of [-1, 1]) { const a = s > 0 ? 8.6 : -16.6; pool(a, a + 8, 13.4, 35, .42, .55, 26); pool(s > 0 ? 38.6 : -45.4, s > 0 ? 45.4 : -38.6, 13.6, 18.6, .42, .5, 9); pool(s > 0 ? 21 : -35, s > 0 ? 35 : -21, 49.4, 54.6, .42, .5, 12) }
  // sunk lip and planted kerb round the wells and the shaft
  for (const [x0, x1, a, b, y] of [...WELLS.map(w => [w.x - w.half, w.x + w.half, w.z0, w.z1, TERRACES[0].y]), [-SHAFT.half, SHAFT.half, SHAFT.z0, SHAFT.z1, TERRACES[3].y]]) {
    for (const [p, q, u, v] of around(x0 - .7, x1 + .7, a - .7, b + .7, [[x0, x1, a, b]])) { parts.box(mats.brick, p, q, y - .3, y + .62, u, v); parts.box(mats.trim, p, q, y + .62, y + .8, u, v) }
  }
  for (const b of gardenBeds()) {
    parts.box(mats.trim, b.x0, b.x1, b.y - .1, b.y + .6, b.z0, b.z0 + .32); parts.box(mats.trim, b.x0, b.x1, b.y - .1, b.y + .6, b.z1 - .32, b.z1); parts.box(mats.trim, b.x0, b.x0 + .32, b.y - .1, b.y + .6, b.z0 + .3, b.z1 - .3); parts.box(mats.trim, b.x1 - .32, b.x1, b.y - .1, b.y + .6, b.z0 + .3, b.z1 - .3)
    const w = b.x1 - b.x0 - .4, d = b.z1 - b.z0 - .4, g = new THREE.PlaneGeometry(w, d, Math.ceil(w / 1.4), Math.ceil(d / 1.4)).rotateX(-Math.PI / 2), p = g.attributes.position
    for (let i = 0; i < p.count; i++) { const e = Math.min(1, (w / 2 - Math.abs(p.getX(i))) * 1.2, (d / 2 - Math.abs(p.getZ(i))) * 1.2); p.setY(i, e * (.12 + r() * .26)) }
    g.computeVertexNormals(); parts.add(mats.soil, g.translate((b.x0 + b.x1) / 2, b.y + .46, (b.z0 + b.z1) / 2))
  }

  parts.build(group, { name: 'Terraces' })
  group.add(floor.mesh(mats.paving, { name: 'Terrace paving', shadow: false }), stairs.mesh(mats.steps, { name: 'Great stairs', shadow: false }), scatter(steppedMerlon(), mats.brick, merlons, { name: 'Stepped battlements' }))
  group.add(scatter(lotusPad(), mats.lotus, pads, { name: 'Lotus leaves', shadow: false, tints: ['#ffffff', '#d7e6b8', '#f2e4a8', '#c5d8a4'] }), scatter(lotusFlower(), mats.petals, flowers, { name: 'Lotus', shadow: false }))
  const water = createFalls(group, falls, clock, { low }), beasts = herd.build(group, mats.enamel, { low, name: 'Portal beasts' })
 
  return { group, drapes, update(eye, pixels) { beasts.update(eye); water.update(pixels) } }
}
