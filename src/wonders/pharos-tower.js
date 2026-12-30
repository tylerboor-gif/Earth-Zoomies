import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { Masonry } from './masonry.js'
import { crenellate, flutedColumn, roundTower, stonePlatform } from './town-kit.js'
import { coarser, detailReach, scatterByDistance } from './detail.js'
import { scatter } from './flora.js'
import { createEmbers, createFlame, createLamps, createSmoke } from './pharos-fire.js'
import { COURT, COURT_TOWERS, PODIUM, TOWER, rampHeight } from './pharos-layout.js'

// The great tower: fortified court, square storey, octagon, drum and lantern, hollow from the
// door to the fire, with the fuel ramp winding up inside. Sizes come from pharos-layout.js.

const { square, octagon, round, lantern, door, window: west, ramp } = TOWER
const TAU = Math.PI * 2
const plain = g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n }
const merge = list => mergeGeometries(list.map(plain))
const arch = hole => y => (y < hole.foot || y > hole.spring + hole.half ? 0 : y < hole.spring ? hole.half : Math.sqrt(hole.half ** 2 - (y - hole.spring) ** 2))
const box = (w, h, d, x, y, z, yaw = 0) => new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z)

/** A glowing lattice window; see mats.lit. */
export function litPane(w, h, d, x, y, z, yaw = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), uv = g.attributes.uv, c = new Float32Array(uv.count * 4), n = Math.abs(Math.sin(x * 12.9 + y * 7.3 + z * 4.1) * 437.5) % 1
  for (let i = 0; i < uv.count; i++) c.set([uv.getX(i) * 2 - 1, uv.getY(i) * 2 - 1, n, h / 2], i * 4)
  g.setAttribute('cell', new THREE.BufferAttribute(c, 4))
  return g.rotateY(yaw).translate(x, y, z)
}

/** Wedge stones around an arch in a wall facing +x, centred on z = 0. */
function voussoirs(list, hole, x, thick, depth) {
  const n = 15
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI + .008, a1 = (i + 1) / n * Math.PI - .008, key = i === (n - 1) / 2 ? .45 : 0, r0 = hole.half - .04, r1 = hole.half + thick + key
    const s = new THREE.Shape([[r0, a0], [r1, a0], [r1, a1], [r0, (a0 + a1) / 2 + (a1 - a0) / 2]].map(([r, a]) => new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)))
    list.push(new THREE.ExtrudeGeometry(s, { depth: depth + key * .5, bevelEnabled: true, bevelSize: .04, bevelThickness: .04, bevelSegments: 1 }).rotateY(Math.PI / 2).translate(x - depth, hole.spring, 0))
  }
  for (const s of [-1, 1]) for (let y = hole.foot; y < hole.spring - .1; y += (hole.spring - hole.foot) / 5) {
    const h = (hole.spring - hole.foot) / 5; list.push(box(depth, h - .03, thick, x - depth / 2, y + h / 2, s * (hole.half + thick / 2 - .04)))
  }
}

/** Lining of a passage through a wall, from x0 to x1: jambs, vault and floor, facing inwards. */
function passage(hole, x0, x1) {
  const line = [[-hole.half, hole.foot]]
  for (let i = 0; i <= 18; i++) { const a = Math.PI - i / 18 * Math.PI; line.push([Math.cos(a) * hole.half, hole.spring + Math.sin(a) * hole.half]) }
  line.push([hole.half, hole.foot], [-hole.half, hole.foot])
  const v = []
  for (let i = 0; i + 1 < line.length; i++) {
    const [z0, y0] = line[i], [z1, y1] = line[i + 1]
    for (const [x, z, y] of [[x0, z0, y0], [x1, z0, y0], [x1, z1, y1], [x0, z0, y0], [x1, z1, y1], [x0, z1, y1]]) v.push(x, y, z)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals()
  return g
}

/** The fuel ramp: a ribbon with a floor, an inner cheek and an underside. */
function rampGeometry() {
  const v = [], quad = (a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d)
  const at = (k, t, turn, drop) => {
    const side = Math.floor(t * 4) % 4, u = (t * 4 - Math.floor(t * 4)) * 2 - 1
    const x = [-u, -1, u, 1][side] * k, z = [1, -u, -1, u][side] * k
    return [x, square.from + (turn + t) * ramp.pitch - drop, z]
  }
  const n = 96
  for (let turn = 0; turn < ramp.turns; turn++) for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n - 1e-6
    if (square.from + (turn + t1) * ramp.pitch > square.to - 4) break
    const [a, b, c, d] = [at(ramp.inner, t0, turn, 0), at(ramp.inner, t1, turn, 0), at(ramp.outer + .3, t1, turn, 0), at(ramp.outer + .3, t0, turn, 0)]
    const drop = turn || t0 > .02 ? .75 : .3, low = p => [p[0], p[1] - drop, p[2]], kerb = p => [p[0], p[1] + .42, p[2]], inset = (p, k) => [p[0] * k, p[1], p[2] * k]
    quad(a, d, c, b)
    quad(low(a), low(b), low(c), low(d))
    quad(kerb(inset(a, .97)), kerb(inset(b, .97)), low(inset(b, .97)), low(inset(a, .97)))
    quad(kerb(inset(a, .97)), kerb(inset(a, 1.01)), kerb(inset(b, 1.01)), kerb(inset(b, .97)))
    quad(kerb(inset(a, 1.01)), inset(a, 1.01), inset(b, 1.01), kerb(inset(b, 1.01)))
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals()
  return g
}

const slabWithHole = (outer, inner, bottom, top) => {
  const s = new THREE.Shape(outer.map(p => new THREE.Vector2(...p))); s.holes.push(new THREE.Path(inner.map(p => new THREE.Vector2(...p))))
  return new THREE.ExtrudeGeometry(s, { depth: top - bottom, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0)
}
const polygon = (sides, apothem, turn = 0) => Array.from({ length: sides }, (_, i) => { const a = (i + .5) / sides * TAU + turn, r = apothem / Math.cos(Math.PI / sides); return [Math.cos(a) * r, Math.sin(a) * r] })

function inscription(anisotropy) {
  const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 512
  const c = canvas.getContext('2d')
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '600 128px "Gill Sans", "Optima", "Trebuchet MS", sans-serif'
  // Strabo and Lucian: "Sostratos of Knidos, son of Dexiphanes, to the Saviour Gods, for those who sail the seas"
  ;['ΣΩΣΤΡΑΤΟΣ ΔΕΞΙΦΑΝΟΥΣ ΚΝΙΔΙΟΣ', 'ΘΕΟΙΣ ΣΩΤΗΡΣΙΝ', 'ΥΠΕΡ ΤΩΝ ΠΛΩΙΖΟΜΕΝΩΝ'].forEach((t, i) => c.fillText(t, 1024, 92 + i * 164, 1980))
  const t = new THREE.CanvasTexture(canvas); t.anisotropy = anisotropy
  return t
}

export function createPharosTower(scene, mats, { quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const low = quality === 'low' || quality === 0, reach = detailReach(quality), byDistance = []
  const group = new THREE.Group(); group.name = 'Lighthouse of Alexandria'; scene.add(group)
  const add = (geometry, material, name, { shadow = true, receive = true } = {}) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = receive; group.add(m); return m }
  const walls = new Masonry(301), pale = new Masonry(302), floor = new Masonry(303), inner = new Masonry(304)
  const cores = [], trim = [], lining = [], dark = [], glass = [], roofs = [], lamps = [], columns = [], shortColumns = []

  // ---- fortified court
  const { half: C, top: courtTop, wall: courtWall, gate } = COURT
  cores.push(stonePlatform(walls, floor, { left: -C, right: C, back: -C, front: C, bottom: -4, top: courtTop, course: 1.05, width: 2.2, slab: 2.6, cornice: true }))
  const curtain = (x, z, nx, nz, length) => {
    for (const f of [1, -1]) walls.wall({ x: x - (f < 0 ? nx * 2.8 : 0), y: courtTop, z: z - (f < 0 ? nz * 2.8 : 0), nx: nx * f, nz: nz * f, length, height: courtWall - courtTop, course: 1.05, width: 2, depth: 1.45 })
    crenellate(walls, { x, y: courtWall, z, nx, nz, length })
  }
  for (const s of [-1, 1]) {
    curtain(0, s * C, 0, s, C * 2)
    for (const e of [-1, 1]) {
      curtain(e * C, s * (C + gate) / 2, e, 0, C - gate)
      // gate piers with fire bowls
      for (const f of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        pale.wall({ x: e * (C - 1.4) + f[0] * 2.3, y: courtTop, z: s * (gate + 1.4) + f[1] * 2.3, nx: f[0], nz: f[1], length: 4.6, height: 7.6, course: 1.05, width: 1.7, depth: 1.2, rough: .02 })
        pale.wall({ x: e * (C - 1.4) + f[0] * 2.75, y: courtTop + 7.6, z: s * (gate + 1.4) + f[1] * 2.75, nx: f[0], nz: f[1], length: 5.5, height: .8, course: .8, width: 2.6, depth: 2.8, rough: .01 })
      }
      lamps.push([e * (C - 1.4), courtTop + 10.1, s * (gate + 1.4), 5, .5])
      roofs.push(new THREE.LatheGeometry([[0, 0], [.9, 0], [.35, .3], [1.5, 1.2], [1.7, 1.3], [1.4, 1.15], [0, .9]].map(p => new THREE.Vector2(...p)), 20).translate(e * (C - 1.4), courtTop + 8.4, s * (gate + 1.4)))
    }
  }
  for (const [x, z] of COURT_TOWERS) {
    cores.push(roundTower(walls, { x, y: -3, z, radius: 7.6, height: 23.6, course: 1, width: 1.5, batter: .022 }))
    for (let i = 0; i < 10; i++) { const a = i * 2.4 + x, y = 2 + i * 1.75, k = 7.6 - (y + 3) * .022 + .02; dark.push(box(.24, 1.9, .55, x + Math.cos(a) * k, y, z + Math.sin(a) * k, -a)) }
    lamps.push([x, 24.4, z, 3.4, .4])
  }
  // colonnades along the north and south walls of the court
  for (const s of [-1, 1]) {
    for (let x = -40; x <= 40; x += 5) shortColumns.push([x, courtTop, s * 42.6, 1, 1, 1])
    trim.push(box(86, 1, 1.5, 0, courtTop + 5.5, s * 42.6))
    const roof = box(88, .35, 9.4, 0, 0, 0).rotateX(s * .16).translate(0, courtTop + 7, s * 45.4); roofs.push(roof)
    for (let x = -35; x <= 35; x += 10) lamps.push([x, courtTop + 4.1, s * 44.4, 2.4, .4])
  }

  // ---- podium and its stairs
  cores.push(stonePlatform(pale, floor, { left: -PODIUM.half, right: PODIUM.half, back: -PODIUM.half, front: PODIUM.half, bottom: courtTop, top: PODIUM.top, course: 1.1, width: 2.8, slab: 2.6, cornice: true }))
  const steps = 26
  for (const e of [-1, 1]) for (let i = 0; i < steps; i++) {
    const h = (PODIUM.top - courtTop) * (1 - (i + .5) / steps), x = e * (PODIUM.half + (i + .5) * PODIUM.run / steps)
    for (let z = -PODIUM.stair; z < PODIUM.stair;) { const w = Math.min(1.9 + floor.rand() * 2, PODIUM.stair - z); floor.block(x, courtTop + h / 2, z + w / 2, e, 0, w - .02, h + .02, .62); z += w }
    if (i % 5 === 2) for (const s of [-1, 1]) { pale.block(x, courtTop + h / 2 + .5, s * (PODIUM.stair + .8), e, 0, 1.6, h + 1, 3); pale.block(x, courtTop + h / 2 + .5, s * (PODIUM.stair + .8), 0, s, 3, h + 1, 1.6); pale.block(x, courtTop + h / 2 + .5, s * (PODIUM.stair + .8), 0, -s, 3, h + 1, 1.6) }
  }

  // ---- a storey with sides walls: outside face, inside face, string courses
  const storey = (tier, sides, { course, width, hollow = arch, belts, openings = {} }) => {
    const height = tier.to - tier.from, spread = Math.tan(Math.PI / sides)
    for (let i = 0; i < sides; i++) {
      const a = i / sides * TAU, nx = Math.round(Math.cos(a) * 1e6) / 1e6, nz = Math.round(Math.sin(a) * 1e6) / 1e6, hole = openings[i] ? hollow(openings[i]) : null, sill = openings[i]?.foot
      pale.wall({ x: nx * tier.half, y: tier.from, z: nz * tier.half, nx, nz, length: tier.half * 2 * spread, height, batter: tier.batter, taper: tier.batter * spread, course, width, depth: 1.2, rough: .045, hole, sill })
      // the inside is a mirror of the wall, facing the shaft
      inner.wall({ x: nx * tier.inner, y: tier.from, z: nz * tier.inner, nx: -nx, nz: -nz, length: tier.inner * 2 * spread + .5, height, course: course * 1.05, width: width * .95, depth: .8, rough: .06, hole, sill })
      for (const [y, out, tall] of belts) {
        const r = tier.half - (y - tier.from) * tier.batter
        for (const [k, dy, th] of [[out, 0, tall * .55], [out + .35, tall * .55, tall * .45]]) pale.wall({ x: nx * (r + k), y: y + dy, z: nz * (r + k), nx, nz, length: (r + k) * 2 * spread, height: th, course: th * 1.3, width: 3.2, depth: k + 1.1, rough: .012 })
      }
    }
  }
  storey(square, 4, { course: 1.25, width: 2.5, openings: { 0: door, 2: west }, belts: [[15, .9, 1.7], [35.2, .35, 1.1], [55.4, .35, 1.1], [73.4, .5, 1.5], [75.3, 1.1, 1.7]] })
  storey(octagon, 8, { course: 1.1, width: 2, belts: [[77, .55, 1.4], [93, .3, .9], [108, .45, 1.1], [109.5, .9, 1.5]] })
  storey(round, 24, { course: 1, width: 1.5, belts: [[111, .4, 1.1], [119.5, .2, .7], [127, .35, .9], [128, .8, 1]] })

  // dark backing between the two skins, so no gap shows daylight
  const shell = (sides, r0, r1, y0, y1) => new THREE.CylinderGeometry(r1 / Math.cos(Math.PI / sides), r0 / Math.cos(Math.PI / sides), y1 - y0, sides, 1, true).rotateY(Math.PI / sides + (sides === 4 ? 0 : 0)).translate(0, (y0 + y1) / 2, 0)
  cores.push({ geometry: shell(8, octagon.half - .6, octagon.half - .6 - 34 * octagon.batter, 77, 111).rotateY(Math.PI / 8 * 0) }, { geometry: shell(24, 7.3, 6.9, 111, 129) })
  for (let i = 0; i < 4; i++) {
    const hole = { 0: door, 2: west }[i], r = square.half - .55, h = square.to - square.from, top = r - h * square.batter
    const s = new THREE.Shape([[-r, square.from], [r, square.from], [top, square.to], [-top, square.to]].map(p => new THREE.Vector2(...p)))
    if (hole) { const p = new THREE.Path(); p.moveTo(-hole.half, hole.foot + .01).lineTo(hole.half, hole.foot + .01).lineTo(hole.half, hole.spring).absarc(0, hole.spring, hole.half, 0, Math.PI, false).lineTo(-hole.half, hole.foot + .01); s.holes.push(p) }
    const g = new THREE.ShapeGeometry(s, 20), p = g.attributes.position
    for (let k = 0; k < p.count; k++) p.setZ(k, r - (p.getY(k) - square.from) * square.batter)
    g.rotateY(Math.PI / 2 - i * Math.PI / 2 * -1); g.computeVertexNormals(); cores.push({ geometry: g.toNonIndexed() })
  }

  // ---- great door and the sunset window
  const halfAt = y => square.half - (y - square.from) * square.batter
  voussoirs(trim, door, halfAt(20) + .5, 1.5, 1.6)
  // each passage is lined with real blocks; the smooth shell behind them only closes the gaps
  const tunnel = (hole, x0, x1, mirror) => {
    const g = passage({ ...hole, half: hole.half + .12, foot: hole.foot - .06 }, x0, x1); cores.push({ geometry: mirror ? g.rotateY(Math.PI) : g })
    const [a, b] = mirror ? [-x1, -x0] : [x0, x1]
    inner.vault({ x0: a, x1: b, half: hole.half, spring: hole.spring })
    for (const s of [-1, 1]) inner.wall({ x: (a + b) / 2, y: hole.foot, z: s * hole.half, nx: 0, nz: -s, length: b - a, height: hole.spring - hole.foot, course: 1.2, width: 2, depth: .8, rough: .035 })
    pavement(a, b, -hole.half, hole.half, hole.foot + .06)
  }
  const pavement = (x0, x1, z0, z1, y) => {
    for (let x = x0, row = 0; x < x1 - .1; row++) {
      const d = Math.min(1.25 + inner.rand() * .5, x1 - x)
      for (let z = z0 - inner.rand() * 1.2; z < z1;) { const w = 1.5 + inner.rand() * 1.3, a = Math.max(z, z0), b = Math.min(z + w, z1); z += w; if (b - a > .1) inner.block(x + d / 2, y - .2, (a + b) / 2, 1, 0, b - a - .02, .4 + inner.rand() * .02, d - .02) }
      x += d
    }
  }
  tunnel(door, square.inner - .1, halfAt(20) + .2)
  pavement(-square.inner, square.inner, -square.inner, square.inner, square.from + .06)
  const innerTrim = [], west2 = []; voussoirs(innerTrim, door, 0, 1.1, .9); voussoirs(west2, west, 0, 1.1, .9)
  lining.push(...innerTrim.map(g => g.rotateY(Math.PI).translate(square.inner - .35, 0, 0)), ...west2.map(g => g.translate(.35 - square.inner, 0, 0)))
  const westTrim = []; voussoirs(westTrim, west, halfAt(29) + .35, 1.2, 1.3); trim.push(...westTrim.map(g => g.rotateY(Math.PI)))
  tunnel(west, square.inner - .1, halfAt(29) + .2, true)
  // porch slab and inscription above the door
  trim.push(box(1.6, .7, 21, halfAt(29) + .4, 28.7, 0), box(1.2, .5, 20, halfAt(34) + .3, 34.5, 0))
  const letters = inscription(maxAnisotropy)
  const text = new THREE.MeshStandardMaterial({ color: '#d9a24e', metalness: .8, roughness: .38, emissive: '#7a4a14', emissiveIntensity: .35, alphaMap: letters, alphaTest: .4, side: THREE.DoubleSide })
  for (const [yaw] of [[Math.PI / 2], [0]]) {
    const plate = new THREE.PlaneGeometry(19, 4.75).rotateX(-Math.atan(square.batter)).translate(0, 31.75, halfAt(31.7) + .13).rotateY(yaw); add(plate, text, 'Dedication of Sostratos', { shadow: false })
  }

  // ---- windows: deep lit slits on every storey
  const slit = (nx, nz, r, u, y, w, h) => {
    const yaw = Math.atan2(nx, nz), x = nx * r + nz * u, z = nz * r - nx * u
    glass.push(litPane(w, h, .16, x, y + h / 2, z, yaw))
    trim.push(box(w + 1, .4, .7, x, y + h + .2, z, yaw), box(w + .9, .3, .8, x, y - .15, z, yaw))
    for (const s of [-1, 1]) trim.push(box(.34, h, .5, x + nz * s * (w / 2 + .17), y + h / 2, z - nx * s * (w / 2 + .17), yaw))
  }
  for (let i = 0; i < 4; i++) {
    const nx = [1, 0, -1, 0][i], nz = [0, 1, 0, -1][i]
    for (const y of [20, 27, 40, 47.5, 60, 67]) for (const u of [-11.6, -5.8, 0, 5.8, 11.6]) {
      const hole = { 0: door, 2: west }[i]
      if (hole && Math.abs(u) < 8 && y < 36) continue
      if (i === 1 && y === 27) continue
      slit(nx, nz, halfAt(y + 1.2) + .03, u, y, 1.15, 2.5)
    }
  }
  for (let i = 0; i < 8; i++) for (const y of [83, 99]) { const a = i / 8 * TAU; slit(Math.cos(a), Math.sin(a), octagon.half - (y - 76) * octagon.batter + .02, 0, y, 1.2, 3) }
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; slit(Math.cos(a), Math.sin(a), round.half - 12 * round.batter + .06, 0, 122, .8, 2.2) }
  // slender half-columns turn the octagon's corners
  for (const [x, z] of polygon(8, octagon.half - .55)) columns.push([x, 78.6, z, .55, 2.72, .55])

  // ---- terraces and soffits between storeys
  const top1 = halfAt(square.to), top2 = octagon.half - 34 * octagon.batter
  const sq = r => [[-r, -r], [r, -r], [r, r], [-r, r]]
  lining.push(slabWithHole(sq(top1 + 1.3), polygon(8, octagon.inner), square.to - 1.6, square.to), slabWithHole(polygon(8, top2 + 1), polygon(24, round.inner), octagon.to - 1.4, octagon.to), slabWithHole(polygon(24, round.half + .6), polygon(24, round.inner), round.to - 1.2, round.to))
  // corbelled vault carrying the octagon over the square shaft
  for (let i = 0; i < 5; i++) { const k = square.inner - i * (square.inner - octagon.inner) / 5; lining.push(slabWithHole(sq(square.inner + .2), polygon(8, k), square.to - 5 + i * .75, square.to - 4.2 + i * .75)) }
  for (let i = 0; i < 4; i++) {
    const nx = [1, 0, -1, 0][i], nz = [0, 1, 0, -1][i], r = top1 + 1.2
    for (const f of [1, -1]) pale.wall({ x: nx * (r - (f < 0 ? .7 : 0)), y: square.to, z: nz * (r - (f < 0 ? .7 : 0)), nx: nx * f, nz: nz * f, length: r * 2, height: 1, course: 1, width: 2.4, depth: .5, rough: .01 })
    crenellate(pale, { x: nx * r, y: square.to + 1, z: nz * r, nx, nz, length: r * 2 - 1 })
  }
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, nx = Math.cos(a), nz = Math.sin(a), r = top2 + .85; for (const f of [1, -1]) pale.wall({ x: nx * (r - (f < 0 ? .5 : 0)), y: octagon.to, z: nz * (r - (f < 0 ? .5 : 0)), nx: nx * f, nz: nz * f, length: r * 2 * Math.tan(Math.PI / 8), height: 1.15, course: 1.15, width: 1.6, depth: .4, rough: .01 }) }

  // ---- the ramp and its lamps
  lining.push(rampGeometry())
  const bowls = []
  for (let turn = 0; turn < 4; turn++) for (let k = 0; k < 8; k++) {
    const t = k / 8 * TAU, x = Math.cos(t), z = Math.sin(t), q = Math.max(Math.abs(x), Math.abs(z)), X = x / q * 9.9, Z = z / q * 9.9, y = rampHeight(X, Z, turn) + 2.7
    if (y > square.to - 5) continue
    bowls.push([X, y, Z, 1, 1, 1]); lamps.push([X * .985, y + .35, Z * .985, 1.5, .3])
  }
  for (let y = 81; y < 110; y += 7) for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + y; bowls.push([Math.cos(a) * 7.1, y, Math.sin(a) * 7.1, .9, .9, .9]); lamps.push([Math.cos(a) * 7, y + .3, Math.sin(a) * 7, 1.4, .3]) }
  group.add(scatter(new THREE.LatheGeometry([[0, -.3], [.12, -.3], [.12, -.05], [.4, .12], [.46, .22], [.36, .16], [0, .08]].map(p => new THREE.Vector2(...p)), 14), mats.bronze, bowls, { name: 'Shaft lamps', shadow: false }))

  // ---- lantern: eight columns, a ring of fire and a gilded roof under the god
  const posts = Array.from({ length: lantern.columns }, (_, i) => { const a = (i + .5) / lantern.columns * TAU; return [Math.cos(a) * lantern.radius, lantern.from, Math.sin(a) * lantern.radius, 1, 1, 1] })
  group.add(scatter(flutedColumn(.62, lantern.to - lantern.from), mats.marble, posts, { name: 'Lantern columns' }))
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * TAU, nx = Math.cos(a), nz = Math.sin(a)
    for (const [r, y, h] of [[7.7, 140, 1.2], [7.9, 141.2, .9], [8.5, 142.1, .7]]) for (const f of [1, -1]) pale.block(nx * (r - (f > 0 ? .8 : 1.6)), y + h / 2, nz * (r - (f > 0 ? .8 : 1.6)), nx * f, nz * f, 2 * r * Math.tan(Math.PI / 24), h - .01, 1.6)
  }
  cores.push({ geometry: new THREE.LatheGeometry([[6.4, 140], [7.4, 140.1], [7.4, 142.9], [6.4, 142.9], [6.4, 140]].map(p => new THREE.Vector2(...p)), 32) })
  lining.push(slabWithHole(polygon(24, 7.8), polygon(24, .4), 139.9, 140.6))
  const gilded = []
  gilded.push(new THREE.LatheGeometry([[8.7, 142.8], [8.7, 143.15], [7.7, 143.5], [6.6, 144.6], [5, 146], [3.2, 147.4], [1.9, 148.5], [1.7, 148.9], [2, 149.1], [2, 149.9], [1.6, 150], [0, 150]].map(p => new THREE.Vector2(...p)), 48))
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; gilded.push(new THREE.ConeGeometry(.3, 1.2, 8).translate(Math.cos(a) * 8.45, 143.6, Math.sin(a) * 8.45)) }
  const trough = new THREE.LatheGeometry([[4.9, 129], [4.9, 129.9], [5.2, 130.05], [6.1, 130.05], [6.25, 129.8], [6.1, 129]].map(p => new THREE.Vector2(...p)), 48)
  add(merge([trough]), mats.bronze, 'Fire trough')
  const coalMat = new THREE.MeshStandardMaterial({ color: '#2a0d04', emissive: '#ff4d0c', emissiveIntensity: 1.6, roughness: 1 })
  add(new THREE.TorusGeometry(5.6, .34, 8, 60).rotateX(Math.PI / 2).translate(0, 130.05, 0), coalMat, 'Embers in the trough', { shadow: false })
  // polished mirror that throws the beam
  const mirror = new THREE.Group(); mirror.position.set(0, 134.5, 0)
  const dish = new THREE.Mesh(new THREE.SphereGeometry(4.2, 32, 12, 0, TAU, 0, .52).rotateX(-Math.PI / 2).translate(0, 0, 9.3), new THREE.MeshStandardMaterial({ color: '#ffd9a0', metalness: 1, roughness: .16, side: THREE.DoubleSide, emissive: '#ff8a30', emissiveIntensity: .5 }))
  mirror.add(dish); mirror.name = 'Mirror'; group.add(mirror)

  // ---- meshes
  group.add(walls.mesh(mats.wallBlocks, { name: 'Court walls' }), pale.mesh(mats.towerBlocks, { name: 'Tower stonework' }), floor.mesh(mats.paving, { name: 'Paving', shadow: false }), inner.mesh(mats.innerBlocks, { name: 'Shaft walls', shadow: false }))
  add(merge(cores.map(c => c.geometry)), mats.core, 'Masonry cores')
  add(merge(trim), mats.towerTrim, 'Cut stone'); add(merge(lining), mats.innerStone, 'Vaults, ramp and terraces')
  add(merge(dark), mats.dark, 'Arrow slits', { shadow: false }); add(merge(glass), mats.lit, 'Lit windows', { shadow: false })
  add(merge(roofs), mats.roof, 'Court roofs'); add(merge(gilded), mats.gold, 'Gilded roof')
  group.add(scatter(flutedColumn(.62, 11, 12), mats.towerTrim, columns, { name: 'Octagon half-columns' }))
  byDistance.push(scatterByDistance(group, [{ geometry: flutedColumn(.42, 5), within: 100 * reach }, { geometry: flutedColumn(.42, 5, 20, false) }], mats.marble, shortColumns, { name: 'Court colonnades' }))

  // ---- fire
  const fireAt = new THREE.Vector3(0, 129.6, 0)
  const flame = createFlame(fireAt, 6.4, 10.4, { steps: low ? 14 : 28 }), embers = createEmbers(fireAt, low ? 90 : 260), smoke = createSmoke(new THREE.Vector3(0, 141, 0), low ? 18 : 46), lampGlow = createLamps(lamps)
  group.add(flame.mesh, embers.mesh, smoke.mesh, lampGlow.mesh)
  // fire bowls on the gate piers, and their light on the great door
  const bowlFires = low ? [] : [-1, 1].flatMap(e => [-1, 1].map(s => createFlame(new THREE.Vector3(e * (C - 1.4), courtTop + 9.35, s * (gate + 1.4)), 1.25, 3.4, { steps: 12 })))
  for (const f of bowlFires) group.add(f.mesh)
  const doorLight = new THREE.PointLight('#ffa562', 34, 70, 1.2); doorLight.position.set(41, 19.5, 0); group.add(doorLight)
  const glow = new THREE.PointLight('#ff8f3c', 150, 150, 1.15); glow.position.set(0, 134, 0)
  group.add(glow)

  // ---- bronze figures
  let disposed = false
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
  const ready = loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/pharos-figures.glb`).then(({ scene: model }) => {
    const found = {}
    model.updateMatrixWorld(true)
    model.traverse(n => { if (n.isMesh) found[n.name.toLowerCase().replace(/[^a-z]/g, '')] = n })
    if (disposed) { for (const n of Object.values(found)) n.geometry.dispose(); return }
    const spot = new THREE.Matrix4()
    const place = (source, material, x, y, z, yaw) => {
      if (!source) return
      // the file's own scale lives on the node, so keep it under the placement
      spot.makeRotationY(yaw).setPosition(x, y, z).multiply(source.matrixWorld)
      byDistance.push(scatterByDistance(group, [{ geometry: source.geometry, within: 130 * reach }, { geometry: source.plain ??= coarser(source.geometry, 56) }], material, [spot], { name: 'Statue' }))
    }
    place(found.poseidon, mats.gold, 0, 150, 0, Math.PI / 2 + .35)
    for (const s of [-1, 1]) place(found.king, mats.granite, PODIUM.half - 4.6, PODIUM.top + 2.2, s * 10.6, Math.PI / 2)
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) place(found.triton, mats.statue, x * (top1 - .6), square.to + 1.2, z * (top1 - .6), Math.atan2(x, z))
  }).catch(error => console.warn('The lighthouse statues could not load.', error))
  const plinths = new Masonry(307)
  const plinth = (x, z, r, y, h) => { for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) plinths.wall({ x: x + nx * r, y, z: z + nz * r, nx, nz, length: r * 2, height: h, course: h, width: r * 3, depth: r, rough: .005 }) }
  for (const s of [-1, 1]) plinth(PODIUM.half - 4.6, s * 10.6, 2.5, PODIUM.top, 2.2)
  for (const x of [-1, 1]) for (const z of [-1, 1]) plinth(x * (top1 - .6), z * (top1 - .6), 1.5, square.to, 1.2)
  group.add(plinths.mesh(mats.towerBlocks, { name: 'Statue plinths' }))

  return {
    group, ready, mirror,
    update(time, beam, camera) {
      for (const set of byDistance) set.update(camera.position)
      flame.update(time); for (const f of bowlFires) f.update(time + f.mesh.id); embers.update(time); smoke.update(time); lampGlow.update(time)
      const beat = 1 + .13 * Math.sin(time * 9.1) + .08 * Math.sin(time * 15.7 + 1) + .06 * Math.sin(time * 23.3)
      glow.intensity = 150 * beat
      if (beam) mirror.rotation.y = Math.atan2(-beam.x, -beam.z)
    },
    setPixels(height) { for (const u of [smoke.uniforms, lampGlow.uniforms]) u.uScale.value = height },
    dispose() {
      disposed = true
      const items = new Set([letters])
      group.traverse(n => { if (n.geometry) items.add(n.geometry); if (n.material?.isMaterial) items.add(n.material); if (n.isInstancedMesh) items.add(n) })
      for (const i of items) i.dispose()
      group.removeFromParent()
    },
  }
}
