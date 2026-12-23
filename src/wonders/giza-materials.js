import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'

const TURA_LIMESTONE_URL = new URL('../assets/images/giza_tura_limestone_1796934690494.jpg', import.meta.url).href
const CARVED_SANDSTONE_URL = new URL('../assets/images/giza_carved_sandstone_1796934689988.jpg', import.meta.url).href
const DESERT_SAND_URL = new URL('../assets/images/giza_desert_sand_1796934691610.jpg', import.meta.url).href
const SPHINX_BEDROCK_URL = new URL('../assets/images/giza_sphinx_bedrock_1796934690785.jpg', import.meta.url).href
const RED_GRANITE_URL = new URL('../assets/images/giza_red_granite_1796934691639.jpg', import.meta.url).href
const PALM_BARK_URL = new URL('../assets/images/giza_palm_bark_1796934691513.jpg', import.meta.url).href

function makeCanvas(width, height) {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return { width, height, getContext: () => null }
}

function hash2(x, y, seed = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453
  return n - Math.floor(n)
}

function finalizeTexture(canvas, { repeat = [1, 1], srgb = true, maxAnisotropy = 8, clampEdge = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
  tex.repeat.set(repeat[0], repeat[1])
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.anisotropy = maxAnisotropy
  tex.needsUpdate = true
  return tex
}

/**
 * World-space photoreal desert patina & seamless fragment-space triplanar PBR shader.
 * Safely injects after `#include <worldpos_vertex>` (with full `#ifdef USE_INSTANCING` support)
 * so every pyramid, sculpted Sphinx, temple pylon, column, boulder, and sandbank compiles with
 * zero WebGL errors and zero UV stretching or curved-mesh seams!
 */
function applyDesertPatinaShader(material, {
  macroScale = 0.016,
  macroStrength = 0.14,
  sandDriftHeight = 14.0,
  sandDriftStrength = 0.36,
  ledgeDust = 0.24,
  contactAoHeight = 1.6,
  warmRim = 0.05,
  triplanarWorldUv = false,
  worldUvScale = 0.14,
} = {}) {
  const cacheKey = `giza-pat-${triplanarWorldUv ? 1 : 0}-${worldUvScale}-${macroScale}-${sandDriftHeight}-${sandDriftStrength}-${ledgeDust}`
  material.customProgramCacheKey = () => cacheKey
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;\nvarying vec3 vWorldN;')
      .replace('#include <worldpos_vertex>', `
        #include <worldpos_vertex>
        vec4 patWorldPos = vec4(transformed, 1.0);
        vec3 patWorldNorm = objectNormal;
        #ifdef USE_INSTANCING
          patWorldPos = instanceMatrix * patWorldPos;
          patWorldNorm = mat3(instanceMatrix) * patWorldNorm;
        #endif
        vWorldP = (modelMatrix * patWorldPos).xyz;
        vWorldN = normalize(mat3(modelMatrix) * patWorldNorm);
      `)

    let frag = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldP;
        varying vec3 vWorldN;
        float patHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float patNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(patHash(i), patHash(i + vec2(1.0, 0.0)), u.x),
            mix(patHash(i + vec2(0.0, 1.0)), patHash(i + 1.0), u.x),
            u.y
          );
        }
        float patFbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * patNoise(p);
            p = r * p * 2.03 + vec2(11.4, 7.2);
            a *= 0.5;
          }
          return v;
        }
      `)

    if (triplanarWorldUv) {
      const s = worldUvScale.toFixed(4)
      frag = frag
        .replace('#include <map_fragment>', `
          vec3 triW = pow(abs(normalize(vWorldN)), vec3(4.0));
          triW /= max(0.0001, triW.x + triW.y + triW.z);
          vec2 triUvX = vWorldP.zy * ${s};
          vec2 triUvY = vWorldP.xz * ${s};
          vec2 triUvZ = vWorldP.xy * ${s};
          #ifdef USE_MAP
            vec4 sampledDiffuseColor =
              texture2D(map, triUvX) * triW.x +
              texture2D(map, triUvY) * triW.y +
              texture2D(map, triUvZ) * triW.z;
            diffuseColor *= sampledDiffuseColor;
          #endif
        `)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = roughness;
          #ifdef USE_ROUGHNESSMAP
            float triRough =
              texture2D(roughnessMap, triUvX).g * triW.x +
              texture2D(roughnessMap, triUvY).g * triW.y +
              texture2D(roughnessMap, triUvZ).g * triW.z;
            roughnessFactor *= triRough;
          #endif
          float sandR = (1.0 - smoothstep(0.0, ${sandDriftHeight.toFixed(2)}, vWorldP.y)) * 0.12;
          float microVar = (patFbm(vWorldP.xz * 0.24 + vWorldP.y * 0.18) - 0.5) * 0.12;
          roughnessFactor = clamp(roughnessFactor + sandR + microVar, 0.26, 0.98);
        `)
        .replace('#include <normal_fragment_maps>', `
          #ifdef USE_NORMALMAP_TANGENTSPACE
            vec3 wnTri = normalize(vWorldN);
            vec3 tnX = texture2D(normalMap, triUvX).xyz * 2.0 - 1.0;
            vec3 tnY = texture2D(normalMap, triUvY).xyz * 2.0 - 1.0;
            vec3 tnZ = texture2D(normalMap, triUvZ).xyz * 2.0 - 1.0;
            tnX.xy *= normalScale;
            tnY.xy *= normalScale;
            tnZ.xy *= normalScale;
            vec3 nX = vec3(wnTri.x, tnX.y + wnTri.y, tnX.x * (wnTri.x < 0.0 ? -1.0 : 1.0) + wnTri.z);
            vec3 nY = vec3(tnY.x + wnTri.x, wnTri.y, tnY.y * (wnTri.y < 0.0 ? -1.0 : 1.0) + wnTri.z);
            vec3 nZ = vec3(tnZ.x * (wnTri.z < 0.0 ? -1.0 : 1.0) + wnTri.x, tnZ.y + wnTri.y, wnTri.z);
            vec3 worldNFinal = normalize(nX * triW.x + nY * triW.y + nZ * triW.z);
            normal = normalize((viewMatrix * vec4(worldNFinal, 0.0)).xyz);
          #endif
        `)
    } else {
      frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float sandR = (1.0 - smoothstep(0.0, ${sandDriftHeight.toFixed(2)}, vWorldP.y)) * 0.12;
        float microVar = (patFbm(vWorldP.xz * 0.24 + vWorldP.y * 0.18) - 0.5) * 0.12;
        roughnessFactor = clamp(roughnessFactor + sandR + microVar, 0.26, 0.98);
      `)
    }

    frag = frag.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 wp = vWorldP;
      vec3 wn = normalize(vWorldN);

      // Dual-scale anti-tiling geological weathering variation
      float macroA = patFbm(wp.xz * ${macroScale.toFixed(4)} + vec2(wp.y * 0.019, -wp.y * 0.011));
      float macroB = patFbm(wp.xy * ${(macroScale * 2.4).toFixed(4)} + wp.zy * ${(macroScale * 1.9).toFixed(4)});
      float strata = sin(wp.y * 1.35 + macroA * 3.8) * 0.5 + 0.5;
      float varTone = 1.0 + (macroA - 0.5) * ${(macroStrength * 2.0).toFixed(3)} + (macroB - 0.5) * ${(macroStrength * 1.1).toFixed(3)};

      vec3 col = diffuseColor.rgb * varTone;
      col *= mix(vec3(0.95, 0.93, 0.90), vec3(1.04, 1.01, 0.96), strata);

      // Wind-blown Saharan golden sand accumulation near ground & settling on flat ledges
      float lowSand = (1.0 - smoothstep(-0.5, ${sandDriftHeight.toFixed(2)}, wp.y)) * (0.45 + 0.55 * macroA);
      float topDust = smoothstep(0.58, 0.94, wn.y) * (0.35 + 0.65 * macroB) * ${ledgeDust.toFixed(3)};
      float dustMask = clamp(lowSand * ${sandDriftStrength.toFixed(3)} + topDust, 0.0, 0.65);
      vec3 saharaSand = vec3(0.84, 0.67, 0.43) * (0.90 + 0.20 * macroB);
      col = mix(col, saharaSand, dustMask);

      // Ground contact AO band so stone plinths and masonry sit heavily in the earth
      float groundAo = mix(0.76, 1.0, smoothstep(-0.4, ${contactAoHeight.toFixed(2)}, wp.y));
      col *= groundAo;

      // Subtle warm upward sky/sun bounce
      col += vec3(0.16, 0.11, 0.04) * (${warmRim.toFixed(3)} * smoothstep(0.25, 0.88, wn.y));
      diffuseColor.rgb = col;
    `)

    shader.fragmentShader = frag
  }
}

// Weathered Stone-Carved Nemes Headdress Texture: authentic monolithic Giza limestone with delicate carved stone pleats (no dark barrel stripes!)
function createWeatheredNemesTexture(maxAnisotropy) {
  const c = makeCanvas(512, 512)
  const ctx = c.getContext('2d')
  if (ctx) {
    // Matches the warm weathered ochre limestone of the Sphinx body & face
    ctx.fillStyle = '#d6b482'
    ctx.fillRect(0, 0, 512, 512)

    // Delicate shallow carved stone pleats with faint sun-bleached ochre & dusty antique pigment traces
    const bands = 22
    const bh = 512 / bands
    for (let i = 0; i < bands; i++) {
      const y = i * bh
      ctx.fillStyle = 'rgba(116,86,52,0.20)'
      ctx.fillRect(0, y, 512, 2.2)
      ctx.fillStyle = 'rgba(248,232,202,0.22)'
      ctx.fillRect(0, y + 2.2, 512, 1.8)
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(104,96,86,0.10)'
        ctx.fillRect(0, y + 3.5, 512, bh - 4.5)
      }
    }
    // Natural limestone pitting & Saharan wind weathering
    for (let i = 0; i < 6500; i++) {
      const x = hash2(i, 1, 31) * 512
      const y = hash2(i, 2, 31) * 512
      const v = hash2(i, 3, 31)
      ctx.fillStyle = v > 0.55
        ? 'rgba(232,208,168,0.22)'
        : v > 0.25 ? 'rgba(158,122,78,0.16)' : 'rgba(98,72,44,0.16)'
      ctx.fillRect(x, y, 3 + hash2(i, 4, 31) * 8, 1.5 + hash2(i, 5, 31) * 2.2)
    }
  }
  return finalizeTexture(c, { repeat: [1, 1], srgb: true, maxAnisotropy })
}

// High-Detail Mudbrick Nile Worker Village Texture (weathered sun-baked adobe courses, cedar roof beams, recessed shadowed windows & ground plaster decay)
function createMudbrickVillageTexture(maxAnisotropy) {
  const c = makeCanvas(512, 512)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#c4a47b'
    ctx.fillRect(0, 0, 512, 512)
    // Mudbrick horizontal plaster courses & straw flecks
    for (let y = 0; y < 512; y += 16) {
      ctx.fillStyle = 'rgba(110,78,44,0.12)'
      ctx.fillRect(0, y, 512, 2)
    }
    for (let i = 0; i < 7200; i++) {
      const x = hash2(i, 7, 3) * 512
      const y = hash2(i, 8, 3) * 512
      const r = hash2(i, 9, 3)
      ctx.fillStyle = r > 0.55 ? 'rgba(232,206,166,0.18)' : 'rgba(116,84,48,0.19)'
      ctx.fillRect(x, y, 2 + hash2(i, 10, 3) * 5, 2)
    }
    // Lower damp/sand-scoured base band
    const baseGrad = ctx.createLinearGradient(0, 410, 0, 512)
    baseGrad.addColorStop(0, 'rgba(132,96,58,0)')
    baseGrad.addColorStop(1, 'rgba(112,78,46,0.45)')
    ctx.fillStyle = baseGrad
    ctx.fillRect(0, 410, 512, 102)

    // Protruding cedar roof-joist beam ends & cornice shadow
    ctx.fillStyle = 'rgba(56,36,18,0.34)'
    ctx.fillRect(0, 38, 512, 10)
    for (let bx = 18; bx < 512; bx += 42) {
      ctx.fillStyle = '#4f321a'
      ctx.fillRect(bx, 22, 14, 15)
      ctx.fillStyle = 'rgba(28,16,8,0.35)'
      ctx.fillRect(bx + 2, 37, 14, 8)
    }
    // Deep cool-shaded recessed desert windows with weathered timber lintels & mashrabiya lattice
    for (let row = 0; row < 2; row++) {
      const wy = 115 + row * 185
      for (let col = 0; col < 3; col++) {
        const wx = 55 + col * 155
        ctx.fillStyle = '#472d18'
        ctx.fillRect(wx - 10, wy - 13, 72, 13)
        ctx.fillStyle = '#1b130d'
        ctx.fillRect(wx, wy, 52, 68)
        ctx.fillStyle = '#5e3e22'
        ctx.fillRect(wx + 24, wy, 4, 68)
        ctx.fillRect(wx, wy + 22, 52, 3)
        ctx.fillRect(wx, wy + 44, 52, 3)
      }
    }
  }
  return finalizeTexture(c, { repeat: [1, 1], srgb: true, maxAnisotropy })
}

// High-Detail Botanical Date Palm Frond Alpha-Cutout Texture (512x512, 56 pairs of feathery pinnate leaflets, central midrib, sun-bleached tips)
function createDatePalmFrondTexture(maxAnisotropy, { dried = false } = {}) {
  const c = makeCanvas(512, 512)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512)
    // Central fibrous rachis stem tapering smoothly from stout petiole base (y=508) to fine tip (y=12)
    const stemGrad = ctx.createLinearGradient(256, 512, 256, 12)
    if (dried) {
      stemGrad.addColorStop(0, '#785a34')
      stemGrad.addColorStop(1, '#a88754')
    } else {
      stemGrad.addColorStop(0, '#7a6f36')
      stemGrad.addColorStop(0.25, '#6a7832')
      stemGrad.addColorStop(1, '#8c9c46')
    }
    ctx.strokeStyle = stemGrad
    ctx.lineCap = 'round'
    for (let s = 0; s < 16; s++) {
      const t0 = s / 16
      const t1 = (s + 1) / 16
      ctx.lineWidth = Math.max(2, 14 * (1 - t0 * 0.82))
      ctx.beginPath()
      ctx.moveTo(256, 508 - t0 * 494)
      ctx.lineTo(256, 508 - t1 * 494)
      ctx.stroke()
    }

    // 58 pairs of slender sword-like pinnate leaflets with subtle shadow crease & natural irregularity
    const pairs = 58
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1)
      const y = 486 - t * 468
      const env = Math.sin(Math.pow(t, 0.68) * Math.PI)
      const baseLen = 28 + env * 212
      const forwardSweep = 26 + t * 88
      for (const side of [-1, 1]) {
        const rnd = hash2(i, side + 4, dried ? 142 : 77)
        const len = baseLen * (0.86 + rnd * 0.24)
        const droop = forwardSweep * (0.85 + hash2(i, side + 8, 91) * 0.30)
        const width = (4.5 + env * 5.2) * (0.82 + rnd * 0.32)
        const shade = 0.72 + hash2(i, side + 2, 55) * 0.40

        const tipX = 256 + side * len
        const tipY = y - droop
        const midX = 256 + side * len * 0.56
        const midY = y - droop * 0.36

        const grad = ctx.createLinearGradient(256, y, tipX, tipY)
        if (dried) {
          const r0 = Math.round(138 * shade), g0 = Math.round(108 * shade), b0 = Math.round(62 * shade)
          const r1 = Math.round(176 * shade), g1 = Math.round(146 * shade), b1 = Math.round(88 * shade)
          grad.addColorStop(0, `rgb(${r0},${g0},${b0})`)
          grad.addColorStop(1, `rgb(${r1},${g1},${b1})`)
        } else {
          // Olive-sage Saharan Phoenix dactylifera date palm palette (natural dusty desert green, never neon!)
          const r0 = Math.round((46 + t * 18) * shade)
          const g0 = Math.round((82 + t * 22) * shade)
          const b0 = Math.round((34 + t * 8) * shade)
          const r1 = Math.round((88 + t * 32) * shade)
          const g1 = Math.round((118 + t * 24) * shade)
          const b1 = Math.round((48 + t * 10) * shade)
          grad.addColorStop(0, `rgb(${r0},${g0},${b0})`)
          grad.addColorStop(0.76, `rgb(${r1},${g1},${b1})`)
          grad.addColorStop(1, `rgb(${Math.min(220, r1 + 42)},${Math.min(200, g1 + 18)},${b1 + 12})`)
        }
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.moveTo(256, y + width * 0.5)
        ctx.quadraticCurveTo(midX, midY - width * 0.45, tipX, tipY)
        ctx.quadraticCurveTo(midX, midY + width * 0.75, 256, y - width * 0.55)
        ctx.closePath()
        ctx.fill()
      }
    }
  }
  return finalizeTexture(c, { repeat: [1, 1], srgb: true, maxAnisotropy, clampEdge: true })
}

// Egyptian Nile Papyrus Reed Cluster Texture (slender triangular stems + feathery starburst papyrus umbels!)
function createPapyrusReedTexture(maxAnisotropy) {
  const c = makeCanvas(256, 512)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, 256, 512)
    const stalks = [
      { bx: 128, tx: 118, ty: 88, h: 420, r: 54 },
      { bx: 118, tx: 72, ty: 128, h: 380, r: 46 },
      { bx: 138, tx: 184, ty: 118, h: 390, r: 48 },
      { bx: 108, tx: 52, ty: 196, h: 310, r: 38 },
      { bx: 148, tx: 204, ty: 188, h: 320, r: 40 },
    ]
    for (const [si, s] of stalks.entries()) {
      ctx.strokeStyle = si % 2 === 0 ? '#4f6d2c' : '#5e7a34'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(s.bx, 508)
      ctx.quadraticCurveTo((s.bx + s.tx) * 0.5, 310, s.tx, s.ty)
      ctx.stroke()

      // Feathery papyrus starburst umbel crown
      for (let k = 0; k < 28; k++) {
        const ang = -Math.PI * 0.95 + (k / 27) * Math.PI * 1.9
        const len = s.r * (0.68 + hash2(si, k, 18) * 0.45)
        const ex = s.tx + Math.cos(ang) * len
        const ey = s.ty + Math.sin(ang) * len * 0.8 + len * 0.28
        ctx.strokeStyle = k % 3 === 0 ? '#8c9640' : '#55752e'
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.moveTo(s.tx, s.ty)
        ctx.quadraticCurveTo(s.tx + Math.cos(ang) * len * 0.55, s.ty + Math.sin(ang) * len * 0.4, ex, ey)
        ctx.stroke()
      }
    }
    // Lower reed sheath leaves near waterline
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1
      const len = 55 + hash2(i, 2, 9) * 65
      ctx.strokeStyle = i % 3 === 0 ? '#8e7c44' : '#4a6226'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(128 + side * 8, 508)
      ctx.quadraticCurveTo(128 + side * len * 0.5, 430, 128 + side * len, 390 + i * 7)
      ctx.stroke()
    }
  }
  return finalizeTexture(c, { repeat: [1, 1], srgb: true, maxAnisotropy, clampEdge: true })
}

// Dry Saharan Camelthorn / Desert Scrub Tuft Texture
function createDesertScrubTexture(maxAnisotropy) {
  const c = makeCanvas(256, 256)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256)
    for (let i = 0; i < 38; i++) {
      const ang = -Math.PI * 0.88 + (i / 37) * Math.PI * 0.76
      const len = 72 + hash2(i, 3, 62) * 125
      const ex = 128 + Math.cos(ang) * len
      const ey = 248 + Math.sin(ang) * len
      ctx.strokeStyle = i % 3 === 0 ? '#8c7a48' : (i % 2 === 0 ? '#696c3c' : '#575e32')
      ctx.lineWidth = 2.5 + hash2(i, 5, 62) * 2.5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(128 + (hash2(i, 1, 62) - 0.5) * 34, 248)
      ctx.quadraticCurveTo(128 + Math.cos(ang) * len * 0.45, 248 + Math.sin(ang) * len * 0.58, ex, ey)
      ctx.stroke()
    }
  }
  return finalizeTexture(c, { repeat: [1, 1], srgb: true, maxAnisotropy, clampEdge: true })
}

// Woven Linen Egyptian Felucca / Solar Barque Sail Texture
function createEgyptianSailTexture(stripeColor, maxAnisotropy) {
  const c = makeCanvas(256, 256)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#ece0c6'
    ctx.fillRect(0, 0, 256, 256)
    ctx.fillStyle = stripeColor
    ctx.fillRect(0, 28, 256, 18)
    ctx.fillRect(0, 206, 256, 18)
    ctx.fillStyle = '#be8228'
    ctx.beginPath()
    ctx.arc(128, 128, 26, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(92,66,38,0.10)'
    for (let y = 0; y < 256; y += 3) ctx.fillRect(0, y, 256, 1)
    for (let x = 0; x < 256; x += 6) ctx.fillRect(x, 0, 1, 256)
  }
  return finalizeTexture(c, { repeat: [1, 1], srgb: true, maxAnisotropy })
}

// Subtle wind sway vertex shader for botanical fronds & papyrus reeds
function applyWindSwayShader(material, clockUniform, { amplitude = 0.22, speed = 1.65, yBase = 0.0, ySpan = 5.0 } = {}) {
  const windKey = `giza-wind-${amplitude}-${speed}-${yBase}-${ySpan}`
  material.customProgramCacheKey = () => windKey
  material.onBeforeCompile = shader => {
    shader.uniforms.uWindClock = clockUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindClock;')
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float swayH = clamp((position.y - ${yBase.toFixed(2)}) / ${ySpan.toFixed(2)}, 0.0, 1.0);
        float phase = uWindClock * ${speed.toFixed(2)} + position.x * 0.45 + position.z * 0.45;
        #ifdef USE_INSTANCING
          phase += instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
        #endif
        float gust = sin(phase) * 0.72 + sin(phase * 1.9 + 1.3) * 0.28;
        transformed.x += gust * ${amplitude.toFixed(3)} * swayH * swayH;
        transformed.z += cos(phase * 0.85) * ${(amplitude * 0.65).toFixed(3)} * swayH * swayH;
      `)
  }
}

// Rich Turbulent Egyptian Temple Brazier Flame Shader (fiery amber-orange-crimson wisps, not white teardrops!)
function createDesertFlameMaterial() {
  const clock = { value: 0 }
  const mat = new THREE.ShaderMaterial({
    uniforms: { clock },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float clock;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float h = clamp(uv.y, 0.0, 1.0);
        float sway = sin(clock * 7.2 + h * 5.8 + p.x * 2.4) * 0.28 * h;
        p.x += sway;
        p.z += cos(clock * 5.9 + h * 4.9) * 0.20 * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float clock;
      varying vec2 vUv;
      float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float fNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x),
          mix(fHash(i + vec2(0.0, 1.0)), fHash(i + 1.0), u.x),
          u.y
        );
      }
      void main() {
        float h = vUv.y;
        float n = fNoise(vec2(vUv.x * 7.0, h * 5.5 - clock * 5.4)) * 0.65
                + fNoise(vec2(vUv.x * 15.0, h * 10.0 - clock * 8.2)) * 0.35;
        float tongues = smoothstep(0.18, 0.85, n + (1.0 - h) * 0.45);
        float shape = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.24, 0.96, h + (0.5 - n) * 0.42)) * tongues;
        vec3 col = mix(vec3(1.55, 0.82, 0.14), vec3(0.92, 0.18, 0.01), smoothstep(0.10, 0.72, h));
        col = mix(col, vec3(0.42, 0.04, 0.01), smoothstep(0.68, 0.95, h));
        float alpha = clamp(shape * 0.92, 0.0, 0.92);
        if (alpha < 0.05) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  return { mat, clock }
}

export function createGizaMaterials(maxAnisotropy = 8, { quality = 'balanced' } = {}) {
  const texSize = quality === 'low' || quality === 0 ? 256 : 512

  // 1. Load & Synthesize all 6 Photorealistic PBR Material Sets (Albedo + Tangent Normal + Roughness + Cavity AO)
  const turaPbr = loadPhotorealPbrSet(TURA_LIMESTONE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.8, roughnessMin: 0.42, roughnessMax: 0.88, cavityStrength: 0.30,
    fallbackHex: '#ebe0cc',
  })
  const carvedPbr = loadPhotorealPbrSet(CARVED_SANDSTONE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.4, roughnessMin: 0.54, roughnessMax: 0.95, cavityStrength: 0.38,
    fallbackHex: '#cfa976',
  })
  const sphinxPbr = loadPhotorealPbrSet(SPHINX_BEDROCK_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.6, roughnessMin: 0.62, roughnessMax: 0.96, cavityStrength: 0.36,
    fallbackHex: '#c8a370',
  })
  const granitePbr = loadPhotorealPbrSet(RED_GRANITE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.2, roughnessMin: 0.26, roughnessMax: 0.72, cavityStrength: 0.22,
    fallbackHex: '#8d513d',
  })
  const palmBarkPbr = loadPhotorealPbrSet(PALM_BARK_URL, {
    repeat: [2, 8], maxAnisotropy, size: texSize,
    normalStrength: 4.0, roughnessMin: 0.72, roughnessMax: 0.98, cavityStrength: 0.40,
    fallbackHex: '#6c5035',
  })
  const desertSandPbr = loadPhotorealPbrSet(DESERT_SAND_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.5, roughnessMin: 0.68, roughnessMax: 0.96, cavityStrength: 0.22,
    fallbackHex: '#d5b078',
  })

  const nemesTex = createWeatheredNemesTexture(maxAnisotropy)
  const villageTex = createMudbrickVillageTexture(maxAnisotropy)
  const palmFrondTex = createDatePalmFrondTexture(maxAnisotropy, { dried: false })
  const deadFrondTex = createDatePalmFrondTexture(maxAnisotropy, { dried: true })
  const papyrusTex = createPapyrusReedTexture(maxAnisotropy)
  const scrubTex = createDesertScrubTexture(maxAnisotropy)
  const sailCrimsonTex = createEgyptianSailTexture('#8e291c', maxAnisotropy)
  const sailLapisTex = createEgyptianSailTexture('#1e496e', maxAnisotropy)
  const sailOchreTex = createEgyptianSailTexture('#b86e24', maxAnisotropy)

  const windClock = { value: 0 }

  // 1. Weathered White Tura Limestone (Great Pyramid of Khufu & Khafre upper casing — world-space UV prevents pyramid stretching!)
  const turaLimestone = new THREE.MeshStandardMaterial({
    color: '#f5ecdc',
    map: turaPbr.map,
    normalMap: turaPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: turaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.75,
  })
  applyDesertPatinaShader(turaLimestone, {
    macroScale: 0.014, macroStrength: 0.14, sandDriftHeight: 16.0, sandDriftStrength: 0.34,
    ledgeDust: 0.20, contactAoHeight: 2.0, warmRim: 0.06, triplanarWorldUv: true, worldUvScale: 0.095,
  })

  // 2. Warm Sunlit Desert Limestone (Terraces, Causeway paving, Queens' Pyramids & Foundations)
  const desertLimestone = new THREE.MeshStandardMaterial({
    color: '#e0c69a',
    map: turaPbr.map,
    normalMap: turaPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: turaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.62,
  })
  applyDesertPatinaShader(desertLimestone, {
    macroScale: 0.020, macroStrength: 0.15, sandDriftHeight: 8.0, sandDriftStrength: 0.36,
    ledgeDust: 0.30, contactAoHeight: 1.4, warmRim: 0.03, triplanarWorldUv: true, worldUvScale: 0.12,
  })

  // 3. Carved Bas-Relief Egyptian Sandstone (Temple Pylons, Lotus Columns, Parapets & Architraves)
  const carvedSandstone = new THREE.MeshStandardMaterial({
    color: '#e4c596',
    map: carvedPbr.map,
    normalMap: carvedPbr.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: carvedPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.58,
  })
  applyDesertPatinaShader(carvedSandstone, {
    macroScale: 0.024, macroStrength: 0.13, sandDriftHeight: 7.5, sandDriftStrength: 0.34,
    ledgeDust: 0.24, contactAoHeight: 1.5, warmRim: 0.03, triplanarWorldUv: true, worldUvScale: 0.13,
  })

  // 4. Coarse Polished Red Aswan Granite (Obelisks, Dream Stele, Portal Lintels & Khafre/Menkaure Lower Courses)
  const redGranite = new THREE.MeshStandardMaterial({
    color: '#c98872',
    map: granitePbr.map,
    normalMap: granitePbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: granitePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
    envMapIntensity: 0.85,
  })
  applyDesertPatinaShader(redGranite, {
    macroScale: 0.030, macroStrength: 0.10, sandDriftHeight: 5.5, sandDriftStrength: 0.26,
    ledgeDust: 0.18, contactAoHeight: 1.2, warmRim: 0.04, triplanarWorldUv: true, worldUvScale: 0.18,
  })

  // 5. Burnished Solid Electrum Gold (Great Pyramid Capstones & Obelisk Tips — realistic aged antique gold patina)
  const electrumGold = new THREE.MeshStandardMaterial({
    color: '#f2c152',
    normalMap: turaPbr.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    metalness: 0.90,
    roughness: 0.22,
    emissive: '#5a3406',
    emissiveIntensity: 0.22,
    envMapIntensity: 1.45,
  })

  // 6. Stratified Sedimentary Giza Bedrock (Great Sphinx monolithic body, sculpted face, quarry walls & desert boulders!)
  const sphinxStone = new THREE.MeshStandardMaterial({
    color: '#dfb886',
    map: sphinxPbr.map,
    normalMap: sphinxPbr.normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: sphinxPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.55,
  })
  applyDesertPatinaShader(sphinxStone, {
    macroScale: 0.038, macroStrength: 0.14, sandDriftHeight: 5.0, sandDriftStrength: 0.30,
    ledgeDust: 0.28, contactAoHeight: 1.3, warmRim: 0.03, triplanarWorldUv: true, worldUvScale: 0.11,
  })

  // 7. Ancient Limestone Masonry Repair Casing (lower Sphinx flanks & paws — historically restored with cut ashlar blocks!)
  const sphinxMasonry = new THREE.MeshStandardMaterial({
    color: '#d8b482',
    map: turaPbr.map,
    normalMap: turaPbr.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: turaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.52,
  })
  applyDesertPatinaShader(sphinxMasonry, {
    macroScale: 0.045, macroStrength: 0.14, sandDriftHeight: 3.5, sandDriftStrength: 0.36,
    ledgeDust: 0.25, contactAoHeight: 0.9, warmRim: 0.02, triplanarWorldUv: true, worldUvScale: 0.22,
  })

  // 8. Weathered Carved-Stone Nemes Headdress (solid stratified limestone pleats with subtle sun-faded mineral pigment!)
  const nemesMat = new THREE.MeshStandardMaterial({
    color: '#e8d6b8',
    map: nemesTex,
    normalMap: sphinxPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: sphinxPbr.roughnessMap,
    roughness: 0.94,
    metalness: 0.04,
    envMapIntensity: 0.52,
  })

  // 9. Aged Dusty Egyptian Mineral-Blue Stone Trim (pylon cavetto cornices & subtle winged sun accents)
  const lapisAccent = new THREE.MeshStandardMaterial({
    color: '#344c63',
    normalMap: carvedPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.78,
    metalness: 0.08,
  })

  // 10. Drifted Saharan Sandbank Material (blends seamlessly into the desert terrain!)
  const sandDriftMat = new THREE.MeshStandardMaterial({
    color: '#e4c28e',
    map: desertSandPbr.map,
    normalMap: desertSandPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: desertSandPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.45,
  })
  applyDesertPatinaShader(sandDriftMat, {
    macroScale: 0.026, macroStrength: 0.11, sandDriftHeight: 0.1, sandDriftStrength: 0.0,
    ledgeDust: 0.0, contactAoHeight: 0.4, warmRim: 0.02, triplanarWorldUv: true, worldUvScale: 0.16,
  })

  // 11. Mudbrick Nile Village Walls, Terracotta Amphorae & Linen Awnings
  const mudbrickWall = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: villageTex,
    normalMap: sphinxPbr.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.93,
    metalness: 0.01,
  })

  const terracottaMat = new THREE.MeshStandardMaterial({
    color: '#b4623e',
    normalMap: sphinxPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.84,
    metalness: 0.02,
  })

  const awningMat = new THREE.MeshStandardMaterial({
    color: '#e5d4b4',
    map: sailOchreTex,
    roughness: 0.90,
    side: THREE.DoubleSide,
  })

  // 12. Botanical Saharan Date Palm Bark, Live Arching Fronds, Dried Frond Skirt, Nile Papyrus & Desert Scrub
  const palmBark = new THREE.MeshStandardMaterial({
    color: '#c8b294',
    map: palmBarkPbr.map,
    normalMap: palmBarkPbr.normalMap,
    normalScale: new THREE.Vector2(1.65, 1.65),
    roughnessMap: palmBarkPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  })

  const palmFrondMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: palmFrondTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
    vertexColors: true,
  })
  applyWindSwayShader(palmFrondMat, windClock, { amplitude: 0.24, speed: 1.45, yBase: 6.5, ySpan: 4.5 })

  const deadFrondMat = new THREE.MeshStandardMaterial({
    color: '#d4be96',
    map: deadFrondTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
    vertexColors: true,
  })
  applyWindSwayShader(deadFrondMat, windClock, { amplitude: 0.14, speed: 1.65, yBase: 6.0, ySpan: 3.5 })

  const papyrusMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: papyrusTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0.01,
  })
  applyWindSwayShader(papyrusMat, windClock, { amplitude: 0.28, speed: 1.9, yBase: 0.0, ySpan: 3.2 })

  const scrubMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: scrubTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.90,
    metalness: 0.0,
  })

  const bronze = new THREE.MeshStandardMaterial({
    color: '#7c5a32',
    normalMap: granitePbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    metalness: 0.78,
    roughness: 0.42,
  })

  const cedarWood = new THREE.MeshStandardMaterial({
    color: '#6e4a2a',
    normalMap: palmBarkPbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.86,
    metalness: 0.02,
  })

  const sailMats = [sailCrimsonTex, sailLapisTex, sailOchreTex].map(map => new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map,
    roughness: 0.88,
    side: THREE.DoubleSide,
  }))

  const { mat: flameMat, clock: flameClock } = createDesertFlameMaterial()

  const pbrSets = [turaPbr, carvedPbr, sphinxPbr, granitePbr, palmBarkPbr, desertSandPbr]
  const textures = [
    nemesTex, villageTex, palmFrondTex, deadFrondTex, papyrusTex, scrubTex,
    sailCrimsonTex, sailLapisTex, sailOchreTex,
  ]
  const materials = [
    turaLimestone, desertLimestone, carvedSandstone, redGranite, electrumGold,
    sphinxStone, sphinxMasonry, nemesMat, lapisAccent, sandDriftMat,
    mudbrickWall, terracottaMat, awningMat, palmBark, palmFrondMat, deadFrondMat,
    papyrusMat, scrubMat, bronze, cedarWood, flameMat, ...sailMats,
  ]

  return {
    turaLimestone,
    desertLimestone,
    carvedSandstone,
    redGranite,
    electrumGold,
    sphinxStone,
    sphinxMasonry,
    nemesMat,
    lapisAccent,
    sandDriftMat,
    mudbrickWall,
    terracottaMat,
    awningMat,
    palmBark,
    palmFrondMat,
    deadFrondMat,
    papyrusMat,
    scrubMat,
    bronze,
    cedarWood,
    flameMat,
    sailMats,
    desertSandPbr,
    update(clock) {
      flameClock.value = clock
      windClock.value = clock
    },
    dispose() {
      for (const p of pbrSets) p.dispose()
      for (const t of textures) t.dispose()
      for (const m of materials) m.dispose()
    },
  }
}
