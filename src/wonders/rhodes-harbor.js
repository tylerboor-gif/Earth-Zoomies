import * as THREE from 'three'
import { islandHeight } from './rhodes-layout.js'

// Ships, gulls and the spray a low flyer throws up. The other sea wonders sail the same triremes.

const HAZE = new THREE.Color().setRGB(.50, .58, .68)
const SUN = new THREE.Vector3(-.78, .50, -.40).normalize()
const TAU = Math.PI * 2

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Dynamic 3D Sea-Spray & Rooster-Tail Mist Plume kicked up off the Aegean Sea right beneath a low-flying player!
export function createPilotWaterSpray(low, heightAt = islandHeight, tint = [1, 1, 1], sun = SUN) {
  const count = low ? 55 : 130
  const positions = new Float32Array(count * 3)
  const velocities = new Float32Array(count * 3)
  const lives = new Float32Array(count)
  const sizes = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    positions[i * 3 + 1] = -999
    lives[i] = 1
    sizes[i] = 10
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('aLife', new THREE.BufferAttribute(lives, 1))
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { sun: { value: sun }, uTint: { value: new THREE.Color(...tint) } },
    vertexShader: `
      attribute float aLife;
      attribute float aSize;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * (0.65 + aLife * 1.45) * 145.0) / max(1.0, -mv.z), 0.0, 58.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTint;
      varying float vLife;
      void main() {
        if (vLife >= 0.99) discard;
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = exp(-d * d * 9.5) * (1.0 - smoothstep(0.28, 0.50, d));
        float fade = smoothstep(0.0, 0.14, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
        vec3 col = mix(vec3(0.95, 0.98, 1.0), vec3(0.84, 0.93, 0.96), vLife) * uTint;
        float alpha = soft * fade * 0.56;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = 4
  points.userData.skipGtao = true
  points.name = 'Pilot Aegean sea spray'

  let cursor = 0
  let spawnAccum = 0

  return {
    points,
    update(dt, pilot) {
      const posAttr = geo.attributes.position
      const lifeAttr = geo.attributes.aLife
      const sizeAttr = geo.attributes.aSize

      // Advance active droplets
      for (let i = 0; i < count; i++) {
        if (lives[i] >= 1) continue
        lives[i] = Math.min(1, lives[i] + dt * 1.05)
        if (lives[i] >= 1) {
          positions[i * 3 + 1] = -999
          continue
        }
        velocities[i * 3 + 1] -= 9.5 * dt
        positions[i * 3] += velocities[i * 3] * dt
        positions[i * 3 + 1] = Math.max(0.15, positions[i * 3 + 1] + velocities[i * 3 + 1] * dt)
        positions[i * 3 + 2] += velocities[i * 3 + 2] * dt
      }

      // Spawn fresh spray bursts whenever the player flies low over open water!
      if (pilot && pilot.y > -2 && pilot.y < 38) {
        const groundY = heightAt(pilot.x, pilot.z)
        if (groundY < 0.6) {
          const prox = 1 - THREE.MathUtils.smoothstep(pilot.y, 2, 38)
          const spd = Math.min(260, pilot.speed || 0)
          const spdFactor = Math.min(1, spd / 90)
          const rate = (22 + spdFactor * 95) * prox
          spawnAccum += dt * rate
          const toSpawn = Math.min(12, Math.floor(spawnAccum))
          spawnAccum -= toSpawn
          const hSpeed = Math.hypot(pilot.vx || 0, pilot.vz || 0)
          const dirX = hSpeed > 0.5 ? pilot.vx / hSpeed : 0
          const dirZ = hSpeed > 0.5 ? pilot.vz / hSpeed : 1
          const perpX = -dirZ
          const perpZ = dirX
          for (let s = 0; s < toSpawn; s++) {
            const idx = cursor
            cursor = (cursor + 1) % count
            const angle = Math.random() * TAU
            const side = Math.random() < 0.5 ? -1 : 1
            const ringR = (3.0 + Math.random() * (6.5 + spdFactor * 5.0)) * (0.7 + pilot.y * 0.02)
            positions[idx * 3] = pilot.x + (spdFactor > 0.25 ? perpX * side * ringR * 0.75 - dirX * (2 + Math.random() * 6) : Math.cos(angle) * ringR)
            positions[idx * 3 + 1] = 0.25 + Math.random() * 0.65
            positions[idx * 3 + 2] = pilot.z + (spdFactor > 0.25 ? perpZ * side * ringR * 0.75 - dirZ * (2 + Math.random() * 6) : Math.sin(angle) * ringR)

            const burstOut = (5.5 + Math.random() * 8.5) * (0.65 + spdFactor * 1.15) * prox
            velocities[idx * 3] = (spdFactor > 0.25 ? perpX * side * burstOut - dirX * (4 + spdFactor * 14) : Math.cos(angle) * burstOut)
            velocities[idx * 3 + 1] = (4.2 + Math.random() * 6.5) * (0.6 + spdFactor * 1.1) * prox
            velocities[idx * 3 + 2] = (spdFactor > 0.25 ? perpZ * side * burstOut - dirZ * (4 + spdFactor * 14) : Math.sin(angle) * burstOut)
            lives[idx] = 0.01
            sizes[idx] = (1.6 + Math.random() * 2.2) * (0.75 + spdFactor * 0.85)
          }
        }
      }
      posAttr.needsUpdate = true
      lifeAttr.needsUpdate = true
      sizeAttr.needsUpdate = true
    },
  }
}

// Smoothly sculpted classical Greek Trireme galley hull (tapered bow & curved swan-neck stern — never a boxy cylinder!)
function createTriremeHullGeometry() {
  const segZ = 18
  const segU = 12
  const positions = []
  const indices = []
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ // 0 = stern (-8.4m), 1 = bow (+8.6m)
    const z = THREE.MathUtils.lerp(-8.4, 8.6, t)
    const beam = Math.sin(Math.pow(t, 0.86) * Math.PI) * 1.92
    const sheer = Math.pow(Math.abs(t - 0.52) * 2.0, 2.4) * 0.95 + (1 - t) * 0.35
    for (let iu = 0; iu <= segU; iu++) {
      const u = (iu / segU) * 2 - 1 // -1 = port gunwale, 0 = keel, +1 = starboard gunwale
      const x = Math.sin(u * Math.PI * 0.5) * beam
      const y = -0.35 + (1 - Math.cos(u * Math.PI * 0.5)) * 1.55 + sheer * (0.45 + 0.55 * Math.abs(u))
      positions.push(x, y, z)
      if (iz > 0 && iu > 0) {
        const d = iz * (segU + 1) + iu
        const a = d - (segU + 1) - 1
        indices.push(a, d - (segU + 1), d - 1, d - 1, d - (segU + 1), d)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Classical Greek Triremes (triple-bladed bronze ram, carved aphlaston stern plume, contoured planked deck,
// quarterdeck canopy, twin steering oars, taut rigging & convex hoplite shields) + double-ended Aegean kaiki skiffs!
export function createTriremes(group, mats, low, { sailing = null, moored = null, ride = null, light = 1 } = {}) {
  const hullGeo = createTriremeHullGeometry()

  // Contoured planked fighting deck fitted cleanly inside the trireme sheer curve
  const dSegZ = 18
  const deckPos = [], deckIdx = []
  for (let iz = 0; iz <= dSegZ; iz++) {
    const t = iz / dSegZ
    const z = THREE.MathUtils.lerp(-7.8, 7.9, t)
    const beam = Math.sin(Math.pow(t, 0.86) * Math.PI) * 1.72
    const sheer = Math.pow(Math.abs(t - 0.52) * 2.0, 2.4) * 0.72 + (1 - t) * 0.25
    const y = 1.18 + sheer
    for (let ix = 0; ix <= 4; ix++) {
      const u = (ix / 4) * 2 - 1
      deckPos.push(u * beam, y + (1 - u * u) * 0.08, z)
      if (iz > 0 && ix > 0) {
        const d = iz * 5 + ix
        deckIdx.push(d - 6, d - 1, d - 5, d - 1, d, d - 5)   // facing up
      }
    }
  }
  const deckGeo = new THREE.BufferGeometry()
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3))
  deckGeo.setIndex(deckIdx)
  deckGeo.computeVertexNormals()

  // Raised gunwale / outrigger rowing rails (parexeiresia) along port & starboard
  const makeRail = side => {
    const pts = []
    for (let i = 0; i <= 14; i++) {
      const t = i / 14
      const z = THREE.MathUtils.lerp(-7.9, 8.0, t)
      const beam = Math.sin(Math.pow(t, 0.86) * Math.PI) * 1.94
      const sheer = Math.pow(Math.abs(t - 0.52) * 2.0, 2.4) * 0.90 + (1 - t) * 0.34
      pts.push(new THREE.Vector3(side * beam, 1.32 + sheer, z))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.095, 6, false)
  }
  const railLGeo = makeRail(-1)
  const railRGeo = makeRail(1)

  // Graceful Greek Aphlaston (fanned curving swan-neck stern crest)
  const sternCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.35, -7.8),
    new THREE.Vector3(0, 2.55, -8.85),
    new THREE.Vector3(0, 3.85, -8.55),
    new THREE.Vector3(0, 4.45, -7.45),
  ])
  const sternPostGeo = new THREE.TubeGeometry(sternCurve, 14, 0.20, 7, false)
  const aphlastonRibGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 3.45, -8.65),
    new THREE.Vector3(0, 4.35, -8.35),
    new THREE.Vector3(0, 4.90, -7.20),
  ]), 10, 0.075, 6, false)

  // Triple-bladed cast-bronze Trireme Battering Ram (embolon) + bow forecastle stempost
  const ramBodyGeo = new THREE.BoxGeometry(0.62, 0.72, 2.85)
  const ramBladeGeo = new THREE.BoxGeometry(0.95, 0.14, 2.95)
  const bowPostGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.05, 8.2),
    new THREE.Vector3(0, 2.15, 8.85),
    new THREE.Vector3(0, 3.05, 8.65),
  ]), 10, 0.16, 7, false)
  const eyeBossGeo = new THREE.CylinderGeometry(0.32, 0.34, 0.08, 12)
  eyeBossGeo.rotateZ(Math.PI / 2)

  // Quarterdeck Captain's Sun-Canopy Pavilion
  const canopyPostGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.95, 6)
  const qArch = new THREE.Shape()
  qArch.moveTo(-1.12, 0)
  qArch.quadraticCurveTo(0, 0.44, 1.12, 0)
  qArch.lineTo(1.02, -0.10)
  qArch.quadraticCurveTo(0, 0.30, -1.02, -0.10)
  qArch.closePath()
  const canopyRoofGeo = new THREE.ExtrudeGeometry(qArch, { depth: 2.65, bevelEnabled: false, curveSegments: 8 })
  canopyRoofGeo.translate(0, 0, -1.325)

  // Twin Stern Steering Oars (Pedalia)
  const rudderShaftGeo = new THREE.CylinderGeometry(0.06, 0.07, 4.6, 6)
  const rudderBladeGeo = new THREE.BoxGeometry(0.06, 1.45, 0.48)

  // Billowing striped square sail + curved yardarm + lower boom + mast + stays
  const sailGeo = new THREE.PlaneGeometry(7.6, 6.4, 12, 10)
  const sPos = sailGeo.getAttribute('position')
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i), y = sPos.getY(i)
    const billow = Math.cos((x / 3.8) * (Math.PI * 0.5)) * Math.cos((y / 3.2) * (Math.PI * 0.48)) * 1.60
    sPos.setZ(i, billow + Math.sin(y * 1.4) * 0.03)
  }
  sailGeo.computeVertexNormals()

  const mastGeo = new THREE.CylinderGeometry(0.11, 0.17, 9.8, 8)
  const yardCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.2, -0.16, 0),
    new THREE.Vector3(0, 0.14, 0),
    new THREE.Vector3(4.2, -0.16, 0),
  ])
  const yardGeo = new THREE.TubeGeometry(yardCurve, 12, 0.075, 6, false)
  const boomGeo = new THREE.CylinderGeometry(0.055, 0.055, 7.6, 6)
  boomGeo.rotateZ(Math.PI / 2)
  const stayGeo = new THREE.CylinderGeometry(0.024, 0.024, 1, 5)

  const oarGeo = new THREE.CylinderGeometry(0.038, 0.058, 4.9, 5)
  oarGeo.rotateZ(Math.PI / 2)
  // Convex classical bronze Hoplite Aspis shield dome
  const shieldGeo = new THREE.SphereGeometry(0.46, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45)
  shieldGeo.rotateZ(-Math.PI / 2)

  const wakeGeo = new THREE.PlaneGeometry(6.6, 21.0)
  wakeGeo.rotateX(-Math.PI / 2)
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float taper = mix(0.24, 0.95, vUv.y);
        float edge = abs(vUv.x * 2.0 - 1.0);
        float vArms = exp(-pow((edge - taper * 0.72) * 7.5, 2.0));
        float center = exp(-edge * edge * 4.5) * 0.35;
        float fade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
        float a = clamp((vArms + center) * fade * 0.55, 0.0, 0.65);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.92, 0.96, 0.98) * ${light.toFixed(2)}, a);
      }
    `,
  })

  const hullMat = new THREE.MeshStandardMaterial({
    color: '#5a3a22',
    normalMap: mats?.barkPbr ? mats.barkPbr.normalMap : null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.86,
    side: THREE.DoubleSide,
  })
  const deckMat = new THREE.MeshStandardMaterial({ color: '#8f6742', roughness: 0.86 })
  // Planks with caulked seams, end joints and grain, in the ship's own metres.
  for (const [mat, across, along, wide] of [[hullMat, 'y', 'z', .21], [deckMat, 'x', 'z', .24]]) {
    mat.customProgramCacheKey = () => `planks${across}`
    mat.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWood;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = position;')
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vWood;
        float woodHash(vec2 p) { return fract(sin(dot(p, vec2(12.98, 78.23))) * 4375.85); }
        float woodNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(woodHash(i), woodHash(i + vec2(1, 0)), f.x), mix(woodHash(i + vec2(0, 1)), woodHash(i + 1.), f.x), f.y); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        float row = floor(vWood.${across} / ${wide}), inRow = fract(vWood.${across} / ${wide}), run = vWood.${along} / 2.6 + woodHash(vec2(row, 3.)), board = woodHash(vec2(row, floor(run)));
        float soft = fwidth(vWood.${across} / ${wide}), shown = 1. - smoothstep(.15, .6, soft);
        float seam = 1. - smoothstep(.03, .09 + soft, min(inRow, 1. - inRow)), butt = 1. - smoothstep(.004, .012 + fwidth(run), min(fract(run), 1. - fract(run)));
        float woodGrain = woodNoise(vec2(vWood.${along} * 1.6 + board * 40., vWood.${across} * 46.)) * .6 + woodNoise(vec2(vWood.${along} * 7., vWood.${across} * 120. + board * 9.)) * .4;
        diffuseColor.rgb *= mix(1., (.72 + board * .5) * (.72 + woodGrain * .56) * (1. - .72 * max(seam, butt)), shown);`)
    }
  }
  // Dim light means dusk, when polished bronze would flare like a lamp.
  const bronzeRamMat = new THREE.MeshStandardMaterial(light < 1 ? { color: '#8a6132', metalness: 0.7, roughness: 0.58 } : { color: '#d49e4e', metalness: 0.82, roughness: 0.34 })
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#bda37a', roughness: 0.94 })
  const eyePaint = document.createElement('canvas'); eyePaint.width = eyePaint.height = 128
  const brush = eyePaint.getContext('2d')
  for (const [r, colour] of [[64, '#3a1d12'], [57, '#efe4cc'], [31, '#23506b'], [17, '#0d0b0a']]) { brush.fillStyle = colour; brush.beginPath(); brush.arc(64, 64, r, 0, 7); brush.fill() }
  const eyeMap = new THREE.CanvasTexture(eyePaint); eyeMap.colorSpace = THREE.SRGBColorSpace; eyeMap.anisotropy = 4
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ map: eyeMap, roughness: 0.72 })
  eyeWhiteMat.addEventListener('dispose', () => eyeMap.dispose())
  const crimsonMat = new THREE.MeshStandardMaterial({ color: '#942820', roughness: 0.82, side: THREE.DoubleSide })

  const makeStay = (a, b) => {
    const dir = b.clone().sub(a)
    const mesh = new THREE.Mesh(stayGeo, ropeMat)
    mesh.scale.set(1, dir.length(), 1)
    mesh.position.copy(a).add(b).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    return mesh
  }

  const ships = []
  // Keep every sea patrol strictly in open deep Aegean water (north of z = -110), well clear of all headlands & coastal rocks!
  const routes = sailing ?? [
    { mode: 'channel', baseZ: -120, laneX: -2.2, speed: 4.8, scale: 1.05, sail: 0 },
    { mode: 'channel', baseZ: 36, laneX: 3.1, speed: -3.6, scale: 0.94, sail: 1 },
    { mode: 'sea', cx: -185, cz: -178, rx: 88, rz: 44, speed: 0.052, phase: 0.4, scale: 1.15, sail: 2 },
    { mode: 'sea', cx: 185, cz: -168, rx: 96, rz: 46, speed: -0.046, phase: 2.1, scale: 1.08, sail: 1 },
    { mode: 'sea', cx: 10, cz: -265, rx: 165, rz: 48, speed: 0.042, phase: 4.0, scale: 1.22, sail: 0 },
  ]
  const activeRoutes = low ? routes.slice(0, 3) : routes

  for (const [idx, r] of activeRoutes.entries()) {
    const ship = new THREE.Group()
    const hull = new THREE.Mesh(hullGeo, hullMat)
    hull.castShadow = !low
    hull.receiveShadow = true
    const deck = new THREE.Mesh(deckGeo, deckMat)
    deck.receiveShadow = true
    const railL = new THREE.Mesh(railLGeo, bronzeRamMat)
    const railR = new THREE.Mesh(railRGeo, bronzeRamMat)

    // Triple-bladed bronze ram (embolon) + bow forecastle stempost + painted apotropaic eyes
    const ramGroup = new THREE.Group()
    ramGroup.position.set(0, 0.42, 8.95)
    const ramCore = new THREE.Mesh(ramBodyGeo, bronzeRamMat)
    ramGroup.add(ramCore)
    for (const by of [-0.24, 0, 0.24]) {
      const blade = new THREE.Mesh(ramBladeGeo, bronzeRamMat)
      blade.position.set(0, by, 0.35)
      ramGroup.add(blade)
    }
    const bowPost = new THREE.Mesh(bowPostGeo, hullMat)
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeBossGeo, eyeWhiteMat)
      eye.position.set(side * 0.92, 1.38, 6.25)
      eye.rotation.y = side * -0.35
      ship.add(eye)
    }

    // Fanned Aphlaston sternpost ornament
    const stern = new THREE.Mesh(sternPostGeo, hullMat)
    for (const side of [-0.32, 0, 0.32]) {
      const rib = new THREE.Mesh(aphlastonRibGeo, bronzeRamMat)
      rib.position.x = side
      rib.rotation.z = side * -0.45
      ship.add(rib)
    }

    // Quarterdeck Captain's Canopy & Twin Stern Steering Oars
    const qGroup = new THREE.Group()
    qGroup.position.set(0, 1.48, -5.0)
    for (const px of [-0.95, 0.95]) {
      for (const pz of [-1.1, 1.1]) {
        const post = new THREE.Mesh(canopyPostGeo, hullMat)
        post.position.set(px, 0.95, pz)
        qGroup.add(post)
      }
    }
    const qRoof = new THREE.Mesh(canopyRoofGeo, crimsonMat)
    qRoof.position.y = 1.98
    qGroup.add(qRoof)
    ship.add(qGroup)

    for (const side of [-1, 1]) {
      const rudder = new THREE.Group()
      rudder.position.set(side * 1.12, 1.75, -6.55)
      rudder.rotation.set(0.68, side * -0.10, side * 0.14)
      const rShaft = new THREE.Mesh(rudderShaftGeo, hullMat)
      rShaft.position.y = -1.45
      const rBlade = new THREE.Mesh(rudderBladeGeo, bronzeRamMat)
      rBlade.position.y = -3.35
      rudder.add(rShaft, rBlade)
      ship.add(rudder)
    }

    // Tapered Mast, Curved Yardarm, Lower Boom, Billowing Striped Sail & Rigging Stays
    const mast = new THREE.Mesh(mastGeo, hullMat)
    mast.position.set(0, 5.4, 0.55)
    mast.castShadow = !low
    const yard = new THREE.Mesh(yardGeo, hullMat)
    yard.position.set(0, 8.85, 0.68)
    const boom = new THREE.Mesh(boomGeo, hullMat)
    boom.position.set(0, 2.55, 0.68)
    const sail = new THREE.Mesh(sailGeo, mats.sailMats[r.sail % 3])
    sail.position.set(0, 5.72, 0.78)
    sail.castShadow = !low

    const mastTop = new THREE.Vector3(0, 9.95, 0.55)
    ship.add(
      makeStay(mastTop, new THREE.Vector3(0, 2.85, 8.65)),
      makeStay(mastTop, new THREE.Vector3(0, 3.85, -7.85)),
      makeStay(mastTop, new THREE.Vector3(-1.88, 1.38, 0.2)),
      makeStay(mastTop, new THREE.Vector3(1.88, 1.38, 0.2)),
      makeStay(mastTop, new THREE.Vector3(-3.55, 8.80, 0.68)),
      makeStay(mastTop, new THREE.Vector3(3.55, 8.80, 0.68)),
    )

    const wake = new THREE.Mesh(wakeGeo, wakeMat)
    wake.position.set(0, 0.14, -15.5)
    wake.userData.skipGtao = true
    ship.add(hull, deck, railL, railR, ramGroup, bowPost, stern, mast, yard, boom, sail, wake)

    const oars = []
    for (const side of [-1, 1]) {
      for (let o = -3; o <= 3; o++) {
        const oar = new THREE.Mesh(oarGeo, hullMat)
        oar.position.set(side * 2.62, 0.52, o * 1.48)
        oar.rotation.z = side * -0.22
        ship.add(oar)
        oars.push({ oar, side, offset: o * 0.22 })

        if (o % 2 === 0) {
          const shield = new THREE.Mesh(shieldGeo, bronzeRamMat)
          shield.position.set(side * 1.72, 1.65, o * 1.55)
          if (side < 0) shield.rotation.y = Math.PI
          ship.add(shield)
        }
      }
    }
    ship.scale.setScalar(r.scale)
    group.add(ship)
    ships.push({ ...r, ship, oars, phase: r.phase ?? idx * 1.7 })
  }

  // Sculpted double-ended wooden Aegean fishing skiffs (kaiki) gently bobbing along the Mandraki waterfront quay!
  const kSegZ = 14, kSegU = 10
  const kPos = [], kIdx = []
  const kBeam = t => Math.sin(Math.pow(t, 0.90) * Math.PI) * 1.05
  const kSheer = t => Math.pow(Math.abs(t - 0.5) * 2, 2.2) * 0.68
  for (let iz = 0; iz <= kSegZ; iz++) {
    const t = iz / kSegZ
    const z = THREE.MathUtils.lerp(-3.4, 3.4, t)
    const beam = kBeam(t), sheer = kSheer(t)
    for (let iu = 0; iu <= kSegU; iu++) {
      const u = (iu / kSegU) * 2 - 1
      const ang = u * Math.PI * 0.5
      kPos.push(Math.sin(ang) * beam, -0.14 + (1 - Math.cos(ang)) * 0.72 + sheer, z)
      if (iz > 0 && iu > 0) {
        const d = iz * (kSegU + 1) + iu
        kIdx.push(d - (kSegU + 1) - 1, d - (kSegU + 1), d - 1, d - 1, d - (kSegU + 1), d)
      }
    }
  }
  const skiffHullGeo = new THREE.BufferGeometry()
  skiffHullGeo.setAttribute('position', new THREE.Float32BufferAttribute(kPos, 3))
  skiffHullGeo.setIndex(kIdx)
  skiffHullGeo.computeVertexNormals()

  const skiffDeckGeo = new THREE.BoxGeometry(1.32, 0.08, 4.4)
  const skiffBenchGeo = new THREE.BoxGeometry(1.52, 0.08, 0.30)
  const skiffStemGeo = new THREE.CylinderGeometry(0.055, 0.075, 1.35, 6)
  const skiffMastGeo = new THREE.CylinderGeometry(0.045, 0.065, 4.2, 6)
  const skiffSparGeo = new THREE.CylinderGeometry(0.038, 0.045, 5.2, 5)
  const skiffBlueMat = new THREE.MeshStandardMaterial({ color: '#1f5e8a', roughness: 0.78, side: THREE.DoubleSide })
  const skiffWhiteMat = new THREE.MeshStandardMaterial({ color: '#e6dcc8', roughness: 0.82, side: THREE.DoubleSide })
  const mooredSkiffs = []
  const berths = moored ?? Array.from({ length: 10 }, (_, i) => [-68 + i * 15.2, 73.2 + (i % 2) * 1.4]).filter(([x]) => Math.abs(x) >= 16)
  for (const [i, [sx, sz]] of (low ? berths.slice(0, 5) : berths).entries()) {
    const skiff = new THREE.Group()
    const body = new THREE.Mesh(skiffHullGeo, i % 3 === 0 ? skiffWhiteMat : (i % 3 === 1 ? skiffBlueMat : hullMat))
    body.castShadow = !low
    body.receiveShadow = true
    const floorBoard = new THREE.Mesh(skiffDeckGeo, deckMat)
    floorBoard.position.y = 0.24
    const stemBow = new THREE.Mesh(skiffStemGeo, deckMat)
    stemBow.position.set(0, 1.05, 3.25)
    stemBow.rotation.x = 0.22
    const stemStern = new THREE.Mesh(skiffStemGeo, deckMat)
    stemStern.position.set(0, 0.98, -3.25)
    stemStern.rotation.x = -0.20
    const mastPole = new THREE.Mesh(skiffMastGeo, hullMat)
    mastPole.position.set(0, 2.25, 0.45)
    const furledSpar = new THREE.Mesh(skiffSparGeo, mats.sailMats[i % 2])
    furledSpar.position.set(0.18, 0.88, -0.35)
    furledSpar.rotation.set(Math.PI / 2 - 0.14, 0, 0.08)
    skiff.add(body, floorBoard, stemBow, stemStern, mastPole, furledSpar)
    for (const bz of [-1.45, 0.0, 1.45]) {
      const bench = new THREE.Mesh(skiffBenchGeo, deckMat)
      bench.position.set(0, 0.56, bz)
      bench.scale.x = bz === 0 ? 1.08 : 0.82
      skiff.add(bench)
    }
    skiff.position.set(sx, 0.05, sz)
    skiff.rotation.y = (i % 3 - 1) * 0.16
    group.add(skiff)
    mooredSkiffs.push({ skiff, phase: i * 1.15 })
  }

  return {
    ships: ships.map(s => s.ship),
    update(clock) {
      for (const s of ships) {
        let x, z, heading
        if (s.mode === 'channel') {
          const span = 230
          const minZ = -175
          const raw = s.baseZ + clock * s.speed
          z = ((((raw - minZ) % span) + span) % span) + minZ
          x = s.laneX + Math.sin(z * 0.025) * 1.8
          heading = s.speed >= 0 ? 0 : Math.PI
        } else {
          const ang = s.phase + clock * s.speed
          x = s.cx + Math.cos(ang) * s.rx
          z = s.cz + Math.sin(ang) * s.rz
          const dx = -Math.sin(ang) * s.rx * s.speed
          const dz = Math.cos(ang) * s.rz * s.speed
          heading = Math.atan2(dx, dz)
        }
        s.ship.position.set(x, ride ? ride(x, z, clock) : Math.sin(clock * 1.8 + s.phase) * 0.16, z)
        s.ship.rotation.set(
          Math.sin(clock * 1.3 + s.phase) * 0.028,
          heading,
          Math.cos(clock * 1.6 + s.phase) * 0.042,
        )
        const stroke = Math.sin(clock * 3.1 + s.phase)
        for (const o of s.oars) {
          o.oar.rotation.y = stroke * 0.34 * o.side
          o.oar.rotation.z = o.side * (-0.22 + Math.cos(clock * 3.1 + s.phase) * 0.14)
        }
      }
      for (const m of mooredSkiffs) {
        m.skiff.position.y = 0.05 + Math.sin(clock * 1.7 + m.phase) * 0.10
        m.skiff.rotation.z = Math.cos(clock * 1.5 + m.phase) * 0.05
      }
    },
  }
}

// Soaring white Aegean seagulls gliding around Helios & harbor
export function createSeagulls(low) {
  const count = low ? 16 : 32
  const rand = seededRandom(61209)
  const verts = [
    0, 0, 0.32, -0.46, 0.05, 0.04, 0, 0, -0.32,
    -0.46, 0.05, 0.04, -0.96, 0.01, -0.16, 0, 0, -0.32,
    0, 0, 0.32, 0, 0, -0.32, 0.46, 0.05, 0.04,
    0.46, 0.05, 0.04, 0, 0, -0.32, 0.96, 0.01, -0.16,
  ]
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  const centers = new Float32Array(count * 3)
  const orbits = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    centers[i * 3] = (rand() - 0.5) * 140
    centers[i * 3 + 1] = 28 + rand() * 48
    centers[i * 3 + 2] = -25 + (rand() - 0.5) * 150
    orbits[i * 4] = 22 + rand() * 46
    orbits[i * 4 + 1] = (rand() > 0.5 ? 1 : -1) * (0.12 + rand() * 0.14)
    orbits[i * 4 + 2] = rand() * TAU
    orbits[i * 4 + 3] = 5.8 + rand() * 2.8
  }
  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3))
  geo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbits, 4))
  geo.instanceCount = count

  const mat = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, haze: { value: HAZE } },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 aCenter;
      attribute vec4 aOrbit;
      uniform float clock;
      varying float vFog;
      varying float vTip;
      void main() {
        float angle = aOrbit.z + clock * aOrbit.y;
        float glide = smoothstep(-0.15, 0.55, sin(clock * 0.6 + aOrbit.z * 3.0));
        vec3 local = position * 1.1;
        local.y += sin(clock * aOrbit.w + aOrbit.z * 7.0) * 0.36 * abs(position.x) * (0.25 + 0.75 * glide);
        float dir = aOrbit.y >= 0.0 ? 1.0 : -1.0;
        float heading = angle + dir * 1.5707963;
        float ch = cos(heading), sh = sin(heading);
        vec3 rot = vec3(local.x * ch + local.z * sh, local.y, -local.x * sh + local.z * ch);
        vec3 wp = aCenter + vec3(cos(angle) * aOrbit.x, sin(angle * 2.0 + aOrbit.z) * 2.8, sin(angle) * aOrbit.x) + rot;
        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vFog = smoothstep(200.0, 1200.0, length(mv.xyz)) * 0.6;
        vTip = abs(position.x);
      }
    `,
    fragmentShader: `
      uniform vec3 haze;
      varying float vFog;
      varying float vTip;
      void main() {
        vec3 col = mix(vec3(0.95, 0.92, 0.86), vec3(0.22, 0.25, 0.30), smoothstep(0.55, 0.95, vTip));
        gl_FragColor = vec4(mix(col, haze, vFog), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.userData.skipGtao = true
  mesh.name = 'Aegean seagulls'
  return mesh
}
