import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Building parts shared by the gardens, the gate, the palace and the city: merged boxes, glazed bands,
// stepped battlements, buttressed towers, and the striding animals of the Ishtar Gate as true relief.

const ink = new THREE.Color()

/** Collects plain shapes and merges them into one mesh per material. */
export class Parts {
  constructor() { this.lists = new Map() }
  /** tint: colour of this piece, for materials that take their colour from the corners. */
  add(material, geometry, tint = null) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    if (material.vertexColors && !g.attributes.color) { ink.set(tint ?? '#ffffff'); const c = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < c.length; i += 3) c.set([ink.r, ink.g, ink.b], i); g.setAttribute('color', new THREE.BufferAttribute(c, 3)) }
    if (!this.lists.has(material)) this.lists.set(material, [])
    this.lists.get(material).push(g)
    return this
  }
  /** Box from low to high corner; batter leans the sides in by that many metres at the top. */
  box(material, x0, x1, y0, y1, z0, z1, batter = 0, tint = null) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), p = g.attributes.position
    if (batter) { for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * batter); p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * batter) } g.computeVertexNormals() }
    return this.add(material, g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), tint)
  }
  build(group, { shadow = true, name = '' } = {}) {
    const made = []
    for (const [material, list] of this.lists) {
      const keep = ['position', 'normal', ...(material.map || material.normalMap ? ['uv'] : []), ...(material.vertexColors ? ['color'] : [])]
      for (const g of list) for (const key of Object.keys(g.attributes)) if (!keep.includes(key)) g.deleteAttribute(key)
      const mesh = new THREE.Mesh(mergeGeometries(list), material)
      mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.name = name
      group.add(mesh); made.push(mesh)
    }
    this.lists.clear()
    return made
  }
}

/** Glazed band around a rectangle, with the rosettes at a constant size. */
export function friezeBand(parts, material, x0, x1, z0, z1, y, height, out = .12, sides = 'nsew') {
  const face = (length, x, z, turn) => {
    const g = new THREE.BoxGeometry(length, height, .3), uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * Math.max(.125, Math.round(length / (height * 4) * 8) / 8))
    parts.add(material, g.rotateY(turn).translate(x, y + height / 2, z))
  }
  // The sides run between the front and the back: with their ends in the same plane as those, every corner flickered.
  const from = z0 - out + (sides.includes('n') ? .3 : 0), to = z1 + out - (sides.includes('s') ? .3 : 0)
  const w = x1 - x0 + out * 2, d = to - from, cx = (x0 + x1) / 2, cz = (from + to) / 2
  if (sides.includes('s')) face(w, cx, z1 + out - .15, 0)
  if (sides.includes('n')) face(w, cx, z0 - out + .15, Math.PI)
  if (sides.includes('e')) face(d, x1 + out - .15, cz, Math.PI / 2)
  if (sides.includes('w')) face(d, x0 - out + .15, cz, -Math.PI / 2)
}

/** The stepped battlement of Mesopotamian walls. */
export function steppedMerlon() {
  const parts = [[1.7, .5, 0], [1.1, .5, .5], [.5, .5, 1]].map(([w, h, y]) => new THREE.BoxGeometry(w, h, .7).translate(0, y + h / 2, 0))
  const g = mergeGeometries(parts); g.deleteAttribute('uv'); return g
}
export function merlonRow(rows, x0, z0, x1, z1, y, gap = 2.2, size = 1) {
  const length = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(length / gap / size)), yaw = Math.atan2(-(z1 - z0), x1 - x0)
  for (let i = 0; i < n; i++) { const t = (i + .5) / n; rows.push([x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, size, size, size, yaw]) }
}
export const merlonRing = (rows, x0, x1, z0, z1, y, gap, size) => { merlonRow(rows, x0, z0, x1, z0, y, gap, size); merlonRow(rows, x0, z1, x1, z1, y, gap, size); merlonRow(rows, x0, z0, x0, z1, y, gap, size); merlonRow(rows, x1, z0, x1, z1, y, gap, size) }

/** Upright strips along the faces of a block, with shadowed grooves between them: the look of every Babylonian wall. */
export function buttresses(parts, material, x0, x1, z0, z1, y0, y1, { step = 3.2, proud = .5, wide = .5, sides = 'nsew', tint = null } = {}) {
  for (const side of sides) {
    const alongX = side === 'n' || side === 's', a = alongX ? x0 : z0, b = alongX ? x1 : z1, n = Math.max(1, Math.round((b - a) / step)), w = (b - a) / n
    for (let i = 0; i < n; i++) {
      const u0 = a + (i + .5 - wide / 2) * w, u1 = a + (i + .5 + wide / 2) * w
      if (side === 's') parts.box(material, u0, u1, y0, y1, z1 - .2, z1 + proud, 0, tint); if (side === 'n') parts.box(material, u0, u1, y0, y1, z0 - proud, z0 + .2, 0, tint)
      if (side === 'e') parts.box(material, x1 - .2, x1 + proud, y0, y1, u0, u1, 0, tint); if (side === 'w') parts.box(material, x0 - proud, x0 + .2, y0, y1, u0, u1, 0, tint)
    }
  }
}

/** Square buttressed tower with recessed panels, glazed crown and stepped battlements. */
export function brickTower(parts, mats, merlons, { x, z, w, d, y, height, wall = mats.brick, crown = mats.glazed, band = true, size = 1, tint = null }) {
  const a = w / 2, b = d / 2
  parts.box(wall, x - a + .4, x + a - .4, y, y + height, z - b + .4, z + b - .4, 0, tint)
  buttresses(parts, wall, x - a + .4, x + a - .4, z - b + .4, z + b - .4, y, y + height - 2.2, { step: 2.3, proud: .4, wide: .55, tint })
  for (const s of [-1, 1]) for (const e of [-1, 1]) parts.box(wall, x + s * (a - .5) - .5, x + s * (a - .5) + .5, y, y + height - 2, z + e * (b - .5) - .5, z + e * (b - .5) + .5, 0, tint)
  parts.box(crown, x - a - .1, x + a + .1, y + height - 2.2, y + height, z - b - .1, z + b + .1, 0, tint)
  if (band) friezeBand(parts, mats.frieze, x - a, x + a, z - b, z + b, y + height - 1.6, 1, .24)
  parts.box(mats.trim, x - a - .3, x + a + .3, y + height, y + height + .3, z - b - .3, z + b + .3)
  merlonRing(merlons, x - a, x + a, z - b, z + b, y + height + .3, 2.2, size)
}

const v2 = (x, y) => new THREE.Vector2(x, y)
/** A wall from x0 to x1 and y0 to y1 with round arched holes [{ x, half, spring, foot }], `depth` thick around z = 0. */
export function archedWall(x0, x1, y0, y1, depth, holes, { segments = 18 } = {}) {
  // cut down to the foot when a hole stands on it, else leave a closed hole
  const s = new THREE.Shape(), open = holes.filter(h => (h.foot ?? y0) <= y0).sort((a, b) => a.x - b.x), closed = holes.filter(h => (h.foot ?? y0) > y0)
  s.moveTo(x0, y0)
  for (const h of open) s.lineTo(h.x - h.half, y0).lineTo(h.x - h.half, h.spring).absarc(h.x, h.spring, h.half, Math.PI, 0, true).lineTo(h.x + h.half, y0)
  s.lineTo(x1, y0).lineTo(x1, y1).lineTo(x0, y1).closePath()
  for (const h of closed) { const p = new THREE.Path(); p.moveTo(h.x - h.half, h.foot).lineTo(h.x + h.half, h.foot).lineTo(h.x + h.half, h.spring).absarc(h.x, h.spring, h.half, 0, Math.PI, false).closePath(); s.holes.push(p) }
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: segments }).translate(0, 0, -depth / 2)
}
/** The ring of bricks around a round arch, standing a little out of the wall; its middle at the origin. */
export function archRing(half, wide = .8, depth = .25, segments = 22) {
  const s = new THREE.Shape(); s.absarc(0, 0, half + wide, 0, Math.PI, false); s.absarc(0, 0, half, Math.PI, 0, true); s.closePath()
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: segments })
}
/** The underside of a barrel vault along x, from x0 to x1, seen from below. */
export function barrel(x0, x1, z, half, spring, segments = 18) {
  const v = [], index = [], n = Math.max(1, Math.ceil((x1 - x0) / 6))
  for (let i = 0; i <= n; i++) for (let k = 0; k <= segments; k++) { const a = k / segments * Math.PI; v.push(x0 + (x1 - x0) * i / n, spring + Math.sin(a) * half, z - Math.cos(a) * half); if (i && k) { const q = i * (segments + 1) + k; index.push(q - segments - 2, q - 1, q, q - segments - 2, q, q - segments - 1) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index); g.computeVertexNormals()
  if (g.attributes.normal.getY(Math.floor(segments / 2)) > 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]]; g.computeVertexNormals() }
  return g
}

// ---- relief
export const GLAZE = Object.freeze({ lapis: '#1c3676', deep: '#122350', gold: '#cf9738', amber: '#a8651f', white: '#e9e0c8', teal: '#2f8a92', dark: '#1a1712' })
// Animals as tapering limbs [x, y, r, x2, y2, r2, colour, thickness]; they stride towards +x and stand on y = 0.
const { gold, amber, white, lapis, teal } = GLAZE
const chain = (points, colour, k = 1) => points.slice(1).map((p, i) => [...points[i], ...p, colour, k])
const paw = (x, y, colour) => [[x, y, .10, x + .24, y, .085, colour, 1]]
const LION = [
  ...chain([[-1.35, 1.32, .08], [-1.72, 1.08, .055], [-1.9, .72, .05], [-2.08, .62, .1]], white),
  ...chain([[-1.02, .98, .33], [-1.36, .52, .15], [-1.58, .14, .10]], white, .7), ...paw(-1.58, .09, white), ...chain([[.55, .95, .24], [.46, .52, .13], [.24, .14, .10]], white, .7), ...paw(.24, .09, white),
  [-1.0, 1.14, .38, .5, 1.2, .41, white, 1], [.45, 1.12, .44, .78, 1.12, .44, white, 1],
  ...chain([[-.95, 1.02, .37], [-.62, .56, .18], [-.76, .14, .105]], white, 1.2), ...paw(-.76, .09, white), ...chain([[.78, .98, .27], [1.06, .54, .14], [1.2, .14, .105]], white, 1.2), ...paw(1.2, .09, white),
  [.62, 1.36, .46, 1.06, 1.52, .40, gold, 1.1], [.85, 1.05, .3, 1.02, 1.3, .3, amber, 1.12], [1.08, 1.86, .1, 1.14, 1.9, .06, gold, 1.5],
  [1.22, 1.58, .27, 1.44, 1.52, .19, white, 1.35], [1.46, 1.5, .15, 1.72, 1.45, .10, white, 1.4], [1.38, 1.3, .11, 1.62, 1.24, .065, white, 1.3], [1.42, 1.62, .045, 1.47, 1.62, .04, lapis, 3.4], [1.72, 1.5, .05, 1.76, 1.47, .04, lapis, 2.4],
]
const BULL = [
  ...chain([[-1.28, 1.62, .06], [-1.5, 1.3, .045], [-1.5, .75, .045], [-1.52, .5, .1]], gold), [-1.5, .62, .08, -1.53, .4, .09, lapis, 1.3],
  ...chain([[-.98, 1.15, .32], [-1.18, .62, .12], [-1.32, .16, .085]], gold, .7), [-1.32, .1, .09, -1.22, .07, .08, lapis, .8], ...chain([[.62, 1.1, .26], [.5, .6, .115], [.38, .16, .085]], gold, .7), [.38, .1, .09, .48, .07, .08, lapis, .8],
  [-.92, 1.34, .40, .55, 1.4, .43, gold, 1], [.5, 1.52, .42, .8, 1.55, .36, gold, 1.05],
  ...chain([[-.86, 1.15, .36], [-.7, .62, .14], [-.8, .16, .09]], gold, 1.2), [-.8, .1, .095, -.68, .07, .085, lapis, 1.4], ...chain([[.8, 1.15, .27], [1.0, .62, .125], [1.02, .16, .09]], gold, 1.2), [1.02, .1, .095, 1.14, .07, .085, lapis, 1.4],
  [.86, 1.62, .32, 1.18, 1.78, .23, gold, 1.1], [.98, 1.18, .12, 1.1, 1.5, .14, lapis, 1.5], [-.7, 1.72, .06, .7, 1.86, .07, lapis, 1.9],
  [1.2, 1.8, .2, 1.52, 1.44, .12, gold, 1.35], [1.52, 1.42, .12, 1.58, 1.36, .11, amber, 1.4], ...chain([[1.16, 1.98, .06], [1.4, 2.1, .05], [1.52, 2.34, .025]], white, 1.6), [1.1, 1.92, .07, .92, 1.96, .04, gold, 1.5], [1.34, 1.72, .04, 1.37, 1.7, .035, lapis, 3.6],
]
const DRAGON = [
  ...chain([[-1.02, 1.42, .16], [-1.45, 1.5, .1], [-1.72, 1.82, .07], [-1.7, 2.2, .05], [-1.86, 2.34, .035]], white),
  ...chain([[-.86, 1.12, .24], [-1.16, .66, .1], [-1.26, .18, .07]], gold, .7), [-1.26, .1, .07, -1.0, .06, .05, gold, .8], ...chain([[.5, 1.12, .2], [.4, .6, .1], [.26, .16, .08]], white, .7), ...paw(.26, .08, white),
  [-.88, 1.34, .27, .42, 1.36, .28, white, 1], ...chain([[-.8, 1.2, .27], [-.62, .68, .12], [-.74, .18, .075]], gold, 1.2), [-.74, .1, .075, -.46, .06, .055, gold, 1.4], [-.74, .1, .06, -.94, .07, .04, gold, 1.4],
  ...chain([[.56, 1.18, .22], [.86, .66, .11], [.98, .16, .085]], white, 1.2), ...paw(.98, .08, white), ...chain([[.42, 1.46, .26], [.78, 1.86, .17], [1.0, 2.36, .125]], white, 1.1),
  [1.0, 2.44, .135, 1.36, 2.38, .085, white, 1.3], [1.36, 2.36, .05, 1.5, 2.3, .03, amber, 1.2], ...chain([[1.0, 2.56, .045], [.98, 2.86, .03], [.92, 2.98, .02]], gold, 1.6), [.86, 2.5, .05, .7, 2.32, .035, gold, 1.6], [.6, 1.66, .06, .84, 2.2, .05, gold, 2.1], [1.12, 2.5, .032, 1.15, 2.49, .03, lapis, 3.4],
  [-.7, 1.38, .06, .3, 1.42, .06, gold, 2.6],
]
// the stylised palm columns of the throne room
const volute = (x, y, s) => [...chain([[x + s * .12, y - .32, .08], [x + s * .42, y - .05, .085], [x + s * .62, y + .2, .08], [x + s * .5, y + .38, .07], [x + s * .36, y + .26, .06]], gold)]
const PALMCOLUMN = [[0, .12, .28, 0, .2, .24, white, 1], [0, .3, .15, 0, 4.4, .13, gold, 1], ...[4.5, 5.1, 5.7].flatMap(y => [...volute(0, y, 1), ...volute(0, y, -1), [-.16, y - .3, .09, .16, y - .3, .09, white, 1.4]]),
  ...Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (.08 + .84 * i / 8); return [Math.cos(a) * .2, 6.1 + Math.sin(a) * .2, .05, Math.cos(a) * .7, 6.1 + Math.sin(a) * .82, .11, i % 2 ? white : teal, 1.2] }), [0, 6.1, .2, 0, 6.12, .2, gold, 1.8]]

/** Turns a drawing made of limbs into relief: `fine` cells to the metre, standing out to about `deep` metres. */
export function relief(limbs, fine = 26, deep = .5, mirror = false) {
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9
  for (const [ax, ay, ar, bx, by, br] of limbs) { x0 = Math.min(x0, ax - ar, bx - br); x1 = Math.max(x1, ax + ar, bx + br); y0 = Math.min(y0, ay - ar, by - br); y1 = Math.max(y1, ay + ar, by + br) }
  const w = Math.ceil((x1 - x0) * fine) + 1, h = Math.ceil((y1 - y0) * fine) + 1, z = new Float32Array(w * h), tone = new Array(w * h), index = []
  const at = (x, y) => {
    let best = -1, colour = 0
    for (const [ax, ay, ar, bx, by, br, c, k] of limbs) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy + 1e-9))), r = ar + (br - ar) * t, d = Math.hypot(x - ax - dx * t, y - ay - dy * t)
      const up = d < r ? Math.sqrt(1 - (d / r) ** 2) * Math.min(r, .34) * k + .03 : (r - d) * 1.5
      if (up > best) { best = up; colour = c }
    }
    return [best, colour]
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) [z[j * w + i], tone[j * w + i]] = at(x0 + i / fine, y0 + j / fine)
  const position = new Float32Array(w * h * 3), color = new Float32Array(w * h * 3), used = new Map(), P = [], C = []
  for (let k = 0; k < w * h; k++) { ink.set(tone[k] || white); color.set([ink.r, ink.g, ink.b], k * 3); position.set([(x0 + k % w / fine) * (mirror ? -1 : 1), y0 + Math.floor(k / w) / fine, Math.max(-.05, z[k] * deep)], k * 3) }
  const use = k => { if (!used.has(k)) { used.set(k, used.size); P.push(...position.subarray(k * 3, k * 3 + 3)); C.push(...color.subarray(k * 3, k * 3 + 3)) } return used.get(k) }
  for (let j = 1; j < h; j++) for (let i = 1; i < w; i++) { const d = j * w + i, c = d - 1, b = d - w, a = b - 1; if (z[a] > 0 || z[b] > 0 || z[c] > 0 || z[d] > 0) for (const t of mirror ? [a, c, b, b, c, d] : [a, b, c, b, d, c]) index.push(use(t)) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(index); g.computeVertexNormals()
  return g
}
export const ANIMALS = { lion: LION, bull: BULL, dragon: DRAGON, column: PALMCOLUMN }
