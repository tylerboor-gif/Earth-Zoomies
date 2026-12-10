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

// Sculpted Monumental Pharaoh Head (anatomical planes: brow ridge, recessed eye sockets, chiseled cheekbones, weathered nose & serene mouth!)
function buildSculptedPharaohHeadGeometry() {
  const geo = new THREE.SphereGeometry(3.25, 32, 24)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    // Lengthen vertically and flatten back slightly to fit smoothly inside the Nemes hood
    y *= 1.18
    z *= 0.94
    x *= 1.04

    // Face faces +X! Sculpt anatomical facial planes on front hemisphere (x > 0)
    if (x > 0.2) {
      const ny = y / 3.85
      const nz = z / 3.05
      const absZ = Math.abs(nz)

      // Broad regal brow ridge
      const brow = Math.exp(-Math.pow((ny - 0.26) * 7.0, 2)) * Math.exp(-Math.pow(absZ * 1.5, 2)) * 0.42
      // Recessed orbital eye sockets beneath the brow
      const eyeSocket = Math.exp(-Math.pow((ny - 0.11) * 9.0, 2)) * Math.exp(-Math.pow((absZ - 0.34) * 5.2, 2)) * 0.44
      // High royal Egyptian cheekbones
      const cheek = Math.exp(-Math.pow((ny + 0.06) * 5.5, 2)) * Math.exp(-Math.pow((absZ - 0.46) * 3.8, 2)) * 0.38
      // Broad weathered nose bridge (slightly eroded tip like the iconic Sphinx!)
      const noseBridge = Math.exp(-Math.pow((ny - 0.01) * 5.5, 2)) * Math.exp(-Math.pow(absZ * 7.5, 2)) * 0.52
      const noseErosion = Math.exp(-Math.pow((ny + 0.12) * 10.0, 2)) * Math.exp(-Math.pow(absZ * 8.0, 2)) * 0.22
      // Serene chiseled full Egyptian lips
      const lips = Math.exp(-Math.pow((ny + 0.33) * 11.0, 2)) * Math.exp(-Math.pow(absZ * 3.4, 2)) * 0.32
      // Strong squared pharaonic chin & jawline
      const chin = Math.exp(-Math.pow((ny + 0.62) * 6.0, 2)) * Math.exp(-Math.pow(absZ * 3.8, 2)) * 0.34
      // Subtle horizontal sedimentary stone weathering across the face
      const strata = Math.sin(y * 3.8) * 0.04

      x += brow - eyeSocket + cheek + noseBridge - noseErosion + lips + chin + strata
      // Taper lower jaw neatly
      if (ny < -0.25) {
        z *= 1 - Math.min(0.22, (-ny - 0.25) * 0.38)
      }
    }
    pos.setXYZ(i, x, y, z)
  }
  geo.computeVertexNormals()
  return geo
}

// Continuous Sculpted Flared Carved-Stone Nemes Headdress (graceful sweeping hood + flared side wings + braided rear cue — zero blocky slabs!)
function buildSculptedNemesGeometry() {
  // Parametric lofted hood curving from forehead brow band over crown down behind shoulders & flaring gracefully on sides
  const uSegs = 28 // vertical sweep from crown-front (0) down to shoulder base (1)
  const vSegs = 32 // wrap around from right front temple (-1) over back (0) to left front temple (+1)
  const positions = []
  const uvs = []
  const indices = []

  for (let iu = 0; iu <= uSegs; iu++) {
    const u = iu / uSegs // 0 = crown top / forehead band, 1 = broad shoulder hemline
    // Graceful Egyptian Nemes flare silhouette: tight at crown, sweeping wide at mid-head (u=0.45), tapering softly to broad shoulders
    const flareProfile = Math.sin(Math.pow(u, 0.76) * Math.PI * 0.92)
    const halfWidth = 3.15 + flareProfile * 3.55
    const y = 18.6 - u * 9.0 - Math.pow(u, 2.2) * 0.65
    const frontX = 16.4 - Math.pow(u, 1.35) * 1.45
    const backX = 9.5 - Math.sin(u * Math.PI * 0.7) * 1.35 + u * 0.75

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = (iv / vSegs) * 2 - 1 // -1 .. +1 (left/right symmetry)
      const absV = Math.abs(v)
      const ang = v * Math.PI * 0.88 // wraps around back (-PI*0.88 .. +PI*0.88)

      // Smooth curved Nemes wing cross-section: rounded crown at top, sweeping concave-to-convex side wing flutes lower down!
      const sideSin = Math.sin(ang)
      const backCos = Math.cos(ang)

      let pz = sideSin * halfWidth
      // Pull front temple edges slightly inward around the cheekbones while flaring the outer silhouette wing!
      if (absV > 0.72) {
        const edgeT = (absV - 0.72) / 0.28
        pz *= 1 - edgeT * (0.28 + u * 0.14)
      }
      const px = THREE.MathUtils.lerp(backX, frontX, Math.pow(absV, 1.45)) - (1 - absV) * 0.55 * backCos

      // Physical carved stone pleat flutes running along the Nemes!
      const pleatWave = Math.sin(u * Math.PI * 16) * 0.085 * (0.35 + 0.65 * absV)
      const py = y + Math.cos(absV * Math.PI * 0.5) * (1 - u) * 0.95 + pleatWave * 0.35

      positions.push(px + pleatWave * 0.55, py, pz + Math.sign(v) * pleatWave * 0.45)
      uvs.push(absV * 1.25, u * 1.1)
    }
  }

  const stride = vSegs + 1
  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * stride + iv
      const b = (iu + 1) * stride + iv
      const c = (iu + 1) * stride + iv + 1
      const d = iu * stride + iv + 1
      // Outward facing normal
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
    // Situated cleanly on the North face (-Z) at authentic lower-third elevation (y ~ 15m)
    const entY = 14.5
    const entZ = -(halfBase * (1 - entY / height)) - 0.4
    portico.position.set(0, entY, entZ)

    const darkRecessMat = new THREE.MeshStandardMaterial({ color: '#17110b', roughness: 0.96 })
    const recess = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.4, 3.2), darkRecessMat)
    recess.position.set(0, 2.7, 1.0)
    portico.add(recess)

    // Twin massive angled Tura limestone chevron gable beams!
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
    // West back retaining quarry cliff
    { x: -33.2, y: 1.5, z: 0, w: 3.4, h: 3.6, d: 52.4 },
    // North terraced quarry rim
    { x: 5.0, y: 1.3, z: -25.4, w: 77.5, h: 3.1, d: 3.2 },
    // South terraced quarry rim
    { x: 5.0, y: 1.3, z: 25.4, w: 77.5, h: 3.1, d: 3.2 },
    // Eastern flanking shrine gateway piers (leaving wide open central approach!)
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

  // Wind-blown corner sand drifts cascading smoothly down the quarry rim corners!
  for (const [dx, dz, ry] of [[-29, -21, 0.7], [-29, 21, -0.7], [10, -22, 0.15], [14, 22, -0.2]]) {
    const drift = new THREE.Mesh(new THREE.ConeGeometry(8.5, 2.8, 9), mats.sandDriftMat)
    drift.scale.set(1.6, 1.0, 1.0)
    drift.position.set(dx, 0.75, dz)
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

  // Broad Muscular Haunches & Curled Stone Lion Tail wrapping around the South flank
  for (const side of [-1, 1]) {
    const haunch = new THREE.Mesh(new THREE.SphereGeometry(5.6, 20, 14), mats.sphinxMasonry)
    haunch.scale.set(1.52, 0.86, 0.80)
    haunch.position.set(-18.0, 3.4, side * 5.6)
    haunch.castShadow = !low
    haunch.receiveShadow = true
    sphinx.add(haunch)

    // Outstretched Sculpted Architectural Lion Forelegs & Paws!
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

  // 3. Broad Sculpted Chest Buttress & Framed Red Aswan Granite Dream Stele Shrine!
  const chest = new THREE.Mesh(buildPylonTowerGeometry(10.5, 13.8, 8.4, 10.6, 10.6), mats.sphinxStone)
  chest.position.set(12.2, 0, 0)
  chest.castShadow = !low
  chest.receiveShadow = true
  sphinx.add(chest)

  // Stepped Dream Stele Sanctuary Altar between the massive outstretched paws
  const altar = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.95, 5.4), mats.desertLimestone)
  altar.position.set(20.4, 0.47, 0)
  altar.receiveShadow = true
  const dreamStele = new THREE.Mesh(new THREE.BoxGeometry(1.05, 4.4, 2.7), mats.redGranite)
  dreamStele.position.set(19.6, 2.7, 0)
  dreamStele.castShadow = !low
  dreamStele.receiveShadow = true
  const steleArch = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 1.05, 18), mats.redGranite)
  steleArch.rotation.z = Math.PI / 2
  steleArch.position.set(19.6, 4.9, 0)
  steleArch.castShadow = !low
  // Carved sandstone shrine jambs framing the granite Dream Stele
  for (const side of [-1, 1]) {
    const shrinePier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.8, 0.85), mats.carvedSandstone)
    shrinePier.position.set(19.8, 2.4, side * 1.95)
    shrinePier.castShadow = !low
    sphinx.add(shrinePier)
  }
  sphinx.add(altar, dreamStele, steleArch)

  // 4. Sculpted Royal Pharaoh Neck, Chiseled Bedrock Face & Weathered Pleated Stone Nemes Headdress!
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 3.6, 4.6, 16), mats.sphinxStone)
  neck.position.set(13.0, 11.4, 0)
  neck.castShadow = !low
  neck.receiveShadow = true
  sphinx.add(neck)

  const face = new THREE.Mesh(buildSculptedPharaohHeadGeometry(), mats.sphinxStone)
  face.position.set(14.3, 14.9, 0)
  face.castShadow = !low
  face.receiveShadow = true
  sphinx.add(face)

  // Carved stone ears tucked neatly beneath the flared Nemes cheeks
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.65, 0.55), mats.sphinxStone)
    ear.position.set(14.5, 14.9, side * 3.15)
    sphinx.add(ear)
  }

  // Sculpted weathered ceremonial Pharaoh beard stone support
  const beard = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.68, 3.3, 10), mats.sphinxStone)
  beard.position.set(16.55, 10.7, 0)
  beard.rotation.z = -0.15
  beard.castShadow = !low
  sphinx.add(beard)

  // Continuous Sculpted Flared Carved-Stone Nemes Headdress (double-sided for clean interior under-shadow!)
  const nemesMatDouble = mats.nemesMat
  nemesMatDouble.side = THREE.DoubleSide
  const nemesHood = new THREE.Mesh(buildSculptedNemesGeometry(), nemesMatDouble)
  nemesHood.castShadow = !low
  nemesHood.receiveShadow = true
  sphinx.add(nemesHood)

  // Sculpted Forehead Nemes Brow Diadem Band
  const browBand = new THREE.Mesh(new THREE.CylinderGeometry(3.42, 3.45, 0.72, 22, 1, true, -Math.PI * 0.42, Math.PI * 0.84), nemesMatDouble)
  browBand.rotation.y = Math.PI / 2
  browBand.position.set(14.3, 16.95, 0)
  sphinx.add(browBand)

  // Tapered Pleated Stone Chest Lappets draping smoothly onto the broad chest
  for (const side of [-1, 1]) {
    const lappet = new THREE.Mesh(buildPylonTowerGeometry(1.75, 1.95, 1.35, 1.55, 4.9), nemesMatDouble)
    lappet.position.set(15.45, 6.8, side * 2.55)
    lappet.rotation.z = -0.26
    lappet.rotation.x = side * 0.08
    lappet.castShadow = !low
    lappet.receiveShadow = true
    sphinx.add(lappet)
  }

  // Braided Stone Nemes Rear Cue resting down the back of the neck
  const cue = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 5.4, 10), nemesMatDouble)
  cue.position.set(10.1, 11.2, 0)
  cue.rotation.z = 0.28
  cue.castShadow = !low
  sphinx.add(cue)

  // Royal Carved Uraeus Cobra Crest on the forehead (weathered gilded stone + subtle burnished antique gold hood!)
  const uraeus = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.25, 6, 10), mats.sphinxStone)
  uraeus.position.set(17.45, 17.35, 0)
  uraeus.rotation.z = -0.20
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.52, 10, 8), mats.electrumGold)
  hood.scale.set(0.42, 1.15, 1.22)
  hood.position.set(17.72, 17.55, 0)
  sphinx.add(uraeus, hood)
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
