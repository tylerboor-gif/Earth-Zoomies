import * as THREE from 'three'
import { gizaDesertBase } from './giza-layout.js'

// Dramatic raking golden-hour Southeast-South cross-light (~20° elevation):
// Sculpts the Sphinx's face, Nemes pleats, Mortuary Temple hieroglyphs, lotus columns & Great Pyramid East/South facets!
export const GIZA_SUN = new THREE.Vector3(0.58, 0.34, 0.74).normalize()
const SUN = GIZA_SUN
const HAZE = new THREE.Color('#deb98a')
const FOG_DENSITY = 0.00025
const TAU = Math.PI * 2
const NILE_WATER_Y = -3.4
const WAKE_NODES = 8

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Sculpted Giza Limestone Plateau -> Nile River Floodplain -> Sweeping Golden Saharan Wind-Rippled Sand Dunes!
function desertTerrainHeight(x, z) {
  const base = gizaDesertBase(x, z)
  const nearKhufu = Math.hypot(x, z) < 165
  const nearCauseway = x > 110 && x < 365 && Math.abs(z) < 95
  const nearSphinx = Math.hypot(x - 235, z - 128) < 75
  const nearKhafre = Math.hypot(x + 295, z - 255) < 128
  const nearMenkaure = Math.hypot(x + 520, z - 470) < 78
  if (nearKhufu || nearCauseway || nearSphinx || nearKhafre || nearMenkaure) return base

  if (x > 360) {
    const eastBank = THREE.MathUtils.smoothstep(x, 760, 960)
    const eastDunes = eastBank * (
      6 + 14 * Math.sin(x * 0.0045 + z * 0.0038) ** 2 + 7 * Math.cos(z * 0.0072 - x * 0.0031) ** 2
    )
    return THREE.MathUtils.lerp(-5.6, eastDunes, eastBank)
  }

  const clearDist = Math.min(
    Math.hypot(x, z) - 165,
    Math.hypot(x + 295, z - 255) - 128,
    Math.hypot(x + 520, z - 470) - 78,
    Math.hypot(x - 235, z - 128) - 75,
  )
  const duneMask = THREE.MathUtils.smoothstep(clearDist, 10, 145) * (1 - THREE.MathUtils.smoothstep(x, 265, 345))
  const duneA = Math.sin(x * 0.0052 + z * 0.0042 + 0.6) ** 2 * 26
  const duneB = Math.cos(z * 0.0068 - x * 0.0034) ** 2 * 18
  const ridge = Math.abs(Math.sin(x * 0.011 - z * 0.008 + Math.sin(z * 0.004) * 1.6)) * 9.5
  return base + (duneA + duneB + ridge) * duneMask
}

// Golden-Hour Saharan Sky Dome (radius 3400m so GTAO depth buffer never clips it!)
function saharanSkyDome() {
  const geo = new THREE.SphereGeometry(3400, 48, 28)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: SUN }, haze: { value: HAZE }, clock: { value: 0 } },
    vertexShader: `
      varying vec3 vRay;
      void main() {
        vRay = position;
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vec4(clip.xy, clip.w * 0.999999, clip.w);
      }
    `,
    fragmentShader: `
      uniform vec3 sun, haze;
      uniform float clock;
      varying vec3 vRay;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 s = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), s.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), s.x),
          s.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.52;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.04 + vec2(11.3, 6.9);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 r = normalize(vRay);
        float y = max(r.y, 0.0);
        float towardSun = clamp(dot(r, sun), 0.0, 1.0);

        vec3 horizonCol = mix(haze, vec3(1.0, 0.68, 0.34), pow(towardSun, 1.65) * 0.85);
        vec3 midSky = vec3(0.16, 0.43, 0.72);
        vec3 zenith = vec3(0.035, 0.145, 0.40);
        vec3 sky = mix(horizonCol, midSky, smoothstep(0.01, 0.28, y));
        sky = mix(sky, zenith, smoothstep(0.24, 0.88, y));

        // Warm golden-hour atmospheric Mie scatter & radiant solar disk
        sky += vec3(0.68, 0.31, 0.08) * pow(1.0 - y, 5.2) * (0.35 + 0.65 * pow(towardSun, 2.0));
        sky += vec3(0.78, 0.42, 0.12) * pow(towardSun, 8.5) * (1.0 - 0.45 * y);
        sky += vec3(1.25, 0.74, 0.28) * pow(towardSun, 48.0);
        sky += vec3(2.2, 1.38, 0.64) * pow(towardSun, 240.0);
        sky += vec3(6.8, 5.2, 3.1) * smoothstep(0.99974, 0.99990, towardSun);

        // Delicate high-altitude Saharan sunlit cirrus wisps
        vec2 uv = r.xz / max(r.y + 0.16, 0.04);
        vec2 cUv = uv * 0.72 + vec2(clock * 0.0018, clock * 0.0006);
        float c = fbm(cUv * vec2(1.4, 0.65) + vec2(4.2, -6.1));
        float mask = smoothstep(0.58, 0.80, c) * smoothstep(0.04, 0.18, y) * (1.0 - smoothstep(0.38, 0.80, y));
        vec3 cloudLit = mix(vec3(0.98, 0.88, 0.74), vec3(1.0, 0.72, 0.38), pow(towardSun, 1.2));
        sky = mix(sky, cloudLit, mask * 0.46);

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -100
  mesh.userData.skipGtao = true
  return mesh
}

// Photorealistic Wind-Rippled Saharan Desert Terrain (uses photoreal Sand PBR albedo + normal + roughness + anti-tiling + quartz glint!)
function createDesertTerrain(mats) {
  const axis = (inner, outer, fine, coarse) => {
    const pts = []
    for (let a = -outer; a < -inner; a += coarse) pts.push(a)
    for (let a = -inner; a < inner; a += fine) pts.push(a)
    for (let a = inner; a <= outer; a += coarse) pts.push(a)
    return pts
  }
  const xs = axis(440, 1650, 8.5, 36)
  const zs = axis(440, 1650, 8.5, 36)
  const positions = []
  const uvs = []
  const indices = []
  for (let row = 0; row < zs.length; row++) {
    for (let col = 0; col < xs.length; col++) {
      const x = xs[col]
      const z = zs[row]
      positions.push(x, desertTerrainHeight(x, z), z)
      // World-space UV tile scale ~ 14m per photoreal wind-rippled sand tile
      uvs.push(x * 0.072, z * 0.072)
      if (!row || !col) continue
      const d = row * xs.length + col
      const a = d - xs.length - 1
      indices.push(a, d - 1, d - xs.length, d - 1, d, d - xs.length)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()

  const sandPbr = mats.desertSandPbr
  const mat = new THREE.MeshStandardMaterial({
    color: '#efd3a2',
    map: sandPbr?.map || null,
    normalMap: sandPbr?.normalMap || null,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: sandPbr?.roughnessMap || null,
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.45,
  })
  mat.onBeforeCompile = shader => {
    shader.uniforms.uSunDir = { value: SUN }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDesPos;\nvarying vec3 vDesNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDesPos = position;\nvDesNorm = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDir;
        varying vec3 vDesPos;
        varying vec3 vDesNorm;
        float desHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float desNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(desHash(i), desHash(i + vec2(1.0, 0.0)), u.x),
            mix(desHash(i + vec2(0.0, 1.0)), desHash(i + 1.0), u.x),
            u.y
          );
        }
        float desFbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * desNoise(p);
            p = rot * p * 2.04 + vec2(7.3, 12.1);
            a *= 0.5;
          }
          return v;
        }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 p = vDesPos.xz;
        float fbmL = desFbm(p * 0.0085);
        float fbmM = desFbm(p * 0.042 + vec2(13.4, -7.1));
        float fbmF = desFbm(p * 0.26);

        // Dual-scale anti-tiling macro sand warmth & dune crest highlights
        float macroTint = 0.86 + fbmL * 0.24 + (fbmM - 0.5) * 0.14;
        vec3 col = diffuseColor.rgb * macroTint;

        // Subtle wind-swept limestone plateau gravel/bedrock exposures near Khufu & Sphinx
        vec3 limestonePlate = mix(vec3(0.72, 0.63, 0.48), vec3(0.84, 0.76, 0.60), fbmM);
        float plateauZone = 1.0 - smoothstep(130.0, 310.0, length(p - vec2(45.0, 45.0)));
        float rockMask = plateauZone * smoothstep(0.42, 0.72, fbmL * 0.65 + fbmM * 0.35);
        col = mix(col, limestonePlate * (0.86 + fbmF * 0.26), rockMask * 0.62);

        // Fertile emerald-olive Nile floodplain & palm oasis banks flanking the river
        vec3 nileFertile = mix(vec3(0.20, 0.31, 0.12), vec3(0.35, 0.42, 0.16), fbmM);
        float westOasis = smoothstep(262.0, 336.0, p.x) * (1.0 - smoothstep(355.0, 376.0, p.x));
        float eastOasis = smoothstep(750.0, 822.0, p.x) * (1.0 - smoothstep(890.0, 995.0, p.x));
        float oasisMask = clamp(max(westOasis, eastOasis) * smoothstep(-3.0, -0.4, vDesPos.y), 0.0, 1.0);
        col = mix(col, nileFertile, oasisMask * (0.42 + 0.54 * fbmM));

        // Wet darkened riverbank mud & silt right along the Nile waterline
        float bankWet = 1.0 - smoothstep(-3.4, -1.4, vDesPos.y);
        col = mix(col, vec3(0.34, 0.27, 0.18), bankWet * 0.68);

        // Delicate Saharan quartz sand-grain sparkle catching the low golden sun!
        vec3 vDir = normalize(cameraPosition - vDesPos);
        vec3 hVec = normalize(uSunDir + vDir);
        float glintCell = desHash(floor(p * 3.8 + vDir.xz * 2.5));
        float sparkle = step(0.986, glintCell) * pow(max(dot(normalize(vDesNorm), hVec), 0.0), 14.0) * (1.0 - oasisMask);
        col += vec3(0.42, 0.32, 0.16) * sparkle * (1.0 - smoothstep(15.0, 95.0, length(cameraPosition - vDesPos)));

        diffuseColor.rgb = col;
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float bankWetR = 1.0 - smoothstep(-3.4, -1.6, vDesPos.y);
        roughnessFactor = mix(clamp(roughnessFactor, 0.64, 0.96), 0.28, bankWetR * 0.72);
      `)
  }
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Giza Saharan Desert Plateau'
  mesh.receiveShadow = true
  return mesh
}

// Photorealistic Reactive Nile River Water Shader (responds to low-flying player with V-wake, hover downwash & golden Saharan reflections!)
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
        vec3 deepNile = vec3(0.018, 0.125, 0.20);
        vec3 shallowNile = vec3(0.062, 0.275, 0.265);
        vec3 waterCol = mix(deepNile, shallowNile, shallow * 0.75 + h0 * 0.14);

        float quayFoam = (1.0 - smoothstep(0.0, 2.8, quayDist)) * smoothstep(0.38, 0.74, fineSpray * 0.65 + coarseSpray * 0.45);
        waterCol *= 1.0 - (1.0 - smoothstep(0.0, 2.2, quayDist)) * 0.34;

        vec3 skyRefl = mix(vec3(0.84, 0.64, 0.44), vec3(0.13, 0.36, 0.66), clamp(refl.y * 1.4, 0.0, 1.0));
        vec3 col = mix(waterCol, skyRefl, fresnel);
        col += glint * vec3(1.0, 0.72, 0.34) * 1.4 + sparkle * vec3(2.4, 1.9, 1.2);
        col = mix(col, vec3(0.95, 0.94, 0.90), clamp(max(quayFoam * 0.72, pilotFoam * 0.90), 0.0, 0.90));

        float d = length(cameraPosition - vWorldPos) * ${FOG_DENSITY};
        col = mix(col, haze, 1.0 - exp(-d * d));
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

// Dynamic 3D Nile Water-Spray Plume beneath a low-flying player over the river!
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

// Sailing Ancient Egyptian Royal Solar Barques & Nile Feluccas gliding along the Nile harbor!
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

// Merge helper for curved botanical Date Palm fronds & foliage cards
function mergeTexturedParts(parts) {
  const positions = [], normals = [], uvs = [], colors = [], indices = []
  let offset = 0
  for (const { geo, shade = [1, 1, 1] } of parts) {
    const pos = geo.getAttribute('position')
    const norm = geo.getAttribute('normal')
    const uv = geo.getAttribute('uv')
    const idx = geo.getIndex()
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i))
      uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0)
      colors.push(shade[0], shade[1], shade[2])
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) indices.push(offset + idx.getX(i))
    } else {
      for (let i = 0; i < pos.count; i++) indices.push(offset + i)
    }
    offset += pos.count
    geo.dispose()
  }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  merged.setIndex(indices)
  return merged
}

// Rebuilt Botanical Phoenix Dactylifera Date Palm:
// Curved tapered diamond-bark trunk + drooping golden-brown dead-frond collar skirt + 18 gracefully cascading fountain fronds!
function createDatePalmGeometries() {
  const crownX = 0.72, crownY = 10.2, crownZ = -0.12
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.24, 3.2, 0.08),
    new THREE.Vector3(0.60, 6.8, -0.14),
    new THREE.Vector3(crownX, crownY, crownZ),
  ])
  const trunkGeo = new THREE.TubeGeometry(curve, 16, 0.36, 9, false)
  const tPos = trunkGeo.getAttribute('position')
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i)
    const t = Math.max(0, Math.min(1, y / crownY))
    // Flared root collar at base, slender graceful trunk, slightly swollen fibrous crownshaft at top!
    const rootFlare = Math.exp(-t * 9.0) * 0.42
    const crownSwell = Math.exp(-Math.pow((t - 0.96) * 14.0, 2)) * 0.24
    const taper = 1.05 - t * 0.36 + rootFlare + crownSwell
    const center = curve.getPoint(t)
    tPos.setX(i, center.x + (tPos.getX(i) - center.x) * taper)
    tPos.setZ(i, center.z + (tPos.getZ(i) - center.z) * taper)
  }
  trunkGeo.computeVertexNormals()

  // Build an individual gracefully arching downward-cascading date palm frond blade!
  const buildArchingFrond = ({ ang, reach, rise, drop, width, yStart, twist = 0 }) => {
    const segW = 2, segL = 9
    const blade = new THREE.PlaneGeometry(width, 1.0, segW, segL)
    const bp = blade.getAttribute('position')
    const uv = blade.getAttribute('uv')
    for (let i = 0; i < bp.count; i++) {
      // PlaneGeometry Y goes from -0.5 (base at crown) to +0.5 (drooping tip)
      const u = bp.getY(i) + 0.5 // 0 = base, 1 = tip
      const sideX = bp.getX(i) // -width/2 .. +width/2
      // Graceful botanical fountain arc: springs outward & slightly upward, then sweeps naturally DOWNWARD!
      const horiz = reach * Math.pow(u, 0.88)
      const archY = Math.sin(u * Math.PI * 0.62) * rise - Math.pow(u, 2.05) * drop
      // Natural V-fold cross section so raking sunlight catches one side of the pinnate leaflets!
      const vFold = -Math.abs(sideX) * (0.28 + u * 0.16)
      // Subtle organic lateral twist toward tip
      const tw = twist * u
      const lx = sideX * Math.cos(tw)
      const ly = archY + vFold + sideX * Math.sin(tw)
      const lz = horiz
      bp.setXYZ(i, lx, ly, lz)
      // Keep UVs mapped 0..1 from petiole base (v=0) to frond tip (v=1)
      uv.setY(i, u)
    }
    blade.rotateY(ang)
    blade.translate(crownX, yStart, crownZ)
    blade.computeVertexNormals()
    return blade
  }

  // 18 Live Green Arching Fronds in 3 natural cascading tiers (ZERO upright brooms!)
  const liveParts = []
  const liveTiers = [
    // Inner young crown shoots (rise modestly then arch gracefully outward)
    { count: 5, reach: 3.4, rise: 2.35, drop: 1.55, width: 1.55, yStart: crownY + 0.15, phase: 0.2, shade: [1.04, 1.04, 0.96] },
    // Main sweeping fountain canopy (broad horizontal reach + lush downward arc!)
    { count: 7, reach: 4.85, rise: 1.45, drop: 2.75, width: 1.95, yStart: crownY - 0.05, phase: 0.55, shade: [0.95, 0.97, 0.90] },
    // Mature lower cascading fronds (sweeping wide & drooping naturally down!)
    { count: 6, reach: 4.95, rise: 0.55, drop: 3.55, width: 2.05, yStart: crownY - 0.35, phase: 0.92, shade: [0.82, 0.86, 0.78] },
  ]
  for (const tier of liveTiers) {
    for (let f = 0; f < tier.count; f++) {
      const ang = (f / tier.count) * TAU + tier.phase + ((f % 2) * 0.09)
      const blade = buildArchingFrond({
        ang,
        reach: tier.reach * (0.92 + ((f * 37) % 10) * 0.018),
        rise: tier.rise,
        drop: tier.drop * (0.94 + ((f * 19) % 10) * 0.015),
        width: tier.width,
        yStart: tier.yStart,
        twist: (f % 2 === 0 ? 1 : -1) * 0.14,
      })
      liveParts.push({ geo: blade, shade: tier.shade })
    }
  }

  // 9 Drooping Golden-Brown Dead-Frond Skirt Blades tucked directly beneath the green canopy!
  const deadParts = []
  for (let f = 0; f < 9; f++) {
    const ang = (f / 9) * TAU + 0.35
    const blade = buildArchingFrond({
      ang,
      reach: 2.25 + (f % 3) * 0.28,
      rise: -0.15,
      drop: 3.45 + (f % 2) * 0.45,
      width: 1.35,
      yStart: crownY - 0.65,
      twist: (f % 2 === 0 ? 1 : -1) * 0.18,
    })
    deadParts.push({ geo: blade, shade: [0.94, 0.88, 0.76] })
  }

  return {
    trunkGeo,
    frondGeo: mergeTexturedParts(liveParts),
    deadFrondGeo: mergeTexturedParts(deadParts),
  }
}

// Sculpted Weathered Stratified Limestone Boulder Geometry (angular natural rock facets + flat grounded bottom!)
function createDesertBoulderGeometry() {
  const geo = new THREE.IcosahedronGeometry(1.0, 2)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    // Stratified horizontal sedimentary rock ledges & wind-eroded fractures
    const strata = Math.sin(y * 7.5 + x * 1.4) * 0.10 + Math.cos(x * 3.1 - z * 2.7) * 0.14
    const angular = Math.sin(x * 4.5 + z * 3.8) * 0.08
    const scale = 1.0 + strata + angular
    x *= scale * 1.25
    z *= scale * 1.05
    y *= scale * 0.72
    if (y < -0.25) y = -0.25 + (y + 0.25) * 0.25
    pos.setXYZ(i, x, y, z)
  }
  geo.computeVertexNormals()
  return geo
}

// 3-Blade Starburst Foliage Clump Geometry (for Nile Papyrus Reeds & Saharan Desert Scrub!)
function createStarburstClumpGeometry(width, height) {
  const parts = []
  for (let i = 0; i < 3; i++) {
    const plane = new THREE.PlaneGeometry(width, height, 1, 3)
    plane.translate(0, height * 0.5, 0)
    plane.rotateY((i / 3) * Math.PI)
    plane.computeVertexNormals()
    parts.push({ geo: plane, shade: [1, 1, 1] })
  }
  return mergeTexturedParts(parts)
}

// Ancient Egyptian Terracotta Amphora Storage Jar Geometry
function createAmphoraGeometry() {
  const pts = [
    [0.08, 0.0], [0.22, 0.18], [0.36, 0.52], [0.34, 0.82],
    [0.18, 1.04], [0.15, 1.24], [0.22, 1.32], [0.14, 1.30],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const geo = new THREE.LatheGeometry(pts, 12)
  geo.computeVertexNormals()
  return geo
}

// Drifting Golden Saharan Atmospheric Dust Motes catching the warm raking afternoon sun!
function createSaharanDustMotes(low) {
  const count = low ? 90 : 240
  const rand = seededRandom(77319)
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    // Concentrate around the Great Pyramid east front, Mortuary Temple, Causeway & Sphinx Sanctuary!
    positions[i * 3] = 85 + rand() * 290
    positions[i * 3 + 1] = 1.5 + rand() * 34
    positions[i * 3 + 2] = -95 + rand() * 280
    seeds[i * 3] = rand() * TAU
    seeds[i * 3 + 1] = 0.5 + rand() * 1.1
    seeds[i * 3 + 2] = 0.6 + rand() * 1.4
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 3))
  const clock = { value: 0 }
  const mat = new THREE.ShaderMaterial({
    uniforms: { clock },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec3 aSeed;
      uniform float clock;
      varying float vFade;
      void main() {
        vec3 p = position;
        float t = clock * 0.25 * aSeed.y;
        p.x += sin(t + aSeed.x) * 6.5 + mod(clock * 1.4 * aSeed.y, 45.0) - 22.5;
        p.y += cos(t * 1.3 + aSeed.x) * 2.2;
        p.z += sin(t * 0.8 + aSeed.x * 1.7) * 5.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = length(mv.xyz);
        vFade = smoothstep(4.0, 22.0, dist) * (1.0 - smoothstep(130.0, 280.0, dist));
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSeed.z * 95.0) / max(1.0, -mv.z), 1.0, 5.5);
      }
    `,
    fragmentShader: `
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = exp(-d * d * 12.0) * (1.0 - smoothstep(0.28, 0.5, d));
        float a = soft * vFade * 0.26;
        if (a < 0.008) discard;
        gl_FragColor = vec4(1.0, 0.86, 0.58, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.userData.skipGtao = true
  points.name = 'Saharan sunlit dust motes'
  return { points, update: t => { clock.value = t } }
}

// Build Oasis Date Palms, Mudbrick Village, Boulders, Drifted Sandbanks, Nile Papyrus Reeds, Scrub & Valley Quay Props!
function buildOasisClutterAndVillage(group, mats, low) {
  const rand = seededRandom(51923)
  const { trunkGeo, frondGeo, deadFrondGeo } = createDatePalmGeometries()
  const boulderGeo = createDesertBoulderGeometry()
  const papyrusGeo = createStarburstClumpGeometry(2.6, 3.8)
  const scrubGeo = createStarburstClumpGeometry(1.75, 1.25)
  const amphoraGeo = createAmphoraGeometry()

  const makeInst = (name, geo, mat, rows, shadow = false) => {
    const mesh = new THREE.InstancedMesh(geo, mat, rows.length)
    const obj = new THREE.Object3D()
    const col = new THREE.Color()
    for (const [idx, r] of rows.entries()) {
      const [x, y, z, sx, sy, sz, shade, yaw = 0, pitch = 0, roll = 0] = r
      obj.position.set(x, y, z)
      obj.scale.set(sx, sy, sz)
      obj.rotation.set(pitch, yaw, roll)
      obj.updateMatrix()
      mesh.setMatrixAt(idx, obj.matrix)
      if (shade) mesh.setColorAt(idx, col.set(shade))
    }
    mesh.name = name
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    return mesh
  }

  // 1. Lush Cascading Saharan Date Palm Groves (with textured bark + dried skirt + arching fronds!)
  const palmRows = []
  const palmCount = low ? 115 : 230
  for (let i = 0; i < palmCount; i++) {
    const eastBank = i % 5 === 0
    const x = eastBank ? 790 + rand() * 95 : 282 + rand() * 76
    const z = -290 + rand() * 640
    if (!eastBank && Math.abs(z) < 24 && x < 362) continue
    if (!eastBank && x > 322 && z > -78 && z < 176) continue
    if (!eastBank && Math.hypot(x - 235, z - 128) < 58) continue
    const gy = desertTerrainHeight(x, z)
    if (gy < NILE_WATER_Y + 0.5) continue
    const sc = 0.85 + rand() * 0.62
    const tilt = (rand() - 0.5) * 0.14
    palmRows.push([x, gy - 0.45, z, sc, sc * (0.92 + rand() * 0.34), sc, ['#ffffff', '#eef4df', '#e5ecd2'][i % 3], rand() * TAU, tilt, (rand() - 0.5) * 0.10])
  }

  // 2. Ancient Egyptian Mudbrick Nile Worker Village tucked south of Sphinx & north of Causeway
  const villageRows = []
  for (let i = 0; i < (low ? 42 : 88); i++) {
    const northCluster = i % 2 === 0
    const x = 225 + rand() * 96
    const z = northCluster ? -240 + rand() * 165 : 185 + rand() * 175
    const gy = desertTerrainHeight(x, z)
    if (gy < -2.6) continue
    const w = 6.5 + rand() * 7.5
    const d = 6.0 + rand() * 7.0
    const h = 4.2 + rand() * 4.8
    const shade = ['#efe0c6', '#e4cfa8', '#d9be94', '#ead6b4'][i % 4]
    villageRows.push([x, gy + h * 0.5 - 0.6, z, w, h, d, shade, (rand() - 0.5) * 0.22])
  }

  // 3. Weathered Stratified Limestone Boulders & Bedrock Outcrops anchoring the Sphinx pit, pyramid toes & desert plateau!
  const boulderRows = []
  const boulderTarget = low ? 95 : 210
  for (let i = 0; i < boulderTarget; i++) {
    let x, z
    const zone = i % 5
    if (zone === 0) {
      // Around the Sphinx sanctuary outer perimeter
      const ang = rand() * TAU
      const rad = 48 + rand() * 34
      x = 235 + Math.cos(ang) * rad
      z = 128 + Math.sin(ang) * rad
    } else if (zone === 1) {
      // Along the Great Pyramid foundation perimeter
      const ang = rand() * TAU
      const rad = 124 + rand() * 32
      x = Math.cos(ang) * rad
      z = Math.sin(ang) * rad
    } else if (zone === 2) {
      // Flanking the Grand Causeway embankments
      x = 176 + rand() * 150
      z = (rand() < 0.5 ? -1 : 1) * (16 + rand() * 34)
    } else {
      // Scattered natural plateau & dune outcrops
      x = -240 + rand() * 580
      z = -240 + rand() * 540
    }
    // Keep causeway, Sphinx floor, and Mortuary courtyard clean for smooth walking
    if (x > 110 && x < 345 && Math.abs(z) < 15.5) continue
    if (x > 198 && x < 285 && z > 98 && z < 158) continue
    if (x > 112 && x < 178 && Math.abs(z) < 39) continue
    if (Math.abs(x) < 119 && Math.abs(z) < 119) continue
    if (x > 346) continue
    const gy = desertTerrainHeight(x, z)
    const sx = 0.75 + rand() * 2.85
    const sy = 0.55 + rand() * 1.65
    const sz = 0.75 + rand() * 2.65
    boulderRows.push([
      x, gy + sy * 0.14 - 0.15, z, sx, sy, sz,
      ['#e5cfa8', '#d9be92', '#cbb082', '#ebd8b4'][i % 4],
      rand() * TAU, (rand() - 0.5) * 0.25, (rand() - 0.5) * 0.25,
    ])
  }

  // 4. Swaying Nile Shoreline Papyrus Reed Clusters lining the river banks & harbor edges!
  const papyrusRows = []
  const papyrusTarget = low ? 150 : 340
  for (let i = 0; i < papyrusTarget; i++) {
    const eastBank = i % 4 === 0
    const x = eastBank ? 768 + rand() * 26 : 356 + rand() * 14
    const z = -290 + rand() * 640
    // Keep Valley Temple quay front clear for royal barges
    if (!eastBank && z > -76 && z < 174) continue
    const gy = desertTerrainHeight(x, z)
    if (gy < NILE_WATER_Y - 0.9 || gy > NILE_WATER_Y + 2.8) continue
    const sc = 0.78 + rand() * 0.72
    papyrusRows.push([x, Math.max(NILE_WATER_Y - 0.35, gy - 0.15), z, sc, sc * (0.85 + rand() * 0.45), sc, ['#ffffff', '#ebf4d4', '#dfe8c2'][i % 3], rand() * TAU])
  }

  // 5. Dry Saharan Desert Scrub Tufts tucked beside boulders, oasis margins & ruins!
  const scrubRows = []
  const scrubTarget = low ? 80 : 185
  for (let i = 0; i < scrubTarget; i++) {
    const x = 155 + rand() * 195
    const z = -210 + rand() * 460
    if (Math.abs(z) < 16 && x < 345) continue
    if (x > 200 && x < 284 && z > 100 && z < 156) continue
    if (x > 112 && x < 178 && Math.abs(z) < 38) continue
    if (x > 322 && z > -78 && z < 176) continue
    const gy = desertTerrainHeight(x, z)
    if (gy < NILE_WATER_Y + 0.4) continue
    const sc = 0.65 + rand() * 0.85
    scrubRows.push([x, gy - 0.08, z, sc, sc * (0.75 + rand() * 0.45), sc, ['#ffffff', '#eee6cc', '#e0d6b8'][i % 3], rand() * TAU])
  }

  // 6. Sloped Wind-Swept Drifted Sandbanks nestled organically against temple walls, causeway & pyramid edges!
  const driftPts = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    driftPts.push(new THREE.Vector2(Math.max(0.005, t), 0.5 * (1 + Math.cos(t * Math.PI)) * (1 - t * 0.12)))
  }
  const driftGeo = new THREE.LatheGeometry(driftPts, 24)
  driftGeo.computeVertexNormals()
  const driftRows = [
    // Flanking the Grand Causeway embankments (erasing 90-degree seams!)
    [195, -1.1, -14.2, 16, 2.2, 5.5, null, 0.08],
    [225, -1.3, -14.5, 19, 2.0, 5.8, null, -0.06],
    [262, -1.5, -14.2, 18, 1.8, 5.4, null, 0.04],
    [205, -1.1, 14.5, 18, 2.1, 5.6, null, -0.05],
    [245, -1.4, 14.5, 20, 1.9, 6.0, null, 0.07],
    [288, -1.8, 14.2, 17, 1.6, 5.2, null, -0.04],
    // Against Mortuary Temple North & South deck walls
    [138, -0.9, -38.5, 22, 2.6, 7.5, null, 0.04],
    [156, -0.9, 38.5, 20, 2.5, 7.2, null, -0.05],
    // Against Khufu base toes & Queens' Pyramids
    [118, -1.0, -62, 22, 3.2, 9.0, null, 0.12],
    [118, -1.0, 58, 24, 3.4, 9.5, null, -0.10],
    [156, -0.8, -43, 14, 2.2, 6.0, null, 0.2],
    [156, -0.8, 89, 14, 2.1, 6.2, null, -0.2],
    // Around the Sphinx sanctuary outer walls
    [200, -0.9, 128, 9, 2.4, 24, null, 0.0],
    [238, -0.9, 100, 24, 2.3, 8, null, 0.05],
    [238, -0.9, 156, 24, 2.4, 8.5, null, -0.04],
  ]

  // 7. Valley Temple Nile Harbor Quay Storytelling Props (stone mooring bollards, amphora jars, cedar crates & woven awnings!)
  const amphoraRows = []
  const crateRows = []
  const bollardRows = []
  for (let bz = -62; bz <= 160; bz += 26) {
    if (Math.abs(bz) < 16) continue
    bollardRows.push([360.8, -1.2, bz, 0.72, 1.15, 0.72, null, 0])
  }
  const propClusters = [[352, -36], [348, 42], [354, 78], [346, -54], [352, 112]]
  for (const [cx, cz] of propClusters) {
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * TAU + rand() * 0.5
      const r = 0.8 + rand() * 2.2
      amphoraRows.push([cx + Math.cos(ang) * r, -1.8, cz + Math.sin(ang) * r, 0.85 + rand() * 0.35, 0.85 + rand() * 0.35, 0.85 + rand() * 0.35, null, rand() * TAU])
    }
    crateRows.push([cx - 2.4, -1.2, cz + 1.2, 1.8, 1.2, 1.4, null, 0.15])
    crateRows.push([cx - 2.2, -0.1, cz + 1.1, 1.2, 1.0, 1.1, null, -0.22])
  }
  // 3 Sunlit Woven-Linen Market / Dock Canopy Awnings along the Valley Temple Quay!
  for (const [ax, az] of [[348, -42], [348, 52], [348, 102]]) {
    const canopy = new THREE.Group()
    canopy.position.set(ax, -1.8, az)
    for (const sx of [-2.8, 2.8]) {
      for (const sz of [-3.6, 3.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.8, 6), mats.cedarWood)
        post.position.set(sx, 1.9, sz)
        post.castShadow = !low
        canopy.add(post)
      }
    }
    const tarp = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 7.8, 4, 4), mats.awningMat)
    tarp.rotation.x = -Math.PI / 2
    tarp.position.set(0, 3.75, 0)
    const tp = tarp.geometry.getAttribute('position')
    for (let i = 0; i < tp.count; i++) {
      const x = tp.getX(i), y = tp.getY(i)
      tp.setZ(i, -0.28 * Math.cos((x / 3.1) * Math.PI * 0.5) * Math.cos((y / 3.9) * Math.PI * 0.5))
    }
    tarp.geometry.computeVertexNormals()
    tarp.castShadow = !low
    tarp.receiveShadow = true
    canopy.add(tarp)
    group.add(canopy)
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  const bollardGeo = new THREE.CylinderGeometry(0.45, 0.55, 1.0, 10)
  group.add(
    makeInst('Nile oasis date palm trunks', trunkGeo, mats.palmBark, palmRows, !low),
    makeInst('Nile oasis date palm dead skirts', deadFrondGeo, mats.deadFrondMat, palmRows, false),
    makeInst('Nile oasis date palm fronds', frondGeo, mats.palmFrondMat, palmRows, !low),
    makeInst('Giza ancient mudbrick village', boxGeo, mats.mudbrickWall, villageRows, !low),
    makeInst('Giza stratified desert boulders', boulderGeo, mats.sphinxStone, boulderRows, !low),
    makeInst('Giza drifted sandbanks', driftGeo, mats.sandDriftMat, driftRows, false),
    makeInst('Nile shoreline papyrus reeds', papyrusGeo, mats.papyrusMat, papyrusRows, false),
    makeInst('Saharan desert scrub tufts', scrubGeo, mats.scrubMat, scrubRows, false),
    makeInst('Nile quay terracotta amphorae', amphoraGeo, mats.terracottaMat, amphoraRows, !low),
    makeInst('Nile quay cedar crates', boxGeo, mats.cedarWood, crateRows, !low),
    makeInst('Nile quay stone bollards', bollardGeo, mats.desertLimestone, bollardRows, !low),
  )
}

// Soaring Saharan Desert Falcons wheeling high around the Great Pyramid's blazing electrum capstone!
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

export function createGizaLandscape(scene, mats, { quality = 'balanced' } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Giza Ancient Desert & Nile Landscape'
  scene.add(group)

  const previousBackground = scene.background
  const previousFog = scene.fog
  const background = HAZE.clone()
  const fog = new THREE.FogExp2(HAZE, FOG_DENSITY)
  scene.background = background
  scene.fog = fog

  const sky = saharanSkyDome()
  const desert = createDesertTerrain(mats)
  const nile = createReactiveNileMesh()
  const spray = createNileSpray(low)
  const dust = createSaharanDustMotes(low)
  const falcons = createDesertFalcons(low)
  group.add(sky, desert, nile, spray.points, dust.points, falcons)

  const barques = createNileBarques(group, mats, low)
  buildOasisClutterAndVillage(group, mats, low)

  // Dramatic Golden-Hour Raking Cross-Light Rig with Dynamic Altitude-Adaptive Texel-Snapped Shadows!
  const shadowRes = low ? 1024 : 2048
  const sun = new THREE.DirectionalLight('#ffd18c', 4.75)
  sun.position.copy(SUN).multiplyScalar(380)
  sun.target.position.set(140, 12, 45)
  sun.position.add(sun.target.position)
  sun.castShadow = true
  sun.shadow.mapSize.set(shadowRes, shadowRes)
  sun.shadow.camera.left = -165
  sun.shadow.camera.right = 165
  sun.shadow.camera.bottom = -165
  sun.shadow.camera.top = 165
  sun.shadow.camera.near = 40
  sun.shadow.camera.far = 820
  sun.shadow.normalBias = 0.04
  sun.shadow.bias = -0.00028
  sun.shadow.radius = 2.0

  // Restrained Cool Desert Sky Zenith Fill & Warm Sand Bounce (preserves deep shadow contrast!)
  const skyFill = new THREE.DirectionalLight('#5d9ed8', 0.28)
  skyFill.position.set(-180, 75, -150)
  const hemi = new THREE.HemisphereLight('#7bb2e4', '#72512c', 0.34)
  group.add(sun, sun.target, skyFill, hemi)

  // Light-space basis for zero-swim texel-snapped shadow camera tracking
  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN).normalize()
  const sunUp = new THREE.Vector3().crossVectors(SUN, sunRight).normalize()
  const focusVec = new THREE.Vector3(140, 12, 45)
  let currentHalfSpan = 165

  let wakeCursor = 0
  let lastWakeX = 0
  let lastWakeZ = -9999

  return {
    update(time, camera, pilot = null, dt = 1 / 60) {
      if (camera) sky.position.copy(camera.position)
      const clock = Number.isFinite(time) ? time : 0
      const stepDt = Math.min(0.1, Math.max(0.001, dt))
      sky.material.uniforms.clock.value = clock
      nile.material.uniforms.clock.value = clock
      falcons.material.uniforms.clock.value = clock
      dust.update(clock)

      // Smoothly adapt & texel-snap the shadow frustum around the player/camera for razor-sharp close-up shadows!
      if (!low && (pilot || camera)) {
        const refX = pilot ? pilot.x : camera.position.x
        const refY = pilot ? pilot.y : camera.position.y
        const refZ = pilot ? pilot.z : camera.position.z
        // Close to the ground -> crisp ±128m frustum (~12cm/texel); high altitude -> wide ±285m frustum for full pyramid shadows!
        const altFactor = THREE.MathUtils.smoothstep(refY, 35, 165)
        const targetSpan = THREE.MathUtils.lerp(132, 285, altFactor)
        if (Math.abs(targetSpan - currentHalfSpan) > 4) {
          currentHalfSpan = THREE.MathUtils.lerp(currentHalfSpan, targetSpan, Math.min(1, stepDt * 3.0))
          sun.shadow.camera.left = -currentHalfSpan
          sun.shadow.camera.right = currentHalfSpan
          sun.shadow.camera.bottom = -currentHalfSpan
          sun.shadow.camera.top = currentHalfSpan
          sun.shadow.camera.updateProjectionMatrix()
        }
        // Bias focus subtly toward monument center so colossal pyramids & Sphinx stay inside frustum
        const tx = THREE.MathUtils.clamp(refX * 0.78 + 115 * 0.22, -260, 420)
        const ty = THREE.MathUtils.clamp(refY * 0.25 + 10, 0, 75)
        const tz = THREE.MathUtils.clamp(refZ * 0.78 + 30 * 0.22, -220, 320)
        const texel = (currentHalfSpan * 2) / shadowRes
        focusVec.set(tx, ty, tz)
        const su = Math.round(focusVec.dot(sunRight) / texel) * texel
        const sv = Math.round(focusVec.dot(sunUp) / texel) * texel
        const sw = focusVec.dot(SUN)
        sun.target.position.copy(sunRight).multiplyScalar(su)
          .addScaledVector(sunUp, sv)
          .addScaledVector(SUN, sw)
        sun.position.copy(sun.target.position).addScaledVector(SUN, 380)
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
        if (node.material && node.material.isMaterial && node.material !== mats.cedarWood && node.material !== mats.electrumGold && node.material !== mats.awningMat && !mats.sailMats.includes(node.material) && node.material !== mats.palmBark && node.material !== mats.palmFrondMat && node.material !== mats.deadFrondMat && node.material !== mats.mudbrickWall && node.material !== mats.sphinxStone && node.material !== mats.sandDriftMat && node.material !== mats.papyrusMat && node.material !== mats.scrubMat && node.material !== mats.terracottaMat && node.material !== mats.desertLimestone) {
          resources.add(node.material)
        }
        if (node.isInstancedMesh) resources.add(node)
      })
      for (const r of resources) r.dispose()
      sun.shadow.dispose()
      if (scene.background === background) scene.background = previousBackground
      if (scene.fog === fog) scene.fog = previousFog
      group.removeFromParent()
    },
  }
}
