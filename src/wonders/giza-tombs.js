import * as THREE from 'three'
import { Masonry, randomFrom } from './masonry.js'
import { scatter } from './flora.js'
import { coarser, scatterByDistance } from './detail.js'
import { BOAT_PIT, OLD_ROAD, RAMP, SPHINX, gizaNoise as noise, gizaTerrain, rampTop } from './giza-layout.js'
import { tombPlan } from './giza-plan.js'
import { Heap, around, awning, carvedTower, courses, loadFigures, mergeColored, paving } from './giza-parts.js'
import { buildHull } from './giza-boats.js'

// Around the great monuments: streets of flat-topped tombs, the Sphinx in his quarry, the king's ship in
// its pit, and what the builders left behind: their ramp, sledges, blocks and sheds.

const W = 12, D = 25, H = 4.6
const tint = (g, k) => { g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(k), 3)); return g }
const slab = (w, h, d, x, y, z, k = .85) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), k)

/** Sand heaped around a tomb's foot. */
function skirt(w, d, r, seed) {
  const n = 56, position = [], color = [], index = []
  for (let i = 0; i <= n; i++) {
    const t = (i % n) / n * 4, side = Math.floor(t), f = t - side, [x, z, ox, oz] = [[w / 2, (f - .5) * d, 1, 0], [(.5 - f) * w, d / 2, 0, 1], [-w / 2, (.5 - f) * d, -1, 0], [(f - .5) * w, -d / 2, 0, -1]][side], corner = Math.max(0, 1 - Math.min(f, 1 - f) * 9), k = noise(i % n / 4 + seed * 9, seed * 3.7), up = .3 + 1.0 * k, far = 1.3 + 3.2 * k
    // corners fan out so that the skirt closes around them
    const bend = f < .5 ? -1 : 1, dx = ox + (side % 2 ? (side === 1 ? -bend : bend) : 0) * corner * .7, dz = oz + (side % 2 ? 0 : (side === 0 ? bend : -bend)) * corner * .7
    for (const [q, h] of [[-.06, up], [.3, up * .55], [.65, up * .2], [1, -.35]]) { position.push(x + dx * far * q, .5 + h, z + dz * far * q); color.push(1, 0, 0) }
    if (i) { const a = (i - 1) * 4, b = i * 4; for (let k = 0; k < 3; k++) index.push(a + k, b + k, a + k + 1, b + k, b + k + 1, a + k + 1) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  if (g.attributes.normal.getY(1) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]]; g.computeVertexNormals() } return g
}

/** One of three tombs: whole, with an open chapel, or with its roof fallen in. */
function tombKit(kind) {
  const r = randomFrom(kind * 31 + 7), parts = [], low = []
  const ruin = kind === 2 ? u => H * (.62 + .5 * noise(u / 5 + 3, 9)) : null
  parts.push(courses(around(W, D, H), { r, course: .62 + kind * .1, width: 1.7, lean: .13, ruin }))
  const top = H - (kind === 2 ? 1.7 : .24), bw = W - H * .26, bd = D - H * .26
  parts.push(slab(bw - .5, .5, bd - .5, 0, top - .25, 0, .8), slab(W - 1.4, H - (kind === 2 ? 2 : .5), D - 1.4, 0, H / 2 - (kind === 2 ? 1 : .25), 0, .45))
  if (kind !== 2) for (const [w, d, x, z] of [[bw, .7, 0, bd / 2 - .35], [bw, .7, 0, -bd / 2 + .35], [.7, bd, bw / 2 - .35, 0], [.7, bd, -bw / 2 + .35, 0]]) parts.push(slab(w, .34, d, x, H + .02, z, .95))
  // the east front: two false doors in shallow niches, an offering slab before each
  for (const z of [-D * .3, D * .27]) { const x = W / 2 - .12; parts.push(slab(.5, 2.7, .34, x + .1, 1.6, z - .85, .95), slab(.5, 2.7, .34, x + .1, 1.6, z + .85, .95), slab(.55, .4, 2.1, x + .08, 3.0, z, 1), slab(.3, 2.6, 1.4, x - .1, 1.6, z, .32), slab(.5, 2.4, .22, x - .06, 1.4, z, .75), slab(1.3, .3, 1.8, x + 1.1, .6, z, .9)) }
  if (kind === 1) { parts.push(courses(around(4.4, 5.4, 2.7, W / 2 + 1.6, 1.2), { r, course: .56, width: 1.3, lean: .06 }), slab(4.3, .34, 5.3, W / 2 + 1.6, 2.9, 1.2, .95), slab(.2, 2.0, 1.1, W / 2 + 3.76, 1.4, 1.2, .1), slab(.3, .35, 1.7, W / 2 + 3.8, 2.5, 1.2, 1)) }
  for (let i = 0; i < 2 + kind; i++) { const x = (r() - .5) * W * .5, z = (r() - .5) * D * .7; parts.push(...[[1.9, .3, 0, .8], [1.9, .3, 0, -.8], [.3, 1.9, .8, 0], [.3, 1.9, -.8, 0]].map(([w, d, a, b]) => slab(w, .5, d, x + a, top + .2, z + b, .9)), slab(1.4, .1, 1.4, x, top + .06, z, .16)) }
  if (kind === 2) for (let i = 0; i < 26; i++) { const s = .4 + r() * .9; parts.push(slab(s * 1.5, s, s, 0, 0, 0, .7 + r() * .3).rotateX(r()).rotateY(r() * 6).translate((r() - .5) * (W + 3), i % 2 ? top + .2 : .8, (r() - .5) * (D + 3))) }
  // from further off: battered box, dark niches, roof
  const body = carvedTower(W, D, W - H * .26, D - H * .26, H - (kind === 2 ? 1.1 : 0)); low.push(tint(body, .82), slab(bw - 1.4, .06, bd - 1.4, 0, H + .05 - (kind === 2 ? 1.1 : 0), 0, .7)); for (const z of [-D * .3, D * .27]) low.push(slab(.3, 2.5, 1.3, W / 2 - .2, 1.6, z, .35)); if (kind === 1) low.push(slab(4.4, 3, 5.4, W / 2 + 1.6, 1.5, 1.2))
  return { near: mergeColored(parts), far: mergeColored(low), skirt: skirt(W, D, r, kind + 1) }
}

/** Living rock cut upright, in the soft and hard beds the plateau is made of. points: the foot, walked with the open air on the left. */
function rockFace(points, foot, topAt) {
  const pos = [], index = [], cols = [], rows = 12
  for (let i = 1; i < points.length; i++) { const [ax, az] = points[i - 1], [bx, bz] = points[i], long = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(long / 1.3)); for (let k = i > 1 ? 1 : 0; k <= n; k++) cols.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n, (bz - az) / long, -(bx - ax) / long, i]) }
  cols.forEach(([x, z, nx, nz], i) => {
    const top = topAt(x - nx * 2.4, z - nz * 2.4), beds = v => .55 * Math.abs(Math.sin(v * 2.7 + noise(x / 14, z / 14) * 3)) ** .6 + .8 * noise(v * 1.3 + 7, (x + z) / 8) + .5 * noise((x - z) / 2.3, v * 2)
    for (let k = 0; k <= rows; k++) { const v = k / rows, y = foot + (top - foot) * v, inn = beds(y) - .9 + v * .7 + (k === rows ? 2.2 : 0); pos.push(x - nx * inn, k === rows ? top - .2 : y, z - nz * inn); if (i && k) { const q = i * (rows + 1) + k; index.push(q - rows - 2, q - 1, q - rows - 1, q - 1, q, q - rows - 1) } }
  })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); const flat = g.toNonIndexed(); flat.computeVertexNormals()
  return flat
}

export function createTombs(group, mats, { low = false, reach = 1 } = {}) {
  const heap = new Heap(), r = randomFrom(404), far = [], S = SPHINX, B = BOAT_PIT, put = (g, m, name) => { const mesh = new THREE.Mesh(g, m); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh }
  // ---- tombs
  for (let kind = 0; kind < 3; kind++) {
    const kit = tombKit(kind), rows = tombPlan().filter(t => t.kind === kind).map(t => [t.x, t.y, t.z, t.w / W, t.h / H, t.d / D])
    far.push(scatterByDistance(group, [{ geometry: kit.near, within: 150 * reach }, { geometry: kit.far }], mats.tombStone, rows, { name: 'Tombs' }))
    far.push(scatterByDistance(group, [{ geometry: kit.skirt, within: 260 * reach + 60 }], mats.drift, rows.map(([x, y, z, a, , c]) => [x, y, z, a, 1, c]), { name: 'Sand at the tombs', shadow: false }))
  }

  // ---- the Sphinx in his quarry
  const floor = new Masonry(178), wall = new Masonry(179)
  paving(floor, { x0: S.left, x1: S.right, z0: S.back, z1: S.front, size: 2.6, top: () => S.top + .02 })
  put(rockFace([[S.right + 1, S.back], [S.left, S.back], [S.left, S.front], [S.right + 1, S.front]], S.top - .4, (x, z) => gizaTerrain(x, z)), mats.cliff, 'Quarry walls')
  floor.wall({ x: 282, y: -2, z: 128, nx: 1, nz: 0, length: 52, height: 3.8, course: .9, depth: 1.4 })
  for (const s of [-1, 1]) for (const [x, n] of [[279, 1], [275, -1]]) wall.wall({ x, y: 1.6, z: 128 + s * 18, nx: n, nz: 0, length: 14, height: 4, course: .95, depth: 2.6 })
  heap.add(mats.carvedGranite, carvedTower(.8, 2.7, .8, 2.7, 3.6, 6).translate(253.6, 1.8, 128)).add(mats.granite, new THREE.CylinderGeometry(1.35, 1.35, .8, 32, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(253.6, 5.4, 128))
  for (const s of [-1, 1]) heap.box(mats.temple, 1.5, 3.2, .8, 254, 3.4, 128 + s * 1.9)
  heap.box(mats.granite, 3.4, .5, 2.4, 259, S.top + .2, 128)

  // ---- the king's ship in its pit
  const pit = new Masonry(191), mid = (B.x0 + B.x1) / 2, deep = -B.floor
  for (const [z, n] of [[B.z0, 1], [B.z1, -1]]) pit.wall({ x: mid, y: B.floor, z, nx: 0, nz: n, length: B.x1 - B.x0, height: deep + .3, course: 1.15, width: 2.2, depth: 1.6, rough: .06 })
  for (const [x, n] of [[B.x0, 1], [B.x1, -1]]) pit.wall({ x, y: B.floor, z: 145, nx: n, nz: 0, length: B.z1 - B.z0, height: deep + .3, course: 1.15, width: 2.2, depth: 1.6, rough: .06 })
  for (let i = 0; i < 4; i++) heap.box(mats.temple, 2.3, 1.4, 17.2, B.x0 + .3 + i * 2.42, .4, 145 + (i % 2) * .3, (i - 1.5) * .008)
  for (const [x, z, a, t] of [[24, 156.6, .1, 0], [36, 157.4, 1.62, .06], [52, 156.4, -.2, 0], [47, 133.4, .3, 0]]) heap.add(mats.temple, new THREE.BoxGeometry(9, 1.2, 2.3).rotateZ(t).rotateY(a).translate(x, gizaTerrain(x, z) + .5, z))
  const ship = buildHull({ long: 36, beam: 2.7, rise: 4.6, posts: true }), sy = B.floor + 1.7
  const at = g => g.rotateY(Math.PI / 2).translate(37, sy, 145)
  heap.add(mats.cedarWood, at(ship.hull), at(ship.deck), at(ship.rails), at(ship.posts)); for (let i = 0; i < 6; i++) heap.box(mats.cedarWood, .5, 1.6, 4.4, 28 + i * 3.6, B.floor + .8, 145)
  for (const s of [-1, 1]) { heap.box(mats.cedarWood, 9, 2.3, .1, 32, sy + 3.5, 145 + s * 1.5); for (let i = 0; i < 5; i++) heap.pole(mats.cedarWood, [27.6 + i * 2.2, sy + 1.6, 145 + s * 1.6], [27.6 + i * 2.2, sy + 4.9, 145 + s * 1.6], .1, .08); for (let i = 0; i < 5; i++) heap.pole(mats.cedarWood, [40 + i * 1.7, sy + 1.9, 145 + s * 1.2], [36 + i * 1.7, sy + .9, 145 + s * 5.0], .07, .07, 5) }
  heap.box(mats.cedarWood, 9.8, .2, 3.8, 32, sy + 4.9, 145)

  // ---- the builders' ramp: brick casing with rubble between
  const { x, half, z0, z1, top } = RAMP, brick = new Masonry(206), long = z0 - z1, bed = new THREE.PlaneGeometry(half * 2 - .8, long, 10, 44).rotateX(-Math.PI / 2), q = bed.attributes.position, paint = new Float32Array(q.count * 3)
  for (let i = 0; i < q.count; i++) { const Z = q.getZ(i) + (z0 + z1) / 2, X = q.getX(i); q.setXYZ(i, X + x, rampTop(Z) - .05 + (noise(X * .8, Z * .3) - .5) * .22, Z); paint.set([1, .35, 0], i * 3) } bed.setAttribute('color', new THREE.BufferAttribute(paint, 3)); bed.computeVertexNormals(); put(bed, mats.drift, 'Ramp bed')
  for (const s of [-1, 1]) brick.wall({ x: x + s * half, y: -.8, z: (z0 + z1) / 2, nx: s, nz: 0, length: long, height: top + .8, course: .62, width: 1.5, depth: 1.1, rough: .12, batter: .04, missing: .02, ruin: u => { const t = .5 + s * u / long; return .9 + top * t + .5 * noise(u / 3, s + 4) - (noise(u / 11, s * 3 + 9) > .66 ? 1.4 : 0) } })
  for (let i = 0; i < 17; i++) heap.pole(mats.cedarWood, [x - half + .6, rampTop(z0 - 6 - i * 6) + .08, z0 - 6 - i * 6], [x + half - .6, rampTop(z0 - 6 - i * 6) + .08, z0 - 6 - i * 6], .14, .12, 6)

  // ---- sledges, blocks and sheds at its foot
  const block = (X, Z, w, h, d, yaw, up = 0) => heap.add(mats.temple, new THREE.BoxGeometry(w, h, d, 2, 2, 2).rotateY(yaw).translate(X, gizaTerrain(X, Z) + h / 2 - .08 + up, Z))
  const sledge = (X, Y, Z, yaw, tilt = 0) => { const set = (g) => g.rotateX(tilt).rotateY(yaw).translate(X, Y, Z); for (const s of [-1, 1]) heap.add(mats.cedarWood, set(new THREE.BoxGeometry(.3, .34, 4.6).translate(s * .8, .2, 0)), set(new THREE.BoxGeometry(.3, .34, 1).rotateX(.5).translate(s * .8, .42, -2.6))); for (let i = 0; i < 4; i++) heap.add(mats.cedarWood, set(new THREE.BoxGeometry(2, .18, .3).translate(0, .42, -1.7 + i * 1.15))); heap.add(mats.temple, set(new THREE.BoxGeometry(1.9, 1.4, 2.6).translate(0, 1.2, .1))) }
  const incline = Math.atan(top / long); sledge(x + 1.6, rampTop(150) + .1, 150, .04, incline); sledge(x - 1.8, rampTop(181) + .1, 181, -.05, incline); sledge(-80, gizaTerrain(-80, 222) - .02, 222, .7); sledge(-52, gizaTerrain(-52, 226), 226, -.5)
  for (let i = 0; i < 46; i++) { const X = -98 + (i % 9) * 3.6 + r() * .8, Z = 222 + Math.floor(i / 9) * 3.4 + r() * .8; if (r() < .25) continue; block(X, Z, 1.9 + r() * .7, 1.2 + r() * .4, 1.5 + r() * .4, (r() - .5) * .3); if (r() < .3) block(X + r() * .3, Z, 1.8, 1.2, 1.5, (r() - .5) * .5, 1.35) }
  for (const [X, Z] of [[-40, 216], [-34, 229], [-46, 238]]) { const y = gizaTerrain(X, Z); for (const a of [-3.2, 3.2]) for (const b of [-2.2, 2.2]) heap.pole(mats.cedarWood, [X + a, y - .3, Z + b], [X + a, y + 3, Z + b], .1, .08); heap.add(mats.reedMat, awning(7.4, 5.4, .3).translate(X, y + 3.05, Z)); for (let i = 0; i < 5; i++) heap.box(mats.cedarWood, 4.8, .22, .3, X, y + .12 + (i > 2 ? .24 : 0), Z - 1 + (i % 3) * .42, .05 * i); heap.add(mats.temple, new THREE.CylinderGeometry(.7, .75, 2, 18).rotateZ(Math.PI / 2).rotateY(r()).translate(X + 1, y + .7, Z + 1.2)) }

  // ---- Khafre's causeway, half drowned in sand
  const road = [], L = Math.hypot(OLD_ROAD.bx - OLD_ROAD.ax, OLD_ROAD.bz - OLD_ROAD.az), ux = (OLD_ROAD.bx - OLD_ROAD.ax) / L, uz = (OLD_ROAD.bz - OLD_ROAD.az) / L
  for (let t = 4; t < L; t += 2.3) for (const s of [-1, 1]) for (let k = 0; k < 2; k++) if (r() < (k ? .3 : .82)) { const X = OLD_ROAD.ax + ux * t - uz * s * 5, Z = OLD_ROAD.az + uz * t + ux * s * 5; road.push([X + (r() - .5) * .3, gizaTerrain(X, Z) + .05 + k * .9, Z + (r() - .5) * .3, 2.1, .95 + r() * .2, 1.3, -Math.atan2(uz, ux) + (r() - .5) * .16, (r() - .5) * .08, (r() - .5) * .08]) }
  for (let t = 3; t < L; t += 2.6) for (let k = -1; k <= 1; k++) if (r() < .6) { const X = OLD_ROAD.ax + ux * t - uz * k * 2.7, Z = OLD_ROAD.az + uz * t + ux * k * 2.7; road.push([X, gizaTerrain(X, Z) - .16, Z, 2.4, .4, 2.5, -Math.atan2(uz, ux), (r() - .5) * .05, (r() - .5) * .05]) }
  group.add(scatter(new THREE.BoxGeometry(1, 1, 1), mats.rubble, road, { name: 'Old causeway' }))

  heap.flush(group, 'Builders and ship'); group.add(floor.mesh(mats.paving, { name: 'Quarry floor', shadow: false }), wall.mesh(mats.tombs, { name: 'Quarry gate' }), pit.mesh(mats.pale, { name: 'Boat pit' }), brick.mesh(mats.mudbrick, { name: 'Ramp walls' }))
  let disposed = false
  const ready = loadFigures('sphinx', 1).then(found => {
    const fine = mergeColored(Object.values(found)); if (disposed) { fine.dispose(); return }
    const sphinx = scatterByDistance(group, [{ geometry: fine, within: 170 * reach }, { geometry: coarser(fine, 90) }], mats.sphinx, [[S.x, S.top, S.z, 1, 1, 1]], { name: 'Sphinx' }); far.push(sphinx)
  }).catch(error => console.warn('The Sphinx could not load.', error))
  return { ready, update(eye) { for (const f of far) f.update(eye) }, dispose() { disposed = true } }
}
