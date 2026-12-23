import * as THREE from 'three'
import { loadPhotorealPbrSet } from './wonders/pbr-synth.js'

import grassUrl from './assets/images/earth_grass_turf_1796954513083.jpg'
import asphaltUrl from './assets/images/earth_asphalt_road_1796954512646.jpg'
import paverUrl from './assets/images/earth_sidewalk_paver_1796954514586.jpg'
import urbanFacadeUrl from './assets/images/earth_urban_facade_1796954513533.jpg'
import glassTowerUrl from './assets/images/earth_glass_tower_1796954515028.jpg'
import naturalEarthUrl from './assets/images/earth_natural_terrain_1796954515279.jpg'
import karstRockUrl from './assets/images/rhodes_karst_limestone_1796949068261.jpg'
import barkUrl from './assets/images/giza_palm_bark_1796934691513.jpg'

const TAU = Math.PI * 2
const clamp = (v, min, max) => Math.max(min, Math.min(max, v))

export function hashNoise(a, b) {
  let value = Math.imul(a | 0, 1597334677) ^ Math.imul(b | 0, 3812015801)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296
}

function makeCanvas(size) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return canvas
}

function drawClapboardBase(ctx, size) {
  ctx.fillStyle = '#e6e4de'
  ctx.fillRect(0, 0, size, size)
  const plankHeight = 16
  for (let y = 0; y < size; y += plankHeight) {
    const shade = 224 + ((y * 17) % 11)
    ctx.fillStyle = `rgb(${shade}, ${shade - 1}, ${shade - 4})`
    ctx.fillRect(0, y, size, plankHeight)
    ctx.fillStyle = 'rgba(42, 46, 52, 0.16)'
    ctx.fillRect(0, y + plankHeight - 2, size, 2)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
    ctx.fillRect(0, y, size, 1)
  }
}

function createSidingTexture() {
  const size = 256
  const canvas = makeCanvas(size)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  drawClapboardBase(ctx, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function createFoundationTexture() {
  const size = 256
  const canvas = makeCanvas(size)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#8b8882'
  ctx.fillRect(0, 0, size, size)
  const courseH = 24
  const blockW = 48
  for (let row = 0; row < Math.ceil(size / courseH); row++) {
    const y = row * courseH
    const offset = (row % 2) * (blockW * 0.5)
    for (let x = -blockW; x < size + blockW; x += blockW) {
      const n = hashNoise(x + 17, row * 53)
      const v = clamp(Math.round(132 + (n - 0.5) * 28), 108, 158)
      ctx.fillStyle = `rgb(${v + 2}, ${v}, ${v - 4})`
      ctx.fillRect(x + offset + 1, y + 1, blockW - 2, courseH - 2)
    }
    ctx.fillStyle = 'rgba(42, 40, 38, 0.34)'
    ctx.fillRect(0, y, size, 2)
  }
  ctx.fillStyle = '#aba79f'
  ctx.fillRect(0, 0, size, 8)
  const damp = ctx.createLinearGradient(0, size * 0.45, 0, size)
  damp.addColorStop(0, 'rgba(46, 44, 38, 0)')
  damp.addColorStop(1, 'rgba(40, 38, 32, 0.38)')
  ctx.fillStyle = damp
  ctx.fillRect(0, size * 0.45, size, size * 0.55)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function createSuburbanFacadeTexture() {
  const size = 512
  const canvas = makeCanvas(size)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  drawClapboardBase(ctx, size)
  ctx.fillStyle = '#f2f1ec'
  ctx.fillRect(0, 0, size, 16)
  ctx.fillStyle = 'rgba(35, 40, 46, 0.16)'
  ctx.fillRect(0, 16, size, 5)
  ctx.fillStyle = '#eceae3'
  ctx.fillRect(0, 250, size, 8)
  ctx.fillStyle = '#f2f1ec'
  ctx.fillRect(0, 0, 10, size)
  ctx.fillRect(size - 10, 0, 10, size)
  ctx.fillStyle = '#c8c5bc'
  ctx.fillRect(0, size - 18, size, 18)
  ctx.fillStyle = 'rgba(36, 38, 42, 0.24)'
  ctx.fillRect(0, size - 18, size, 3)

  const cols = [96, 326]
  const rows = [64, 304]
  const winW = 90
  const winH = 128
  for (const ry of rows) {
    for (const cx of cols) {
      ctx.fillStyle = 'rgba(28, 33, 40, 0.24)'
      ctx.fillRect(cx - 7, ry + 5, winW + 14, winH + 14)
      ctx.fillStyle = '#f4f3ef'
      ctx.fillRect(cx - 7, ry - 7, winW + 14, winH + 14)
      ctx.fillRect(cx - 11, ry + winH + 5, winW + 22, 9)
      ctx.fillStyle = 'rgba(66, 76, 86, 0.36)'
      ctx.fillRect(cx - 28, ry - 3, 19, winH + 6)
      ctx.fillRect(cx + winW + 9, ry - 3, 19, winH + 6)

      const glass = ctx.createLinearGradient(cx, ry, cx + winW * 0.45, ry + winH)
      glass.addColorStop(0, '#627c90')
      glass.addColorStop(0.45, '#3e5262')
      glass.addColorStop(0.58, '#4e6372')
      glass.addColorStop(1, '#2b3844')
      ctx.fillStyle = glass
      ctx.fillRect(cx, ry, winW, winH)
      ctx.fillStyle = 'rgba(238, 226, 200, 0.16)'
      ctx.fillRect(cx + 4, ry + 4, 20, winH - 8)
      ctx.fillRect(cx + winW - 24, ry + 4, 20, winH - 8)
      ctx.fillStyle = '#eeece6'
      ctx.fillRect(cx, ry + winH * 0.49, winW, 6)
      ctx.fillRect(cx + winW * 0.48, ry, 4, winH)
      ctx.fillStyle = 'rgba(238, 236, 230, 0.72)'
      ctx.fillRect(cx, ry + winH * 0.24, winW, 2)
      ctx.fillRect(cx, ry + winH * 0.74, winW, 2)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function createRoofTexture() {
  const size = 256
  const canvas = makeCanvas(size)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#c8c6c2'
  ctx.fillRect(0, 0, size, size)
  const rowH = 16
  const tabW = 32
  for (let row = 0; row < size / rowH; row++) {
    const y = row * rowH
    const offset = (row % 2) * (tabW / 2)
    for (let x = -tabW; x < size + tabW; x += tabW) {
      const jitter = Math.floor(hashNoise(x + 91, row * 37) * 26) - 13
      const v = clamp(202 + jitter, 175, 228)
      ctx.fillStyle = `rgb(${v}, ${v}, ${v - 2})`
      ctx.fillRect(x + offset, y, tabW - 1, rowH - 2)
      ctx.fillStyle = 'rgba(20, 22, 26, 0.25)'
      ctx.fillRect(x + offset, y + rowH - 2, tabW, 2)
      ctx.fillRect(x + offset + tabW - 1, y, 1, rowH)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function createFlatRoofTexture() {
  const size = 256
  const canvas = makeCanvas(size)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#a4a29d'
  ctx.fillRect(0, 0, size, size)
  // Subtle tar-and-gravel membrane seams and aggregate speckles
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = 'rgba(42, 44, 48, 0.16)'
    ctx.fillRect(0, y, size, 2)
  }
  for (let i = 0; i < 950; i++) {
    const x = hashNoise(i * 19, 5) * size
    const y = hashNoise(i * 31, 11) * size
    const v = 130 + Math.floor(hashNoise(i * 47, 17) * 58)
    ctx.fillStyle = `rgba(${v}, ${v}, ${v - 3}, 0.35)`
    ctx.fillRect(x, y, 2, 2)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

function createFoliageClusterTexture() {
  const size = 256
  const canvas = makeCanvas(size)
  if (!canvas) return null
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, size, size)

  // Delicate dark woody twigs supporting the leaf cluster
  ctx.strokeStyle = 'rgba(64, 52, 36, 0.65)'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(size * 0.5, size * 0.88)
  ctx.lineTo(size * 0.5, size * 0.25)
  ctx.moveTo(size * 0.5, size * 0.66)
  ctx.lineTo(size * 0.24, size * 0.48)
  ctx.moveTo(size * 0.5, size * 0.62)
  ctx.lineTo(size * 0.76, size * 0.46)
  ctx.moveTo(size * 0.5, size * 0.44)
  ctx.lineTo(size * 0.30, size * 0.26)
  ctx.moveTo(size * 0.5, size * 0.42)
  ctx.lineTo(size * 0.70, size * 0.26)
  ctx.stroke()

  // 150 layered botanical leaves with fine serrated cluster edge & deep-to-sunlit gradient
  const leafCount = 152
  for (let i = 0; i < leafCount; i++) {
    const t = i / leafCount
    const ang = hashNoise(i * 31, 13) * TAU
    const rad = Math.pow(hashNoise(i * 47, 29), 0.60) * (size * 0.42)
    const cx = size * 0.5 + Math.cos(ang) * rad * 0.96
    const cy = size * 0.5 + Math.sin(ang) * rad * 0.92
    const rx = 10 + hashNoise(i * 71, 41) * 13
    const ry = 5 + hashNoise(i * 83, 59) * 7.5
    const rot = ang + (hashNoise(i * 97, 73) - 0.5) * 1.25
    const radialBright = 0.70 + (rad / (size * 0.42)) * 0.26
    const layerBright = 0.62 + t * 0.42
    const luma = clamp(Math.round(196 * radialBright * layerBright), 92, 248)
    const r = clamp(Math.round(luma * 0.95), 84, 242)
    const g = clamp(Math.round(luma * 1.03), 98, 252)
    const b = clamp(Math.round(luma * 0.89), 76, 232)

    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.beginPath()
    ctx.moveTo(-rx, 0)
    ctx.quadraticCurveTo(-rx * 0.24, -ry, rx, 0)
    ctx.quadraticCurveTo(-rx * 0.24, ry, -rx, 0)
    ctx.closePath()
    ctx.fill()
    if (t > 0.58) {
      ctx.strokeStyle = `rgba(255, 255, 240, ${0.14 + (t - 0.58) * 0.24})`
      ctx.lineWidth = 1.0
      ctx.beginPath()
      ctx.moveTo(-rx * 0.62, 0)
      ctx.lineTo(rx * 0.70, 0)
      ctx.stroke()
    }
    ctx.restore()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

// Smooth atmospheric horizon haze + radial distance fade.
// Uses smooth true alpha on terrain/roads/sidewalks/water (zero checkerboard!),
// and sub-pixel Interleaved Gradient Noise ONLY in the far mist band (260-380m) on opaque buildings/trees.
export function applyGroundAtmosphereShader(
  material,
  sharedUniforms,
  { sway = 0, rangeScale = 1.0, softAlphaRim = false, keyTag = 'std' } = {},
) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uGwInner = sharedUniforms.inner
    shader.uniforms.uGwOuter = sharedUniforms.outer
    shader.uniforms.uGwTime = sharedUniforms.time
    shader.uniforms.uGwSky = sharedUniforms.skyColor
    shader.uniforms.uSway = { value: sway }
    shader.uniforms.uRangeScale = { value: rangeScale }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGwTime;
        uniform float uSway;
        varying float vGwDist;
        varying vec3 vGwWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (uSway > 0.0) {
          vec3 instOrigin = vec3(0.0);
          #ifdef USE_INSTANCING
            instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float phase = uGwTime * 1.55 + (instOrigin.x + instOrigin.z) * 0.16;
          float flex = max(0.0, transformed.y - 0.28) * uSway;
          transformed.x += sin(phase) * 0.045 * flex;
          transformed.z += cos(phase * 0.81 + 1.1) * 0.036 * flex;
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gwWorldPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gwWorldPos = instanceMatrix * gwWorldPos;
        #endif
        gwWorldPos = modelMatrix * gwWorldPos;
        vGwWorldPos = gwWorldPos.xyz;
        vGwDist = length(gwWorldPos.xz);`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGwInner;
        uniform float uGwOuter;
        uniform vec3 uGwSky;
        uniform float uRangeScale;
        varying float vGwDist;
        varying vec3 vGwWorldPos;
        float gwIGN(vec2 p) {
          return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float gwInnerR = uGwInner * uRangeScale;
        float gwOuterR = uGwOuter * uRangeScale;
        float gwRadial = 1.0 - smoothstep(gwInnerR, gwOuterR, vGwDist);
        float gwHaze = smoothstep(gwInnerR * 0.68, gwOuterR * 1.06, vGwDist) * 0.28;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uGwSky, gwHaze);
        ${softAlphaRim
          ? `if (gwRadial < 0.004) discard;
             gl_FragColor.a *= gwRadial;`
          : `if (gwRadial < 0.008 || (gwRadial < 0.992 && gwRadial < gwIGN(gl_FragCoord.xy))) discard;`
        }
        #include <dithering_fragment>`,
      )
  }
  material.customProgramCacheKey = () => `gw-atmo-${keyTag}-${sway > 0 ? 's' : 'r'}-${softAlphaRim ? 'a' : 'o'}-${rangeScale.toFixed(2)}`
  return material
}

// Multi-biome solid elevation terrain material driven by per-tile RGBA biome splat map:
// R = urban concrete/plaza/sidewalk, G = park grass/meadow/lawn, B = rural earth/sand/rock, A = shoreline moisture
export function createTerrainTileMaterial(splatMap, pbr, sharedUniforms, tileAnchorXZ) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = shader => {
    shader.uniforms.uSplatMap = { value: splatMap }
    shader.uniforms.uGrassMap = { value: pbr.grass.map }
    shader.uniforms.uPaverMap = { value: pbr.paver.map }
    shader.uniforms.uEarthMap = { value: pbr.earth.map }
    shader.uniforms.uRockMap = { value: pbr.rock.map }
    shader.uniforms.uTileOrigin = { value: new THREE.Vector2(tileAnchorXZ[0], tileAnchorXZ[1]) }
    shader.uniforms.uGwInner = sharedUniforms.inner
    shader.uniforms.uGwOuter = sharedUniforms.outer
    shader.uniforms.uGwSky = sharedUniforms.skyColor

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec2 uTileOrigin;
        varying vec2 vSplatUv;
        varying vec2 vMetricXZ;
        varying vec3 vSlopeNormal;
        varying float vGwDist;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSplatUv = uv;
        vMetricXZ = position.xz + uTileOrigin;
        vSlopeNormal = normalize(normal);`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gwWorldPos = modelMatrix * vec4(transformed, 1.0);
        vGwDist = length(gwWorldPos.xz);`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uSplatMap;
        uniform sampler2D uGrassMap;
        uniform sampler2D uPaverMap;
        uniform sampler2D uEarthMap;
        uniform sampler2D uRockMap;
        uniform float uGwInner;
        uniform float uGwOuter;
        uniform vec3 uGwSky;
        varying vec2 vSplatUv;
        varying vec2 vMetricXZ;
        varying vec3 vSlopeNormal;
        varying float vGwDist;

        float tHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float tNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x),
            mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        vec3 sampleDualScale(sampler2D tex, vec2 p, float freq) {
          vec2 uvA = p * freq;
          mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
          vec2 uvB = (rot * p) * (freq * 0.27);
          vec3 colA = texture2D(tex, uvA).rgb;
          vec3 colB = texture2D(tex, uvB).rgb;
          float distBlend = smoothstep(26.0, 115.0, vGwDist);
          return mix(colA * 0.72 + colB * 0.28, colB * 0.68 + colA * 0.32, distBlend);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec4 splat = texture2D(uSplatMap, vSplatUv);
        float wUrban = splat.r;
        float wGrass = splat.g;
        float wEarth = splat.b;
        float wWet = splat.a;

        // Macro organic breakup so huge lawns & hillsides have rich natural tonal variation
        float macroA = tNoise(vMetricXZ * 0.018);
        float macroB = tNoise(vMetricXZ * 0.072);
        float microClump = tNoise(vMetricXZ * 0.42);
        float organic = 0.78 + macroA * 0.28 + (macroB - 0.5) * 0.16;

        // Rich calibrated natural reflectance (real grass/soil albedo is deep, never chalky pastel)
        vec3 colGrass = sampleDualScale(uGrassMap, vMetricXZ, 0.24) * vec3(0.70, 0.80, 0.62) * organic;
        // Mix subtle sunlit clover & shaded deep meadow patches across lawns
        colGrass *= mix(vec3(0.84, 0.90, 0.82), vec3(1.06, 1.02, 0.88), macroA * 0.65 + microClump * 0.35);
        vec3 colPaver = sampleDualScale(uPaverMap, vMetricXZ, 0.28) * vec3(0.76, 0.75, 0.72) * (0.90 + macroB * 0.14);
        vec3 colEarth = sampleDualScale(uEarthMap, vMetricXZ, 0.16) * vec3(0.78, 0.72, 0.64) * organic;
        vec3 colRock = sampleDualScale(uRockMap, vMetricXZ, 0.095) * vec3(0.74, 0.72, 0.68) * (0.86 + macroA * 0.22);

        float sumW = max(0.001, wUrban + wGrass + wEarth);
        vec3 groundCol = (colPaver * wUrban + colGrass * wGrass + colEarth * wEarth) / sumW;

        // Automatically blend weathered cliff rock onto steep slopes (> ~24 degrees)
        float steepness = smoothstep(0.91, 0.68, clamp(vSlopeNormal.y, 0.0, 1.0));
        groundCol = mix(groundCol, colRock, steepness * 0.86);

        // Damp darkened riverbank / coastline soil near water
        groundCol = mix(groundCol, colEarth * vec3(0.52, 0.48, 0.42), wWet * 0.74);

        diffuseColor.rgb *= groundCol;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Screen-space derivative micro-relief from ground albedo luminance so grass blades, pavers & rock catch crisp sunlight
        float tLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float bumpFade = 1.0 - smoothstep(45.0, 195.0, vGwDist);
        vec3 dPosX = dFdx(vViewPosition);
        vec3 dPosY = dFdy(vViewPosition);
        float dLumX = dFdx(tLuma);
        float dLumY = dFdy(tLuma);
        vec3 r1 = cross(dPosY, normal);
        vec3 r2 = cross(normal, dPosX);
        float det = dot(dPosX, r1);
        if (abs(det) > 1e-6 && bumpFade > 0.01) {
          vec3 surfGrad = sign(det) * (dLumX * r1 + dLumY * r2);
          normal = normalize(abs(det) * normal - surfGrad * (2.2 * bumpFade));
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec4 splatR = texture2D(uSplatMap, vSplatUv);
        float roughBiome = mix(0.93, 0.78, splatR.r);
        roughnessFactor = mix(roughBiome, 0.28, splatR.a * 0.75);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float gwRadial = 1.0 - smoothstep(uGwInner, uGwOuter, vGwDist);
        float gwHaze = smoothstep(uGwInner * 0.68, uGwOuter * 1.06, vGwDist) * 0.26;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uGwSky, gwHaze);
        if (gwRadial < 0.004) discard;
        gl_FragColor.a *= gwRadial;
        #include <dithering_fragment>`,
      )
  }
  mat.customProgramCacheKey = () => 'gw-terrain-splat-v2'
  return mat
}

// Photoreal asphalt road shader with procedural dashed lane dividers, yellow/white centerlines, and tire wear
function createRoadMaterial(pbr, sharedUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    map: pbr.asphalt.map,
    normalMap: pbr.asphalt.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.asphalt.roughnessMap,
    roughness: 0.86,
    metalness: 0.04,
    vertexColors: true,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })

  mat.onBeforeCompile = shader => {
    shader.uniforms.uGwInner = sharedUniforms.inner
    shader.uniforms.uGwOuter = sharedUniforms.outer
    shader.uniforms.uGwSky = sharedUniforms.skyColor

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vRoadUv;
        varying float vGwDist;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRoadUv = uv;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gwWorldPos = modelMatrix * vec4(transformed, 1.0);
        vGwDist = length(gwWorldPos.xz);`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGwInner;
        uniform float uGwOuter;
        uniform vec3 uGwSky;
        varying vec2 vRoadUv;
        varying float vGwDist;`,
      )
      .replace(
        '#include <map_fragment>',
        `// Tile asphalt aggregate cleanly at metric scale (uv.x is meters across road, uv.y is meters along road)
        vec2 asphaltUv = vRoadUv * 0.28;
        vec3 roadTex = texture2D(map, asphaltUv).rgb;
        // Vertex color encodes: r = roadStyle (0.2 dirt, 0.5 residential, 0.8 EU avenue, 1.0 NA avenue), g = halfWidth / 12.0
        float roadStyle = vColor.r;
        float halfW = max(1.2, vColor.g * 12.0);
        float across = vRoadUv.x; // -halfW .. +halfW
        float normAcross = abs(across) / halfW;

        // Subtle dark tire wear channels & curb gutter shading
        float wheelTrack = exp(-pow((normAcross - 0.45) * 4.5, 2.0));
        float gutter = smoothstep(0.84, 1.0, normAcross);
        vec3 baseRoad = mix(roadTex * 0.52, roadTex * vec3(0.92, 0.82, 0.68), step(roadStyle, 0.30));
        baseRoad *= (1.0 - wheelTrack * 0.12 - gutter * 0.28);

        // Painted markings for paved streets & avenues (roadStyle >= 0.45)
        if (roadStyle > 0.45) {
          float dash = step(0.45, fract(vRoadUv.y / 7.5));
          // Crisp edge fog lines on wider roads
          if (halfW >= 4.2) {
            float edgeLine = smoothstep(0.22, 0.08, abs(abs(across) - (halfW - 0.32)));
            baseRoad = mix(baseRoad, vec3(0.80, 0.81, 0.80), edgeLine * 0.68);
          }
          // Centerline markings on avenues (roadStyle > 0.72)
          if (roadStyle > 0.90) {
            // North American double yellow centerline
            float dbl = max(
              smoothstep(0.10, 0.03, abs(across - 0.14)),
              smoothstep(0.10, 0.03, abs(across + 0.14))
            );
            baseRoad = mix(baseRoad, vec3(0.84, 0.64, 0.14), dbl * 0.86);
          } else if (roadStyle > 0.72) {
            // Dashed white centerline
            float centerDash = smoothstep(0.11, 0.04, abs(across)) * dash;
            baseRoad = mix(baseRoad, vec3(0.84, 0.85, 0.83), centerDash * 0.80);
          }
        }
        diffuseColor.rgb = baseRoad;`,
      )
      .replace(
        '#include <color_fragment>',
        `// Road vertex color is consumed as semantic road style data above.`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float gwRadial = 1.0 - smoothstep(uGwInner, uGwOuter, vGwDist);
        float gwHaze = smoothstep(uGwInner * 0.68, uGwOuter * 1.06, vGwDist) * 0.26;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uGwSky, gwHaze);
        if (gwRadial < 0.004) discard;
        gl_FragColor.a *= gwRadial;
        #include <dithering_fragment>`,
      )
  }
  mat.customProgramCacheKey = () => 'gw-asphalt-road-v2'
  return mat
}

// Animated sunlit reflective water for real-world rivers, harbors, lakes, and canals
function createWaterMaterial(sharedUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#245a78'),
    roughness: 0.14,
    metalness: 0.32,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  mat.onBeforeCompile = shader => {
    shader.uniforms.uGwInner = sharedUniforms.inner
    shader.uniforms.uGwOuter = sharedUniforms.outer
    shader.uniforms.uGwTime = sharedUniforms.time
    shader.uniforms.uGwSky = sharedUniforms.skyColor

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWaterWorld;
        varying float vGwDist;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 gwWorldPos = modelMatrix * vec4(transformed, 1.0);
        vWaterWorld = gwWorldPos.xyz;
        vGwDist = length(gwWorldPos.xz);`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGwInner;
        uniform float uGwOuter;
        uniform float uGwTime;
        uniform vec3 uGwSky;
        varying vec3 vWaterWorld;
        varying float vGwDist;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float t = uGwTime;
        vec2 wp = vWaterWorld.xz;
        float w1 = sin(wp.x * 0.42 + wp.y * 0.25 + t * 1.6);
        float w2 = cos(wp.x * -0.28 + wp.y * 0.51 - t * 1.25);
        float w3 = sin(wp.x * 0.95 - wp.y * 0.78 + t * 2.3) * 0.45;
        normal = normalize(normal + vec3((w1 + w3) * 0.045, 0.0, (w2 - w3) * 0.045));`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDir = normalize(vViewPosition);
        float fresnel = pow(1.0 - max(0.0, dot(normalize(normal), viewDir)), 3.2);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uGwSky * 1.05, fresnel * 0.55);
        float gwRadial = 1.0 - smoothstep(uGwInner, uGwOuter, vGwDist);
        float gwHaze = smoothstep(uGwInner * 0.34, uGwOuter * 1.04, vGwDist) * 0.44;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uGwSky, gwHaze);
        if (gwRadial < 0.004) discard;
        gl_FragColor.a *= gwRadial;
        #include <dithering_fragment>`,
      )
  }
  mat.customProgramCacheKey = () => 'gw-water-v1'
  return mat
}

export function createGroundMaterials(sharedUniforms) {
  const pbr = {
    grass: loadPhotorealPbrSet(grassUrl, { size: 512, normalStrength: 2.2, roughnessMin: 0.78, roughnessMax: 0.95, fallbackHex: '#4f7638' }),
    asphalt: loadPhotorealPbrSet(asphaltUrl, { size: 512, normalStrength: 2.4, roughnessMin: 0.68, roughnessMax: 0.92, fallbackHex: '#4b4d50' }),
    paver: loadPhotorealPbrSet(paverUrl, { size: 512, normalStrength: 2.0, roughnessMin: 0.62, roughnessMax: 0.88, fallbackHex: '#b9b8b2' }),
    urban: loadPhotorealPbrSet(urbanFacadeUrl, { size: 512, normalStrength: 2.6, roughnessMin: 0.52, roughnessMax: 0.90, fallbackHex: '#b4a593' }),
    glass: loadPhotorealPbrSet(glassTowerUrl, { size: 512, normalStrength: 1.6, roughnessMin: 0.14, roughnessMax: 0.48, fallbackHex: '#60788c' }),
    earth: loadPhotorealPbrSet(naturalEarthUrl, { size: 512, normalStrength: 2.6, roughnessMin: 0.78, roughnessMax: 0.96, fallbackHex: '#7d6c53' }),
    rock: loadPhotorealPbrSet(karstRockUrl, { size: 512, normalStrength: 2.8, roughnessMin: 0.72, roughnessMax: 0.94, fallbackHex: '#9c9488' }),
    bark: loadPhotorealPbrSet(barkUrl, { size: 256, normalStrength: 2.8, roughnessMin: 0.82, roughnessMax: 0.98, fallbackHex: '#5c4938' }),
  }

  const suburbanFacadeTex = createSuburbanFacadeTexture()
  const sidingTex = createSidingTexture()
  const foundationTex = createFoundationTexture()
  const roofTex = createRoofTexture()
  const flatRoofTex = createFlatRoofTexture()
  const foliageTex = createFoliageClusterTexture()

  const roadMaterial = createRoadMaterial(pbr, sharedUniforms)
  const waterMaterial = createWaterMaterial(sharedUniforms)

  const sidewalkMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: pbr.paver.map,
    normalMap: pbr.paver.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr.paver.roughnessMap,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.03,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }), sharedUniforms, { softAlphaRim: true, keyTag: 'sidewalk' })

  const wallMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: suburbanFacadeTex,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
    side: THREE.FrontSide,
  }), sharedUniforms, { keyTag: 'subwall' })

  const sidingMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: sidingTex,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
    side: THREE.FrontSide,
  }), sharedUniforms, { keyTag: 'siding' })

  const foundationMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: foundationTex,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.FrontSide,
  }), sharedUniforms, { keyTag: 'found' })

  const urbanWallMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: pbr.urban.map,
    normalMap: pbr.urban.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: pbr.urban.roughnessMap,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.06,
    side: THREE.FrontSide,
  }), sharedUniforms, { keyTag: 'urban' })

  const glassTowerMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: pbr.glass.map,
    normalMap: pbr.glass.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: pbr.glass.roughnessMap,
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.38,
    side: THREE.FrontSide,
  }), sharedUniforms, { keyTag: 'glass' })

  const pitchedRoofMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: roofTex,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.05,
    side: THREE.DoubleSide,
  }), sharedUniforms, { keyTag: 'proof' })

  const flatRoofMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: flatRoofTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
    side: THREE.DoubleSide,
  }), sharedUniforms, { keyTag: 'froof' })

  const trunkMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: pbr.bark.map,
    normalMap: pbr.bark.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: pbr.bark.roughnessMap,
    vertexColors: true,
    color: '#c2b4a4',
    roughness: 0.95,
    metalness: 0.0,
  }), sharedUniforms, { sway: 0.12, rangeScale: 0.92, keyTag: 'trunk' })

  const foliageMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    map: foliageTex,
    vertexColors: true,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.84,
    metalness: 0.0,
  }), sharedUniforms, { sway: 0.78, rangeScale: 0.92, keyTag: 'foliage' })

  const lampPostMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    color: '#2d3338',
    roughness: 0.45,
    metalness: 0.68,
  }), sharedUniforms, { rangeScale: 0.78, keyTag: 'lamp' })

  const lampGlowMaterial = applyGroundAtmosphereShader(new THREE.MeshStandardMaterial({
    color: '#fff4da',
    emissive: new THREE.Color('#ffdca0'),
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.1,
  }), sharedUniforms, { rangeScale: 0.78, keyTag: 'lampg' })

  return {
    pbr,
    roadMaterial,
    waterMaterial,
    sidewalkMaterial,
    wallMaterial,
    sidingMaterial,
    foundationMaterial,
    urbanWallMaterial,
    glassTowerMaterial,
    pitchedRoofMaterial,
    flatRoofMaterial,
    trunkMaterial,
    foliageMaterial,
    lampPostMaterial,
    lampGlowMaterial,
    dispose() {
      for (const set of Object.values(pbr)) set.dispose()
      suburbanFacadeTex?.dispose()
      sidingTex?.dispose()
      foundationTex?.dispose()
      roofTex?.dispose()
      flatRoofTex?.dispose()
      foliageTex?.dispose()
      roadMaterial.dispose()
      waterMaterial.dispose()
      sidewalkMaterial.dispose()
      wallMaterial.dispose()
      sidingMaterial.dispose()
      foundationMaterial.dispose()
      urbanWallMaterial.dispose()
      glassTowerMaterial.dispose()
      pitchedRoofMaterial.dispose()
      flatRoofMaterial.dispose()
      trunkMaterial.dispose()
      foliageMaterial.dispose()
      lampPostMaterial.dispose()
      lampGlowMaterial.dispose()
    },
  }
}
