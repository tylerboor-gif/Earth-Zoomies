import * as THREE from 'three'
import { scatter } from './flora.js'

// Less to draw where nobody can tell: the same thing finely made close by and plainer further off.

/** How far the fine shapes reach, by quality: a share of the distances given for high. */
export const detailReach = quality => (quality === 'low' || quality === 0 ? .3 : quality === 'high' ? 1 : .6)

/**
 * One thing in many places. levels: [{ geometry, within, most }] from fine to plain; each place gets the first
 * level it is near enough for, and none past the last. `rows` are as for scatter, or matrices.
 */
export function scatterByDistance(group, levels, material, rows, { shadow = true, name = '', tints = null } = {}) {
  const spots = scatter(levels[0].geometry, material, rows.map(p => p.isMatrix4 ? [0, 0, 0, 1, 1, 1] : p))
  const places = rows.map((p, i) => {
    const m = new THREE.Matrix4(); if (p.isMatrix4) m.copy(p); else spots.getMatrixAt(i, m)
    return { m, at: new THREE.Vector3().setFromMatrixPosition(m), tint: tints && new THREE.Color(tints[i % tints.length]), d: 0, level: -2 }
  })
  spots.dispose()
  const meshes = levels.map(({ geometry, most = rows.length }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.min(most, rows.length)); mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true
    if (tints) for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, places[i].tint)
    // one sphere around every place, since which of them are drawn changes
    geometry.computeBoundingSphere(); mesh.boundingSphere = new THREE.Sphere().makeEmpty(); const s = new THREE.Sphere(); for (const { m } of places) mesh.boundingSphere.union(s.copy(geometry.boundingSphere).applyMatrix4(m))
    mesh.count = 0; group.add(mesh); return mesh
  })
  meshes.forEach((mesh, level) => { mesh.userData.level = level }); meshes[0].userData.places = places   // for tools/unreal, which wants the finest shape everywhere
  const last = new THREE.Vector3(1e6, 0, 0), limited = levels.some(l => l.most), room = []
  const update = eye => {
    if (last.distanceToSquared(eye) < 9) return
    last.copy(eye); for (const p of places) p.d = p.at.distanceTo(eye)
    if (limited) places.sort((a, b) => a.d - b.d)                                // the nearest are served first
    let changed = false; meshes.forEach((mesh, k) => { room[k] = mesh.instanceMatrix.count })
    for (const p of places) {
      const level = levels.findIndex(({ within = Infinity }, k) => p.d < within && room[k] > 0)
      if (level >= 0) room[level]--
      if (level !== p.level) { p.level = level; changed = true }
    }
    if (!changed) return
    for (const mesh of meshes) mesh.count = 0
    for (const { m, tint, level } of places) if (level >= 0) { const mesh = meshes[level], i = mesh.count++; mesh.setMatrixAt(i, m); if (tint) mesh.setColorAt(i, tint) }
    for (const mesh of meshes) { mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true }
  }
  update(new THREE.Vector3()); return { meshes, update }
}

/** Keeps some of a non-indexed geometry's triangles: keep(first vertex) for each run of `run` vertices. */
function pick(geometry, run, keep) {
  const from = [], count = geometry.attributes.position.count; for (let i = 0; i < count; i += run) if (keep(i)) for (let j = 0; j < run; j++) from.push(i + j)
  const g = new THREE.BufferGeometry()
  for (const [name, a] of Object.entries(geometry.attributes)) { const data = new a.array.constructor(from.length * a.itemSize); from.forEach((v, i) => { for (let k = 0; k < a.itemSize; k++) data[i * a.itemSize + k] = a.array[v * a.itemSize + k] }); g.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize, a.normalized)) }
  return g
}

/** From boxes merged one after the other, as in house(): whole ones if longer than `whole`, and only the face that looks out of the rest. */
export function boxFronts(geometry, whole = Infinity) {
  const p = geometry.attributes.position, box = new THREE.Box3(), v = new THREE.Vector3(), size = new THREE.Vector3(), large = []
  if (p.count % 36) return geometry
  for (let i = 0; i < p.count; i += 36) { box.makeEmpty(); for (let j = 0; j < 36; j++) box.expandByPoint(v.fromBufferAttribute(p, i + j)); box.getSize(size); large.push(Math.max(size.x, size.z) > whole) }
  return pick(geometry, 6, i => large[Math.floor(i / 36)] || i % 36 === 24)
}

/** Every `step`th card of a crown of leaves, grown to cover for the others. */
export function fewerLeaves(geometry, step = 3, grow = 1.5) {
  const from = [], index = []; for (let i = 0; i < geometry.attributes.position.count; i += 4 * step) { const at = from.length; from.push(i, i + 1, i + 2, i + 3); index.push(at, at + 2, at + 1, at + 2, at + 3, at + 1) }
  const g = new THREE.BufferGeometry(); g.setIndex(index)
  for (const [name, a] of Object.entries(geometry.attributes)) { const data = new a.array.constructor(from.length * a.itemSize); from.forEach((v, i) => { for (let k = 0; k < a.itemSize; k++) data[i * a.itemSize + k] = a.array[v * a.itemSize + k] }); g.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize, a.normalized)) }
  const p = g.attributes.position.array
  for (let c = 0; c < p.length; c += 12) for (let k = 0; k < 3; k++) { const mid = (p[c + k] + p[c + 3 + k] + p[c + 6 + k] + p[c + 9 + k]) / 4; for (let v = k; v < 12; v += 3) p[c + v] = mid + (p[c + v] - mid) * grow }
  return g
}

/**
 * A sculpture with every point inside a small cube drawn together, `cells` cubes along its longest side.
 * Points that face different ways share the place but keep their own light, or thin folds would turn dark.
 */
export function coarser(geometry, cells = 48) {
  geometry.computeBoundingBox(); const { min } = geometry.boundingBox, size = geometry.boundingBox.getSize(new THREE.Vector3()), cell = Math.max(size.x, size.y, size.z) / cells
  const { position, ...rest } = geometry.attributes, names = Object.keys(rest), n = position.count, cube = new Map(), side = new Map(), spots = [], points = [], of = new Uint32Array(n), step = (v, low) => Math.floor((v - low) / cell)
  for (let i = 0; i < n; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i), key = step(x, min.x) + 1024 * (step(y, min.y) + 1024 * step(z, min.z))
    let spot = cube.get(key); if (spot === undefined) { cube.set(key, spot = spots.length); spots.push([0, 0, 0, 0]) }
    const s = spots[spot]; s[0] += x; s[1] += y; s[2] += z; s[3]++
    const facing = rest.normal ? (rest.normal.getX(i) > 0) + 2 * (rest.normal.getY(i) > 0) + 4 * (rest.normal.getZ(i) > 0) : 0
    let at = side.get(spot * 8 + facing); if (at === undefined) { side.set(spot * 8 + facing, at = points.length); points.push({ spot, count: 0, sums: names.map(name => new Array(rest[name].itemSize).fill(0)) }) }
    const p = points[at]; p.count++; names.forEach((name, k) => { for (let c = 0; c < rest[name].itemSize; c++) p.sums[k][c] += rest[name].getComponent(i, c) }); of[i] = at
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(({ spot }) => { const [x, y, z, w] = spots[spot]; return [x / w, y / w, z / w] }), 3))
  names.forEach((name, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(points.flatMap(p => p.sums[k].map(v => v / p.count)), rest[name].itemSize)))
  const index = [], corners = geometry.index ? geometry.index.count : n, vertex = i => of[geometry.index ? geometry.index.getX(i) : i]
  for (let i = 0; i < corners; i += 3) { const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2), [p, q, r] = [a, b, c].map(v => points[v].spot); if (p !== q && q !== r && r !== p) index.push(a, b, c) }
  g.setIndex(index); if (rest.normal) g.normalizeNormals(); return g
}
