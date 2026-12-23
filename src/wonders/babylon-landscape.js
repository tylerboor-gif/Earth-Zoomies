import * as THREE from 'three';

export const BABYLON_SUN = new THREE.Vector3(-0.72, 0.36, -0.59).normalize();
const SUN = BABYLON_SUN;
const HAZE = new THREE.Color('#e6bd8d');
const FOG_DENSITY = 0.00125;
const TAU = Math.PI * 2;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function riverCenter(z) {
  return -226 + 17 * Math.sin(z * 0.012 + 0.21) + 38 * Math.sin(z * 0.0034 - 0.33);
}

function riverCenterSlope(z) {
  return 17 * 0.012 * Math.cos(z * 0.012 + 0.21) + 38 * 0.0034 * Math.cos(z * 0.0034 - 0.33);
}

function riverWidth(z) {
  return 54 + 12 * Math.sin(z * 0.0067 + 0.60) + 7 * Math.cos(z * 0.018);
}

function skyDome() {
  const geometry = new THREE.SphereGeometry(3200, 48, 28);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: SUN }, haze: { value: HAZE }, clock: { value: 0 } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vec4(clip.xy, clip.w * 0.999999, clip.w);
      }
    `,
    fragmentShader: `
      uniform vec3 sun, haze;
      uniform float clock;
      varying vec3 ray;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float grain(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 s = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), s.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), s.x),
          s.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 4; i++) {
          v += a * grain(p);
          p = p * 2.07 + vec2(13.7, 7.3);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 r = normalize(ray);
        float y = max(r.y, 0.0);
        float towardSun = clamp(dot(r, sun), 0.0, 1.0);

        // Golden-hour desert sky: glowing apricot horizon -> warm turquoise -> deep azure zenith
        vec3 midSky = vec3(0.24, 0.50, 0.70);
        vec3 zenith = vec3(0.075, 0.21, 0.44);
        vec3 sky = mix(haze, midSky, smoothstep(0.015, 0.42, y));
        sky = mix(sky, zenith, smoothstep(0.30, 0.96, y));

        // Warm low-horizon golden band & Mie solar aureole
        sky += vec3(0.45, 0.21, 0.06) * pow(1.0 - y, 6.0) * (0.35 + 0.65 * pow(towardSun, 2.0));
        sky += vec3(0.54, 0.27, 0.08) * pow(towardSun, 7.0) * (1.0 - 0.62 * y);
        sky += vec3(0.75, 0.41, 0.14) * pow(towardSun, 36.0);
        sky += vec3(1.35, 0.82, 0.36) * pow(towardSun, 220.0);
        float disk = smoothstep(0.99978, 0.99992, towardSun);
        sky += vec3(5.2, 3.9, 2.2) * disk;

        // Layer 1: High wispy golden cirrus streaks
        vec2 uvHigh = r.xz / max(r.y + 0.14, 0.03);
        vec2 cirrusUv = vec2(uvHigh.x + uvHigh.y * 0.45, uvHigh.y) * vec2(0.52, 3.4);
        cirrusUv.x += clock * 0.0016;
        float cirrus = fbm(cirrusUv);
        float cirrusMask = smoothstep(0.55, 0.78, cirrus) * smoothstep(0.04, 0.20, y) * (1.0 - smoothstep(0.45, 0.86, y));
        vec3 cirrusCol = mix(vec3(0.88, 0.76, 0.66), vec3(1.0, 0.74, 0.46), pow(towardSun, 1.8));
        sky = mix(sky, cirrusCol, cirrusMask * 0.44);

        // Layer 2: Sun-rimmed distant cumulus banks along the horizon
        vec2 cumUv = r.xz / max(r.y + 0.22, 0.05) * 0.95;
        cumUv.x += clock * 0.0024;
        float cum = fbm(cumUv + vec2(4.2, -9.1));
        float cumMask = smoothstep(0.56, 0.74, cum) * smoothstep(0.02, 0.12, y) * (1.0 - smoothstep(0.24, 0.48, y));
        vec3 cumShadow = vec3(0.58, 0.46, 0.45);
        vec3 cumLit = mix(vec3(0.98, 0.86, 0.72), vec3(1.0, 0.72, 0.40), pow(towardSun, 1.5));
        float rim = smoothstep(0.54, 0.68, cum) * pow(towardSun, 1.3);
        vec3 cumCol = mix(cumShadow, cumLit, clamp(0.45 + rim * 0.75 + y * 1.1, 0.0, 1.0));
        sky = mix(sky, cumCol, cumMask * 0.56);

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  mesh.userData.skipGtao = true;
  return mesh;
}

// Subtle translucent volumetric sunbeams slanting across the gardens from the golden-hour sun.
function sunBeams() {
  const group = new THREE.Group();
  group.name = 'Golden sunbeams';
  const beamGeo = new THREE.PlaneGeometry(34, 155);
  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float clock;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float facing = pow(abs(dot(viewDir, vWorldNorm)), 1.35);
        float across = sin(vUv.x * 3.14159);
        across = pow(max(across, 0.0), 1.8);
        float vertical = smoothstep(0.0, 0.34, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
        float streak = 0.78 + 0.22 * sin(vUv.x * 15.0 + clock * 0.35 + vWorldPos.x * 0.05);
        float dist = length(cameraPosition - vWorldPos);
        float distFade = smoothstep(22.0, 75.0, dist) * (1.0 - smoothstep(260.0, 480.0, dist));
        float alpha = across * vertical * facing * streak * distFade * 0.072;
        gl_FragColor = vec4(1.0, 0.78, 0.44, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  // Orient each shaft along the sun vector with varied azimuth yaw so rays read cleanly from multiple views.
  const sunQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN);
  const configs = [
    { x: -34, y: 54, z: -26, yaw: 0.35, sx: 1.15 },
    { x: 18, y: 58, z: -12, yaw: -0.45, sx: 1.0 },
    { x: -12, y: 46, z: 24, yaw: 0.82, sx: 0.92 },
    { x: 42, y: 52, z: 10, yaw: 0.15, sx: 1.1 },
    { x: -48, y: 48, z: 52, yaw: -0.78, sx: 0.88 },
    { x: 6, y: 64, z: -48, yaw: 1.25, sx: 1.25 },
  ];
  for (const cfg of configs) {
    const mesh = new THREE.Mesh(beamGeo, material);
    mesh.position.set(cfg.x, cfg.y, cfg.z);
    mesh.scale.set(cfg.sx, 1, 1);
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), cfg.yaw);
    mesh.quaternion.copy(sunQuat).multiply(spin);
    mesh.renderOrder = 3;
    mesh.userData.skipGtao = true;
    group.add(mesh);
  }
  return { group, geometry: beamGeo, material };
}

function groundHeight(x, z) {
  const fromRiver = Math.abs(x - riverCenter(z));
  const riverEdge = riverWidth(z) * 0.52;
  const bed = (1 - THREE.MathUtils.smoothstep(fromRiver, riverEdge - 8, riverEdge + 7)) * -1.15;

  // Keep the Hanging Gardens precinct and Processional Way crisp and level,
  // then sculpt rolling desert dunes and distant tiered Mesopotamian sandstone mesas around the horizon.
  const radial = Math.hypot(x * 0.92, (z + 60) * 0.85);
  const distant = THREE.MathUtils.smoothstep(radial, 310, 820);
  const farRim = THREE.MathUtils.smoothstep(radial, 680, 1380);
  const rolling = distant * (4.2 + 7.5 * Math.sin(x * 0.0075 + z * 0.0055) ** 2 + 16.0 * Math.sin(z * 0.0038 - x * 0.0046) ** 4);

  // Terraced flat-top mesas ringing the far desert horizon
  const mesaWave = Math.sin(x * 0.0032 - z * 0.0029 + 0.8) * Math.cos(x * 0.0021 + z * 0.0037);
  const mesaPlateau = THREE.MathUtils.smoothstep(mesaWave, 0.08, 0.42) * 58 + THREE.MathUtils.smoothstep(mesaWave, 0.44, 0.72) * 34;
  const horizonRidge = farRim * (22 + mesaPlateau + 16 * Math.sin(x * 0.006 + z * 0.004) ** 2);

  const floodplain = THREE.MathUtils.smoothstep(fromRiver, riverEdge + 48, riverEdge + 145);
  return bed + (rolling + horizonRidge) * floodplain;
}

function terrainGeometry() {
  const axis = (inner, outer, fine, coarse) => {
    const points = [];
    for (let a = -outer; a < -inner; a += coarse) points.push(a);
    for (let a = -inner; a < inner; a += fine) points.push(a);
    for (let a = inner; a <= outer; a += coarse) points.push(a);
    return points;
  };
  const xSamples = axis(350, 1720, 4.6, 32);
  const zSamples = axis(420, 1750, 6.4, 32);
  const positions = [];
  const uvs = [];
  const indices = [];
  for (const [row, z] of zSamples.entries()) {
    for (const [col, x] of xSamples.entries()) {
      positions.push(x, groundHeight(x, z), z);
      uvs.push(x * 0.045, z * 0.045);
      if (!row || !col) continue;
      const d = row * xSamples.length + col;
      const a = d - xSamples.length - 1;
      indices.push(a, d - 1, d - xSamples.length, d - 1, d, d - xSamples.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function groundMaterial(mats) {
  const sandPbr = mats?.desertSandPbr;
  const material = new THREE.MeshStandardMaterial({
    normalMap: sandPbr ? sandPbr.normalMap : null,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: sandPbr ? sandPbr.roughnessMap : null,
    roughness: sandPbr ? 1.0 : 0.96,
    metalness: 0.0,
    envMapIntensity: 0.48,
  });
  material.customProgramCacheKey = () => 'babylon-ground-pbr-v2';
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 earth;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nearth = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 earth;

      float sandHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sandNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 s = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(sandHash(i), sandHash(i + vec2(1.0, 0.0)), s.x),
          mix(sandHash(i + vec2(0.0, 1.0)), sandHash(i + 1.0), s.x),
          s.y
        );
      }
      float sandMeander(float z) { return -226.0 + 17.0 * sin(z * 0.012 + 0.21) + 38.0 * sin(z * 0.0034 - 0.33); }
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = earth.xz;
      float range = distance(cameraPosition, earth);
      float nearDetail = 1.0 - smoothstep(50.0, 200.0, range);
      float fine = sandNoise(p * 0.72 + 8.9);
      float cloud = sandNoise(p * 0.014) * 0.70 + sandNoise(p * 0.052) * 0.30;

      // Warm golden-ochre Mesopotamian alluvial earth & sunlit desert dunes
      vec3 sand = mix(vec3(0.39, 0.25, 0.13), vec3(0.60, 0.42, 0.23), cloud);
      sand *= 0.95 + fine * 0.14;
      sand *= 1.0 + (sandHash(floor(p * 20.0)) - 0.44) * nearDetail * 0.08;

      // Stratified red-gold sandstone banding on distant mesas & hills
      float strata = 0.5 + 0.5 * sin(earth.y * 1.15 + cloud * 3.0);
      vec3 mesaRock = mix(vec3(0.46, 0.26, 0.14), vec3(0.64, 0.41, 0.22), strata);
      sand = mix(sand, mesaRock, smoothstep(6.0, 26.0, earth.y) * 0.78);

      // Lush irrigated emerald oasis pastures & date-palm groves along the Euphrates valley
      float river = abs(p.x - sandMeander(p.y));
      float lushBank = smoothstep(23.0, 38.0, river) * (1.0 - smoothstep(64.0, 145.0, river));
      float fieldStrips = 0.72 + 0.28 * sin(p.y * 0.065 + floor(p.x * 0.03) * 1.7);
      vec3 oasisGrass = mix(vec3(0.14, 0.26, 0.11), vec3(0.24, 0.38, 0.15), cloud * fieldStrips);
      sand = mix(sand, oasisGrass, lushBank * (0.48 + 0.44 * smoothstep(0.22, 0.76, cloud)));

      // Soft garden verge greenery circling the foot of the Hanging Gardens
      float gardenHalo = (1.0 - smoothstep(46.0, 96.0, length(p - vec2(0.0, 4.0)))) * smoothstep(32.0, 46.0, length(p - vec2(0.0, 4.0)));
      sand = mix(sand, vec3(0.17, 0.31, 0.13), gardenHalo * 0.52);

      // Sunlit Royal Processional Way flagstones with turquoise borders & golden centerline
      float main = (1.0 - smoothstep(12.2, 12.9, abs(p.x) + fine * 0.22))
        * smoothstep(49.0, 54.0, p.y) * (1.0 - smoothstep(188.0, 212.0, p.y));
      float crosswalk = (1.0 - smoothstep(3.5, 5.8, abs(p.y - 106.0 + sin(p.x * 0.024) * 1.8)))
        * smoothstep(16.0, 24.0, abs(p.x)) * (1.0 - smoothstep(155.0, 188.0, abs(p.x)));
      sand = mix(sand, mix(vec3(0.45, 0.31, 0.17), vec3(0.58, 0.42, 0.24), fine), crosswalk * 0.72);

      float border = smoothstep(9.2, 9.6, abs(p.x));
      float turquoiseTrim = smoothstep(8.4, 8.75, abs(p.x)) * (1.0 - smoothstep(9.35, 9.65, abs(p.x)));
      float centerRunner = 1.0 - smoothstep(1.35, 1.65, abs(p.x));
      float goldPiping = smoothstep(1.55, 1.72, abs(p.x)) * (1.0 - smoothstep(1.92, 2.08, abs(p.x)));

      vec2 block = p / vec2(2.55, 2.10);
      block.x += mod(floor(block.y), 2.0) * 0.50;
      vec2 seam = min(fract(block), 1.0 - fract(block));
      float mortar = 1.0 - smoothstep(0.016, 0.048 + max(fwidth(block.x), fwidth(block.y)) * 0.36, min(seam.x, seam.y));
      float tint = sandHash(floor(block));

      vec3 slab = mix(vec3(0.52, 0.36, 0.21), vec3(0.68, 0.51, 0.32), tint * 0.80 + fine * 0.20);
      slab = mix(slab, vec3(0.39, 0.26, 0.15) * (0.90 + tint * 0.18), border * 0.65);
      slab = mix(slab, vec3(0.09, 0.34, 0.44), turquoiseTrim * 0.85);
      slab = mix(slab, vec3(0.10, 0.26, 0.44), centerRunner * 0.82);
      slab = mix(slab, vec3(0.76, 0.56, 0.22), goldPiping * 0.90);
      slab *= 1.0 - mortar * (0.14 + nearDetail * 0.22);

      diffuseColor.rgb *= mix(sand, slab, main * 0.98);
    `);
  };
  return material;
}

function riverMesh() {
  const positions = [];
  const uv = [];
  const faces = [];
  const spans = 400;
  for (let i = 0; i <= spans; i++) {
    const z = -1520 + i * 7.6;
    const center = riverCenter(z);
    const half = riverWidth(z) * 0.65;
    positions.push(center - half, -0.17, z, center + half, -0.17, z);
    uv.push(0, z, 1, z);
    if (i) {
      const a = (i - 1) * 2;
      faces.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(faces);
  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, sun: { value: SUN }, haze: { value: HAZE } },
    vertexShader: `
      varying vec3 water;
      varying float across;
      void main() {
        water = position;
        across = uv.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float clock;
      uniform vec3 sun, haze;
      varying vec3 water;
      varying float across;
      void main() {
        vec2 p = water.xz;
        float r1 = sin(p.x * 1.42 + p.y * 0.58 + clock * 1.65) * 0.028 + sin(p.x * 0.34 - p.y * 0.48 - clock * 0.84) * 0.040;
        float r2 = sin(p.x * 0.82 + p.y * 1.76 - clock * 2.05) * 0.025 + sin(p.y * 0.76 + p.x * 0.16 + clock * 0.32) * 0.052;
        vec3 normal = normalize(vec3(r1, 1.0, r2));
        vec3 view = normalize(cameraPosition - water);
        vec3 reflection = reflect(-view, normal);
        float fresnel = 0.08 + 0.86 * pow(1.0 - max(0.0, dot(view, normal)), 3.0);
        float glint = pow(max(dot(reflection, sun), 0.0), 68.0);
        float sparkle = pow(max(dot(reflection, sun), 0.0), 260.0);

        vec3 skyRefl = mix(haze, vec3(0.24, 0.50, 0.68), clamp(reflection.y * 1.15, 0.0, 1.0));
        vec3 deepWater = vec3(0.045, 0.21, 0.25);
        vec3 shallowWater = vec3(0.10, 0.36, 0.36);
        vec3 base = mix(deepWater, shallowWater, clamp(0.45 + r2 * 4.5, 0.0, 1.0));
        vec3 color = mix(base, skyRefl, fresnel);
        color += glint * vec3(0.95, 0.58, 0.24) + sparkle * vec3(1.4, 1.1, 0.72);

        // Warm sandy shallows & soft foam edge along the reed banks
        float coast = abs(across - 0.5) * 2.0;
        color = mix(color, vec3(0.26, 0.29, 0.18), smoothstep(0.68, 0.92, coast) * 0.52);
        float shoreFoam = smoothstep(0.86, 0.96, coast) * (0.5 + 0.5 * sin(p.y * 1.9 + clock * 2.2));
        color = mix(color, vec3(0.86, 0.88, 0.82), shoreFoam * 0.32);

        float d = length(cameraPosition - water) * ${FOG_DENSITY};
        color = mix(color, haze, 1.0 - exp(-d * d));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return new THREE.Mesh(geometry, material);
}

// Sculpted wooden Mesopotamian crescent river feluccas with planked decks, woven reed canopies, steering oars & V-wake foam.
function createRiverBoats(group, low, mats) {
  const segZ = 20, segU = 12;
  const hullPos = [], hullUv = [], hullIdx = [];
  const beamAt = t => Math.sin(Math.pow(t, 0.90) * Math.PI) * 1.48;
  const sheerAt = t => Math.pow(Math.abs(t - 0.5) * 2, 2.3) * 1.65;
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = THREE.MathUtils.lerp(-5.8, 5.8, t);
    const beam = beamAt(t);
    const sheer = sheerAt(t);
    for (let iu = 0; iu <= segU; iu++) {
      const u = (iu / segU) * 2 - 1;
      const ang = u * Math.PI * 0.5;
      const strake = 1 + Math.sin(Math.abs(u) * Math.PI * 5) * 0.02;
      const x = Math.sin(ang) * beam * strake;
      const y = -0.22 + (1 - Math.cos(ang)) * 0.96 + sheer;
      hullPos.push(x, y, z);
      hullUv.push(t * 3.5, (iu / segU) * 2.0);
      if (iz > 0 && iu > 0) {
        const d = iz * (segU + 1) + iu;
        const a = d - (segU + 1) - 1;
        hullIdx.push(a, d - (segU + 1), d - 1, d - 1, d - (segU + 1), d);
      }
    }
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hullUv, 2));
  hullGeo.setIndex(hullIdx);
  hullGeo.computeVertexNormals();

  // Recessed interior planked cedar deck
  const deckPos = [], deckUv = [], deckIdx = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = THREE.MathUtils.lerp(-5.3, 5.3, t);
    const beam = beamAt(t) * 0.90;
    const y = 0.58 + sheerAt(t) * 0.88;
    for (let ix = 0; ix <= 4; ix++) {
      const u = (ix / 4) * 2 - 1;
      deckPos.push(u * beam, y + (1 - u * u) * 0.05, z);
      deckUv.push(u * 2.0, t * 6.0);
      if (iz > 0 && ix > 0) {
        const d = iz * 5 + ix;
        const a = d - 6;
        deckIdx.push(a, d - 5, d - 1, d - 1, d - 5, d);
      }
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();

  // Raised gunwale rails & curved Mesopotamian prow/stern stemposts
  const makeGunwale = side => {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      pts.push(new THREE.Vector3(side * beamAt(t) * 0.98, 0.76 + sheerAt(t), THREE.MathUtils.lerp(-5.7, 5.7, t)));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.075, 6, false);
  };
  const gunwaleLGeo = makeGunwale(-1);
  const gunwaleRGeo = makeGunwale(1);

  const makeStem = dir => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.15, dir * 5.65),
    new THREE.Vector3(0, 2.85, dir * 6.25),
    new THREE.Vector3(0, 3.32, dir * 5.95),
    new THREE.Vector3(0, 3.15, dir * 5.55),
  ]), 12, 0.10, 7, false);
  const prowStemGeo = makeStem(1);
  const sternStemGeo = makeStem(-1);

  // Woven arched reed shade canopy over the aft cargo bay
  const canopyArch = new THREE.Shape();
  canopyArch.moveTo(-1.05, 0);
  canopyArch.quadraticCurveTo(-1.12, 1.38, 0, 1.52);
  canopyArch.quadraticCurveTo(1.12, 1.38, 1.05, 0);
  canopyArch.lineTo(0.93, 0);
  canopyArch.quadraticCurveTo(0.98, 1.24, 0, 1.38);
  canopyArch.quadraticCurveTo(-0.98, 1.24, -0.93, 0);
  canopyArch.closePath();
  const canopyGeo = new THREE.ExtrudeGeometry(canopyArch, { depth: 2.35, bevelEnabled: false, curveSegments: 10 });
  canopyGeo.translate(0, 0, -1.175);

  const thwartGeo = new THREE.BoxGeometry(1, 0.10, 0.28);
  const oarGeo = new THREE.CylinderGeometry(0.045, 0.055, 4.1, 6);
  const bladeGeo = new THREE.BoxGeometry(0.32, 1.15, 0.04);
  const jarGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.01, 0), new THREE.Vector2(0.11, 0.10), new THREE.Vector2(0.22, 0.42),
    new THREE.Vector2(0.19, 0.66), new THREE.Vector2(0.08, 0.82), new THREE.Vector2(0.10, 0.90),
  ], 8);

  // Curved triangular billowing lateen felucca sail + diagonal spar & mast
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 6.4);
  sailShape.quadraticCurveTo(2.7, 3.8, 4.8, 0.45);
  sailShape.closePath();
  const sailGeo = new THREE.ShapeGeometry(sailShape, 10);
  const sPos = sailGeo.getAttribute('position');
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i), y = sPos.getY(i);
    sPos.setZ(i, Math.sin((x / 4.8) * Math.PI) * Math.sin((y / 6.4) * Math.PI) * 0.78);
  }
  sailGeo.computeVertexNormals();

  const mastGeo = new THREE.CylinderGeometry(0.065, 0.11, 7.2, 7);
  const yardGeo = new THREE.CylinderGeometry(0.045, 0.055, 7.6, 6);
  const stayGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 5);

  const hullMat = new THREE.MeshStandardMaterial({
    color: '#6e492a',
    normalMap: mats?.barkPbr ? mats.barkPbr.normalMap : null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.88,
  });
  const deckMat = new THREE.MeshStandardMaterial({ color: '#9c7548', roughness: 0.90 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#d4a14c', metalness: 0.45, roughness: 0.42 });
  const reedMat = new THREE.MeshStandardMaterial({ color: '#c4a468', roughness: 0.94, side: THREE.DoubleSide });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#baa075', roughness: 0.95 });
  const jarMat = new THREE.MeshStandardMaterial({ color: '#b5613b', roughness: 0.82 });
  const sailMat = new THREE.MeshStandardMaterial({
    color: '#f5ead4',
    roughness: 0.84,
    side: THREE.DoubleSide,
  });
  const saffronSailMat = new THREE.MeshStandardMaterial({
    color: '#e5a446',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const lapisSailMat = new THREE.MeshStandardMaterial({
    color: '#2d688a',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });

  const makeStay = (a, b) => {
    const dir = b.clone().sub(a);
    const mesh = new THREE.Mesh(stayGeo, ropeMat);
    mesh.scale.set(1, dir.length(), 1);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  };

  // Translucent foaming V-wake plane behind each river felucca
  const wakeGeo = new THREE.PlaneGeometry(5.6, 12.5, 1, 1);
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeClock = { value: 0 };
  const wakeMat = new THREE.ShaderMaterial({
    uniforms: { uClock: wakeClock },
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uClock;
      varying vec2 vUv;
      void main() {
        float along = 1.0 - vUv.y;
        float spread = mix(0.12, 0.46, along);
        float dx = abs(vUv.x - 0.5);
        float edge = exp(-pow((dx - spread) * 15.0, 2.0));
        float ripple = 0.55 + 0.45 * sin(along * 24.0 - uClock * 4.8 + dx * 10.0);
        float fade = smoothstep(0.0, 0.14, along) * (1.0 - smoothstep(0.30, 1.0, along));
        float alpha = clamp(edge * 0.54 * ripple * fade, 0.0, 0.46);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(0.92, 0.96, 0.94, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const boats = [];
  const count = low ? 4 : 8;
  const rand = seededRandom(5192);
  const sailPalette = [sailMat, saffronSailMat, lapisSailMat];
  for (let i = 0; i < count; i++) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.castShadow = !low;
    hull.receiveShadow = true;
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.receiveShadow = true;
    const gunL = new THREE.Mesh(gunwaleLGeo, trimMat);
    const gunR = new THREE.Mesh(gunwaleRGeo, trimMat);
    const prow = new THREE.Mesh(prowStemGeo, hullMat);
    const stern = new THREE.Mesh(sternStemGeo, hullMat);
    boat.add(hull, deck, gunL, gunR, prow, stern);

    for (const tz of [-3.0, 0.2, 2.4]) {
      const tn = (tz + 5.8) / 11.6;
      const th = new THREE.Mesh(thwartGeo, hullMat);
      th.scale.set(Math.max(0.7, beamAt(tn) * 1.75), 1, 1);
      th.position.set(0, 0.68 + sheerAt(tn) * 0.88, tz);
      boat.add(th);
    }

    // Woven arched reed canopy over stern quarter
    const canopy = new THREE.Mesh(canopyGeo, reedMat);
    canopy.position.set(0, 0.72, -1.75);
    canopy.castShadow = !low;
    boat.add(canopy);

    // Terracotta Euphrates trade amphorae near bow waist
    for (const [jx, jz] of [[-0.45, 2.1], [0.38, 2.35]]) {
      const jar = new THREE.Mesh(jarGeo, jarMat);
      jar.position.set(jx, 0.74, jz);
      boat.add(jar);
    }

    // Steering oar angled off starboard stern quarter
    const oar = new THREE.Group();
    oar.position.set(0.82, 1.38, -4.1);
    oar.rotation.set(0.78, -0.12, 0.18);
    const shaft = new THREE.Mesh(oarGeo, hullMat);
    shaft.position.y = -1.2;
    const blade = new THREE.Mesh(bladeGeo, trimMat);
    blade.position.y = -2.85;
    oar.add(shaft, blade);
    boat.add(oar);

    // Tapered mast, lateen yardarm, billowing sail & taut hemp stays
    const mast = new THREE.Mesh(mastGeo, hullMat);
    mast.position.set(0, 4.05, 0.55);
    mast.castShadow = !low;
    const yawSign = i % 2 ? 1 : -1;
    const sailPivot = new THREE.Group();
    sailPivot.position.set(0, 1.15, 0.55);
    sailPivot.rotation.y = Math.PI / 2 + yawSign * 0.18;
    const sail = new THREE.Mesh(sailGeo, sailPalette[i % sailPalette.length]);
    sail.castShadow = !low;
    const yard = new THREE.Mesh(yardGeo, hullMat);
    yard.position.set(2.25, 3.45, 0.08);
    yard.rotation.z = 0.66;
    sailPivot.add(sail, yard);
    boat.add(mast, sailPivot);

    const mastTop = new THREE.Vector3(0, 7.45, 0.55);
    boat.add(
      makeStay(mastTop, new THREE.Vector3(0, 2.35, 5.75)),
      makeStay(mastTop, new THREE.Vector3(0, 2.25, -5.55)),
      makeStay(mastTop, new THREE.Vector3(-1.42, 0.92, 0.35)),
      makeStay(mastTop, new THREE.Vector3(1.42, 0.92, 0.35)),
    );

    const wake = new THREE.Mesh(wakeGeo, wakeMat);
    wake.position.set(0, 0.05, -11.5);
    wake.userData.skipGtao = true;
    wake.renderOrder = 2;
    boat.add(wake);

    const scale = 0.92 + rand() * 0.38;
    boat.scale.setScalar(scale);
    group.add(boat);
    boats.push({
      mesh: boat,
      baseZ: -540 + (i / count) * 920 + (rand() - 0.5) * 40,
      lane: (rand() - 0.5) * 20,
      speed: (i % 2 === 0 ? 1 : -1) * (2.6 + rand() * 2.0),
      phase: rand() * TAU,
    });
  }

  return {
    update(clock) {
      wakeClock.value = clock;
      const span = 960;
      const minZ = -580;
      for (const b of boats) {
        const raw = b.baseZ + clock * b.speed;
        const z = ((((raw - minZ) % span) + span) % span) + minZ;
        const x = riverCenter(z) + b.lane;
        const slope = riverCenterSlope(z);
        const dir = b.speed >= 0 ? 1 : -1;
        b.mesh.position.set(x, -0.15 + Math.sin(clock * 1.9 + b.phase) * 0.08, z);
        b.mesh.rotation.set(
          Math.sin(clock * 1.4 + b.phase) * 0.026,
          Math.atan2(slope * dir, dir),
          Math.cos(clock * 1.7 + b.phase) * 0.036,
        );
      }
    },
  };
}

// Soaring flock of birds gliding on warm Euphrates thermals (1 draw call via GPU wing-flap shader).
function createSoaringBirds(low) {
  const count = low ? 14 : 28;
  const rand = seededRandom(8831);

  // Swept-wing gull/falcon silhouette (wingspan ~1.9m, body ~0.9m)
  const wingVerts = [
    // Left inner wing
    0, 0, 0.35, -0.45, 0.04, 0.05, 0, 0, -0.35,
    // Left outer wingtip
    -0.45, 0.04, 0.05, -0.95, 0.02, -0.18, 0, 0, -0.35,
    // Right inner wing
    0, 0, 0.35, 0, 0, -0.35, 0.45, 0.04, 0.05,
    // Right outer wingtip
    0.45, 0.04, 0.05, 0, 0, -0.35, 0.95, 0.02, -0.18,
  ];
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.setAttribute('position', new THREE.Float32BufferAttribute(wingVerts, 3));
  const centers = new Float32Array(count * 3);
  const orbits = new Float32Array(count * 4); // radius, angularSpeed, phase, flapSpeed

  for (let i = 0; i < count; i++) {
    const overRiver = i % 3 === 0;
    centers[i * 3] = overRiver ? -160 + (rand() - 0.5) * 140 : (rand() - 0.5) * 180;
    centers[i * 3 + 1] = 34 + rand() * 54;
    centers[i * 3 + 2] = overRiver ? -60 + (rand() - 0.5) * 260 : -15 + (rand() - 0.5) * 170;

    orbits[i * 4] = 24 + rand() * 52;
    orbits[i * 4 + 1] = (rand() > 0.5 ? 1 : -1) * (0.09 + rand() * 0.11);
    orbits[i * 4 + 2] = rand() * TAU;
    orbits[i * 4 + 3] = 5.2 + rand() * 3.2;
  }
  instGeo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
  instGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbits, 4));
  instGeo.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, haze: { value: HAZE } },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 aCenter;
      attribute vec4 aOrbit;
      uniform float clock;
      varying float vFog;
      varying float vSunLit;
      void main() {
        float rad = aOrbit.x;
        float spd = aOrbit.y;
        float ph = aOrbit.z;
        float flapSpd = aOrbit.w;
        float angle = ph + clock * spd;

        // Wing flap concentrated toward outer wingtips with occasional serene gliding pauses
        float glide = smoothstep(-0.2, 0.5, sin(clock * 0.55 + ph * 3.0));
        float tip = abs(position.x);
        float flap = sin(clock * flapSpd + ph * 7.0) * 0.38 * tip * (0.25 + 0.75 * glide);

        vec3 local = position * 1.15;
        local.y += flap;

        // Bank into the thermal circle and face the tangent heading
        float dir = spd >= 0.0 ? 1.0 : -1.0;
        float bank = -dir * 0.24;
        float cb = cos(bank), sb = sin(bank);
        local.xy = vec2(local.x * cb - local.y * sb, local.x * sb + local.y * cb);

        float heading = angle + dir * 1.5707963;
        float ch = cos(heading), sh = sin(heading);
        vec3 rotated = vec3(local.x * ch + local.z * sh, local.y, -local.x * sh + local.z * ch);

        vec3 worldPos = aCenter + vec3(cos(angle) * rad, sin(angle * 2.0 + ph) * 3.2, sin(angle) * rad) + rotated;
        vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz) * ${FOG_DENSITY};
        vFog = 1.0 - exp(-d * d);
        vSunLit = clamp(0.45 + 0.55 * abs(position.x), 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 haze;
      varying float vFog;
      varying float vSunLit;
      void main() {
        vec3 wingCol = mix(vec3(0.16, 0.13, 0.11), vec3(0.92, 0.84, 0.70), vSunLit * 0.72);
        vec3 col = mix(wingCol, haze, vFog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(instGeo, material);
  mesh.frustumCulled = false;
  mesh.name = 'Soaring birds';
  mesh.userData.skipGtao = true;
  return mesh;
}

function adobeMaterial(mats) {
  const pbr = mats?.mudbrickPbr;
  const material = new THREE.MeshStandardMaterial({
    normalMap: pbr ? pbr.normalMap : null,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: pbr ? pbr.roughnessMap : null,
    roughness: pbr ? 1.0 : 0.94,
    metalness: 0.02,
  });
  material.customProgramCacheKey = () => 'babylon-city-adobe-pbr-v2';
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 masonry;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          masonry = (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          masonry = position;
        #endif
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 masonry;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 n = abs(normalize(cross(dFdx(masonry), dFdy(masonry))));
        vec2 stone = vec2(n.x > n.z ? masonry.z : masonry.x, masonry.y) / vec2(0.66, 0.28);
        stone.x += mod(floor(stone.y), 2.0) * 0.5;
        vec2 edge = min(fract(stone), 1.0 - fract(stone));
        float mortar = smoothstep(0.026, 0.078, min(edge.x, edge.y));
        float wear = fract(sin(dot(floor(stone), vec2(41.8, 27.2))) * 16611.32);
        float fade = 1.0 - smoothstep(0.04, 0.44, max(fwidth(stone.x), fwidth(stone.y)));
        diffuseColor.rgb *= mix(1.0, (0.92 + wear * 0.14) * (0.85 + mortar * 0.15), fade * (1.0 - n.y));
      `);
  };
  return material;
}

function glazedMaterial(mats) {
  const pbr = mats?.glazedPbr;
  return new THREE.MeshPhysicalMaterial({
    normalMap: pbr ? pbr.normalMap : null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr ? pbr.roughnessMap : null,
    roughness: pbr ? 0.65 : 0.28,
    metalness: 0.08,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
  });
}

function instances(name, geometry, material, rows, castsShadow = false) {
  const mesh = new THREE.InstancedMesh(geometry, material, rows.length);
  const transform = new THREE.Object3D();
  const color = new THREE.Color();
  for (const [index, row] of rows.entries()) {
    const [x, y, z, width, height, depth, shade, yaw = 0, roll = 0] = row;
    transform.position.set(x, y, z);
    transform.scale.set(width, height, depth);
    transform.rotation.set(0, yaw, roll);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    if (shade) mesh.setColorAt(index, color.set(shade));
  }
  mesh.name = name;
  mesh.castShadow = castsShadow;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function mesopotamianDomeGeometry() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(1.04, 0.0),
    new THREE.Vector2(1.04, 0.16),
    new THREE.Vector2(0.98, 0.22),
    new THREE.Vector2(0.96, 0.42),
    new THREE.Vector2(0.86, 0.68),
    new THREE.Vector2(0.68, 0.90),
    new THREE.Vector2(0.42, 1.06),
    new THREE.Vector2(0.16, 1.15),
    new THREE.Vector2(0.055, 1.24),
    new THREE.Vector2(0.09, 1.32),
    new THREE.Vector2(0.03, 1.44),
    new THREE.Vector2(0.001, 1.54),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.computeVertexNormals();
  return geo;
}

function rockOutcropGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    // Horizontal sedimentary strata ledges + natural angular desert rock facets
    const strata = 1 + 0.14 * Math.sin(y * 9.5 + Math.cos(angle * 2.0) * 0.6);
    const ridge = 1 + 0.22 * Math.sin(angle * 3.0 + 0.7) * Math.cos(y * 2.2) + 0.12 * Math.cos(angle * 5.0 - y * 3.0);
    x *= strata * ridge * 1.18;
    z *= strata * ridge * 0.96;
    // Broad grounded base tapering gently toward weathered mesa-style crag top
    const taper = y > 0 ? 1 - y * 0.28 : 1 + Math.abs(y) * 0.18;
    x *= taper;
    z *= taper;
    y = y < 0 ? y * 0.35 : y * 0.95;
    pos.setXYZ(i, x, y + 0.32, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function aqueductBayGeometry(span, height, thickness) {
  const half = span * 0.5;
  const archR = span * 0.355;
  const springY = height - archR - 2.35;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(-archR, 0);
  shape.lineTo(-archR, springY);
  shape.absarc(0, springY, archR, Math.PI, 0, true);
  shape.lineTo(archR, 0);
  shape.lineTo(half, 0);
  shape.lineTo(half, height);
  shape.lineTo(-half, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createAqueduct(group, goldMat, low, mats) {
  // Monumental curved-arch stone viaduct sweeping water from the Euphrates straight into the Hanging Gardens!
  const start = new THREE.Vector3(riverCenter(-84) + 18, 0, -84);
  const mid = new THREE.Vector3(-124, 0, -68);
  const end = new THREE.Vector3(-48, 0, -44);
  const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

  const bays = low ? 11 : 15;
  const totalLen = curve.getLength();
  const baySpan = totalLen / bays;
  const wallHeight = 11.4;
  const thickness = 3.2;

  const stoneMat = adobeMaterial(mats);
  stoneMat.color.set('#cb9866');
  const trimGlazeMat = glazedMaterial(mats);
  trimGlazeMat.color.set('#1c5c88');

  const bayGeo = aqueductBayGeometry(baySpan * 1.03, wallHeight, thickness);
  const pierCapGeo = new THREE.BoxGeometry(2.15, 0.55, thickness + 0.72);
  const channelWallGeo = new THREE.BoxGeometry(baySpan * 1.04, 1.15, 0.52);
  const glazeBandGeo = new THREE.BoxGeometry(baySpan * 1.04, 0.42, thickness + 0.32);

  const aqueductGroup = new THREE.Group();
  aqueductGroup.name = 'Euphrates royal aqueduct';

  for (let i = 0; i < bays; i++) {
    const t0 = i / bays;
    const t1 = (i + 1) / bays;
    const tm = (t0 + t1) * 0.5;
    const p = curve.getPoint(tm);
    const tangent = curve.getTangent(tm);
    const yaw = -Math.atan2(tangent.z, tangent.x);
    const groundY = Math.min(groundHeight(p.x, p.z), 0);

    const bay = new THREE.Mesh(bayGeo, stoneMat);
    bay.position.set(p.x, groundY - 0.5, p.z);
    bay.rotation.y = yaw;
    bay.castShadow = !low;
    bay.receiveShadow = true;
    aqueductGroup.add(bay);

    const glaze = new THREE.Mesh(glazeBandGeo, trimGlazeMat);
    glaze.position.set(p.x, wallHeight - 0.65, p.z);
    glaze.rotation.y = yaw;
    aqueductGroup.add(glaze);

    for (const side of [-1, 1]) {
      const parapet = new THREE.Mesh(channelWallGeo, stoneMat);
      const nx = -Math.sin(yaw) * side * (thickness * 0.44);
      const nz = Math.cos(yaw) * side * (thickness * 0.44);
      parapet.position.set(p.x + nx, wallHeight + 0.48, p.z + nz);
      parapet.rotation.y = yaw;
      aqueductGroup.add(parapet);
    }

    // Pier plinth cornice at each arch junction
    const pJoint = curve.getPoint(t0);
    const tJoint = curve.getTangent(t0);
    const jYaw = -Math.atan2(tJoint.z, tJoint.x);
    const cap = new THREE.Mesh(pierCapGeo, goldMat);
    cap.position.set(pJoint.x, wallHeight - 3.6, pJoint.z);
    cap.rotation.y = jYaw;
    aqueductGroup.add(cap);
  }

  // Sculpted river waterwheel intake bastion tower at the Euphrates start of the aqueduct
  const intakeBase = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 6.2, 13.8, 12), stoneMat);
  intakeBase.position.set(start.x, 6.0, start.z);
  const intakeGlaze = new THREE.Mesh(new THREE.CylinderGeometry(5.45, 5.45, 1.35, 12), trimGlazeMat);
  intakeGlaze.position.set(start.x, 12.2, start.z);
  const intakeDome = new THREE.Mesh(mesopotamianDomeGeometry(), goldMat);
  intakeDome.position.set(start.x, 12.85, start.z);
  intakeDome.scale.set(4.8, 4.4, 4.8);
  aqueductGroup.add(intakeBase, intakeGlaze, intakeDome);

  // Flowing turquoise water ribbon gliding along the top trough of the aqueduct
  const waterSegs = 36;
  const wPos = [];
  const wUv = [];
  const wIdx = [];
  const halfW = 1.05;
  for (let i = 0; i <= waterSegs; i++) {
    const t = i / waterSegs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize();
    const nx = -tan.z * halfW;
    const nz = tan.x * halfW;
    const y = wallHeight + 0.58 - t * 0.18;
    wPos.push(p.x - nx, y, p.z - nz, p.x + nx, y, p.z + nz);
    wUv.push(0, t * 24, 1, t * 24);
    if (i > 0) {
      const a = (i - 1) * 2;
      wIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const waterGeo = new THREE.BufferGeometry();
  waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
  waterGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
  waterGeo.setIndex(wIdx);
  waterGeo.computeVertexNormals();

  const waterMat = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, haze: { value: HAZE } },
    vertexShader: `
      varying vec2 vUv;
      varying float vFog;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz) * ${FOG_DENSITY};
        vFog = 1.0 - exp(-d * d);
      }
    `,
    fragmentShader: `
      uniform float clock;
      uniform vec3 haze;
      varying vec2 vUv;
      varying float vFog;
      void main() {
        float flow = vUv.y - clock * 2.8;
        float ripple = 0.5 + 0.5 * sin(flow * 5.2 + sin(vUv.x * 9.0) * 1.1);
        float glint = pow(max(0.0, sin(flow * 9.5 + vUv.x * 6.0)), 6.0);
        vec3 col = mix(vec3(0.07, 0.42, 0.48), vec3(0.24, 0.72, 0.74), ripple * 0.65);
        col += vec3(0.85, 0.94, 0.88) * glint * 0.42;
        col = mix(col, haze, vFog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const waterRibbon = new THREE.Mesh(waterGeo, waterMat);
  waterRibbon.name = 'Aqueduct canal water';
  aqueductGroup.add(waterRibbon);
  group.add(aqueductGroup);
  return waterMat;
}

function distantCity(group, low, mats) {
  const random = seededRandom(30476);
  const mud = ['#b57b4e', '#c68d5c', '#d19b6c', '#a8724c', '#be875e', '#d6a270'];
  const plaster = ['#cf9f6e', '#dbaf80', '#cca076', '#c08c5e'];
  const bricks = [];
  const glazed = [];
  const golds = [];
  const mudDomes = [];
  const glazedDomes = [];
  const goldDomes = [];
  const obeliskBases = [];
  const obeliskCollars = [];
  const obeliskShafts = [];
  const obeliskCaps = [];
  const pick = rows => rows[Math.floor(random() * rows.length)];
  const block = (x, y, z, w, h, d, color = pick(mud), yaw = 0, roll = 0) =>
    bricks.push([x, y + h / 2, z, w, h, d, color, yaw, roll]);

  // 1. Sculpted Tapered Processional Guardian Obelisks lining the grand southern avenue
  for (const side of [-1, 1]) {
    for (const z of [86, 112, 138, 164, 190]) {
      const x = side * 14.5;
      obeliskBases.push([x, 0.62, z, 1.38, 1.24, 1.38, '#d8b482', Math.PI / 8]);
      obeliskCollars.push([x, 1.48, z, 1.04, 0.56, 1.04, '#195082', Math.PI / 8]);
      obeliskShafts.push([x, 4.45, z, 0.94, 5.4, 0.94, '#e2bd89', Math.PI / 4]);
      obeliskCollars.push([x, 6.85, z, 0.64, 0.34, 0.64, '#227e96', Math.PI / 8]);
      obeliskCaps.push([x, 7.92, z, 0.58, 1.65, 0.58, '#f5c75c', Math.PI / 4]);
    }
  }

  // 2. Northern City Ramparts & Glazed Ishtar City Gate with domed flanking turrets
  const wallZ = -244;
  for (const [from, to] of [[-188, 115], [147, 360]]) {
    block((from + to) / 2, 0, wallZ, to - from, 8.6, 6.0, '#bd895f');
    block((from + to) / 2, 7.8, wallZ + 0.45, to - from, 0.72, 6.4, '#d8a674');
    for (let x = from + 4; x < to; x += 11.2) {
      block(x, 0, wallZ + 2.1, 3.25, 9.2, 4.8, pick(mud));
      block(x, 9.2, wallZ + 0.8, 3.1, 1.15, 4.1, '#c99869');
      glazed.push([x, 8.65, wallZ + 4.55, 3.2, 0.55, 0.32, '#1f5e8f']);
      block(x + 5, 8.6, wallZ + 0.9, 2.1, 1.25, 3.1, '#b8855b');
    }
  }

  const gateX = 131;
  const gateZ = wallZ + 1.0;
  const blue = ['#1b5686', '#21728e', '#174572', '#268499'];
  for (const side of [-1, 1]) {
    const x = gateX + side * 10.6;
    block(x, 0, gateZ, 11.0, 4.2, 10.5, '#ba8456');
    glazed.push([x, 10.6, gateZ, 10.5, 13.0, 10.1, '#1a5282']);
    for (const y of [6.0, 11.2, 14.8]) {
      golds.push([x, y, gateZ + 5.18, 10.65, 0.46, 0.48, '#ebb752']);
    }
    for (const inset of [-3.44, 0, 3.44]) {
      glazed.push([x + inset, 10.6, gateZ + 4.86, 0.58, 11.6, 1.1, pick(blue)]);
    }
    // Crown each Ishtar Gate pylon with a gleaming turquoise-cobalt dome & gilded finial
    glazedDomes.push([x, 17.1, gateZ, 4.6, 4.2, 4.6, '#1c6d92']);
    goldDomes.push([x, 17.1, gateZ, 1.4, 5.4, 1.4, '#f2be54']);
  }
  const archBase = 6.2;
  const archRadius = 5.2;
  for (let index = 0; index <= 15; index++) {
    const a = (index / 15) * Math.PI;
    glazed.push([gateX + Math.cos(a) * archRadius, archBase + Math.sin(a) * archRadius, gateZ, 1.42, 1.26, 8.7, pick(blue), 0, a]);
    golds.push([gateX + Math.cos(a) * (archRadius + 0.96), archBase + Math.sin(a) * (archRadius + 0.96), gateZ + 4.45, 0.65, 1.48, 0.36, '#ebb854', 0, a]);
  }
  glazed.push([gateX, 13.0, gateZ, 12.4, 2.2, 9.2, '#1b5582']);
  for (const x of [-5.46, 5.46]) glazed.push([gateX + x, 3.1, gateZ, 1.42, 6.2, 8.7, '#1d5b86']);

  // 3. Ancient Mesopotamian Courtyard Quarter with sculpted mudbrick & turquoise roof domes
  const count = low ? 80 : 155;
  for (let index = 0; index < count; index++) {
    const x = -158 + random() * 610;
    const z = -278 - random() * 265;
    if (Math.abs(x - gateX) < 15 && z > -320) continue;
    if (Math.abs(x - riverCenter(z)) < 52) continue;
    if (Math.hypot(x + 112, z + 405) < 58) continue;
    const w = 5.0 + random() * 14.5;
    const d = 6.6 + random() * 16.5;
    const h = 4.2 + random() * 13.8;
    const y = groundHeight(x, z);
    const yaw = (random() - 0.5) * 0.22;
    block(x, y, z, w, h, d, pick(plaster), yaw);
    if (index % 3 !== 0) {
      block(x - w * 0.08, y + h - 0.1, z, w * 0.72, 0.9 + random(), d * 0.78, pick(mud), yaw);
      if (index % 5 === 0) {
        // Sculpted domed wind-tower / shrine cupola
        const rad = Math.min(w, d) * 0.36;
        if (index % 15 === 0) {
          glazedDomes.push([x, y + h + 0.4, z, rad, rad * 0.95, rad, '#217590', yaw]);
        } else {
          mudDomes.push([x, y + h + 0.4, z, rad, rad * 0.85, rad, pick(plaster), yaw]);
        }
      } else if (index % 2 === 0) {
        // Curved Mesopotamian vault dome breaking up boxy skylines
        const rad = Math.min(w, d) * 0.30;
        mudDomes.push([x + w * 0.12, y + h + 0.2, z - d * 0.1, rad, rad * 0.78, rad, pick(mud), yaw]);
      }
      if (index % 9 === 0) glazed.push([x, y + h + 0.28, z, w * 0.76, 0.35, d * 0.80, '#22728d', yaw]);
    }
  }

  // 4. Etemenanki — The Great 7-Tier Ziggurat of Babylon crowned with a gleaming golden summit cupola!
  const zigX = -112;
  const zigZ = -405;
  const zigBaseY = groundHeight(zigX, zigZ);
  let zigY = zigBaseY;
  const tierWidths = [74, 62, 51, 41, 32, 24, 16];
  const tierHeights = [8.2, 7.2, 6.4, 5.8, 5.2, 4.8, 5.6];
  for (let tier = 0; tier < tierWidths.length; tier++) {
    const w = tierWidths[tier];
    const h = tierHeights[tier];
    const isCrown = tier === tierWidths.length - 1;
    if (isCrown) {
      glazed.push([zigX, zigY + h / 2, zigZ, w, h, w * 0.92, '#174f82']);
      golds.push([zigX, zigY + h + 0.45, zigZ, w + 0.8, 0.9, w * 0.92 + 0.8, '#f2be54']);
      // Monumental sculpted golden cupola dome crowning Etemenanki's summit temple
      goldDomes.push([zigX, zigY + h + 0.8, zigZ, 6.8, 7.4, 6.8, '#f5c758']);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          glazedDomes.push([zigX + sx * 6.4, zigY + h + 0.8, zigZ + sz * 5.8, 1.85, 2.3, 1.85, '#1f6e94']);
        }
      }
    } else {
      block(zigX, zigY, zigZ, w, h, w * 0.94, tier % 2 === 0 ? '#d8a875' : '#c69362');
      glazed.push([zigX, zigY + h - 0.35, zigZ, w + 0.5, 0.65, w * 0.94 + 0.5, '#1f6488']);
      const buttresses = Math.max(4, Math.floor(w / 9));
      for (let b = 0; b < buttresses; b++) {
        const bx = zigX - w * 0.42 + (b / Math.max(1, buttresses - 1)) * (w * 0.84);
        block(bx, zigY, zigZ + w * 0.47, 2.2, h, 2.0, '#b98356');
      }
    }
    zigY += h;
  }
  for (let s = 0; s < 14; s++) {
    const t = s / 14;
    const sy = zigBaseY + t * 28;
    const sz = zigZ + 52 - t * 32;
    block(zigX, sy, sz, 9.5, 2.6, 3.2, '#e3ba88');
  }

  // 5. Monumental Multi-Arched Euphrates Stone Bridge with Domed Gate Towers
  const bridgeZ = -286;
  const bridgeX = riverCenter(bridgeZ);
  const bridgeSpan = riverWidth(bridgeZ) + 28;
  block(bridgeX, 3.6, bridgeZ, bridgeSpan, 1.25, 7.6, '#cfa172');
  for (const side of [-1, 1]) {
    block(bridgeX, 4.75, bridgeZ + side * 3.45, bridgeSpan, 0.82, 0.62, '#bd8f64');
    glazed.push([bridgeX, 5.25, bridgeZ + side * 3.45, bridgeSpan, 0.26, 0.68, '#1d5d82']);
    for (const tz of [-3.4, 3.4]) {
      const tx = bridgeX + side * (bridgeSpan * 0.50);
      block(tx, 0, bridgeZ + tz, 4.4, 9.5, 3.6, '#c18f62');
      glazed.push([tx, 9.9, bridgeZ + tz, 4.55, 0.9, 3.75, '#1b5784']);
      goldDomes.push([tx, 10.3, bridgeZ + tz, 2.1, 2.35, 2.1, '#f0bb52']);
    }
  }
  const archCount = 7;
  const pierSpacing = bridgeSpan / archCount;
  for (let i = 0; i <= archCount; i++) {
    const px = bridgeX - bridgeSpan * 0.5 + i * pierSpacing;
    block(px, -1.2, bridgeZ, 2.4, 5.2, 8.8, '#aa7a54');
    if (i < archCount) {
      const cx = px + pierSpacing * 0.5;
      for (let a = 0; a < 5; a++) {
        const ang = (a / 4) * Math.PI;
        const rx = cx + Math.cos(ang) * (pierSpacing * 0.38);
        const ry = 1.6 + Math.sin(ang) * 2.1;
        block(rx, ry, bridgeZ, 2.2, 0.95, 7.2, '#b98960', 0, ang - Math.PI / 2);
      }
    }
  }

  // 6. Sculpted Desert Sandstone Rock Outcrops framing the Euphrates bluffs & surrounding hills
  const rocks = [];
  const rockShades = ['#b47a4c', '#c68d5a', '#9e6840', '#d09b68', '#8d5b39'];
  const rockCount = low ? 48 : 96;
  for (let i = 0; i < rockCount; i++) {
    const alongRiver = i < rockCount * 0.45;
    let rx, rz;
    if (alongRiver) {
      rz = -480 + random() * 880;
      const side = i % 3 === 0 ? -1 : 1;
      rx = riverCenter(rz) + side * (riverWidth(rz) * 0.62 + 8 + random() * 38);
    } else {
      const ang = random() * TAU;
      const dist = 165 + random() * 440;
      rx = Math.cos(ang) * dist;
      rz = Math.sin(ang) * dist - 40;
    }
    if ((Math.abs(rx) < 88 && rz > -76 && rz < 82) || (Math.abs(rx) < 28 && rz > 42 && rz < 215)) continue;
    if (Math.abs(rx - gateX) < 24 && Math.abs(rz - wallZ) < 24) continue;
    if (Math.hypot(rx - zigX, rz - zigZ) < 62) continue;
    const ry = groundHeight(rx, rz);
    const sx = 2.8 + random() * 8.4;
    const sy = 1.8 + random() * 6.2;
    const sz = 2.6 + random() * 7.8;
    rocks.push([rx, ry - 0.35, rz, sx, sy, sz, pick(rockShades), random() * TAU]);
  }

  const cubes = new THREE.BoxGeometry(1, 1, 1);
  const domeGeo = mesopotamianDomeGeometry();
  const rockGeo = rockOutcropGeometry();
  const pedestalGeo = new THREE.CylinderGeometry(0.84, 1.0, 1, 8);
  const shaftGeo = new THREE.CylinderGeometry(0.44, 0.96, 1, 4);
  const pyramidionGeo = new THREE.ConeGeometry(0.76, 1, 4);

  const adobeMat = adobeMaterial(mats);
  const glazeMat = glazedMaterial(mats);
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: '#f2bf54',
    metalness: 0.86,
    roughness: 0.24,
    clearcoat: 0.55,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    normalMap: mats?.cliffPbr ? mats.cliffPbr.normalMap : null,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.95,
    metalness: 0.02,
  });

  group.add(
    instances('Distant mud-brick city', cubes, adobeMat, bricks, !low),
    instances('Glazed city monuments', cubes, glazeMat, glazed, !low),
    instances('Gilded city accents', cubes, goldMat, golds, false),
    instances('Mudbrick city domes', domeGeo, adobeMat, mudDomes, !low),
    instances('Glazed temple domes', domeGeo, glazeMat, glazedDomes, !low),
    instances('Gilded sanctuary cupolas', domeGeo, goldMat, goldDomes, false),
    instances('Obelisk pedestals', pedestalGeo, adobeMat, obeliskBases, !low),
    instances('Obelisk glazed collars', pedestalGeo, glazeMat, obeliskCollars, false),
    instances('Obelisk tapered shafts', shaftGeo, adobeMat, obeliskShafts, !low),
    instances('Obelisk gilded pyramidions', pyramidionGeo, goldMat, obeliskCaps, false),
    instances('Desert sandstone outcrops', rockGeo, rockMat, rocks, !low),
  );

  return createAqueduct(group, goldMat, low, mats);
}

function trunkGeometry(height, bend) {
  const positions = [], colors = [], indices = [];
  const sides = 9;
  const layers = 34;
  const bright = new THREE.Color('#b68959');
  const dark = new THREE.Color('#6f4f34');
  for (let layer = 0; layer <= layers; layer++) {
    const t = layer / layers;
    const phase = (layer % 3) / 3;
    const radius = (0.42 - t * 0.22 + (phase === 0 ? 0.042 : 0)) * (1 + 0.19 * Math.exp(-t * 24));
    for (let side = 0; side < sides; side++) {
      const a = (side / sides) * TAU + phase * 0.07;
      positions.push(Math.cos(a) * radius + t * t * bend, t * height, Math.sin(a) * radius - t * t * 0.19);
      const shade = dark.clone().lerp(bright, 0.52 + Math.sin(a * 2.7 + layer) * 0.16 + phase * 0.35);
      colors.push(shade.r, shade.g, shade.b);
      if (layer > 0) {
        const b = layer * sides + side;
        const d = layer * sides + ((side + 1) % sides);
        indices.push(b - sides, b, d - sides, d - sides, b, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function palmCrown(height, bend, seed, low) {
  const random = seededRandom(seed);
  const positions = [], colors = [];
  const shades = ['#356934', '#4d7f3b', '#3c7138', '#608c41', '#28562e', '#43783b'].map(color => new THREE.Color(color));
  const straw = new THREE.Color('#b2965a');
  const vertex = (point, color, scale = 1) => {
    positions.push(...point);
    colors.push(color.r * scale, color.g * scale, color.b * scale);
  };
  const fronds = low ? 10 : 14;
  for (let index = 0; index < fronds; index++) {
    const angle = index * 2.39996 + random() * 0.26;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const leafShade = shades[index % shades.length];
    const upright = index / fronds;
    const length = 3.55 + random() * 1.45 + upright * 0.08;
    const droop = 1.72 - upright * 2.42 + random() * 0.27;
    const rise = 0.45 + upright * 0.92;
    const point = t => [bend + dx * length * t, height + Math.sin(Math.PI * t * 0.93) * rise - t ** 1.7 * droop, -0.19 + dz * length * t];
    const blades = low ? 8 : 13;
    for (let blade = 0; blade < blades; blade++) {
      const t = 0.14 + (blade / blades) * 0.85;
      const current = point(t);
      const next = point(t + 0.085);
      const midrib = 0.067 * (1 - t) + 0.018;
      vertex([current[0] - dz * midrib, current[1], current[2] + dx * midrib], straw);
      vertex([current[0] + dz * midrib, current[1], current[2] - dx * midrib], straw, 0.81);
      vertex(next, straw, 0.77);
      for (const side of [-1, 1]) {
        const reach = (0.35 + Math.sin(t * Math.PI) * 1.18) * (1 - t * 0.53) * (0.83 + random() * 0.32);
        const forward = 0.34 + 0.36 * t;
        const width = (0.10 + 0.04 * random()) * (1 - t * 0.60);
        const tip = [
          current[0] + dx * forward - dz * side * reach,
          current[1] - reach * (0.28 + 0.27 * upright),
          current[2] + dz * forward + dx * side * reach,
        ];
        const mid = [(current[0] + tip[0]) * 0.5, (current[1] + tip[1]) * 0.5 + reach * 0.087, (current[2] + tip[2]) * 0.5];
        const a = [mid[0] - dx * width, mid[1] - 0.01, mid[2] - dz * width];
        const b = [mid[0] + dx * width, mid[1] + 0.023, mid[2] + dz * width];
        vertex(current, leafShade, 0.65); vertex(a, leafShade, 0.87); vertex(mid, leafShade, 1.16);
        vertex(a, leafShade, 0.84); vertex(tip, leafShade, 0.90); vertex(mid, leafShade, 1.06);
        vertex(mid, leafShade, 1.11); vertex(tip, leafShade, 0.89); vertex(b, leafShade, 0.83);
        vertex(current, leafShade, 0.74); vertex(mid, leafShade, 1.17); vertex(b, leafShade, 0.84);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function vegetation(group, low, wind) {
  const random = seededRandom(76230);
  const trunks = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
  const fronds = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    side: THREE.DoubleSide,
    emissive: '#1d3013',
    emissiveIntensity: 0.14,
  });
  fronds.onBeforeCompile = shader => {
    shader.uniforms.babylonWind = wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float babylonWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase = dot(instanceMatrix[3].xz, vec2(0.059, 0.131));
          float sway = sin(babylonWind * 1.47 + phase + position.x * 0.38) + 0.36 * sin(babylonWind * 2.37 + phase * 0.41);
          float tip = smoothstep(0.34, 4.8, length(position.xz));
          transformed.x += sway * tip * 0.135;
          transformed.y += cos(babylonWind * 1.25 + phase + position.z * 0.28) * tip * 0.082;
        #endif
      `);
  };
  const groups = [[], [], []];
  const plant = (x, z, scale) => {
    const y = groundHeight(x, z);
    groups[Math.floor(random() * groups.length)].push([
      x, Math.max(y, -0.18), z, scale * (0.90 + random() * 0.16), scale, scale, null, random() * TAU,
    ]);
  };

  for (const side of [-1, 1]) {
    for (const [index, z] of [74, 96, 122, 148, 174, 198].entries()) {
      plant(side * (20.8 + random() * 4.5), z + (random() - 0.5) * 4.4, 0.96 + random() * 0.40);
      if (index % 2 === 0) plant(side * (33 + random() * 11), z - 2.5 + random() * 8, 0.82 + random() * 0.30);
    }
  }
  for (let i = 0; i < (low ? 36 : 68); i++) {
    const z = -390 + random() * 710;
    const s = i % 6 === 0 ? -1 : 1;
    const edge = riverWidth(z) * 0.62 + 6 + random() * 34;
    plant(riverCenter(z) + s * edge, z, 0.72 + random() * 0.66);
  }
  for (const [x, z, count] of [
    [98, 42, 12], [-104, 4, 15], [144, 112, 15], [109, -97, 12], [-86, -118, 11], [-11, -177, 9], [191, -303, 16],
  ]) {
    for (let i = 0; i < count * (low ? 0.62 : 1); i++) {
      plant(x + (random() - 0.5) * 52, z + (random() - 0.5) * 48, 0.64 + random() * 0.72);
    }
  }
  for (const [index, rows] of groups.entries()) {
    const height = 8.4 + index * 1.25;
    const bend = -0.84 + index * 1.10;
    group.add(instances('Date palm trunks', trunkGeometry(height, bend), trunks, rows, !low));
    group.add(instances('Date palm fronds', palmCrown(height, bend, 56 + index * 21, low), fronds, rows, !low));
  }

  const blades = [];
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.39996;
    const h = 0.32 + random() * 0.68;
    const lean = 0.14 + random() * 0.36;
    const x = Math.cos(angle), z = Math.sin(angle);
    blades.push(x * 0.14, 0, z * 0.14, x * 0.1 - z * 0.062, 0, z * 0.1 + x * 0.062, x * lean, h, z * lean);
    blades.push(x * 0.14, 0, z * 0.14, x * lean, h, z * lean, x * 0.18 + z * 0.054, 0.30, z * 0.18 - x * 0.054);
  }
  const reedGeometry = new THREE.BufferGeometry();
  reedGeometry.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
  reedGeometry.computeVertexNormals();
  const reedMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.94 });
  const rows = [];
  for (let i = 0; i < (low ? 380 : 760); i++) {
    const coastal = i < (low ? 240 : 510);
    const z = coastal ? -540 + random() * 960 : -196 + random() * 395;
    const x = coastal
      ? riverCenter(z) + (i % 5 === 0 ? -1 : 1) * (riverWidth(z) * 0.49 + 2.4 + random() * 14)
      : -195 + random() * 392;
    if ((Math.abs(x) < 67 && z > -55 && z < 57) || (Math.abs(x) < 17 && z > 47)) continue;
    const scale = coastal ? 0.78 + random() * 1.15 : 0.34 + random() * 0.58;
    const palette = coastal ? ['#3f6c38', '#5b7d3c', '#335d32'] : ['#7e7c48', '#b09a56', '#5e6d3d'];
    rows.push([x, Math.max(-0.17, groundHeight(x, z)), z, scale, scale, scale, palette[i % palette.length], random() * TAU]);
  }
  group.add(instances('Reeds and steppe grasses', reedGeometry, reedMaterial, rows));
}

function airborneDust() {
  const random = seededRandom(42776);
  const positions = [];
  const drift = [];
  for (let i = 0; i < 240; i++) {
    positions.push(-150 + random() * 300, 0.8 + random() ** 1.35 * 34, -85 + random() * 290);
    drift.push(random());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('drift', new THREE.Float32BufferAttribute(drift, 1));
  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    uniforms: { clock: { value: 0 } },
    vertexShader: `
      attribute float drift;
      uniform float clock;
      varying float light;
      void main() {
        vec3 p = position;
        p.x += sin(clock * (0.16 + drift * 0.28) + drift * 79.0) * (1.2 + drift * 2.5);
        p.y += sin(clock * (0.22 + drift * 0.29) + drift * 166.0) * 0.65;
        p.z += cos(clock * 0.21 + drift * 91.0) * 2.4;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp((46.0 + drift * 42.0) / max(1.0, -view.z), 1.2, 4.0);
        light = (0.18 + drift * 0.28) * smoothstep(1.8, 9.0, -view.z) * (1.0 - smoothstep(75.0, 175.0, -view.z));
      }
    `,
    fragmentShader: `
      varying float light;
      void main() {
        float mask = 1.0 - smoothstep(0.04, 0.49, distance(gl_PointCoord, vec2(0.5)));
        gl_FragColor = vec4(1.0, 0.84, 0.52, light * mask);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const pts = new THREE.Points(geometry, material);
  pts.userData.skipGtao = true;
  return pts;
}

export function createBabylonLandscape(scene, { quality = 'balanced', mats = null } = {}) {
  const low = quality === 'low' || quality === 0;
  const group = new THREE.Group();
  group.name = 'Babylon landscape';
  scene.add(group);

  const previousBackground = scene.background;
  const previousFog = scene.fog;
  const background = HAZE.clone();
  const fog = new THREE.FogExp2(HAZE, FOG_DENSITY);
  scene.background = background;
  scene.fog = fog;

  const sky = skyDome();
  const ground = new THREE.Mesh(terrainGeometry(), groundMaterial(mats));
  ground.name = 'Alluvial ground and ceremonial approach';
  ground.receiveShadow = true;
  const water = riverMesh();
  water.name = 'Euphrates';
  const dust = low ? null : airborneDust();
  const beams = low ? null : sunBeams();
  const birds = createSoaringBirds(low);

  group.add(sky, ground, water, birds);
  if (dust) group.add(dust);
  if (beams) group.add(beams.group);

  const boats = createRiverBoats(group, low, mats);
  const aqueductWater = distantCity(group, low, mats);
  const wind = { value: 0 };
  vegetation(group, low, wind);

  // Golden-hour three-point atmospheric lighting rig paired with GTAO & Mesopotamian PMREM IBL
  const sun = new THREE.DirectionalLight('#ffd7a3', 3.05);
  sun.position.copy(SUN).multiplyScalar(235);
  sun.target.position.set(0, 12, -10);
  sun.position.add(sun.target.position);
  sun.castShadow = true;
  sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -150;
  sun.shadow.camera.right = sun.shadow.camera.top = 150;
  sun.shadow.camera.near = 15;
  sun.shadow.camera.far = 420;
  sun.shadow.normalBias = 0.04;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 2.8;

  const reflected = new THREE.DirectionalLight('#ffe0b8', 0.48);
  reflected.position.set(82, 42, 148);
  const fill = new THREE.HemisphereLight('#a8d4ff', '#b88254', 1.15);
  group.add(sun, sun.target, reflected, fill);

  return {
    update(time, camera) {
      if (camera) sky.position.copy(camera.position);
      const clock = Number.isFinite(time) ? time : 0;
      sky.material.uniforms.clock.value = clock;
      water.material.uniforms.clock.value = clock;
      aqueductWater.uniforms.clock.value = clock;
      birds.material.uniforms.clock.value = clock;
      if (dust) dust.material.uniforms.clock.value = clock;
      if (beams) beams.material.uniforms.clock.value = clock;
      boats.update(clock);
      wind.value = clock;
    },
    dispose() {
      const resources = new Set();
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry);
        if (node.material) resources.add(node.material);
        if (node.isInstancedMesh) resources.add(node);
      });
      for (const resource of resources) resource.dispose();
      sun.shadow.dispose();
      if (scene.background === background) scene.background = previousBackground;
      if (scene.fog === fog) scene.fog = previousFog;
      group.removeFromParent();
    },
  };
}
