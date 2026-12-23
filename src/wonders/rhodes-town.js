import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gizaNoise as noise } from './giza-layout.js'
import { islandHeight } from './rhodes-layout.js'
import { Masonry, randomFrom } from './masonry.js'
import { arcade, crenellate, flutedColumn, house, pave, roundTower, stonePlatform } from './town-kit.js'
import { bladeTexture, creeper, foliageMaterial, leafTexture, leafTree, rock, scatter, tuft } from './flora.js'

// The walled town of Rhodes: quays, arcaded city wall, towers, houses climbing the slopes,
// the hilltop temple, and the crags, pines and cypresses around it all.

const TAU = Math.PI * 2
const QUAY = 3.4, TERRACE = 17.5

function terrain(material) {
  const axis = (from, to, step) => { const out = []; for (let a = from; a < to;) { out.push(a); a += step(a) } out.push(to); return out }
  const xs = axis(-1500, 1500, x => (Math.abs(x) < 330 ? 4 : Math.abs(x) < 620 ? 8 : 40))
  const zs = axis(-70, 1500, z => (z < 420 ? 4 : z < 700 ? 9 : 40))
  const w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  const height = (x, z) => {
    // Under the paved quays the hillside drops away so it never pokes through the stones.
    const paved = Math.abs(x) < 134 && z > 74 && z < 154 ? 1 : Math.abs(x) < 55 && z > 130 && z < 204 ? 1 : 0
    return islandHeight(x, z) - paved * 4
  }
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, y = height(x, z)
    position.set([x, y, z], i * 3)
    const e = 3, steep = Math.hypot(islandHeight(x + e, z) - islandHeight(x - e, z), islandHeight(x, z + e) - islandHeight(x, z - e)) / (2 * e)
    const bare = THREE.MathUtils.smoothstep(steep, .42, .8) + Math.max(0, noise(x / 26, z / 26 + 7) - .62) * 1.2 + (1 - THREE.MathUtils.smoothstep(y, 1, 4)) * .8
    color.set([1, Math.min(1, bare), Math.max(0, 1 - bare) * (.45 + .7 * noise(x / 60 + 4, z / 60))], i * 3)
    if (row && col) index.push(i - w - 1, i - 1, i - w, i - 1, i, i - w)
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3))
  g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material)
  mesh.receiveShadow = mesh.castShadow = true
  mesh.name = 'Rhodes hills'
  return mesh
}

function windmill(mats, blocks, x, y, z, yaw, r) {
  const core = roundTower(blocks, { x, y, z, radius: 3.6, height: 11, course: .7, width: 1, batter: .07, crown: false })
  const cap = new THREE.ConeGeometry(3.5, 3.2, 20).translate(x, y + 12.8, z)
  const hub = new THREE.Group()
  hub.position.set(x - Math.sin(yaw) * 3.7, y + 11, z - Math.cos(yaw) * 3.7); hub.rotation.y = yaw
  const wheel = new THREE.Group(), spars = [], sails = []
  spars.push(new THREE.CylinderGeometry(.28, .32, 2.4, 10).rotateX(Math.PI / 2).translate(0, 0, .8))
  spars.push(new THREE.TorusGeometry(5.7, .05, 5, 48))
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU
    spars.push(new THREE.CylinderGeometry(.05, .09, 6, 5).translate(0, 3, 0).rotateZ(a))
    const s = new THREE.PlaneGeometry(1, 1, 3, 5), p = s.attributes.position
    for (let k = 0; k < p.count; k++) { const u = p.getX(k) + .5, v = p.getY(k) + .5; p.setXYZ(k, u * 1.7 * v + .06, 1.3 + v * 4.4, -Math.sin(u * 3.14) * .35 * v - u * .5) }
    s.computeVertexNormals(); s.rotateZ(a); if (r() > .15) sails.push(s)
  }
  wheel.add(new THREE.Mesh(mergeGeometries(spars.map(g => g.toNonIndexed())), mats.timber), new THREE.Mesh(mergeGeometries(sails), mats.canvas))
  for (const m of wheel.children) m.castShadow = true
  hub.add(wheel)
  return { core, cap, hub, wheel }
}

export function createRhodesTown(group, mats, { low = false } = {}) {
  const r = randomFrom(9041), walls = new Masonry(71), pale = new Masonry(72), floor = new Masonry(73)
  const cores = [], arches = [], roofs = [], dark = []
  const put = (...args) => { const m = scatter(...args); group.add(m); return m }
  group.add(terrain(mats.ground))

  // ---- quays, side arms and the temple terrace (walkable: sizes match HARBOR_STRUCTURES)
  cores.push(stonePlatform(walls, floor, { left: -135, right: 135, back: 78, front: 155, bottom: -3, top: QUAY, course: .8, width: 1.7, slab: 2.2, sides: 'new' }))
  for (const s of [-1, 1]) {
    cores.push(stonePlatform(walls, floor, { left: s < 0 ? -128 : 82, right: s < 0 ? -82 : 128, back: -12, front: 95, bottom: -3, top: 4, course: .8, width: 1.7, slab: 2.2 }))
  }
  cores.push(stonePlatform(walls, floor, { left: -56, right: 56, back: 135, front: 205, bottom: QUAY, top: TERRACE, width: 2.4, slab: 2.4, cornice: true }))
  for (let i = 0; i < 48; i++) {
    const h = 14.1 / 48, z = 106 + (i + .5) * 29 / 48
    for (let x = -13; x < 13;) { const w = Math.min(2.2 + r() * 2.4, 13 - x); pale.block(x + w / 2, QUAY + (i + .5) * h - .3, z, 0, -1, w - .02, h + .6, .64); x += w }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 12; i++) { const z = 107.2 + i * 2.42, top = QUAY + 1.4 + (i + 1) * 14.1 / 12; for (const f of [-1, 1]) pale.block(s * 14.1, (QUAY + top) / 2, z, f, 0, 2.4, top - QUAY, 1.7); pale.block(s * 14.1, (QUAY + top) / 2, z, 0, -1, 1.7, top - QUAY, 2.4) }
  }

  // ---- arcaded city wall with towers
  const flank = (x0, x1, z, y, h, spec) => {
    const n = Math.max(1, Math.round((x1 - x0 - 2.4) / (spec.span + spec.pier)))
    const a = arcade({ count: n, height: h, depth: spec.depth, span: spec.span, pier: spec.pier })
    a.geometry.scale((x1 - x0) / a.length, 1, 1).translate((x0 + x1) / 2, y, z)
    arches.push(a.geometry)
    crenellate(walls, { x: (x0 + x1) / 2, y: y + h, z: z - spec.depth / 2, nx: 0, nz: -1, length: x1 - x0 })
    crenellate(walls, { x: (x0 + x1) / 2, y: y + h, z: z + spec.depth / 2, nx: 0, nz: 1, length: x1 - x0 })
  }
  const spec = { span: 6.4, pier: 2.4, depth: 4.5 }
  for (const s of [-1, 1]) {
    const run = (a, b, ...rest) => flank(s < 0 ? -b : a, s < 0 ? -a : b, ...rest)
    run(15, 56, 133.2, QUAY, 13.6, { ...spec, depth: 3.4 })
    run(62, 98, 134, QUAY, 13.6, spec); run(104, 150, 134, QUAY, 13.6, spec)
    run(156, 214, 128, QUAY + 2, 17, spec)
  }
  const towers = [
    [58, 134, 5.2, 24, 1], [101, 134, 5, 21, 0], [153, 131, 6.4, 28, 1], [218, 126, 7, 27, 0],
    [122, 88, 5, 16, 1], [188, 168, 6, 26, 1], [252, 188, 7.5, 30, 0], [232, 236, 6, 34, 1], [276, 142, 6, 24, 1],
  ]
  for (const s of [-1, 1]) for (const [ax, z, radius, h, roofed] of towers) {
    const x = s * ax + (s < 0 ? (z % 7) * 2 : 0), y = Math.max(QUAY, islandHeight(x, z)) - 2, tall = h * (s < 0 ? 1 - (ax % 3) * .1 : 1)
    cores.push(roundTower(walls, { x, y, z, radius, height: tall, course: .8, width: 1.25, batter: .018 }))
    for (let i = 0; i < 7; i++) { const a = i * 2.4 + s, at = 5 + i * (tall - 8) / 7, k = radius - at * .018 + .02; dark.push(new THREE.BoxGeometry(.7, 1.8, .24).rotateY(Math.PI / 2 - a).translate(x + Math.cos(a) * k, y + at, z + Math.sin(a) * k)) }
    if (roofed) roofs.push(new THREE.ConeGeometry(radius * .98, radius * 1.7, 28, 1).translate(x, y + tall + 1.2 + radius * .85, z))
  }
  // curtain walls between the hill towers
  const curtain = (ax, az, bx, bz, h) => {
    const n = 5, dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), nx = dz / length, nz = -dx / length, sign = nz > 0 ? -1 : 1
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n, x = ax + dx * t, z = az + dz * t, y = Math.max(QUAY, islandHeight(x, z))
      for (const f of [1, -1]) walls.wall({ x: x + nx * f * 1.2, y: y - 6, z: z + nz * f * 1.2, nx: nx * f, nz: nz * f, length: length / n + .3, height: h + 6, course: 1.1, width: 2.1, depth: 1.3 })
      crenellate(walls, { x: x + nx * sign * 1.2, y: y + h, z: z + nz * sign * 1.2, nx: nx * sign, nz: nz * sign, length: length / n })
    }
  }
  for (const s of [-1, 1]) { curtain(s * 218, 126, s * 252, 188, 14); curtain(s * 252, 188, s * 232, 236, 15); curtain(s * 188, 168, s * 153, 131, 13); curtain(s * 218, 126, s * 276, 142, 12) }

  // ---- temple of Helios on the terrace
  for (let i = 0; i < 3; i++) stonePlatform(pale, pale, { left: -23 + i, right: 23 - i, back: 158 + i, front: 188 - i, bottom: TERRACE + i * .75 - .1, top: TERRACE + (i + 1) * .75, course: .9, width: 2.6, slab: 2.4 })
  const base = TERRACE + 2.25, columns = []
  for (let i = 0; i < 10; i++) for (let k = 0; k < 6; k++) if (!i || i === 9 || !k || k === 5) columns.push([-18.9 + i * 4.2, base, 162 + k * 4.4, 1, 1, 1])
  put(flutedColumn(.92, 11.5), mats.marble, columns, { name: 'Temple columns' })
  for (const [nx, nz, x, z, length] of [[0, -1, 0, 160.9, 40.4], [0, 1, 0, 185.1, 40.4], [1, 0, 20.2, 173, 24.2], [-1, 0, -20.2, 173, 24.2]]) {
    for (const f of [1, -1]) pale.wall({ x: x - (f < 0 ? nx * 2.2 : 0), y: base + 11.5, z: z - (f < 0 ? nz * 2.2 : 0), nx: nx * f, nz: nz * f, length, height: 2.5, course: 1.25, width: 4.2, depth: 1.2, rough: .015 })
    pale.wall({ x: x + nx * .7, y: base + 14, z: z + nz * .7, nx, nz, length: length + 1.4, height: .5, course: .5, width: 2.1, depth: 2.4, rough: .01 })
    pale.wall({ x: x - nx * 5.6, y: base, z: z - nz * 5.6, nx, nz, length: length - 11.2, height: 11.5, course: 1.1, width: 2.3, depth: 1 })
  }
  const gable = new THREE.Shape([[-21, 0], [21, 0], [0, 5.6]].map(p => new THREE.Vector2(...p)))
  const pediment = new THREE.ExtrudeGeometry(gable, { depth: 24.4, bevelEnabled: false }).toNonIndexed(); pediment.translate(0, base + 14.4, 160.8); pediment.deleteAttribute('uv')
  cores.push({ geometry: pediment, material: mats.marble })
  for (const s of [-1, 1]) {
    const slab = new THREE.BoxGeometry(22.6, .4, 27.4), k = Math.atan2(5.6, 21)
    slab.rotateZ(-s * k).translate(s * 10.6, base + 17.55, 173); roofs.push(slab)
  }
  dark.push(new THREE.BoxGeometry(4.2, 8, .3).translate(0, base + 4, 166.4))

  // ---- houses, packed along the quay and climbing the slopes
  const kits = Array.from({ length: low ? 5 : 9 }, (_, i) => ({ ...house(i * 13 + 5), rows: [] }))
  const taken = []
  const free = (x, z, gap) => {
    if (Math.abs(x) < 17 && z < 140) return false
    if (Math.abs(x) < 60 && z > 126 && z < 212) return false
    if (z > 123 && z < 142 && Math.abs(x) < 222) return false
    if (towers.some(([a, b, q]) => Math.hypot(Math.abs(x) - a, z - b) < q + 6)) return false
    return !taken.some(([a, b]) => Math.abs(a - x) < gap && Math.abs(b - z) < gap * .84)
  }
  const build = (x, z, turn, gap) => {
    if (!free(x, z, gap)) return
    const y = Math.abs(x) < 134 && z < 154 ? QUAY : islandHeight(x, z)
    if (y < 2.4 || y > 120) return
    const e = 5, slope = Math.hypot(islandHeight(x + e, z) - islandHeight(x - e, z), islandHeight(x, z + e) - islandHeight(x, z - e)) / (2 * e)
    if (slope > .85 && z > 142) return
    taken.push([x, z])
    const s = .95 + r() * .28
    kits[Math.floor(r() * kits.length)].rows.push([x, y + (y === QUAY ? 0 : -.4), z, s, s * (.95 + r() * .35), s, turn])
  }
  for (const line of [0, 1]) for (const s of [-1, 1]) for (let x = 22; x < 134; x += 13 + r() * 3) build(s * x, 98 + line * 16 + r() * 3, Math.PI + (r() - .5) * .14, 10.5)
  for (let i = 0; i < (low ? 700 : 2200); i++) {
    const x = (r() - .5) * 860, z = 144 + r() ** 1.4 * 330
    if (noise(x / 70 + 1, z / 70) < .36 + z / 1900) continue
    build(x, z, Math.round(r() * 4) * Math.PI / 2 + (noise(x / 90, z / 90) - .5) * 1.4, 11.5)
  }
  // storehouses along the outer edge of the harbor arms
  for (const s of [-1, 1]) for (let z = 4; z < 84; z += 12.5) { taken.push([s * 120, z]); kits[Math.floor(r() * kits.length)].rows.push([s * (120 + r()), 4, z, 1, 1 + r() * .3, 1, s * Math.PI / 2]) }
  for (let i = 0; i < 90; i++) build((r() > .5 ? 1 : -1) * (138 + r() * 260), 20 + r() * 110, Math.round(r() * 4) * Math.PI / 2 + (r() - .5) * .3, 13)
  const washes = ['#fff6e4', '#f3dfc0', '#ecd0a8', '#f7ead2', '#e2c3a0', '#dfd6c4']
  for (const [i, kit] of kits.entries()) {
    put(kit.wall, mats.plaster, kit.rows, { name: 'House walls', tints: washes.slice(i % 6).concat(washes) })
    put(kit.tile, mats.roof, kit.rows, { name: 'House roofs' })
    put(kit.trim, mats.trim, kit.rows, { name: 'House trim', shadow: false })
    put(kit.dark, mats.dark, kit.rows, { name: 'Windows', shadow: false })
    put(kit.wood, mats.shutter, kit.rows, { name: 'Shutters', shadow: false, tints: ['#ffffff', '#c98f6a', '#b7c79a'] })
  }

  // ---- windmills on the harbor arms
  const mills = [[-104, 26, .5], [-104, 58, .5], [104, 26, -.5], [104, 58, -.5]].map(([x, z, yaw]) => windmill(mats, walls, x, 4, z, yaw, r))
  for (const m of mills) { cores.push(m.core); roofs.push(m.cap); group.add(m.hub) }

  // ---- banners on the wall towers
  const flags = [], poles = []
  for (const s of [-1, 1]) for (const [ax, z, , h, roofed] of towers) {
    const x = s * ax + (s < 0 ? (z % 7) * 2 : 0), y = Math.max(QUAY, islandHeight(x, z)) + h * (s < 0 ? 1 - (ax % 3) * .1 : 1) + (roofed ? 7 : 0)
    poles.push([x, y, z, 1, 1, 1]); flags.push([x, y + 5.6, z, 1, 1, 1, .7])
  }
  put(new THREE.CylinderGeometry(.07, .1, 8, 6).translate(0, 3, 0), mats.timber, poles, { name: 'Flag poles', shadow: false })
  const flag = new THREE.PlaneGeometry(3.6, 1.7, 14, 1).translate(1.85, 0, 0), flagHome = flag.attributes.position.array.slice()
  put(flag, mats.cloth, flags, { name: 'Banners' })

  const merged = list => mergeGeometries(list.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); n.computeVertexNormals(); return n }))
  const add = (geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m) }
  add(merged(arches), mats.masonry, 'City wall arcades')
  add(merged(roofs), mats.roof, 'Tower and temple roofs')
  add(merged(dark), mats.dark, 'Arrow slits', false)
  add(merged(cores.filter(c => !c.material).map(c => c.geometry)), mats.dark, 'Masonry cores')
  for (const c of cores) if (c.material) add(c.geometry, c.material, 'Temple gable')
  group.add(walls.mesh(mats.wallBlocks, { name: 'City walls' }), pale.mesh(mats.marbleBlocks, { name: 'Temple stonework' }), floor.mesh(mats.paving, { name: 'Quay paving', shadow: false }))

  // ---- trees, creepers, scrub and rock
  const textures = [
    leafTexture({ hue: 82, saturation: 26, light: 25, seed: 11, size: 13 }), leafTexture({ hue: 80, saturation: 26, light: 18, seed: 12, size: 17, narrow: .16, count: 420 }),
    leafTexture({ hue: 84, saturation: 22, light: 14, seed: 13, size: 12, narrow: .3, count: 380 }), leafTexture({ hue: 80, saturation: 32, light: 20, seed: 14, size: 19, narrow: .7 }),
    bladeTexture({ hue: 64, saturation: 24, light: 32, count: 70, seed: 8 }),
  ]
  const leaves = textures.map((t, i) => foliageMaterial(t, { sway: [.14, .1, .06, .05, .1][i] }))
  const species = [['broad', 0, 21], ['pine', 1, 22], ['cypress', 2, 23], ['broad', 0, 24], ['pine', 1, 25]].map(([shape, leaf, seed]) => ({ ...leafTree(seed, shape, low ? 70 : 130), leaf, shape, rows: [] }))
  const canopy = low ? 700 : 2600
  for (let i = 0, tries = 0; i < canopy && tries < canopy * 9; tries++) {
    const x = (r() - .5) * 980, z = tries % 4 ? 142 + r() * 420 : 10 + r() * 130
    const y = islandHeight(x, z)
    if (y < 2.6 || (Math.abs(x) < 136 && z < 156) || (Math.abs(x) < 60 && z < 208)) continue
    if (noise(x / 44 + 9, z / 44) < .34 || taken.some(([a, b]) => Math.abs(a - x) < 7 && Math.abs(b - z) < 7)) continue
    const kind = species[Math.floor(r() * 5)], s = 1.05 + r() * .9
    kind.rows.push([x, y - .3, z, s, s * (kind.shape === 'cypress' ? 1.2 + r() * .4 : .9 + r() * .25), s, r() * TAU]); i++
  }
  for (const [x, z] of [[-24, 88], [24, 88], [-48, 88], [48, 88], [-72, 88], [72, 88], [-94, 78], [94, 78], [-90, 8], [92, -6]]) species[Math.abs(x) % 3 === 0 ? 2 : 0].rows.push([x, Math.abs(x) > 82 ? 4 : QUAY, z, .85, .9, .85, r() * TAU])
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) species[2].rows.push([s * (28 + (i % 2) * 6 + r()), TERRACE, 144 + i * 10, .9, 1.35, .9, r() * TAU])
  for (const kind of species) {
    put(kind.wood, mats.bark, kind.rows, { name: 'Tree trunks', shadow: false })
    put(kind.leaves, leaves[kind.leaf], kind.rows, { name: 'Tree crowns', tints: ['#ffffff', '#dfe8c6', '#f0ebcf', '#cfdcb8'] })
  }

  const ivy = [[], [], []]
  const hang = (x, y, z, nx, nz, s) => ivy[Math.floor(r() * 3)].push([x, y, z, s, s * (.8 + r() * .8), 1, Math.atan2(nx, nz)])
  for (const s of [-1, 1]) {
    for (let i = 0; i < 46; i++) { const x = 16 + r() * 128, n = noise(x / 11 + s * 5, 3); if (n > .42) hang(s * x, QUAY + 14.4, 131.6, 0, -1, .9 + r() * .9) }
    for (let i = 0; i < 30; i++) hang(s * (28 + r() * 62), 4.4, r() < .5 ? -14.2 : 18.2, 0, r() < .5 ? -1 : 1, .6 + r() * .5)
    for (const [ax, z, q, h] of towers) for (let i = 0; i < 7; i++) { const a = r() * TAU, x = s * ax + (s < 0 ? (z % 7) * 2 : 0); hang(x + Math.cos(a) * q, Math.max(QUAY, islandHeight(x, z)) + h * (.25 + r() * .4), z + Math.sin(a) * q, Math.cos(a), Math.sin(a), .8 + r() * .8) }
    for (let i = 0; i < 6; i++) hang(s * (14 + r() * 12), 11.3, -8.9, 0, -1, .6 + r() * .4)
  }
  ivy.forEach((rows, i) => put(creeper(31 + i), leaves[3], rows, { name: 'Creepers', tints: ['#ffffff', '#d8e0b4', '#c9b98a'] }))

  const stones = [[], [], []], scrub = []
  for (let i = 0; i < (low ? 160 : 420); i++) {
    const shore = i % 2, x = shore ? (r() > .5 ? 1 : -1) * (126 + r() * 330) : (r() - .5) * 1000, z = shore ? -30 + r() * 150 : 200 + r() * 420
    const y = islandHeight(x, z)
    if (shore ? y > 9 || y < -7 : y < 24 || Math.hypot(islandHeight(x + 4, z) - y, islandHeight(x, z + 4) - y) < 2.6) continue
    const s = shore ? 1.4 + r() * r() * 9 : 1.5 + r() * r() * 7
    stones[i % 3].push([x, Math.max(y, -1.4) - s * .3, z, s * (.8 + r() * .7), s * (.7 + r() * .7), s, r() * TAU, (r() - .5) * .5, (r() - .5) * .5])
  }
  for (const s of [-1, 1]) for (let i = 0; i < 46; i++) { const k = .6 + r() * 1.6; stones[i % 3].push([s * (30 + r() * 100), -.5 + r() * .5, r() < .5 ? -16 - r() * 4 : 20 + r() * 4, k * 1.3, k, k, r() * TAU, r(), r()]) }
  stones.forEach((rows, i) => put(rock(61 + i, 5), mats.crag, rows, { name: 'Crags and sea rocks' }))
  for (let i = 0; i < (low ? 500 : 2600); i++) { const x = (r() - .5) * 760, z = 20 + r() * 480, y = islandHeight(x, z), s = .7 + r() * 1.1; if (y > 2.6 && !(Math.abs(x) < 136 && z < 156) && !(Math.abs(x) < 57 && z < 206)) scrub.push([x, y - .1, z, s, s, s, r() * TAU]) }
  put(tuft(1.8, 1.2, 4, 7), leaves[4], scrub, { name: 'Scrub', shadow: false })

  return {
    houses: taken.length,
    update(clock) {
      for (const [i, m] of mills.entries()) m.wheel.rotation.z = -clock * (.34 + i * .05)
      const p = flag.attributes.position
      for (let i = 0; i < p.count; i++) { const u = flagHome[i * 3]; p.setZ(i, Math.sin(u * 2.1 - clock * 5.5) * .11 * u); p.setY(i, flagHome[i * 3 + 1] - u * u * .035) }
      p.needsUpdate = true
    },
    dispose() { for (const t of textures) t.dispose() },
  }
}
