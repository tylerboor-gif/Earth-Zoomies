import * as THREE from 'three'

// Dramatic low golden-hour Mediterranean sun raking across Helios, marble piers, harbor quay & hillside villas!
const SUN = new THREE.Vector3(-0.74, 0.28, -0.60).normalize()
const HAZE = new THREE.Color('#d2c0a8')
const FOG_DENSITY = 0.00034
const TAU = Math.PI * 2

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Coastal Mediterranean bay terrain with rugged limestone ridges, tiered hillside slopes & protected Mandraki basin
function islandHeight(x, z) {
  const basinDist = Math.hypot(x * 0.78, (z - 32) * 1.15)
  const harborMouth = Math.abs(x) < 30 && z < 75
  if (harborMouth) return -7.5

  const southRise = THREE.MathUtils.smoothstep(z, 76, 138)
  const bayCurve = Math.hypot(x * 0.52, Math.max(0, 128 - z) * 0.92)
  const landMask = Math.max(
    southRise,
    THREE.MathUtils.smoothstep(basinDist, 108, 170) * THREE.MathUtils.smoothstep(z, -24, 65),
  )
  if (landMask <= 0.001) return -7.5

  const acropolis = Math.exp(-((x / 84) ** 2 + ((z - 185) / 68) ** 2)) * 17.5
  const ridgeA = Math.sin(x * 0.0058 + 0.5) ** 2 * 34 + Math.cos(z * 0.0046 - x * 0.0035) ** 2 * 28
  const ridgeB = Math.abs(Math.sin(x * 0.013 - z * 0.009)) * 11
  const coastalHills = THREE.MathUtils.smoothstep(z, 140, 480) * (18 + ridgeA + ridgeB)
  const headland = THREE.MathUtils.smoothstep(Math.abs(x), 122, 360) * THREE.MathUtils.smoothstep(z, -28, 115) * (
    16 + 22 * Math.sin(x * 0.0088 + z * 0.0068) ** 2 + 8 * Math.cos(x * 0.021) ** 2
  )
  const rockyCrags = (
    Math.sin(x * 0.036 + z * 0.029) * 1.8
    + Math.cos(x * 0.021 - z * 0.027) * 2.5
    + Math.sin(x * 0.072 - z * 0.064) * 0.85
  ) * THREE.MathUtils.smoothstep(bayCurve, 65, 175)

  const landElevation = Math.max(2.2, 3.6 + acropolis + coastalHills + headland + rockyCrags)
  return THREE.MathUtils.lerp(-7.5, landElevation, landMask)
}

function aegeanSkyDome() {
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
          p = p * 2.06 + vec2(11.3, 6.9);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 r = normalize(vRay);
        float y = max(r.y, 0.0);
        float towardSun = clamp(dot(r, sun), 0.0, 1.0);

        vec3 horizonCol = mix(haze, vec3(0.98, 0.72, 0.44), pow(towardSun, 1.8) * 0.78);
        vec3 midSky = vec3(0.12, 0.42, 0.74);
        vec3 zenith = vec3(0.03, 0.14, 0.40);
        vec3 sky = mix(horizonCol, midSky, smoothstep(0.01, 0.28, y));
        sky = mix(sky, zenith, smoothstep(0.24, 0.88, y));

        sky += vec3(0.58, 0.25, 0.08) * pow(1.0 - y, 6.0) * (0.28 + 0.72 * pow(towardSun, 2.2));
        sky += vec3(0.68, 0.36, 0.10) * pow(towardSun, 10.0) * (1.0 - 0.50 * y);
        sky += vec3(1.18, 0.68, 0.24) * pow(towardSun, 52.0);
        sky += vec3(1.95, 1.22, 0.55) * pow(towardSun, 260.0);
        sky += vec3(6.2, 4.8, 2.8) * smoothstep(0.99976, 0.99991, towardSun);

        vec2 uv = r.xz / max(r.y + 0.16, 0.04);
        vec2 cUv = uv * 0.78 + vec2(clock * 0.0020, -clock * 0.0007);
        float c = fbm(cUv + vec2(3.4, -7.2));
        float mask = smoothstep(0.53, 0.75, c) * smoothstep(0.03, 0.15, y) * (1.0 - smoothstep(0.32, 0.76, y));
        vec3 cloudLit = mix(vec3(0.96, 0.88, 0.78), vec3(1.0, 0.70, 0.38), pow(towardSun, 1.3));
        vec3 cloudShadow = vec3(0.36, 0.40, 0.52);
        sky = mix(sky, mix(cloudShadow, cloudLit, clamp(0.42 + pow(towardSun, 1.2) * 0.60 + y * 0.48, 0.0, 1.0)), mask * 0.64);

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

// Photorealistic Reactive Aegean Sea: Non-uniform graded mesh (fine ~4.5m grid across harbor & bay for real 3D wave displacement!),
// multi-octave FBM wave normals, translucent turquoise shoals with underwater caustics, organic wispy shoreline foam lace,
// golden-hour sun sparkle, AND real-time reactive water wakes + hover downwash ripples under the flying player!
const WAKE_NODES = 8

function createGradedSeaGeometry() {
  const axis = (inner, outer, fine, coarse) => {
    const pts = []
    for (let a = -outer; a < -inner; a += coarse) pts.push(a)
    for (let a = -inner; a < inner; a += fine) pts.push(a)
    for (let a = inner; a <= outer; a += coarse) pts.push(a)
    return pts
  }
  const xs = axis(320, 1800, 5.5, 42)
  const zs = axis(320, 1800, 5.5, 42)
  const positions = []
  const indices = []
  for (let row = 0; row < zs.length; row++) {
    for (let col = 0; col < xs.length; col++) {
      positions.push(xs[col], 0, zs[row])
      if (!row || !col) continue
      const d = row * xs.length + col
      const a = d - xs.length - 1
      indices.push(a, d - 1, d - xs.length, d - 1, d, d - xs.length)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function aegeanSeaMesh() {
  const geo = createGradedSeaGeometry()
  const wakeUniforms = Array.from({ length: WAKE_NODES }, () => new THREE.Vector4(0, -9999, 10, 0))
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      clock: { value: 0 },
      sun: { value: SUN },
      haze: { value: HAZE },
      uPilotPos: { value: new THREE.Vector3(0, 120, -200) },
      uPilotVel: { value: new THREE.Vector3(0, 0, 1) }, // x = dirX, y = speed, z = dirZ
      uWake: { value: wakeUniforms },
    },
    vertexShader: `
      uniform float clock;
      uniform vec3 uPilotPos;
      uniform vec3 uPilotVel;
      uniform vec4 uWake[${WAKE_NODES}];
      varying vec3 vWorldPos;
      varying float vWave;
      varying float vDisturb;
      void main() {
        vec3 p = position;
        float dist = length(p.xz);
        float atten = 1.0 - smoothstep(180.0, 980.0, dist);
        float w1 = sin(p.x * 0.08 + p.z * 0.065 + clock * 1.40) * 0.28;
        float w2 = cos(p.x * 0.15 - p.z * 0.11 - clock * 1.85) * 0.18;
        float w3 = sin(p.z * 0.26 + p.x * 0.13 + clock * 2.45) * 0.09;
        float baseWave = (w1 + w2 + w3) * atten;

        // Real-time 3D aerodynamic water displacement under the flying player!
        float prox = 1.0 - smoothstep(1.0, 46.0, max(0.0, uPilotPos.y));
        float speedNorm = clamp(uPilotVel.y / 140.0, 0.0, 1.0);
        vec2 dp = p.xz - uPilotPos.xz;
        float rPilot = length(dp);
        float downwash = 0.0;
        float disturb = 0.0;
        if (prox > 0.005 && rPilot < 95.0) {
          float bowlRadius = mix(9.0, 18.0, speedNorm) + uPilotPos.y * 0.28;
          // Depressed aerodynamic blast crater right beneath the player + raised curling rim
          float trough = -exp(-pow(rPilot / max(4.0, bowlRadius * 0.65), 2.0)) * (0.65 + speedNorm * 1.35);
          float rim = exp(-pow((rPilot - bowlRadius * 1.15) / max(3.5, bowlRadius * 0.45), 2.0)) * (0.48 + speedNorm * 1.15);
          float rings = sin(rPilot * 0.78 - clock * (7.5 + speedNorm * 5.0)) * exp(-rPilot / (24.0 + speedNorm * 22.0)) * (0.28 + 0.18 * (1.0 - speedNorm));
          downwash = (trough + rim + rings) * prox;
          disturb = exp(-pow(rPilot / max(8.0, bowlRadius * 1.6), 2.0)) * prox;
        }

        // Trailing supersonic V-wake furrow carved behind the flying player
        for (int i = 0; i < ${WAKE_NODES}; i++) {
          vec4 wk = uWake[i];
          if (wk.w > 0.01) {
            float dw = length(p.xz - wk.xy);
            float rad = max(4.0, wk.z);
            if (dw < rad * 2.8) {
              float centerCut = -exp(-pow(dw / (rad * 0.52), 2.0)) * 0.82;
              float sideCrest = exp(-pow((dw - rad * 1.05) / (rad * 0.42), 2.0)) * 0.78;
              downwash += (centerCut + sideCrest) * wk.w;
              disturb = max(disturb, exp(-pow(dw / (rad * 1.35), 2.0)) * wk.w);
            }
          }
        }

        p.y += baseWave + downwash;
        vWave = w1 + w2 + downwash;
        vDisturb = clamp(disturb, 0.0, 1.5);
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
      varying float vWave;
      varying float vDisturb;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.05 + vec2(13.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      float sdBox(vec2 p, vec2 c, vec2 b) {
        vec2 d = abs(p - c) - b;
        return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
      }

      void main() {
        vec2 p = vWorldPos.xz;

        // Multi-scale organic FBM wave height & finite-difference normal (real Mediterranean chop!)
        vec2 uvA = p * 0.14 + vec2(clock * 0.24, clock * 0.16);
        vec2 uvB = p * 0.34 + vec2(-clock * 0.30, clock * 0.22);
        float h0 = fbm(uvA) * 0.65 + fbm(uvB) * 0.35;
        float hx = fbm(uvA + vec2(0.08, 0.0)) * 0.65 + fbm(uvB + vec2(0.12, 0.0)) * 0.35;
        float hz = fbm(uvA + vec2(0.0, 0.08)) * 0.65 + fbm(uvB + vec2(0.0, 0.12)) * 0.35;

        // Player flight aerodynamic ripple & wake normal perturbation + frothy spray wake!
        vec2 wakeGrad = vec2(0.0);
        float pilotFoam = 0.0;
        float churnTurquoise = 0.0;
        float prox = 1.0 - smoothstep(1.0, 48.0, max(0.0, uPilotPos.y));
        float speedNorm = clamp(uPilotVel.y / 140.0, 0.0, 1.0);
        vec2 dp = p - uPilotPos.xz;
        float rPilot = length(dp);

        float fineSpray = fbm(p * 1.45 - vec2(clock * 0.65, -clock * 0.52));
        float coarseSpray = fbm(p * 0.52 + vec2(clock * 0.42, clock * 0.38));

        if (prox > 0.005 && rPilot < 95.0) {
          vec2 dirOut = dp / max(0.05, rPilot);
          float hoverRingR = mix(7.5, 16.0, speedNorm) + uPilotPos.y * 0.24;
          // Outward-racing circular downwash wave crests catching sunlight!
          float ripplePhase = rPilot * 1.15 - clock * (8.5 + speedNorm * 6.5) + coarseSpray * 2.4;
          float rippleSlope = cos(ripplePhase) * exp(-rPilot / (22.0 + speedNorm * 24.0)) * prox;
          wakeGrad += dirOut * rippleSlope * (0.42 + speedNorm * 0.38);

          // Frothy circular hover-blast mist ring directly beneath the player
          float blastRing = exp(-pow((rPilot - hoverRingR * 0.85) / max(3.0, hoverRingR * 0.42), 2.0));
          float blastCore = exp(-pow(rPilot / max(3.5, hoverRingR * 0.55), 2.0));
          float ringLace = smoothstep(0.28, 0.78, fineSpray * 0.65 + coarseSpray * 0.55);
          pilotFoam += (blastRing * 0.82 + blastCore * (0.38 + speedNorm * 0.52)) * ringLace * prox;
          churnTurquoise += (blastRing + blastCore) * prox * 0.72;
        }

        // Trailing supersonic V-wake froth & churning turquoise corridor behind the flying player
        for (int i = 0; i < ${WAKE_NODES}; i++) {
          vec4 wk = uWake[i];
          if (wk.w > 0.01) {
            vec2 dv = p - wk.xy;
            float dw = length(dv);
            float rad = max(4.0, wk.z);
            if (dw < rad * 2.5) {
              vec2 dirW = dv / max(0.05, dw);
              float edgeCrest = exp(-pow((dw - rad * 0.92) / (rad * 0.34), 2.0));
              float centerChurn = exp(-pow(dw / (rad * 0.68), 2.0));
              wakeGrad += dirW * (edgeCrest - centerChurn * 0.45) * wk.w * 0.55;
              float wakeLace = smoothstep(0.24, 0.76, fineSpray * 0.62 + coarseSpray * 0.58);
              pilotFoam += (edgeCrest * 0.95 + centerChurn * 0.48) * wakeLace * wk.w;
              churnTurquoise += (edgeCrest * 0.55 + centerChurn * 0.85) * wk.w;
            }
          }
        }

        vec3 normal = normalize(vec3((h0 - hx) * 1.9 + wakeGrad.x, 1.0, (h0 - hz) * 1.9 + wakeGrad.y));

        vec3 view = normalize(cameraPosition - vWorldPos);
        vec3 refl = reflect(-view, normal);

        float ndotv = max(0.0, dot(view, normal));
        float fresnel = 0.03 + 0.78 * pow(1.0 - ndotv, 4.4);
        float glint = pow(max(dot(refl, sun), 0.0), 74.0);
        float sparkle = pow(max(dot(refl, sun), 0.0), 420.0);

        // Exact signed distance to all Mandraki stone breakwaters, piers & southern quay!
        float dWestPier = sdBox(p, vec2(-51.5, 2.0), vec2(40.5, 16.0));
        float dEastPier = sdBox(p, vec2(51.5, 2.0), vec2(40.5, 16.0));
        float dWestArm  = sdBox(p, vec2(-105.0, 41.5), vec2(23.0, 53.5));
        float dEastArm  = sdBox(p, vec2(105.0, 41.5), vec2(23.0, 53.5));
        float dSouthQuay = sdBox(p, vec2(0.0, 116.5), vec2(135.0, 38.5));
        float dStructure = min(min(min(dWestPier, dEastPier), min(dWestArm, dEastArm)), dSouthQuay);

        // Translucent crystal-clear emerald shallows near piers & harbor basin -> deep rich sapphire Aegean Sea
        float shallowMask = 1.0 - smoothstep(0.0, 18.0, dStructure);
        float inBasin = 1.0 - smoothstep(35.0, 175.0, length(p - vec2(0.0, 34.0)));

        vec3 deepSapphire = vec3(0.012, 0.082, 0.21);
        vec3 midAegean = vec3(0.022, 0.20, 0.30);
        vec3 crystalShoal = vec3(0.048, 0.38, 0.40);
        vec3 aeratedWake = vec3(0.14, 0.56, 0.58);
        vec3 waterCol = mix(deepSapphire, midAegean, clamp(inBasin * 0.85 + h0 * 0.22, 0.0, 1.0));
        waterCol = mix(waterCol, crystalShoal, shallowMask * 0.72);
        waterCol = mix(waterCol, aeratedWake, clamp(churnTurquoise * 0.65, 0.0, 0.78));

        // Subtle animated underwater seabed sun-caustics visible through the crystal-clear harbor shallows!
        float caustic = pow(clamp(fbm(p * 0.42 + vec2(clock * 0.22, -clock * 0.18)), 0.0, 1.0), 3.0);
        waterCol += vec3(0.10, 0.24, 0.22) * caustic * (shallowMask * 0.85 + inBasin * 0.25);

        // Contact AO darkening right against vertical stone quay walls (grounds piers realistically into water!)
        float wallAO = 1.0 - smoothstep(0.0, 2.2, dStructure);
        waterCol *= 1.0 - wallAO * 0.36;

        vec3 skyRefl = mix(vec3(0.62, 0.56, 0.52), vec3(0.10, 0.34, 0.66), clamp(refl.y * 1.5, 0.0, 1.0));
        vec3 col = mix(waterCol, skyRefl, fresnel);
        col += glint * vec3(1.0, 0.68, 0.30) * 1.35 + sparkle * vec3(2.4, 1.85, 1.15);

        // Organic wispy FBM foam lace lapping smoothly against piers & quays + player flight spray froth!
        float foamNoise = fbm(p * 0.58 + vec2(clock * 0.18, -clock * 0.24));
        float fineLace = fbm(p * 1.85 - vec2(clock * 0.32, clock * 0.20));
        float wavePush = sin(dStructure * 1.35 - clock * 2.4 + foamNoise * 4.5) * 0.5 + 0.5;
        float foamBand = (1.0 - smoothstep(0.0, 3.6, dStructure)) * (0.55 + 0.45 * wavePush);
        float foamEdge = (1.0 - smoothstep(0.0, 0.85, dStructure)) * 0.85;
        float foamAlpha = smoothstep(0.46, 0.78, foamNoise * 0.65 + fineLace * 0.45 + foamBand * 0.55) * (1.0 - smoothstep(1.2, 4.2, dStructure));
        foamAlpha = clamp(max(foamAlpha, foamEdge * smoothstep(0.32, 0.72, fineLace)), 0.0, 0.82);
        float totalFoam = clamp(max(foamAlpha, pilotFoam * 0.92), 0.0, 0.92);
        col = mix(col, vec3(0.93, 0.96, 0.97), totalFoam);

        // Warm flickering firelight reflection in the harbor channel beneath Helios's elevated torch!
        float torchRefl = exp(-dot((p - vec2(11.4, -2.2)) * 0.036, (p - vec2(11.4, -2.2)) * 0.036));
        col += vec3(1.1, 0.56, 0.14) * torchRefl * (0.36 + 0.16 * sin(clock * 7.2 + h0 * 5.0));

        float d = length(cameraPosition - vWorldPos) * ${FOG_DENSITY};
        col = mix(col, haze, 1.0 - exp(-d * d));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Aegean Sea'
  return mesh
}

// Dynamic 3D Sea-Spray & Rooster-Tail Mist Plume kicked up off the Aegean Sea right beneath a low-flying player!
function createPilotWaterSpray(low) {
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
    uniforms: { sun: { value: SUN } },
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
      varying float vLife;
      void main() {
        if (vLife >= 0.99) discard;
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = exp(-d * d * 9.5) * (1.0 - smoothstep(0.28, 0.50, d));
        float fade = smoothstep(0.0, 0.14, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
        vec3 col = mix(vec3(0.95, 0.98, 1.0), vec3(0.84, 0.93, 0.96), vLife);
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
        const groundY = islandHeight(pilot.x, pilot.z)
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

// Lush Stratified Mediterranean Karst Limestone, Olive Maquis Scrub, Dry Golden Grass & Ancient Cobblestone Harbor Town Ground!
function createIslandTerrain(mats) {
  const axis = (inner, outer, fine, coarse) => {
    const pts = []
    for (let a = -outer; a < -inner; a += coarse) pts.push(a)
    for (let a = -inner; a < inner; a += fine) pts.push(a)
    for (let a = inner; a <= outer; a += coarse) pts.push(a)
    return pts
  }
  const xs = axis(280, 1180, 6.5, 30)
  const zs = axis(300, 1180, 6.5, 30)
  const positions = []
  const uvs = []
  const indices = []
  for (let row = 0; row < zs.length; row++) {
    for (let col = 0; col < xs.length; col++) {
      const x = xs[col]
      const z = zs[row]
      positions.push(x, islandHeight(x, z), z)
      uvs.push(x * 0.042, z * 0.042)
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

  const karst = mats?.karstPbr
  const mat = new THREE.MeshStandardMaterial({
    normalMap: karst ? karst.normalMap : null,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: karst ? karst.roughnessMap : null,
    roughness: karst ? 1.0 : 0.95,
    metalness: 0.01,
    envMapIntensity: 0.48,
  })
  mat.customProgramCacheKey = () => 'rhodes-island-pbr-v2'
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLandPos;\nvarying vec3 vLandNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLandPos = position;\nvLandNorm = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLandPos;
        varying vec3 vLandNorm;
        float landHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float landNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(landHash(i), landHash(i + vec2(1.0, 0.0)), u.x),
            mix(landHash(i + vec2(0.0, 1.0)), landHash(i + 1.0), u.x),
            u.y
          );
        }
        float landFbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * landNoise(p);
            p = p * 2.05 + vec2(7.1, 13.7);
            a *= 0.5;
          }
          return v;
        }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fbmLarge = landFbm(vLandPos.xz * 0.014);
        float fbmMed = landFbm(vLandPos.xz * 0.075);
        float fbmFine = landFbm(vLandPos.xz * 0.38);
        float strata = 0.5 + 0.5 * sin(vLandPos.y * 1.6 + fbmLarge * 5.0);

        // Rich earthy Aegean palette: sun-bleached karst limestone, deep olive maquis, dry golden grass & cobblestone village paths
        vec3 karstRock = mix(vec3(0.58, 0.52, 0.44), vec3(0.76, 0.70, 0.60), strata * 0.60 + fbmMed * 0.40);
        vec3 terraRossa = mix(vec3(0.42, 0.28, 0.18), vec3(0.58, 0.42, 0.27), fbmMed);
        vec3 oliveScrub = mix(vec3(0.14, 0.24, 0.10), vec3(0.27, 0.36, 0.15), fbmMed);
        vec3 dryGrass = mix(vec3(0.42, 0.42, 0.22), vec3(0.56, 0.50, 0.28), fbmFine);
        vec3 pebbleShore = mix(vec3(0.66, 0.58, 0.44), vec3(0.76, 0.68, 0.54), fbmFine);

        float slope = clamp(vLandNorm.y, 0.0, 1.0);
        float terraceBand = smoothstep(0.84, 0.96, abs(sin(vLandPos.y * 0.70 + fbmLarge * 1.4)));

        // Lush olive-green & dry-grass cover starts right above the rocky pebble shore (y > 2.2m — ZERO blank cream hillside!)
        vec3 veg = mix(oliveScrub, dryGrass, smoothstep(0.36, 0.72, fbmLarge));
        veg = mix(veg, terraRossa, smoothstep(0.62, 0.85, fbmMed) * 0.52);

        // Subtle stone cobblestone courtyard patches around the harbor town villas!
        float townZone = smoothstep(320.0, 180.0, abs(vLandPos.x)) * smoothstep(82.0, 118.0, vLandPos.z) * smoothstep(285.0, 210.0, vLandPos.z);
        float cobbleGrid = smoothstep(0.18, 0.32, abs(sin(vLandPos.x * 1.8) * sin(vLandPos.z * 1.8)));
        vec3 cobbleCol = mix(vec3(0.48, 0.42, 0.35), vec3(0.68, 0.61, 0.51), cobbleGrid * (0.7 + 0.3 * fbmFine));
        veg = mix(veg, cobbleCol, townZone * smoothstep(0.45, 0.72, fbmLarge) * 0.55);

        vec3 col = mix(karstRock, veg, smoothstep(0.72, 0.90, slope) * smoothstep(1.8, 5.2, vLandPos.y));
        col = mix(col, karstRock * 0.80, terraceBand * 0.40 * smoothstep(10.0, 26.0, vLandPos.y));
        col = mix(pebbleShore, col, smoothstep(0.2, 3.0, vLandPos.y));
        // Dark wet shingle right along the sea edge
        col *= mix(0.55, 1.0, smoothstep(-0.2, 1.8, vLandPos.y));
        // Crisp organic micro-texture detail so close-up terrain always reads tactile!
        col *= 0.80 + fbmMed * 0.22 + fbmFine * 0.16;
        diffuseColor.rgb *= col;
      `)
  }
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Rhodes Mediterranean hillside'
  mesh.receiveShadow = true
  return mesh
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
function createTriremes(group, mats, low) {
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
        deckIdx.push(d - 6, d - 5, d - 1, d - 1, d - 5, d)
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
        gl_FragColor = vec4(0.92, 0.96, 0.98, a);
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
  const bronzeRamMat = new THREE.MeshStandardMaterial({ color: '#d49e4e', metalness: 0.82, roughness: 0.34 })
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#bda37a', roughness: 0.94 })
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: '#f0e6d2', roughness: 0.72 })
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
  const routes = [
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
  for (let i = 0; i < (low ? 5 : 10); i++) {
    const sx = -68 + i * 15.2
    if (Math.abs(sx) < 16) continue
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
    skiff.position.set(sx, 0.05, 73.2 + (i % 2) * 1.4)
    skiff.rotation.y = (i % 3 - 1) * 0.16
    group.add(skiff)
    mooredSkiffs.push({ skiff, phase: i * 1.15 })
  }

  return {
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
        s.ship.position.set(x, Math.sin(clock * 1.8 + s.phase) * 0.16, z)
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

// Realistic Mediterranean Hipped Clay Roof geometry (outward/upward normals verified!)
function hippedRoofGeometry() {
  const positions = [
    // Front slope (-Z)
    -0.5, 0, -0.5,  0.26, 1, 0,   0.5, 0, -0.5,
    -0.5, 0, -0.5, -0.26, 1, 0,   0.26, 1, 0,
    // Back slope (+Z)
     0.5, 0,  0.5, -0.26, 1, 0,  -0.5, 0,  0.5,
     0.5, 0,  0.5,  0.26, 1, 0,  -0.26, 1, 0,
    // East hip (+X)
     0.5, 0, -0.5,  0.26, 1, 0,   0.5, 0,  0.5,
    // West hip (-X)
    -0.5, 0,  0.5, -0.26, 1, 0,  -0.5, 0, -0.5,
  ]
  const uvs = [
    0, 0,  0.76, 1,  1, 0,
    0, 0,  0.24, 1,  0.76, 1,
    0, 0,  0.76, 1,  1, 0,
    0, 0,  0.24, 1,  0.76, 1,
    0, 0,  0.5,  1,  1, 0,
    0, 0,  0.5,  1,  1, 0,
  ]
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

// Merge helper preserving UVs, normals, and vertex color AO for botanical foliage cards & branching trunks!
function mergeTexturedParts(parts) {
  const positions = []
  const normals = []
  const uvs = []
  const colors = []
  const indices = []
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

// High-craft Layered Botanical Mediterranean Trees (Real feathery alpha-tested foliage cards + gnarled branching trunks — ZERO mushroom spheres!)
function createBotanicalTreeGeometries() {
  // 1. Mediterranean Umbrella Stone Pine: curved trunk + 3 upper boughs + layered spreading pine-needle canopy cards
  const pineTrunkParts = []
  const trunk = new THREE.CylinderGeometry(0.24, 0.44, 6.2, 7)
  trunk.translate(0, 3.1, 0)
  pineTrunkParts.push({ geo: trunk })
  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * TAU + 0.4
    const limb = new THREE.CylinderGeometry(0.11, 0.22, 2.8, 5)
    limb.rotateZ(0.62)
    limb.rotateY(ang)
    limb.translate(Math.cos(ang) * 0.85, 6.2, Math.sin(ang) * 0.85)
    pineTrunkParts.push({ geo: limb })
  }
  const pineTrunkGeo = mergeTexturedParts(pineTrunkParts)

  const pineCanopyParts = []
  const layers = [
    [0, 7.6, 0, 6.4, 0.0, 0.0, 0.0, [1.05, 1.05, 0.98]],
    [0, 6.9, 0, 7.2, 0.14, 0.7, 0.08, [0.92, 0.94, 0.88]],
    [0, 6.3, 0, 6.6, -0.14, 1.5, -0.10, [0.76, 0.80, 0.74]],
    [1.6, 7.1, 0.8, 4.4, 0.25, 0.4, -0.22, [0.98, 1.0, 0.94]],
    [-1.7, 7.0, -0.6, 4.5, -0.22, 1.9, 0.24, [0.88, 0.92, 0.86]],
    [0.2, 7.2, -1.6, 4.2, -0.26, 2.5, -0.12, [0.94, 0.96, 0.90]],
    // Crossed vertical-angled bough slices so the pine crown has lush 3D volume from eye level too!
    [0, 6.9, 0, 5.4, 1.15, 0.2, 0.0, [0.86, 0.90, 0.84]],
    [0, 6.9, 0, 5.4, 1.15, 1.75, 0.0, [0.84, 0.88, 0.82]],
  ]
  for (const [x, y, z, sz, rx, ry, rz, shade] of layers) {
    const p = new THREE.PlaneGeometry(sz, sz)
    p.rotateX(-Math.PI / 2 + rx)
    p.rotateZ(rz)
    p.rotateY(ry)
    p.translate(x, y, z)
    pineCanopyParts.push({ geo: p, shade })
  }
  const pineCanopyGeo = mergeTexturedParts(pineCanopyParts)

  // 2. Silvery-Green Aegean Olive Tree: gnarled split trunk + dense intersecting olive leaf spray cards
  const oliveTrunkParts = []
  const oBase = new THREE.CylinderGeometry(0.26, 0.48, 2.4, 6)
  oBase.translate(0, 1.2, 0)
  oliveTrunkParts.push({ geo: oBase })
  for (let b = 0; b < 2; b++) {
    const limb = new THREE.CylinderGeometry(0.12, 0.22, 1.8, 5)
    limb.rotateZ(b === 0 ? 0.48 : -0.52)
    limb.translate(b === 0 ? 0.45 : -0.45, 2.5, 0)
    oliveTrunkParts.push({ geo: limb })
  }
  const oliveTrunkGeo = mergeTexturedParts(oliveTrunkParts)

  const oliveCanopyParts = []
  const oliveCards = [
    [0, 4.1, 0, 4.8, 0.05, 0.0, [1.04, 1.05, 1.00]],
    [0, 3.4, 0, 5.2, 0.18, 1.1, [0.88, 0.90, 0.85]],
    [0.9, 3.6, 0.6, 3.6, 0.65, 0.4, [0.96, 0.98, 0.92]],
    [-1.0, 3.5, -0.5, 3.8, 0.72, 2.2, [0.86, 0.88, 0.82]],
    [0, 3.5, 0, 4.4, 1.25, 0.5, [0.84, 0.88, 0.82]],
    [0, 3.5, 0, 4.4, 1.25, 2.1, [0.80, 0.84, 0.78]],
  ]
  for (const [x, y, z, sz, rx, ry, shade] of oliveCards) {
    const p = new THREE.PlaneGeometry(sz, sz)
    p.rotateX(-Math.PI / 2 + rx)
    p.rotateY(ry)
    p.translate(x, y, z)
    oliveCanopyParts.push({ geo: p, shade })
  }
  const oliveCanopyGeo = mergeTexturedParts(oliveCanopyParts)

  // 3. Slender Feathered Italian Cypress: 3 radially crossed vertical botanical frond cards + dark trunk stem!
  const cypressTrunkGeo = new THREE.CylinderGeometry(0.16, 0.30, 2.0, 6)
  cypressTrunkGeo.translate(0, 1.0, 0)

  const cypressParts = []
  for (let c = 0; c < 3; c++) {
    const p = new THREE.PlaneGeometry(3.2, 10.6)
    p.translate(0, 6.2, 0)
    p.rotateY((c / 3) * Math.PI)
    cypressParts.push({ geo: p, shade: c === 0 ? [1.0, 1.0, 0.98] : [0.86, 0.90, 0.86] })
  }
  const cypressCanopyGeo = mergeTexturedParts(cypressParts)

  return {
    pineTrunkGeo, pineCanopyGeo,
    oliveTrunkGeo, oliveCanopyGeo,
    cypressTrunkGeo, cypressCanopyGeo,
  }
}

// High-resolution Stratified Aegean Karst Limestone Sea-Crags (crisp horizontal geological ledges, NEVER low-poly brown turds!)
function createLimestoneCragGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 3)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const ang = Math.atan2(z, x)
    // Sharp horizontal sedimentary karst limestone terraces + craggy angular clefts
    const ledge = Math.sin(y * 10.5) * 0.14 + Math.sin(y * 22.0 + ang * 2.0) * 0.05
    const crag = 1.0 + ledge + 0.18 * Math.cos(ang * 3.0 + y * 1.6) + 0.10 * Math.sin(ang * 5.0 - y * 2.4)
    // Flatten the upper wave-weathered limestone shelf slightly while keeping dramatic cliff sides
    const sy = y > 0.35 ? 0.35 + (y - 0.35) * 0.58 : (y < 0 ? y * 0.65 : y)
    pos.setXYZ(i, x * crag * 1.25, sy + 0.25, z * crag * 1.08)
  }
  geo.computeVertexNormals()
  return geo
}

// Authentic Rhodes Harbor City: Fortified Ashlar Ramparts, Watchtowers, Acropolis Temple, Windmills, Shuttered Villas & Waterfront Market!
function buildGreekCityAndAcropolis(group, mats, low) {
  const city = new THREE.Group()
  city.name = 'Ancient City & Acropolis of Rhodes'
  group.add(city)

  const addSolid = (x, y, z, w, h, d, mat, shadow = !low) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y + h * 0.5, z)
    mesh.receiveShadow = true
    mesh.castShadow = shadow
    city.add(mesh)
    return mesh
  }

  // 1. South Waterfront Marble Quay, Seawall Arms & Upper Acropolis Terrace (1:1 with HARBOR_STRUCTURES, world-scale stone blocks!)
  addSolid(0, -2, 116.5, 270, 5.4, 77, mats.marble)
  addSolid(-105, -2, 41.5, 46, 6.0, 107, mats.marble)
  addSolid(105, -2, 41.5, 46, 6.0, 107, mats.marble)
  addSolid(0, 3.4, 170, 112, 14.1, 70, mats.warmMarble)

  // Fortified Rhodian Harbor Seawall Corner Bastion Towers framing Mandraki Harbor
  for (const side of [-1, 1]) {
    const bastion = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 9.2, 15.5, 20), mats.warmMarble)
    bastion.position.set(side * 102, 11.2, -4)
    bastion.castShadow = !low
    bastion.receiveShadow = true
    const cornice = new THREE.Mesh(new THREE.CylinderGeometry(8.9, 8.4, 1.3, 20), mats.marble)
    cornice.position.set(side * 102, 19.2, -4)
    cornice.castShadow = !low
    const capRoof = new THREE.Mesh(new THREE.ConeGeometry(8.6, 3.4, 20), mats.terracotta)
    capRoof.position.set(side * 102, 21.4, -4)
    capRoof.castShadow = !low
    city.add(bastion, cornice, capRoof)
  }

  // Grand ceremonial marble steps ascending from harbor promenade to Acropolis (z = 106..135)
  const steps = 24
  for (let s = 0; s < steps; s++) {
    const frac = (s + 0.5) / steps
    const sh = 14.1 * frac
    const sz = 106 + frac * 29
    addSolid(0, 3.4, sz, 26, sh, 29 / steps + 0.25, s % 2 ? mats.marble : mats.warmMarble, false)
  }

  // Lively Ancient Greek Harbor Waterfront Market Stalls, Striped Awnings, Amphorae & Crates along the South Quay!
  const woodPostMat = new THREE.MeshStandardMaterial({ color: '#5c3c22', roughness: 0.88 })
  const crateMat = new THREE.MeshStandardMaterial({ color: '#8a623c', roughness: 0.86 })
  const amphoraMat = new THREE.MeshStandardMaterial({ color: '#b55e38', roughness: 0.78 })
  const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 3.2, 6)
  const awningGeo = new THREE.PlaneGeometry(5.8, 3.8)
  awningGeo.rotateX(-Math.PI / 2 + 0.22)
  const amphoraPts = [
    [0.05, 0], [0.22, 0.22], [0.36, 0.65], [0.28, 1.05], [0.14, 1.28], [0.22, 1.44], [0.16, 1.44],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const amphoraGeo = new THREE.LatheGeometry(amphoraPts, 10)

  const stallXs = [-78, -64, -48, -32, 32, 48, 64, 78]
  for (const [idx, sx] of stallXs.entries()) {
    const stall = new THREE.Group()
    stall.position.set(sx, 3.4, 83.5)
    for (const px of [-2.6, 2.6]) {
      for (const pz of [-1.5, 1.5]) {
        const post = new THREE.Mesh(postGeo, woodPostMat)
        post.position.set(px, 1.6, pz)
        post.castShadow = !low
        stall.add(post)
      }
    }
    const canopy = new THREE.Mesh(awningGeo, mats.sailMats[idx % mats.sailMats.length])
    canopy.position.set(0, 3.25, 0)
    canopy.castShadow = !low
    canopy.receiveShadow = true
    stall.add(canopy)

    // Merchant cargo crates & stacked terracotta wine amphorae under each market awning
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.3), crateMat)
    crate.position.set(-1.1, 0.55, 0.3)
    crate.castShadow = !low
    stall.add(crate)
    for (let a = 0; a < 3; a++) {
      const jar = new THREE.Mesh(amphoraGeo, amphoraMat)
      jar.position.set(0.8 + a * 0.62, 0, -0.3 + (a % 2) * 0.55)
      jar.castShadow = !low
      stall.add(jar)
    }
    city.add(stall)
  }

  // 2. Monumental Pentelic Marble Acropolis Temple of Helios (z = 172, y = 17.5)
  const temple = new THREE.Group()
  temple.position.set(0, 17.5, 172)
  city.add(temple)

  for (let st = 0; st < 3; st++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(44 - st * 2.2, 0.85, 28 - st * 1.8), mats.marble)
    step.position.y = st * 0.85 + 0.42
    step.receiveShadow = true
    temple.add(step)
  }
  const colGeo = new THREE.CylinderGeometry(0.66, 0.84, 11.4, 14)
  const capGeo = new THREE.CylinderGeometry(1.04, 0.68, 0.52, 12)
  const baseY = 2.55
  for (let ix = 0; ix < 10; ix++) {
    for (let iz = 0; iz < 6; iz++) {
      if (ix > 0 && ix < 9 && iz > 0 && iz < 5) continue
      const cx = -18 + ix * 4.0
      const cz = -10.5 + iz * 4.2
      const col = new THREE.Mesh(colGeo, mats.marble)
      col.position.set(cx, baseY + 5.7, cz)
      col.castShadow = !low
      col.receiveShadow = true
      const cap = new THREE.Mesh(capGeo, mats.warmMarble)
      cap.position.set(cx, baseY + 11.55, cz)
      temple.add(col, cap)
    }
  }
  const cella = new THREE.Mesh(new THREE.BoxGeometry(26, 11.0, 13.5), mats.warmMarble)
  cella.position.set(0, baseY + 5.5, 0)
  cella.castShadow = !low
  cella.receiveShadow = true
  const entablature = new THREE.Mesh(new THREE.BoxGeometry(41.5, 2.2, 25.5), mats.marble)
  entablature.position.set(0, baseY + 12.9, 0)
  const goldFrieze = new THREE.Mesh(new THREE.BoxGeometry(41.9, 0.55, 25.9), mats.sunGold)
  goldFrieze.position.set(0, baseY + 12.8, 0)
  temple.add(cella, entablature, goldFrieze)

  const pedShape = new THREE.Shape()
  pedShape.moveTo(-21.6, 0)
  pedShape.lineTo(21.6, 0)
  pedShape.lineTo(0, 5.4)
  pedShape.closePath()
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, { depth: 26.8, bevelEnabled: true, bevelSize: 0.15, bevelThickness: 0.15 })
  pedGeo.translate(0, baseY + 14.0, -13.4)
  const roof = new THREE.Mesh(pedGeo, mats.terracotta)
  roof.castShadow = !low
  roof.receiveShadow = true
  temple.add(roof)

  // 3. Authentic Mandraki Harbor Stone Windmills (12-spar triangular jib-sail wheels!)
  const windmills = []
  const millSpecs = [
    { x: -102, z: 22, y: 4.0, yaw: 0.18 },
    { x: -102, z: 50, y: 4.0, yaw: 0.12 },
    { x: 102, z: 24, y: 4.0, yaw: -0.18 },
    { x: 102, z: 52, y: 4.0, yaw: -0.12 },
  ]
  const towerGeo = new THREE.CylinderGeometry(2.75, 3.65, 11.6, 18)
  const balconyGeo = new THREE.CylinderGeometry(3.25, 3.05, 0.55, 18)
  const capConeGeo = new THREE.ConeGeometry(3.15, 3.3, 18)
  const sparGeo = new THREE.CylinderGeometry(0.06, 0.09, 6.2, 5)
  sparGeo.translate(0, 3.1, 0)

  const jibShape = new THREE.Shape()
  jibShape.moveTo(0.10, 1.0)
  jibShape.lineTo(0.10, 5.95)
  jibShape.lineTo(1.75, 5.15)
  jibShape.closePath()
  const jibGeo = new THREE.ShapeGeometry(jibShape)
  const clothMat = new THREE.MeshStandardMaterial({ color: '#f0e4cc', roughness: 0.84, side: THREE.DoubleSide })
  const shingleCapMat = new THREE.MeshStandardMaterial({ color: '#634832', roughness: 0.90 })

  for (const [idx, m] of millSpecs.entries()) {
    const mill = new THREE.Group()
    mill.position.set(m.x, m.y, m.z)
    mill.rotation.y = m.yaw

    const tower = new THREE.Mesh(towerGeo, mats.windmillStone)
    tower.position.y = 5.8
    tower.castShadow = !low
    tower.receiveShadow = true

    const balcony = new THREE.Mesh(balconyGeo, woodPostMat)
    balcony.position.y = 11.55

    const cone = new THREE.Mesh(capConeGeo, shingleCapMat)
    cone.position.y = 13.35
    cone.castShadow = !low

    const hub = new THREE.Group()
    hub.position.set(0, 10.6, -3.25)
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 1.4, 10), woodPostMat)
    axle.rotation.x = Math.PI / 2
    hub.add(axle)

    const outerRim = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.06, 6, 36), woodPostMat)
    hub.add(outerRim)

    for (let b = 0; b < 12; b++) {
      const ang = (b / 12) * TAU
      const arm = new THREE.Group()
      arm.rotation.z = ang
      const spar = new THREE.Mesh(sparGeo, woodPostMat)
      const cloth = new THREE.Mesh(jibGeo, clothMat)
      cloth.position.z = 0.06
      cloth.rotation.y = 0.24
      arm.add(spar, cloth)
      hub.add(arm)
    }

    mill.add(tower, balcony, cone, hub)
    city.add(mill)
    windmills.push({ hub, speed: 0.36 + idx * 0.05 })
  }

  // 4. Authentic Textured Greek Harbor Villas, Hipped Clay Barrel-Tile Roofs & Flat Cycladic Terrace Houses
  const rand = seededRandom(73912)
  const wallRows = []
  const hipRoofRows = []
  const parapetRows = []
  const villaCount = low ? 115 : 235

  for (let i = 0; i < villaCount; i++) {
    const x = -305 + rand() * 610
    const z = 96 + rand() * 275
    if (Math.abs(x) < 62 && z > 102 && z < 216) continue
    if (Math.abs(x) < 28 && z < 118) continue
    const groundY = islandHeight(x, z)
    if (groundY < 2.2) continue
    const w = 7.2 + rand() * 11.0
    const d = 6.4 + rand() * 9.6
    const h = 5.4 + rand() * 8.4
    const yaw = (rand() - 0.5) * 0.28 + (rand() > 0.72 ? Math.PI / 2 : 0)

    const wallShade = ['#f2e8d6', '#ebd9bf', '#e8ceb2', '#ede3d4', '#e2cba8'][i % 5]
    const roofShade = ['#e59d7a', '#d88864', '#eca984', '#ce7c5a'][i % 4]

    wallRows.push([x, groundY + h * 0.5 - 1.2, z, w, h, d, wallShade, yaw])
    if (i % 4 === 0) {
      parapetRows.push([x, groundY + h - 0.95, z, w * 1.03, 0.72, d * 1.03, '#d6c5ab', yaw])
    } else {
      hipRoofRows.push([x, groundY + h - 1.22, z, w * 1.08, 1.8 + rand() * 1.1, d * 1.08, roofShade, yaw])
    }
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  const hipGeo = hippedRoofGeometry()

  const makeInst = (name, geo, mat, rows, shadow = false) => {
    const mesh = new THREE.InstancedMesh(geo, mat, rows.length)
    const obj = new THREE.Object3D()
    const col = new THREE.Color()
    for (const [idx, r] of rows.entries()) {
      const [x, y, z, sx, sy, sz, shade, yaw = 0] = r
      obj.position.set(x, y, z)
      obj.scale.set(sx, sy, sz)
      obj.rotation.set(0, yaw, 0)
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

  city.add(
    makeInst('Rhodes Greek shuttered villas', boxGeo, mats.villaWall, wallRows, !low),
    makeInst('Rhodes clay barrel-tile roofs', hipGeo, mats.villaRoof, hipRoofRows, !low),
    makeInst('Rhodes rooftop terrace parapets', boxGeo, mats.warmMarble, parapetRows, false),
  )

  // 5. Real Layered Botanical Umbrella Stone Pines, Gnarled Olive Trees, Feathered Cypresses & Sun-Bleached Karst Sea-Crags!
  const {
    pineTrunkGeo, pineCanopyGeo,
    oliveTrunkGeo, oliveCanopyGeo,
    cypressTrunkGeo, cypressCanopyGeo,
  } = createBotanicalTreeGeometries()
  const rockGeo = createLimestoneCragGeometry()

  const pineRows = []
  const oliveRows = []
  const cypressRows = []
  const rockRows = []

  for (let i = 0; i < (low ? 150 : 320); i++) {
    const x = -325 + rand() * 650
    const z = 84 + rand() * 295
    if (Math.abs(x) < 20 && z < 142) continue
    if (Math.abs(x) < 26 && z > 152 && z < 194) continue
    const gy = islandHeight(x, z)
    if (gy < 2.6) continue
    const sc = 0.85 + rand() * 0.78
    const shade = ['#ffffff', '#eef4e2', '#dfebd2', '#f4f2de'][i % 4]
    const kind = rand()
    if (kind < 0.42) {
      pineRows.push([x, gy - 0.5, z, sc, sc * (0.9 + rand() * 0.28), sc, shade, rand() * TAU])
    } else if (kind < 0.72) {
      oliveRows.push([x, gy - 0.4, z, sc * 1.15, sc, sc * 1.15, shade, rand() * TAU])
    } else {
      cypressRows.push([x, gy - 0.4, z, sc * 0.92, sc * (0.95 + rand() * 0.45), sc * 0.92, shade, rand() * TAU])
    }
  }

  // Sun-bleached pale Rhodian karst limestone sea-crags hugging the coastal headlands (well south of open-water ship lanes!)
  for (let i = 0; i < (low ? 28 : 54); i++) {
    const side = i % 2 === 0 ? -1 : 1
    const rx = side * (134 + rand() * 245)
    const rz = -36 + rand() * 220
    const ry = Math.max(-2.2, islandHeight(rx, rz))
    rockRows.push([rx, ry - 1.1, rz, 6 + rand() * 14, 3.5 + rand() * 9.5, 5 + rand() * 13, ['#e8e1d2', '#ded6c6', '#d4cbb8'][i % 3], rand() * TAU])
  }

  city.add(
    makeInst('Mediterranean pine trunks', pineTrunkGeo, mats.barkMat, pineRows, !low),
    makeInst('Mediterranean umbrella pine foliage', pineCanopyGeo, mats.pineFoliageMat, pineRows, !low),
    makeInst('Aegean olive trunks', oliveTrunkGeo, mats.barkMat, oliveRows, !low),
    makeInst('Aegean olive foliage', oliveCanopyGeo, mats.oliveFoliageMat, oliveRows, !low),
    makeInst('Mediterranean cypress trunks', cypressTrunkGeo, mats.barkMat, cypressRows, false),
    makeInst('Mediterranean cypress foliage', cypressCanopyGeo, mats.cypressFoliageMat, cypressRows, !low),
    makeInst('Aegean coastal karst limestone crags', rockGeo, mats.limestone, rockRows, !low),
  )

  return {
    update(clock) {
      for (const w of windmills) w.hub.rotation.z = -clock * w.speed
    },
  }
}

// Soaring white Aegean seagulls gliding around Helios & harbor
function createSeagulls(low) {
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
        float d = length(mv.xyz) * ${FOG_DENSITY};
        vFog = 1.0 - exp(-d * d);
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

export function createRhodesHarbor(scene, mats, { quality = 'balanced' } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Rhodes Aegean Harbor Landscape'
  scene.add(group)

  const previousBackground = scene.background
  const previousFog = scene.fog
  const background = HAZE.clone()
  const fog = new THREE.FogExp2(HAZE, FOG_DENSITY)
  scene.background = background
  scene.fog = fog

  const sky = aegeanSkyDome()
  const sea = aegeanSeaMesh()
  const spray = createPilotWaterSpray(low)
  const land = createIslandTerrain(mats)
  const gulls = createSeagulls(low)
  group.add(sky, sea, spray.points, land, gulls)

  const ships = createTriremes(group, mats, low)
  const city = buildGreekCityAndAcropolis(group, mats, low)

  // Cinematic Golden-Hour Three-Point Aegean Lighting Rig with razor-crisp cast shadows!
  const sun = new THREE.DirectionalLight('#ffca82', 3.85)
  sun.position.copy(SUN).multiplyScalar(250)
  sun.target.position.set(0, 14, 38)
  sun.position.add(sun.target.position)
  sun.castShadow = true
  sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048)
  sun.shadow.camera.left = -210
  sun.shadow.camera.right = 210
  sun.shadow.camera.bottom = -180
  sun.shadow.camera.top = 180
  sun.shadow.camera.near = 30
  sun.shadow.camera.far = 520
  sun.shadow.normalBias = 0.035
  sun.shadow.bias = -0.0003
  sun.shadow.radius = 2.0

  // Controlled cool Aegean sky & sea-bounce fill so sunlit golden surfaces contrast sharply with cool blue shadows!
  const seaBounce = new THREE.DirectionalLight('#4f9fd0', 0.34)
  seaBounce.position.set(80, 26, -150)
  const hemi = new THREE.HemisphereLight('#6ba4dc', '#4b3b28', 0.46)
  group.add(sun, sun.target, seaBounce, hemi)

  // Ring buffer tracking player flight wake trail over the Aegean Sea
  let wakeCursor = 0
  let lastWakeX = 0
  let lastWakeZ = -9999

  return {
    update(time, camera, pilot = null, dt = 1 / 60) {
      if (camera) sky.position.copy(camera.position)
      const clock = Number.isFinite(time) ? time : 0
      const stepDt = Math.min(0.1, Math.max(0.001, dt))
      sky.material.uniforms.clock.value = clock
      sea.material.uniforms.clock.value = clock
      gulls.material.uniforms.clock.value = clock

      // Update reactive water uniforms & trailing supersonic V-wake buffer!
      const wakeArr = sea.material.uniforms.uWake.value
      for (let i = 0; i < WAKE_NODES; i++) {
        if (wakeArr[i].w > 0.001) {
          wakeArr[i].z += stepDt * 7.5
          wakeArr[i].w = Math.max(0, wakeArr[i].w - stepDt * 0.42)
        }
      }
      if (pilot) {
        sea.material.uniforms.uPilotPos.value.set(pilot.x, pilot.y, pilot.z)
        const hSpd = Math.hypot(pilot.vx || 0, pilot.vz || 0)
        sea.material.uniforms.uPilotVel.value.set(
          hSpd > 0.1 ? pilot.vx / hSpd : 0,
          pilot.speed || 0,
          hSpd > 0.1 ? pilot.vz / hSpd : 1,
        )
        const prox = 1 - THREE.MathUtils.smoothstep(pilot.y, 1.5, 44)
        if (prox > 0.04 && (pilot.speed || 0) > 10 && islandHeight(pilot.x, pilot.z) < 0.8) {
          const moved = Math.hypot(pilot.x - lastWakeX, pilot.z - lastWakeZ)
          if (moved > 8.5) {
            const spdNorm = Math.min(1, (pilot.speed || 0) / 140)
            wakeArr[wakeCursor].set(pilot.x, pilot.z, 6.5 + spdNorm * 7.5, prox * (0.45 + spdNorm * 0.72))
            wakeCursor = (wakeCursor + 1) % WAKE_NODES
            lastWakeX = pilot.x
            lastWakeZ = pilot.z
          }
        }
      }
      spray.update(stepDt, pilot)
      ships.update(clock)
      city.update(clock)
    },
    dispose() {
      const resources = new Set()
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material) resources.add(node.material)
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
