import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Masonry } from './masonry.js'
import { pave } from './town-kit.js'
import { scatter } from './flora.js'
import { TEMPLE, naveColumns, roofHeight, templeColumns } from './olympia-layout.js'

// The temple itself: stepped base, thirty-four fluted columns, painted frieze, marble tiles, and
// the tall hall inside with its two storeys of columns and open roof beams.

const TAU = Math.PI * 2
export const plain = g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n }
export const merge = list => mergeGeometries(list.map(plain))
export const box = (w, h, d, x, y, z, yaw = 0) => new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z)
export const lathe = (rows, sides = 40) => new THREE.LatheGeometry(rows.map(p => new THREE.Vector2(...p)), sides)

/** Doric column on y = 0: swelling shaft, sharp flutes, drum joints, cushion and square slab. */
export function doricColumn(radius, height, { flutes = 20, across = 5, drums = 9, slab = 2.56, detail = 1 } = {}) {
  const v = [], index = [], around = flutes * across, cap = radius * .95, neck = height - cap - radius * .42
  const rows = []
  for (let i = 0; i <= drums; i++) {
    const y = neck * i / drums, joint = i > 0 && i < drums && detail > .5
    if (joint) rows.push([y - .035, 1, 0], [y, .992, 0], [y + .035, 1, 0]); else rows.push([y, 1, 0])
    if (i < drums) rows.push([y + neck / drums * .5, 1, 0])
  }
  // three rings, then the cushion spreads
  for (const [t, out, smooth] of [[.05, 1.0, .3], [.09, 1.03, 1], [.13, 1.0, 1], [.17, 1.05, 1], [.21, 1.02, 1], [.28, 1.10, 1], [.45, 1.27, 1], [.65, 1.42, 1], [.84, 1.50, 1], [1, 1.47, 1]]) rows.push([neck + cap * t, out, smooth])
  const width = t => 1 - .23 * t + .035 * Math.sin(t * Math.PI)
  rows.forEach(([y, out, smooth], i) => {
    const r = radius * width(Math.min(1, y / neck)) * out
    for (let j = 0; j <= around; j++) {
      const a = j / around * TAU, u = (j % across) / across * 2 - 1, hollow = (1 - u * u) * .062 * (1 - smooth), k = r * (1 - hollow)
      v.push(Math.cos(a) * k, y, Math.sin(a) * k)
      if (i && j) { const q = i * (around + 1) + j; index.push(q - around - 2, q - 1, q, q - around - 2, q, q - around - 1) }
    }
  })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index)
  // keep the flutes' edges crisp but the shaft smooth
  g.computeVertexNormals()
  const n = g.attributes.normal, stride = around + 1
  for (let i = 0; i < rows.length; i++) { const a = i * stride, b = a + around, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z); for (const k of [a, b]) n.setXYZ(k, x / l, y / l, z / l) }
  const top = radius * width(1) * slab
  const plate = new THREE.BoxGeometry(top, radius * .42, top).translate(0, height - radius * .21, 0); plate.deleteAttribute('uv')
  return mergeGeometries([g.toNonIndexed(), plate.toNonIndexed()])
}

/** A row of marble roof tiles with their ridge covers, merged into one course along x. */
function tileCourse(length, step, run) {
  const list = [], n = Math.round(length / step), w = length / n
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + (i + .5) * w
    list.push(new THREE.BoxGeometry(w - .03, .14, run + .22).translate(x, 0, 0))
    const ridge = new THREE.ExtrudeGeometry(new THREE.Shape([[-.26, 0], [.26, 0], [.17, .2], [0, .3], [-.17, .2]].map(p => new THREE.Vector2(...p))), { depth: run + .16, bevelEnabled: false }).translate(x - w / 2, .06, -(run + .16) / 2)
    list.push(ridge)
  }
  return merge(list)
}

/** Upright palmette that closes a row of ridge covers. */
export function palmette(size) {
  const s = new THREE.Shape(), n = 7
  s.moveTo(-.34, 0); s.lineTo(-.30, .18)
  for (let i = 0; i < n; i++) { const a = Math.PI * (.97 - .94 * i / (n - 1)), b = Math.PI * (.97 - .94 * (i + .5) / (n - 1)), r = .42 + .28 * Math.sin(a); s.lineTo(Math.cos(a) * r, .34 + Math.sin(a) * r); if (i < n - 1) s.lineTo(Math.cos(b) * .30, .34 + Math.sin(b) * .46) }
  s.lineTo(.30, .18); s.lineTo(.34, 0)
  return new THREE.ExtrudeGeometry(s, { depth: .12, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 1 }).translate(0, 0, -.06).scale(size, size, size)
}

/** Plain stand-ins that throw the shadows of finely cut columns and tiles, and are never drawn themselves. */
export function shade(group, geometry, rows = [[0, 0, 0, 1, 1, 1]]) {
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
  const mesh = scatter(geometry, material, rows, { name: 'Shadow shapes' }); mesh.receiveShadow = false; group.add(mesh)
}
export const columnShade = (radius, height) => merge([new THREE.CylinderGeometry(radius * .8, radius, height - radius, 14).translate(0, (height - radius) / 2, 0), box(radius * 2.1, radius, radius * 2.1, 0, height - radius / 2, 0)])

export function createTemple(scene, mats, { low = false } = {}) {
  const { steps, floor, column, ramp, beam, roof, cella, door, porch, nave, skylight } = TEMPLE
  const outside = new THREE.Group(), hall = new THREE.Group(); outside.name = 'Temple of Zeus'; hall.name = 'Hall of Zeus'; scene.add(outside, hall)
  const put = (group, geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m }
  const stone = new Masonry(501), ground = new Masonry(502), room = new Masonry(503), polished = new Masonry(504)
  const cores = [], blue = [], red = [], innerBlue = [], innerRed = [], white = [], gilt = [], timber = [], inner = []

  // ---- steps and ramp
  for (let i = 0; i < steps.count; i++) {
    const out = (steps.count - 1 - i) * steps.tread, X = steps.halfX + out, Z = steps.halfZ + out
    for (const [nx, nz, length, off] of [[1, 0, Z * 2, X], [-1, 0, Z * 2, X], [0, 1, X * 2, Z], [0, -1, X * 2, Z]])
      stone.wall({ x: nx * off, y: i ? i * steps.rise : -1.6, z: nz * off, nx, nz, length, height: i ? steps.rise : steps.rise + 1.6, course: 3.2, width: 4.2, depth: steps.tread + .9, rough: .012 })
  }
  cores.push(box(steps.halfX * 2 - 1, floor + 1.6, steps.halfZ * 2 - 1, 0, (floor - 1.6) / 2 - .16, 0))
  pave(ground, { left: -steps.halfX, right: steps.halfX, back: -steps.halfZ, front: steps.halfZ, y: floor, slab: 3.2 })
  const treads = 24
  for (let i = 0; i < treads; i++) {
    const h = floor * (1 - (i + .5) / treads), x = steps.halfX + (i + .5) * ramp.run / treads
    for (let z = -ramp.half; z < ramp.half;) { const w = Math.min(2 + ground.rand() * 2, ramp.half - z); ground.block(x, h / 2 - .4, z + w / 2, 1, 0, w - .02, h + .84, ramp.run / treads + .02); z += w }
  }
  for (const s of [-1, 1]) for (const [y, w] of [[0, 2.4]]) {
    for (const f of [1, -1]) stone.wall({ x: steps.halfX + ramp.run / 2 + 1, y: -1, z: s * (ramp.half + .2 + (f * s > 0 ? w : 0)), nx: 0, nz: f, length: ramp.run + 2, height: floor + 1.2 + y, course: 1.4, width: 3, depth: 1.3, rough: .01 })
    stone.wall({ x: steps.halfX + ramp.run + 2, y: -1, z: s * (ramp.half + .2 + w / 2), nx: 1, nz: 0, length: w, height: floor + 1.2, course: 1.4, width: 3, depth: 1.4, rough: .01 })
  }

  // ---- columns
  const shaft = doricColumn(column.radius, column.top - floor, low ? { across: 3, drums: 5, detail: 0 } : {})
  outside.add(scatter(shaft, mats.column, templeColumns().map(([x, z], i) => [x, floor, z, 1, 1, 1, (i % 4) * TAU / 4]), { name: 'Temple columns', shadow: false }))
  outside.add(scatter(doricColumn(porch.radius, column.top - floor, low ? { across: 3, drums: 5, detail: 0 } : {}), mats.column, [-1, 1].flatMap(s => [-1, 1].map(e => [s * porch.x, floor, e * porch.z, 1, 1, 1])), { name: 'Porch columns', shadow: false }))
  shade(outside, columnShade(column.radius, column.top - floor), templeColumns().map(([x, z]) => [x, floor, z, 1, 1, 1]))
  shade(outside, columnShade(porch.radius, column.top - floor), [-1, 1].flatMap(s => [-1, 1].map(e => [s * porch.x, floor, e * porch.z, 1, 1, 1])))

  // ---- entablature: plain beam, triglyphs and metopes, cornice with its studs
  const X = column.x + beam.half, Z = column.z + beam.half
  const sides = [[1, 0, Z * 2, X, 10], [-1, 0, Z * 2, X, 10], [0, 1, X * 2, Z, 24], [0, -1, X * 2, Z, 24]]
  const shields = []
  for (const [nx, nz, length, off, bays] of sides) {
    const at = (u, y, out) => [nx * (off + out) + nz * u, y, nz * (off + out) - nx * u], yaw = Math.atan2(nx, nz)
    // long mouldings come in lengths, as they were cut
    const strip = (list, w, h, d, u, y, out) => { const n = Math.ceil(w / 14); for (let i = 0; i < n; i++) list.push(box(w / n, h, d, ...at(u + ((i + .5) / n - .5) * w, y, out - d / 2), yaw)) }
    stone.wall({ x: nx * off, y: column.top, z: nz * off, nx, nz, length, height: beam.frieze - column.top - .5, course: 3.7, width: 12.9, depth: 1.8, rough: .004 })
    stone.wall({ x: nx * (off - beam.half * 2), y: column.top, z: nz * (off - beam.half * 2), nx: -nx, nz: -nz, length: length - beam.half * 4, height: beam.cornice - column.top, course: 4.2, width: 12.9, depth: 1.8, rough: .004 })
    strip(red, length + .3, .5, .6, 0, beam.frieze - .25, .15)
    strip(white, length - .4, beam.cornice - beam.frieze, .8, 0, (beam.cornice + beam.frieze) / 2, -.34)
    const bay = (length - 2.1) / bays, tall = beam.cornice - beam.frieze
    for (let i = 0; i <= bays; i++) {
      const u = -length / 2 + 1.05 + i * bay
      // three bars, two deep grooves
      for (const k of [-1, 0, 1]) strip(blue, .5, tall - .5, .5, u + k * .66, beam.frieze + tall / 2 - .25, .16)
      strip(blue, 1.9, tall - .5, .3, u, beam.frieze + tall / 2 - .25, -.02); strip(blue, 2.1, .5, .62, u, beam.cornice - .25, .22)
      strip(red, 1.95, .16, .3, u, beam.frieze - .62, .3)
      for (let k = 0; k < 6; k++) white.push(new THREE.CylinderGeometry(.09, .13, .2, 6).translate(...at(u - .8 + k * .32, beam.frieze - .8, .14)))
      if (i < bays && nx > -.5) { const p = at(u + bay / 2, beam.frieze + tall / 2 - .1, -.16); shields.push([...p, 1, 1, 1, yaw]) }
      for (const v of i < bays ? [u, u + bay / 2] : [u]) {
        strip(blue, 2, .22, 1.5, v, beam.cornice + .28, 1.75)
        if (!low) for (let a = 0; a < 3; a++) for (let b = 0; b < 6; b++) white.push(new THREE.CylinderGeometry(.07, .09, .1, 5).translate(...at(v - .8 + b * .32, beam.cornice + .13, .5 + a * .5)))
      }
    }
    strip(white, length + 3.4, .55, 3.2, 0, beam.cornice + .66, 1.7); strip(white, length + 3.9, .75, 3.4, 0, beam.cornice + 1.3, 1.95)
    strip(red, length + 3, .4, 2.6, 0, beam.cornice + .2, .4)
  }
  const shield = lathe([[0, .52], [.5, .46], [.98, .28], [1.2, .1], [1.24, .16], [1.42, .14], [1.44, .02], [1.2, 0]], low ? 20 : 36).rotateX(Math.PI / 2)
  outside.add(scatter(shield, mats.gilt, shields, { name: 'Gilded shields' }))

  // ---- pediments
  const wide = roof.halfZ - .3, up = roof.ridge - .7
  for (const s of [-1, 1]) {
    const face = new THREE.ExtrudeGeometry(new THREE.Shape([[-wide, beam.top], [wide, beam.top], [0, up]].map(p => new THREE.Vector2(...p))), { depth: .8, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s * (X - 2.3) - .4, 0, 0)
    blue.push(face); white.push(box(3.6, .5, wide * 2, s * (X - .4), beam.top + .1, 0))
    const lean = Math.atan(roof.slope), long = wide / Math.cos(lean)
    for (const e of [-1, 1]) for (const [h, d, out, lift, list] of [[.9, 3.6, .1, -.30, white], [.55, 4.3, .25, .36, white], [.3, 3.2, .2, -.95, red]]) list.push(new THREE.BoxGeometry(d, h, long + .6).rotateX(e * lean).translate(s * (X - .2 + out), (beam.top + up) / 2 + lift + .5, e * wide / 2))
  }

  // ---- marble roof with an opening over the pool
  const lean = Math.atan(roof.slope), rows = 24, run = roof.halfZ / rows / Math.cos(lean), full = [], short = [[], []]
  for (let i = 0; i < rows; i++) for (const s of [-1, 1]) {
    const z = (i + .5) * roof.halfZ / rows, y = roofHeight(z) + i % 2 * .004, row = x => [x, y, s * z, 1, 1, 1, 0, s * (lean + .012)]
    if ((i + .9) * roof.halfZ / rows < skylight.half) { short[0].push(row((skylight.x0 - roof.halfX) / 2)); short[1].push(row((skylight.x1 + roof.halfX) / 2)) } else full.push(row(0))
  }
  const step = low ? 2.6 : 1.55
  outside.add(scatter(tileCourse(roof.halfX * 2, step, run), mats.tiles, full, { name: 'Roof tiles', shadow: false }),
    scatter(tileCourse(roof.halfX + skylight.x0, step, run), mats.tiles, short[0], { name: 'Roof tiles', shadow: false }), scatter(tileCourse(roof.halfX - skylight.x1, step, run), mats.tiles, short[1], { name: 'Roof tiles', shadow: false }))
  const slabs = [[-roof.halfX, roof.halfX, skylight.half, roof.halfZ], [-roof.halfX, skylight.x0, 0, skylight.half], [skylight.x1, roof.halfX, 0, skylight.half]]
  shade(outside, merge(slabs.flatMap(([x0, x1, z0, z1]) => [-1, 1].map(s => new THREE.BoxGeometry(x1 - x0, .2, (z1 - z0) / Math.cos(lean)).rotateX(s * lean).translate((x0 + x1) / 2, roofHeight((z0 + z1) / 2) - .15, s * (z0 + z1) / 2)))))
  white.push(box(roof.halfX + skylight.x0, .5, 1.1, (skylight.x0 - roof.halfX) / 2, roof.ridge + .12, 0), box(roof.halfX - skylight.x1, .5, 1.1, (skylight.x1 + roof.halfX) / 2, roof.ridge + .12, 0))
  const finials = []; for (let i = 0; i <= 52; i++) for (const s of [-1, 1]) finials.push([-roof.halfX + i * roof.halfX / 26, beam.top + .1, s * (roof.halfZ + .1), 1.5, 1.5, 1.5, s > 0 ? 0 : Math.PI])
  outside.add(scatter(palmette(1), mats.column, finials, { name: 'Roof palmettes', shadow: false }))
  // gilded cauldrons on the four corners, as Pausanias saw them
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    white.push(box(2.6, 1.4, 2.6, s * (X + .4), beam.top + 1.2, e * (Z + 1)))
    gilt.push(lathe([[0, 0], [.9, 0], [.5, .5], [.4, 1], [1.3, 1.7], [1.75, 2.7], [1.6, 3.5], [1.25, 3.9], [1.55, 4.3], [1.4, 4.3], [0, 3.8]], 28).translate(s * (X + .4), beam.top + 1.9, e * (Z + 1)))
    for (const k of [0, 2.1, 4.2]) gilt.push(new THREE.TorusGeometry(.42, .1, 8, 18).rotateY(k).translate(s * (X + .4) + Math.cos(k) * 1.5, beam.top + 6.2, e * (Z + 1) - Math.sin(k) * 1.5))
  }

  // ---- roof timbers, seen from the hall
  const under = z => roofHeight(z) - .55
  for (const s of [-1, 1]) for (const [x0, x1, z0, z1] of [[-41, skylight.x0, 0, 21], [skylight.x1, 41, 0, 21], [skylight.x0, skylight.x1, skylight.half, 21]]) {
    const q = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, under(z), s * z]), g = new THREE.BufferGeometry(), order = s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
    g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap(i => q[i]), 3)); g.computeVertexNormals(); timber.push(g)
  }
  for (let x = -36; x <= 36; x += 4.5) {
    const open = x > skylight.x0 - .5 && x < skylight.x1 + .5
    for (const s of [-1, 1]) { const a = open ? skylight.half : 0, b = 17.6, l = (b - a) / Math.cos(lean); timber.push(plain(new THREE.BoxGeometry(.75, 1, l)).rotateX(s * lean).translate(x, under((a + b) / 2) - .5, s * (a + b) / 2)) }
    if (!open) timber.push(plain(box(.8, 1.1, 24, x, nave.top + 6.4, 0)), plain(box(.7, under(0) - nave.top - 7, .7, x, (under(0) + nave.top + 6) / 2, 0)))
  }
  for (const z of [skylight.half + .1, 12, 17]) for (const s of [-1, 1]) timber.push(plain(box(76, 1.1, .9, 0, under(z) - 1.4, s * z)))
  for (const [x, s] of [[skylight.x0, -1], [skylight.x1, 1]]) for (const e of [-1, 1]) timber.push(plain(new THREE.BoxGeometry(.8, 1.6, skylight.half / Math.cos(lean) + .5)).rotateX(e * lean).translate(x + s * .5, under(skylight.half / 2) - .3, e * skylight.half / 2))
  // boarded gables close the hall above its end walls
  for (const s of [-1, 1]) timber.push(plain(new THREE.ExtrudeGeometry(new THREE.Shape([[-17.6, 44.9], [17.6, 44.9], [0, 49.1]].map(p => new THREE.Vector2(...p))), { depth: .5, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s * 38.2 - .25, 0, 0)))
  // coffered ceilings of the outer walk and the porches, painted blue with gilded stars
  const stars = []
  const ceiling = (x0, x1, z0, z1) => {
    const nx = Math.round((x1 - x0) / 3.1), nz = Math.max(1, Math.round((z1 - z0) / 3.1)), dx = (x1 - x0) / nx, dz = (z1 - z0) / nz
    blue.push(box(x1 - x0, .3, z1 - z0, (x0 + x1) / 2, 37.9, (z0 + z1) / 2))
    for (let i = 0; i <= nx; i++) white.push(box(.7, .9, z1 - z0, x0 + i * dx, 37.35, (z0 + z1) / 2))
    for (let k = 0; k <= nz; k++) white.push(box(x1 - x0, .9, .7, (x0 + x1) / 2, 37.36, z0 + k * dz))
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) stars.push([x0 + (i + .5) * dx, 37.72, z0 + (k + .5) * dz, 1, 1, 1])
  }
  for (const s of [-1, 1]) { ceiling(-74.4, 74.4, s > 0 ? cella.outer : -29.4, s > 0 ? 29.4 : -cella.outer); ceiling(s > 0 ? cella.end : -74.4, s > 0 ? 74.4 : -cella.end, -cella.outer, cella.outer); ceiling(s > 0 ? 41 : -53, s > 0 ? 53 : -41, -17.5, 17.5) }
  outside.add(scatter(new THREE.ConeGeometry(.5, .16, 8).rotateX(Math.PI), mats.gilt, stars, { name: 'Ceiling stars', shadow: false }))

  // ---- walls of the hall, outside and inside
  const high = 38, inWall = 45
  for (const s of [-1, 1]) {
    stone.wall({ x: 0, y: floor, z: s * cella.outer, nx: 0, nz: s, length: cella.end * 2, height: high - floor, course: 2.1, width: 4.6, depth: 1.3, rough: .008 })
    for (const e of [-1, 1]) {
      stone.wall({ x: e * cella.end, y: floor, z: s * 19, nx: e, nz: 0, length: 3, height: high - floor, course: 2.1, width: 6, depth: 1.3, rough: .006 })
      stone.wall({ x: e * 48.5, y: floor, z: s * cella.inner, nx: 0, nz: -s, length: 15, height: high - floor, course: 2.1, width: 4.6, depth: 1.2, rough: .008 })
    }
    room.wall({ x: 0, y: floor, z: s * cella.inner, nx: 0, nz: -s, length: 76, height: inWall - floor, course: 2.1, width: 4.6, depth: 1.2, rough: .008 })
    cores.push(box(cella.end * 2 - 1.4, inWall - floor - .2, 1, 0, (inWall + floor) / 2, s * 19))
  }
  const opening = y => (y < door.top ? door.half : 0)
  stone.wall({ x: cella.wall[1], y: floor, z: 0, nx: 1, nz: 0, length: 35, height: high - floor, course: 2.1, width: 4.2, depth: 1.2, rough: .006, hole: opening, sill: door.top })
  room.wall({ x: cella.wall[0], y: floor, z: 0, nx: -1, nz: 0, length: 35, height: 45 - floor, course: 2.1, width: 4.2, depth: 1.2, rough: .008, hole: opening, sill: door.top })
  stone.wall({ x: -cella.wall[1], y: floor, z: 0, nx: -1, nz: 0, length: 35, height: high - floor, course: 2.1, width: 4.2, depth: 1.2, rough: .006 })
  room.wall({ x: -cella.wall[0], y: floor, z: 0, nx: 1, nz: 0, length: 35, height: 45 - floor, course: 2.1, width: 4.2, depth: 1.2, rough: .008 })
  cores.push(box(1, 40, 34, -39.5, 25, 0), box(1, 16, 34, 39.5, 37, 0)); for (const s of [-1, 1]) cores.push(box(1, 25, 10.6, 39.5, 16.5, s * 12))
  // porch beams
  for (const s of [-1, 1]) { white.push(box(4.4, 6.8, 35, s * porch.x, column.top + 3.4, 0)); red.push(box(4.8, .4, 35, s * porch.x, column.top + 4.4, 0)) }
  // door frame, and two bronze leaves folded back against the wall
  for (const s of [-1, 1]) for (const [w, d, k] of [[1.5, 4.2, .2], [.7, 4.7, 1.5]]) white.push(box(d, door.top - floor + 1, w, 39.5, (door.top + floor) / 2 + .5, s * (door.half + k + w / 2 - .5)))
  white.push(box(4.2, 1.7, door.half * 2 + 4, 39.5, door.top + .8, 0), box(5.6, .9, door.half * 2 + 6, 39.5, door.top + 2.1, 0), box(6.4, .6, door.half * 2 + 7, 39.5, door.top + 2.9, 0))
  const leaves = [], studs = []
  for (const s of [-1, 1]) {
    const x0 = 31.2, w = 6.3, h = door.top - floor - .4, z = s * (door.half + .7), y0 = floor + .2, f = -s
    leaves.push(box(w, h, .5, x0 + w / 2, y0 + h / 2, z))
    for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) {
      const pw = w / 2 - .5, ph = h / 4 - .6, px = x0 + .3 + pw / 2 + c * (w / 2 - .05), py = y0 + .4 + ph / 2 + r * h / 4
      for (const [a, b, u, v] of [[pw, .22, 0, ph / 2], [pw, .22, 0, -ph / 2], [.22, ph, pw / 2, 0], [.22, ph, -pw / 2, 0], [pw - .8, .12, 0, ph / 2 - .4], [pw - .8, .12, 0, .4 - ph / 2], [.12, ph - .8, pw / 2 - .4, 0], [.12, ph - .8, .4 - pw / 2, 0]]) leaves.push(box(a, b, .18, px + u, py + v, z + f * .32))
      studs.push([px, py, z + f * .27, .82, .82, .82, f > 0 ? 0 : Math.PI])
    }
    for (let r = 0; r <= 4; r++) for (let c = 0; c < 9; c++) studs.push([x0 + .35 + c * .7, y0 + .12 + r * (h - .25) / 4, z + f * .25, .12, .12, .3, f > 0 ? 0 : Math.PI])
  }
  put(hall, merge(leaves), mats.bowl, 'Great doors'); hall.add(scatter(shield, mats.hallGold, studs, { name: 'Door bosses', shadow: false }))

  // ---- two storeys of columns along the nave
  const lower = nave.gallery - 1.6 - floor, upper = nave.top - nave.gallery - .5
  const inside = { across: low ? 3 : 5, drums: 5, flutes: 16, slab: 2.7, detail: low ? 0 : 1 }
  hall.add(scatter(doricColumn(nave.radius, lower, inside), mats.hallColumn, naveColumns().map(([x, z]) => [x, floor, z, 1, 1, 1]), { name: 'Nave columns', shadow: false }),
    scatter(doricColumn(nave.radius * .8, upper, inside), mats.hallColumn, naveColumns().map(([x, z]) => [x, nave.gallery + .5, z, 1, 1, 1]), { name: 'Gallery columns', shadow: false }))
  shade(hall, columnShade(nave.radius, lower), naveColumns().map(([x, z]) => [x, floor, z, 1, 1, 1]))
  for (const s of [-1, 1]) {
    inner.push(box(76, 1.6, 2.2, 0, nave.gallery - .8, s * nave.z), box(76, .5, 2.7, 0, nave.gallery + .25, s * nave.z), box(76, .5, 5, 0, nave.gallery - .25, s * 15), box(76, 2, 2, 0, nave.top + 1, s * nave.z), box(76, .5, 2.6, 0, nave.top + 2.2, s * nave.z))
    for (const [x] of naveColumns().filter((_, i) => i % 2)) { const y = roofHeight(nave.z) - 1.6; timber.push(plain(box(.9, y - nave.top - 2.4, .9, x, (y + nave.top + 2.4) / 2, s * nave.z))) }
    for (let x = -34; x < 35; x += 2.25) inner.push(box(.16, 1.5, .16, x, nave.gallery + 1.2, s * (nave.z - .5)))
    inner.push(box(76, .22, .34, 0, nave.gallery + 2, s * (nave.z - .5)))
  }
  const gold = []
  // painted bands along the walls
  for (const s of [-1, 1]) for (const [y, h, list] of [[6.6, 4.6, innerRed], [16.2, 1.1, innerBlue], [34.2, 1.5, innerBlue]]) { list.push(box(76, h, .12, 0, y, s * (cella.inner - .02))); for (const e of [-1, 1]) gold.push(box(76, .14, .2, 0, y + e * h / 2, s * (cella.inner - .04))) }
  for (const s of [-1, 1]) for (const y of [nave.gallery - 1.45, nave.gallery + .42, nave.top + .2, nave.top + 1.9]) gold.push(box(76, .12, .1, 0, y, s * (nave.z - 1.12 - (y > nave.gallery && y < 20 ? .26 : 0))))
  put(hall, merge(gold), mats.hallGold, 'Gilded bands', false)
  pave(polished, { left: -38, right: 38, back: -cella.inner, front: cella.inner, y: floor + .05, slab: 3.4 })

  // ---- purple curtain behind the god
  const cloth = new THREE.PlaneGeometry(23, 33, low ? 60 : 200, 12).rotateY(Math.PI / 2).translate(-35.4, 20.6, 0), p = cloth.attributes.position
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i), t = (37 - y) / 33; p.setX(i, p.getX(i) + Math.sin(z * 3.1 + .6 * Math.sin(z * .9)) * (.22 + .22 * t) + Math.sin(z * 1.27 + 2) * .22 * t) }
  cloth.computeVertexNormals(); put(hall, cloth, mats.curtain, 'Purple curtain')
  inner.push(new THREE.CylinderGeometry(.22, .22, 24, 12).rotateX(Math.PI / 2).translate(-35.4, 37.2, 0))

  outside.add(stone.mesh(mats.temple, { name: 'Temple stonework' }), ground.mesh(mats.paving, { name: 'Temple floor', shadow: false }))
  hall.add(room.mesh(mats.hallBlocks, { name: 'Hall walls', shadow: false }), polished.mesh(mats.hallFloor, { name: 'Hall floor', shadow: false }))
  put(outside, merge(cores), mats.core, 'Temple cores'); put(outside, merge(white), mats.column, 'Cut marble'); put(outside, merge(blue), mats.blue, 'Blue paint'); put(outside, merge(red), mats.red, 'Red paint'); put(outside, merge(gilt), mats.gilt, 'Gilded cauldrons')
  put(hall, mergeGeometries(timber.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n })), mats.timber, 'Roof timbers'); put(hall, merge(inner), mats.hallColumn, 'Galleries', false); put(hall, merge(innerBlue), mats.hallBlue, 'Blue bands', false); put(hall, merge(innerRed), mats.hallRed, 'Red bands', false)
  return { outside, hall, put }
}
