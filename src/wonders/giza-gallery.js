import * as THREE from 'three'
import { Masonry } from './masonry.js'
import { box, merge } from './olympia-temple.js'
import { pave } from './town-kit.js'
import { cavetto } from './giza-parts.js'
import { BEAMS, GALLERY_SLOPE, INSIDE, KHUFU, SHAFT_END, faceAbove, gable, galleryFloor, galleryHalf, galleryTall, shaftFloor } from './giza-inside.js'

// The way in and the way out: the cut in the east face with its great leaning blocks, the gabled passage,
// the Grand Gallery, and the shaft that climbs to the light.

const { court, door, passage, gallery, lintel, chamber, shaft } = INSIDE
const angle = Math.atan(GALLERY_SLOPE), cosA = Math.cos(angle), sinA = Math.sin(angle)

/** Which blocks of the pyramid's faces are left out for the court and the mouth of the shaft. */
export function openings(side, at, y, half) {
  if (side === 0) return Math.abs(at) < court.half + half * .8 && y > court.floor - .3 && y < faceAbove(court.x, 0) - .9
  if (side !== 1) return false
  const z = KHUFU.halfBase * (1 - y / KHUFU.height), up = y - shaftFloor(z)
  return Math.abs(at - shaft.x) < shaft.half + 1.6 + half * .8 && up > -1.2 && up < shaft.tall + 3.2
}
const mouth = [[shaft.x - 6, shaftFloor(SHAFT_END.floor) - 1], [shaft.x + 6, shaftFloor(SHAFT_END.floor) - 1], [shaft.x + 6, shaftFloor(SHAFT_END.roof) + shaft.tall + 3.6], [shaft.x - 6, shaftFloor(SHAFT_END.roof) + shaft.tall + 3.6]]
export const HEART_CUTS = { 0: [[-court.half - 1, .6], [court.half + 1, .6], [court.half + 1, 23.4], [-court.half - 1, 23.4]], 1: mouth }

/** A winged sun disc, facing +x, `wide` metres across. */
export function wingedSun(wide) {
  const parts = [new THREE.SphereGeometry(1, 20, 12).scale(.35, 1, 1), new THREE.TorusGeometry(1.15, .13, 8, 28).rotateY(Math.PI / 2)]
  for (const s of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < 13 - row * 3; i++) { const t = i / 12, L = (1.5 + .5 * Math.sin(t * 3)) * (1 - row * .27); parts.push(new THREE.CapsuleGeometry(.17, L, 3, 6).scale(.4, 1, 1).translate(0, -L / 2 - .1, 0).rotateX(s * (.25 + t * .75)).translate(.07 * row, .55 + .42 * t , s * (1.2 + i * .42))) }
  return merge(parts).scale(wide / 13, wide / 13, wide / 13)
}

/** Everything in the open: stands in the sun and is drawn with the monument. */
export function createPortal(group, mats) {
  const stone = new Masonry(881), floor = new Masonry(882), put = (g, m, name, shadow = true) => { const mesh = new THREE.Mesh(g, m); mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true; group.add(mesh); return mesh }
  const X = court.x, H = court.half
  for (const s of [-1, 1]) stone.wall({ x: 105.5, y: court.floor - 1, z: s * H, nx: 0, nz: -s, length: 21, height: 25, course: 1.7, width: 3.2, depth: 2.2, rough: .05, ruin: u => faceAbove(105.5 - s * u, 0) - court.floor + .6 })
  // around the door, up to the leaning blocks
  stone.wall({ x: X, y: court.floor, z: 0, nx: 1, nz: 0, length: H * 2 + .4, height: 21, course: 1.7, width: 3, depth: 2.4, rough: .04, hole: y => y < door.spring ? door.half : Math.max(0, door.half - (y - door.spring) / door.pitch) })
  pave(floor, { left: X - .4, right: 114.4, back: -H - .4, front: H + .4, y: court.floor + .02, slab: 2.5 })
  // two storeys of giant blocks leaning against each other over the door
  const tilt = Math.atan(door.pitch), giant = []
  for (const [layer, thick, long, out] of [[0, 3.1, 10.4, 3.2], [1, 3.0, 11.6, 2.1]]) for (const s of [-1, 1]) {
    const lift = (layer ? 3.16 : 0) + thick / 2, cut = 2, piece = long / cut
    for (let k = 0; k < cut; k++) {
      const g = new THREE.BoxGeometry(out + 3.6, thick, piece - .05, 3, 2, 3), p = g.attributes.position
      for (let i = 0; i < p.count; i++) { const e = Math.sin(p.getX(i) * 7 + p.getY(i) * 13 + p.getZ(i) * 5 + k * 3 + s) * .06; p.setXYZ(i, p.getX(i) + e, p.getY(i) + e * .7, p.getZ(i) - e * .5) }
      // the upper end is cut upright, where it meets its partner
      const along = (k + .5) * piece
      g.translate(0, lift, along); g.rotateX(tilt); if (s < 0) { g.scale(1, 1, -1); const a = g.index.array; for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]] }
      g.translate(X + out - (out + 3.6) / 2, gable(0), 0); giant.push(g)
    }
  }
  put(merge(giant), mats.temple, 'Leaning blocks')
  put(wingedSun(8.4).translate(X + 3.45, gable(0) + 3.3, 0), mats.electrumGold, 'Winged sun', false)
  const frame = []; for (const s of [-1, 1]) frame.push(box(3.4, door.spring - court.floor + .4, 1.3, X - .2, (door.spring + court.floor) / 2 + .1, s * (door.half + .55)))
  put(merge(frame), mats.granite, 'Door posts'); const signs = []
  for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(1.15, door.spring - court.floor - .6).rotateY(Math.PI / 2).translate(X + 1.53, (door.spring + court.floor) / 2 + .1, s * (door.half + .55)), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, .22 + uv.getX(i) * .085, uv.getY(i) * .74); signs.push(g) }
  put(merge0(signs), mats.carvedGranite, 'Door signs', false)

  // the mouth of the shaft: a frame of granite standing proud of the broken face
  const m = [], tall = shaft.tall, z0 = SHAFT_END.floor, z1 = SHAFT_END.roof, y0 = shaftFloor(z0), y1 = shaftFloor(z1) + tall
  const back = Math.atan2(z0 - z1, y1 - y0), L = Math.hypot(z0 - z1, y1 - y0)
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) m.push(new THREE.BoxGeometry(1.7, L / 5 - .05, 3.4 + (k % 2) * .5).rotateX(-back).translate(shaft.x + s * (shaft.half + .85), y0 + (y1 - y0) * (k + .5) / 5, z0 + (z1 - z0) * (k + .5) / 5 - .7))
  for (const s of [-1, 1]) m.push(new THREE.BoxGeometry(7.4, 2, 3.8).rotateX(-back).translate(shaft.x + s * 3.75, y1 + .8, z1 - 1.3)); m.push(box(13.6, 1.4, 5, shaft.x, y0 - .75, z0 - 1.2))
  put(merge(m), mats.granite, 'Mouth of the shaft')
  group.add(stone.mesh(mats.pale, { name: 'Court walls' }), floor.mesh(mats.paving, { name: 'Court floor', shadow: false }))
}
const merge0 = list => { const g = new THREE.BufferGeometry(), pos = [], nor = [], uv = []; for (const one of list) { const n = one.toNonIndexed(); pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); uv.push(...n.attributes.uv.array) } g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g }

/** Passage, gallery and shaft, lit only by their own light. */
export function createGallery(group, m) {
  const put = (g, material, name) => { const mesh = new THREE.Mesh(g, material); mesh.name = name; group.add(mesh); return mesh }
  const wall = new Masonry(301), floor = new Masonry(302), red = new Masonry(303), trim = [], lime = [], gold = [], blue = [], dark = []
  // ---- passage: laid walls under slabs that lean together
  const run = passage.from - passage.to, mid = (passage.from + passage.to) / 2, tilt = Math.atan(door.pitch), long = door.half / Math.cos(tilt) + .5
  for (const s of [-1, 1]) {
    wall.wall({ x: mid, y: court.floor, z: s * door.half, nx: 0, nz: -s, length: run + 1.6, height: door.spring - court.floor + .3, course: 1.6, width: 3, depth: 1.4, rough: .012 })
    for (let i = 0; i < 5; i++) lime.push(new THREE.BoxGeometry(run / 5 - .04 + (i === 4 ? .6 : 0), 1, long).translate(0, .5, long / 2).rotateX(tilt).scale(1, 1, 1).rotateY(s > 0 ? 0 : Math.PI).translate(passage.to + (i + .5) * run / 5, gable(0), 0))
    trim.push(box(run + 1, .5, .5, mid, door.spring - .1, s * (door.half - .1))); gold.push(box(run + 1, .1, .56, mid, door.spring - .42, s * (door.half - .1)))
  }
  pave(floor, { left: passage.to - .6, right: passage.from + .4, back: -door.half, front: door.half, y: court.floor, slab: 2.4 })

  // ---- the gallery, built level and then tipped up along its slope
  const start = wall.rows.length, startR = red.rows.length, startF = floor.rows.length, length = (gallery.from - gallery.to) / cosA, level = []
  const strip = (list, s, y, h, half, depth, more) => { const y0 = y * cosA, shift = (y + h / 2) * cosA * GALLERY_SLOPE; list.wall({ x: length / 2 + shift, y: y0, z: s * half, nx: 0, nz: -s, length: length + 1.2, height: h * cosA - .005, course: h * cosA + 1, width: 3.4, depth, rough: .008, ...more }) }
  for (const s of [-1, 1]) {
    strip(red, s, 0, gallery.rise, gallery.bench, 1.2, { width: 2.6 })
    for (let k = 0; k < 3; k++) strip(wall, s, gallery.rise + k * 1.42, 1.42, gallery.half, 1.4)
    for (let k = 1; k <= gallery.corbels; k++) strip(wall, s, gallery.plumb + (k - 1) * gallery.course, gallery.course, galleryHalf(gallery.plumb + (k - .5) * gallery.course), 1.5)
    for (let k = 0; k <= gallery.corbels; k++) { const y = gallery.plumb + k * gallery.course - (k ? gallery.course : 0), half = galleryHalf(y + .1); if (k) level.push([box(length, .16, .9, length / 2 + y * cosA * GALLERY_SLOPE, y * cosA + .05, s * (half + .36)), 'lime']) }
    // a painted band and a gilded line along the top of the upright wall
    level.push([box(length, .74, .1, length / 2 + 2.2, (gallery.plumb - .62) * cosA, s * (gallery.half - .02)), 'blue'])
    for (const e of [-.42, .42]) level.push([box(length, .07, .16, length / 2 + 2.2, (gallery.plumb - .62) * cosA + e, s * (gallery.half - .02)), 'gold'])
    // bench tops with the sockets that once held the closing stones
    level.push([box(length + 1, .22, gallery.half - gallery.bench + .2, length / 2, gallery.rise * cosA - .02, s * (gallery.half + gallery.bench - .1) / 2), 'trim'])
    for (let i = 0; i < 24; i++) level.push([box(.9, .06, .5, 2 + i * 2.55, gallery.rise * cosA + .11, s * (gallery.half - .5)), 'dark'])
  }
  pave(floor, { left: -1, right: length + .6, back: -gallery.bench, front: gallery.bench, y: 0, slab: 2.6 })
  for (let i = 0; i < 48; i++) level.push([box(.16, .14, 5.2, 1 + i * 1.29, .05, 0), 'trim'])
  // roof slabs, each a separate stone, with a well cut through some of them
  const roofY = galleryTall * cosA
  for (let i = 0; i < 34; i++) level.push([box(length / 34 + .22, 1.2, 5.4, (i + .5) * length / 34 + roofY * GALLERY_SLOPE, roofY + .6 + (i % 2) * .05, 0), 'lime'])
  const tip = new THREE.Matrix4().makeBasis(new THREE.Vector3(-cosA, sinA, 0), new THREE.Vector3(sinA, cosA, 0), new THREE.Vector3(0, 0, -1)).setPosition(gallery.from, gallery.low, 0), M = new THREE.Matrix4()
  for (const [list, from] of [[wall, start], [red, startR], [floor, startF]]) for (let i = from; i < list.rows.length; i++) list.rows[i] = M.fromArray(list.rows[i]).premultiply(tip).toArray()
  for (const [g, name] of level) ({ lime, trim, gold, blue, dark })[name].push(g.applyMatrix4(tip))
  const glare = []; for (const b of BEAMS) glare.push(new THREE.CircleGeometry(b.wide * .55, 16).rotateX(Math.PI / 2).rotateZ(-angle).translate(b.x + b.dx * galleryTall, galleryFloor(b.x + b.dx * galleryTall) + galleryTall - .12, b.z + b.dz * galleryTall))
  const sky = put(merge(glare), new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 4.4, 3.2) }), 'Light wells, mouths'); sky.userData.skipGtao = true

  // its two ends: the wall over the passage, and the tall granite door of the chamber
  wall.wall({ x: gallery.from, y: court.floor, z: 0, nx: -1, nz: 0, length: 13, height: 25, course: 1.7, width: 3, depth: 1.2, rough: .01, hole: y => y < door.spring ? door.half : Math.max(0, door.half - (y - door.spring) / door.pitch) })
  red.wall({ x: gallery.to, y: lintel.floor - 2, z: 0, nx: 1, nz: 0, length: 13, height: 24, course: 1.9, width: 3.4, depth: 1.2, rough: .01, hole: y => y < lintel.top ? lintel.half : 0, sill: lintel.top })
  const w = lintel.x1 - lintel.x0 + 1.6, lx = (lintel.x0 + lintel.x1) / 2, tall = lintel.top - lintel.floor
  for (const s of [-1, 1]) {
    red.wall({ x: lx, y: lintel.floor, z: s * lintel.half, nx: 0, nz: -s, length: w, height: tall, course: 2, width: 3, depth: 1.2, rough: .006 })
    for (const x of [lintel.x1 + .3, lintel.x0 - .3]) { trim.push(box(1.1, tall + .5, 1.1, x, lintel.floor + tall / 2, s * (lintel.half + .5))); gold.push(box(1.16, .14, 1.16, x, lintel.floor + tall - .9, s * (lintel.half + .5)), box(1.16, .14, 1.16, x, lintel.floor + 1.2, s * (lintel.half + .5))) }
  }
  trim.push(box(w, 1.4, lintel.half * 2 + 2.6, lx, lintel.top + .7, 0)); lime.push(cavetto(1, lintel.half * 2 + 2.4, .7, 1.2).translate(lintel.x1 + .5, lintel.top + 1.4, 0), cavetto(1, lintel.half * 2 + 2.4, .7, 1.2).translate(lintel.x0 - .5, lintel.top + 1.4, 0))
  gold.push(wingedSun(6.4).translate(lintel.x1 + .92, lintel.top + .65, 0), wingedSun(6.4).rotateY(Math.PI).translate(lintel.x0 - .92, lintel.top + .65, 0))
  pave(floor, { left: lintel.x0 - .4, right: lintel.x1 + .4, back: -lintel.half, front: lintel.half, y: lintel.floor, slab: 2.4 })

  // ---- the shaft: walls, stair and roof, tipped the other way
  const sa = Math.atan(shaft.slope), cs = Math.cos(sa), sn = Math.sin(sa), far = (SHAFT_END.floor - shaft.from) / cs + 1, tl = shaft.tall * cs, cutR = red.rows.length, cutF = floor.rows.length, sloped = []
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) { const h = tl / 5, at = (k + .5) * h * shaft.slope, end = far - 1.2; red.wall({ x: (at + end) / 2, y: k * h, z: s * shaft.half, nx: 0, nz: -s, length: end - at, height: h - .005, course: h + 1, width: 3.2, depth: 1.2, rough: .01 }) }
  pave(floor, { left: 0, right: far, back: -shaft.half, front: shaft.half, y: 0, slab: 2.4 })
  for (let i = 0; i < 46; i++) sloped.push(box(.34, .22, shaft.half * 2, .6 + i * 1.3, .06, 0)); const lid = far - 1.4 - tl * shaft.slope; for (let i = 0; i < 17; i++) sloped.push(box(lid / 17 - .03, 1.2, shaft.half * 2 + 1, tl * shaft.slope + .3 + (i + .5) * lid / 17, tl + .6 + (i % 2) * .06, 0))
  const climb = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, sn, cs), new THREE.Vector3(0, cs, -sn), new THREE.Vector3(-1, 0, 0)).setPosition(shaft.x, shaft.floor, shaft.from)
  for (const [list, from] of [[red, cutR], [floor, cutF]]) for (let i = from; i < list.rows.length; i++) list.rows[i] = M.fromArray(list.rows[i]).premultiply(climb).toArray()
  for (const g of sloped) trim.push(g.applyMatrix4(climb))

  group.add(wall.mesh(m.wall, { name: 'Gallery walls', shadow: false }), red.mesh(m.red, { name: 'Granite walls', shadow: false }), floor.mesh(m.floor, { name: 'Inner floors', shadow: false }))
  put(merge(lime), m.lime, 'Gallery stone'); put(merge(trim), m.trim, 'Gallery trim'); put(merge(gold), m.gilt, 'Gallery gold'); put(merge(blue), m.blue, 'Gallery blue'); put(merge(dark), m.king, 'Sockets')
}
