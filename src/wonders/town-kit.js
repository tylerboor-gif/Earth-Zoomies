import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'

// Mediterranean building parts: houses with deep windows and overhanging tiled roofs,
// crenellated round and square towers, arcades and fluted columns.

const box = (list, w, h, d, x, y, z, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); if (ry) g.rotateY(ry); g.translate(x, y, z); list.push(g)
}

function roof(list, w, d, h, x, y, z, hip) {
  // four pitched planes with a real eave thickness and a ridge
  const a = w / 2, b = d / 2, r = hip ? Math.max(0, a - b) : a, long = a >= b
  const P = long
    ? { e: [[-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]], t: [[-r, h, 0], [r, h, 0]] }
    : { e: [[-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]], t: [[0, h, -(hip ? b - a : b)], [0, h, hip ? b - a : b]] }
  const v = [], quad = (...q) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(...q[i]) }, tri = (...q) => { for (const p of q) v.push(...p) }
  const [A, B, C, D] = P.e, [T, U] = P.t
  if (long) { quad(D, C, U, T); quad(B, A, T, U); tri(A, D, T); tri(C, B, U) } else { quad(A, D, U, T); quad(C, B, T, U); tri(B, A, T); tri(D, C, U) }
  const low = p => [p[0] * .97, p[1] - .28, p[2] * .97]
  quad(low(D), low(C), C, D); quad(low(C), low(B), B, C); quad(low(B), low(A), A, B); quad(low(A), low(D), D, A); quad(low(A), low(B), low(C), low(D))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); g.translate(x, y, z)
  list.push(g)
}

export function house(seed) {
  const r = randomFrom(seed), wall = [], tile = [], dark = [], wood = [], trim = [], wings = []
  const wing = (x, z, w, d, floors, flat) => {
    const fh = 3.1, h = floors * fh + .5
    wings.push({ x, z, w, d, h })
    box(wall, w, h + 3, d, x, -3, z)
    box(trim, w + .3, .28, d + .3, x, h - .3, z); box(trim, w + .16, .7, d + .16, x, -.1, z)
    if (flat) { for (const s of [-1, 1]) { box(wall, w + .1, .8, .3, x, h, z + s * (d / 2 - .1)); box(wall, .3, .8, d + .1, x + s * (w / 2 - .1), h, z) } }
    else roof(tile, w + 1.1, d + 1.1, Math.min(w, d) * (.24 + r() * .08), x, h + .22, z, r() > .4)
    for (const [nx, nz, len, off] of [[0, 1, w, d / 2], [0, -1, w, d / 2], [1, 0, d, w / 2], [-1, 0, d, w / 2]]) {
      const n = Math.max(1, Math.floor(len / 2.7)), ry = Math.atan2(nx, nz)
      for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
        const u = (i + .5) / n * len - len / 2, door = !f && i === (seed + n) % n && nz !== -1
        if (!door && r() < .16) continue
        const X = x + nx * off + nz * u, Z = z + nz * off - nx * u, y = door ? 0 : f * fh + 1.15, ww = door ? 1.2 : .85, hh = door ? 2.3 : 1.35
        box(dark, ww, hh, .1, X, y, Z, ry)
        box(trim, ww + .5, .24, .3, X, y + hh, Z, ry)
        if (!door) { box(trim, ww + .4, .16, .42, X, y - .16, Z, ry); if (r() < .55) for (const s of [-1, 1]) box(wood, .46, hh, .1, X + nz * s * (ww / 2 + .25) + nx * .06, y, Z - nx * s * (ww / 2 + .25) + nz * .06, ry) }
      }
    }
    if (!flat && r() > .4) box(wall, .8, 1.9, .8, x + w * .22, h + .7, z + d * .1)
  }
  const w = 7 + r() * 5, d = 6.5 + r() * 3, floors = 1 + Math.floor(r() * 2.6)
  wing(0, 0, w, d, floors, r() < .22)
  if (r() > .3) wing(w / 2 + 1.7, d * .08, 4.4 + r() * 2, d * .72, Math.max(1, floors - 1), r() < .5)
  const merge = list => list.length ? mergeGeometries(list.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n })) : null
  // each window remembers its own number, so a town can light some of them after dark
  dark.forEach((g, i) => {
    const uv = g.attributes.uv, cell = new Float32Array(uv.count * 4), id = (i * .618034 + seed * .37) % 1
    for (let k = 0; k < uv.count; k++) cell.set([uv.getX(k) * 2 - 1, uv.getY(k) * 2 - 1, id, .7], k * 4)
    g.setAttribute('cell', new THREE.BufferAttribute(cell, 4))
  })
  return { wings, wall: merge(wall), tile: merge(tile) ?? merge([new THREE.BoxGeometry(.01, .01, .01)]), dark: merge(dark), wood: merge(wood) ?? merge([new THREE.BoxGeometry(.01, .01, .01)]), trim: merge(trim) }
}

/** Fluted column on y = 0. style 'doric' or 'corinthian'. */
export function flutedColumn(radius, height, flutes = 20, fine = true) {
  // the plain one, for far off, keeps the outline: one ridge to a flute, and rings only where the shaft bends
  const rings = fine ? Array.from({ length: 27 }, (_, i) => i / 26) : [0, .5, .93, .965, 1], rows = rings.length - 1, around = flutes * (fine ? 4 : 2), v = [], index = []
  for (let i = 0; i <= rows; i++) {
    const t = rings[i]
    const shaft = 1 - .2 * t + .03 * Math.sin(t * Math.PI)
    const cap = t > .93 ? 1 + 1.0 * ((t - .93) / .07) ** 1.4 : 1
    for (let j = 0; j <= around; j++) {
      const a = j / around * Math.PI * 2, groove = t > .92 ? 0 : .075 * Math.abs(Math.sin(a * flutes / 2)) ** .7
      const k = radius * shaft * cap * (.93 + groove)
      v.push(Math.cos(a) * k, t * height * .965, Math.sin(a) * k)
      if (i && j) { const q = i * (around + 1) + j; index.push(q - around - 2, q - 1, q, q - around - 2, q, q - around - 1) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index); g.computeVertexNormals()
  const slab = new THREE.BoxGeometry(radius * 2.5, height * .035, radius * 2.5); slab.translate(0, height * .982, 0); slab.deleteAttribute('uv')
  return mergeGeometries([g.toNonIndexed(), slab.toNonIndexed()])
}

/** A wall pierced by round arches, along x, foot at y = 0, facing +z and -z. */
export function arcade({ span = 7, pier = 2.2, count = 5, height = 9, depth = 5, spring = null }) {
  const total = count * (span + pier) + pier, rise = spring ?? height - span / 2 - 1.6
  const s = new THREE.Shape().moveTo(-total / 2, 0).lineTo(-total / 2, height).lineTo(total / 2, height).lineTo(total / 2, 0)
  for (let i = count - 1; i >= 0; i--) {
    const x0 = -total / 2 + pier + i * (span + pier), x1 = x0 + span
    s.lineTo(x1, 0).lineTo(x1, rise).absarc((x0 + x1) / 2, rise, span / 2, 0, Math.PI, false).lineTo(x0, 0)
  }
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 20 })
  g.translate(0, 0, -depth / 2)
  const parts = [g.index ? g.toNonIndexed() : g]
  // proud arch rings and a string course
  for (let i = 0; i < count; i++) for (const z of [-1, 1]) {
    const ring = new THREE.Shape().absarc(0, 0, span / 2 + .75, 0, Math.PI, false).absarc(0, 0, span / 2, Math.PI, 0, true).closePath()
    const e = new THREE.ExtrudeGeometry(ring, { depth: .22, bevelEnabled: false, curveSegments: 20 })
    e.translate(-total / 2 + pier + i * (span + pier) + span / 2, rise, z > 0 ? depth / 2 : -depth / 2 - .22); parts.push(e.index ? e.toNonIndexed() : e)
  }
  const band = new THREE.BoxGeometry(total + .4, .5, depth + .7); band.translate(0, height - .9, 0); parts.push(band.toNonIndexed())
  for (const p of parts) p.deleteAttribute('uv')
  return { geometry: mergeGeometries(parts), length: total }
}

/**
 * Round tower laid in rings, with corbels and battlements. Adds blocks to a Masonry and
 * returns the plain core that closes the gaps and carries the floor.
 */
export function roundTower(m, { x, y = 0, z, radius, height, course = .9, batter = .02, width = 1.5, crown = true }) {
  const n = Math.max(12, Math.round(2 * Math.PI * radius / width))
  const ring = (y0, h, r, depth, { gaps = false, inner = false } = {}) => {
    for (let i = 0; i < n; i++) {
      if (gaps && i % 2) continue
      const a = (i + (Math.round(y0 / course) % 2) * .5) / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
      const out = r - depth / 2 + (m.rand() - .5) * .07, wide = 2 * r * Math.tan(Math.PI / n) - .02
      m.block(x + c * out, y + y0 + h / 2, z + s * out, c, s, wide, h - .015, depth)
      if (inner) m.block(x + c * out, y + y0 + h / 2, z + s * out, -c, -s, wide, h - .015, depth)
    }
  }
  for (let at = 0; at < height;) { const h = course * (.85 + m.rand() * .3); ring(at, h, radius - at * batter, 1); at += h }
  const r = radius - height * batter
  if (crown) {
    ring(height, .5, r + .35, 1.4); ring(height + .5, .7, r + .6, 1.4)
    ring(height + 1.2, .7, r + .6, .8, { inner: true }); ring(height + 1.9, 1.15, r + .6, .8, { gaps: true, inner: true })
  }
  const core = new THREE.CylinderGeometry(r - .3, radius - .55, height + 1, 28)
  core.translate(x, y + height / 2 + .5, z)
  return { geometry: core }
}

/** Battlements along a wall top; n points outward. */
export function crenellate(m, { x, y, z, nx, nz, length }) {
  const n = Math.floor(length / 2.2)
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n * length - length / 2
    for (const s of [1, -1]) m.block(x + nz * u - nx * .4, y + .6, z - nx * u - nz * .4, nx * s, nz * s, 1.25, 1.2, .8)
  }
}

/** Loose rows of flagstones with their top at y. */
export function pave(m, { left, right, back, front, y, slab = 2.2 }) {
  for (let z = back; z < front - .1;) {
    const d = Math.min(slab * (.75 + m.rand() * .5), front - z)
    for (let x = left - m.rand() * slab; x < right;) {
      const w = slab * (.7 + m.rand() * .9), a = Math.max(x, left), b = Math.min(x + w, right)
      if (b - a > .15) m.block((a + b) / 2, y - .15 + (m.rand() - .5) * .05, z + d / 2, 0, 1, b - a - .03, .3, d - .03)
      x += w
    }
    z += d
  }
}

/** A paved rectangular terrace: four laid walls, coping and floor. Returns the plain core that closes the gaps. */
export function stonePlatform(walls, floor, { left, right, back, front, bottom, top, course = 1.1, width = 2.2, slab = 2.2, cornice = false, sides = 'nsew' }) {
  const cx = (left + right) / 2, cz = (back + front) / 2, w = right - left, d = front - back, height = top - bottom - .3
  const at = { n: [cx, back, 0, -1, w], s: [cx, front, 0, 1, w], w: [left, cz, -1, 0, d], e: [right, cz, 1, 0, d] }
  for (const key of sides) {
    const [x, z, nx, nz, length] = at[key]
    walls.wall({ x, y: bottom, z, nx, nz, length, height, course, width, depth: 1, rough: .07 })
    if (cornice) {
      walls.wall({ x: x + nx * .55, y: top - 1.1, z: z + nz * .55, nx, nz, length: length + 1.1, height: .75, course: .75, width: width * 1.3, depth: 1.2, rough: .01 })
      walls.wall({ x: x + nx * .5, y: bottom, z: z + nz * .5, nx, nz, length: length + 1, height: .8, course: .8, width: width * 1.3, depth: 1.2, rough: .02 })
    }
  }
  pave(floor, { left, right, back, front, y: top, slab })
  const core = new THREE.BoxGeometry(w - 1.4, top - bottom - .32, d - 1.4)
  core.translate(cx, (top + bottom) / 2 - .16, cz)
  return { geometry: core }
}

/** Flat-roofed mudbrick house: parapets, stairs to the roof, deep-set doors, roof beams. */
export function mudHouse(seed) {
  const r = randomFrom(seed), walls = [], dark = [], wood = []
  const box = (list, w, h, d, x, y, z, lean = 0) => {
    const g = new THREE.BoxGeometry(w, h, d, 1, 3, 1), p = g.attributes.position
    if (lean) for (let i = 0; i < p.count; i++) { const k = 1 - lean * (p.getY(i) / h + .5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) }
    g.translate(x, y + h / 2, z); g.computeVertexNormals(); list.push(g)
  }
  const room = (x, z, w, d, h, base = 0) => {
    box(walls, w, h, d, x, base, z, .05)
    const iw = w * .95, id = d * .95
    for (const s of [-1, 1]) { box(walls, iw, .75, .38, x, base + h - .02, z + s * (id / 2 - .19)); box(walls, .38, .75, id, x + s * (iw / 2 - .19), base + h - .02, z) }
    for (let i = 0; i < w / 1.1 - 1; i++) box(wood, .17, .17, d + .9, x - w / 2 + .9 + i * 1.1, base + h - .55, z)
    const doorX = x + (r() - .5) * w * .4
    box(dark, 1.05, 2.1, .12, doorX, base, z + d / 2 - .02); box(wood, 1.5, .2, .4, doorX, base + 2.1, z + d / 2)
    for (let i = 0; i < 3; i++) { const s = i % 2 ? 1 : -1; box(dark, .1, .55, .5, x + s * (w / 2 - .06), base + h * .62, z + (r() - .5) * d * .6) }
    box(dark, .5, .55, .1, doorX + (doorX > x ? -2 : 2), base + h * .62, z + d / 2 - .08)
  }
  const w = 6.5 + r() * 3, d = 5.5 + r() * 2.5, h = 3.3 + r() * .8
  room(0, 0, w, d, h)
  room(w * .5 + 2, -d * .1, 4.4, d * .75, h * .82)
  if (r() > .3) room(-w * .18, -d * .16, w * .58, d * .6, 2.8, h)
  for (let i = 0; i < 8; i++) box(walls, 1.1, h * (i + 1) / 9, .55, -w / 2 - .5, 0, d / 2 - .4 - i * .55)
  // yard wall
  box(walls, w + 5, 1.7, .4, 1.5, 0, d / 2 + 4.5); box(walls, .4, 1.7, 4.4, -w / 2 - .8, 0, d / 2 + 2.3); box(walls, .4, 1.6, 3.4, w / 2 + 3.9, 0, d / 2 + 2.9)
  return { walls: mergeGeometries(walls), dark: mergeGeometries(dark), wood: mergeGeometries(wood) }
}
