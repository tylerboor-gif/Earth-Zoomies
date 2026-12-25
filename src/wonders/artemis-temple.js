import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave } from './town-kit.js'
import { scatterByDistance } from './detail.js'
import { scatter } from './flora.js'
import { createFlame, createSmoke } from './pharos-fire.js'
import { ionicColumn } from './mausoleum-tomb.js'
import { box, columnShade, lathe, merge, palmette, plain, shade, tileCourse } from './olympia-temple.js'
import { ALTAR, CAUSEWAY, GODDESS, LONE, TEMPLE, gardenColumns, roofHeight, templeColumns } from './artemis-layout.js'

// The temple: a forest of Ionic columns around walls that hold no roof, only a garden, and in it the
// goddess in her shrine. In front of it her altar, and one lone column in the marsh.

const TAU = Math.PI * 2, V = (...p) => new THREE.Vector3(...p)

/** Every sculpted figure in one file: { name: geometry }, in metres. */
export function loadFigures() {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
  return loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/artemis-figures.glb`).then(({ scene }) => {
    const found = {}; scene.updateMatrixWorld(true)
    scene.traverse(n => {
      if (!n.isMesh) return
      for (const name of ['position', 'normal', 'color']) { const a = n.geometry.attributes[name]; if (!a) continue; const flat = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) flat[i * a.itemSize + k] = name === 'color' ? (n.name.startsWith('folk') ? .9 : .42) + (n.name.startsWith('folk') ? .1 : .58) * a.getComponent(i, k) : a.getComponent(i, k); n.geometry.setAttribute(name, new THREE.BufferAttribute(flat, a.itemSize)) }
      n.geometry.applyMatrix4(n.matrixWorld); found[n.name] = n.geometry
    })
    return found
  })
}

/** A rose of eight petals facing +z. */
function rose(size, fine = true) {
  const s = new THREE.Shape(); const n = fine ? 64 : 32; for (let i = 0; i <= n; i++) { const a = i / n * TAU, q = .34 + .5 * Math.abs(Math.cos(a * 4)) ** .45; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q) }
  if (!fine) return merge([new THREE.ShapeGeometry(s).translate(0, 0, .1), new THREE.ConeGeometry(.2, .16, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, .16)]).scale(size, size, size)
  return merge([new THREE.ExtrudeGeometry(s, { depth: .08, bevelEnabled: true, bevelSize: .03, bevelThickness: .04, bevelSegments: 1 }), new THREE.SphereGeometry(.2, 10, 6).scale(1, 1, .7).translate(0, 0, .12)]).scale(size, size, size)
}

/** A great fan of petals rising from two scrolls, for the peak and the corners of the roof. Faces +z. */
function fan(size) {
  const parts = [], n = 11
  for (let i = 0; i < n; i++) { const a = (i / (n - 1) - .5) * 3.5, long = .62 + .36 * Math.cos(a * .8); parts.push(new THREE.SphereGeometry(.5, 10, 7).scale(.15, long, .11).translate(0, long * .56, 0).rotateZ(-a).translate(0, .24, Math.abs(i % 2) * .03)) }
  for (const s of [-1, 1]) { const line = []; for (let i = 0; i <= 26; i++) { const a = i / 26 * 9.5, q = .2 * (1 - .8 * i / 26); line.push(V(s * (.24 + Math.cos(a) * q), .1 + Math.sin(a) * q, 0)) } parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 40, .04, 6)) }
  parts.push(new THREE.SphereGeometry(.15, 12, 8).scale(1, 1, .7).translate(0, .24, .05)); return merge(parts).scale(size, size, size)
}

export function createArtemision(scene, mats, { low = false } = {}) {
  const { steps, floor, column, beam, roof, cella, door, garden, open, window: win, shrine } = TEMPLE, r = randomFrom(356)
  const outside = new THREE.Group(), court = new THREE.Group(); outside.name = 'Temple of Artemis'; court.name = 'Garden court'; scene.add(outside, court)
  const put = (group, geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m }
  const stone = new Masonry(801), foot = new Masonry(802), ground = new Masonry(803), paving = new Masonry(804)
  const white = [], blue = [], red = [], gilt = [], cores = [], leaves = [], timber = []
  const around = (X, Z, make) => { make(0, 1, X * 2, Z); make(0, -1, X * 2, Z); make(1, 0, Z * 2, X); make(-1, 0, Z * 2, X) }
  /** A moulding laid around a rectangle about (cx, 0), in lengths, as it was cut. */
  const strip = (list, X, Z, y, h, out, d = out + .8, cx = 0, sides = null) => around(X, Z, (nx, nz, length, off) => {
    if (sides && !sides(nx, nz)) return
    const w = length + out * 2, n = Math.ceil(w / 14), yaw = Math.atan2(nx, nz)
    for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * w, o = off + out - d / 2; list.push(box(w / n, h, d, cx + nx * o + nz * u, y, nz * o - nx * u, yaw)) }
  })

  // ---- the platform
  for (let i = 0; i < steps.count; i++) {
    const out = (steps.count - 1 - i) * steps.tread
    around(steps.halfX + out, steps.halfZ + out, (nx, nz, length, off) => foot.wall({ x: nx * off, y: i ? i * steps.rise : -2, z: nz * off, nx, nz, length, height: i ? steps.rise : steps.rise + 2, course: 2.4, width: 3.8, depth: steps.tread + .7, rough: .01 }))
  }
  const X0 = steps.halfX, Z0 = steps.halfZ, rects = [[-X0, garden.x0, -Z0, Z0], [garden.x1, X0, -Z0, Z0], [garden.x0, garden.x1, garden.half, Z0], [garden.x0, garden.x1, -Z0, -garden.half]]
  for (const [left, right, back, front] of rects) { pave(ground, { left, right, back, front, y: floor, slab: 3.4 }); cores.push(box(right - left - .4, floor + 1.5, front - back - .4, (left + right) / 2, (floor - 1.5) / 2 - .2, (back + front) / 2)) }

  // ---- columns: tall shafts with twenty-four flutes, some of them on a drum carved with people
  const all = templeColumns(), high = column.top - floor, plainOnes = all.filter(c => !c[2]), carved = all.filter(c => c[2]), shape = low ? { flutes: 16, across: 3, drums: 2, curl: 14 } : { across: 3, drums: 4, curl: 26 }
  const turned = ([x, z]) => Math.abs(z) < 43 && Math.abs(x) > 60 && !(Math.abs(z) > 30 && Math.abs(x) < 80) ? Math.PI / 2 : 0
  const bottoms = columnShade(column.radius, high)
  // further off a plainer shaft will do, and in the rippled water always
  const byDistance = [], mirrorOnly = [], notMirrored = [], simple = { flutes: low ? 12 : 24, across: 2, drums: 1, curl: 9 }
  for (const [tall, base, places, name] of [[high, floor, plainOnes, 'Ionic columns'], [high - column.carved, floor + column.carved, carved, 'Columns on carved drums']]) {
    const rows = places.map(c => [c[0], base, c[1], 1, 1, 1, turned(c)]), far = ionicColumn(column.radius, tall, simple)
    const set = scatterByDistance(outside, [{ geometry: ionicColumn(column.radius, tall, shape), within: low ? 50 : 85 }, { geometry: far }], mats.column, rows, { name, shadow: false })
    const wet = scatter(far, mats.column, rows, { name: `${name}, mirrored`, shadow: false }); wet.visible = false; outside.add(wet)
    byDistance.push(set); mirrorOnly.push(wet); notMirrored.push(...set.meshes)
  }
  shade(outside, bottoms, all.map(([x, z]) => [x, floor, z, 1, 1, 1]))
  const R = 1.92, drum = lathe([[0, 0], [R * 1.22, 0], [R * 1.26, .1], [R * 1.26, .22], [R * 1.14, .32], [R * 1.10, .42], [R * 1.17, .52], [R, .60], [R, column.carved - .42], [R * 1.08, column.carved - .36], [R * 1.20, column.carved - .26], [R * 1.36, column.carved - .20], [R * 1.36, column.carved - .02], [0, column.carved - .02]], low ? 24 : 48)
  outside.add(scatter(drum, mats.column, carved.map(([x, z], i) => [x, floor, z, 1, 1, 1, i]), { name: 'Carved drums', shadow: false }))

  // ---- entablature: beam in three bands, gold beads, teeth, cornice; no frieze, as in Ephesus
  const X = column.x + beam.half, Z = 43.5 + beam.half, band = (beam.dentil - column.top - .35) / 3
  for (let i = 0; i < 3; i++) strip(white, X, Z, column.top + band * (i + .5), band - .04, i * .14, 1.8)
  strip(gilt, X, Z, beam.dentil - .24, .14, .50, .5); strip(white, X, Z, beam.dentil - .08, .20, .62, 1.8)
  around(X - beam.half * 2, Z - beam.half * 2, (nx, nz, length, off) => stone.wall({ x: nx * off, y: column.top, z: nz * off, nx: -nx, nz: -nz, length, height: beam.top - column.top, course: 3.4, width: 9.6, depth: 1.8, rough: .004 }))
  strip(blue, X, Z, beam.dentil + .52, 1.05, .30, 1.4)
  const teeth = []; around(X, Z, (nx, nz, length, off) => { const n = Math.round(length / 1.15); for (let i = 0; i <= n; i++) { const u = (i / n - .5) * length; teeth.push([nx * (off + .62) + nz * u, beam.dentil + .52, nz * (off + .62) - nx * u, 1, 1, 1, Math.atan2(nx, nz)]) } })
  outside.add(scatter(new THREE.BoxGeometry(.62, .88, .9), mats.column, teeth, { name: 'Dentils', shadow: false }))
  strip(white, X, Z, beam.dentil + 1.22, .36, 1.25, 3); strip(red, X, Z, beam.dentil + 1.46, .12, 1.5, 2.5); strip(white, X, Z, beam.dentil + 1.86, .7, 1.95, 4); strip(white, X, Z, beam.top - .42, .5, 2.15, 4); strip(gilt, X, Z, beam.top - .72, .10, 2.12, .5)
  const spouts = [], finials = []
  for (const s of [-1, 1]) { const n = 76; for (let i = 0; i <= n; i++) { const x = (i / n - .5) * (X * 2 + 3.6); finials.push([x, beam.top - .2, s * (Z + 1.9), 1.7, 1.7, 1.7, s > 0 ? 0 : Math.PI]); if (i % 4 === 2) spouts.push([x, beam.top - .55, s * (Z + 2.2), s > 0 ? 0 : Math.PI]) } }
  outside.add(scatter(palmette(1), mats.column, finials, { name: 'Roof palmettes', shadow: false }))
  // beams from column to column and to the wall
  const lines = [], line = (x0, x1, z0, z1) => lines.push([x0, x1, z0, z1]), inX = 86.4, inZ = 31.5
  for (const s of [-1, 1]) { line(-inX - 1.4, inX + 1.4, s * inZ - 1.4, s * inZ + 1.4); line(s * inX - 1.4, s * inX + 1.4, -inZ, inZ); line(s * 76.8 - 1.4, s * 76.8 + 1.4, -21, 21); line(-X, cella.x0, s * 7.5 - 1.3, s * 7.5 + 1.3); line(cella.x1, X, s * 7.5 - 1.3, s * 7.5 + 1.3); line(-inX, cella.x0, s * 19.5 - 1.3, s * 19.5 + 1.3); line(cella.x1, inX, s * 19.5 - 1.3, s * 19.5 + 1.3) }
  for (const [x0, x1, z0, z1] of lines) { const long = x1 - x0 > z1 - z0, span = Math.max(x1 - x0, z1 - z0), n = Math.ceil(span / 12); for (let i = 0; i < n; i++) { const m = (i + .5) / n; for (const [h, y, w] of [[1.5, .75, 0], [1.6, 2.3, .16], [.4, 3.25, .5]]) white.push(box(long ? span / n - .02 : x1 - x0 + w, h - .03, long ? z1 - z0 + w : span / n - .02, long ? x0 + m * span : (x0 + x1) / 2, column.top + y, long ? (z0 + z1) / 2 : z0 + m * span)) } }
  // coffered ceilings with gilded roses on blue
  const stars = [], ceil = column.top + 3.55
  const ceiling = (x0, x1, z0, z1) => {
    const nx = Math.max(1, Math.round((x1 - x0) / 3.2)), nz = Math.max(1, Math.round((z1 - z0) / 3)), dx = (x1 - x0) / nx, dz = (z1 - z0) / nz
    blue.push(box(x1 - x0, .3, z1 - z0, (x0 + x1) / 2, ceil + .8, (z0 + z1) / 2))
    for (let i = 0; i <= nx; i++) white.push(box(.62, .9, z1 - z0, x0 + i * dx, ceil + .25, (z0 + z1) / 2)); for (let k = 0; k <= nz; k++) white.push(box(x1 - x0, .9, .62, (x0 + x1) / 2, ceil + .26, z0 + k * dz))
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) stars.push([x0 + (i + .5) * dx, ceil + .62, z0 + (k + .5) * dz, 1, 1, 1, 0, Math.PI / 2])
  }
  const cx = X - 3.4, cz = Z - 3.4
  for (const s of [-1, 1]) { ceiling(-cx, cx, s > 0 ? inZ + 1.4 : -cz, s > 0 ? cz : -inZ - 1.4); ceiling(-cx, cx, s > 0 ? cella.half + 1.4 : -inZ + 1.4, s > 0 ? inZ - 1.4 : -cella.half - 1.4) }
  ceiling(-cx, open.x0, -cella.half + 1.2, cella.half - 1.2); ceiling(cella.x1 - 1, cx, -cella.half + 1.2, cella.half - 1.2)
  { const m = scatter(rose(1.05, false), mats.gilt, stars, { name: 'Ceiling roses', shadow: false }); outside.add(m); notMirrored.push(m) }

  // ---- walls of the court
  const mid = (cella.x0 + cella.x1) / 2, length = cella.x1 - cella.x0, gap = y => (y < door.top ? door.half : 0), t = cella.thick / 2, upper = roofHeight(open.half)
  for (const s of [-1, 1]) {
    stone.wall({ x: mid, y: floor, z: s * (cella.half + t), nx: 0, nz: s, length, height: ceil - floor + .4, course: 2.7, width: 6.2, depth: 1.05, rough: .008 })
    stone.wall({ x: mid, y: floor, z: s * (cella.half - t), nx: 0, nz: -s, length: length - cella.thick, height: upper - floor - .4, course: 2.7, width: 6.2, depth: 1.05, rough: .008 })
    foot.wall({ x: (garden.x0 + garden.x1) / 2, y: garden.y - 1, z: s * garden.half, nx: 0, nz: -s, length: garden.x1 - garden.x0, height: floor - garden.y + 1, course: 1.45, width: 3.6, depth: 1, rough: .012 })
  }
  stone.wall({ x: cella.x0, y: floor, z: 0, nx: -1, nz: 0, length: cella.half * 2 + t * 2, height: ceil - floor + .4, course: 2.7, width: 6, depth: 1.05, rough: .006, hole: gap, sill: door.top })
  stone.wall({ x: cella.x0 + cella.thick, y: floor, z: 0, nx: 1, nz: 0, length: cella.half * 2 - t * 2, height: ceil - floor, course: 2.7, width: 6, depth: 1.05, rough: .008, hole: gap, sill: door.top })
  stone.wall({ x: cella.x1, y: floor, z: 0, nx: 1, nz: 0, length: cella.half * 2 + t * 2, height: ceil - floor + .4, course: 2.7, width: 6, depth: 1.05, rough: .006 })
  stone.wall({ x: cella.x1 - cella.thick, y: garden.y - 1, z: 0, nx: -1, nz: 0, length: cella.half * 2 - t * 2, height: roof.ridge - garden.y - .4, taper: 0, course: 2.7, width: 6, depth: 1.05, rough: .008, ruin: null })
  // the end wall is cut to the slope of the roof
  stone.rows = stone.rows.filter(m => !(Math.abs(m[12] - (cella.x1 - cella.thick - .5)) < .7 && m[13] + m[5] / 2 > roofHeight(m[14]) - .2))
  foot.wall({ x: garden.x0, y: garden.y - 1, z: 0, nx: 1, nz: 0, length: garden.half * 2, height: floor - garden.y + 1, course: 1.45, width: 3.6, depth: 1, rough: .012, hole: () => 6.9 })
  for (let i = 0; i < 14; i++) for (let z = -7; z < 7;) { const w = Math.min(2.4 + r() * 1.6, 7 - z), top = floor - (i + 1) * .343; foot.block(garden.x0 + (i + .5) * .8, (top + garden.y - 1) / 2, z + w / 2, 1, 0, w - .02, top - garden.y + 1, .82); z += w }
  for (const s of [-1, 1]) { white.push(box(12.4, floor - garden.y + .5, .9, garden.x0 + 6, (floor + garden.y) / 2 - .1, s * 7.5), box(12.8, .3, 1.2, garden.x0 + 6, floor + .3, s * 7.5)); white.push(box(garden.x1 - garden.x0 - 12, .34, 1.4, (garden.x0 + garden.x1) / 2 + 6, floor + .12, s * (garden.half + .2))) }

  // half columns along the walls carry a beam, a blue frieze of roses and the edge of the roof
  const small = floor + 27 - garden.y; court.add(scatter(ionicColumn(1.1, small, low ? { flutes: 16, across: 3, drums: 2 } : { flutes: 20, across: 3 }), mats.column, gardenColumns().map(([x, z]) => [x, garden.y, z, 1, 1, 1]), { name: 'Garden columns', shadow: false }))
  shade(court, columnShade(1.1, small), gardenColumns().map(([x, z]) => [x, garden.y, z, 1, 1, 1]))
  const roses = [], crests = [], y1 = floor + 27, wallZ = cella.half - t
  for (const s of [-1, 1]) {
    const z = s * wallZ, along = (list, h, y, out) => { for (let i = 0; i < 9; i++) list.push(box(length / 9 - .01, h, out * 2, cella.x0 + (i + .5) * length / 9, y, z)) }
    along(white, 1.1, y1 + .55, 2.95); along(white, 1.1, y1 + 1.7, 3.05); along(gilt, .12, y1 + 2.32, 3.1); along(blue, 2.8, y1 + 3.8, 2.6); along(white, .7, y1 + 5.6, 3.5); along(white, .4, y1 + 6.15, 3.8)
    for (let x = -54; x < 64; x += 3.05) roses.push([x, y1 + 3.8, z - s * 2.62, 1.15, 1.15, 1.15, s > 0 ? Math.PI : 0])
    along(red, .3, upper - 1.6, .25); along(white, .8, upper - .9, .8); along(white, .5, upper - .2, 1.2); for (let x = -46; x < 66; x += 2.6) crests.push([x, upper + .05, z - s * .8, 1.7, 1.7, 1.7, s > 0 ? Math.PI : 0])
  }
  court.add(scatter(rose(1, false), mats.gilt, roses, { name: 'Frieze of roses', shadow: false }), scatter(palmette(1), mats.column, crests, { name: 'Court palmettes', shadow: false }))
  white.push(box(1.6, .6, cella.half * 2 - 2, cella.x1 - cella.thick - .5, beam.top + .2, 0))

  // paintings hung between the half columns: the bee of Ephesus and its palm, in gold on red and blue
  const bee = merge([lathe([[0, -.62], [.10, -.52], [.17, -.38], [.13, -.30], [.19, -.20], [.15, -.12], [.17, -.02], [.10, .04], [.15, .14], [.15, .24], [.08, .30], [.12, .38], [.09, .46], [0, .49]], 16), ...[-1, 1].flatMap(s => [[.78, 1.05, .15], [.58, .72, .02]].map(([long, a, y]) => new THREE.SphereGeometry(.5, 10, 6).scale(.17, long, .05).translate(0, -long / 2, 0).rotateZ(s * a).translate(s * .1, y, .04)))])
  const palm = merge([new THREE.CylinderGeometry(.07, .11, 1.5, 8).translate(0, .75, 0), ...Array.from({ length: 9 }, (_, i) => { const a = (i / 8 - .5) * 3.6; return new THREE.SphereGeometry(.5, 8, 5).scale(.12, .95, .06).translate(0, .46, 0).rotateZ(a).translate(0, 1.5, 0) })])
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const x = -45.6 + i * 15.2, z = s * (cella.half - t - .12), y = floor + 11.5, w = i ? 9.4 : 7, h = 12; (i % 2 ? blue : red).push(box(w, h, .2, x, y, z))
    for (const [a, b, u, v] of [[w + .5, .5, 0, h / 2], [w + .5, .5, 0, -h / 2], [.5, h, w / 2, 0], [.5, h, -w / 2, 0], [w - 1.2, .1, 0, h / 2 - .8], [w - 1.2, .1, 0, .8 - h / 2], [.1, h - 1.6, w / 2 - .6, 0], [.1, h - 1.6, .6 - w / 2, 0]]) gilt.push(box(a, b, .34, x + u, y + v, z))
    gilt.push((i % 2 ? bee.clone().scale(4.4, 4.4, 3) : palm.clone().scale(2.7, 2.7, 2).translate(0, -3.6, 0)).rotateY(s > 0 ? Math.PI : 0).translate(x, y, z - s * .16))
  }

  // ---- the great door: a deep frame, and two leaves of cypress wood under gilded bosses
  for (const s of [-1, 1]) for (const [w, d, k] of [[1.7, 3.6, .15], [.8, 4.3, 1.8]]) white.push(box(d, door.top - floor + 1, w, cella.x0 + t, (door.top + floor) / 2 + .5, s * (door.half + k + w / 2 - .3)))
  white.push(box(3.6, 1.9, door.half * 2 + 4.6, cella.x0 + t, door.top + .9, 0), box(5, 1, door.half * 2 + 6.6, cella.x0 + t, door.top + 2.3, 0), box(5.8, .6, door.half * 2 + 7.6, cella.x0 + t, door.top + 3.1, 0))
  const studs = []
  for (const s of [-1, 1]) {
    const w = 5.2, h = door.top - floor - .3, x0 = cella.x0 + cella.thick + .3, z = s * (door.half + .55), y0 = floor + .15; leaves.push(box(w, h, .5, x0 + w / 2, y0 + h / 2, z))
    for (let q = 0; q < 4; q++) { const ph = h / 4 - .7, py = y0 + (q + .5) * h / 4; for (const [a, b, u, v] of [[w - .8, .26, 0, ph / 2], [w - .8, .26, 0, -ph / 2], [.26, ph, w / 2 - .4, 0], [.26, ph, .4 - w / 2, 0]]) leaves.push(box(a, b, .22, x0 + w / 2 + u, py + v, z - s * .32)); studs.push([x0 + w / 2, py, z - s * .30, 1.5, 1.5, 1.5, s > 0 ? Math.PI : 0]) }
  }
  court.add(scatter(rose(1), mats.gilt, studs, { name: 'Door bosses', shadow: false }))

  // ---- gables: the western one has a great window between two smaller ones, where the goddess could appear
  const wide = roof.halfZ - 2.2, up = roof.ridge - .6, lean = Math.atan((roof.ridge - beam.top) / roof.halfZ)
  for (const s of [-1, 1]) {
    const tri = new THREE.Shape([[-wide, beam.top], [wide, beam.top], [0, up]].map(p => new THREE.Vector2(...p)))
    const hole = (z, h, y0, y1_) => { const p = new THREE.Path([[z - h, y0], [z - h, y1_], [z + h, y1_], [z + h, y0]].map(q => new THREE.Vector2(...q))); tri.holes.push(p) }
    if (s < 0) { hole(0, win.half, win.y0, win.y1); for (const e of [-1, 1]) hole(e * win.side, win.sideHalf, win.y0, win.sideTop) }
    const face = new THREE.ExtrudeGeometry(tri, { depth: 2.2, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s > 0 ? 95.6 : -97.8, 0, 0); blue.push(face)
    for (const e of [-1, 1]) {
      const long = roof.halfZ / Math.cos(lean), raked = (h, d, out, lift, list) => list.push(new THREE.BoxGeometry(d, h, long + .4).rotateX(e * lean).translate(s * (X + out - d / 2), (beam.top + roof.ridge) / 2 + lift, e * roof.halfZ / 2))
      raked(.9, 4, 2.0, -.35, white); raked(.55, 4.4, 2.3, .28, white); raked(.14, .6, 2.2, -.86, gilt); raked(.5, 3, 1.2, -1.05, white)
    }
    white.push(box(4.4, .4, roof.halfZ * 2, s * (X + .1), beam.top - .02, 0))
    // crowning flowers
    for (const [z, y, size] of [[0, roof.ridge + .3, 6.4], [roof.halfZ - 1, beam.top + .4, 4], [1 - roof.halfZ, beam.top + .4, 4]]) { gilt.push(fan(size).rotateY(s * Math.PI / 2).translate(s * (X + .8), y + .3, z)); white.push(box(1.8, 1, size * .7, s * (X + .8), y, z)) }
  }
  const frame = (z, h, y0, y1_, w) => { for (const e of [-1, 1]) white.push(box(1.2, y1_ - y0 + w, w, -98.1, (y0 + y1_) / 2 + w / 2, z + e * (h + w / 2))); white.push(box(1.2, w, h * 2, -98.1, y1_ + w / 2, z), box(1.8, w * .6, h * 2 + w * 3, -98.2, y1_ + w * 1.3, z)); gilt.push(box(1.3, .12, h * 2, -98.1, y1_ + .06, z)) }
  frame(0, win.half, win.y0, win.y1, .8); for (const e of [-1, 1]) frame(e * win.side, win.sideHalf, win.y0, win.sideTop, .55)
  gilt.push(new THREE.TorusGeometry(2.2, .22, 8, 48).rotateY(Math.PI / 2).translate(98.2, beam.top + 5.6, 0), rose(2.1).rotateY(Math.PI / 2).translate(98, beam.top + 5.6, 0))
  // the attic behind the window: a stone floor, boards and rafters
  pave(ground, { left: -95.6, right: open.x0 + .6, back: -30, front: 30, y: beam.top + .06, slab: 3.4 })
  const boards = (x0, x1, z0, z1, drop) => { for (const s of [-1, 1]) timber.push(plain(new THREE.BoxGeometry(x1 - x0, .2, (z1 - z0) / Math.cos(lean)).rotateX(s * lean).translate((x0 + x1) / 2, roofHeight((z0 + z1) / 2) - drop, s * (z0 + z1) / 2))) }
  boards(-96, open.x0, 0, 40, .75)
  for (let x = -93; x < open.x0 + 1; x += 5.2) { for (const s of [-1, 1]) timber.push(plain(new THREE.BoxGeometry(.8, .9, 36 / Math.cos(lean)).rotateX(s * lean).translate(x, roofHeight(18) - 1.25, s * 18))); for (const e of [-1, 1]) timber.push(plain(box(.7, roofHeight(16) - beam.top - 1.4, .7, x, (roofHeight(16) + beam.top - 1) / 2, e * 16))) }
  for (const z of [0, 16, -16]) timber.push(plain(box(46, .9, .8, -72, roofHeight(z) - 1.9, z)))
  for (const s of [-1, 1]) white.push(new THREE.BoxGeometry(1.1, 1.3, open.half / Math.cos(lean)).rotateX(s * lean).translate(open.x0, roofHeight(open.half / 2) - .5, s * open.half / 2), new THREE.BoxGeometry(1.2, 1.1, open.half / Math.cos(lean)).rotateX(s * lean).translate(open.x1 - 1.2, roofHeight(open.half / 2) - .4, s * open.half / 2))

  white.push(box(1.3, beam.top - column.top - 2.4, open.half * 2, open.x0 + .1, (beam.top + column.top) / 2 + 1.3, 0), box(1.8, .5, open.half * 2, open.x0 + .3, beam.top + .02, 0)); gilt.push(box(1.45, .12, open.half * 2, open.x0 + .15, beam.top - .9, 0))

  // ---- marble tiles
  const rows = 26, run = roof.halfZ / rows / Math.cos(lean), full = [], ends = [[], []]
  for (let i = 0; i < rows; i++) for (const s of [-1, 1]) {
    const z = (i + .5) * roof.halfZ / rows, row = x => [x, roofHeight(z) + i % 2 * .004, s * z, 1, 1, 1, 0, s * (lean + .012)]
    if ((i + .9) * roof.halfZ / rows < open.half + .8) { ends[0].push(row((open.x0 - roof.halfX) / 2)); ends[1].push(row((open.x1 + roof.halfX) / 2)) } else full.push(row(0))
  }
  const step = low ? 3 : 1.8
  outside.add(scatter(tileCourse(roof.halfX * 2, step, run), mats.tiles, full, { name: 'Roof tiles', shadow: false }), scatter(tileCourse(roof.halfX + open.x0, step, run), mats.tiles, ends[0], { name: 'Roof tiles', shadow: false }), scatter(tileCourse(roof.halfX - open.x1, step, run), mats.tiles, ends[1], { name: 'Roof tiles', shadow: false }))
  shade(outside, merge([[-roof.halfX, roof.halfX, open.half, roof.halfZ], [-roof.halfX, open.x0, 0, open.half], [open.x1, roof.halfX, 0, open.half]].flatMap(([x0, x1, z0, z1]) => [-1, 1].map(s => new THREE.BoxGeometry(x1 - x0, .2, (z1 - z0) / Math.cos(lean)).rotateX(s * lean).translate((x0 + x1) / 2, roofHeight((z0 + z1) / 2) - .3, s * (z0 + z1) / 2)))))
  white.push(box(roof.halfX + open.x0, .5, 1.1, (open.x0 - roof.halfX) / 2, roof.ridge + .12, 0), box(roof.halfX - open.x1, .5, 1.1, (open.x1 + roof.halfX) / 2, roof.ridge + .12, 0))

  // ---- the shrine
  {
    const { x, half, deep, base, top } = shrine, y = garden.y, S = []
    for (let i = 0; i < 4; i++) { const o = (3 - i) * .55; S.push(box((deep + o) * 2, base / 4 + .02 + (i ? 0 : 1), (half + o) * 2, x, y + (i + .5) * base / 4 - (i ? 0 : .5), 0)) }
    const posts = [-1, 1].flatMap(a => [-1, 1].map(b => [x + a * (deep - 1), b * (half - 1)])), h = top - y - base
    court.add(scatter(ionicColumn(.75, h, { flutes: 20, across: low ? 2 : 3 }), mats.column, posts.map(([a, b]) => [a, y + base, b, 1, 1, 1, Math.PI / 2]), { name: 'Shrine columns' }))
    const ring = (list, h_, y_, out) => { for (const s of [-1, 1]) { list.push(box((deep + out) * 2, h_, 1.4 + out, x, y_, s * (half - .7 + out / 2)), box(1.4 + out, h_, (half + out) * 2, x + s * (deep - .7 + out / 2), y_, 0)) } }
    ring(S, 1.1, top + .55, 0); ring(gilt, .14, top + 1.14, .06); ring(blue, .9, top + 1.64, -.1); ring(S, .4, top + 2.3, .5); ring(S, .4, top + 2.7, .85)
    for (let u = -6; u <= 6; u += 1.5) for (const s of [-1, 1]) gilt.push(rose(.42).rotateY(s * Math.PI / 2).translate(x + s * (deep - .06), top + 1.64, u), rose(.42).rotateY(s > 0 ? 0 : Math.PI).translate(x + u, top + 1.64, s * (half - .06)))
    const tri = new THREE.ExtrudeGeometry(new THREE.Shape([[-half - .7, 0], [half + .7, 0], [0, 3]].map(p => new THREE.Vector2(...p))), { depth: deep * 2 + 1, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x - deep - .5, top + 2.9, 0); S.push(tri)
    gilt.push(palmette(2).rotateY(Math.PI / 2).translate(x - deep - .3, top + 5.8, 0)); for (const s of [-1, 1]) gilt.push(palmette(1.4).rotateY(Math.PI / 2).translate(x - deep - .3, top + 3, s * (half + .3)))
    gilt.push(new THREE.CylinderGeometry(1.1, 1.1, .12, 40).rotateZ(Math.PI / 2).translate(x - deep - .55, top + 4.1, 0))
    // her round pedestal
    S.push(lathe([[0, 0], [3.4, 0], [3.4, .3], [3.1, .4], [3.1, .8], [3.3, .9], [3.2, 1.05], [0, 1.05]], 48).translate(GODDESS.x, y + base, 0)); gilt.push(new THREE.TorusGeometry(3.12, .08, 6, 64).rotateX(Math.PI / 2).translate(GODDESS.x, y + base + .6, 0))
    white.push(...S)
    // tripods with bowls of incense
    for (const s of [-1, 1]) { const at = [x - deep - 4.2, y + .4, s * 6.2]; gilt.push(lathe([[0, 3.5], [.5, 3.5], [1.2, 3.9], [1.4, 4.5], [1.5, 4.5], [1.25, 3.8], [.4, 3.3], [0, 3.3]], 28).translate(...at)); for (let k = 0; k < 3; k++) { const a = k * TAU / 3; gilt.push(new THREE.CylinderGeometry(.09, .13, 4, 8).rotateZ(-.12).rotateY(-a).translate(at[0] + Math.cos(a) * 1.05, at[1] + 1.9, at[2] + Math.sin(a) * 1.05)) } }
  }

  // ---- the altar in its horseshoe of walls and columns
  const flames = []; for (const s of [-1, 1]) { const f_ = createFlame(V(shrine.x - shrine.deep - 4.2, garden.y + 4.6, s * 6.2), 1.1, 3.4, { steps: low ? 8 : 12 }); f_.mesh.name = 'Shrine fire'; court.add(f_.mesh); flames.push(f_) }
  {
    const { x, halfX, halfZ, y, h, wing } = ALTAR, posts = [], inner = halfZ - wing + .8
    for (let i = 0; i < 5; i++) around(halfX + 1.5 + i * .55, halfZ + 1.5 + i * .55, (nx, nz, l, off) => foot.wall({ x: x + nx * off, y: i === 4 ? -1.5 : y - .48 * (i + 1), z: nz * off, nx, nz, length: l, height: i === 4 ? 1.5 + y - .48 * 4 : .48, course: 1.6, width: 3, depth: 1.2, rough: .01 }))
    pave(ground, { left: x - halfX - 1.5, right: x + halfX + 1.5, back: -halfZ - 1.5, front: halfZ + 1.5, y, slab: 2.8 }); cores.push(box(halfX * 2 + 2, 3, halfZ * 2 + 2, x, y - 1.8, 0))
    for (const s of [-1, 1]) for (const f_ of [-1, 1]) stone.wall({ x, y, z: s * (halfZ - .7) + f_ * .7, nx: 0, nz: f_, length: halfX * 2, height: h, course: 1.5, width: 3.2, depth: .8, rough: .008 })
    for (const f_ of [-1, 1]) stone.wall({ x: x + halfX - .7 + f_ * .7, y, z: 0, nx: f_, nz: 0, length: halfZ * 2, height: h, course: 1.5, width: 3.2, depth: .8, rough: .008 })
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const px = x - halfX + .8 + i * 4.1; posts.push([px, s * inner, 0], [px, s * (halfZ + .55), 0]) }
    for (let z = -inner; z <= inner + .1; z += inner / 5) posts.push([x + halfX - wing + .8, z, Math.PI / 2]); for (let z = -24; z <= 24; z += 4) posts.push([x + halfX + .55, z, Math.PI / 2])
    const post = ionicColumn(.44, h, { flutes: 14, across: 2, drums: 1, curl: 14 }); byDistance.push(scatterByDistance(outside, [{ geometry: post, within: 60 }, { geometry: ionicColumn(.44, h, { flutes: 10, across: 1, drums: 1, curl: 5 }) }], mats.column, posts.map(([a, b, yaw]) => [a, y, b, 1, 1, 1, yaw]), { name: 'Altar columns', shadow: false })); shade(outside, columnShade(.44, h), posts.map(([a, b]) => [a, y, b, 1, 1, 1]))
    const top = (list, h_, y_, out) => { for (const s of [-1, 1]) list.push(box(halfX * 2 + 1 + out * 2, h_, wing + .8 + out * 2, x + .3, y_, s * (halfZ - wing / 2 + .4))); list.push(box(wing + .8 + out * 2, h_, halfZ * 2 - wing, x + halfX - wing / 2 + .4, y_, 0)) }
    top(white, .9, y + h + .45, 0); top(gilt, .1, y + h + .95, .08); top(blue, .5, y + h + 1.25, .0); top(white, .35, y + h + 1.68, .5); top(white, .35, y + h + 2.02, .8)
    white.push(box(8.8, 1, 16, x - 1, y + .5, 0), box(7.6, 2.2, 14.6, x - .6, y + 2, 0), box(8.6, .4, 15.8, x - 1, y + 3.4, 0), box(4.8, 1.4, 12, x + 1, y + 4.3, 0)); for (const s of [-1, 1]) white.push(lathe([[0, 0], [.5, 0], [.42, .3], [.62, .7], [.3, 1.1], [0, 1.1]], 20).rotateX(s * Math.PI / 2).translate(x + 1, y + 5.2, s * 5.6)); red.push(box(7.7, .5, 14.7, x - .6, y + 2.8, 0))
    for (let u = -6; u <= 6; u += 2) gilt.push(rose(.55).rotateY(-Math.PI / 2).translate(x - 4.45, y + 1.9, u))
    const flame = createFlame(V(x + 1, y + 4.9, 0), 2, 6, { steps: low ? 10 : 18 }), smoke = createSmoke(V(x + 1, y + 8, 0), low ? 16 : 30); flame.mesh.name = 'Altar fire'; smoke.uniforms.uAir.value.setRGB(.55, .55, .58); smoke.uniforms.uLit.value.setRGB(.95, .85, .72); outside.add(flame.mesh, smoke.mesh); flames.push(flame, smoke)
    for (let i = 0; i < 22; i++) timber.push(plain(new THREE.CylinderGeometry(.16, .2, 2.6 + r() * 1.4, 7).rotateX(Math.PI / 2 + (r() - .5) * .6).rotateY(r() * TAU).translate(x + 1 + (r() - .5) * 1.8, y + 5.1 + r() * .7, (r() - .5) * 6)))
  }

  // ---- the paved way
  pave(paving, { left: CAUSEWAY.x0, right: ALTAR.x - ALTAR.halfX - 3.6, back: -CAUSEWAY.half, front: CAUSEWAY.half, y: CAUSEWAY.y, slab: 3 }); pave(paving, { left: ALTAR.x + ALTAR.halfX + 3.6, right: CAUSEWAY.x1 + 2, back: -CAUSEWAY.half, front: CAUSEWAY.half, y: CAUSEWAY.y, slab: 3 })
  for (const s of [-1, 1]) foot.wall({ x: (CAUSEWAY.x0 + CAUSEWAY.x1) / 2, y: -1.5, z: s * (CAUSEWAY.half + .15), nx: 0, nz: s, length: CAUSEWAY.x1 - CAUSEWAY.x0, height: 2.9, course: 1.1, width: 3, depth: .7, rough: .02 })

  // ---- the lone column with a nest on top
  {
    const h = LONE.top + 1.4; outside.add(scatter(ionicColumn(column.radius, h, shape), mats.column, [[LONE.x, -1.4, LONE.z, 1, 1, 1, .5]], { name: 'Lone column' })); foot.block(LONE.x, -.6, LONE.z, .9, .4, 6, 2.6, 6)
    const sticks = []; for (let i = 0; i < 260; i++) { const a = r() * TAU, q = 1.35 + r() * .9, tilt = (r() - .5) * .5; sticks.push([LONE.x + Math.cos(a) * q, LONE.top + .12 + r() * .85 * (.4 + .6 * r()), LONE.z + Math.sin(a) * q, .035, .035, 1.1 + r() * 1.3, -a + (r() - .5) * .9, tilt]) }
    outside.add(scatter(new THREE.BoxGeometry(1, 1, 1), mats.twigs, sticks, { name: 'Nest' }))
  }

  outside.add(stone.mesh(mats.temple, { name: 'Temple walls' }), foot.mesh(mats.foot, { name: 'Steps' }), ground.mesh(mats.floor, { name: 'Marble floor', shadow: false }), paving.mesh(mats.paving, { name: 'Paved way', shadow: false }))
  for (const [list, m, name] of [[cores, mats.core, 'Cores'], [white, mats.column, 'Cut marble'], [blue, mats.blue, 'Blue paint'], [red, mats.red, 'Red paint'], [gilt, mats.gilt, 'Gilding'], [leaves, mats.leaves, 'Great doors'], [timber, mats.timber, 'Timber']]) put(outside, merge(list), m, name)

  // ---- sculpture
  const figure = (group, geometry, material, rows_, name, shadow = true) => { if (!geometry) return; const m = scatter(geometry, material, rows_, { name, shadow }); group.add(m); return m }
  const relief = carved.map(([x, z], i) => { const o = new THREE.Object3D(); o.position.set(x, floor + .62, z); o.rotation.y = i * 2.1; o.scale.set(R * .985, R * .79, R * .985); o.updateMatrix(); return o.matrix.clone() })
  const ready = loadFigures().then(g => {
    const at = [[GODDESS.x, GODDESS.y + 1.05, 0, GODDESS.size, GODDESS.size, GODDESS.size, -Math.PI / 2]]
    for (const [part, material] of [['skin', mats.cedar], ['hair', mats.gilt]]) figure(court, g[`artemis_${part}`], material, at, `Artemis, ${part}`)
    for (const [part, material] of [['robe', mats.ivory], ['gold', mats.giltCarved]]) byDistance.push(scatterByDistance(court, [{ geometry: g[`artemis_${part}`], within: low ? 30 : 60 }, { geometry: g[`artemis_${part}_far`] }], material, at, { name: `Artemis, ${part}` }))
    figure(court, g.stag, mats.giltCarved, [-1, 1].map(s => [shrine.x - 4.6, garden.y + shrine.base, s * 4.4, 3, 3, 3, -Math.PI / 2 - s * .25]), 'Golden stags')
    // Amazons in the gable and at the altar
    byDistance.push(scatterByDistance(outside, [{ geometry: g.amazon, within: low ? 25 : 50, most: 2 }, { geometry: g.amazon_far }], mats.figures, [...[-1, 1].map(s => [-98.7, beam.top + .16, s * 9.3, 2.5, 2.5, 2.5, -Math.PI / 2]), ...[-1, 1].map(s => [ALTAR.x + 7.5, ALTAR.y + 1.1, s * 14, 2.6, 2.6, 2.6, -Math.PI / 2 - s * .3])], { name: 'Amazons' }))
    for (const s of [-1, 1]) put(outside, box(3.2, 1.1, 3.2, ALTAR.x + 7.5, ALTAR.y + .55, s * 14), mats.column, 'Pedestal')
    figure(outside, g.doe, mats.figures, [-1, 1].flatMap(s => [[-98.4, beam.top + .16, s * 20.5, 2.6, 2.6, 2.6, s > 0 ? 0 : Math.PI], [-98.4, beam.top + .16, s * 26.5, 2, 2, 2, s > 0 ? 0 : Math.PI]]), 'Deer in the gable')
    // the nearest drums in full detail, and the rest as simpler carvings
    byDistance.push(scatterByDistance(outside, [...low ? [] : [{ geometry: g.folk, within: 34, most: 7 }], { geometry: g.folk_far, within: low ? 34 : 100 }, { geometry: g.folk_low }], mats.figures, relief, { name: 'People on the columns', shadow: false }))
    return g
  })
  return {
    outside, court, ready, mirrorOnly, notMirrored,
    update(time, camera) {
      for (const f_ of flames) f_.update(time)
      if (camera) for (const set of byDistance) set.update(camera.position)
    },
  }
}
