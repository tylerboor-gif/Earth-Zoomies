import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'
import { STONE_NOISE, stoneMaterial, stoneSet } from './stone.js'
import { HALL, PALACE, SHAFT, WELLS } from './babylon-site.js'
import { randomFrom } from './masonry.js'

const BRICK_URL = new URL('../assets/images/babylon_mudbrick_stone_1796949065677.jpg', import.meta.url).href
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

/** Glazed bricks, 3.2 m by 3.2 m: thin dark joints, uneven colour, worn corners. Near white, so any glaze colour can tint it. */
function glazedSet(anisotropy, size) {
  const draw = paint => { const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d', { willReadFrequently: true }); x.scale(size / 1024, size / 1024); paint(x, randomFrom(88)); return c }
  const bricks = (c, r, back, fill) => {
    c.fillStyle = back; c.fillRect(0, 0, 1024, 1024)
    for (let row = 0; row < 20; row++) for (let i = -1; i < 9; i++) { const x = i * 128 + (row % 2) * 64, y = row * 51.2, k = i === -1 ? 0 : (row * 17 + (i % 8) * 29) % 61 / 61; fill(x + 2, y + 2, 124, 47.2, k, r) }
  }
  const color = draw((c, r) => {
    bricks(c, r, '#57493a', (x, y, w, h, k) => { const l = 62 + k * 34; c.fillStyle = `hsl(${40 + k * 180} ${6 + k * 8}% ${l}%)`; c.beginPath(); c.roundRect(x, y, w, h, 4); c.fill(); if (k > .93) { c.fillStyle = 'rgba(120,92,60,.75)'; c.beginPath(); c.ellipse(x + w * .7, y + h * .6, 26, 13, k * 9, 0, 7); c.fill() } })
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${r() < .5 ? '40,34,30' : '255,255,255'},${r() * .16})`; c.beginPath(); c.ellipse(r() * 1024, r() * 1024, 3 + r() * 16, 2 + r() * 7, r() * 6, 0, 7); c.fill() }
  })
  // each layer is softened once as a whole: a blur for every single brick took seconds
  const rows = draw((c, r) => bricks(c, r, '#202020', (x, y, w, h, k) => { c.fillStyle = `hsl(0 0% ${60 + k * 14}%)`; c.fillRect(x, y, w, h) }))
  const dents = draw((c, r) => { for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(0,0,0,${r() * .12})`; c.beginPath(); c.arc(r() * 1024, r() * 1024, 6 + r() * 22, 0, 7); c.fill() } })
  const height = draw(c => { c.drawImage(rows, 0, 0, 1024, 1024); c.filter = 'blur(1.6px)'; c.drawImage(rows, 0, 0, 1024, 1024); c.filter = 'blur(5px)'; c.drawImage(dents, 0, 0, 1024, 1024) })
  const h = height.getContext('2d').getImageData(0, 0, size, size).data, normal = new Uint8Array(size * size * 4), rough = new Uint8Array(size * size * 4), H = (x, y) => h[((y + size) % size * size + (x + size) % size) * 4]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) / 48, dy = (H(x, y + 1) - H(x, y - 1)) / 48, l = Math.hypot(dx, dy, 1), i = ((size - 1 - y) * size + x) * 4, k = H(x, y)
    normal.set([(dx / l * .5 + .5) * 255, (dy / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255, 255], i); const q = k < 105 ? 235 : 70 + (170 - Math.min(170, k)) * 1.2; rough.set([q, q, q, 255], i)
  }
  const wrap = t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t }
  const map = wrap(new THREE.CanvasTexture(color)); map.colorSpace = THREE.SRGBColorSpace
  const set = { map, normalMap: wrap(new THREE.DataTexture(normal, size, size)), roughnessMap: wrap(new THREE.DataTexture(rough, size, size)) }
  set.dispose = () => { for (const k of ['map', 'normalMap', 'roughnessMap']) set[k].dispose() }
  return set
}

const f = v => Number(v).toFixed(2)
/**
 * Light inside the hall, the shaft and the throne room, where the sky's own light does not reach: what falls in
 * through the wells, the shaft and the doors, and the warm pools around the lamps. Also says where the sun gets in.
 */
const INDOOR = `
  varying vec3 iPos; uniform float iClock;
  float iFrom(vec3 p, vec3 n, vec3 at, float size) { vec3 t = at - p; float d = dot(t, t); return max(0., dot(n, t) / sqrt(d) * .62 + .38) * size / (size + d); }
  vec3 iLamp(vec3 p, vec3 n, vec3 at, float power) { vec3 t = at - p; float d = dot(t, t); return vec3(1., .47, .15) * power * max(0., dot(n, t) / sqrt(d) * .8 + .2) / (1.1 + d * .55) * (.93 + .07 * sin(iClock * 9. + at.z * 3.)); }
  vec3 indoorLight(vec3 p, vec3 n) {
    vec3 day = vec3(.80, .90, 1.06), sum;
    if (p.y > ${f(PALACE.y - .2)}) {
      sum = vec3(.20, .155, .115) + day * 2.1 * iFrom(p, n, vec3(clamp(p.x, -4., 4.), ${f(PALACE.y + 5)}, ${f(PALACE.front + 3)}), 30.) + day * 2.1 * iFrom(p, n, vec3(clamp(p.x, -4., 4.), ${f(PALACE.y + 5)}, ${f(PALACE.back - 3)}), 30.);
      vec3 q = vec3(abs(p.x), p.yz); for (int i = 0; i < 2; i++) sum += iLamp(q, vec3(n.x * sign(p.x), n.yz), vec3(i == 0 ? 8.8 : 20., ${f(PALACE.y + 5.4)}, p.z > ${f((PALACE.front + PALACE.back) / 2)} ? ${f(PALACE.front - 4.4)} : ${f(PALACE.back + 4.4)}), 9.);
      return sum;
    }
    float up = smoothstep(13., 45., p.y);
    sum = mix(vec3(.105, .082, .062), day * .62, up * up) + day * (.9 + 1.4 * up) * iFrom(p, n, vec3(0., max(p.y + 5., 17.), ${f((SHAFT.z0 + SHAFT.z1) / 2)}), 60.);
    sum += vec3(1.1, .92, .70) * 1.5 * iFrom(p, n, vec3(clamp(p.x, -5., 5.), 5., 9.), 46.);
    vec3 q = vec3(abs(p.x), p.yz), m = vec3(n.x * sign(p.x), n.yz);
    ${WELLS.filter(w => w.x > 0).map(w => `sum += vec3(1.05, .98, .84) * 2.2 * iFrom(q, m, vec3(${f(w.x)}, 16., ${f((w.z0 + w.z1) / 2)}), 24.);`).join('\n    ')}
    // lamps stand against the piers, on both sides of the nave and in the aisles
    float bay = p.z > -69.5 ? -9. - 11. * clamp(floor((-9. - p.z) / 11. + .5), 0., 5.) : -82.;
    if (p.y < 15.) sum += iLamp(q, m, vec3(6.4, 4.6, bay), 6.5) + iLamp(q, m, vec3(11.6, 4.6, bay), 5.);
    return sum;
  }
  float indoorSun(vec3 p, vec3 sun) {
    if (p.y > ${f(PALACE.y - .2)}) return 1.;
    vec3 a = p + sun * max(0., 15. - p.y) / sun.y, c = p + sun * max(0., 45. - p.y) / sun.y; float open = 0.;
    ${WELLS.map(w => `open += step(abs(a.x - ${f(w.x)}), ${f(w.half)}) * step(abs(a.z - ${f((w.z0 + w.z1) / 2)}), ${f((w.z1 - w.z0) / 2)});`).join('\n    ')}
    open += step(abs(c.x), 7.) * step(abs(c.z - ${f((SHAFT.z0 + SHAFT.z1) / 2)}), ${f((SHAFT.z1 - SHAFT.z0) / 2)});
    vec3 d = p + sun * max(0., ${f(HALL.portal.z)} - p.z) / sun.z; open += step(abs(d.x), ${f(HALL.portal.half)}) * step(length(vec2(d.x, max(0., d.y - ${f(HALL.portal.spring)}))), ${f(HALL.portal.half)}) * step(p.z, ${f(HALL.portal.z)});
    return min(open, 1.);
  }`
/** Gives a material the light of the rooms instead of the open sky's. */
export function indoors(material, clock, sheen = .22) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${key}indoors${sheen}`
  material.onBeforeCompile = (shader, renderer) => {
    compile?.call(material, shader, renderer); shader.uniforms.iClock = clock
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 iPos;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 iAt = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        iAt = instanceMatrix * iAt;
      #endif
      iPos = (modelMatrix * iAt).xyz;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${INDOOR}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 iN = normalize((vec4(normal, 0.) * viewMatrix).xyz), iLight = indoorLight(iPos, iN);
        float iOpen = indoorSun(iPos, normalize((vec4(directionalLights[0].direction, 0.) * viewMatrix).xyz));
        reflectedLight.directDiffuse *= iOpen; reflectedLight.directSpecular *= iOpen;
        reflectedLight.indirectDiffuse = diffuseColor.rgb * iLight; reflectedLight.indirectSpecular *= dot(iLight, vec3(.33)) * ${sheen.toFixed(2)};`)
  }
  return material
}

export function createBabylonMaterials(maxAnisotropy = 8, clock = { value: 0 }, { quality = 'balanced' } = {}) {
  const size = quality === 'low' || quality === 0 ? 512 : 1024
  const load = (url, fallbackHex, options = {}) => loadPhotorealPbrSet(url, { maxAnisotropy, size, fallbackHex, ...options })
  const sets = {
    brick: load(BRICK_URL, '#b98a58', { normalStrength: 5 }),
    glazed: glazedSet(maxAnisotropy, size),
    earth: stoneSet('earth', maxAnisotropy),
    plaster: stoneSet('plaster', maxAnisotropy),
    sand: load(SAND_URL, '#cbb083', { normalStrength: 3 }),
    bark: load(BARK_URL, '#5d4a35', { normalStrength: 5 }),
    limestone: stoneSet('limestone', maxAnisotropy),
  }
  const { brick, glazed, earth, sand, bark, limestone, plaster } = sets
  const frieze = friezeTexture(maxAnisotropy)
  const wall = { tile: 3.4, tint: '#e2cfae', saturation: .52, normal: 1.25, dust: .35, dustColor: '#a58d68', macro: .34, moss: .3 }
  const glaze = { plain: true, tile: 3.2, saturation: 1, normal: .8, roughness: .8, dust: .12, dustColor: '#a58d68', macro: .22 }
  const pave_ = { blocks: true, tile: 3.2, tint: '#d9c6a6', saturation: .55, normal: .8, chip: .05, dust: .35, dustColor: '#b09467', macro: .34 }
  const room = material => indoors(material, clock)
  const tinted = m => { m.vertexColors = true; return m }
  const mats = {
    brick: stoneMaterial(brick, { plain: true, ...wall }),
    brickFar: tinted(stoneMaterial(brick, { plain: true, tile: 2.9, tint: '#ecdfc6', saturation: .36, normal: 1.4, dust: .4, dustColor: '#b79c74', macro: .42, lowDust: .3 })),
    glazed: stoneMaterial(glazed, { ...glaze, tint: '#1f3b80' }),
    enamel: tinted(stoneMaterial(glazed, { ...glaze, tile: 3.2 })),
    trim: stoneMaterial(limestone, { tile: 3.4, tint: '#ead9ba', saturation: .6, normal: .7, dust: .2, macro: .26 }),
    paving: stoneMaterial(limestone, pave_),
    steps: stoneMaterial(limestone, { blocks: true, tile: 3.4, tint: '#e6d5b6', saturation: .6, normal: .8, chip: .06, dust: .2, macro: .28 }),
    soil: stoneMaterial(earth, { tile: 3, tint: '#6b553b', saturation: .8, normal: 1.4, dust: 0 }),
    plaster: tinted(stoneMaterial(plaster, { tile: 4, tint: '#f4e8d0', saturation: .42, normal: .8, dust: .2, dustColor: '#c2ab84', macro: .34, lowDust: .22 })),
    ground: stoneMaterial(earth, { tile: 7, tint: '#d8bf96', saturation: .55, normal: .9, dust: .16, dustColor: '#b0946a', macro: .26, greenColor: '#6a7f30', plots: true, blend: { set: sand, tile: 11, tint: '#bfb68a' } }),
    frieze: new THREE.MeshStandardMaterial({ map: frieze, roughness: .32 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2a1d12', roughness: 1 }),
    timber: tinted(new THREE.MeshStandardMaterial({ color: '#6b4a2e', normalMap: bark.normalMap, roughness: .8 })),
    cloth: tinted(new THREE.MeshStandardMaterial({ roughness: .95, side: THREE.DoubleSide })),
    bark: new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, color: '#ab9b82', roughness: .95 }),
    gold: new THREE.MeshStandardMaterial({ color: '#c9973f', metalness: 1, roughness: .34 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#a8783e', metalness: .9, roughness: .42 }),
    pool: waterMaterial(clock, { chop: .05 }),
    river: waterMaterial(clock, { color: '#1c2a22', chop: .34 }),
    // the same stuffs under the vaults
    hallBrick: room(stoneMaterial(brick, { plain: true, ...wall, tint: '#ecd6b2', moss: .2, dust: .1 })),
    hallGlaze: room(tinted(stoneMaterial(glazed, { ...glaze, dust: 0 }))),
    hallTrim: room(stoneMaterial(limestone, { tile: 3.4, tint: '#ead9ba', saturation: .6, normal: .7, dust: .1, macro: .26 })),
    hallPaving: room(stoneMaterial(limestone, { ...pave_, tint: '#cdb793', dust: .1, wet: .34 })),
    hallFrieze: room(new THREE.MeshStandardMaterial({ map: frieze, roughness: .32 })),
    hallTimber: room(tinted(new THREE.MeshStandardMaterial({ color: '#7a5533', normalMap: bark.normalMap, roughness: .7 }))),
    hallGold: indoors(new THREE.MeshStandardMaterial({ color: '#d9a548', metalness: .75, roughness: .3 }), clock, 1.1),
    hallCloth: room(tinted(new THREE.MeshStandardMaterial({ roughness: .95, side: THREE.DoubleSide }))),
    hallPool: indoors(waterMaterial(clock, { color: '#123230', chop: .10 }), clock, .8),
    lotus: new THREE.MeshStandardMaterial({ color: '#4d6a2c', roughness: .55, side: THREE.DoubleSide }),
    petals: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide }),
    hallClay: room(new THREE.MeshStandardMaterial({ color: '#b06a42', roughness: .8 })),
    hallLeaf: room(new THREE.MeshStandardMaterial({ color: '#567a30', roughness: .5, side: THREE.DoubleSide })),
    hallPetals: room(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide })),
    goods: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }),
    ember: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.35, .38) }),
  }
  mats.trim.color.multiplyScalar(1.15)
  return {
    ...mats, barkPbr: bark,
    dispose() { frieze.dispose(); for (const set of Object.values(sets)) set.dispose(); for (const m of Object.values(mats)) m.dispose() },
  }
}
