import * as THREE from 'three'
import { TERRACES } from './babylon-layout.js'
import { createBabylonMaterials } from './babylon-materials.js'

const TAU = Math.PI * 2
const LUSH_GREENS = ['#2f6b36', '#3d7d3d', '#4f8c42', '#265c32', '#659645', '#366f3a']
const CYPRESS_GREENS = ['#1f4f32', '#285d38', '#235234', '#30643b']

function random(seed = 1728) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function archVoid(width, height, radius, spring, depth) {
  const path = new THREE.Shape()
  path.moveTo(-width / 2, 0)
  path.lineTo(-radius, 0)
  path.lineTo(-radius, spring)
  path.absarc(0, spring, radius, Math.PI, 0, true)
  path.lineTo(radius, 0)
  path.lineTo(width / 2, 0)
  path.lineTo(width / 2, height)
  path.lineTo(-width / 2, height)
  path.closePath()
  return new THREE.ExtrudeGeometry(path, { depth, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2, curveSegments: 20 })
}

function archBands(inner, width, spring, depth) {
  const sections = []
  const outer = inner + width
  const count = 15
  for (let i = 0; i < count; i++) {
    const a = Math.PI * i / count + 0.015
    const b = Math.PI * (i + 1) / count - 0.015
    const shape = new THREE.Shape()
    shape.moveTo(Math.cos(a) * inner, spring + Math.sin(a) * inner)
    shape.lineTo(Math.cos(a) * outer, spring + Math.sin(a) * outer)
    shape.absarc(0, spring, outer, a, b, false)
    shape.lineTo(Math.cos(b) * inner, spring + Math.sin(b) * inner)
    shape.absarc(0, spring, inner, b, a, true)
    shape.closePath()
    sections.push(shape)
  }
  return new THREE.ExtrudeGeometry(sections, { depth, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 1, curveSegments: 3 })
}

// Sculpted Babylonian fluted column with stepped lotus capital & molded torus base.
function columnGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.56, 0.0),
    new THREE.Vector2(0.56, 0.06),
    new THREE.Vector2(0.47, 0.09),
    new THREE.Vector2(0.50, 0.13),
    new THREE.Vector2(0.41, 0.17),
    new THREE.Vector2(0.36, 0.22),
    new THREE.Vector2(0.32, 0.78),
    new THREE.Vector2(0.37, 0.83),
    new THREE.Vector2(0.48, 0.90),
    new THREE.Vector2(0.55, 0.95),
    new THREE.Vector2(0.57, 1.0),
    new THREE.Vector2(0.01, 1.0),
  ]
  const geo = new THREE.LatheGeometry(pts, 14)
  geo.computeVertexNormals()
  return geo
}

// Sculpted Babylonian bronze fire brazier bowl on flared pedestal.
function brazierGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.36, 0.10),
    new THREE.Vector2(0.18, 0.22),
    new THREE.Vector2(0.14, 0.68),
    new THREE.Vector2(0.24, 0.78),
    new THREE.Vector2(0.46, 0.88),
    new THREE.Vector2(0.54, 1.0),
    new THREE.Vector2(0.44, 1.0),
    new THREE.Vector2(0.35, 0.88),
    new THREE.Vector2(0.01, 0.84),
  ]
  const geo = new THREE.LatheGeometry(pts, 14)
  geo.computeVertexNormals()
  return geo
}

// Sculpted tapered Mediterranean cypress silhouette (organic ruffled needles, NOT spheres).
function cypressCrownGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.22, 0.08),
    new THREE.Vector2(0.31, 0.22),
    new THREE.Vector2(0.27, 0.34),
    new THREE.Vector2(0.30, 0.46),
    new THREE.Vector2(0.23, 0.60),
    new THREE.Vector2(0.21, 0.72),
    new THREE.Vector2(0.13, 0.84),
    new THREE.Vector2(0.06, 0.94),
    new THREE.Vector2(0.005, 1.0),
  ]
  const geo = new THREE.LatheGeometry(pts, 11)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const ang = Math.atan2(z, x)
    const ruffle = 1 + 0.14 * Math.sin(ang * 5 + y * 14) + 0.08 * Math.cos(ang * 3 - y * 21)
    pos.setXYZ(i, x * ruffle, y, z * ruffle)
  }
  geo.computeVertexNormals()
  return geo
}

// Sculpted organic bush / shrub cluster (ruffled multi-lobe foliage, not plain icosahedron).
function shrubGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 2)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const ruffle = 0.82 + 0.24 * Math.sin(x * 5.2 + y * 4.1) * Math.cos(z * 5.7 - x * 3.1)
    const squashY = y < 0 ? y * 0.45 : y * 0.82
    pos.setXYZ(i, x * ruffle, squashY * ruffle + 0.32, z * ruffle)
  }
  geo.computeVertexNormals()
  return geo
}

// Graceful date palm with curved ringed trunk, 16 arching feathered fronds, and golden date clusters.
function palmGeometry() {
  const positions = []
  const colors = []
  const trunkA = new THREE.Color('#b08350')
  const trunkB = new THREE.Color('#6b4d2e')
  const dateGold = new THREE.Color('#d99329')
  const leafPalette = [
    new THREE.Color('#23542d'),
    new THREE.Color('#3b7335'),
    new THREE.Color('#5a8f3d'),
    new THREE.Color('#7ca347'),
  ]
  const pos = (point, color) => {
    positions.push(point.x, point.y, point.z)
    colors.push(color.r, color.g, color.b)
  }
  const center = t => new THREE.Vector3(0.72 * t ** 2, 7.2 * t, 0.34 * Math.sin(t * 2.4))
  const ring = (t, angle) => {
    const flare = 1 + 0.28 * Math.exp(-t * 14)
    const radius = (0.28 - 0.13 * t) * flare * (1 + 0.13 * Math.sin(96 * t))
    return center(t).add(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius))
  }
  for (let j = 0; j < 22; j++) {
    const a = j / 22
    const b = (j + 1) / 22
    for (let i = 0; i < 8; i++) {
      const rad1 = TAU * i / 8
      const rad2 = TAU * (i + 1) / 8
      const color = (j % 3 === 0 ? trunkB : trunkA).clone().multiplyScalar(0.86 + 0.18 * Math.sin(rad1 + 1.1))
      const p = ring(a, rad1), q = ring(b, rad1), r = ring(b, rad2), s = ring(a, rad2)
      pos(p, color); pos(q, color); pos(r, color)
      pos(p, color); pos(r, color); pos(s, color)
    }
  }
  // Golden hanging date bunches right beneath the palm crown
  const crownTop = center(0.96)
  for (let d = 0; d < 4; d++) {
    const ang = d * TAU / 4 + 0.4
    const bx = crownTop.x + Math.cos(ang) * 0.34
    const bz = crownTop.z + Math.sin(ang) * 0.34
    const by = crownTop.y - 0.42
    const p0 = new THREE.Vector3(bx, by + 0.35, bz)
    const p1 = new THREE.Vector3(bx + Math.cos(ang) * 0.22, by - 0.28, bz + Math.sin(ang) * 0.22)
    const p2 = new THREE.Vector3(bx - Math.sin(ang) * 0.16, by - 0.24, bz + Math.cos(ang) * 0.16)
    const p3 = new THREE.Vector3(bx + Math.sin(ang) * 0.16, by - 0.24, bz - Math.cos(ang) * 0.16)
    pos(p0, dateGold); pos(p1, dateGold); pos(p2, dateGold)
    pos(p0, dateGold); pos(p2, dateGold); pos(p3, dateGold)
    pos(p0, dateGold); pos(p3, dateGold); pos(p1, dateGold)
  }
  // 16 lush arching feathered fronds
  for (let f = 0; f < 16; f++) {
    const phi = f * 2.39996
    const along = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi))
    const across = new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi))
    const lower = f < 10
    const amount = lower ? 3.85 + 0.55 * Math.sin(f * 1.9) : 2.65 + 0.28 * Math.sin(f)
    const lift = lower ? 0.92 : 1.75
    const spine = t => center(1).addScaledVector(along, t * amount)
      .add(new THREE.Vector3(0, lift * Math.sin(t * 2.45) - t ** 2.45 * (lower ? 1.45 : 0.48), 0))
    for (let s = 1; s < 14; s++) {
      const t = 0.08 + s * 0.062
      const a = spine(t)
      const b = spine(t + 0.038)
      const envelope = Math.sin(t ** 0.74 * Math.PI) * (lower ? 1.14 : 0.86)
      for (const side of [-1, 1]) {
        const pointed = a.clone().addScaledVector(along, 0.38 + t * 0.32).addScaledVector(across, side * envelope)
        pointed.y -= 0.14 + 0.34 * t
        const shoulder = a.clone().lerp(pointed, 0.46).addScaledVector(along, 0.05)
        shoulder.y += 0.07
        const baseColor = leafPalette[(f + s) % leafPalette.length]
        const dark = baseColor.clone().multiplyScalar(0.82 + 0.15 * t)
        const light = baseColor.clone().multiplyScalar(1.24)
        pos(a, light); pos(b, dark); pos(shoulder, light)
        pos(shoulder, light); pos(b, dark); pos(pointed, dark)
      }
    }
  }
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  mesh.computeVertexNormals()
  return mesh
}

// Dense draping hanging vine curtain dotted with vibrant bougainvillea blooms.
function vineGeometry(length, seed) {
  const randomize = random(seed)
  const positions = []
  const colors = []
  const leafColors = ['#22562d', '#346d34', '#49823c', '#5e9442', '#2c6131'].map(c => new THREE.Color(c))
  const bloomColors = ['#db3868', '#eb5b84', '#f2a238', '#c92a58'].map(c => new THREE.Color(c))
  for (let j = 0; j < 78; j++) {
    const t = (j + randomize()) / 78
    const angle = j * 2.39996
    const isBloom = j % 7 === 0
    const radius = isBloom ? (0.24 + randomize() * 0.18) : (0.30 + randomize() * 0.24)
    const x = Math.sin(t * 11 + seed) * 0.38 + Math.cos(angle) * 0.18
    const y = -length * t
    const z = Math.sin(angle) * 0.24 + (isBloom ? 0.08 : 0)
    const color = isBloom
      ? bloomColors[Math.floor(randomize() * bloomColors.length)]
      : leafColors[j % leafColors.length]
    const tips = [
      [x, y + radius * 0.28, z],
      [x - radius * 0.62, y - radius * 0.24, z + 0.08],
      [x + 0.14 * Math.sin(angle), y - radius * 1.08, z + radius * 0.64],
      [x + radius * 0.68, y - radius * 0.16, z + 0.05],
    ]
    for (const i of [0, 1, 2, 2, 3, 0]) {
      positions.push(...tips[i])
      colors.push(color.r, color.g, color.b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

// Crossed flame geometry for animated braziers.
function flameQuadGeometry() {
  const positions = [
    -0.36, 0, 0, 0.36, 0, 0, 0.36, 0.92, 0, -0.36, 0.92, 0,
    0, 0, -0.36, 0, 0, 0.36, 0, 0.92, 0.36, 0, 0.92, -0.36,
  ]
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  return geo
}

// Soft billowing silk canopy awning geometry for the summit sanctuary pavilions.
function canopyGeometry(width, depth, sag = 0.55) {
  const geo = new THREE.PlaneGeometry(width, depth, 14, 14)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const nx = x / (width * 0.5)
    const nz = z / (depth * 0.5)
    const droop = -(1 - nx * nx) * (1 - nz * nz) * sag
    const pleat = Math.sin(z * 1.4) * 0.08
    pos.setY(i, droop + pleat)
  }
  geo.computeVertexNormals()
  return geo
}

// GPU rising mist & spray particles hovering over every waterfall plunge pool.
function createWaterfallMist(mistOrigins, timeUniform, low) {
  const perFall = low ? 18 : 42
  const positions = []
  const seeds = []
  const sizes = []
  const rand = random(9913)
  for (const { x, y, z, width } of mistOrigins) {
    for (let i = 0; i < perFall; i++) {
      positions.push(
        x + (rand() - 0.5) * (width + 2.2),
        y + 0.25 + rand() * 0.8,
        z + (rand() - 0.5) * 3.4,
      )
      seeds.push(rand())
      sizes.push(1.8 + rand() * 2.4)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1))
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1))

  const material = new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aSeed;
      attribute float aSize;
      uniform float time;
      varying float vAlpha;
      void main() {
        float cycle = fract(time * (0.24 + aSeed * 0.16) + aSeed * 7.3);
        vec3 p = position;
        p.y += cycle * (2.6 + aSeed * 2.2);
        p.x += sin(time * 0.9 + aSeed * 19.0) * (0.4 + cycle * 1.1);
        p.z += cycle * 1.4 + cos(time * 0.7 + aSeed * 13.0) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * (1.0 + cycle * 1.35) * 190.0) / max(2.0, -mv.z), 4.0, 96.0);
        vAlpha = sin(cycle * 3.14159) * 0.34 * (1.0 - smoothstep(140.0, 320.0, -mv.z));
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float puff = smoothstep(0.5, 0.08, d);
        vec3 col = vec3(0.95, 0.97, 0.94);
        gl_FragColor = vec4(col, puff * puff * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 4
  return { points, geometry, material }
}

export function createBabylonGarden(scene, { quality = 'balanced', maxAnisotropy = 4 } = {}) {
  const world = new THREE.Group()
  world.name = 'Babylon Hanging Gardens'
  scene.add(world)
  const resources = new Set()
  const save = resource => { resources.add(resource); return resource }
  const seed = random(4021)
  const low = quality === 'low'
  const daylight = { value: 0 }

  const mats = createBabylonMaterials(maxAnisotropy, daylight)
  const batches = new Map()
  const mistOrigins = []

  const cube = save(new THREE.BoxGeometry(1, 1, 1))
  const column = save(columnGeometry())
  const brazierBowl = save(brazierGeometry())
  const flameQuad = save(flameQuadGeometry())
  const cypressGeo = save(cypressCrownGeometry())
  const shrubGeo = save(shrubGeometry())
  const disc = save(new THREE.CylinderGeometry(1, 1, 0.24, 18))
  const petal = save(new THREE.OctahedronGeometry(1, 0))
  const branch = save(new THREE.CylinderGeometry(0.32, 0.85, 1, 7))
  const palm = save(palmGeometry())
  const vineShapes = [2.8, 4.1, 5.4].map((length, i) => save(vineGeometry(length, 84 + i * 17)))

  function add(geometry, material, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, tint, rx = 0, rz = 0) {
    const key = `${geometry.id}/${material.id}`
    if (!batches.has(key)) batches.set(key, { geometry, material, elements: [] })
    batches.get(key).elements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tint })
  }
  const box = (material, x, y, z, width, height, depth, rot = 0, tint) =>
    add(cube, material, x, y, z, width, height, depth, rot, tint)

  // Babylonian 12-petal glazed & beaten-gold star rosette medallion.
  function rosette(x, y, z, radius, face = 0) {
    add(disc, mats.cobaltTile, x, y, z, radius * 1.15, 0.44, radius * 1.15, face, undefined, Math.PI / 2)
    add(disc, mats.gold, x, y, z + 0.055, radius * 0.90, 0.46, radius * 0.90, face, undefined, Math.PI / 2)
    add(disc, mats.lapisTile, x, y, z + 0.11, radius * 0.68, 0.48, radius * 0.68, face, undefined, Math.PI / 2)
    add(disc, mats.gold, x, y, z + 0.16, radius * 0.24, 0.50, radius * 0.24, face, undefined, Math.PI / 2)
    for (let i = 0; i < 12; i++) {
      const angle = i * TAU / 12
      add(petal, mats.gold, x + Math.cos(angle) * radius * 0.46, y + Math.sin(angle) * radius * 0.46,
        z + 0.17, radius * 0.12, radius * 0.17, 0.075, 0, undefined, 0, angle)
    }
  }

  // Sculpted multi-part Winged Guardian Lion / Lamassu statue on glazed lapis plinth.
  function guardianStatue(x, floor, z, facingSign = 1) {
    // Stepped glazed pedestal
    box(mats.trim, x, floor + 0.25, z, 2.7, 0.50, 4.4)
    box(mats.cobaltTile, x, floor + 0.95, z, 2.2, 0.95, 3.8)
    box(mats.gold, x, floor + 1.48, z, 2.35, 0.14, 3.95)
    // Reclining carved limestone lion body
    const base = floor + 1.55
    box(mats.carvedStone, x, base + 0.72, z - 0.15, 1.35, 1.44, 2.65)
    // Broad chest & sculpted head facing South toward approaching visitors
    box(mats.carvedStone, x, base + 1.25, z + 0.85, 1.48, 1.36, 1.15)
    box(mats.gold, x, base + 1.56, z + 1.26, 1.18, 0.78, 0.82)
    // Crowned royal headdress
    box(mats.lapisTile, x, base + 2.08, z + 1.05, 0.96, 0.48, 0.96)
    box(mats.gold, x, base + 2.38, z + 1.05, 1.08, 0.14, 1.08)
    // Forepaws extended forward
    for (const side of [-1, 1]) {
      box(mats.carvedStone, x + side * 0.46, base + 0.34, z + 1.42, 0.42, 0.68, 1.25)
      // Swept sculpted golden ceremonial wings arching back
      add(cube, mats.gold, x + side * 0.82, base + 1.45, z - 0.18, 0.18, 1.15, 2.35, 0, undefined, 0.28, side * -0.14)
      add(cube, mats.lapisTile, x + side * 0.92, base + 1.62, z - 0.38, 0.10, 0.72, 1.85, 0, undefined, 0.34, side * -0.16)
    }
    void facingSign
  }

  // Sculpted stepped Babylonian merlon crenellation along a parapet.
  function merlon(x, y, z, scale = 1, ry = 0) {
    box(mats.trim, x, y + 0.18 * scale, z, 0.95 * scale, 0.36 * scale, 0.42 * scale, ry)
    box(mats.cobaltTile, x, y + 0.48 * scale, z, 0.64 * scale, 0.28 * scale, 0.38 * scale, ry)
    box(mats.gold, x, y + 0.72 * scale, z, 0.34 * scale, 0.22 * scale, 0.34 * scale, ry)
  }

  // Sculpted bronze fire brazier with animated flickering flame.
  function brazier(x, floor, z, scale = 1.0) {
    box(mats.trim, x, floor + 0.18 * scale, z, 1.08 * scale, 0.36 * scale, 1.08 * scale)
    box(mats.cobaltTile, x, floor + 0.42 * scale, z, 0.88 * scale, 0.16 * scale, 0.88 * scale)
    add(brazierBowl, mats.bronze, x, floor + 0.50 * scale, z, 1.0 * scale, 1.45 * scale, 1.0 * scale)
    add(disc, mats.gold, x, floor + 1.92 * scale, z, 0.56 * scale, 0.30 * scale, 0.56 * scale)
    add(flameQuad, mats.fire, x, floor + 1.92 * scale, z, 1.15 * scale, 1.25 * scale, 1.15 * scale, seed() * TAU)
  }

  // Turquoise reflecting pool with glazed tile rim & floating lotus blossoms.
  function pool(x, floor, z, width, length) {
    box(mats.inset, x, floor + 0.08, z, width + 0.84, 0.22, length + 0.84)
    const edges = [
      [-width / 2 - 0.20, 0, 0.40, length + 0.76],
      [width / 2 + 0.20, 0, 0.40, length + 0.76],
      [0, -length / 2 - 0.20, width, 0.40],
      [0, length / 2 + 0.20, width, 0.40],
    ]
    for (const [dx, dz, w, d] of edges) {
      box(mats.cobaltTile, x + dx, floor + 0.24, z + dz, w, 0.46, d)
      box(mats.trim, x + dx, floor + 0.49, z + dz, w + 0.12, 0.12, d + 0.12)
    }
    const geo = save(new THREE.PlaneGeometry(width, length))
    const surface = new THREE.Mesh(geo, mats.poolWater)
    surface.position.set(x, floor + 0.30, z)
    surface.rotation.x = -Math.PI / 2
    surface.renderOrder = 1
    world.add(surface)

    // Floating emerald lotus pads & pink lotus blossoms
    const pads = Math.min(8, Math.max(3, Math.floor((width * length) / 7)))
    for (let i = 0; i < pads; i++) {
      const px = x + (seed() - 0.5) * (width - 1.2)
      const pz = z + (seed() - 0.5) * (length - 1.2)
      const r = 0.24 + seed() * 0.20
      add(disc, mats.foliage, px, floor + 0.32, pz, r, 0.08, r, seed() * TAU, '#2b6b37')
      if (i % 2 === 0) {
        add(petal, mats.blossomCrimson, px, floor + 0.40, pz, r * 0.48, 0.14, r * 0.48, seed() * TAU)
      }
    }
  }

  // Cascading waterfall with stone aqueduct spillway, bronze spouts, foam veil & mist plume.
  function waterfall(x, lower, upper, front, width) {
    const run = 0.92
    const rise = upper - lower
    pool(x, lower, front + 3.25, width + 3.2, 5.4)
    // Upper stone spillway lip & bronze side sluices
    box(mats.cobaltTile, x, upper + 0.14, front + 0.24, width + 0.54, 0.62, 1.12)
    box(mats.trim, x, upper + 0.48, front + 0.14, width + 0.72, 0.16, 1.18)
    box(mats.bronze, x, upper + 0.18, front + 0.76, width + 0.16, 0.22, 0.32)
    // Short recessed feeding canal on upper terrace
    const canalGeo = save(new THREE.PlaneGeometry(width * 0.85, 2.8))
    const canal = new THREE.Mesh(canalGeo, mats.poolWater)
    canal.position.set(x, upper + 0.26, front - 0.9)
    canal.rotation.x = -Math.PI / 2
    world.add(canal)

    const geo = save(new THREE.PlaneGeometry(width, Math.hypot(rise, run), 8, 12))
    const veil = new THREE.Mesh(geo, mats.waterfall)
    veil.position.set(x, lower + rise * 0.5 + 0.22, front + 0.62 + run * 0.5)
    veil.rotation.x = -Math.atan2(run, rise)
    veil.renderOrder = 2
    world.add(veil)

    // Register mist plume at the splash base
    mistOrigins.push({ x, y: lower + 0.32, z: front + 1.45, width })

    for (const side of [-1, 1]) {
      box(mats.lapisTile, x + side * (width / 2 + 0.32), lower + rise * 0.5, front + 0.18, 0.30, rise, 0.42)
      box(mats.gold, x + side * (width / 2 + 0.54), upper + 0.28, front + 0.24, 0.14, 0.58, 0.94)
      add(brazierBowl, mats.bronze, x + side * (width / 2 + 0.42), upper + 0.56, front + 0.20, 0.38, 0.45, 0.38)
    }
  }

  function gardenBed(x, floor, z, width, depth, withTree = true) {
    box(mats.inset, x, floor + 0.14, z, width, 0.28, depth)
    box(mats.earth, x, floor + 0.29, z, width - 0.46, 0.12, depth - 0.46)
    for (const side of [-1, 1]) {
      box(mats.trim, x + side * (width * 0.5 - 0.13), floor + 0.29, z, 0.26, 0.20, depth)
      box(mats.trim, x, floor + 0.29, z + side * (depth * 0.5 - 0.13), width - 0.46, 0.20, 0.26)
      box(mats.lapisTile, x, floor + 0.34, z + side * (depth * 0.5 - 0.04), width - 0.6, 0.08, 0.08)
    }
    const count = low ? 8 : 15
    for (let i = 0; i < count; i++) {
      const dx = (seed() - 0.5) * (width - 0.72)
      const dz = (seed() - 0.5) * (depth - 0.64)
      const shrub = 0.34 + seed() * 0.38
      const tint = LUSH_GREENS[Math.floor(seed() * LUSH_GREENS.length)]
      add(shrubGeo, mats.foliage, x + dx, floor + 0.28, z + dz, shrub * 1.45, shrub * 0.85, shrub * 1.28, seed() * TAU, tint)
      if (i % 3 === 0) {
        add(petal, i % 2 ? mats.blossomGold : mats.blossomCrimson,
          x + dx + (seed() - 0.5) * 0.18, floor + 0.36 + shrub * 0.72, z + dz + (seed() - 0.5) * 0.18,
          0.16 + seed() * 0.11, 0.15 + seed() * 0.08, 0.16 + seed() * 0.10, seed() * TAU)
      }
    }
    if (withTree) {
      const stature = 0.76 + seed() * 0.44
      add(palm, mats.palmMat, x, floor + 0.30, z, stature, stature, stature, seed() * TAU)
    }
  }

  function cypress(x, floor, z, height) {
    add(branch, mats.bark, x, floor + height * 0.16, z, 0.24, height * 0.34, 0.24, seed() * TAU)
    const tint = CYPRESS_GREENS[Math.floor(seed() * CYPRESS_GREENS.length)]
    add(cypressGeo, mats.foliage, x, floor + height * 0.14, z, height * 0.82, height * 0.90, height * 0.82, seed() * TAU, tint)
  }

  function pomegranateTree(x, floor, z, height, variant) {
    // Gnarled multi-branched trunk
    add(branch, mats.bark, x, floor + height * 0.28, z, height * 0.048, height * 0.56, height * 0.048, seed() * TAU, undefined, -0.06, 0.09)
    for (let b = 0; b < 3; b++) {
      const ang = b * TAU / 3 + variant
      add(branch, mats.bark, x + Math.cos(ang) * height * 0.10, floor + height * 0.52, z + Math.sin(ang) * height * 0.10,
        height * 0.026, height * 0.34, height * 0.026, ang, undefined, 0.42, 0)
    }
    const baseGreen = LUSH_GREENS[variant % LUSH_GREENS.length]
    add(shrubGeo, mats.foliage, x + 0.06, floor + height * 0.56, z, height * 0.44, height * 0.38, height * 0.42, seed() * TAU, baseGreen)
    for (let i = 0; i < 4; i++) {
      const phi = i * TAU / 4 + variant * 0.9
      const cx = x + height * 0.24 * Math.cos(phi)
      const cz = z + height * 0.23 * Math.sin(phi)
      const cy = floor + height * (0.48 + seed() * 0.16)
      add(shrubGeo, mats.foliage, cx, cy, cz, height * (0.28 + seed() * 0.07), height * 0.27, height * 0.28, phi,
        LUSH_GREENS[(variant + i) % LUSH_GREENS.length])
      // Vivid ruby pomegranates / golden blossoms nestled in the canopy
      if (i % 2 === 0) {
        add(petal, variant % 2 ? mats.blossomGold : mats.blossomCrimson,
          cx + Math.cos(phi) * 0.28, cy + height * 0.16, cz + Math.sin(phi) * 0.28, 0.17, 0.17, 0.17, phi)
      }
    }
  }

  // Build all 4 monumental stepped terraces aligned 1:1 to TERRACES collision geometry.
  for (const [i, terrace] of TERRACES.entries()) {
    const lower = TERRACES[i - 1]?.y ?? 0
    const { width, depth, z, y, stairWidth, stairRun } = terrace
    const front = z + depth / 2
    const rise = y - lower
    const cavity = i === 0 ? 2.9 : 2.2
    const cap = 0.28

    // Solid sandstone terrace core & overhanging flagstone cornice
    box(mats.wall, 0, lower + (rise - cap) / 2, z - cavity / 2, width, rise - cap, depth - cavity)
    box(mats.trim, 0, y - cap / 2, z, width + 0.28, cap, depth + 0.24)
    box(mats.inset, 0, lower + 0.34, front - 0.12, width + 0.38, 0.62, 0.40)
    box(mats.wall, 0, lower + (rise - cap) / 2, front - cavity * 0.5, stairWidth + 0.86, rise - cap, cavity)

    // Recessed vaulted arcade bays with fluted lotus columns & glazed ceramic sanctuary panels
    const wingWidth = (width - stairWidth - 0.86) / 2
    const count = i === 0 ? 8 : i === 1 ? 6 : i === 2 ? 4 : 3
    const bay = wingWidth / count
    const radius = bay * 0.315
    const spring = rise * 0.45
    const cutHeight = rise - cap
    const arch = save(archVoid(bay, cutHeight, radius, spring, cavity))
    const voussoirs = save(archBands(radius, 0.42, spring, 0.34))

    for (const side of [-1, 1]) {
      for (let j = 0; j < count; j++) {
        const x = side * (stairWidth / 2 + 0.43 + bay * (j + 0.5))
        add(arch, mats.wall, x, lower, front - cavity, 1, 1, 1)
        add(voussoirs, mats.trim, x, lower, front - 0.10)
        // Fluted Babylonian columns framing each arch
        for (const sign of [-1, 1]) {
          add(column, mats.carvedStone, x + sign * (radius + 0.22), lower, front + 0.04, 0.48, spring, 0.48)
          box(mats.lapisTile, x + sign * (radius + 0.22), lower + spring - 0.06, front + 0.06, 0.62, 0.22, 0.62)
          box(mats.gold, x + sign * (radius + 0.22), lower + spring + 0.08, front + 0.06, 0.68, 0.09, 0.68)
        }
        // Deep shadowed arched alcove with royal cobalt & gold decorative relief
        box(mats.inset, x, lower + cutHeight * 0.40, front - cavity + 0.06, radius * 2.22, cutHeight * 0.80, 0.12)
        if (j % 2 === 0) {
          box(mats.cobaltTile, x, lower + 1.15, front - cavity + 0.18, radius * 0.94, 2.1, 0.14)
          box(mats.gold, x, lower + 1.15, front - cavity + 0.26, 0.10, 1.96, 0.05)
          rosette(x, lower + spring + radius * 0.32, front - cavity + 0.18, Math.min(0.46, radius * 0.28))
        }
      }

      // Royal cobalt & turquoise glazed frieze bands along side & front parapets
      box(mats.inset, side * (width / 2 + 0.11), y - 0.68, z, 0.30, 0.34, depth)
      box(mats.lapisTile, side * (width / 2 + 0.15), y - 0.44, z, 0.26, 0.36, depth)
      box(mats.gold, side * (width / 2 + 0.19), y - 0.24, z, 0.16, 0.09, depth + 0.1)
      box(mats.trim, side * (width / 2 + 0.18), y - 0.14, z, 0.42, 0.18, depth + 0.12)

      box(mats.inset, side * (width + stairWidth) / 4, y - 0.66, front + 0.18, (width - stairWidth) / 2, 0.34, 0.40)
      box(mats.cobaltTile, side * (width + stairWidth) / 4, y - 0.42, front + 0.21, (width - stairWidth) / 2, 0.36, 0.44)
      box(mats.gold, side * (width + stairWidth) / 4, y - 0.22, front + 0.26, (width - stairWidth) / 2, 0.09, 0.48)
      box(mats.trim, side * (width + stairWidth) / 4, y - 0.12, front + 0.28, (width - stairWidth) / 2, 0.16, 0.56)

      // Stepped crenellated merlons along side terrace rims
      const sideMerlons = Math.max(4, Math.floor(depth / 7.5))
      for (let m = 0; m < sideMerlons; m++) {
        const mz = z - depth * 0.45 + (m / Math.max(1, sideMerlons - 1)) * (depth * 0.88)
        merlon(side * (width / 2 - 0.18), y, mz, 0.72, Math.PI / 2)
      }

      // Lush planter trough overflowing with hanging vines & bougainvillea along every cornice
      box(mats.trim, side * (width + stairWidth) / 4, y + 0.12, front - 0.42, wingWidth - 0.24, 0.26, 1.0)
      box(mats.earth, side * (width + stairWidth) / 4, y + 0.26, front - 0.42, wingWidth - 0.54, 0.08, 0.80)
      const creepers = low ? 8 : 16
      for (let j = 0; j < creepers; j++) {
        const t = (j + 0.22 + seed() * 0.52) / creepers
        const x = side * (stairWidth / 2 + 1.0 + (wingWidth - 2.0) * t)
        const variation = Math.floor(seed() * vineShapes.length)
        const size = 0.55 + seed() * 0.72
        const offset = seed() * 0.32
        add(vineShapes[variation], mats.vineMat, x, y + 0.22, front + 0.44 + offset, size, size, size, seed() * 0.6)
        const brush = Math.min(1.55, wingWidth / creepers * 0.78)
        add(shrubGeo, mats.foliage, x - 0.16, y + 0.26, front - 0.18, brush, 0.64 + 0.22 * seed(), 0.96, seed() * TAU, LUSH_GREENS[variation % LUSH_GREENS.length])
        add(shrubGeo, mats.foliage, x + 0.34, y + 0.26, front - 0.58, brush * 0.68, 0.48, 0.82, seed() * TAU, LUSH_GREENS[(variation + 2) % LUSH_GREENS.length])
        if (!low) {
          add(vineShapes[(variation + 1) % 3], mats.vineMat, x + 0.38, y + 0.20, front + 0.46,
            size * 0.88, size * 0.94, size * 0.88, seed() * 0.86)
          if (j % 2 === 0) {
            add(petal, j % 4 === 0 ? mats.blossomCrimson : mats.blossomGold,
              x + 0.14, y + 0.84, front - 0.08, 0.24, 0.20, 0.24, seed() * TAU)
          }
        }
        if (j % 3 === 0) {
          add(vineShapes[(variation + 1) % 3], mats.vineMat, side * (width / 2 + 0.28), y + 0.12,
            z + (seed() - 0.5) * (depth - 3), size, size * 1.18, size, Math.PI / 2)
        }
      }
    }

    // Grand central ceremonial staircases (aligned identically with babylon-layout.js ramps)
    const steps = Math.round(rise / 0.30)
    for (let step = 0; step < steps; step++) {
      const fraction = (step + 1) / steps
      const height = rise * fraction
      const t = (step + 0.5) / steps
      const stepZ = front + stairRun * (1 - t)
      const treadDepth = stairRun / steps + 0.045
      box(mats.wall, 0, lower + height / 2, stepZ, stairWidth, height, stairRun / steps + 0.015)
      box(mats.trim, 0, lower + height - 0.04, stepZ, stairWidth + 0.10, 0.095, treadDepth)
      // Royal inlaid lapis-lazuli runner straight up the center of every staircase
      box(mats.cobaltTile, 0, lower + height + 0.012, stepZ, stairWidth * 0.24, 0.025, treadDepth)
      for (const side of [-1, 1]) {
        const x = side * (stairWidth / 2 + 0.42)
        box(mats.wall, x, lower + height / 2 + 0.12, stepZ, 0.78, height + 0.24, stairRun / steps + 0.024)
        box(step % 4 === 0 ? mats.lapisTile : mats.trim, x, lower + height + 0.22, stepZ, 0.84, 0.12, stairRun / steps + 0.04)
      }
    }

    // Lush terrace garden beds, palms, cypresses, flowering pomegranates, fire braziers & waterfalls
    for (const side of [-1, 1]) {
      const first = stairWidth / 2 + (width - stairWidth) * 0.22
      const second = width / 2 - 5.32
      if (i < 3) {
        gardenBed(side * first, y, front - 3.12, 5.2, 3.3, true)
        gardenBed(side * second, y, front - 5.12, 5.6, 3.9, true)
      } else {
        gardenBed(side * 15.8, y, front - 2.8, 4.8, 3.9, true)
      }
      for (let j = 0; j < (i < 2 ? 5 : 3); j++) {
        const tz = front - 14.5 - j * (depth - 20) / 5
        gardenBed(side * (width / 2 - 3.8), y, tz, 4.9, 5.8, j % 2 === 0)
        if (j % 4 === 1) cypress(side * (width / 2 - 3.8), y + 0.26, tz, 4.6 + seed() * 2.0)
        if (j % 4 === 3) pomegranateTree(side * (width / 2 - 3.8), y + 0.26, tz, 4.6 + seed() * 1.8, j + i)
      }
      if (i < 3) {
        const x = side * (width * 0.5 - 8.9)
        const tz = front - 7.25
        gardenBed(x, y, tz, 5.5, 4.4, false)
        pomegranateTree(x, y + 0.28, tz, 4.6 + seed() * 1.6, i * 2 + Number(side > 0))
      }
      brazier(side * (stairWidth / 2 + 1.25), y, front - 1.35, 1.05)
      rosette(side * (stairWidth / 2 + 1.85), lower + Math.min(2.8, rise * 0.42), front + 0.30, 0.56)
      const fallX = (i === 0 ? 0.69 : i === 1 ? 0.53 : i === 2 ? 0.55 : 0.58) * width / 2
      waterfall(side * fallX, lower, y, front, i === 0 ? 4.4 : i === 1 ? 3.7 : 2.65)
    }
  }

  // Crowning Summit Sanctuary (Tier 4): Royal Ishtar Archway, Silk Canopy Pavilions & Golden Lotus Fountain!
  const top = TERRACES.at(-1).y
  const shrineZ = -30.5
  const gateRadius = 4.25
  const gateSpring = 4.35
  const gate = save(archVoid(23.2, 11.2, gateRadius, gateSpring, 3.6))
  const gateStone = save(archBands(gateRadius, 0.58, gateSpring, 0.48))
  add(gate, mats.cobaltTile, 0, top, shrineZ - 3.4)
  add(gateStone, mats.gold, 0, top + 0.03, shrineZ + 0.14)
  box(mats.lapisTile, 0, top + 11.35, shrineZ - 1.6, 23.9, 0.52, 4.1)
  box(mats.gold, 0, top + 11.68, shrineZ - 1.6, 24.4, 0.14, 4.25)
  box(mats.trim, 0, top + 11.88, shrineZ - 1.56, 24.8, 0.28, 4.4)

  // Stepped Babylonian merlons crowning the Ishtar Sanctuary Gate
  for (let m = -6; m <= 6; m++) {
    merlon(m * 1.78, top + 12.02, shrineZ - 1.56, 1.32)
  }

  // Flanking fluted colonnade pavilions with gently billowing crimson & saffron silk sun-canopies
  const canopyGeo = save(canopyGeometry(5.8, 13.8, 0.52))
  for (const side of [-1, 1]) {
    box(mats.lapisTile, side * 10.1, top + 4.9, shrineZ + 0.14, 0.80, 9.8, 0.62)
    box(mats.trim, side * 10.1, top + 0.28, shrineZ + 0.20, 1.18, 0.54, 1.02)
    box(mats.gold, side * 10.1, top + 9.75, shrineZ + 0.18, 1.05, 0.40, 0.88)
    add(column, mats.gold, side * (gateRadius + 0.34), top, shrineZ + 0.20, 0.44, gateSpring, 0.44)
    for (let j = 0; j < 3; j++) {
      rosette(side * 7.1, top + 2.75 + j * 2.45, shrineZ + 0.18, 0.74)
    }
    for (let j = 0; j < 4; j++) {
      const alcoveZ = -19.8 - j * 4.5
      const x = side * 14.0
      add(column, mats.carvedStone, x, top, alcoveZ, 0.62, 6.4, 0.62)
      box(mats.lapisTile, x, top + 6.45, alcoveZ, 0.96, 0.38, 0.96)
      box(mats.gold, x, top + 6.72, alcoveZ, 1.08, 0.14, 1.08)
    }
    box(mats.lapisTile, side * 14.0, top + 7.05, -26.55, 1.24, 0.52, 15.2)
    box(mats.trim, side * 14.0, top + 7.42, -26.55, 1.56, 0.24, 15.8)

    // Billowing royal silk sun-canopy spanning from the colonnade inward
    const awning = new THREE.Mesh(canopyGeo, side < 0 ? mats.silkCrimson : mats.silkSaffron)
    awning.position.set(side * 11.4, top + 6.95, -26.55)
    awning.castShadow = !low
    world.add(awning)

    brazier(side * 5.75, top, shrineZ + 2.35, 1.28)
  }

  // Summit ceremonial mosaic carpet & Sacred Lotus Reflecting Pool with sculpted tiered fountain
  box(mats.trim, 0, top + 0.04, -22.2, 10.6, 0.06, 14.0)
  box(mats.cobaltTile, 0, top + 0.08, -22.2, 1.45, 0.03, 13.8)
  box(mats.gold, -0.82, top + 0.085, -22.2, 0.14, 0.03, 13.8)
  box(mats.gold, 0.82, top + 0.085, -22.2, 0.14, 0.03, 13.8)
  pool(0, top, -37.2, 9.4, 4.8)

  // Sculpted 3-tier golden lotus fountain in the summit reflecting pool
  add(column, mats.bronze, 0, top + 0.15, -37.2, 0.65, 2.2, 0.65)
  add(brazierBowl, mats.gold, 0, top + 1.45, -37.2, 2.2, 0.85, 2.2)
  add(brazierBowl, mats.bronze, 0, top + 2.35, -37.2, 1.35, 0.70, 1.35)
  add(petal, mats.gold, 0, top + 3.25, -37.2, 0.36, 0.58, 0.36)
  mistOrigins.push({ x: 0, y: top + 1.2, z: -37.2, width: 2.2 })

  for (const side of [-1, 1]) {
    gardenBed(side * 9.8, top, -36.4, 4.6, 5.2, false)
    cypress(side * 9.8, top + 0.28, -36.4, 5.8)
  }
  // Rear glazed sanctuary altar wall
  box(mats.inset, 0, top + 1.28, -40.2, 13.2, 2.52, 0.78)
  box(mats.cobaltTile, 0, top + 1.56, -39.78, 10.4, 1.58, 0.16)
  box(mats.gold, 0, top + 2.42, -40.2, 13.4, 0.14, 0.96)
  box(mats.trim, 0, top + 2.60, -40.2, 13.6, 0.24, 1.04)
  rosette(0, top + 1.56, -39.62, 0.96)

  // Grand Ground-Level Entrance Plaza: Winged Guardian Lions, Palm Gardens & Ceremonial Fire Braziers
  for (const side of [-1, 1]) {
    guardianStatue(side * 12.2, 0, 56.5, side)
    gardenBed(side * 28.0, 0, 45.8, 4.4, 4.8, true)
    gardenBed(side * 16.5, 0, 47.6, 5.0, 5.6, true)
    brazier(side * 11.4, 0, 61.5, 1.32)
    brazier(side * 11.4, 0, 74.0, 1.15)
  }

  // Finalize all batched instanced meshes
  const dummy = new THREE.Object3D()
  const tint = new THREE.Color()
  for (const { geometry, material, elements } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, elements.length)
    const isFire = material === mats.fire
    mesh.receiveShadow = !isFire
    mesh.castShadow = !low && !isFire
    for (const [i, item] of elements.entries()) {
      dummy.position.set(item.x, item.y, item.z)
      dummy.rotation.set(item.rx, item.ry, item.rz)
      dummy.scale.set(item.sx, item.sy, item.sz)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      if (item.tint) mesh.setColorAt(i, tint.set(item.tint))
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    world.add(mesh)
  }

  const mist = createWaterfallMist(mistOrigins, daylight, low)
  world.add(mist.points)

  return {
    update(time) {
      daylight.value = Number.isFinite(time) ? time : 0
    },
    dispose() {
      world.removeFromParent()
      world.traverse(object => { if (object.isInstancedMesh) object.dispose() })
      mist.geometry.dispose()
      mist.material.dispose()
      mats.dispose()
      for (const resource of resources) resource.dispose()
      world.clear()
    },
  }
}
