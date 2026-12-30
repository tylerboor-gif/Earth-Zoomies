import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave } from './town-kit.js'
import { coarser, detailReach, scatterByDistance } from './detail.js'
import { scatter } from './flora.js'
import { createFlame } from './pharos-fire.js'
import { box, columnShade, lathe, merge, palmette, plain, shade } from './olympia-temple.js'
import { BOWLS, COURT, KINGS, TOMB, betweenColumns, ledgeFigures, pathLions, pyramidStep, roofLions, tombColumns } from './mausoleum-layout.js'

// The tomb of Mausolos: three tiers crowded with statues, thirty-six Ionic columns, a pyramid of
// twenty-four steps, and the king's chariot on top. Inside, his burial chamber opens upwards into
// a tall hall under the hollow pyramid.

const TAU = Math.PI * 2, C = COURT.y
const V = (...p) => new THREE.Vector3(...p)

/** Every sculpted figure in one file: { name: mesh }. */
function loadFigures() {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
  return loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/mausoleum-figures.glb`).then(({ scene }) => {
    const found = {}; scene.updateMatrixWorld(true)
    // the file packs positions into a unit cube; put them back into metres, since the figures are drawn as instances
    scene.traverse(n => {
      if (!n.isMesh) return
      for (const name of ['position', 'normal', 'color']) { const a = n.geometry.attributes[name]; if (!a) continue; const flat = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) flat[i * a.itemSize + k] = name === 'color' ? .46 + .54 * a.getComponent(i, k) : a.getComponent(i, k); n.geometry.setAttribute(name, new THREE.BufferAttribute(flat, a.itemSize)) }
      n.geometry.applyMatrix4(n.matrixWorld); found[n.name] = n
    })
    return found
  })
}

/** Ionic column on y = 0: moulded base, deep flutes with flat ridges, and a capital with two scrolls in front and behind. */
export function ionicColumn(radius, height, { flutes = 24, across = 4, drums = 7, curl = 40 } = {}) {
  const v = [], index = [], around = flutes * across, foot = radius * 1.05, neck = height - radius * 1.15, rows = []
  for (const [t, out] of [[0, 1.42], [.10, 1.46], [.20, 1.46], [.30, 1.40], [.36, 1.26], [.46, 1.17], [.56, 1.20], [.62, 1.30], [.74, 1.34], [.86, 1.28], [.92, 1.10], [1, 1.03]]) rows.push([foot * t, out, 1])
  rows.push([foot + radius * .16, 1, .2])
  for (let i = 0; i <= drums; i++) { const y = foot + radius * .3 + (neck - foot - radius * .55) * i / drums; if (i && i < drums) rows.push([y - .02, 1, 0], [y, .992, 0], [y + .02, 1, 0]); else rows.push([y, 1, 0]) }
  rows.push([neck - radius * .14, 1, .4], [neck - radius * .05, 1.02, 1], [neck, 1.08, 1], [neck + radius * .10, 1.22, 1], [neck + radius * .22, 1.32, 1], [neck + radius * .34, 1.26, 1])
  rows.forEach(([y, out, smooth], i) => {
    const t = Math.max(0, Math.min(1, (y - foot) / (neck - foot))), r = radius * (1 - .15 * t + .02 * Math.sin(t * Math.PI)) * out
    for (let j = 0; j <= around; j++) {
      const u = (j % across) / across, hollow = Math.sin(u * Math.PI) ** .6 * .085 * (1 - smooth), k = r * (1 - hollow), a = j / around * TAU
      v.push(Math.cos(a) * k, y, Math.sin(a) * k)
      if (i && j) { const q = i * (around + 1) + j; index.push(q - around - 2, q - 1, q, q - around - 2, q, q - around - 1) }
    }
  })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index); g.computeVertexNormals()
  const parts = [plain(g)], R = radius * .86, top = neck + radius * .30, add = o => parts.push(plain(o))
  // scrolls: a drum along z on each side with a spiral ridge on both faces, joined by a sagging band
  for (const s of [-1, 1]) {
    const x = s * R * 1.13, y = top + radius * .02, roll = radius * .50
    add(new THREE.CylinderGeometry(roll * .82, roll * .82, R * 2.05, 20, 4).rotateX(Math.PI / 2).translate(x, y, 0))
    for (const f of [-1, 1]) {
      const line = []; for (let i = 0; i <= 30; i++) { const a = i / 30 * TAU * 1.9, q = roll * (1 - .80 * i / 30); line.push(V(x + s * Math.sin(a) * q, y + Math.cos(a) * q, f * R * 1.06)) }
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), curl, radius * .045, curl > 30 ? 5 : 3)); add(new THREE.SphereGeometry(radius * .10, 10, 8).translate(x, y, f * R * 1.06))
    }
  }
  add(box(R * 2.3, radius * .36, R * 1.98, 0, top + radius * .34, 0)); add(box(R * 2.75, radius * .16, R * 2.45, 0, height - radius * .24, 0)); add(box(R * 2.9, radius * .16, R * 2.6, 0, height - radius * .08, 0))
  return mergeGeometries(parts)
}

/** A flower of eight petals in a ring, beaten from gold sheet, facing +z. */
function rosette(size) {
  const s = new THREE.Shape(); for (let i = 0; i <= 96; i++) { const a = i / 96 * TAU, q = .34 + .44 * Math.abs(Math.cos(a * 4)) ** .45; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q) }
  return merge([new THREE.ExtrudeGeometry(s, { depth: .06, bevelEnabled: true, bevelSize: .03, bevelThickness: .04, bevelSegments: 1 }), new THREE.SphereGeometry(.2, 12, 8).scale(1, 1, .7).translate(0, 0, .1), new THREE.TorusGeometry(.96, .05, 6, 40).translate(0, 0, .04)]).scale(size, size, size)
}

const crowd = (group, source, material, rows, name, { scale = 1, shadow = true } = {}) => {
  if (!source || !rows.length) return
  const mesh = scatter(source.geometry, material, rows.map(([x, y, z, s, yaw = 0]) => [x, y, z, s * scale, s * scale, s * scale, yaw]), { name, shadow })
  group.add(mesh); return mesh
}

export function createTomb(scene, mats, { quality = 'balanced' } = {}) {
  const low = quality === 'low' || quality === 0, reach = detailReach(quality), byDistance = []
  // sculpture that is plainer from afar: `within` metres on high, then `cells` points along its longest side
  const gathering = (group, source, material, rows, name, { within, cells, shadow = true }) => {
    if (!source || !rows.length) return
    source.plain ??= coarser(source.geometry, cells)
    byDistance.push(scatterByDistance(group, [{ geometry: source.geometry, within: within * reach }, { geometry: source.plain }], material, rows.map(([x, y, z, s, yaw = 0]) => [x, y, z, s, s, s, yaw]), { name, shadow }))
  }
  const { steps, tiers, floor, column, beam, cella, pyramid, vault, car, door, chamber, shaft } = TOMB, r = randomFrom(353)
  const outside = new THREE.Group(), inside = new THREE.Group(); outside.name = 'Mausoleum'; inside.name = 'Burial chamber and hall'; scene.add(outside, inside)
  const put = (group, geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m }
  const stone = new Masonry(701), dark = new Masonry(702), ground = new Masonry(703), room = new Masonry(704), roof = new Masonry(705), polished = new Masonry(706)
  const cores = [], white = [], blue = [], red = [], gilt = [], inner = [], innerBlue = [], innerRed = [], innerGold = [], bronze = []
  /** Four sides of a rectangle: calls make(nx, nz, length, off). */
  const around = (X, Z, make) => { make(0, 1, X * 2, Z); make(0, -1, X * 2, Z); make(1, 0, Z * 2, X); make(-1, 0, Z * 2, X) }
  /** A moulding laid around a rectangle, in lengths, as it was cut. */
  const strip = (list, X, Z, y, h, out, d = out + .8, gap = 0) => around(X, Z, (nx, nz, length, off) => {
    if (gap && nz === 1) { for (const s of [-1, 1]) { const w = length / 2 + out - gap, n = Math.ceil(w / 13); for (let i = 0; i < n; i++) list.push(box(w / n, h, d, s * (gap + (i + .5) * w / n), y, off + out - d / 2)) } return }
    const w = length + out * 2, n = Math.ceil(w / 13), yaw = Math.atan2(nx, nz)
    for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * w, o = off + out - d / 2; list.push(box(w / n, h, d, nx * o + nz * u, y, nz * o - nx * u, yaw)) }
  })
  const arch = y => { const t = C + y; return t < door.spring ? door.half : t < door.spring + door.half ? Math.sqrt(door.half ** 2 - (t - door.spring) ** 2) : 0 }

  // ---- steps and tiers
  for (let i = 0; i < steps.count; i++) {
    const out = (steps.count - i) * steps.tread, X = tiers[0].halfX + out, Z = tiers[0].halfZ + out, y = C + i * steps.rise
    around(X, Z, (nx, nz, length, off) => stone.wall({ x: nx * off, y, z: nz * off, nx, nz, length, height: steps.rise, course: 2, width: 3.6, depth: steps.tread + .6, rough: .01, ...(nz === 1 ? { hole: () => door.half } : {}) }))
  }
  tiers.forEach((tier, t) => {
    const { halfX: X, halfZ: Z, from, to } = tier, tall = to - from
    around(X, Z, (nx, nz, length, off) => {
      const front = !t && nz === 1, wall = (list, y, h, extra = {}) => list.wall({ x: nx * off, y, z: nz * off, nx, nz, length, height: h, width: 3.8, depth: 1.3, rough: .006, ...(front ? { hole: h_ => arch(h_ - C) } : {}), ...extra })
      // a dark plinth course, then marble
      wall(dark, from, 1.8, { course: 1.8 }); wall(stone, from + 1.8, tall - 1.8, { course: 1.75, ...(front ? { sill: door.spring + door.half } : {}) })
    })
    strip(white, X, Z, to - .30, .60, .75, 1.9); strip(white, X, Z, to - .85, .50, .42, 1.4); strip(red, X, Z, to - 1.22, .24, .20, .9); strip(white, X, Z, from + 1.95, .36, .22, .9, t ? 0 : door.half + 1)
    if (!low) around(X, Z, (nx, nz, length, off) => { for (let u = -length / 2 + .4; u < length / 2; u += .92) white.push(box(.46, .42, .5, nx * (off + .30) + nz * u, to - 1.30 + .28, nz * (off + .30) - nx * u, Math.atan2(nx, nz))) })
    // cores: closed boxes behind the facing, open around the rooms
    const x0 = X - .7, z0 = Z - .7
    if (t < 2) { for (const s of [-1, 1]) cores.push(box(x0 - chamber.halfX - 1.4, tall - .1, z0 * 2, s * (x0 + chamber.halfX + 1.4) / 2, (from + to) / 2 - .05, 0)); cores.push(box(chamber.halfX * 2 + 3, tall - .1, z0 - chamber.halfZ - 1.4, 0, (from + to) / 2 - .05, -(z0 + chamber.halfZ + 1.4) / 2)) }
    if (t) cores.push(box(chamber.halfX * 2 + 3, tall - .1, z0 - chamber.halfZ - 1.4, 0, (from + to) / 2 - .05, (z0 + chamber.halfZ + 1.4) / 2))
    if (t === 2) for (const s of [-1, 1]) cores.push(box(x0 - chamber.halfX - 1.4, tall - .1, z0 * 2, s * (x0 + chamber.halfX + 1.4) / 2, (from + to) / 2 - .05, 0))
    // the ledge on top, up to the next tier
    const next = tiers[t + 1] ?? { halfX: column.x - 3, halfZ: column.z - 3 }
    for (const s of [-1, 1]) { pave(ground, { left: -X, right: X, back: s > 0 ? next.halfZ - .4 : -Z, front: s > 0 ? Z : .4 - next.halfZ, y: to, slab: 2.6 }); pave(ground, { left: s > 0 ? next.halfX - .4 : -X, right: s > 0 ? X : .4 - next.halfX, back: -next.halfZ, front: next.halfZ, y: to, slab: 2.6 }) }
  })

  // ---- the door, its passage and frame
  {
    const { half, spring } = door, z1 = tiers[0].halfZ, crown = spring + half
    const frame = (w, d, z) => { const s = new THREE.Shape(); s.moveTo(-half - w, C + 3); s.lineTo(-half - w, spring); s.absarc(0, spring, half + w, Math.PI, 0, true); s.lineTo(half + w, C + 3); s.lineTo(half, C + 3); s.lineTo(half, spring); s.absarc(0, spring, half, 0, Math.PI, false); s.lineTo(-half, C + 3); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 32 }).translate(0, 0, z) }
    white.push(frame(1.1, 1.0, z1 - .5), frame(.6, 1.35, z1 - .5)); gilt.push(frame(.16, 1.45, z1 - .5))
    // threshold steps cut through the base
    for (const s of [-1, 1]) stone.wall({ x: s * half, y: C, z: z1 + 2.5, nx: -s, nz: 0, length: 6.4, height: 3, course: 1, width: 3, depth: 1, rough: .01 })
    const shell = new THREE.Shape([[-half - 1.3, C + .2], [half + 1.3, C + .2], [half + 1.3, crown + 1.3], [-half - 1.3, crown + 1.3]].map(p => new THREE.Vector2(...p))), hole = new THREE.Path()
    hole.moveTo(-half, C + .4); hole.lineTo(-half, spring); hole.absarc(0, spring, half, Math.PI, 0, true); hole.lineTo(half, C + .4); hole.closePath(); shell.holes.push(hole)
    const run = z1 - chamber.halfZ - .4, tube = new THREE.ExtrudeGeometry(shell, { depth: run, bevelEnabled: false, curveSegments: 28 }).translate(0, 0, chamber.halfZ - .2); inner.push(tube)
    for (let z = chamber.halfZ + 3; z < z1 - 3; z += 6.2) { const rib = new THREE.TorusGeometry(half - .10, .22, 6, 30, Math.PI).translate(0, spring, z); innerGold.push(rib); for (const s of [-1, 1]) inner.push(box(.5, spring - C - .4, 1.1, s * (half - .2), (spring + C + .4) / 2, z), box(.7, .4, 1.4, s * (half - .25), spring - .2, z)) }
    pave(polished, { left: -half, right: half, back: chamber.halfZ - 1, front: z1 + 5.2, y: chamber.floor, slab: 2.4 })
    // bronze leaves folded back against the passage walls
    for (const s of [-1, 1]) { bronze.push(box(.34, spring - C - .8, 4.4, s * (half - .32), (spring + C + .8) / 2, z1 - 3.4)); for (let k = 0; k < 4; k++) for (const e of [-1, 1]) gilt.push(new THREE.SphereGeometry(.22, 10, 8).scale(.5, 1, 1).translate(s * (half - .52), C + 2.2 + k * 1.9, z1 - 3.4 + e * 1.3)) }
  }

  // ---- burial chamber
  {
    const { halfX: X, halfZ: Z, floor: y, top } = chamber, tall = top - y
    around(X, Z, (nx, nz, length, off) => {
      const south = nz === 1
      room.wall({ x: nx * off, y, z: nz * off, nx: -nx, nz: -nz, length, height: tall, course: 1.9, width: 3.6, depth: 1.2, rough: .008, ...(south ? { hole: h => arch(h - C), sill: door.spring + door.half } : {}) })
      const yaw = Math.atan2(nx, nz), n = Math.round(length / 5.8), at = (u, o) => [nx * (off - o) + nz * u, nz * (off - o) - nx * u]
      for (let i = 0; i <= n; i++) { const u = (i / n - .5) * (length - 1.4); if (south && Math.abs(u) < door.half + 1) continue; const [px, pz] = at(u, .35); inner.push(box(1.1, tall - 6, .7, px, y + (tall - 6) / 2, pz, yaw), box(1.5, .5, 1, px, y + tall - 6.2, pz, yaw), box(1.5, .8, 1, px, y + .4, pz, yaw)); innerGold.push(box(1.56, .14, 1.06, px, y + tall - 6.6, pz, yaw)) }
      // painted plaster between the pilasters: a dark red field framed in gold over a blue foot
      for (let i = 0; i < n; i++) {
        const w = (length - 1.4) / n, u = ((i + .5) / n - .5) * (length - 1.4); if (south && Math.abs(u) < door.half + 3) continue
        const [px, pz] = at(u, .12), [gx, gz] = at(u, .16); innerRed.push(box(w - 1.7, tall - 13.5, .2, px, y + 4.6 + (tall - 13.5) / 2, pz, yaw)); innerBlue.push(box(w - 1.7, 2.6, .2, px, y + 2.3, pz, yaw))
        for (const e of [0, 1]) innerGold.push(box(w - 1.6, .12, .2, gx, y + 4.6 + e * (tall - 13.5), gz, yaw))
        for (const e of [-1, 1]) { const [ex, ez] = at(u + e * (w - 1.7) / 2, .16); innerGold.push(box(.10, tall - 13.5, .2, ex, y + 4.6 + (tall - 13.5) / 2, ez, yaw)) }
        for (let k = 0; k < 3; k++) innerGold.push(rosette(.8).rotateY(Math.atan2(-nx, -nz)).translate(gx, y + 7.2 + k * 5.4, gz))
      }
      const [bx, bz] = at(0, .25); innerBlue.push(box(length, 2.6, .5, bx, y + tall - 4.5, bz, yaw)); innerGold.push(box(length, .18, .62, bx, y + tall - 5.9, bz, yaw), box(length, .18, .62, bx, y + tall - 3.1, bz, yaw))
      for (let i = 0; i < Math.round(length / 2.4); i++) { const [px, pz] = at((i + .5) * 2.4 - Math.round(length / 2.4) * 1.2, .52); innerGold.push(palmette(1.5).rotateY(Math.atan2(-nx, -nz)).translate(px, y + tall - 5.5, pz)) }
      inner.push(box(length, 1.1, 1.1, ...((p) => [p[0], y + tall - 2.5, p[1]])(at(0, .5)), yaw), box(length, .9, 1.9, ...((p) => [p[0], y + tall - 1.5, p[1]])(at(0, .9)), yaw))
    })
    pave(polished, { left: -X, right: X, back: -Z, front: Z, y, slab: 2.8 })
    // ceiling with an open square in the middle, and gilded stars on blue
    const h = shaft.half
    for (const s of [-1, 1]) { innerBlue.push(box(X - h, .5, Z * 2, s * (X + h) / 2, top - .3, 0), box(h * 2, .5, Z - h, 0, top - .3, s * (Z + h) / 2)); inner.push(box(1, 1.6, h * 2 + 2, s * (h + .5), top - .6, 0), box(h * 2 + 2, 1.6, 1, 0, top - .6, s * (h + .5))); innerGold.push(box(.14, .3, h * 2, s * (h - .05), top - .8, 0), box(h * 2, .3, .14, 0, top - .8, s * (h - .05))) }
    for (let x = -X + 1.6; x < X; x += 2.1) for (let z = -Z + 1.4; z < Z; z += 2.1) if (Math.abs(x) > h + 1.4 || Math.abs(z) > h + 1.4) innerGold.push(new THREE.OctahedronGeometry(.34).scale(1, .3, 1).rotateY(x * 3 + z).translate(x, top - .58, z))
    // walls of the shaft up to the hall's floor
    around(h, h, (nx, nz, length, off) => room.wall({ x: nx * off, y: top - .4, z: nz * off, nx: -nx, nz: -nz, length, height: floor - top + .3, course: 1.7, width: 3.2, depth: 1, rough: .008 }))
    // a pair of steps, the king's couch-shaped sarcophagus of alabaster, a gold pall over the lid
    for (let i = 0; i < 2; i++) inner.push(box(9.6 - i * 1.3, .5, 14 - i * 1.3, 0, y + .25 + i * .5, -8))
    const a = []; a.push(box(5.4, 3.2, 9.6, 0, y + 2.9, -8), box(6, .5, 10.2, 0, y + 1.25, -8), box(6.1, .5, 10.3, 0, y + 4.6, -8))
    const lid = new THREE.ExtrudeGeometry(new THREE.Shape([[-3.1, 0], [3.1, 0], [0, 1.7]].map(p => new THREE.Vector2(...p))), { depth: 10.4, bevelEnabled: false }).translate(0, y + 4.85, -13.2); a.push(lid)
    put(inside, merge(a), mats.alabaster, 'Sarcophagus')
    for (const s of [-1, 1]) {
      for (let i = 0; i < 9; i++) innerGold.push(new THREE.SphereGeometry(.26, 12, 8).scale(.5, 1, 1).translate(s * 2.74, y + 4.0, -12.2 + i * 1.05), palmette(1.15).rotateY(s * Math.PI / 2).translate(s * 2.74, y + 2.0, -12.2 + i * 1.05))
      innerGold.push(box(.1, .14, 9.7, s * 2.74, y + 3.5, -8), box(.1, .14, 9.7, s * 2.74, y + 1.7, -8))
      for (const e of [-1, 1]) innerGold.push(palmette(1.3).rotateY(Math.PI / 2 * 0).translate(s * 2.9, y + 4.85, -8 + e * 5.1))
    }
    innerGold.push(palmette(1.5).translate(0, y + 6.35, -2.7), palmette(1.5).translate(0, y + 6.35, -13.3))
    // the ends carry a round shield between two wreaths
    for (const e of [-1, 1]) for (const [q, w] of [[.95, .12], [.62, .07], [.30, .16]]) innerGold.push(new THREE.TorusGeometry(q, w, 8, 36).translate(0, y + 2.9, -8 + e * 4.82))
    // grave goods: jars, bowls, chests and shields along the walls
    const jar = lathe([[0, 0], [.42, 0], [.36, .16], [.62, .7], [.92, 1.5], [.88, 2.1], [.45, 2.6], [.36, 3.0], [.6, 3.3], [.5, 3.3], [.2, 2.9]], 24), cup = lathe([[0, 0], [.5, .02], [.2, .3], [.18, .6], [.8, 1.0], [1.05, 1.6], [.95, 1.6], [.6, 1.15], [0, 1]], 24), disc = lathe([[0, .52], [.5, .46], [.98, .28], [1.2, .1], [1.24, .16], [1.42, .14], [1.44, .02], [1.2, 0]], 30).rotateX(Math.PI / 2)
    const jars = [], cups = [], discs = [], chests = []
    for (const s of [-1, 1]) for (let i = 0; i < 15; i++) {
      const z = -15.6 + i * 2.1, x = s * (12.6 - r() * .7); if (Math.abs(Math.abs(z) - 12) < 1.6) continue
      const k = i % 5; k < 2 ? jars.push([x, y, z, .8 + r() * .6, .8 + r() * .5, .8 + r() * .6, r() * TAU]) : k === 2 ? chests.push([x, z, r() * .3]) : k === 3 ? cups.push([x, y, z, 1 + r() * .4, 1 + r() * .4, 1 + r() * .4, 0]) : discs.push([s * 13.1, y + 1.4, z, 1, 1, 1, -s * Math.PI / 2, 0, 0])
    }
    for (const [x, z, a_] of chests) { bronze.push(box(1.8, 1.3, 2.4, x, y + .75, z, a_)); innerGold.push(box(1.9, .2, 2.5, x, y + 1.45, z, a_), box(1.86, .16, 2.46, x, y + .25, z, a_)); for (let i = 0; i < 16; i++) innerGold.push(new THREE.CylinderGeometry(.16, .16, .05, 10).rotateX(r()).translate(x + (r() - .5) * 1.6, y + 1.58 + r() * .16, z + (r() - .5) * 2)) }
    inside.add(scatter(jar, mats.gilt, jars, { name: 'Golden jars' }), scatter(cup, mats.gilt, cups, { name: 'Golden cups' }), scatter(disc, mats.gilt, discs, { name: 'Shields' }))
  }

  // ---- colonnade
  const X = column.x + beam.half, Z = column.z + beam.half, tallC = column.top - floor
  strip(white, X + .9, Z + .9, floor - .5, 1, 0, 3.2)
  for (const s of [-1, 1]) { pave(polished, { left: -X - .9, right: X + .9, back: s > 0 ? cella.halfZ - 1 : -Z - .9, front: s > 0 ? Z + .9 : 1 - cella.halfZ, y: floor, slab: 2.6 }); pave(polished, { left: s > 0 ? cella.halfX - 1 : -X - .9, right: s > 0 ? X + .9 : 1 - cella.halfX, back: 1 - cella.halfZ, front: cella.halfZ - 1, y: floor, slab: 2.6 }) }
  const shaftGeometry = ionicColumn(column.radius, tallC, low ? { flutes: 16, across: 3, drums: 2 } : { across: 3 })
  outside.add(scatter(shaftGeometry, mats.carved, tombColumns().map(([x, z]) => [x, floor, z, 1, 1, 1, Math.abs(x) > column.x - .1 && Math.abs(z) < column.z - .1 ? Math.PI / 2 : 0]), { name: 'Ionic columns', shadow: false }))
  shade(outside, columnShade(column.radius, tallC), tombColumns().map(([x, z]) => [x, floor, z, 1, 1, 1]))
  // entablature: beam in three bands, carved frieze on blue, teeth, cornice with lion spouts and palmettes
  for (const [i, out] of [[0, 0], [1, .10], [2, .20]]) strip(white, X - .2, Z - .2, column.top + .42 + i * .82, .80, out, 1.6)
  strip(white, X - .2, Z - .2, beam.frieze - .08, .22, .46, 1.6); strip(gilt, X - .2, Z - .2, beam.frieze - .22, .10, .40, .5); strip(blue, X - .3, Z - .3, (beam.frieze + beam.cornice) / 2, beam.cornice - beam.frieze, 0, 1.4)
  around(X - beam.half * 2, Z - beam.half * 2, (nx, nz, length, off) => stone.wall({ x: nx * off, y: column.top, z: nz * off, nx: -nx, nz: -nz, length, height: beam.top - column.top, course: 2.4, width: 7.6, depth: 1.4, rough: .004 }))
  if (!low) around(X, Z, (nx, nz, length, off) => { for (let u = -length / 2; u <= length / 2; u += .84) white.push(box(.44, .5, .6, nx * (off + .25) + nz * u, beam.cornice + .22, nz * (off + .25) - nx * u, Math.atan2(nx, nz))) })
  strip(white, X, Z, beam.cornice + .22, .5, .1, 1.6); strip(white, X, Z, beam.cornice + .70, .46, 1.0, 3); strip(white, X, Z, beam.top - .28, .60, 1.35, 3.6); strip(red, X, Z, beam.cornice + .47, .12, .9, 2)
  const finials = []; around(X, Z, (nx, nz, length, off) => { const n = Math.round(length / 2.5); for (let i = 0; i <= n; i++) { const u = (i / n - .5) * (length + 1.4); finials.push([nx * (off + 1.05) + nz * u, beam.top, nz * (off + 1.05) - nx * u, 1.35, 1.35, 1.35, Math.atan2(nx, nz)]) } })
  outside.add(scatter(palmette(1), mats.carved, finials, { name: 'Roof palmettes', shadow: false }))
  // coffered ceiling over the walk
  const stars = []
  const ceiling = (x0, x1, z0, z1) => {
    const nx = Math.max(1, Math.round((x1 - x0) / 2.53)), nz = Math.max(1, Math.round((z1 - z0) / 2.53)), dx = (x1 - x0) / nx, dz = (z1 - z0) / nz, y = column.top - .4
    blue.push(box(x1 - x0, .3, z1 - z0, (x0 + x1) / 2, y + .5, (z0 + z1) / 2))
    for (let i = 0; i <= nx; i++) white.push(box(.5, .7, z1 - z0, x0 + i * dx, y, (z0 + z1) / 2)); for (let k = 0; k <= nz; k++) white.push(box(x1 - x0, .7, .5, (x0 + x1) / 2, y + .01, z0 + k * dz))
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) stars.push([x0 + (i + .5) * dx, y + .32, z0 + (k + .5) * dz, 1, 1, 1])
  }
  const cx = column.x - 1.6, cz = column.z - 1.6
  for (const s of [-1, 1]) { ceiling(-cx, cx, s > 0 ? cella.halfZ + .9 : -cz, s > 0 ? cz : -cella.halfZ - .9); ceiling(s > 0 ? cella.halfX + .9 : -cx, s > 0 ? cx : -cella.halfX - .9, -cella.halfZ, cella.halfZ) }
  outside.add(scatter(new THREE.ConeGeometry(.42, .14, 8).rotateX(Math.PI), mats.gilt, stars, { name: 'Ceiling stars', shadow: false }))

  // ---- the hall behind the columns, with a tall door in every side
  around(cella.halfX, cella.halfZ, (nx, nz, length, off) => {
    const half = nz ? cella.door : cella.side, hole = y => (y < cella.lintel ? half : 0), high = column.top - floor
    stone.wall({ x: nx * (off + .9), y: floor, z: nz * (off + .9), nx, nz, length: length + 1.8, height: high, course: 1.7, width: 3.8, depth: 1, rough: .006, hole, sill: cella.lintel })
    room.wall({ x: nx * (off - .9), y: floor, z: nz * (off - .9), nx: -nx, nz: -nz, length: length - 1.8, height: high + .6, course: 1.7, width: 3.8, depth: 1, rough: .006, hole, sill: cella.lintel })
    const yaw = Math.atan2(nx, nz), tall = cella.lintel - floor
    for (const s of [-1, 1]) { const u = s * (half + .3); white.push(box(1.1, tall + .6, 2.5, nx * off + nz * u, floor + tall / 2, nz * off - nx * u, yaw)) }
    white.push(box(half * 2 + 3, 1.2, 2.6, nx * off, cella.lintel + .5, nz * off, yaw), box(half * 2 + 4, .5, 3.3, nx * off, cella.lintel + 1.35, nz * off, yaw))
    for (const s of [-1, 1]) for (const e of [-1, 1]) gilt.push(box(.16, tall, .10, nx * (off + e * 1.27) + nz * s * (half + .1), floor + tall / 2, nz * (off + e * 1.27) - nx * s * (half + .1), yaw))
    for (const s of [-1, 1]) { const u = s * (length / 2 - 1.6); inner.push(box(1.3, high, 1.3, nx * (off - 1.4) + nz * u, floor + high / 2, nz * (off - 1.4) - nx * u, yaw)) }
    // a painted foot around the hall
    for (const s of [-1, 1]) { const w = length / 2 - half - 3.4, u = s * (half + 1.4 + w / 2); innerRed.push(box(w, 6.2, .16, nx * (off - .95) + nz * u, floor + 4, nz * (off - .95) - nx * u, yaw)); for (const e of [0, 1]) innerGold.push(box(w, .12, .22, nx * (off - .95) + nz * u, floor + .9 + e * 6.2, nz * (off - .95) - nx * u, yaw)) }
    innerBlue.push(box(length - 1.8, 2, .3, nx * (off - .95), column.top - 2.4, nz * (off - .95), yaw)); for (const e of [-1, 1]) innerGold.push(box(length - 1.8, .16, .42, nx * (off - .95), column.top - 2.4 + e * 1.05, nz * (off - .95), yaw))
  })
  const wide = cella.halfX - .9, long = cella.halfZ - .9, h = shaft.half
  for (const s of [-1, 1]) { pave(polished, { left: -wide, right: wide, back: s > 0 ? h : -long, front: s > 0 ? long : -h, y: floor, slab: 2.6 }); pave(polished, { left: s > 0 ? h : -wide, right: s > 0 ? wide : -h, back: -h, front: h, y: floor, slab: 2.6 }) }
  // curb around the opening down to the chamber
  strip(inner, h, h, floor + .25, .5, 1, 1); strip(innerGold, h, h, floor + .53, .08, .55, .3)
  // corbelled vault: every course of stone reaches a little further in
  const courses = 20, rise = (vault.to - vault.from) / courses
  for (let i = 0; i < courses; i++) {
    const t = i / courses, x = vault.halfX * (1 - t * .86), z = vault.halfZ * (1 - t * .86), y = vault.from + i * rise
    around(x, z, (nx, nz, length, off) => room.wall({ x: nx * off, y, z: nz * off, nx: -nx, nz: -nz, length: length + .1, height: rise + .02, course: 2, width: 3.2, depth: 1.9, rough: .008 }))
    around(x, z, (nx, nz, length, off) => { inner.push(box(length + 2, .16, 1.4, nx * (off + .5), y - .02, nz * (off + .5), Math.atan2(nx, nz))); if (i % 4 === 1) innerGold.push(box(length, .12, .1, nx * (off - .02), y + .3, nz * (off - .02), Math.atan2(nx, nz))) })
  }
  innerGold.push(box(6.2, .3, 8.2, 0, vault.to - .2, 0), new THREE.SphereGeometry(1.1, 20, 14).scale(1, .5, 1).translate(0, vault.to - .4, 0))

  // ---- pyramid
  for (let i = 0; i < pyramid.steps; i++) {
    const { halfX: a, halfZ: b, y } = pyramidStep(i), next = pyramidStep(Math.min(pyramid.steps - 1, i + 1)), tread = Math.max(a - next.halfX, b - next.halfZ) + 1.1
    around(a, b, (nx, nz, length, off) => roof.wall({ x: nx * off, y, z: nz * off, nx, nz, length, height: pyramid.rise, course: 2, width: 2.9, depth: i === pyramid.steps - 1 ? 3 : tread, rough: .012 }))
  }
  const last = pyramidStep(pyramid.steps - 1); cores.push(box(last.halfX * 2 - 1, 1, last.halfZ * 2 - 1, 0, last.top - .55, 0))
  // chariot base
  white.push(box(12, .7, 17.2, 0, last.top + .35, 0)); white.push(box(11, car.y + car.base - last.top - 1, 16.2, 0, (last.top + car.y + car.base) / 2, 0), box(12.2, .6, 17.4, 0, car.y + car.base - .3, 0)); gilt.push(box(11.2, .2, 16.4, 0, car.y + car.base - .75, 0), box(11.2, .16, 16.4, 0, last.top + .85, 0))

  // ---- fire bowls
  const flames = []
  for (const [i, [x, y, z]] of BOWLS.entries()) {
    const small = lathe([[0, 0], [.3, .02], [.8, .28], [1.25, .75], [1.42, 1.2], [1.52, 1.22], [1.34, 1.24], [.9, .95], [0, .85]], 26).translate(x, y - .6, z), foot = i < 2 ? C : i < 4 ? C : i < 8 ? chamber.floor : floor
    bronze.push(small)
    if (i < 2) { white.push(box(2.6, .5, 2.6, x, foot + .25, z), box(1.9, y - foot - 1.4, 1.9, x, (y + foot) / 2 - .4, z), box(2.5, .4, 2.5, x, y - .95, z)) } else for (let k = 0; k < 3; k++) { const a = k / 3 * TAU + .5, g = new THREE.CylinderGeometry(.10, .13, y - foot, 7).translate(0, (y - foot) / 2, 0).rotateX(.16).rotateY(a); bronze.push(g.translate(x + Math.sin(a) * -.16, foot, z + Math.cos(a) * -.16)) }
    const flame = createFlame(V(x, y + .1, z), 1.35, 4.6, { steps: low ? 12 : 18 }); flame.mesh.name = 'Fire bowl'; flames.push(flame); (i < 4 ? outside : inside).add(flame.mesh)
  }
  // hanging lamps between the columns and the wall
  const lampRows = [], glow = [], wx = (cella.halfX + column.x) / 2, wz = (cella.halfZ + column.z) / 2, ly = column.top - 5
  for (const s of [-1, 1]) { for (let i = -4; i < 4; i++) lampRows.push([(i + .5) * 7.6, ly, s * wz]); for (let i = -4; i < 4; i++) if (Math.abs((i + .5) * 7.6) < cella.halfZ) lampRows.push([s * wx, ly, (i + .5) * 7.6]) }
  const lamp = merge([lathe([[0, -.5], [.35, -.42], [.62, -.1], [.66, .12], [.56, .14], [.4, 0]], 16), new THREE.CylinderGeometry(.03, .03, 4.4, 5).translate(0, 2.3, 0)])
  outside.add(scatter(lamp, mats.bowl, lampRows.map(([x, y, z]) => [x, y, z, 1, 1, 1]), { name: 'Hanging lamps', shadow: false }))
  for (const [x, y, z] of lampRows) glow.push([x, y + .3, z, 3.4, .55])

  // ---- everything built
  outside.add(stone.mesh(mats.tomb, { name: 'Tomb stonework' }), dark.mesh(mats.dark, { name: 'Blue plinths' }), ground.mesh(mats.court, { name: 'Ledges', shadow: false }), roof.mesh(mats.tomb, { name: 'Pyramid steps' }))
  inside.add(room.mesh(mats.room, { name: 'Inner walls', shadow: !low }), polished.mesh(mats.court, { name: 'Polished floors', shadow: false }))
  put(outside, merge(cores), mats.core, 'Tomb cores'); put(outside, merge(white), mats.carved, 'Cut marble'); put(outside, merge(blue), mats.blue, 'Blue paint', false); put(outside, merge(red), mats.red, 'Red paint', false); put(outside, merge(gilt), mats.gilt, 'Gilding', false)
  put(inside, merge(inner), mats.roomTrim, 'Inner mouldings'); put(inside, merge(innerBlue), mats.azure, 'Blue bands', false); put(inside, merge(innerRed), mats.crimson, 'Painted panels', false); put(inside, merge(innerGold), mats.gilt, 'Inner gilding', false); put(inside, merge(bronze), mats.bowl, 'Bronze work')

  // ---- the chariot's own metal and wood: car, pole and four wheels' worth of spokes
  {
    const s = car.scale, y0 = car.y + car.base, z0 = -3.6, gold = [], wood = []
    const wheel = x => { const at = [x, y0 + .62 * s, z0 - .1 * s], R = .62 * s; gold.push(new THREE.TorusGeometry(R - .06 * s, .055 * s, 10, 44).rotateY(Math.PI / 2).translate(...at), new THREE.CylinderGeometry(.11 * s, .13 * s, .26 * s, 16).rotateZ(Math.PI / 2).translate(...at)); for (let k = 0; k < 8; k++) gold.push(new THREE.CylinderGeometry(.022 * s, .034 * s, R - .1 * s, 8).translate(0, (R - .1 * s) / 2, 0).rotateX(k / 8 * TAU).translate(...at)) }
    for (const e of [-1, 1]) wheel(e * .84 * s)
    wood.push(new THREE.CylinderGeometry(.05 * s, .05 * s, 1.9 * s, 10).rotateZ(Math.PI / 2).translate(0, y0 + .62 * s, z0 - .1 * s), box(1.3 * s, .09 * s, 1.0 * s, 0, y0 + .74 * s, z0))
    // curved body, open behind
    const sides = 36, rail = [], body = new THREE.BufferGeometry(), pos = [], ind = []
    for (let i = 0; i <= sides; i++) { const a = Math.PI * (1.16 - 1.32 * i / sides), x = Math.cos(a) * .66 * s, z = z0 + Math.sin(a) * .60 * s - .06 * s, tall = (.62 + .34 * Math.max(0, Math.sin(a))) * s; rail.push(V(x, y0 + .76 * s + tall, z)); pos.push(x, y0 + .76 * s, z, x * 1.03, y0 + .76 * s + tall, z0 + (z - z0) * 1.03); if (i) { const q = i * 2; ind.push(q - 2, q - 1, q, q, q - 1, q + 1) } }
    body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); body.setIndex(ind); body.computeVertexNormals()
    const skin = mats.gilt.clone(); skin.onBeforeCompile = mats.gilt.onBeforeCompile; skin.customProgramCacheKey = mats.gilt.customProgramCacheKey; skin.side = THREE.DoubleSide; put(outside, body, skin, 'Chariot body')
    gold.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), 60, .045 * s, 8)); for (let i = 2; i < sides; i += 4) gold.push(new THREE.SphereGeometry(.07 * s, 10, 8).translate(rail[i].x * 1.02, y0 + 1.12 * s, z0 + (rail[i].z - z0) * 1.04))
    for (const e of [-1, 1]) gold.push(new THREE.TorusGeometry(.13 * s, .03 * s, 8, 20).rotateY(Math.PI / 2).translate(e * .60 * s, y0 + 1.42 * s, z0 - .38 * s))
    const pole = new THREE.CatmullRomCurve3([V(0, y0 + .7 * s, z0 + .4 * s), V(0, y0 + .74 * s, z0 + 1.1 * s), V(0, y0 + 1.1 * s, z0 + 1.9 * s), V(0, y0 + 1.52 * s, z0 + 2.75 * s)]); gold.push(new THREE.TubeGeometry(pole, 30, .05 * s, 10), new THREE.CylinderGeometry(.05 * s, .05 * s, 1.5 * s, 10).rotateZ(Math.PI / 2).translate(0, y0 + 1.52 * s, z0 + 2.62 * s), new THREE.SphereGeometry(.09 * s, 14, 10).translate(0, y0 + 1.56 * s, z0 + 2.84 * s))
    put(outside, merge(gold), mats.gilt, 'Chariot gilding'); put(outside, merge(wood), mats.bowl, 'Chariot frame')
  }

  // ---- figures
  const ready = loadFigures().then(found => {
    const s = car.scale, high = car.y + car.base, k = 7.4 / 2.05, m = mats.statues
    const team = [[-4.4, 'horsea'], [-1.5, 'horseb'], [1.5, 'horsea'], [4.4, 'horseb']]
    for (const name of ['horsea', 'horseb']) { const rows = team.filter(t => t[1] === name).map(([x]) => [x, high, 4.7 + (Math.abs(x) > 3 ? -.5 : 0), s * .96]); gathering(outside, found[`${name}_body`], m, rows, 'Chariot horses', { within: 130, cells: 56 }); crowd(outside, found[`${name}_gear`], mats.giltCarved, rows, 'Harness', { shadow: false }) }
    // the king and queen ride in the chariot, and stand again at the end of the hall
    gathering(outside, found.mausolos, m, [[-.95, high + .78 * s, -3.8, 3.25]], 'King Mausolos', { within: 110, cells: 56 }); gathering(outside, found.artemisia, m, [[1.15, high + .78 * s, -4.0, 3.2]], 'Queen Artemisia', { within: 110, cells: 56 })
    crowd(inside, found.mausolos, m, [[-KINGS.x, floor + KINGS.base, KINGS.z, KINGS.scale, .12]], 'King Mausolos'); crowd(inside, found.artemisia, m, [[KINGS.x, floor + KINGS.base, KINGS.z, KINGS.scale, -.12]], 'Queen Artemisia')
    gathering(outside, found.lion_far, m, roofLions().map(([x, z, a]) => [x, beam.top, z, 2.5, a]), 'Roof lions', { within: 100, cells: 40, shadow: false }); gathering(outside, found.lion, m, [...pathLions.map(([x, z, a]) => [x, C + 2.4, z, 3.0, a])], 'Lions', { within: 90, cells: 64 })
    const stand = betweenColumns().map(([x, z, a]) => [x, floor + .5, z, k, a + (r() - .5) * .3]), ledge = ledgeFigures().map(([x, y, z, a, t]) => [x, y + .7, z, t ? 3.0 : 3.7, a + (r() - .5) * .5])
    const all = stand.concat(ledge); for (const [i, name] of ['ancestor', 'ancestress'].entries()) { const rows = all.filter((_, j) => j % 2 === i); gathering(outside, found[name], m, rows, 'Portraits of the family', { within: low ? 200 : 120, cells: 44, shadow: false }); shade(outside, found[`${name}_shade`].geometry, rows.map(([x, y, z, q, a]) => [x, y, z, q, q, q, a])) }
    if (found.frieze) {
      const g = found.frieze.geometry; g.computeBoundingBox(); const size = g.boundingBox.getSize(V()), low_ = g.boundingBox.min
      const band = (g, bx, bz, y, tall, name, further) => { const rows = []; around(bx, bz, (nx, nz, length, off) => { const sc = tall / size.y, w = size.x * sc, n = Math.max(1, Math.round(length / w)), fit = length / n / size.x; for (let i = 0; i < n; i++) { const u = -length / 2 + i * length / n - low_.x * fit; rows.push([nx * (off - .04) + nz * u, y - low_.y * sc, nz * (off - .04) - nx * u, fit, sc, sc, Math.atan2(nx, nz)]) } }); byDistance.push(scatterByDistance(outside, [{ geometry: g, within: further.within * reach }, { geometry: further.geometry }], m, rows, { name, shadow: false })) }
      band(found.frieze_far.geometry, X - .3, Z - .3, beam.frieze + .06, beam.cornice - beam.frieze - .3, 'Frieze of the colonnade', { within: 140, geometry: coarser(found.frieze_far.geometry, 90) })
      band(g, tiers[2].halfX, tiers[2].halfZ, tiers[2].to - 5.6, 3.9, 'Battle of Greeks and Amazons', { within: 90, geometry: found.frieze_far.geometry })
    }
  })
  // painted ground for the great frieze, and bases for the statues
  const late = []; { const t = tiers[2]; around(t.halfX, t.halfZ, (nx, nz, length, off) => { const n = Math.ceil(length / 13); for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * length; late.push(box(length / n, 4.4, .1, nx * (off + .01) + nz * u, t.to - 3.6, nz * (off + .01) - nx * u, Math.atan2(nx, nz))) } }) } put(outside, merge(late), mats.blue, 'Frieze ground', false)
  const bases = [...betweenColumns().map(([x, z, a]) => box(2.1, .5, 2.1, x, floor + .25, z, a)), ...ledgeFigures().map(([x, y, z, a]) => box(2.3, .7, 2.1, x, y + .35, z, a)), ...pathLions.flatMap(([x, z, a]) => [box(3.4, 1.9, 7.6, x, C + 1.25, z, a), box(3.9, .5, 8.1, x, C + .25, z, a), box(3.8, .4, 8, x, C + 2.2, z, a)])]
  put(outside, merge(bases), mats.carved, 'Statue bases')
  put(inside, merge([-1, 1].flatMap(s => [box(5.2, KINGS.base - .5, 5.2, s * KINGS.x, floor + KINGS.base / 2 - .2, KINGS.z), box(5.9, .5, 5.9, s * KINGS.x, floor + .25, KINGS.z), box(5.8, .4, 5.8, s * KINGS.x, floor + KINGS.base - .2, KINGS.z)])), mats.roomTrim, 'Bases of the king and queen')
  return { outside, inside, glow, ready, update(time, camera) { for (const set of byDistance) set.update(camera.position); flames.forEach((f, i) => f.update(time + i * 3.7)) } }
}
