import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gizaNoise as noise } from './giza-layout.js'
import { Masonry, randomFrom } from './masonry.js'
import { crenellate, flutedColumn, roundTower, stonePlatform } from './town-kit.js'
import { bladeTexture, datePalm, foliageMaterial, leafTexture, leafTree, palmFrondTexture, rock, scatter, tuft } from './flora.js'
import { boxFronts, detailReach, fewerLeaves, scatterByDistance } from './detail.js'
import { litPane } from './pharos-tower.js'
import { createLamps } from './pharos-fire.js'
import { BRIDGES, CAUSEWAY, HALLS, HILL, MOLE, OBELISKS, PODIUM, QUAY, cityHouses, cityPlan, pharosTerrain } from './pharos-layout.js'

// Alexandria at nightfall: the reef the tower stands on, the arched causeway, the harbor front with
// its colonnade, straight lamplit streets, temples, and the hill of Pan.

const TAU = Math.PI * 2
const plain = g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n }
const merge = list => { const g = mergeGeometries(list.map(plain)); g.computeVertexNormals(); return g }

function land(material, xs, zs, name) {
  const w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, paved = x > QUAY.left + 1 && x < QUAY.right - 1 && z > QUAY.back && z < QUAY.front - 2
    const y = paved ? -2 : pharosTerrain(x, z), e = 2
    const slope = Math.hypot(pharosTerrain(x + e, z) - pharosTerrain(x - e, z), pharosTerrain(x, z + e) - pharosTerrain(x, z - e)) / (2 * e)
    position.set([x, y, z], i * 3)
    const city = z > 440, wet = 1 - THREE.MathUtils.smoothstep(y, 1.5, 4.6)
    const bare = Math.min(1, (city ? .1 : .22) + THREE.MathUtils.smoothstep(slope, .16, .5) + wet * .8)
    color.set([1, bare, Math.max(0, 1 - bare * 1.2) * (city ? .25 : .55 + .5 * noise(x / 50, z / 50))], i * 3)
    if (row && col) { const a = i - w - 1; if (Math.max(position[a * 3 + 1], position[(i - 1) * 3 + 1], position[(i - w) * 3 + 1], y) > -5) index.push(a, i - 1, i - w, i - 1, i, i - w) }
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material); mesh.castShadow = mesh.receiveShadow = true; mesh.name = name
  return mesh
}
const span = (a, b, step) => { const out = []; for (let v = a; v < b; v += step) out.push(v); out.push(b); return out }

export function createAlexandria(group, mats, { quality = 'balanced' } = {}) {
  const low = quality === 'low' || quality === 0, reach = detailReach(quality), byDistance = []
  const r = randomFrom(4177), put = (...a) => { const m = scatter(...a); group.add(m); return m }
  // levels: [geometry, how far it reaches on high], the last one without end unless it says so
  const near = (levels, material, rows, options) => { if (rows.length) byDistance.push(scatterByDistance(group, levels.map(([geometry, within]) => ({ geometry, within: within && within * reach })), material, rows, options)) }
  const walls = new Masonry(401), pale = new Masonry(402), floor = new Masonry(403)
  const cores = [], roofs = [], dark = [], trim = [], arches = [], lamps = [], glass = []
  const plan = cityPlan()

  // ---- ground: fine on the reef, coarser under the houses
  const k = low ? 1.8 : 1
  group.add(land(mats.reef, span(-240, 100, 2 * k), span(-150, 130, 2 * k), 'Pharos reef'), land(mats.reef, span(-760, -240, 5 * k), span(-190, 150, 5 * k), 'Pharos island'))
  group.add(land(mats.ground, span(-1500, -640, 40), span(440, 2000, 40), 'West shore'), land(mats.ground, span(-640, 400, 6 * k), span(440, 1100, 6 * k), 'City ground'))
  group.add(land(mats.ground, span(400, 860, 5 * k), span(130, 1100, 6 * k), 'Cape Lochias'), land(mats.ground, span(860, 2000, 40), span(440, 2000, 40), 'East shore'), land(mats.ground, span(-640, 860, 40), span(1100, 2000, 40), 'Inland'))

  // ---- quay with its colonnade
  cores.push(stonePlatform(walls, floor, { ...QUAY, bottom: -4, top: QUAY.top, course: .9, width: 2.2, slab: 3, sides: 'new' }))
  const stoa = [], gaps = x => (x > 236 && x < 364) || (x > -12 && x < 14) || (x > -130 && x < -104)
  for (let x = QUAY.left + 6; x < QUAY.right - 4; x += 4.4) {
    if (gaps(x)) continue
    stoa.push([x, QUAY.top, 503, 1, 1, 1])
    if (!gaps(x + 4.4)) {
      trim.push(new THREE.BoxGeometry(4.4, 1.1, 1.3).translate(x + 2.2, QUAY.top + 7.05, 503))
      roofs.push(new THREE.BoxGeometry(4.5, .3, 9).rotateX(.18).translate(x + 2.2, QUAY.top + 8.6, 507))
      const shop = r() < .4
      walls.wall({ x: x + 2.2, y: QUAY.top, z: 510.4, nx: 0, nz: -1, length: 4.4, height: 7.4, course: .92, width: 1.7, depth: .9, rough: .02, hole: y => shop && y < QUAY.top + 3.4 ? .95 : 0, sill: QUAY.top + 3.4 })
      if (shop) { glass.push([x + 2.2, QUAY.top, 510.7, 3.65]); trim.push(new THREE.BoxGeometry(2.6, .4, .5).translate(x + 2.2, QUAY.top + 3.6, 510.3)) }
      if (r() < .75) lamps.push([x + 2.2, QUAY.top + 4.9, 504.6, 2.6, r()])
    }
  }
  near([[flutedColumn(.5, 6.5, 11), 90], [flutedColumn(.5, 6.5, 11, false)]], mats.marble, stoa, { name: 'Harbor colonnade' })
  for (let x = QUAY.left + 8; x < QUAY.right; x += 17) lamps.push([x, QUAY.top + 2.3, 472.5, 3.2, r()])

  // ---- causeway: arches, parapets and two high bridges
  const { x: cx, half, from, to, top } = CAUSEWAY
  {
    let at = from
    for (const [a, b] of [...BRIDGES, [to, to]]) { cores.push(stonePlatform(walls, floor, { left: cx - half, right: cx + half, back: at, front: a, bottom: -4, top, course: 1, width: 2.3, slab: 2.6 })); at = b }
    for (const s of [-1, 1]) for (let z = from; z < to; z += 12) {
      const bridge = BRIDGES.some(([a, b]) => z + 6 > a && z + 6 < b)
      if (!bridge) { // blind arches with buttresses
        walls.wall({ x: cx + s * (half + 1), y: -4, z: z + 1.4, nx: s, nz: 0, length: 2.8, height: top + 3.2, course: 1, width: 1.3, depth: 1.6 })
        dark.push(new THREE.CylinderGeometry(3, 3, .3, 24, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(s > 0 ? Math.PI / 2 : Math.PI / 2).translate(cx + s * half, 1.2, z + 7.4))
      }
      walls.wall({ x: cx + s * half, y: top, z: z + 6, nx: s, nz: 0, length: 12, height: 1.1, course: 1.1, width: 2.2, depth: .6 })
      walls.wall({ x: cx + s * (half - .6), y: top, z: z + 6, nx: -s, nz: 0, length: 12, height: 1.1, course: 1.1, width: 2.2, depth: .6 })
      if (z % 24 < 12) lamps.push([cx + s * (half - .4), top + 2.6, z + 6, 2.8, .6])
    }
    for (const [a, b] of BRIDGES) {
      const s = new THREE.Shape([[a, -1], [a, top - .2], [b, top - .2], [b, -1]].map(p => new THREE.Vector2(...p))), mid = (a + b) / 2, h = new THREE.Path()
      h.moveTo(a + 1.5, -1).lineTo(b - 1.5, -1).lineTo(b - 1.5, -.2).absellipse(mid, -.2, (b - a) / 2 - 1.5, 5.7, 0, Math.PI, false).lineTo(a + 1.5, -1); s.holes.push(h)
      arches.push(new THREE.ExtrudeGeometry(s, { depth: half * 2, bevelEnabled: false, curveSegments: 28 }).rotateY(-Math.PI / 2).translate(cx + half, 0, 0))
      for (const e of [a, b]) cores.push(roundTower(walls, { x: cx - half - 2.4, y: -4, z: e, radius: 3.2, height: top + 9, course: .9, width: 1.2 }), roundTower(walls, { x: cx + half + 2.4, y: -4, z: e, radius: 3.2, height: top + 9, course: .9, width: 1.2 }))
    }
  }

  // ---- harbor mole and its little light
  {
    const { ax, az, bx, bz, half: w, top: t } = MOLE, dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), ux = dx / length, uz = dz / length
    for (const s of [-1, 1]) walls.wall({ x: (ax + bx) / 2 - uz * s * w, y: -4, z: (az + bz) / 2 + ux * s * w, nx: -uz * s, nz: ux * s, length, height: t + 4, course: 1, width: 2.4, depth: 1.4, rough: .16 })
    cores.push({ geometry: new THREE.BoxGeometry(length, t + 4, w * 2 - 2).rotateY(-Math.atan2(dz, dx)).translate((ax + bx) / 2, (t - 4) / 2 - .02, (az + bz) / 2) })
    cores.push(roundTower(walls, { x: bx, y: -4, z: bz, radius: 5.6, height: 22, course: .9, width: 1.3, batter: .03 }))
    lamps.push([bx, 21.5, bz, 9, .1])
    const heap = []
    for (let i = 0; i < 130; i++) { const u = r(), s = r() < .5 ? -1 : 1, q = .9 + r() * 1.8; heap.push([ax + dx * u - uz * s * (w + r() * 3.4), -.7 + r() * .8, az + dz * u + ux * s * (w + r() * 3.4), q * 1.3, q, q, r() * TAU, r(), r()]) }
    put(rock(90, 3), mats.crag, heap, { name: 'Mole boulders' })
  }

  // ---- temples and halls
  const pillars = {}
  for (const { x, z, w, d, h, y, columns: [nx, nz] } of HALLS) {
    for (let i = 0; i < 3; i++) stonePlatform(pale, pale, { left: x - w - 2 + i * .7, right: x + w + 2 - i * .7, back: z - d - 2 + i * .7, front: z + d + 2 - i * .7, bottom: i ? y - 2 + i * .6 : y - 9, top: y - 1.4 + i * .7, course: 1, width: 2.6, slab: 3 })
    const list = pillars[h] ??= []
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (!i || !j || i === nx - 1 || j === nz - 1) list.push([x - w + 1.3 + i * (2 * w - 2.6) / (nx - 1), y, z - d + 1.3 + j * (2 * d - 2.6) / (nz - 1), 1, 1, 1])
    for (const [a, b, len, off] of [[0, 1, w * 2, d], [0, -1, w * 2, d], [1, 0, d * 2, w], [-1, 0, d * 2, w]]) {
      pale.wall({ x: x + a * off, y: y + h, z: z + b * off, nx: a, nz: b, length: len, height: 2.3, course: 1.15, width: 4, depth: 1.4, rough: .012 })
      pale.wall({ x: x + a * (off + .6), y: y + h + 2.3, z: z + b * (off + .6), nx: a, nz: b, length: len + 1.2, height: .6, course: .6, width: 2.2, depth: 2.2, rough: .01 })
      pale.wall({ x: x + a * (off - 5), y, z: z + b * (off - 5), nx: a, nz: b, length: len - 10, height: h, course: 1.1, width: 2.4, depth: 1 })
    }
    const gable = new THREE.ExtrudeGeometry(new THREE.Shape([[-d - .4, 0], [d + .4, 0], [0, d * .3]].map(p => new THREE.Vector2(...p))), { depth: w * 2, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x - w, y + h + 2.9, z); trim.push(gable)
    const pitch = Math.atan2(d * .3, d + .4)
    for (const s of [-1, 1]) roofs.push(new THREE.BoxGeometry(w * 2 + 1.6, .35, (d + 1) / Math.cos(pitch)).rotateX(s * pitch).translate(x, y + h + 3.1 + d * .15, z + s * (d + .4) / 2))
    for (const s of [-1, 1]) { glass.push([x, y, z + s * (d - 4.9), h * .62]); for (const e of [-1, 1]) lamps.push([x + e * 4.4, y + 3.4, z + s * (d - 3.6), 5, .4], [x + e * (w - 4), y + h * .7, z + s * (d - 3), 3.4, .5]) }
    roofs.push(new THREE.BoxGeometry(w * 2, .4, d * 2).translate(x, y + h + .3, z))
  }
  for (const [h, rows] of Object.entries(pillars)) near([[flutedColumn(h * .082, +h, 14), 130], [flutedColumn(h * .082, +h, 14, false)]], mats.marble, rows, { name: 'Temple columns' })
  const doors = glass.map(([x, y, z, h]) => litPane(h * .52, h, .3, x, y + h / 2, z))
  for (const [x, z] of OBELISKS) {
    trim.push(new THREE.BoxGeometry(3.4, 2.4, 3.4).translate(x, QUAY.top + 1.2, z), new THREE.CylinderGeometry(1.02 * .68, 1.5 * .95, 18, 4, 1).rotateY(Math.PI / 4).translate(x, QUAY.top + 11.4, z))
    dark.push(new THREE.CylinderGeometry(0, .7, 1.5, 4, 1).rotateY(Math.PI / 4).translate(x, QUAY.top + 21.1, z))
  }
  // spiral road up the hill of Pan
  for (let i = 0; i < 90; i++) { const a = i / 90 * TAU * 2.6, q = HILL.radius * (1 - i / 90 * .72), x = HILL.x + Math.cos(a) * q, z = HILL.z + Math.sin(a) * q; if (i % 3 === 0) lamps.push([x, pharosTerrain(x, z) + 2.4, z, 2.4, .5]) }

  // ---- houses
  const kits = cityHouses().map(kit => ({ ...kit, rows: [] }))
  for (const h of plan.houses) {
    kits[h.kit].rows.push([h.x, h.y, h.z, h.s, h.tall, h.s, h.turn])
    if (r() < .34) lamps.push([h.x + Math.sin(h.turn) * 5.4 * h.s, h.y + 2.8, h.z + Math.cos(h.turn) * 5.4 * h.s, 1.9 + r(), r()])
  }
  const washes = ['#efe2cc', '#e4cfae', '#d9bd96', '#efe6d6', '#cfae88', '#d8cdbb']
  for (const [i, kit] of kits.entries()) {
    put(kit.wall, mats.plaster, kit.rows, { name: 'House walls', tints: washes.slice(i % 6).concat(washes) })
    put(kit.tile, mats.roof, kit.rows, { name: 'House roofs' }); near([[kit.trim, 170], [boxFronts(kit.trim, 2.5)]], mats.trim, kit.rows, { name: 'House trim', shadow: false })
    near([[kit.dark, 170], [boxFronts(kit.dark)]], mats.homes, kit.rows, { name: 'House windows', shadow: false }); near([[kit.wood, 170], [boxFronts(kit.wood)]], mats.shutter, kit.rows, { name: 'Shutters', shadow: false })
  }

  // ---- palms and trees
  const textures = [
    palmFrondTexture(), palmFrondTexture(true), leafTexture({ hue: 84, saturation: 24, light: 22, seed: 41, size: 9, narrow: .30, count: 620 }),
    leafTexture({ hue: 76, saturation: 16, light: 15, seed: 42, size: 8, narrow: .26, count: 700 }), bladeTexture({ hue: 62, saturation: 22, light: 30, count: 90, seed: 6 }),
  ]
  const leaves = textures.map((t, i) => foliageMaterial(t, { sway: [.42, .3, .15, .09, .16][i], boost: i < 2 ? .1 : .24 }))
  // full palms on the island, lighter ones across the water in the city
  const palms = (low ? [[3, 22, [7, 14]], [5, 22, [7, 14]]] : [[3, 44], [9, 40], [5, 27, [8, 18]], [8, 27, [8, 18]]]).map(args => ({ ...datePalm(...args), far: datePalm(args[0], args[1], [6, 6], [2, 3]), rows: [] })), half_ = palms.length / 2
  plan.palms.forEach(([x, y, z, s, a], i) => palms[(z > 440 ? half_ : 0) + i % half_].rows.push([x, y, z, s, s, s, a]))
  for (const p of palms) { near([[p.trunk, 90], [p.far.trunk]], mats.bark, p.rows, { name: 'Palm trunks' }); near([[p.crown, 110], [p.far.crown]], leaves[0], p.rows, { name: 'Palm crowns' }); near([[p.skirt, 90], [p.far.skirt]], leaves[1], p.rows, { name: 'Dry fronds', shadow: false }) }
  const kinds = [['broad', 2, 31], ['cypress', 3, 32], ['broad', 2, 33], ['pine', 3, 34]].map(([shape, leaf, seed]) => ({ ...leafTree(seed, shape, low ? 90 : 260), leaf, rows: [] }))
  plan.trees.forEach(([x, y, z, s, a], i) => kinds[i % 4].rows.push([x, y, z, s, s * (i % 4 === 1 ? 1.3 : 1), s, a]))
  for (const t of kinds) { put(t.wood, mats.bark, t.rows, { name: 'Tree trunks', shadow: false }); near([[t.leaves, 150], [fewerLeaves(t.leaves, low ? 2 : 3, low ? 1.35 : 1.6)]], leaves[t.leaf], t.rows, { name: 'Tree crowns', tints: ['#ffffff', '#dfe8c6', '#e6dcc0'] }) }

  // ---- the reef: torn rock standing out of the surf, scrub in the hollows
  const stones = [[], [], [], []], boulders = [[], []], scrub = []
  for (let i = 0, tries = 0; i < (low ? 220 : 760) && tries < 9000; tries++) {
    const x = 110 - r() * 520, z = (r() < .75 ? -1 : 1) * r() * 150, y = pharosTerrain(x, z)
    if (y > 4.8 || y < -3.4 || (Math.abs(x) < 56 && Math.abs(z) < 56)) continue
    const s = .9 + r() ** 3 * 6.5
    const list = s > 3.2 ? stones[i % 4] : boulders[i % 2]; i++
    list.push([x, Math.max(y, -1.6) - s * .28, z, s * (.8 + r() * .6), s * (.7 + r() * .9), s * (.8 + r() * .5), r() * TAU, (r() - .5) * .8, (r() - .5) * .8])
  }
  for (const [x, z, s] of [[96, -52, 9], [112, -34, 6], [84, -84, 7], [40, -98, 8], [-14, -112, 6.5], [-70, -128, 9], [-128, -120, 6], [100, 30, 5], [-180, -138, 8]]) for (let i = 0; i < 4; i++) { const q = s * (.4 + r() * .6); stones[i].push([x + (r() - .5) * s * 1.7, -1.6, z + (r() - .5) * s * 1.7, q, q * (.9 + r() * .7), q, r() * TAU, (r() - .5) * .6, (r() - .5) * .6]) }
  boulders.forEach((rows, i) => near([[jagged(81 + i, low ? 1 : 1.25), 70], [jagged(81 + i, .5)]], mats.crag, rows, { name: 'Reef boulders' }))
  stones.forEach((rows, i) => near([[jagged(71 + i, 2), 90], [jagged(71 + i, 1), 260], [jagged(71 + i, .75)]], mats.crag, rows, { name: 'Reef rocks' }))
  // grass and thistle gather in the hollows, thin out on the bare rock
  for (let i = 0, tries = 0; i < (low ? 900 : quality === 'high' ? 5200 : 3600) && tries < 60000; tries++) {
    const x = 60 - r() ** 1.3 * 660, z = (r() - .5) * 240, thick = noise(x / 19 + 6, z / 19) * .6 + noise(x / 6, z / 6 + 2) * .5
    if (thick < .52 || (Math.abs(x) < 54 && Math.abs(z) < 54)) continue
    const y = pharosTerrain(x, z), s = .35 + r() * 1.1 * thick
    if (y > 3.6) { scrub.push([x, y - .12, z, s * (1 + r() * .6), s * (.7 + r() * .8), s * (1 + r() * .6), r() * TAU]); i++ }
  }
  put(tuft(1.7, 1.1, 5, 7), leaves[4], scrub, { name: 'Scrub', shadow: false, tints: ['#8f8a6a', '#6f7a4c', '#a39466', '#59663c'] })

  // ---- jetty on the harbor side of the tower
  cores.push(stonePlatform(walls, floor, { left: -14, right: -2, back: 50, front: 92, bottom: -4, top: 2.6, course: .8, width: 1.8, slab: 2 }))
  for (const z of [62, 76, 90]) for (const x of [-13, -3]) { lamps.push([x, 5.1, z, 3, .5]); trim.push(new THREE.CylinderGeometry(.12, .16, 2.4, 8).translate(x, 3.8, z)) }

  const add = (geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m) }
  add(merge(cores.map(c => c.geometry)), mats.core, 'Harbor cores'); add(merge(roofs), mats.roof, 'Hall roofs'); add(merge(dark), mats.dark, 'Shadows', false)
  add(merge(trim), mats.towerTrim, 'Harbor trim'); add(merge(arches), mats.masonry, 'Causeway arches'); add(merge(doors), mats.lit, 'Temple doors', false)
  group.add(walls.mesh(mats.wallBlocks, { name: 'Harbor walls' }), pale.mesh(mats.marbleBlocks, { name: 'Temple stonework' }), floor.mesh(mats.paving, { name: 'Harbor paving', shadow: false }))
  const lights = createLamps(lamps); group.add(lights.mesh)

  return { lights, update(time, camera) { lights.update(time); for (const set of byDistance) set.update(camera.position) }, dispose() { for (const t of textures) t.dispose() } }
}

/** Weather-torn limestone: sheared like rock(), then bitten into sharp ridges and layers. */
export function jagged(seed, detail) {
  const r = randomFrom(seed), g = new THREE.IcosahedronGeometry(1, Math.round(detail * 4)), p = g.attributes.position, v = new THREE.Vector3()
  const cuts = Array.from({ length: 15 }, () => [new THREE.Vector3(r() - .5, (r() - .5) * .7, r() - .5).normalize(), .5 + r() * .34])
  const off = r() * 40, ridged = (a, b) => 1 - Math.abs(noise(a, b) * 2 - 1)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const [n, d] of cuts) { const over = v.dot(n) - d; if (over > 0) v.addScaledVector(n, -over * .92) }
    const side = (a, b, s) => ridged(a * s + off, b * s + off)
    const bite = (side(v.x + v.z * .6, v.y * 1.6 - v.z * .3, 2.6) ** 2 * .5 + side(v.z - v.x * .5, v.y * 2 + v.x * .4, 5.5) ** 2 * .28 + side(v.x - v.y, v.z + v.y * 1.3, 12) * .11)
    const layer = Math.sin((v.y + v.x * .25) * 17 + off) * .018
    v.multiplyScalar(.74 + bite * .42 + layer)
    p.setXYZ(i, v.x, v.y * .95, v.z)
  }
  g.computeVertexNormals()
  return g
}
