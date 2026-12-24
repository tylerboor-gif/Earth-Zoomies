import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HALL, SHAFT, TERRACES, WELLS } from './babylon-site.js'
import { around } from './babylon-layout.js'
import { ANIMALS, GLAZE, Parts, archRing, archedWall, barrel, friezeBand, relief } from './babylon-kit.js'
import { courses, rosette } from './babylon-gate.js'
import { createFalls, lotusFlower, lotusPad } from './babylon-water.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave } from './town-kit.js'
import { scatter } from './flora.js'
import { scatterByDistance } from './detail.js'
import { createLamps } from './pharos-fire.js'

// The vaulted hall under the lowest terrace, as the old writers describe it: thick brick piers that carry the
// gardens, water falling in through wells of light, engines that lift it, and a pool down the middle.

const { lapis, gold, white, teal } = GLAZE, TAU = Math.PI * 2
const lathe = (rows, sides = 14) => new THREE.LatheGeometry(rows.map(p => new THREE.Vector2(...p)), sides)

/** Bays between the cross walls: { a, b, z, half, spring }, a to the north. */
export const hallBays = () => {
  const edges = [HALL.z1, ...HALL.walls, HALL.z0], w = HALL.wall
  return edges.slice(1).map((z, i) => { const b = edges[i] - (i ? w : 0), a = i === edges.length - 2 ? z : z + w, half = (b - a) / 2; return { a, b, z: (a + b) / 2, half, spring: HALL.top - half } })
}

/** An endless chain of buckets that dips below and climbs a shaft: a treadwheel's work, two and a half thousand years ago. */
function createChainPump(group, mats, spots) {
  const bucket = mergeGeometries([lathe([[0, 0], [.22, 0], [.3, .5], [.27, .5], [.2, .06], [0, .06]], 9).toNonIndexed(), new THREE.BoxGeometry(.05, .5, .05).translate(0, .75, 0).toNonIndexed()].map(g => { g.deleteAttribute('uv'); return g }))
  const each = 26, mesh = new THREE.InstancedMesh(bucket, mats.hallGold, spots.length * each), o = new THREE.Object3D(); mesh.name = 'Chain pumps'; mesh.frustumCulled = false; group.add(mesh)
  return time => {
    spots.forEach(([x, z, y0, y1, turn], s) => {
      const tall = y1 - y0, loop = tall * 2
      for (let i = 0; i < each; i++) { const u = (i / each * loop + time * 1.4) % loop, up = u < tall; o.position.set(x + (up ? -.55 : .55) * Math.cos(turn), y0 + (up ? u : loop - u), z + (up ? -.55 : .55) * Math.sin(turn)); o.rotation.set(up ? 0 : Math.PI, turn, 0); o.updateMatrix(); mesh.setMatrixAt(s * each + i, o.matrix) }
    })
    mesh.instanceMatrix.needsUpdate = true
  }
}

export function createBabylonHall(scene, mats, clock, { low = false } = {}) {
  const group = new THREE.Group(); group.name = 'Hall under the gardens'; scene.add(group)
  const parts = new Parts(), floor = new Masonry(41), falls = [], r = randomFrom(17), bays = hallBays()
  const { nave, aisle, wall, half: X, top, portal, pool, basin } = HALL, b = mats.hallBrick, e = mats.hallGlaze, t = mats.hallTrim, Y = HALL.floor
  const drapes = [], roots = [], ferns = []

  // ---- cross walls with their three arches
  const openings = [{ x: -aisle.x, half: aisle.half, spring: aisle.spring }, { x: 0, half: nave.half, spring: nave.spring }, { x: aisle.x, half: aisle.half, spring: aisle.spring }]
  for (const z of HALL.walls) {
    parts.add(b, archedWall(-X, X, 0, top, wall * 2, openings, { segments: 26 }).translate(0, 0, z))
    for (const s of [-1, 1]) {
      const g = archRing(nave.half, .9, .22, 26), q = archRing(aisle.half, .7, .2, 20); if (s < 0) { g.rotateY(Math.PI); q.rotateY(Math.PI) }
      parts.add(b, g.translate(0, nave.spring, z + s * wall))
      for (const o of [-1, 1]) parts.add(b, q.clone().translate(o * aisle.x, aisle.spring, z + s * wall))
      // blue bands round the middle arch, one glazed course at the springing, a stone foot
      const ring = archRing(nave.half + .9, .22, .3, 26); if (s < 0) ring.rotateY(Math.PI); parts.add(e, ring.translate(0, nave.spring, z + s * wall), s > 0 ? teal : lapis)
    }
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? nave.half : -aisle.x + aisle.half, x1 = s > 0 ? aisle.x - aisle.half : -nave.half
      parts.box(t, x0 - .28, x1 + .28, nave.spring - .5, nave.spring, z - wall - .28, z + wall + .28); parts.box(t, x0 - .3, x1 + .3, 0, Y + 1.1, z - wall - .3, z + wall + .3)
      friezeBand(parts, mats.hallFrieze, x0, x1, z - wall, z + wall, nave.spring - 1.7, .95, .1)
      for (const f of [-1, 1]) parts.box(b, x0 - .1, x1 + .1, Y + 1.1, nave.spring - 1.9, z + f * (wall + .02) - .1, z + f * (wall + .02) + .1)
    }
  }
  // ---- vaults, left out where the wells and the shaft come down
  bays.forEach(({ a, b: c, z, half, spring }, i) => {
    const wells = WELLS.some(w => w.z0 >= a && w.z1 <= c), shaft = SHAFT.z0 >= a - .1 && SHAFT.z1 <= c + .1, reach = nave.half + 3.4
    const spans = wells ? [[-reach, reach]] : shaft ? [[-X, -nave.half], [nave.half, X]] : [[-X, X]]
    for (const [x0, x1] of spans) {
      parts.add(b, barrel(x0, x1, z, half, spring, low ? 12 : 20))
      const n = Math.round((x1 - x0) / 7); for (let k = 1; k < n; k++) { const rib = archRing(half - .28, .32, .8, 18).translate(0, 0, -.4).rotateY(Math.PI / 2); parts.add(b, rib.translate(x0 + (x1 - x0) * k / n, spring, z)) }
    }
    if (wells) for (const s of [-1, 1]) {
      const w = WELLS.find(q => q.x * s > 0 && q.z0 >= a && q.z1 <= c), x0 = s > 0 ? reach : -X, x1 = s > 0 ? X : -reach
      for (const [p, q, u, v] of around(x0, x1, a, c, [[w.x - w.half, w.x + w.half, w.z0, w.z1]])) parts.box(b, p, q, top, 14.2, u, v)
      // the closed end of the vault beside the well, and the well's own walls
      const end = new THREE.Shape(); end.absarc(0, 0, half, 0, Math.PI, false); end.closePath(); parts.add(b, new THREE.ShapeGeometry(end, 14).rotateY(s * Math.PI / 2).translate(s * reach, spring, z))
      for (const [p, q, u, v] of around(w.x - w.half - .3, w.x + w.half + .3, w.z0 - .3, w.z1 + .3, [[w.x - w.half, w.x + w.half, w.z0, w.z1]])) parts.box(b, p, q, top - .5, 14.9, u, v)
      friezeBand(parts, mats.hallFrieze, w.x - w.half - .3, w.x + w.half + .3, w.z0 - .3, w.z1 + .3, top - .45, .8, .05)
      for (let k = 0; k < 9; k++) { const u = (k + .5) / 9; drapes.push([w.x - w.half + u * w.half * 2, 14.9, w.z0 + .05, 0, 2 + r() * 6, .8], [w.x - w.half + u * w.half * 2, 14.9, w.z1 - .05, Math.PI, 1.4 + r() * 4, .7]) }
      for (let k = 0; k < 6; k++) { drapes.push([w.x + s * w.half - s * .05, 14.9, w.z0 + (k + .5) / 6 * (w.z1 - w.z0), -s * Math.PI / 2, 2 + r() * 5, .8]) }
      // a tank under each well, planted all round
      const cz = (w.z0 + w.z1) / 2, tz = w.z0 + 1.6, foot = i ? [w.x - 3.6, w.x + 3.6, tz - 1.4, tz + 2.2] : [w.x - 3, w.x + 3, cz - 2, cz + 2]
      parts.box(t, foot[0] - .4, foot[1] + .4, 0, Y + .62, foot[2] - .4, foot[2]); parts.box(t, foot[0] - .4, foot[1] + .4, 0, Y + .62, foot[3], foot[3] + .4); parts.box(t, foot[0] - .4, foot[0], 0, Y + .62, foot[2], foot[3]); parts.box(t, foot[1], foot[1] + .4, 0, Y + .62, foot[2], foot[3]); parts.box(mats.hallPool, foot[0], foot[1], 0, Y + .45, foot[2], foot[3])
      for (let k = 0; k < (low ? 10 : 26); k++) { const a_ = r() * TAU, R = 1 + r() * .35; ferns.push([w.x + Math.cos(a_) * 4.2 * R, Y - .05, cz + Math.sin(a_) * 3.3 * R, .7 + r() * .7, r() * TAU]) }
    }
    // roots let go of the crown of the vault and hang free
    for (let k = 0; k < (low ? 5 : 12); k++) { const x = (r() - .5) * 2 * (shaft ? 0 : X - 2); if (shaft || (wells && Math.abs(x) > reach - .5)) continue; const q = (r() - .5) * half * 1.3; roots.push([x, spring + Math.sqrt(half * half - q * q) + .1, z + q, .8 + r() * .8, .7 + r() * 1.3, r() * TAU]) }
  })

  // ---- outer walls: a blue niche in every bay with a palm column between lamps
  for (const s of [-1, 1]) for (const { a, b: c, z, half } of bays) {
    const n = Math.min(half - 1, 3.2), g = archedWall(-(c - a) / 2, (c - a) / 2, 0, top, 1, [{ x: 0, half: n, spring: 6.4 }]); parts.add(b, g.rotateY(-s * Math.PI / 2).translate(s * (X - .5), 0, z))
    parts.box(e, s > 0 ? X : -X - .3, s > 0 ? X + .3 : -X, 0, top, a, c, 0, lapis)
    parts.add(b, archRing(n, .6, .18).rotateY(-s * Math.PI / 2).translate(s * (X - 1), 6.4, z))
    courses(parts, e, -X, X, a + .1, c - .1, 2.1, s > 0 ? 'w' : 'e', -.02); parts.box(t, s > 0 ? X - 1.3 : -X, s > 0 ? X : -X + 1.3, 0, Y + .9, z - n - .3, z + n + .3)
  }
  const niches = [-1, 1].flatMap(s => bays.map(({ z }) => [s * (X - .03), Y + 1.1, z, 1.12, 1.12, 1.12, -s * Math.PI / 2]))
  const columns = scatterByDistance(group, [...low ? [] : [{ geometry: relief(ANIMALS.column, 24, .7), within: 40 }], { geometry: relief(ANIMALS.column, 10, .7) }], e, niches, { name: 'Palm columns in glaze', shadow: false })

  // ---- the ends: the inner side of the great arch, and a grotto where the first water enters
  parts.add(b, archedWall(-X, X, 0, top, .6, [{ x: 0, half: portal.half, spring: portal.spring }], { segments: 28 }).translate(0, 0, HALL.z1 + .1)); { const g = archRing(portal.half, .8, .25, 28).rotateY(Math.PI); parts.add(e, g.translate(0, portal.spring, HALL.z1 - .2), lapis) }
  {
    const z = HALL.z0; parts.box(e, -X, X, 0, top, z - .4, z, 0, lapis)
    parts.add(b, archedWall(-X, X, 0, top, 1.2, [{ x: -aisle.x, half: 3.2, spring: 6 }, { x: 0, half: 5.6, spring: 5.6 }, { x: aisle.x, half: 3.2, spring: 6 }], { segments: 24 }).translate(0, 0, z + .6)); parts.add(b, archRing(5.6, .8, .25, 24).translate(0, 5.6, z + 1.2))
    for (let i = 0; i < 5; i++) { const w = 5.4 - i * .55, y = Y + i * 1.45; parts.box(t, -w, w, 0, y + .9, z, z + 5.4 - i * 1.05); parts.box(mats.hallPool, -w + .4, w - .4, y + .7, y + .96, z + .2, z + 5.1 - i * 1.05); falls.push({ x: 0, z: z + 5.36 - (i + 1) * 1.05, y0: y + (i ? .95 : .95), y1: y + 1.45 + .97, width: w * 1.5, run: .4, light: .75 }) }
    falls.pop(); falls.push({ x: 0, z: z + .3, y0: Y + 6.7, y1: Y + 9.2, width: 2.4, run: .8, light: .8 }); parts.box(t, -1.8, 1.8, Y + 9, Y + 9.5, z - .1, z + .9)
    for (let i = 0; i < 6; i++) rosette(parts, e, -2.6 + i * 1.04, Y + 10.2, z + .06, 0, .4, i % 2 ? gold : white)
  }

  // ---- floor, pool and basin
  const holes = [[-pool.half, pool.half, pool.z0, pool.z1], [-basin.half, basin.half, basin.z0, basin.z1]]
  for (const [p, q, u, v] of around(-X, X, HALL.z0, TERRACES[0].front + 1, holes)) { pave(floor, { left: p, right: q, back: u, front: v, y: Y, slab: 1.7 }) }
  for (const [p, q, u, v] of [[-8.4, 8.4, TERRACES[0].front + .9, TERRACES[0].front + 1.8], [-8.8, 8.8, TERRACES[0].front + 1.7, TERRACES[0].front + 2.6]]) { const y = p < -8.5 ? .33 : .66; parts.box(mats.trim, p, q, -.4, y, u, v) }
  for (const [[x0, x1, z0, z1], level] of [[holes[0], pool.level], [holes[1], basin.level]]) {
    for (const [p, q, u, v] of around(x0 - .5, x1 + .5, z0 - .5, z1 + .5, [[x0, x1, z0, z1]])) parts.box(t, p, q, -.2, Y + .06, u, v)
    for (const [p, q, u, v] of around(x0, x1, z0, z1, [[x0 + .35, x1 - .35, z0 + .35, z1 - .35]])) parts.box(e, p, q, -.4, level + .12, u, v, 0, teal)
    parts.box(mats.hallPool, x0 + .3, x1 - .3, -.4, level, z0 + .3, z1 - .3)
  }
  const pads = [], blooms = []; for (let i = 0; i < (low ? 40 : 130); i++) { const big = i % 3 === 0, h = holes[big ? 1 : 0], y = big ? basin.level : pool.level, x = (r() < .5 ? -1 : 1) * (h[1] - .6 - r() ** 1.6 * h[1] * .7), z = h[2] + .7 + r() * (h[3] - h[2] - 1.4), s = .25 + r() * .42; pads.push([x, y + .02, z, s, s, s, r() * TAU]); if (r() < .26) blooms.push([x + s * .6, y + .03, z, .55, .55, .55, r() * TAU]) }

  // ---- the shaft: galleries of dark arches between glazed bands, water down both corners, chains of buckets
  {
    const { half, z0, z1 } = SHAFT, foot = top - .4, high = TERRACES[3].y
    const face = (length, place) => {
      for (const [y0, y1] of [[foot, 15.4], [15.4, 26], [26, 36], [36, high]]) {
        const n = 3, step = length / n, tall = y1 - y0, arches = tall < 4 ? [] : Array.from({ length: n }, (_, i) => ({ x: -length / 2 + (i + .5) * step, half: 1.35, spring: y0 + tall - 4.4, foot: y0 + 2.2 }))
        parts.add(b, place(archedWall(-length / 2, length / 2, y0, y1, .9, arches, { segments: 12 }).translate(0, 0, -.45)))
        for (const a of arches) { parts.add(b, place(archRing(1.35, .4, .16, 12).translate(a.x, a.spring, 0))); parts.add(e, place(new THREE.BoxGeometry(step - .4, tall, .1).translate(a.x, y0 + tall / 2, -1)), lapis); parts.add(t, place(new THREE.BoxGeometry(3.3, .3, .8).translate(a.x, a.foot - .1, .1))) }
        const band = new THREE.BoxGeometry(length, .8, .3), uv = band.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 4.25); parts.add(mats.hallFrieze, place(band.translate(0, y1 - .75, .02)))
      }
    }

    face(z1 - z0, g => g.rotateY(Math.PI / 2).translate(-half, 0, (z0 + z1) / 2)); face(z1 - z0, g => g.rotateY(-Math.PI / 2).translate(half, 0, (z0 + z1) / 2)); face(half * 2, g => g.translate(0, 0, z0)); face(half * 2, g => g.rotateY(Math.PI).translate(0, 0, z1))
    for (const s of [-1, 1]) falls.push({ x: s * 4.7, z: z0 + .1, y0: basin.level, y1: high + .5, width: 2.2, run: 1.9, light: .85 })
    for (let k = 0; k < (low ? 26 : 64); k++) { const side = k % 4, u = r() - .5, level = k % 3 ? high + .7 : 26 + (k % 2) * 10, d = 4 + r() * 13; if (side < 2 || Math.abs(u) < .16 || side === 3) drapes.push(side < 2 ? [(side ? 1 : -1) * (half - .08), level, (z0 + z1) / 2 + u * 13, side ? -Math.PI / 2 : Math.PI / 2, d, 1.15] : [u * 13, level, side === 2 ? z0 + .08 : z1 - .08, side === 2 ? 0 : Math.PI, d, 1.15]) }
  }
  const wheels = [[-6.1, SHAFT.z1 - 1.1, .3, 46.6, 0], [6.1, SHAFT.z1 - 1.1, .3, 46.6, 0]], turn = createChainPump(group, mats, wheels)
  for (const [x, z] of wheels) for (const y of [1.6, 46.9]) {
    // spoked wheels at the foot and on a frame over the shaft
    const rim = new THREE.TorusGeometry(.62, .07, 6, 20).translate(x, y, z); parts.add(mats.hallTimber, rim); for (let k = 0; k < 4; k++) parts.add(mats.hallTimber, new THREE.BoxGeometry(1.2, .08, .08).rotateZ(k * Math.PI / 4).translate(x, y, z)); parts.box(mats.hallTimber, x - .1, x + .1, y - .1, y + .1, z - .9, z + .9)
    if (y > 9) for (const q of [-1, 1]) { parts.box(mats.hallTimber, x - 1.1, x - .9, 45, 47.4, z + q * .9 - .1, z + q * .9 + .1); parts.box(mats.hallTimber, x + .9, x + 1.1, 45, 47.4, z + q * .9 - .1, z + q * .9 + .1); parts.box(mats.hallTimber, x - 1.3, x + 1.3, 46.8, 47, z + q * .9 - .12, z + q * .9 + .12) }
  }

  // ---- lamps: bronze bowls on brackets, and glowing oil
  const bowl = lathe([[0, 0], [.10, .02], [.34, .2], [.40, .34], [.34, .34], [.22, .2], [0, .16]], 16), glows = []
  for (const z of HALL.walls) for (const x of [6.75, 11.25]) for (const s of [-1, 1]) {
    const at = [s * (x < 8 ? x - .35 : x + .35), 4.1, z]; parts.add(mats.hallGold, bowl.clone().translate(...at)); parts.box(mats.hallGold, Math.min(at[0], s * 7.3) - (x > 8 ? 0 : 0), Math.max(at[0], s * (x < 8 ? 7.3 : 10.9)), 4.02, 4.12, z - .05, z + .05)
    parts.add(mats.ember, new THREE.SphereGeometry(.15, 8, 6).scale(1, 1.9, 1).translate(at[0], 4.52, z)); glows.push([at[0], 4.55, z, 1.15, .55])
  }
  const light = createLamps(glows); group.add(light.mesh)

  // ---- things left about: jars, ropes, planks; plenty of floor stays free
  const jar = lathe([[0, 0], [.16, 0], [.34, .34], [.38, .62], [.28, .92], [.13, 1.05], [.13, 1.16], [.2, 1.22], [.15, 1.22], [.09, 1.1]], 14), jars = []
  for (const s of [-1, 1]) for (const z of [-27, -36.5, -47, -58.5, -86.5]) for (let i = 0; i < 5; i++) { const q = .8 + r() * .6; jars.push([s * (18.2 + r() * 1.2), Y, z + (r() - .5) * 4.6, q, q, q, r() * TAU]) }
  group.add(scatter(jar, mats.hallClay, jars, { name: 'Water jars' }))
  for (const { a, b: c } of bays.slice(2, 5)) for (const s of [-1, 1]) for (let i = 0; i < (low ? 4 : 9); i++) ferns.push([s * (19.6 - r()), Y - .05, a + r() * (c - a), .5 + r() * .5, r() * TAU])
  for (let i = 0; i < (low ? 20 : 60); i++) { const s = r() < .5 ? -1 : 1; r() < .6 ? ferns.push([s * (basin.half + .5 + r()), Y - .05, basin.z0 + r() * (basin.z1 - basin.z0), .6 + r() * .7, r() * TAU]) : ferns.push([s * (3.8 + r() * 1.6), Y + (r() < .5 ? 0 : 1.4), HALL.z0 + .6 + r() * 5, .6 + r() * .6, r() * TAU]) }

  parts.build(group, { name: 'Vaults' })
  group.add(floor.mesh(mats.hallPaving, { name: 'Hall floor', shadow: false }), scatter(lotusPad(), mats.hallLeaf, pads, { name: 'Lotus leaves', shadow: false }), scatter(lotusFlower(), mats.hallPetals, blooms, { name: 'Lotus', shadow: false }))
  const water = createFalls(group, falls, clock, { low, name: 'Falls in the hall' })
  return { group, drapes, roots, ferns, update(time, eye, pixels) { turn(time); light.update(time); light.uniforms.uScale.value = pixels; columns.update(eye); water.update(pixels) } }
}
