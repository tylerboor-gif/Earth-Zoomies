import * as THREE from 'three'
import { createRhodesMaterials } from './rhodes-materials.js'

const TAU = Math.PI * 2
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}

function latheProfile(pairs, segments = 24) {
  const pts = pairs.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y))
  const geo = new THREE.LatheGeometry(pts, segments)
  geo.computeVertexNormals()
  return geo
}

// Tapered fluted Doric marble column with classical entasis
function doricColumnGeometry(radius, height, flutes = 16) {
  const geo = new THREE.CylinderGeometry(radius * 0.80, radius, height, flutes * 2, 1)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const r = Math.hypot(x, z)
    if (r > 0.01) {
      const ang = Math.atan2(z, x)
      const flute = 1 - 0.055 * (0.5 + 0.5 * Math.cos(ang * flutes))
      const t = (y + height * 0.5) / height
      const entasis = 1 + 0.045 * Math.sin(t * Math.PI)
      pos.setX(i, x * flute * entasis)
      pos.setZ(i, z * flute * entasis)
    }
  }
  geo.translate(0, height * 0.5, 0)
  geo.computeVertexNormals()
  return geo
}

// Continuous multi-joint sculpted anatomical limb lofted along a smooth 3D Catmull-Rom spline
function buildContinuousLimb(controlPoints, profileFn, segmentsAlong = 36, radialSegs = 20) {
  const curve = new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5)
  const frames = curve.computeFrenetFrames(segmentsAlong, false)
  const positions = []
  const uvs = []
  const indices = []

  const tangents = frames.tangents
  const normals = []
  const binormals = []
  const firstN = new THREE.Vector3(0, 0, -1)
  if (Math.abs(firstN.dot(tangents[0])) > 0.9) firstN.set(1, 0, 0)
  firstN.crossVectors(tangents[0], firstN).normalize()
  normals.push(firstN.clone())
  binormals.push(new THREE.Vector3().crossVectors(tangents[0], firstN).normalize())

  for (let i = 1; i <= segmentsAlong; i++) {
    const prevN = normals[i - 1]
    const tPrev = tangents[i - 1]
    const tCurr = tangents[i]
    const axis = new THREE.Vector3().crossVectors(tPrev, tCurr)
    const n = prevN.clone()
    if (axis.lengthSq() > 1e-8) {
      axis.normalize()
      const angle = Math.acos(clamp(tPrev.dot(tCurr), -1, 1))
      n.applyAxisAngle(axis, angle)
    }
    n.normalize()
    normals.push(n)
    binormals.push(new THREE.Vector3().crossVectors(tCurr, n).normalize())
  }

  for (let i = 0; i <= segmentsAlong; i++) {
    const u = i / segmentsAlong
    const center = curve.getPointAt(u)
    const N = normals[i]
    const B = binormals[i]
    const { rx, rz, shiftN = 0, shiftB = 0 } = profileFn(u)
    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs
      const ang = v * TAU
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      const contour = 1 + 0.045 * Math.cos(ang * 2) + 0.025 * Math.sin(ang * 3)
      const px = center.x + N.x * (ca * rx * contour + shiftN) + B.x * (sa * rz * contour + shiftB)
      const py = center.y + N.y * (ca * rx * contour + shiftN) + B.y * (sa * rz * contour + shiftB)
      const pz = center.z + N.z * (ca * rx * contour + shiftN) + B.z * (sa * rz * contour + shiftB)
      positions.push(px, py, pz)
      uvs.push(v * 2, u * 4)
      if (i > 0 && j > 0) {
        const d = i * (radialSegs + 1) + j
        const a = d - (radialSegs + 1) - 1
        indices.push(a, d - (radialSegs + 1), d - 1, d - (radialSegs + 1), d, d - 1)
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

// Heroic Classical Greek Male Torso (Riace Bronzes / Artemision Bronze anatomy)
function buildSculptedTorsoGeometry() {
  const segV = 44
  const segU = 46
  const yStart = 30.8
  const yEnd = 44.6
  const positions = []
  const uvs = []
  const indices = []

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV
    const y = THREE.MathUtils.lerp(yStart, yEnd, v)

    const widthX =
      4.35
      - 0.45 * Math.sin(clamp(v / 0.40, 0, 1) * Math.PI)
      + 2.40 * smooth(0.24, 0.78, v)
      - 4.55 * smooth(0.80, 1.0, v)

    const depthZ =
      3.10
      - 0.20 * Math.sin(clamp(v / 0.42, 0, 1) * Math.PI)
      + 0.76 * smooth(0.32, 0.72, v)
      - 1.75 * smooth(0.82, 1.0, v)

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU
      const theta = u * TAU
      const sx = Math.sin(theta)
      const front = Math.cos(theta)

      const squareMix = smooth(0.34, 0.80, v) * (1 - smooth(0.82, 0.98, v))
      const absSx = Math.abs(sx)
      const sqFactor = 1 + squareMix * 0.14 * Math.pow(Math.sin(theta * 2), 2)

      let rx = widthX * sqFactor
      let rz = depthZ * sqFactor

      if (front > 0.15) {
        // Athletic flat-planed Greek pectoral shelves + crisp sub-pectoral crease
        const pecVert = smooth(0.55, 0.61, v) * (1 - smooth(0.75, 0.83, v))
        const pecLat = smooth(0.08, 0.24, absSx) * (1 - smooth(0.68, 0.88, absSx))
        rz += pecVert * pecLat * smooth(0.2, 0.65, front) * 0.44

        // Sternum & linea alba groove
        const sternum = Math.exp(-Math.pow(sx / 0.10, 2)) * smooth(0.15, 0.78, v) * smooth(0.5, 1.0, front)
        rz -= sternum * 0.24

        // Sculpted Greek ribcage arch & rectus abdominis
        const abVert = smooth(0.14, 0.52, v) * (1 - smooth(0.50, 0.56, v))
        const abLat = (1 - smooth(0.38, 0.56, absSx)) * smooth(0.05, 0.16, absSx)
        const abBands = 0.5 + 0.5 * Math.cos((v - 0.22) * Math.PI * 10.5)
        rz += abVert * abLat * (0.16 + 0.10 * abBands) * smooth(0.4, 0.9, front)

        // Defined clavicles
        const clavicle = Math.exp(-Math.pow((v - 0.82) / 0.032, 2)) * smooth(0.12, 0.55, absSx) * smooth(0.2, 0.7, front)
        rz += clavicle * 0.26
      } else {
        // Defined dorsal spine furrow, erector spinae & scapulae
        const backMask = smooth(-0.2, -0.75, front)
        const spineGroove = Math.exp(-Math.pow(sx / 0.11, 2)) * smooth(0.08, 0.86, v) * backMask
        rz -= spineGroove * 0.34
        const scapula = smooth(0.55, 0.80, v) * (1 - smooth(0.82, 0.92, v)) * smooth(0.16, 0.55, absSx) * (1 - smooth(0.60, 0.82, absSx)) * backMask
        rz += scapula * 0.32
      }

      // Iliac crest & oblique definition
      const iliac = Math.exp(-Math.pow((v - 0.10) / 0.07, 2)) * smooth(0.45, 0.85, absSx)
      rx += iliac * 0.24

      // Natural slight S-curve heroic posture
      const spineS = -0.25 * smooth(0.42, 0.85, v) + 0.18 * smooth(0.05, 0.35, v)
      positions.push(sx * rx, y, -front * rz + spineS)
      uvs.push(u * 2, v * 2.5)
      if (iv > 0 && iu > 0) {
        const d = iv * (segU + 1) + iu
        const a = d - (segU + 1) - 1
        indices.push(a, d - 1, d - (segU + 1), d - 1, d, d - (segU + 1))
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

// Sculpted continuous classical Greek draped waist himation with deep carved vertical drapery folds & integrated waist roll
function buildWaistDraperyGeometry() {
  const segU = 56
  const segV = 24
  const positions = []
  const uvs = []
  const indices = []

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU
      const ang = u * TAU
      const sx = Math.sin(ang)
      const front = Math.cos(ang)

      const hemDrop = 5.8 + 1.55 * Math.sin(ang - 0.55) + 0.72 * Math.cos(ang * 2)
      const y = 33.1 - v * hemDrop

      // Rolled cloth waist-fold at top (v = 0..0.14) blending seamlessly into deep cascading classical pleats
      const waistRoll = Math.exp(-Math.pow((v - 0.06) / 0.055, 2)) * 0.52
      const pleats = (0.34 * Math.sin(ang * 14 + v * 1.4) + 0.22 * Math.cos(ang * 9 - v * 2.1)) * smooth(0.06, 0.72, v)
      const flare = 1 + v * 0.26
      const rx = (4.55 * flare) + waistRoll + pleats
      const rz = (3.42 * flare) + waistRoll * 0.85 + pleats * 0.85

      positions.push(sx * rx, y, -front * rz)
      uvs.push(u * 3, v * 1.5)
      if (iv > 0 && iu > 0) {
        const d = iv * (segU + 1) + iu
        const a = d - (segU + 1) - 1
        indices.push(a, d - (segU + 1), d - 1, d - (segU + 1), d, d - 1)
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

// Sweeping wind-carved bronze chlamys cloak pinned at Helios's left shoulder, wrapping around his upper back & billowing west
function buildChlamysCloakGeometry() {
  const segU = 32
  const segV = 28
  const positions = []
  const uvs = []
  const indices = []

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU
      const spread = THREE.MathUtils.lerp(4.4, 15.8, Math.pow(v, 0.84))
      const x = -1.8 - u * spread - Math.sin(v * 2.1) * 4.2 * v
      const y = 43.3 - v * 24.5 + Math.sin(u * Math.PI) * 1.2 * (1 - v)
      const deepFolds = (
        Math.sin(u * Math.PI * 5.0 + v * 1.8) * 0.82
        + Math.cos(u * Math.PI * 9.0 - v * 2.6) * 0.36
      ) * (0.25 + v * 1.15)
      const z = 2.4 + v * 6.8 + Math.sin(u * Math.PI) * 2.2 + deepFolds
      positions.push(x, y, z)
      uvs.push(u * 2, v * 2)
      if (iv > 0 && iu > 0) {
        const d = iv * (segU + 1) + iu
        const a = d - (segU + 1) - 1
        indices.push(a, d - (segU + 1), d - 1, d - (segU + 1), d, d - 1)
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

// Sculpted Classical Hellenistic Head of Helios with integrated swept curly coiffure (ZERO hanging spaghetti mop sticks!)
function buildClassicalHeadGeometry() {
  const segV = 42
  const segU = 46
  const positions = []
  const uvs = []
  const indices = []

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV // 0 = chin tip, 1 = crown
    const phi = v * Math.PI
    const baseY = 45.2 + v * 5.8
    const sinP = Math.sin(phi)

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU
      const theta = u * TAU // 0 = face front (-Z)
      const sx = Math.sin(theta)
      const front = Math.cos(theta)
      const absSx = Math.abs(sx)

      let rx = 2.15 * Math.pow(sinP, 0.84) * (0.82 + 0.22 * smooth(0.35, 0.75, v))
      let rz = 2.40 * Math.pow(sinP, 0.86) * (0.86 + 0.16 * smooth(0.42, 0.78, v))

      // Sculpted Classical Hellenistic curly hair volume integrated across crown, temples & nape!
      const hairLine = 0.66 - 0.36 * smooth(0.28, 0.85, absSx) - 0.44 * smooth(-0.05, -0.75, front)
      const inHair = smooth(hairLine, hairLine + 0.12, v) * (1 - smooth(0.96, 1.0, v))
      if (inHair > 0.01) {
        const waveCurls =
          0.32
          + 0.22 * Math.sin(theta * 11.0 + v * 9.5)
          + 0.14 * Math.cos(theta * 17.0 - v * 13.0)
          + 0.12 * Math.sin(v * 22.0 + theta * 5.0)
        // Fuller wavy Hellenistic mane around the temples & nape (Alexander/Helios Rhodes bust silhouette!)
        const napeSwell = smooth(-0.1, -0.8, front) * smooth(0.22, 0.58, v) * (1 - smooth(0.68, 0.92, v)) * 0.45
        const templeSwell = smooth(0.55, 0.92, absSx) * smooth(0.38, 0.72, v) * 0.30
        rx += inHair * (waveCurls + templeSwell)
        rz += inHair * (waveCurls + napeSwell)
      }

      if (front > 0) {
        const chin = Math.exp(-Math.pow((v - 0.12) / 0.08, 2)) * smooth(0.45, 0.95, front)
        rz += chin * 0.42
        const cheek = Math.exp(-Math.pow((v - 0.48) / 0.11, 2)) * smooth(0.28, 0.62, absSx) * (1 - smooth(0.68, 0.92, absSx)) * smooth(0.15, 0.75, front)
        rx += cheek * 0.22
        rz += cheek * 0.22
        const brow = Math.exp(-Math.pow((v - 0.63) / 0.048, 2)) * smooth(0.35, 0.95, front) * (1 - smooth(0.62, 0.88, absSx))
        rz += brow * 0.34
        const eyeSocket = Math.exp(-Math.pow((v - 0.56) / 0.045, 2)) * Math.exp(-Math.pow((absSx - 0.34) / 0.14, 2)) * smooth(0.55, 0.95, front)
        rz -= eyeSocket * 0.32
        const nose = smooth(0.38, 0.44, v) * (1 - smooth(0.61, 0.67, v)) * Math.exp(-Math.pow(sx / 0.10, 2)) * smooth(0.75, 1.0, front)
        const noseTip = smooth(0.38, 0.43, v) * (1 - smooth(0.44, 0.58, v))
        rz += nose * (0.38 + noseTip * 0.28)
        const lips = Math.exp(-Math.pow((v - 0.27) / 0.036, 2)) * Math.exp(-Math.pow(sx / 0.24, 2)) * smooth(0.70, 1.0, front)
        rz += lips * 0.22
      } else {
        rz += smooth(0.35, 0.75, v) * smooth(-0.2, -0.85, front) * 0.28
      }

      positions.push(sx * rx, baseY, -front * rz - 0.35)
      uvs.push(u * 2, v * 2)
      if (iv > 0 && iu > 0) {
        const d = iv * (segU + 1) + iu
        const a = d - (segU + 1) - 1
        indices.push(a, d - 1, d - (segU + 1), d - 1, d, d - (segU + 1))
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

// Fluted diamond-section golden solar ray for Helios's 7-rayed radiant crown
function sunRayGeometry(length) {
  const geo = new THREE.ConeGeometry(0.38, length, 4)
  geo.scale(0.44, 1, 1.3)
  geo.translate(0, length * 0.5, 0)
  geo.computeVertexNormals()
  return geo
}

// Multi-shell organic curved flame cone for roaring fire braziers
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

function buildHarborPiersAndPedestals(group, mats, low) {
  const pierGroup = new THREE.Group()
  pierGroup.name = 'Mandraki Harbor Marble Piers & Pedestals'
  group.add(pierGroup)

  const addBox = (x, y, z, w, h, d, mat, shadow = !low) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y + h * 0.5, z)
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    pierGroup.add(mesh)
    return mesh
  }

  const coalMat = new THREE.MeshBasicMaterial({ color: '#ff9624' })

  for (const side of [-1, 1]) {
    const pierCenterX = side * 51.5
    // Solid ashlar marble breakwater mole (aligned 1:1 with HARBOR_STRUCTURES, crisp world-space ashlar blocks!)
    addBox(pierCenterX, -2, 2, 81, 6.2, 32, mats.marble)
    addBox(pierCenterX, 4.05, 2, 81.8, 0.45, 32.8, mats.warmMarble, false)

    // Sea-facing stone parapet merlons & continuous low stone wall along the northern edge
    addBox(pierCenterX, 4.4, -13.2, 74, 0.85, 1.1, mats.warmMarble, !low)
    for (let px = 28; px <= 88; px += 4.5) {
      addBox(side * px, 5.2, -13.2, 2.5, 0.85, 1.15, mats.marble, !low)
    }

    // Stepped octagonal Pentelic marble Colossus pedestal fortress (x = ±18.75, y = 4.2 -> 11.2)
    const pedX = side * 18.75
    const baseOct = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 9.8, 2.2, 8), mats.warmMarble)
    baseOct.position.set(pedX, 5.3, 0)
    baseOct.rotation.y = Math.PI / 8
    baseOct.castShadow = !low
    baseOct.receiveShadow = true
    pierGroup.add(baseOct)

    const midOct = new THREE.Mesh(new THREE.CylinderGeometry(7.9, 8.4, 4.1, 8), mats.marble)
    midOct.position.set(pedX, 8.45, 0)
    midOct.rotation.y = Math.PI / 8
    midOct.castShadow = !low
    midOct.receiveShadow = true
    pierGroup.add(midOct)

    const frieze = new THREE.Mesh(new THREE.CylinderGeometry(8.22, 8.22, 0.72, 8), mats.sunGold)
    frieze.position.set(pedX, 10.35, 0)
    frieze.rotation.y = Math.PI / 8
    pierGroup.add(frieze)

    const capDeck = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 8.15, 0.75, 8), mats.warmMarble)
    capDeck.position.set(pedX, 10.85, 0)
    capDeck.rotation.y = Math.PI / 8
    capDeck.receiveShadow = true
    pierGroup.add(capDeck)

    // 8 Fluted Doric engaged columns framing each octagonal pedestal
    const colGeo = doricColumnGeometry(0.54, 5.4, 12)
    const capGeo = new THREE.CylinderGeometry(0.76, 0.48, 0.42, 12)
    for (let c = 0; c < 8; c++) {
      const a = (c / 8) * TAU + Math.PI / 8
      const cx = pedX + Math.cos(a) * 8.1
      const cz = Math.sin(a) * 8.1
      const col = new THREE.Mesh(colGeo, mats.marble)
      col.position.set(cx, 5.2, cz)
      col.castShadow = !low
      col.receiveShadow = true
      const cap = new THREE.Mesh(capGeo, mats.warmMarble)
      cap.position.set(cx, 10.72, cz)
      pierGroup.add(col, cap)
    }

    // Ceremonial stepped marble staircase climbing south face (z = 8.5..22, matches HARBOR_STRUCTURES)
    const steps = 14
    for (let s = 0; s < steps; s++) {
      const frac = s / steps
      const stepH = 7.0 * (1 - frac)
      const sz = 8.5 + (s + 0.5) * (13.5 / steps)
      addBox(side * 18, 4.2, sz, 6.2, stepH, 13.5 / steps + 0.15, s % 2 ? mats.marble : mats.warmMarble, false)
    }
    for (const bx of [-3.35, 3.35]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.3, 14.8), mats.warmMarble)
      rail.position.set(side * 18 + bx, 8.2, 15.2)
      rail.rotation.x = Math.atan2(7.0, 13.5)
      rail.castShadow = !low
      pierGroup.add(rail)

      // Ornate bronze tripod brazier with lush warm glowing coal bed & flickering amber fire!
      const brazierBase = new THREE.Mesh(
        latheProfile([[0.88, 0], [0.64, 0.5], [0.34, 1.8], [0.98, 2.5], [1.10, 2.88], [0.80, 2.65]], 14),
        mats.darkBronze,
      )
      brazierBase.position.set(side * 18 + bx, 4.2, 22.8)
      brazierBase.castShadow = !low
      const smallCoal = new THREE.Mesh(new THREE.CircleGeometry(0.84, 12), coalMat)
      smallCoal.rotation.x = -Math.PI / 2
      smallCoal.position.set(side * 18 + bx, 6.90, 22.8)
      const smallFlameA = new THREE.Mesh(flameShellGeometry(0.76, 2.35), mats.torchFlame)
      smallFlameA.position.set(side * 18 + bx, 6.85, 22.8)
      smallFlameA.renderOrder = 4
      smallFlameA.userData.skipGtao = true
      const smallFlameB = new THREE.Mesh(flameShellGeometry(0.46, 1.75), mats.torchFlame)
      smallFlameB.position.set(side * 18 + bx, 6.95, 22.8)
      smallFlameB.rotation.y = 1.6
      smallFlameB.renderOrder = 4
      smallFlameB.userData.skipGtao = true
      pierGroup.add(brazierBase, smallCoal, smallFlameA, smallFlameB)
    }

    // Classical Greek Doric Colonnade Stoa Pavilion along each breakwater wing (with tiled clay roof & carved gables!)
    const stoaColGeo = doricColumnGeometry(0.48, 5.4, 12)
    for (let x = 35; x <= 79; x += 6.2) {
      const cx = side * x
      for (const cz of [-6.8, 6.8]) {
        const col = new THREE.Mesh(stoaColGeo, mats.marble)
        col.position.set(cx, 4.2, cz)
        col.castShadow = !low
        col.receiveShadow = true
        pierGroup.add(col)
      }
    }
    // Recessed stoa inner colonnade wall & entablature architrave
    addBox(side * 57, 4.2, -2.8, 44, 5.4, 1.4, mats.warmMarble, !low)
    addBox(side * 57, 9.6, 0, 50.6, 1.25, 16.0, mats.marble, !low)
    addBox(side * 57, 10.65, 0, 51.4, 0.42, 16.8, mats.warmMarble, false)

    // World-UV mapped clay barrel-tile gabled stoa roof (crisp terracotta tiles, never flat maroon!)
    const roofShape = new THREE.Shape()
    roofShape.moveTo(-9.2, 0)
    roofShape.lineTo(9.2, 0)
    roofShape.lineTo(0, 3.6)
    roofShape.closePath()
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 51.6, bevelEnabled: false })
    roofGeo.rotateY(Math.PI / 2)
    roofGeo.translate(-25.8, 11.05, 0)
    const roof = new THREE.Mesh(roofGeo, mats.terracotta)
    roof.position.x = side * 57
    roof.castShadow = !low
    roof.receiveShadow = true
    pierGroup.add(roof)

    // Carved Pentelic marble pediment end gables & golden ridge crest
    const gableShape = new THREE.Shape()
    gableShape.moveTo(-8.4, 0)
    gableShape.lineTo(8.4, 0)
    gableShape.lineTo(0, 3.2)
    gableShape.closePath()
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.65, bevelEnabled: false })
    gableGeo.rotateY(Math.PI / 2)
    for (const gx of [31.0, 82.4]) {
      const gable = new THREE.Mesh(gableGeo, mats.marble)
      gable.position.set(side * gx - (side > 0 ? 0.3 : 0.35), 11.0, 0)
      gable.castShadow = !low
      pierGroup.add(gable)
    }
    const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(52.0, 0.42, 0.72), mats.warmMarble)
    ridgeCap.position.set(side * 57, 14.65, 0)
    pierGroup.add(ridgeCap)

    // Bronze harbor mooring bollards lining the channel edge
    for (let bz = -10; bz <= 14; bz += 8) {
      const bollard = new THREE.Mesh(
        latheProfile([[0.58, 0], [0.42, 0.3], [0.36, 0.95], [0.54, 1.15], [0.46, 1.32]], 10),
        mats.darkBronze,
      )
      bollard.position.set(side * 12.2, 4.2, bz)
      bollard.castShadow = !low
      pierGroup.add(bollard)
    }
  }
}

function buildHeliosStatue(group, mats, low) {
  const titan = new THREE.Group()
  titan.name = 'Helios — Colossus of Rhodes'
  group.add(titan)

  // 1. Continuous Seamless Sculpted Legs + Sculpted Bronze Sandals & Feet
  for (const side of [-1, 1]) {
    const plinth = new THREE.Mesh(latheProfile([[4.3, 0], [4.1, 0.55], [3.6, 1.0], [3.25, 1.15]], 20), mats.darkBronze)
    plinth.position.set(side * 15.2, 11.2, 0)
    plinth.castShadow = !low
    plinth.receiveShadow = true
    titan.add(plinth)

    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(1.36, 3.0, 8, 16), mats.bronze)
    foot.rotation.x = Math.PI / 2
    foot.scale.set(1.02, 1.12, 0.56)
    foot.position.set(side * 14.9, 12.55, -0.75)
    foot.rotation.y = side * -0.22
    foot.castShadow = !low
    foot.receiveShadow = true
    titan.add(foot)

    const sandalSole = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.42, 5.4), mats.darkBronze)
    sandalSole.position.set(side * 14.9, 12.22, -0.7)
    sandalSole.rotation.y = side * -0.22
    titan.add(sandalSole)

    const sandalStrap = new THREE.Mesh(new THREE.TorusGeometry(1.30, 0.16, 8, 18), mats.sunGold)
    sandalStrap.position.set(side * 14.9, 12.85, -0.25)
    sandalStrap.rotation.x = Math.PI / 2 - 0.3
    titan.add(sandalStrap)

    const legCurve = [
      new THREE.Vector3(side * 14.8, 12.5, 0.1),
      new THREE.Vector3(side * 12.6, 17.5, 0.35),
      new THREE.Vector3(side * 10.0, 21.8, -0.55),
      new THREE.Vector3(side * 7.2, 26.8, -0.25),
      new THREE.Vector3(side * 3.7, 31.6, 0.0),
    ]
    const legGeo = buildContinuousLimb(legCurve, u => {
      const ankle = 1.20
      const calf = 0.72 * Math.exp(-Math.pow((u - 0.28) / 0.13, 2))
      const kneePinch = -0.20 * Math.exp(-Math.pow((u - 0.49) / 0.07, 2))
      const thigh = 1.45 * smooth(0.46, 0.84, u)
      const r = ankle + calf + kneePinch + thigh
      return { rx: r * 0.94, rz: r * 1.08 }
    }, 34, 20)
    const legMesh = new THREE.Mesh(legGeo, mats.bronze)
    legMesh.castShadow = !low
    legMesh.receiveShadow = true
    titan.add(legMesh)
  }

  // 2. Seamless Sculpted Classical Greek Torso
  const torso = new THREE.Mesh(buildSculptedTorsoGeometry(), mats.bronze)
  torso.castShadow = !low
  torso.receiveShadow = true
  titan.add(torso)

  // 3. Sculpted Pleated Waist Himation Drapery & Subtle Cingulum Cord (NO giant cartoon hula-hoop!)
  const drapery = new THREE.Mesh(buildWaistDraperyGeometry(), mats.cloakBronze)
  drapery.castShadow = !low
  drapery.receiveShadow = true
  titan.add(drapery)

  const belt = new THREE.Mesh(new THREE.TorusGeometry(4.62, 0.28, 10, 36), mats.sunGold)
  belt.rotation.x = Math.PI / 2
  belt.scale.set(1.04, 0.78, 1)
  belt.position.set(0, 32.8, -0.04)
  titan.add(belt)

  // 4. Sweeping Wind-Carved Bronze Chlamys Mantle Cloak + Sunburst Shoulder Clasp
  const cloak = new THREE.Mesh(buildChlamysCloakGeometry(), mats.cloakBronze)
  cloak.castShadow = !low
  cloak.receiveShadow = true
  titan.add(cloak)

  const fibula = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 0.36, 18), mats.sunGold)
  fibula.rotation.set(Math.PI / 2 - 0.35, 0, -0.3)
  fibula.position.set(-4.6, 42.6, -2.4)
  titan.add(fibula)

  // 5. Continuous Sculpted Left Arm (taut athletic anatomy clasping his cloak fold)
  const leftArmCurve = [
    new THREE.Vector3(-4.8, 41.6, -0.1),
    new THREE.Vector3(-7.9, 39.2, 0.4),
    new THREE.Vector3(-9.6, 35.8, 1.0),
    new THREE.Vector3(-8.8, 33.4, -1.2),
    new THREE.Vector3(-7.4, 32.8, -3.0),
  ]
  const leftArmGeo = buildContinuousLimb(leftArmCurve, u => {
    const deltoid = 0.65 * Math.exp(-Math.pow((u - 0.08) / 0.13, 2))
    const bicep = 0.34 * Math.exp(-Math.pow((u - 0.32) / 0.14, 2))
    const elbowPinch = -0.16 * Math.exp(-Math.pow((u - 0.50) / 0.07, 2))
    const forearm = 0.24 * Math.exp(-Math.pow((u - 0.68) / 0.14, 2))
    const base = THREE.MathUtils.lerp(1.68, 0.90, u)
    const r = base + deltoid + bicep + elbowPinch + forearm
    return { rx: r * 0.95, rz: r * 1.05 }
  }, 34, 18)
  const leftArm = new THREE.Mesh(leftArmGeo, mats.bronze)
  leftArm.castShadow = !low
  leftArm.receiveShadow = true
  titan.add(leftArm)

  const lHand = new THREE.Mesh(new THREE.CapsuleGeometry(0.84, 1.18, 6, 12), mats.bronze)
  lHand.position.set(-7.2, 32.7, -3.2)
  lHand.rotation.set(0.4, 0.5, 0.7)
  titan.add(lHand)

  // 6. Continuous Athletic Raised Right Arm holding the towering beacon aloft!
  const rightArmCurve = [
    new THREE.Vector3(4.8, 41.6, -0.1),
    new THREE.Vector3(8.2, 43.9, -0.7),
    new THREE.Vector3(10.8, 47.4, -1.4),
    new THREE.Vector3(11.6, 51.8, -1.9),
    new THREE.Vector3(11.4, 56.4, -2.2),
  ]
  const rightArmGeo = buildContinuousLimb(rightArmCurve, u => {
    const deltoid = 0.68 * Math.exp(-Math.pow((u - 0.08) / 0.13, 2))
    const bicep = 0.38 * Math.exp(-Math.pow((u - 0.34) / 0.14, 2))
    const elbowPinch = -0.18 * Math.exp(-Math.pow((u - 0.52) / 0.07, 2))
    const forearm = 0.26 * Math.exp(-Math.pow((u - 0.70) / 0.14, 2))
    const base = THREE.MathUtils.lerp(1.74, 0.94, u)
    const r = base + deltoid + bicep + elbowPinch + forearm
    return { rx: r * 0.95, rz: r * 1.06 }
  }, 38, 18)
  const rightArm = new THREE.Mesh(rightArmGeo, mats.bronze)
  rightArm.castShadow = !low
  rightArm.receiveShadow = true
  titan.add(rightArm)

  const rFist = new THREE.Mesh(new THREE.CapsuleGeometry(0.98, 1.32, 8, 14), mats.bronze)
  rFist.position.set(11.4, 56.6, -2.2)
  rFist.rotation.set(0.1, 0, -0.12)
  titan.add(rFist)

  // 7. Classical Sculpted Neck, Integrated Hellenistic Curly Head of Helios & 7-Rayed Solar Crown
  const neck = new THREE.Mesh(latheProfile([[2.35, 0], [1.96, 1.2], [1.90, 2.3], [2.02, 3.0]], 20), mats.bronze)
  neck.position.set(0, 43.2, -0.3)
  neck.castShadow = !low
  titan.add(neck)

  const head = new THREE.Mesh(buildClassicalHeadGeometry(), mats.bronze)
  head.castShadow = !low
  head.receiveShadow = true
  titan.add(head)

  // Engraved golden solar fillet diadem & razor-sharp 7-rayed radiant crown!
  const diadem = new THREE.Mesh(new THREE.TorusGeometry(2.54, 0.28, 10, 32), mats.sunGold)
  diadem.rotation.x = Math.PI / 2 - 0.10
  diadem.position.set(0, 49.85, -0.32)
  titan.add(diadem)

  const rayCount = 7
  for (let r = 0; r < rayCount; r++) {
    const frac = (r / (rayCount - 1)) * 2 - 1
    const angle = frac * 1.12
    const rayLen = 6.8 - Math.abs(frac) * 1.4
    const ray = new THREE.Mesh(sunRayGeometry(rayLen), mats.sunGold)
    ray.position.set(Math.sin(angle) * 2.40, 50.05 + Math.cos(angle) * 0.56, -0.58)
    ray.rotation.z = -angle
    ray.rotation.x = -0.14
    ray.castShadow = !low
    titan.add(ray)
  }

  // 8. Towering Ornate Fluted Bronze Beacon Brazier Chalice & Roaring Volumetric Fire!
  const torchOrigin = new THREE.Vector3(11.4, 61.6, -2.2)
  const chalice = new THREE.Mesh(latheProfile([
    [0.70, 0], [0.86, 2.2], [1.38, 4.1], [2.75, 5.2], [4.30, 6.5], [4.60, 7.1], [3.85, 7.1], [3.4, 5.8], [0.01, 5.4],
  ], 24), mats.darkBronze)
  chalice.position.set(11.4, 54.8, -2.2)
  chalice.castShadow = !low
  titan.add(chalice)

  const chaliceGoldRim = new THREE.Mesh(new THREE.TorusGeometry(4.38, 0.34, 10, 28), mats.sunGold)
  chaliceGoldRim.rotation.x = Math.PI / 2
  chaliceGoldRim.position.set(11.4, 61.85, -2.2)
  titan.add(chaliceGoldRim)

  const coalBed = new THREE.Mesh(
    new THREE.CircleGeometry(3.8, 20),
    new THREE.MeshBasicMaterial({ color: '#ffae2b' }),
  )
  coalBed.rotation.x = -Math.PI / 2
  coalBed.position.set(11.4, 61.4, -2.2)
  titan.add(coalBed)

  const outerFlame = new THREE.Mesh(flameShellGeometry(3.7, 12.4), mats.torchFlame)
  outerFlame.position.copy(torchOrigin)
  outerFlame.renderOrder = 5
  outerFlame.userData.skipGtao = true
  const midFlame = new THREE.Mesh(flameShellGeometry(2.5, 9.6), mats.torchFlame)
  midFlame.position.set(torchOrigin.x, torchOrigin.y + 0.3, torchOrigin.z)
  midFlame.rotation.y = 1.9
  midFlame.renderOrder = 5
  midFlame.userData.skipGtao = true
  const innerFlame = new THREE.Mesh(flameShellGeometry(1.5, 6.8), mats.torchFlame)
  innerFlame.position.set(torchOrigin.x, torchOrigin.y + 0.5, torchOrigin.z)
  innerFlame.rotation.y = 3.7
  innerFlame.renderOrder = 5
  innerFlame.userData.skipGtao = true
  titan.add(outerFlame, midFlame, innerFlame)

  const beaconLight = new THREE.PointLight('#ffa036', 230, 155, 1.35)
  beaconLight.position.set(torchOrigin.x, torchOrigin.y + 4.2, torchOrigin.z)
  titan.add(beaconLight)

  const embers = createTorchEmbers(torchOrigin, low)
  embers.points.userData.skipGtao = true
  titan.add(embers.points)

  return {
    update(time) {
      beaconLight.intensity = 225 + Math.sin(time * 9.4) * 32 + Math.sin(time * 16.3) * 16
      outerFlame.rotation.y = time * 0.45
      midFlame.rotation.y = -time * 0.65
      embers.update(time)
    },
  }
}

export function createColossusMonument(scene, { quality = 'balanced', maxAnisotropy = 4 } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Colossus of Rhodes Monument'
  scene.add(group)

  const mats = createRhodesMaterials({ maxAnisotropy, quality })
  buildHarborPiersAndPedestals(group, mats, low)
  const titan = buildHeliosStatue(group, mats, low)

  return {
    mats,
    update(time) {
      const clock = Number.isFinite(time) ? time : 0
      mats.update(clock)
      titan.update(clock)
    },
    dispose() {
      const geometries = new Set()
      const extraMaterials = new Set()
      group.traverse(node => {
        if (node.geometry) geometries.add(node.geometry)
        if (node.material) extraMaterials.add(node.material)
      })
      for (const g of geometries) g.dispose()
      for (const m of extraMaterials) m.dispose()
      mats.dispose()
      group.removeFromParent()
    },
  }
}
