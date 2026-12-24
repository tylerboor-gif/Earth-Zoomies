import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'

// Greek town houses of plastered brick: closed to the street, open to a court with a colonnade, tiled roofs,
// roof terraces, balconies, awnings and vines on poles. Every house is about 13.6 m square on y = 0 with its
// door towards +z. Walls, tiles and everything small are three separate meshes; the small parts carry their
// own colour, and window panes carry a `cell` that tells the material what room to show behind them.

export const HOUSE_KINDS = 9
const TAU = Math.PI * 2, FH = 3.1
const paint = { stone: '#d8cdb6', pale: '#efe6d4', wood: '#6b4a30', dark: '#4a3322', blue: '#3f6480', red: '#8e3a2a', green: '#5f7352', ochre: '#c08a45', cloth: '#e8dcc2', leaf: '#5c6b30', clay: '#a8623c' }

/** Gives a geometry one colour, and no window. */
export function tinted(geometry, color, shade = 1) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, n = g.attributes.position.count, c = new THREE.Color(color).multiplyScalar(shade), rgb = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3)
  g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(rgb, 3)); g.setAttribute('cell', new THREE.BufferAttribute(new Float32Array(n * 4), 4))
  return g
}
/** An opening w wide and h tall, facing +z around its own middle, with a furnished room drawn behind it. kind: 0 plain, 1 curtain, 2 lattice. */
export function opening(w, h, id, kind = 0) {
  const g = new THREE.PlaneGeometry(w, h).toNonIndexed(), uv = g.attributes.uv, n = uv.count, cell = new Float32Array(n * 4), rgb = new Float32Array(n * 3).fill(kind / 2)
  for (let i = 0; i < n; i++) cell.set([uv.getX(i) * 2 - 1, uv.getY(i) * 2 - 1, Math.min(.97, id % 1) + Math.round(w * 5), h / 2], i * 4)
  g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(rgb, 3)); g.setAttribute('cell', new THREE.BufferAttribute(cell, 4))
  return g
}
const bx = (w, h, d, x, y, z, ry = 0) => new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z)

/** Four pitched planes with real eaves, a ridge roll and hips. hip: how far the ends lean in, 0 for upright gables. */
export function tiledRoof(w, d, rise, x, y, z, { hip = true, turn = 0 } = {}) {
  const long = w >= d, a = Math.max(w, d) / 2, b = Math.min(w, d) / 2, r = hip ? a - b * .96 : a, v = [], t = .22, tri = (...p) => p.forEach(q => v.push(...q)), quad = (p, q, s, u) => tri(p, q, s, p, s, u)
  const A = [-a, 0, -b], B = [a, 0, -b], C = [a, 0, b], D = [-a, 0, b], R = [-r, rise, 0], S = [r, rise, 0], dn = p => [p[0], p[1] - t, p[2]]
  quad(D, C, S, R); quad(B, A, R, S); tri(A, D, R); tri(C, B, S)
  quad(dn(D), dn(C), C, D); quad(dn(C), dn(B), B, C); quad(dn(B), dn(A), A, B); quad(dn(A), dn(D), D, A); quad(dn(A), dn(B), dn(C), dn(D))
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals()
  const roll = (p, q) => { const from = new THREE.Vector3(...p), to = new THREE.Vector3(...q), way = to.clone().sub(from), c = new THREE.CylinderGeometry(.17, .17, way.length(), 5, 1, true).toNonIndexed(); c.deleteAttribute('uv'); return c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + .03, (p[2] + q[2]) / 2) }
  const parts = [g]; if (r > .1) parts.push(roll(R, S)); if (hip) parts.push(roll(A, R), roll(D, R), roll(B, S), roll(C, S))
  return mergeGeometries(parts).rotateY((long ? 0 : Math.PI / 2) + turn).translate(x, y, z)
}

class Builder {
  constructor(seed) { this.r = randomFrom(seed * 31 + 7); this.seed = seed; this.wall = []; this.tile = []; this.small = []; this.far = []; this.wings = []; this.n = 0; this.accent = [paint.blue, paint.red, paint.green, paint.wood][seed % 4] }
  add(geometry, color, far = false) { const g = tinted(geometry, color); this.small.push(g); if (far) this.far.push(g) }
  /** A plastered block with a stone foot, a painted dado and a moulding under the roof. */
  block(x, z, w, d, h, base = 0, solid = true) {
    if (solid) this.wings.push({ x, z, w, d, h: base + h })
    this.wall.push(bx(w, h + (base ? 0 : 6), d, x, base + (base ? h / 2 : (h - 6) / 2), z))
    if (!base) { this.add(bx(w + .16, .75, d + .16, x, .3, z), paint.stone, true) }
    this.add(bx(w + .18, .2, d + .18, x, base + h - .16, z), paint.pale)
  }
  flat(x, z, w, d, y) { for (const s of [-1, 1]) { this.wall.push(bx(w, .85, .26, x, y + .42, z + s * (d / 2 - .13)), bx(.26, .85, d - .5, x + s * (w / 2 - .13), y + .42, z)); this.add(bx(w + .1, .1, .36, x, y + .88, z + s * (d / 2 - .13)), paint.pale); this.add(bx(.36, .1, d, x + s * (w / 2 - .13), y + .88, z), paint.pale) } this.add(bx(w - .4, .05, d - .4, x, y + .05, z), '#b98f63', true) }
  roof(x, z, w, d, y, rise = .27, options) { this.tile.push(tiledRoof(w + 1.2, d + 1.2, Math.min(w, d) * rise, x, y + .2, z, options)) }
  /** Something on a wall whose outward direction is n; u runs along the wall. */
  on(x, z, nx, nz, u) { return [x + nz * u, z - nx * u, Math.atan2(nx, nz)] }
  window(x, y, z, ry, w = .95, h = 1.4, shut = this.r()) {
    const at = g => g.rotateY(ry).translate(x, y, z), kind = this.r() < .45 ? 1 : this.r() < .5 ? 2 : 0, pane = at(opening(w, h, this.n++ * .618 + this.seed * .37, kind).translate(0, 0, .03)); this.small.push(pane); this.far.push(pane)
    this.add(at(bx(w + .5, .2, .24, 0, h / 2 + .1, .1)), paint.stone); this.add(at(bx(w + .44, .14, .34, 0, -h / 2 - .07, .13)), paint.stone)
    for (const s of [-1, 1]) this.add(at(bx(.14, h, .2, s * (w / 2 + .07), 0, .08)), paint.stone)
    if (shut < .62) for (const s of [-1, 1]) { const swing = shut < .1 ? .5 : 1; const leaf = [bx(w / 2, h, .05, 0, 0, 0), ...[-.3, 0, .3].map(k => bx(w / 2 - .1, h * .2, .09, 0, k * h, 0))]; for (const g of leaf) this.add(at(g.translate(s * w / 4, 0, 0).rotateY(s * (swing === 1 ? .22 : 1.1)).translate(s * (w / 2 + .14), 0, .12)), this.accent) }
  }
  door(x, z, ry, y = 0, h = 2.7, w = 1.5, open = this.r() < .3) {
    const at = g => g.rotateY(ry).translate(x, y, z)
    for (const s of [-1, 1]) this.add(at(bx(.32, h + .1, .3, s * (w / 2 + .16), h / 2, .1)), paint.pale)
    this.add(at(bx(w + 1.1, .36, .44, 0, h + .18, .16)), paint.pale); this.add(at(bx(w + 1, .18, .9, 0, .09, .4)), paint.stone)
    if (open) { const g = at(opening(w, h, this.n++ * .618 + .2, 1).translate(0, h / 2, .03)); this.small.push(g); this.far.push(g); this.add(at(bx(.07, h - .1, w / 2, w / 2 - .04, h / 2, w / 4)), this.accent); return }
    this.add(at(bx(w, h, .08, 0, h / 2, .04)), this.accent, true)
    for (const s of [-1, 1]) for (const [k, t] of [[.27, .38], [.74, .36]]) this.add(at(bx(w / 2 - .22, h * t, .06, s * w / 4, h * k, .1)), new THREE.Color(this.accent).multiplyScalar(.72)); this.add(at(bx(.05, h, .05, 0, h / 2, .1)), paint.dark); this.add(at(new THREE.SphereGeometry(.07, 6, 4).translate(.16, h * .48, .16)), '#b98a3a')
  }
  windows(x, z, nx, nz, off, len, floors, { from = 0, skip = .16, w, h, up = 1.75 } = {}) {
    const n = Math.max(1, Math.floor(len / 3)); for (let f = from; f < floors; f++) for (let i = 0; i < n; i++) { if (this.r() < skip) continue; const [X, Z, ry] = this.on(x + nx * off, z + nz * off, nx, nz, ((i + .5) / n - .5) * len); this.window(X, f * FH + up, Z, ry, w, h) }
  }
  column(x, y, z, h, color = paint.pale) {
    this.add(new THREE.CylinderGeometry(.17, .21, h - .35, 9).translate(x, y + (h - .35) / 2, z), color); this.add(new THREE.CylinderGeometry(.3, .18, .2, 9).translate(x, y + h - .25, z), color); this.add(bx(.6, .15, .6, x, y + h - .08, z), color)
    this.add(new THREE.CylinderGeometry(.24, .24, h * .3, 9).translate(x, y + h * .15, z), paint.red)
  }
  /** Poles with a vine or cloth over them. */
  pergola(x, y, z, w, d, h = 2.5, cloth = null) {
    for (const s of [-1, 1]) for (const e of [-1, 1]) this.add(bx(.13, h, .13, x + s * (w / 2 - .1), y + h / 2, z + e * (d / 2 - .1)), paint.wood)
    const n = Math.ceil(w / .7); for (let i = 0; i <= n; i++) this.add(bx(.08, .1, d + .5, x - w / 2 + i * w / n, y + h + .05, z), paint.wood)
    if (cloth) { this.awning(x, y + h + .16, z, w, d, 0, cloth); return }
    for (let i = 0; i < 16; i++) { const g = new THREE.IcosahedronGeometry(.42 + this.r() * .3, 0).scale(1.3, .34, 1.2).rotateY(this.r() * 6).translate(x + (this.r() - .5) * w, y + h + .18 + this.r() * .12, z + (this.r() - .5) * d); this.add(g, ['#5c6b30', '#6f7a36', '#4b5a2a'][i % 3], i < 8) }
  }
  /** Sagging cloth with stripes, sloping down towards +z by `fall`. */
  awning(x, y, z, w, d, fall, color, ry = 0) {
    const stripes = Math.max(3, Math.round(w / .6)); for (let i = 0; i < stripes; i++) { const g = new THREE.PlaneGeometry(w / stripes, d, 1, 5).rotateX(-Math.PI / 2), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const t = p.getZ(k) / d + .5; p.setY(k, -fall * t - Math.sin(t * Math.PI) * .22 + Math.sin(i * 1.7) * .02) } g.translate((i + .5) * w / stripes - w / 2, 0, 0); g.computeVertexNormals(); this.add(g.rotateY(ry).translate(x, y, z), i % 2 ? color : paint.cloth, true) }
    const [c, s] = [Math.cos(ry), Math.sin(ry)]; if (fall) for (const e of [-1, 1]) { const u = e * (w / 2 - .1), v = d / 2 - .05; this.add(bx(.09, 2.3, .09, x + u * c + v * s, y - fall - 1.12, z - u * s + v * c), paint.wood) }
  }
  balcony(x, y, z, w, ry = 0) {
    const at = g => g.rotateY(ry).translate(x, y, z); this.add(at(bx(w, .14, 1.3, 0, 0, .65)), paint.wood, true); this.add(at(bx(w, .1, .1, 0, 1, 1.24)), paint.dark)
    for (let i = 0, n = Math.round(w / .3); i <= n; i++) this.add(at(bx(.05, 1, .05, -w / 2 + i * w / n, .5, 1.24)), paint.wood); for (const s of [-1, 0, 1]) this.add(at(bx(.14, .14, 1.4, s * (w / 2 - .2), -.5, .5).rotateX(-.0)), paint.dark)
    for (const s of [-1, 1]) this.add(at(bx(.06, .06, 1.24, s * w / 2, 1, .62)), paint.dark)
  }
  pots(x, y, z, n) { for (let i = 0; i < n; i++) { const X = x + i * .62, s = .8 + this.r() * .4; this.add(new THREE.CylinderGeometry(.2 * s, .13 * s, .42 * s, 8).translate(X, y + .2, z), paint.clay); this.add(new THREE.IcosahedronGeometry(.3 * s, 0).scale(1, 1.1, 1).translate(X, y + .6 * s, z), i % 3 ? '#66783a' : '#9b4a4a') } }
  amphorae(x, y, z, n) { for (let i = 0; i < n; i++) this.add(new THREE.LatheGeometry([[0, 0], [.16, .3], [.21, .55], [.17, .75], [.07, .85], [.1, 1]].map(p => new THREE.Vector2(...p)), 7).rotateX(.12).translate(x + (i % 4) * .46, y, z + Math.floor(i / 4) * .46), i % 2 ? paint.clay : '#bd7d52') }
}

const makers = [
  // courts: rooms on three sides, a wall with the gate in front, a colonnade within
  (b, seed) => {
    const two = seed % 2, h = two ? 2 * FH + .3 : 4.1
    b.block(0, -4.5, 13.4, 4.4, h); b.roof(0, -4.5, 13.4, 4.4, h); b.block(-4.9, 2.2, 3.6, 9, 3.6); b.roof(-4.9, 2.2, 3.6, 9, 3.6, .24, { hip: false }); b.block(4.9, 2.2, 3.6, 9, 3.6); b.roof(4.9, 2.2, 3.6, 9, 3.6, .24, { hip: false })
    b.block(-1.95, 6.45, 2.4, .5, 3.3); b.block(1.95, 6.45, 2.4, .5, 3.3); b.wall.push(bx(1.6, .7, .5, 0, 3, 6.45)); b.tile.push(tiledRoof(6.6, 1.3, .4, 0, 3.4, 6.45, { hip: false })); b.door(0, 6.7, 0, 0, 2.6, 1.5, false)
    for (const x of [-2.4, 0, 2.4]) b.column(x, 0, -.4, 3.2); b.add(bx(6, .3, .4, 0, 3.3, -.4), paint.pale); b.tile.push(new THREE.BoxGeometry(6.3, .16, 2.4).rotateX(.24).translate(0, 3.7, -1.3).toNonIndexed()); b.tile.at(-1).deleteAttribute('uv')
    b.add(bx(6, .08, 8.6, 0, .02, 2), '#cbb48c', true); b.add(new THREE.CylinderGeometry(.75, .8, .7, 12).translate(.9, .35, 2.4), paint.stone); b.amphorae(-2.6, 0, 1.2, 6); b.pots(1.2, 0, 5.4, 3)
    b.windows(0, -4.5, 0, -1, 2.2, 13, two ? 2 : 1); if (two) b.windows(0, -4.5, 0, 1, 2.2, 12, 2, { from: 1 }); for (const s of [-1, 1]) { b.windows(s * 4.9, 2.2, s, 0, 1.8, 8.6, 1, { w: .8, h: .9, up: 2.3 }); b.windows(s * 4.9, 2.2, 0, 1, 4.5, 3.4, 1, { w: .8, h: .9, up: 2.3, skip: 0 }) }
  },
  // a tall front with an open loggia upstairs, and a low wing with a roof terrace
  b => {
    b.block(-2, -1, 9.2, 9, FH + .4); b.block(-2, -2.6, 9.2, 5.8, FH, FH + .4, true); b.wings.at(-1).h = 2 * FH + .4; b.roof(-2, -1, 9.2, 9, 2 * FH + .4)
    for (const x of [-6.2, -3.4, -.6, 2.2]) b.column(x, FH + .4, 3.2, 2.7); b.add(bx(9.2, .35, .45, -2, 2 * FH + .3, 3.2), paint.pale, true); b.add(bx(9.2, .09, .09, -2, FH + 1.3, 3.25), paint.wood); for (let i = 0; i < 24; i++) b.add(bx(.05, .9, .05, -6.4 + i * .385, FH + .9, 3.25), paint.wood)
    b.block(4.6, 0, 4, 8, FH + .1); b.flat(4.6, 0, 4, 8, FH + .1); b.pergola(4.6, FH + .1, -1.2, 3.4, 4)
    b.door(-2, 3.5, 0); b.window(-4.9, 1.75, 3.5, 0); b.window(.9, 1.75, 3.5, 0); b.windows(-2, -2.6, 0, 1, 2.9, 8.6, 2, { from: 1, skip: 0 }); b.windows(-2, -1, 0, -1, 4.5, 8.6, 2); b.windows(-2, -1, -1, 0, 4.6, 8, 2); b.windows(4.6, 0, 1, 0, 2, 7, 1); b.windows(4.6, 0, 0, 1, 4, 3.4, 1); b.pots(3.2, 0, 4.4, 3); b.add(bx(.12, 1.1, 2.6, -6.9, .5, 5.2), paint.stone)
  },
  // a shop with an awning, a balcony above it
  b => {
    b.block(-1.4, -.6, 10.4, 9.4, 2 * FH + .2); b.roof(-1.4, -.6, 10.4, 9.4, 2 * FH + .2); b.block(5.2, -1.6, 2.8, 7.4, FH + .2); b.roof(5.2, -1.6, 2.8, 7.4, FH + .2, .24, { hip: false })
    for (const x of [-4.4, 0]) { const g = opening(2.8, 2.5, .3 + x, 0).translate(x, 1.3, 4.14); b.small.push(g); b.far.push(g); b.add(bx(3.2, .3, .4, x, 2.7, 4.2), paint.wood); b.add(bx(2.9, .9, .9, x, .45, 4.9), paint.wood); b.awning(x, 3.2, 5.6, 3.5, 2.8, .7, [paint.red, paint.blue][x ? 1 : 0]); for (let i = 0; i < 7; i++) b.add(new THREE.SphereGeometry(.2, 6, 4).scale(1, .7, 1).translate(x - 1.1 + i * .37, 1, 4.9), ['#c9792b', '#8a2e22', '#a5a23c', '#d8b45a'][i % 4]) }
    b.door(2.8, 4.1, 0); b.balcony(-1.4, FH + .3, 4.1, 5.6); b.door(-1.4, 4.1, 0, FH + .3, 2.3, 1.3, true); b.window(-4.9, FH + 1.8, 4.1, 0); b.window(2.2, FH + 1.8, 4.1, 0); b.windows(-1.4, -.6, 0, -1, 4.7, 10, 2); b.windows(-1.4, -.6, -1, 0, 5.2, 9, 2); b.windows(-1.4, -.6, 1, 0, 5.2, 6, 2, { from: 1 }); b.amphorae(4.6, 0, 3.2, 8)
  },
  // steps outside lead to a terrace under a vine
  b => {
    b.block(-3.2, -1.8, 7, 9.6, FH + .2); b.flat(-3.2, -1.8, 7, 9.6, FH + .2); b.block(-3.2, -4.4, 7, 4.4, FH, FH + .2); b.roof(-3.2, -4.4, 7, 4.4, 2 * FH + .2); b.block(3.7, -2.4, 6.4, 8.4, FH + .5); b.roof(3.7, -2.4, 6.4, 8.4, FH + .5)
    b.pergola(-3.2, FH + .2, .9, 6, 3.6); for (let i = 0; i < 11; i++) b.wall.push(bx(1.2, .3 * (i + 1), .4, -6.1 + .0, .15 * (i + 1), 7 - i * .4)); b.wings.push({ x: -6.1, z: 4.9, w: 1.2, d: 4, h: 1.8 })
    b.door(-2.6, 3, 0); b.window(-5, 1.75, 3, 0); b.door(-3.2, -2.2, 0, FH + .2, 2.3, 1.2, true); b.windows(3.7, -2.4, 0, 1, 4.2, 6, 1, { skip: 0 }); b.windows(3.7, -2.4, 1, 0, 3.2, 8, 1); b.windows(3.7, -2.4, 0, -1, 4.2, 6, 1); b.windows(-3.2, -4.4, 0, -1, 2.2, 6.6, 2); b.windows(-3.2, -1.8, -1, 0, 3.5, 6, 1)
    b.add(bx(6.2, 1.1, .35, 3.6, .5, 6.4), paint.stone, true); b.add(bx(.35, 1.1, 4.4, 6.6, .5, 4.2), paint.stone); b.pots(1.2, 0, 2.6, 5); b.amphorae(4.6, 0, 3.4, 4)
  },
  // a tower house with a low wing
  b => {
    const h = 3 * FH + .4; b.block(-3.2, -2.2, 6.8, 7.2, h); b.roof(-3.2, -2.2, 6.8, 7.2, h, .3); b.block(3.6, -1.4, 6.4, 8.8, FH + .3); b.roof(3.6, -1.4, 6.4, 8.8, FH + .3); b.add(bx(7.1, .22, 7.5, -3.2, FH + .2, -2.2), paint.pale); b.add(bx(7.1, .22, 7.5, -3.2, 2 * FH + .2, -2.2), paint.pale)
    b.door(-3.2, 1.4, 0); for (const [nx, nz, off, len] of [[0, 1, 3.6, 6.4], [0, -1, 3.6, 6.4], [1, 0, 3.4, 6.8], [-1, 0, 3.4, 6.8]]) b.windows(-3.2, -2.2, nx, nz, off, len, 3, { from: nx === 1 || nz === 1 ? 1 : 0 }); b.windows(3.6, -1.4, 0, 1, 4.4, 6, 1, { skip: 0 }); b.windows(3.6, -1.4, 1, 0, 3.2, 8, 1); b.windows(3.6, -1.4, 0, -1, 4.4, 6, 1)
    b.pergola(1.6, 0, 5, 9, 2.8, 2.6); b.add(bx(1.8, .45, .5, .6, .25, 3.6), paint.stone)
  },
  // white cubes, one on the other
  b => {
    b.block(-1.8, -1.6, 9.8, 9.8, FH + .1); b.flat(-1.8, -1.6, 9.8, 9.8, FH + .1); b.block(-3.4, -3.2, 6.6, 6.6, FH, FH + .1); b.flat(-3.4, -3.2, 6.6, 6.6, 2 * FH + .1); b.block(4.9, .8, 3.6, 7.4, FH - .4); b.flat(4.9, .8, 3.6, 7.4, FH - .4)
    b.pergola(1.4, FH + .1, -3.4, 2.8, 5, 2.4, paint.ochre); b.door(-1.8, 3.3, 0); b.window(-4.8, 1.75, 3.3, 0); b.window(1.2, 1.75, 3.3, 0); b.door(-3.4, .1, 0, FH + .1, 2.3, 1.2, true); b.windows(-3.4, -3.2, 0, -1, 3.3, 6.4, 2); b.windows(-3.4, -3.2, -1, 0, 3.3, 6.4, 2); b.windows(4.9, .8, 1, 0, 1.8, 7, 1, { up: 1.6 }); b.windows(4.9, .8, 0, 1, 3.7, 3.4, 1, { up: 1.6, skip: 0 })
    b.pots(-5.4, FH + .2, 2.6, 4); b.awning(-1.8, 3, 4.6, 3, 2.4, .5, paint.blue); b.add(new THREE.CylinderGeometry(.12, .16, 1.2, 8).translate(-5.4, 2 * FH + .9, -5), paint.clay)
  },
]

const kits = new Map()
/** Kit i: { wall, tile, small, far, wings }. */
export function rhodesHouse(i) {
  if (kits.has(i)) return kits.get(i)
  const b = new Builder(i + 1); makers[[0, 1, 2, 3, 4, 0, 5, 2, 1][i]](b, [1, 0, 0, 0, 0, 2, 0, 0, 0][i])
  const bare = list => mergeGeometries(list.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n }))
  const kit = { wings: b.wings, wall: bare(b.wall), tile: bare(b.tile.length ? b.tile : [bx(.01, .01, .01, 0, 1, 0)]), small: mergeGeometries(b.small), far: mergeGeometries(b.far) }
  kits.set(i, kit); return kit
}
const wings = new Map()
/** Only the solid parts of kit i, for collisions. */
export const houseWings = i => { if (!wings.has(i)) wings.set(i, rhodesHouse(i).wings); return wings.get(i) }
/** Realms dispose the shapes they drew, so the next visit builds them again. */
export const forgetHouses = () => kits.clear()
export { TAU }
