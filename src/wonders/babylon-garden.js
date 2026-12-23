import * as THREE from 'three'
import { TERRACES } from './babylon-layout.js'
import { createBabylonMaterials } from './babylon-materials.js'

const TAU = Math.PI * 2
const CYPRESS_GREENS = ['#1d4c2f', '#275c36', '#225132', '#2f6339']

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
  return new THREE.ExtrudeGeometry(path, {
    depth, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2, curveSegments: 22,
  })
}

function archBands(inner, width, spring, depth) {
  const sections = []
  const outer = inner + width
  const count = 15
  for (let i = 0; i < count; i++) {
    const a = Math.PI * i / count + 0.014
    const b = Math.PI * (i + 1) / count - 0.014
    const shape = new THREE.Shape()
    shape.moveTo(Math.cos(a) * inner, spring + Math.sin(a) * inner)
    shape.lineTo(Math.cos(a) * outer, spring + Math.sin(a) * outer)
    shape.absarc(0, spring, outer, a, b, false)
    shape.lineTo(Math.cos(b) * inner, spring + Math.sin(b) * inner)
    shape.absarc(0, spring, inner, b, a, true)
    shape.closePath()
    sections.push(shape)
  }
  return new THREE.ExtrudeGeometry(sections, {
    depth, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.025, bevelSegments: 2, curveSegments: 3,
  })
}

// Sculpted Babylonian fluted column with lotus bell capital & molded torus base.
function columnGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.58, 0.0),
    new THREE.Vector2(0.58, 0.06),
    new THREE.Vector2(0.46, 0.095),
    new THREE.Vector2(0.51, 0.135),
    new THREE.Vector2(0.41, 0.175),
    new THREE.Vector2(0.36, 0.22),
    new THREE.Vector2(0.31, 0.77),
    new THREE.Vector2(0.38, 0.83),
    new THREE.Vector2(0.50, 0.90),
    new THREE.Vector2(0.58, 0.96),
    new THREE.Vector2(0.60, 1.0),
    new THREE.Vector2(0.01, 1.0),
  ]
  const geo = new THREE.LatheGeometry(pts, 16)
  // Subtle classical fluting ribs along the shaft
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    if (y > 0.20 && y < 0.78) {
      const ang = Math.atan2(z, x)
      const flute = 1 - 0.055 * Math.pow(Math.cos(ang * 8), 2)
      pos.setXYZ(i, x * flute, y, z * flute)
    }
  }
  geo.computeVertexNormals()
  return geo
}

// Tapered cylindrical corner bastion tower with battered stone base, molded cornice & corbelled drum.
function bastionTowerGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(1.22, 0.0),
    new THREE.Vector2(1.16, 0.18),
    new THREE.Vector2(1.04, 0.30),
    new THREE.Vector2(1.08, 0.34),
    new THREE.Vector2(0.98, 0.38),
    new THREE.Vector2(0.92, 0.82),
    new THREE.Vector2(0.98, 0.86),
    new THREE.Vector2(1.06, 0.92),
    new THREE.Vector2(1.06, 1.0),
    new THREE.Vector2(0.01, 1.0),
  ]
  const geo = new THREE.LatheGeometry(pts, 20)
  geo.computeVertexNormals()
  return geo
}

// Sculpted ribbed golden Mesopotamian onion/cupola dome with graceful crescent-spire finial.
function ribbedDomeGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(1.04, 0.0),
    new THREE.Vector2(1.06, 0.09),
    new THREE.Vector2(0.96, 0.15),
    new THREE.Vector2(1.02, 0.28),
    new THREE.Vector2(0.98, 0.42),
    new THREE.Vector2(0.84, 0.58),
    new THREE.Vector2(0.62, 0.72),
    new THREE.Vector2(0.35, 0.83),
    new THREE.Vector2(0.14, 0.91),
    new THREE.Vector2(0.07, 0.98),
    new THREE.Vector2(0.13, 1.04),
    new THREE.Vector2(0.04, 1.12),
    new THREE.Vector2(0.012, 1.32),
  ]
  const geo = new THREE.LatheGeometry(pts, 24)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    if (y > 0.14 && y < 0.88) {
      const ang = Math.atan2(z, x)
      const rib = 1 + 0.055 * Math.cos(ang * 12)
      pos.setXYZ(i, x * rib, y, z * rib)
    }
  }
  geo.computeVertexNormals()
  return geo
}

// Single smooth beveled Babylonian stepped-arch parapet merlon (replaces stacked boxes).
function merlonGeometry() {
  const s = new THREE.Shape()
  s.moveTo(-0.50, 0)
  s.lineTo(0.50, 0)
  s.lineTo(0.50, 0.34)
  s.lineTo(0.32, 0.34)
  s.lineTo(0.32, 0.62)
  s.lineTo(0.15, 0.62)
  s.lineTo(0.15, 0.86)
  s.quadraticCurveTo(0, 0.98, -0.15, 0.86)
  s.lineTo(-0.15, 0.62)
  s.lineTo(-0.32, 0.62)
  s.lineTo(-0.32, 0.34)
  s.lineTo(-0.50, 0.34)
  s.closePath()
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.34, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2,
  })
  geo.translate(0, 0, -0.17)
  return geo
}

// Sculpted curved terracotta & glazed Mesopotamian garden amphora / urn.
function amphoraGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.34, 0.0),
    new THREE.Vector2(0.28, 0.09),
    new THREE.Vector2(0.22, 0.18),
    new THREE.Vector2(0.46, 0.42),
    new THREE.Vector2(0.52, 0.62),
    new THREE.Vector2(0.42, 0.78),
    new THREE.Vector2(0.28, 0.88),
    new THREE.Vector2(0.38, 0.96),
    new THREE.Vector2(0.44, 1.0),
    new THREE.Vector2(0.35, 1.0),
    new THREE.Vector2(0.24, 0.88),
    new THREE.Vector2(0.01, 0.82),
  ]
  const geo = new THREE.LatheGeometry(pts, 16)
  geo.computeVertexNormals()
  return geo
}

// Sculpted Babylonian bronze fire brazier bowl on flared pedestal.
function brazierGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.44, 0.0),
    new THREE.Vector2(0.36, 0.10),
    new THREE.Vector2(0.18, 0.24),
    new THREE.Vector2(0.14, 0.66),
    new THREE.Vector2(0.26, 0.78),
    new THREE.Vector2(0.48, 0.88),
    new THREE.Vector2(0.56, 1.0),
    new THREE.Vector2(0.45, 1.0),
    new THREE.Vector2(0.35, 0.88),
    new THREE.Vector2(0.01, 0.84),
  ]
  const geo = new THREE.LatheGeometry(pts, 16)
  geo.computeVertexNormals()
  return geo
}

// Organic stratified natural sandstone cliff boulder / crag (eliminates boxy ground corners!).
function cliffCragGeometry(seedVal) {
  const geo = new THREE.IcosahedronGeometry(1, 3)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const ang = Math.atan2(z, x)
    const wave1 = Math.sin(ang * 3 + seedVal) * 0.16 + Math.cos(ang * 5 - seedVal * 1.3) * 0.09
    const strata = 0.075 * Math.sin(y * 11.0 + seedVal)
    // Flatten top slightly into natural mossy stone shelves & flare base outward
    const shelf = y > 0.35 ? 0.35 + (y - 0.35) * 0.45 : y
    const skirt = y < 0 ? 1.0 + (-y) * 0.34 : 1.0 - y * 0.18
    const radial = (1.0 + wave1 + strata) * skirt
    pos.setXYZ(i, x * radial, shelf * 0.88 + 0.62, z * radial)
  }
  geo.computeVertexNormals()
  return geo
}

// Sculpted reclining Babylonian Guardian Lion / Lamassu body (smooth organic profile, zero boxes!).
function guardianBodyGeometry() {
  const shape = new THREE.Shape()
  // Side profile of a regal crouching/reclining Mesopotamian lion facing +X (rotated to +Z on placement)
  shape.moveTo(-1.55, 0.0)
  shape.lineTo(1.75, 0.0)
  shape.quadraticCurveTo(1.88, 0.24, 1.55, 0.42) // extended front paws
  shape.lineTo(1.05, 0.52)
  shape.quadraticCurveTo(1.26, 0.98, 1.18, 1.48) // proud muscular chest & mane
  shape.quadraticCurveTo(1.36, 1.72, 1.30, 2.02) // sculpted face & beard
  shape.quadraticCurveTo(1.18, 2.38, 0.86, 2.42) // royal horned headdress crown
  shape.quadraticCurveTo(0.55, 2.35, 0.48, 1.92) // back of mane
  shape.quadraticCurveTo(0.15, 1.55, -0.65, 1.42) // sweeping feline spine
  shape.quadraticCurveTo(-1.38, 1.32, -1.58, 0.72) // muscular haunches
  shape.quadraticCurveTo(-1.70, 0.24, -1.55, 0.0)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.02, bevelEnabled: true, bevelThickness: 0.24, bevelSize: 0.18, bevelSegments: 4, curveSegments: 16,
  })
  geo.translate(0, 0, -0.51)
  geo.rotateY(-Math.PI / 2) // Face due South (+Z) toward approaching players
  geo.computeVertexNormals()
  return geo
}

// Sweeping curved feathered ceremonial golden wing for Guardian Lions.
function guardianWingGeometry() {
  const shape = new THREE.Shape()
  shape.moveTo(0.0, 0.0)
  shape.quadraticCurveTo(0.45, 0.75, 0.18, 1.38)
  shape.quadraticCurveTo(-0.35, 1.68, -1.25, 1.85)
  // Scalloped feathered trailing tips
  shape.quadraticCurveTo(-1.42, 1.62, -1.16, 1.45)
  shape.quadraticCurveTo(-1.48, 1.24, -1.20, 1.06)
  shape.quadraticCurveTo(-1.45, 0.86, -1.12, 0.68)
  shape.quadraticCurveTo(-1.26, 0.44, -0.92, 0.34)
  shape.quadraticCurveTo(-0.48, 0.14, 0.0, 0.0)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2, curveSegments: 12,
  })
  geo.translate(0, 0, -0.06)
  geo.rotateY(-Math.PI / 2)
  geo.computeVertexNormals()
  return geo
}

// Curved circular pedestal for statues and monument landmarks.
function circularPedestalGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(1.68, 0.0),
    new THREE.Vector2(1.62, 0.28),
    new THREE.Vector2(1.42, 0.42),
    new THREE.Vector2(1.36, 1.18),
    new THREE.Vector2(1.52, 1.34),
    new THREE.Vector2(1.56, 1.48),
    new THREE.Vector2(0.01, 1.48),
  ]
  const geo = new THREE.LatheGeometry(pts, 20)
  geo.computeVertexNormals()
  return geo
}

// Curved parabolic plunging waterfall sheet (arcs gracefully out from sluice & falls vertically).
function parabolicWaterfallGeometry(width, rise, run) {
  const segX = 10
  const segY = 16
  const positions = []
  const uvs = []
  const indices = []
  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY // 0 = splash base, 1 = upper spillway lip
    const drop = 1 - v // 0 at lip, 1 at bottom
    const y = v * rise
    const z = Math.pow(drop, 0.52) * run
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX
      const x = (u - 0.5) * width * (1 + drop * 0.12)
      const bow = Math.sin(u * Math.PI) * 0.18 * (1 - drop * 0.3)
      positions.push(x, y, z + bow)
      uvs.push(u, v)
      if (iy > 0 && ix > 0) {
        const d = iy * (segX + 1) + ix
        const a = d - (segX + 1) - 1
        indices.push(a, d - 1, d - (segX + 1), d - 1, d, d - (segX + 1))
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Lush broadleaf tropical fern & banana-leaf rosette (14 arching ribbed botanical blades, zero blobs!).
function fernRosetteGeometry(seedVal = 41) {
  const rand = random(seedVal)
  const positions = []
  const colors = []
  const greens = ['#1f592d', '#2f7236', '#468a3e', '#5fa044', '#266331'].map(c => new THREE.Color(c))
  const tipCol = new THREE.Color('#86b54c')
  const push = (p, c) => { positions.push(p[0], p[1], p[2]); colors.push(c.r, c.g, c.b) }

  const fronds = 14
  for (let f = 0; f < fronds; f++) {
    const upperTier = f >= 8
    const ang = f * 2.39996 + rand() * 0.25
    const dx = Math.cos(ang), dz = Math.sin(ang)
    const rx = -dz, rz = dx
    const len = upperTier ? (0.85 + rand() * 0.32) : (1.18 + rand() * 0.42)
    const archH = upperTier ? (0.78 + rand() * 0.25) : (0.52 + rand() * 0.24)
    const maxW = upperTier ? 0.18 : 0.24
    const baseC = greens[f % greens.length]
    const segs = 5
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs
      const w0 = Math.sin(Math.pow(t0, 0.72) * Math.PI) * maxW
      const w1 = Math.sin(Math.pow(t1, 0.72) * Math.PI) * maxW
      const pt = t => [
        dx * len * t,
        Math.sin(t * Math.PI * 0.76) * archH - t * t * (upperTier ? 0.18 : 0.34),
        dz * len * t,
      ]
      const c0 = pt(t0), c1 = pt(t1)
      const col0 = baseC.clone().lerp(tipCol, t0 * 0.42)
      const col1 = baseC.clone().lerp(tipCol, t1 * 0.52)
      const dark0 = col0.clone().multiplyScalar(0.84)
      const dark1 = col1.clone().multiplyScalar(0.84)

      // V-folded botanical blade with raised central rib for crisp sunlit shading
      const l0 = [c0[0] - rx * w0, c0[1] - w0 * 0.18, c0[2] - rz * w0]
      const r0 = [c0[0] + rx * w0, c0[1] - w0 * 0.18, c0[2] + rz * w0]
      const l1 = [c1[0] - rx * w1, c1[1] - w1 * 0.18, c1[2] - rz * w1]
      const r1 = [c1[0] + rx * w1, c1[1] - w1 * 0.18, c1[2] + rz * w1]

      push(c0, col0); push(l0, dark0); push(c1, col1)
      push(l0, dark0); push(l1, dark1); push(c1, col1)
      push(c0, col0); push(c1, col1); push(r0, dark0)
      push(r0, dark0); push(c1, col1); push(r1, dark1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

// Sculpted tapered Mediterranean cypress silhouette with organic ruffled foliage needles.
function cypressCrownGeometry() {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.21, 0.08),
    new THREE.Vector2(0.30, 0.22),
    new THREE.Vector2(0.26, 0.34),
    new THREE.Vector2(0.29, 0.46),
    new THREE.Vector2(0.22, 0.60),
    new THREE.Vector2(0.20, 0.72),
    new THREE.Vector2(0.12, 0.84),
    new THREE.Vector2(0.05, 0.94),
    new THREE.Vector2(0.005, 1.0),
  ]
  const geo = new THREE.LatheGeometry(pts, 12)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const ang = Math.atan2(z, x)
    const ruffle = 1 + 0.15 * Math.sin(ang * 5 + y * 14) + 0.09 * Math.cos(ang * 3 - y * 21)
    pos.setXYZ(i, x * ruffle, y, z * ruffle)
  }
  geo.computeVertexNormals()
  return geo
}

// Gnarled multi-branched Mediterranean olive/fig/pomegranate tree made of curved tapered branches
// & hundreds of dappled layered leaf-spray cards (NOT lumpy spheres!).
function ancientTreeGeometry(seedVal = 91) {
  const rand = random(seedVal)
  const positions = []
  const colors = []
  const barkA = new THREE.Color('#745638')
  const barkB = new THREE.Color('#4d3722')
  const leaves = ['#2b6131', '#3d7939', '#538d41', '#6fa249', '#316a35'].map(c => new THREE.Color(c))
  const fruit = [new THREE.Color('#d9385f'), new THREE.Color('#f2a538')]
  const push = (p, c) => { positions.push(p[0], p[1], p[2]); colors.push(c.r, c.g, c.b) }

  function addTube(points, rStart, rEnd, sides = 6) {
    for (let s = 0; s < points.length - 1; s++) {
      const t0 = s / (points.length - 1), t1 = (s + 1) / (points.length - 1)
      const p0 = points[s], p1 = points[s + 1]
      const r0 = THREE.MathUtils.lerp(rStart, rEnd, t0)
      const r1 = THREE.MathUtils.lerp(rStart, rEnd, t1)
      const dir = p1.clone().sub(p0).normalize()
      const ref = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
      const u = new THREE.Vector3().crossVectors(dir, ref).normalize()
      const v = new THREE.Vector3().crossVectors(dir, u).normalize()
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * TAU, a1 = ((i + 1) / sides) * TAU
        const c = (i % 2 === 0 ? barkA : barkB).clone().multiplyScalar(0.85 + 0.25 * t0)
        const v00 = p0.clone().addScaledVector(u, Math.cos(a0) * r0).addScaledVector(v, Math.sin(a0) * r0)
        const v01 = p0.clone().addScaledVector(u, Math.cos(a1) * r0).addScaledVector(v, Math.sin(a1) * r0)
        const v10 = p1.clone().addScaledVector(u, Math.cos(a0) * r1).addScaledVector(v, Math.sin(a0) * r1)
        const v11 = p1.clone().addScaledVector(u, Math.cos(a1) * r1).addScaledVector(v, Math.sin(a1) * r1)
        push([v00.x, v00.y, v00.z], c); push([v10.x, v10.y, v10.z], c); push([v11.x, v11.y, v11.z], c)
        push([v00.x, v00.y, v00.z], c); push([v11.x, v11.y, v11.z], c); push([v01.x, v01.y, v01.z], c)
      }
    }
  }

  function addLeafSpray(center, radius, count) {
    for (let i = 0; i < count; i++) {
      const a = rand() * TAU
      const elev = (rand() - 0.28) * Math.PI * 0.75
      const dist = radius * (0.28 + rand() * 0.72)
      const cx = center.x + Math.cos(a) * Math.cos(elev) * dist
      const cy = center.y + Math.sin(elev) * dist * 0.65
      const cz = center.z + Math.sin(a) * Math.cos(elev) * dist
      const isFruit = i % 11 === 0
      const sz = isFruit ? 0.14 : (0.34 + rand() * 0.26)
      const yaw = rand() * TAU
      const tilt = (rand() - 0.5) * 1.1
      const c = isFruit
        ? fruit[Math.floor(rand() * fruit.length)]
        : leaves[i % leaves.length].clone().multiplyScalar(0.84 + 0.34 * Math.max(0, (cy - 2.2) / 3.2))
      const ux = Math.cos(yaw) * sz, uz = Math.sin(yaw) * sz
      const vx = -Math.sin(yaw) * Math.cos(tilt) * sz * 0.65
      const vy = Math.sin(tilt) * sz * 0.65
      const vz = Math.cos(yaw) * Math.cos(tilt) * sz * 0.65
      const p0 = [cx - ux, cy, cz - uz]
      const p1 = [cx + vx, cy + vy + sz * 0.18, cz + vz]
      const p2 = [cx + ux, cy - sz * 0.12, cz + uz]
      const p3 = [cx - vx, cy - vy + sz * 0.14, cz - vz]
      push(p0, c); push(p1, c); push(p2, c)
      push(p0, c); push(p2, c); push(p3, c)
    }
  }

  // Curved gnarled trunk
  const trunk = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.14, 0.9, 0.08),
    new THREE.Vector3(0.06, 1.9, -0.05),
    new THREE.Vector3(-0.04, 2.75, 0.04),
  ]
  addTube(trunk, 0.34, 0.16, 7)

  // 5 spreading sculpted limbs crowned with feathery leaf-spray canopies
  for (let b = 0; b < 5; b++) {
    const ang = b * TAU / 5 + rand() * 0.45
    const reach = 1.45 + rand() * 0.65
    const topY = 3.85 + rand() * 1.15
    const bPts = [
      trunk[2].clone().lerp(trunk[3], 0.4 + rand() * 0.5),
      new THREE.Vector3(Math.cos(ang) * reach * 0.55, topY * 0.82, Math.sin(ang) * reach * 0.55),
      new THREE.Vector3(Math.cos(ang) * reach, topY, Math.sin(ang) * reach),
    ]
    addTube(bPts, 0.14, 0.045, 5)
    addLeafSpray(bPts[2], 1.25 + rand() * 0.35, 34)
  }
  addLeafSpray(new THREE.Vector3(0, 4.65, 0), 1.45, 42)

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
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

// Long cascading weeping ivy & vibrant bougainvillea vine curtain draping over stone arches.
function vineGeometry(length, seedVal) {
  const randomize = random(seedVal)
  const positions = []
  const colors = []
  const leafColors = ['#20552b', '#336e34', '#4b863e', '#629844', '#2a6030'].map(c => new THREE.Color(c))
  const bloomColors = ['#e03568', '#f2618a', '#f7aa38', '#cf2858'].map(c => new THREE.Color(c))
  for (let j = 0; j < 96; j++) {
    const t = (j + randomize()) / 96
    const angle = j * 2.39996
    const isBloom = j % 6 === 0
    const radius = isBloom ? (0.26 + randomize() * 0.20) : (0.34 + randomize() * 0.26)
    const x = Math.sin(t * 10 + seedVal) * 0.46 + Math.cos(angle) * 0.22
    const y = -length * t
    const z = Math.sin(angle) * 0.26 + (isBloom ? 0.10 : 0) + Math.sin(t * 3.14) * 0.22
    const color = isBloom
      ? bloomColors[Math.floor(randomize() * bloomColors.length)]
      : leafColors[j % leafColors.length]
    const tips = [
      [x, y + radius * 0.28, z],
      [x - radius * 0.65, y - radius * 0.24, z + 0.08],
      [x + 0.16 * Math.sin(angle), y - radius * 1.12, z + radius * 0.66],
      [x + radius * 0.70, y - radius * 0.16, z + 0.05],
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

// Draped vertical silk banner hanging from archway colonnades.
function bannerGeometry(width, height) {
  const geo = new THREE.PlaneGeometry(width, height, 6, 12)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i)
    const t = (height * 0.5 - y) / height // 0 at top, 1 at tapered swallowtail bottom
    const pinch = 1 - t * 0.25
    const ripple = Math.sin(t * 7.0) * 0.08
    pos.setXYZ(i, x * pinch, y, ripple)
  }
  geo.computeVertexNormals()
  return geo
}

// Soft billowing silk canopy awning geometry for the summit sanctuary pavilions.
function canopyGeometry(width, depth, sag = 0.55) {
  const geo = new THREE.PlaneGeometry(width, depth, 14, 14)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const nx = x / (width * 0.5), nz = z / (depth * 0.5)
    const droop = -(1 - nx * nx) * (1 - nz * nz) * sag
    const pleat = Math.sin(z * 1.4) * 0.08
    pos.setY(i, droop + pleat)
  }
  geo.computeVertexNormals()
  return geo
}

// GPU rising mist & spray particles hovering over every waterfall plunge pool.
function createWaterfallMist(mistOrigins, timeUniform, low) {
  const perFall = low ? 20 : 48
  const positions = []
  const seeds = []
  const sizes = []
  const rand = random(9913)
  for (const { x, y, z, width } of mistOrigins) {
    for (let i = 0; i < perFall; i++) {
      positions.push(
        x + (rand() - 0.5) * (width + 2.6),
        y + 0.25 + rand() * 0.85,
        z + (rand() - 0.5) * 3.8,
      )
      seeds.push(rand())
      sizes.push(2.0 + rand() * 2.6)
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
        p.y += cycle * (2.8 + aSeed * 2.5);
        p.x += sin(time * 0.9 + aSeed * 19.0) * (0.45 + cycle * 1.2);
        p.z += cycle * 1.6 + cos(time * 0.7 + aSeed * 13.0) * 0.55;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * (1.0 + cycle * 1.4) * 200.0) / max(2.0, -mv.z), 4.0, 104.0);
        vAlpha = sin(cycle * 3.14159) * 0.36 * (1.0 - smoothstep(145.0, 340.0, -mv.z));
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float puff = smoothstep(0.5, 0.08, d);
        vec3 col = vec3(0.96, 0.98, 0.94);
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

  const mats = createBabylonMaterials(maxAnisotropy, daylight, { quality })
  const batches = new Map()
  const mistOrigins = []

  const cube = save(new THREE.BoxGeometry(1, 1, 1))
  const column = save(columnGeometry())
  const bastion = save(bastionTowerGeometry())
  const dome = save(ribbedDomeGeometry())
  const merlonGeo = save(merlonGeometry())
  const amphora = save(amphoraGeometry())
  const brazierBowl = save(brazierGeometry())
  const flameQuad = save(flameQuadGeometry())
  const cypressGeo = save(cypressCrownGeometry())
  const fernA = save(fernRosetteGeometry(41))
  const fernB = save(fernRosetteGeometry(83))
  const treeA = save(ancientTreeGeometry(91))
  const treeB = save(ancientTreeGeometry(137))
  const crags = [11, 29, 47].map(s => save(cliffCragGeometry(s)))
  const lionBody = save(guardianBodyGeometry())
  const lionWing = save(guardianWingGeometry())
  const pedestalGeo = save(circularPedestalGeometry())
  const disc = save(new THREE.CylinderGeometry(1, 1, 0.24, 20))
  const ringCollar = save(new THREE.TorusGeometry(1, 0.14, 10, 28))
  const petal = save(new THREE.OctahedronGeometry(1, 0))
  const branch = save(new THREE.CylinderGeometry(0.30, 0.82, 1, 7))
  const palm = save(palmGeometry())
  const vineShapes = [3.6, 5.2, 7.0].map((length, i) => save(vineGeometry(length, 84 + i * 17)))
  const bannerGeo = save(bannerGeometry(1.15, 4.4))

  function add(geometry, material, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, tint, rx = 0, rz = 0) {
    const key = `${geometry.id}/${material.id}`
    if (!batches.has(key)) batches.set(key, { geometry, material, elements: [] })
    batches.get(key).elements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tint })
  }
  const box = (material, x, y, z, width, height, depth, rot = 0, tint) =>
    add(cube, material, x, y, z, width, height, depth, rot, tint)

  // Sculpted cylindrical corner bastion tower crowned by a gleaming ribbed golden cupola dome.
  function cornerBastion(x, baseY, z, radius, height, hasDome = true) {
    add(bastion, mats.wall, x, baseY, z, radius, height, radius)
    // Turquoise glazed collar & gilded ring wrapping the upper tower drum
    add(ringCollar, mats.lapisTile, x, baseY + height * 0.84, z, radius * 0.96, radius * 0.96, 1.3, 0, undefined, Math.PI / 2)
    add(ringCollar, mats.gold, x, baseY + height * 0.96, z, radius * 1.04, radius * 1.04, 0.9, 0, undefined, Math.PI / 2)
    if (hasDome) {
      // Open-air lantern columns supporting the ribbed golden dome
      const drumY = baseY + height
      const cols = 6
      for (let c = 0; c < cols; c++) {
        const a = (c / cols) * TAU
        add(column, mats.carvedStone, x + Math.cos(a) * radius * 0.72, drumY, z + Math.sin(a) * radius * 0.72,
          radius * 0.24, radius * 0.92, radius * 0.24)
      }
      add(disc, mats.lapisTile, x, drumY + radius * 0.96, z, radius * 0.92, 1.4, radius * 0.92)
      add(dome, mats.domeGold, x, drumY + radius * 1.06, z, radius * 0.88, radius * 1.15, radius * 0.88)
    }
  }

  // Sculpted open-air circular Royal Rotunda pavilion with 8 fluted columns & ribbed golden cupola dome.
  function royalRotunda(x, floor, z, radius, height, silkMat) {
    // Circular stepped travertine & glazed turquoise dais
    add(disc, mats.trim, x, floor + 0.14, z, radius * 1.14, 1.1, radius * 1.14)
    add(disc, mats.lapisTile, x, floor + 0.30, z, radius * 1.02, 0.9, radius * 1.02)
    const count = 8
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + Math.PI / 8
      const cx = x + Math.cos(a) * radius * 0.86
      const cz = z + Math.sin(a) * radius * 0.86
      add(column, mats.carvedStone, cx, floor + 0.36, cz, 0.56, height, 0.56)
      add(ringCollar, mats.gold, cx, floor + 0.36 + height * 0.94, cz, 0.34, 0.34, 0.65, 0, undefined, Math.PI / 2)
      // Hanging billowing silk banners between outer columns
      if (i % 2 === 0) {
        const ba = a + Math.PI / count
        const banner = new THREE.Mesh(bannerGeo, silkMat)
        banner.position.set(x + Math.cos(ba) * radius * 0.84, floor + height - 1.9, z + Math.sin(ba) * radius * 0.84)
        banner.rotation.y = -ba + Math.PI / 2
        world.add(banner)
      }
    }
    const eaves = floor + 0.36 + height
    add(ringCollar, mats.cobaltTile, x, eaves + 0.12, z, radius * 0.92, radius * 0.92, 2.2, 0, undefined, Math.PI / 2)
    add(ringCollar, mats.gold, x, eaves + 0.42, z, radius * 0.96, radius * 0.96, 1.1, 0, undefined, Math.PI / 2)
    add(dome, mats.domeGold, x, eaves + 0.46, z, radius * 0.94, radius * 1.18, radius * 0.94)
  }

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

  // True sculpted curved Winged Guardian Lion / Lamassu on a circular molded glazed pedestal.
  function guardianStatue(x, floor, z) {
    add(pedestalGeo, mats.cobaltTile, x, floor, z, 1.32, 1.08, 1.65)
    add(ringCollar, mats.gold, x, floor + 1.54, z, 1.98, 2.42, 0.9, 0, undefined, Math.PI / 2)
    const base = floor + 1.58
    add(lionBody, mats.carvedStone, x, base, z, 1.18, 1.18, 1.18)
    // Crowned gold & lapis royal diadem & swept feathered ceremonial wings
    add(ringCollar, mats.gold, x, base + 2.52, z + 1.12, 0.46, 0.46, 0.85, 0, undefined, Math.PI / 2)
    for (const side of [-1, 1]) {
      add(lionWing, mats.gold, x + side * 0.68, base + 0.92, z + 0.15, 1.05, 1.15, 1.15, side * -0.14, undefined, 0.06, side * -0.12)
      add(lionWing, mats.lapisTile, x + side * 0.78, base + 1.06, z + 0.04, 0.82, 0.82, 0.86, side * -0.16, undefined, 0.10, side * -0.15)
    }
  }

  // Sculpted terracotta or glazed garden amphora overflowing with tropical ferns & blooms.
  function gardenUrn(x, floor, z, scale = 1.0, glazed = false) {
    add(amphora, glazed ? mats.lapisTile : mats.terracotta, x, floor, z, scale * 1.1, scale * 1.25, scale * 1.1)
    add(ringCollar, mats.gold, x, floor + scale * 1.22, z, scale * 0.42, scale * 0.42, 0.55, 0, undefined, Math.PI / 2)
    add(fernA, mats.fernMat, x, floor + scale * 1.12, z, scale * 0.72, scale * 0.78, scale * 0.72, seed() * TAU)
    add(petal, seed() > 0.5 ? mats.blossomCrimson : mats.blossomGold, x, floor + scale * 1.48, z, 0.20 * scale, 0.18 * scale, 0.20 * scale, seed() * TAU)
  }

  // Sculpted bronze fire brazier with animated flickering flame.
  function brazier(x, floor, z, scale = 1.0) {
    add(disc, mats.trim, x, floor + 0.14 * scale, z, 0.72 * scale, 1.1 * scale, 0.72 * scale)
    add(disc, mats.cobaltTile, x, floor + 0.32 * scale, z, 0.58 * scale, 0.8 * scale, 0.58 * scale)
    add(brazierBowl, mats.bronze, x, floor + 0.42 * scale, z, 1.0 * scale, 1.45 * scale, 1.0 * scale)
    add(disc, mats.gold, x, floor + 1.84 * scale, z, 0.56 * scale, 0.30 * scale, 0.56 * scale)
    add(flameQuad, mats.fire, x, floor + 1.84 * scale, z, 1.18 * scale, 1.32 * scale, 1.18 * scale, seed() * TAU)
  }

  // Turquoise reflecting pool with sculpted curved-edge rock/ceramic rim & floating lotus blossoms.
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

    const pads = Math.min(9, Math.max(4, Math.floor((width * length) / 6.5)))
    for (let i = 0; i < pads; i++) {
      const px = x + (seed() - 0.5) * (width - 1.2)
      const pz = z + (seed() - 0.5) * (length - 1.2)
      const r = 0.24 + seed() * 0.22
      add(disc, mats.foliage, px, floor + 0.32, pz, r, 0.08, r, seed() * TAU, '#2b6b37')
      if (i % 2 === 0) {
        add(petal, mats.blossomCrimson, px, floor + 0.40, pz, r * 0.50, 0.15, r * 0.50, seed() * TAU)
      }
    }
  }

  // Parabolic plunging waterfall framed by mossy sandstone grotto boulders, bronze spouts & mist.
  function waterfall(x, lower, upper, front, width) {
    const run = 1.65
    const rise = upper - lower
    pool(x, lower, front + 3.45, width + 3.4, 5.6)

    // Upper stone spillway lip & bronze sluice spouts
    box(mats.cobaltTile, x, upper + 0.14, front + 0.24, width + 0.54, 0.62, 1.12)
    box(mats.trim, x, upper + 0.48, front + 0.14, width + 0.72, 0.16, 1.18)
    box(mats.bronze, x, upper + 0.16, front + 0.80, width + 0.18, 0.22, 0.44)

    const canalGeo = save(new THREE.PlaneGeometry(width * 0.86, 3.0))
    const canal = new THREE.Mesh(canalGeo, mats.poolWater)
    canal.position.set(x, upper + 0.26, front - 0.95)
    canal.rotation.x = -Math.PI / 2
    world.add(canal)

    // Curved parabolic water curtain arcing outward into the plunge pool
    const fallGeo = save(parabolicWaterfallGeometry(width, rise + 0.16, run))
    const veil = new THREE.Mesh(fallGeo, mats.waterfall)
    veil.position.set(x, lower + 0.24, front + 0.66)
    veil.renderOrder = 2
    veil.userData.skipGtao = true
    world.add(veil)

    mistOrigins.push({ x, y: lower + 0.34, z: front + 0.66 + run, width })

    // Sculpted mossy cliff boulders & tropical ferns hugging both flanks of every waterfall grotto!
    for (const side of [-1, 1]) {
      const rx = x + side * (width * 0.5 + 1.35)
      add(crags[0], mats.cliffRock, rx, lower, front + 1.1, 1.45, rise * 0.44, 1.55, seed() * TAU)
      add(crags[1], mats.cliffRock, rx + side * 0.8, lower, front + 2.8, 1.15, rise * 0.24, 1.25, seed() * TAU)
      add(fernA, mats.fernMat, rx + side * 0.2, lower + rise * 0.44, front + 1.2, 1.15, 1.1, 1.15, seed() * TAU)
      add(fernB, mats.fernMat, rx + side * 0.7, lower + 0.25, front + 4.4, 1.05, 1.0, 1.05, seed() * TAU)
      gardenUrn(x + side * (width * 0.5 + 0.58), upper + 0.32, front + 0.18, 0.72, true)
    }
  }

  function gardenBed(x, floor, z, width, depth, withTree = true) {
    box(mats.inset, x, floor + 0.14, z, width, 0.28, depth)
    box(mats.earth, x, floor + 0.29, z, width - 0.46, 0.12, depth - 0.46)
    for (const side of [-1, 1]) {
      box(mats.trim, x + side * (width * 0.5 - 0.13), floor + 0.29, z, 0.26, 0.20, depth)
      box(mats.trim, x, floor + 0.29, z + side * (depth * 0.5 - 0.13), width - 0.46, 0.20, 0.26)
    }
    const count = low ? 7 : 13
    for (let i = 0; i < count; i++) {
      const dx = (seed() - 0.5) * (width - 0.82)
      const dz = (seed() - 0.5) * (depth - 0.72)
      const scale = 0.62 + seed() * 0.62
      add(i % 2 === 0 ? fernA : fernB, mats.fernMat, x + dx, floor + 0.30, z + dz, scale, scale * 0.92, scale, seed() * TAU)
      if (i % 3 === 0) {
        add(petal, i % 2 ? mats.blossomGold : mats.blossomCrimson,
          x + dx + (seed() - 0.5) * 0.22, floor + 0.42 + scale * 0.55, z + dz + (seed() - 0.5) * 0.22,
          0.18 + seed() * 0.12, 0.16 + seed() * 0.08, 0.18 + seed() * 0.12, seed() * TAU)
      }
    }
    if (withTree) {
      const stature = 0.78 + seed() * 0.46
      add(palm, mats.palmMat, x, floor + 0.30, z, stature, stature, stature, seed() * TAU)
    }
  }

  function cypress(x, floor, z, height) {
    add(branch, mats.bark, x, floor + height * 0.16, z, 0.24, height * 0.34, 0.24, seed() * TAU)
    const tint = CYPRESS_GREENS[Math.floor(seed() * CYPRESS_GREENS.length)]
    add(cypressGeo, mats.foliage, x, floor + height * 0.14, z, height * 0.80, height * 0.90, height * 0.80, seed() * TAU, tint)
  }

  function ancientTree(x, floor, z, scale = 1.0, variant = 0) {
    add(variant % 2 === 0 ? treeA : treeB, mats.fernMat, x, floor, z, scale, scale, scale, seed() * TAU)
  }

  // 1. Build all 4 stepped terraces aligned 1:1 with TERRACES collision geometry,
  //    softened with cylindrical domed corner bastions, molded arches, hanging vines & cliff foundations!
  for (const [i, terrace] of TERRACES.entries()) {
    const lower = TERRACES[i - 1]?.y ?? 0
    const { width, depth, z, y, stairWidth, stairRun } = terrace
    const front = z + depth / 2
    const back = z - depth / 2
    const rise = y - lower
    const cavity = i === 0 ? 2.9 : 2.2
    const cap = 0.28

    // Solid sandstone terrace core & overhanging flagstone cornice
    box(mats.wall, 0, lower + (rise - cap) / 2, z - cavity / 2, width, rise - cap, depth - cavity)
    box(mats.trim, 0, y - cap / 2, z, width + 0.36, cap, depth + 0.32)
    box(mats.inset, 0, lower + 0.34, front - 0.12, width + 0.42, 0.64, 0.44)
    box(mats.wall, 0, lower + (rise - cap) / 2, front - cavity * 0.5, stairWidth + 0.86, rise - cap, cavity)

    // Cylindrical Corner Bastion Towers with Ribbed Golden Cupola Domes! (Destroys boxy corners!)
    const towerR = i === 0 ? 3.9 : i === 1 ? 3.2 : i === 2 ? 2.7 : 2.3
    for (const side of [-1, 1]) {
      cornerBastion(side * (width * 0.5), lower, front, towerR, rise + 0.9, i < 3)
      cornerBastion(side * (width * 0.5), lower, back, towerR * 0.92, rise + 0.8, i === 0 || i === 2)
    }

    // Recessed vaulted arcade bays with fluted lotus columns & glazed ceramic sanctuary panels
    const wingWidth = (width - stairWidth - 0.86) / 2
    const count = i === 0 ? 8 : i === 1 ? 6 : i === 2 ? 4 : 3
    const bay = wingWidth / count
    const radius = bay * 0.32
    const spring = rise * 0.45
    const cutHeight = rise - cap
    const arch = save(archVoid(bay, cutHeight, radius, spring, cavity))
    const voussoirs = save(archBands(radius, 0.44, spring, 0.38))

    for (const side of [-1, 1]) {
      for (let j = 0; j < count; j++) {
        const x = side * (stairWidth / 2 + 0.43 + bay * (j + 0.5))
        add(arch, mats.wall, x, lower, front - cavity, 1, 1, 1)
        add(voussoirs, mats.trim, x, lower, front - 0.12)
        for (const sign of [-1, 1]) {
          add(column, mats.carvedStone, x + sign * (radius + 0.22), lower, front + 0.06, 0.50, spring, 0.50)
          add(ringCollar, mats.lapisTile, x + sign * (radius + 0.22), lower + spring - 0.04, front + 0.06, 0.34, 0.34, 0.7, 0, undefined, Math.PI / 2)
          add(ringCollar, mats.gold, x + sign * (radius + 0.22), lower + spring + 0.08, front + 0.06, 0.38, 0.38, 0.5, 0, undefined, Math.PI / 2)
        }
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

      // Sculpted stepped Babylonian merlons along side terrace rims
      const sideMerlons = Math.max(5, Math.floor(depth / 6.8))
      for (let m = 0; m < sideMerlons; m++) {
        const mz = back + 3.5 + (m / Math.max(1, sideMerlons - 1)) * (depth - 7.0)
        add(merlonGeo, m % 2 === 0 ? mats.trim : mats.cobaltTile, side * (width / 2 - 0.16), y, mz, 0.85, 0.85, 0.85, Math.PI / 2)
      }

      // Overflowing lush hanging vine curtains & broadleaf ferns draping over every cornice!
      box(mats.trim, side * (width + stairWidth) / 4, y + 0.12, front - 0.42, wingWidth - 0.24, 0.26, 1.0)
      box(mats.earth, side * (width + stairWidth) / 4, y + 0.26, front - 0.42, wingWidth - 0.54, 0.08, 0.80)
      const creepers = low ? 9 : 18
      for (let j = 0; j < creepers; j++) {
        const t = (j + 0.18 + seed() * 0.54) / creepers
        const x = side * (stairWidth / 2 + 1.0 + (wingWidth - 2.0) * t)
        const variation = Math.floor(seed() * vineShapes.length)
        const size = 0.62 + seed() * 0.78
        add(vineShapes[variation], mats.vineMat, x, y + 0.24, front + 0.46 + seed() * 0.25, size, size, size, seed() * 0.5)
        const fernScale = 0.78 + seed() * 0.62
        add(j % 2 === 0 ? fernA : fernB, mats.fernMat, x, y + 0.26, front - 0.24, fernScale, fernScale * 0.88, fernScale, seed() * TAU)
        if (!low) {
          add(vineShapes[(variation + 1) % 3], mats.vineMat, x + 0.42, y + 0.20, front + 0.50,
            size * 0.88, size * 0.96, size * 0.88, seed() * 0.8)
          if (j % 2 === 0) {
            add(petal, j % 4 === 0 ? mats.blossomCrimson : mats.blossomGold,
              x + 0.14, y + 0.86, front - 0.12, 0.26, 0.22, 0.26, seed() * TAU)
          }
        }
        if (j % 2 === 0) {
          add(vineShapes[(variation + 1) % 3], mats.vineMat, side * (width / 2 + 0.30), y + 0.14,
            z + (seed() - 0.5) * (depth - 4), size, size * 1.15, size, Math.PI / 2)
        }
      }
    }

    // Grand central ceremonial staircases (1:1 collision alignment with babylon-layout.js ramps)
    const steps = Math.round(rise / 0.30)
    for (let step = 0; step < steps; step++) {
      const fraction = (step + 1) / steps
      const height = rise * fraction
      const t = (step + 0.5) / steps
      const stepZ = front + stairRun * (1 - t)
      const treadDepth = stairRun / steps + 0.045
      box(mats.wall, 0, lower + height / 2, stepZ, stairWidth, height, stairRun / steps + 0.015)
      box(mats.trim, 0, lower + height - 0.04, stepZ, stairWidth + 0.10, 0.095, treadDepth)
      box(mats.cobaltTile, 0, lower + height + 0.012, stepZ, stairWidth * 0.24, 0.025, treadDepth)
      for (const side of [-1, 1]) {
        const x = side * (stairWidth / 2 + 0.42)
        box(mats.wall, x, lower + height / 2 + 0.12, stepZ, 0.78, height + 0.24, stairRun / steps + 0.024)
        box(step % 4 === 0 ? mats.lapisTile : mats.trim, x, lower + height + 0.22, stepZ, 0.84, 0.12, stairRun / steps + 0.04)
      }
    }

    // Lush terrace garden beds, palms, gnarled ancient olive/fig trees, urns, braziers & curved waterfalls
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
        if (j % 4 === 1) cypress(side * (width / 2 - 3.8), y + 0.26, tz, 5.0 + seed() * 2.2)
        if (j % 4 === 3) ancientTree(side * (width / 2 - 3.8), y + 0.26, tz, 0.92 + seed() * 0.34, j + i)
      }
      if (i < 3) {
        const x = side * (width * 0.5 - 8.9)
        const tz = front - 7.25
        gardenBed(x, y, tz, 5.5, 4.4, false)
        ancientTree(x, y + 0.28, tz, 0.98 + seed() * 0.32, i * 2 + Number(side > 0))
      }
      brazier(side * (stairWidth / 2 + 1.25), y, front - 1.35, 1.05)
      gardenUrn(side * (stairWidth / 2 + 2.85), y, front - 1.25, 0.95, i % 2 === 0)
      rosette(side * (stairWidth / 2 + 1.85), lower + Math.min(2.8, rise * 0.42), front + 0.30, 0.56)
      const fallX = (i === 0 ? 0.69 : i === 1 ? 0.53 : i === 2 ? 0.55 : 0.58) * width / 2
      waterfall(side * fallX, lower, y, front, i === 0 ? 4.4 : i === 1 ? 3.7 : 2.65)
    }
  }

  // 2. Sculpted Mossy Sandstone Cliff & Rockwork Foundation hugging the flanks & rear of the Hanging Gardens!
  //    Blends the base of the palace organically into the oasis landscape instead of hard boxy walls.
  const baseT = TERRACES[0]
  const baseFront = baseT.z + baseT.depth / 2
  const baseBack = baseT.z - baseT.depth / 2
  for (const side of [-1, 1]) {
    // Stepped mossy boulders cascading along the East and West side flanks
    for (let k = 0; k < 11; k++) {
      const t = k / 10
      const rz = baseBack - 2 + t * (baseT.depth + 4)
      const rx = side * (baseT.width * 0.5 + 3.2 + Math.sin(k * 1.7) * 1.8)
      const scaleH = 3.2 + Math.sin(t * Math.PI) * 3.8 + seed() * 1.8
      const scaleW = 3.6 + seed() * 2.6
      add(crags[k % crags.length], mats.cliffRock, rx, -0.35, rz, scaleW, scaleH, scaleW * 1.1, seed() * TAU)
      if (k % 2 === 0) {
        add(fernA, mats.fernMat, rx + side * 0.4, scaleH * 0.85, rz, 1.4, 1.3, 1.4, seed() * TAU)
      }
      if (k % 3 === 1) {
        ancientTree(rx + side * 2.8, 0, rz, 1.05 + seed() * 0.35, k)
      }
    }
    // Lush organic rockwork skirting the rear northern cliff face
    for (let k = 0; k < 6; k++) {
      const rx = side * (8 + k * 9.5)
      const rz = baseBack - 3.5 - seed() * 2.8
      const h = 4.2 + seed() * 4.5
      add(crags[(k + 1) % crags.length], mats.cliffRock, rx, -0.35, rz, 5.2 + seed() * 2.5, h, 4.6 + seed() * 2.2, seed() * TAU)
      add(fernB, mats.fernMat, rx, h * 0.85, rz, 1.5, 1.4, 1.5, seed() * TAU)
    }
  }

  // 3. Crowning Summit Sanctuary (Tier 4): Grand Cobalt Ishtar Archway, Twin Domed Royal Rotundas & Golden Lotus Fountain!
  const top = TERRACES.at(-1).y
  const shrineZ = -30.5
  const gateRadius = 4.25
  const gateSpring = 4.35
  const gate = save(archVoid(23.2, 11.4, gateRadius, gateSpring, 3.6))
  const gateStone = save(archBands(gateRadius, 0.60, gateSpring, 0.52))
  add(gate, mats.cobaltTile, 0, top, shrineZ - 3.4)
  add(gateStone, mats.gold, 0, top + 0.03, shrineZ + 0.14)
  box(mats.lapisTile, 0, top + 11.55, shrineZ - 1.6, 23.9, 0.52, 4.1)
  box(mats.gold, 0, top + 11.88, shrineZ - 1.6, 24.4, 0.14, 4.25)
  box(mats.trim, 0, top + 12.08, shrineZ - 1.56, 24.8, 0.28, 4.4)

  // Central crowning golden cupola dome rising directly above the Summit Ishtar Sanctuary!
  add(disc, mats.lapisTile, 0, top + 12.32, shrineZ - 1.6, 4.8, 1.8, 4.8)
  add(dome, mats.domeGold, 0, top + 12.56, shrineZ - 1.6, 4.4, 6.2, 4.4)

  // Sculpted stepped Babylonian merlons flanking the central dome along the Ishtar Gate crest
  for (const m of [-6, -5, -4, -3, 3, 4, 5, 6]) {
    add(merlonGeo, m % 2 === 0 ? mats.gold : mats.trim, m * 1.82, top + 12.20, shrineZ - 1.56, 1.38, 1.42, 1.38)
  }

  // Flanking Twin Domed Royal Rotundas & Billowing Silk Sun-Canopies
  const canopyGeo = save(canopyGeometry(5.2, 11.2, 0.50))
  for (const side of [-1, 1]) {
    royalRotunda(side * 14.4, top, -25.8, 4.3, 6.6, side < 0 ? mats.silkCrimson : mats.silkSaffron)

    add(column, mats.gold, side * (gateRadius + 0.34), top, shrineZ + 0.20, 0.44, gateSpring, 0.44)
    for (let j = 0; j < 3; j++) {
      rosette(side * 7.2, top + 2.75 + j * 2.45, shrineZ + 0.18, 0.74)
    }

    const awning = new THREE.Mesh(canopyGeo, side < 0 ? mats.silkCrimson : mats.silkSaffron)
    awning.position.set(side * 9.8, top + 6.95, -24.0)
    awning.castShadow = !low
    world.add(awning)

    brazier(side * 5.75, top, shrineZ + 2.35, 1.28)
    gardenUrn(side * 8.4, top, -18.2, 1.15, true)
  }

  // Summit ceremonial mosaic carpet & Sacred Lotus Reflecting Pool with sculpted tiered fountain
  box(mats.trim, 0, top + 0.04, -22.2, 10.6, 0.06, 14.0)
  box(mats.cobaltTile, 0, top + 0.08, -22.2, 1.45, 0.03, 13.8)
  box(mats.gold, -0.82, top + 0.085, -22.2, 0.14, 0.03, 13.8)
  box(mats.gold, 0.82, top + 0.085, -22.2, 0.14, 0.03, 13.8)
  pool(0, top, -37.2, 9.6, 5.0)

  // Sculpted 3-tier golden lotus fountain in the summit reflecting pool
  add(column, mats.bronze, 0, top + 0.15, -37.2, 0.65, 2.2, 0.65)
  add(brazierBowl, mats.gold, 0, top + 1.45, -37.2, 2.3, 0.88, 2.3)
  add(brazierBowl, mats.bronze, 0, top + 2.38, -37.2, 1.4, 0.72, 1.4)
  add(petal, mats.gold, 0, top + 3.30, -37.2, 0.38, 0.62, 0.38)
  mistOrigins.push({ x: 0, y: top + 1.25, z: -37.2, width: 2.4 })

  for (const side of [-1, 1]) {
    gardenBed(side * 9.8, top, -36.4, 4.6, 5.2, false)
    cypress(side * 9.8, top + 0.28, -36.4, 6.2)
  }
  // Curved arched sanctuary altar alcove at the northern rim
  box(mats.inset, 0, top + 1.28, -40.2, 13.2, 2.52, 0.78)
  box(mats.cobaltTile, 0, top + 1.56, -39.78, 10.4, 1.58, 0.16)
  box(mats.gold, 0, top + 2.42, -40.2, 13.4, 0.14, 0.96)
  box(mats.trim, 0, top + 2.60, -40.2, 13.6, 0.24, 1.04)
  rosette(0, top + 1.56, -39.62, 0.96)

  // 4. Grand Ground-Level Entrance Plaza: Sculpted Winged Guardian Lions, Urns, Olive Groves & Fire Braziers
  for (const side of [-1, 1]) {
    guardianStatue(side * 12.2, 0, 56.5)
    gardenBed(side * 28.0, 0, 45.8, 4.6, 5.0, true)
    gardenBed(side * 16.5, 0, 47.6, 5.2, 5.8, true)
    ancientTree(side * 24.0, 0, 56.0, 1.18, side > 0 ? 1 : 0)
    brazier(side * 11.4, 0, 62.5, 1.32)
    gardenUrn(side * 13.8, 0, 68.5, 1.25, false)
    brazier(side * 11.4, 0, 75.0, 1.15)
    // Lush rocky mossy berm framing the entrance plaza outer corners
    add(crags[2], mats.cliffRock, side * 36.0, -0.3, baseFront + 4.5, 4.6, 3.2, 4.2, seed() * TAU)
    add(fernA, mats.fernMat, side * 35.5, 2.4, baseFront + 4.8, 1.6, 1.5, 1.6, seed() * TAU)
  }

  // Finalize all batched instanced meshes
  const dummy = new THREE.Object3D()
  const tint = new THREE.Color()
  for (const { geometry, material, elements } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, elements.length)
    const isFire = material === mats.fire
    mesh.receiveShadow = !isFire
    mesh.castShadow = !low && !isFire
    if (isFire) mesh.userData.skipGtao = true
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
  mist.points.userData.skipGtao = true
  world.add(mist.points)

  return {
    mats,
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
