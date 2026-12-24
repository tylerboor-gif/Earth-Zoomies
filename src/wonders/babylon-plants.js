import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gizaNoise as noise } from './giza-layout.js'
import { countryPlan, gardenBeds, gardenPlan } from './babylon-plan.js'
import { indoors } from './babylon-materials.js'
import { randomFrom } from './masonry.js'
import { bladeTexture, datePalm, foliageMaterial, leafTexture, leafTree, palmFrondTexture, palmShade, scatter, shade, tuft } from './flora.js'
import { fewerLeaves, scatterByDistance } from './detail.js'

// Everything green: figs, planes, pomegranates in flower, almond blossom, feathery tamarisk, cypress and date
// palms, curtains of creeper and climbing roses over every edge, ferns by the water, and beds of flowers.

const TAU = Math.PI * 2

function paint(width, height, seed, draw) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
  draw(canvas.getContext('2d'), randomFrom(seed)); const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
}
const leafShape = (c, x, y, size, turn, fill, narrow = .46) => { c.save(); c.translate(x, y); c.rotate(turn); c.fillStyle = fill; c.beginPath(); c.moveTo(0, -size); c.quadraticCurveTo(size * narrow * 1.5, -size * .1, 0, size); c.quadraticCurveTo(-size * narrow * 1.5, -size * .1, 0, -size); c.fill(); c.restore() }
/** A bough of leaves with things among them: flowers, fruit or tassels. */
function boughTexture({ seed, hue, sat, light, size, narrow, leaves, dots = 0, dot = null, spread = 24 }) {
  return paint(512, 512, seed, (c, r) => {
    c.fillStyle = `hsla(${hue},${sat}%,${light}%,.01)`; c.fillRect(0, 0, 512, 512); c.strokeStyle = '#5a4630'
    const tips = []; for (let i = 0; i < 12; i++) { const x = 40 + r() * 432, y = 30 + r() * 330; tips.push([x, y]); c.lineWidth = 1.5 + r() * 3; c.beginPath(); c.moveTo(256, 505); c.quadraticCurveTo(256 + (r() - .5) * 200, 330, x, y); c.stroke() }
    for (let i = 0; i < leaves; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 225, x = 256 + Math.cos(a) * d, y = 242 + Math.sin(a) * d * .95, k = i / leaves; leafShape(c, x, y, size * (.7 + r() * .7), r() * TAU, `hsl(${hue + (r() - .5) * spread} ${sat + r() * 18}% ${light * (.55 + k * .8) + r() * 7}%)`, narrow) }
    for (let i = 0; i < dots; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 210; dot(c, 256 + Math.cos(a) * d, 242 + Math.sin(a) * d * .95, r) }
  })
}
const petals = (n, reach, wide, colour, heart) => (c, x, y, r) => { const t = r() * TAU; for (let j = 0; j < n; j++) { const a = t + j * TAU / n; c.fillStyle = colour(r); c.beginPath(); c.ellipse(x + Math.cos(a) * reach, y + Math.sin(a) * reach, reach * 1.05, wide, a, 0, TAU); c.fill() } c.fillStyle = heart; c.beginPath(); c.arc(x, y, reach * .42, 0, TAU); c.fill() }
const rose = (hue, light) => (c, x, y, r) => { const s = 10 + r() * 8, h = hue + r() * 14; for (let k = 5; k > 0; k--) { c.fillStyle = `hsl(${h} ${58 + r() * 14}% ${light + (5 - k) * 4 - r() * 8}%)`; for (let j = 0; j < 5; j++) { const a = j * TAU / 5 + k; c.beginPath(); c.arc(x + Math.cos(a) * s * k * .15, y + Math.sin(a) * s * k * .15, s * (.25 + k * .10), 0, TAU); c.fill() } } }

/** Strands of creeper that hang down, thinning to their tips. */
const strandTexture = (flowers = null, hue = 84) => paint(512, 1024, flowers ? 7 : 3, (c, r) => {
  c.fillStyle = `hsla(${hue},38%,30%,.01)`; c.fillRect(0, 0, 512, 1024)
  for (let s = 0; s < 21; s++) {
    let x = 30 + s * 22.6 + (r() - .5) * 22; const end = 380 + r() * 630, lean = (r() - .5) * .12
    for (let y = -10; y < end; y += 9) {
      const t = y / end; x += lean * 9 + Math.sin(y * .02 + s) * .8; c.fillStyle = '#4b4a26'; c.fillRect(x - 1.2, y, 2.4, 10)
      for (const q of [-1, 1]) if (r() < .92 - t * .35) { const l = (18 + (1 - t) * 20) * (.7 + r() * .6); leafShape(c, x + q * (5 + r() * 12), y + r() * 9, (15 - t * 6) * (.7 + r() * .6), Math.PI + q * (.5 + r() * .7), `hsl(${hue + (r() - .5) * 24} ${36 + r() * 20}% ${l}%)`, .62) }
      if (flowers && r() < .22) flowers(c, x + (r() - .5) * 34, y, r)
    }
  }
})
const rootTexture = () => paint(256, 512, 9, (c, r) => { c.fillStyle = 'rgba(96,78,52,.01)'; c.fillRect(0, 0, 256, 512); for (let i = 0; i < 40; i++) { let x = 128 + (r() - .5) * 110; const end = 150 + r() * 350; c.strokeStyle = `hsl(${32 + r() * 12} ${24 + r() * 10}% ${22 + r() * 24}%)`; c.lineWidth = 1.2 + r() * 3; c.beginPath(); c.moveTo(x, 0); for (let y = 0; y < end; y += 24) { x += (r() - .5) * 13; c.lineTo(x, y) } c.stroke() } })
const fernTexture = () => paint(256, 512, 12, (c, r) => {
  c.fillStyle = 'rgba(84,112,44,.01)'; c.fillRect(0, 0, 256, 512); c.strokeStyle = '#6f7d38'; c.lineWidth = 5; c.beginPath(); c.moveTo(128, 512); c.lineTo(128, 20); c.stroke()
  for (let i = 0; i < 38; i++) { const y = 494 - i * 12.6, t = i / 38, reach = 112 * Math.sin(Math.min(1, .3 + t * 2) * 1.57) * (1 - t ** 2.2); for (const s of [-1, 1]) for (let k = 0; k < 9; k++) { const u = (k + 1) / 9, x = 128 + s * reach * u, yy = y - 26 * u; leafShape(c, x, yy, 9.5 * (1.1 - u * .6), s * 1.2 + (k % 2 ? .7 : -.7), `hsl(${80 + r() * 16} ${40 + r() * 16}% ${24 + t * 14 + r() * 13}%)`, .5) } }
})
/** A clump of flowers on their stems. */
const clumpTexture = (seed, count, draw, leafHue = 92) => paint(256, 256, seed, (c, r) => {
  c.fillStyle = `hsla(${leafHue},36%,30%,.01)`; c.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 46; i++) { const x = 30 + r() * 196; c.strokeStyle = `hsl(${leafHue + r() * 14} ${34 + r() * 16}% ${22 + r() * 20}%)`; c.lineWidth = 3 + r() * 5; c.beginPath(); c.moveTo(128 + (x - 128) * .6, 256); c.quadraticCurveTo(x, 200, x + (r() - .5) * 30, 110 + r() * 90); c.stroke() }
  for (let i = 0; i < count; i++) draw(c, 26 + r() * 204, 26 + r() * 120, r)
})

/** A curtain that spills over a ledge and hangs about 4.4 m down, facing +z. */
function curtain(seed, strips, rows = 5) {
  const r = randomFrom(seed), list = []
  for (let i = 0; i < strips; i++) {
    const w = 1 + r() * .5, long = 2.4 + r() * 2.2, x = (r() - .5) * 1.5, out = .06 + r() * .42, turn = (r() - .5) * .8, g = new THREE.PlaneGeometry(w, 1, 1, rows), p = g.attributes.position, n = g.attributes.normal, u = r() * .45, uv = g.attributes.uv
    for (let k = 0; k < p.count; k++) {
      const t = .5 - p.getY(k), over = Math.min(1, t * 5), a = p.getX(k); uv.setX(k, u + uv.getX(k) * .55)
      p.setXYZ(k, x + a * Math.cos(turn), (over < 1 ? .18 * (1 - over) : 0) - t * long, -.55 * (1 - over) + out * over + a * Math.sin(turn) + Math.sin(t * 5 + i) * .07); n.setXYZ(k, Math.sin(turn) * -.5, .42 + (1 - over) * .5, .86)
    }
    list.push(g)
  }
  const g = mergeGeometries(list), p = g.attributes.position, c = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) { const v = .55 + .45 * Math.min(1, p.getZ(i) * 1.6 + .5); c.set([v, v, v, 1 - Math.min(.8, -p.getY(i) * .16)], i * 4) }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4)); return g
}
/** A fern or bird's-nest plant: fronds that arch out of one root. */
function fern(seed, fronds, rows = 5) {
  const r = randomFrom(seed), list = []
  for (let i = 0; i < fronds; i++) {
    const yaw = i * 2.4 + r() * .4, long = .9 + r() * .5, lift = 1.25 - i / fronds * .8, g = new THREE.PlaneGeometry(.46, 1, 1, rows), p = g.attributes.position, n = g.attributes.normal
    for (let k = 0; k < p.count; k++) { const t = p.getY(k) + .5, a = p.getX(k), out = long * Math.cos(lift) * t + .25 * t * t, up = long * (Math.sin(lift) * t - .62 * t * t * t); p.setXYZ(k, Math.cos(yaw) * out - Math.sin(yaw) * a, up, Math.sin(yaw) * out + Math.cos(yaw) * a); n.setXYZ(k, Math.cos(yaw) * .4, .85, Math.sin(yaw) * .4) }
    list.push(g)
  }
  const g = mergeGeometries(list), p = g.attributes.position, c = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) { const d = Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) * 1.1), v = .38 + .62 * d; c.set([v, v, v, 1 - d * .7], i * 4) }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4)); return g
}

export function createBabylonPlants(scene, mats, clock, { garden, hall, palace, quality = 'balanced' }) {
  const low = quality === 'low' || quality === 0, high = quality === 'high', reach = low ? .45 : high ? 1.4 : .75
  const group = new THREE.Group(); group.name = 'Planting'; scene.add(group)
  const sets = [], r = randomFrom(4417)
  const lod = (g, levels, material, rows, options) => { if (rows.length) sets.push(scatterByDistance(g, levels.map(l => ({ ...l, within: l.within ? l.within * reach : undefined })), material, rows, options)) }
  const T = {
    fig: boughTexture({ seed: 21, hue: 86, sat: 34, light: 26, size: 23, narrow: .72, leaves: 210 }), plane: boughTexture({ seed: 22, hue: 80, sat: 36, light: 30, size: 20, narrow: .8, leaves: 270 }),
    pomegranate: boughTexture({ seed: 23, hue: 96, sat: 38, light: 30, size: 13, narrow: .4, leaves: 470, dots: 26, dot: (c, x, y, q) => { if (q() < .3) { c.fillStyle = `hsl(${8 + q() * 10} 62% ${34 + q() * 12}%)`; c.beginPath(); c.arc(x, y, 13, 0, TAU); c.fill(); c.fillStyle = 'rgba(255,190,140,.35)'; c.beginPath(); c.arc(x - 4, y - 5, 5, 0, TAU); c.fill() } else petals(5, 8, 7, w => `hsl(${8 + w() * 9} 88% ${46 + w() * 10}%)`, '#f2b13c')(c, x, y, q) } }),
    tamarisk: boughTexture({ seed: 24, hue: 92, sat: 16, light: 42, size: 9, narrow: .22, leaves: 780, dots: 70, dot: (c, x, y, q) => { for (let k = 0; k < 9; k++) { c.fillStyle = `hsl(${338 + q() * 12} 38% ${70 + q() * 12}%)`; c.beginPath(); c.arc(x + k * 2.2, y - k * 4.6, 3.6 - k * .25, 0, TAU); c.fill() } } }),
    almond: boughTexture({ seed: 25, hue: 88, sat: 34, light: 40, size: 9, narrow: .4, leaves: 60, dots: 230, dot: petals(5, 8, 6, q => `hsl(${342 + q() * 12} ${46 + q() * 22}% ${84 + q() * 9}%)`, '#b14a66') }),
    cypress: leafTexture({ hue: 98, saturation: 26, light: 22, seed: 13, size: 11, narrow: .24, count: 620 }), frond: palmFrondTexture(), dry: palmFrondTexture(true),
    vine: strandTexture(), roses: strandTexture(rose(338, 52)), whiteRoses: strandTexture(rose(28, 74), 92), roots: rootTexture(), fern: fernTexture(), grass: bladeTexture({ hue: 80, saturation: 38, light: 34, count: 110, seed: 8 }),
    beds: [clumpTexture(31, 26, rose(345, 46)), clumpTexture(32, 30, petals(6, 8, 5, q => `hsl(${228 + q() * 26} 52% ${50 + q() * 14}%)`, '#e8c24a')), clumpTexture(33, 24, petals(6, 10, 6, q => `hsl(48 ${20 + q() * 20}% ${88 + q() * 8}%)`, '#d9a53a')), clumpTexture(34, 34, petals(9, 7, 4, q => `hsl(${34 + q() * 10} 88% ${50 + q() * 10}%)`, '#8a4a14'))],
  }
  const leaf = (map, sway, through, boost = .26) => foliageMaterial(map, { sway, through, boost })
  const M = { fig: leaf(T.fig, .12, .7), plane: leaf(T.plane, .14, .8), pomegranate: leaf(T.pomegranate, .10, .85), tamarisk: leaf(T.tamarisk, .2, .9), almond: leaf(T.almond, .10, .95, .2), cypress: leaf(T.cypress, .05, .5), frond: leaf(T.frond, .16, .7, .1), dry: leaf(T.dry, .14, .25, .1), vine: leaf(T.vine, .14, .8, .2), roses: leaf(T.roses, .12, .8, .2), whiteRoses: leaf(T.whiteRoses, .12, .8, .2), fern: leaf(T.fern, .12, .9, .2), grass: leaf(T.grass, .16, .9), beds: T.beds.map(t => leaf(t, .12, .8)) }
  const room = { vine: indoors(leaf(T.vine, .05, 0, .2), clock), fern: indoors(leaf(T.fern, .04, 0, .2), clock), roots: indoors(leaf(T.roots, .03, 0, .12), clock) }

  // ---- trees
  const plan = gardenPlan(), tints = ['#ffffff', '#e6efd0', '#f4eed2', '#d6e3bf'], blossom = ['#ffffff', '#ffe9ec', '#fff6f2', '#ffdde4']
  const woody = (kind, seeds, shape, cards, material, stretch, tint = tints) => seeds.forEach((seed, j) => {
    const rows = plan[kind].filter((_, i) => i % seeds.length === j).map(([x, y, z, s, a]) => [x, y - .05, z, s, s * stretch, s, a]); if (!rows.length) return
    const t = leafTree(seed, shape, low ? Math.round(cards * .45) : cards)
    group.add(scatter(t.wood, mats.bark, rows, { name: `${kind}, trunks` })); lod(group, [...low ? [] : [{ geometry: t.leaves, within: 60 }], { geometry: fewerLeaves(t.leaves, 2, 1.28), within: 120 }, { geometry: fewerLeaves(t.leaves, 5, 1.85) }], material, rows, { name: `${kind}, crowns`, tints: tint })
  })
  woody('fig', [41, 44], 'broad', 380, M.fig, .92); woody('plane', [42], 'broad', 460, M.plane, 1.25); woody('pomegranate', [43, 46], 'broad', 260, M.pomegranate, .84); woody('tamarisk', [45], 'broad', 300, M.tamarisk, 1.15); woody('almond', [47, 48], 'broad', 300, M.almond, .86, blossom); woody('cypress', [49], 'cypress', 200, M.cypress, 1.1)

  const { palms, trees } = countryPlan(), row = ([x, y, z, s, a], i) => [x, y, z, s, s * (.9 + (i * 7 % 10) * .03), s, a, Math.sin(i * 5.1) * .06, Math.cos(i * 3.7) * .06]
  const date = plan.palm.concat(plan.young.map(([x, y, z, s, a]) => [x, y, z, s * .9, a]), palms).map(row)
  for (let k = 0; k < 4; k++) {
    const rows = date.filter((_, i) => i % 4 === k), seed = k * 7 + 5, fine = datePalm(seed), mid = datePalm(seed, 26, [7, 9], [2, 4]), far = datePalm(seed, 15, [4, 3], [2, 2]), near = rows.filter(([x, , z]) => Math.hypot(x, z) < 330)
    lod(group, [...low ? [] : [{ geometry: fine.crown, within: 48, most: 9 }], { geometry: mid.crown, within: 150 }, { geometry: far.crown }], M.frond, rows, { name: 'Palm crowns', tints: ['#ffffff', '#eef3d8', '#e4eac6'] })
    lod(group, [...low ? [] : [{ geometry: fine.trunk, within: 48, most: 9 }], { geometry: mid.trunk, within: 150 }, { geometry: far.trunk }], mats.bark, rows, { name: 'Palm trunks', shadow: false }); shade(group, palmShade(seed), near)
    lod(group, [...low ? [] : [{ geometry: fine.skirt, within: 48, most: 9 }], { geometry: mid.skirt, within: 100 }], M.dry, rows, { name: 'Dry fronds', shadow: false })
  }
  { const t = leafTree(71, 'broad', 150), rows = trees.map(([x, y, z, s, a]) => [x, y, z, s, s * .95, s, a]), stem = new THREE.CylinderGeometry(.16, .4, 3.6, 5, 1, true).translate(0, 1.4, 0); group.add(scatter(stem, mats.bark, rows, { name: 'Orchard trunks', shadow: false })); lod(group, [{ geometry: t.leaves, within: 90 }, { geometry: fewerLeaves(t.leaves, 4, 1.7) }], M.fig, rows, { name: 'Orchard crowns', tints }) }

  // ---- curtains over the edges
  const spill = { vine: [[], [], []], roses: [[]], whiteRoses: [[]] }
  for (const [x, y, z, yaw, room_, thick] of [...garden.drapes, ...palace.drapes]) {
    const wave = noise(x / 6 + z / 9 + 4, y / 7 + z / 5); if (r() > thick * (.8 + wave)) continue
    const drop = Math.min(room_ * .96, 1.4 + room_ * (.16 + 1.15 * wave * r() ** .6)) / 4.4, s = .9 + r() * .5, q = r(), kind = q < .74 ? 'vine' : q < .9 ? 'roses' : 'whiteRoses'
    const list = spill[kind]; list[Math.floor(r() * list.length)].push([x, y, z, s, Math.max(.3, drop), .9 + r() * .4, yaw])
  }
  for (const [kind, lists] of Object.entries(spill)) lists.forEach((rows, i) => { const seed = 61 + i * 3 + kind.length; lod(group, [...low ? [] : [{ geometry: curtain(seed, 9), within: 46 }], { geometry: curtain(seed, 5, 3), within: 130 }, { geometry: curtain(seed, 2, 2) }], M[kind], rows, { name: `Hanging ${kind}`, tints }) })

  // ---- low growth in the beds: ferns and grasses in the shade, drifts of flowers in the light
  const flowers = [[], [], [], []], green = [[], []], ferns = []
  for (const b of gardenBeds()) {
    const area = (b.x1 - b.x0) * (b.z1 - b.z0), many = Math.ceil(area * (low ? .5 : 1.5))
    for (let i = 0; i < many; i++) {
      const x = b.x0 + .45 + r() * (b.x1 - b.x0 - .9), z = b.z0 + .45 + r() * (b.z1 - b.z0 - .9), y = b.y + .52, drift = noise(x / 5.5 + b.y, z / 5.5 + 9), s = .75 + r() * .7
      if (drift > .54 || b.kind === 'flower' && r() < .72) flowers[Math.floor(noise(x / 13 + 3, z / 13 + b.y) * 11) % 4].push([x, y, z, s, s * (.8 + r() * .4), s, r() * TAU]); else if (r() < .55) green[i % 2].push([x, y, z, s * 1.15, s * .9, s * 1.15, r() * TAU]); else ferns.push([x, y, z, s * 1.2, s * 1.15, s * 1.2, r() * TAU])
    }
  }
  const clump = tuft(1.15, .95, 4, 11), sprig = tuft(1.15, .95, 2, 12)
  flowers.forEach((rows, i) => lod(group, [{ geometry: clump, within: 55 }, { geometry: sprig, within: 170 }], M.beds[i], rows, { name: 'Flowers', shadow: false }))
  green.forEach((rows, i) => lod(group, [{ geometry: i ? tuft(1.3, .9, 4, 13) : tuft(1.1, 1.3, 4, 14), within: 50 }, { geometry: tuft(1.4, 1, 2, 15), within: 130 }], M.grass, rows, { name: 'Greenery', shadow: false }))
  lod(group, [{ geometry: fern(3, 13), within: 34 }, { geometry: fern(3, 7, 2), within: 95 }], M.fern, ferns, { name: 'Ferns', shadow: false })

  // ---- inside the hall
  const cool = hall.group
  lod(cool, [{ geometry: curtain(81, 8), within: 60 }, { geometry: curtain(81, 4, 3) }], room.vine, hall.drapes.map(([x, y, z, yaw, d, s]) => [x, y, z, s, d / 4, 1, yaw]), { name: 'Curtains in the wells', shadow: false })
  lod(cool, [{ geometry: fern(5, 14), within: 40 }, { geometry: fern(5, 8, 3) }], room.fern, hall.ferns.map(([x, y, z, s, a]) => [x, y, z, s * 1.25, s * 1.25, s * 1.25, a]), { name: 'Ferns by the water', shadow: false })
  const root = mergeGeometries([0, 1.1, 2.2].map(a => { const g = new THREE.PlaneGeometry(1.1, 2.4, 1, 2).translate(0, -1.2, 0).rotateY(a), n = g.attributes.normal, c = new Float32Array(g.attributes.position.count * 4); for (let i = 0; i < n.count; i++) { n.setXYZ(i, 0, .3, .95); c.set([1, 1, 1, .9], i * 4) } g.setAttribute('color', new THREE.BufferAttribute(c, 4)); return g }))
  cool.add(scatter(root, room.roots, hall.roots.map(([x, y, z, s, l, a]) => [x, y, z, s, l, s, a]), { name: 'Hanging roots', shadow: false }))

  return { group, update(eye) { for (const s of sets) s.update(eye) }, dispose() { for (const t of Object.values(T).flat()) t.dispose() } }
}
