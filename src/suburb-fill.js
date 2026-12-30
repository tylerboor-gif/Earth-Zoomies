import * as THREE from 'three'
import earcut from 'earcut'
import { createGroundMaterials, createTerrainTileMaterial, hashNoise } from './ground-materials.js'

const ZOOM = 14
const TILES = 2 ** ZOOM
const EARTH_DIAMETER = 12_742_000
const METERS_PER_DEG_LAT = 111_195
const TAU = Math.PI * 2

const QUALITY_RANGE = {
  low: { inner: 195, outer: 285, maxTiles: 4, terrainSegs: 32 },
  balanced: { inner: 265, outer: 380, maxTiles: 5, terrainSegs: 44 },
  phone: { inner: 195, outer: 285, maxTiles: 4, terrainSegs: 32 },
  high: { inner: 325, outer: 460, maxTiles: 6, terrainSegs: 52 },
}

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

// Subtle warm European/metropolitan masonry tints applied over photoreal facade texture
const URBAN_PALETTES = [
  [1.02, 0.99, 0.95], // natural warm limestone & brick
  [0.95, 0.91, 0.86], // aged Mediterranean ochre stone
  [0.92, 0.93, 0.94], // crisp Haussmann pale stone
  [1.00, 0.93, 0.87], // Barcelona warm sandstone
  [0.88, 0.85, 0.82], // weathered heritage masonry
  [0.96, 0.95, 0.91], // cream stucco facade
]

const GLASS_PALETTES = [
  [0.92, 0.96, 1.02], // cool blue-silver curtain wall
  [0.86, 0.92, 0.95], // teal-tinted modern glass
  [0.94, 0.95, 0.97], // pale architectural steel-glass
  [0.84, 0.88, 0.94], // deep charcoal-blue skyscraper
]

const ROOF_PALETTES = [
  [0.32, 0.34, 0.37], // charcoal architectural shingle
  [0.42, 0.35, 0.30], // weathered cedar brown
  [0.46, 0.44, 0.41], // warm slate grey
  [0.33, 0.38, 0.40], // forest slate
  [0.54, 0.34, 0.28], // Mediterranean terracotta shingle
]

const FLAT_ROOF_PALETTES = [
  [0.64, 0.63, 0.60],
  [0.56, 0.57, 0.58],
  [0.68, 0.64, 0.59],
]

const OAK_COLORS = [
  new THREE.Color('#4a7a38'),
  new THREE.Color('#5a8b42'),
  new THREE.Color('#3f6b34'),
  new THREE.Color('#669045'),
  new THREE.Color('#517c3c'),
]

const PINE_COLORS = [
  new THREE.Color('#2c583a'),
  new THREE.Color('#346544'),
  new THREE.Color('#264d34'),
  new THREE.Color('#3b6d49'),
]

const YARD_COLORS = [
  new THREE.Color('#628e42'),
  new THREE.Color('#749847'),
  new THREE.Color('#56823d'),
  new THREE.Color('#869647'),
  new THREE.Color('#6c8d4c'),
]

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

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

function sampleTileGround(tile, px, py, fallback = 0) {
  if (typeof tile.sampleGround === 'function') {
    return tile.sampleGround(px / tile.extent, py / tile.extent)
  }
  return fallback
}

function estimateFallbackGround(tile) {
  const b = tile.suburbBuildings?.[0]
  if (b && Number.isFinite(b.floor)) return b.floor
  const t = tile.suburbTrees?.[0]
  if (t && Number.isFinite(t.ground)) return t.ground
  return 0
}

function mergeSimpleGeometries(parts) {
  const positions = []
  const normals = []
  const uvs = []
  const colors = []
  const indices = []
  let vertexOffset = 0
  for (const { geometry, tint = [1, 1, 1] } of parts) {
    const g = geometry.index ? geometry : geometry.toNonIndexed()
    const pos = g.getAttribute('position')
    const norm = g.getAttribute('normal')
    const uv = g.getAttribute('uv')
    const idx = g.getIndex()
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      positions.push(pos.getX(i), y, pos.getZ(i))
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i))
      if (uv) uvs.push(uv.getX(i), uv.getY(i))
      else uvs.push(0.5, 0.5)
      const shade = clamp(0.76 + y * 0.28, 0.66, 1.08)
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
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  merged.setIndex(indices)
  merged.computeBoundingSphere()
  return merged
}

function buildFoliageCardCrown(cards, crownCenterY) {
  const positions = []
  const normals = []
  const uvs = []
  const colors = []
  const indices = []
  const upVec = new THREE.Vector3()
  const rightVec = new THREE.Vector3()
  const fwdVec = new THREE.Vector3()
  const vPos = new THREE.Vector3()
  const vNorm = new THREE.Vector3()
  const upBias = new THREE.Vector3(0, 1, 0)
  const euler = new THREE.Euler()
  const quat = new THREE.Quaternion()
  const crownCenter = new THREE.Vector3(0, crownCenterY, 0)

  let base = 0
  for (const card of cards) {
    euler.set(card.rx, card.ry, card.rz, 'YXZ')
    quat.setFromEuler(euler)
    rightVec.set(card.w * 0.5, 0, 0).applyQuaternion(quat)
    upVec.set(0, card.h * 0.5, 0).applyQuaternion(quat)
    fwdVec.set(0, 0, 1).applyQuaternion(quat)

    const corners = [
      [-1, -1, 0, 0],
      [1, -1, 1, 0],
      [1, 1, 1, 1],
      [-1, 1, 0, 1],
    ]
    for (const [sx, sy, u, v] of corners) {
      vPos.set(card.x, card.y, card.z)
        .addScaledVector(rightVec, sx)
        .addScaledVector(upVec, sy)
        .addScaledVector(fwdVec, -(Math.abs(sx) + Math.abs(sy)) * card.cup)
      vNorm.copy(vPos).sub(crownCenter)
      if (vNorm.lengthSq() < 1e-5) vNorm.set(0, 1, 0)
      else vNorm.normalize()
      vNorm.lerp(upBias, 0.28).normalize()

      const distFromCore = Math.hypot(vPos.x, (vPos.y - crownCenterY) * 1.12, vPos.z)
      const ao = clamp(0.60 + distFromCore * 0.96 + (vPos.y - crownCenterY) * 0.45, 0.55, 1.15)
      positions.push(vPos.x, vPos.y, vPos.z)
      normals.push(vNorm.x, vNorm.y, vNorm.z)
      uvs.push(u, v)
      colors.push(card.tint[0] * ao, card.tint[1] * ao, card.tint[2] * ao)
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    base += 4
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  geo.computeBoundingSphere()
  return geo
}

// Anatomically proportioned trees in unit-height (0..1) space:
// Trunks are slender and realistic (~0.24m radius on a 10m oak, NEVER giant cartoon stumps!)
function createTreeArchetypes() {
  // 1. Mature Broadleaf Oak / Plane Tree (realistic slender flared trunk + 5 branching boughs + 64 botanical leaf cards)
  const oakTrunkParts = []
  const oakFlare = new THREE.CylinderGeometry(0.025, 0.038, 0.14, 8)
  oakFlare.translate(0, 0.05, 0)
  oakTrunkParts.push({ geometry: oakFlare, tint: [0.85, 0.82, 0.78] })
  const oakShaft = new THREE.CylinderGeometry(0.015, 0.025, 0.42, 8)
  oakShaft.translate(0, 0.30, 0)
  oakTrunkParts.push({ geometry: oakShaft, tint: [0.96, 0.94, 0.92] })
  for (let b = 0; b < 5; b++) {
    const ang = b * (TAU / 5) + 0.35
    const bough = new THREE.CylinderGeometry(0.005, 0.013, 0.30, 6)
    bough.translate(0, 0.15, 0)
    bough.rotateZ(-0.54 - (b % 2) * 0.14)
    bough.rotateY(ang)
    bough.translate(0, 0.44 + (b % 2) * 0.04, 0)
    oakTrunkParts.push({ geometry: bough, tint: [0.88, 0.86, 0.83] })
  }
  const oakTrunk = mergeSimpleGeometries(oakTrunkParts)

  const oakSubCrowns = [
    { cx: 0, cy: 0.73, cz: 0, rx: 0.30, ry: 0.22, count: 16, tint: [1.02, 1.05, 0.96] },
    { cx: 0.22, cy: 0.62, cz: 0.11, rx: 0.22, ry: 0.17, count: 11, tint: [0.95, 1.00, 0.92] },
    { cx: -0.22, cy: 0.64, cz: 0.09, rx: 0.22, ry: 0.17, count: 11, tint: [1.04, 1.06, 0.98] },
    { cx: 0.04, cy: 0.60, cz: -0.21, rx: 0.22, ry: 0.16, count: 11, tint: [0.90, 0.95, 0.89] },
    { cx: -0.05, cy: 0.87, cz: -0.03, rx: 0.20, ry: 0.15, count: 11, tint: [1.08, 1.10, 1.00] },
  ]
  const oakCards = []
  let oakIdx = 1
  for (const sub of oakSubCrowns) {
    for (let k = 0; k < sub.count; k++) {
      const phi = (k / sub.count) * TAU + hashNoise(oakIdx * 17, 3) * 0.75
      const elev = (hashNoise(oakIdx * 31, 9) - 0.44) * Math.PI * 0.78
      const rFrac = 0.22 + hashNoise(oakIdx * 43, 17) * 0.78
      const size = 0.25 + hashNoise(oakIdx * 59, 23) * 0.15
      oakCards.push({
        x: sub.cx + Math.cos(phi) * Math.cos(elev) * sub.rx * rFrac,
        y: sub.cy + Math.sin(elev) * sub.ry * rFrac,
        z: sub.cz + Math.sin(phi) * Math.cos(elev) * sub.rx * rFrac,
        w: size, h: size * (0.86 + hashNoise(oakIdx * 71, 31) * 0.24),
        rx: (hashNoise(oakIdx * 83, 41) - 0.5) * 1.45,
        ry: phi + Math.PI * 0.5 + (hashNoise(oakIdx * 97, 53) - 0.5) * 0.9,
        rz: (hashNoise(oakIdx * 107, 61) - 0.5) * 0.85,
        cup: 0.025,
        tint: sub.tint,
      })
      oakIdx++
    }
  }
  const oakCrown = buildFoliageCardCrown(oakCards, 0.68)

  // 2. Evergreen Pine / Spruce (slim realistic straight trunk + 6 lush drooping needle tiers)
  const rawPineTrunk = new THREE.CylinderGeometry(0.006, 0.022, 0.82, 7)
  rawPineTrunk.translate(0, 0.39, 0)
  const pineTrunk = mergeSimpleGeometries([{ geometry: rawPineTrunk, tint: [0.90, 0.86, 0.82] }])
  const pineCards = []
  const pineTiers = [
    { y: 0.24, r: 0.22, count: 10, size: 0.24, tint: [0.85, 0.91, 0.88] },
    { y: 0.38, r: 0.19, count: 9, size: 0.22, tint: [0.90, 0.96, 0.92] },
    { y: 0.52, r: 0.16, count: 8, size: 0.20, tint: [0.95, 1.00, 0.96] },
    { y: 0.66, r: 0.12, count: 7, size: 0.18, tint: [1.01, 1.04, 0.99] },
    { y: 0.79, r: 0.08, count: 6, size: 0.15, tint: [1.06, 1.09, 1.03] },
    { y: 0.92, r: 0.032, count: 4, size: 0.12, tint: [1.10, 1.12, 1.05] },
  ]
  let pineIdx = 1
  for (const tier of pineTiers) {
    for (let k = 0; k < tier.count; k++) {
      const ang = (k / tier.count) * TAU + tier.y * 5.2 + hashNoise(pineIdx * 23, 7) * 0.45
      const rad = tier.r * (0.62 + hashNoise(pineIdx * 37, 11) * 0.38)
      pineCards.push({
        x: Math.cos(ang) * rad,
        y: tier.y + (hashNoise(pineIdx * 53, 19) - 0.5) * 0.045,
        z: Math.sin(ang) * rad,
        w: tier.size * 1.10,
        h: tier.size * 0.84,
        rx: 0.62 + (hashNoise(pineIdx * 67, 29) - 0.5) * 0.35,
        ry: -ang + Math.PI * 0.5,
        rz: (hashNoise(pineIdx * 79, 43) - 0.5) * 0.32,
        cup: 0.022,
        tint: tier.tint,
      })
      pineIdx++
    }
  }
  const pineCrown = buildFoliageCardCrown(pineCards, 0.54)

  // 3. Ornamental Street / Yard Tree (slender forked trunk + 36 airy foliage cards)
  const yardTrunkParts = []
  const mainYardTrunk = new THREE.CylinderGeometry(0.011, 0.021, 0.48, 7)
  mainYardTrunk.translate(0, 0.22, 0)
  yardTrunkParts.push({ geometry: mainYardTrunk, tint: [1.04, 1.01, 0.97] })
  for (let b = 0; b < 3; b++) {
    const ang = b * (TAU / 3) + 0.5
    const bough = new THREE.CylinderGeometry(0.004, 0.009, 0.26, 5)
    bough.translate(0, 0.13, 0)
    bough.rotateZ(-0.46)
    bough.rotateY(ang)
    bough.translate(0, 0.39, 0)
    yardTrunkParts.push({ geometry: bough, tint: [0.98, 0.96, 0.92] })
  }
  const yardTrunk = mergeSimpleGeometries(yardTrunkParts)

  const yardSubCrowns = [
    { cx: 0, cy: 0.70, cz: 0, rx: 0.25, ry: 0.20, count: 16, tint: [1.04, 1.06, 0.97] },
    { cx: 0.16, cy: 0.61, cz: -0.09, rx: 0.18, ry: 0.15, count: 10, tint: [0.97, 1.01, 0.94] },
    { cx: -0.15, cy: 0.64, cz: 0.11, rx: 0.18, ry: 0.15, count: 10, tint: [1.07, 1.09, 1.00] },
  ]
  const yardCards = []
  let yardIdx = 1
  for (const sub of yardSubCrowns) {
    for (let k = 0; k < sub.count; k++) {
      const phi = (k / sub.count) * TAU + hashNoise(yardIdx * 19, 5) * 0.8
      const elev = (hashNoise(yardIdx * 29, 13) - 0.42) * Math.PI * 0.74
      const rFrac = 0.22 + hashNoise(yardIdx * 41, 21) * 0.76
      const size = 0.23 + hashNoise(yardIdx * 61, 37) * 0.12
      yardCards.push({
        x: sub.cx + Math.cos(phi) * Math.cos(elev) * sub.rx * rFrac,
        y: sub.cy + Math.sin(elev) * sub.ry * rFrac,
        z: sub.cz + Math.sin(phi) * Math.cos(elev) * sub.rx * rFrac,
        w: size, h: size * 0.90,
        rx: (hashNoise(yardIdx * 73, 47) - 0.5) * 1.4,
        ry: phi + Math.PI * 0.5 + (hashNoise(yardIdx * 89, 59) - 0.5) * 0.9,
        rz: (hashNoise(yardIdx * 101, 67) - 0.5) * 0.8,
        cup: 0.020,
        tint: sub.tint,
      })
      yardIdx++
    }
  }
  const yardCrown = buildFoliageCardCrown(yardCards, 0.66)

  // 4. Low Park & Garden Shrub (dense leafy ground bush — zero floating!)
  const shrubCards = []
  for (let k = 0; k < 14; k++) {
    const phi = (k / 14) * TAU + hashNoise(k * 29, 11) * 0.7
    const rFrac = 0.18 + hashNoise(k * 43, 19) * 0.45
    const size = 0.72 + hashNoise(k * 61, 31) * 0.36
    shrubCards.push({
      x: Math.cos(phi) * rFrac * 0.8,
      y: 0.36 + hashNoise(k * 73, 41) * 0.32,
      z: Math.sin(phi) * rFrac * 0.8,
      w: size, h: size * 0.75,
      rx: (hashNoise(k * 89, 53) - 0.5) * 1.1,
      ry: phi + Math.PI * 0.5,
      rz: (hashNoise(k * 101, 67) - 0.5) * 0.6,
      cup: 0.04,
      tint: [0.95 + (k % 3) * 0.05, 1.02, 0.92],
    })
  }
  const shrubCrown = buildFoliageCardCrown(shrubCards, 0.42)

  // 5. Cast-iron European/Urban Streetlamp (pedestal base + slender tapered pole + curved arm + lantern globe)
  const lampPostParts = []
  const lampBase = new THREE.CylinderGeometry(0.11, 0.16, 0.75, 8)
  lampBase.translate(0, 0.34, 0)
  lampPostParts.push({ geometry: lampBase, tint: [1, 1, 1] })
  const lampPole = new THREE.CylinderGeometry(0.055, 0.095, 4.9, 8)
  lampPole.translate(0, 3.15, 0)
  lampPostParts.push({ geometry: lampPole, tint: [1, 1, 1] })
  const lampArm = new THREE.CylinderGeometry(0.032, 0.045, 0.95, 6)
  lampArm.rotateZ(Math.PI * 0.42)
  lampArm.translate(0.42, 5.65, 0)
  lampPostParts.push({ geometry: lampArm, tint: [1, 1, 1] })
  const lampCap = new THREE.ConeGeometry(0.24, 0.18, 8)
  lampCap.translate(0.84, 5.76, 0)
  lampPostParts.push({ geometry: lampCap, tint: [1, 1, 1] })
  const lampPost = mergeSimpleGeometries(lampPostParts)

  const lampGlobe = new THREE.SphereGeometry(0.16, 8, 6)
  lampGlobe.translate(0.84, 5.56, 0)

  return {
    oak: { trunk: oakTrunk, crown: oakCrown },
    pine: { trunk: pineTrunk, crown: pineCrown },
    yard: { trunk: yardTrunk, crown: yardCrown },
    shrub: { crown: shrubCrown },
    lamp: { post: lampPost, globe: lampGlobe },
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

function pointInRing2D(px, pz, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, zi = ring[i].z
    const xj = ring[j].x, zj = ring[j].z
    const intersects = ((zi > pz) !== (zj > pz))
      && (px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi)
    if (intersects) inside = !inside
  }
  return inside
}

function segmentsIntersect2D(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3.z - p1.z) * (p2.x - p1.x) > (p2.z - p1.z) * (p3.x - p1.x)
  return (ccw(a, c, d) !== ccw(b, c, d)) && (ccw(a, b, c) !== ccw(a, b, d))
}

function ringSelfIntersects(ring) {
  const n = ring.length
  if (n < 4) return false
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % n]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentsIntersect2D(a, b, ring[j], ring[(j + 1) % n])) return true
    }
  }
  return false
}

function cleanRing2D(ring) {
  const out = []
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const prev = out[out.length - 1]
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 0.22) {
      out.push({ x: p.x, z: p.z })
    }
  }
  while (out.length > 3 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) <= 0.22) {
    out.pop()
  }
  return out
}

function offsetRing2D(ring, dist) {
  const n = ring.length
  const normals = []
  for (let i = 0; i < n; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % n]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz) || 1
    normals.push({ x: -dz / len, z: dx / len })
  }
  const result = []
  for (let i = 0; i < n; i++) {
    const nPrev = normals[(i - 1 + n) % n]
    const nNext = normals[i]
    let mx = nPrev.x + nNext.x
    let mz = nPrev.z + nNext.z
    const mLen = Math.hypot(mx, mz)
    if (mLen < 1e-4) {
      mx = nNext.x
      mz = nNext.z
    } else {
      mx /= mLen
      mz /= mLen
    }
    const dot = mx * nNext.x + mz * nNext.z
    const miterScale = clamp(1 / Math.max(0.45, dot), 1, 1.85)
    result.push({
      x: ring[i].x + mx * dist * miterScale,
      z: ring[i].z + mz * dist * miterScale,
    })
  }
  return result
}

function computeSuburbanHipRoof(rawOuterRing, building, wallStart) {
  const oriented = signedArea2D(rawOuterRing) < 0 ? rawOuterRing : [...rawOuterRing].reverse()
  const ring = cleanRing2D(oriented)
  if (ring.length < 4 || ring.length > 24) return null

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of ring) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  const minSpan = Math.min(maxX - minX, maxZ - minZ)
  if (minSpan < 3.6) return null

  const eaveRing = offsetRing2D(ring, 0.34)
  if (ringSelfIntersects(eaveRing)) return null

  let ridgeRing = null
  let chosenInset = 0
  for (const frac of [0.24, 0.17, 0.11]) {
    const insetDist = clamp(minSpan * frac, 0.85, 2.55)
    const candidate = offsetRing2D(ring, -insetDist)
    if (signedArea2D(candidate) >= -1.8) continue
    if (ringSelfIntersects(candidate)) continue
    let allInside = true
    for (const p of candidate) {
      if (!pointInRing2D(p.x, p.z, eaveRing)) {
        allInside = false
        break
      }
    }
    if (!allInside) continue
    ridgeRing = candidate
    chosenInset = insetDist
    break
  }
  if (!ridgeRing) return null

  const pitchRise = Math.min(building.height * 0.32, clamp(chosenInset * 0.72, 0.95, 2.30))
  const eaveY = Math.max(wallStart + 1.35, building.roof - pitchRise)
  const ridgeY = building.roof
  return { ring, eaveRing, ridgeRing, eaveY, ridgeY }
}

function pushBrickChimney(buf, cx, cz, baseY, topY) {
  const half = 0.36
  const brickCol = [0.68, 0.42, 0.35]
  const brickAo = [0.52, 0.32, 0.27]
  const capCol = [0.76, 0.74, 0.70]
  const corners = [
    [cx - half, cz - half],
    [cx + half, cz - half],
    [cx + half, cz + half],
    [cx - half, cz + half],
  ]
  const h = topY - baseY
  const vTop = h / 1.4
  for (let i = 0; i < 4; i++) {
    const c0 = corners[i]
    const c1 = corners[(i + 1) % 4]
    const a0 = [c0[0], baseY, c0[1]]
    const a1 = [c1[0], baseY, c1[1]]
    const b1 = [c1[0], topY, c1[1]]
    const b0 = [c0[0], topY, c0[1]]
    pushTriangle(buf, a0, a1, b1, [0, 0], [0.4, 0], [0.4, vTop], brickAo, brickAo, brickCol)
    pushTriangle(buf, a0, b1, b0, [0, 0], [0.4, vTop], [0, vTop], brickAo, brickCol, brickCol)
  }
  const t0 = [corners[0][0], topY, corners[0][1]]
  const t1 = [corners[1][0], topY, corners[1][1]]
  const t2 = [corners[2][0], topY, corners[2][1]]
  const t3 = [corners[3][0], topY, corners[3][1]]
  pushTriangle(buf, t0, t2, t1, [0, 0], [0.3, 0.3], [0.3, 0], capCol, capCol, capCol)
  pushTriangle(buf, t0, t3, t2, [0, 0], [0, 0.3], [0.3, 0.3], capCol, capCol, capCol)
}

function pushRooftopBox(buf, cx, cz, halfW, halfD, baseY, topY, col) {
  const ao = [col[0] * 0.78, col[1] * 0.78, col[2] * 0.78]
  const topC = [col[0] * 1.06, col[1] * 1.06, col[2] * 1.06]
  const corners = [
    [cx - halfW, cz - halfD],
    [cx + halfW, cz - halfD],
    [cx + halfW, cz + halfD],
    [cx - halfW, cz + halfD],
  ]
  for (let i = 0; i < 4; i++) {
    const c0 = corners[i]
    const c1 = corners[(i + 1) % 4]
    const a0 = [c0[0], baseY, c0[1]]
    const a1 = [c1[0], baseY, c1[1]]
    const b1 = [c1[0], topY, c1[1]]
    const b0 = [c0[0], topY, c0[1]]
    pushTriangle(buf, a0, a1, b1, [0, 0], [1, 0], [1, 1], ao, ao, col)
    pushTriangle(buf, a0, b1, b0, [0, 0], [1, 1], [0, 1], ao, col, col)
  }
  const t0 = [corners[0][0], topY, corners[0][1]]
  const t1 = [corners[1][0], topY, corners[1][1]]
  const t2 = [corners[2][0], topY, corners[2][1]]
  const t3 = [corners[3][0], topY, corners[3][1]]
  pushTriangle(buf, t0, t2, t1, [0, 0], [1, 1], [1, 0], topC, topC, topC)
  pushTriangle(buf, t0, t3, t2, [0, 0], [0, 1], [1, 1], topC, topC, topC)
}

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

// Rasterize per-tile OpenStreetMap landcover, parks, plazas, yards, road aprons, and water shorelines
// into a clean 256x256 RGBA DataTexture (R = urban paver, G = grass/park, B = earth/rock, A = wet shoreline)
function createTileSplatTexture(tile, anchorLat) {
  const size = 256
  const fallback = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    fallback[i * 4] = 45
    fallback[i * 4 + 1] = 190
    fallback[i * 4 + 2] = 40
    fallback[i * 4 + 3] = 0
  }

  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(fallback, size, size, THREE.RGBAFormat)
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearFilter
    tex.flipY = true
    tex.needsUpdate = true
    return tex
  }

  const biomeCanvas = document.createElement('canvas')
  biomeCanvas.width = size
  biomeCanvas.height = size
  const ctx = biomeCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || typeof ctx.getImageData !== 'function') {
    const tex = new THREE.DataTexture(fallback, size, size, THREE.RGBAFormat)
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearFilter
    tex.flipY = true
    tex.needsUpdate = true
    return tex
  }

  // Smart biome baseline from building density & latitude
  const bCount = tile.urbanProfile?.buildingCount ?? 0
  const absLat = Math.abs(anchorLat)
  const aridBand = absLat > 17 && absLat < 35
  if (bCount >= 220) {
    // Dense urban neighborhood (e.g. Barcelona, NYC, Paris) -> architectural stone/concrete with subtle greenery
    ctx.fillStyle = 'rgb(198, 44, 24)'
  } else if (bCount >= 32) {
    // Suburban neighborhood (e.g. 2 Zelie Dr) -> lush lawn grass & subtle earth
    ctx.fillStyle = aridBand ? 'rgb(65, 115, 145)' : 'rgb(34, 198, 42)'
  } else {
    // Rural / wilderness / canyon -> natural hillside earth & meadow grass
    ctx.fillStyle = aridBand ? 'rgb(12, 58, 215)' : 'rgb(12, 138, 128)'
  }
  ctx.fillRect(0, 0, size, size)

  const fillRings = (targetCtx, rings, extent, fillStyle) => {
    const scale = size / (extent || 4096)
    targetCtx.fillStyle = fillStyle
    targetCtx.beginPath()
    for (const ring of rings) {
      if (!ring.length) continue
      targetCtx.moveTo(ring[0].x * scale, ring[0].y * scale)
      for (let i = 1; i < ring.length; i++) {
        targetCtx.lineTo(ring[i].x * scale, ring[i].y * scale)
      }
      targetCtx.closePath()
    }
    targetCtx.fill('evenodd')
  }

  // Paint landuse & landcover in natural priority order: yard/plaza -> grass/park -> wood -> sand/rock
  const landcover = tile.groundLandcover ?? []
  const order = { yard: 0, plaza: 1, grass: 2, wood: 3, sand: 4, rock: 5 }
  const sortedCover = [...landcover].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9))
  const kindColors = {
    yard: 'rgb(42, 208, 32)',
    plaza: 'rgb(232, 20, 16)',
    grass: 'rgb(12, 242, 18)',
    wood: 'rgb(8, 184, 88)',
    sand: 'rgb(16, 36, 234)',
    rock: 'rgb(18, 24, 242)',
  }
  for (const poly of sortedCover) {
    const style = kindColors[poly.kind]
    if (style) fillRings(ctx, poly.rings, poly.extent, style)
  }

  // Paint soft urban pavement verges beneath paved streets so curbs meet stone plazas cleanly
  const streets = tile.groundStreets ?? []
  if (streets.length) {
    const scale = size / (tile.extent || 4096)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const st of streets) {
      if (st.isBridge || st.isDirt || st.isPath) continue
      ctx.strokeStyle = 'rgba(218, 32, 20, 0.72)'
      ctx.lineWidth = clamp((st.width + st.shoulder * 2.4) * 0.24, 1.5, 9)
      for (const line of st.lines) {
        if (line.length < 2) continue
        ctx.beginPath()
        ctx.moveTo(line[0].x * scale, line[0].y * scale)
        for (let i = 1; i < line.length; i++) ctx.lineTo(line[i].x * scale, line[i].y * scale)
        ctx.stroke()
      }
    }
  }

  const rgba = new Uint8Array(ctx.getImageData(0, 0, size, size).data)
  // Default alpha channel (shoreline moisture) to 0
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 0

  // Paint water shoreline mask into alpha channel without touching RGB premultiplication
  const waterPolys = tile.groundWater ?? []
  if (waterPolys.length) {
    const wCanvas = document.createElement('canvas')
    wCanvas.width = size
    wCanvas.height = size
    const wCtx = wCanvas.getContext('2d', { willReadFrequently: true })
    if (wCtx && typeof wCtx.getImageData === 'function') {
      wCtx.fillStyle = '#000000'
      wCtx.fillRect(0, 0, size, size)
      for (const wp of waterPolys) {
        fillRings(wCtx, wp.rings, wp.extent, '#ffffff')
        const scale = size / (wp.extent || 4096)
        wCtx.strokeStyle = 'rgba(255, 255, 255, 0.65)'
        wCtx.lineWidth = 4.5
        for (const ring of wp.rings) {
          if (ring.length < 2) continue
          wCtx.beginPath()
          wCtx.moveTo(ring[0].x * scale, ring[0].y * scale)
          for (let i = 1; i < ring.length; i++) wCtx.lineTo(ring[i].x * scale, ring[i].y * scale)
          wCtx.closePath()
          wCtx.stroke()
        }
      }
      const wData = wCtx.getImageData(0, 0, size, size).data
      for (let i = 0; i < size * size; i++) {
        rgba[i * 4 + 3] = wData[i * 4]
      }
    }
  }

  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.flipY = true
  tex.needsUpdate = true
  return tex
}

// Build solid continuous elevation-conforming 3D terrain mesh across the entire tile
function buildTileTerrainGeometry(tile, toLocal, segs, fallbackGround) {
  const cols = segs + 1
  const count = cols * cols
  const positions = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const indices = []

  let ptr = 0
  let uvPtr = 0
  for (let gy = 0; gy <= segs; gy++) {
    const v = gy / segs
    const py = v * tile.extent
    for (let gx = 0; gx <= segs; gx++) {
      const u = gx / segs
      const px = u * tile.extent
      const loc = toLocal(px, py)
      const y = sampleTileGround(tile, px, py, fallbackGround)
      positions[ptr++] = loc.x
      positions[ptr++] = y
      positions[ptr++] = loc.z
      uvs[uvPtr++] = u
      uvs[uvPtr++] = 1 - v
    }
  }

  for (let gy = 0; gy < segs; gy++) {
    for (let gx = 0; gx < segs; gx++) {
      const a = gy * cols + gx
      const b = a + 1
      const c = a + cols
      const d = c + 1
      // Counter-clockwise when viewed from +Y above (so normals point UP +Y!)
      // Wait: as gx increases -> +X, as gy increases -> +Z (south), so a=(0,0), b=(+x,0), c=(0,+z)
      // (c - a) x (b - a) = (0,0,+z) x (+x,0,0) = (0, +xz, 0) -> UP!
      indices.push(a, c, b, b, c, d)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  return geo
}

// Build elevation-conforming 3D asphalt roads, raised concrete sidewalks/curbs, footpaths, bridge girders, and streetlamps
function buildTileStreets(tile, toLocal, fallbackGround, roadBuf, sidewalkBuf, foundationBuf, lampPositions) {
  const streets = tile.groundStreets ?? []
  if (!streets.length) return

  const sidewalkCol = [0.92, 0.91, 0.88]
  const curbCol = [0.74, 0.73, 0.70]
  const pathCol = [0.86, 0.82, 0.75]
  const girderCol = [0.68, 0.67, 0.65]
  const girderAo = [0.50, 0.50, 0.48]
  const maxLamps = 130

  for (const st of streets) {
    const halfW = st.width * 0.5
    const roadStyle = st.isDirt ? 0.20
      : st.width < 7.5 ? 0.55
        : st.northAmericanPaint && !st.oneway ? 0.98 : 0.80
    const styleCol = [roadStyle, clamp(halfW / 12, 0.1, 1.0), 0.5]

    for (const rawLine of st.lines) {
      if (rawLine.length < 2) continue
      // Subdivide polyline every <= 13m so ribbons hug hilly terrain smoothly
      const nodes = []
      let distAcc = 0
      for (let i = 0; i < rawLine.length; i++) {
        const p = rawLine[i]
        const loc = toLocal(p.x, p.y)
        if (i === 0) {
          nodes.push({ x: loc.x, z: loc.z, px: p.x, py: p.y, y: sampleTileGround(tile, p.x, p.y, fallbackGround) + st.raise, d: 0 })
          continue
        }
        const prev = nodes[nodes.length - 1]
        const segLen = Math.hypot(loc.x - prev.x, loc.z - prev.z)
        if (segLen < 0.25) continue
        const steps = Math.max(1, Math.ceil(segLen / 13))
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          const px = rawLine[i - 1].x + (p.x - rawLine[i - 1].x) * t
          const py = rawLine[i - 1].y + (p.y - rawLine[i - 1].y) * t
          const nx = prev.x + (loc.x - prev.x) * t
          const nz = prev.z + (loc.z - prev.z) * t
          const ny = sampleTileGround(tile, px, py, fallbackGround) + st.raise
          distAcc += segLen / steps
          nodes.push({ x: nx, z: nz, px, py, y: ny, d: distAcc })
        }
      }
      if (nodes.length < 2) continue

      // Compute smooth mitered left-hand horizontal normals for every node
      const segNormals = []
      for (let i = 0; i < nodes.length - 1; i++) {
        const dx = nodes[i + 1].x - nodes[i].x
        const dz = nodes[i + 1].z - nodes[i].z
        const len = Math.hypot(dx, dz) || 1
        segNormals.push({ x: -dz / len, z: dx / len })
      }
      const nodeNormals = []
      for (let i = 0; i < nodes.length; i++) {
        const a = segNormals[Math.max(0, i - 1)]
        const b = segNormals[Math.min(segNormals.length - 1, i)]
        let mx = a.x + b.x
        let mz = a.z + b.z
        const len = Math.hypot(mx, mz)
        if (len < 1e-4) {
          nodeNormals.push({ x: a.x, z: a.z })
        } else {
          mx /= len; mz /= len
          const scale = clamp(1 / Math.max(0.55, mx * a.x + mz * a.z), 1, 1.55)
          nodeNormals.push({ x: mx * scale, z: mz * scale })
        }
      }

      let nextLampDist = 14 + (Math.abs(Math.round(nodes[0].x * 3 + nodes[0].z * 5)) % 18)

      for (let i = 0; i < nodes.length - 1; i++) {
        const n0 = nodes[i]
        const n1 = nodes[i + 1]
        const midPx = (n0.px + n1.px) * 0.5
        const midPy = (n0.py + n1.py) * 0.5
        if (midPx < 0 || midPy < 0 || midPx > tile.extent || midPy > tile.extent) continue

        const nm0 = nodeNormals[i]
        const nm1 = nodeNormals[i + 1]
        const y0 = n0.y + (st.isBridge ? 0 : st.isPath ? 0.055 : 0.068)
        const y1 = n1.y + (st.isBridge ? 0 : st.isPath ? 0.055 : 0.068)

        const l0 = [n0.x + nm0.x * halfW, y0, n0.z + nm0.z * halfW]
        const r0 = [n0.x - nm0.x * halfW, y0, n0.z - nm0.z * halfW]
        const r1 = [n1.x - nm1.x * halfW, y1, n1.z - nm1.z * halfW]
        const l1 = [n1.x + nm1.x * halfW, y1, n1.z + nm1.z * halfW]

        if (st.isPath) {
          const uSpan = halfW * 0.65
          pushTriangle(sidewalkBuf, l0, l1, r1, [0, n0.d * 0.35], [0, n1.d * 0.35], [uSpan, n1.d * 0.35], pathCol, pathCol, pathCol)
          pushTriangle(sidewalkBuf, l0, r1, r0, [0, n0.d * 0.35], [uSpan, n1.d * 0.35], [uSpan, n0.d * 0.35], pathCol, pathCol, pathCol)
        } else {
          // Ensure upward +Y winding: l0->l1 is forward, l0->r0 is right; (l1-l0)x(r0-l0) -> check orientation via crossY
          const crossY = (l1[2] - l0[2]) * (r1[0] - l0[0]) - (l1[0] - l0[0]) * (r1[2] - l0[2])
          if (crossY >= 0) {
            pushTriangle(roadBuf, l0, l1, r1, [-halfW, n0.d], [-halfW, n1.d], [halfW, n1.d], styleCol, styleCol, styleCol)
            pushTriangle(roadBuf, l0, r1, r0, [-halfW, n0.d], [halfW, n1.d], [halfW, n0.d], styleCol, styleCol, styleCol)
          } else {
            pushTriangle(roadBuf, l0, r1, l1, [-halfW, n0.d], [halfW, n1.d], [-halfW, n1.d], styleCol, styleCol, styleCol)
            pushTriangle(roadBuf, l0, r0, r1, [-halfW, n0.d], [halfW, n0.d], [halfW, n1.d], styleCol, styleCol, styleCol)
          }

          // Raised concrete sidewalks & crisp vertical curbs flanking urban/suburban streets
          if (st.shoulder > 0.25 && !st.isBridge) {
            const outerW = halfW + st.shoulder
            const sy0 = n0.y + 0.19
            const sy1 = n1.y + 0.19
            for (const side of [-1, 1]) {
              const in0 = [n0.x + nm0.x * halfW * side, sy0, n0.z + nm0.z * halfW * side]
              const out0 = [n0.x + nm0.x * outerW * side, sy0, n0.z + nm0.z * outerW * side]
              const out1 = [n1.x + nm1.x * outerW * side, sy1, n1.z + nm1.z * outerW * side]
              const in1 = [n1.x + nm1.x * halfW * side, sy1, n1.z + nm1.z * halfW * side]
              const cy = (in1[2] - in0[2]) * (out1[0] - in0[0]) - (in1[0] - in0[0]) * (out1[2] - in0[2])
              const u0 = n0.d * 0.38
              const u1 = n1.d * 0.38
              const vOut = st.shoulder * 0.38
              if (cy >= 0) {
                pushTriangle(sidewalkBuf, in0, in1, out1, [0, u0], [0, u1], [vOut, u1], sidewalkCol, sidewalkCol, sidewalkCol)
                pushTriangle(sidewalkBuf, in0, out1, out0, [0, u0], [vOut, u1], [vOut, u0], sidewalkCol, sidewalkCol, sidewalkCol)
              } else {
                pushTriangle(sidewalkBuf, in0, out1, in1, [0, u0], [vOut, u1], [0, u1], sidewalkCol, sidewalkCol, sidewalkCol)
                pushTriangle(sidewalkBuf, in0, out0, out1, [0, u0], [vOut, u0], [vOut, u1], sidewalkCol, sidewalkCol, sidewalkCol)
              }
              // Vertical granite curb face dropping cleanly down to asphalt gutter
              const cBot0 = [in0[0], y0 - 0.02, in0[2]]
              const cBot1 = [in1[0], y1 - 0.02, in1[2]]
              if (side > 0) {
                pushTriangle(sidewalkBuf, cBot0, cBot1, in1, [0, u0], [0, u1], [0.1, u1], curbCol, curbCol, curbCol)
                pushTriangle(sidewalkBuf, cBot0, in1, in0, [0, u0], [0.1, u1], [0.1, u0], curbCol, curbCol, curbCol)
              } else {
                pushTriangle(sidewalkBuf, cBot0, in1, cBot1, [0, u0], [0.1, u1], [0, u1], curbCol, curbCol, curbCol)
                pushTriangle(sidewalkBuf, cBot0, in0, in1, [0, u0], [0.1, u0], [0.1, u1], curbCol, curbCol, curbCol)
              }
            }

            // Place cast-iron streetlamps periodically along the sidewalk edge
            if (lampPositions.length < maxLamps && st.width >= 6.5 && n1.d >= nextLampDist) {
              const side = (lampPositions.length % 2 === 0) ? 1 : -1
              const offsetDist = halfW + Math.min(st.shoulder * 0.55, 0.72)
              const lx = n1.x + nm1.x * offsetDist * side
              const lz = n1.z + nm1.z * offsetDist * side
              // Point lamp arm inward toward road centerline
              const yaw = Math.atan2(-nm1.z * side, -nm1.x * side)
              lampPositions.push({ x: lx, y: n1.y + 0.16, z: lz, yaw })
              nextLampDist = n1.d + 36
            }
          }

          // Structural concrete bridge deck girders for highway/river overpasses
          if (st.isBridge) {
            const d0 = y0 - 0.95
            const d1 = y1 - 0.95
            pushTriangle(foundationBuf, [l0[0], d0, l0[2]], [l1[0], d1, l1[2]], l1, [0, 0], [1, 0], [1, 0.4], girderAo, girderAo, girderCol)
            pushTriangle(foundationBuf, [l0[0], d0, l0[2]], l1, l0, [0, 0], [1, 0.4], [0, 0.4], girderAo, girderCol, girderCol)
            pushTriangle(foundationBuf, [r1[0], d1, r1[2]], [r0[0], d0, r0[2]], r0, [0, 0], [1, 0], [1, 0.4], girderAo, girderAo, girderCol)
            pushTriangle(foundationBuf, [r1[0], d1, r1[2]], r0, r1, [0, 0], [1, 0.4], [0, 0.4], girderAo, girderCol, girderCol)
          }
        }
      }
    }
  }
}

// Build animated 3D water meshes for rivers, harbors, lakes, and canals
function buildTileWater(tile, toLocal, fallbackGround, waterBuf) {
  const waterPolys = tile.groundWater ?? []
  if (!waterPolys.length) return
  const waterCol = [1, 1, 1]
  for (const wp of waterPolys) {
    const scaleToTile = tile.extent / (wp.extent || 4096)
    const flatCoords = []
    const holes = []
    const verts = []
    let minY = Infinity
    for (let r = 0; r < wp.rings.length; r++) {
      if (r > 0) holes.push(flatCoords.length / 2)
      for (const p of wp.rings[r]) {
        const px = p.x * scaleToTile
        const py = p.y * scaleToTile
        const loc = toLocal(px, py)
        const gy = sampleTileGround(tile, px, py, fallbackGround)
        if (gy < minY) minY = gy
        flatCoords.push(loc.x, loc.z)
        verts.push([loc.x, gy, loc.z])
      }
    }
    if (verts.length < 3) continue
    // Keep water level smooth near the lowest bank elevation so rivers never crest awkwardly
    const surfaceY = minY + 0.14
    const indices = earcut(flatCoords, holes)
    for (let i = 0; i < indices.length; i += 3) {
      const a0 = verts[indices[i]]
      const b0 = verts[indices[i + 1]]
      const c0 = verts[indices[i + 2]]
      const a = [a0[0], Math.max(surfaceY, a0[1] + 0.05), a0[2]]
      const b = [b0[0], Math.max(surfaceY, b0[1] + 0.05), b0[2]]
      const c = [c0[0], Math.max(surfaceY, c0[1] + 0.05), c0[2]]
      const crossY = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
      const p1 = crossY >= 0 ? b : c
      const p2 = crossY >= 0 ? c : b
      pushTriangle(waterBuf, a, p1, p2, [a[0] * 0.05, a[2] * 0.05], [p1[0] * 0.05, p1[2] * 0.05], [p2[0] * 0.05, p2[2] * 0.05], waterCol, waterCol, waterCol)
    }
  }
}

// Helper: minimum squared distance from point (px, py) to segment (ax, ay)-(bx, by)
function pointSegDistSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return (px - ax) * (px - ax) + (py - ay) * (py - ay)
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1)
  const cx = ax + dx * t
  const cy = ay + dy * t
  return (px - cx) * (px - cx) + (py - cy) * (py - cy)
}

// Helper: point-in-polygon check in tile pixel coordinates
function pointInRing(px, py, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, yi = ring[i].y
    const xj = ring[j].x, yj = ring[j].y
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi)) {
      inside = !inside
    }
  }
  return inside
}

// Synthesize road-aligned suburban homes and natural woodland groves when OpenStreetMap lacks
// building footprints or tree polygons in suburban/rural tiles (e.g. unmapped US suburbs like Oakview Dr).
function synthesizeUnmappedScenery(tile, toLocal, fallbackGround, existingBuildings, existingTrees, anchorLat) {
  const streets = tile.groundStreets ?? []
  const waterPolys = tile.groundWater ?? []
  const synthBuildings = []
  const synthTrees = []

  const ext = tile.extent || 4096
  const topLeft = toLocal(0, 0)
  const botRight = toLocal(ext, ext)
  const tileWidthM = Math.max(1, Math.abs(botRight.x - topLeft.x))
  const tileHeightM = Math.max(1, Math.abs(botRight.z - topLeft.z))
  const pxPerMeterX = ext / tileWidthM
  const pxPerMeterY = ext / tileHeightM

  // Collect all street segments in local meters for fast clearance checks
  const roadSegs = []
  for (const st of streets) {
    const halfW = st.width * 0.5 + st.shoulder
    for (const line of st.lines) {
      for (let i = 0; i < line.length - 1; i++) {
        const a = toLocal(line[i].x, line[i].y)
        const b = toLocal(line[i + 1].x, line[i + 1].y)
        roadSegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, pad: halfW })
      }
    }
  }

  const nearAnyRoad = (lx, lz, extraClearance) => {
    for (let i = 0; i < roadSegs.length; i++) {
      const s = roadSegs[i]
      const minD = s.pad + extraClearance
      if (pointSegDistSq(lx, lz, s.ax, s.az, s.bx, s.bz) < minD * minD) return true
    }
    return false
  }

  const inAnyWater = (px, py) => {
    for (const wp of waterPolys) {
      const sc = (wp.extent || 4096) / ext
      const wx = px * sc
      const wy = py * sc
      if (wp.rings[0] && pointInRing(wx, wy, wp.rings[0])) return true
    }
    return false
  }

  const placedLots = []
  for (const b of existingBuildings) {
    const r = b.rings?.[0]
    if (!r?.length) continue
    const loc = toLocal(r[0].x, r[0].y)
    placedLots.push({ x: loc.x, z: loc.z, rad: 14 })
  }

  const nearPlacedLot = (lx, lz, clearance) => {
    for (let i = 0; i < placedLots.length; i++) {
      const p = placedLots[i]
      const minD = p.rad + clearance
      const dx = lx - p.x
      const dz = lz - p.z
      if (dx * dx + dz * dz < minD * minD) return true
    }
    return false
  }

  // 1. Place setback suburban homes along unmapped residential streets when OSM has very few buildings
  if (existingBuildings.length < 24 && streets.length > 0) {
    const maxSynthHomes = 85
    for (let si = 0; si < streets.length && synthBuildings.length < maxSynthHomes; si++) {
      const st = streets[si]
      if (st.isBridge || st.isDirt || st.isPath || st.width > 12.5 || st.width < 4.5) continue
      for (const line of st.lines) {
        if (line.length < 2 || synthBuildings.length >= maxSynthHomes) continue
        let accDist = 12
        for (let i = 0; i < line.length - 1 && synthBuildings.length < maxSynthHomes; i++) {
          const a = toLocal(line[i].x, line[i].y)
          const b = toLocal(line[i + 1].x, line[i + 1].y)
          const dx = b.x - a.x
          const dz = b.z - a.z
          const segLen = Math.hypot(dx, dz)
          if (segLen < 4) continue
          const dirX = dx / segLen
          const dirZ = dz / segLen
          const normX = -dirZ
          const normZ = dirX

          for (let d = accDist; d < segLen; d += 34) {
            const bx = a.x + dirX * d
            const bz = a.z + dirZ * d
            for (const side of [-1, 1]) {
              if (synthBuildings.length >= maxSynthHomes) break
              const seed = hashNoise(Math.round(bx * 2) + tile.x * 31 + side * 7, Math.round(bz * 2) + tile.y * 17)
              if (seed < 0.22) continue // natural vacant yard gaps
              const setback = st.width * 0.5 + st.shoulder + 12.5 + ((seed * 13.1) % 1) * 6.5
              const cx = bx + normX * side * setback
              const cz = bz + normZ * side * setback
              const cPx = ext * 0.5 + cx * pxPerMeterX
              const cPy = ext * 0.5 + cz * pxPerMeterY
              if (cPx < ext * 0.04 || cPx > ext * 0.96 || cPy < ext * 0.04 || cPy > ext * 0.96) continue
              if (nearAnyRoad(cx, cz, 8.8) || nearPlacedLot(cx, cz, 12.5) || inAnyWater(cPx, cPy)) continue

              const hw = 5.4 + ((seed * 7.7) % 1) * 3.0 // 10.8m–16.8m house width along street
              const hd = 4.2 + ((seed * 11.3) % 1) * 2.1 // 8.4m–12.6m house depth
              const floors = seed > 0.58 ? 2 : 1
              const height = floors === 2 ? 7.0 + ((seed * 5.1) % 1) * 1.4 : 4.5 + ((seed * 4.3) % 1) * 1.1
              const groundY = sampleTileGround(tile, cPx, cPy, fallbackGround)

              // Build rectangle footprint in tile pixel space aligned parallel to the street
              const cornersLocal = [
                [cx - dirX * hw - normX * hd, cz - dirZ * hw - normZ * hd],
                [cx + dirX * hw - normX * hd, cz + dirZ * hw - normZ * hd],
                [cx + dirX * hw + normX * hd, cz + dirZ * hw + normZ * hd],
                [cx - dirX * hw + normX * hd, cz - dirZ * hw + normZ * hd],
              ]
              const ring = cornersLocal.map(([lx, lz]) => ({
                x: ext * 0.5 + lx * pxPerMeterX,
                y: ext * 0.5 + lz * pxPerMeterY,
              }))
              synthBuildings.push({
                floor: groundY,
                roof: groundY + height,
                height,
                seed,
                rings: [ring],
              })
              placedLots.push({ x: cx, z: cz, rad: Math.hypot(hw, hd) + 2.5 })

              // Add 1–2 lush yard trees beside each suburban home
              const treeSide = seed > 0.5 ? 1 : -1
              const tx = cx + dirX * (hw + 4.2) * treeSide - normX * side * 2.5
              const tz = cz + dirZ * (hw + 4.2) * treeSide - normZ * side * 2.5
              const tPx = ext * 0.5 + tx * pxPerMeterX
              const tPy = ext * 0.5 + tz * pxPerMeterY
              if (tPx > 32 && tPx < ext - 32 && tPy > 32 && tPy < ext - 32 && !nearAnyRoad(tx, tz, 3.2) && !inAnyWater(tPx, tPy)) {
                synthTrees.push({
                  x: tPx,
                  y: tPy,
                  ground: sampleTileGround(tile, tPx, tPy, groundY),
                  seed: (seed * 5.3 + 0.19) % 1,
                  woodland: false,
                  yard: true,
                })
              }
            }
          }
          accDist = Math.max(4, 34 - ((segLen - accDist) % 34))
        }
      }
    }
  }

  // 2. Populate organic woodland groves & hillside trees when OSM has sparse tree cover
  const totalTrees = existingTrees.length + synthTrees.length
  const absLat = Math.abs(anchorLat)
  const isArid = absLat > 17 && absLat < 33
  const targetMinTrees = isArid ? 45 : 155
  if (totalTrees < targetMinTrees) {
    const needed = targetMinTrees - totalTrees
    const attempts = needed * 4
    for (let i = 0; i < attempts && synthTrees.length < needed + 65; i++) {
      const h1 = hashNoise(i * 37 + tile.x * 19, tile.y * 53 + 11)
      const h2 = hashNoise(i * 61 + tile.y * 23, tile.x * 41 + 29)
      const px = (0.04 + h1 * 0.92) * ext
      const py = (0.04 + h2 * 0.92) * ext
      // Cluster trees organically in groves rather than uniform noise
      const cluster = Math.sin(h1 * 14.5 + tile.x) * Math.cos(h2 * 13.8 + tile.y)
      if (cluster < -0.18) continue
      const loc = toLocal(px, py)
      if (nearAnyRoad(loc.x, loc.z, 5.2) || nearPlacedLot(loc.x, loc.z, 3.5) || inAnyWater(px, py)) continue
      const groundY = sampleTileGround(tile, px, py, fallbackGround)
      synthTrees.push({
        x: px,
        y: py,
        ground: groundY,
        seed: hashNoise(i * 89 + 7, tile.x ^ tile.y),
        woodland: true,
        yard: false,
      })
    }
  }

  return { synthBuildings, synthTrees }
}

export class SuburbFill {
  constructor(archetypes = createTreeArchetypes()) {
    this.archetypes = archetypes
    this.sharedUniforms = {
      inner: { value: QUALITY_RANGE.balanced.inner },
      outer: { value: QUALITY_RANGE.balanced.outer },
      time: { value: 0 },
      skyColor: { value: new THREE.Color('#b8cee2') },
    }
    this.materials = createGroundMaterials(this.sharedUniforms)

    this.root = new THREE.Group()
    this.root.name = 'ground-world-root'
    this.root.visible = false

    // Dedicated scene for first-person & smooth offscreen altitude-crossfade compositing
    this.offscreenScene = new THREE.Scene()
    this.offscreenScene.add(new THREE.HemisphereLight(0xcbe4ff, 0x4b5244, 0.94))
    const offSun = new THREE.DirectionalLight(0xfff1d6, 2.25)
    offSun.position.set(-48, 86, 54)
    this.offscreenScene.add(offSun)
    this.offscreenCamera = new THREE.PerspectiveCamera(45, 1, 0.25, 2200)
    this.fpTarget = new THREE.Vector3()

    // Full-screen crossfade composite quad (used ONLY during 65m-145m AGL altitude transitions -> zero dither!)
    this.compositeTarget = null
    this.compositeScene = new THREE.Scene()
    this.compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.compositeMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    })
    const quadGeo = new THREE.PlaneGeometry(2, 2)
    this.compositeQuad = new THREE.Mesh(quadGeo, this.compositeMaterial)
    this.compositeQuad.frustumCulled = false
    this.compositeScene.add(this.compositeQuad)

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
    if (this.quality !== name) {
      this.quality = name
      for (const record of this.tileCache.values()) this.disposeRecord(record)
      this.tileCache.clear()
    }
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
    const fallbackGround = estimateFallbackGround(tile)
    const qualityCfg = QUALITY_RANGE[this.quality] ?? QUALITY_RANGE.balanced

    const group = new THREE.Group()
    const geometries = []
    const localMaterials = []
    const localTextures = []

    // 1. SOLID CONTINUOUS ELEVATION-CONFORMING PBR TERRAIN MESH (completely replaces melted photogrammetry ground!)
    const splatTexture = createTileSplatTexture(tile, anchor.lat)
    localTextures.push(splatTexture)
    // Keep tile origin small (< 512m) so fragment shader Float32 UVs & noise maintain razor-sharp precision!
    const tileAnchorXZ = [(tile.x & 3) * 128, (tile.y & 3) * 128]
    const terrainMaterial = createTerrainTileMaterial(splatTexture, this.materials.pbr, this.sharedUniforms, tileAnchorXZ)
    localMaterials.push(terrainMaterial)
    const terrainGeo = buildTileTerrainGeometry(tile, toLocal, qualityCfg.terrainSegs, fallbackGround)
    geometries.push(terrainGeo)
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMaterial)
    terrainMesh.receiveShadow = true
    terrainMesh.renderOrder = 0
    terrainMesh.frustumCulled = false
    group.add(terrainMesh)

    // Buffers for roads, sidewalks, water, and photorealistically textured buildings
    const roadBuf = createMeshBuffers()
    const sidewalkBuf = createMeshBuffers()
    const waterBuf = createMeshBuffers()
    const wallBuf = createMeshBuffers()
    const sidingBuf = createMeshBuffers()
    const foundationBuf = createMeshBuffers()
    const urbanBuf = createMeshBuffers()
    const glassBuf = createMeshBuffers()
    const pitchedBuf = createMeshBuffers()
    const flatBuf = createMeshBuffers()
    const lampPositions = []

    // 2. REAL VECTOR ROADS, RAISED SIDEWALKS, CURBS, BRIDGES & STREETLAMPS
    buildTileStreets(tile, toLocal, fallbackGround, roadBuf, sidewalkBuf, foundationBuf, lampPositions)

    // 3. REAL ANIMATED 3D WATER BODIES
    buildTileWater(tile, toLocal, fallbackGround, waterBuf)

    const pushFoundationSkirt = (ring, topY, bottomY, tint) => {
      const topCol = [tint[0], tint[1], tint[2]]
      const botCol = [tint[0] * 0.64, tint[1] * 0.64, tint[2] * 0.62]
      let uCursor = 0
      const vTop = (topY - bottomY) / 3.2
      for (let i = 0; i < ring.length; i++) {
        const p0 = ring[i]
        const p1 = ring[(i + 1) % ring.length]
        const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
        if (segLen < 0.1) continue
        const u0 = uCursor / 3.8
        const u1 = (uCursor + segLen) / 3.8
        const a0 = [p0.x, bottomY, p0.z]
        const a1 = [p1.x, bottomY, p1.z]
        const b1 = [p1.x, topY, p1.z]
        const b0 = [p0.x, topY, p0.z]
        pushTriangle(foundationBuf, a0, a1, b1, [u0, 0], [u1, 0], [u1, vTop], botCol, botCol, topCol)
        pushTriangle(foundationBuf, a0, b1, b0, [u0, 0], [u1, vTop], [u0, vTop], botCol, topCol, topCol)
        uCursor += segLen
      }
    }

    // 4. PHOTOREALISTIC URBAN & SUBURBAN BUILDINGS (plus road-aligned homes & woodland where OSM is sparse)
    const osmBuildings = tile.suburbBuildings ?? []
    const osmTrees = tile.suburbTrees ?? []
    const { synthBuildings, synthTrees } = synthesizeUnmappedScenery(
      tile, toLocal, fallbackGround, osmBuildings, osmTrees, anchor.lat,
    )
    const buildings = synthBuildings.length ? osmBuildings.concat(synthBuildings) : osmBuildings
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi]
      const paletteIndex = Math.floor(b.seed * HOUSE_PALETTES.length * 7) % HOUSE_PALETTES.length
      const wallCol = HOUSE_PALETTES[paletteIndex]
      const wallAoCol = [wallCol[0] * 0.78, wallCol[1] * 0.78, wallCol[2] * 0.76]
      const foundShade = 0.88 + ((b.seed * 19.3) % 1) * 0.18
      const foundCol = [foundShade, foundShade * 0.98, foundShade * 0.94]
      const gable = computeSuburbanGable(b, toLocal)
      const foundationBottom = b.floor - 1.75
      const wallStart = b.floor + 0.28

      if (gable) {
        const roofCol = ROOF_PALETTES[Math.floor(b.seed * 31) % ROOF_PALETTES.length]
        let cx = 0, cz = 0
        for (const p of gable.walls) { cx += p.x; cz += p.z }
        cx /= gable.walls.length
        cz /= gable.walls.length
        const overhang = point => {
          const dx = point.x - cx
          const dz = point.z - cz
          const d = Math.hypot(dx, dz) || 1
          const expand = Math.abs(point.y - gable.eave) < 0.05 ? 0.42 : 0.24
          return [point.x + (dx / d) * expand, point.y + 0.02, point.z + (dz / d) * expand]
        }
        for (const [ti, tri] of gable.triangles.entries()) {
          const p0 = overhang(tri[0])
          const p1 = overhang(tri[1])
          const p2 = overhang(tri[2])
          const crossY = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2])
          const a = p0
          const bPt = crossY >= 0 ? p1 : p2
          const cPt = crossY >= 0 ? p2 : p1
          const slopeShade = ti < 2 ? 1.07 : 0.86
          const rc = [roofCol[0] * slopeShade, roofCol[1] * slopeShade, roofCol[2] * slopeShade]
          pushTriangle(
            pitchedBuf, a, bPt, cPt,
            [a[0] * 0.32, a[2] * 0.32],
            [bPt[0] * 0.32, bPt[2] * 0.32],
            [cPt[0] * 0.32, cPt[2] * 0.32],
            rc, rc, rc,
          )
        }
        if (b.seed > 0.42 && b.height >= 4.2) {
          pushBrickChimney(foundationBuf, cx + (b.seed - 0.65) * 1.4, cz + ((b.seed * 7.3) % 1 - 0.5) * 1.2, gable.eave - 0.35, b.roof + 1.05)
        }

        const wallRing = signedArea2D(gable.walls) < 0 ? gable.walls : [...gable.walls].reverse()
        pushFoundationSkirt(wallRing, wallStart + 0.04, foundationBottom, foundCol)

        const eaveY = Math.max(wallStart + 1.2, gable.eave)
        const vEave = Math.min(1.0, (eaveY - wallStart) / 6.6)
        let uCursor = 0
        for (let i = 0; i < wallRing.length; i++) {
          const p0 = wallRing[i]
          const p1 = wallRing[(i + 1) % wallRing.length]
          const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
          if (segLen < 0.1) continue
          const u0 = uCursor / 6.8
          const u1 = (uCursor + segLen) / 6.8
          const a0 = [p0.x, wallStart, p0.z]
          const a1 = [p1.x, wallStart, p1.z]
          const e1 = [p1.x, eaveY, p1.z]
          const e0 = [p0.x, eaveY, p0.z]
          pushTriangle(wallBuf, a0, a1, e1, [u0, 0], [u1, 0], [u1, vEave], wallAoCol, wallAoCol, wallCol)
          pushTriangle(wallBuf, a0, e1, e0, [u0, 0], [u1, vEave], [u0, vEave], wallAoCol, wallCol, wallCol)

          if (p0.y > eaveY + 0.04 || p1.y > eaveY + 0.04) {
            const top0 = [p0.x, Math.max(eaveY, p0.y), p0.z]
            const top1 = [p1.x, Math.max(eaveY, p1.y), p1.z]
            const su0 = uCursor / 3.4
            const su1 = (uCursor + segLen) / 3.4
            const sv0 = (top0[1] - eaveY) / 3.2
            const sv1 = (top1[1] - eaveY) / 3.2
            if (p0.y > eaveY + 0.04 && p1.y <= eaveY + 0.04) {
              pushTriangle(sidingBuf, e0, e1, top0, [su0, 0], [su1, 0], [su0, sv0], wallCol, wallCol, wallCol)
            } else if (p1.y > eaveY + 0.04 && p0.y <= eaveY + 0.04) {
              pushTriangle(sidingBuf, e0, e1, top1, [su0, 0], [su1, 0], [su1, sv1], wallCol, wallCol, wallCol)
            } else {
              pushTriangle(sidingBuf, e0, e1, top1, [su0, 0], [su1, 0], [su1, sv1], wallCol, wallCol, wallCol)
              pushTriangle(sidingBuf, e0, top1, top0, [su0, 0], [su1, sv1], [su0, sv0], wallCol, wallCol, wallCol)
            }
          }
          uCursor += segLen
        }
      } else {
        const localRings = b.rings.map(ring => ring.map(p => toLocal(p.x, p.y)))
        const outer = localRings[0]
        const footprintArea = Math.abs(signedArea2D(outer))
        // Leave colossal monumental ruins / stadium bowls untouched
        if (footprintArea > 6500) continue
        const isHouseSized = footprintArea <= 680 && b.height <= 11.5
        const isGlassTower = !isHouseSized && (b.height >= 42 || (b.height >= 26 && b.seed > 0.72))
        const targetWallBuf = isHouseSized ? wallBuf : isGlassTower ? glassBuf : urbanBuf
        const activeWallCol = isHouseSized
          ? wallCol
          : isGlassTower
            ? GLASS_PALETTES[Math.floor(b.seed * GLASS_PALETTES.length * 11) % GLASS_PALETTES.length]
            : URBAN_PALETTES[Math.floor(b.seed * URBAN_PALETTES.length * 13) % URBAN_PALETTES.length]
        const activeAoCol = [activeWallCol[0] * 0.78, activeWallCol[1] * 0.78, activeWallCol[2] * 0.76]
        const residentialRoof = isHouseSized && b.height <= 10.5
        const roofCol = residentialRoof
          ? ROOF_PALETTES[Math.floor(b.seed * 31) % ROOF_PALETTES.length]
          : FLAT_ROOF_PALETTES[Math.floor(b.seed * 17) % FLAT_ROOF_PALETTES.length]

        const hipRoof = residentialRoof && localRings.length === 1
          ? computeSuburbanHipRoof(outer, b, wallStart)
          : null

        if (hipRoof) {
          const { eaveRing, ridgeRing, eaveY, ridgeY } = hipRoof
          const n = eaveRing.length
          for (let i = 0; i < n; i++) {
            const e0 = eaveRing[i]
            const e1 = eaveRing[(i + 1) % n]
            const r0 = ridgeRing[i]
            const r1 = ridgeRing[(i + 1) % n]
            const dx = e1.x - e0.x
            const dz = e1.z - e0.z
            const segLen = Math.hypot(dx, dz) || 1
            const sunDot = (-dz / segLen) * -0.58 + (dx / segLen) * 0.56
            const slopeShade = clamp(0.96 + sunDot * 0.16, 0.80, 1.12)
            const eaveRc = [roofCol[0] * slopeShade * 0.90, roofCol[1] * slopeShade * 0.90, roofCol[2] * slopeShade * 0.90]
            const ridgeRc = [roofCol[0] * slopeShade * 1.05, roofCol[1] * slopeShade * 1.05, roofCol[2] * slopeShade * 1.05]

            const a0 = [e0.x, eaveY, e0.z]
            const a1 = [e1.x, eaveY, e1.z]
            const b1 = [r1.x, ridgeY, r1.z]
            const b0 = [r0.x, ridgeY, r0.z]
            pushTriangle(pitchedBuf, a0, a1, b1, [a0[0] * 0.30, a0[2] * 0.30], [a1[0] * 0.30, a1[2] * 0.30], [b1[0] * 0.30, b1[2] * 0.30], eaveRc, eaveRc, ridgeRc)
            pushTriangle(pitchedBuf, a0, b1, b0, [a0[0] * 0.30, a0[2] * 0.30], [b1[0] * 0.30, b1[2] * 0.30], [b0[0] * 0.30, b0[2] * 0.30], eaveRc, ridgeRc, ridgeRc)
          }

          const ridgeCoords = []
          const ridgeVerts = []
          for (const p of ridgeRing) {
            ridgeCoords.push(p.x, p.z)
            ridgeVerts.push([p.x, ridgeY, p.z])
          }
          const capIndices = earcut(ridgeCoords)
          const capCol = [roofCol[0] * 1.04, roofCol[1] * 1.04, roofCol[2] * 1.04]
          for (let i = 0; i < capIndices.length; i += 3) {
            const p0 = ridgeVerts[capIndices[i]]
            const p1 = ridgeVerts[capIndices[i + 1]]
            const p2 = ridgeVerts[capIndices[i + 2]]
            const crossY = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2])
            const a = p0
            const bPt = crossY >= 0 ? p1 : p2
            const cPt = crossY >= 0 ? p2 : p1
            pushTriangle(pitchedBuf, a, bPt, cPt, [a[0] * 0.30, a[2] * 0.30], [bPt[0] * 0.30, bPt[2] * 0.30], [cPt[0] * 0.30, cPt[2] * 0.30], capCol, capCol, capCol)
          }

          if (b.seed > 0.44 && capIndices.length >= 3 && footprintArea >= 48) {
            const t0 = ridgeVerts[capIndices[0]]
            const t1 = ridgeVerts[capIndices[1]]
            const t2 = ridgeVerts[capIndices[2]]
            pushBrickChimney(foundationBuf, (t0[0] + t1[0] + t2[0]) / 3, (t0[2] + t1[2] + t2[2]) / 3, eaveY - 0.3, ridgeY + 1.05)
          }

          pushFoundationSkirt(hipRoof.ring, wallStart + 0.04, foundationBottom, foundCol)
          let uCursor = 0
          const vTop = Math.min(1.35, (eaveY - wallStart) / 6.6)
          for (let i = 0; i < hipRoof.ring.length; i++) {
            const p0 = hipRoof.ring[i]
            const p1 = hipRoof.ring[(i + 1) % hipRoof.ring.length]
            const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
            if (segLen < 0.1) continue
            const u0 = uCursor / 6.8
            const u1 = (uCursor + segLen) / 6.8
            const a0 = [p0.x, wallStart, p0.z]
            const a1 = [p1.x, wallStart, p1.z]
            const b1 = [p1.x, eaveY, p1.z]
            const b0 = [p0.x, eaveY, p0.z]
            pushTriangle(targetWallBuf, a0, a1, b1, [u0, 0], [u1, 0], [u1, vTop], activeAoCol, activeAoCol, activeWallCol)
            pushTriangle(targetWallBuf, a0, b1, b0, [u0, 0], [u1, vTop], [u0, vTop], activeAoCol, activeWallCol, activeWallCol)
            uCursor += segLen
          }
        } else {
          // Urban mid-rise, European apartment, glass skyscraper, or complex footprint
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
            pushTriangle(targetBuf, a, bPt, cPt, [a[0] * 0.14, a[2] * 0.14], [bPt[0] * 0.14, bPt[2] * 0.14], [cPt[0] * 0.14, cPt[2] * 0.14], roofCol, roofCol, roofCol)
          }

          // Subtle architectural rooftop mechanical unit / penthouse on urban mid-rise & high-rise buildings
          if (!isHouseSized && roofIndices.length >= 3 && footprintArea >= 140) {
            const t0 = flatVerts[roofIndices[0]]
            const t1 = flatVerts[roofIndices[1]]
            const t2 = flatVerts[roofIndices[2]]
            const rx = (t0[0] + t1[0] + t2[0]) / 3
            const rz = (t0[2] + t1[2] + t2[2]) / 3
            const boxW = clamp(Math.sqrt(footprintArea) * 0.12, 1.4, 4.2)
            const boxH = isGlassTower ? 2.6 : 1.5
            pushRooftopBox(foundationBuf, rx, rz, boxW, boxW * 0.78, b.roof - 0.1, b.roof + boxH, [0.76, 0.75, 0.72])
          }

          const uSpan = isHouseSized ? 6.8 : isGlassTower ? 16.0 : 14.5
          const vSpan = isHouseSized ? 6.6 : isGlassTower ? 17.5 : 13.5
          const parapetH = !isHouseSized ? 0.65 : 0
          const parapetCol = [activeWallCol[0] * 0.88, activeWallCol[1] * 0.86, activeWallCol[2] * 0.83]

          for (let r = 0; r < localRings.length; r++) {
            const rawRing = localRings[r]
            const area = signedArea2D(rawRing)
            const wantNegative = r === 0
            const ring = (area < 0) === wantNegative ? rawRing : [...rawRing].reverse()
            if (r === 0) pushFoundationSkirt(ring, wallStart + 0.04, foundationBottom, foundCol)

            let uCursor = 0
            const roofY = Math.max(wallStart + 1.2, b.roof)
            const vTop = isHouseSized ? Math.min(1.5, (roofY - wallStart) / vSpan) : (roofY - wallStart) / vSpan
            for (let i = 0; i < ring.length; i++) {
              const p0 = ring[i]
              const p1 = ring[(i + 1) % ring.length]
              const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z)
              if (segLen < 0.1) continue
              const u0 = uCursor / uSpan
              const u1 = (uCursor + segLen) / uSpan
              const a0 = [p0.x, wallStart, p0.z]
              const a1 = [p1.x, wallStart, p1.z]
              const b1 = [p1.x, roofY, p1.z]
              const b0 = [p0.x, roofY, p0.z]
              pushTriangle(targetWallBuf, a0, a1, b1, [u0, 0], [u1, 0], [u1, vTop], activeAoCol, activeAoCol, activeWallCol)
              pushTriangle(targetWallBuf, a0, b1, b0, [u0, 0], [u1, vTop], [u0, vTop], activeAoCol, activeWallCol, activeWallCol)

              // Raised masonry cornice parapet along urban rooftops
              if (parapetH > 0 && r === 0) {
                const c1 = [p1.x, roofY + parapetH, p1.z]
                const c0 = [p0.x, roofY + parapetH, p0.z]
                pushTriangle(foundationBuf, b0, b1, c1, [u0, 0], [u1, 0], [u1, 0.2], parapetCol, parapetCol, parapetCol)
                pushTriangle(foundationBuf, b0, c1, c0, [u0, 0], [u1, 0.2], [u0, 0.2], parapetCol, parapetCol, parapetCol)
              }
              uCursor += segLen
            }
          }
        }
      }
    }

    const addMerged = (buf, material, { castShadow = false, receiveShadow = true, renderOrder = 0 } = {}) => {
      const geo = finalizeBufferGeometry(buf)
      if (!geo) return
      geometries.push(geo)
      const mesh = new THREE.Mesh(geo, material)
      mesh.castShadow = castShadow
      mesh.receiveShadow = receiveShadow
      mesh.renderOrder = renderOrder
      mesh.frustumCulled = false
      group.add(mesh)
    }

    addMerged(roadBuf, this.materials.roadMaterial, { castShadow: false, receiveShadow: true, renderOrder: 1 })
    addMerged(sidewalkBuf, this.materials.sidewalkMaterial, { castShadow: false, receiveShadow: true, renderOrder: 2 })
    addMerged(waterBuf, this.materials.waterMaterial, { castShadow: false, receiveShadow: true, renderOrder: 3 })
    addMerged(wallBuf, this.materials.wallMaterial, { castShadow: true, receiveShadow: true })
    addMerged(sidingBuf, this.materials.sidingMaterial, { castShadow: true, receiveShadow: true })
    addMerged(foundationBuf, this.materials.foundationMaterial, { castShadow: true, receiveShadow: true })
    addMerged(urbanBuf, this.materials.urbanWallMaterial, { castShadow: true, receiveShadow: true })
    addMerged(glassBuf, this.materials.glassTowerMaterial, { castShadow: true, receiveShadow: true })
    addMerged(pitchedBuf, this.materials.pitchedRoofMaterial, { castShadow: true, receiveShadow: true })
    addMerged(flatBuf, this.materials.flatRoofMaterial, { castShadow: true, receiveShadow: true })

    // 5. PROPERLY PROPORTIONED, GROUNDED BOTANICAL TREES + PARK SHRUBS
    const oaks = []
    const pines = []
    const yards = []
    const shrubs = []
    const trees = synthTrees.length ? osmTrees.concat(synthTrees) : osmTrees
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i]
      const loc = toLocal(t.x, t.y)
      // Seat root flare firmly at exact terrain mesh elevation - 0.14m (ZERO floating trunks!)
      const exactGround = sampleTileGround(tile, t.x, t.y, t.ground)
      const entry = { x: loc.x, y: exactGround - 0.14, z: loc.z, seed: t.seed, woodland: t.woodland, yard: t.yard }
      if (t.yard) {
        if (t.seed < 0.22) pines.push(entry)
        else if (t.seed < 0.64) yards.push(entry)
        else oaks.push(entry)
      } else if (t.woodland && hashNoise(Math.floor(t.seed * 65536), tile.y + i) < 0.36) {
        pines.push(entry)
      } else {
        oaks.push(entry)
      }
      // Scatter organic ground shrubs beside ~45% of trees for lush park & garden depth
      if (shrubs.length < 180 && ((t.seed * 19.1 + i * 0.31) % 1) < 0.45) {
        const ang = t.seed * TAU * 4.3 + i
        const dist = 2.2 + ((t.seed * 11.7) % 1) * 2.4
        const sx = loc.x + Math.cos(ang) * dist
        const sz = loc.z + Math.sin(ang) * dist
        const sPx = t.x + (sx - loc.x) * (tile.extent / Math.max(1, lonMeters * (360 / TILES)))
        const sPy = t.y + (sz - loc.z) * (tile.extent / Math.max(1, lonMeters * (360 / TILES)))
        const sy = sampleTileGround(tile, clamp(sPx, 0, tile.extent), clamp(sPy, 0, tile.extent), exactGround)
        shrubs.push({ x: sx, y: sy - 0.08, z: sz, seed: (t.seed * 3.7 + 0.17) % 1 })
      }
    }

    const addInstancedTrees = (list, archetype, palette, minH, maxH) => {
      if (!list.length) return
      const trunkMesh = new THREE.InstancedMesh(archetype.trunk, this.materials.trunkMaterial, list.length)
      const crownMesh = new THREE.InstancedMesh(archetype.crown, this.materials.foliageMaterial, list.length)
      trunkMesh.castShadow = true
      trunkMesh.receiveShadow = true
      crownMesh.castShadow = true
      crownMesh.receiveShadow = true
      trunkMesh.frustumCulled = false
      crownMesh.frustumCulled = false
      for (let i = 0; i < list.length; i++) {
        const t = list[i]
        const h = minH + ((t.seed * 7.31) % 1) * (maxH - minH)
        const crownSpread = h * (0.82 + ((t.seed * 13.7) % 1) * 0.28)
        const trunkWidth = h * (0.88 + ((t.seed * 5.9) % 1) * 0.20)
        const tiltX = ((t.seed * 11.3) % 1 - 0.5) * 0.06
        const yaw = t.seed * TAU * 3.7
        const tiltZ = ((t.seed * 17.9) % 1 - 0.5) * 0.06

        this.dummy.position.set(t.x, t.y, t.z)
        this.dummy.rotation.set(tiltX, yaw, tiltZ)
        this.dummy.scale.set(trunkWidth, h, trunkWidth)
        this.dummy.updateMatrix()
        trunkMesh.setMatrixAt(i, this.dummy.matrix)

        this.dummy.scale.set(crownSpread, h, crownSpread)
        this.dummy.updateMatrix()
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

    addInstancedTrees(oaks, this.archetypes.oak, OAK_COLORS, 7.2, 14.5)
    addInstancedTrees(pines, this.archetypes.pine, PINE_COLORS, 8.5, 17.0)
    addInstancedTrees(yards, this.archetypes.yard, YARD_COLORS, 5.2, 9.6)

    if (shrubs.length) {
      const shrubMesh = new THREE.InstancedMesh(this.archetypes.shrub.crown, this.materials.foliageMaterial, shrubs.length)
      shrubMesh.castShadow = true
      shrubMesh.receiveShadow = true
      shrubMesh.frustumCulled = false
      for (let i = 0; i < shrubs.length; i++) {
        const s = shrubs[i]
        const h = 0.85 + s.seed * 0.95
        const w = h * (1.1 + ((s.seed * 7.1) % 1) * 0.4)
        this.dummy.position.set(s.x, s.y, s.z)
        this.dummy.rotation.set(0, s.seed * TAU * 2.3, 0)
        this.dummy.scale.set(w, h, w)
        this.dummy.updateMatrix()
        shrubMesh.setMatrixAt(i, this.dummy.matrix)
        const baseColor = YARD_COLORS[Math.floor(s.seed * YARD_COLORS.length * 3) % YARD_COLORS.length]
        this.tempColor.copy(baseColor).multiplyScalar(0.84 + s.seed * 0.26)
        shrubMesh.setColorAt(i, this.tempColor)
      }
      shrubMesh.instanceMatrix.needsUpdate = true
      if (shrubMesh.instanceColor) shrubMesh.instanceColor.needsUpdate = true
      group.add(shrubMesh)
    }

    // 6. CAST-IRON STREETLAMPS ALONG PAVED SIDEWALKS
    if (lampPositions.length) {
      const postMesh = new THREE.InstancedMesh(this.archetypes.lamp.post, this.materials.lampPostMaterial, lampPositions.length)
      const globeMesh = new THREE.InstancedMesh(this.archetypes.lamp.globe, this.materials.lampGlowMaterial, lampPositions.length)
      postMesh.castShadow = true
      postMesh.frustumCulled = false
      globeMesh.frustumCulled = false
      for (let i = 0; i < lampPositions.length; i++) {
        const lp = lampPositions[i]
        this.dummy.position.set(lp.x, lp.y, lp.z)
        this.dummy.rotation.set(0, lp.yaw, 0)
        this.dummy.scale.set(1, 1, 1)
        this.dummy.updateMatrix()
        postMesh.setMatrixAt(i, this.dummy.matrix)
        globeMesh.setMatrixAt(i, this.dummy.matrix)
      }
      postMesh.instanceMatrix.needsUpdate = true
      globeMesh.instanceMatrix.needsUpdate = true
      group.add(postMesh, globeMesh)
    }

    return {
      key: tile.key,
      version: tile.version ?? 1,
      anchor,
      group,
      geometries,
      localMaterials,
      localTextures,
      urbanProfile: tile.urbanProfile ?? { buildingCount: 0, tallCount: 0, maxHeight: 0, residentialCount: 0 },
    }
  }

  disposeRecord(record) {
    this.root.remove(record.group)
    for (const geo of record.geometries) geo.dispose()
    for (const mat of record.localMaterials ?? []) mat.dispose()
    for (const tex of record.localTextures ?? []) tex.dispose()
    record.group.traverse(child => {
      if (child.isInstancedMesh) child.dispose()
    })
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
      // Wholesale Ground World activates cleanly below 76m (~250 ft) where Google photogrammetry blurs;
      // above 250 ft Google Maps 3D stays 100% crisp and untouched!
      const fadeStart = this.mode === 'on' ? 60 : 34
      const fadeEnd = this.mode === 'on' ? 120 : 76
      targetFade = 1 - THREE.MathUtils.smoothstep(heightAboveSurface, fadeStart, fadeEnd)
    }

    const rate = targetFade > this.fade ? 5.5 : 7.5
    this.fade = paused ? targetFade : THREE.MathUtils.damp(this.fade, targetFade, rate, Math.max(dt, 0.001))
    if (this.fade < 0.004 && targetFade === 0) this.fade = 0
    if (this.fade > 0.994 && targetFade === 1) this.fade = 1
    this.active = this.fade > 0.01 && eligible
    this.root.visible = this.active

    if (!this.active) return false

    const wantedKeys = new Set()
    const maxTiles = QUALITY_RANGE[this.quality]?.maxTiles ?? 5
    const lonMeters = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(worldView.lat * Math.PI / 180))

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

    for (const [key, record] of this.tileCache) {
      if (!wantedKeys.has(key)) {
        this.disposeRecord(record)
        this.tileCache.delete(key)
      }
    }

    // Align Ground World terrain 1:1 with the player's physical ground elevation!
    // When full opaque Ground World is engaged (fade -> 1), terrain sits dead-flush under the player's feet;
    // as we fade out to high-altitude Google 3D, blend smoothly with worldView.surfaceOffset.
    const rawOffset = Number.isFinite(worldView.surfaceOffset) ? worldView.surfaceOffset : 0
    const blendedOffset = rawOffset * (1 - this.fade)
    for (const record of this.tileCache.values()) {
      const dEast = wrappedLonDelta(record.anchor.lon, worldView.lon) * lonMeters
      const dNorth = (record.anchor.lat - worldView.lat) * METERS_PER_DEG_LAT
      const curvatureDrop = (dEast * dEast + dNorth * dNorth) / EARTH_DIAMETER
      record.group.position.set(dEast, -worldView.altitude - blendedOffset - curvatureDrop, -dNorth)
    }

    return true
  }

  ensureCompositeTarget(renderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2())
    const w = Math.max(1, Math.floor(size.x))
    const h = Math.max(1, Math.floor(size.y))
    if (!this.compositeTarget || this.compositeTarget.width !== w || this.compositeTarget.height !== h) {
      this.compositeTarget?.dispose()
      this.compositeTarget = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      })
      this.compositeMaterial.map = this.compositeTarget.texture
      this.compositeMaterial.needsUpdate = true
    }
  }

  // Smooth full-scene alpha composite for altitude crossfade (zero dither, zero wall sorting glitches!)
  renderCrossfade(renderer, aspect, worldView) {
    if (!this.active || !worldView) return
    this.ensureCompositeTarget(renderer)
    if (this.root.parent !== this.offscreenScene) {
      this.offscreenScene.add(this.root)
    }
    this.root.position.set(0, 0, 0)
    this.root.rotation.set(0, 0, 0)
    this.offscreenCamera.aspect = aspect
    this.offscreenCamera.fov = clamp(worldView.fov || 45, 10, 120)
    this.offscreenCamera.updateProjectionMatrix()
    this.offscreenCamera.position.fromArray(worldView.position)
    this.offscreenCamera.up.fromArray(worldView.up)
    this.fpTarget.fromArray(worldView.direction).add(this.offscreenCamera.position)
    this.offscreenCamera.lookAt(this.fpTarget)

    const prevTarget = renderer.getRenderTarget()
    renderer.setRenderTarget(this.compositeTarget)
    renderer.clear(true, true, false)
    renderer.render(this.offscreenScene, this.offscreenCamera)
    renderer.setRenderTarget(prevTarget)

    this.compositeMaterial.opacity = this.fade
    renderer.render(this.compositeScene, this.compositeCamera)
  }

  renderFirstPerson(renderer, aspect, worldView) {
    if (!this.active || !worldView) return
    if (this.fade < 0.985) {
      this.renderCrossfade(renderer, aspect, worldView)
      return
    }
    if (this.root.parent !== this.offscreenScene) {
      this.offscreenScene.add(this.root)
    }
    this.root.position.set(0, 0, 0)
    this.root.rotation.set(0, 0, 0)
    this.offscreenCamera.aspect = aspect
    this.offscreenCamera.fov = clamp(worldView.fov || 45, 10, 120)
    this.offscreenCamera.updateProjectionMatrix()
    this.offscreenCamera.position.fromArray(worldView.position)
    this.offscreenCamera.up.fromArray(worldView.up)
    this.fpTarget.fromArray(worldView.direction).add(this.offscreenCamera.position)
    this.offscreenCamera.lookAt(this.fpTarget)
    renderer.render(this.offscreenScene, this.offscreenCamera)
  }

  mountInChaseScene(chaseScene, footLevel, bodyHeading) {
    if (this.root.parent !== chaseScene) {
      chaseScene.add(this.root)
    }
    this.root.position.set(0, footLevel, 0)
    this.root.rotation.set(0, bodyHeading, 0)
  }

  unmountFromScene(scene) {
    if (this.root.parent === scene) {
      scene.remove(this.root)
    }
  }

  dispose() {
    for (const record of this.tileCache.values()) this.disposeRecord(record)
    this.tileCache.clear()
    this.materials.dispose()
    this.compositeTarget?.dispose()
    this.compositeQuad.geometry.dispose()
    this.compositeMaterial.dispose()
    this.archetypes.oak.trunk.dispose()
    this.archetypes.oak.crown.dispose()
    this.archetypes.pine.trunk.dispose()
    this.archetypes.pine.crown.dispose()
    this.archetypes.yard.trunk.dispose()
    this.archetypes.yard.crown.dispose()
    this.archetypes.shrub.crown.dispose()
    this.archetypes.lamp.post.dispose()
    this.archetypes.lamp.globe.dispose()
  }
}
