import * as THREE from 'three'
import { Masonry, randomFrom } from './masonry.js'
import { box, lathe, merge } from './olympia-temple.js'
import { pave } from './town-kit.js'
import { scatter } from './flora.js'
import { createFlame } from './pharos-fire.js'
import { cavetto, mergeUv, papyrusColumn } from './giza-parts.js'
import { CHAMBER_COLUMNS, FIRES, INSIDE, SHRINE, THRONE } from './giza-inside.js'
import { wingedSun } from './giza-gallery.js'

// The King's Chamber: red granite, painted walls, columns under a sky of golden stars, a gilded shrine over
// the open sarcophagus, the king on his throne in the light of the shaft, and his treasure along the walls.

const TAU = Math.PI * 2
const { chamber, lintel, shaft, court } = INSIDE, F = chamber.floor

/** A flat panel with texture coordinates in metres divided by tile. n is its outward direction. */
function panel(x, y, z, w, h, nx, nz, tile, u0 = 0) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, u0 + (uv.getX(i) - .5) * w / tile, uv.getY(i) * h / tile * 2)
  return g.rotateY(Math.atan2(nx, nz)).translate(x, y, z)
}

/** The case of a mummy lying on its back along x, head to the west, feet at +x. */
function coffin(long) {
  const rows = [[0, .02, .02], [.02, .30, .26], [.10, .36, .34], [.17, .33, .36], [.21, .27, .30], [.25, .52, .34], [.32, .60, .38], [.45, .56, .38], [.62, .46, .33], [.80, .36, .28], [.88, .32, .30], [.93, .33, .46], [.98, .30, .48], [1, .02, .02]], v = [], index = [], n = 24
  rows.forEach(([t, w, h], i) => { for (let j = 0; j <= n; j++) { const a = j / n * TAU; v.push(t * long, Math.max(-.12, Math.sin(a)) * h * long * .36, Math.cos(a) * w * long * .36); if (i && j) { const q = i * (n + 1) + j; index.push(q - n - 2, q - 1, q - n - 1, q - 1, q, q - n - 1) } } })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index); g.computeVertexNormals(); return g
}

/** A light chariot of bent wood and gold leaf. */
function chariot() {
  const wood = [], gold = []
  for (const s of [-1, 1]) {
    gold.push(new THREE.TorusGeometry(.92, .06, 8, 36).translate(0, .98, s * .95)); wood.push(new THREE.CylinderGeometry(.13, .13, .3, 12).rotateX(Math.PI / 2).translate(0, .98, s * .95))
    for (let i = 0; i < 6; i++) wood.push(new THREE.CylinderGeometry(.032, .045, .88, 6).translate(0, .46, 0).rotateZ(i / 6 * TAU).translate(0, .98, s * .95))
  }
  wood.push(new THREE.CylinderGeometry(.05, .05, 2.1, 8).rotateX(Math.PI / 2).translate(0, .98, 0), box(1.0, .08, 1.4, .1, 1.12, 0), new THREE.CylinderGeometry(.045, .055, 3.6, 8).rotateZ(-Math.PI / 2 + .12).translate(-2.1, 1.3, 0), new THREE.CylinderGeometry(.04, .04, 1.6, 8).rotateX(Math.PI / 2).translate(-3.8, 1.52, 0))
  const front = new THREE.CylinderGeometry(.72, .72, .95, 20, 1, true, Math.PI * .98, Math.PI * 1.04).translate(.12, 1.62, 0); gold.push(front, new THREE.TorusGeometry(.72, .035, 6, 24, Math.PI).rotateX(Math.PI / 2).rotateY(-Math.PI / 2).translate(.12, 2.1, 0))
  return { wood: merge(wood), gold: merge(gold) }
}

/** A heap of coins, rings and plate: a low mound with its surface broken up. */
function hoard(r, wide, tall) {
  const g = new THREE.SphereGeometry(1, 26, 12, 0, TAU, 0, Math.PI / 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const k = 1 + .16 * Math.sin(p.getX(i) * 9 + p.getZ(i) * 7) * Math.cos(p.getZ(i) * 11), e = 1 + (r() - .5) * .08; p.setXYZ(i, p.getX(i) * wide * k * e, p.getY(i) ** 1.5 * tall * e, p.getZ(i) * wide * .8 * k * e) }
  g.computeVertexNormals(); return g
}

export function createChamber(group, m, { low = false } = {}) {
  const r = randomFrom(1323), red = new Masonry(41), floor = new Masonry(42), trim = [], gold = [], blue = [], crimson = [], wood = [], scenes = [], stars = [], alabaster = [], relief = []
  const put = (g, material, name, at) => { const mesh = new THREE.Mesh(g, material); mesh.name = name; if (at) mesh.position.set(...at); group.add(mesh); return mesh }
  const { x0, x1, half: Z, top } = chamber, X = (x0 + x1) / 2, W = x1 - x0, H = top - F, s0 = shaft.x - shaft.half, s1 = shaft.x + shaft.half
  // ---- walls: a granite foot and head with painted plaster between them
  const door = y => y < lintel.top ? lintel.half : 0
  red.wall({ x: X, y: F, z: -Z, nx: 0, nz: 1, length: W, height: H, course: 2, width: 3.8, depth: 1.2, rough: .008 }); red.wall({ x: x0, y: F, z: 0, nx: 1, nz: 0, length: Z * 2, height: H, course: 2, width: 3.8, depth: 1.2, rough: .008 })
  red.wall({ x: x1, y: F, z: 0, nx: -1, nz: 0, length: Z * 2, height: H, course: 2, width: 3.8, depth: 1.2, rough: .008, hole: door, sill: lintel.top })
  // the south wall in three parts, around the mouth of the shaft
  for (const [a, b] of [[x0, s0], [s1, x1]]) red.wall({ x: (a + b) / 2, y: F, z: Z, nx: 0, nz: -1, length: b - a, height: H, course: 2, width: 3.8, depth: 1.2, rough: .008 })
  red.wall({ x: shaft.x, y: F + shaft.tall, z: Z, nx: 0, nz: -1, length: shaft.half * 2, height: H - shaft.tall, course: 2, width: 3.8, depth: 1.2, rough: .008 })
  const low_ = F + 1.7, tall = 10, tile = 20, side = (a, b, z, nz) => scenes.push(panel((a + b) / 2, low_ + tall / 2, z - nz * -.09, b - a - .5, tall, 0, nz, tile, (a + b) / 40 * nz))
  side(x0 + .3, x1 - .3, -Z, 1); side(x0 + .3, s0 - 1.2, Z, -1); side(s1 + 1.2, x1 - .3, Z, -1); scenes.push(panel(x0 + .09, low_ + tall / 2, 0, Z * 2 - .7, tall, 1, 0, tile, .3)); for (const s of [-1, 1]) scenes.push(panel(x1 - .09, low_ + tall / 2, s * (lintel.half + 1.3 + Z) / 2, Z - lintel.half - 1.8, tall, -1, 0, tile, s * .4))
  // mouldings: a gilded line under and over the pictures, a cavetto of blue leaves below the ceiling
  const ring = (list, y, h, d, skip = false) => { list.push(box(W, h, d, X, y, -Z + d / 2), box(d, h, Z * 2, x0 + d / 2, y, 0)); if (skip) { for (const [a, b] of [[x0, s0 - 1.1], [s1 + 1.1, x1]]) list.push(box(b - a, h, d, (a + b) / 2, y, Z - d / 2)); for (const s of [-1, 1]) list.push(box(d, h, Z - lintel.half - 1.1, x1 - d / 2, y, s * (Z + lintel.half + 1.1) / 2)) } else list.push(box(W, h, d, X, y, Z - d / 2), box(d, h, Z * 2, x1 - d / 2, y, 0)) }
  ring(trim, F + .75, 1.5, .34, true); ring(gold, F + 1.6, .16, .40, true); ring(gold, low_ + tall + .1, .2, .30, true); ring(blue, top - 2.9, 1.1, .5); ring(gold, top - 3.55, .14, .6); ring(gold, top - 2.25, .14, .6); ring(trim, top - .55, 1.1, 1.5); ring(trim, top - 1.5, .8, .9)
  { const leaf = new THREE.CapsuleGeometry(.2, .5, 3, 8).scale(1, 1, .5), rows = []; for (let x = x0 + .6; x < x1; x += .62) rows.push([x, top - 2.9, -Z + .5, 1, 1, 1], [x, top - 2.9, Z - .5, 1, 1, 1]); for (let z = -Z + .6; z < Z; z += .62) rows.push([x0 + .5, top - 2.9, z, 1, 1, 1, Math.PI / 2], [x1 - .5, top - 2.9, z, 1, 1, 1, Math.PI / 2]); group.add(scatter(leaf, m.gilt, rows, { name: 'Leaf frieze', shadow: false })) }
  // frame of the shaft's mouth
  for (const s of [-1, 1]) { trim.push(box(1.1, shaft.tall + .6, .9, shaft.x + s * (shaft.half + .5), F + shaft.tall / 2, Z - .3)); gold.push(box(.14, shaft.tall, .1, shaft.x + s * (shaft.half + .06), F + shaft.tall / 2, Z - .78)) }
  trim.push(box(shaft.half * 2 + 3, 1.2, 1.1, shaft.x, F + shaft.tall + .7, Z - .3)); gold.push(wingedSun(7).rotateY(Math.PI / 2).translate(shaft.x, F + shaft.tall + 2.4, Z - .4))
  // ---- ceiling and beams
  for (let i = 0; i < 9; i++) { const w = W / 9, g = new THREE.PlaneGeometry(w - .05, Z * 2), uv = g.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, (uv.getX(k) + i) * w / 4.4, uv.getY(k) * Z * 2 / 4.4); stars.push(g.rotateX(Math.PI / 2).translate(x0 + (i + .5) * w, top - .02 - (i % 2) * .03, 0)) }
  for (const s of [-1, 1]) { trim.push(box(W, 1.7, 1.9, X, top - .85, s * 8)); gold.push(box(W, .12, 2, X, top - 1.72, s * 8)); for (const e of [-1, 1]) blue.push(box(W, .7, .1, X, top - 1, s * 8 + e * .96)) }
  // ---- columns
  const g = papyrusColumn(1.12, H - 2.5, low ? 20 : 40), shaftRows = CHAMBER_COLUMNS.map(([x, z], i) => [x, F, z, 1, 1, 1, i * .8]); group.add(scatter(g, m.column, shaftRows, { name: 'Painted columns', shadow: false }))
  for (const [x, z] of CHAMBER_COLUMNS) trim.push(box(2.3, .9, 2.3, x, top - 2.1, z), new THREE.CylinderGeometry(1.75, 1.85, .34, 28).translate(x, F + .12, z))
  pave(floor, { left: x0, right: x1, back: -Z, front: Z, y: F, slab: 2.9 })

  // ---- the shrine over the sarcophagus
  {
    const { x, halfX: a, halfZ: b } = SHRINE, T = F + SHRINE.top
    for (let i = 0; i < 2; i++) trim.push(box((a + .9 - i * .5) * 2, .3, (b + 1.2 - i * .5) * 2, x - i * .2, F + .15 + i * .3, 0))
    for (const s of [-1, 1]) for (const k of [-1, 0, 1]) { gold.push(new THREE.CylinderGeometry(.19, .24, 7.1, 14).translate(x + k * (a - .3), F + 4.1, s * (b - .3)), new THREE.CylinderGeometry(.42, .17, .7, 14).translate(x + k * (a - .3), F + 7.5, s * (b - .3)), new THREE.CylinderGeometry(.34, .38, .3, 14).translate(x + k * (a - .3), F + .7, s * (b - .3))) }
    gold.push(cavetto((a + .1) * 2, (b + .1) * 2, .7, 1.1).translate(x, F + 8.6, 0), box((a + .25) * 2, .8, (b + .25) * 2, x, F + 8.2, 0), box((a - .2) * 2, .3, (b - .2) * 2, x, F + 9.8, 0)); blue.push(box((a + .3) * 2, .34, (b + .3) * 2, x, F + 8.2, 0))
    const back = new THREE.PlaneGeometry(b * 2 - .6, 7).rotateY(Math.PI / 2).translate(x - a + .5, F + 4.2, 0); { const uv = back.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, .1 + uv.getX(i) * .42, .2 + uv.getY(i) * .42) } relief.push(back); gold.push(box(.3, 7.2, b * 2 - .4, x - a + .2, F + 4.2, 0), wingedSun(5.6).translate(x + a + .32, F + 8.2, 0))
    const cobra = merge([new THREE.CapsuleGeometry(.15, .3, 3, 8).scale(1, 1, .5).translate(0, .32, 0), new THREE.SphereGeometry(.1, 8, 6).translate(0, .66, .06), new THREE.SphereGeometry(.14, 10, 8).scale(1, 1, .5).translate(0, .86, 0)]), rows = []
    for (let i = 0; i < 15; i++) rows.push([x + a + .55, F + 9.65, (i - 7) * .55, 1, 1, 1, Math.PI / 2]); for (const s of [-1, 1]) for (let i = 0; i < 17; i++) rows.push([x + (i - 8) * .57, F + 9.65, s * (b + .55), 1, 1, 1, s > 0 ? 0 : Math.PI]); group.add(scatter(cobra, m.gilt, rows, { name: 'Cobras', shadow: false }))
    // open box of granite, its lid pushed aside, the gold case inside
    const y = F + .6, L = 2.9, w = 1.3, h = 2.1; trim.push(box(L * 2 + .3, .3, w * 2 + .3, x, y + .15, 0)); for (const s of [-1, 1]) trim.push(box(L * 2, h, .34, x, y + .3 + h / 2, s * (w - .17)), box(.34, h, w * 2 - .68, x + s * (L - .17), y + .3 + h / 2, 0)); trim.push(box(L * 2 - .6, .2, w * 2 - .6, x, y + .5, 0))
    trim.push(box(L * 2 + .1, .42, w * 2 + .1, 0, 0, 0).rotateX(1.12).rotateY(.05).translate(x + .15, y + 1.25, -2.35)); put(coffin(4.9), m.gilt, 'Golden case', [x - 2.4, y + 1.95, .05])
    for (const s of [-1, 1]) for (const e of [-1, 1]) alabaster.push(lathe([[0, 0], [.32, 0], [.42, .5], [.40, 1.0], [.22, 1.2], [.26, 1.3], [.24, 1.55], [.12, 1.75], [0, 1.8]], 18).translate(x + 3.5 + (e > 0 ? .1 : 0), y, s * (e > 0 ? .75 : 1.75)))
  }

  // ---- treasure along both long walls and in the corners
  const jar = lathe([[0, 0], [.30, 0], [.26, .14], [.52, .6], [.62, 1.1], [.5, 1.6], [.2, 1.85], [.18, 2.15], [.32, 2.3], [.26, 2.3], [.1, 2.0]], 20), amphora = lathe([[0, 0], [.12, .1], [.32, .6], [.36, 1.0], [.16, 1.4], [.15, 1.6], [.22, 1.7], [.1, 1.7]], 14), dish = lathe([[0, .05], [.25, .02], [.7, .2], [.86, .42], [.80, .42], [.5, .2], [0, .12]], 24), ringShape = new THREE.TorusGeometry(.16, .035, 6, 14).rotateX(Math.PI / 2), coin = new THREE.CylinderGeometry(.12, .12, .025, 10)
  const jars = [], stoneJars = [], dishes = [], rings = [], coins = [], heaps = [], boxes = []
  const heap = (x, z, w, h) => { heaps.push(hoard(r, w, h).translate(x, F, z)); for (let i = 0; i < w * 46; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 1.3, up = d < 1 ? (1 - d * d) ** .75 * h : 0; (r() < .8 ? coins : rings).push([x + Math.cos(a) * d * w, F + up + .03, z + Math.sin(a) * d * w * .8, 1, 1, 1, r() * TAU, up ? (r() - .5) * 1.4 : 0, up ? (r() - .5) * 1.4 : 0]) } }
  const chest = (x, z, turn, s = 1) => { const at = o => o.rotateY(turn).translate(x, F, z); wood.push(at(box(1.9 * s, .95 * s, 1.15 * s, 0, .62 * s, 0))); for (const e of [-1, 1]) { gold.push(at(box(.12, 1.0 * s, 1.2 * s, e * .8 * s, .62 * s, 0)), at(box(1.94 * s, .1, 1.2 * s, 0, (.62 + e * .44) * s, 0))); for (const k of [-1, 1]) wood.push(at(box(.13, .3, .13, e * .82 * s, .13, k * .48 * s))) } wood.push(at(new THREE.CylinderGeometry(.62 * s, .62 * s, 1.9 * s, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, .55, .95).translate(0, 1.12 * s, 0))); boxes.push([x, z]) }
  for (const s of [-1, 1]) {
    const edge = s * (Z - 1.5)
    for (let x = x0 + 1.4; x < x1 - 2; x += 1.15) {
      if (s > 0 ? x > s0 - 1.6 && x < s1 + 1.6 : Math.abs(x - THRONE.x) < 3.4) continue
      const k = r(), z = edge + (r() - .3) * .7 * s; if (k < .22) jars.push([x, F, z, .8 + r() * .35, .8 + r() * .35, .8 + r() * .35, r() * TAU]); else if (k < .42) stoneJars.push([x, F, z, .9 + r() * .4, .8 + r() * .5, .9 + r() * .4, r() * TAU]); else if (k < .58) { chest(x + .4, z, (r() - .5) * .5, .85 + r() * .3); x += 1.2 } else if (k < .70) dishes.push([x, F + .9, s * (Z - .55), 1.2, 1.2, 1.2, 0, s * -1.35]); else if (k < .82) { heap(x + .5, z - s * .2, 1.0 + r() * .5, .6 + r() * .5); x += 1.3 } else jars.push([x, F, z, .55, .6, .55, 0], [x + .7, F, z - s * .5, .5, .5, .5, 0], [x + .2, F, z - s * .8, .42, .4, .42, 0])
    }
  }
  heap(-1.9, -10.6, 1.9, 1.5); heap(11.4, -10.6, 1.7, 1.2); heap(18.6, 10.4, 1.8, 1.5); heap(-12, 10.2, 1.7, 1.3)
  const cart = chariot(), away = [16.2, F, -10.4]; for (const [part, material, name] of [[cart.wood, m.wood, 'Chariot'], [cart.gold, m.gilt, 'Chariot, gilded']]) { const mesh = put(part, material, name, away); mesh.rotation.y = .28; mesh.scale.setScalar(1.25) }
  for (const [g2, material, rows, name] of [[jar, m.gilt, jars, 'Golden vases'], [amphora, m.alabaster, stoneJars, 'Alabaster jars'], [dish, m.gilt, dishes, 'Golden dishes'], [ringShape, m.gilt, rings, 'Rings'], [coin, m.gilt, coins, 'Gold']]) if (rows.length) group.add(scatter(g2, material, rows, { name, shadow: false }))
  gold.push(...heaps)
  // ---- the throne's step, and shrines for the jackals
  trim.push(box(6.4, .5, 5, THRONE.x, F + .25, THRONE.z)); for (const s of [-1, 1]) { const x = SHRINE.x + SHRINE.halfX + 1.6, z = s * 5.9; wood.push(box(2.6, 1.7, 1.3, x, F + 1.0, z)); gold.push(box(2.7, .14, 1.4, x, F + .2, z), cavetto(2.5, 1.2, .2, .3).translate(x, F + 1.8, z), box(2.64, .1, 1.34, x, F + 1.5, z)) }

  // ---- fire bowls
  const bowls = [], flames = [], bowl = lathe([[0, 0], [.22, .02], [.6, .2], [.95, .56], [1.08, .9], [1.15, .92], [1.0, .94], [.7, .7], [0, .62]], 24)
  FIRES.slice(2).forEach(([x, y, z], i) => {
    bowls.push(bowl.clone().scale(i < 4 ? .8 : 1.1, .9, i < 4 ? .8 : 1.1).translate(x, y - .7, z)); if (i < 4) bowls.push(new THREE.CylinderGeometry(.16, .5, 1.15, 12).translate(x, y - 1.15, z)); else { trim.push(lathe([[0, 0], [.75, 0], [.6, .3], [.34, .6], [.3, 1.8], [.5, 2.3], [.5, 2.5], [0, 2.5]], 18).translate(x, F, z)) }
    const flame = createFlame(new THREE.Vector3(x, y + .05, z), i < 4 ? .75 : 1.05, i < 4 ? 2.7 : 3.6, { steps: low ? 10 : 16 }); flame.mesh.name = 'Fire bowl'; flames.push(flame); group.add(flame.mesh)
  })
  put(merge(bowls), m.gilt, 'Bowls')
  group.add(red.mesh(m.red, { name: 'Chamber walls', shadow: false }), floor.mesh(m.floor, { name: 'Chamber floor', shadow: false }))
  for (const [list, material, name] of [[trim, m.trim, 'Chamber granite'], [gold, m.gilt, 'Chamber gold'], [blue, m.blue, 'Chamber blue'], [wood, m.wood, 'Chests'], [alabaster, m.alabaster, 'Canopic jars']]) put(merge(list), material, name)
  put(mergeUv(scenes), m.scenes, 'Painted walls'); put(mergeUv(stars), m.stars, 'Ceiling of stars'); relief[0] && put(mergeUv(relief), m.relief, 'Shrine relief')
  return {
    update(time) { for (const f of flames) f.update(time) },
    /** Statues, once they have been loaded. */
    settle(figures, king) {
      const one = (geometry, material, name, x, y, z, yaw, s) => { const mesh = put(geometry, material, name, [x, y, z]); mesh.rotation.y = yaw; mesh.scale.setScalar(s); return mesh }
      one(figures.pharaoh, m.king, 'Enthroned king', THRONE.x, F + .5, THRONE.z + .9, 0, THRONE.scale)
      for (const s of [-1, 1]) one(figures.jackal, m.ebony, 'Jackal', SHRINE.x + SHRINE.halfX + 1.6, F + 2.1, s * 5.9, Math.PI / 2, 1.35)
      if (king) for (const s of [-1, 1]) one(king, m.king, 'Guardian', x1 - 1.6, F, s * 6.6, -Math.PI / 2, .56)
    },
  }
}
