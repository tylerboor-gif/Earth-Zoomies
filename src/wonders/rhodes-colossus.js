import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { createRhodesMaterials } from './rhodes-materials.js'
import { Masonry } from './masonry.js'
import { crenellate, flutedColumn, pave, roundTower, stonePlatform } from './town-kit.js'
import { scatter } from './flora.js'

const TAU = Math.PI * 2
// Rim of the fire bowl in the sculpted model's right hand.
export const BEACON = new THREE.Vector3(9.95, 65.35, -4.48)

function flameShellGeometry(radius, height) {
  const geo = new THREE.ConeGeometry(radius, height, 18, 12, true)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const t = Math.max(0, Math.min(1, (y + height * 0.5) / height))
    const swell = Math.sin(Math.pow(t, 0.72) * Math.PI) * 1.25
    const ang = Math.atan2(z, x)
    const ripple = 1 + 0.16 * Math.sin(ang * 5 + t * 4.2)
    pos.setX(i, x * swell * ripple)
    pos.setZ(i, z * swell * ripple)
    pos.setY(i, y + height * 0.5)
  }
  geo.computeVertexNormals()
  return geo
}

function createTorchEmbers(origin, low) {
  const count = low ? 60 : 155
  const seeds = new Float32Array(count * 3)
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = Math.random()
    seeds[i * 3 + 1] = Math.random() * TAU
    seeds[i * 3 + 2] = 0.5 + Math.random() * 0.9
    positions[i * 3] = origin.x
    positions[i * 3 + 1] = origin.y
    positions[i * 3 + 2] = origin.z
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 3))
  const clock = { value: 0 }
  const mat = new THREE.ShaderMaterial({
    uniforms: { clock },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aSeed;
      uniform float clock;
      varying float vLife;
      void main() {
        float life = fract(aSeed.x + clock * (0.18 + aSeed.z * 0.14));
        vLife = life;
        float angle = aSeed.y + life * 4.5 + clock * 0.8;
        float spread = 1.6 + life * (7.5 + aSeed.z * 5.0);
        vec3 p = position + vec3(
          cos(angle) * spread - life * 6.5,
          life * (18.0 + aSeed.z * 14.0),
          sin(angle) * spread + life * 3.0
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((140.0 * (1.0 - life * 0.7)) / max(1.0, -mv.z), 1.5, 9.0);
      }
    `,
    fragmentShader: `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float mask = 1.0 - smoothstep(0.05, 0.49, d);
        vec3 col = mix(vec3(1.6, 1.15, 0.48), vec3(1.4, 0.34, 0.04), vLife);
        float alpha = mask * smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.65, 1.0, vLife));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.name = 'Beacon embers'
  return { points, update: t => { clock.value = t } }
}

// Harbor moles, the two plinths he stands on, their stairs, and the gate towers. Sizes follow HARBOR_STRUCTURES.
function buildMoles(group, mats) {
  const blocks = new Masonry(41), pale = new Masonry(42), floor = new Masonry(43)
  const solids = []
  for (const s of [-1, 1]) {
    const box = (a, b) => s < 0 ? { left: -b, right: -a } : { left: a, right: b }
    solids.push(stonePlatform(blocks, floor, { ...box(11, 92), back: -14, front: 18, bottom: -3, top: 4.2, course: .8, width: 1.7, slab: 1.8 }))
    solids.push(stonePlatform(pale, floor, { ...box(10.5, 27), back: -8.5, front: 8.5, bottom: 4.2, top: 11.2, course: 1, width: 2.1, slab: 1.7, cornice: true }))
    // buttresses keep the long sea wall from reading as one flat sheet
    for (let x = 32; x < 92; x += 11.5) for (const [z, nz] of [[-14, -1], [18, 1]]) {
      blocks.wall({ x: s * x, y: -3, z: z + nz * 1.5, nx: 0, nz, length: 3.2, height: 6.4, batter: .1, course: .8, width: 1.2, depth: 2.6 })
      for (const sx of [-1, 1]) blocks.wall({ x: s * x + sx * 1.6, y: -3, z: z + nz * .4, nx: sx, nz: 0, length: 2, height: 6.2, course: 1.1, width: 1.5, depth: 1 })
    }
    for (let i = 0; i < 24; i++) {
      const y = 11.2 - (i + .5) * 7 / 24, z = 8.5 + (i + .5) * 13.5 / 24
      floor.block(s * 18, y - .5, z, 0, 1, 6, 1.02, .62)
    }
    for (const sx of [-1, 1]) for (let i = 0; i < 9; i++) { const z = 9.2 + i * 1.5, h = 11.9 - (z - 8.5) * 7 / 13.5 - 4.2; pale.block(s * 18 + sx * 3.4, 4.2 + h / 2, z, sx, 0, 1.52, h, .8) }
    // battlements on the seaward edge
    crenellate(blocks, { x: s * 59, y: 5.0, z: -14, nx: 0, nz: -1, length: 64 })
    blocks.wall({ x: s * 59, y: 4.2, z: -14, nx: 0, nz: -1, length: 64, height: .9, course: .9, width: 1.8, depth: .9 })
    // harbor gate tower
    solids.push(roundTower(blocks, { x: s * 80, y: 4.2, z: 2, radius: 6.6, height: 25, course: .8, width: 1.25, batter: .03 }))
    solids.push(roundTower(blocks, { x: s * 80, y: 29.6, z: 2, radius: 3.5, height: 8, course: .75, width: 1.1, batter: .02 }))
    for (let i = 0; i < 13; i++) { const a = i * 2.4 + s, y = 8 + i * 1.65, r = 6.62 - (y - 4.2) * .03; solids.push({ geometry: new THREE.BoxGeometry(.5, 1.6, .3).rotateY(Math.PI / 2 - a).translate(s * 80 + Math.cos(a) * r, y, 2 + Math.sin(a) * r), dark: true }) }
  }
  group.add(blocks.mesh(mats.pierBlocks, { name: 'Harbor mole stonework' }), pale.mesh(mats.marbleBlocks, { name: 'Colossus plinths' }), floor.mesh(mats.paving, { name: 'Mole paving', shadow: false }))
  for (const { geometry, dark } of solids) { const m = new THREE.Mesh(geometry, mats.dark); m.castShadow = !dark; group.add(m) }

  const columns = []
  for (const s of [-1, 1]) for (const x of [35, 48, 61]) columns.push([s * x, 5.6, 10, 1, 1, 1])
  group.add(scatter(flutedColumn(1.05, 15), mats.marble, columns, { name: 'Votive columns' }))
  const base = new Masonry(44)
  for (const [x, , z] of columns) { base.block(x, 4.9, z, 0, 1, 3.4, 1.4, 3.4); base.block(x, 4.9, z, 0, -1, 3.4, 1.4, 3.4); base.block(x, 21, z, 0, 1, 2.4, .9, 2.4); base.block(x, 21, z, 0, -1, 2.4, .9, 2.4) }
  group.add(base.mesh(mats.marbleBlocks, { name: 'Column bases' }))
  const urn = new THREE.LatheGeometry([[0, 0], [.75, 0], [.3, .35], [.3, .6], [1.05, 1.4], [1.2, 2], [.9, 2.3], [.95, 2.45], [0, 2.4]].map(p => new THREE.Vector2(...p)), 24)
  group.add(scatter(urn, mats.bronze, columns.map(([x, , z]) => [x, 21.4, z, 1, 1, 1]), { name: 'Bronze urns' }))
}

export function createColossusMonument(scene, { quality = 'balanced', maxAnisotropy = 4 } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Colossus of Rhodes Monument'
  scene.add(group)

  const mats = createRhodesMaterials({ maxAnisotropy, quality })
  buildMoles(group, mats)

  let disposed = false
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const ready = loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/colossus.glb`).then(({ scene: model }) => {
    model.traverse(node => {
      if (!node.isMesh) return
      if (disposed) { node.geometry.dispose(); return }
      node.material = mats.statue
      node.castShadow = node.receiveShadow = true
    })
    if (!disposed) group.add(model)
  }).catch(error => console.warn('The Colossus could not load.', error))

  const fire = new THREE.Group()
  fire.position.copy(BEACON)
  const flameGeometry = flameShellGeometry(3.1, 11)
  for (const [turn, size] of [[0, 1], [1.1, .82], [2.2, .66]]) {
    const flame = new THREE.Mesh(flameGeometry, mats.torchFlame)
    flame.rotation.y = turn; flame.scale.set(size, .7 + size * .3, size); flame.position.y = -.7; flame.renderOrder = 4
    fire.add(flame)
  }
  const coals = new THREE.Mesh(new THREE.CircleGeometry(4.1, 28), new THREE.MeshStandardMaterial({ color: '#5a1d08', emissive: '#ff5a10', emissiveIntensity: 2.4, roughness: 1 }))
  coals.rotation.x = -Math.PI / 2; coals.position.y = -.75
  const glow = new THREE.PointLight('#ff9a4a', 260, 60, 1.8)
  glow.position.y = 3
  fire.add(coals, glow)
  const embers = createTorchEmbers(BEACON, low)
  group.add(fire, embers.points ?? embers.mesh ?? embers)

  return {
    mats, ready,
    update(time) {
      const clock = Number.isFinite(time) ? time : 0
      mats.update(clock)
      embers.update?.(clock)
      glow.intensity = 260 + 50 * Math.sin(clock * 9.1) + 30 * Math.sin(clock * 15.7 + 1)
    },
    dispose() {
      disposed = true
      const resources = new Set()
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material?.isMaterial) resources.add(node.material)
        if (node.isInstancedMesh) resources.add(node)
      })
      for (const item of resources) item.dispose()
      mats.dispose()
      group.removeFromParent()
    },
  }
}
