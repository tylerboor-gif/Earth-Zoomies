import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BRIDGE, CITY, MARKET, TEMPLES } from './babylon-site.js'
import { blockKits, cityPlan } from './babylon-plan.js'
import { templeMasses, wallRuns, wallTowers } from './babylon-layout.js'
import { GLAZE, Parts, archRing, brickTower, buttresses, friezeBand, merlonRing, merlonRow } from './babylon-kit.js'
import { whiteMerlon } from './babylon-gate.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave } from './town-kit.js'
import { scatter } from './flora.js'
import { scatterByDistance } from './detail.js'

// The city: straight streets between blocks of courtyard houses, the double wall with its towers, temples
// and the southern palace, the market, and the bridge on stone piers over the Euphrates.

const { lapis } = GLAZE, WASH = ['#ffffff', '#f3e6cf', '#e2c9a2', '#f7efe0', '#d9b88c', '#ead7b6', '#cfae84']

/** One block as geometry: { near, wood, cloth, far }. */
function blockGeometry({ masses, courts, doors, roofs, w, d }, seed) {
  const r = randomFrom(seed * 7 + 1), near = new Parts(), far = new Parts(), P = { vertexColors: true }, W = { vertexColors: true, wood: true }, C = { vertexColors: true, cloth: true }
  masses.forEach(([x, z, a, b, h, base], i) => {
    const tint = WASH[Math.floor(i / 4 + seed) % WASH.length], y0 = base || -2
    near.box(P, x - a, x + a, y0, h, z - b, z + b, .06, tint); far.box(P, x - a, x + a, y0, h + .35, z - b, z + b, .06, tint)
    // parapets with a rounded, uneven top
    const t = .32, up = h + .5 + r() * .35; for (const s of [-1, 1]) { near.box(P, x - a, x + a, h - .1, up, z + s * b - (s > 0 ? t : 0), z + s * b + (s > 0 ? 0 : t), .05, tint); near.box(P, x + s * a - (s > 0 ? t : 0), x + s * a + (s > 0 ? 0 : t), h - .1, up, z - b, z + b, .05, tint) }
    // beam ends under the roof, small high windows with a wooden lattice
    const long = a > b; for (let u = -Math.max(a, b) + .8; u < Math.max(a, b) - .4; u += 1.15) for (const s of [-1, 1]) if (long) near.box(W, x + u - .09, x + u + .09, h - .62, h - .44, z + s * b - .25, z + s * b + .25, 0, '#8a6844'); else near.box(W, x + s * a - .25, x + s * a + .25, h - .62, h - .44, z + u - .09, z + u + .09, 0, '#8a6844')
    for (const s of [-1, 1]) for (let u = -(long ? a : b) + 1.6; u < (long ? a : b) - 1; u += 2.7 + r()) if (r() < .55) { const y = Math.max(h - 1.75, 2), e = .34; const box = long ? [x + u - e, x + u + e, y, y + .75, z + s * b - .06, z + s * b + .06] : [x + s * a - .06, x + s * a + .06, y, y + .75, z + u - e, z + u + e]; near.box(W, ...box, 0, '#4a3422'); for (const q of [-.17, .17]) near.box(W, ...(long ? [x + u + q - .04, x + u + q + .04, y, y + .75, z + s * b - .1, z + s * b + .1] : [x + s * a - .1, x + s * a + .1, y, y + .75, z + u + q - .04, z + u + q + .04]), 0, '#a07a4c') }
  })
  // the street fronts step in and out, as the old houses did
  for (const [side, len] of [['s', w], ['n', w], ['e', d], ['w', d]]) { const n = Math.floor(len / 3.1); for (let i = 0; i < n; i++) if (r() < .8) { const u = -len / 2 + (i + .3) * len / n, v = u + 1.1 + r() * .5, h = 2.8 + r() * .5, q = side === 's' || side === 'e' ? 1 : -1, at = (q > 0 ? 1 : -1) * (side === 's' || side === 'n' ? d : w) / 2; near.box(P, ...(side === 's' || side === 'n' ? [u, v, -2, h, Math.min(at, at + q * .24), Math.max(at, at + q * .24)] : [Math.min(at, at + q * .24), Math.max(at, at + q * .24), -2, h, u, v]), 0, WASH[(i + seed) % 5]) } }
  for (const [x, z, nx, nz] of doors) {
    const put = (m, a, b, y0, y1, out, tint) => near.box(m, ...(nz ? [x - a, x + a, y0, y1, z + Math.min(0, nz * out) - .05, z + Math.max(0, nz * out) + .05] : [x + Math.min(0, nx * out) - .05, x + Math.max(0, nx * out) + .05, y0, y1, z - a, z + a]), 0, tint)
    put(P, 1.05, 0, -1, 2.75, .3, '#d4bb92'); put(W, .62, 0, -1, 2.25, .34, ['#8a5a34', '#6d4a30', '#7c3f2c'][Math.floor(r() * 3)]); put(W, .82, 0, 2.25, 2.45, .42, '#7a5836'); put(P, 1, 0, -1, .16, .7, '#cbb48e')
  }
  // stairs up to the roof, and what people keep there
  for (const [x, z, a, b] of courts) { for (let i = 0; i < 8; i++) near.box(P, x - a + .02, x - a + .85, -1, 3.4 * (i + 1) / 8, z - b + i * .42, z - b + (i + 1) * .42, 0, '#dcc39a'); near.box(P, x + a - 1.6, x + a - .4, -1, .7, z + b - 1.4, z + b - .4, 0, '#c9ac80') }
  roofs.forEach(([x, z, a, b, h], i) => {
    if (a < 1.4 || b < 1.4 || r() < .55) return
    if (r() < .5) { const q = Math.min(a, 2.3) * .85, k = Math.min(b, 1.9) * .85, y = h + 2.1, tint = ['#efe2c4', '#c8784a', '#d9b066', '#8fa3a8', '#b0523c'][i % 5]; for (const s of [-1, 1]) for (const e of [-1, 1]) near.box(W, x + s * q - .05, x + s * q + .05, h, y, z + e * k - .05, z + e * k + .05, 0, '#8a6844'); const g = new THREE.PlaneGeometry(q * 2.2, k * 2.2, 6, 4).rotateX(-Math.PI / 2), p = g.attributes.position; for (let j = 0; j < p.count; j++) p.setY(j, -.28 * Math.cos(p.getX(j) / q * 1.4) * Math.cos(p.getZ(j) / k * 1.4)); g.computeVertexNormals(); near.add(C, g.translate(x, y + .1, z), tint) }
    else for (let k = 0; k < 4; k++) near.add(P, new THREE.CylinderGeometry(.14, .26, .7, 7).translate(x + (r() - .5) * a, h + .35, z + (r() - .5) * b), '#b5714a')
  })
  const out = {}, bin = new THREE.Group(); near.build(bin); far.build(bin); const [n, ...rest] = bin.children
  out.near = n.geometry; out.far = bin.children.at(-1).geometry; for (const m of rest.slice(0, -1)) out[m.material.wood ? 'wood' : 'cloth'] = m.geometry
  return out
}

export function createBabylonCity(scene, mats, { low = false, reach = low ? .4 : 1 } = {}) {
  const group = new THREE.Group(); group.name = 'City of Babylon'; scene.add(group)
  const parts = new Parts(), pale = [], floor = new Masonry(81), r = randomFrom(3119), sets = []
  const lod = (levels, material, rows, options) => { if (rows.length) sets.push(scatterByDistance(group, levels, material, rows, options)) }

  // ---- houses
  const plan = cityPlan()
  blockKits().forEach((kit, k) => {
    const rows = plan.filter(b => b.kit === k).map(b => [b.x, b.y, b.z, 1, b.tall, 1, b.turned ? Math.PI : 0]); if (!rows.length) return
    const g = blockGeometry(kit, k + 3), tints = ['#ffffff', '#e2c79c', '#f6ead6', '#cfa878', '#fffaf0', '#e8c3a2', '#d8c8a4']   // whitewash, lime and bare clay
    lod([{ geometry: g.near, within: 170 * reach, most: 9 }, { geometry: g.far }], mats.plaster, rows, { name: 'Courtyard houses', tints })
    lod([{ geometry: g.wood, within: 110 * reach, most: 6 }], mats.timber, rows, { name: 'Beams and doors', shadow: false }); if (g.cloth) lod([{ geometry: g.cloth, within: 260 }], mats.cloth, rows, { name: 'Awnings on the roofs' })
  })

  // ---- the double wall
  for (const { x0, x1, z0, z1, top } of wallRuns()) {
    const wide = x1 - x0 > z1 - z0, sides = wide ? 'ns' : 'ew'; parts.box(mats.brickFar, x0, x1, -3, top, z0, z1, .12)
    buttresses(parts, mats.brickFar, x0, x1, z0, z1, -3, top - 1.6, { step: 6.8, proud: .45, wide: .55, sides }); parts.box(mats.trim, x0 - .25, x1 + .25, top - .3, top + .02, z0 - .25, z1 + .25)
    if (wide) { merlonRow(pale, x0, z0 + .45, x1, z0 + .45, top, 2.3, 1.35); merlonRow(pale, x0, z1 - .45, x1, z1 - .45, top, 2.3, 1.35) } else { merlonRow(pale, x0 + .45, z0, x0 + .45, z1, top, 2.3, 1.35); merlonRow(pale, x1 - .45, z0, x1 - .45, z1, top, 2.3, 1.35) }
  }
  { const { tower } = CITY; for (const [x, z, , outer] of wallTowers()) { const w = tower.half * 2, near = Math.hypot(x, z - 60) < 210; brickTower(parts, mats, pale, { x, z, w, d: w, y: -2, height: (outer ? tower.outer : tower.inner) + 2 - .3, wall: mats.brickFar, crown: mats.brickFar, band: near && !outer, size: 1.2 }) } }

  // ---- temples and the southern palace: whitewashed brick with grooved fronts, a tall door in blue
  for (const t of TEMPLES) {
    const masses = templeMasses(t), palace = t.courts > 1, tint = palace ? '#f0ddb8' : '#fff6e6', [nx, nz] = { e: [1, 0], w: [-1, 0], s: [0, 1], n: [0, -1] }[t.door]
    masses.forEach(([x, z, a, b, top]) => { parts.box(mats.brickFar, x - a, x + a, -1, top, z - b, z + b, .1, tint); buttresses(parts, mats.brickFar, x - a, x + a, z - b, z + b, -1, top - 1.7, { step: 3.4, proud: .42, wide: .5, tint }); parts.box(mats.trim, x - a - .2, x + a + .2, top - .35, top, z - b - .2, z + b + .2); merlonRing(pale, x - a + .4, x + a - .4, z - b + .4, z + b - .4, top, 2.3, 1.1) })
    friezeBand(parts, mats.frieze, t.x - t.w, t.x + t.w, t.z - t.d, t.z + t.d, t.h - 1.6, 1, .5)
    const yaw = Math.atan2(nx, nz), at = g => g.rotateY(yaw).translate(t.x + nx * (t.w + .5), 0, t.z + nz * (t.d + .5)), H = t.h - 5.4
    parts.add(mats.enamel, at(new THREE.BoxGeometry(8.4, t.h - .4, .6).translate(0, t.h / 2, 0)), lapis); for (const [h, w, tone] of [[2.4, .35, GLAZE.gold], [2.75, .5, GLAZE.white]]) parts.add(mats.enamel, at(archRing(h, w, .25, 18).translate(0, H, .3)), tone)
    const door = new THREE.Shape(); door.moveTo(-2.4, 0).lineTo(2.4, 0).lineTo(2.4, H).absarc(0, H, 2.4, 0, Math.PI, false).closePath(); parts.add(mats.timber, at(new THREE.ExtrudeGeometry(door, { depth: .12, bevelEnabled: false }).translate(0, 0, .3)), '#b27a48')
    for (let i = 0; i < 5; i++) parts.add(mats.bronze, at(new THREE.BoxGeometry(4.8, .3, .1).translate(0, .6 + i * (H - .8) / 4, .46))); parts.add(mats.timber, at(new THREE.BoxGeometry(.1, H + 2.3, .1).translate(0, H / 2 + 1.1, .46)), '#4a2f1c')
    pave(floor, { left: t.x - t.w - 5, right: t.x + t.w + 5, back: t.z - t.d - 5, front: t.z + t.d + 5, y: .05, slab: 2.6 })
  }

  // ---- the market: awnings over heaps of goods
  {
    const { x0, x1, z0, z1 } = MARKET, stalls = [], goods = []; pave(floor, { left: x0, right: x1, back: z0, front: z1, y: .05, slab: 2.3 })
    for (let i = 0; i < 9; i++) for (let k = 0; k < 5; k++) if (r() < .86) stalls.push([x0 + 6 + i * 7.6 + r(), z0 + 6 + k * 10.6 + r() * 2])
    const post = mergeGeometries([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => new THREE.CylinderGeometry(.06, .07, b > 0 ? 2.5 : 3, 5).translate(a * 1.9, b > 0 ? 1.25 : 1.5, b * 1.4)).concat(new THREE.BoxGeometry(3.6, .1, 1.1).translate(0, .85, .5), new THREE.BoxGeometry(3.4, .8, .08).translate(0, .42, 1))); post.setAttribute('color', new THREE.BufferAttribute(new Float32Array(post.attributes.position.count * 3).fill(.8), 3))
    const roof = new THREE.PlaneGeometry(4.4, 3.6, 8, 5).rotateX(-Math.PI / 2 + .16), p = roof.attributes.position; for (let j = 0; j < p.count; j++) p.setY(j, p.getY(j) + 2.85 - .16 * Math.cos(p.getX(j) * 1.4) - .1 * Math.cos(p.getZ(j) * 1.7)); roof.computeVertexNormals(); roof.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3))
    const rows = stalls.map(([x, z]) => { for (let k = 0; k < 7; k++) { const s = .28 + r() * .3; goods.push([x + (r() - .5) * 3, k < 4 ? .92 : .02, z + (k < 4 ? .5 : -1.2 + r()), s, s * (.6 + r() * .5), s, r() * 6]) } return [x, .03, z, 1, 1, 1, (Math.floor(z / 11) % 2) * Math.PI] })
    lod([{ geometry: post, within: 240 }], mats.timber, rows, { name: 'Stalls', shadow: false }); group.add(scatter(roof, mats.cloth, rows, { name: 'Market awnings', tints: ['#e9dcbc', '#b5482f', '#d9a441', '#3f6d8c', '#efe6d2', '#8d2f3f', '#c98f5a'] }))
    lod([{ geometry: basket(), within: 110 }], mats.goods, goods, { name: 'Goods', shadow: false, tints: ['#b5522f', '#d99a34', '#7c2b2b', '#e6d3a0', '#6d7a38', '#a8703a', '#4a2f38'] })
    for (let i = 0; i < 3; i++) parts.box(mats.trim, x0 + 8 + i * 22, x0 + 18 + i * 22, 0, 1, (z0 + z1) / 2 - 1, (z0 + z1) / 2 + 1)
  }

  // ---- streets of stone beside the gardens and to the ziggurat; dust everywhere else
  pave(floor, { left: 87, right: 97, back: -140, front: 57, y: .04, slab: 1.8 }); pave(floor, { left: 114, right: 130, back: -220, front: -146, y: .04, slab: 2.2 }); pave(floor, { left: -88, right: 114, back: -146, front: -139, y: .04, slab: 2.2 })
  pave(floor, { left: -17, right: 17, back: -404, front: -146, y: .04, slab: 3 })

  // ---- the bridge: boat-shaped piers of stone and a deck of cedar beams
  {
    const { z, half, top, x0, x1, piers } = BRIDGE, pier = new THREE.Shape(); pier.moveTo(-3, -7).lineTo(3, -7).lineTo(3, 7).lineTo(0, 12).lineTo(-3, 7).closePath()
    for (let i = 0; i < piers; i++) { const x = x0 + 12 + i * (x1 - x0 - 24) / (piers - 1); parts.add(mats.trim, new THREE.ExtrudeGeometry(pier, { depth: top + 3, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(x, -4, z)); parts.box(mats.trim, x - 3.4, x + 3.4, top - 1.6, top - 1.1, z - 7.4, z + 7.4) }
    parts.box(mats.timber, x0, x1, top - .5, top, z - half, z + half, 0, '#a47c50'); for (let x = x0; x < x1; x += 2.4) parts.box(mats.timber, x, x + .5, top - .95, top - .45, z - half - .8, z + half + .8, 0, '#7a5836')
    for (const s of [-1, 1]) { for (let x = x0; x < x1; x += 4.8) parts.box(mats.timber, x, x + .24, top, top + 1.2, z + s * half - .12, z + s * half + .12, 0, '#7a5836'); parts.box(mats.timber, x0, x1, top + 1.05, top + 1.25, z + s * half - .1, z + s * half + .1, 0, '#8a6844') }
    for (const [a, b] of [[x0 - 26, x0], [x1, x1 + 26]]) for (let i = 0; i < 10; i++) { const u = a + (b - a) * i / 10, up = top * (a < x0 - 1 ? (i + 1) / 10 : 1 - i / 10); parts.box(mats.brickFar, u, u + (b - a) / 10, -2, up, z - half - 1, z + half + 1) }
  }
  // quays of brick on both sides of the moat
  { const { from, to } = CITY.moat, { east, north, south } = CITY; for (const o of [from, to]) { const z1 = south + o, z0 = north - o, x1 = east + o, W = .7; for (const [a, b] of [[-205, -18.4], [18.4, x1]]) parts.box(mats.brickFar, a, b, -3, .55, z1 - W, z1 + W); parts.box(mats.brickFar, x1 - W, x1 + W, -3, .55, z0, z1); parts.box(mats.brickFar, -260, x1, -3, .55, z0 - W, z0 + W) } for (const s of [-1, 1]) parts.box(mats.brickFar, s * 18 - .5, s * 18 + .5, -3, .7, south + from, south + to) }

  parts.build(group, { name: 'City walls and temples' }); group.add(floor.mesh(mats.paving, { name: 'Paved streets', shadow: false }))
  lod([{ geometry: whiteMerlon(), within: 220 * reach }, { geometry: plainMerlon() }], mats.brickFar, pale, { name: 'City battlements' })
  return { group, update(eye) { for (const s of sets) s.update(eye) } }
}
/** A woven basket heaped with something: the heap takes the colour of its place. */
const basket = () => mergeGeometries([[new THREE.LatheGeometry([[0, 0], [.72, 0], [.95, .5], [1, .95], [.9, .95]].map(p => new THREE.Vector2(...p)), 14), .42, .28, .15], [new THREE.SphereGeometry(.92, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .55, 1).translate(0, .88, 0), 1, 1, 1]].map(([g, ...tone]) => { const n = g.toNonIndexed(), c = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < c.length; i += 3) c.set(tone, i); n.setAttribute('color', new THREE.BufferAttribute(c, 3)); return n }))
const plainMerlon = () => { const g = new THREE.BoxGeometry(1.25, 1.35, .7).translate(0, .675, 0); g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); return g }
