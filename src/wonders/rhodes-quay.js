import * as THREE from 'three'
import { Masonry, randomFrom } from './masonry.js'
import { flutedColumn, stonePlatform } from './town-kit.js'
import { HARBOR, SHEDS, STOA } from './rhodes-layout.js'
import { opening, tiledRoof, tinted } from './rhodes-house.js'
import { TAU, Yard, beam, box, lathe, loadFigures, merge, mergeGeometries, tube } from './rhodes-kit.js'

// The waterfront: a long stoa with shops behind its columns and a market before it, sheds with warships hauled up
// out of the water, cranes, nets hung to dry, and everything that lies about on a working quay.

const C = { wood: '#6f4e33', dark: '#46301f', clay: '#b0663f', pale: '#cf9468', cloth: '#e9dcc0', red: '#9a3324', blue: '#33617f', ochre: '#c48a3a', rope: '#b79c70', green: '#6f7d3a', net: '#8c7a5c' }

function jar(sides) { return lathe([[0, 0], [.05, .02], [.13, .28], [.21, .58], [.22, .74], [.16, .92], [.07, 1.02], [.065, 1.14], [.10, 1.18], [0, 1.18]], sides) }
const handled = () => merge([jar(9), ...[-1, 1].map(s => new THREE.TorusGeometry(.14, .024, 4, 8, Math.PI * 1.1).rotateZ(s > 0 ? -1.3 : 1.9).translate(s * .10, 1.0, 0))])

/** A market stall about 4 m wide, open to +z: posts, a striped sagging cloth, a counter with goods. */
function stall(seed) {
  const r = randomFrom(seed * 17 + 3), parts = [], add = (g, c) => parts.push(tinted(g, c)), tint = [C.red, C.blue, C.ochre, C.green][seed % 4]
  for (const s of [-1, 1]) { add(box(.11, 2.9, .11, s * 2, 1.45, -1.3), C.wood); add(box(.11, 2.4, .11, s * 2, 1.2, 1.5), C.wood) }
  for (let i = 0; i < 8; i++) { const g = new THREE.PlaneGeometry(.55, 3.4, 1, 6).rotateX(-Math.PI / 2), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const t = p.getZ(k) / 3.4 + .5; p.setY(k, 2.9 - t * .5 - Math.sin(t * Math.PI) * .28) } g.computeVertexNormals(); const f = g.translate(-1.93 + i * .55, 0, .1); add(f, i % 2 ? tint : C.cloth); const under = f.clone().scale(1, 1, 1); under.index?.array.reverse(); under.computeVertexNormals(); add(under.translate(0, -.02, 0), i % 2 ? tint : C.cloth); add(new THREE.PlaneGeometry(.55, .34).translate(-1.93 + i * .55, 2.24, 1.81), i % 2 ? tint : C.cloth) }
  add(box(3.7, .08, 1.2, 0, .95, .7), C.wood); for (const s of [-1.6, 0, 1.6]) add(box(.1, .9, 1, s, .45, .7), C.dark); add(box(3.6, .5, .05, 0, .65, 1.27), C.cloth)
  for (let i = 0; i < 6; i++) { const x = -1.5 + i * .6, color = ['#c9792b', '#8a2e22', '#a5a23c', '#d8b45a', '#6d3b4e', '#dccfae'][(i + seed) % 6]; add(lathe([[0, 0], [.18, 0], [.26, .16], [.24, .17], [0, .1]], 9).translate(x, 1.0, .75), C.ochre); for (let k = 0; k < 7; k++) add(new THREE.IcosahedronGeometry(.075, 0).translate(x + Math.cos(k * 1.05) * .13 * (k ? 1 : 0), 1.15 + (k ? 0 : .08), .75 + Math.sin(k * 1.05) * .13 * (k ? 1 : 0)), color) }
  for (let i = 0; i < 4; i++) add(jar(7).translate(-1.6 + r() * 3.2, 0, -.9 + r() * .5), i % 2 ? C.clay : C.pale); for (let i = 0; i < 3; i++) add(box(.7, .5, .5, -1.4 + i * 1.3, .25, 1.9 + r() * .3, r()), C.wood)
  return mergeGeometries(parts)
}
/** A harbor crane: two leaning legs, a boom, a drum with spokes, and a load on its rope. */
function crane() {
  const parts = [], add = (g, c) => parts.push(tinted(g, c))
  for (const s of [-1, 1]) { add(beam([s * 1.5, 0, 1.6], [0, 8.4, -2.6], .16, .12), C.wood); add(beam([s * 1.6, 0, 1.6], [s * 1.6, 0, -1.4], .16), C.dark) } add(beam([0, 0, 3.4], [0, 8.2, -2.4], .06), C.rope); add(beam([-1.6, .1, 1.6], [1.6, .1, 1.6], .15), C.dark); add(beam([-1.05, 2.7, .2], [1.05, 2.7, .2], .12), C.dark)
  add(new THREE.TorusGeometry(1, .07, 5, 24).rotateY(Math.PI / 2).translate(1.5, 2.7, .2), C.wood); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; add(beam([1.5, 2.7, .2], [1.5, 2.7 + Math.sin(a), .2 + Math.cos(a)], .04), C.wood) }
  add(new THREE.CylinderGeometry(.24, .24, .5, 10).rotateZ(Math.PI / 2).translate(0, 8.35, -2.6), C.dark); add(beam([0, 2.8, .2], [0, 8.4, -2.4], .03), C.rope); add(beam([0, 8.2, -2.85], [0, 3.2, -2.85], .035), C.rope); add(box(1.2, .9, 1.2, 0, 2.2, -2.85, .4), C.wood); for (const s of [-1, 1]) add(beam([s * .55, 2.65, -2.85 + s * .3], [0, 3.3, -2.85], .025), C.rope)
  return mergeGeometries(parts)
}
/** A net drying over poles. */
function net() {
  const parts = [], add = (g, c) => parts.push(tinted(g, c)); for (const x of [-3, 0, 3]) add(beam([x, 0, 0], [x, 2.5, 0], .06), C.wood); add(beam([-3.2, 2.4, 0], [3.2, 2.4, 0], .04), C.wood)
  const hang = (u, v) => [-3 + u * 6, 2.42 - v * 1.9 - Math.sin(((u * 2) % 1) * Math.PI) * .35 * (1 - v * .4), (v - .1) * .9 + Math.sin(u * 9) * .10]
  for (let i = 0; i <= 20; i++) add(tube(Array.from({ length: 6 }, (_, k) => hang(i / 20, k / 5)), .012, 6, 3), C.net); for (let k = 0; k <= 7; k++) add(tube(Array.from({ length: 13 }, (_, i) => hang(i / 12, k / 7)), .012, 16, 3), C.net)
  for (let i = 0; i < 9; i++) add(new THREE.SphereGeometry(.08, 5, 4).translate(...hang(i / 8, 1)), C.ochre); return mergeGeometries(parts)
}
const crate = () => { const parts = [tinted(box(1, .9, 1, 0, .45, 0), C.wood)]; for (const s of [-1, 1]) for (const y of [.12, .45, .78]) parts.push(tinted(box(1.06, .14, .06, 0, y, s * .5), C.dark), tinted(box(.06, .14, 1.06, s * .5, y, 0), C.dark)); return mergeGeometries(parts) }
const sack = () => tinted(lathe([[0, 0], [.32, .02], [.42, .22], [.37, .48], [.13, .64], [.21, .76], [0, .72]], 9).rotateZ(.12), '#b0966a')
const coil = () => mergeGeometries([0, .1, .2].map((y, i) => tinted(new THREE.TorusGeometry(.42 - i * .05, .06, 5, 18).rotateX(Math.PI / 2).translate(0, .06 + y, 0), C.rope)))

function stoa(yard, mats, stone) {
  const { x0, x1, z0, z1, wall, top } = STOA, y = HARBOR.quay.top, L = x1 - x0, M = (x0 + x1) / 2, white = yard.of(mats.carved), glass = [], h = top - y
  for (let i = 0; i < 2; i++) stone.wall({ x: M, y: y - .2 + i * .22, z: z0 - 1.3 + i * .45, nx: 0, nz: -1, length: L + 2, height: .42, course: 1, width: 2.4, depth: 2, rough: .01 })
  const rows = []; for (let x = x0 + 1; x <= x1; x += 4) rows.push([x, y + .05, z0, 1, 1, 1]); yard.near([[flutedColumn(.5, h - .05, 16), 55], [flutedColumn(.5, h - .05, 10, false)]], mats.carved, rows, 'Stoa columns')
  white.push(box(L + 1.2, .8, 1.1, M, top + .4, z0), box(L + 2, .35, 2, M, top + 1.35, z0 - .1)); yard.of(mats.blue).push(box(L + 1, .55, .9, M, top + 1.0, z0)); for (let x = x0; x <= x1; x += 2) white.push(box(.55, .56, .2, x, top + 1.0, z0 - .5));
  // the back wall with a shop behind every second gap
  yard.of(mats.plaster).push(box(L, h + 1, z1 - wall, M, y + (h + 1) / 2, (wall + z1) / 2)); yard.of(mats.red, false).push(box(L, 1.5, .1, M, y + .8, wall - .03)); yard.of(mats.cream, false).push(box(L, .14, .16, M, y + 1.6, wall - .04)); yard.of(mats.blue, false).push(box(L, .7, .1, M, top - .7, wall - .03))
  for (let x = x0 + 3; x < x1 - 1; x += 4) { const shop = ((x - x0 - 3) / 4) % 2 === 0; if (shop) { glass.push(opening(2.4, 3.2, (x * .173) % 1 + 1, 0).rotateY(Math.PI).translate(x, y + 1.65, wall - .06)); for (const s of [-1, 1]) white.push(box(.35, 3.4, .3, x + s * 1.4, y + 1.7, wall - .1)); white.push(box(3.6, .4, .45, x, y + 3.55, wall - .15)) } else yard.of(mats.gilt, false).push(new THREE.CylinderGeometry(.75, .75, .1, 20).rotateX(Math.PI / 2).translate(x, y + 4.1, wall - .06)) }
  yard.of(mats.timber).push(...rows.map(([x]) => box(.3, .35, wall - z0, x, top - .1, (wall + z0) / 2))); yard.of(mats.cityCore).push(box(L, .2, wall - z0, M, top + .15, (wall + z0) / 2))
  yard.of(mats.roof).push(tiledRoof(L + 2.4, z1 - z0 + 2.6, 2.9, M, top + 1.6, (z0 + z1) / 2, { hip: true }))
  // the rear, towards the town
  for (let x = x0 + 5; x < x1; x += 8) glass.push(opening(1.1, 1.5, (x * .31) % 1 + 1, 2).translate(x, y + 4.6, z1 + .05)); yard.put(mergeGeometries(glass), mats.detail, 'Shops', false)
}

function sheds(yard, mats, stone) {
  const { x, step, count, z0, z1, top } = SHEDS, y = HARBOR.quay.top, white = yard.of(mats.carved), mid = (z0 + z1) / 2, posts = []
  for (let i = 0; i <= count; i++) { const at = x + (i - .5) * step; for (const s of [-1, 1]) stone.wall({ x: at + s * .5, y: y - .2, z: mid + .5, nx: s, nz: 0, length: z1 - z0 - 1, height: top - y, course: 1.05, width: 2.4, depth: .6, rough: .02 }); posts.push([at, y, z0 + .3, 1, 1, 1]) }
  yard.near([[flutedColumn(.62, top - y, 16), 55], [flutedColumn(.62, top - y, 10, false)]], mats.carved, posts, 'Shed columns')
  stone.wall({ x: x + (count - 1) * step / 2, y: y - .2, z: z1, nx: 0, nz: 1, length: count * step, height: top - y + 1, course: 1.05, width: 2.6, depth: .8, rough: .02 }); yard.of(mats.cityCore, false).push(box(count * step - 1, top - y, .3, x + (count - 1) * step / 2, (top + y) / 2, z1 - .8))
  for (let i = 0; i < count; i++) {
    const at = x + i * step; yard.of(mats.roof).push(tiledRoof(step + .5 - 1.0, z1 - z0 + 2.4, 3.4, at, top + .7, mid, { hip: false })); white.push(box(step + .6, .8, 1.3, at, top + .4, z0 + .2), box(step + .6, .22, 2.2, at, top + .72, z0 - 1.0)); yard.of(mats.cityCore).push(box(step, .3, z1 - z0, at, top + .55, mid))
    const gable = new THREE.ExtrudeGeometry(new THREE.Shape([[-step / 2, 0], [step / 2, 0], [0, 3.2]].map(p => new THREE.Vector2(...p))), { depth: .4, bevelEnabled: false }); yard.of(i % 2 ? mats.blue : mats.red).push(gable.translate(at, top + .75, z0 - 1.95))
    yard.of(mats.gilt).push(new THREE.CylinderGeometry(.62, .62, .14, 20).rotateX(Math.PI / 2).translate(at, top + 1.95, z0 - 2.0))
    // timber slip with rollers and props under the hull
    const wood = yard.of(mats.timber); for (const s of [-1, 1]) wood.push(box(.4, .4, 28, at + s * 1.1, y + .2, mid)); for (let k = 0; k < 14; k++) wood.push(new THREE.CylinderGeometry(.2, .2, 3.6, 8).rotateZ(Math.PI / 2).translate(at, y + .55, z0 + 3 + k * 2)); for (const s of [-1, 1]) for (let k = 0; k < 5; k++) wood.push(beam([at + s * 3.6, y, z0 + 6 + k * 4.6], [at + s * 1.9, y + 1.9, z0 + 6 + k * 4.6], .12))
  }
}

/** Draped townsfolk: a statue's shape in dyed wool, with skin and hair coloured by height. */
function townsfolk(yard, mats, figures, rows) {
  const material = mats.folk ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 }), paintOn = (g, cloth) => {
    const out = g.clone(), p = out.attributes.position, c = out.attributes.color, rgb = new Float32Array(p.count * 3), skin = new THREE.Color('#a86f4c'), hair = new THREE.Color('#2c1c12'), wool = new THREE.Color(cloth); out.computeBoundingBox(); const { min, max } = out.boundingBox
    for (let i = 0; i < p.count; i++) { const t = (p.getY(i) - min.y) / (max.y - min.y), face = p.getZ(i) > .02 && t < .965, k = t > .865 ? (face ? skin : hair) : t < .03 ? skin : wool, ao = .3 + .7 * c.getX(i); rgb.set([k.r * ao, k.g * ao, k.b * ao], i * 3) } out.setAttribute('color', new THREE.BufferAttribute(rgb, 3)); return out
  }
  const looks = [['ancestor', '#e8dcc2'], ['ancestress', '#a9442f'], ['ancestor', '#3f6a86'], ['ancestress', '#d8a24a']]
  looks.forEach(([name, cloth], k) => { const mine = rows.filter((_, i) => i % looks.length === k); yard.figures(paintOn(figures[name], cloth), material, mine, 'Townsfolk', { within: 26, cells: yard.low ? 11 : 24 }) })
}

export function createQuay(parent, mats, quality) {
  const yard = new Yard(parent, 'Quay of Rhodes', quality), stone = new Masonry(71, yard.low ? 1.6 : 1), floor = new Masonry(72, yard.low ? 1.6 : 1), r = randomFrom(733), { quay } = HARBOR, y = quay.top, rows = { jars: [], crates: [], sacks: [], coils: [] }
  yard.of(mats.cityCore).push(stonePlatform(stone, floor, { left: -quay.half, right: quay.half, back: quay.back, front: quay.front, bottom: -3, top: y, course: 1, width: 2.3, slab: 1.75 }).geometry)
  // a darker kerb and mooring posts along the water
  for (let x = -quay.half; x < quay.half - 1; x += 2.6) floor.block(x + 1.3, y + .06, quay.back + .5, 0, -1, 2.55, .5, 1.1)
  const post = lathe([[0, 0], [.34, 0], [.28, .2], [.22, .6], [.38, .8], [.3, .98], [0, 1]], 10); yard.many(post, mats.leaves, Array.from({ length: 24 }, (_, i) => [-126 + i * 11, y + .25, quay.back + 1.1, 1, 1, 1]), 'Mooring posts')
  stoa(yard, mats, stone); sheds(yard, mats, stone)

  // ---- market, cargo and nets, in clumps with clear lanes between them
  const heap = (x, z, n, kind) => { for (let i = 0; i < n; i++) { const a = r() * TAU, d = Math.sqrt(r()) * (kind === 'jars' ? 1.7 : 1.4); rows[kind].push([x + Math.cos(a) * d, y + (kind === 'crates' && i > n * .7 ? .9 : 0), z + Math.sin(a) * d, 1 + r() * .2, 1 + r() * .2, 1 + r() * .2, r() * TAU]) } }
  const stalls = [[], [], []]; for (let i = 0; i < 17; i++) { const row = i % 2, x = -118 + i * 5.5; stalls[i % 3].push([x, y, row ? 101 : 93, 1, 1, 1, row ? Math.PI : (r() - .5) * .1]) } stalls.forEach((list, k) => yard.near([[stall(k + 1), 90], [stall(k + 1)]], mats.detail, list, 'Market stalls'))
  for (const [x, z, n, kind] of [[-112, 84, 14, 'jars'], [-98, 85, 8, 'crates'], [-84, 84, 16, 'jars'], [-70, 85, 9, 'sacks'], [-55, 84, 15, 'jars'], [-42, 85, 8, 'crates'], [-30, 83, 6, 'coils'], [-27, 97, 16, 'jars'], [30, 84, 14, 'jars'], [27, 98, 9, 'crates'], [30, 104, 8, 'sacks'], [33, 90, 4, 'coils'], [122, 90, 12, 'crates'], [124, 104, 18, 'jars'], [-124, 98, 10, 'crates'], [-126, 106, 14, 'jars'], [121, 120, 9, 'sacks'], [90, 122, 12, 'jars'], [60, 122, 9, 'crates'], [-14, 122, 8, 'jars']]) heap(x, z, n, kind)
  for (const s of [-1, 1]) for (const [x, z, n, kind] of [[36, 15, 9, 'jars'], [52, 14, 7, 'crates'], [92, 30, 12, 'jars'], [95, 52, 8, 'crates'], [90, 64, 6, 'coils']]) { const at = rows[kind].length; heap(s * x, z, n, kind); for (const row of rows[kind].slice(at)) row[1] += (x > 80 ? HARBOR.arm.top : HARBOR.mole.top) - y }
  yard.near([[handled(), 50], [jar(5)]], mats.trimClay ??= new THREE.MeshStandardMaterial({ color: '#b56f49', roughness: .85 }), rows.jars, 'Amphorae', { tints: ['#ffffff', '#ffd9b8', '#e0b090', '#fff0dc'] })
  yard.near([[crate(), 60], [tinted(box(1, .9, 1, 0, .45, 0), C.wood)]], mats.detail, rows.crates, 'Crates'); yard.many(sack(), mats.detail, rows.sacks, 'Sacks'); yard.near([[coil(), 130]], mats.detail, rows.coils, 'Coils of rope')
  yard.many(crane(), mats.detail, [[-22, y, 80.6, 1, 1, 1, 0], [23, y, 80.6, 1, 1, 1, 0], [118, y, 80.6, 1.1, 1.1, 1.1, 0], [90, HARBOR.arm.top, 20, 1, 1, 1, Math.PI / 2], [-90, HARBOR.arm.top, 36, 1, 1, 1, -Math.PI / 2]], 'Cranes')
  yard.many(net(), mats.detail, [[34, y, 95, 1, 1, 1, .5], [98, HARBOR.arm.top, 60, 1, 1, 1, 1.6], [98, HARBOR.arm.top, 44, 1, 1, 1, 1.5], [-97, HARBOR.arm.top, 60, 1, 1, 1, 1.5], [-97, HARBOR.arm.top, 74, 1, 1, 1, 1.7], [126, y, 97, 1, 1, 1, 1.3]], 'Fishing nets')
  yard.masonry(stone, mats.pier, 'Quay walls'); yard.masonry(floor, mats.paving, 'Quay paving', false); yard.finish()

  const people = []; for (let i = 0; i < 46; i++) { const market = i < 30, x = market ? -120 + r() * 96 : (r() - .5) * 40, z = market ? 88 + r() * 21 : 84 + r() * 18; if ([...stalls[0], ...stalls[1], ...stalls[2]].some(([a, , b]) => Math.abs(a - x) < 2.4 && Math.abs(b - z) < 2)) continue; people.push([x, y, z, .80 + r() * .08, .80 + r() * .08, .82, r() * TAU]) }
  yard.ready = loadFigures('mausoleum').then(found => townsfolk(yard, mats, found, people))
  return yard
}
