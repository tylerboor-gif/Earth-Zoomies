import * as THREE from 'three'
import { coarser, scatterByDistance } from './detail.js'
import { createFlame } from './pharos-fire.js'
import { createChamber } from './giza-chamber.js'
import { HEART_CUTS, createGallery, createPortal, openings } from './giza-gallery.js'
import { FIRES, GUARDS, INSIDE, roomAt } from './giza-inside.js'
import { PYRAMIDS } from './giza-layout.js'
import { createBeams } from './giza-light.js'
import { createGizaMaterials } from './giza-materials.js'
import { Heap, carvedTower, loadFigures } from './giza-parts.js'
import { buildPyramid } from './giza-pyramid.js'
import { createTemple } from './giza-temple.js'
import { createTombs } from './giza-tombs.js'

/** How each pyramid is laid; the places are in giza-layout.js. */
const LAID = [
  { course: 1.75, width: 2.9, seed: 3, casing: { from: .80, ragged: .20, foot: 2.6 }, cap: .035, near: 130, hole: openings, cuts: HEART_CUTS },
  { course: 2.1, width: 3.5, seed: 8, casing: { from: .70, ragged: .13, foot: 1.6 } },
  { course: 1.9, width: 3.4, seed: 12, casing: { from: 1.3, ragged: .1, foot: 0 } },
  { course: 1.15, width: 2.0, seed: 21, casing: { from: 1.25, ragged: .2, foot: 1.6 } }, { course: 1.15, width: 2.0, seed: 34, casing: { from: .72, ragged: .3, foot: 2.4 } }, { course: 1.1, width: 2.0, seed: 55, casing: { from: 1.15, ragged: .2, foot: 1 } },
  { course: 1.7, width: 2.7, seed: 71, casing: { from: 1.3, ragged: .1 } }, { course: 2.4, width: 3.2, seed: 72, casing: { from: 1.3, ragged: .1 } }, { course: 1.9, width: 2.9, seed: 73, casing: { from: 1.3, ragged: .1 } },
]

export function createGizaMonument(scene, { quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const low = quality === 'low' || quality === 0, reach = low ? .4 : quality === 'high' ? 2 : 1.1, mats = createGizaMaterials(maxAnisotropy, { quality }), group = new THREE.Group(); group.name = 'Giza necropolis'; scene.add(group)
  const pyramids = PYRAMIDS.map((p, i) => { const q = LAID[i], k = low ? 1.5 : 1; return buildPyramid({ ...p, ...q, course: q.course * k, width: q.width * k, near: (q.near ?? 60) * reach, mats, fields: i === 0 ? (low ? 1 : 3) : 1 }) })
  for (const p of pyramids) group.add(p.group)
  createPortal(group, mats)
  const temple = createTemple(group, mats, { low, reach }), tombs = createTombs(group, mats, { low, reach })

  // ---- inside: only drawn when it can be seen
  const inside = new THREE.Group(); inside.name = 'Inside the Great Pyramid'; group.add(inside)
  createGallery(inside, mats.rooms); const far = new THREE.Group(); inside.add(far); const chamber = createChamber(far, mats.rooms, { low }), beams = createBeams(); inside.add(beams.mesh)
  // two fires in the court, before the guards
  const heap = new Heap(), gate = FIRES.slice(0, 2).map(([x, y, z]) => {
    heap.add(mats.temple, carvedTower(2, 2, 1.5, 1.5, 1.5, 5).translate(x, INSIDE.court.floor, z)).add(mats.bronze, new THREE.LatheGeometry([[.05, 0], [.4, .05], [.9, .4], [1.25, .85], [1.1, .86], [0, .6]].map(p => new THREE.Vector2(...p)), 24).translate(x, y - .95, z))
    const flame = createFlame(new THREE.Vector3(x, y - .3, z), 1, 3.2, { steps: low ? 10 : 16 }); group.add(flame.mesh); return flame
  })
  for (const [x, z] of GUARDS) heap.add(mats.carvedGranite, carvedTower(2.7, 2.5, 2.6, 2.4, 1.1, 6).translate(x, INSIDE.court.floor, z))
  heap.flush(group, 'Court'); let guards = null, disposed = false

  const loaded = loadFigures('giza-figures').catch(error => { console.warn('The figures of Giza could not load.', error); return null })
  const kings = loadFigures('pharos-figures').then(found => found.king).catch(() => null)
  const ready = Promise.all([loaded, kings, tombs.ready]).then(([figures, king]) => {
    if (disposed) { for (const g of Object.values(figures ?? {})) g.dispose(); king?.dispose(); return null }
    if (king) { king.computeBoundingBox(); const s = 8.4 / king.boundingBox.max.y; guards = scatterByDistance(group, [{ geometry: king, within: 70 * reach }, { geometry: coarser(king, 60) }], mats.darkStatue, GUARDS.map(([x, z]) => [x, INSIDE.court.floor + 1.08, z, s, s, s, Math.PI / 2]), { name: 'Guardian kings' }) }
    if (figures) { temple.settle(figures); chamber.settle(figures, king) }
    return figures
  })

  return {
    mats, ready, inside,
    /** Is the viewer in one of the pyramid's rooms? */
    indoors({ x, y, z }) { const room = Math.max(Math.abs(x), Math.abs(z)) < 116 && roomAt(x, y, z); return Boolean(room) && x < INSIDE.court.x + 1 },
    update(time, camera) {
      const clock = Number.isFinite(time) ? time : 0, eye = camera?.position; mats.update(clock)
      if (!eye) return
      // through the east door, or down the shaft from the south
      const indoors = this.indoors(eye); inside.visible = indoors || (eye.x > 90 && Math.abs(eye.z) < (eye.x - 80) * 1.4 && eye.y < 90 && eye.x < 330) || (eye.z > 45 && eye.z < 330 && eye.y > 24 && Math.abs(eye.x - 5) < (eye.z - 30) * 1.2)
      // the chamber lies at the far end of the gallery: too small to see from down the avenue
      far.visible = indoors || eye.x < 190
      for (const p of pyramids) p.update(camera); temple.update(clock, eye); tombs.update(eye); guards?.update(eye); for (const f of gate) f.update(clock); if (inside.visible) { chamber.update(clock); beams.update(clock) }
    },
    dispose() {
      disposed = true; tombs.dispose()
      const found = new Set(); group.traverse(n => { if (n.geometry) found.add(n.geometry); if (n.material?.isMaterial) found.add(n.material); if (n.isInstancedMesh) found.add(n) }); for (const item of found) item.dispose()
      mats.dispose(); group.removeFromParent()
    },
  }
}
