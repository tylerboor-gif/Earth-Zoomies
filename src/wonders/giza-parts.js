import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { gizaNoise as noise } from './giza-layout.js'

// Egyptian building parts and small helpers used all over Giza.

/** Merges geometry and keeps its texture coordinates (merge() in olympia-temple drops them). */
export const mergeUv = list => mergeGeometries(list.map(g => { const n = g.index ? g.toNonIndexed() : g; for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name); return n }))

/** A flared cornice, as wide as wBase x dBase at its foot, with upright leaves pressed into it by shading alone. */
export function cavetto(wBase, dBase, overhang, height) {
  const segY = 5
  const positions = []
  const uvs = []
  const addQuad = (p0, p1, p2, p3, v0, v1) => {
    positions.push(
      p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2],
      p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2],
    )
    uvs.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1)
  }
  const flare = t => overhang * Math.pow(t, 1.85)
  for (let i = 0; i < segY; i++) {
    const t0 = i / segY
    const t1 = (i + 1) / segY
    const y0 = t0 * height, y1 = t1 * height
    const w0 = wBase * 0.5 + flare(t0), d0 = dBase * 0.5 + flare(t0)
    const w1 = wBase * 0.5 + flare(t1), d1 = dBase * 0.5 + flare(t1)
    addQuad([w0, y0, -d0], [-w0, y0, -d0], [-w1, y1, -d1], [w1, y1, -d1], t0, t1)
    addQuad([-w0, y0, d0], [w0, y0, d0], [w1, y1, d1], [-w1, y1, d1], t0, t1)
    addQuad([w0, y0, d0], [w0, y0, -d0], [w1, y1, -d1], [w1, y1, d1], t0, t1)
    addQuad([-w0, y0, -d0], [-w0, y0, d0], [-w1, y1, d1], [-w1, y1, -d1], t0, t1)
  }
  const wt = wBase * 0.5 + overhang, dt = dBase * 0.5 + overhang
  addQuad([-wt, height, dt], [wt, height, dt], [wt, height, -dt], [-wt, height, -dt], 0, 1)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

// A battered tower whose faces carry the carved reliefs at true scale, one course of figures after another.
export function carvedTower(wx, wz, topX, topZ, height, tile = 17) {
  const g = new THREE.BoxGeometry(1, height, 1, 1, 1, 1)
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) {
    const up = p.getY(i) > 0
    p.setXYZ(i, p.getX(i) * (up ? topX : wx), p.getY(i) + height / 2, p.getZ(i) * (up ? topZ : wz))
    const across = Math.abs(n.getX(i)) > .5 ? -p.getZ(i) * Math.sign(n.getX(i)) : p.getX(i) * Math.sign(n.getZ(i) || 1)
    uv.setXY(i, across / tile + .37, p.getY(i) / tile + .06)
  }
  g.computeVertexNormals()
  return g
}

/** Bundled papyrus column on y = 0. */
export function papyrusColumn(radius, height, around = 40) {
  const profile = [[1.5, 0], [1.52, .02], [1.45, .045], [.98, .05], [1.12, .11], [1.16, .2], [1.08, .55], [.9, .77], [.93, .775], [.93, .8], [.88, .803], [1.0, .84], [1.42, .92], [1.86, .975], [1.88, .985], [1.0, 1]]
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * radius, y * height)), around)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / height, a = Math.atan2(p.getZ(i), p.getX(i)); g.attributes.uv.setY(i, y)
    if (y < .05 || y > .985) continue
    // eight bundled stems below, a ring of petals in the capital
    const k = y < .8 ? 1 - .085 * (1 - Math.abs(Math.cos(a * 4))) : 1 - .05 * (1 - Math.abs(Math.cos(a * 8)))
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

/** Paving laid as separate slabs; top(x) gives the surface height. */
export function paving(masonry, { x0, x1, z0, z1, size = 2.4, top }) {
  const r = masonry.rand
  let row = 0
  for (let z = z0; z < z1; z += size, row++) {
    for (let x = x0 - (row % 2) * size * .5; x < x1;) {
      const w = size * (.7 + r() * .9), a = Math.max(x, x0), b = Math.min(x + w, x1)
      x += w
      if (b - a < .2) continue
      const mid = (a + b) / 2
      masonry.block(mid, top(mid) - .5 + (r() - .5) * .05, z + size / 2, 0, 1, b - a - .035, 1, Math.min(size, z1 - z) - .035)
    }
  }
}

/** Four laid walls around a rectangle. */
export function boxWalls(m, { x, z, w, d, y = 0, ...rest }) {
  m.wall({ x: x + w / 2, z, y, nx: 1, nz: 0, length: d, ...rest })
  m.wall({ x: x - w / 2, z, y, nx: -1, nz: 0, length: d, ...rest })
  m.wall({ x, z: z + d / 2, y, nx: 0, nz: 1, length: w, ...rest })
  m.wall({ x, z: z - d / 2, y, nx: 0, nz: -1, length: w, ...rest })
}

/**
 * Sand blown against a wall. (x, z) is the middle of the wall's foot, n its outward direction; ground(x, z) the terrain.
 * The heap is highest at the wall, runs out in tongues, and carries the vertex colours the ground material needs.
 */
export function drift({ x, z, nx, nz, length, height = 1.2, reach = 5, ground, seed = 0, foot = 0 }) {
  const n = Math.max(4, Math.round(length / 1.6)), rows = 6, position = [], color = [], index = []
  for (let i = 0; i <= n; i++) for (let k = 0; k <= rows; k++) {
    const u = (i / n - .5) * length, t = k / rows, end = Math.min(1, Math.min(i, n - i) / 2.5), tall = height * end * (.25 + 1.1 * noise(u / 7 + seed, seed * 3.1)), far = reach * (.45 + .9 * noise(u / 5 + seed * 2, 7.7))
    const X = x + nz * u + nx * far * t, Z = z - nx * u + nz * far * t, base = ground(X, Z)
    position.push(X, base + (k === rows ? -.35 : foot * (1 - t) + tall * (1 - t) ** 1.7 - .02), Z); color.push(1, 0, 0)
    if (i && k) { const q = i * (rows + 1) + k; index.push(q - rows - 2, q - rows - 1, q - 1, q - 1, q - rows - 1, q) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  // seen from above whichever way the wall runs
  if (g.attributes.normal.getY(rows + 3) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]]; g.computeVertexNormals() }
  return g.toNonIndexed()
}

/** Loads sculpted figures: { name: geometry } in metres, their baked shade lifted a little. */
export async function loadFigures(file, floor = .42) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
  const { scene } = await loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/${file}.glb`), found = {}; scene.updateMatrixWorld(true)
  scene.traverse(n => {
    if (!n.isMesh) return
    for (const name of ['position', 'normal', 'color']) { const a = n.geometry.attributes[name]; if (!a) continue; const size = name === 'color' ? 3 : a.itemSize, flat = new Float32Array(a.count * size); for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) flat[i * size + k] = name === 'color' ? floor + (1 - floor) * a.getComponent(i, k) : a.getComponent(i, k); n.geometry.setAttribute(name, new THREE.BufferAttribute(flat, size)) }
    n.geometry.applyMatrix4(n.matrixWorld); found[n.name] = n.geometry
  })
  return found
}

/** Collects geometry by material and draws each heap as one mesh. */
export class Heap {
  constructor() { this.lists = new Map() }
  add(material, ...geometries) { if (!this.lists.has(material)) this.lists.set(material, []); this.lists.get(material).push(...geometries); return this }
  box(material, w, h, d, x, y, z, yaw = 0) { return this.add(material, new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z)) }
  /** A round beam between two points. */
  pole(material, a, b, r0, r1 = r0, around = 7) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), way = to.clone().sub(from), long = way.length()
    return this.add(material, new THREE.CylinderGeometry(r1, r0, long, around).translate(0, long / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...a))
  }
  merged(material) {
    const list = this.lists.get(material); if (!list) return null
    return mergeUv(list.map(g => { if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g }))
  }
  flush(group, name, { shadow = true } = {}) {
    for (const material of this.lists.keys()) { const mesh = new THREE.Mesh(this.merged(material), material); mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true; group.add(mesh) }
    this.lists.clear()
  }
}

/** Cloth hung over four posts: sags in the middle, flutters a little at the edge. */
export function awning(w, d, sag = .5, cells = 8) {
  const g = new THREE.PlaneGeometry(w, d, cells, cells).rotateX(-Math.PI / 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w * 2, v = p.getZ(i) / d * 2; p.setY(i, -sag * (1 - u * u) * (1 - v * v) - .12 * Math.abs(Math.sin(u * 5 + v * 2)) * (Math.abs(v) > .9 ? 1.4 : .2) - sag * .5 * (Math.abs(u) > .99 ? 0 : (1 - u * u) * v * v)) }
  g.computeVertexNormals(); return g
}

/**
 * Stone laid in courses around a battered rectangle, for things seen by the dozen: only the outer faces, each block
 * its own shade in the colour's red. walls: [{ x, z, nx, nz, length, height }] with `lean` metres of batter per metre.
 */
export function courses(walls, { course = .8, width = 1.9, lean = .1, gap = .03, rough = .07, r, ruin = null }) {
  const position = [], normal = [], color = []
  const face = (a, b, c, d, n, k) => { for (const v of [a, c, b, a, d, c]) { position.push(...v); normal.push(...n) } color.push(k, k, k, k, k, k, k, k, k, k, k, k, k, k, k, k, k, k) }
  for (const { x, z, nx, nz, length, height, y = 0 } of walls) {
    const at = (u, h, out) => [x + nz * u + nx * out, y + h, z - nx * u + nz * out], count = Math.max(1, Math.round(height / course)), tall = height / count
    for (let row = 0; row < count; row++) {
      const h0 = row * tall, back = -h0 * lean, half = length / 2 - h0 * lean
      for (let u = -half - r() * width * .5; u < half;) {
        const w = width * (.6 + r() * .9), a = Math.max(u, -half) + gap / 2, b = Math.min(u + w, half) - gap / 2; u += w
        if (b - a < .12 || (ruin && h0 + tall > ruin((a + b) / 2) + (r() - .5) * tall)) continue
        const out = back + (r() - .5) * rough, h1 = h0 + tall - gap, deep = out - .55, k = (.72 + r() * .28) * (row ? 1 : .8), tip = (r() - .5) * .05
        face(at(b, h0, out), at(a, h0, out + tip), at(a, h1, out + tip - tall * lean * .7), at(b, h1, out - tall * lean * .7), [nx, 0, nz], k)
        face(at(b, h1, out - tall * lean * .7), at(a, h1, out + tip - tall * lean * .7), at(a, h1, deep), at(b, h1, deep), [0, 1, 0], k)
        face(at(a, h0, out + tip), at(a, h0, deep), at(a, h1, deep), at(a, h1, out - tall * lean * .7), [-nz, 0, nx], k * .6); face(at(b, h0, deep), at(b, h0, out), at(b, h1, out - tall * lean * .7), at(b, h1, deep), [nz, 0, -nx], k * .6)
      }
    }
  }
  const g = new THREE.BufferGeometry(); for (const [name, data] of [['position', position], ['normal', normal], ['color', color]]) g.setAttribute(name, new THREE.Float32BufferAttribute(data, 3)); return g
}
export const around = (w, d, height, x = 0, z = 0) => [{ x: x + w / 2, z, nx: 1, nz: 0, length: d, height }, { x: x - w / 2, z, nx: -1, nz: 0, length: d, height }, { x, z: z + d / 2, nx: 0, nz: 1, length: w, height }, { x, z: z - d / 2, nx: 0, nz: -1, length: w, height }]
/** Merges geometry that carries colours; a missing colour becomes `shade`. */
export const mergeColored = (list, shade = .9) => mergeGeometries(list.map(g => { const n = g.index ? g.toNonIndexed() : g; if (n.attributes.uv) n.deleteAttribute('uv'); if (!n.attributes.color) n.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 3).fill(shade), 3)); return n }))
