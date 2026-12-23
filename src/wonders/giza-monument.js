import * as THREE from 'three'
import { createGizaMaterials } from './giza-materials.js'

const TAU = Math.PI * 2

function latheProfile(points, segments = 20) {
  const pts = points.map(([r, y]) => new THREE.Vector2(Math.max(0.01, r), y))
  const geo = new THREE.LatheGeometry(pts, segments)
  geo.computeVertexNormals()
  return geo
}

// Exact architectural truncated or pointed square pyramid with guaranteed outward normals & crisp edges
function buildSquareFrustumGeometry(bottomHalf, topHalf, height) {
  const b = bottomHalf
  const t = topHalf
  const h = height
  const positions = []
  const uvs = []
  const addTri = (ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz)
    uvs.push(au, av, bu, bv, cu, cv)
  }
  const addFace = (p0, p1, p2, p3) => {
    addTri(p0[0], p0[1], p0[2], 0, 0, p1[0], p1[1], p1[2], 1, 0, p2[0], p2[1], p2[2], 1, 1)
    if (t > 0.001) {
      addTri(p0[0], p0[1], p0[2], 0, 0, p2[0], p2[1], p2[2], 1, 1, p3[0], p3[1], p3[2], 0, 1)
    }
  }
  addFace([b, 0, -b], [-b, 0, -b], [-t, h, -t], [t, h, -t])
  addFace([-b, 0, b], [b, 0, b], [t, h, t], [-t, h, t])
  addFace([b, 0, b], [b, 0, -b], [t, h, -t], [t, h, t])
  addFace([-b, 0, -b], [-b, 0, b], [-t, h, t], [-t, h, -t])
  if (t > 0.001) {
    addTri(-t, h, t, 0, 0, t, h, t, 1, 0, t, h, -t, 1, 1)
    addTri(-t, h, t, 0, 0, t, h, -t, 1, 1, -t, h, -t, 0, 1)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

// Tapered Egyptian Temple Pylon gateway tower with crisp battered faces
function buildPylonTowerGeometry(wBottom, dBottom, wTop, dTop, height) {
  const wb = wBottom * 0.5, db = dBottom * 0.5
  const wt = wTop * 0.5, dt = dTop * 0.5
  const h = height
  const positions = []
  const uvs = []
  const addQuad = (p0, p1, p2, p3) => {
    positions.push(
      p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2],
      p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2],
    )
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1)
  }
  addQuad([wb, 0, -db], [-wb, 0, -db], [-wt, h, -dt], [wt, h, -dt])
  addQuad([-wb, 0, db], [wb, 0, db], [wt, h, dt], [-wt, h, dt])
  addQuad([wb, 0, db], [wb, 0, -db], [wt, h, -dt], [wt, h, dt])
  addQuad([-wb, 0, -db], [-wb, 0, db], [-wt, h, dt], [-wt, h, -dt])
  addQuad([-wt, h, dt], [wt, h, dt], [wt, h, -dt], [-wt, h, -dt])
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

// Authentic Flared Egyptian Cavetto Cornice (concave outward sweep crowning temple pylons & gateways!)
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

// Sculpted 6-Reed Bundled Egyptian Papyrus-Shaft & Blossoming Lotus-Capital Column!
function bundledLotusColumnGeometry(radius, height) {
  const profile = [
    [radius * 1.54, 0],
    [radius * 1.52, height * 0.045],
    [radius * 1.38, height * 0.068],
    [radius * 1.06, height * 0.095],
    [radius * 1.02, height * 0.17],
    [radius * 0.96, height * 0.45],
    [radius * 0.86, height * 0.76],
    // Triple carved papyrus necking bands right below capital
    [radius * 0.90, height * 0.785],
    [radius * 0.78, height * 0.805],
    [radius * 0.86, height * 0.822],
    [radius * 0.75, height * 0.84],
    // Blossoming papyrus-lotus bell capital
    [radius * 1.08, height * 0.895],
    [radius * 1.44, height * 0.955],
    [radius * 1.38, height * 0.975],
    [radius * 1.15, height],
  ]
  const radialSegs = 24
  const geo = latheProfile(profile, radialSegs)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const t = y / height
    // 6-lobed bundled papyrus reed ribs along the main shaft (t = 0.11..0.77)
    if (t > 0.10 && t < 0.78) {
      const env = Math.sin(((t - 0.10) / 0.68) * Math.PI)
      const ang = Math.atan2(z, x)
      const lobe = 1 + Math.cos(ang * 6) * 0.068 * Math.min(1, env * 3.0)
      pos.setX(i, x * lobe)
      pos.setZ(i, z * lobe)
    }
  }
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

// Organically Sculpted Stratified-Bedrock Great Sphinx Lion Body (custom anatomical loft with geological strata!)
function buildSculptedSphinxBodyGeometry() {
  // Cross-sections from rear rump (x = -25) to broad royal chest (x = +15)
  const sections = [
    { x: -25.2, cy: 2.2, rx: 4.8, ry: 2.4, topFlat: 0.25 },
    { x: -22.5, cy: 4.1, rx: 7.4, ry: 4.3, topFlat: 0.30 },
    { x: -17.5, cy: 4.6, rx: 8.3, ry: 4.9, topFlat: 0.35 },
    { x: -11.5, cy: 4.2, rx: 7.1, ry: 4.4, topFlat: 0.28 },
    { x: -4.5,  cy: 4.4, rx: 6.7, ry: 4.5, topFlat: 0.24 },
    { x: 3.0,   cy: 5.0, rx: 7.2, ry: 5.0, topFlat: 0.25 },
    { x: 9.5,   cy: 5.8, rx: 7.8, ry: 5.6, topFlat: 0.32 },
    { x: 13.8,  cy: 5.4, rx: 6.9, ry: 5.2, topFlat: 0.36 },
    { x: 16.2,  cy: 3.4, rx: 5.0, ry: 3.3, topFlat: 0.20 },
  ]
  const ringSegs = 28
  const positions = []
  const uvs = []
  const indices = []

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s]
    const u = s / (sections.length - 1)
    for (let r = 0; r <= ringSegs; r++) {
      const v = r / ringSegs
      const ang = v * TAU
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)

      // Ground the bottom cleanly flat at y = 0 while keeping broad muscular flanks & slightly arched spine
      let py = sec.cy + sa * sec.ry
      if (py < 0) py = 0
      let pz = ca * sec.rx
      // Slight wider haunch/belly ground skirt flare near base
      const lowFlare = 1 + Math.max(0, 1 - py / 3.2) * 0.14
      pz *= lowFlare

      // Carve authentic Giza Plateau horizontal sedimentary strata ridges into the bedrock surface!
      const strata = Math.sin(py * 2.15 + sec.x * 0.08) * 0.22 + Math.sin(py * 4.7 - sec.x * 0.14) * 0.09
      const erosion = Math.sin(sec.x * 0.55 + ang * 3.0) * 0.14
      const sideFactor = Math.abs(ca) * (py > 0.35 ? 1 : 0)
      pz += Math.sign(ca) * (strata + erosion) * sideFactor

      // Slight dorsal spine crest along top
      const spine = Math.max(0, sa - 0.85) * 0.45
      py += spine * (1 - sec.topFlat)

      positions.push(sec.x, py, pz)
      uvs.push(u * 4.5, v * 2.5)
    }
  }
  const stride = ringSegs + 1
  for (let s = 0; s < sections.length - 1; s++) {
    for (let r = 0; r < ringSegs; r++) {
      const a = s * stride + r
      const b = (s + 1) * stride + r
      const c = (s + 1) * stride + r + 1
      const d = s * stride + r + 1
      indices.push(a, b, c, a, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Sculpted Monumental Lion Foreleg & Grounded Architectural Paw (facing +X!)
function buildSphinxForelegGeometry() {
  const sections = [
    { x: 11.5, w: 3.1, h: 4.5, yOff: 0.0 },
    { x: 15.0, w: 2.7, h: 3.7, yOff: 0.0 },
    { x: 20.5, w: 2.35, h: 3.15, yOff: 0.0 },
    { x: 26.5, w: 2.25, h: 2.85, yOff: 0.0 },
    { x: 29.8, w: 2.75, h: 2.55, yOff: 0.0 },
    { x: 32.2, w: 2.65, h: 1.75, yOff: 0.0 },
    { x: 33.4, w: 1.95, h: 0.72, yOff: 0.0 },
  ]
  const ringSegs = 18
  const positions = []
  const uvs = []
  const indices = []

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s]
    const u = s / (sections.length - 1)
    for (let r = 0; r <= ringSegs; r++) {
      const v = r / ringSegs
      const ang = v * Math.PI // Arch from -Z (0) over top (PI/2) to +Z (PI), closing cleanly along the flat ground
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      // Squared architectural stone paw cross-section (not a soft balloon!)
      const sq = Math.pow(Math.abs(ca), 0.72) * Math.sign(ca)
      const topArch = Math.pow(sa, 0.78)
      let pz = sq * sec.w
      let py = sec.yOff + topArch * sec.h
      // Subtle toe ridges sculpted into the eastern paw tip
      if (s >= 4) {
        const toeWave = Math.cos(ca * Math.PI * 3.5) * 0.16 * sa
        py += toeWave
      }
      positions.push(sec.x, py, pz)
      uvs.push(u * 3.5, v * 1.4)
    }
  }
  const stride = ringSegs + 1
  for (let s = 0; s < sections.length - 1; s++) {
    for (let r = 0; r < ringSegs; r++) {
      const a = s * stride + r
      const b = (s + 1) * stride + r
      const c = (s + 1) * stride + r + 1
      const d = s * stride + r + 1
      indices.push(a, b, c, a, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Smooth organic wind-swept desert sand drift mound (cosine bell profile with zero faceted cone peak!)
function buildSmoothSandDriftGeometry(radius = 1, height = 1, radialSegs = 28) {
  const pts = []
  const steps = 10
  for (let i = 0; i <= steps; i++) {
    const t = i / steps // 0 = top crest, 1 = outer skirt edge
    const r = Math.max(0.005, t * radius)
    // Gentle S-curve wind-swept dune profile: rounded dome crest tapering smoothly to zero at perimeter
    const y = height * 0.5 * (1 + Math.cos(t * Math.PI)) * (1 - t * 0.14)
    pts.push(new THREE.Vector2(r, y))
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs)
  geo.computeVertexNormals()
  return geo
}

// Rounded, muscular royal lion chest & shoulder transition (eliminates flat boxy pylon chest!)
function buildSculptedSphinxChestGeometry() {
  const sections = [
    { y: 0.0,  cx: 12.6, rx: 5.4, rz: 7.1 },
    { y: 2.2,  cx: 12.7, rx: 5.3, rz: 6.9 },
    { y: 4.8,  cx: 12.6, rx: 5.0, rz: 6.5 },
    { y: 7.4,  cx: 12.4, rx: 4.6, rz: 5.9 },
    { y: 9.6,  cx: 12.4, rx: 4.1, rz: 5.0 },
    { y: 10.9, cx: 12.6, rx: 3.3, rz: 3.9 },
  ]
  const ringSegs = 28
  const positions = []
  const uvs = []
  const indices = []

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s]
    const v = s / (sections.length - 1)
    for (let r = 0; r <= ringSegs; r++) {
      const u = r / ringSegs
      const ang = u * TAU
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      // Superellipse cross-section: gently squared architectural shoulders with soft rounded chest swell
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.78)
      const sz = Math.sign(sa) * Math.pow(Math.abs(sa), 0.82)
      const breastSwell = ca > 0 ? Math.pow(ca, 2.0) * Math.sin(v * Math.PI) * 0.75 : 0
      const px = sec.cx + sx * sec.rx + breastSwell
      const pz = sz * sec.rz
      positions.push(px, sec.y, pz)
      uvs.push(u * 2.5, v * 1.8)
    }
  }
  const stride = ringSegs + 1
  for (let s = 0; s < sections.length - 1; s++) {
    for (let r = 0; r < ringSegs; r++) {
      const a = s * stride + r
      const b = s * stride + r + 1
      const c = (s + 1) * stride + r + 1
      const d = (s + 1) * stride + r
      indices.push(a, b, c, a, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Sculpted Monumental Intact Pharaoh Head (clean royal Old Kingdom cranial planes, orbital hollows, high cheekbones & strong chin!)
function buildSculptedPharaohHeadGeometry() {
  const geo = new THREE.SphereGeometry(3.22, 42, 32)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    y *= 1.18
    z *= 0.93
    x *= 1.02

    // Face looks due East (+X)
    if (x > 0.0) {
      const ny = y / 3.80
      const nz = z / 3.00
      const absZ = Math.abs(nz)

      // Flat-sculpted noble forehead plane
      const forehead = Math.exp(-Math.pow((ny - 0.45) * 4.5, 2)) * Math.exp(-Math.pow(absZ * 1.4, 2)) * 0.24
      // Strong overhanging supraorbital brow ridge
      const brow = Math.exp(-Math.pow((ny - 0.27) * 9.5, 2)) * Math.exp(-Math.pow(absZ * 1.45, 2)) * 0.42
      // Deep clean recessed eye sockets under the brow
      const eyeSocket = Math.exp(-Math.pow((ny - 0.12) * 11.5, 2)) * Math.exp(-Math.pow((absZ - 0.34) * 5.8, 2)) * 0.52
      // Sculpted royal Egyptian high cheekbones sweeping back toward the temples
      const cheek = Math.exp(-Math.pow((ny + 0.05) * 6.5, 2)) * Math.exp(-Math.pow((absZ - 0.47) * 4.2, 2)) * 0.44
      // Subtle hollowed lower cheeks beneath cheekbones for chiseled regal definition
      const cheekHollow = Math.exp(-Math.pow((ny + 0.28) * 6.5, 2)) * Math.exp(-Math.pow((absZ - 0.56) * 4.5, 2)) * 0.24
      // Subtle muzzle/mouth barrel fullness supporting the carved lips
      const mouthMound = Math.exp(-Math.pow((ny + 0.32) * 7.5, 2)) * Math.exp(-Math.pow(absZ * 2.9, 2)) * 0.28
      // Labiomental crease beneath lower lip
      const chinCrease = Math.exp(-Math.pow((ny + 0.48) * 15.0, 2)) * Math.exp(-Math.pow(absZ * 3.8, 2)) * 0.18
      // Proud squared royal Pharaonic chin
      const chin = Math.exp(-Math.pow((ny + 0.62) * 7.5, 2)) * Math.exp(-Math.pow(absZ * 3.5, 2)) * 0.44

      x += forehead + brow - eyeSocket + cheek - cheekHollow + mouthMound - chinCrease + chin

      // Taper lower jaw into a clean architectural pharaonic oval
      if (ny < -0.18) {
        const jawT = Math.min(1, (-ny - 0.18) / 0.72)
        z *= 1 - jawT * 0.24
      }
      // Slight temple flattening so Nemes hood hugs cleanly
      if (ny > 0.15 && absZ > 0.68) {
        z *= 0.94
      }
    }
    pos.setXYZ(i, x, y, z)
  }
  geo.computeVertexNormals()
  return geo
}

// Intact Classical Egyptian Sculpted Nose (crisp straight bridge, subtle alar wings & flared nostrils — living antiquity!)
function buildSculptedPharaohNoseGeometry() {
  const sections = [
    // Bridge root between the brows (y = +0.72) down to nose tip (y = -0.58) and underside base (y = -0.82)
    { y: 0.80,  xBack: -0.45, xFront: 0.34, halfW: 0.34 },
    { y: 0.40,  xBack: -0.45, xFront: 0.52, halfW: 0.30 },
    { y: -0.05, xBack: -0.45, xFront: 0.72, halfW: 0.34 },
    { y: -0.48, xBack: -0.45, xFront: 0.92, halfW: 0.44 },
    { y: -0.66, xBack: -0.45, xFront: 0.84, halfW: 0.56 },
    { y: -0.80, xBack: -0.45, xFront: 0.32, halfW: 0.48 },
  ]
  const ringSegs = 14
  const positions = []
  const uvs = []
  const indices = []

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s]
    const v = s / (sections.length - 1)
    for (let r = 0; r <= ringSegs; r++) {
      const u = r / ringSegs
      const ang = (u - 0.5) * Math.PI // -PI/2 (-Z cheek) around front (0, +X) to +PI/2 (+Z cheek)
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      // Squared-off classical limestone nose ridge (not a pinched needle!)
      const bridgeProfile = Math.pow(Math.max(0, ca), 0.72)
      const px = THREE.MathUtils.lerp(sec.xBack, sec.xFront, bridgeProfile)
      const pz = sa * sec.halfW
      positions.push(px, sec.y, pz)
      uvs.push(u, v)
    }
  }
  const stride = ringSegs + 1
  for (let s = 0; s < sections.length - 1; s++) {
    for (let r = 0; r < ringSegs; r++) {
      const a = s * stride + r
      const b = (s + 1) * stride + r
      const c = (s + 1) * stride + r + 1
      const d = s * stride + r + 1
      indices.push(a, b, c, a, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Authentic Monumental Egyptian Sphinx Nemes Headdress:
// Tight curved crown hugging the skull, wide flared trapezoidal side wings framing the cheeks, and clean sloping rear hood!
function buildSculptedNemesGeometry() {
  const uSegs = 26 // top crown (0) down to jawline/shoulder base (1)
  const vSegs = 34 // right cheek edge (-1) around back (0) to left cheek edge (+1)
  const positions = []
  const uvs = []
  const indices = []

  for (let iu = 0; iu <= uSegs; iu++) {
    const u = iu / uSegs
    let wingHalfW
    if (u < 0.62) {
      const t = u / 0.62
      wingHalfW = 3.05 + Math.pow(t, 0.85) * 2.75
    } else {
      const t = (u - 0.62) / 0.38
      wingHalfW = 5.80 - Math.pow(t, 1.15) * 2.75
    }

    const y = 18.45 - u * 8.15
    const frontX = 15.85 - u * 1.55
    const backX = 11.45 - Math.sin(u * Math.PI * 0.72) * 0.85 - u * 0.85

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = (iv / vSegs) * 2 - 1 // -1 .. +1
      const absV = Math.abs(v)
      let pz, px
      if (absV <= 0.68) {
        const t = absV / 0.68
        const s = Math.sin(t * Math.PI * 0.5)
        pz = Math.sign(v) * s * wingHalfW
        px = THREE.MathUtils.lerp(backX, (backX + frontX) * 0.52, Math.pow(t, 1.35))
      } else {
        const t = (absV - 0.68) / 0.32
        pz = Math.sign(v) * THREE.MathUtils.lerp(wingHalfW, Math.max(2.65, 3.15 - u * 0.45), Math.pow(t, 1.15))
        px = THREE.MathUtils.lerp((backX + frontX) * 0.52, frontX, t)
      }

      const pleat = Math.sin(u * Math.PI * 18) * 0.045 * (0.25 + 0.75 * absV)
      const crownDoming = Math.cos(absV * Math.PI * 0.5) * Math.pow(1 - u, 1.4) * 0.85
      positions.push(px + pleat * 0.4, y + crownDoming, pz + Math.sign(v) * pleat * 0.35)
      uvs.push(absV * 1.15, u * 1.05)
    }
  }

  const stride = vSegs + 1
  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * stride + iv
      const b = (iu + 1) * stride + iv
      const c = (iu + 1) * stride + iv + 1
      const d = iu * stride + iv + 1
      indices.push(a, b, c, a, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Monumental Pyramid Assembly: gleaming Tura casing + stepped foundation apron + gabled entrance portico + electrum capstone!
function buildPyramidAssembly(group, mats, {
  cx, cz, halfBase, height,
  bodyMat, capRatio = 0.088, baseCollarMat = null, baseCollarRatio = 0.0,
  addEntrancePortico = false,
  low = false, castShadow = true,
}) {
  const holder = new THREE.Group()
  holder.position.set(cx, 0, cz)
  group.add(holder)

  // Grounding stepped limestone foundation apron (eliminates floating bottom seam!)
  const apron = new THREE.Mesh(
    buildSquareFrustumGeometry(halfBase + 4.8, halfBase + 1.8, 2.4),
    mats.desertLimestone,
  )
  apron.position.y = -0.7
  apron.receiveShadow = true
  holder.add(apron)

  const capY = height * (1 - capRatio)
  const capHalf = halfBase * capRatio

  if (baseCollarMat && baseCollarRatio > 0) {
    const collarH = height * baseCollarRatio
    const collarTopHalf = halfBase * (1 - baseCollarRatio)
    const collar = new THREE.Mesh(buildSquareFrustumGeometry(halfBase, collarTopHalf, collarH), baseCollarMat)
    collar.castShadow = castShadow && !low
    collar.receiveShadow = true
    holder.add(collar)

    const body = new THREE.Mesh(buildSquareFrustumGeometry(collarTopHalf, capHalf, capY - collarH), bodyMat)
    body.position.y = collarH
    body.castShadow = castShadow && !low
    body.receiveShadow = true
    holder.add(body)
  } else {
    const body = new THREE.Mesh(buildSquareFrustumGeometry(halfBase, capHalf, capY), bodyMat)
    body.castShadow = castShadow && !low
    body.receiveShadow = true
    holder.add(body)
  }

  // Blazing burnished electrum gold Pyramidion capstone!
  const capstone = new THREE.Mesh(buildSquareFrustumGeometry(capHalf + 0.08, 0, height - capY + 0.14), mats.electrumGold)
  capstone.position.y = capY - 0.05
  capstone.castShadow = castShadow && !low
  holder.add(capstone)

  // Iconic Gabled Chevron Entrance Portico on Khufu's North & East sacred approaches!
  if (addEntrancePortico) {
    const portico = new THREE.Group()
    const entY = 14.5
    const entZ = -(halfBase * (1 - entY / height)) - 0.4
    portico.position.set(0, entY, entZ)

    const darkRecessMat = new THREE.MeshStandardMaterial({ color: '#17110b', roughness: 0.96 })
    const recess = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.4, 3.2), darkRecessMat)
    recess.position.set(0, 2.7, 1.0)
    portico.add(recess)

    for (const side of [-1, 1]) {
      const gable = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.85, 5.2), mats.carvedSandstone)
      gable.position.set(side * 2.25, 6.4, 0.2)
      gable.rotation.z = side * -0.58
      gable.castShadow = !low
      gable.receiveShadow = true
      portico.add(gable)

      const jamb = new THREE.Mesh(new THREE.BoxGeometry(2.4, 5.8, 4.6), mats.desertLimestone)
      jamb.position.set(side * 3.8, 2.9, 0.2)
      jamb.castShadow = !low
      jamb.receiveShadow = true
      portico.add(jamb)
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.6, 4.8), mats.redGranite)
    lintel.position.set(0, 5.3, 0.1)
    lintel.castShadow = !low
    portico.add(lintel)
    holder.add(portico)
  }

  return holder
}

// Monumental Resculpted Great Sphinx of Giza in its Excavated Limestone Quarry Pit (facing due East +X!)
function buildGreatSphinx(group, mats, low) {
  const sphinx = new THREE.Group()
  sphinx.name = 'Great Sphinx of Giza'
  sphinx.position.set(235, 1.8, 128)
  group.add(sphinx)

  // 1. Excavated Sanctuary Pavement Terrace & Stepped Stratified Quarry Retaining Walls (matching giza-layout.js plinth!)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(80, 3.8, 52), mats.desertLimestone)
  plinth.position.set(6, -1.9, 0)
  plinth.receiveShadow = true
  sphinx.add(plinth)

  // Stepped low limestone quarry rim walls framing North, South, and West sides of the Sphinx sanctuary!
  const wallSpecs = [
    { x: -33.2, y: 1.5, z: 0, w: 3.4, h: 3.6, d: 52.4 },
    { x: 5.0, y: 1.3, z: -25.4, w: 77.5, h: 3.1, d: 3.2 },
    { x: 5.0, y: 1.3, z: 25.4, w: 77.5, h: 3.1, d: 3.2 },
    { x: 44.5, y: 1.6, z: -18.5, w: 3.8, h: 3.8, d: 15.0 },
    { x: 44.5, y: 1.6, z: 18.5, w: 3.8, h: 3.8, d: 15.0 },
  ]
  for (const ws of wallSpecs) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(ws.w, ws.h, ws.d), mats.sphinxStone)
    wall.position.set(ws.x, ws.y, ws.z)
    wall.castShadow = !low
    wall.receiveShadow = true
    sphinx.add(wall)
  }

  // Broad Eastern Ceremonial Sanctuary Steps descending from the Sphinx court to the desert floor
  for (let st = 0; st < 4; st++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.52, 22.0), mats.desertLimestone)
    step.position.set(46.2 + st * 1.45, -0.22 - st * 0.44, 0)
    step.receiveShadow = true
    sphinx.add(step)
  }

  // Smooth organically sculpted wind-blown corner sand drifts cascading down the quarry rim corners!
  const pitDriftGeo = buildSmoothSandDriftGeometry(9.2, 2.35, 28)
  for (const [dx, dz, ry, sx, sz] of [
    [-29, -21, 0.7, 1.55, 1.05],
    [-29, 21, -0.7, 1.55, 1.05],
    [10, -22, 0.15, 1.65, 0.92],
    [14, 22, -0.2, 1.65, 0.92],
  ]) {
    const drift = new THREE.Mesh(pitDriftGeo, mats.sandDriftMat)
    drift.scale.set(sx, 1.0, sz)
    drift.position.set(dx, -0.15, dz)
    drift.rotation.y = ry
    drift.receiveShadow = true
    sphinx.add(drift)
  }

  // 2. Sculpted Stratified-Bedrock Monolithic Lion Body (custom anatomical loft!)
  const body = new THREE.Mesh(buildSculptedSphinxBodyGeometry(), mats.sphinxStone)
  body.castShadow = !low
  body.receiveShadow = true
  sphinx.add(body)

  // Stepped Ancient Ashlar Limestone Restoration Casing sheathing the lower flanks & haunches!
  const flankCasing = new THREE.Mesh(buildPylonTowerGeometry(38.5, 16.4, 34.5, 13.8, 3.6), mats.sphinxMasonry)
  flankCasing.position.set(-5.2, 0, 0)
  flankCasing.castShadow = !low
  flankCasing.receiveShadow = true
  sphinx.add(flankCasing)

  // Broad Muscular Haunches & Outstretched Lion Forelegs + Paws
  for (const side of [-1, 1]) {
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(5.6, 20, 14), mats.sphinxMasonry)
    haunch.scale.set(1.52, 0.86, 0.80)
    haunch.position.set(-18.0, 3.4, side * 5.6)
    haunch.castShadow = !low
    haunch.receiveShadow = true
    sphinx.add(haunch)

    const foreleg = new THREE.Mesh(buildSphinxForelegGeometry(), mats.sphinxMasonry)
    foreleg.position.set(0, 0, side * 5.6)
    foreleg.castShadow = !low
    foreleg.receiveShadow = true
    sphinx.add(foreleg)

    // Sculpted individual arched lion toes along the eastern paw tip (4 toes per paw!)
    for (let toe = 0; toe < 4; toe++) {
      const zOff = (toe - 1.5) * 1.12
      const toeMesh = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.05, 0.82), mats.sphinxMasonry)
      toeMesh.position.set(32.9 + (toe === 1 || toe === 2 ? 0.45 : 0), 0.52, side * 5.6 + zOff)
      toeMesh.rotation.z = -0.18
      toeMesh.castShadow = !low
      toeMesh.receiveShadow = true
      sphinx.add(toeMesh)
    }
  }

  // Curled stone lion tail sweeping gracefully along the southern haunch
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-24.8, 3.2, 0),
    new THREE.Vector3(-26.8, 1.9, 6.2),
    new THREE.Vector3(-21.6, 1.3, 8.8),
    new THREE.Vector3(-14.6, 2.2, 8.2),
  ])
  const tail = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 20, 0.92, 10, false), mats.sphinxStone)
  tail.castShadow = !low
  tail.receiveShadow = true
  sphinx.add(tail)

  // 3. Sculpted Rounded Royal Lion Chest, Broad Usekh Pectoral Collar & Framed Dream Stele Shrine!
  const chest = new THREE.Mesh(buildSculptedSphinxChestGeometry(), mats.sphinxStone)
  chest.castShadow = !low
  chest.receiveShadow = true
  sphinx.add(chest)

  // Carved Egyptian Usekh broad collar necklace arching flush across the upper chest
  for (let tier = 0; tier < 2; tier++) {
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(4.15 + tier * 0.68, 0.28, 10, 24, Math.PI * 0.88),
      tier === 0 ? mats.carvedSandstone : mats.nemesMat,
    )
    collar.rotation.set(Math.PI * 0.42, 0, -Math.PI * 0.44)
    collar.position.set(12.65 + tier * 0.22, 9.72 - tier * 0.66, 0)
    collar.castShadow = !low
    collar.receiveShadow = true
    sphinx.add(collar)
  }

  // Stepped Dream Stele Sanctuary Altar between the massive outstretched paws
  const altar = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.95, 5.4), mats.desertLimestone)
  altar.position.set(20.4, 0.47, 0)
  altar.receiveShadow = true
  const dreamStele = new THREE.Mesh(new THREE.BoxGeometry(1.05, 4.4, 2.7), mats.redGranite)
  dreamStele.position.set(19.6, 2.7, 0)
  dreamStele.castShadow = !low
  dreamStele.receiveShadow = true
  const steleArch = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 1.05, 22), mats.redGranite)
  steleArch.rotation.z = Math.PI / 2
  steleArch.position.set(19.6, 4.9, 0)
  steleArch.castShadow = !low
  // Carved winged-sun relief register & gilded inscription bands on the Dream Stele face
  const steleSun = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 14), mats.electrumGold)
  steleSun.rotation.z = Math.PI / 2
  steleSun.position.set(20.14, 5.25, 0)
  const steleWingBar = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.22, 1.95), mats.electrumGold)
  steleWingBar.position.set(20.12, 5.25, 0)
  for (let row = 0; row < 4; row++) {
    const regBand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 2.15), mats.carvedSandstone)
    regBand.position.set(20.13, 1.55 + row * 0.82, 0)
    sphinx.add(regBand)
  }
  for (const side of [-1, 1]) {
    const shrinePier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.8, 0.85), mats.carvedSandstone)
    shrinePier.position.set(19.8, 2.4, side * 1.95)
    shrinePier.castShadow = !low
    sphinx.add(shrinePier)
  }
  sphinx.add(altar, dreamStele, steleArch, steleSun, steleWingBar)

  // 4. Sculpted Royal Pharaoh Neck, Intact Monumental Face & Pleated Carved-Stone Nemes Headdress!
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 3.55, 4.8, 20), mats.sphinxStone)
  neck.position.set(13.0, 11.4, 0)
  neck.castShadow = !low
  neck.receiveShadow = true
  sphinx.add(neck)

  // Dedicated head assembly centered at (14.3, 14.9, 0) facing +X so every sculpted facial feature aligns crisply!
  const headGroup = new THREE.Group()
  headGroup.position.set(14.3, 14.9, 0)
  sphinx.add(headGroup)

  const face = new THREE.Mesh(buildSculptedPharaohHeadGeometry(), mats.sphinxStone)
  face.castShadow = !low
  face.receiveShadow = true
  headGroup.add(face)

  // Subtle dark carved-granite kohl eyeliner & recessed pupil shadow material for authentic Egyptian statuary contrast
  const eyeShadowMat = new THREE.MeshStandardMaterial({
    color: '#4a3521',
    roughness: 0.90,
    metalness: 0.04,
  })
  const carvedLimestoneMat = mats.carvedSandstone

  // Proud, Intact Classical Egyptian Nose (bridge + tip + sculpted nostrils)
  const nose = new THREE.Mesh(buildSculptedPharaohNoseGeometry(), mats.sphinxStone)
  nose.position.set(2.96, -0.05, 0)
  nose.castShadow = !low
  nose.receiveShadow = true
  headGroup.add(nose)
  for (const side of [-1, 1]) {
    const alar = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), mats.sphinxStone)
    alar.scale.set(0.85, 0.72, 1.05)
    alar.position.set(3.26, -0.64, side * 0.36)
    headGroup.add(alar)
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), eyeShadowMat)
    nostril.scale.set(0.9, 0.55, 1.1)
    nostril.position.set(3.40, -0.78, side * 0.27)
    headGroup.add(nostril)
  }

  // Sculpted Royal Eyes, Arched Brow Ridges & Extended Egyptian Kohl Cosmetic Ridges (both left and right)
  for (const side of [-1, 1]) {
    // Graceful arched carved brow ridge sweeping from nose bridge toward the temple
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(3.22, 0.86, side * 0.24),
      new THREE.Vector3(3.24, 1.04, side * 0.88),
      new THREE.Vector3(2.92, 0.98, side * 1.56),
      new THREE.Vector3(2.44, 0.76, side * 2.02),
    ])
    const browRidge = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 14, 0.165, 8, false), mats.sphinxStone)
    browRidge.castShadow = !low
    headGroup.add(browRidge)

    // Almond eye globe set firmly inside the sculpted orbital socket
    const eyeBall = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 12), carvedLimestoneMat)
    eyeBall.scale.set(0.55, 0.62, 1.25)
    eyeBall.position.set(2.86, 0.42, side * 0.98)
    eyeBall.rotation.y = side * -0.26
    headGroup.add(eyeBall)

    // Subtle carved iris/pupil ring for a commanding, serene gaze (natural carved stone depth, not painted cartoons!)
    const iris = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 14), eyeShadowMat)
    iris.rotation.z = Math.PI / 2
    iris.rotation.y = side * -0.24
    iris.position.set(3.10, 0.42, side * 0.97)
    headGroup.add(iris)

    // Sculpted upper & lower almond eyelids + iconic Egyptian outer kohl cosmetic wing!
    const upperLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(2.98, 0.36, side * 0.46),
      new THREE.Vector3(3.14, 0.64, side * 0.98),
      new THREE.Vector3(2.76, 0.46, side * 1.54),
      new THREE.Vector3(2.36, 0.42, side * 1.96),
    ])
    const upperLid = new THREE.Mesh(new THREE.TubeGeometry(upperLidCurve, 14, 0.125, 8, false), mats.sphinxStone)
    upperLid.castShadow = !low
    headGroup.add(upperLid)

    // Crisp recessed upper-lid lash line for strong readability in sunlight
    const lashCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(3.02, 0.36, side * 0.49),
      new THREE.Vector3(3.16, 0.56, side * 0.98),
      new THREE.Vector3(2.80, 0.42, side * 1.50),
      new THREE.Vector3(2.40, 0.39, side * 1.92),
    ])
    const lashLine = new THREE.Mesh(new THREE.TubeGeometry(lashCurve, 12, 0.055, 6, false), eyeShadowMat)
    headGroup.add(lashLine)

    const lowerLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(2.96, 0.34, side * 0.48),
      new THREE.Vector3(3.06, 0.19, side * 0.98),
      new THREE.Vector3(2.72, 0.33, side * 1.52),
    ])
    const lowerLid = new THREE.Mesh(new THREE.TubeGeometry(lowerLidCurve, 12, 0.105, 8, false), mats.sphinxStone)
    headGroup.add(lowerLid)

    // Sculpted anatomical ears tucked beneath the flared Nemes cheeks
    const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.95, 6, 10), mats.sphinxStone)
    ear.scale.set(0.85, 1.0, 0.55)
    ear.position.set(0.18, 0.05, side * 3.04)
    ear.rotation.z = -0.12
    headGroup.add(ear)
  }

  // Serene Chiseled Pharaonic Lips (full upper cupid's-bow lip, shadowed smile crease & sculpted lower lip!)
  const upperLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.92, -1.24, -1.04),
    new THREE.Vector3(3.40, -1.16, -0.42),
    new THREE.Vector3(3.48, -1.22, 0.0),
    new THREE.Vector3(3.40, -1.16, 0.42),
    new THREE.Vector3(2.92, -1.24, 1.04),
  ])
  const upperLip = new THREE.Mesh(new THREE.TubeGeometry(upperLipCurve, 18, 0.19, 10, false), mats.sphinxStone)
  upperLip.castShadow = !low
  headGroup.add(upperLip)

  const mouthCreaseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.90, -1.28, -1.06),
    new THREE.Vector3(3.38, -1.36, -0.42),
    new THREE.Vector3(3.46, -1.38, 0.0),
    new THREE.Vector3(3.38, -1.36, 0.42),
    new THREE.Vector3(2.90, -1.28, 1.06),
  ])
  const mouthCrease = new THREE.Mesh(new THREE.TubeGeometry(mouthCreaseCurve, 16, 0.068, 6, false), eyeShadowMat)
  headGroup.add(mouthCrease)

  const lowerLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.88, -1.34, -0.92),
    new THREE.Vector3(3.34, -1.53, -0.36),
    new THREE.Vector3(3.42, -1.57, 0.0),
    new THREE.Vector3(3.34, -1.53, 0.36),
    new THREE.Vector3(2.88, -1.34, 0.92),
  ])
  const lowerLip = new THREE.Mesh(new THREE.TubeGeometry(lowerLipCurve, 16, 0.21, 10, false), mats.sphinxStone)
  lowerLip.castShadow = !low
  headGroup.add(lowerLip)

  // Ceremonial Braided Pharaonic Beard anchored flush beneath the sculpted chin
  const beardShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.48, 2.85, 12), mats.sphinxStone)
  beardShaft.position.set(16.58, 10.75, 0)
  beardShaft.rotation.z = -0.18
  beardShaft.castShadow = !low
  beardShaft.receiveShadow = true
  sphinx.add(beardShaft)
  for (let b = 0; b < 4; b++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.52 - b * 0.015, 0.075, 6, 14), mats.carvedSandstone)
    band.rotation.x = Math.PI / 2
    band.position.set(16.40 + b * 0.11, 11.72 - b * 0.62, 0)
    sphinx.add(band)
  }

  // Continuous Sculpted Flared Carved-Stone Nemes Headdress (double-sided for clean interior under-shadow!)
  const nemesMatDouble = mats.nemesMat
  nemesMatDouble.side = THREE.DoubleSide
  const nemesHood = new THREE.Mesh(buildSculptedNemesGeometry(), nemesMatDouble)
  nemesHood.castShadow = !low
  nemesHood.receiveShadow = true
  sphinx.add(nemesHood)

  // Sculpted Forehead Nemes Brow Diadem Band
  const browBand = new THREE.Mesh(
    new THREE.CylinderGeometry(3.40, 3.44, 0.72, 24, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    nemesMatDouble,
  )
  browBand.rotation.y = Math.PI / 2
  browBand.position.set(14.3, 16.95, 0)
  sphinx.add(browBand)

  // Curved Tapered Pleated Stone Chest Lappets draping flush down the rounded chest
  for (const side of [-1, 1]) {
    const lappetCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(15.45, 10.65, side * 2.85),
      new THREE.Vector3(16.62, 9.15, side * 2.68),
      new THREE.Vector3(17.55, 7.35, side * 2.52),
      new THREE.Vector3(18.02, 5.55, side * 2.40),
    ])
    const lappetGeo = new THREE.TubeGeometry(lappetCurve, 16, 0.86, 12, false)
    // Flatten cross-section along X so the pleated stone lappet drapes as a broad sculpted ribbon!
    const lp = lappetGeo.getAttribute('position')
    for (let i = 0; i < lp.count; i++) {
      const y = lp.getY(i)
      const t = THREE.MathUtils.clamp((10.65 - y) / 5.1, 0, 1)
      const center = lappetCurve.getPoint(t)
      const dx = lp.getX(i) - center.x
      const dz = lp.getZ(i) - center.z
      const taper = 1.0 - t * 0.16
      lp.setX(i, center.x + dx * 0.42)
      lp.setZ(i, center.z + dz * 1.18 * taper)
    }
    lappetGeo.computeVertexNormals()
    const lappet = new THREE.Mesh(lappetGeo, nemesMatDouble)
    lappet.castShadow = !low
    lappet.receiveShadow = true
    sphinx.add(lappet)
  }

  // Braided Stone Nemes Rear Cue resting down the back of the neck
  const cue = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 5.4, 12), nemesMatDouble)
  cue.position.set(10.1, 11.2, 0)
  cue.rotation.z = 0.28
  cue.castShadow = !low
  sphinx.add(cue)

  // Royal Sculpted S-Curved Cobra Uraeus Crest on the brow diadem (replaces round gold ball!)
  const uraeusBodyCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(16.85, 18.25, 0),
    new THREE.Vector3(17.48, 17.85, 0),
    new THREE.Vector3(17.66, 17.08, 0),
    new THREE.Vector3(18.02, 17.32, 0),
    new THREE.Vector3(17.98, 17.92, 0),
    new THREE.Vector3(18.26, 18.02, 0),
  ])
  const uraeusBody = new THREE.Mesh(new THREE.TubeGeometry(uraeusBodyCurve, 18, 0.22, 8, false), mats.electrumGold)
  uraeusBody.castShadow = !low
  // Flared cobra hood shield behind the rearing cobra neck
  const hoodShape = new THREE.Shape()
  hoodShape.moveTo(0, -0.58)
  hoodShape.bezierCurveTo(0.46, -0.42, 0.62, 0.14, 0.42, 0.56)
  hoodShape.bezierCurveTo(0.24, 0.84, -0.24, 0.84, -0.42, 0.56)
  hoodShape.bezierCurveTo(-0.62, 0.14, -0.46, -0.42, 0, -0.58)
  const cobraHoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3,
  })
  cobraHoodGeo.center()
  const cobraHood = new THREE.Mesh(cobraHoodGeo, mats.electrumGold)
  cobraHood.rotation.y = Math.PI / 2
  cobraHood.rotation.z = -0.12
  cobraHood.position.set(17.96, 17.56, 0)
  cobraHood.castShadow = !low
  const cobraHead = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), mats.electrumGold)
  cobraHead.scale.set(1.45, 0.82, 0.95)
  cobraHead.position.set(18.26, 18.00, 0)
  sphinx.add(uraeusBody, cobraHood, cobraHead)
}

// Towering Carved Red Aswan Granite Obelisk with stepped plinth & blazing Electrum Gold Pyramidion Tip!
function buildObelisk(group, mats, x, y, z, height, baseWidth, low) {
  const ob = new THREE.Group()
  ob.position.set(x, y, z)
  const subPlinth = new THREE.Mesh(new THREE.BoxGeometry(baseWidth * 2.55, 1.1, baseWidth * 2.55), mats.desertLimestone)
  subPlinth.position.y = 0.55
  subPlinth.receiveShadow = true
  const ped = new THREE.Mesh(
    buildPylonTowerGeometry(baseWidth * 1.95, baseWidth * 1.95, baseWidth * 1.58, baseWidth * 1.58, 3.2),
    mats.redGranite,
  )
  ped.position.y = 1.05
  ped.castShadow = !low
  ped.receiveShadow = true
  const shaftH = height - 4.25 - baseWidth * 1.25
  const shaft = new THREE.Mesh(buildSquareFrustumGeometry(baseWidth * 0.49, baseWidth * 0.33, shaftH), mats.redGranite)
  shaft.position.y = 4.25
  shaft.castShadow = !low
  shaft.receiveShadow = true
  const tip = new THREE.Mesh(buildSquareFrustumGeometry(baseWidth * 0.335, 0, baseWidth * 1.32), mats.electrumGold)
  tip.position.y = 4.25 + shaftH - 0.02
  tip.castShadow = !low
  ob.add(subPlinth, ped, shaft, tip)
  group.add(ob)
}

// Ceremonial Fire Embers drifting upward from the temple & causeway braziers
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

export function createGizaMonument(scene, { quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const low = quality === 'low' || quality === 0
  const mats = createGizaMaterials(maxAnisotropy, { quality })
  const group = new THREE.Group()
  group.name = 'Great Pyramid of Giza Monument Complex'
  scene.add(group)

  // 1. THE GREAT PYRAMID OF KHUFU — weathered white Tura limestone + gabled entrance portico + solid electrum gold capstone!
  buildPyramidAssembly(group, mats, {
    cx: 0, cz: 0, halfBase: 115, height: 146.6,
    bodyMat: mats.turaLimestone, capRatio: 0.082,
    addEntrancePortico: true,
    low, castShadow: true,
  })

  // 2. COMPANION PYRAMID OF KHAFRE (Southwest — red Aswan granite lower collar + white limestone + electrum capstone!)
  buildPyramidAssembly(group, mats, {
    cx: -295, cz: 255, halfBase: 100, height: 136,
    bodyMat: mats.turaLimestone, baseCollarMat: mats.redGranite, baseCollarRatio: 0.075, capRatio: 0.085,
    low, castShadow: !low,
  })

  // 3. PYRAMID OF MENKAURE (Far Southwest — red granite base courses + warm limestone + gold capstone!)
  buildPyramidAssembly(group, mats, {
    cx: -520, cz: 470, halfBase: 54, height: 66,
    bodyMat: mats.desertLimestone, baseCollarMat: mats.redGranite, baseCollarRatio: 0.24, capRatio: 0.095,
    low, castShadow: false,
  })

  // 4. THREE QUEENS' PYRAMIDS flanking the eastern ceremonial sanctuary
  for (const [qx, qz, qb, qh] of [[156, -66, 22, 28], [156, 66, 22, 28], [156, 118, 20, 25]]) {
    buildPyramidAssembly(group, mats, {
      cx: qx, cz: qz, halfBase: qb, height: qh,
      bodyMat: mats.desertLimestone, capRatio: 0.11,
      low, castShadow: !low,
    })
  }

  // 5. THE RESCULPTED GREAT SPHINX OF GIZA in its excavated limestone quarry sanctuary!
  buildGreatSphinx(group, mats, low)

  // 6. EASTERN MORTUARY TEMPLE, BUNDLED PAPYRUS-LOTUS COLONNADE, WINGED-SUN PYLONS & VALLEY QUAY!
  const mortuaryDeck = new THREE.Mesh(new THREE.BoxGeometry(62, 5.2, 72), mats.desertLimestone)
  mortuaryDeck.position.set(144, 0, 0)
  mortuaryDeck.receiveShadow = true
  group.add(mortuaryDeck)

  // Hypostyle Bundled Papyrus-Shaft Lotus Column Pavilion inside the Mortuary Temple Courtyard
  const lotusGeo = bundledLotusColumnGeometry(1.18, 12.2)
  const abacusGeo = new THREE.BoxGeometry(2.85, 0.85, 2.85)
  for (let row = 0; row < 4; row++) {
    const cx = 126 + row * 12.5
    for (const cz of [-24, -12, 12, 24]) {
      const col = new THREE.Mesh(lotusGeo, mats.carvedSandstone)
      col.position.set(cx, 2.6, cz)
      col.castShadow = !low
      col.receiveShadow = true
      const abacus = new THREE.Mesh(abacusGeo, mats.carvedSandstone)
      abacus.position.set(cx, 15.15, cz)
      abacus.castShadow = !low
      abacus.receiveShadow = true
      group.add(col, abacus)
    }
  }

  // Carved Stone Architrave Beams + Flared Cavetto Roof Cornices crowning the colonnade!
  const roofCorniceGeo = buildCavettoCorniceGeometry(46.2, 17.6, 0.95, 1.35)
  for (const cz of [-18, 18]) {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(46.0, 1.8, 17.5), mats.carvedSandstone)
    roof.position.set(144.75, 16.4, cz)
    roof.castShadow = !low
    roof.receiveShadow = true
    const rc = new THREE.Mesh(roofCorniceGeo, mats.carvedSandstone)
    rc.position.set(144.75, 17.2, cz)
    rc.castShadow = !low
    rc.receiveShadow = true
    group.add(roof, rc)
  }

  // Fallen Weathered Column Drums & Carved Offering Altar resting in the Mortuary Courtyard!
  const drumGeo = new THREE.CylinderGeometry(1.05, 1.08, 2.15, 16)
  for (const [dx, dy, dz, rx, ry, rz] of [
    [136, 3.45, -3.5, Math.PI / 2, 0.42, 0.12],
    [138.8, 3.4, -5.8, Math.PI / 2, -0.85, 0.08],
    [154, 3.42, 31.0, Math.PI / 2, 1.12, 0.05],
    [122, 3.4, 32.2, 0.12, 0.3, 0.08],
  ]) {
    const drum = new THREE.Mesh(drumGeo, mats.carvedSandstone)
    drum.position.set(dx, dy, dz)
    drum.rotation.set(rx, ry, rz)
    drum.castShadow = !low
    drum.receiveShadow = true
    group.add(drum)
  }

  // Twin Monumental Battered Temple Pylons with Flared Cavetto Cornices, Recessed Flagpole Niches & Cedar Poles!
  const pylonGeo = buildPylonTowerGeometry(10.5, 22, 7.6, 18.2, 21.5)
  const pylonCorniceGeo = buildCavettoCorniceGeometry(7.6, 18.2, 1.25, 1.85)
  const torusRollGeo = new THREE.BoxGeometry(8.1, 0.55, 18.7)
  const nicheMat = new THREE.MeshStandardMaterial({ color: '#3b2c1d', roughness: 0.94 })
  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(pylonGeo, mats.carvedSandstone)
    pylon.position.set(174, 2.6, side * 19.5)
    pylon.castShadow = !low
    pylon.receiveShadow = true
    group.add(pylon)

    const roll = new THREE.Mesh(torusRollGeo, mats.lapisAccent)
    roll.position.set(174, 24.05, side * 19.5)
    const cornice = new THREE.Mesh(pylonCorniceGeo, mats.carvedSandstone)
    cornice.position.set(174, 24.25, side * 19.5)
    cornice.castShadow = !low
    cornice.receiveShadow = true
    group.add(roll, cornice)

    // Authentic recessed eastern pylon flagpole niches + tall weathered cedar ceremonial masts
    for (const off of [-4.2, 4.2]) {
      const niche = new THREE.Mesh(new THREE.BoxGeometry(0.65, 15.5, 1.15), nicheMat)
      niche.position.set(178.4, 11.2, side * 19.5 + off)
      niche.rotation.z = 0.068
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 25.5, 8), mats.cedarWood)
      mast.position.set(179.2, 15.2, side * 19.5 + off)
      mast.castShadow = !low
      group.add(niche, mast)
    }
  }

  // Grand Red Granite Portal Lintel with Flared Cavetto Overhang & Carved Winged Sun-Disk Emblem!
  const portalLintel = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.6, 19.2), mats.redGranite)
  portalLintel.position.set(174, 16.5, 0)
  portalLintel.castShadow = !low
  portalLintel.receiveShadow = true
  const lintelCornice = new THREE.Mesh(buildCavettoCorniceGeometry(6.9, 19.2, 0.95, 1.35), mats.carvedSandstone)
  lintelCornice.position.set(174, 18.3, 0)
  lintelCornice.castShadow = !low
  // Winged Solar Disk emblem gleaming on the eastern gateway lintel
  const sunDisk = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.55, 18), mats.electrumGold)
  sunDisk.rotation.z = Math.PI / 2
  sunDisk.position.set(177.5, 16.6, 0)
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.95, 5.4), mats.electrumGold)
    wing.position.set(177.42, 16.7, side * 3.4)
    wing.rotation.x = side * 0.08
    group.add(wing)
  }
  group.add(portalLintel, lintelCornice, sunDisk)

  // TWIN TOWERING RED ASWAN GRANITE OBELISKS flanking the ceremonial gateway (28m tall with gold tips!)
  buildObelisk(group, mats, 186, 2.2, -17.5, 28, 3.0, low)
  buildObelisk(group, mats, 186, 2.2, 17.5, 28, 3.0, low)

  // Grand Sloping Ceremonial Causeway descending smoothly from the Mortuary Temple down to the Nile Valley Quay!
  const causewaySteps = 12
  for (let i = 0; i < causewaySteps; i++) {
    const t0 = i / causewaySteps
    const t1 = (i + 1) / causewaySteps
    const x0 = 174 + t0 * 168
    const x1 = 174 + t1 * 168
    const segY = 2.6 - 4.4 * ((t0 + t1) * 0.5)
    const slab = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.4, 5.4, 24), mats.desertLimestone)
    slab.position.set((x0 + x1) * 0.5, segY - 2.7, 0)
    slab.receiveShadow = true
    group.add(slab)
    for (const side of [-1, 1]) {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.3, 1.45, 1.35), mats.carvedSandstone)
      parapet.position.set((x0 + x1) * 0.5, segY + 0.7, side * 11.4)
      parapet.castShadow = !low
      parapet.receiveShadow = true
      group.add(parapet)
    }
  }

  // Valley Temple Nile Harbor Quay & Royal Barge Landing Pier (with flared cavetto waterfront pylons & red granite obelisks!)
  const valleyQuay = new THREE.Mesh(new THREE.BoxGeometry(40, 5.6, 256), mats.desertLimestone)
  valleyQuay.position.set(343, -4.6, 49)
  valleyQuay.receiveShadow = true
  group.add(valleyQuay)

  const harborPylonGeo = buildPylonTowerGeometry(9.0, 17.5, 6.4, 14.5, 17.5)
  const harborCorniceGeo = buildCavettoCorniceGeometry(6.4, 14.5, 1.0, 1.5)
  for (const side of [-1, 1]) {
    const hp = new THREE.Mesh(harborPylonGeo, mats.carvedSandstone)
    hp.position.set(336, -1.8, side * 17.5)
    hp.castShadow = !low
    hp.receiveShadow = true
    const hc = new THREE.Mesh(harborCorniceGeo, mats.carvedSandstone)
    hc.position.set(336, 15.7, side * 17.5)
    hc.castShadow = !low
    group.add(hp, hc)
    buildObelisk(group, mats, 350, -1.8, side * 15.5, 20, 2.3, low)
  }

  // Ceremonial Stone-Pedestal Hammered Bronze Fire Braziers lining the Grand Causeway, Sphinx Court & Nile Quay!
  const brazierPedGeo = buildPylonTowerGeometry(1.85, 1.85, 1.35, 1.35, 1.45)
  const brazierBowlGeo = latheProfile([
    [0.62, 0], [0.48, 0.45], [0.42, 0.85], [1.18, 1.38], [1.32, 1.65], [0.95, 1.48],
  ], 14)
  const flameGeo = flameShellGeometry(0.84, 2.75)
  const coalMat = new THREE.MeshStandardMaterial({
    color: '#9e3208', emissive: '#ff5208', emissiveIntensity: 1.65, roughness: 0.85,
  })
  const brazierCoords = [
    [182, 2.3, -10.4], [182, 2.3, 10.4],
    [224, 1.2, -10.4], [224, 1.2, 10.4],
    [268, 0.1, -10.4], [268, 0.1, 10.4],
    [312, -1.0, -10.4], [312, -1.0, 10.4],
    [354, -1.8, -11.5], [354, -1.8, 11.5],
    [266, 1.8, 113], [266, 1.8, 143],
  ]
  const emberOrigins = []
  for (const [bx, by, bz] of brazierCoords) {
    const ped = new THREE.Mesh(brazierPedGeo, mats.carvedSandstone)
    ped.position.set(bx, by, bz)
    ped.castShadow = !low
    ped.receiveShadow = true
    const bowl = new THREE.Mesh(brazierBowlGeo, mats.bronze)
    bowl.position.set(bx, by + 1.42, bz)
    bowl.castShadow = !low
    const coal = new THREE.Mesh(new THREE.CircleGeometry(0.95, 10), coalMat)
    coal.rotation.x = -Math.PI / 2
    coal.position.set(bx, by + 2.95, bz)
    const flA = new THREE.Mesh(flameGeo, mats.flameMat)
    flA.position.set(bx, by + 2.86, bz)
    flA.renderOrder = 4
    flA.userData.skipGtao = true
    const flB = new THREE.Mesh(flameGeo, mats.flameMat)
    flB.position.set(bx, by + 2.92, bz)
    flB.rotation.y = 1.6
    flB.scale.set(0.68, 0.80, 0.68)
    flB.renderOrder = 4
    flB.userData.skipGtao = true
    group.add(ped, bowl, coal, flA, flB)
    emberOrigins.push([bx, by + 3.2, bz])
  }
  const embers = createTempleEmbers(emberOrigins, low)
  group.add(embers.points)

  return {
    mats,
    update(time) {
      const clock = Number.isFinite(time) ? time : 0
      mats.update(clock)
      embers.update(clock)
    },
    dispose() {
      const geometries = new Set()
      const extraMats = new Set()
      group.traverse(node => {
        if (node.geometry) geometries.add(node.geometry)
        if (node.material && node.material.isMaterial) extraMats.add(node.material)
      })
      for (const g of geometries) g.dispose()
      mats.dispose()
      for (const m of extraMats) m.dispose()
      group.removeFromParent()
    },
  }
}
