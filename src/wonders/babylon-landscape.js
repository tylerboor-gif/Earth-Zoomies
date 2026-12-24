import * as THREE from 'three'
import { gizaNoise as noise } from './giza-layout.js'
import { brickTower, friezeBand, merlonRow, Parts, steppedMerlon } from './babylon-garden.js'
import { createRiverBoats, createSoaringBirds, riverCenter, riverWidth } from './babylon-life.js'
import { Masonry, randomFrom } from './masonry.js'
import { arcade, mudHouse, pave } from './town-kit.js'
import { bladeTexture, datePalm, foliageMaterial, leafTexture, leafTree, palmFrondTexture, palmShade, scatter, shade, tuft } from './flora.js'
import { createSunLight } from './sun-light.js'

// The city around the gardens: the processional way and its blue gate, crowded mudbrick quarters,
// the great ziggurat, palm groves and barley fields along the Euphrates.

// Warm morning light over the visitor's left shoulder as they face the stair.
export const BABYLON_SUN = new THREE.Vector3(-.66, .47, .58).normalize()
const TAU = Math.PI * 2

function groundHeight(x, z) {
  const away = Math.abs(x - riverCenter(z)), edge = riverWidth(z) * .52
  const bed = -2.4 * (1 - THREE.MathUtils.smoothstep(away, edge - 7, edge + 6))
  const levee = 1.1 * Math.exp(-(((away - edge - 14) / 9) ** 2)) * noise(x / 21, z / 21)
  const far = THREE.MathUtils.smoothstep(Math.hypot(x, z), 420, 1300)
  return bed + levee + far * (10 * noise(x / 210, z / 210) + 26 * noise(x / 620 + 3, z / 620) ** 2) * THREE.MathUtils.smoothstep(away, edge + 30, edge + 240)
}

function terrain(material) {
  const axis = (near, step) => { const out = []; for (let a = -2600; a < 2600;) { out.push(a); a += Math.abs(a) < near ? step : Math.abs(a) < near * 1.7 ? 14 : 70 } out.push(2600); return out }
  const xs = axis(330, 4), zs = axis(420, 6), w = xs.length
  const position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, away = Math.abs(x - riverCenter(z)) - riverWidth(z) * .52
    position.set([x, groundHeight(x, z), z], i * 3)
    const fertile = away < 0 ? 0 : THREE.MathUtils.smoothstep(away, 4, 16) * (1 - THREE.MathUtils.smoothstep(away, 90, 520) * .75)
    const town = Math.max(0, 1 - Math.hypot((x - 60) / 300, (z + 30) / 330))
    const garden = THREE.MathUtils.smoothstep(Math.hypot(x / 84, (z + 8) / 72), .8, 1.25)
    color.set([1, .25 + .7 * noise(x / 40, z / 40), Math.max(1 - garden, fertile * (1 - town * 1.5)) * (.55 + .6 * noise(x / 55 + 6, z / 55))], i * 3)
    if (row && col) index.push(i - w - 1, i - 1, i - w, i - 1, i, i - w)
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material)
  mesh.receiveShadow = true; mesh.name = 'Floodplain'
  return mesh
}

function river(material) {
  const v = [], index = []
  for (let i = 0; i <= 400; i++) {
    const z = -2600 + i * 13, c = riverCenter(z), half = riverWidth(z) * .72
    v.push(c - half, -.75, z, c + half, -.75, z)
    if (i) { const a = i * 2 - 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material); mesh.name = 'Euphrates'; mesh.receiveShadow = true
  return mesh
}

export function createBabylonLandscape(scene, { quality = 'balanced', mats } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Babylon'
  scene.add(group)
  const r = randomFrom(2261), parts = new Parts(), merlons = [], floor = new Masonry(31)
  const birds = createSoaringBirds(low)
  group.add(terrain(mats.ground), river(mats.river), birds)
  const boats = createRiverBoats(group, low, mats)
  const put = (geometry, material, rows, options) => { if (rows.length) group.add(scatter(geometry, material, rows, options)) }

  // ---- processional way: baked-brick paving, long pools, low glazed walls
  pave(floor, { left: -9, right: 9, back: 55, front: 330, y: .04, slab: 1.7 })
  pave(floor, { left: -60, right: 60, back: 33, front: 58, y: .02, slab: 1.9 })
  for (const s of [-1, 1]) {
    for (let z = 64; z < 214; z += 30) {
      const x0 = s < 0 ? -19 : 12, x1 = s < 0 ? -12 : 19
      parts.box(mats.trim, x0 - .6, x1 + .6, 0, .5, z - .6, z + 22.6); parts.box(mats.pool, x0, x1, .2, .56, z, z + 22)
    }
    parts.box(mats.brick, s * 25 - .7, s * 25 + .7, 0, 3.2, 60, 222); friezeBand(parts, mats.frieze, s * 25 - .7, s * 25 + .7, 60, 222, 2.2, .9, .1, 'ew')
    merlonRow(merlons, s * 25, 60, s * 25, 222, 3.2, 2.6)
  }

  // ---- the blue gate at the far end
  const gate = arcade({ count: 1, span: 7, pier: 4.5, height: 17, depth: 9, spring: 8 })
  parts.add(mats.glazed, gate.geometry.translate(0, 0, 232))
  friezeBand(parts, mats.frieze, -8.1, 8.1, 227.5, 236.5, 13.6, 1.8)
  merlonRow(merlons, -8, 228, 8, 228, 17); merlonRow(merlons, -8, 236, 8, 236, 17)
  for (const s of [-1, 1]) {
    brickTower(parts, mats, merlons, { x: s * 12.4, z: 232, w: 9, d: 13, y: 0, height: 23, wall: mats.glazed })
    for (let i = 0; i < 9; i++) {
      const x = s * (30 + i * 27)
      parts.box(mats.brickFar, x - 13.6, x + 13.6, -1, 11, 228, 235); merlonRow(merlons, x - 13.5, 228.4, x + 13.5, 228.4, 11); merlonRow(merlons, x - 13.5, 234.6, x + 13.5, 234.6, 11)
      brickTower(parts, mats, merlons, { x: x + s * 13.6, z: 231.5, w: 7, d: 11, y: -1, height: 16, wall: mats.brickFar, crown: mats.brickFar })
    }
  }

  // ---- Etemenanki, the great ziggurat
  const zx = 215, zz = -330
  let at = 0
  for (const [half, h] of [[62, 24], [50, 15], [39, 11], [30, 10], [21, 10], [12.5, 14]]) {
    const last = half < 13, mat = last ? mats.glazed : mats.brickFar
    parts.box(mat, zx - half, zx + half, at, at + h, zz - half, zz + half, h * .07)
    const n = Math.round(half / 3.4)
    for (let i = -n; i <= n; i++) for (const s of [-1, 1]) {
      const u = i / n * (half - 1.6), w = half / n * .3, k = h * .035
      parts.box(mat, zx + u - w, zx + u + w, at, at + h - 1.4, zz + s * half - .9 - s * k, zz + s * half + .9 - s * k)
      parts.box(mat, zx + s * half - .9 - s * k, zx + s * half + .9 - s * k, at, at + h - 1.4, zz + u - w, zz + u + w)
    }
    const e = half - h * .07
    merlonRow(merlons, zx - e, zz + e, zx + e, zz + e, at + h, 3); merlonRow(merlons, zx - e, zz - e, zx - e, zz + e, at + h, 3); merlonRow(merlons, zx + e, zz - e, zx + e, zz + e, at + h, 3)
    at += h
  }
  for (let i = 0; i < 40; i++) parts.box(mats.brickFar, zx - 5, zx + 5, 0, 49 - i * 1.2, zz + 34 + i * 1.65, zz + 36.2 + i * 1.65)
  for (const s of [-1, 1]) for (let i = 0; i < 24; i++) parts.box(mats.brickFar, zx + s * (6 + i * 2) - 1.1, zx + s * (6 + i * 2) + 1.1, 0, 24 - i, zz + 61, zz + 67)

  // ---- palaces and temples standing over the houses
  for (const [x, z, w, d, h] of [[118, -96, 40, 34, 13], [-118, -130, 44, 36, 12], [96, 118, 34, 30, 11], [-104, 126, 36, 30, 12], [40, -190, 60, 40, 14], [270, -60, 46, 50, 15], [230, 110, 40, 34, 12]]) {
    parts.box(mats.brickFar, x - w / 2, x + w / 2, -1, h, z - d / 2, z + d / 2)
    parts.box(mats.brickFar, x - w * .3, x + w * .3, h, h + 5, z - d * .3, z + d * .2)
    for (const a of [-1, 1]) for (const b of [-1, 1]) brickTower(parts, mats, merlons, { x: x + a * w / 2, z: z + b * d / 2, w: 7, d: 7, y: -1, height: h + 5, wall: mats.brickFar, crown: mats.brickFar })
    for (const b of [-1, 1]) { merlonRow(merlons, x - w / 2 + 4, z + b * (d / 2 - .4), x + w / 2 - 4, z + b * (d / 2 - .4), h); merlonRow(merlons, x + b * (w / 2 - .4), z - d / 2 + 4, x + b * (w / 2 - .4), z + d / 2 - 4, h) }
    for (let u = -w / 2 + 6; u < w / 2 - 5; u += 3.4) for (const b of [-1, 1]) parts.box(mats.brickFar, x + u, x + u + 1.5, -1, h - 1.5, z + b * d / 2 - .6, z + b * d / 2 + .6)
    parts.box(mats.dark, x - 2, x + 2, 0, 6, z + d / 2 - .2, z + d / 2 + .1)
  }

  // ---- streets of houses
  const kits = [3, 7, 11, 19, 27, 35].slice(0, low ? 3 : 6).map(seed => ({ ...mudHouse(seed), rows: [] })), taken = []
  const reserved = (x, z) => (Math.abs(x) < 82 && z > -70 && z < 62) || (Math.abs(x) < 33 && z > 0 && z < 340) || (z > 220 && z < 244) || Math.hypot(x - zx, z - zz) < 100
    || [[118, -96, 28], [-118, -130, 30], [96, 118, 26], [-104, 126, 26], [40, -190, 36], [270, -60, 34], [230, 110, 28]].some(([a, b, q]) => Math.abs(x - a) < q && Math.abs(z - b) < q)
    || Math.abs(x - riverCenter(z)) < riverWidth(z) * .52 + 17
  for (let i = 0; i < 1500; i++) {
    const gx = Math.floor(r() * 44) - 24, gz2 = Math.floor(r() * 44) - 28
    const bend = (noise(gx / 9, gz2 / 9) - .5) * 9, x = gx * 15.5 + bend + (gz2 % 2) * 3, z = gz2 * 14 + bend * .7
    if (reserved(x, z) || noise(x / 95 + 2, z / 95) < .24 + Math.max(0, Math.hypot(x, z) - 230) / 700 || taken.some(([a, b]) => Math.abs(a - x) < 10 && Math.abs(b - z) < 10)) continue
    taken.push([x, z])
    const s = 1 + r() * .3
    kits[i % kits.length].rows.push([x, groundHeight(x, z) - .3, z, s, s * (1 + r() * .8), s, Math.round(r() * 4) * Math.PI / 2 + (r() - .5) * .12])
  }
  for (const kit of kits) {
    put(kit.walls, mats.plaster, kit.rows, { name: 'Mudbrick houses', tints: ['#ffffff', '#efe2cf', '#e2cfb4', '#f6efe4', '#dcc3a0'] })
    put(kit.dark, mats.dark, kit.rows, { name: 'Doorways', shadow: false }); put(kit.wood, mats.timber, kit.rows, { name: 'Roof beams', shadow: false })
  }

  // ---- palms, orchards, reeds
  const textures = [palmFrondTexture(), palmFrondTexture(true), leafTexture({ hue: 82, saturation: 28, light: 23, seed: 31, size: 15 }), bladeTexture({ tips: true }), bladeTexture({ hue: 62, saturation: 26, light: 32, count: 70, seed: 8 })]
  const leaves = textures.map((t, i) => foliageMaterial(t, { through: i === 1 ? .25 : .55, boost: i < 2 ? .1 : .26 }))
  const palms = [1, 2, 3, 4].map(seed => ({ ...datePalm(seed * 7 + 2), stem: palmShade(seed * 7 + 2), rows: [] })), orchard = [], reeds = [], grass = []
  const palm = (x, z, s = .8 + r() * .5) => palms[Math.floor(r() * 4)].rows.push([x, groundHeight(x, z) - .2, z, s, s * (.9 + r() * .3), s, r() * TAU, (r() - .5) * .1, (r() - .5) * .1])
  for (const s of [-1, 1]) for (let z = 63; z < 222; z += 10) { palm(s * 22, z, .95 + r() * .12); palm(s * 29.5, z + 4, .9 + r() * .3) }
  const clear = (x, z) => reserved(x, z) && Math.abs(x - riverCenter(z)) > riverWidth(z) * .52 + 17 || taken.some(([a, b]) => Math.abs(a - x) < 7.5 && Math.abs(b - z) < 7.5)
  for (let i = 0, tries = 0; i < (low ? 260 : 760) && tries < 9000; tries++) {
    const bank = r() < .6, z = (r() - .5) * 1100, side = r() < .5 ? -1 : 1
    const x = bank ? riverCenter(z) + side * (riverWidth(z) * .52 + 5 + r() * r() * 110) : (r() - .5) * 860
    if (clear(x, z) || Math.abs(x - riverCenter(z)) < riverWidth(z) * .52 + 3 || noise(x / 34 + 5, z / 34) < .4) continue
    if (r() < .72) palm(x, z); else orchard.push([x, groundHeight(x, z) - .2, z, .7 + r() * .5, .7 + r() * .4, .7 + r() * .5, r() * TAU]); i++
  }
  for (let i = 0; i < 90; i++) { const a = r() * TAU, k = 1.05 + r() * .22, x = Math.cos(a) * 80 * k, z = -8 + Math.sin(a) * 62 * k; if (Math.abs(x) > 30 || z < 0) r() < .6 ? palm(x, z) : orchard.push([x, 0, z, .9 + r() * .4, .9 + r() * .4, .9 + r() * .4, r() * TAU]) }
  for (const kind of palms) {
    put(kind.trunk, mats.bark, kind.rows, { name: 'Palm trunks', shadow: false }); shade(group, kind.stem, kind.rows); put(kind.skirt, leaves[1], kind.rows, { name: 'Dry fronds', shadow: false })
    put(kind.crown, leaves[0], kind.rows, { name: 'Palm crowns', tints: ['#ffffff', '#e9efd2', '#dfe6c0'] })
  }
  const tree = leafTree(71, 'broad', low ? 80 : 140)
  put(tree.wood, mats.bark, orchard, { name: 'Orchard trunks', shadow: false }); put(tree.leaves, leaves[2], orchard, { name: 'Orchard crowns', tints: ['#ffffff', '#dfe8c6', '#f0ebcf'] })
  for (let i = 0; i < (low ? 500 : 2200); i++) { const z = (r() - .5) * 900, side = r() < .5 ? -1 : 1, x = riverCenter(z) + side * (riverWidth(z) * .52 - 1 + r() * 7), s = .7 + r() * .7; reeds.push([x, groundHeight(x, z) - .3, z, s, s, s, r() * TAU]) }
  for (let i = 0; i < (low ? 300 : 1500); i++) { const x = (r() - .5) * 560, z = (r() - .5) * 600, s = .5 + r() * .8; if (!clear(x, z) && Math.abs(x - riverCenter(z)) > riverWidth(z) * .52 + 4) grass.push([x, groundHeight(x, z) - .1, z, s, s, s, r() * TAU]) }
  put(tuft(2.4, 3.4, 6), leaves[3], reeds, { name: 'Papyrus and reeds', shadow: false }); put(tuft(1.7, 1.1, 4, 5), leaves[4], grass, { name: 'Grass', shadow: false })

  parts.build(group)
  put(steppedMerlon(), mats.brickFar, merlons, { name: 'City battlements' })
  group.add(floor.mesh(mats.paving, { name: 'Processional way', shadow: false }))

  const sun = createSunLight(BABYLON_SUN, { color: [1, .86, .66], intensity: 6, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 105, far: 230 })
  group.add(sun.light, sun.light.target)

  return {
    update(time, camera, dt = 1 / 60) {
      const clock = Number.isFinite(time) ? time : 0
      birds.material.uniforms.clock.value = clock
      boats.update(clock)
      if (camera) sun.update(camera, dt)
    },
    dispose() {
      const resources = new Set()
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material?.isMaterial) resources.add(node.material)
        if (node.isInstancedMesh) resources.add(node)
      })
      for (const item of [...resources, ...textures]) item.dispose()
      sun.light.shadow.dispose()
      group.removeFromParent()
    },
  }
}
