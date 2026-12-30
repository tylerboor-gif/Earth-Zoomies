import * as THREE from 'three'
import { Masonry } from './masonry.js'
import { crenellate, flutedColumn, stonePlatform } from './town-kit.js'
import { STAIR, TERRACE, THEATRE, WALL, WALL_PATH, islandHeight, wallFoot } from './rhodes-layout.js'
import { HOUSE_KINDS, forgetHouses, rhodesHouse, tiledRoof } from './rhodes-house.js'
import { LANES, STREETS, insideWall } from './rhodes-plan.js'
import { Yard, box, loadFigures, merge, mergeGeometries } from './rhodes-kit.js'
import { squareTower } from './rhodes-walls.js'

// The town that climbs the hill: whitewashed and ochre houses, stepped streets between them, the city wall with
// its square towers, the theatre in its hollow, and the high terrace of the temple with the great stair.

const LIME = ['#fff6e4', '#f6e6c8', '#fffaf0', '#f0d6ac', '#f8ead2', '#e9c79a', '#fff3dd', '#efddc6', '#e6b98d']

function houses(yard, mats, plan) {
  for (let kind = 0; kind < HOUSE_KINDS; kind++) {
    const mine = plan.houses.filter(h => h.kit === kind); if (!mine.length) continue
    const kit = rhodesHouse(kind), rows = mine.map(h => [h.x, h.y, h.z, h.s, h.tall, h.s, h.turn]), tints = mine.map((h, i) => LIME[(i * 5 + kind * 2) % LIME.length])
    yard.many(kit.wall, mats.plaster, rows, 'House walls', true, tints); yard.many(kit.tile, mats.roof, rows, 'House roofs', true, tints.map(t => new THREE.Color(t).lerp(new THREE.Color('#ffffff'), .3)))
    yard.near([[kit.small, 105], [kit.far]], mats.detail, rows, 'House details', { farShadow: false })
  }
}

function streets(yard, floor) {
  const { rand } = floor
  for (const [x, z0, z1] of STREETS) for (let z = z0; z < z1;) {
    const d = 1.1 + rand() * .5, y = Math.max(islandHeight(x, z + d / 2), 3.3); z += d
    if (Math.abs(x) < 137 && z > 76 && z < 157 || insideWall(x, z) < 3 || y < 2) continue
    let u = -2.7; while (u < 2.6) { const w = Math.min(.9 + rand() * 1.4, 2.7 - u); floor.block(x + u + w / 2, y - .12 + rand() * .03, z - d / 2, 0, -1, w - .03, .42, d - .03); u += Math.max(w, .2) }
  }
  for (const z of LANES) for (const s of [-1, 1]) for (let x = 70; x < 230;) {
    const w = 1.0 + rand() * .7, at = s * (x + w / 2), a = x + w / 2; x += w
    if (a < 137 && z < 157 && (z > 76 || a < 112) || insideWall(at, z) < 4 || Math.hypot(at - THEATRE.x, z - THEATRE.z) < THEATRE.radius + THEATRE.rows * THEATRE.step + 4 || s > 0 && Math.abs(at - THEATRE.x) < 20 && z < THEATRE.z && z > THEATRE.z - 32 || STREETS.some(([q]) => Math.abs(q - at) < 3.2)) continue
    const y = islandHeight(at, z); let v = -1.8; while (v < 1.7) { const d = Math.min(.8 + rand() * 1.1, 1.8 - v); floor.block(at, y - .13 + rand() * .03, z + v + d / 2, 0, -1, w - .03, .42, d - .03); v += Math.max(d, .2) }
  }
}

function cityWall(yard, mats, stone, towers) {
  const cores = []
  for (const s of [-1, 1]) WALL_PATH.forEach(([x, z], i) => {
    const y = wallFoot(s * x, z), [nx, nz] = WALL_PATH[Math.min(i + 1, WALL_PATH.length - 1)], [qx, qz] = WALL_PATH[Math.max(i - 1, 0)]
    squareTower(stone, towers, { x: s * x, y, z, half: 4.2, height: 15.5, roofed: i % 3 !== 1, foot: 5, yaw: -Math.atan2(nz - qz, s * (nx - qx)) })
    if (!i) return
    const [px, pz] = WALL_PATH[i - 1], n = Math.ceil(Math.hypot(x - px, z - pz) / 14)
    for (let k = 0; k < n; k++) {
      const a = k / n, b = (k + 1) / n, ax = s * (px + (x - px) * a), az = pz + (z - pz) * a, bx = s * (px + (x - px) * b), bz = pz + (z - pz) * b, fa = wallFoot(ax, az), fb = wallFoot(bx, bz), top = Math.max(fa, fb) + WALL.height, foot = Math.min(fa, fb) - 1.5
      const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length, mx = (ax + bx) / 2, mz = (az + bz) / 2, yaw = -Math.atan2(uz, ux), o = insideWall(mx - uz * 6, mz + ux * 6) < insideWall(mx + uz * 6, mz - ux * 6) ? 1 : -1
      for (const f of [1, -1]) stone.wall({ x: mx - uz * f * WALL.half, y: foot, z: mz + ux * f * WALL.half, nx: -uz * f, nz: ux * f, length, height: top - foot, course: 1.18, width: 2.9, depth: .8, rough: .06 })
      crenellate(stone, { x: mx - uz * o * (WALL.half - .1), y: top + .1, z: mz + ux * o * (WALL.half - .1), nx: -uz * o, nz: ux * o, length })
      cores.push(box(length, top - foot, WALL.half * 2 - .5, mx, (top + foot) / 2, mz, yaw))
    }
  })
  yard.of(mats.cityCore).push(...cores)
}

function theatre(yard, mats, stone) {
  const { x, z, y, radius, rows, step, rise } = THEATRE, seats = [], aisles = 7
  for (let i = 0; i < rows; i++) {
    const r0 = radius + i * step, r1 = r0 + step + .3, h = y + (i + 1) * rise, s = new THREE.Shape().absarc(0, 0, r1, 0, Math.PI, false).absarc(0, 0, r0, Math.PI, 0, true).closePath()
    seats.push(new THREE.ExtrudeGeometry(s, { depth: rise + .8, bevelEnabled: false, curveSegments: 44 }).rotateX(Math.PI / 2).translate(x, h, z))
    for (let k = 0; k < aisles; k++) { const a = Math.PI * (.02 + .96 * k / (aisles - 1)); for (const [dr, dh] of [[0, -rise * .5]]) seats.push(box(.55, rise * .5, 1.1, 0, 0, 0, 0).rotateY(0).translate(r0 - .22 + dr, h + dh - rise * .25 + rise * .02, 0).rotateY(-a).translate(x, 0, z)) }
  }
  seats.push(new THREE.CylinderGeometry(radius + .2, radius + .2, .4, 48).translate(x, y - .12, z), new THREE.CylinderGeometry(1.1, 1.2, .9, 16).translate(x, y + .4, z)); yard.put(merge(seats), mats.trim, 'Theatre seats')
  // the scene building: a colonnade before a painted wall
  stone.wall({ x, y: y - 1, z: z - 12, nx: 0, nz: 1, length: 26, height: 8, course: 1, width: 2.2, depth: .8, rough: .02 }); stone.wall({ x, y: y - 3, z: z - 18, nx: 0, nz: -1, length: 26, height: 10, course: 1, width: 2.2, depth: .8, rough: .02 }); for (const s of [-1, 1]) stone.wall({ x: x + s * 13, y: y - 3, z: z - 15, nx: s, nz: 0, length: 6, height: 10, course: 1, width: 2.2, depth: .8, rough: .02 })
  yard.many(flutedColumn(.38, 3.7, 12, false), mats.carved, Array.from({ length: 11 }, (_, i) => [x - 11.5 + i * 2.3, y, z - 10.4, 1, 1, 1]), 'Stage columns'); yard.of(mats.carved).push(box(25, .55, 2.6, x, y + 3.95, z - 11.1), box(27, .4, 7, x, y + 7.1, z - 15)); yard.of(mats.roof).push(tiledRoof(26.4, 6.6, 1.7, x, y + 7.4, z - 15))
  for (let i = 0; i < 5; i++) yard.of([mats.red, mats.blue][i % 2], false).push(box(3.2, 2.7, .12, x - 9.2 + i * 4.6, y + 1.7, z - 11.95)); yard.of(mats.cityCore).push(box(25, 8, 5, x, y + 3, z - 15))
}

function terrace(yard, mats, stone, floor) {
  const { half, back, front, top } = TERRACE, carved = yard.of(mats.carved), bottom = 2.4
  yard.of(mats.cityCore).push(stonePlatform(stone, floor, { left: -half, right: half, back, front, bottom, top, course: 1.25, width: 3, slab: 2.0, cornice: true }).geometry)
  // buttresses and a blind arcade of pilasters keep the high wall from reading as one sheet
  for (const s of [-1, 1]) { for (let x = 20; x < half; x += 7) stone.wall({ x: s * x, y: bottom, z: back - .8, nx: 0, nz: -1, length: 1.6, height: 13.4, course: 1.25, width: 1.5, depth: 1.2, rough: .02 }); for (let z = back + 5; z < front; z += 9) stone.wall({ x: s * (half + .8), y: bottom, z, nx: s, nz: 0, length: 1.8, height: 13.4, course: 1.25, width: 1.7, depth: 1.2, rough: .02 }) }
  const rail = (x, z, length, yaw) => { carved.push(box(length, .28, .62, x, top + 1.06, z, yaw), box(length, .24, .62, x, top + .12, z, yaw)); const c = Math.cos(yaw), s = Math.sin(yaw), n = Math.round(length / .75); for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * length; posts.push([x + u * c, top + .24, z - u * s, 1, 1, 1]) } }, posts = []
  for (const s of [-1, 1]) { rail(s * (half + 15.6) / 2, back + .5, half - 15.6, 0); rail(s * (half - .5), (back + front) / 2, front - back, Math.PI / 2) } rail(0, front - .5, half * 2, 0)
  yard.near([[new THREE.LatheGeometry([[.12, 0], [.19, .16], [.10, .30], [.16, .55], [.12, .68]].map(p => new THREE.Vector2(...p)), 8), 80], [new THREE.CylinderGeometry(.13, .15, .68, 4, 1, true).translate(0, .34, 0)]], mats.carved, posts, 'Balusters', { shadow: false })
  // the great stair between two stepped cheeks with bronze lamps
  const { from, to, steps, half: wide } = STAIR, d = (to - from) / steps, h = (top - 3.4) / steps
  for (let i = 0; i < steps; i++) for (let x = -wide; x < wide;) { const w = Math.min(2.2 + floor.rand() * 2.2, wide - x); floor.block(x + w / 2, 3.4 + (i + 1) * h - .3, from + (i + .5) * d + .1, 0, -1, w - .02, .6, d + .22); x += w }
  yard.of(mats.cityCore).push(new THREE.ExtrudeGeometry(new THREE.Shape([[from + .8, 3.2], [to, 3.2], [to, top - .55]].map(p => new THREE.Vector2(...p))), { depth: wide * 2 - .2, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(wide - .1, 0, 0))
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const z = from + 2.4 + i * 4.85, y = 3.4 + 1.6 + (i + 1) * 14.1 / 6; for (const f of [-1, 1]) stone.wall({ x: s * 14.4 + f * 1.4, y: 3.2, z, nx: f, nz: 0, length: 4.85, height: y - 3.6, course: 1.05, width: 2.4, depth: 1.3, rough: .01 })
    stone.wall({ x: s * 14.4, y: 3.2, z: z - 2.42, nx: 0, nz: -1, length: 2.8, height: y - 3.6, course: 1.05, width: 1.9, depth: 1.3, rough: .01 }); carved.push(box(3.2, .42, 5.15, s * 14.4, y - .2, z - .06), box(3.0, .2, 4.95, s * 14.4, y - .5, z - .04))
  }
}

export function createTown(parent, mats, quality, plan) {
  const yard = new Yard(parent, 'Town of Rhodes', quality), wall = new Masonry(61, yard.low ? 1.6 : 1), pale = new Masonry(62, yard.low ? 1.6 : 1), floor = new Masonry(63, yard.low ? 1.6 : 1), towers = { core: [], tile: [], detail: [] }
  houses(yard, mats, plan); streets(yard, floor); cityWall(yard, mats, wall, towers); theatre(yard, mats, pale); terrace(yard, mats, pale, floor)
  yard.of(mats.cityCore).push(...towers.core); yard.put(merge(towers.tile), mats.roof, 'Tower roofs'); yard.put(mergeGeometries(towers.detail), mats.detail, 'Tower windows', false)
  yard.masonry(wall, mats.city, 'City wall', false); yard.masonry(pale, mats.terrace, 'Terrace stonework'); yard.masonry(floor, mats.paving, 'Streets and stairs', false); yard.finish()
  // marble figures along the processional way, two by two
  const ready = loadFigures('mausoleum').then(found => {
    const at = [[-9, 146], [9, 146], [-9, 157], [9, 157]]; for (const [k, name] of ['ancestor', 'ancestress'].entries()) yard.figures(found[name], mats.statues, at.filter((_, i) => (i + (i >> 1)) % 2 === k).map(([x, z]) => [x, TERRACE.top + 1.5, z, 1.35, 1.35, 1.35, x < 0 ? Math.PI / 2 : -Math.PI / 2]), 'Votive statues', { within: 45, cells: 60 })
  })
  yard.many(merge([box(1.9, .3, 1.9, 0, .15, 0), box(1.5, 1, 1.5, 0, .8, 0), box(1.75, .2, 1.75, 0, 1.4, 0)]), mats.carved, [[-9, 146], [9, 146], [-9, 157], [9, 157]].map(([x, z]) => [x, TERRACE.top, z, 1, 1, 1]), 'Statue bases')
  forgetHouses(); yard.ready = ready; return yard
}
