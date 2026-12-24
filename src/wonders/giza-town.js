import * as THREE from 'three'
import { randomFrom } from './masonry.js'
import { scatter } from './flora.js'
import { scatterByDistance } from './detail.js'
import { QUAY, gizaNoise as noise, gizaTerrain } from './giza-layout.js'
import { HOUSE_KITS, fieldPlan, townPlan } from './giza-plan.js'
import { Heap, awning, mergeColored } from './giza-parts.js'

// The people's side of Giza: mud-brick houses in crooked streets, their roofs lived on, the market on the
// quay with its jars, baskets and awnings, and cattle at the edge of the fields.

/** A plastered mud wall block: battered, its top worn round and uneven, colour carrying soft shade near the ground. */
function mud(w, h, d, x, y, z, r, cells = 5) {
  const g = new THREE.BoxGeometry(w, h, d, cells, 3, cells).translate(0, h / 2, 0), p = g.attributes.position, c = [], k = r() * 50
  for (let i = 0; i < p.count; i++) {
    const Y = p.getY(i), v = Y / h, lean = 1 - v * .035, dent = (noise(p.getX(i) * .9 + k, Y * .9 + p.getZ(i) * .8) - .5) * .13
    p.setXYZ(i, p.getX(i) * lean + dent, Y + (v > .9 ? (noise(p.getX(i) * .8 + k, p.getZ(i) * .8) - .6) * .22 : 0), p.getZ(i) * lean + dent); const s = Math.min(1, .72 + v * .5) * (.92 + dent); c.push(s, s, s)
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g.translate(x, y, z)
}

const JAR = [[.04, 0], [.2, .1], [.36, .45], [.35, .78], [.18, 1.02], [.15, 1.2], [.23, 1.28], [.13, 1.27]].map(p => new THREE.Vector2(...p))
export const jar = (around = 12) => new THREE.LatheGeometry(JAR, around)

function house({ rooms, yard, seed }) {
  const r = randomFrom(seed * 71 + 3), wall = [], far = [], wood = new Heap(), dark = new Heap(), cloth = new Heap(), W = {}, K = {}, C = {}, R = {}
  rooms.forEach((o, i) => {
    const y = o.base ? o.base - .1 : -.9, tall = o.h + (o.base ? .1 : .9)
    wall.push(mud(o.w, tall, o.d, o.x, y, o.z, r)); far.push(mud(o.w, tall, o.d, o.x, y, o.z, r, 1))
    // parapet around the flat roof
    const top = o.base + o.h, stacked = rooms.some(b => b !== o && b.base > o.base); for (const s of [-1, 1]) wall.push(mud(o.w * .97, .8, .26, o.x, top - .3, o.z + s * (o.d / 2 * .965 - .13), r, 4), mud(.26, .8, o.d * .97, o.x + s * (o.w / 2 * .965 - .13), top - .3, o.z, r, 4))
    for (let k = 0, n = Math.round(o.w / .85); k < n; k++) { const X = o.x - o.w / 2 + (k + .5) * o.w / n; for (const s of [-1, 1]) wood.pole(W, [X, top - .34, o.z + s * (o.d / 2 - .4)], [X, top - .36 + r() * .05, o.z + s * (o.d / 2 + .3 + r() * .12)], .075, .065, 5) }
    // small windows high in the wall, with bars
    for (const [nx, nz, len, off] of [[0, 1, o.w, o.d / 2], [0, -1, o.w, o.d / 2], [1, 0, o.d, o.w / 2], [-1, 0, o.d, o.w / 2]]) for (let k = 0; k < 2; k++) if (r() < .55) {
      const u = (k ? .27 : -.27) * len, X = o.x + nx * (off * .985) + nz * u, Z = o.z + nz * (off * .985) - nx * u, Y = o.base + o.h * .66, yaw = Math.atan2(nx, nz); dark.box(K, .62, .72, .16, X, Y, Z, yaw); wood.box(W, .9, .12, .28, X, Y + .42, Z, yaw); for (const q of [-.16, 0, .16]) wood.box(W, .05, .7, .05, X + nz * q + nx * .09, Y, Z - nx * q + nz * .09, yaw)
    }
    if (i < 2 || o.base) { const Z = o.z + o.d / 2 * .985, X = o.x + (i ? 0 : -o.w * .1), Y = Math.max(0, o.base); if (i !== 0 || seed % 2 === 0) { dark.box(K, 1.05, 2.05, .16, X, Y + 1.0, Z); wood.box(W, 1.5, .18, .34, X, Y + 2.1, Z); wood.box(W, .12, 2, .3, X - .56, Y + 1, Z).box(W, .12, 2, .3, X + .56, Y + 1, Z); wall.push(mud(1.5, .22, .7, X, Y - .04, Z + .3, r, 1)) } }
    // life on the roof: a sunshade of palm mats, jars, bedding
    if (!stacked && r() < .75) { const w = Math.min(3.4, o.w - 1), d = Math.min(2.8, o.d - 1); for (const a of [-1, 1]) for (const b of [-1, 1]) wood.pole(W, [o.x + a * w / 2, top - .1, o.z + b * d / 2], [o.x + a * w / 2, top + 2.1, o.z + b * d / 2], .06, .05, 5); cloth.add(r() < .5 ? C : R, awning(w + .5, d + .5, .22, 5).translate(o.x, top + 2.15, o.z)) }
  })
  // an outside stair up to the roof, built against the back
  const main = rooms[0], steps = 9; for (let i = 0; i < steps; i++) wall.push(mud(.62, .9 + (i + 1) * main.h / steps, 1.0, main.x - main.w / 2 + .5 + i * .6, -.9, main.z - main.d / 2 - .5, r, 1))
  // yard: a low wall with a gate, an oven, a mat to sit under
  const back = main.d / 2, front = yard.z, x0 = yard.x - yard.w / 2, x1 = yard.x + yard.w / 2, mid = (back + front) / 2
  wall.push(mud(.34, 2.1, front - back, x0, -.8, mid, r, 3), mud(.34, 2.1, front - back, x1, -.8, mid, r, 3), mud(yard.w * .52, 2.1, .34, x0 + yard.w * .26, -.8, front, r, 4), mud(yard.w * .28, 2.1, .34, x1 - yard.w * .14, -.8, front, r, 3))
  far.push(mud(yard.w * .52, 2.1, .34, x0 + yard.w * .26, -.8, front, r, 1), mud(.34, 2.1, front - back, x1, -.8, mid, r, 1))
  { const g = new THREE.SphereGeometry(.75, 12, 7, 0, Math.PI * 2, 0, 1.45).scale(1, 1.25, 1).translate(x1 - 1.2, .05, front - 1.3); wall.push(g); dark.box(K, .4, .4, .2, x1 - 1.2, .45, front - .56) }
  cloth.add(C, awning(3.2, 2.2, .25, 5).translate(x0 + 2.1, 2.3, back + 1.2)); for (const a of [.6, 3.6]) wood.pole(W, [x0 + a, -.4, back + 2.2], [x0 + a, 2.35, back + 2.2], .07, .05, 5)
  const jars = []; for (let i = 0; i < 6; i++) jars.push([x0 + .7 + r() * 2.6, .02, front - .6 - r() * 1, .75 + r() * .4]); for (let i = 0; i < 2; i++) jars.push([main.x + main.w * .3 - i * .6, main.h + main.base - .02, main.z + main.d * .3, .8])
  const pots = mergeColored(jars.map(([x, y, z, s]) => jar(9).scale(s, s, s).translate(x, y, z)))
  return { wall: mergeColored(wall, .95), far: mergeColored(far), wood: wood.merged(W), dark: dark.merged(K), cloth: cloth.merged(C), mats: cloth.merged(R), pots }
}

export function createTown(group, mats, { low = false, reach = 1 } = {}) {
  const r = randomFrom(3301), far = [], heap = new Heap()
  // ---- houses
  HOUSE_KITS.forEach((plan, k) => {
    const kit = house(plan), rows = townPlan().filter(h => h.kit === k).map(h => [h.x, h.y + .3, h.z, h.s, h.s * h.tall, h.s, h.turn]); if (!rows.length) return
    const put = (levels, m, name, more) => far.push(scatterByDistance(group, levels, m, rows, { name, ...more })), D = 210 * reach + 20
    put([{ geometry: kit.wall, within: 150 * reach }, { geometry: kit.far }], k % 3 ? mats.mudbrick : mats.plaster, 'Houses', { tints: ['#ffffff', '#efe2cf', '#e2cfb4', '#f6efe4'] })
    put([{ geometry: kit.wood, within: D * .7 }], mats.cedarWood, 'House timber', { shadow: false }); put([{ geometry: kit.dark, within: 420 }], mats.dark, 'Doors and windows', { shadow: false }); put([{ geometry: kit.cloth, within: D }], mats.linen, 'Awnings', { tints: ['#ffffff', '#d9b48a', '#c98d6a', '#e8dcc0'] })
    if (kit.mats) put([{ geometry: kit.mats, within: D }], mats.reedMat, 'Roof mats', { shadow: false }); put([{ geometry: kit.pots, within: 90 * reach }], mats.terracottaMat, 'House jars', { shadow: false })
  })
  // small things in the lanes
  const lane = [], bins = []; for (const h of townPlan()) for (let i = 0; i < 3; i++) { const a = r() * 6.28, x = h.x + Math.cos(a) * 8.6, z = h.z + Math.sin(a) * 8.6; if (townPlan().some(o => Math.hypot(o.x - x, o.z - z) < 7.8)) continue; const s = .7 + r() * .5; (r() < .6 ? lane : bins).push([x, gizaTerrain(x, z), z, s, s, s, r() * 6.28]) }
  far.push(scatterByDistance(group, [{ geometry: jar(9), within: 100 * reach }], mats.terracottaMat, lane, { name: 'Jars in the lanes', shadow: false }), scatterByDistance(group, [{ geometry: new THREE.CylinderGeometry(.95, 1.1, 1.7, 12).translate(0, .8, 0), within: 260 * reach }], mats.mudbrick, bins, { name: 'Grain bins' }))

  // ---- the market on the quay
  const y = QUAY.top, jars = [], baskets = [], sacks = [], logs = [], basket = new THREE.LatheGeometry([[0, .02], [.4, 0], [.52, .3], [.5, .55], [.44, .5], [.4, .3], [0, .3]].map(p => new THREE.Vector2(...p)), 14)
  for (const [i, z] of [-66, -50, -36, 33, 58, 74, 92, 108, 128, 146, 164].entries()) {
    const x = 344 + (i % 3) * 3.4, w = 5.4 + r() * 1.6, d = 4.2 + r() * 1.8, turn = (r() - .5) * .16, c = Math.cos(turn), s = Math.sin(turn), at = (a, b) => [x + a * c + b * s, z - a * s + b * c]
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const [X, Z] = at(a * w / 2, b * d / 2); heap.pole(mats.cedarWood, [X, y, Z], [X, y + 3 + (a > 0 ? 0 : .5), Z], .09, .07, 6) }
    const roof = awning(w + .8, d + .8, .4, 8), q = roof.attributes.position; for (let k = 0; k < q.count; k++) q.setY(k, q.getY(k) - q.getX(k) / w * .5); roof.computeVertexNormals(); heap.add([mats.linen, mats.sailMats[2], mats.reedMat][i % 3], roof.rotateY(turn).translate(x, y + 3.3, z))
    for (const b of [-.28, .28]) { const [X, Z] = at(.4, b * d); heap.box(mats.cedarWood, w * .7, .12, .9, X, y + .75, Z, turn); for (const a of [-1, 1]) { const [U, V] = at(.4 + a * w * .3, b * d); heap.box(mats.cedarWood, .12, .7, .7, U, y + .35, V, turn) } for (let k = 0; k < 4; k++) { const [U, V] = at(.4 + (k - 1.5) * w * .17, b * d); if (r() < .7) baskets.push([U, y + .81, V, .6, .6, .6, r() * 6]) } }
    for (let k = 0; k < 13; k++) { const [X, Z] = at((r() - .5) * (w + 3), (r() < .5 ? -1 : 1) * (d / 2 + .5 + r() * 1.3)), m = .75 + r() * .5; (r() < .6 ? jars : r() < .5 ? baskets : sacks).push([X, y, Z, m, m, m, r() * 6.28]) }
  }
  for (const [X, Z, n] of [[354, -14, 5], [353, 84, 6], [340, 118, 4]]) for (let i = 0; i < n; i++) for (let k = 0; k < n - i; k++) logs.push([X + (k + i / 2) * .62, y + .3 + i * .52, Z + (r() - .5) * 1.6, .85 + r() * .25, .85 + r() * .25, .75 + r() * .3, (r() - .5) * .05])
  for (const [X, Z] of [[352, 20], [355, -30], [350, 136]]) for (let i = 0; i < 9; i++) heap.box(i % 3 ? mats.cedarWood : mats.temple, 1.5 + r() * .8, 1.1, 1.3, X + (i % 3) * 2.1, y + .55 + (i > 6 ? 1.12 : 0), Z + Math.floor(i / 3) * 1.8 * (i > 6 ? .4 : 1), (r() - .5) * .3)
  const sack = new THREE.SphereGeometry(.45, 10, 8).scale(1, .72, .7).translate(0, .28, 0), log = new THREE.CylinderGeometry(.3, .33, 9, 9).rotateX(Math.PI / 2)
  for (const [g, m, rows, name] of [[jar(12), mats.terracottaMat, jars, 'Jars'], [basket, mats.reedMat, baskets, 'Baskets'], [sack, mats.linen, sacks, 'Sacks'], [log, mats.cedarWood, logs, 'Cedar logs']]) group.add(scatter(g, m, rows, { name, shadow: g === log }))
  // a crane of poles for unloading stone, and a sledge way
  heap.pole(mats.cedarWood, [357, y, 5 + 20], [357, y + 6, 25], .22, .16, 8).pole(mats.cedarWood, [352.6, y + 4.4, 25], [365.4, y + 7.6, 25], .15, .1, 8).pole(mats.reedMat, [365.2, y + 7.5, 25], [365.2, y + 2.4, 25], .03, .03, 4).box(mats.temple, 1.4, 1, 1.4, 365.2, y + 2, 25).box(mats.temple, 1.6, .9, 1.2, 352.8, y + 3.9, 25)
  heap.flush(group, 'Quay market')

  return {
    update(eye) { for (const f of far) f.update(eye) },
    /** Long-horned cattle where the grass meets the fields. */
    settle({ cow, cowfeed }) {
      const stand = [], graze = []; for (const [cx, cz, n] of [[300, -128, 7], [214, -318, 6], [306, 330, 8], [332, 186, 4]]) for (let i = 0; i < n; i++) { const x = cx + (r() - .5) * 26, z = cz + (r() - .5) * 22; if (townPlan().some(h => Math.hypot(h.x - x, h.z - z) < 9) || fieldPlan().some(f => x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 && f.crop < 3)) continue; const s = .92 + r() * .16; (r() < .55 ? graze : stand).push([x, gizaTerrain(x, z) - .03, z, s, s, s, r() * 6.28]) }
      const tints = ['#8a5a3a', '#d8c4a6', '#5d4030', '#b98a5e', '#efe4d0']; for (const [g, rows] of [[cow, stand], [cowfeed, graze]]) if (g && rows.length) far.push(scatterByDistance(group, [{ geometry: g, within: 230 * reach }], mats.hide, rows, { name: 'Cattle', tints }))
    },
  }
}
