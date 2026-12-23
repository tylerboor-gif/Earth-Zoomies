import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { createGizaMaterials } from './giza-materials.js'
import { Masonry, buildPyramid, randomFrom } from './masonry.js'

const TAU = Math.PI * 2

function latheProfile(points, segments = 20) {
  const pts = points.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r), y))
  const geo = new THREE.LatheGeometry(pts, segments)
  geo.computeVertexNormals()
  return geo
}

function buildCavettoCorniceGeometry(wBase, dBase, overhang, height) {
  const segY = 5
  const positions = []
  const uvs = []
  const addQuad = (p0, p1, p2, p3, v0, v1) => {
    positions.push(
      p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2],
      p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2],
    )
    uvs.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1)
  }
  const flare = t => overhang * Math.pow(t, 1.85)
  for (let i = 0; i < segY; i++) {
    const t0 = i / segY
    const t1 = (i + 1) / segY
    const y0 = t0 * height, y1 = t1 * height
    const w0 = wBase * 0.5 + flare(t0), d0 = dBase * 0.5 + flare(t0)
    const w1 = wBase * 0.5 + flare(t1), d1 = dBase * 0.5 + flare(t1)
    addQuad([w0, y0, -d0], [-w0, y0, -d0], [-w1, y1, -d1], [w1, y1, -d1], t0, t1)
    addQuad([-w0, y0, d0], [w0, y0, d0], [w1, y1, d1], [-w1, y1, d1], t0, t1)
    addQuad([w0, y0, d0], [w0, y0, -d0], [w1, y1, -d1], [w1, y1, d1], t0, t1)
    addQuad([-w0, y0, -d0], [-w0, y0, d0], [-w1, y1, d1], [-w1, y1, -d1], t0, t1)
  }
  const wt = wBase * 0.5 + overhang, dt = dBase * 0.5 + overhang
  addQuad([-wt, height, dt], [wt, height, dt], [wt, height, -dt], [-wt, height, -dt], 0, 1)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

function flameShellGeometry(radius, height) {
  const geo = new THREE.ConeGeometry(radius, height, 14, 10, true)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const t = Math.max(0, Math.min(1, (y + height * 0.5) / height))
    const swell = Math.sin(Math.pow(t, 0.72) * Math.PI) * 1.18
    pos.setX(i, x * swell)
    pos.setZ(i, z * swell)
    pos.setY(i, y + height * 0.5)
  }
  geo.computeVertexNormals()
  return geo
}

function createTempleEmbers(brazierPositions, low) {
  const perBrazier = low ? 5 : 12
  const count = brazierPositions.length * perBrazier
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count * 3)
  let ptr = 0
  for (const [bx, by, bz] of brazierPositions) {
    for (let i = 0; i < perBrazier; i++) {
      positions[ptr * 3] = bx
      positions[ptr * 3 + 1] = by
      positions[ptr * 3 + 2] = bz
      seeds[ptr * 3] = Math.random()
      seeds[ptr * 3 + 1] = Math.random() * TAU
      seeds[ptr * 3 + 2] = 0.6 + Math.random() * 0.8
      ptr++
    }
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
        float life = fract(aSeed.x + clock * (0.22 + aSeed.z * 0.14));
        vLife = life;
        float ang = aSeed.y + life * 4.0 + clock * 0.6;
        vec3 p = position + vec3(
          cos(ang) * (0.6 + life * 3.0) + life * 2.4,
          life * (8.0 + aSeed.z * 5.8),
          sin(ang) * (0.6 + life * 3.0)
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((88.0 * (1.0 - life * 0.65)) / max(1.0, -mv.z), 1.5, 6.5);
      }
    `,
    fragmentShader: `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float m = 1.0 - smoothstep(0.05, 0.48, d);
        vec3 col = mix(vec3(1.8, 1.15, 0.42), vec3(1.4, 0.28, 0.02), vLife);
        float a = m * smoothstep(0.0, 0.14, vLife) * (1.0 - smoothstep(0.65, 1.0, vLife));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.userData.skipGtao = true
  points.name = 'Giza brazier embers'
  return { points, update: t => { clock.value = t } }
}

// A battered tower whose faces carry the carved reliefs at true scale, one course of figures after another.
function carvedTower(wx, wz, topX, topZ, height, tile = 17) {
  const g = new THREE.BoxGeometry(1, height, 1, 1, 1, 1)
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) {
    const up = p.getY(i) > 0
    p.setXYZ(i, p.getX(i) * (up ? topX : wx), p.getY(i) + height / 2, p.getZ(i) * (up ? topZ : wz))
    const across = Math.abs(n.getX(i)) > .5 ? -p.getZ(i) * Math.sign(n.getX(i)) : p.getX(i) * Math.sign(n.getZ(i) || 1)
    uv.setXY(i, across / tile + .37, p.getY(i) / tile + .06)
  }
  g.computeVertexNormals()
  return g
}

function papyrusColumn(radius, height) {
  const profile = [[1.5, 0], [1.52, .02], [1.45, .045], [.98, .05], [1.12, .11], [1.16, .2], [1.08, .55], [.9, .77], [.93, .775], [.93, .8], [.88, .803], [1.0, .84], [1.42, .92], [1.86, .975], [1.88, .985], [1.0, 1]]
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * radius, y * height)), 40)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / height, a = Math.atan2(p.getZ(i), p.getX(i))
    if (y < .05 || y > .985) continue
    // eight bundled stems below, a ring of petals in the capital
    const k = y < .8 ? 1 - .085 * (1 - Math.abs(Math.cos(a * 4))) : 1 - .05 * (1 - Math.abs(Math.cos(a * 8)))
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

function obelisk(group, mats, x, y, z, height, base) {
  const shaft = new THREE.Mesh(carvedTower(base, base, base * .66, base * .66, height * .92, 9), mats.carvedGranite)
  const tip = new THREE.ConeGeometry(base * .33 * Math.SQRT2, height * .08, 4).toNonIndexed()
  tip.rotateY(Math.PI / 4); tip.computeVertexNormals()
  const cap = new THREE.Mesh(tip, mats.electrumGold)
  cap.position.y = height * .96
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(base * 1.7, 1.3, base * 1.7), mats.granite)
  plinth.position.y = .4
  const holder = new THREE.Group()
  holder.position.set(x, y, z)
  shaft.position.y = 1
  cap.position.y += 1
  holder.add(shaft, cap, plinth)
  for (const part of holder.children) part.castShadow = part.receiveShadow = true
  group.add(holder)
}

/** Paving laid as separate slabs; top(x) gives the surface height. */
function paving(masonry, { x0, x1, z0, z1, size = 2.4, top }) {
  const r = masonry.rand
  let row = 0
  for (let z = z0; z < z1; z += size, row++) {
    for (let x = x0 - (row % 2) * size * .5; x < x1;) {
      const w = size * (.7 + r() * .9), a = Math.max(x, x0), b = Math.min(x + w, x1)
      x += w
      if (b - a < .2) continue
      const mid = (a + b) / 2
      masonry.block(mid, top(mid) - .5 + (r() - .5) * .05, z + size / 2, 0, 1, b - a - .035, 1, Math.min(size, z1 - z) - .035)
    }
  }
}

function boxWalls(m, { x, z, w, d, y = 0, ...rest }) {
  m.wall({ x: x + w / 2, z, y, nx: 1, nz: 0, length: d, ...rest })
  m.wall({ x: x - w / 2, z, y, nx: -1, nz: 0, length: d, ...rest })
  m.wall({ x, z: z + d / 2, y, nx: 0, nz: 1, length: w, ...rest })
  m.wall({ x, z: z - d / 2, y, nx: 0, nz: -1, length: w, ...rest })
}

export function createGizaMonument(scene, { quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const low = quality === 'low' || quality === 0
  const mats = createGizaMaterials(maxAnisotropy, { quality })
  const group = new THREE.Group()
  group.name = 'Giza necropolis'
  scene.add(group)
  const add = (geometry, material, x, y, z, { shadow = true, ry = 0, rz = 0, rx = 0 } = {}) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz)
    mesh.castShadow = shadow; mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  // ---- pyramids
  const stone = { coreMaterial: mats.coreBlocks, casingMaterial: mats.casing, capMaterial: null }
  const coarse = low ? 1.9 : 1
  const pyramids = [
    buildPyramid({ ...stone, cx: 0, cz: 0, halfBase: 115, height: 146.6, course: 1.12 * coarse, width: 2.15 * coarse, seed: 3, casingFrom: .86, casingRagged: .055, casingFoot: 2.2, capMaterial: mats.electrumGold, cap: .035 }),
    buildPyramid({ ...stone, cx: -295, cz: 255, halfBase: 100, height: 136, course: 1.5 * coarse, width: 3 * coarse, seed: 8, casingFrom: .7, casingRagged: .07, casingFoot: 1.5 }),
    buildPyramid({ ...stone, cx: -520, cz: 470, halfBase: 54, height: 66, course: 1.7 * coarse, width: 3.4 * coarse, seed: 12, casingFrom: 1.3, casingFoot: 0 }),
    buildPyramid({ ...stone, cx: 156, cz: -66, halfBase: 22, height: 28, course: .95 * coarse, width: 1.6 * coarse, seed: 21, casingFrom: 1.25, casingFoot: 1.4 }),
    buildPyramid({ ...stone, cx: 156, cz: 66, halfBase: 22, height: 28, course: .95 * coarse, width: 1.6 * coarse, seed: 34, casingFrom: .82, casingFoot: 2.2 }),
    buildPyramid({ ...stone, cx: 156, cz: 118, halfBase: 20, height: 25, course: .9 * coarse, width: 1.6 * coarse, seed: 55, casingFrom: 1.2, casingFoot: 1 }),
  ]
  for (const p of pyramids) group.add(p.group)

  // ---- mortuary temple on its terrace
  const pale = new Masonry(77), floor = new Masonry(78)
  boxWalls(pale, { x: 144, z: 0, w: 60, d: 72, y: -1.6, height: 4.2, course: 1.05, width: 2.2, rough: .07, batter: .02 })
  paving(floor, { x0: 114, x1: 174, z0: -36, z1: 36, top: () => 2.62 })
  for (const s of [-1, 1]) {
    pale.wall({ x: 144, y: 2.6, z: s * 34.6, nx: 0, nz: s, length: 56, height: 8.4, course: .95, depth: 1.6, batter: .03, ruin: u => 7.4 + Math.sin(u * .31 + s) * 1.3 - Math.max(0, -u - 8) * .22 })
    pale.wall({ x: 144, y: 2.6, z: s * 32.8, nx: 0, nz: -s, length: 56, height: 8.4, course: .95, depth: 1.6, batter: .03, ruin: u => 7.2 + Math.sin(-u * .31 + s) * 1.3 - Math.max(0, u - 8) * .22 })
  }
  const columnGeometry = papyrusColumn(1.15, 12.3)
  const abacus = new THREE.BoxGeometry(2.5, .8, 2.5)
  for (let row = 0; row < 4; row++) for (const cz of [-24, -12, 12, 24]) {
    const cx = 126 + row * 12.5
    add(columnGeometry, mats.temple, cx, 2.6, cz, { ry: row * 1.3 + cz })
    add(abacus, mats.temple, cx, 15.2, cz)
  }
  for (const cz of [-24, -12, 12, 24]) add(carvedTower(41, 2.1, 41, 2.1, 1.9, 8), mats.carved, 144.75, 15.55, cz)
  for (const cz of [-18, 18]) {
    for (let i = 0; i < 9; i++) if (!(cz > 0 && (i === 2 || i === 3)) && !(cz < 0 && i === 7)) add(new THREE.BoxGeometry(4.9, .75, 14.4), mats.temple, 125.2 + i * 4.95, 17.75 + (i % 3) * .03, cz)
  }
  for (const [x, y, z, a] of [[136, 3.6, -3.4, .4], [139.4, 3.6, -5.9, -.8], [150, 3.6, 4.6, 1.1], [131, 3.6, 5, .2]]) add(new THREE.CylinderGeometry(1.05, 1.1, 2.3, 28), mats.temple, x, y, z, { rx: Math.PI / 2, rz: a })

  // ---- carved gateway
  const gate = (x, y, wx, wz, height, z) => {
    const topX = wx * .7, topZ = wz * .84
    for (const s of [-1, 1]) {
      add(carvedTower(wx, wz, topX, topZ, height), mats.carved, x, y, s * z)
      add(new THREE.CylinderGeometry(.34, .34, topZ + .5, 12), mats.temple, x + topX / 2 + .05, y + height, s * z, { rx: Math.PI / 2 })
      add(buildCavettoCorniceGeometry(topX, topZ, 1.25, 1.9), mats.temple, x, y + height + .15, s * z)
      for (const off of [-.24, .24]) {
        add(new THREE.CylinderGeometry(.13, .24, height * 1.32, 10), mats.cedarWood, x + wx / 2 + .55, y + height * .64, s * z + off * wz)
        const flag = add(new THREE.PlaneGeometry(4.6, 1.25, 14, 3), off < 0 ? mats.sailMats[0] : mats.sailMats[1], x + wx / 2 + .55, y + height * 1.24, s * z + off * wz + 2.4, { ry: Math.PI / 2 })
        const p = flag.geometry.attributes.position
        for (let i = 0; i < p.count; i++) { const t = .5 - p.getX(i) / 4.6; p.setZ(i, Math.sin(t * 7 + off * 9) * .34 * t); p.setY(i, p.getY(i) * (1 - t * .55) - t * t * .7) }
        flag.geometry.computeVertexNormals()
      }
    }
  }
  gate(174, 2.6, 10.5, 22, 21.5, 19.5)
  add(carvedTower(7, 17.6, 6.6, 17.6, 3.6, 9), mats.carved, 174, 14.4, 0)
  add(buildCavettoCorniceGeometry(6.6, 17.8, .9, 1.4), mats.temple, 174, 18, 0)
  for (const s of [-1, 1]) obelisk(group, mats, 187, 2.1, s * 17.5, 28, 2.9)

  // ---- causeway and Nile quay
  const slope = x => 2.6 - 4.4 * Math.max(0, Math.min(1, (x - 174) / 168))
  paving(floor, { x0: 174, x1: 324, z0: -12, z1: 12, size: 2.2, top: slope })
  for (const s of [-1, 1]) for (let i = 0; i < 25; i++) {
    const x = 177 + i * 6
    pale.wall({ x, y: slope(x) - 3, z: s * 12.2, nx: 0, nz: s, length: 6, height: 4.3 + ((i * 7) % 5) * .08, course: .8, width: 1.7, depth: 1.5 })
    pale.wall({ x, y: slope(x) - .2, z: s * 11, nx: 0, nz: -s, length: 6, height: 1.5, course: .75, width: 1.7, depth: .5 })
  }
  paving(floor, { x0: 324, x1: 362, z0: -78, z1: 176, size: 3, top: () => -1.8 })
  pale.wall({ x: 362.2, y: -6.2, z: 49, nx: 1, nz: 0, length: 254, height: 4.5, course: 1.1, width: 2.4, depth: 1.6, rough: .1 })
  for (const s of [-1, 1]) pale.wall({ x: 343, y: -6.2, z: 49 + s * 127, nx: 0, nz: s, length: 38, height: 4.5, course: 1.1, width: 2.4, depth: 1.6 })
  gate(336, -1.8, 8.6, 16.5, 16.5, 18)
  for (const s of [-1, 1]) obelisk(group, mats, 351, -1.8, s * 15.5, 20, 2.2)

  // ---- rows of nobles' tombs either side of the Great Pyramid
  const tombs = new Masonry(91), roofs = [], r = randomFrom(5)
  const tomb = (x, z, w, d, h) => {
    boxWalls(tombs, { x, z, w, d, y: -.4, height: h, course: .85 * coarse, width: 1.7 * coarse, batter: .12, taper: .12, rough: .09, missing: .05, ruin: u => h - .9 + Math.sin(u * .7 + x) * .7 })
    roofs.push([x, h - 1.1, z, w - 1.3 - h * .2, 1.2, d - 1.3 - h * .2])
  }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) if (r() > .12) tomb(-190 - i * 40 + r() * 3, -128 + j * 36 + r() * 3, 14 + r() * 4, 25 + r() * 6, 3.6 + r() * 2.2)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) if (r() > .15) tomb(208 + i * 27 + r() * 3, -48 - j * 21, 17 + r() * 4, 10 + r() * 3, 3.2 + r() * 2)

  // ---- the Sphinx in its quarried court
  const court = new THREE.Group()
  court.position.set(235, 1.8, 128)
  group.add(court)
  paving(floor, { x0: 202, x1: 282, z0: 102, z1: 154, size: 2.6, top: () => 1.82 })
  for (const s of [-1, 1]) {
    tombs.wall({ x: 240, y: -1.5, z: 128 + s * 26, nx: 0, nz: s, length: 78, height: 6.4, course: .9, depth: 2.2, rough: .16, missing: .08, ruin: u => 5.4 + Math.sin(u * .23 + s) * 1 })
    tombs.wall({ x: 240, y: 1.6, z: 128 + s * 22.6, nx: 0, nz: -s, length: 78, height: 3.6, course: .9, depth: 2.2, rough: .16, missing: .08, ruin: u => 2.4 + Math.sin(-u * .23 + s) * 1 })
    tombs.wall({ x: 279, y: 1.6, z: 128 + s * 18, nx: 1, nz: 0, length: 14, height: 4, course: .95, depth: 2.6 })
    tombs.wall({ x: 275, y: 1.6, z: 128 + s * 18, nx: -1, nz: 0, length: 14, height: 4, course: .95, depth: 2.6 })
  }
  tombs.wall({ x: 202, y: -1.5, z: 128, nx: -1, nz: 0, length: 52, height: 7.4, course: .95, depth: 2.4, rough: .18, missing: .1 })
  tombs.wall({ x: 205.4, y: 1.6, z: 128, nx: 1, nz: 0, length: 48, height: 4.4, course: .95, depth: 2.4, rough: .18, missing: .1 })
  floor.wall({ x: 282, y: -2, z: 128, nx: 1, nz: 0, length: 52, height: 3.8, course: .9, depth: 1.4 })
  const stele = carvedTower(.8, 2.7, .8, 2.7, 3.6, 6)
  add(stele, mats.carvedGranite, 253.6, 1.8, 128)
  add(new THREE.CylinderGeometry(1.35, 1.35, .8, 32, 1, false, 0, Math.PI), mats.granite, 253.6, 5.4, 128, { rz: Math.PI / 2 })
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(1.5, 3.2, .8), mats.temple, 254, 3.4, 128 + s * 1.9)

  group.add(pale.mesh(mats.paleBlocks, { name: 'Temple and quay walls' }), floor.mesh(mats.paving, { name: 'Paving', shadow: false }), tombs.mesh(mats.coreBlocks, { name: 'Tombs and court walls' }))
  const roofMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.rubble, roofs.length)
  roofs.forEach(([x, y, z, w, h, d], i) => roofMesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d))))
  roofMesh.castShadow = roofMesh.receiveShadow = true
  group.add(roofMesh)

  let disposed = false
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const ready = loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/sphinx.glb`).then(({ scene: model }) => {
    model.traverse(node => {
      if (!node.isMesh) return
      if (disposed) { node.geometry.dispose(); return }
      node.material = mats.sphinx
      node.castShadow = node.receiveShadow = true
    })
    if (!disposed) court.add(model)
  }).catch(error => console.warn('The Sphinx could not load.', error))

  // ---- fire bowls
  const bowlGeometry = latheProfile([[.62, 0], [.48, .45], [.42, .85], [1.18, 1.38], [1.32, 1.65], [.95, 1.48]], 24)
  const flameGeometry = flameShellGeometry(.84, 2.75)
  const pedestal = carvedTower(1.8, 1.8, 1.35, 1.35, 1.45, 5)
  const coalMaterial = new THREE.MeshStandardMaterial({ color: '#9e3208', emissive: '#ff5208', emissiveIntensity: 3, roughness: .85 })
  const origins = []
  for (const [x, z] of [[182, 10.2], [224, 10.2], [268, 10.2], [312, 10.2], [354, 11.5]].flatMap(([x, z]) => [[x, -z], [x, z]]).concat([[268, 113], [268, 143]])) {
    const y = z > 100 ? 1.8 : x > 330 ? -1.8 : slope(x)
    add(pedestal, mats.temple, x, y, z)
    add(bowlGeometry, mats.bronze, x, y + 1.42, z)
    add(new THREE.CircleGeometry(.95, 16), coalMaterial, x, y + 2.95, z, { rx: -Math.PI / 2, shadow: false })
    for (const turn of [0, 1.6]) {
      const flame = add(flameGeometry, mats.flameMat, x, y + 2.88, z, { ry: turn, shadow: false })
      flame.renderOrder = 4
      if (turn) flame.scale.set(.68, .8, .68)
    }
    origins.push([x, y + 3.2, z])
  }
  const embers = createTempleEmbers(origins, low)
  group.add(embers.points)

  return {
    mats, ready,
    update(time, camera) {
      const clock = Number.isFinite(time) ? time : 0
      mats.update(clock)
      embers.update(clock)
      if (camera) for (const p of pyramids) p.update(camera)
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
