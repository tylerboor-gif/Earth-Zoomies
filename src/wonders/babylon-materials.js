import * as THREE from 'three'

function hash2d(x, y) {
  let h = Math.imul(x | 0, 1597334677) ^ Math.imul(y | 0, 3812015801)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

// Converts a grayscale height canvas into a crisp tangent-space normal map DataTexture.
function heightCanvasToNormalTexture(heightCanvas, strength = 2.2) {
  const w = heightCanvas.width
  const h = heightCanvas.height
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data
  const out = new Uint8Array(w * h * 4)
  const sample = (x, y) => {
    const wx = ((x % w) + w) % w
    const wy = ((y % h) + h) % h
    return src[(wy * w + wx) * 4] / 255
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength
      let nx = -dx
      let ny = -dy
      let nz = 1.0
      const len = Math.hypot(nx, ny, nz) || 1
      nx /= len; ny /= len; nz /= len
      const idx = (y * w + x) * 4
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255)
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      out[idx + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

function createSandstoneTextures(anisotropy) {
  const size = 512
  const albedo = document.createElement('canvas')
  albedo.width = albedo.height = size
  const ctx = albedo.getContext('2d')

  const height = document.createElement('canvas')
  height.width = height.height = size
  const hctx = height.getContext('2d')

  // Warm recessed mortar background
  ctx.fillStyle = '#997248'
  ctx.fillRect(0, 0, size, size)
  hctx.fillStyle = '#404040'
  hctx.fillRect(0, 0, size, size)

  const rows = 8
  const cols = 4
  const rowH = size / rows
  const colW = size / cols

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5)
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset
      const y = r * rowH
      const n = hash2d(c + 17 + r * 31, r * 47 + 9)
      const n2 = hash2d(c * 29 + 5, r * 19 + 3)
      const rCol = Math.round(212 + (n - 0.5) * 32)
      const gCol = Math.round(169 + (n - 0.5) * 26 + (n2 - 0.5) * 10)
      const bCol = Math.round(115 + (n - 0.5) * 22)

      // Carved stone block with sunlit bevel
      ctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`
      ctx.fillRect(x + 3, y + 3, colW - 6, rowH - 6)

      // Top highlight and bottom chisel lip
      ctx.fillStyle = 'rgba(255, 240, 206, 0.28)'
      ctx.fillRect(x + 3, y + 3, colW - 6, 4)
      ctx.fillStyle = 'rgba(92, 58, 30, 0.24)'
      ctx.fillRect(x + 3, y + rowH - 7, colW - 6, 4)

      // Subtle mineral strata streaks inside each limestone ashlar block
      for (let s = 0; s < 5; s++) {
        const sy = y + 8 + ((s * 11 + Math.floor(n * 17)) % Math.max(8, rowH - 16))
        ctx.fillStyle = s % 2 === 0 ? 'rgba(255, 232, 188, 0.10)' : 'rgba(110, 72, 38, 0.10)'
        ctx.fillRect(x + 5, sy, colW - 10, 2)
      }

      const hv = Math.round(185 + (n - 0.5) * 42)
      hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`
      hctx.fillRect(x + 4, y + 4, colW - 8, rowH - 8)
    }
  }

  // Fine wind-worn desert grain
  for (let i = 0; i < 4200; i++) {
    const gx = Math.floor(hash2d(i, 13) * size)
    const gy = Math.floor(hash2d(i, 71) * size)
    const bright = hash2d(i, 107) > 0.5
    ctx.fillStyle = bright ? 'rgba(255,244,218,0.11)' : 'rgba(84,56,30,0.12)'
    ctx.fillRect(gx, gy, 2, 2)
  }

  const map = new THREE.CanvasTexture(albedo)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = anisotropy
  map.needsUpdate = true

  const normalMap = heightCanvasToNormalTexture(height, 2.5)
  normalMap.anisotropy = anisotropy
  return { map, normalMap }
}

function createGlazedTileTextures(anisotropy, variant = 'cobalt') {
  const size = 512
  const albedo = document.createElement('canvas')
  albedo.width = albedo.height = size
  const ctx = albedo.getContext('2d')

  const height = document.createElement('canvas')
  height.width = height.height = size
  const hctx = height.getContext('2d')

  ctx.fillStyle = '#0d2b45'
  ctx.fillRect(0, 0, size, size)
  hctx.fillStyle = '#303030'
  hctx.fillRect(0, 0, size, size)

  const rows = 12
  const cols = 6
  const rowH = size / rows
  const colW = size / cols

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5)
    const isGoldBand = r === 1 || r === rows - 2
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset
      const y = r * rowH
      const n = hash2d(c * 23 + r * 41, r * 17 + 7)
      let R, G, B
      if (isGoldBand) {
        R = Math.round(220 + (n - 0.5) * 24)
        G = Math.round(170 + (n - 0.5) * 20)
        B = Math.round(72 + (n - 0.5) * 16)
      } else if (variant === 'turquoise') {
        R = Math.round(28 + (n - 0.5) * 22)
        G = Math.round(134 + (n - 0.5) * 32)
        B = Math.round(156 + (n - 0.5) * 30)
      } else {
        // Royal Ishtar Gate lapis-lazuli cobalt
        R = Math.round(20 + (n - 0.5) * 18)
        G = Math.round(78 + (n - 0.5) * 28)
        B = Math.round(142 + (n - 0.5) * 34)
      }

      const grad = ctx.createLinearGradient(x, y, x, y + rowH)
      grad.addColorStop(0, `rgb(${Math.min(255, R + 24)}, ${Math.min(255, G + 26)}, ${Math.min(255, B + 28)})`)
      grad.addColorStop(0.55, `rgb(${R}, ${G}, ${B})`)
      grad.addColorStop(1, `rgb(${Math.max(0, R - 18)}, ${Math.max(0, G - 20)}, ${Math.max(0, B - 22)})`)
      ctx.fillStyle = grad
      ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4)

      // Subtle Babylonian daisy rosette motif on the golden frieze bands
      if (isGoldBand) {
        const cx = x + colW * 0.5
        const cy = y + rowH * 0.5
        ctx.fillStyle = '#fff3d1'
        for (let p = 0; p < 8; p++) {
          const ang = (p * Math.PI) / 4
          ctx.beginPath()
          ctx.arc(cx + Math.cos(ang) * 9, cy + Math.sin(ang) * 9, 3.2, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = '#c47a22'
        ctx.beginPath()
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2)
        ctx.fill()
      }

      const hv = Math.round(205 + (n - 0.5) * 25)
      hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`
      hctx.fillRect(x + 3, y + 3, colW - 6, rowH - 6)
    }
  }

  const map = new THREE.CanvasTexture(albedo)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = anisotropy
  map.needsUpdate = true

  const normalMap = heightCanvasToNormalTexture(height, 2.0)
  normalMap.anisotropy = anisotropy
  return { map, normalMap }
}

function createFlagstoneTextures(anisotropy) {
  const size = 512
  const albedo = document.createElement('canvas')
  albedo.width = albedo.height = size
  const ctx = albedo.getContext('2d')

  const height = document.createElement('canvas')
  height.width = height.height = size
  const hctx = height.getContext('2d')

  ctx.fillStyle = '#8b6a46'
  ctx.fillRect(0, 0, size, size)
  hctx.fillStyle = '#484848'
  hctx.fillRect(0, 0, size, size)

  const grid = 4
  const step = size / grid
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const x = c * step
      const y = r * step
      const n = hash2d(c * 19 + 3, r * 37 + 11)
      const R = Math.round(226 + (n - 0.5) * 26)
      const G = Math.round(191 + (n - 0.5) * 22)
      const B = Math.round(140 + (n - 0.5) * 20)
      ctx.fillStyle = `rgb(${R}, ${G}, ${B})`
      ctx.fillRect(x + 4, y + 4, step - 8, step - 8)

      // Subtle inlaid turquoise corner diamond accents on travertine plazas
      ctx.fillStyle = 'rgba(26, 114, 138, 0.36)'
      ctx.beginPath()
      ctx.moveTo(x + 12, y + 6)
      ctx.lineTo(x + 18, y + 12)
      ctx.lineTo(x + 12, y + 18)
      ctx.lineTo(x + 6, y + 12)
      ctx.closePath()
      ctx.fill()

      const hv = Math.round(205 + (n - 0.5) * 22)
      hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`
      hctx.fillRect(x + 5, y + 5, step - 10, step - 10)
    }
  }

  const map = new THREE.CanvasTexture(albedo)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = anisotropy
  map.needsUpdate = true

  const normalMap = heightCanvasToNormalTexture(height, 1.8)
  normalMap.anisotropy = anisotropy
  return { map, normalMap }
}

// World-space triplanar UV projection patch for Standard/Physical materials so stretched
// boxes and instanced walls always keep crisp, true-scale stone & tile proportions.
function applyWorldTriplanarUV(material, scale = 0.22) {
  material.customProgramCacheKey = () => `babylon-triplanar-${scale}`
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBabylonWorldPos;\nvarying vec3 vBabylonWorldNorm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 babPos = vec4(transformed, 1.0);
        vec3 babNorm = objectNormal;
        #ifdef USE_INSTANCING
          babPos = instanceMatrix * babPos;
          babNorm = mat3(instanceMatrix) * babNorm;
        #endif
        vBabylonWorldPos = (modelMatrix * babPos).xyz;
        vBabylonWorldNorm = normalize(mat3(modelMatrix) * babNorm);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBabylonWorldPos;\nvarying vec3 vBabylonWorldNorm;')
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec3 triW = abs(vBabylonWorldNorm);
          vec2 triUv = triW.y > 0.62 ? vBabylonWorldPos.xz : (triW.x > triW.z ? vBabylonWorldPos.zy : vBabylonWorldPos.xy);
          triUv *= ${scale.toFixed(4)};
          vec4 sampledDiffuseColor = texture2D(map, triUv);
          // Subtle warm sunlit vertical patina & grounding shadow near lower courses
          float patina = 0.94 + 0.08 * sin(vBabylonWorldPos.x * 0.27 + vBabylonWorldPos.z * 0.21);
          diffuseColor *= sampledDiffuseColor;
          diffuseColor.rgb *= patina;
        #endif
      `)
  }
  return material
}

// Gentle wind sway injected into MeshStandardMaterial for palms, vines, and foliage.
export function applyBabylonWind(material, timeUniform, { strength = 0.14, speed = 1.6, baseLift = 0.35 } = {}) {
  material.customProgramCacheKey = () => `babylon-wind-${strength.toFixed(2)}-${speed.toFixed(2)}`
  material.onBeforeCompile = shader => {
    shader.uniforms.uBabylonTime = timeUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBabylonTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = instanceMatrix[3].xyz;
        #endif
        float wPhase = uBabylonTime * ${speed.toFixed(3)} + dot(instOrigin.xz, vec2(0.09, 0.13));
        float flex = smoothstep(${baseLift.toFixed(3)}, ${(baseLift + 3.8).toFixed(3)}, abs(transformed.y) + length(transformed.xz) * 0.45);
        transformed.x += (sin(wPhase + transformed.y * 0.6) + 0.35 * sin(wPhase * 1.9 + 1.1)) * flex * ${strength.toFixed(4)};
        transformed.z += cos(wPhase * 0.85 + transformed.x * 0.5) * flex * ${(strength * 0.72).toFixed(4)};
      `)
  }
  return material
}

export function createBabylonMaterials(maxAnisotropy = 4, timeUniform = { value: 0 }) {
  const resources = new Set()
  const track = r => { resources.add(r); return r }

  const sandstone = createSandstoneTextures(maxAnisotropy)
  const cobalt = createGlazedTileTextures(maxAnisotropy, 'cobalt')
  const turquoise = createGlazedTileTextures(maxAnisotropy, 'turquoise')
  const flagstone = createFlagstoneTextures(maxAnisotropy)
  track(sandstone.map); track(sandstone.normalMap)
  track(cobalt.map); track(cobalt.normalMap)
  track(turquoise.map); track(turquoise.normalMap)
  track(flagstone.map); track(flagstone.normalMap)

  const wall = track(applyWorldTriplanarUV(new THREE.MeshStandardMaterial({
    color: '#f2d0a2',
    map: sandstone.map,
    normalMap: sandstone.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.86,
    metalness: 0.02,
  }), 0.24))

  const trim = track(applyWorldTriplanarUV(new THREE.MeshStandardMaterial({
    color: '#fbe3ba',
    map: flagstone.map,
    normalMap: flagstone.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.72,
    metalness: 0.04,
  }), 0.28))

  const inset = track(applyWorldTriplanarUV(new THREE.MeshStandardMaterial({
    color: '#9e7550',
    map: sandstone.map,
    normalMap: sandstone.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.92,
    metalness: 0.02,
  }), 0.26))

  const cobaltTile = track(applyWorldTriplanarUV(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: cobalt.map,
    normalMap: cobalt.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.26,
    metalness: 0.08,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  }), 0.34))

  const lapisTile = track(applyWorldTriplanarUV(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: turquoise.map,
    normalMap: turquoise.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.24,
    metalness: 0.10,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
  }), 0.36))

  const gold = track(new THREE.MeshStandardMaterial({
    color: '#f0bd56',
    metalness: 0.88,
    roughness: 0.24,
  }))

  const bronze = track(new THREE.MeshStandardMaterial({
    color: '#73583c',
    metalness: 0.74,
    roughness: 0.38,
  }))

  const carvedStone = track(new THREE.MeshStandardMaterial({
    color: '#e8c491',
    roughness: 0.76,
    metalness: 0.04,
  }))

  const earth = track(new THREE.MeshStandardMaterial({
    color: '#4e3d28',
    roughness: 0.98,
    metalness: 0.0,
  }))

  const bark = track(new THREE.MeshStandardMaterial({
    color: '#6e5237',
    roughness: 0.94,
    metalness: 0.0,
  }))

  const foliage = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.84,
    metalness: 0.0,
  }), timeUniform, { strength: 0.09, speed: 1.45, baseLift: 0.2 }))

  const palmMat = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
    emissive: '#1c2b12',
    emissiveIntensity: 0.14,
  }), timeUniform, { strength: 0.18, speed: 1.55, baseLift: 1.8 }))

  const vineMat = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
  }), timeUniform, { strength: 0.16, speed: 1.85, baseLift: 0.2 }))

  const blossomCrimson = track(new THREE.MeshStandardMaterial({
    color: '#d93d6b',
    roughness: 0.62,
    emissive: '#470a1d',
    emissiveIntensity: 0.18,
  }))

  const blossomGold = track(new THREE.MeshStandardMaterial({
    color: '#f5a638',
    roughness: 0.60,
    emissive: '#4d2606',
    emissiveIntensity: 0.18,
  }))

  const silkCrimson = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    color: '#a82c36',
    roughness: 0.74,
    side: THREE.DoubleSide,
    emissive: '#2e080c',
    emissiveIntensity: 0.15,
  }), timeUniform, { strength: 0.24, speed: 2.3, baseLift: 0.0 }))

  const silkSaffron = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    color: '#e5a43b',
    roughness: 0.72,
    side: THREE.DoubleSide,
    emissive: '#382105',
    emissiveIntensity: 0.15,
  }), timeUniform, { strength: 0.24, speed: 2.3, baseLift: 0.0 }))

  // Animated luminous emerald-turquoise pool water with caustic light ribs & golden sun glint
  const poolWater = track(new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float w1 = sin(dot(p, vec2(2.6, 1.1)) + time * 2.4);
        float w2 = sin(dot(p, vec2(-1.4, 3.3)) - time * 1.9);
        float w3 = sin(dot(p, vec2(4.2, -2.1)) + time * 1.3);
        vec3 n = normalize(vec3((w1 + w3 * 0.35) * 0.11, 1.0, (w2 + w3 * 0.30) * 0.11));
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, n)), 3.2);
        vec3 sunDir = normalize(vec3(-0.72, 0.38, -0.58));
        vec3 halfVec = normalize(sunDir + viewDir);
        float glint = pow(max(0.0, dot(n, halfVec)), 72.0);
        float caustics = pow(smoothstep(0.35, 0.96, sin(w1 * 2.1 + w2 * 1.9 + sin(p.x * 5.2 + time * 0.7)) * 0.5 + 0.5), 2.0);
        // Subtle foam ring near pool edges and waterfall splash zone
        float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float foam = (1.0 - smoothstep(0.0, 0.11, edgeDist)) * 0.35;
        vec3 deep = vec3(0.025, 0.31, 0.33);
        vec3 shallow = vec3(0.11, 0.62, 0.58);
        vec3 skyRefl = vec3(0.76, 0.87, 0.90);
        vec3 col = mix(deep, shallow, 0.38 + caustics * 0.45);
        col = mix(col, skyRefl, fresnel * 0.68);
        col += vec3(0.20, 0.44, 0.38) * caustics * 0.42;
        col += vec3(1.0, 0.84, 0.56) * glint * 0.95;
        col = mix(col, vec3(0.88, 0.96, 0.95), foam);
        gl_FragColor = vec4(col, 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
  }))

  // Multi-layered animated foaming waterfall curtain
  const waterfall = track(new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float sway = sin(uv.y * 12.0 + time * 9.5 + uv.x * 7.0) * 0.045 * sin(uv.y * 3.14159);
        p.z += sway;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv;
        float streak1 = sin(p.x * 68.0 + sin(p.y * 11.0 + time * 3.2) * 2.4) * 0.5 + 0.5;
        float streak2 = sin(p.x * 135.0 - time * 1.4 + sin(p.y * 22.0 + time * 6.0) * 1.6) * 0.5 + 0.5;
        float surge = sin(p.y * 38.0 + time * 13.5 + sin(p.x * 29.0)) * 0.5 + 0.5;
        float crestFoam = smoothstep(0.76, 0.98, p.y) * 0.65;
        float baseFoam = (1.0 - smoothstep(0.0, 0.22, p.y)) * 0.78;
        float foam = clamp(streak1 * 0.45 + streak2 * 0.30 + surge * 0.25 + crestFoam + baseFoam, 0.0, 1.0);
        vec3 teal = vec3(0.10, 0.54, 0.58);
        vec3 spray = vec3(0.92, 0.98, 0.96);
        vec3 color = mix(teal, spray, smoothstep(0.24, 0.88, foam));
        // Warm golden sun catching the falling droplets
        color += vec3(0.18, 0.13, 0.05) * smoothstep(0.55, 0.95, foam);
        float edge = smoothstep(0.0, 0.14, p.x) * (1.0 - smoothstep(0.86, 1.0, p.x));
        float alpha = edge * clamp(0.58 + foam * 0.38, 0.0, 0.95);
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))

  // Flickering animated brazier fire shader
  const fire = track(new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float time;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vec3 p = position;
        float seed = 0.0;
        #ifdef USE_INSTANCING
          seed = dot(instanceMatrix[3].xz, vec2(0.37, 0.71));
        #endif
        vSeed = seed;
        float lick = sin(time * 8.5 + seed + uv.y * 5.0) * 0.14 * uv.y;
        p.x += lick;
        p.z += cos(time * 7.2 + seed * 1.4 + uv.y * 4.0) * 0.11 * uv.y;
        vec4 mv = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          mv = instanceMatrix * mv;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float flicker = 0.82 + 0.18 * sin(time * 13.0 + vSeed * 3.1) * cos(time * 7.7 + vSeed);
        float taper = mix(0.85, 0.08, vUv.y);
        float dist = abs(p.x) / max(0.05, taper);
        float shape = (1.0 - smoothstep(0.25, 1.0, dist)) * (1.0 - smoothstep(0.75, 1.0, vUv.y)) * smoothstep(0.0, 0.16, vUv.y);
        vec3 core = vec3(1.0, 0.94, 0.68);
        vec3 mid = vec3(1.0, 0.56, 0.14);
        vec3 tip = vec3(0.85, 0.18, 0.03);
        vec3 col = mix(core, mid, smoothstep(0.15, 0.55, vUv.y));
        col = mix(col, tip, smoothstep(0.55, 0.95, vUv.y));
        gl_FragColor = vec4(col * 1.45 * flicker, shape * 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))

  return {
    wall,
    trim,
    inset,
    cobaltTile,
    lapisTile,
    gold,
    bronze,
    carvedStone,
    earth,
    bark,
    foliage,
    palmMat,
    vineMat,
    blossomCrimson,
    blossomGold,
    silkCrimson,
    silkSaffron,
    poolWater,
    waterfall,
    fire,
    dispose() {
      for (const r of resources) r.dispose()
      resources.clear()
    },
  }
}
