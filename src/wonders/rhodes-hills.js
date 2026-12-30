import * as THREE from 'three'
import { rock } from './flora.js'
import { gizaNoise as noise } from './giza-layout.js'
import { randomFrom } from './masonry.js'
import { HARBOR, TERRACE, RISER, TERRACED, inland, islandHeight, smooth, terraced, wildHeight } from './rhodes-layout.js'
import { insideWall, roadDistance } from './rhodes-plan.js'
import { Yard, merge, mergeGeometries } from './rhodes-kit.js'

// The island itself: a chequer of ground tiles, finer the nearer they are, with farther hills behind them,
// dry stone walls along the terraces and rocks on the shore.

const TILE = 126, HALF = 5, ROWS = 8, BACK = -78   // tiles from x = -630 to 630 and z = -78 to 930

function tint(x, z, y, steep) {
  const worked = terraced(x, z, y), town = insideWall(x, z), road = roadDistance(x, z)
  const sand = (1 - smooth(y, 1.2, 3.6)) * smooth(y, -4, .2) + .85 * (1 - smooth(road, 1.6, 3.2)) + (town > 0 ? .55 : 0) + smooth(noise(x / 24 + 8, z / 24), .60, .80) * .35
  const rocky = Math.max(smooth(steep, .55, 1.0) * (1 - worked * .8), smooth(noise(x / 34 + 2, z / 34 + 6), .62, .80) * .7 * (1 - worked), (1 - smooth(inland(x, z), 3, 26)) * smooth(steep, .25, .7))
  const green = (worked > .5 ? .30 + .35 * smooth(noise(x / 74 + 13, z / 74 + 3), .52, .60) : .55 * smooth(noise(x / 60 + 5, z / 60), .32, .6)) * (1 - smooth(road, 5, 1.5)) * (town > 0 ? .25 : 1) * smooth(y, 3, 7)
  return [Math.min(1, sand * (1 - rocky * .8)), rocky, green]
}
/** One square of ground with n steps a side and a skirt that hides the gap to a neighbour of another fineness. */
function groundTile(x0, z0, size, n) {
  const d = size / n, m = n + 3, h = new Float32Array(m * m), p = [], nor = [], col = [], index = []
  for (let k = 0; k < m; k++) for (let i = 0; i < m; i++) h[k * m + i] = islandHeight(x0 + (i - 1) * d, z0 + (k - 1) * d)
  const add = (i, k_, drop) => {
    const at = (k_ + 1) * m + i + 1, x = x0 + i * d, z = z0 + k_ * d, a = (h[at - 1] - h[at + 1]) / (2 * d), b = (h[at - m] - h[at + m]) / (2 * d), l = Math.hypot(a, 1, b)
    if (d < 6 && terraced(x, z, h[at]) > .5) {
      // points next to a terrace's edge move onto it, so the step runs along the wall instead of in saw teeth
      const e = .8, gx = (wildHeight(x + e, z) - wildHeight(x - e, z)) / (2 * e), gz = (wildHeight(x, z + e) - wildHeight(x, z - e)) / (2 * e), g = Math.hypot(gx, gz), w = wildHeight(x, z) / TERRACED, k = Math.floor(w), t = w - k, near = Math.abs(t - RISER) < .5 ? RISER - t : RISER - 1 - t, far = near * TERRACED / Math.max(g, .01)
      if (Math.abs(far) < d * .62 && !drop && i && k_ && i < n && k_ < n) { const X = x + gx / g * far, Z = z + gz / g * far; p.push(X, (k + (near === RISER - t ? 0 : -1)) * TERRACED + .05, Z) } else p.push(x, h[at] - drop, z)
      const m_ = Math.hypot(gx * .4, 1, gz * .4); nor.push(-gx * .4 / m_, 1 / m_, -gz * .4 / m_); col.push(...tint(x, z, h[at], g * .5)); return
    }
    p.push(x, h[at] - drop, z); nor.push(a / l, 1 / l, b / l); col.push(...tint(x, z, h[at], Math.hypot(a, b)))
  }
  for (let k = 0; k <= n; k++) for (let i = 0; i <= n; i++) { add(i, k, 0); if (i && k) { const q = k * (n + 1) + i; index.push(q - n - 2, q - 1, q - n - 1, q - 1, q, q - n - 1) } }
  const rim = []; for (let i = 0; i < n; i++) rim.push([i, 0]); for (let k = 0; k < n; k++) rim.push([n, k]); for (let i = n; i > 0; i--) rim.push([i, n]); for (let k = n; k > 0; k--) rim.push([0, k])
  const from = p.length / 3; for (const [i, k] of rim) add(i, k, Math.max(1.5, d * .8))
  rim.forEach(([i, k], j) => { const [i2, k2] = rim[(j + 1) % rim.length], a = k * (n + 1) + i, b = k2 * (n + 1) + i2, c = from + j, e = from + (j + 1) % rim.length; index.push(a, b, c, b, e, c) })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(index); g.computeBoundingSphere(); return g
}

export function createHills(parent, mats, quality, plan) {
  const yard = new Yard(parent, 'Hills of Rhodes', quality), { low, high, reach } = yard, r = randomFrom(77), tiles = []
  const steps = low ? [24, 12, 8] : high ? [50, 25, 12] : [42, 21, 11], within = [100 * reach + 50, 330 * reach + 60]
  for (let k = 0; k < ROWS; k++) for (let i = -HALF; i < HALF; i++) {
    const x = i * TILE, z = BACK + k * TILE; let highest = -99; for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8; b++) highest = Math.max(highest, islandHeight(x + a * TILE / 8, z + b * TILE / 8)); if (highest < -2) continue
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mats.ground); mesh.name = 'Ground'; mesh.userData.finest = () => groundTile(x, z, TILE, 84); mesh.castShadow = mesh.receiveShadow = true; yard.group.add(mesh); tiles.push({ x: x + TILE / 2, z: z + TILE / 2, x0: x, z0: z, mesh, made: [], level: -1 })
  }
  // far hills in ever larger squares around the chequer
  const far = []; for (let x = -2520; x < 2520; x += 630) for (let z = -60; z < 3000; z += 495) { if (x >= -630 && x < 630 && z < 930) continue; if (Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]].map(([a, b]) => islandHeight(x + a * 630, z + b * 495))) < -2) continue; far.push(groundSlab(x, z, 630, 495, low ? 12 : 20)) }
  for (const g of [0, 1, 2, 3, 4, 5].map(k => far.filter(f => Math.floor((f.boundingSphere.center.x + 2520) / 840) === k)).filter(l => l.length).map(l => mergeGeometries(l))) { const m = yard.put(g, mats.ground, 'Far hills', false); m.receiveShadow = false }
  const settle = eye => { for (const t of tiles) { const d = Math.hypot(Math.max(0, Math.abs(eye.x - t.x) - TILE / 2), Math.max(0, Math.abs(eye.z - t.z) - TILE / 2), Math.max(0, eye.y - 60)), level = d < within[0] ? 0 : d < within[1] ? 1 : 2; if (level !== t.level) { t.level = level; t.mesh.geometry = t.made[level] ??= groundTile(t.x0, t.z0, TILE, steps[level]); t.mesh.castShadow = level < 1 } } }

  // ---- dry walls: rough stones piled two deep, plainer from afar
  const pile = (n, tall, rnd) => { const parts = []; for (let c = 0; c < tall; c++) for (let i = 0; i < n; i++) { const w = 6 / n * (.8 + rnd() * .45), h = 2.9 / tall * (.9 + rnd() * .3); parts.push(new THREE.BoxGeometry(w, h, .85 + rnd() * .2).rotateZ((rnd() - .5) * .10).rotateY((rnd() - .5) * .14).translate(-3 + (i + .5) * 6 / n + (c % 2 - .5) * 3 / n, (c + .5) * 2.9 / tall - .25, (rnd() - .5) * .14)) } return merge(parts) }
  yard.near([[pile(8, 7, r), 55], [pile(3, 3, r), 170], [merge([new THREE.BoxGeometry(6, 2.8, .8).translate(0, 1.2, 0)]), 620]], mats.dry, plan.fieldWalls, 'Dry walls', { farShadow: false })
  // ---- rocks along the shore and lying about the slopes
  const shapes = [rock(3, 2), rock(8, 2)], plainRock = [rock(3, 1), rock(8, 1)], lists = [[], []]
  for (let i = 0; i < 9000; i++) {
    const x = (r() - .5) * 1200, z = -60 + r() * 900, a = Math.abs(x); if (a < 104 && z < 98 || a < 137 && z > 70 && z < 158 || a < TERRACE.half + 6 && z > 70 && z < TERRACE.front + 6 || Math.abs(insideWall(x, z)) < 4) continue
    const y = islandHeight(x, z), d = inland(x, z), shore = d > -9 && d < 11
    if (y < -3 || (shore ? r() > .75 : r() > .028 || insideWall(x, z) > 0) || roadDistance(x, z) < 4) continue
    const s = shore ? .5 + r() ** 3 * 3.4 : .4 + r() * 1.5; lists[i % 2].push([x, y + s * .12, z, s * (1 + r() * .5), s * (.7 + r() * .4), s, r() * 6.3, (r() - .5) * .4, (r() - .5) * .4])
  }
  // loose armour stones at the foot of the moles
  for (const s of [-1, 1]) for (let i = 0; i < 150; i++) { const x = 28 + r() * 72, sea = r() < .8, k = .8 + r() * 1.3; lists[i % 2].push([s * x, -.5 + r() * .5, sea ? HARBOR.mole.back - 1 - r() * 2.4 : HARBOR.arm.back - 1 - r() * 2, k * 1.3, k * .8, k, r() * 6.3, r() * .5, r() * .5]) }
  lists.forEach((list, k) => yard.near([[shapes[k], 85], [plainRock[k]]], mats.crag, list, 'Rocks', { farShadow: false }))
  yard.finish(); const base = yard.update.bind(yard); yard.update = eye => { settle(eye); base(eye) }
  yard.dispose = () => { for (const t of tiles) for (const g of t.made) g?.dispose() }
  return yard
}
/** Like groundTile, but oblong and without a skirt. */
function groundSlab(x0, z0, w, d, n) {
  const g = new THREE.PlaneGeometry(w, d, n, n).rotateX(-Math.PI / 2).translate(x0 + w / 2, 0, z0 + d / 2), p = g.attributes.position, c = new Float32Array(p.count * 3), nor = g.attributes.normal
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), y = islandHeight(x, z), a = (islandHeight(x - 9, z) - islandHeight(x + 9, z)) / 18, b = (islandHeight(x, z - 9) - islandHeight(x, z + 9)) / 18, l = Math.hypot(a, 1, b); p.setY(i, y); nor.setXYZ(i, a / l, 1 / l, b / l); c.set([.05, smooth(Math.hypot(a, b), .45, .9), .75 * smooth(noise(x / 90, z / 90), .25, .5)], i * 3) }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeBoundingSphere(); return g
}
