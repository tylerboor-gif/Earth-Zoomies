import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'
import { bush, foliageMaterial, leafTexture, leafTree } from './flora.js'
import { fewerLeaves } from './detail.js'
import { TAU, V, Yard } from './rhodes-kit.js'

// The trees of a Greek island: silver olives, flat umbrella pines on dark stems, slender cypresses, vines in
// rows. Every crown has a solid heart behind its leaf cards, so no daylight shows through where it should not.

/** Lumpy closed shape with the leaf picture laid over it; it is all that is left of a tree far off. */
function heart(shape, seed, { shadeLow = .42, tile = 2 } = {}) {
  const g = shape.index ? shape.toNonIndexed() : shape, p = g.attributes.position, r = randomFrom(seed), lumps = Array.from({ length: 6 }, () => [V(r() - .5, r() - .5, r() - .5).normalize().multiplyScalar(1.4 + r() * 2.6), r() * 6]), v = V()
  g.computeBoundingBox(); const { min, max } = g.boundingBox, mid = min.clone().lerp(max, .5), size = max.clone().sub(min)
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = v.clone().sub(mid).divide(size), k = 1 + lumps.reduce((s, [w, o]) => s + Math.sin(n.dot(w) * 3 + o) * .045, 0); p.setXYZ(i, mid.x + (v.x - mid.x) * k, v.y, mid.z + (v.z - mid.z) * k) }
  const normal = new Float32Array(p.count * 3), color = new Float32Array(p.count * 4), uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const n = v.fromBufferAttribute(p, i).clone().sub(mid).divide(size).multiply(V(1, size.x / size.y > 1 ? 1.4 : .5, 1)).add(V(0, .12, 0)).normalize(); normal.set([n.x, n.y, n.z], i * 3)
    const s = shadeLow + (1 - shadeLow) * Math.min(1, Math.max(0, (p.getY(i) - min.y) / size.y * 1.15)); color.set([s, s, s, .9], i * 4)
    uv.set([.5 + ((i * .37) % 1 - .5) * .3 + (i % 3 - 1) * .11 * tile, .5 + ((i % 3 === 2 ? 1 : 0) - .5) * .3 + ((i * .61) % 1 - .5) * .2], i * 2)
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex([...Array(p.count).keys()]); return g
}
const together = (...list) => mergeGeometries(list)

/** Three levels of a crown and its stem. */
function olive(seed) {
  const { wood, leaves } = leafTree(seed, 'broad', 150), core = heart(new THREE.IcosahedronGeometry(1, 1).scale(1.75, 1.45, 1.75).translate(0, 4.2, 0), seed)
  return { wood, near: together(leaves, core), mid: together(fewerLeaves(leaves, 5, 1.7), core), far: together(heart(new THREE.IcosahedronGeometry(1, 0).scale(2.3, 1.7, 2.1).translate(-.5, 4, .2), seed + 3, { shadeLow: .3 }), heart(new THREE.IcosahedronGeometry(1, 0).scale(1.7, 1.5, 1.9).translate(.9, 4.5, -.4), seed + 5, { shadeLow: .3 })) }
}
function pine(seed) {
  const r = randomFrom(seed), lean = (r() - .5) * 1.2, top = 8.2 + r(), wood = [], cards = [], pads = []
  const limb = (a, b, r0, r1, sides) => { const d = b.clone().sub(a); wood.push(new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize())).translate(...a.clone().add(b).multiplyScalar(.5).toArray())) }
  const knee = V(lean * .4, top * .45, (r() - .5) * .5), fork = V(lean, top * .74, (r() - .5) * .6); limb(V(0, -.6, 0), knee, .36, .28, 8); limb(knee, fork, .28, .20, 7)
  for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + r() * .5, reach = 1.5 + r() * 1.7, tip = V(fork.x + Math.cos(a) * reach, top - .1 + (r() - .5) * .5 - reach * .10, fork.z + Math.sin(a) * reach); limb(fork, tip, .11, .04, 5); pads.push([tip, 1.05 + r() * .5]) }
  pads.push([V(fork.x, top + .55, fork.z), 1.7])
  const e = new THREE.Euler(), q = new THREE.Quaternion(), core = pads.map(([c, s], i) => heart(new THREE.IcosahedronGeometry(1, 1).scale(s * 1.15, s * .44, s * 1.15).translate(c.x, c.y + .1, c.z), seed + i, { shadeLow: .28 }))
  for (let i = 0; i < 150; i++) {
    const [c, s] = pads[i % pads.length], a = r() * TAU, u = r() * 1.3 - .3, k = Math.sqrt(1 - Math.min(1, u * u)), g = new THREE.PlaneGeometry(1, 1).scale(1.15, 1.15, 1).applyQuaternion(q.setFromEuler(e.set(-1.57 + (r() - .5) * 1.5, r() * TAU, r() * TAU))).translate(c.x + Math.cos(a) * k * s * 1.12, c.y + .1 + u * s * .5, c.z + Math.sin(a) * k * s * 1.12), n = g.attributes.normal, col = new Float32Array(16)
    for (let j = 0; j < 4; j++) { n.setXYZ(j, Math.cos(a) * k * .7, .55 + u * .6, Math.sin(a) * k * .7); const b = .42 + .5 * (u + .3) / 1.3; col.set([b, b, b, .6], j * 4) } g.setAttribute('color', new THREE.BufferAttribute(col, 4)); cards.push(g)
  }
  const crown = mergeGeometries(cards), low = pads.slice(-1).concat([pads[0], pads[2], pads[4]]).map(([c, s], i) => heart(new THREE.IcosahedronGeometry(1, 0).scale(s * 1.7, s * .55, s * 1.7).translate(c.x, c.y, c.z), seed + i + 20, { shadeLow: .25 }))
  return { wood: mergeGeometries(wood), near: together(crown, ...core), mid: together(fewerLeaves(crown, 5, 1.6), ...core.filter((_, i) => i % 2 || i === 7)), far: mergeGeometries(low) }
}
function cypress(seed) {
  const r = randomFrom(seed), H = 11, W = .92, out = t => W * Math.min(1, .5 + t * 3.2) * (1 - t) ** .62 * (1 + .10 * Math.sin(t * 17 + seed)), cards = [], e = new THREE.Euler(), q = new THREE.Quaternion()
  const flame = (sides, rows, k) => heart(new THREE.LatheGeometry(Array.from({ length: rows + 1 }, (_, i) => new THREE.Vector2(i === rows ? 0 : out(i / rows) * k, .55 + i / rows * H)), sides), seed, { shadeLow: .5 })
  for (let i = 0; i < 190; i++) {
    const t = (i + r()) / 190, a = i * 2.4, y = .5 + t * H, at = out(t) * .92, g = new THREE.PlaneGeometry(.75, 1.5).applyQuaternion(q.setFromEuler(e.set((r() - .5) * .5, -a + Math.PI / 2 + (r() - .5) * 1.1, (r() - .5) * .5))).translate(Math.cos(a) * at, y + .3, Math.sin(a) * at), n = g.attributes.normal, col = new Float32Array(16)
    for (let j = 0; j < 4; j++) { n.setXYZ(j, Math.cos(a), .32, Math.sin(a)); const b = (.55 + .45 * t) * (.8 + r() * .3); col.set([b, b, b, .75], j * 4) } g.setAttribute('color', new THREE.BufferAttribute(col, 4)); cards.push(g)
  }
  const crown = mergeGeometries(cards)
  return { wood: new THREE.CylinderGeometry(.16, .24, 1.8, 7).translate(0, .3, 0), near: together(crown, flame(9, 9, .88)), mid: together(fewerLeaves(crown, 6, 1.7), flame(7, 7, .95)), far: flame(5, 5, 1.12) }
}
/** Seven metres of vines on low stakes, along x. */
function vine(seed, cards) {
  const r = randomFrom(seed), parts = []
  for (let k = 0; k < 4; k++) parts.push(heart(new THREE.IcosahedronGeometry(1, 0).scale(1.05, .5, .38).translate(-2.6 + k * 1.75, .72, (r() - .5) * .1), seed + k, { shadeLow: .3 }))
  for (let i = 0; i < cards; i++) { const g = new THREE.PlaneGeometry(.85, .8).rotateZ(r() * 6).rotateX((r() - .5) * 1.2).rotateY((r() - .5) * 2).translate((i / cards - .5) * 7, .55 + r() * .65, (r() - .5) * .5), n = g.attributes.normal, col = new Float32Array(16); for (let j = 0; j < 4; j++) { n.setXYZ(j, (r() - .5) * .6, .75, r() > .5 ? .5 : -.5); const b = .55 + r() * .4; col.set([b, b, b, .6], j * 4) } g.setAttribute('color', new THREE.BufferAttribute(col, 4)); parts.push(g) }
  return mergeGeometries(parts)
}

export function plantTrees(parent, mats, quality, plan) {
  const yard = new Yard(parent, 'Trees of Rhodes', quality), { low } = yard
  const leaf = options => leafTexture({ size: 13, count: 260, ...options }), made = [leaf({ hue: 74, spread: 16, saturation: 13, light: 34, narrow: .26, seed: 3 }), leaf({ hue: 84, spread: 20, saturation: 30, light: 23, narrow: .15, size: 19, seed: 5 }), leaf({ hue: 98, spread: 18, saturation: 24, light: 17, narrow: .3, size: 12, seed: 7 }), leaf({ hue: 76, spread: 24, saturation: 38, light: 27, seed: 11 }), leaf({ hue: 82, spread: 30, saturation: 24, light: 27, narrow: .3, size: 10, seed: 13 })]
  const [silver, needle, dark, green, dusty] = made.map((map, i) => foliageMaterial(map, { color: i === 2 ? '#cfc9a8' : '#ffffff', sway: [.14, .10, .10, .14, .08][i], through: [.45, .35, .2, .6, .4][i] }))
  const rows = list => list.map(([x, y, z, s, yaw]) => [x, y, z, s, s * (.92 + ((x * 7.3 + z) % 1 + 1) % 1 * .2), s, yaw])
  const grove = (list, kinds, material, name, { reach = [62, 230], tints = null } = {}) => kinds.forEach((kind, k) => {
    const mine = rows(list.filter((_, i) => i % kinds.length === k)); if (!mine.length) return
    yard.near([[kind.near, reach[0]], [kind.mid, reach[1]], [kind.far]], material, mine, name, { farShadow: false, tints })
    yard.near([[kind.wood, reach[1] * .7]], mats.stem, mine, `${name} stems`)
  })
  const vary = ['#ffffff', '#e8eed8', '#fff4dc', '#dfe8d6', '#f4ead2']
  grove(plan.olives, low ? [olive(4)] : [olive(4), olive(9)], silver, 'Olives', { tints: vary }); grove(plan.pines, low ? [pine(5)] : [pine(5), pine(12)], needle, 'Umbrella pines', { tints: vary }); grove(plan.cypresses, [cypress(3)], dark, 'Cypresses', { reach: [55, 210] }); grove(plan.broad, [olive(17)], green, 'Broad trees', { reach: [70, 230], tints: vary })
  const across = [0, 1].map(k => plan.vines.filter((_, i) => i % 2 === k).map(([x, y, z, s, yaw]) => [x, y, z, 1, s, 1, yaw])); across.forEach((list, k) => yard.near([[vine(k + 2, 34), 75], [vine(k + 2, 0), 190], [heart(new THREE.IcosahedronGeometry(1, 0).scale(3.7, .62, .5).translate(0, .6, 0), k + 4, { shadeLow: .3 })]], green, list, 'Vines', { farShadow: false, tints: vary }))
  yard.near([[bush(5, 30), 70], [heart(new THREE.IcosahedronGeometry(1, 0).scale(.85, .6, .85).translate(0, .35, 0), 8), 420]], dusty, plan.scrub.map(([x, y, z, s, yaw]) => [x, y, z, s, s, s, yaw]), 'Scrub', { farShadow: false, tints: vary })
  yard.dispose = () => { for (const t of made) t.dispose() }
  return yard
}
