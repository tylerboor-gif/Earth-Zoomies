import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { coarser, detailReach, scatterByDistance } from './detail.js'
import { scatter, shade } from './flora.js'
import { box, lathe, merge, plain } from './olympia-temple.js'

// Small helpers every part of Rhodes is built with.

export const TAU = Math.PI * 2
export const V = (...p) => new THREE.Vector3(...p)

/** Every sculpted figure in one file, in metres: { name: geometry }. */
const files = new Map()
export function loadFigures(name) {
  if (!files.has(name)) {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
    files.set(name, loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/${name}-figures.glb`).then(({ scene }) => {
      const found = {}; scene.updateMatrixWorld(true)
      scene.traverse(n => {
        if (!n.isMesh) return
        const least = n.name.startsWith('colossus') ? 0 : n.name === 'driver_gold' ? .7 : .4       // how dark the deepest hollow is
        for (const key of ['position', 'normal', 'color']) { const a = n.geometry.attributes[key]; if (!a) continue; const flat = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) flat[i * 3 + k] = key === 'color' ? least + (1 - least) * a.getComponent(i, k) : a.getComponent(i, k); n.geometry.setAttribute(key, new THREE.BufferAttribute(flat, 3)) }
        n.geometry.applyMatrix4(n.matrixWorld); found[n.name] = n.geometry
      })
      return found
    }))
  }
  return files.get(name)
}
export const forgetFigures = () => files.clear()

/** Collects a scene part: loose shapes by material, crowds of one shape, and things that get plainer with distance. */
export class Yard {
  constructor(parent, name, quality) {
    this.group = new THREE.Group(); this.group.name = name; parent.add(this.group)
    this.name = name; this.low = quality === 'low' || quality === 0; this.high = quality === 'high'; this.reach = detailReach(quality); this.lists = new Map(); this.far = []
  }
  /** The list of loose shapes that will become one mesh of this material. */
  of(material, shadow = true) { const key = material.uuid + shadow; if (!this.lists.has(key)) this.lists.set(key, { material, shadow, list: [] }); return this.lists.get(key).list }
  box(material, ...b) { this.of(material).push(box(...b)) }
  put(geometry, material, name, shadow = true) { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; this.group.add(m); return m }
  many(geometry, material, rows, name, shadow = true, tints = null) { if (rows.length) this.group.add(scatter(geometry, material, rows, { name, shadow, tints })) }
  /** levels: [geometry, metres on high quality] from fine to plain; the last may leave out its reach. */
  near(levels, material, rows, name, { shadow = true, tints = null, farShadow = true } = {}) {
    if (!rows.length) return
    const kept = this.low && levels.length > 1 ? levels.slice(1) : levels
    this.far.push(scatterByDistance(this.group, kept.map(([geometry, within]) => within ? { geometry, within: within * this.reach } : { geometry }), material, rows, { name, shadow, tints }))
    if (!farShadow) this.far.at(-1).meshes.at(-1).castShadow = false
  }
  /** Sculpture with a coarser copy further off. */
  figures(geometry, material, rows, name, { within = 90, cells = 56, shadow = true } = {}) { if (geometry) this.near([[geometry, within], [coarser(geometry, cells)]], material, rows, name, { shadow }) }
  shade(geometry, rows) { shade(this.group, geometry, rows) }
  masonry(m, material, name, shadow = true) { if (m.rows.length) this.group.add(m.mesh(material, { name, shadow })) }
  finish() { for (const { material, shadow, list } of this.lists.values()) if (list.length) this.put(merge(list), material, `${this.name} parts`, shadow); this.lists.clear() }
  update(eye) { for (const f of this.far) f.update(eye) }
}

/** Calls make(nx, nz, length, off) for the four sides of a rectangle with these half sizes. */
export const around = (X, Z, make) => { make(0, 1, X * 2, Z); make(0, -1, X * 2, Z); make(1, 0, Z * 2, X); make(-1, 0, Z * 2, X) }
export const tube = (points, radius, along = 20, sides = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => V(...p))), along, radius, sides)
export const beam = (a, b, r0, r1 = r0, sides = 6) => { const from = V(...a), to = V(...b), way = to.clone().sub(from); return new THREE.CylinderGeometry(r1, r0, way.length(), sides).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), way.clone().normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2) }

/** The running-dog wave that Greeks painted for the sea: one curl, 1 wide, facing +z, foot on y = 0. */
export function wave(size, thick = .06) {
  const line = []; for (let i = 0; i <= 26; i++) { const t = i / 26, a = -Math.PI * .5 + t * TAU * 1.35, r = .30 * (1 - t * .72); line.push([.12 + Math.cos(a) * r, .42 + Math.sin(a) * r * 1.05, 0]) }
  return merge([tube([[-.72, .02, 0], [-.40, .05, 0], [-.10, .09, 0], ...line], thick, 44, 5)]).scale(size, size, size)
}
/** A flame-shaped ray, foot at the origin, pointing up. */
export function ray(length, width) {
  const s = new THREE.Shape(); s.moveTo(-width / 2, 0); s.quadraticCurveTo(-width * .62, length * .35, 0, length); s.quadraticCurveTo(width * .62, length * .35, width / 2, 0); s.closePath()
  return new THREE.ExtrudeGeometry(s, { depth: width * .16, bevelEnabled: true, bevelSize: width * .1, bevelThickness: width * .14, bevelSegments: 1, curveSegments: 6 })
}
/** The god as a sun: a domed disc with alternating long and short rays, facing +z. */
export function sunburst(radius, rays = 16) {
  const parts = [new THREE.SphereGeometry(radius * .52, 28, 10, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, .35), new THREE.TorusGeometry(radius * .55, radius * .05, 6, 36)]
  for (let i = 0; i < rays; i++) parts.push(ray(radius * (i % 2 ? .26 : .42), radius * .15).translate(0, radius * .58, 0).rotateZ(i / rays * TAU))
  return merge(parts)
}
/** Eight petals in a ring, facing down: the middle of a ceiling coffer. */
export function rosette(size) {
  const s = new THREE.Shape(); for (let i = 0; i <= 48; i++) { const a = i / 48 * TAU, q = .30 + .46 * Math.abs(Math.cos(a * 4)) ** .5; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q) }
  return merge([new THREE.ExtrudeGeometry(s, { depth: .1, bevelEnabled: false }), new THREE.SphereGeometry(.2, 8, 6).translate(0, 0, .12)]).rotateX(Math.PI / 2).scale(size, size, size)
}
/** A bronze tripod with a wide bowl; the coals lie at y = height. */
export function tripod(height, radius) {
  const parts = [lathe([[0, height - radius * .7], [radius * .5, height - radius * .62], [radius * .9, height - radius * .25], [radius, height + .02], [radius * 1.12, height + .08], [radius * 1.1, height + .16], [radius * .92, height + .06], [radius * .4, height - radius * .22], [0, height - radius * .28]], 24)]
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * TAU + .5, at = (r, y) => [Math.cos(a) * r, y, Math.sin(a) * r]
    parts.push(tube([at(radius * 1.05, 0), at(radius * .78, height * .16), at(radius * .60, height * .5), at(radius * .86, height * .86), at(radius * 1.02, height)], radius * .085, 14, 6), box(radius * .42, height * .05, radius * .42, ...at(radius * 1.02, height * .025)), new THREE.TorusGeometry(radius * .2, radius * .045, 5, 12).rotateY(-a + Math.PI / 2).translate(...at(radius * 1.12, height + radius * .3)))
  }
  parts.push(new THREE.TorusGeometry(radius * .62, radius * .05, 5, 20).rotateX(Math.PI / 2).translate(0, height * .42, 0))
  return merge(parts)
}

export { box, lathe, merge, mergeGeometries, plain, scatter }
