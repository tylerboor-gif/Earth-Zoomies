import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createTriremes } from './rhodes-harbor.js'
import { ride } from './rhodes-sea.js'
import { SHEDS } from './rhodes-layout.js'

// The fleet of Rhodes. One warship and one skiff are built plank by plank, then joined by material and drawn many
// times: under sail beyond the moles, moored stern to the quay, and hauled up bare in the ship sheds.

/** Joins a ship's parts into one shape per material. keep(mesh) says which parts this copy carries. */
function joined(ship, keep) {
  const by = new Map(), back = new THREE.Matrix4(); ship.updateWorldMatrix(true, true); back.copy(ship.matrixWorld).invert()
  ship.traverse(n => {
    if (!n.isMesh || !keep(n)) return
    const g = n.geometry.index ? n.geometry.toNonIndexed() : n.geometry.clone(); for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
    if (!by.has(n.material)) by.set(n.material, []); by.get(n.material).push(g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, n.matrixWorld)))
  })
  return [...by].map(([material, list]) => ({ material, geometry: mergeGeometries(list) }))
}
const kind = n => { const p = n.geometry.parameters ?? {}; return n.material.isShaderMaterial ? 'wake' : p.width === 7.6 ? 'sail' : p.height === 4.9 ? 'oar' : p.height === 9.8 || p.height === 7.6 || p.radiusTop === .024 || (p.path && n.position.y === 8.85) ? 'rig' : 'hull' }

export function createFleet(group, mats, low) {
  const pen = new THREE.Group(), built = createTriremes(pen, mats, false, { sailing: [0, 1, 2].map(sail => ({ mode: 'sea', cx: 0, cz: 0, rx: 1, rz: 1, speed: 0, scale: 1, sail })), moored: [[0, 0], [0, 0], [0, 0]] })
  // the decks of the shared ship face down; show them from above as well
  pen.traverse(n => { if (n.isMesh && !n.material.isShaderMaterial) n.material.side = THREE.DoubleSide })
  const skiffs = pen.children.slice(3), o = new THREE.Object3D(), moving = [], still = []
  // the shared wake shader draws single ships; here it must follow the instances
  const wake = parts => { for (const p of parts) if (p.material.isShaderMaterial && !p.material.vertexShader.includes('instanceMatrix')) p.material.vertexShader = p.material.vertexShader.replace('modelViewMatrix *', 'modelViewMatrix * instanceMatrix *'); return parts }
  /** One InstancedMesh for each material of a joined ship. */
  const flock = (parts, count, name, shadow = !low) => wake(parts).map(({ geometry, material }) => { const m = new THREE.InstancedMesh(geometry, material, count); m.name = name; m.frustumCulled = false; const solid = !material.isShaderMaterial; m.castShadow = solid && shadow; m.receiveShadow = solid; if (!solid) m.userData.skipGtao = true; group.add(m); return m })
  const place = (meshes, i, [x, y, z, s, yaw], pitch = 0, roll = 0) => { o.position.set(x, y, z); o.scale.setScalar(s); o.rotation.set(pitch, yaw, roll, 'YXZ'); o.updateMatrix(); for (const m of meshes) m.setMatrixAt(i, o.matrix) }

  // ---- under sail or oars beyond the moles: [middle x, middle z, half width, half depth, speed, phase, size]
  const routes = [[-150, -170, 105, 46, .026, .4, 1.75], [190, -190, 110, 60, -.022, 2.3, 1.85], [60, -420, 260, 80, .012, 1.2, 1.9], [-330, -330, 120, 120, -.018, 4.0, 1.8], [360, -420, 130, 90, .016, 5.2, 1.8], [-120, -640, 300, 90, .010, 3.1, 1.9]].slice(0, low ? 4 : 6)
  const hulls = flock(joined(built.ships[0], n => kind(n) !== 'sail'), routes.length, 'Triremes under sail', false), cloths = [0, 1, 2].map(k => flock(joined(built.ships[k], n => kind(n) === 'sail'), routes.filter((_, i) => i % 3 === k).length, 'Sails', false))
  routes.forEach((r, i) => moving.push({ meshes: hulls, i, r }, { meshes: cloths[i % 3], i: Math.floor(i / 3), r }))
  // ---- moored stern to the quay, or along the inner side of the moles
  const berths = [[-73, 60, 0], [-58.4, 60, .02], [-44, 60, -.02], [-29.6, 60, .01], [76.5, 32, 0], [-76.5, 22, Math.PI]].map(([x, z, yaw]) => [x, 0, z, 1.65, yaw + Math.PI])
  const tied = flock(joined(built.ships[0], n => !['sail', 'wake', 'oar'].includes(kind(n))), berths.length, 'Moored triremes'); berths.forEach((b, i) => moving.push({ meshes: tied, i, berth: b, phase: i * 1.7 }))
  // ---- hauled up in the sheds, without masts
  const dry = flock(joined(built.ships[0], n => kind(n) === 'hull'), SHEDS.count, 'Triremes in the sheds'); for (let i = 0; i < SHEDS.count; i++) place(dry, i, [SHEDS.x + i * SHEDS.step, 3.9, 96.5, 1.62, Math.PI], -.035); still.push(...dry)
  // ---- fishing boats
  const spots = Array.from({ length: low ? 9 : 18 }, (_, i) => [i % 2 ? 24 + (i * 7.7) % 60 : -(22 + (i * 11.3) % 62), 0, 74 - ((i * 5.3) % 9) - (i % 5 === 0 ? 22 : 0), 1.25 + (i % 3) * .15, i * 1.9]).filter(([x, , z]) => !(x < -28 && z > 44))
  ;[0, 1, 2].forEach(k => { const mine = spots.filter((_, i) => i % 3 === k); if (!mine.length) return; const meshes = flock(joined(skiffs[k], () => true), mine.length, 'Fishing boats', false); mine.forEach((b, i) => moving.push({ meshes, i, berth: b, phase: i * 2.3 + k })) })
  for (const m of still) m.computeBoundingSphere()
  return {
    update(time) {
      for (const s of moving) {
        if (s.berth) { const [x, , z, size, yaw] = s.berth; place(s.meshes, s.i, [x, .05 + ride(x, z, time) * .8 + Math.sin(time * 1.1 + s.phase) * .04, z, size, yaw + Math.sin(time * .23 + s.phase) * .02], Math.sin(time * .9 + s.phase) * .010, Math.sin(time * 1.2 + s.phase) * .022) }
        else { const [cx, cz, rx, rz, speed, phase, size] = s.r, a = phase + time * speed, x = cx + Math.cos(a) * rx, z = cz + Math.sin(a) * rz; place(s.meshes, s.i, [x, ride(x, z, time) - .1, z, size, Math.atan2(-Math.sin(a) * rx * speed, Math.cos(a) * rz * speed)], Math.sin(time * .8 + phase) * .03, Math.cos(time * .7 + phase) * .05) }
        for (const m of s.meshes) m.instanceMatrix.needsUpdate = true
      }
    },
  }
}
