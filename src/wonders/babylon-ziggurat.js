import * as THREE from 'three'
import { ZIGGURAT } from './babylon-site.js'
import { precinctWalls } from './babylon-layout.js'
import { GLAZE, Parts, archRing, archedWall, buttresses, friezeBand, merlonRing, merlonRow } from './babylon-kit.js'
import { courses, whiteMerlon } from './babylon-gate.js'
import { Masonry } from './masonry.js'
import { pave } from './town-kit.js'
import { scatterByDistance } from './detail.js'

// Etemenanki, the house that is the foundation of heaven and earth: six stages of brick and the blue shrine
// of Marduk, a long middle stair and two along the front, standing in its walled court.

// colours of the stages, from the ground up: plain brick, then the washes the old writers give
const WASH = ['#ffffff', '#f2dcb8', '#d98f62', '#fff4e0', '#8f7f86', '#e8b765']

export function createZiggurat(scene, mats, { low = false } = {}) {
  const group = new THREE.Group(); group.name = 'Etemenanki'; scene.add(group)
  const parts = new Parts(), merlons = [], blue = [], floor = new Masonry(91), { x, z, stages, shrine, stair, precinct } = ZIGGURAT, m = mats.brickFar
  let y = 0
  stages.forEach(([half, h], i) => {
    const tint = WASH[i], lean = h * .05, n = Math.round(half / (i ? 3.1 : 3.6)), step = half * 2 / n
    parts.box(m, x - half + .9, x + half - .9, y - 1, y + h, z - half + .9, z + half - .9, lean, tint)
    // pairs of deep grooves between broad buttresses, so that the low sun draws every stage in stripes
    for (let k = 0; k < n; k++) for (const [a, b, out] of [[.10, .90, .5], [.24, .76, 1]]) for (const s of [-1, 1]) {
      const u0 = -half + (k + a) * step, u1 = -half + (k + b) * step, o = half - .9 + out, up = y + h - 2.6 + (out < 1 ? .5 : 0)
      const front = new THREE.BoxGeometry(u1 - u0, up - y, 1.6), side = new THREE.BoxGeometry(1.6, up - y, u1 - u0)
      for (const [g, axis] of [[front, 2], [side, 0]]) { const p = g.attributes.position; for (let j = 0; j < p.count; j++) if (p.getY(j) > 0) p.setComponent(j, axis, p.getComponent(j, axis) - s * lean) }
      parts.add(m, front.translate(x + (u0 + u1) / 2, (y + up) / 2, z + s * (o - .8)), tint); parts.add(m, side.translate(x + s * (o - .8), (y + up) / 2, z + (u0 + u1) / 2), tint)
    }
    // dark layers of reed and pitch between the courses, a crown that throws a line of shadow, a dark foot
    for (let k = 1; k * 3.2 < h - 3; k++) { const e = half - .82 - lean * k * 3.2 / h; parts.box(m, x - e, x + e, y + k * 3.2, y + k * 3.2 + .16, z - e, z + e, 0, '#6d5136') }
    parts.box(m, x - half - .25, x + half + .25, y - 1, y + (i ? .9 : 2.2), z - half - .25, z + half + .25, .1, '#a07a52')
    const e = half - lean; parts.box(m, x - e - .1, x + e + .1, y + h - 2.3, y + h, z - e - .1, z + e + .1, 0, tint)
    if (i > 1) friezeBand(parts, mats.frieze, x - e, x + e, z - e, z + e, y + h - 1.9, 1.1, .22)
    merlonRing(merlons, x - e + .3, x + e - .3, z - e + .3, z + e - .3, y + h, 2.2, i ? 1.1 : 1.45); y += h
  })
  // the shrine
  {
    const h = shrine.height, a = shrine.half, e = mats.enamel; parts.box(e, x - a, x + a, y, y + h, z - a, z + a, .3, '#2450ae'); buttresses(parts, e, x - a, x + a, z - a, z + a, y, y + h - 2.4, { step: 3, proud: .5, wide: .5, tint: '#2450ae' })
    courses(parts, e, x - a - .4, x + a + .4, z - a - .4, z + a + .4, y + 1.5); parts.box(mats.gold, x - a - .5, x + a + .5, y + h - 2.4, y + h - 1.9, z - a - .5, z + a + .5); friezeBand(parts, mats.frieze, x - a, x + a, z - a, z + a, y + h - 1.7, 1.2, .5); parts.box(mats.gold, x - a - .6, x + a + .6, y + h - .4, y + h, z - a - .6, z + a + .6)
    merlonRing(blue, x - a, x + a, z - a, z + a, y + h, 2.2, 1.2)
    for (const s of [-1, 1]) for (const t of [-1, 1]) parts.add(mats.gold, new THREE.TorusGeometry(1.5, .3, 6, 12, Math.PI * .62).rotateY(-Math.atan2(t, s)).translate(x + s * (a - 1), y + h + .2, z + t * (a - 1)))
    parts.add(e, archedWall(-3.4, 3.4, 0, 8.4, .5, [{ x: 0, half: 2.2, spring: 5 }], { segments: 16 }).translate(x, y, z + a + .6), GLAZE.white); parts.add(mats.gold, archRing(2.2, .4, .2, 18).translate(x, y + 5, z + a + .85)); parts.box(mats.gold, x - 2.2, x + 2.2, y, y + 7, z + a + .3, z + a + .5)
  }

  // ---- the three stairs, and the gatehouse where they meet
  const front = z + stages[0][0], second = z + stages[1][0], high = stages[0][1] + stages[1][1], n = 84
  for (let i = 0; i < n; i++) { const a = second + stair.run * i / n, top = high * (1 - i / n); parts.box(m, x - stair.half, x + stair.half, Math.max(-1, top - 3), top, a, a + stair.run / n + .02, 0, '#ecd3a8') }
  { // the middle stair rests on a long wedge between stepped cheeks
    const wedge = new THREE.Shape(); wedge.moveTo(0, -1).lineTo(stair.run, -1).lineTo(stair.run, -.6).lineTo(0, high - 2.4).closePath()
    parts.add(m, new THREE.ExtrudeGeometry(wedge, { depth: stair.half * 2, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + stair.half, 0, second), '#e8cda0')
    for (const s of [-1, 1]) for (let i = 0; i < 16; i++) { const a = second + stair.run * i / 16, top = high * (1 - i / 16) + 1; parts.box(m, x + s * (stair.half + .8) - .8, x + s * (stair.half + .8) + .8, -1, top, a, a + stair.run / 16 + .02, 0, '#f2dcb8'); if (i % 2 === 0) merlonRow(merlons, x + s * (stair.half + .8), a + .3, x + s * (stair.half + .8), a + 2.4, top, 2.2, .9) }
  }
  for (const s of [-1, 1]) for (let i = 0; i < 52; i++) { const u = stair.half + 1.6 + i * (stages[0][0] - stair.half - 2) / 52, w = (stages[0][0] - stair.half - 2) / 52, top = stages[0][1] * (1 - i / 52); parts.box(m, s > 0 ? x + u : x - u - w, s > 0 ? x + u + w : x - u, -1, top, front, front + 6, 0, '#ecd3a8'); if (i % 3 === 0) parts.box(m, s > 0 ? x + u : x - u - w * 3, s > 0 ? x + u + w * 3 : x - u, -1, top + 1, front + 6, front + 7.2, 0, '#f2dcb8') }
  { const Y = stages[0][1], Z = front - 3; for (const s of [-1, 1]) { parts.box(m, x + s * 9 - 2.6, x + s * 9 + 2.6, Y, Y + 10, Z - 4, Z + 4, .1, '#f4dcb4'); merlonRing(merlons, x + s * 9 - 2.3, x + s * 9 + 2.3, Z - 3.7, Z + 3.7, Y + 10, 2.2, .9) } }

  // ---- the court around it
  for (const w of precinctWalls()) {
    parts.box(m, w.x0, w.x1, -1, precinct.top, w.z0, w.z1, .1, '#f4e2c0'); const wide = w.x1 - w.x0 > w.z1 - w.z0; buttresses(parts, m, w.x0, w.x1, w.z0, w.z1, -1, precinct.top - 1.4, { step: 5, proud: .5, sides: wide ? 'ns' : 'ew', tint: '#f4e2c0' })
    wide ? merlonRow(merlons, w.x0, (w.z0 + w.z1) / 2, w.x1, (w.z0 + w.z1) / 2, precinct.top, 2.3, 1.2) : merlonRow(merlons, (w.x0 + w.x1) / 2, w.z0, (w.x0 + w.x1) / 2, w.z1, precinct.top, 2.3, 1.2)
  }
  const { halfX, halfZ } = precinct
  for (const s of [-1, 1]) { parts.box(m, x + s * 12 - 3.4, x + s * 12 + 3.4, -1, 14, z + halfZ - 5, z + halfZ + 2, .15, '#f7e6c6'); merlonRing(merlons, x + s * 12 - 3, x + s * 12 + 3, z + halfZ - 4.6, z + halfZ + 1.6, 14, 2.2, 1.1); friezeBand(parts, mats.frieze, x + s * 12 - 3.3, x + s * 12 + 3.3, z + halfZ - 5, z + halfZ + 2, 11.6, 1.2) }
  // storerooms and priests' houses along the walls
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const a = z - halfZ + 8 + i * 18.4, h = 4.4 + (i * 5 % 3) * .8, x0 = s > 0 ? x + halfX - 14 : x - halfX + 3; parts.box(m, x0, x0 + 11, -1, h, a, a + 16.6, .1, ['#fff3dc', '#efd8b2', '#f9e8c8'][i % 3]); buttresses(parts, m, x0, x0 + 11, a, a + 16.6, -1, h - .6, { step: 3.3, proud: .25, sides: s > 0 ? 'w' : 'e', tint: '#f4e2c0' }); for (let k = 0; k < 3; k++) parts.box(mats.timber, s > 0 ? x0 - .3 : x0 + 10.9, s > 0 ? x0 + .1 : x0 + 11.3, 0, 2.4, a + 3 + k * 5, a + 4.3 + k * 5, 0, '#8a5a34') }
  pave(floor, { left: x - halfX + 3, right: x + halfX - 3, back: z - halfZ + 3, front: z + halfZ + 3, y: .05, slab: 3.4 })

  parts.build(group, { name: 'Ziggurat' }); group.add(floor.mesh(mats.paving, { name: 'Precinct paving', shadow: false }))
  const cap = whiteMerlon(), plain = new THREE.BoxGeometry(1.2, 1.4, .7).translate(0, .7, 0), white = g => { g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); return g }
  const sets = [scatterByDistance(group, [{ geometry: cap, within: low ? 90 : 200 }, { geometry: white(plain) }], m, merlons, { name: 'Ziggurat battlements' }), scatterByDistance(group, [{ geometry: cap }], mats.enamel, blue, { name: 'Shrine battlements', tints: ['#2f62c4'] })]
  return { group, update(eye) { for (const s of sets) s.update(eye) } }
}
