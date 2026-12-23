import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'
import { STONE_NOISE, stoneMaterial, stoneSet } from './stone.js'

const ASHLAR_URL = new URL('../assets/images/giza_tura_limestone_1796934690494.jpg', import.meta.url).href
const KARST_URL = new URL('../assets/images/rhodes_karst_limestone_1796949068261.jpg', import.meta.url).href
const EARTH_URL = new URL('../assets/images/earth_natural_terrain_1796954515279.jpg', import.meta.url).href
const BARK_URL = new URL('../assets/images/giza_palm_bark_1796934691513.jpg', import.meta.url).href

function makeCanvas(width, height) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    return c
  }
  return { width, height, getContext: () => null }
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

/** Barrel-tiled roofs: tiles always run down the slope, whichever way the house is turned. */
export function roofTileMaterial(color = '#8d4a31') {
  const material = new THREE.MeshStandardMaterial({ color, roughness: .88 })
  material.customProgramCacheKey = () => 'roof-tiles'
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 rPos, rNor;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 rP = vec4(transformed, 1.); vec3 rN = objectNormal;
        #ifdef USE_INSTANCING
          rP = instanceMatrix * rP; mat3 rM = mat3(instanceMatrix); rN = rM * (rN / vec3(dot(rM[0], rM[0]), dot(rM[1], rM[1]), dot(rM[2], rM[2])));
        #endif
        rPos = (modelMatrix * rP).xyz; rNor = normalize(mat3(modelMatrix) * rN);`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 rPos, rNor; ${STONE_NOISE} vec3 rBump;`)
      .replace('#include <map_fragment>', `
        vec3 n = normalize(rNor), side = normalize(cross(vec3(0., 1., 0.), n) + vec3(1e-4, 0., 0.)), down = cross(n, side);
        vec2 t = vec2(dot(rPos, side) / .30, -dot(rPos, down) / .46);
        vec2 cell = floor(t), f = fract(t);
        float px = max(length(fwidth(rPos)), 1e-4), near = 1. - smoothstep(.10, .34, px);
        float slope = step(.15, n.y) * step(n.y, .985);
        float round_ = sin(f.x * 3.14159), lip = smoothstep(.0, .12, f.y);
        float tone = sHash(cell), broad = sFbm(rPos.xz * .5 + rPos.y);
        vec3 tint = mix(vec3(.62, .55, .52), vec3(1.25, 1.12, 1.), tone) * (.72 + .56 * broad);
        tint = mix(tint, vec3(.60, .56, .46), smoothstep(.52, .8, sFbm(rPos.xz * 1.3 + 9.)) * .75);
        tint = mix(vec3(1.) * (.62 + .56 * broad), tint, near);
        diffuseColor.rgb *= tint * mix(1., (.42 + .58 * smoothstep(.0, .55, round_)) * (.62 + .38 * lip), near * slope);
        rBump = normalize(n + (side * cos(f.x * 3.14159) * .85 + down * (1. - lip) * .5) * near * slope);`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rBump, 0.)).xyz);')
  }
  return material
}

export function createRhodesMaterials({ maxAnisotropy = 8, quality = 'balanced' } = {}) {
  const size = quality === 'low' || quality === 0 ? 512 : 1024
  const load = (url, fallbackHex, options = {}) => loadPhotorealPbrSet(url, { maxAnisotropy, size, fallbackHex, ...options })
  const sets = {
    limestone: stoneSet('limestone', maxAnisotropy),
    ashlar: load(ASHLAR_URL, '#cbbfa8', { normalStrength: 5 }),
    karst: load(KARST_URL, '#b9b3a4', { normalStrength: 6 }),
    earth: load(EARTH_URL, '#8d8058', { normalStrength: 4 }),
    bark: load(BARK_URL, '#5d4a35', { normalStrength: 5 }),
  }
  const { limestone, ashlar, karst, earth, bark } = sets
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
        vec3 deepOrange = vec3(1.6, 0.22, 0.01);
        vec3 gold = vec3(3.0, 0.95, 0.08);
        vec3 whiteHot = vec3(3.8, 2.1, 0.55);
        vec3 col = mix(deepOrange, gold, smoothstep(0.12, 0.60, intensity));
        col = mix(col, whiteHot, smoothstep(0.58, 0.95, intensity * (1.15 - vHeight * 0.45)));
        gl_FragColor = vec4(col, clamp(intensity * 1.15, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const mats = {
    pierBlocks: stoneMaterial(limestone, { blocks: true, tile: 3.4, tint: '#cfc6b4', saturation: .5, normal: 1.1, chip: .11, dust: .22, dustColor: '#a69a80', macro: .34, moss: .35 }),
    wallBlocks: stoneMaterial(limestone, { blocks: true, tile: 3.2, tint: '#d2c7af', saturation: .5, normal: 1.15, chip: .1, dust: .25, dustColor: '#a8987a', macro: .36, moss: .3 }),
    marbleBlocks: stoneMaterial(limestone, { blocks: true, tile: 4.4, tint: '#f1ebdd', saturation: .32, normal: .55, chip: .05, dust: .15, dustColor: '#b8ab90', macro: .22 }),
    paving: stoneMaterial(limestone, { blocks: true, tile: 3.8, tint: '#c9bfab', saturation: .5, normal: .8, chip: .06, dust: .3, dustColor: '#a4977d', macro: .34 }),
    marble: stoneMaterial(limestone, { tile: 4, tint: '#f1ebdd', saturation: .3, normal: .5, dust: .12, macro: .22 }),
    masonry: stoneMaterial(ashlar, { plain: true, tile: 5.2, tint: '#cdbb9b', saturation: .7, normal: 1.3, dust: .2, macro: .34, moss: .3 }),
    plaster: stoneMaterial(limestone, { tile: 6, tint: '#fff6e6', saturation: .28, normal: .5, dust: 0, macro: .3 }),
    trim: stoneMaterial(limestone, { tile: 3, tint: '#cbbd9f', saturation: .5, normal: .7, dust: .1, macro: .26 }),
    crag: stoneMaterial(karst, { tile: 9, tint: '#a19c8f', saturation: .45, normal: 1.4, dust: .3, dustColor: '#7d7a4e', macro: .34, moss: .45 }),
    ground: stoneMaterial(earth, { tile: 12, tint: '#8f8358', saturation: .75, normal: .9, dust: 0, macro: .24, greenColor: '#3d4a22', blend: { set: karst, tile: 17, tint: '#a9a498' } }),
    statue: stoneMaterial(limestone, { vertexAo: true, patina: true, tile: 7, tint: '#8a7458', saturation: .55, normal: 1.15, roughness: .62, dust: 0, macro: .34, metalness: .55, detail: limestone, detailTile: 1.7 }),
    roof: roofTileMaterial(),
    dark: new THREE.MeshStandardMaterial({ color: '#15110d', roughness: 1 }),
    shutter: new THREE.MeshStandardMaterial({ color: '#4d6470', roughness: .85 }),
    timber: new THREE.MeshStandardMaterial({ color: '#594330', normalMap: bark.normalMap, roughness: .9 }),
    bark: new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, color: '#a99c86', roughness: .95 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#7a5a34', metalness: .9, roughness: .42 }),
    cloth: new THREE.MeshStandardMaterial({ color: '#8e1f1a', roughness: .9, side: THREE.DoubleSide }),
    canvas: new THREE.MeshStandardMaterial({ color: '#e3d8c0', roughness: .9, side: THREE.DoubleSide }),
    torchFlame,
  }
  mats.plaster.color.setRGB(1.28, 1.2, 1.05)
  const sails = [['#e9dfc8', '#8f2a22'], ['#eee6d4', '#c9b88f'], ['#dfd9c8', '#2f5773']].map(([a, b]) => createSailTexture(a, b, maxAnisotropy))
  const sailMats = sails.map(map => new THREE.MeshStandardMaterial({ map, roughness: .9, side: THREE.DoubleSide }))
  return {
    ...mats, sailMats, barkPbr: bark,
    update(clock) { flameClock.value = clock },
    dispose() {
      for (const set of Object.values(sets)) set.dispose()
      for (const item of [...sails, ...sailMats, ...Object.values(mats)]) item.dispose()
    },
  }
}
