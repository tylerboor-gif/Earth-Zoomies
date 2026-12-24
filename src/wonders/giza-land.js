import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'
import { rock } from './flora.js'
import { scatterByDistance } from './detail.js'
import { BOAT_PIT, PYRAMIDS, SPHINX, TERRACE, gizaNoise as noise, gizaOpenGround, gizaTerrain } from './giza-layout.js'
import { fieldPlan, isBuilt, townPlan } from './giza-plan.js'
import { drift } from './giza-parts.js'

// The ground: plateau, dunes and flood plain in one sheet cut into squares, sand blown up against the walls,
// and the stone that has come down from the pyramids.

const { smoothstep } = THREE.MathUtils

function lines(from, to, step, reach, extra) {
  const at = []; for (let v = from; v <= to + .01; v += step) at.push(v)
  for (const [start, sign] of [[from, -1], [to, 1]]) for (let v = start, s = step; Math.abs(v) < reach;) { s *= 1.12; v += sign * s; at.push(v) }
  // a wall's edge falls between two lines of its own; lines too close to them give way
  return at.filter(v => !extra.some(e => Math.abs(e - v) < 1.6)).concat(extra).sort((a, b) => a - b)
}

/** Fine grid lines at the edges of the two pits, so that the ground breaks there as sharply as the rock does. */
const EDGES = {
  x: [SPHINX.left - 1.2, SPHINX.left + .05, BOAT_PIT.x0 - 1.1, BOAT_PIT.x0 + .05, BOAT_PIT.x1 - .05, BOAT_PIT.x1 + 1.1, 359, 361.4],
  z: [SPHINX.back - 1.2, SPHINX.back + .05, SPHINX.front - .05, SPHINX.front + 1.2, BOAT_PIT.z0 - 1.1, BOAT_PIT.z0 + .05, BOAT_PIT.z1 - .05, BOAT_PIT.z1 + 1.1],
}

function createTerrain(group, material, low) {
  const step = low ? 8 : 5, xs = lines(-460, 430, step, 2600, EDGES.x), zs = lines(-440, 480, step, 2600, EDGES.z), w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3)
  const houses = townPlan(), fields = fieldPlan()
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, y = gizaTerrain(x, z), open = gizaOpenGround(x, z)
    position.set([x, y - (y > -1.4 && y < .4 && x < 356 ? .06 : 0), z], i * 3)
    // bare rock shows where the wind sweeps the plateau; green follows the water and frays out into the sand
    const bare = Math.min(1, (1 - open) * (.1 + .85 * noise(x / 55, z / 55)) + Math.max(0, noise(x / 90 + 4, z / 90) - .62) * 1.4 + (x > 1100 ? smoothstep(y, 6, 26) : 0) + (x > SPHINX.left - 26 && x < 285 && y > 2.5 && Math.abs(z - 128) < 60 ? .8 : 0))
    let green = 0
    if (x > 195 && x < 600) { const far = Math.abs(z - 20), begin = smoothstep(far, 100, 320) * 118; green = smoothstep(x + (noise(x / 24, z / 24) - .5) * 74 + (noise(x / 8, z / 8) - .5) * 24, 326 - begin, 352 - begin) * (z > -80 && z < 178 && x < 366 ? .35 : 1) } else if (x >= 600) green = (1 - smoothstep(x + (noise(x / 40, z / 40) - .5) * 160, 990, 1090)) * (y > -3.3 ? 1 : 0)
    for (const f of fields) if (x > f.x0 - 3 && x < f.x1 + 3 && z > f.z0 - 3 && z < f.z1 + 3) { green = Math.max(green, .75); break }
    // streets are trodden bare
    if (x > 180 && x < 330) { let near = 99; for (const h of houses) near = Math.min(near, Math.hypot(h.x - x, h.z - z)); green *= .1 + .9 * smoothstep(near + (noise(x / 9, z / 9) - .5) * 9, 7, 20) }
    if (y < -2.75 && x < 600) green *= .45
    if (x < 600) green *= 1 - smoothstep(y + noise(x / 11, z / 11) * 2, 1.6, 4.4)
    color.set([1, bare * (1 - green), green * (.55 + .5 * noise(x / 13 + 3, z / 13))], i * 3)
  }))
  const P = new THREE.BufferAttribute(position, 3), C = new THREE.BufferAttribute(color, 3), whole = new THREE.BufferGeometry(), all = []
  for (let r = 1; r < zs.length; r++) for (let c = 1; c < w; c++) { const i = r * w + c; all.push(i - w - 1, i - 1, i - w, i - 1, i, i - w) }
  whole.setAttribute('position', P); whole.setIndex(all); whole.computeVertexNormals()
  // drawn in squares, so that only what is in view costs anything
  const n = low ? 3 : 5, cut = (list, k) => Math.round((list.length - 1) * k / n)
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const index = []; for (let r = cut(zs, a); r < cut(zs, a + 1); r++) for (let c = cut(xs, b); c < cut(xs, b + 1); c++) { const o = (r * (w - 1) + c) * 6; for (let k = 0; k < 6; k++) index.push(all[o + k]) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', whole.attributes.normal); g.setAttribute('color', C); g.setIndex(index)
    const box = new THREE.Box3(), v = new THREE.Vector3(); for (const i of index) box.expandByPoint(v.fromBufferAttribute(P, i)); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.name = 'Plateau and flood plain'; group.add(mesh)
  }
}

export function createLand(group, mats, { low = false, reach = 1 } = {}) {
  createTerrain(group, mats.ground, low)
  // ---- sand against the walls
  const heaps = [], blow = (x, z, nx, nz, length, height, far, seed, foot = 0) => heaps.push(drift({ x, z, nx, nz, length, height, reach: far, seed, foot, ground: gizaTerrain })), T = TERRACE
  for (const [k, p] of PYRAMIDS.entries()) {
    const h = p.halfBase, big = h > 50, up = big ? 3.4 : 1.7, far = big ? 13 : 6
    blow(p.cx - h + 2, p.cz, -1, 0, h * 2, up * 1.25, far, k + 1); blow(p.cx, p.cz - h + 2, 0, -1, h * 2, up, far, k + 2); blow(p.cx, p.cz + h - 2, 0, 1, h * 2, up * .8, far, k + 3)
    if (k) blow(p.cx + h - 2, p.cz, 1, 0, h * 2, up * .6, far, k + 4); else for (const s of [-1, 1]) blow(h - 2, s * 78, 1, 0, 74, up * .6, 9, s + 6)
  }
  for (const s of [-1, 1]) { blow(144, s * 36, 0, s, 58, 2.1, 6, s + 11); blow(250, s * 12.6, 0, s, 148, 1.0, 4, s + 15); blow(T.right, s * 33.4, 1, 0, 5, 1.2, 4, s + 19) }
  blow(-73.6, 158, -1, 0, 92, 1.6, 5, 23); blow(-58.4, 158, 1, 0, 92, 1.1, 4, 24)
  const sand = new THREE.Mesh(mergeGeometries(heaps), mats.drift); sand.name = 'Drifts'; sand.receiveShadow = true; group.add(sand)

  // ---- fallen stone: heaped at the pyramids' feet, strewn beyond, a few great boulders in the desert
  const r = randomFrom(51923), stones = [[], [], []], blocks = [], away = (x, z) => isBuilt(x, z, 1) && !(Math.max(Math.abs(x), Math.abs(z)) < 117 && Math.max(Math.abs(x), Math.abs(z)) > 112)
  const drop = (x, z, s, cut) => { if (x > 94 && x < 182 && Math.abs(z) < 40) return; const y = gizaTerrain(x, z); if (cut) blocks.push([x, y + s * .22, z, s * 1.6, s, s * 1.2, r() * 6.283, (r() - .5) * .8, (r() - .5) * .8]); else stones[Math.floor(r() * 3)].push([x, y + s * .08, z, s * (1 + r() * .5), s * .75, s, r() * 6.283, (r() - .5) * .6, (r() - .5) * .6]) }
  for (let i = 0; i < (low ? 60 : 150); i++) {
    const p = PYRAMIDS[r() < .5 ? 0 : r() < .7 ? 1 : 2], side = Math.floor(r() * 4), along = (r() - .5) * 1.9 * p.halfBase, off = p.halfBase + .5 + r() * r() * 9, n = 2 + Math.floor(r() * 9), big = r()
    for (let k = 0; k < n; k++) { const u = along + (r() - .5) * 11, o = off + (r() - .5) * 6 * r(), x = p.cx + (side === 0 ? o : side === 1 ? -o : u), z = p.cz + (side === 2 ? o : side === 3 ? -o : u); if (!away(x, z)) drop(x, z, .22 + big * r() * r() * 1.9, r() < .55) }
  }
  for (let i = 0; i < (low ? 120 : 420); i++) { const x = -760 + r() * 1040, z = (r() - .5) * 1400 + 100; if (isBuilt(x, z, 2) || x > 300 || noise(x / 60, z / 60 + 11) < .5) continue; const s = .3 + Math.pow(r(), 6) * 6; drop(x, z, s, false); for (let k = 0; k < 3; k++) drop(x + (r() - .5) * 5 * s, z + (r() - .5) * 5 * s, s * .2 * (.5 + r()), false) }
  const near = [2, 5, 9].map(seed => rock(seed, 3)), plain = [2, 5, 9].map(seed => rock(seed, 1)), far = []
  stones.forEach((rows, i) => far.push(scatterByDistance(group, [{ geometry: near[i], within: 45 * reach, most: 90 }, { geometry: plain[i], within: 420 * reach + 60 }], mats.boulder, rows, { name: 'Fallen rock' })))
  far.push(scatterByDistance(group, [{ geometry: new THREE.BoxGeometry(1, 1, 1), within: 460 * reach + 60 }], mats.rubble, blocks, { name: 'Fallen blocks' }))
  return { update(eye) { for (const f of far) f.update(eye) } }
}
