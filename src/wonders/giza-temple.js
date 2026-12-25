import * as THREE from 'three'
import { Masonry } from './masonry.js'
import { scatter } from './flora.js'
import { coarser, scatterByDistance } from './detail.js'
import { createFlame } from './pharos-fire.js'
import { Heap, boxWalls, carvedTower, cavetto, papyrusColumn, paving } from './giza-parts.js'
import { AVENUE, COLOSSI, COLOSSUS, LAMPS, OBELISKS, PYLONS, QUAY, SPHINX, TEMPLE_COLUMNS, TERRACE, causewayTop } from './giza-layout.js'
import { wingedSun } from './giza-gallery.js'

// The king's temple before the pyramid, its gate with seated colossi, the avenue of sphinxes and the quay.

/** A flat picture cut from the relief sheet, at true scale. */
function relief(w, h, nx, nz, x, y, z, tile, u0 = 0, v0 = .06) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, u0 + uv.getX(i) * w / tile, v0 + uv.getY(i) * h / tile)
  return g.rotateY(Math.atan2(nx, nz)).translate(x, y, z)
}

export function createTemple(group, mats, { low = false, reach = 1 } = {}) {
  const pale = new Masonry(77), floor = new Masonry(78), heap = new Heap(), T = TERRACE, F = T.top
  // ---- terrace and halls
  boxWalls(pale, { x: 144, z: 0, w: 60, d: 72, y: -1.6, height: 4.2, course: 1.05, width: 2.2, rough: .07, batter: .02 })
  paving(floor, { x0: T.left, x1: T.right, z0: T.back, z1: T.front, top: () => F + .02 })
  for (const s of [-1, 1]) {
    pale.wall({ x: 144, y: F, z: s * 34.6, nx: 0, nz: s, length: 56, height: 8.4, course: .95, depth: 1.6, batter: .03, ruin: u => 7.4 + Math.sin(u * .31 + s) * 1.3 - Math.max(0, -u - 8) * .22 })
    pale.wall({ x: 144, y: F, z: s * 32.8, nx: 0, nz: -s, length: 56, height: 8.4, course: .95, depth: 1.6, batter: .03, ruin: u => 7.2 + Math.sin(-u * .31 + s) * 1.3 - Math.max(0, u - 8) * .22 })
    // pictures on the halls' inner walls
    heap.add(mats.carved, relief(46, 4.6, 0, -s, 142, F + 3.1, s * 32.2, 13, s * .3))
    heap.box(mats.temple, 47, .3, .3, 142, F + .75, s * 32.25).box(mats.lapisAccent, 47, .22, .14, 142, F + 5.6, s * 32.2)
  }
  const tall = papyrusColumn(1.15, 12.3, 40), plain = papyrusColumn(1.15, 12.3, 16), spots = TEMPLE_COLUMNS.map(([x, z], i) => [x, F, z, 1, 1, 1, i * 1.3])
  const columns = scatterByDistance(group, [{ geometry: tall, within: 130 * reach }, { geometry: plain }], mats.painted, spots, { name: 'Temple columns' })
  for (const [x, z] of TEMPLE_COLUMNS) heap.box(mats.temple, 2.5, .8, 2.5, x, 15.2, z)
  for (const z of [-24, -12, 12, 24]) { heap.add(mats.carved, carvedTower(41, 2.1, 41, 2.1, 1.9, 8).translate(144.75, 15.55, z)); heap.box(mats.lapisAccent, 41.1, .2, 2.2, 144.75, 17.5, z) }
  for (const z of [-18, 18]) for (let i = 0; i < 9; i++) if (!(z > 0 && (i === 2 || i === 3)) && !(z < 0 && i === 7)) heap.box(mats.temple, 4.9, .75, 14.4, 125.2 + i * 4.95, 17.75 + (i % 3) * .03, z)
  for (const s of [-1, 1]) heap.add(mats.temple, cavetto(43, 1.4, .5, 1).translate(144.75, 17.4, s * 25))
  // offering stands and an altar in the open middle
  for (const x of [122, 134.5, 147, 159.5]) for (const s of [-1, 1]) heap.add(mats.granite, new THREE.CylinderGeometry(.5, .28, 1.5, 16).translate(x, F + .75, s * 7.6)).add(mats.bronze, new THREE.CylinderGeometry(.7, .42, .2, 18).translate(x, F + 1.6, s * 7.6))

  // ---- gates
  PYLONS.forEach((p, k) => {
    const topX = p.w * .7, topZ = p.d * .84
    for (const s of [-1, 1]) {
      heap.add(mats.carved, carvedTower(p.w, p.d, topX, topZ, p.h).translate(p.x, p.y, s * p.z)); heap.box(mats.granite, p.w + .5, 1.1, p.d + .5, p.x, p.y + .4, s * p.z)
      heap.add(mats.temple, cavetto(topX, topZ, 1.25, 1.9).translate(p.x, p.y + p.h + .15, s * p.z), new THREE.CylinderGeometry(.32, .32, topZ + .5, 10).rotateX(Math.PI / 2).translate(p.x + topX / 2 + .05, p.y + p.h, s * p.z), new THREE.CylinderGeometry(.32, .32, topZ + .5, 10).rotateX(Math.PI / 2).translate(p.x - topX / 2 - .05, p.y + p.h, s * p.z))
      for (const e of [-1, 1]) heap.pole(mats.temple, [p.x + p.w / 2, p.y + .9, s * p.z + e * p.d / 2], [p.x + topX / 2, p.y + p.h, s * p.z + e * topZ / 2], .3, .3, 8)
      for (const off of [-.24, .24]) {
        // masts stand in slots down the front, held by bronze clamps
        const X = p.x + p.w / 2 + .5, Z = s * p.z + off * p.d; heap.pole(mats.cedarWood, [X, p.y - .4, Z], [X, p.y + p.h * 1.32, Z], .25, .12, 10).box(mats.bronze, 1.4, .3, .8, X - .3, p.y + p.h * .42, Z).add(mats.electrumGold, new THREE.ConeGeometry(.16, .8, 8).translate(X, p.y + p.h * 1.32 + .3, Z))
        const flag = new THREE.PlaneGeometry(5.4, 1.3, 14, 3), q = flag.attributes.position
        for (let i = 0; i < q.count; i++) { const t = .5 - q.getX(i) / 5.4; q.setZ(i, Math.sin(t * 7 + off * 9) * .4 * t); q.setY(i, q.getY(i) * (1 - t * .55) - t * t * .9) }
        flag.computeVertexNormals(); heap.add(off < 0 ? mats.sailMats[0] : mats.sailMats[1], flag.rotateY(Math.PI / 2).translate(X, p.y + p.h * 1.24, Z + 2.8))
      }
    }
    if (p.lintel) { heap.add(mats.carved, carvedTower(7, 17.6, 6.6, 17.6, 3.6, 9).translate(p.x, p.lintel, 0)); heap.add(mats.temple, cavetto(6.6, 17.8, .9, 1.4).translate(p.x, p.lintel + 3.6, 0)); for (const s of [-1, 1]) heap.add(mats.electrumGold, wingedSun(9).rotateY(s < 0 ? Math.PI : 0).translate(p.x + s * 3.55, p.lintel + 1.9, 0)) }
  })
  for (const [x, z, h, w] of OBELISKS) {
    const y = x > 300 ? QUAY.top : 1.4, tip = new THREE.ConeGeometry(w * .33 * Math.SQRT2, h * .08, 4).toNonIndexed().rotateY(Math.PI / 4); tip.computeVertexNormals()
    heap.add(mats.carvedGranite, carvedTower(w, w, w * .66, w * .66, h * .92, 9).translate(x, y + 1, z)).add(mats.electrumGold, tip.translate(x, y + 1 + h * .96, z)).box(mats.granite, w * 1.7, 2.4, w * 1.7, x, y - .15, z).box(mats.granite, w * 1.3, .4, w * 1.3, x, y + 1.1, z)
  }

  // ---- causeway and quay
  paving(floor, { x0: 174, x1: 324, z0: -12, z1: 12, size: 2.2, top: causewayTop })
  for (const s of [-1, 1]) for (let i = 0; i < 25; i++) {
    const x = 177 + i * 6
    pale.wall({ x, y: causewayTop(x) - 3, z: s * 12.2, nx: 0, nz: s, length: 6, height: 4.3 + ((i * 7) % 5) * .08, course: .8, width: 1.7, depth: 1.5 })
    pale.wall({ x, y: causewayTop(x) - .2, z: s * 11, nx: 0, nz: -s, length: 6, height: 1.5, course: .75, width: 1.7, depth: .5 })
  }
  paving(floor, { x0: QUAY.left, x1: QUAY.right, z0: QUAY.back, z1: QUAY.front, size: 3, top: () => QUAY.top })
  pale.wall({ x: 362.2, y: -6.2, z: 49, nx: 1, nz: 0, length: 254, height: 4.5, course: 1.1, width: 2.4, depth: 1.6, rough: .1 })
  for (const s of [-1, 1]) pale.wall({ x: 343, y: -6.2, z: 49 + s * 127, nx: 0, nz: s, length: 38, height: 4.5, course: 1.1, width: 2.4, depth: 1.6 })
  // water stairs along the quay's edge, mooring stones
  for (const z of [-58, -26, 26, 68, 118, 158]) { for (let k = 0; k < 5; k++) heap.box(mats.temple, 1, .5, 7, 363.2 + k * .9, QUAY.top - .5 - k * .45, z); for (const s of [-1, 1]) heap.add(mats.granite, new THREE.CylinderGeometry(.28, .36, 1.1, 12).translate(360.8, QUAY.top + .5, z + s * 6), new THREE.SphereGeometry(.4, 12, 8).scale(1, .6, 1).translate(360.8, QUAY.top + 1.1, z + s * 6)) }
  // plinths of colossi and avenue
  for (const [x, z] of COLOSSI) { heap.add(mats.carvedGranite, carvedTower(COLOSSUS.halfX * 2, COLOSSUS.halfZ * 2, COLOSSUS.halfX * 2 - .3, COLOSSUS.halfZ * 2 - .3, COLOSSUS.base + 1, 6).translate(x, -1, z)) }
  const plinth = carvedTower(2.0, 3.5, 1.8, 3.3, 1.7, 5); group.add(scatter(plinth, mats.carved, AVENUE.flatMap(x => [-1, 1].map(s => [x, causewayTop(x) - .06, s * 9.7, 1, 1, 1])), { name: 'Avenue plinths' }))

  // ---- fire bowls
  const pedestal = carvedTower(1.4, 1.4, 1.05, 1.05, 1.6, 5), bowl = new THREE.LatheGeometry([[.05, 0], [.3, .05], [.7, .3], [1.0, .75], [1.12, 1.05], [1.0, 1.06], [.6, .8], [0, .75]].map(p => new THREE.Vector2(...p)), 24), flames = []
  LAMPS.forEach(([x, z]) => {
    const y = z > 100 ? SPHINX.top : x > 330 ? QUAY.top : causewayTop(x)
    heap.add(mats.temple, pedestal.clone().translate(x, y, z)).add(mats.bronze, bowl.clone().translate(x, y + 1.55, z))
    const flame = createFlame(new THREE.Vector3(x, y + 2.35, z), .75, 2.5, { steps: low ? 8 : 12 }); flame.mesh.name = 'Fire bowl'; group.add(flame.mesh); flames.push({ flame, x, z })
  })
  heap.flush(group, 'Temple and gates'); group.add(pale.mesh(mats.pale, { name: 'Temple and quay walls' }), floor.mesh(mats.paving, { name: 'Paving', shadow: false }))

  const far = [columns]
  return {
    update(time, eye) {
      for (const f of far) f.update(eye)
      for (const { flame, x, z } of flames) { flame.mesh.visible = Math.hypot(eye.x - x, eye.z - z) < 240; if (flame.mesh.visible) flame.update(time) }
    },
    settle({ pharaoh, sphinx }) {
      const king = coarser(pharaoh, 40), beast = coarser(sphinx, 44), distant = coarser(sphinx, 20), S = COLOSSUS.scale, m4 = new THREE.Matrix4()
      const kings = COLOSSI.map(([x, z], i) => m4.clone().makeRotationY(Math.PI / 2).scale(new THREE.Vector3(S, S, S)).setPosition(x + 2.16, COLOSSUS.base - .02, z))
      far.push(scatterByDistance(group, [{ geometry: pharaoh, within: 95 * reach }, { geometry: king }], mats.statue, kings, { name: 'Seated kings' }))
      far.push(scatterByDistance(group, [{ geometry: sphinx, within: 20 * reach, most: 6 }, { geometry: beast, within: 100 * reach }, { geometry: distant }], mats.statue, AVENUE.flatMap(x => [-1, 1].map(s => [x, causewayTop(x) + 1.6, s * 9.7, .8, .8, .8, s > 0 ? Math.PI : 0])), { name: 'Avenue sphinxes' }))
    },
  }
}
