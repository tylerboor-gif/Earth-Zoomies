import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'
import { bladeTexture, bush, datePalm, foliageMaterial, leafTexture, leafTree, palmFrondTexture, tuft } from './flora.js'
import { fewerLeaves, scatterByDistance } from './detail.js'
import { gizaNoise as noise, gizaShore, gizaTerrain, ISLANDS } from './giza-layout.js'
import { fieldPlan, grovePlan, isBuilt } from './giza-plan.js'
import { NILE } from './giza-boats.js'

// What grows by the river: palms, sycamore figs and acacias, strips of crops, papyrus and lotus, and the
// dry tufts that hold on at the edge of the sand.

/** Rows of standing corn over one field, following the ground: cards with their light coming from above. */
function cropRows(list, height, r, dense) {
  const pos = [], nor = [], uv = [], color = [], index = []
  const strip = (x0, z0, x1, z1, tall) => {
    const long = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(long / 9)), from = pos.length / 3, shift = r()
    for (let i = 0; i <= n; i++) { const t = i / n, x = x0 + (x1 - x0) * t + (r() - .5) * .3, z = z0 + (z1 - z0) * t + (r() - .5) * .3, y = gizaTerrain(x, z) - .05; for (const k of [0, 1]) { pos.push(x, y + k * tall, z + k * .1); nor.push(.1, .9, .3); uv.push(shift + t * long / 1.5, k * .96); const c = k ? 1 : .42; color.push(c, c, c, 1 - k * .7) } if (i) { const a = from + i * 2; index.push(a - 2, a, a - 1, a, a + 1, a - 1) } }
  }
  for (const f of list) { const tall = height * (.85 + r() * .3); for (let z = f.z0 + .5; z < f.z1; z += dense) strip(f.x0, z, f.x1, z, tall); for (let x = f.x0 + .1; x <= f.x1; x += Math.max(4, (f.x1 - f.x0) / 4 - .01)) strip(x, f.z0, x, f.z1, tall) }
  const g = new THREE.BufferGeometry(); for (const [name, data, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', color, 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size)); g.setIndex(index); return g
}

/** Wet dark earth under each field, a hand higher than the ditches around it. */
function beds(list) {
  const pos = [], index = []
  for (const f of list) { const n = Math.max(1, Math.round((f.x1 - f.x0) / 5)), at = pos.length / 3; for (let i = 0; i <= n; i++) for (const [q, dz, up] of [[0, -.4, -.3], [0, 0, .12], [1, 0, .12], [1, .4, -.3]]) { const x = f.x0 + (f.x1 - f.x0) * i / n, z = (q ? f.z1 : f.z0) + dz; pos.push(x, gizaTerrain(x, z) + up, z) } for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = at + i * 4 + k; index.push(a, a + 1, a + 4, a + 1, a + 5, a + 4) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals(); return g
}

/** A round floating leaf with its notch, and an open flower. */
function lotus() {
  const pads = [], flowers = [], r = randomFrom(8)
  for (let i = 0; i < 9; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 1.7, g = new THREE.CircleGeometry(.24 + r() * .2, 12, a, 5.9).rotateX(-Math.PI / 2).translate(Math.cos(a) * d, .03 + r() * .03, Math.sin(a) * d); pads.push(g) }
  for (let i = 0; i < 3; i++) { const a = r() * 6.28, d = r() * 1.4; for (let k = 0; k < 14; k++) { const t = k * 2.4, open = .35 + k * .05; flowers.push(new THREE.ConeGeometry(.05, .26, 4).scale(1, 1, .4).translate(0, .13, 0).rotateX(open).rotateY(t).translate(Math.cos(a) * d, .1, Math.sin(a) * d)) } }
  const plain = list => mergeGeometries(list.map(g => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n })); return { pads: plain(pads), flowers: plain(flowers) }
}

export function createPlants(group, mats, { low = false, reach = 1 } = {}) {
  const r = randomFrom(7171), far = [], textures = { frond: palmFrondTexture(), dry: palmFrondTexture(true), reed: bladeTexture({ tips: true, light: 28 }), straw: bladeTexture({ hue: 48, saturation: 34, light: 48, count: 70, seed: 6 }), green: bladeTexture({ hue: 80, saturation: 32, light: 27, count: 120, seed: 9 }), ripe: bladeTexture({ hue: 52, saturation: 30, light: 44, count: 120, seed: 11 }), fig: leafTexture({ hue: 92, light: 23, size: 17 }), thorn: leafTexture({ hue: 72, saturation: 26, light: 34, size: 9, count: 260 }) }
  for (const t of Object.values(textures)) t.wrapS = THREE.RepeatWrapping
  const M = { leaf: foliageMaterial(textures.frond, { boost: .1 }), dry: foliageMaterial(textures.dry, { through: .25, boost: .1 }), reed: foliageMaterial(textures.reed), straw: foliageMaterial(textures.straw, { sway: .06, through: .3 }), green: foliageMaterial(textures.green, { sway: .12 }), ripe: foliageMaterial(textures.ripe, { sway: .12, through: .4 }), flax: foliageMaterial(textures.green, { sway: .1, color: '#aebfd0' }), fig: foliageMaterial(textures.fig), thorn: foliageMaterial(textures.thorn, { through: .4 }) }
  const spread = (levels, material, rows, more) => { if (rows.length) far.push(scatterByDistance(group, levels, material, rows, more)) }

  // ---- trees
  const { palms, figs, acacias } = grovePlan(), tints = ['#ffffff', '#e9efd2', '#dfe6c0', '#f4ecc8'], D = 62 * reach, E = 190 * reach + 20
  for (let k = 0; k < 3; k++) {
    const seed = k * 7 + 5, fine = datePalm(seed, 36, [10, 30], [2, 7]), mid = datePalm(seed, 26, [6, 8], [1, 4]), far_ = datePalm(seed, 15, [4, 3], [1, 3]), rows = palms.filter((_, i) => i % 3 === k).map(([x, y, z, s, a], i) => [x, y, z, s, s * (.9 + (i * .37 % 1) * .3), s, a, Math.sin(i * 5.1) * .06, Math.cos(i * 3.7) * .06])
    spread([{ geometry: fine.trunk, within: D, most: 60 }, { geometry: mid.trunk, within: E }, { geometry: far_.trunk }], mats.palmBark, rows, { name: 'Palm trunks' })
    spread([{ geometry: fine.skirt, within: D, most: 60 }, { geometry: mid.skirt, within: E }], M.dry, rows, { name: 'Dry fronds', shadow: false })
    spread([{ geometry: fine.crown, within: D, most: 60 }, { geometry: mid.crown, within: E }, { geometry: far_.crown }], M.leaf, rows, { name: 'Palm crowns', tints })
  }
  for (const [shape, list, material, seed, flat] of [['broad', figs, M.fig, 3, .95], ['pine', acacias, M.thorn, 6, .78]]) {
    const tree = leafTree(seed, shape, 150), thin = fewerLeaves(tree.leaves, 2, 1.35), sparse = fewerLeaves(tree.leaves, 5, 2), rows = list.map(([x, y, z, s, a]) => [x, y, z, s, s * flat, s, a])
    spread([{ geometry: tree.wood, within: E }], mats.palmBark, rows, { name: `${shape} wood`, shadow: false }); spread([{ geometry: tree.leaves, within: D }, { geometry: thin, within: E }, { geometry: sparse }], material, rows, { name: `${shape} crowns`, tints })
  }

  // ---- fields
  const fields = fieldPlan(), crop = k => fields.filter(f => f.crop === k), soil = new THREE.Mesh(beds(fields), mats.soil); soil.receiveShadow = true; soil.name = 'Field beds'; group.add(soil)
  for (const [k, material, tall] of [[0, M.green, .85], [1, M.ripe, 1.05], [2, M.flax, .8], [3, M.green, .42]]) { const mesh = new THREE.Mesh(cropRows(low ? crop(k).filter(f => f.x0 < 500) : crop(k), tall, r, k === 3 ? 1.1 : low ? 1 : .58), material); mesh.receiveShadow = true; mesh.name = 'Crops'; group.add(mesh) }

  // ---- the water's edge
  const reeds = [], short = [], pads = [], wet = (x, z) => { const y = gizaTerrain(x, z); return y > -4.6 && y < -2.75 }
  const clump = (x, z) => { for (let k = 0; k < 6; k++) { const a = r() * 6.28, d = r() * 2.6, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; if (!wet(X, Z)) continue; const s = .75 + r() * .75; (r() < .75 ? reeds : short).push([X, Math.max(gizaTerrain(X, Z), -4.4) - .1, Z, s, s * (.95 + r() * .55), s, r() * 6.28]) } }
  for (let i = 0; i < (low ? 160 : 420); i++) { const z = (r() - .5) * 1050 + 20; if (z > -84 && z < 182) continue; if (noise(z / 19, 2) > .42) clump(gizaShore(z) + (r() - .35) * 6, z) }
  for (const [x, z, a, b] of ISLANDS) for (let i = 0; i < (low ? 20 : 46); i++) { const q = r() * 6.28, d = .75 + r() * .4; clump(x + Math.cos(q) * a * d, z + Math.sin(q) * b * d) }
  for (let i = 0; i < 260; i++) { const z = (r() - .5) * 900 + 20, x = gizaShore(z) + 3 + r() * 9; if ((z > -90 && z < 186) || noise(z / 26, 7) < .5) continue; pads.push([x, NILE + .03, z, 1, 1, 1, r() * 6.28]) }
  spread([{ geometry: tuft(2.3, 3.9, 7), within: 120 * reach }, { geometry: tuft(2.9, 3.9, 3), within: 520 * reach + 60 }], M.reed, reeds, { name: 'Papyrus', shadow: false }); spread([{ geometry: tuft(1.6, 1.6, 5, 4), within: 220 * reach }], M.green, short, { name: 'Rushes', shadow: false })
  const flower = lotus(), padMat = new THREE.MeshStandardMaterial({ color: '#4c5e2a', roughness: .55, side: THREE.DoubleSide }), petal = new THREE.MeshStandardMaterial({ color: '#e9dce2', roughness: .6 })
  spread([{ geometry: flower.pads, within: 200 * reach }], padMat, pads, { name: 'Lotus leaves', shadow: false }); spread([{ geometry: flower.flowers, within: 110 * reach }], petal, pads, { name: 'Lotus flowers', shadow: false })

  // ---- dry tufts and thorn bushes, in families, never evenly
  const dry = [], grass = [], thorn = []
  for (let i = 0; i < (low ? 160 : 430); i++) {
    const x = i % 4 ? 120 + r() ** .7 * 236 : -240 + r() * 380, z = (r() - .5) * 1000 + 60, moist = Math.max(0, (x - 250) / 100); if (noise(x / 47 + 5, z / 47) < .5 - moist * .16) continue
    const n = 3 + Math.floor(r() * 13), wide = 2.5 + r() * 6; if (r() < .3 && !isBuilt(x, z, 1.5)) thorn.push([x, gizaTerrain(x, z) - .1, z, .8 + r() * .8, .6 + r() * .6, .8 + r() * .8, r() * 6.28])
    for (let k = 0; k < n; k++) { const a = r() * 6.28, d = r() * wide, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; if (isBuilt(X, Z, .4) || gizaTerrain(X, Z) < -2.7) continue; const s = .35 + (1 - d / wide) * .5 + r() * .35; (r() < moist * .8 ? grass : dry).push([X, gizaTerrain(X, Z) - .06, Z, s, s * (.7 + r() * .6), s, r() * 6.28]) }
  }
  spread([{ geometry: tuft(1.6, 1.15, 5, 5), within: 170 * reach }], M.straw, dry, { name: 'Dry tufts', shadow: false }); spread([{ geometry: tuft(1.6, 1.0, 5, 7), within: 170 * reach }], M.green, grass, { name: 'Grass', shadow: false }); spread([{ geometry: bush(4, 26), within: 260 * reach }], M.thorn, thorn, { name: 'Thorn bushes' })
  return { update(eye) { for (const f of far) f.update(eye) }, dispose() { for (const t of Object.values(textures)) t.dispose(); for (const m of Object.values(M)) m.dispose(); padMat.dispose(); petal.dispose() } }
}
