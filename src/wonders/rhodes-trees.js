import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'
import { foliageMaterial, leafTexture } from './flora.js'
import { createRealTrees } from './real-trees.js'
import { islandHeight } from './rhodes-layout.js'
import { wildPlants } from './wild-plants.js'
import { V, Yard } from './rhodes-kit.js'

// The trees of a Greek island: silver olives, pines, slender cypresses, oaks and scrub, and vines in rows.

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
/** Seven metres of vines on low stakes, along x. */
function vine(seed, cards) {
  const r = randomFrom(seed), parts = []
  for (let k = 0; k < 4; k++) parts.push(heart(new THREE.IcosahedronGeometry(1, 0).scale(1.05, .5, .38).translate(-2.6 + k * 1.75, .72, (r() - .5) * .1), seed + k, { shadeLow: .3 }))
  for (let i = 0; i < cards; i++) { const g = new THREE.PlaneGeometry(.85, .8).rotateZ(r() * 6).rotateX((r() - .5) * 1.2).rotateY((r() - .5) * 2).translate((i / cards - .5) * 7, .55 + r() * .65, (r() - .5) * .5), n = g.attributes.normal, col = new Float32Array(16); for (let j = 0; j < 4; j++) { n.setXYZ(j, (r() - .5) * .6, .75, r() > .5 ? .5 : -.5); const b = .55 + r() * .4; col.set([b, b, b, .6], j * 4) } g.setAttribute('color', new THREE.BufferAttribute(col, 4)); parts.push(g) }
  return mergeGeometries(parts)
}

export function plantTrees(parent, mats, quality, plan) {
  const yard = new Yard(parent, 'Trees of Rhodes', quality), { low } = yard
  const leaves = leafTexture({ size: 13, count: 260, hue: 76, spread: 24, saturation: 38, light: 27, seed: 11 }), green = foliageMaterial(leaves, { sway: .14, through: .6 }), vary = ['#ffffff', '#e8eed8', '#fff4dc', '#dfe8d6', '#f4ead2']
  const across = [0, 1].map(k => plan.vines.filter((_, i) => i % 2 === k).map(([x, y, z, s, yaw]) => [x, y, z, 1, s, 1, yaw])); across.forEach((list, k) => yard.near([[vine(k + 2, 34), 75], [vine(k + 2, 0), 190], [heart(new THREE.IcosahedronGeometry(1, 0).scale(3.7, .62, .5).translate(0, .6, 0), k + 4, { shadeLow: .3 })]], green, list, 'Vines', { farShadow: false, tints: vary }))
  const stand = (list, kind, tall) => list.map(([x, y, z, s]) => ({ kind: Array.isArray(kind) ? kind[Math.floor(Math.abs(x * 7.3 + z * 3.1)) % kind.length] : kind, x, y, z, height: tall * s }))
  const wild = wildPlants({ seed: 412, tries: 30000, from: 560, reach: 1500, height: islandHeight, share: (x, z) => islandHeight(x, z) > 14 && Math.hypot(x, z - 200) > 540 ? 1 : 0, woods: ['oak', 'pine'] })
  const trees = createRealTrees(parent, [...stand(plan.olives, 'olive', 6.4), ...stand(plan.pines, 'pine', 10.5), ...stand(plan.cypresses, 'cypress', 11.5), ...stand(plan.broad, 'oak', 8.5), ...stand(plan.scrub, ['shrub', 'sagebrush'], 1.7), ...wild], { quality: low ? 'low' : quality, shadow: !low, bright: 1.5 })
  yard.ready = trees.ready; yard.sway = (time, camera) => trees.update(time, camera)
  yard.dispose = () => { leaves.dispose(); trees.dispose() }
  return yard
}
