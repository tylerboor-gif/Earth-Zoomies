import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'

const RHODES_MARBLE_URL = new URL('../assets/images/rhodes_pentelic_marble_1796949067299.jpg', import.meta.url).href
const RHODES_BRONZE_URL = new URL('../assets/images/rhodes_antique_bronze_1796949067303.jpg', import.meta.url).href
const RHODES_ROOF_URL = new URL('../assets/images/rhodes_terracotta_tiles_1796949068494.jpg', import.meta.url).href
const RHODES_KARST_URL = new URL('../assets/images/rhodes_karst_limestone_1796949068261.jpg', import.meta.url).href
const RHODES_BARK_URL = new URL('../assets/images/giza_palm_bark_1796934691513.jpg', import.meta.url).href

function makeCanvas(width, height) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    return c
  }
  return { width, height, getContext: () => null }
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function makeCanvasTexture(canvas, { srgb = true, repeat = [1, 1], anisotropy = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas)
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat[0], repeat[1])
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

// Authentic Greek Rhodian Waterfront Villa Facade: limewashed plaster, stone base, blue/cedar shutters & arched doors
function createGreekVillaTextures(maxAnisotropy) {
  const size = 512
  const canvas = makeCanvas(size, size)
  const bump = makeCanvas(size, size)
  const ctx = canvas.getContext('2d')
  const bctx = bump.getContext('2d')
  const rand = seededRandom(77419)

  if (ctx && bctx) {
    ctx.fillStyle = '#e2dacb'
    ctx.fillRect(0, 0, size, size)
    bctx.fillStyle = '#909090'
    bctx.fillRect(0, 0, size, size)

    for (let i = 0; i < 650; i++) {
      const shade = 208 + Math.floor((rand() - 0.5) * 26)
      ctx.fillStyle = `rgba(${shade}, ${shade - 6}, ${shade - 15}, 0.22)`
      ctx.fillRect(rand() * size, rand() * size, 10 + rand() * 28, 6 + rand() * 18)
    }

    const baseTop = 365
    ctx.fillStyle = '#b9ab94'
    ctx.fillRect(0, baseTop, size, size - baseTop)
    ctx.strokeStyle = 'rgba(72, 60, 46, 0.36)'
    ctx.lineWidth = 2
    for (let r = 0; r < 4; r++) {
      const y = baseTop + r * 37
      const offset = (r % 2) * 32
      for (let x = -32; x < size + 32; x += 64) {
        const sv = 178 + Math.floor((rand() - 0.5) * 24)
        ctx.fillStyle = `rgb(${sv}, ${sv - 10}, ${sv - 24})`
        ctx.fillRect(x + offset + 1, y + 1, 62, 35)
        ctx.strokeRect(x + offset, y, 64, 37)
        bctx.strokeStyle = '#3a3a3a'
        bctx.strokeRect(x + offset, y, 64, 37)
      }
    }

    ctx.fillStyle = '#cbbba1'
    ctx.fillRect(0, 244, size, 12)
    ctx.fillStyle = 'rgba(58, 48, 36, 0.28)'
    ctx.fillRect(0, 256, size, 6)
    ctx.fillStyle = '#c9baa0'
    ctx.fillRect(0, 0, size, 16)
    ctx.fillStyle = 'rgba(52, 42, 30, 0.32)'
    ctx.fillRect(0, 16, size, 8)

    const winCols = [72, 224, 376]
    const drawShutteredWindow = (x, y, w, h, shutterCol, warmGlow = false) => {
      ctx.fillStyle = 'rgba(34, 28, 22, 0.34)'
      ctx.fillRect(x - 6, y + 6, w + 12, h + 10)
      ctx.fillStyle = '#cfc2ad'
      ctx.fillRect(x - 6, y - 6, w + 12, h + 12)
      const g = ctx.createLinearGradient(x, y, x, y + h)
      if (warmGlow) {
        g.addColorStop(0, '#4f3822')
        g.addColorStop(1, '#8c5e2c')
      } else {
        g.addColorStop(0, '#1c2b38')
        g.addColorStop(1, '#314656')
      }
      ctx.fillStyle = g
      ctx.fillRect(x, y, w, h)
      ctx.fillStyle = '#d9d0be'
      ctx.fillRect(x + w * 0.47, y, 4, h)
      ctx.fillRect(x, y + h * 0.46, w, 4)
      const sw = 24
      for (const sx of [x - sw - 3, x + w + 3]) {
        ctx.fillStyle = shutterCol
        ctx.fillRect(sx, y - 2, sw, h + 4)
        ctx.fillStyle = 'rgba(18, 26, 34, 0.28)'
        for (let ly = y + 4; ly < y + h; ly += 8) ctx.fillRect(sx + 2, ly, sw - 4, 2)
      }
      ctx.fillStyle = '#dfd4c0'
      ctx.fillRect(x - 10, y + h + 4, w + 20, 8)
      bctx.fillStyle = '#262626'
      bctx.fillRect(x, y, w, h)
    }

    for (const [idx, cx] of winCols.entries()) {
      drawShutteredWindow(cx, 78, 64, 108, idx === 1 ? '#295d84' : '#316a8e', idx === 1)
    }

    const archDoor = (cx, topY, w, h) => {
      const r = w * 0.5
      ctx.fillStyle = '#3d2818'
      ctx.beginPath()
      ctx.arc(cx, topY + r, r, Math.PI, 0)
      ctx.lineTo(cx + r, topY + h)
      ctx.lineTo(cx - r, topY + h)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = 'rgba(20, 12, 6, 0.48)'
      ctx.lineWidth = 2
      for (let px = cx - r + 10; px < cx + r; px += 12) {
        ctx.beginPath(); ctx.moveTo(px, topY + 6); ctx.lineTo(px, topY + h); ctx.stroke()
      }
      ctx.strokeStyle = '#d8cbb4'
      ctx.lineWidth = 8
      ctx.beginPath()
      ctx.arc(cx, topY + r, r + 3, Math.PI, 0)
      ctx.stroke()
    }
    archDoor(256, 306, 78, 206)
    drawShutteredWindow(72, 314, 62, 92, '#7d4d2c', false)
    drawShutteredWindow(378, 314, 62, 92, '#7d4d2c', false)
  }

  return {
    map: makeCanvasTexture(canvas, { srgb: true, anisotropy: maxAnisotropy }),
    bumpMap: makeCanvasTexture(bump, { srgb: false, anisotropy: maxAnisotropy }),
  }
}

// Weathered Rhodian Limestone Windmill Tower Masonry
function createWindmillStoneTexture(maxAnisotropy) {
  const size = 512
  const canvas = makeCanvas(size, size)
  const ctx = canvas.getContext('2d')
  const rand = seededRandom(33018)

  if (ctx) {
    ctx.fillStyle = '#d2c3a8'
    ctx.fillRect(0, 0, size, size)

    const rows = 14
    const rowH = size / rows
    for (let r = 0; r < rows; r++) {
      const y = r * rowH
      const cols = 8
      const colW = size / cols
      const offset = (r % 2) * (colW * 0.5)
      for (let c = -1; c <= cols; c++) {
        const x = c * colW + offset
        const v = 196 + Math.floor((rand() - 0.5) * 34)
        ctx.fillStyle = `rgb(${v}, ${v - 14}, ${v - 32})`
        ctx.fillRect(x + 1, y + 1, colW - 2, rowH - 2)
        ctx.strokeStyle = 'rgba(84, 70, 52, 0.42)'
        ctx.lineWidth = 2
        ctx.strokeRect(x, y, colW, rowH)
      }
    }
    ctx.fillStyle = '#3b2616'
    ctx.fillRect(226, 384, 60, 128)
    ctx.strokeStyle = '#e0d2ba'
    ctx.lineWidth = 6
    ctx.strokeRect(226, 384, 60, 128)

    for (const wx of [110, 370]) {
      ctx.fillStyle = '#252d36'
      ctx.fillRect(wx, 180, 32, 48)
      ctx.strokeStyle = '#dfd0b8'
      ctx.lineWidth = 4
      ctx.strokeRect(wx, 180, 32, 48)
    }
  }

  return makeCanvasTexture(canvas, { srgb: true, anisotropy: maxAnisotropy })
}

// Classical Greek Striped Woven Linen Sail & Market Canopy Texture
function createSailTexture(primaryHex, stripeHex, maxAnisotropy) {
  const size = 256
  const canvas = makeCanvas(size, size)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = primaryHex
    ctx.fillRect(0, 0, size, size)
    ctx.fillStyle = stripeHex
    for (let x = 24; x < size; x += 64) ctx.fillRect(x, 0, 24, size)
    ctx.strokeStyle = 'rgba(42, 32, 20, 0.14)'
    ctx.lineWidth = 1
    for (let i = 0; i < size; i += 16) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke()
    }
  }
  return makeCanvasTexture(canvas, { srgb: true, anisotropy: maxAnisotropy })
}

// High-detail alpha-tested Mediterranean Botanical Foliage Sprigs (Pine boughs, Olive clusters, Cypress sprays!)
function createBotanicalFoliageTexture(kind, maxAnisotropy) {
  const size = 512
  const canvas = makeCanvas(size, size)
  const ctx = canvas.getContext('2d')
  const rand = seededRandom(kind === 'pine' ? 11402 : kind === 'olive' ? 22819 : 33941)

  if (ctx) {
    ctx.clearRect(0, 0, size, size)
    if (kind === 'pine') {
      const cx = size * 0.5, cy = size * 0.5
      ctx.strokeStyle = '#4c3522'
      ctx.lineWidth = 6
      for (let b = 0; b < 7; b++) {
        const a = (b / 7) * Math.PI * 2 + (rand() - 0.5) * 0.35
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(a) * 145, cy + Math.sin(a) * 145)
        ctx.stroke()
      }
      for (let c = 0; c < 46; c++) {
        const ang = rand() * Math.PI * 2
        const dist = Math.pow(rand(), 0.72) * 165
        const tx = cx + Math.cos(ang) * dist
        const ty = cy + Math.sin(ang) * dist
        const needles = 28
        for (let n = 0; n < needles; n++) {
          const na = (n / needles) * Math.PI * 2 + rand() * 0.25
          const len = 24 + rand() * 34
          const shade = 0.65 + (dist / 170) * 0.35 + (rand() - 0.5) * 0.18
          ctx.strokeStyle = `rgb(${Math.floor(38 * shade)}, ${Math.floor(78 * shade)}, ${Math.floor(34 * shade)})`
          ctx.lineWidth = 2.6 + rand() * 1.6
          ctx.beginPath()
          ctx.moveTo(tx, ty)
          ctx.lineTo(tx + Math.cos(na) * len, ty + Math.sin(na) * len)
          ctx.stroke()
        }
      }
    } else if (kind === 'olive') {
      const cx = size * 0.5, cy = size * 0.5
      for (let i = 0; i < 420; i++) {
        const ang = rand() * Math.PI * 2
        const dist = Math.pow(rand(), 0.65) * 205
        const lx = cx + Math.cos(ang) * dist
        const ly = cy + Math.sin(ang) * dist
        const rot = ang + (rand() - 0.5) * 1.4
        const silver = rand() > 0.55
        const l = 0.72 + rand() * 0.38
        ctx.fillStyle = silver
          ? `rgb(${Math.floor(108 * l)}, ${Math.floor(124 * l)}, ${Math.floor(88 * l)})`
          : `rgb(${Math.floor(66 * l)}, ${Math.floor(86 * l)}, ${Math.floor(48 * l)})`
        ctx.save()
        ctx.translate(lx, ly)
        ctx.rotate(rot)
        ctx.beginPath()
        ctx.ellipse(0, 0, 14 + rand() * 9, 4.8 + rand() * 2.5, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    } else {
      for (let i = 0; i < 520; i++) {
        const v = rand()
        const y = 26 + v * 460
        const maxHalfW = Math.sin(Math.pow(v, 0.72) * Math.PI) * 145
        const x = 256 + (rand() * 2 - 1) * maxHalfW
        const l = 0.60 + (1 - v) * 0.32 + (rand() - 0.5) * 0.25
        ctx.fillStyle = `rgb(${Math.floor(32 * l)}, ${Math.floor(68 * l)}, ${Math.floor(34 * l)})`
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate((x < 256 ? -0.35 : 0.35) + (rand() - 0.5) * 0.3)
        ctx.beginPath()
        ctx.ellipse(0, 0, 7 + rand() * 7, 18 + rand() * 14, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = maxAnisotropy
  tex.needsUpdate = true
  return tex
}

/**
 * Full 3-axis fragment-space triplanar photoreal PBR shader (Albedo + Tangent Normal + Roughness)
 * Zero stretched UVs on giant 270m quays, piers, marble pedestals, and karst limestone sea-cliffs!
 */
function applyWorldTriplanarStone(material, { blockScale = 0.14, seaWet = true, isLimestoneRock = false } = {}) {
  const key = `rhodes-tri-pbr-${blockScale.toFixed(3)}-${seaWet ? 1 : 0}-${isLimestoneRock ? 1 : 0}`
  material.customProgramCacheKey = () => key
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRhodesPos;\nvarying vec3 vRhodesNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 rhWp = vec4(transformed, 1.0);
        vec3 rhN = objectNormal;
        #ifdef USE_INSTANCING
          rhWp = instanceMatrix * rhWp;
          rhN = mat3(instanceMatrix) * rhN;
        #endif
        vRhodesPos = (modelMatrix * rhWp).xyz;
        vRhodesNorm = normalize(mat3(modelMatrix) * rhN);
      `)
    const s = blockScale.toFixed(4)
    const sy = (blockScale * 0.88).toFixed(4)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRhodesPos;
        varying vec3 vRhodesNorm;
        float rhHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rhNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(rhHash(i), rhHash(i + vec2(1.0, 0.0)), u.x),
            mix(rhHash(i + vec2(0.0, 1.0)), rhHash(i + 1.0), u.x),
            u.y
          );
        }
      `)
      .replace('#include <map_fragment>', `
        vec3 triW = pow(abs(normalize(vRhodesNorm)), vec3(4.0));
        triW /= max(triW.x + triW.y + triW.z, 0.0001);
        vec2 triUvX = vRhodesPos.zy * ${s};
        vec2 triUvY = vRhodesPos.xz * ${sy};
        vec2 triUvZ = vRhodesPos.xy * ${s};
        #ifdef USE_MAP
          vec4 txX = texture2D(map, triUvX);
          vec4 txY = texture2D(map, triUvY);
          vec4 txZ = texture2D(map, triUvZ);
          diffuseColor *= txX * triW.x + txY * triW.y + txZ * triW.z;
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          float triR =
            texture2D(roughnessMap, triUvX).g * triW.x +
            texture2D(roughnessMap, triUvY).g * triW.y +
            texture2D(roughnessMap, triUvZ).g * triW.z;
          roughnessFactor *= triR;
        #endif
        ${seaWet ? `
          float wetR = 1.0 - smoothstep(-0.2, 2.4, vRhodesPos.y);
          roughnessFactor = mix(roughnessFactor, 0.24, wetR * 0.65);
        ` : ''}
        roughnessFactor = clamp(roughnessFactor, 0.22, 0.98);
      `)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 wnTri = normalize(vRhodesNorm);
          vec3 tnX = texture2D(normalMap, triUvX).xyz * 2.0 - 1.0;
          vec3 tnY = texture2D(normalMap, triUvY).xyz * 2.0 - 1.0;
          vec3 tnZ = texture2D(normalMap, triUvZ).xyz * 2.0 - 1.0;
          tnX.xy *= normalScale; tnY.xy *= normalScale; tnZ.xy *= normalScale;
          vec3 nX = vec3(wnTri.x, tnX.y + wnTri.y, tnX.x * (wnTri.x < 0.0 ? -1.0 : 1.0) + wnTri.z);
          vec3 nY = vec3(tnY.x + wnTri.x, wnTri.y, tnY.y * (wnTri.y < 0.0 ? -1.0 : 1.0) + wnTri.z);
          vec3 nZ = vec3(tnZ.x * (wnTri.z < 0.0 ? -1.0 : 1.0) + wnTri.x, tnZ.y + wnTri.y, wnTri.z);
          normal = normalize((viewMatrix * vec4(normalize(nX * triW.x + nY * triW.y + nZ * triW.z), 0.0)).xyz);
        #endif
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float grain = rhNoise(vRhodesPos.xz * 0.14 + vRhodesPos.y * 0.12);
        float fineGrain = rhNoise(vRhodesPos.xz * 0.85 - vRhodesPos.y * 0.65);
        ${isLimestoneRock ? `
          // Sun-bleached Aegean karst cliff variation + warm upward crest + wet dark Aegean waterline
          diffuseColor.rgb *= 0.88 + grain * 0.22 + fineGrain * 0.08;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.03, 0.96), smoothstep(0.55, 0.94, vRhodesNorm.y) * 0.40);
          float wetBand = 1.0 - smoothstep(-0.2, 2.2, vRhodesPos.y + grain * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.42, 0.40), wetBand * 0.86);
        ` : `
          // Natural Pentelic travertine macro weathering + ground/sea-spray waterline darkening
          diffuseColor.rgb *= 0.90 + grain * 0.16 + fineGrain * 0.06;
          ${seaWet ? `
            float seaDamp = 1.0 - smoothstep(0.0, 2.5, vRhodesPos.y + grain * 0.4);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.46, 0.52, 0.48), seaDamp * 0.80);
          ` : ''}
        `}
      `)
  }
}

// World-Space Terracotta Barrel-Tile Roof PBR Shader (Albedo + Normal + Roughness)
function applyWorldRoofTiles(material) {
  material.customProgramCacheKey = () => 'rhodes-roof-pbr-v2'
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nvarying vec3 vRoofNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 rfWp = vec4(transformed, 1.0);
        vec3 rfN = objectNormal;
        #ifdef USE_INSTANCING
          rfWp = instanceMatrix * rfWp;
          rfN = mat3(instanceMatrix) * rfN;
        #endif
        vRoofPos = (modelMatrix * rfWp).xyz;
        vRoofNorm = normalize(mat3(modelMatrix) * rfN);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nvarying vec3 vRoofNorm;')
      .replace('#include <map_fragment>', `
        vec2 roofUv = abs(vRoofNorm.x) > abs(vRoofNorm.z)
          ? vec2(vRoofPos.z, vRoofPos.x + vRoofPos.y * 1.4) * 0.24
          : vec2(vRoofPos.x, vRoofPos.z + vRoofPos.y * 1.4) * 0.24;
        #ifdef USE_MAP
          diffuseColor *= texture2D(map, roofUv);
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= texture2D(roughnessMap, roofUv).g;
        #endif
        roughnessFactor = clamp(roughnessFactor, 0.45, 0.96);
      `)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D(normalMap, roofUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = perturbNormal2Arb(-vViewPosition, normal, mapN, faceDirection);
        #endif
      `)
  }
}

// Luminous Ancient Greek Hammered Burnished Bronze + Aegean Verdigris Patina + Warm Torch Radiance!
function applyAegeanBronzePatina(material, variantKey = 'std') {
  material.customProgramCacheKey = () => `rhodes-bronze-pbr-${variantKey}`
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBronzePos;\nvarying vec3 vBronzeNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 brWp = modelMatrix * vec4(transformed, 1.0);
        vBronzePos = brWp.xyz;
        vBronzeNorm = normalize(mat3(modelMatrix) * objectNormal);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBronzePos;\nvarying vec3 vBronzeNorm;')
      .replace('#include <map_fragment>', `
        vec3 bTriW = pow(abs(normalize(vBronzeNorm)), vec3(4.0));
        bTriW /= max(bTriW.x + bTriW.y + bTriW.z, 0.0001);
        vec2 bUvX = vBronzePos.zy * 0.22;
        vec2 bUvY = vBronzePos.xz * 0.22;
        vec2 bUvZ = vBronzePos.xy * 0.22;
        #ifdef USE_MAP
          diffuseColor *=
            texture2D(map, bUvX) * bTriW.x +
            texture2D(map, bUvY) * bTriW.y +
            texture2D(map, bUvZ) * bTriW.z;
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= (
            texture2D(roughnessMap, bUvX).g * bTriW.x +
            texture2D(roughnessMap, bUvY).g * bTriW.y +
            texture2D(roughnessMap, bUvZ).g * bTriW.z
          );
        #endif
        float bPat = 0.5 + 0.5 * sin(vBronzePos.x * 0.65 + vBronzePos.y * 0.55) * cos(vBronzePos.z * 0.72 - vBronzePos.y * 0.42);
        float bVerd = smoothstep(0.32, 0.88, vBronzeNorm.y) * smoothstep(0.34, 0.82, bPat) * 0.42;
        roughnessFactor = clamp(mix(roughnessFactor, 0.82, bVerd), 0.22, 0.90);
      `)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 bwn = normalize(vBronzeNorm);
          vec3 btnX = texture2D(normalMap, bUvX).xyz * 2.0 - 1.0;
          vec3 btnY = texture2D(normalMap, bUvY).xyz * 2.0 - 1.0;
          vec3 btnZ = texture2D(normalMap, bUvZ).xyz * 2.0 - 1.0;
          btnX.xy *= normalScale; btnY.xy *= normalScale; btnZ.xy *= normalScale;
          vec3 bnX = vec3(bwn.x, btnX.y + bwn.y, btnX.x * (bwn.x < 0.0 ? -1.0 : 1.0) + bwn.z);
          vec3 bnY = vec3(btnY.x + bwn.x, bwn.y, btnY.y * (bwn.y < 0.0 ? -1.0 : 1.0) + bwn.z);
          vec3 bnZ = vec3(btnZ.x * (bwn.z < 0.0 ? -1.0 : 1.0) + bwn.x, btnZ.y + bwn.y, bwn.z);
          normal = normalize((viewMatrix * vec4(normalize(bnX * bTriW.x + bnY * bTriW.y + bnZ * bTriW.z), 0.0)).xyz);
        #endif
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Restrained coastal turquoise verdigris pooling on upward ledges & cast seams
        float patNoise = 0.5 + 0.5 * sin(vBronzePos.x * 0.65 + vBronzePos.y * 0.55) * cos(vBronzePos.z * 0.72 - vBronzePos.y * 0.42);
        float verdigris = smoothstep(0.32, 0.88, vBronzeNorm.y) * smoothstep(0.34, 0.82, patNoise) * 0.36;
        vec3 patinaCol = vec3(0.26, 0.54, 0.46);
        diffuseColor.rgb = mix(diffuseColor.rgb, patinaCol, verdigris);
        // Sculptural cavity darkening underneath overhangs
        float underCrevice = smoothstep(0.10, -0.78, vBronzeNorm.y);
        diffuseColor.rgb *= 1.0 - underCrevice * 0.24;
        // Warm amber-gold radiance from Helios's roaring beacon torch illuminating his brow, shoulder & chest
        float torchDist = length(vBronzePos - vec3(11.4, 62.0, -2.0));
        float torchWarm = exp(-torchDist * 0.036);
        diffuseColor.rgb += vec3(0.30, 0.17, 0.04) * torchWarm;
      `)
  }
}

export function createRhodesMaterials({ maxAnisotropy = 8, quality = 'balanced' } = {}) {
  const texSize = quality === 'low' || quality === 0 ? 256 : 512

  // Photorealistic PBR Material Sets (Albedo + Scharr Tangent Normal + Roughness + Cavity AO)
  const marblePbr = loadPhotorealPbrSet(RHODES_MARBLE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.8, roughnessMin: 0.38, roughnessMax: 0.86, cavityStrength: 0.30,
    fallbackHex: '#e6dbc8',
  })
  const bronzePbr = loadPhotorealPbrSet(RHODES_BRONZE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.0, roughnessMin: 0.24, roughnessMax: 0.68, cavityStrength: 0.28,
    fallbackHex: '#c59656',
  })
  const roofPbr = loadPhotorealPbrSet(RHODES_ROOF_URL, {
    repeat: [2, 2], maxAnisotropy, size: texSize,
    normalStrength: 3.4, roughnessMin: 0.54, roughnessMax: 0.94, cavityStrength: 0.36,
    fallbackHex: '#c46c44',
  })
  const karstPbr = loadPhotorealPbrSet(RHODES_KARST_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.8, roughnessMin: 0.64, roughnessMax: 0.97, cavityStrength: 0.38,
    fallbackHex: '#d5cbb8',
  })
  const barkPbr = loadPhotorealPbrSet(RHODES_BARK_URL, {
    repeat: [2, 6], maxAnisotropy, size: texSize,
    normalStrength: 3.6, roughnessMin: 0.72, roughnessMax: 0.98, cavityStrength: 0.38,
    fallbackHex: '#5d432c',
  })

  const villaTex = createGreekVillaTextures(maxAnisotropy)
  const windmillTex = createWindmillStoneTexture(maxAnisotropy)
  const sailCrimsonTex = createSailTexture('#9e2922', '#efe2c8', maxAnisotropy)
  const sailIvoryTex = createSailTexture('#efe2c8', '#b83c2a', maxAnisotropy)
  const sailAegeanTex = createSailTexture('#1b5278', '#efe2c8', maxAnisotropy)
  const awningOchreTex = createSailTexture('#c4742a', '#efe2c8', maxAnisotropy)

  const pineLeafTex = createBotanicalFoliageTexture('pine', maxAnisotropy)
  const oliveLeafTex = createBotanicalFoliageTexture('olive', maxAnisotropy)
  const cypressLeafTex = createBotanicalFoliageTexture('cypress', maxAnisotropy)

  const marble = new THREE.MeshStandardMaterial({
    color: '#f2eadb',
    map: marblePbr.map,
    normalMap: marblePbr.normalMap,
    normalScale: new THREE.Vector2(1.20, 1.20),
    roughnessMap: marblePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.72,
  })
  applyWorldTriplanarStone(marble, { blockScale: 0.14, seaWet: true })

  const warmMarble = new THREE.MeshStandardMaterial({
    color: '#e6d4b8',
    map: marblePbr.map,
    normalMap: marblePbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: marblePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.68,
  })
  applyWorldTriplanarStone(warmMarble, { blockScale: 0.16, seaWet: true })

  // Sun-bleached pale Aegean coastal karst limestone cliffs & sea-crags
  const limestone = new THREE.MeshStandardMaterial({
    color: '#e5ddd0',
    map: karstPbr.map,
    normalMap: karstPbr.normalMap,
    normalScale: new THREE.Vector2(1.60, 1.60),
    roughnessMap: karstPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.56,
  })
  applyWorldTriplanarStone(limestone, { blockScale: 0.075, seaWet: true, isLimestoneRock: true })

  // Monumental sunlit hammered antique Corinthian bronze (rich warm bronze sheen + riveted normal relief + Aegean verdigris)
  const bronze = new THREE.MeshStandardMaterial({
    color: '#e2b980',
    map: bronzePbr.map,
    normalMap: bronzePbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: bronzePbr.roughnessMap,
    metalness: 0.78,
    roughness: 0.88,
    envMapIntensity: 1.05,
  })
  applyAegeanBronzePatina(bronze, 'hero')

  const darkBronze = new THREE.MeshStandardMaterial({
    color: '#a88354',
    map: bronzePbr.map,
    normalMap: bronzePbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: bronzePbr.roughnessMap,
    metalness: 0.76,
    roughness: 0.94,
    envMapIntensity: 0.95,
  })
  applyAegeanBronzePatina(darkBronze, 'dark')

  const cloakBronze = new THREE.MeshStandardMaterial({
    color: '#c48556',
    map: bronzePbr.map,
    normalMap: bronzePbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: bronzePbr.roughnessMap,
    metalness: 0.68,
    roughness: 0.96,
    side: THREE.DoubleSide,
    envMapIntensity: 0.92,
  })
  applyAegeanBronzePatina(cloakBronze, 'cloak')

  const sunGold = new THREE.MeshStandardMaterial({
    color: '#f2c55c',
    normalMap: bronzePbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: bronzePbr.roughnessMap,
    metalness: 0.88,
    roughness: 0.48,
    emissive: '#5a3206',
    emissiveIntensity: 0.22,
    envMapIntensity: 1.25,
  })

  // Crisp world-mapped photoreal Mediterranean terracotta barrel-tiles (for stoas & temples)
  const terracotta = new THREE.MeshStandardMaterial({
    color: '#f5d2be',
    map: roofPbr.map,
    normalMap: roofPbr.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: roofPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.58,
  })
  applyWorldRoofTiles(terracotta)

  const villaWall = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: villaTex.map,
    bumpMap: villaTex.bumpMap,
    bumpScale: 0.07,
    roughness: 0.88,
    metalness: 0.01,
  })

  const villaRoof = new THREE.MeshStandardMaterial({
    color: '#f5d5c2',
    map: roofPbr.map,
    normalMap: roofPbr.normalMap,
    normalScale: new THREE.Vector2(1.30, 1.30),
    roughnessMap: roofPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
  })

  const windmillStone = new THREE.MeshStandardMaterial({
    color: '#e5d7c0',
    map: windmillTex,
    normalMap: marblePbr.normalMap,
    normalScale: new THREE.Vector2(0.80, 0.80),
    roughness: 0.88,
    metalness: 0.02,
  })

  const whitewash = new THREE.MeshStandardMaterial({
    color: '#ece2d0',
    map: marblePbr.map,
    normalMap: marblePbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: marblePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
  })

  const sailMats = [
    new THREE.MeshStandardMaterial({ map: sailCrimsonTex, roughness: 0.84, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: sailIvoryTex, roughness: 0.86, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: sailAegeanTex, roughness: 0.84, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: awningOchreTex, roughness: 0.86, side: THREE.DoubleSide }),
  ]

  // Alpha-tested botanical foliage materials with real shadows
  const makeFoliageMat = tex => new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
    vertexColors: true,
  })
  const pineFoliageMat = makeFoliageMat(pineLeafTex)
  const oliveFoliageMat = makeFoliageMat(oliveLeafTex)
  const cypressFoliageMat = makeFoliageMat(cypressLeafTex)
  const barkMat = new THREE.MeshStandardMaterial({
    color: '#785a3e',
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  })

  const flameClock = { value: 0 }
  const torchFlame = new THREE.ShaderMaterial({
    uniforms: { clock: flameClock },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float clock;
      varying vec2 vUv;
      varying float vHeight;
      void main() {
        vUv = uv;
        vHeight = uv.y;
        vec3 p = position;
        float sway = sin(clock * 5.2 + p.y * 0.9 + p.x * 1.4) * 0.34 * uv.y;
        float flutter = cos(clock * 8.4 + p.y * 1.6 - p.z * 1.8) * 0.18 * uv.y;
        p.x += sway;
        p.z += flutter;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float clock;
      varying vec2 vUv;
      varying float vHeight;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x),
          u.y
        );
      }
      void main() {
        vec2 q = vec2(vUv.x * 4.5, vUv.y * 3.4 - clock * 2.8);
        float n = noise(q) * 0.65 + noise(q * 2.1 + vec2(3.1, -clock * 1.8)) * 0.35;
        float center = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float tongue = smoothstep(0.10, 0.82, center * (1.28 - vHeight * 0.72) + (n - 0.42) * 0.55);
        float fade = smoothstep(0.0, 0.12, vHeight) * (1.0 - smoothstep(0.65, 1.0, vHeight));
        float intensity = tongue * fade;
        if (intensity < 0.03) discard;
        vec3 deepOrange = vec3(1.15, 0.24, 0.02);
        vec3 gold = vec3(1.85, 0.92, 0.16);
        vec3 whiteHot = vec3(2.4, 1.95, 1.15);
        vec3 col = mix(deepOrange, gold, smoothstep(0.12, 0.60, intensity));
        col = mix(col, whiteHot, smoothstep(0.58, 0.95, intensity * (1.15 - vHeight * 0.45)));
        gl_FragColor = vec4(col, clamp(intensity * 1.15, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const pbrSets = [marblePbr, bronzePbr, roofPbr, karstPbr, barkPbr]
  const allTextures = [
    villaTex.map, villaTex.bumpMap,
    windmillTex, sailCrimsonTex, sailIvoryTex, sailAegeanTex, awningOchreTex,
    pineLeafTex, oliveLeafTex, cypressLeafTex,
  ]
  const allMaterials = [
    marble, warmMarble, bronze, darkBronze, cloakBronze,
    sunGold, terracotta, villaWall, villaRoof, windmillStone,
    whitewash, limestone, torchFlame,
    pineFoliageMat, oliveFoliageMat, cypressFoliageMat, barkMat,
    ...sailMats,
  ]

  return {
    marble,
    warmMarble,
    bronze,
    darkBronze,
    cloakBronze,
    sunGold,
    terracotta,
    villaWall,
    villaRoof,
    windmillStone,
    whitewash,
    limestone,
    sailMats,
    pineFoliageMat,
    oliveFoliageMat,
    cypressFoliageMat,
    barkMat,
    torchFlame,
    karstPbr,
    barkPbr,
    update(time) {
      flameClock.value = time
    },
    dispose() {
      for (const p of pbrSets) p.dispose()
      for (const t of allTextures) t.dispose()
      for (const m of allMaterials) m.dispose()
    },
  }
}
