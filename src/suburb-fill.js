import * as THREE from 'three'
import earcut from 'earcut'

const ZOOM = 14
const TILES = 2 ** ZOOM
const EARTH_DIAMETER = 12_742_000
const METERS_PER_DEG_LAT = 111_195
const TAU = Math.PI * 2

const QUALITY_RANGE = {
  low: { inner: 165, outer: 280, maxTiles: 4 },
  balanced: { inner: 240, outer: 410, maxTiles: 6 },
  high: { inner: 310, outer: 520, maxTiles: 9 },
}

// Curated Google-3D showcase areas where Auto mode stays hands-off so Google's
// scanned photogrammetry skyscrapers and bridges shine completely untouched.
const SHOWCASE_3D_CORES = [
  { lat: 40.7587, lon: -73.9787, radius: 5500 }, // Midtown Manhattan / NYC
  { lat: 37.8199, lon: -122.4783, radius: 4200 }, // Golden Gate / SF
  { lat: 48.8584, lon: 2.2945, radius: 4800 }, // Paris / Eiffel Tower
  { lat: 35.6812, lon: 139.7671, radius: 6000 }, // Tokyo Station
  { lat: 51.5007, lon: -0.1246, radius: 4800 }, // London / Big Ben
  { lat: 41.8827, lon: -87.6233, radius: 4500 }, // Chicago / Cloud Gate
  { lat: 41.8902, lon: 12.4922, radius: 3800 }, // Rome / Colosseum
  { lat: 41.4036, lon: 2.1744, radius: 4200 }, // Barcelona / Sagrada Familia
  { lat: -33.8568, lon: 151.2153, radius: 4200 }, // Sydney Opera House
  { lat: 36.0544, lon: -112.1401, radius: 8000 }, // Grand Canyon
  { lat: 32.5421, lon: 44.4210, radius: 4500 }, // Ancient Babylon ruins & modern Hillah edge
  { lat: 36.4510, lon: 28.2278, radius: 2200 }, // Mandraki Harbor, Rhodes (Colossus of Rhodes)
]

const HOUSE_PALETTES = [
  [0.91, 0.89, 0.84], // warm cream siding
  [0.83, 0.85, 0.81], // soft sage clapboard
  [0.78, 0.82, 0.86], // colonial slate-blue
  [0.87, 0.82, 0.75], // warm sand stucco
  [0.82, 0.75, 0.68], // cedar tan
  [0.77, 0.64, 0.58], // muted colonial brick
  [0.86, 0.86, 0.85], // crisp light grey
  [0.89, 0.85, 0.78], // warm parchment
]

const COMMERCIAL_PALETTES = [
  [0.78, 0.76, 0.72], // warm architectural concrete
  [0.72, 0.73, 0.75], // light precast slate
  [0.80, 0.74, 0.66], // desert stucco / sandstone
  [0.69, 0.66, 0.63], // weathered limestone
]

const ROOF_PALETTES = [
  [0.30, 0.32, 0.35], // charcoal architectural shingle
  [0.38, 0.33, 0.29], // weathered cedar brown
  [0.44, 0.42, 0.39], // warm slate grey
  [0.31, 0.36, 0.38], // forest slate
  [0.45, 0.32, 0.29], // muted terracotta shingle
]

const FLAT_ROOF_PALETTES = [
  [0.54, 0.54, 0.52],
  [0.48, 0.50, 0.51],
  [0.58, 0.55, 0.50],
]

const OAK_COLORS = [
  new THREE.Color('#4d7d3c'),
  new THREE.Color('#5d8d44'),
  new THREE.Color('#426e37'),
  new THREE.Color('#699247'),
  new THREE.Color('#557f3e'),
]

const PINE_COLORS = [
  new THREE.Color('#2d593c'),
  new THREE.Color('#356646'),
  new THREE.Color('#284f36'),
  new THREE.Color('#3d6f4b'),
]

const YARD_COLORS = [
  new THREE.Color('#669145'),
  new THREE.Color('#779b49'),
  new THREE.Color('#5a8540'),
  new THREE.Color('#8a9849'),
  new THREE.Color('#6f8f4e'),
]

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

function hashNoise(a, b) {
  let value = Math.imul(a | 0, 1597334677) ^ Math.imul(b | 0, 3812015801)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296
}

function tileCoordToLatLon(tile, px, py) {
  const lon = ((tile.x + px / tile.extent) / TILES) * 360 - 180
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + py / tile.extent) / TILES))) * 180 / Math.PI
  return { lat, lon }
}

function wrappedLonDelta(lonA, lonB) {
  let diff = lonA - lonB
  if (diff > 180) diff -= 360
  if (diff < -180) diff += 360
  return diff
}

function nearShowcaseCore(lat, lon) {
  const cosLat = Math.max(0.05, Math.cos(lat * Math.PI / 180))
  for (const core of SHOWCASE_3D_CORES) {
    const dy = (lat - core.lat) * METERS_PER_DEG_LAT
    if (Math.abs(dy) > core.radius) continue
    const dx = wrappedLonDelta(lon, core.lon) * METERS_PER_DEG_LAT * cosLat
    if (dx * dx + dy * dy <= core.radius * core.radius) return true
  }
  return false
}

function createFacadeTexture() {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  // Base clapboard siding (neutral bright grey so vertex color tints cleanly)
  ctx.fillStyle = '#e5e3de'
  ctx.fillRect(0, 0, size, size)

  // Horizontal clapboard siding lines with subtle top highlight & bottom shadow
  const plankHeight = 16
  for (let y = 0; y < size; y += plankHeight) {
    const shade = 224 + ((y * 17) % 11)
    ctx.fillStyle = `rgb(${shade}, ${shade - 1}, ${shade - 4})`
    ctx.fillRect(0, y, size, plankHeight)
    ctx.fillStyle = 'rgba(42, 46, 52, 0.16)'
    ctx.fillRect(0, y + plankHeight - 2, size, 2)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
    ctx.fillRect(0, y, size, 1)
  }

  // Subtle top soffit/fascia band and corner vertical trim boards
  ctx.fillStyle = '#f2f1ec'
  ctx.fillRect(0, 0, 12, size)
  ctx.fillRect(size - 12, 0, 12, size)
  ctx.fillRect(0, 0, size, 14)

  // Two stories of crisp residential double-hung windows (2 columns x 2 rows)
  const cols = [98, 314]
  const rows = [62, 296]
  const winW = 100
  const winH = 138
  for (const ry of rows) {
    for (const cx of cols) {
      // Subtle drop shadow under sill & casing
      ctx.fillStyle = 'rgba(28, 33, 40, 0.28)'
      ctx.fillRect(cx - 8, ry + 6, winW + 16, winH + 14)

      // Crisp white exterior window casing & sill
      ctx.fillStyle = '#f4f3ef'
      ctx.fillRect(cx - 8, ry - 8, winW + 16, winH + 16)
      ctx.fillRect(cx - 12, ry + winH + 6, winW + 24, 10)

      // Subtle decorative side shutters (soft slate tone)
      ctx.fillStyle = 'rgba(72, 82, 92, 0.34)'
      ctx.fillRect(cx - 32, ry - 4, 22, winH + 8)
      ctx.fillRect(cx + winW + 10, ry - 4, 22, winH + 8)

      // Recessed glass with sky reflection gradient & subtle interior curtain warmth
      const glass = ctx.createLinearGradient(cx, ry, cx + winW * 0.4, ry + winH)
      glass.addColorStop(0, '#5a7284')
      glass.addColorStop(0.42, '#3d505e')
      glass.addColorStop(0.55, '#4c5e6c')
      glass.addColorStop(1, '#2a3742')
      ctx.fillStyle = glass
      ctx.fillRect(cx, ry, winW, winH)

      // Subtle soft interior curtain glow on upper pane
      ctx.fillStyle = 'rgba(235, 224, 198, 0.16)'
      ctx.fillRect(cx + 4, ry + 4, 24, winH - 8)
      ctx.fillRect(cx + winW - 28, ry + 4, 24, winH - 8)

      // Window muntins / sash bars
      ctx.fillStyle = '#eeece6'
      ctx.fillRect(cx, ry + winH * 0.49, winW, 7)
      ctx.fillRect(cx + winW * 0.48, ry, 5, winH)
    }
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function createRoofTexture() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#c8c6c2'
  ctx.fillRect(0, 0, size, size)

  const rowH = 16
  const tabW = 32
  for (let row = 0; row < size / rowH; row++) {
    const y = row * rowH
    const offset = (row % 2) * (tabW / 2)
    for (let x = -tabW; x < size + tabW; x += tabW) {
      const jitter = Math.floor(hashNoise(x + 91, row * 37) * 26) - 13
      const v = clamp(202 + jitter, 175, 228)
      ctx.fillStyle = `rgb(${v}, ${v}, ${v - 2})`
      ctx.fillRect(x + offset, y, tabW - 1, rowH - 2)
      ctx.fillStyle = 'rgba(20, 22, 26, 0.25)'
      ctx.fillRect(x + offset, y + rowH - 2, tabW, 2)
      ctx.fillRect(x + offset + tabW - 1, y, 1, rowH)
    }
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function applySuburbFadeShader(material, sharedUniforms, { sway = 0 } = {}) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uSuburbFade = sharedUniforms.fade
    shader.uniforms.uSuburbInner = sharedUniforms.inner
    shader.uniforms.uSuburbOuter = sharedUniforms.outer
    shader.uniforms.uSuburbTime = sharedUniforms.time
    shader.uniforms.uSway = { value: sway }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSuburbTime;
        uniform float uSway;
        varying float vSuburbDist;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (uSway > 0.0) {
          vec3 instOrigin = vec3(0.0);
          #ifdef USE_INSTANCING
            instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float phase = uSuburbTime * 1.65 + (instOrigin.x + instOrigin.z) * 0.17;
          float flex = max(0.0, transformed.y) * uSway;
          transformed.x += sin(phase) * 0.065 * flex;
          transformed.z += cos(phase * 0.83 + 1.1) * 0.052 * flex;
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 suburbWorldPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          suburbWorldPos = instanceMatrix * suburbWorldPos;
        #endif
        suburbWorldPos = modelMatrix * suburbWorldPos;
        vSuburbDist = length(suburbWorldPos.xz);`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSuburbFade;
        uniform float uSuburbInner;
        uniform float uSuburbOuter;
        varying float vSuburbDist;
        float suburbBayer4(vec2 p) {
          vec2 c = floor(mod(p, 4.0));
          int idx = int(c.x) + int(c.y) * 4;
          if (idx == 0) return 0.0625;
          if (idx == 1) return 0.5625;
          if (idx == 2) return 0.1875;
          if (idx == 3) return 0.6875;
          if (idx == 4) return 0.8125;
          if (idx == 5) return 0.3125;
          if (idx == 6) return 0.9375;
          if (idx == 7) return 0.4375;
          if (idx == 8) return 0.2500;
          if (idx == 9) return 0.7500;
          if (idx == 10) return 0.1250;
          if (idx == 11) return 0.6250;
          if (idx == 12) return 1.0000;
          if (idx == 13) return 0.5000;
          if (idx == 14) return 0.8750;
          return 0.3750;
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float suburbVis = uSuburbFade * (1.0 - smoothstep(uSuburbInner, uSuburbOuter, vSuburbDist));
        if (suburbVis < 0.01 || (suburbVis < 0.995 && suburbVis < suburbBayer4(gl_FragCoord.xy))) discard;
        #include <dithering_fragment>`,
      )
  }
  material.customProgramCacheKey = () => `suburb-fill-${sway > 0 ? 'sway' : 'rigid'}`
  return material
}

function mergeSimpleGeometries(parts) {
  const positions = []
  const normals = []
  const colors = []
  const indices = []
  let vertexOffset = 0
  for (const { geometry, tint } of parts) {
    const g = geometry.index ? geometry : geometry.toNonIndexed()
    const pos = g.getAttribute('position')
    const norm = g.getAttribute('normal')
    const idx = g.getIndex()
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      positions.push(pos.getX(i), y, pos.getZ(i))
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i))
      // Bake soft vertical ambient occlusion into crown/trunk vertices
      const shade = clamp(0.76 + y * 0.28, 0.68, 1.12)
      colors.push(tint[0] * shade, tint[1] * shade, tint[2] * shade)
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) indices.push(vertexOffset + idx.getX(i))
    } else {
      for (let i = 0; i < pos.count; i++) indices.push(vertexOffset + i)
    }
    vertexOffset += pos.count
    geometry.dispose()
  }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  merged.setIndex(indices)
  return merged
}

function jitterGeometry(geometry, amount, seed) {
  const pos = geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const n = hashNoise(Math.round(x * 131 + seed * 17), Math.round(y * 197 + z * 233))
    const scale = 1 + (n - 0.5) * amount
    pos.setXYZ(i, x * scale, y * (1 + (n - 0.5) * amount * 0.6), z * scale)
  }
  geometry.computeVertexNormals()
  return geometry
}

function createTreeArchetypes() {
  // 1. Broadleaf Oak / Maple (trunk + 5 organic overlapping foliage clusters)
  const oakTrunk = new THREE.CylinderGeometry(0.11, 0.24, 0.56, 7)
  oakTrunk.translate(0, 0.22, 0)
  const oakCrownParts = [
    { pos: [0, 0.72, 0], scale: [0.34, 0.25, 0.34], tint: [1.0, 1.04, 0.96], seed: 11 },
    { pos: [0.18, 0.64, 0.12], scale: [0.24, 0.19, 0.24], tint: [0.95, 0.99, 0.92], seed: 23 },
    { pos: [-0.19, 0.66, 0.08], scale: [0.25, 0.20, 0.23], tint: [1.03, 1.05, 0.98], seed: 37 },
    { pos: [0.05, 0.62, -0.19], scale: [0.24, 0.19, 0.24], tint: [0.90, 0.95, 0.89], seed: 53 },
    { pos: [-0.04, 0.86, -0.02], scale: [0.22, 0.18, 0.22], tint: [1.08, 1.10, 1.00], seed: 71 },
  ].map(({ pos, scale, tint, seed }) => {
    const g = jitterGeometry(new THREE.IcosahedronGeometry(1, 1), 0.24, seed)
    g.scale(scale[0], scale[1], scale[2])
    g.translate(pos[0], pos[1], pos[2])
    return { geometry: g, tint }
  })
  const oakCrown = mergeSimpleGeometries(oakCrownParts)

  // 2. Evergreen Pine / Spruce (slim trunk + 4 ruffled conical tiers)
  const pineTrunk = new THREE.CylinderGeometry(0.08, 0.19, 0.68, 6)
  pineTrunk.translate(0, 0.28, 0)
  const pineCrownParts = [
    { y: 0.36, r: 0.28, h: 0.30, tint: [0.88, 0.93, 0.90], seed: 13 },
    { y: 0.56, r: 0.24, h: 0.28, tint: [0.95, 0.99, 0.95], seed: 29 },
    { y: 0.74, r: 0.18, h: 0.26, tint: [1.02, 1.05, 1.00], seed: 47 },
    { y: 0.89, r: 0.12, h: 0.22, tint: [1.08, 1.10, 1.04], seed: 67 },
  ].map(({ y, r, h, tint, seed }) => {
    const g = jitterGeometry(new THREE.ConeGeometry(r, h, 7, 1), 0.16, seed)
    g.translate(0, y, 0)
    return { geometry: g, tint }
  })
  const pineCrown = mergeSimpleGeometries(pineCrownParts)

  // 3. Ornamental / Birch Yard Tree (lighter airy multi-lobe crown)
  const yardTrunk = new THREE.CylinderGeometry(0.08, 0.17, 0.54, 6)
  yardTrunk.translate(0, 0.21, 0)
  const yardCrownParts = [
    { pos: [0, 0.68, 0], scale: [0.27, 0.24, 0.27], tint: [1.04, 1.06, 0.98], seed: 19 },
    { pos: [0.14, 0.62, -0.09], scale: [0.19, 0.18, 0.19], tint: [0.96, 1.00, 0.93], seed: 41 },
    { pos: [-0.14, 0.65, 0.11], scale: [0.20, 0.18, 0.20], tint: [1.06, 1.08, 1.00], seed: 61 },
  ].map(({ pos, scale, tint, seed }) => {
    const g = jitterGeometry(new THREE.DodecahedronGeometry(1, 0), 0.18, seed)
    g.scale(scale[0], scale[1], scale[2])
    g.translate(pos[0], pos[1], pos[2])
    return { geometry: g, tint }
  })
  const yardCrown = mergeSimpleGeometries(yardCrownParts)

  return {
    oak: { trunk: oakTrunk, crown: oakCrown },
    pine: { trunk: pineTrunk, crown: pineCrown },
    yard: { trunk: yardTrunk, crown: yardCrown },
  }
}

function createMeshBuffers() {
  return { positions: [], normals: [], uvs: [], colors: [], indices: [] }
}

function pushTriangle(buf, a, b, c, uvA, uvB, uvC, colA, colB, colC) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2]
  let nx = aby * acz - abz * acy
  let ny = abz * acx - abx * acz
  let nz = abx * acy - aby * acx
  const len = Math.hypot(nx, ny, nz)
  if (len < 1e-6) return
  nx /= len; ny /= len; nz /= len
  const base = buf.positions.length / 3
  buf.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
  buf.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
  buf.uvs.push(uvA[0], uvA[1], uvB[0], uvB[1], uvC[0], uvC[1])
  buf.colors.push(
    colA[0], colA[1], colA[2],
    colB[0], colB[1], colB[2],
    colC[0], colC[1], colC[2],
  )
  buf.indices.push(base, base + 1, base + 2)
}

function finalizeBufferGeometry(buf) {
  if (!buf.indices.length) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3))
  geometry.setIndex(buf.indices)
  geometry.computeBoundingSphere()
  return geometry
}

function signedArea2D(points) {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    area += a.x * b.z - b.x * a.z
  }
  return area * 0.5
}

// Compute a pitched gable roof for rectangular residential footprints up to 11.5m tall.
function computeSuburbanGable(building, toLocal) {
  if (building.gable) {
    const walls = building.gable.walls.map(p => {
      const l = toLocal(p.x, p.y)
      return { x: l.x, z: l.z, y: p.z }
    })
    const triangles = building.gable.triangles.map(tri => tri.map(p => {
      const l = toLocal(p.x, p.y)
      return { x: l.x, z: l.z, y: p.z }
    }))
    return { walls, triangles, eave: building.gable.eave }
  }
  const ring = building.rings[0]
  if (building.rings.length !== 1 || ring.length !== 4 || building.bottom !== 0
    || building.height < 3.4 || building.height > 11.5) return null
  const pts = ring.map(p => toLocal(p.x, p.y))
  const edges = pts.map((p, i) => {
    const next = pts[(i + 1) % 4]
    return [next.x - p.x, next.z - p.z]
  })
  const lengths = edges.map(([dx, dz]) => Math.hypot(dx, dz))
  const side0 = (lengths[0] + lengths[2]) * 0.5
  const side1 = (lengths[1] + lengths[3]) * 0.5
  const width = Math.min(side0, side1)
  const length = Math.max(side0, side1)
  if (width < 4 || width * length > 680) return null
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    const dot = edges[i][0] * edges[j][0] + edges[i][1] * edges[j][1]
    if (Math.abs(dot) > lengths[i] * lengths[j] * 0.24) return null
  }
  const axis = side0 > side1 ? 0 : 1
  const pitchRise = Math.min(building.height * 0.36, clamp(width * 0.21, 1.1, 2.8))
  const eave = building.roof - pitchRise
  const [a, b, c, d] = [0, 1, 2, 3].map(idx => {
    const p = pts[(idx + axis) % 4]
    return { x: p.x, z: p.z, y: eave }
  })
  const ridgeA = { x: (a.x + d.x) * 0.5, z: (a.z + d.z) * 0.5, y: building.roof }
  const ridgeB = { x: (b.x + c.x) * 0.5, z: (b.z + c.z) * 0.5, y: building.roof }
  return {
    eave,
    walls: [a, b, ridgeB, c, d, ridgeA],
    triangles: [[a, b, ridgeB], [a, ridgeB, ridgeA], [ridgeA, ridgeB, c], [ridgeA, c, d]],
  }
}

export class SuburbFill {
  constructor(archetypes = createTreeArchetypes()) {
    this.archetypes = archetypes
    this.sharedUniforms = {
      fade: { value: 0 },
      inner: { value: QUALITY_RANGE.balanced.inner },
      outer: { value: QUALITY_RANGE.balanced.outer },
      time: { value: 0 },
    }
    this.facadeTexture = createFacadeTexture()
    this.roofTexture = createRoofTexture()

    this.wallMaterial = applySuburbFadeShader(new THREE.MeshStandardMaterial({
      map: this.facadeTexture,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
      side: THREE.FrontSide,
    }), this.sharedUniforms)

    this.pitchedRoofMaterial = applySuburbFadeShader(new THREE.MeshStandardMaterial({
      map: this.roofTexture,
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }), this.sharedUniforms)

    this.flatRoofMaterial = applySuburbFadeShader(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }), this.sharedUniforms)

    this.commercialWallMaterial = applySuburbFadeShader(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.04,
      side: THREE.FrontSide,
    }), this.sharedUniforms)

    this.trunkMaterial = applySuburbFadeShader(new THREE.MeshStandardMaterial({
      color: '#5c4a38',
      roughness: 0.96,
      metalness: 0.0,
    }), this.sharedUniforms, { sway: 0.14 })

    this.foliageMaterial = applySuburbFadeShader(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
    }), this.sharedUniforms, { sway: 0.85 })

    // Shared group that can be rendered in chase scene (for true player depth occlusion)
    // OR mounted temporarily inside firstPersonScene for crisp non-clipping FP view.
    this.root = new THREE.Group()
    this.root.name = 'suburb-fill-root'
    this.root.visible = false

    this.fpScene = new THREE.Scene()
    this.fpScene.add(new THREE.HemisphereLight(0xd9ecff, 0x6f6e5c, 1.95))
    const fpSun = new THREE.DirectionalLight(0xfff4df, 2.35)
    fpSun.position.set(-40, 75, 45)
    this.fpScene.add(fpSun)
    this.fpCamera = new THREE.PerspectiveCamera(45, 1, 0.25, 1600)
    this.fpTarget = new THREE.Vector3()

    this.tileCache = new Map()
    this.quality = 'balanced'
    this.mode = 'auto' // 'auto' | 'on' | 'off'
    this.fade = 0
    this.active = false
    this.autoSuppressedByCity = false
    this.dummy = new THREE.Object3D()
    this.tempColor = new THREE.Color()
  }

  setQuality(name) {
    if (!QUALITY_RANGE[name]) return
    this.quality = name
    const range = QUALITY_RANGE[name]
    this.sharedUniforms.inner.value = range.inner
    this.sharedUniforms.outer.value = range.outer
  }

  setMode(mode) {
    if (['auto', 'on', 'off'].includes(mode)) this.mode = mode
  }

  buildTileRecord(tile) {
    const anchor = tileCoordToLatLon(tile, tile.extent * 0.5, tile.extent * 0.5)
    const lonMeters = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(anchor.lat * Math.PI / 180))
    const toLocal = (px, py) => {
      const { lat, lon } = tileCoordToLatLon(tile, px, py)
      return {
        x: wrappedLonDelta(lon, anchor.lon) * lonMeters,
        z: -(lat - anchor.lat) * METERS_PER_DEG_LAT,
      }
    }

    const wallBuf = createMeshBuffers()
    const commercialBuf = createMeshBuffers()
    const pitchedBuf = createMeshBuffers()
    const flatBuf = createMeshBuffers()

    const buildings = tile.suburbBuildings ?? []
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi]
      const paletteIndex = Math.floor(b.seed * HOUSE_PALETTES.length * 7) % HOUSE_PALETTES.length
      const wallCol = HOUSE_PALETTES[paletteIndex]
      const wallAoCol = [wallCol[0] * 0.72, wallCol[1] * 0.72, wallCol[2] * 0.70]
      const gable = computeSuburbanGable(b, toLocal)
      const wallBase = b.floor - 2.6

      if (gable) {
        const roofCol = ROOF_PALETTES[Math.floor(b.seed * 31) % ROOF_PALETTES.length]
        // Compute centroid to expand eaves outward by 0.34m for realistic roof overhang
        let cx = 0, cz = 0
        for (const p of gable.walls) { cx += p.x; cz += p.z }
        cx /= gable.walls.length
        cz /= gable.walls.length
        const overhang = point => {
          const dx = point.x - cx
          const dz = point.z - cz
          const d = Math.hypot(dx, dz) || 1
          const expand = Math.abs(point.y - gable.eave) < 0.05 ? 0.36 : 0.20
          return [point.x + (dx / d) * expand, point.y + 0.02, point.z + (dz / d) * expand]
        }
        for (const [ti, tri] of gable.triangles.entries()) {
          const p0 = overhang(tri[0])
          const p1 = overhang(tri[1])
          const p2 = overhang(tri[2])
          // Ensure roof normal points upward (+Y)
          const crossY = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2])
          const a = p0
          const bPt = crossY >= 0 ? p1 : p2
          const cPt = crossY >= 0 ? p2 : p1
          const slopeShade = ti < 2 ? 1.06 : 0.88
          const rc = [roofCol[0] * slopeShade, roofCol[1] * slopeShade, roofCol[2] * slopeShade]
          pushTriangle(
            pitchedBuf, a, bPt, cPt,
            [a[0] * 0.32, a[2] * 0.32],
            [bPt[0] * 0.32, bPt[2] * 0.32],
            [cPt[0] * 0.32, cPt[2] * 0.32],
            rc, rc, rc,
          )
        }

        // Gable walls
        const wallRing = signedArea2D(gable.walls) < 0 ? gable.walls : [...gable.walls].reverse()
        let uCursor = 0
        for (let i = 0; i < wallRing.length; i++) {
          const p0 = wallRing[i]
          const p1 = wallRing[(i + 1) % wallRing.length]
          const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
          if (segLen < 0.1) continue
          const u0 = uCursor / 4.2
          const u1 = (uCursor + segLen) / 4.2
          const vBase = (wallBase - b.floor) / 3.4
          const vTop0 = (p0.y - b.floor) / 3.4
          const vTop1 = (p1.y - b.floor) / 3.4
          const a0 = [p0.x, wallBase, p0.z]
          const a1 = [p1.x, wallBase, p1.z]
          const b1 = [p1.x, p1.y, p1.z]
          const b0 = [p0.x, p0.y, p0.z]
          pushTriangle(wallBuf, a0, a1, b1, [u0, vBase], [u1, vBase], [u1, vTop1], wallAoCol, wallAoCol, wallCol)
          pushTriangle(wallBuf, a0, b1, b0, [u0, vBase], [u1, vTop1], [u0, vTop0], wallAoCol, wallCol, wallCol)
          uCursor += segLen
        }
      } else {
        // Non-rectangular residential home or larger commercial/monument building
        const localRings = b.rings.map(ring => ring.map(p => toLocal(p.x, p.y)))
        const outer = localRings[0]
        const footprintArea = Math.abs(signedArea2D(outer))
        // Skip colossal ruin compounds, stadiums, or mega-warehouses so Suburb Fill never boxes over landmarks.
        if (footprintArea > 5500) continue
        const isHouseSized = footprintArea <= 680 && b.height <= 11.5
        const targetWallBuf = isHouseSized ? wallBuf : commercialBuf
        const activeWallCol = isHouseSized
          ? wallCol
          : COMMERCIAL_PALETTES[Math.floor(b.seed * COMMERCIAL_PALETTES.length * 13) % COMMERCIAL_PALETTES.length]
        const activeAoCol = [activeWallCol[0] * 0.74, activeWallCol[1] * 0.74, activeWallCol[2] * 0.72]
        const residentialRoof = isHouseSized && b.height <= 10.5
        const roofCol = residentialRoof
          ? ROOF_PALETTES[Math.floor(b.seed * 31) % ROOF_PALETTES.length]
          : FLAT_ROOF_PALETTES[Math.floor(b.seed * 17) % FLAT_ROOF_PALETTES.length]

        // Roof cap via earcut
        const flatCoords = []
        const holes = []
        const flatVerts = []
        for (let r = 0; r < localRings.length; r++) {
          if (r > 0) holes.push(flatCoords.length / 2)
          for (const p of localRings[r]) {
            flatCoords.push(p.x, p.z)
            flatVerts.push([p.x, b.roof, p.z])
          }
        }
        const roofIndices = earcut(flatCoords, holes)
        const targetBuf = residentialRoof ? pitchedBuf : flatBuf
        for (let i = 0; i < roofIndices.length; i += 3) {
          const p0 = flatVerts[roofIndices[i]]
          const p1 = flatVerts[roofIndices[i + 1]]
          const p2 = flatVerts[roofIndices[i + 2]]
          const crossY = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2])
          const a = p0
          const bPt = crossY >= 0 ? p1 : p2
          const cPt = crossY >= 0 ? p2 : p1
          pushTriangle(
            targetBuf, a, bPt, cPt,
            [a[0] * 0.28, a[2] * 0.28],
            [bPt[0] * 0.28, bPt[2] * 0.28],
            [cPt[0] * 0.28, cPt[2] * 0.28],
            roofCol, roofCol, roofCol,
          )
        }

        // Walls for each ring (outer oriented CCW in X/-Z, holes opposite)
        for (let r = 0; r < localRings.length; r++) {
          const rawRing = localRings[r]
          const area = signedArea2D(rawRing)
          const wantNegative = r === 0
          const ring = (area < 0) === wantNegative ? rawRing : [...rawRing].reverse()
          let uCursor = 0
          const vBase = (wallBase - b.floor) / 3.4
          const vTop = (b.roof - b.floor) / 3.4
          for (let i = 0; i < ring.length; i++) {
            const p0 = ring[i]
            const p1 = ring[(i + 1) % ring.length]
            const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
            if (segLen < 0.1) continue
            const u0 = uCursor / 4.2
            const u1 = (uCursor + segLen) / 4.2
            const a0 = [p0.x, wallBase, p0.z]
            const a1 = [p1.x, wallBase, p1.z]
            const b1 = [p1.x, b.roof, p1.z]
            const b0 = [p0.x, b.roof, p0.z]
            pushTriangle(targetWallBuf, a0, a1, b1, [u0, vBase], [u1, vBase], [u1, vTop], activeAoCol, activeAoCol, activeWallCol)
            pushTriangle(targetWallBuf, a0, b1, b0, [u0, vBase], [u1, vTop], [u0, vTop], activeAoCol, activeWallCol, activeWallCol)
            uCursor += segLen
          }
        }
      }
    }

    const group = new THREE.Group()
    const geometries = []
    const addMerged = (buf, material) => {
      const geo = finalizeBufferGeometry(buf)
      if (!geo) return
      geometries.push(geo)
      const mesh = new THREE.Mesh(geo, material)
      mesh.frustumCulled = false
      group.add(mesh)
    }
    addMerged(wallBuf, this.wallMaterial)
    addMerged(commercialBuf, this.commercialWallMaterial)
    addMerged(pitchedBuf, this.pitchedRoofMaterial)
    addMerged(flatBuf, this.flatRoofMaterial)

    // Partition trees into 3 instanced archetypes (Oak, Pine, Yard ornamental)
    const oaks = []
    const pines = []
    const yards = []
    const trees = tile.suburbTrees ?? []
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i]
      const loc = toLocal(t.x, t.y)
      const entry = { x: loc.x, y: t.ground - 0.55, z: loc.z, seed: t.seed, woodland: t.woodland, yard: t.yard }
      if (t.yard) {
        if (t.seed < 0.24) pines.push(entry)
        else if (t.seed < 0.62) yards.push(entry)
        else oaks.push(entry)
      } else if (t.woodland && hashNoise(Math.floor(t.seed * 65536), tile.y + i) < 0.36) {
        pines.push(entry)
      } else {
        oaks.push(entry)
      }
    }

    const addInstancedTrees = (list, archetype, palette, minH, maxH) => {
      if (!list.length) return
      const trunkMesh = new THREE.InstancedMesh(archetype.trunk, this.trunkMaterial, list.length)
      const crownMesh = new THREE.InstancedMesh(archetype.crown, this.foliageMaterial, list.length)
      trunkMesh.frustumCulled = false
      crownMesh.frustumCulled = false
      for (let i = 0; i < list.length; i++) {
        const t = list[i]
        const h = minH + ((t.seed * 7.31) % 1) * (maxH - minH)
        const spread = h * (0.86 + ((t.seed * 13.7) % 1) * 0.30)
        this.dummy.position.set(t.x, t.y, t.z)
        this.dummy.rotation.set(
          ((t.seed * 11.3) % 1 - 0.5) * 0.08,
          t.seed * TAU * 3.7,
          ((t.seed * 17.9) % 1 - 0.5) * 0.08,
        )
        this.dummy.scale.set(spread, h, spread)
        this.dummy.updateMatrix()
        trunkMesh.setMatrixAt(i, this.dummy.matrix)
        crownMesh.setMatrixAt(i, this.dummy.matrix)

        const baseColor = palette[Math.floor(t.seed * palette.length * 5) % palette.length]
        const shade = 0.88 + ((t.seed * 23.1) % 1) * 0.24
        this.tempColor.copy(baseColor).multiplyScalar(shade)
        crownMesh.setColorAt(i, this.tempColor)
      }
      trunkMesh.instanceMatrix.needsUpdate = true
      crownMesh.instanceMatrix.needsUpdate = true
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true
      group.add(trunkMesh, crownMesh)
    }

    addInstancedTrees(oaks, this.archetypes.oak, OAK_COLORS, 7.2, 16.5)
    addInstancedTrees(pines, this.archetypes.pine, PINE_COLORS, 8.5, 19.0)
    addInstancedTrees(yards, this.archetypes.yard, YARD_COLORS, 5.2, 10.2)

    return {
      key: tile.key,
      version: tile.version ?? 1,
      anchor,
      group,
      geometries,
      urbanProfile: tile.urbanProfile ?? { buildingCount: 0, tallCount: 0, maxHeight: 0, residentialCount: 0 },
    }
  }

  disposeRecord(record) {
    this.root.remove(record.group)
    for (const geo of record.geometries) geo.dispose()
    record.group.traverse(child => {
      if (child.isInstancedMesh) child.dispose()
    })
  }

  isDenseUrbanCore(lat, lon, readyTiles) {
    if (nearShowcaseCore(lat, lon)) return true
    let totalTall = 0
    let maxHeight = 0
    for (const tile of readyTiles) {
      const p = tile.urbanProfile
      if (!p) continue
      totalTall += p.tallCount
      if (p.maxHeight > maxHeight) maxHeight = p.maxHeight
    }
    return totalTall >= 6 || maxHeight >= 36
  }

  update(dt, {
    enabled = true,
    googleActive = false,
    inRealm = false,
    heightAboveSurface = 0,
    worldView = null,
    tiles = null,
    paused = false,
  } = {}) {
    if (!paused) this.sharedUniforms.time.value += dt

    const readyTiles = Array.isArray(tiles) ? tiles : []
    const eligible = enabled && googleActive && !inRealm && this.mode !== 'off' && Boolean(worldView) && readyTiles.length > 0

    let targetFade = 0
    this.autoSuppressedByCity = false
    if (eligible) {
      if (this.mode === 'auto' && this.isDenseUrbanCore(worldView.lat, worldView.lon, readyTiles)) {
        this.autoSuppressedByCity = true
        targetFade = 0
      } else {
        // Pure Google aerial imagery above 235m AGL; smoothly materialize below 110m AGL.
        const altFade = 1 - THREE.MathUtils.smoothstep(heightAboveSurface, 110, 235)
        targetFade = altFade
      }
    }

    const rate = targetFade > this.fade ? 5.5 : 8.5
    this.fade = paused ? targetFade : THREE.MathUtils.damp(this.fade, targetFade, rate, Math.max(dt, 0.001))
    if (this.fade < 0.004 && targetFade === 0) this.fade = 0
    this.sharedUniforms.fade.value = this.fade
    this.active = this.fade > 0.01 && eligible
    this.root.visible = this.active

    if (!this.active) return false

    // Synchronize cached tile meshes lazily (cap per-frame builds to 1 so framerate stays locked)
    const wantedKeys = new Set()
    const maxTiles = QUALITY_RANGE[this.quality]?.maxTiles ?? 6
    const lonMeters = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(worldView.lat * Math.PI / 180))

    // Sort ready tiles closest to the player first
    const sorted = readyTiles
      .map(tile => {
        const anchor = tileCoordToLatLon(tile, tile.extent * 0.5, tile.extent * 0.5)
        const dx = wrappedLonDelta(anchor.lon, worldView.lon) * lonMeters
        const dz = (anchor.lat - worldView.lat) * METERS_PER_DEG_LAT
        return { tile, distSq: dx * dx + dz * dz }
      })
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, maxTiles)

    let buildsThisFrame = 0
    for (const { tile } of sorted) {
      wantedKeys.add(tile.key)
      const cached = this.tileCache.get(tile.key)
      if (!cached || cached.version !== (tile.version ?? 1)) {
        if (buildsThisFrame >= 1 && !cached) continue
        if (cached) this.disposeRecord(cached)
        const record = this.buildTileRecord(tile)
        this.tileCache.set(tile.key, record)
        this.root.add(record.group)
        buildsThisFrame++
      }
    }

    // Evict stale tiles
    for (const [key, record] of this.tileCache) {
      if (!wantedKeys.has(key)) {
        this.disposeRecord(record)
        this.tileCache.delete(key)
      }
    }

    // Position every visible tile relative to the player's current ENU origin
    for (const record of this.tileCache.values()) {
      const dEast = wrappedLonDelta(record.anchor.lon, worldView.lon) * lonMeters
      const dNorth = (record.anchor.lat - worldView.lat) * METERS_PER_DEG_LAT
      const curvatureDrop = (dEast * dEast + dNorth * dNorth) / EARTH_DIAMETER
      record.group.position.set(dEast, -worldView.altitude - curvatureDrop, -dNorth)
    }

    return true
  }

  renderFirstPerson(renderer, aspect, worldView) {
    if (!this.active || !worldView) return
    if (this.root.parent !== this.fpScene) {
      this.fpScene.add(this.root)
    }
    this.root.position.set(0, 0, 0)
    this.root.rotation.set(0, 0, 0)
    this.fpCamera.aspect = aspect
    this.fpCamera.fov = clamp(worldView.fov || 45, 10, 120)
    this.fpCamera.updateProjectionMatrix()
    this.fpCamera.position.fromArray(worldView.position)
    this.fpCamera.up.fromArray(worldView.up)
    this.fpTarget.fromArray(worldView.direction).add(this.fpCamera.position)
    this.fpCamera.lookAt(this.fpTarget)
    renderer.render(this.fpScene, this.fpCamera)
  }

  mountInChaseScene(chaseScene, footLevel, bodyHeading) {
    if (this.root.parent !== chaseScene) {
      chaseScene.add(this.root)
    }
    this.root.position.set(0, footLevel, 0)
    this.root.rotation.set(0, bodyHeading, 0)
  }

  dispose() {
    for (const record of this.tileCache.values()) this.disposeRecord(record)
    this.tileCache.clear()
    this.facadeTexture.dispose()
    this.roofTexture.dispose()
    this.wallMaterial.dispose()
    this.commercialWallMaterial.dispose()
    this.pitchedRoofMaterial.dispose()
    this.flatRoofMaterial.dispose()
    this.trunkMaterial.dispose()
    this.foliageMaterial.dispose()
    for (const arch of Object.values(this.archetypes)) {
      arch.trunk.dispose()
      arch.crown.dispose()
    }
  }
}
