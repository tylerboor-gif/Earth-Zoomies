import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gizaNoise, gizaOpenGround, gizaTerrain } from './giza-layout.js'
import { datePalm, foliageMaterial, bladeTexture, palmFrondTexture, rock, scatter, setWind, tuft } from './flora.js'
import { randomFrom } from './masonry.js'

// Late-afternoon sun from the south-east: rakes across every course of the east faces.
export const GIZA_SUN = new THREE.Vector3(.40, .40, .82).normalize()
const SUN = GIZA_SUN
const HAZE = new THREE.Color().setRGB(.80, .70, .57)
const FOG_DENSITY = .00025
const TAU = Math.PI * 2
const NILE_WATER_Y = -3.4
const WAKE_NODES = 8

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function createReactiveNileMesh() {
  const geo = new THREE.PlaneGeometry(580, 2600, 96, 140)
  geo.rotateX(-Math.PI / 2)
  geo.translate(610, NILE_WATER_Y, 0)

  const wakeUniforms = Array.from({ length: WAKE_NODES }, () => new THREE.Vector4(0, -9999, 10, 0))
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      clock: { value: 0 },
      sun: { value: SUN },
      haze: { value: HAZE },
      uPilotPos: { value: new THREE.Vector3(0, 120, 0) },
      uPilotVel: { value: new THREE.Vector3(0, 0, 1) },
      uWake: { value: wakeUniforms },
    },
    vertexShader: `
      uniform float clock;
      uniform vec3 uPilotPos;
      uniform vec3 uPilotVel;
      uniform vec4 uWake[${WAKE_NODES}];
      varying vec3 vWorldPos;
      void main() {
        vec3 p = position;
        float w1 = sin(p.z * 0.11 - clock * 1.45 + p.x * 0.05) * 0.16;
        float w2 = cos(p.x * 0.16 + p.z * 0.09 - clock * 1.85) * 0.10;
        float downwash = 0.0;
        float hAbove = max(0.0, uPilotPos.y - ${NILE_WATER_Y.toFixed(1)});
        float prox = 1.0 - smoothstep(1.0, 46.0, hAbove);
        float speedNorm = clamp(uPilotVel.y / 140.0, 0.0, 1.0);
        float rPilot = length(p.xz - uPilotPos.xz);
        if (prox > 0.005 && rPilot < 90.0) {
          float bowlR = mix(8.5, 16.5, speedNorm) + hAbove * 0.25;
          float trough = -exp(-pow(rPilot / max(4.0, bowlR * 0.65), 2.0)) * (0.58 + speedNorm * 1.25);
          float rim = exp(-pow((rPilot - bowlR * 1.12) / max(3.5, bowlR * 0.45), 2.0)) * (0.44 + speedNorm * 1.05);
          float rings = sin(rPilot * 0.80 - clock * (7.5 + speedNorm * 5.0)) * exp(-rPilot / 26.0) * 0.24;
          downwash = (trough + rim + rings) * prox;
        }
        for (int i = 0; i < ${WAKE_NODES}; i++) {
          vec4 wk = uWake[i];
          if (wk.w > 0.01) {
            float dw = length(p.xz - wk.xy);
            float rad = max(4.0, wk.z);
            if (dw < rad * 2.6) {
              downwash += (-exp(-pow(dw / (rad * 0.52), 2.0)) * 0.72 + exp(-pow((dw - rad * 1.02) / (rad * 0.42), 2.0)) * 0.68) * wk.w;
            }
          }
        }
        p.y += w1 + w2 + downwash;
        vWorldPos = p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float clock;
      uniform vec3 sun, haze;
      uniform vec3 uPilotPos;
      uniform vec3 uPilotVel;
      uniform vec4 uWake[${WAKE_NODES}];
      varying vec3 vWorldPos;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.04 + vec2(11.7, 8.4);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        vec2 uvA = p * 0.14 + vec2(clock * 0.08, clock * 0.28);
        vec2 uvB = p * 0.34 + vec2(-clock * 0.14, clock * 0.36);
        float h0 = fbm(uvA) * 0.65 + fbm(uvB) * 0.35;
        float hx = fbm(uvA + vec2(0.08, 0.0)) * 0.65 + fbm(uvB + vec2(0.12, 0.0)) * 0.35;
        float hz = fbm(uvA + vec2(0.0, 0.08)) * 0.65 + fbm(uvB + vec2(0.0, 0.12)) * 0.35;

        vec2 wakeGrad = vec2(0.0);
        float pilotFoam = 0.0;
        float hAbove = max(0.0, uPilotPos.y - ${NILE_WATER_Y.toFixed(1)});
        float prox = 1.0 - smoothstep(1.0, 48.0, hAbove);
        float speedNorm = clamp(uPilotVel.y / 140.0, 0.0, 1.0);
        vec2 dp = p - uPilotPos.xz;
        float rPilot = length(dp);
        float fineSpray = fbm(p * 1.45 - vec2(clock * 0.55, clock * 0.65));
        float coarseSpray = fbm(p * 0.52 + vec2(clock * 0.38, clock * 0.42));

        if (prox > 0.005 && rPilot < 90.0) {
          vec2 dirOut = dp / max(0.05, rPilot);
          float ringR = mix(7.5, 15.5, speedNorm) + hAbove * 0.24;
          float ripple = cos(rPilot * 1.15 - clock * (8.5 + speedNorm * 6.5) + coarseSpray * 2.2) * exp(-rPilot / 26.0) * prox;
          wakeGrad += dirOut * ripple * (0.42 + speedNorm * 0.36);
          float blast = exp(-pow((rPilot - ringR * 0.85) / max(3.0, ringR * 0.42), 2.0)) * 0.84
                      + exp(-pow(rPilot / max(3.5, ringR * 0.55), 2.0)) * (0.36 + speedNorm * 0.50);
          pilotFoam += blast * smoothstep(0.26, 0.76, fineSpray * 0.65 + coarseSpray * 0.55) * prox;
        }
        for (int i = 0; i < ${WAKE_NODES}; i++) {
          vec4 wk = uWake[i];
          if (wk.w > 0.01) {
            vec2 dv = p - wk.xy;
            float dw = length(dv);
            float rad = max(4.0, wk.z);
            if (dw < rad * 2.4) {
              vec2 dirW = dv / max(0.05, dw);
              float edge = exp(-pow((dw - rad * 0.90) / (rad * 0.34), 2.0));
              float core = exp(-pow(dw / (rad * 0.66), 2.0));
              wakeGrad += dirW * (edge - core * 0.42) * wk.w * 0.52;
              pilotFoam += (edge * 0.92 + core * 0.44) * smoothstep(0.24, 0.76, fineSpray * 0.62 + coarseSpray * 0.58) * wk.w;
            }
          }
        }

        vec3 normal = normalize(vec3((h0 - hx) * 1.75 + wakeGrad.x, 1.0, (h0 - hz) * 1.75 + wakeGrad.y));
        vec3 view = normalize(cameraPosition - vWorldPos);
        vec3 refl = reflect(-view, normal);

        float ndotv = max(0.0, dot(view, normal));
        float fresnel = 0.04 + 0.78 * pow(1.0 - ndotv, 4.2);
        float glint = pow(max(dot(refl, sun), 0.0), 68.0);
        float sparkle = pow(max(dot(refl, sun), 0.0), 380.0);

        float quayDist = max(0.0, p.x - 362.0);
        float shallow = 1.0 - smoothstep(0.0, 22.0, quayDist);
        vec3 deepNile = vec3(0.020, 0.052, 0.060);
        vec3 shallowNile = vec3(0.075, 0.110, 0.075);
        vec3 waterCol = mix(deepNile, shallowNile, shallow * 0.75 + h0 * 0.14);

        float quayFoam = (1.0 - smoothstep(0.0, 2.8, quayDist)) * smoothstep(0.38, 0.74, fineSpray * 0.65 + coarseSpray * 0.45);
        waterCol *= 1.0 - (1.0 - smoothstep(0.0, 2.2, quayDist)) * 0.34;

        vec3 skyRefl = mix(vec3(0.62, 0.64, 0.66), vec3(0.12, 0.23, 0.44), clamp(refl.y * 1.6, 0.0, 1.0));
        vec3 col = mix(waterCol, skyRefl, fresnel);
        col += glint * vec3(1.0, 0.72, 0.34) * 1.4 + sparkle * vec3(2.4, 1.9, 1.2);
        col = mix(col, vec3(0.95, 0.94, 0.90), clamp(max(quayFoam * 0.72, pilotFoam * 0.90), 0.0, 0.90));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Ancient Nile River Harbor'
  return mesh
}

function createNileSpray(low) {
  const count = low ? 45 : 110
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
    vertexShader: `
      attribute float aLife;
      attribute float aSize;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * (0.65 + aLife * 1.4) * 140.0) / max(1.0, -mv.z), 0.0, 52.0);
      }
    `,
    fragmentShader: `
      varying float vLife;
      void main() {
        if (vLife >= 0.99) discard;
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = exp(-d * d * 9.5) * (1.0 - smoothstep(0.28, 0.50, d));
        float fade = smoothstep(0.0, 0.14, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
        vec3 col = mix(vec3(0.98, 0.96, 0.90), vec3(0.86, 0.90, 0.88), vLife);
        float a = soft * fade * 0.52;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = 4
  points.userData.skipGtao = true
  let cursor = 0
  let spawnAccum = 0

  return {
    points,
    update(dt, pilot) {
      for (let i = 0; i < count; i++) {
        if (lives[i] >= 1) continue
        lives[i] = Math.min(1, lives[i] + dt * 1.05)
        if (lives[i] >= 1) {
          positions[i * 3 + 1] = -999
          continue
        }
        velocities[i * 3 + 1] -= 9.5 * dt
        positions[i * 3] += velocities[i * 3] * dt
        positions[i * 3 + 1] = Math.max(NILE_WATER_Y + 0.15, positions[i * 3 + 1] + velocities[i * 3 + 1] * dt)
        positions[i * 3 + 2] += velocities[i * 3 + 2] * dt
      }
      if (pilot && pilot.x > 362 && pilot.x < 785) {
        const hAbove = pilot.y - NILE_WATER_Y
        if (hAbove > -2 && hAbove < 38) {
          const prox = 1 - THREE.MathUtils.smoothstep(hAbove, 2, 38)
          const spd = Math.min(260, pilot.speed || 0)
          const spdFactor = Math.min(1, spd / 90)
          spawnAccum += dt * (20 + spdFactor * 88) * prox
          const toSpawn = Math.min(10, Math.floor(spawnAccum))
          spawnAccum -= toSpawn
          const hSpd = Math.hypot(pilot.vx || 0, pilot.vz || 0)
          const dirX = hSpd > 0.5 ? pilot.vx / hSpd : 0
          const dirZ = hSpd > 0.5 ? pilot.vz / hSpd : 1
          const perpX = -dirZ, perpZ = dirX
          for (let s = 0; s < toSpawn; s++) {
            const idx = cursor
            cursor = (cursor + 1) % count
            const ang = Math.random() * TAU
            const side = Math.random() < 0.5 ? -1 : 1
            const ringR = (3.0 + Math.random() * 6.5) * (0.7 + hAbove * 0.02)
            positions[idx * 3] = pilot.x + (spdFactor > 0.25 ? perpX * side * ringR * 0.72 - dirX * 3 : Math.cos(ang) * ringR)
            positions[idx * 3 + 1] = NILE_WATER_Y + 0.25 + Math.random() * 0.55
            positions[idx * 3 + 2] = pilot.z + (spdFactor > 0.25 ? perpZ * side * ringR * 0.72 - dirZ * 3 : Math.sin(ang) * ringR)
            const out = (5.0 + Math.random() * 8.0) * (0.65 + spdFactor * 1.1) * prox
            velocities[idx * 3] = spdFactor > 0.25 ? perpX * side * out - dirX * (4 + spdFactor * 12) : Math.cos(ang) * out
            velocities[idx * 3 + 1] = (4.0 + Math.random() * 6.0) * (0.6 + spdFactor * 1.0) * prox
            velocities[idx * 3 + 2] = spdFactor > 0.25 ? perpZ * side * out - dirZ * (4 + spdFactor * 12) : Math.sin(ang) * out
            lives[idx] = 0.01
            sizes[idx] = (1.5 + Math.random() * 2.1) * (0.75 + spdFactor * 0.8)
          }
        }
      }
      geo.attributes.position.needsUpdate = true
      geo.attributes.aLife.needsUpdate = true
      geo.attributes.aSize.needsUpdate = true
    },
  }
}

function createNileBarques(group, mats, low) {
  // 1. Sleek Khufu-inspired curved cedar hull (with UVs for wood grain & subtle strake ridges)
  const segZ = 24, segU = 14
  const hullPos = [], hullUv = [], hullIdx = []
  const hullBeamAt = t => Math.sin(Math.pow(t, 0.90) * Math.PI) * 2.25
  const hullSheerAt = t => Math.pow(Math.abs(t - 0.5) * 2, 2.35) * 2.35
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ
    const z = THREE.MathUtils.lerp(-10.2, 10.2, t)
    const beam = hullBeamAt(t)
    const sheer = hullSheerAt(t)
    for (let iu = 0; iu <= segU; iu++) {
      const u = (iu / segU) * 2 - 1
      const ang = u * Math.PI * 0.5
      // Subtle lapstrake hull plank rib modulation
      const strake = 1 + Math.sin(Math.abs(u) * Math.PI * 6) * 0.018
      const x = Math.sin(ang) * beam * strake
      const y = -0.35 + (1 - Math.cos(ang)) * 1.48 + sheer
      hullPos.push(x, y, z)
      hullUv.push(t * 4.0, (iu / segU) * 2.0)
      if (iz > 0 && iu > 0) {
        const d = iz * (segU + 1) + iu
        const a = d - (segU + 1) - 1
        hullIdx.push(a, d - (segU + 1), d - 1, d - 1, d - (segU + 1), d)
      }
    }
  }
  const hullGeo = new THREE.BufferGeometry()
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3))
  hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hullUv, 2))
  hullGeo.setIndex(hullIdx)
  hullGeo.computeVertexNormals()

  // 2. Recessed interior planked cedar deck fitted snugly inside the hull waist
  const deckPos = [], deckUv = [], deckIdx = []
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ
    const z = THREE.MathUtils.lerp(-9.6, 9.6, t)
    const beam = hullBeamAt(t) * 0.91
    const y = 0.88 + hullSheerAt(t) * 0.92
    for (let ix = 0; ix <= 4; ix++) {
      const u = (ix / 4) * 2 - 1
      const camber = (1 - u * u) * 0.09
      deckPos.push(u * beam, y + camber, z)
      deckUv.push(u * 2.5, t * 7.5)
      if (iz > 0 && ix > 0) {
        const d = iz * 5 + ix
        const a = d - 6
        deckIdx.push(a, d - 5, d - 1, d - 1, d - 5, d)
      }
    }
  }
  const deckGeo = new THREE.BufferGeometry()
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3))
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2))
  deckGeo.setIndex(deckIdx)
  deckGeo.computeVertexNormals()

  // 3. Raised Port & Starboard Gunwale Coaming Rails
  const makeGunwale = side => {
    const pts = []
    for (let i = 0; i <= 16; i++) {
      const t = i / 16
      const z = THREE.MathUtils.lerp(-10.1, 10.1, t)
      const x = side * hullBeamAt(t) * 0.98
      const y = 1.15 + hullSheerAt(t)
      pts.push(new THREE.Vector3(x, y, z))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.11, 6, false)
  }
  const gunwaleLGeo = makeGunwale(-1)
  const gunwaleRGeo = makeGunwale(1)

  // 4. Sculpted Inward-Curling Papyrus Stemposts & Carved Lotus-Blossom Finials (authentic Old Kingdom solar barque!)
  const makeStemPost = dir => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 3.20, dir * 9.85),
      new THREE.Vector3(0, 4.15, dir * 10.95),
      new THREE.Vector3(0, 5.15, dir * 11.15),
      new THREE.Vector3(0, 5.75, dir * 10.45),
      new THREE.Vector3(0, 5.50, dir * 9.82),
    ])
    return new THREE.TubeGeometry(curve, 16, 0.16, 8, false)
  }
  const prowPostGeo = makeStemPost(1)
  const sternPostGeo = makeStemPost(-1)

  // Carved Lotus Calyx Blossom Bell capping the curling papyrus stempost
  const lotusPts = [
    new THREE.Vector2(0.01, 0.00),
    new THREE.Vector2(0.16, 0.08),
    new THREE.Vector2(0.14, 0.24),
    new THREE.Vector2(0.32, 0.44),
    new THREE.Vector2(0.46, 0.72),
    new THREE.Vector2(0.38, 0.88),
    new THREE.Vector2(0.18, 0.96),
    new THREE.Vector2(0.01, 0.92),
  ]
  const lotusGeo = new THREE.LatheGeometry(lotusPts, 10)
  const lotusCollarGeo = new THREE.TorusGeometry(0.19, 0.055, 6, 12)
  lotusCollarGeo.rotateX(Math.PI / 2)

  // 5. Open Colonnaded Royal Sun-Pavilion (replaces the primitive red box!)
  const daisGeo = new THREE.BoxGeometry(2.45, 0.24, 3.85)
  const pavColGeo = new THREE.CylinderGeometry(0.075, 0.095, 2.25, 8)
  const pavCapGeo = new THREE.CylinderGeometry(0.19, 0.09, 0.28, 8)
  // Gracefully curved Egyptian cavetto arched canopy roof
  const archShape = new THREE.Shape()
  archShape.moveTo(-1.38, 0)
  archShape.quadraticCurveTo(0, 0.56, 1.38, 0)
  archShape.lineTo(1.26, -0.14)
  archShape.quadraticCurveTo(0, 0.36, -1.26, -0.14)
  archShape.closePath()
  const pavRoofGeo = new THREE.ExtrudeGeometry(archShape, { depth: 4.15, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 })
  pavRoofGeo.translate(0, 0, -2.075)
  const pavCorniceGeo = new THREE.BoxGeometry(2.82, 0.14, 4.24)
  const curtainSideGeo = new THREE.PlaneGeometry(2.1, 2.05, 6, 4)
  {
    const cp = curtainSideGeo.getAttribute('position')
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i), y = cp.getY(i)
      cp.setZ(i, Math.sin(x * 5.2) * 0.06 + (1 - (y + 1.02) / 2.05) * 0.05)
    }
    curtainSideGeo.computeVertexNormals()
  }
  const curtainBackGeo = new THREE.PlaneGeometry(2.15, 2.05, 6, 4)
  const shrineSeatGeo = new THREE.BoxGeometry(1.15, 0.92, 1.35)

  // 6. Twin Stern Steering Oars on Stanchions + Sculpted Leaf Blades
  const stanchionGeo = new THREE.CylinderGeometry(0.08, 0.10, 2.55, 7)
  const oarShaftGeo = new THREE.CylinderGeometry(0.065, 0.075, 6.2, 7)
  const bladeShape = new THREE.Shape()
  bladeShape.moveTo(0, 0)
  bladeShape.quadraticCurveTo(0.42, 0.55, 0.34, 1.45)
  bladeShape.quadraticCurveTo(0.18, 2.05, 0, 2.25)
  bladeShape.quadraticCurveTo(-0.18, 2.05, -0.34, 1.45)
  bladeShape.quadraticCurveTo(-0.42, 0.55, 0, 0)
  const oarBladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.05, bevelEnabled: false })
  oarBladeGeo.translate(0, -2.25, -0.025)

  // 7. Deck Cross-Thwarts, Terracotta Cargo Amphorae & Linen Bales
  const thwartGeo = new THREE.BoxGeometry(1, 0.14, 0.36)
  const amphoraPts = [
    new THREE.Vector2(0.02, 0.0),
    new THREE.Vector2(0.12, 0.12),
    new THREE.Vector2(0.28, 0.52),
    new THREE.Vector2(0.26, 0.84),
    new THREE.Vector2(0.10, 1.05),
    new THREE.Vector2(0.13, 1.18),
    new THREE.Vector2(0.09, 1.18),
  ]
  const amphoraGeo = new THREE.LatheGeometry(amphoraPts, 10)
  const baleGeo = new THREE.BoxGeometry(0.92, 0.54, 0.68)

  // 8. Tapered Cedar Mast, Curved Upper Yardarm, Lower Boom, Billowing Sail & Taut Rope Stays
  const mastGeo = new THREE.CylinderGeometry(0.10, 0.17, 10.6, 8)
  const mastCollarGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.45, 8)
  const yardCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.1, -0.18, 0),
    new THREE.Vector3(-1.9, 0.08, 0),
    new THREE.Vector3(0, 0.15, 0),
    new THREE.Vector3(1.9, 0.08, 0),
    new THREE.Vector3(4.1, -0.18, 0),
  ])
  const yardGeo = new THREE.TubeGeometry(yardCurve, 14, 0.075, 6, false)
  const boomGeo = new THREE.CylinderGeometry(0.058, 0.058, 7.3, 6)
  boomGeo.rotateZ(Math.PI / 2)

  const sailGeo = new THREE.PlaneGeometry(7.2, 6.2, 12, 10)
  const sPos = sailGeo.getAttribute('position')
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i), y = sPos.getY(i)
    const u = x / 3.6, v = y / 3.1
    const billow = Math.cos(u * Math.PI * 0.5) * Math.cos(v * Math.PI * 0.48) * 1.52
    // Subtle stitched horizontal sail panel seams
    const panel = Math.sin(v * Math.PI * 3.0) * 0.03
    sPos.setZ(i, billow + panel)
  }
  sailGeo.computeVertexNormals()

  const ropeMat = new THREE.MeshStandardMaterial({ color: '#bda277', roughness: 0.94, metalness: 0.0 })
  const deckMat = new THREE.MeshStandardMaterial({ color: '#9c7348', normalMap: mats.cedarWood.normalMap, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.88 })
  const canopyTrimMat = new THREE.MeshStandardMaterial({ color: '#8f261b', roughness: 0.84, side: THREE.DoubleSide })
  const canopyRoofMat = new THREE.MeshStandardMaterial({ color: '#d8b780', roughness: 0.78 })
  const lapisTrimMat = mats.lapisAccent || new THREE.MeshStandardMaterial({ color: '#264f72', roughness: 0.62 })
  const hullMat = mats.cedarWood

  const makeRope = (a, b, r = 0.028) => {
    const dir = b.clone().sub(a)
    const len = dir.length()
    const geo = new THREE.CylinderGeometry(r, r, len, 5)
    const mesh = new THREE.Mesh(geo, ropeMat)
    mesh.position.copy(a).add(b).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    return mesh
  }

  // Animated translucent V-wake foam trailing behind each sailing barque
  const wakeGeo = new THREE.PlaneGeometry(9.5, 19.0, 1, 1)
  wakeGeo.rotateX(-Math.PI / 2)
  const wakeClock = { value: 0 }
  const wakeMat = new THREE.ShaderMaterial({
    uniforms: { uClock: wakeClock },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uClock;
      varying vec2 vUv;
      void main() {
        // vUv.y = 1 at stern, 0 far behind
        float along = 1.0 - vUv.y;
        float spread = mix(0.11, 0.48, along);
        float dx = abs(vUv.x - 0.5);
        float edge = exp(-pow((dx - spread) * 16.0, 2.0));
        float centerFoam = exp(-pow(dx * 9.5, 2.0)) * (1.0 - along) * 0.45;
        float ripple = 0.55 + 0.45 * sin(along * 26.0 - uClock * 5.2 + dx * 12.0);
        float fade = smoothstep(0.0, 0.14, along) * (1.0 - smoothstep(0.28, 1.0, along));
        float alpha = clamp((edge * 0.62 + centerFoam) * ripple * fade, 0.0, 0.52);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(0.92, 0.96, 0.98, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const lanes = [
    { x: 405, baseZ: -160, speed: 4.5, scale: 1.15, sail: 0 },
    { x: 448, baseZ: 90, speed: -3.8, scale: 1.02, sail: 1 },
    { x: 515, baseZ: -40, speed: 5.2, scale: 1.24, sail: 2 },
    { x: 590, baseZ: 180, speed: -4.2, scale: 0.98, sail: 0 },
    { x: 655, baseZ: -210, speed: 3.6, scale: 1.10, sail: 1 },
  ]
  const boats = []
  for (const [i, l] of (low ? lanes.slice(0, 3) : lanes).entries()) {
    const boat = new THREE.Group()

    const hull = new THREE.Mesh(hullGeo, hullMat)
    hull.castShadow = !low
    hull.receiveShadow = true
    const deck = new THREE.Mesh(deckGeo, deckMat)
    deck.receiveShadow = true
    const gunwaleL = new THREE.Mesh(gunwaleLGeo, mats.electrumGold)
    const gunwaleR = new THREE.Mesh(gunwaleRGeo, mats.electrumGold)
    boat.add(hull, deck, gunwaleL, gunwaleR)

    // Cross-thwart deck benches along waist
    for (const tz of [-5.8, -0.4, 3.2, 5.4]) {
      const tNorm = (tz + 10.2) / 20.4
      const tw = Math.max(0.9, hullBeamAt(tNorm) * 1.76)
      const ty = 1.04 + hullSheerAt(tNorm) * 0.92
      const thwart = new THREE.Mesh(thwartGeo, hullMat)
      thwart.scale.set(tw, 1, 1)
      thwart.position.set(0, ty, tz)
      boat.add(thwart)
    }

    // Carved Inward-Curling Papyrus Stemposts & Gilded Lotus Finials
    const prowPost = new THREE.Mesh(prowPostGeo, hullMat)
    const sternPost = new THREE.Mesh(sternPostGeo, hullMat)
    prowPost.castShadow = !low
    sternPost.castShadow = !low
    boat.add(prowPost, sternPost)

    for (const dir of [1, -1]) {
      const lotus = new THREE.Mesh(lotusGeo, mats.electrumGold)
      lotus.position.set(0, 5.52, dir * 9.84)
      lotus.rotation.x = dir * -2.25
      const collar = new THREE.Mesh(lotusCollarGeo, lapisTrimMat)
      collar.position.set(0, 5.62, dir * 10.05)
      collar.rotation.x = dir * -1.45
      boat.add(lotus, collar)
    }

    // Open Colonnaded Royal Sun-Pavilion Canopy
    const pavGroup = new THREE.Group()
    pavGroup.position.set(0, 1.06, -2.85)
    const dais = new THREE.Mesh(daisGeo, deckMat)
    dais.position.y = 0.12
    pavGroup.add(dais)
    for (const cx of [-1.06, 1.06]) {
      for (const cz of [-1.62, 1.62]) {
        const col = new THREE.Mesh(pavColGeo, hullMat)
        col.position.set(cx, 1.32, cz)
        col.castShadow = !low
        const cap = new THREE.Mesh(pavCapGeo, mats.electrumGold)
        cap.position.set(cx, 2.42, cz)
        pavGroup.add(col, cap)
      }
    }
    const roof = new THREE.Mesh(pavRoofGeo, canopyRoofMat)
    roof.position.y = 2.66
    roof.castShadow = !low
    const cornice = new THREE.Mesh(pavCorniceGeo, mats.electrumGold)
    cornice.position.y = 2.58
    const shrine = new THREE.Mesh(shrineSeatGeo, mats.electrumGold)
    shrine.position.set(0, 0.70, -0.45)
    pavGroup.add(roof, cornice, shrine)

    // Crimson & gold draped side & rear curtains leaving the front portal open
    const cLeft = new THREE.Mesh(curtainSideGeo, canopyTrimMat)
    cLeft.position.set(-1.12, 1.42, -0.68)
    cLeft.rotation.y = Math.PI / 2
    const cRight = new THREE.Mesh(curtainSideGeo, canopyTrimMat)
    cRight.position.set(1.12, 1.42, -0.68)
    cRight.rotation.y = -Math.PI / 2
    const cBack = new THREE.Mesh(curtainBackGeo, canopyTrimMat)
    cBack.position.set(0, 1.42, -1.72)
    pavGroup.add(cLeft, cRight, cBack)
    boat.add(pavGroup)

    // Twin Stern Steering Oars on Cedar Stanchions
    for (const side of [-1, 1]) {
      const stanchion = new THREE.Mesh(stanchionGeo, hullMat)
      stanchion.position.set(side * 1.18, 2.45, -6.75)
      boat.add(stanchion)

      const oarGroup = new THREE.Group()
      oarGroup.position.set(side * 1.24, 3.35, -6.78)
      oarGroup.rotation.set(0.76, side * -0.10, side * 0.16)
      const shaft = new THREE.Mesh(oarShaftGeo, hullMat)
      shaft.position.y = -1.75
      const blade = new THREE.Mesh(oarBladeGeo, lapisTrimMat)
      blade.position.y = -3.85
      const bladeBand = new THREE.Mesh(lotusCollarGeo, mats.electrumGold)
      bladeBand.scale.setScalar(0.65)
      bladeBand.position.y = -3.85
      oarGroup.add(shaft, blade, bladeBand)
      boat.add(oarGroup)
    }

    // Forward Deck Cargo: Terracotta Amphorae & Tied Linen Bales
    for (const [ax, az] of [[-0.72, 4.15], [-0.42, 4.55], [0.68, 4.35]]) {
      const jar = new THREE.Mesh(amphoraGeo, mats.terracottaMat)
      jar.position.set(ax, 1.12, az)
      boat.add(jar)
    }
    const bale = new THREE.Mesh(baleGeo, mats.awningMat)
    bale.position.set(0.42, 1.38, 3.65)
    bale.rotation.y = 0.25
    boat.add(bale)

    // Tapered Mast, Curved Upper Yardarm, Lower Boom, Billowing Linen Sail & Rigging Stays
    const mast = new THREE.Mesh(mastGeo, hullMat)
    mast.position.set(0, 6.0, 1.35)
    mast.castShadow = !low
    const collar = new THREE.Mesh(mastCollarGeo, mats.electrumGold)
    collar.position.set(0, 1.18, 1.35)
    const yard = new THREE.Mesh(yardGeo, hullMat)
    yard.position.set(0, 9.35, 1.48)
    const boom = new THREE.Mesh(boomGeo, hullMat)
    boom.position.set(0, 2.85, 1.48)
    const sail = new THREE.Mesh(sailGeo, mats.sailMats[l.sail % 3])
    sail.position.set(0, 6.12, 1.56)
    sail.castShadow = !low
    boat.add(mast, collar, yard, boom, sail)

    // Taut Hemp Rigging Lines (forestay, backstay, shrouds & yardarm lifts)
    const mastHead = new THREE.Vector3(0, 10.95, 1.35)
    boat.add(
      makeRope(mastHead, new THREE.Vector3(0, 3.65, 10.1), 0.032),
      makeRope(mastHead, new THREE.Vector3(0, 3.45, -9.6), 0.030),
      makeRope(mastHead, new THREE.Vector3(-2.12, 1.32, 0.9), 0.026),
      makeRope(mastHead, new THREE.Vector3(2.12, 1.32, 0.9), 0.026),
      makeRope(mastHead, new THREE.Vector3(-3.35, 9.30, 1.48), 0.022),
      makeRope(mastHead, new THREE.Vector3(3.35, 9.30, 1.48), 0.022),
    )

    // Trailing Translucent Water V-Wake Foam
    const wake = new THREE.Mesh(wakeGeo, wakeMat)
    wake.position.set(0, 0.06, -18.5)
    wake.userData.skipGtao = true
    wake.renderOrder = 2
    boat.add(wake)

    boat.scale.setScalar(l.scale)
    group.add(boat)
    boats.push({ ...l, boat, phase: i * 1.4 })
  }

  return {
    update(clock) {
      wakeClock.value = clock
      for (const b of boats) {
        const span = 620
        const minZ = -310
        const z = ((((b.baseZ + clock * b.speed) - minZ) % span) + span) % span + minZ
        const x = b.x + Math.sin(z * 0.018 + b.phase) * 5.0
        b.boat.position.set(x, NILE_WATER_Y + Math.sin(clock * 1.7 + b.phase) * 0.12, z)
        b.boat.rotation.set(
          Math.sin(clock * 1.2 + b.phase) * 0.018,
          b.speed >= 0 ? 0 : Math.PI,
          Math.cos(clock * 1.5 + b.phase) * 0.032,
        )
      }
    },
  }
}

function createAmphoraGeometry() {
  const pts = [
    [0.08, 0.0], [0.22, 0.18], [0.36, 0.52], [0.34, 0.82],
    [0.18, 1.04], [0.15, 1.24], [0.22, 1.32], [0.14, 1.30],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const geo = new THREE.LatheGeometry(pts, 12)
  geo.computeVertexNormals()
  return geo
}

function createDesertFalcons(low) {
  const count = low ? 14 : 26
  const rand = seededRandom(83412)
  const verts = [
    0, 0, 0.34, -0.52, 0.05, 0.04, 0, 0, -0.34,
    -0.52, 0.05, 0.04, -1.08, 0.01, -0.18, 0, 0, -0.34,
    0, 0, 0.34, 0, 0, -0.34, 0.52, 0.05, 0.04,
    0.52, 0.05, 0.04, 0, 0, -0.34, 1.08, 0.01, -0.18,
  ]
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  const centers = new Float32Array(count * 3)
  const orbits = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    centers[i * 3] = 45 + (rand() - 0.5) * 240
    centers[i * 3 + 1] = 85 + rand() * 80
    centers[i * 3 + 2] = 20 + (rand() - 0.5) * 200
    orbits[i * 4] = 36 + rand() * 68
    orbits[i * 4 + 1] = (rand() > 0.5 ? 1 : -1) * (0.10 + rand() * 0.12)
    orbits[i * 4 + 2] = rand() * TAU
    orbits[i * 4 + 3] = 5.2 + rand() * 2.4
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
      void main() {
        float angle = aOrbit.z + clock * aOrbit.y;
        float glide = smoothstep(-0.2, 0.6, sin(clock * 0.55 + aOrbit.z * 2.5));
        vec3 local = position * 1.25;
        local.y += sin(clock * aOrbit.w + aOrbit.z * 6.0) * 0.34 * abs(position.x) * (0.2 + 0.8 * glide);
        float dir = aOrbit.y >= 0.0 ? 1.0 : -1.0;
        float heading = angle + dir * 1.5707963;
        float ch = cos(heading), sh = sin(heading);
        vec3 rot = vec3(local.x * ch + local.z * sh, local.y, -local.x * sh + local.z * ch);
        vec3 wp = aCenter + vec3(cos(angle) * aOrbit.x, sin(angle * 2.0 + aOrbit.z) * 3.5, sin(angle) * aOrbit.x) + rot;
        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz) * ${FOG_DENSITY};
        vFog = 1.0 - exp(-d * d);
      }
    `,
    fragmentShader: `
      uniform vec3 haze;
      varying float vFog;
      void main() {
        vec3 col = vec3(0.24, 0.18, 0.12);
        gl_FragColor = vec4(mix(col, haze, vFog), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.userData.skipGtao = true
  mesh.name = 'Saharan desert falcons'
  return mesh
}

function createTerrain(material) {
  const axis = () => {
    const at = []
    for (let a = -2600; a < -640; a += 56) at.push(a)
    for (let a = -640; a < 640; a += 5) at.push(a)
    for (let a = 640; a <= 2600; a += 56) at.push(a)
    return at
  }
  const xs = axis(), zs = axis(), w = xs.length
  const position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col
    const y = gizaTerrain(x, z)
    position.set([x, y - (y > -1.4 && y < .4 && x < 356 ? .06 : 0), z], i * 3)
    const open = gizaOpenGround(x, z)
    const plateau = (1 - open) * (.25 + .75 * gizaNoise(x / 55, z / 55)) + Math.max(0, gizaNoise(x / 90 + 4, z / 90) - .62) * 1.4
    const river = x > 268 && x < 360 ? THREE.MathUtils.smoothstep(x, 268, 312) * (z > -80 && z < 180 ? .55 : 1) : x > 770 ? 1 - THREE.MathUtils.smoothstep(x, 1500, 2000) : 0
    color.set([1, Math.min(1, plateau) * (1 - river), river], i * 3)
    if (row && col) index.push(i - w - 1, i - 1, i - w, i - 1, i, i - w)
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3))
  g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material)
  mesh.receiveShadow = true
  mesh.name = 'Giza plateau, dunes and floodplain'
  return mesh
}

// Flat-roofed mudbrick houses: parapets, stairs to the roof, deep-set doors, roof beams.
function houseKit(seed) {
  const r = randomFrom(seed), walls = [], dark = [], wood = []
  const box = (list, w, h, d, x, y, z, lean = 0) => {
    const g = new THREE.BoxGeometry(w, h, d, 1, 3, 1), p = g.attributes.position
    if (lean) for (let i = 0; i < p.count; i++) { const k = 1 - lean * (p.getY(i) / h + .5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) }
    g.translate(x, y + h / 2, z); g.computeVertexNormals(); list.push(g)
  }
  const room = (x, z, w, d, h, base = 0) => {
    box(walls, w, h, d, x, base, z, .05)
    const iw = w * .95, id = d * .95
    for (const s of [-1, 1]) { box(walls, iw, .75, .38, x, base + h - .02, z + s * (id / 2 - .19)); box(walls, .38, .75, id, x + s * (iw / 2 - .19), base + h - .02, z) }
    for (let i = 0; i < w / 1.1 - 1; i++) box(wood, .17, .17, d + .9, x - w / 2 + .9 + i * 1.1, base + h - .55, z)
    const doorX = x + (r() - .5) * w * .4
    box(dark, 1.05, 2.1, .12, doorX, base, z + d / 2 - .02); box(wood, 1.5, .2, .4, doorX, base + 2.1, z + d / 2)
    for (let i = 0; i < 3; i++) { const s = i % 2 ? 1 : -1; box(dark, .1, .55, .5, x + s * (w / 2 - .06), base + h * .62, z + (r() - .5) * d * .6) }
    box(dark, .5, .55, .1, doorX + (doorX > x ? -2 : 2), base + h * .62, z + d / 2 - .08)
  }
  const w = 6.5 + r() * 3, d = 5.5 + r() * 2.5, h = 3.3 + r() * .8
  room(0, 0, w, d, h)
  room(w * .5 + 2, -d * .1, 4.4, d * .75, h * .82)
  if (r() > .3) room(-w * .18, -d * .16, w * .58, d * .6, 2.8, h)
  for (let i = 0; i < 8; i++) box(walls, 1.1, h * (i + 1) / 9, .55, -w / 2 - .5, 0, d / 2 - .4 - i * .55)
  // yard wall
  box(walls, w + 5, 1.7, .4, 1.5, 0, d / 2 + 4.5); box(walls, .4, 1.7, 4.4, -w / 2 - .8, 0, d / 2 + 2.3); box(walls, .4, 1.6, 3.4, w / 2 + 3.9, 0, d / 2 + 2.9)
  return { walls: mergeGeometries(walls), dark: mergeGeometries(dark), wood: mergeGeometries(wood) }
}

function buildLife(group, mats, low) {
  const r = randomFrom(51923), put = (...args) => group.add(scatter(...args))
  const ground = (x, z) => gizaTerrain(x, z)
  const textures = [palmFrondTexture(), palmFrondTexture(true), bladeTexture({ tips: true }), bladeTexture({ hue: 50, saturation: 18, light: 34, count: 60, seed: 6 })]
  const leaf = foliageMaterial(textures[0]), dry = foliageMaterial(textures[1], { through: .25 }), reed = foliageMaterial(textures[2]), scrub = foliageMaterial(textures[3], { sway: .06, through: .3 })
  const blocked = (x, z) => (Math.abs(z) < 25 && x < 368) || (x > 316 && x < 370 && z > -84 && z < 182) || (x > 192 && x < 292 && z > 92 && z < 164)

  // date groves crowd the river bank and thin out towards the plateau
  const kinds = [1, 2, 3, 4].map(seed => ({ ...datePalm(seed * 7), rows: [] }))
  const total = low ? 220 : 560
  for (let i = 0, tries = 0; i < total && tries < 9000; tries++) {
    const east = r() < .42
    const x = east ? 795 + r() * r() * 420 : 356 - Math.pow(r(), 1.7) * 110, z = (r() - .5) * (east ? 1500 : 1150) + 20
    if (blocked(x, z) || gizaNoise(x / 38, z / 38 + 3) < .3 + r() * .16) continue
    const s = .82 + r() * .55
    kinds[i % 4].rows.push([x, ground(x, z) - .2, z, s, s * (.9 + r() * .3), s, r() * TAU, (r() - .5) * .1, (r() - .5) * .1])
    i++
  }
  for (const kind of kinds) {
    put(kind.trunk, mats.palmBark, kind.rows, { name: 'Palm trunks' })
    put(kind.skirt, dry, kind.rows, { name: 'Dry fronds', shadow: false })
    put(kind.crown, leaf, kind.rows, { name: 'Palm crowns', tints: ['#ffffff', '#e9efd2', '#dfe6c0'] })
  }

  // the workers' town
  const kits = [3, 7, 11, 19].map(seed => ({ ...houseKit(seed), rows: [] }))
  for (let i = 0; i < (low ? 46 : 96); i++) {
    const north = i % 2, col = Math.floor(i / 2) % 6, line = Math.floor(i / 12)
    const x = 212 + col * 17 + (r() - .5) * 5, z = (north ? -168 - line * 19 : 206 + line * 19) + (r() - .5) * 6
    const s = .9 + r() * .3
    kits[Math.floor(r() * 4)].rows.push([x, ground(x, z) - .5, z, s, s * (.9 + r() * .25), s, Math.round(r() * 4) * Math.PI / 2 + (r() - .5) * .22])
  }
  for (const kit of kits) {
    put(kit.walls, mats.mudbrick, kit.rows, { name: 'Town walls', tints: ['#ffffff', '#efe2cf', '#e2cfb4', '#f6efe4'] })
    put(kit.dark, mats.dark, kit.rows, { name: 'Doorways', shadow: false })
    put(kit.wood, mats.cedarWood, kit.rows, { name: 'Roof beams', shadow: false })
  }

  // fallen stone: heavy near the pyramids, scattered beyond
  const stones = [2, 5, 9].map(seed => ({ g: rock(seed), rows: [] })), blocks = []
  const pyramid = [[0, 0, 118], [-295, 255, 103], [-520, 470, 57]]
  for (let i = 0; i < (low ? 500 : 1500); i++) {
    const [cx, cz, half] = pyramid[r() < .62 ? 0 : r() < .75 ? 1 : 2]
    const side = Math.floor(r() * 4), along = (r() - .5) * 2 * half, off = half + r() * r() * 17
    const x = cx + (side === 0 ? off : side === 1 ? -off : along), z = cz + (side === 2 ? off : side === 3 ? -off : along)
    if (blocked(x, z) || (x > 112 && x < 180 && Math.abs(z) < 90)) continue
    const s = .25 + Math.pow(r(), 3) * 1.5
    if (r() < .45) blocks.push([x, ground(x, z) + s * .25, z, s * 1.5, s, s * 1.2, r() * TAU, (r() - .5) * .9, (r() - .5) * .9])
    else stones[i % 3].rows.push([x, ground(x, z) + s * .12, z, s, s * .8, s, r() * TAU, (r() - .5) * .6, (r() - .5) * .6])
  }
  for (let i = 0; i < (low ? 220 : 700); i++) {
    const x = -760 + r() * 1040, z = (r() - .5) * 1400 + 100
    if (blocked(x, z) || (Math.abs(x) < 118 && Math.abs(z) < 118) || gizaNoise(x / 60, z / 60 + 11) < .45) continue
    const s = .3 + Math.pow(r(), 5) * 5
    stones[i % 3].rows.push([x, ground(x, z) - s * .1, z, s * (1 + r() * .6), s * .7, s, r() * TAU, (r() - .5) * .3, (r() - .5) * .3])
  }
  for (const { g, rows } of stones) put(g, mats.boulder, rows, { name: 'Fallen rock' })
  put(new THREE.BoxGeometry(1, 1, 1), mats.rubble, blocks, { name: 'Fallen blocks' })

  const reeds = [], bushes = []
  for (let i = 0; i < (low ? 400 : 1300); i++) {
    const east = r() < .4, x = east ? 768 + r() * 18 : 357 + r() * 7, z = (r() - .5) * 1100 + 20
    if (!east && z > -84 && z < 182) continue
    if (gizaNoise(z / 14, 2) < .35) continue
    const s = .7 + r() * .7
    reeds.push([x, NILE_WATER_Y - .35, z, s, s * (.8 + r() * .6), s, r() * TAU])
  }
  for (let i = 0; i < (low ? 220 : 800); i++) {
    const x = 60 + Math.pow(r(), .6) * 296, z = (r() - .5) * 900 + 40
    if (blocked(x, z) || (x < 180 && Math.abs(z) < 140)) continue
    const s = .5 + r() * .9
    bushes.push([x, ground(x, z) - .1, z, s, s * (.7 + r() * .5), s, r() * TAU])
  }
  put(tuft(2.4, 3.4, 6), reed, reeds, { name: 'Papyrus and reeds', shadow: false })
  put(tuft(1.7, 1.15, 5, 5), scrub, bushes, { name: 'Desert scrub', shadow: false })

  // quay clutter
  const jars = [], crates = []
  for (const [x, z] of [[352, -36], [348, 42], [354, 78], [346, -54], [352, 112], [340, 150]]) {
    for (let i = 0; i < 9; i++) { const a = r() * TAU, d = .6 + r() * 2.6, s = .8 + r() * .5; jars.push([x + Math.cos(a) * d, -1.8, z + Math.sin(a) * d, s, s, s, r() * TAU]) }
    crates.push([x - 3, -1.2, z + 1.2, 1.8, 1.2, 1.4, .15], [x - 2.9, -.1, z + 1.1, 1.2, 1, 1.1, -.22], [x - 1.2, -1.3, z + 3, 1.3, 1, 1.6, .7])
  }
  put(createAmphoraGeometry(), mats.terracottaMat, jars, { name: 'Jars' })
  put(new THREE.BoxGeometry(1, 1, 1), mats.cedarWood, crates, { name: 'Crates' })
  for (const z of [-42, 52, 102, 134]) {
    const cloth = new THREE.PlaneGeometry(6.4, 8, 12, 12), p = cloth.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, -.55 * Math.cos(p.getX(i) / 3.2 * 1.57) * Math.cos(p.getY(i) / 4 * 1.57) + Math.sin(p.getX(i) * 3 + p.getY(i)) * .03)
    cloth.rotateX(-Math.PI / 2); cloth.computeVertexNormals()
    put(cloth, mats.awningMat, [[347, 2, z, 1, 1, 1]], { name: 'Awning' })
    put(new THREE.CylinderGeometry(.09, .12, 3.9, 8), mats.cedarWood, [-3.1, 3.1].flatMap(x => [-3.9, 3.9].map(q => [347 + x, .1, z + q, 1, 1, 1])), { name: 'Awning posts' })
  }
  return { dispose() { for (const t of textures) t.dispose() } }
}

export function createGizaLandscape(scene, mats, { quality = 'balanced' } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Giza desert and Nile'
  scene.add(group)

  const nile = createReactiveNileMesh()
  const spray = createNileSpray(low)
  const falcons = createDesertFalcons(low)
  group.add(createTerrain(mats.ground), nile, spray.points, falcons)
  const barques = createNileBarques(group, mats, low)
  const life = buildLife(group, mats, low)

  const shadowRes = low ? 1024 : quality === 'high' ? 4096 : 2048
  const sun = new THREE.DirectionalLight(new THREE.Color().setRGB(1, .84, .62), 5.2)
  sun.castShadow = true
  sun.shadow.mapSize.set(shadowRes, shadowRes)
  Object.assign(sun.shadow.camera, { left: -165, right: 165, bottom: -165, top: 165, near: 20, far: 1000 })
  sun.shadow.normalBias = .12
  sun.shadow.bias = -.0002
  sun.shadow.radius = 1.6
  group.add(sun, sun.target)

  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN).normalize()
  const sunUp = new THREE.Vector3().crossVectors(SUN, sunRight).normalize()
  const focus = new THREE.Vector3(140, 12, 45), ahead = new THREE.Vector3()
  let span = 165, wakeCursor = 0, lastWakeX = 0, lastWakeZ = -9999

  return {
    sun,
    update(time, camera, pilot = null, dt = 1 / 60) {
      const clock = Number.isFinite(time) ? time : 0
      const stepDt = Math.min(.1, Math.max(.001, dt))
      nile.material.uniforms.clock.value = clock
      falcons.material.uniforms.clock.value = clock
      setWind(clock)

      if (camera) {
        // Fit the shadow map to what is in front of the viewer, snapped to whole texels so it never crawls.
        const want = THREE.MathUtils.lerp(120, 270, THREE.MathUtils.smoothstep(camera.position.y, 25, 150))
        if (Math.abs(want - span) > 4) {
          span = THREE.MathUtils.lerp(span, want, Math.min(1, dt * 3))
          Object.assign(sun.shadow.camera, { left: -span, right: span, bottom: -span, top: span })
          sun.shadow.camera.updateProjectionMatrix()
        }
        camera.getWorldDirection(ahead).setY(0)
        if (ahead.lengthSq() > 1e-4) ahead.normalize()
        focus.copy(camera.position).addScaledVector(ahead, span * .72).setY(Math.min(camera.position.y * .3, 45))
        const texel = span * 2 / shadowRes
        const a = Math.round(focus.dot(sunRight) / texel) * texel, b = Math.round(focus.dot(sunUp) / texel) * texel, c = focus.dot(SUN)
        sun.target.position.copy(sunRight).multiplyScalar(a).addScaledVector(sunUp, b).addScaledVector(SUN, c)
        sun.position.copy(sun.target.position).addScaledVector(SUN, 480)
        sun.target.updateMatrixWorld()
      }

      const wakeArr = nile.material.uniforms.uWake.value
      for (let i = 0; i < WAKE_NODES; i++) {
        if (wakeArr[i].w > 0.001) {
          wakeArr[i].z += stepDt * 7.2
          wakeArr[i].w = Math.max(0, wakeArr[i].w - stepDt * 0.42)
        }
      }
      if (pilot) {
        nile.material.uniforms.uPilotPos.value.set(pilot.x, pilot.y, pilot.z)
        const hSpd = Math.hypot(pilot.vx || 0, pilot.vz || 0)
        nile.material.uniforms.uPilotVel.value.set(
          hSpd > 0.1 ? pilot.vx / hSpd : 0,
          pilot.speed || 0,
          hSpd > 0.1 ? pilot.vz / hSpd : 1,
        )
        const hAbove = pilot.y - NILE_WATER_Y
        const prox = 1 - THREE.MathUtils.smoothstep(hAbove, 1.5, 44)
        if (prox > 0.04 && (pilot.speed || 0) > 10 && pilot.x > 362 && pilot.x < 785) {
          const moved = Math.hypot(pilot.x - lastWakeX, pilot.z - lastWakeZ)
          if (moved > 8.5) {
            const spdNorm = Math.min(1, (pilot.speed || 0) / 140)
            wakeArr[wakeCursor].set(pilot.x, pilot.z, 6.5 + spdNorm * 7.0, prox * (0.45 + spdNorm * 0.72))
            wakeCursor = (wakeCursor + 1) % WAKE_NODES
            lastWakeX = pilot.x
            lastWakeZ = pilot.z
          }
        }
      }
      spray.update(stepDt, pilot)
      barques.update(clock)
    },
    dispose() {
      const resources = new Set()
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material?.isMaterial) resources.add(node.material)
        if (node.isInstancedMesh) resources.add(node)
      })
      for (const item of resources) item.dispose()
      life.dispose()
      sun.shadow.dispose()
      group.removeFromParent()
    },
  }
}
