import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'
import { stoneMaterial, stoneSet } from './stone.js'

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
  const size = quality === 'low' || quality === 0 ? 512 : 1024
  const load = (url, fallbackHex, options = {}) => loadPhotorealPbrSet(url, { maxAnisotropy, size, fallbackHex, ...options })
  const sets = {
    limestone: stoneSet('limestone', maxAnisotropy),
    rock: load(SPHINX_BEDROCK_URL, '#c8a370', { normalStrength: 5 }),
    sand: load(DESERT_SAND_URL, '#d5b98a', { normalStrength: 3 }),
    carved: load(CARVED_SANDSTONE_URL, '#cfa976', { normalStrength: 5, roughnessMin: .6, roughnessMax: .95 }),
    granite: load(RED_GRANITE_URL, '#8d513d', { normalStrength: 2 }),
    bark: load(PALM_BARK_URL, '#6c5035', { normalStrength: 5 }),
  }
  const { limestone, rock, sand, carved, granite, bark } = sets
  const detail = limestone
  const mapped = (set, options) => new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, ...options })
  const sails = ['#8e291c', '#1e496e', '#b86e24'].map(color => createEgyptianSailTexture(color, maxAnisotropy))
  const flame = createDesertFlameMaterial()

  const mats = {
    coreBlocks: stoneMaterial(limestone, { blocks: true, tile: 3.2, tint: '#e8d6b6', saturation: .95, normal: 1.1, chip: .13, dust: .5, lowDust: .35, macro: .26 }),
    paleBlocks: stoneMaterial(limestone, { blocks: true, tile: 3.4, tint: '#fff0d6', saturation: .9, normal: .9, chip: .07, dust: .4, lowDust: .3 }),
    paving: stoneMaterial(limestone, { blocks: true, tile: 3.6, tint: '#e9d9bb', saturation: .85, normal: .8, chip: .06, dust: .55, macro: .3 }),
    casing: stoneMaterial(limestone, { blocks: true, tile: 5, tint: '#fffaf0', saturation: .6, normal: .45, chip: .035, roughness: .8, dust: .1, macro: .14 }),
    sphinx: stoneMaterial(limestone, { vertexAo: true, tile: 4.2, tint: '#f6dcb2', saturation: 1, normal: .8, dust: .4, macro: .24, detail, detailTile: 1.1 }),
    temple: stoneMaterial(limestone, { tile: 4, tint: '#ffeccb', saturation: .95, normal: .8, dust: .3, detail, detailTile: 1.2 }),
    rubble: stoneMaterial(limestone, { tile: 3, tint: '#f0dcb8', normal: 1, dust: .8 }),
    boulder: stoneMaterial(limestone, { tile: 4, tint: '#f2e0bf', normal: 1.1, dust: .55 }),
    mudbrick: stoneMaterial(limestone, { tile: 2.6, tint: '#dcc09a', saturation: .6, normal: .6, dust: .35, macro: .3, dustColor: '#c4a47a' }),
    ground: stoneMaterial(sand, { tile: 9, tint: '#f0dcb8', saturation: .62, normal: .8, dust: 0, macro: .16, greenColor: '#4d5a26', blend: { set: limestone, tile: 13, tint: '#fbeccd' } }),
    granite: stoneMaterial(granite, { tile: 3, tint: '#c4b0a6', saturation: .5, normal: .5, roughness: .75, dust: .2 }),
    carved: mapped(carved, { color: '#ecdcc2', normalScale: new THREE.Vector2(1.5, 1.5) }),
    carvedGranite: mapped(carved, { color: '#a3857a', normalScale: new THREE.Vector2(1.3, 1.3) }),
    palmBark: mapped(bark, { color: '#b7a58c' }),
    electrumGold: new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 1, roughness: .32 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#6d4a26', metalness: .85, roughness: .45 }),
    cedarWood: new THREE.MeshStandardMaterial({ color: '#59402a', normalMap: bark.normalMap, roughness: .85 }),
    terracottaMat: new THREE.MeshStandardMaterial({ color: '#a35c3a', roughness: .85 }),
    awningMat: new THREE.MeshStandardMaterial({ color: '#d9c6a0', map: sails[2], roughness: .92, side: THREE.DoubleSide }),
    lapisAccent: new THREE.MeshStandardMaterial({ color: '#2f4a63', roughness: .7 }),
    dark: new THREE.MeshStandardMaterial({ color: '#17100a', roughness: 1 }),
    flameMat: flame.mat,
  }
  mats.casing.color.setRGB(1.5, 1.44, 1.32) // polished facing stone is far brighter than the core
  mats.carved.map.anisotropy = maxAnisotropy
  const sailMats = sails.map(map => new THREE.MeshStandardMaterial({ map, roughness: .88, side: THREE.DoubleSide }))
  return {
    ...mats, sailMats,
    update(clock) { flame.clock.value = clock },
    dispose() {
      for (const set of Object.values(sets)) set.dispose()
      for (const item of [...sails, ...sailMats, ...Object.values(mats)]) item.dispose()
    },
  }
}
