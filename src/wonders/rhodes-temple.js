import * as THREE from 'three'
import { Masonry } from './masonry.js'
import { pave } from './town-kit.js'
import { columnShade, doricColumn, palmette, tileCourse } from './olympia-temple.js'
import { TEMPLE, TERRACE, templeColumns, templeRoof } from './rhodes-layout.js'
import { TAU, Yard, around, box, lathe, merge, ray, rosette, sunburst } from './rhodes-kit.js'

// The Temple of Helios from outside: three great steps, forty-two fluted columns, a painted frieze of sun
// shields, gables with the rising sun, and marble tiles. The hall within is in rhodes-hall.js.

const MID = 224, F = TEMPLE.floor

/** A wall face with the tall windows of the side walls left out. */
export function windowedWall(m, x, nx, z0, z1, top, options) {
  const { light } = TEMPLE, cuts = light.z.map(z => [z - light.half, z + light.half]), part = (a, b, y0, y1) => m.wall({ x, y: y0, z: (a + b) / 2, nx, nz: 0, length: b - a, height: y1 - y0, course: 1.86, width: 3.8, depth: .9, rough: .006, ...options })
  let at = z0
  for (const [a, b] of cuts) { part(at, a, F, top); part(a, b, F, light.y0); part(a, b, light.y1, top); at = b }
  part(at, z1, F, top)
}
export const doorHole = y => (y < TEMPLE.door.top ? TEMPLE.door.half : 0)
export const roundHole = y => { const { window: w } = TEMPLE, d = Math.abs(y - w.y); return d < w.radius ? Math.sqrt(w.radius ** 2 - d * d) : 0 }

export function createSunTemple(parent, mats, quality) {
  const yard = new Yard(parent, 'Temple of Helios', quality), { low } = yard
  const { steps, column, beam, roof, cella, door, window: round, light, ceiling } = TEMPLE
  const stone = new Masonry(811, yard.low ? 1.6 : 1), ground = new Masonry(812, yard.low ? 1.6 : 1), white = yard.of(mats.carved), blue = yard.of(mats.blue), red = yard.of(mats.red), gilt = yard.of(mats.gilt), small = yard.of(mats.carved, false), tint = yard.of(mats.blue, false), warm = yard.of(mats.red, false)
  const put = (list, w, h, d, nx, nz, u, y, out, off) => list.push(box(w, h, d, nx * (off + out - d / 2) + nz * u, y, MID + nz * (off + out - d / 2) - nx * u, Math.atan2(nx, nz)))

  // ---- steps, with a flight of ordinary stairs before and behind
  const Z = (steps.z1 - steps.z0) / 2
  for (let i = 0; i < steps.count; i++) {
    const out = (steps.count - 1 - i) * steps.tread
    around(steps.halfX + out, Z + out, (nx, nz, length, off) => stone.wall({ x: nx * off, y: TERRACE.top + i * steps.rise, z: MID + nz * off, nx, nz, length, height: steps.rise, course: 2, width: 3.6, depth: steps.tread + .8, rough: .01 }))
  }
  pave(ground, { left: -steps.halfX, right: steps.halfX, back: steps.z0, front: steps.z1, y: F, slab: 2.7 })
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    const h = steps.count * steps.rise / 9, z = s * (Z + (9 - i) * .62 - .5)
    for (let x = -8; x < 8;) { const w = Math.min(1.8 + ground.rand() * 2, 8 - x); ground.block(x + w / 2, TERRACE.top + (i + .5) * h, MID + z, 0, s, w - .02, h, 1.0); x += w }
  }

  // ---- columns
  const tall = column.top - F, rows = templeColumns().map(([x, z], i) => [x, F, z, 1, 1, 1, (i % 5) * TAU / 5])
  yard.near([[doricColumn(column.radius, tall, { drums: 8 }), 58], [doricColumn(column.radius, tall, { across: 3, drums: 4, detail: 0 }), 150], [doricColumn(column.radius, tall, { across: 2, flutes: 16, drums: 1, detail: 0 })]], mats.carved, rows, 'Temple columns', { shadow: false })
  yard.shade(columnShade(column.radius, tall), rows)

  // ---- entablature
  const X = column.x + beam.half, L = (column.z1 - column.z0) / 2 + beam.half, h = beam.cornice - beam.frieze, shields = [], drops = []
  around(X, L, (nx, nz, length, off) => {
    const add = (list, w, tall_, d, u, y, out) => put(list, w, tall_, d, nx, nz, u, y, out, off)
    stone.wall({ x: nx * off, y: column.top, z: MID + nz * off, nx, nz, length, height: beam.frieze - column.top - .3, course: 2.4, width: 6, depth: 1.5, rough: .004 })
    stone.wall({ x: nx * (off - beam.half * 2), y: column.top, z: MID + nz * (off - beam.half * 2), nx: -nx, nz: -nz, length: length - beam.half * 4, height: beam.cornice - column.top, course: 2.6, width: 6, depth: 1.4, rough: .004 })
    add(red, length + .2, .3, .5, 0, beam.frieze - .15, .1); add(blue, length - .3, h, .6, 0, (beam.frieze + beam.cornice) / 2, -.22)
    const bays = Math.round(length / 3.1), bay = (length - 1.3) / bays
    for (let i = 0; i <= bays; i++) {
      const u = -length / 2 + .65 + i * bay
      for (const k of [-1, 0, 1]) add(white, .34, h - .3, .5, u + k * .46, beam.frieze + h / 2 - .15, .14)
      add(tint, 1.3, h - .3, .3, u, beam.frieze + h / 2 - .15, -.02); add(white, 1.45, .3, .56, u, beam.cornice - .15, .2)
      if (i < bays) shields.push([nx * (off - .16) + nz * (u + bay / 2), beam.frieze + h / 2 - .1, MID + nz * (off - .16) - nx * (u + bay / 2), 1, 1, 1, Math.atan2(nx, nz)])
      for (const v of i < bays ? [u, u + bay / 2] : [u]) add(tint, 1.2, .16, 1, v, beam.cornice + .18, 1.2)
      if (!low) for (let k = 0; k < 4; k++) drops.push([nx * (off + .06) + nz * (u - .45 + k * .3), beam.frieze - .42, MID + nz * (off + .06) - nx * (u - .45 + k * .3), 1, 1, 1])
    }
    add(white, length + 2.5, .42, 2.2, 0, beam.cornice + .45, 1.2); add(white, length + 2.9, .5, 2.4, 0, beam.cornice + .92, 1.42); add(gilt, length + 2.96, .09, .3, 0, beam.cornice + .70, 1.46); add(warm, length + 2.2, .3, 1.8, 0, beam.cornice + .12, .3)
    white.push(box(nz ? length : 2.8, beam.top - beam.cornice, nz ? 2.8 : length, nx * (off - 1.5), (beam.top + beam.cornice) / 2, MID + nz * (off - 1.5)))
  })
  yard.near([[sunburst(1.02, 16), 90], [lathe([[0, .3], [.5, .2], [.62, .05], [.95, .02]], 14).rotateX(Math.PI / 2)]], mats.gilt, shields, 'Sun shields', { shadow: false })
  yard.many(new THREE.CylinderGeometry(.06, .10, .22, 6), mats.carved, drops, 'Drops', false)

  // ---- gables: the sun rising over gilded waves, on blue
  const wide = roof.halfX - .5, up = roof.ridge - .5, lean = Math.atan((roof.ridge - beam.top) / roof.halfX), long = roof.halfX / Math.cos(lean)
  for (const s of [-1, 1]) {
    const z = MID + s * (L - .9)
    blue.push(new THREE.ExtrudeGeometry(new THREE.Shape([[-wide, beam.top], [wide, beam.top], [0, up]].map(p => new THREE.Vector2(...p))), { depth: .5, bevelEnabled: false }).translate(0, 0, z - .25))
    white.push(box(wide * 2, .35, 2.4, 0, beam.top + .1, MID + s * (L + .1)))
    for (const e of [-1, 1]) for (const [tall_, d, out, lift, list] of [[.6, 2.6, .25, -.05, white], [.36, 3, .45, .42, white], [.2, 2.2, .3, -.44, red], [.1, .3, .62, .22, gilt]]) list.push(new THREE.BoxGeometry(long + .3, tall_, d).rotateZ(-e * lean).translate(e * roof.halfX / 2, (beam.top + roof.ridge) / 2 + lift - .1, MID + s * (L + out - .2)))
    const flip = s < 0 ? Math.PI : 0, y = beam.top + .3
    const half = [new THREE.SphereGeometry(2.0, 30, 12, 0, Math.PI, 0, Math.PI).rotateY(0).scale(1, 1, .4)]
    for (let i = 0; i < 13; i++) { const a = (i / 12 - .5) * Math.PI * .98; half.push(ray((i % 2 ? 1.7 : 3) * (.72 + .28 * Math.cos(a)), .62).translate(0, 2.25, 0).rotateZ(a)) }
    gilt.push(merge(half).rotateY(flip).translate(0, y, z + s * .3))
    for (const e of [-1, 1]) for (let i = 0; i < 7; i++) { const size = 1.9 - i * .23; gilt.push(new THREE.TorusGeometry(size * .42, size * .09, 6, 16, Math.PI * 1.4).rotateZ(e > 0 ? -.3 : -.1).translate(e * (4.6 + i * 1.75), y + size * .3, z + s * .4)) }
    // gilded sun over the ridge, palms at the corners
    gilt.push(sunburst(2.3, 20).rotateY(flip).translate(0, roof.ridge + 2.3, MID + s * (L + .5)), box(.6, 1.2, .6, 0, roof.ridge + .4, MID + s * (L + .5)))
    for (const e of [-1, 1]) gilt.push(palmette(2.2).translate(e * (roof.halfX - .6), beam.top + .5, MID + s * (L + .7)))
  }

  // ---- marble tiles
  const n = low ? 10 : 15, run = long / n, courses = []
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const x = (i + .5) * roof.halfX / n; courses.push([s * x, templeRoof(x) + .12, MID, 1, 1, 1, 0, 0, -s * (lean - .012)]) }
  yard.many(tileCourse(roof.z1 - roof.z0 - 1, low ? 3.4 : 2.1, run).rotateY(Math.PI / 2), mats.tiles, courses, 'Roof tiles', false)
  yard.shade(merge([-1, 1].map(s => new THREE.BoxGeometry(long, .2, roof.z1 - roof.z0).rotateZ(-s * lean).translate(s * roof.halfX / 2, (beam.top + roof.ridge) / 2 - .1, MID))))
  white.push(box(.9, .4, roof.z1 - roof.z0, 0, roof.ridge + .25, MID))
  const fins = []; for (let i = 0; i <= 30; i++) for (const s of [-1, 1]) fins.push([s * (roof.halfX + .1), beam.top + .15, roof.z0 + 1.5 + i * (roof.z1 - roof.z0 - 3) / 30, 1.1, 1.1, 1.1, s * Math.PI / 2])
  yard.many(palmette(1), mats.carved, fins, 'Roof palmettes', false)

  // ---- coffered ceiling of the walk around the hall
  const stars = [], coffers = (x0, x1, z0, z1) => {
    const nx = Math.max(1, Math.round((x1 - x0) / 2.9)), nz = Math.max(1, Math.round((z1 - z0) / 2.9)), dx = (x1 - x0) / nx, dz = (z1 - z0) / nz
    tint.push(box(x1 - x0, .2, z1 - z0, (x0 + x1) / 2, ceiling + .1, (z0 + z1) / 2))
    for (let i = 0; i <= nx; i++) small.push(box(.55, .6, z1 - z0, x0 + i * dx, ceiling - .25, (z0 + z1) / 2)); for (let k = 0; k <= nz; k++) small.push(box(x1 - x0, .58, .55, (x0 + x1) / 2, ceiling - .25, z0 + k * dz))
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) stars.push([x0 + (i + .5) * dx, ceiling - .02, z0 + (k + .5) * dz, .8, .8, .8])
  }
  const outer = cella.half + cella.thick, in_ = column.x - beam.half, ends = [column.z0 + beam.half, cella.z0 - .8, cella.z1 + .8, column.z1 - beam.half]
  for (const s of [-1, 1]) coffers(s < 0 ? -in_ : outer, s < 0 ? -outer : in_, ends[0], ends[3])
  coffers(-outer, outer, ends[0], ends[1]); coffers(-outer, outer, ends[2], ends[3]); yard.many(rosette(1), mats.gilt, stars, 'Ceiling flowers', false)

  // ---- the hall's outer walls, its door and its round window
  const z0 = cella.z0 - .8, z1 = cella.z1 + .8, wall = { nx: 0, length: outer * 2, height: ceiling - F, y: F, x: 0, width: 3.8, depth: .9, rough: .006 }
  for (const s of [-1, 1]) windowedWall(stone, s * outer, s, z0, z1, ceiling)
  stone.wall({ ...wall, z: z0, nz: -1, course: 1.86, hole: doorHole, sill: door.top }); stone.wall({ ...wall, z: z1, nz: 1, course: .93, width: 2.6, hole: roundHole })
  for (const s of [-1, 1]) {
    // painted bands, corner pilasters, frames of the side windows with bronze gratings
    for (const [y, tall_, list] of [[F + .55, 1.1, white], [F + 20.7, 1.5, tint], [F + 19.8, .22, gilt], [F + 21.6, .22, gilt]]) { list.push(box(.16, tall_, z1 - z0, s * (outer + .06), y, (z0 + z1) / 2)); for (const [z, e] of [[z0, -1], [z1, 1]]) for (const a of e < 0 && y < F + 2 ? [-1, 1] : [0]) list.push(a ? box(outer - door.half - 1, tall_, .16, a * (outer + door.half + 1) / 2, y, z + e * .06) : box(outer * 2, tall_, .16, 0, y, z + e * .06)) }
    for (const z of [z0, z1]) white.push(box(1.5, ceiling - F, 1.5, s * (outer - .55), (ceiling + F) / 2, z + (z === z0 ? .55 : -.55)))
    for (const z of light.z) {
      const mid = (light.y0 + light.y1) / 2, tall_ = light.y1 - light.y0
      for (const e of [-1, 1]) white.push(box(2.1, tall_ + 1, .5, s * (cella.half + .8), mid, z + e * (light.half + .2))); white.push(box(2.3, .6, light.half * 2 + 1.7, s * (cella.half + .8), light.y1 + .3, z), box(2.4, .5, light.half * 2 + 1.7, s * (cella.half + .8), light.y0 - .25, z))
      const bars = yard.of(mats.leaves); for (let i = 1; i < 5; i++) bars.push(box(.09, tall_, .09, s * (cella.half + .8), mid, z - light.half + i)); for (let i = 1; i < 5; i++) bars.push(box(.09, .09, light.half * 2, s * (cella.half + .8), light.y0 + i * tall_ / 5, z))
    }
    white.push(box(.9, door.top - F + .8, 2.6, s * (door.half + .4), (door.top + F) / 2 + .4, cella.z0 - .2), box(.4, door.top - F, 2.9, s * (door.half + 1.05), (door.top + F) / 2, cella.z0 - .2)); gilt.push(box(.1, door.top - F, .1, s * (door.half + .85), (door.top + F) / 2, cella.z0 - 1.62))
  }
  white.push(box(door.half * 2 + 3.4, 1.3, 2.7, 0, door.top + .65, cella.z0 - .2), box(door.half * 2 + 4.8, .5, 3.6, 0, door.top + 1.6, cella.z0 - .5)); gilt.push(sunburst(1.6, 16).rotateY(Math.PI).translate(0, door.top + 3.6, z0 - .1), box(door.half * 2 + 3, .16, .1, 0, door.top + 1.2, cella.z0 - 1.6))
  // a deep ring of cut stone hides where the courses meet the round opening
  const ring = new THREE.Shape().absarc(0, 0, round.radius + 1.05, 0, TAU, false); ring.holes.push(new THREE.Path().absarc(0, 0, round.radius - .12, 0, TAU, true))
  white.push(new THREE.ExtrudeGeometry(ring, { depth: 2, bevelEnabled: true, bevelSize: .1, bevelThickness: .12, bevelSegments: 1, curveSegments: 40 }).translate(0, round.y, cella.z1 - 1))
  for (const s of [-1, 1]) gilt.push(new THREE.TorusGeometry(round.radius + .5, .13, 6, 64).translate(0, round.y, cella.z1 + s * 1.14)); for (let i = 0; i < 28; i++) gilt.push(ray(i % 2 ? .8 : 1.5, .7).translate(0, round.radius + 1.2, 0).rotateZ(i / 28 * TAU).translate(0, round.y, z1 + .02))
  white.push(box(outer * 2 - 1, .5, z1 - z0 - 1, 0, ceiling + .5, (z0 + z1) / 2))

  yard.masonry(stone, mats.marble, 'Temple stonework'); yard.masonry(ground, mats.marble, 'Temple floor', false); yard.finish()
  return yard
}
