import * as THREE from 'three'
import { PALACE, TERRACES } from './babylon-site.js'
import { GLAZE, Parts, archRing, archedWall, friezeBand, merlonRow } from './babylon-kit.js'
import { Herd, courses, doorLeaf, glazedTower, rosette, whiteMerlon } from './babylon-gate.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave } from './town-kit.js'
import { scatter } from './flora.js'
import { createLamps } from './pharos-fire.js'

// The palace on the top terrace. A gate between two towers opens into a broad throne room, painted with
// the glazed palms and lions that Nebuchadnezzar left there, and a second gate opens north to the ziggurat.

const { lapis, deep, gold, white, teal } = GLAZE, TAU = Math.PI * 2
const lathe = (rows, sides = 28) => new THREE.LatheGeometry(rows.map(p => new THREE.Vector2(...p)), sides)

export function createBabylonPalace(scene, mats, { low = false } = {}) {
  const group = new THREE.Group(); group.name = 'Palace of the gardens'; scene.add(group)
  const inside = new THREE.Group(); group.add(inside)
  const parts = new Parts(), room = new Parts(), blue = [], herd = new Herd(), indoor = new Herd(), floor = new Masonry(51), tiles = new Masonry(52), r = randomFrom(23), drapes = []
  const { y: Y, half: X, front: F, back: B, thick, height, ceiling, door, tower, crown, throne } = PALACE, m = mats.enamel, e = mats.hallGlaze, top = Y + height, D = { half: door.half, spring: Y + door.spring }

  // ---- the two long walls, each with its gate
  for (const [z0, z1, side, s] of [[F - thick, F, 's', 1], [B, B + thick, 'n', -1]]) {
    const holes = [{ x: 0, ...D }, ...[-1, 1].flatMap(q => [{ x: q * 17.6, half: .8, spring: Y + 9.4, foot: Y + 7.4 }, { x: q * 20.4, half: .8, spring: Y + 9.4, foot: Y + 7.4 }])]
    parts.add(m, archedWall(-X, X, Y, top, thick / 2, holes, { segments: 24 }).translate(0, 0, side === 's' ? z1 - thick / 4 : z0 + thick / 4), lapis)
    room.add(e, archedWall(-X, X, Y, Y + ceiling + .2, thick / 2, holes, { segments: 24 }).translate(0, 0, side === 's' ? z0 + thick / 4 : z1 - thick / 4), lapis)
    for (const [rr, w, d, tint] of [[D.half, .3, .4, gold], [D.half + .3, .85, .25, deep], [D.half + 1.15, .2, .36, white], [D.half + 1.35, .28, .28, teal]]) {
      const ring = archRing(rr, w, d, 26); if (s < 0) ring.rotateY(Math.PI); parts.add(m, ring.translate(0, D.spring, s > 0 ? z1 : z0), tint)
      for (const q of [-1, 1]) parts.box(m, q > 0 ? rr : -rr - w, q > 0 ? rr + w : -rr, Y, D.spring, s > 0 ? z1 : z0 - d, s > 0 ? z1 + d : z0, 0, tint)
    }
    for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI, R = D.half + .72; rosette(parts, m, Math.cos(a) * R, D.spring + Math.sin(a) * R, s > 0 ? z1 + .26 : z0 - .26, s > 0 ? 0 : Math.PI, .34, i % 2 ? gold : white) }
    friezeBand(parts, mats.frieze, -X, X, z0, z1, top - 1.6, 1.15, .14, side); 
    for (const q of [-1, 1]) { const a = q > 0 ? D.half + 1.6 : -X, b = q > 0 ? X : -D.half - 1.6; courses(parts, m, a, b, z0, z1, Y + 1.5, side); parts.box(m, a - .1, b + .1, Y, Y + 1.4, s > 0 ? z1 : z0 - .2, s > 0 ? z1 + .2 : z0, 0, deep) }
    for (const q of [-1, 1]) { doorLeaf(parts, mats, q * (D.half - .25), s > 0 ? z0 - 4.4 : z1, s > 0 ? z0 : z1 + 4.4, Y, 7.2, -q); for (let k = 0; k < 3; k++) herd.add(s > 0 ? 'lion' : 'dragon', q * (15.4 + k * 3), Y + 2.6 + (k % 2 ? 0 : 0), s > 0 ? z1 : z0, side, (s > 0 ? -q : q), k ? .8 : .8) }
  }
  for (const s of [-1, 1]) {
    parts.box(m, s > 0 ? X - thick / 2 : -X, s > 0 ? X : -X + thick / 2, Y, top, B, F, 0, lapis); friezeBand(parts, mats.frieze, -X, X, B, F, top - 1.6, 1.15, .14, s > 0 ? 'e' : 'w'); courses(parts, m, -X, X, B, F, Y + 1.5, s > 0 ? 'e' : 'w')
    room.box(e, s > 0 ? X - thick : -X + thick / 2, s > 0 ? X - thick / 2 : -X + thick, Y, Y + ceiling + .2, B, F, 0, lapis)
    glazedTower(parts, mats, blue, herd, { x0: s * tower.x - tower.half, x1: s * tower.x + tower.half, z0: F - thick + .2, z1: F + tower.deep, y: Y, top: Y + tower.height, ahead: -s, faces: 's', across: 2, size: .9, row: 3.2, rowsFrom: 3.4, kinds: ['bull', 'dragon'] })
    merlonRow(blue, s * 13.8, F - .4, s * X, F - .4, top + .3); merlonRow(blue, s * (X - .4), F, s * (X - .4), B, top + .3)
  }
  merlonRow(blue, -X, B + .4, X, B + .4, top + .3)
  parts.box(mats.brick, -X, X, Y + ceiling + .3, top + .3, B, F); parts.box(m, -tower.x, tower.x, Y + ceiling, Y + crown, F - thick, F + 1, 0, lapis); friezeBand(parts, mats.frieze, -tower.x, tower.x, F - thick, F + 1, Y + crown - 1.7, 1.15, .14, 's'); merlonRow(blue, -tower.x + 3.4, F + .7, tower.x - 3.4, F + .7, Y + crown)
  for (const s of [-1, 1]) for (let x = 14; x < X; x += 1.5) drapes.push([s * x, top + .5, F + .1, 0, 1.4 + r() * 3.4, .7])

  // ---- the throne room: cedar beams, painted walls, palm columns in glaze, lamps, the throne on its steps
  const z0 = B + thick, z1 = F - thick, x1 = X - thick, high = Y + ceiling
  room.box(mats.hallTimber, -x1, x1, high, high + .3, z0, z1, 0, '#8a5c38')
  for (let x = -x1 + 1.3; x < x1; x += 2.6) room.box(mats.hallTimber, x - .28, x + .28, high - .7, high, z0, z1, 0, '#a26c40'); for (const s of [-1, 1]) { room.box(mats.hallTimber, -x1, x1, high - 1.5, high - .7, s > 0 ? z1 - .5 : z0, s > 0 ? z1 : z0 + .5, 0, '#93613a'); room.box(mats.hallGold, -x1, x1, high - 1.62, high - 1.5, s > 0 ? z1 - .55 : z0, s > 0 ? z1 : z0 + .55) }
  for (const side of 'nsew') {
    const f = { n: 's', s: 'n', e: 'w', w: 'e' }[side], box = { n: [-x1, x1, z0 - 1, z0], s: [-x1, x1, z1, z1 + 1], e: [x1, x1 + 1, z0, z1], w: [-x1 - 1, -x1, z0, z1] }[side]
    if (side === 'n' || side === 's') for (const s of [-1, 1]) { const a = s > 0 ? D.half + .1 : -x1, b = s > 0 ? x1 : -D.half - .1; friezeBand(room, mats.hallFrieze, a, b, box[2], box[3], Y + 9.9, .9, .06, f); friezeBand(room, mats.hallFrieze, a, b, box[2], box[3], Y + 2.6, .7, .06, f); courses(room, e, a, b, box[2], box[3], Y + 3.4, f, .04) }
    else { friezeBand(room, mats.hallFrieze, ...box, Y + 9.9, .9, .06, f); friezeBand(room, mats.hallFrieze, ...box, Y + 2.6, .7, .06, f); courses(room, e, ...box, Y + 3.4, f, .04) }
  }
  for (const [z, face, s] of [[z0, 's', 1], [z1, 'n', -1]]) for (const q of [-1, 1]) for (let k = 0; k < 4; k++) { const x = q * (7.6 + k * 3.7); indoor.add('column', x, Y + 3.9, z, face, 1, .8); if (k < 3) indoor.add('lion', x + q * 1.85, Y + .9, z, face, s * -q, .78) }
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) indoor.add('column', s * x1, Y + 3.9, z0 + 2 + k * (z1 - z0 - 4) / 3, s > 0 ? 'w' : 'e', 1, .8)
  pave(tiles, { left: -x1, right: x1, back: B, front: F, y: Y + .05, slab: 1.5 }); pave(floor, { left: -TERRACES[3].half + 1, right: TERRACES[3].half - 1, back: TERRACES[3].back + .8, front: B, y: Y + .02, slab: 1.8 })
  {
    const { x, z } = throne
    for (const [a, h] of [[0, .4], [.5, .8], [1, 1.2]]) { room.box(mats.hallTrim, x - 3.4, x + 2.6 - a, Y, Y + h, z - 4 + a, z + 4 - a); room.box(e, x - 3.4, x + 2.63 - a, Y + h - .1, Y + h - .02, z - 4.03 + a, z + 4.03 - a, 0, gold) }
    // cedar and gold, a high back with a sun disc, lion heads for arms are left to the sculptor
    const y = Y + 1.2, W = 1.35
    room.box(mats.hallTimber, x - 1.9, x - .3, y + .9, y + 1.15, z - W, z + W, 0, '#7a4a2a'); room.box(mats.hallCloth, x - 1.75, x - .35, y + 1.12, y + 1.36, z - W + .15, z + W - .15, 0, '#7c1f2b')
    room.add(mats.hallTimber, new THREE.BoxGeometry(.22, 3.5, W * 2).rotateZ(.08).translate(x - 2, y + 2.6, z), '#7a4a2a'); room.add(mats.hallGold, new THREE.CylinderGeometry(.72, .72, .12, 30).rotateZ(Math.PI / 2 + .08).translate(x - 1.84, y + 3.7, z))
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; room.add(mats.hallGold, new THREE.ConeGeometry(.09, .5, 5).rotateX(a).translate(x - 1.84, y + 3.7 + Math.cos(a) * .98, z + Math.sin(a) * .98)) }
    for (const a of [x - 1.8, x - .4]) for (const b of [-W + .1, W - .1]) room.add(mats.hallGold, lathe([[0, 0], [.16, 0], [.1, .16], [.13, .4], [.09, .6], [.14, .95]], 10).translate(a, y, z + b))
    for (const b of [-W, W]) { room.box(mats.hallTimber, x - 1.9, x - .3, y + 1.9, y + 2.08, z + b - .12, z + b + .12, 0, '#7a4a2a'); room.add(mats.hallGold, new THREE.SphereGeometry(.2, 12, 8).translate(x - .25, y + 2, z + b)); room.box(mats.hallTimber, x - .5, x - .3, y + 1, y + 2, z + b - .1, z + b + .1, 0, '#7a4a2a') }
    room.add(mats.hallGold, new THREE.TorusGeometry(2.5, .1, 8, 40, Math.PI).rotateY(Math.PI / 2).translate(x - 3.1, y + 3.4, z)); room.box(mats.hallCloth, x - 3.35, x - 3.2, y, y + 5.4, z - 2.4, z + 2.4, 0, '#5d1f3a')
    // a runner from the axis to the steps
    room.box(mats.hallCloth, x + 2.6, 4, Y + .06, Y + .1, z - 1.6, z + 1.6, 0, '#8d2730'); for (const s of [-1, 1]) room.box(mats.hallCloth, x + 2.6, 4, Y + .06, Y + .115, z + s * 1.35 - .1, z + s * 1.35 + .1, 0, '#d8a548')
  }
  // hangings by the doors, stands for the lamps, low tables and cushions at the east end
  const sheet = (x, z, w, h, yaw, tint) => { const g = new THREE.PlaneGeometry(w, h, 14, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) / w * TAU * 3) * .12 * (1 - .4 * (p.getY(i) / h + .5))); g.computeVertexNormals(); room.add(mats.hallCloth, g.rotateY(yaw).translate(x, Y + 5.6 - h / 2 + 3, z), tint) }
  for (const s of [-1, 1]) for (const [z, q] of [[z0 + .35, 1], [z1 - .35, -1]]) sheet(s * 6.1, z, 1.1, 8, q > 0 ? 0 : Math.PI, s > 0 ? '#8d2730' : '#23407f')
  const glows = [], stand = lathe([[0, 0], [.46, 0], [.4, .1], [.1, .24], [.07, 1], [.12, 1.1], [.07, 1.2], [.06, 3.2], [.12, 3.4], [.5, 3.75], [.55, 4], [.46, 3.98], [.1, 3.6]], 20)
  for (const s of [-1, 1]) for (const x of [8.8, 20]) for (const z of [z0 + 2.2, z1 - 2.2]) { room.add(mats.hallGold, stand.clone().translate(s * x, Y + .05, z)); room.add(mats.ember, new THREE.SphereGeometry(.24, 8, 6).scale(1, 1.8, 1).translate(s * x, Y + 4.2, z)); glows.push([s * x, Y + 4.3, z, 1.7, .55]) }
  for (const z of [-90.4, -97.6]) { room.add(mats.hallTimber, new THREE.CylinderGeometry(1.1, 1.1, .12, 26).translate(17.4, Y + .75, z), '#8a5a36'); room.add(mats.hallGold, lathe([[0, 0], [.4, 0], [.12, .14], [.1, .56], [.3, .7]], 14).translate(17.4, Y + .05, z)); for (let k = 0; k < 5; k++) { const a = k * 1.26 + z; room.add(mats.hallCloth, new THREE.SphereGeometry(.5, 12, 8).scale(1, .42, 1).translate(17.4 + Math.cos(a) * 1.9, Y + .26, z + Math.sin(a) * 1.9), ['#8d2730', '#23407f', '#c98a34'][k % 3]) } room.add(mats.hallGold, lathe([[0, 0], [.1, 0], [.05, .1], [.05, .24], [.3, .4], [.32, .46], [.04, .3]], 14).translate(17.4, Y + .81, z)) }

  parts.build(group, { name: 'Palace' }); room.build(inside, { name: 'Throne room', shadow: false })
  group.add(floor.mesh(mats.paving, { name: 'North terrace', shadow: false })); inside.add(tiles.mesh(mats.hallPaving, { name: 'Throne room floor', shadow: false }))
  const cap = whiteMerlon(), paint = new THREE.Color(lapis), c = cap.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, paint.r * 1.25, paint.g * 1.25, paint.b * 1.25)
  group.add(scatter(cap, m, blue, { name: 'Palace battlements' }))
  const lamps = createLamps(glows); inside.add(lamps.mesh)
  const beasts = herd.build(group, m, { low, name: 'Palace beasts' }), painted = indoor.build(inside, e, { low, reach: .7, name: 'Throne room beasts' })
  return { group, inside, drapes, update(time, eye, pixels) { beasts.update(eye); painted.update(eye); lamps.update(time); lamps.uniforms.uScale.value = pixels; inside.visible = eye.y > 30 && Math.hypot(eye.x, eye.z + 94) < 190 } }
}
