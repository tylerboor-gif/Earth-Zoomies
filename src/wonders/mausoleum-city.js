import * as THREE from 'three'
import { gizaNoise as noise } from './giza-layout.js'
import { Masonry, randomFrom } from './masonry.js'
import { crenellate, pave, roundTower, stonePlatform } from './town-kit.js'
import { boxFronts } from './detail.js'
import { foliageMaterial, leafTexture, leafTree, scatter } from './flora.js'
import { litPane } from './pharos-tower.js'
import { jagged } from './pharos-city.js'
import { createLamps } from './pharos-fire.js'
import { box, columnShade, doricColumn, merge, plain, shade } from './olympia-temple.js'
import { COURT, GATEHOUSE, HALLS, MOLE, MOLES, PALACE, QUAY, STAIR, THEATRE, cityHouses, cityPlan, mausoleumTerrain as T } from './mausoleum-layout.js'

// Halicarnassus after dark: the tomb's walled terrace, streets that curve around the harbor like the
// seats of a theatre, the palace on its point, temples, a real theatre, and the wall along the hills.

const TAU = Math.PI * 2, C = COURT.y
const { smoothstep } = THREE.MathUtils
const span = (a, b, step) => { const out = []; for (let v = a; v < b; v += step) out.push(v); out.push(b); return out }

function land(material, xs, zs, name, shadow = true) {
  // a skirt around the edge closes the cracks between coarse and fine ground
  xs = [xs[0], ...xs, xs.at(-1)]; zs = [zs[0], ...zs, zs.at(-1)]
  const w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  const under = (x, z) => Math.abs(x) < COURT.halfX - .5 && Math.abs(z) < COURT.halfZ - .5
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, y = T(x, z), e = 2, slope = Math.hypot(T(x + e, z) - T(x - e, z), T(x, z + e) - T(x, z - e)) / (2 * e)
    position.set([x, row && col && row < zs.length - 1 && col < w - 1 ? y : y - 14, z], i * 3)
    const bare = Math.min(1, .12 + smoothstep(slope, .28, .8) + (1 - smoothstep(y, 1, 4)) * .8 + .4 * smoothstep(noise(x / 60 + 9, z / 60), .6, .8))
    color.set([1, bare, Math.max(0, 1 - bare * 1.2) * (.35 + .6 * noise(x / 70, z / 70))], i * 3)
    if (row && col) {
      const a = i - w - 1; if (under(xs[col - 1], zs[row - 1]) && under(x, z)) return
      if (Math.max(position[a * 3 + 1], position[(i - 1) * 3 + 1], position[(i - w) * 3 + 1], y) > -6) index.push(a, i - 1, i - w, i - 1, i, i - w)
    }
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material); mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.name = name
  return mesh
}

export function createHalicarnassus(group, mats, { low = false } = {}) {
  const r = randomFrom(4177), put = (...a) => { const m = scatter(...a); group.add(m); return m }
  const walls = new Masonry(801), pale = new Masonry(802), floor = new Masonry(803), court = new Masonry(804)
  const cores = [], roofs = [], dark = [], trim = [], panes = [], lamps = [], gold = [], blue = [], pillars = new Map()
  const column = (radius, height, row) => { const key = `${radius}|${height}`; pillars.has(key) ? pillars.get(key).push(row) : pillars.set(key, [row]) }

  // ---- ground: fine around the harbor and the tomb, coarse in the hills
  const k = low ? 1.7 : 1
  group.add(land(mats.slope, span(-640, 640, 7 * k), span(-470, 700, 7 * k), 'City slopes'))
  group.add(land(mats.slope, span(-2800, -640, 45 * k), span(-2800, 1500, 45 * k), 'Western hills', false), land(mats.slope, span(640, 2800, 45 * k), span(-2800, 1500, 45 * k), 'Eastern hills', false), land(mats.slope, span(-640, 640, 32 * k), span(-2800, -470, 32 * k), 'Northern hills', false))

  // ---- the walled terrace
  {
    const { halfX: X, halfZ: Z, wall, thick } = COURT, g = GATEHOUSE
    for (const [nx, nz, length, off] of [[0, -1, X * 2, Z], [1, 0, Z * 2, X], [-1, 0, Z * 2, X]]) {
      walls.wall({ x: nx * (off + 1.2), y: 13, z: nz * (off + 1.2), nx, nz, length: length + 2.4, height: C + wall - 13, course: 1.5, width: 3.4, depth: 1.4, rough: .02, batter: .012 })
      court.wall({ x: nx * (off - 1.2), y: C, z: nz * (off - 1.2), nx: -nx, nz: -nz, length: length - 2.4, height: wall, course: 1.25, width: 3, depth: 1.2, rough: .01 })
      const n = Math.ceil((length + 3.4) / 13), yaw = Math.atan2(nx, nz); for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * (length + 3.4); trim.push(box((length + 3.4) / n, .5, thick + 1.3, nx * off + nz * u, C + wall + .25, nz * off - nx * u, yaw)) }
      // buttresses down the outside
      for (let u = -length / 2 + 9; u < length / 2; u += 17.2) walls.wall({ x: nx * (off + 2.4) + nz * u, y: 13, z: nz * (off + 2.4) - nx * u, nx, nz, length: 2.6, height: C - 14, course: 1.5, width: 2.8, depth: 1.8, rough: .01 })
    }
    for (const s of [-1, 1]) {
      const length = X - g.halfX, x = s * (X + g.halfX) / 2
      walls.wall({ x, y: 13, z: Z + 1.2, nx: 0, nz: 1, length: length + 2, height: C + wall - 13, course: 1.5, width: 3.4, depth: 1.4, rough: .02, batter: .012 })
      court.wall({ x, y: C, z: Z - 1.2, nx: 0, nz: -1, length, height: wall, course: 1.25, width: 3, depth: 1.2, rough: .01 }); for (let i = 0; i < 6; i++) trim.push(box(length / 6 + .3, .5, thick + 1.3, x + ((i + .5) / 6 - .5) * length, C + wall + .25, Z))
      for (let u = g.halfX + 14; u < X; u += 17.2) walls.wall({ x: s * u, y: 13, z: Z + 2.4, nx: 0, nz: 1, length: 2.6, height: C - 14, course: 1.5, width: 2.8, depth: 1.8, rough: .01 })
    }
    cores.push(box(X * 2 - .6, C - 6, Z * 2 - .6, 0, (C + 6) / 2 - .2, 0))
    pave(court, { left: -X, right: X, back: -Z, front: Z, y: C, slab: 4.4 }); pave(court, { left: -7.5, right: 7.5, back: 58, front: 100, y: C + .10, slab: 2.6 })
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) trim.push(box(.7, .5, 7, s * 7.9, C + .25, 61.5 + i * 7))

    // gatehouse: six columns deep in front and behind, a pierced wall, a tiled roof with gables
    for (const s of [-1, 1]) {
      for (const e of [-1, 1]) for (const x of [8.6, 13.6, 18.8]) column(.95, 11.4, [s * x, C + .1, g.z + e * (g.depth - 1.4), 1, 1, 1])
      for (const f of [1, -1]) court.wall({ x: s * (g.halfX + g.passage) / 2, y: C, z: g.z + f * 1.4, nx: 0, nz: f, length: g.halfX - g.passage, height: 11.6, course: 1.3, width: 3, depth: 1.2, rough: .008 })
      court.wall({ x: s * g.passage, y: C, z: g.z, nx: -s, nz: 0, length: 2.8, height: 11.6, course: 1.3, width: 3, depth: 1.2, rough: .008 })
      const tilt = Math.atan2(4, g.depth + 1.2); roofs.push(new THREE.BoxGeometry(g.halfX * 2 + 2.6, .4, (g.depth + 1.6) / Math.cos(tilt)).rotateX(s * tilt).translate(0, C + 17.2, g.z + s * (g.depth + 1.2) / 2))
      trim.push(new THREE.ExtrudeGeometry(new THREE.Shape([[-g.depth - 1, 0], [g.depth + 1, 0], [0, 3.9]].map(p => new THREE.Vector2(...p))), { depth: .8, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s * g.halfX - .4, C + 15, g.z))
      trim.push(box(g.halfX * 2 + .4, 1.7, 2.2, 0, C + 12.3, g.z + s * (g.depth - 1.4)), box(g.halfX * 2 + 2, .7, 3, 0, C + 14.8, g.z + s * (g.depth - .9)), box(2.2, 1.7, g.depth * 2, s * (g.halfX - 1), C + 12.3, g.z), box(3, .7, g.depth * 2 + 2, s * (g.halfX - .4), C + 14.8, g.z)); blue.push(box(g.halfX * 2, 1.3, 1.9, 0, C + 13.8, g.z + s * (g.depth - 1.4)), box(1.9, 1.3, g.depth * 2, s * (g.halfX - 1), C + 13.8, g.z))
      for (let i = -9; i <= 9; i++) gold.push(new THREE.CylinderGeometry(.42, .42, .2, 16).rotateX(Math.PI / 2).translate(i * 2.2, C + 13.8, g.z + s * (g.depth - .42)))
      walls.wall({ x: s * (g.halfX + .2), y: 13, z: g.z + 5, nx: s, nz: 0, length: 9, height: C - 13, course: 1.5, width: 3, depth: 1.4 }); walls.wall({ x: s * (STAIR.half + g.halfX) / 2, y: 13, z: g.z + g.depth, nx: 0, nz: 1, length: g.halfX - STAIR.half, height: C - 13, course: 1.5, width: 3, depth: 1.4 })
      lamps.push([s * 7.9, C + 7.5, g.z - 6, 5, .5], [s * 7.9, C + 7.5, g.z + 6, 5, .5])
    }
    cores.push(box(g.halfX * 2 - 1, .3, g.depth * 2 - 1, 0, C + 11.7, g.z), box(g.halfX * 2, C - 13, g.depth * 2 - 1, 0, (C + 13) / 2 - .2, g.z)); pave(court, { left: -g.halfX, right: g.halfX, back: g.z - g.depth, front: g.z + g.depth, y: C + .1, slab: 2.6 })
    // stairs down to the street
    const low_ = T(0, STAIR.z1), n = 44, run = (STAIR.z1 - STAIR.z0) / n
    for (let i = 0; i < n; i++) { const y = C - (C - low_) * (i + .5) / n, z = STAIR.z0 + (i + .5) * run; for (let x = -STAIR.half; x < STAIR.half;) { const w = Math.min(2 + r() * 2, STAIR.half - x); court.block(x + w / 2, y - 1, z, 0, 1, w - .02, 2, run + .05); x += w } }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
      const z = STAIR.z0 + (i + .5) * 11, y = C + 1.2 - (C - low_) * i / 5; for (const f of [1, -1]) walls.wall({ x: s * (STAIR.half + .8) + f * .8, y: low_ - 4, z, nx: f, nz: 0, length: 11, height: y - low_ + 4, course: 1.2, width: 2.6, depth: .9, rough: .01 })
      walls.wall({ x: s * (STAIR.half + .8), y: low_ - 4, z: z + 5.5, nx: 0, nz: 1, length: 1.6, height: y - low_ + 4, course: 1.2, width: 2.6, depth: .9, rough: .01 }); trim.push(box(2.2, .4, 11.2, s * (STAIR.half + .8), y + .2, z)); lamps.push([s * (STAIR.half + .8), y + 2.4, z + 4, 4, .5]); trim.push(new THREE.CylinderGeometry(.12, .3, 1.9, 8).translate(s * (STAIR.half + .8), y + 1.3, z + 4))
    }
  }
  // ---- the broad street from the harbor
  for (let z = STAIR.z1; z < QUAY.back; z += 2.6) { const y = T(0, z + 1.3); for (let x = -8; x < 8;) { const w = Math.min(1.8 + r() * 1.8, 8 - x); floor.block(x + w / 2, y - .15, z + 1.3, 0, 1, w - .03, .7, 2.6, -Math.atan2(T(0, z + 2.6) - T(0, z), 2.6)); x += w } }
  for (let z = STAIR.z1 + 6; z < QUAY.back; z += 13) for (const s of [-1, 1]) { const y = T(s * 9, z); lamps.push([s * 8.8, y + 3.4, z, 3.6, .55]); trim.push(new THREE.CylinderGeometry(.09, .2, 3.4, 7).translate(s * 8.8, y + 1.5, z)) }

  // ---- quay, its colonnade, and two moles with beacon towers
  cores.push(stonePlatform(walls, floor, { ...QUAY, bottom: -4, top: QUAY.top, course: .9, width: 2.2, slab: 3, sides: 'sew' }).geometry)
  const gap = x => Math.abs(x) < 13 || Math.abs(x - 128) < 9 || Math.abs(x + 104) < 9
  for (let x = QUAY.left + 6; x < QUAY.right - 5; x += 4.6) {
    if (gap(x)) continue
    column(.5, 6.4, [x, QUAY.top, 326.6, 1, 1, 1])
    if (gap(x + 4.6)) continue
    trim.push(box(4.6, 1.1, 1.3, x + 2.3, QUAY.top + 6.95, 326.6)); roofs.push(new THREE.BoxGeometry(4.7, .3, 9).rotateX(-.18).translate(x + 2.3, QUAY.top + 8.5, 322.8))
    const shop = r() < .45
    walls.wall({ x: x + 2.3, y: QUAY.top, z: 319.6, nx: 0, nz: 1, length: 4.6, height: 7.6, course: .92, width: 1.7, depth: .9, rough: .02, hole: y => shop && y < QUAY.top + 3.4 ? .95 : 0, sill: QUAY.top + 3.4 })
    if (shop) { panes.push(litPane(1.9, 3.4, .3, x + 2.3, QUAY.top + 1.7, 319.2)); trim.push(box(2.6, .4, .5, x + 2.3, QUAY.top + 3.6, 319.8)) }
    if (r() < .75) lamps.push([x + 2.3, QUAY.top + 4.9, 325, 2.6, r()])
  }
  for (let x = QUAY.left + 8; x < QUAY.right; x += 17) { lamps.push([x, QUAY.top + 2.3, 343.5, 3.2, r()]); trim.push(new THREE.CylinderGeometry(.08, .16, 2.3, 7).translate(x, QUAY.top + 1.1, 343.5)) }
  const heap = []
  for (const { ax, az, bx, bz } of MOLES) {
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), ux = dx / length, uz = dz / length, w = MOLE.half, t = MOLE.top
    for (const s of [-1, 1]) walls.wall({ x: (ax + bx) / 2 - uz * s * w, y: -4, z: (az + bz) / 2 + ux * s * w, nx: -uz * s, nz: ux * s, length, height: t + 4, course: 1, width: 2.4, depth: 1.4, rough: .16 })
    cores.push(new THREE.BoxGeometry(length, t + 4, w * 2 - 2).rotateY(-Math.atan2(dz, dx)).translate((ax + bx) / 2, (t - 4) / 2 - .02, (az + bz) / 2), roundTower(walls, { x: bx, y: -4, z: bz, radius: 6, height: 25, course: .9, width: 1.3, batter: .03 }).geometry)
    lamps.push([bx, 25, bz, 11, .1]); for (let u = .1; u < .95; u += .12) lamps.push([ax + dx * u, t + 2.2, az + dz * u, 3, .5])
    for (let i = 0; i < 110; i++) { const u = r(), s = r() < .5 ? -1 : 1, q = .9 + r() * 1.8; heap.push([ax + dx * u - uz * s * (w + r() * 3.4), -.7 + r() * .8, az + dz * u + ux * s * (w + r() * 3.4), q * 1.3, q, q, r() * TAU, r(), r()]) }
  }

  // ---- temples: warm light behind their columns
  for (const { x, z, w, d, h, y, columns: [nx, nz] } of HALLS) {
    for (let i = 0; i < 3; i++) cores.push(stonePlatform(pale, pale, { left: x - w - 2 + i * .7, right: x + w + 2 - i * .7, back: z - d - 2 + i * .7, front: z + d + 2 - i * .7, bottom: i ? y - 2 + i * .6 : y - 14, top: y - 1.4 + i * .7, course: 1, width: 2.6, slab: 3 }).geometry)
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (!i || !j || i === nx - 1 || j === nz - 1) column(+(h * .08).toFixed(2), h, [x - w + 1.3 + i * (2 * w - 2.6) / (nx - 1), y, z - d + 1.3 + j * (2 * d - 2.6) / (nz - 1), 1, 1, 1])
    for (const [a, b, len, off] of [[0, 1, w * 2, d], [0, -1, w * 2, d], [1, 0, d * 2, w], [-1, 0, d * 2, w]]) {
      pale.wall({ x: x + a * off, y: y + h, z: z + b * off, nx: a, nz: b, length: len, height: 1.2, course: 1.2, width: 4, depth: 1.4, rough: .012 }); pale.wall({ x: x + a * (off - .1), y: y + h + 1.2, z: z + b * (off - .1), nx: a, nz: b, length: len, height: 1.1, course: 1.1, width: 2.4, depth: 1.4, rough: .06 }); pale.wall({ x: x + a * (off + .6), y: y + h + 2.3, z: z + b * (off + .6), nx: a, nz: b, length: len + 1.2, height: .6, course: .6, width: 2.2, depth: 2.2, rough: .01 })
      pale.wall({ x: x + a * (off - 4.4), y, z: z + b * (off - 4.4), nx: a, nz: b, length: len - 8.8, height: h, course: 1.1, width: 2.4, depth: 1 })
    }
    const wide = w > d, a = wide ? w : d, b = wide ? d : w, spin = g => (wide ? g : g.rotateY(Math.PI / 2)).translate(x, 0, z), pitch = Math.atan2(b * .3, b + .4)
    trim.push(spin(new THREE.ExtrudeGeometry(new THREE.Shape([[-b - .4, 0], [b + .4, 0], [0, b * .3]].map(p => new THREE.Vector2(...p))), { depth: a * 2, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-a, y + h + 2.9, 0)))
    for (const s of [-1, 1]) {
      roofs.push(spin(new THREE.BoxGeometry(a * 2 + 1.6, .35, (b + 1) / Math.cos(pitch)).rotateX(s * pitch).translate(0, y + h + 3.1 + b * .15, s * (b + .4) / 2)))
      const ends = wide ? [x + s * (w - 4.3), z, Math.PI / 2] : [x, z + s * (d - 4.3), 0]; panes.push(litPane(h * .42, h * .68, .3, ends[0], y + h * .34, ends[1], ends[2]))
      for (let u = -a + 4; u <= a - 3; u += 4.8) lamps.push(wide ? [x + u, y + h * .72, z + s * (d - 3), 3.4, .5] : [x + s * (w - 3), y + h * .72, z + u, 3.4, .5])
    }
    cores.push(box(w * 2 - 1, .4, d * 2 - 1, x, y + h + .3, z))
  }

  // ---- the palace on its point: towers, a high hall, rows of lit windows
  {
    const { x, z, y, w, d } = PALACE, tall = 15
    for (const [nx, nz, len, off, w2] of [[0, 1, w * 2, d, w], [0, -1, w * 2, d, w], [1, 0, d * 2, w, d], [-1, 0, d * 2, w, d]]) {
      const yaw = Math.atan2(nx, nz)
      walls.wall({ x: x + nx * off, y: -2, z: z + nz * off, nx, nz, length: len, height: y + 3, course: 1.3, width: 2.8, depth: 1.4, rough: .03, batter: .01 }); crenellate(walls, { x: x + nx * off, y: y + 1, z: z + nz * off, nx, nz, length: len })
      pale.wall({ x: x + nx * (off - 5), y, z: z + nz * (off - 5), nx, nz, length: len - 10, height: tall, course: 1, width: 2.6, depth: 1, rough: .01 }); const o2 = nx ? 17 : 13, l2 = nx ? 26 : 34; pale.wall({ x: x + nx * o2, y: y + tall, z: z + nz * o2, nx, nz, length: l2, height: 11, course: 1, width: 2.6, depth: 1, rough: .01 })
      for (let i = 0, n = Math.round((w2 * 2 - 14) / 5.2); i <= n; i++) { const u = (i / n - .5) * (w2 * 2 - 14); for (const [lift, hh] of [[1.7, 3.4], [9, 2.6]]) panes.push(litPane(1.7, hh, .16, x + nx * (off - 5) + nz * u, y + lift + hh / 2, z + nz * (off - 5) - nx * u, yaw)); column(.55, 7, [x + nx * (off - 1.8) + nz * u, y, z + nz * (off - 1.8) - nx * u, 1, 1, 1]) }
      trim.push(box(len - 3, .9, 1.4, x + nx * (off - 1.8), y + 7.4, z + nz * (off - 1.8), yaw)); roofs.push(new THREE.BoxGeometry(len - 6, .3, 4.8).rotateX(.14).rotateY(yaw).translate(x + nx * (off - 3.2), y + 8.3, z + nz * (off - 3.2)))
      for (let i = -2; i <= 2; i++) panes.push(litPane(1.9, 4.6, .16, x + nx * o2 + nz * i * l2 / 6, y + tall + 5.4, z + nz * o2 - nx * i * l2 / 6, yaw)); trim.push(box(l2 + 1.6, .8, 1.8, x + nx * o2, y + tall + 11.2, z + nz * o2, yaw))
    }
    cores.push(box(w * 2 - 1.6, y + 1.8, d * 2 - 1.6, x, (y - 2) / 2 - .1, z), box(w * 2 - 11.6, tall, d * 2 - 11.6, x, y + tall / 2, z), box(32.6, 11, 24.6, x, y + tall + 5.5, z)); pave(floor, { left: x - w, right: x + w, back: z - d, front: z + d, y, slab: 3 }); roofs.push(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).scale(26, 6, 20.5).translate(x, y + tall + 14.6, z), box(w * 2 - 9, .5, d * 2 - 9, x, y + tall + .2, z))
    for (const a of [-1, 1]) for (const b of [-1, 1]) { cores.push(roundTower(walls, { x: x + a * w, y: -2, z: z + b * d, radius: 7, height: y + 22, course: 1.1, width: 1.8 }).geometry); lamps.push([x + a * w, y + 22.5, z + b * d, 9, .3]); for (const c of [0, 1, 2]) panes.push(litPane(1, 2.2, .2, x + a * (w + 4.8), y + 6 + c * 4.5, z + b * (d + 4.8), Math.atan2(a, b))) }
    for (let i = 0; i < 26; i++) lamps.push([x - w + 3 + r() * (w * 2 - 6), y + 3, z + (r() < .5 ? -1 : 1) * (d - 1.6), 3, r()])
  }

  // ---- theatre, cut into the hill
  {
    const { x, z, y, radius, rows, step, rise } = THEATRE, seats = []
    for (let i = 0; i < rows; i++) { const q = radius + i * step, h = y + (i + 1) * rise; seats.push(plain(new THREE.CylinderGeometry(q, q, rise + .5, low ? 40 : 90, 1, true, Math.PI / 2, Math.PI)).translate(x, h - (rise + .5) / 2, z), plain(new THREE.RingGeometry(q, q + step + .04, low ? 40 : 90, 1, 0, Math.PI)).rotateX(-Math.PI / 2).translate(x, h, z)) }
    // the seats' risers look inwards, so turn their faces round
    seats.forEach((g, i) => { if (i % 2) return; const p = g.attributes.position; for (let j = 0; j < p.count; j += 3) for (const c of ['X', 'Y', 'Z']) { const a = p[`get${c}`](j); p[`set${c}`](j, p[`get${c}`](j + 1)); p[`set${c}`](j + 1, a) } g.computeVertexNormals() })
    for (let i = 0; i <= 8; i++) { const a = Math.PI * (1 + i / 8), n = low ? 8 : 24; for (let j = 0; j < n; j++) { const q = radius + (j + .5) * rows * step / n; seats.push(plain(new THREE.BoxGeometry(rows * step / n, .5, 1.1)).rotateY(-a).translate(x + Math.cos(a) * q, y + (q - radius) / step * rise + .35, z + Math.sin(a) * q)) } }
    const m = new THREE.Mesh(merge(seats), mats.trim); m.name = 'Theatre'; m.castShadow = m.receiveShadow = true; group.add(m)
    cores.push(new THREE.CylinderGeometry(radius, radius, .5, 48).translate(x, y - .1, z)); const sz = z + radius * .8
    for (const f of [1, -1]) pale.wall({ x, y: y - 8, z: sz + f * 4, nx: 0, nz: f, length: radius * 2, height: 16.5, course: 1, width: 2.4, depth: 1 }); for (const s of [-1, 1]) pale.wall({ x: x + s * radius, y: y - 8, z: sz, nx: s, nz: 0, length: 8, height: 16.5, course: 1, width: 2.4, depth: 1 })
    cores.push(box(radius * 2 - 1, 16, 7, x, y, sz)); for (let i = -4; i <= 4; i++) { column(.4, 5, [x + i * 5.4, y, sz - 5.6, 1, 1, 1]); lamps.push([x + i * 5.4, y + 5.4, sz - 6.2, 4, .4]) } trim.push(box(radius * 2, .8, 2.4, x, y + 5.4, sz - 5.2))
  }

  // ---- the city wall runs up over the hills, with square towers
  {
    let last = null
    for (let i = 0; i <= 74; i++) {
      const a = Math.PI * (1.02 + .96 * i / 74), q = 790 + 60 * Math.sin(i * .5) + 30 * Math.sin(i * 1.3), x = 20 + Math.cos(a) * q * 1.05, z = 360 + Math.sin(a) * q, y = T(x, z)
      if (last && y > 1 && last[1] > 1) {
        const dx = x - last[0], dz = z - last[2], length = Math.hypot(dx, dz), mid = (y + last[1]) / 2, nx = dz / length, nz = -dx / length, foot = Math.min(y, last[1]) - 3
        for (const f of [1, -1]) walls.wall({ x: (x + last[0]) / 2 + nx * f * 1.6, y: foot, z: (z + last[2]) / 2 + nz * f * 1.6, nx: nx * f, nz: nz * f, length, height: mid + 7 - foot, course: 2.1, width: 5, depth: 1.4 }); cores.push(new THREE.BoxGeometry(length, mid + 6.8 - foot, 1.8).rotateY(-Math.atan2(dz, dx)).translate((x + last[0]) / 2, (mid + 6.8 + foot) / 2, (z + last[2]) / 2))
      }
      if (i % 3 === 0 && y > 1) { const yaw = -a; for (const [cx, cz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = Math.cos(yaw), s = Math.sin(yaw), nx = cx * c + cz * s, nz = -cx * s + cz * c; walls.wall({ x: x + nx * 4.6, y: y - 4, z: z + nz * 4.6, nx, nz, length: 9.2, height: 18, course: 1.9, width: 3.6, depth: 1.4 }) } cores.push(new THREE.BoxGeometry(8, 17.6, 8).rotateY(yaw).translate(x, y + 5, z)); lamps.push([x, y + 15.5, z, 6.5, .25]) }
      last = [x, y, z]
    }
  }

  // ---- houses: every detail near the harbor and the tomb, walls, roofs and windows farther up
  const plan = cityPlan(), kits = cityHouses().map(kit => ({ ...kit, near: [], far: [] }))
  for (const h of plan.houses) {
    kits[h.kit][h.y < 48 && Math.abs(h.x) < 250 ? 'near' : 'far'].push([h.x, h.y, h.z, h.s, h.tall, h.s, h.turn])
    if (r() < .34) lamps.push([h.x + Math.sin(h.turn) * 5.4 * h.s, h.y + 2.8, h.z + Math.cos(h.turn) * 5.4 * h.s, 1.9 + r(), r()])
  }
  const washes = ['#efe2cc', '#e4cfae', '#d9bd96', '#efe6d6', '#cfae88', '#d8cdbb']
  for (const [i, kit] of kits.entries()) for (const at of ['near', 'far']) {
    const rows = kit[at], close = at === 'near'; if (!rows.length) continue
    put(kit.wall, mats.plaster, rows, { name: 'House walls', shadow: close, tints: washes.slice(i % 6).concat(washes) }); put(kit.tile, mats.roof, rows, { name: 'House roofs', shadow: close }); put(close && !low ? kit.dark : boxFronts(kit.dark), mats.homes, rows, { name: 'House windows', shadow: false })
    if (close && !low) { put(kit.trim, mats.trim, rows, { name: 'House trim', shadow: false }); put(kit.wood, mats.shutter, rows, { name: 'Shutters', shadow: false }) }
  }

  // ---- trees
  const textures = [leafTexture({ hue: 98, saturation: 18, light: 13, seed: 54, size: 8, narrow: .26, count: 740 }), leafTexture({ hue: 82, spread: 14, saturation: 15, light: 33, seed: 51, size: 10, narrow: .22, count: 720 }), leafTexture({ hue: 84, saturation: 26, light: 21, seed: 52, size: 17, narrow: .62, count: 300 })]
  const leaves = textures.map((t, i) => foliageMaterial(t, { sway: [.08, .14, .18][i], through: .4 }))
  const resize = (g, k_) => { const p = g.attributes.position; for (let i = 0; i < p.count; i += 4) { let x = 0, y = 0, z = 0; for (let j = 0; j < 4; j++) { x += p.getX(i + j) / 4; y += p.getY(i + j) / 4; z += p.getZ(i + j) / 4 } for (let j = 0; j < 4; j++) p.setXYZ(i + j, x + (p.getX(i + j) - x) * k_, y + (p.getY(i + j) - y) * k_, z + (p.getZ(i + j) - z) * k_) } return g }
  for (const [i, [name, shape, close, wide]] of [['cypresses', 'cypress', 90, 40], ['olives', 'broad', 300, 40], ['planes', 'broad', 340, 44]].entries()) {
    const near = [], far = [[], []]
    for (const [x, y, z, s, a] of plan[name]) { const row = [x, y, z, s, s * (i ? 1 : 1.4), s, a]; Math.max(Math.abs(x), Math.abs(z)) < 125 ? near.push(row) : far[x > 0 ? 1 : 0].push(row) }
    if (near.length) { const t = leafTree(61 + i * 4, shape, low ? Math.max(wide, 56) : close); put(t.wood, mats.bark, near, { name: `${name} trunks` }); put(t.leaves, leaves[i], near, { name: `${name} crowns` }) }
    const t = leafTree(64 + i * 4, shape, wide), crown = resize(t.leaves, 1.55), stem = new THREE.CylinderGeometry(.16, .4, i ? 3.6 : 6, 5, 1, true).translate(0, i ? 1.4 : 2.6, 0)
    for (const rows of far) if (rows.length) { put(stem, mats.bark, rows, { name: `${name} trunks`, shadow: false }); put(crown, leaves[i], rows, { name: `${name} crowns`, shadow: false }) }
  }
  // rocks along both points and up the hills
  const stones = [[], []]
  for (let i = 0, tries = 0; i < (low ? 240 : 620) && tries < 14000; tries++) {
    const x = (r() - .5) * 1500, z = 700 - r() * 1300, y = T(x, z), wet = y < 4; if (y < -2.6 || (x > QUAY.left - 6 && x < QUAY.right + 6 && z > 200 && z < 360) || (!wet && (y < 90 || r() < .5))) continue
    const s = .9 + r() ** 3 * (wet ? 5 : 7); stones[i % 2].push([x, y - s * .3, z, s * (.8 + r() * .6), s * (.7 + r() * .7), s * (.8 + r() * .5), r() * TAU, (r() - .5) * .8, (r() - .5) * .8]); i++
  }
  stones.forEach((rows, i) => put(jagged(81 + i, .75), mats.crag, rows, { name: 'Rocks', shadow: false })); put(jagged(83, .75), mats.crag, heap, { name: 'Mole boulders', shadow: false })

  const add = (geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m) }
  for (const [key, rows] of pillars) { const [radius, height] = key.split('|').map(Number); put(doricColumn(radius, height, { flutes: 16, across: 2, drums: radius > .7 ? 3 : 1, detail: 0 }), mats.marble, rows, { name: 'City columns', shadow: false }); shade(group, columnShade(radius, height), rows) }
  add(merge(cores), mats.core, 'City cores'); add(merge(roofs), mats.roof, 'Hall roofs'); add(merge(trim), mats.carved, 'City trim'); add(merge(blue), mats.blue, 'Gatehouse frieze', false); add(merge(gold), mats.gilt, 'Gatehouse rosettes', false)
  if (dark.length) add(merge(dark), mats.dark, 'Shadows', false)
  add(mergePanes(panes), mats.lit, 'Lit windows', false)
  group.add(walls.mesh(mats.wallBlocks, { name: 'City walls' }), pale.mesh(mats.marbleBlocks, { name: 'Temple stonework' }), floor.mesh(mats.paving, { name: 'Street paving', shadow: false }), court.mesh(mats.court, { name: 'Terrace stonework' }))
  return { lamps, dispose() { for (const t of textures) t.dispose() } }
}

/** Panes keep the attribute that tells the material where its lamp stands. */
function mergePanes(list) {
  const g = new THREE.BufferGeometry(), all = list.map(p => (p.index ? p.toNonIndexed() : p))
  for (const [name, size] of [['position', 3], ['normal', 3], ['cell', 4]]) { const total = all.reduce((n, p) => n + p.attributes[name].array.length, 0), data = new Float32Array(total); let at = 0; for (const p of all) { data.set(p.attributes[name].array, at); at += p.attributes[name].array.length } g.setAttribute(name, new THREE.BufferAttribute(data, size)) }
  return g
}
