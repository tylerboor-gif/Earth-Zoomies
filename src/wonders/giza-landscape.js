import * as THREE from 'three'
import { gizaTerrain } from './giza-layout.js'
import { NILE, createBoats } from './giza-boats.js'
import { createLand } from './giza-land.js'
import { createFalcons, createNile } from './giza-nile.js'
import { createPlants } from './giza-plants.js'
import { createTown } from './giza-town.js'
import { detailReach } from './detail.js'
import { setWind } from './flora.js'
import { createPilotWaterSpray } from './rhodes-harbor.js'
import { createSunLight } from './sun-light.js'

/** An hour after sunrise: low in the south-east, warm, throwing long shadows over the sand. */
export const GIZA_SUN = new THREE.Vector3(.62, .33, .72).normalize()

export function createGizaLandscape(scene, mats, { quality = 'balanced', sky } = {}) {
  const low = quality === 'low' || quality === 0, high = quality === 'high', reach = detailReach(quality), group = new THREE.Group(); group.name = 'Giza desert and Nile'; scene.add(group)
  const nile = createNile({ sky, sun: GIZA_SUN, low }), falcons = createFalcons(low ? 12 : 22), spray = createPilotWaterSpray(low, (x, z) => gizaTerrain(x, z) < NILE ? -1e3 : 0, [.92, .82, .68])
  spray.points.position.y = 0; group.add(nile.mesh, falcons.mesh, spray.points)
  const parts = [createLand(group, mats, { low, reach }), createPlants(group, mats, { low, reach }), createTown(group, mats, { low, reach })], town = parts[2], boats = createBoats(group, mats, { low })
  const sun = createSunLight(GIZA_SUN, { color: [1, .80, .55], intensity: 6.2, resolution: low ? 1024 : high ? 4096 : 2048, near: 110, far: 260, reach: .66 }); group.add(sun.light, sun.light.target)
  const over = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0 }
  return {
    sun: sun.light, nile,
    settle(figures) { town.settle(figures) },
    update(time, camera, pilot = null, dt = 1 / 60) {
      const clock = Number.isFinite(time) ? time : 0; setWind(clock); falcons.update(clock); boats.update(clock); nile.update(clock, pilot, Math.min(.1, dt))
      if (camera) { for (const p of parts) p.update(camera.position); sun.update(camera, dt) }
      // the spray was made for a sea whose surface lies at 0
      if (pilot) { Object.assign(over, pilot); over.y = pilot.y - NILE; spray.points.position.y = NILE } spray.update(Math.min(.1, dt), pilot ? over : null)
    },
    dispose() {
      const found = new Set(); group.traverse(n => { if (n.geometry) found.add(n.geometry); if (n.material?.isMaterial) found.add(n.material); if (n.isInstancedMesh) found.add(n) }); for (const item of found) item.dispose()
      for (const p of parts) p.dispose?.(); nile.dispose(); sun.light.shadow.dispose(); group.removeFromParent()
    },
  }
}
