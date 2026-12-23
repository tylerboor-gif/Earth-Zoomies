import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'
import { STONE_NOISE, stoneMaterial, stoneSet } from './stone.js'

const BRICK_URL = new URL('../assets/images/babylon_mudbrick_stone_1796949065677.jpg', import.meta.url).href
const GLAZED_URL = new URL('../assets/images/babylon_glazed_brick_1796949065716.jpg', import.meta.url).href
const EARTH_URL = new URL('../assets/images/earth_natural_terrain_1796954515279.jpg', import.meta.url).href
const SAND_URL = new URL('../assets/images/giza_desert_sand_1796934691610.jpg', import.meta.url).href
const BARK_URL = new URL('../assets/images/giza_palm_bark_1796934691513.jpg', import.meta.url).href

/** Glazed frieze: gold and white rosettes between chevron borders on deep blue. One repeat is 4 m by 1 m. */
function friezeTexture(anisotropy) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024; canvas.height = 256
  const c = canvas.getContext('2d')
  c.fillStyle = '#173a78'; c.fillRect(0, 0, 1024, 256)
  for (let y = 0; y < 256; y += 32) for (let x = (y / 32 % 2) * 32 - 32; x < 1024; x += 64) {
    c.fillStyle = `hsl(${214 + Math.sin(x * 9.1 + y) * 8} 62% ${22 + Math.sin(x * 3.3 + y * 1.7) * 6}%)`; c.fillRect(x + 1, y + 1, 62, 30)
  }
  for (const y of [0, 224]) { c.fillStyle = '#c99a3f'; c.fillRect(0, y, 1024, 32); c.fillStyle = '#e8dfca'; for (let x = 0; x < 1024; x += 32) { c.beginPath(); c.moveTo(x, y + (y ? 32 : 0)); c.lineTo(x + 16, y + (y ? 4 : 28)); c.lineTo(x + 32, y + (y ? 32 : 0)); c.fill() } }
  for (let i = 0; i < 8; i++) {
    c.save(); c.translate(64 + i * 128, 128)
    for (let k = 0; k < 12; k++) { c.rotate(Math.PI / 6); c.fillStyle = i % 2 ? '#d8a846' : '#ece4d2'; c.beginPath(); c.ellipse(0, -36, 9, 24, 0, 0, 7); c.fill() }
    c.fillStyle = i % 2 ? '#ece4d2' : '#d8a846'; c.beginPath(); c.arc(0, 0, 14, 0, 7); c.fill(); c.restore()
  }
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy
  return t
}

/** Clear water that mirrors the sky, with drifting ripples. chop 0 is a still pool, 1 is a river. */
function waterMaterial(clock, { color = '#0f2a28', chop = .2 } = {}) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: .07, metalness: 0, envMapIntensity: 1.7 })
  material.customProgramCacheKey = () => `water${chop}`
  material.onBeforeCompile = shader => {
    shader.uniforms.wClock = clock
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nwPos = (modelMatrix * vec4(transformed, 1.)).xyz;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 wPos; uniform float wClock; ${STONE_NOISE}
      float wH(vec2 p) { return sFbm(p * .55 + wClock * vec2(.10, .16)) + sFbm(p * 1.7 - wClock * vec2(.22, .09)) * .35; }`)
      .replace('#include <normal_fragment_maps>', `
        float wFar = length(cameraPosition - wPos), wE = .06 + wFar * .0012, w0 = wH(wPos.xz);
        vec2 wSlope = vec2(wH(wPos.xz + vec2(wE, 0.)) - w0, wH(wPos.xz + vec2(0., wE)) - w0) / wE;
        normal = normalize((viewMatrix * vec4(normalize(vec3(-wSlope.x, 1. / ${(.1 + chop * .5).toFixed(3)}, -wSlope.y)), 0.)).xyz);`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= .75 + .5 * sFbm(wPos.xz * .07);')
  }
  return material
}

function fallMaterial(clock) {
  return new THREE.ShaderMaterial({
    uniforms: { time: clock }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `uniform float time; varying vec2 vUv; varying float vDrop;
      void main() { vUv = uv; vec3 p = position; vDrop = (1. - uv.y); p.z += sin(uv.y * 11. + time * 8. + uv.x * 9.) * .05 * vDrop;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float time; varying vec2 vUv; varying float vDrop; ${STONE_NOISE}
      void main() {
        // Falling water breaks from a clear lip into separate threads of white.
        float y = sqrt(vDrop) * 3.2 - time * 1.5;
        float strands = sNoise(vec2(vUv.x * 34., y * .8)) * .55 + sNoise(vec2(vUv.x * 90., y * 2.2)) * .45;
        float clumps = sNoise(vec2(vUv.x * 9., y * 1.6 + 5.));
        float white = smoothstep(.30, .80, strands * .7 + clumps * .35 + vDrop * .22);
        float edge = smoothstep(0., .16, vUv.x + (strands - .5) * .14) * (1. - smoothstep(.84, 1., vUv.x + (strands - .5) * .14));
        vec3 col = mix(vec3(.16, .25, .25), vec3(1.05, 1.08, 1.08), white);
        float alpha = edge * mix(.30, .92, white) * (1. - .35 * vDrop * (1. - strands));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

export function createBabylonMaterials(maxAnisotropy = 8, clock = { value: 0 }, { quality = 'balanced' } = {}) {
  const size = quality === 'low' || quality === 0 ? 512 : 1024
  const load = (url, fallbackHex, options = {}) => loadPhotorealPbrSet(url, { maxAnisotropy, size, fallbackHex, ...options })
  const sets = {
    brick: load(BRICK_URL, '#b98a58', { normalStrength: 5 }),
    glazed: load(GLAZED_URL, '#1f4f86', { normalStrength: 3, roughnessMin: .16, roughnessMax: .6 }),
    earth: load(EARTH_URL, '#8d8058', { normalStrength: 4 }),
    sand: load(SAND_URL, '#cbb083', { normalStrength: 3 }),
    bark: load(BARK_URL, '#5d4a35', { normalStrength: 5 }),
    limestone: stoneSet('limestone', maxAnisotropy),
  }
  const { brick, glazed, earth, sand, bark, limestone } = sets
  const frieze = friezeTexture(maxAnisotropy)
  const mats = {
    brick: stoneMaterial(brick, { plain: true, tile: 3.4, tint: '#e2cfae', saturation: .52, normal: 1.25, dust: .35, dustColor: '#a58d68', macro: .34, moss: .3 }),
    brickFar: stoneMaterial(brick, { plain: true, tile: 7, tint: '#ead9bc', saturation: .42, normal: 1.4, dust: .4, dustColor: '#b79c74', macro: .36 }),
    glazed: stoneMaterial(glazed, { plain: true, tile: 3, tint: '#c3cbe0', saturation: .8, normal: .9, roughness: .7, dust: .15, macro: .34 }),
    trim: stoneMaterial(limestone, { tile: 3.4, tint: '#ead9ba', saturation: .6, normal: .7, dust: .2, macro: .26 }),
    paving: stoneMaterial(limestone, { blocks: true, tile: 3.2, tint: '#d9c6a6', saturation: .55, normal: .8, chip: .05, dust: .35, dustColor: '#b09467', macro: .34 }),
    steps: stoneMaterial(limestone, { blocks: true, tile: 3.4, tint: '#e6d5b6', saturation: .6, normal: .8, chip: .06, dust: .2, macro: .28 }),
    soil: stoneMaterial(earth, { tile: 3, tint: '#6f5a40', saturation: .8, normal: 1.2, dust: 0 }),
    plaster: stoneMaterial(limestone, { tile: 4, tint: '#e6d2b2', saturation: .5, normal: .8, dust: .2, dustColor: '#b79c74', macro: .32 }),
    ground: stoneMaterial(sand, { tile: 9, tint: '#c4b08c', saturation: .45, normal: .8, dust: 0, macro: .22, greenColor: '#4b5828', blend: { set: earth, tile: 12, tint: '#a5946a' } }),
    frieze: new THREE.MeshStandardMaterial({ map: frieze, roughness: .32 }),
    dark: new THREE.MeshStandardMaterial({ color: '#1a120b', roughness: 1 }),
    timber: new THREE.MeshStandardMaterial({ color: '#5a4029', normalMap: bark.normalMap, roughness: .85 }),
    bark: new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, color: '#ab9b82', roughness: .95 }),
    gold: new THREE.MeshStandardMaterial({ color: '#c9973f', metalness: 1, roughness: .34 }),
    pool: waterMaterial(clock, { chop: .05 }),
    river: waterMaterial(clock, { color: '#2b3a2c', chop: .6 }),
    waterfall: fallMaterial(clock),
  }
  mats.trim.color.multiplyScalar(1.15)
  return {
    ...mats, barkPbr: bark,
    dispose() { frieze.dispose(); for (const set of Object.values(sets)) set.dispose(); for (const m of Object.values(mats)) m.dispose() },
  }
}
