import * as THREE from 'three'
import { Masonry } from './masonry.js'
import { flutedColumn, stonePlatform } from './town-kit.js'
import { coarser } from './detail.js'
import { createFlame, createSmoke } from './pharos-fire.js'
import { HARBOR, TRIPODS } from './rhodes-layout.js'
import { V, Yard, box, lathe, loadFigures, merge, mergeGeometries as mergeAll, sunburst, tripod, tube } from './rhodes-kit.js'
import { squareTower } from './rhodes-walls.js'

// Helios in bronze, one foot on each mole: the moles and their towers, the marble plinths with bronze reliefs
// and the city's dedication, the tripods that burn before him, and the chain that closes the harbor at night.

/** Middle of the fire in his torch. */
export const BEACON = V(9.48, 80.2, -6.5)

// the epigram that was cut into the real one's base (Anthologia Palatina 6.171)
const LINES = ['ΑΥΤΩ ΣΟΙ ΠΡΟΣ ΟΛΥΜΠΟΝ ΕΜΑΚΥΝΑΝΤΟ', 'ΚΟΛΟΣΣΟΝ ΤΟΝΔΕ ΡΟΔΟΥ ΝΑΕΤΑΙ', 'ΔΩΡΙΔΟΣ ΑΕΛΙΕ']
function inscription() {
  const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 400
  const c = canvas.getContext('2d'); c.clearRect(0, 0, 2048, 400); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 92px Georgia, "Times New Roman", serif'
  LINES.forEach((line, i) => { const y = 70 + i * 130, letters = [...line], step = 60, x0 = 1024 - (letters.length - 1) * step / 2; letters.forEach((ch, k) => { c.fillStyle = 'rgba(255,248,230,.55)'; c.fillText(ch, x0 + k * step + 2, y + 3, 60); c.fillStyle = 'rgba(66,32,18,.92)'; c.fillText(ch, x0 + k * step, y, 60) }) })
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
}

export function createColossus(parent, mats, quality) {
  const yard = new Yard(parent, 'Colossus of Rhodes', quality), { low } = yard, { mole, plinth, arm } = HARBOR
  const rough = new Masonry(41, yard.low ? 1.6 : 1), marble = new Masonry(42), floor = new Masonry(43, yard.low ? 1.6 : 1), towers = { core: [], tile: [], detail: [] }
  const carved = yard.of(mats.carved), gilt = yard.of(mats.gilt), bronze = yard.of(mats.leaves), core = yard.of(mats.cityCore), letters = [], friezes = [], suns = []

  for (const s of [-1, 1]) {
    const span = (a, b) => s < 0 ? { left: -b, right: -a } : { left: a, right: b }
    core.push(stonePlatform(rough, floor, { ...span(mole.from, mole.to), back: mole.back, front: mole.front, bottom: -3, top: mole.top, course: .9, width: 2, slab: 2 }).geometry, stonePlatform(rough, floor, { ...span(arm.from, arm.to), back: arm.back, front: arm.front, bottom: -3, top: arm.top, course: .95, width: 2.2, slab: 2.3 }).geometry)
    // the plinth: three steps, a moulded foot, marble faces with corner pilasters, a deep cornice
    const mid = (plinth.from + plinth.to) / 2, half = (plinth.to - plinth.from) / 2, H = plinth.half, high = plinth.top - mole.top
    for (let i = 0; i < 3; i++) { const o = (3 - i) * .9; for (const [nx, nz, length, off] of [[0, -1, half * 2 + o, H + o], [0, 1, half * 2 + o, H + o], [s, 0, H * 2 + o * 2, half + o]]) marble.wall({ x: s * (mid + (nx ? 0 : o / 2)) + nx * off, y: mole.top + i * .3 - (i ? 0 : .3), z: nz * off, nx, nz, length, height: i ? .3 : .6, course: 1, width: 2.4, depth: 1.8, rough: .01 }) }
    core.push(stonePlatform(marble, floor, { ...span(plinth.from, plinth.to), back: -H, front: H, bottom: mole.top - .6, top: plinth.top, course: 1.15, width: 2.7, slab: 1.9 }).geometry)
    for (const [y, h, o] of [[mole.top + .75, .7, .28], [mole.top + 1.25, .25, .42], [plinth.top - 1.55, .22, .16], [plinth.top - .85, .5, .42], [plinth.top - .40, .44, .72]]) carved.push(box(half * 2 + o * 2, h, H * 2 + o * 2, s * mid, y, 0))
    gilt.push(box(half * 2 + 1.0, .10, H * 2 + 1.0, s * mid, plinth.top - .58, 0))
    const y0 = mole.top + 1.4, y1 = plinth.top - 1.7, my = (y0 + y1) / 2
    for (const [nx, nz, wide, off] of [[0, -1, half * 2, H], [-s, 0, H * 2, half], [s, 0, H * 2, half]]) {
      const at = (u, y, o) => [s * mid + nx * (off + o) + nz * u, y, nz * (off + o) - nx * u], yaw = Math.atan2(nx, nz)
      for (const e of [-1, 1]) carved.push(box(1.1, y1 - y0 + .4, .3, ...at(e * (wide / 2 - .55), my, .08), yaw))
      // bronze relief of a battle in a frame, a sun at each end
      bronze.push(box(wide - 3, .22, .32, ...at(0, y1 - .15, .10), yaw), box(wide - 3, .22, .32, ...at(0, y0 + 1.75, .10), yaw)); for (const e of [-1, 1]) bronze.push(box(.22, y1 - y0 - 1.7, .32, ...at(e * (wide / 2 - 1.6), (y1 + y0 + 1.6) / 2, .10), yaw))
      yard.of(mats.bowl).push(box(wide - 3.2, y1 - y0 - 1.75, .1, ...at(0, (y1 + y0 + 1.6) / 2, .02), yaw))
      const k = (wide - 3.6) / 2 / 4.18; for (const e of [-1, 1]) friezes.push([...at(e * (wide - 3.6) / 4 - 1.99 * k, y0 + 1.92, .02), k, Math.min(k * 1.05, 2.05), 1.9, yaw])
      if (nz || nx === s) letters.push(new THREE.PlaneGeometry(7.4, 1.445).rotateY(yaw).translate(...at(0, y0 + .80, .05)))
      for (const e of [-1, 1]) suns.push([...at(e * (wide / 2 - 2.6), y0 + .85, .06), .62, .62, .62, yaw])
    }
    // stairs up the back between two cheeks
    for (let i = 0; i < 26; i++) for (let x = 15.5; x < 20.4; x += 2.5) floor.block(s * (x + 1.25), mole.top + (i + .5) * 7 / 26 - .4, H + (26 - i) * .5 - .27, 0, 1, 2.48, 7 / 26 + .8, .56)
    for (const x of [15.1, 20.9]) for (const f of [-1, 1]) for (let i = 0; i < 9; i++) { const z = H + .7 + i * 1.44, h = 7.6 - i * .78; marble.block(s * x, mole.top + h / 2, z, f, 0, 1.45, h, .4) }
    // parapet and buttresses towards the sea
    for (const f of [-1, 1]) rough.wall({ x: s * 60, y: mole.top, z: mole.back + (f < 0 ? 0 : .8), nx: 0, nz: f, length: 64, height: 1.1, course: 1.1, width: 2, depth: .5 })
    for (let x = 34; x < 80; x += 11) for (const [z, nz] of [[mole.back, -1], [mole.front, 1]]) rough.wall({ x: s * x, y: -3, z: z + nz * 1.2, nx: 0, nz, length: 3, height: 6, batter: .1, course: .9, width: 1.4, depth: 2.4 })
    squareTower(rough, towers, { x: s * 80, y: mole.top, z: 2, half: 5.4, height: 21, roofed: true, foot: 1 })
    // mooring posts and the ring the chain hangs from
    for (let x = 34; x < 90; x += 7) bronze.push(lathe([[0, 0], [.42, 0], [.34, .2], [.26, .7], [.46, .95], [.4, 1.15], [0, 1.2]], 12).translate(s * x, mole.top, mole.front - 1))
    bronze.push(lathe([[0, 0], [.9, 0], [.7, .3], [.5, 1.5], [.8, 1.9], [.6, 2.2], [0, 2.3]], 18).translate(s * 12.2, mole.top, mole.back + 1.4), new THREE.TorusGeometry(.6, .12, 8, 20).rotateY(Math.PI / 2).translate(s * 11.2, mole.top + 1.1, mole.back + 1.4))
  }
  // ---- the chain: held up at both ends, under water where ships pass
  const links = [], line = new THREE.CatmullRomCurve3([[-11.2, 5], [-9.4, 2.4], [-7.4, .3], [-4.5, -1.6], [0, -2.4], [4.5, -1.6], [7.4, .3], [9.4, 2.4], [11.2, 5]].map(([x, y]) => V(x, y, mole.back + 1.4))), count = 46
  for (let i = 0; i <= count; i++) { const p = line.getPoint(i / count), t = line.getTangent(i / count); links.push([p.x, p.y, p.z, 1, 1, 1, 0, i % 2 ? Math.PI / 2 : 0, 0, Math.atan2(t.y, t.x)]) }
  const link = new THREE.TorusGeometry(.26, .075, 6, 14).scale(1.45, .8, 1), shapes = links.map(([x, y, z, , , , , flip, , tilt]) => link.clone().rotateX(flip).rotateZ(tilt).translate(x, y, z)); yard.put(merge(shapes), mats.leaves, 'Harbor chain')

  // ---- fires on tripods
  const flames = [], coals = []
  for (const [i, [x, y, z]] of TRIPODS.entries()) {
    yard.of(mats.bowl).push(tripod(y - mole.top, .95).rotateY(i).translate(x, mole.top, z))
    for (let k = 0; k < 9; k++) coals.push(new THREE.DodecahedronGeometry(.24).translate(x + Math.cos(k * 2.4) * .5 * Math.sqrt(k / 9), y - .05, z + Math.sin(k * 2.4) * .5 * Math.sqrt(k / 9)))
    flames.push(createFlame(V(x, y + .02, z), .6, 2.6, { steps: low ? 10 : 14 }))
  }
  flames.push(createFlame(BEACON.clone().add(V(0, -.4, 0)), 4.4, 19, { steps: low ? 16 : 26 })); coals.push(new THREE.CylinderGeometry(4, 3.4, .5, 20).translate(BEACON.x, BEACON.y - .7, BEACON.z))
  for (const f of flames) yard.group.add(f.mesh)
  yard.put(merge(coals), new THREE.MeshStandardMaterial({ color: '#2a1710', emissive: '#ff5a14', emissiveIntensity: 2.4, roughness: 1 }), 'Embers', false)
  const smoke = createSmoke(BEACON.clone().add(V(0, 7, 0)), low ? 12 : 26); smoke.uniforms.uLit.value.setRGB(.62, .46, .34); smoke.uniforms.uAir.value.setRGB(.40, .41, .44); yard.group.add(smoke.mesh)

  // ---- votive columns: a stag and a doe, the beasts of Rhodes, and two suns
  const posts = [-62, -44, 44, 62].map(x => [x, mole.top + 1.6, 9]), tall = 14.2
  yard.many(flutedColumn(1.0, tall, 20, !low), mats.carved, posts.map(p => [...p, 1, 1, 1]), 'Votive columns')
  for (const [x, , z] of posts) carved.push(box(3.2, .8, 3.2, x, mole.top + .4, z), box(2.6, .8, 2.6, x, mole.top + 1.2, z), box(2.9, .7, 2.9, x, mole.top + 1.6 + tall + .3, z))
  const top = mole.top + 1.6 + tall + .65; for (const x of [-62, 62]) gilt.push(sunburst(1.9, 20).translate(x, top + 2.6, 9), tube([[x, top, 9], [x, top + 1.8, 9]], .18, 4, 8))

  const paper = inscription(), ink = new THREE.MeshStandardMaterial({ map: paper, transparent: true, roughness: .9, polygonOffset: true, polygonOffsetFactor: -2 }); ink.addEventListener('dispose', () => paper.dispose())
  const mesh = new THREE.Mesh(mergeUv(letters), ink); mesh.name = 'Dedication'; mesh.receiveShadow = true; mesh.userData.skipGtao = true; yard.group.add(mesh)
  yard.many(sunburst(1, 14), mats.gilt, suns, 'Plinth suns', false)
  if (towers.tile.length) yard.put(merge(towers.tile), mats.roof, 'Tower roofs'); core.push(...towers.core); yard.put(mergeAll(towers.detail), mats.detail, 'Tower windows', false)
  yard.masonry(rough, mats.pier, 'Moles'); yard.masonry(marble, mats.marble, 'Plinths'); yard.masonry(floor, mats.paving, 'Mole paving', false); yard.finish()

  const ready = Promise.all([loadFigures('rhodes'), loadFigures('mausoleum'), loadFigures('artemis')]).then(([his, theirs, beasts]) => {
    for (const name of ['colossus_cloth', 'colossus_gold']) hitch(his[name])
    for (const name of ['colossus_bronze', 'colossus_cloth']) {   // the torch stands in the light of its own fire
      const { position, color } = his[name].attributes, p = V(0, 0, 0)
      for (let i = 0; i < position.count; i++) { p.fromBufferAttribute(position, i); const near = 1 - Math.min(1, Math.max(0, (p.distanceTo(BEACON) - 14) / 5)); if (near > 0) color.setX(i, Math.max(color.getX(i), near)) }
    }
    const one = [[0, 0, 0, 1, 1, 1]], figure = (name, material, cells) => yard.near([[his[name], 150], [coarser(his[name], low ? Math.round(cells * .6) : cells)]], material, one, 'Helios')
    figure('colossus_bronze', mats.bronze, 230); figure('colossus_hair', mats.curls, 60); figure('colossus_cloth', mats.cloak, 200); figure('colossus_gold', mats.rays, 260)
    yard.figures(theirs.frieze, mats.curls, friezes, 'Relief panels', { within: 70, cells: low ? 50 : 90, shadow: false })
    yard.figures(beasts.stag, mats.curls, [[-44, top, 9, 1.5, 1.5, 1.5, Math.PI]], 'Bronze stag', { within: 60 }); yard.figures(beasts.doe, mats.curls, [[44, top, 9, 1.75, 1.75, 1.75, Math.PI]], 'Bronze doe', { within: 60 })
  })
  return { yard, ready, update(time, eye, pixels) { flames.forEach((f, i) => { f.update(time); f.mesh.visible = i === 4 || eye.z < 150 && Math.hypot(eye.x, eye.z) < 260 }); smoke.update(time); smoke.uniforms.uScale.value = pixels; yard.update(eye) } }
}
/** Gathers the cloak up behind him to the hem of his kilt, so that the way between his legs stays open. rhodes-body.js knows it like this. */
function hitch(g) {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = Math.max(0, Math.min(1, (p.getZ(i) - 5.5) / 2)); if (y < 44) p.setY(i, y + t * t * (3 - 2 * t) * (44 - y) * .42) }
}
/** Planes side by side, keeping what is needed to map a picture onto them. */
function mergeUv(list) {
  const pos = [], nor = [], uv = []; for (const g of list) { const n = g.toNonIndexed(); pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); uv.push(...n.attributes.uv.array) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g
}
