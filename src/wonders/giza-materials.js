import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'
import { stoneMaterial, stoneSet } from './stone.js'
import { chain, lit, updateFlicker } from './giza-light.js'
import { columnPaint, starPaint, wallPaint } from './giza-paint.js'

const CARVED_SANDSTONE_URL = new URL('../assets/images/giza_carved_sandstone_1796934689988.jpg', import.meta.url).href
const DESERT_SAND_URL = new URL('../assets/images/giza_desert_sand_1796934691610.jpg', import.meta.url).href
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

// ---- shader additions
const noStreaks = shader => { shader.fragmentShader = shader.fragmentShader.replace('alb *= 1. - .30 * smoothstep(.52, .78, streak);', '') }

/** Laid stone without painted rain marks: each block has its own tone, and the light does the rest. */
const laid = material => chain(material, 'laid', noStreaks)

/**
 * Quarried blocks whose corners have really broken off. Every corner of every block is pushed in by its own
 * amount, so even the plainest box has a crooked outline; rows(3, 2) boxes close by get split faces as well.
 */
const broken = (material, amount = 1) => chain(material, `broken${amount}`, shader => {
  noStreaks(shader)
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nfloat bHash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 bSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), bId = instanceMatrix[3].xyz * 3.7 + position * 41.;
        vec3 bEdge = step(.499, abs(position)); float bOn = bEdge.x + bEdge.y * step(0., position.y) + bEdge.z * step(0., position.z);
        float b1 = bHash(bId), b2 = bHash(bId + 17.3), b3 = bHash(bId + 5.1);
        vec3 bIn = bOn > 2.5 ? vec3(b1 * b1 * b1 * .85, b2 * b2 * b2 * .75, b3 * b3 * .55) + .03 : bOn > 1.5 ? vec3(b1 * b1 * .22, b2 * b2 * .26, b3 * b3 * .30) + .02 : vec3(0., 0., b3 * .10);
        transformed -= sign(position) * min(bIn * ${amount.toFixed(2)} * bEdge / bSize, vec3(.34));
      #endif`)
  shader.fragmentShader = shader.fragmentShader.replace('gN = normalize(sNor) * (gl_FrontFacing ? 1. : -1.);', 'gN = normalize(cross(dFdx(sPos), dFdy(sPos)));')
})

/** Wind ripples on open sand: long crests with forks, finer ones across them, fading before they can shimmer. */
const rippled = material => chain(material, 'rippled', shader => {
  shader.fragmentShader = shader.fragmentShader.replace('normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);', `
    {
      vec2 rp = sPos.xz; float bend = sNoise(rp * .11) * 9. + sNoise(rp * .43 + 3.) * 1.7, calm = smoothstep(.38, .70, sNoise(rp * .031 + 8.) * .7 + sNoise(rp * .17) * .3);
      float soft = 1. - max(gRock, gField), rpx = max(length(dFdx(rp)), length(dFdy(rp)));
      vec2 dir = vec2(.81, .59); float ph = dot(rp, dir) * 13. + bend * 2.1, ph2 = dot(rp, vec2(.93, .37)) * 2.7 + bend * .8;
      float a = cos(ph) * .17 * (1. - smoothstep(.05, .22, rpx)) + cos(ph2) * .08 * (1. - smoothstep(.25, 1., rpx));
      gNormal = normalize(gNormal - vec3(dir.x, 0., dir.y) * a * calm * soft * smoothstep(.75, .95, gN.y));
    }
    normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);`)
})

export function createGizaMaterials(maxAnisotropy = 8, { quality = 'balanced' } = {}) {
  const size = quality === 'low' || quality === 0 ? 512 : 1024
  const load = (url, fallbackHex, options = {}) => loadPhotorealPbrSet(url, { maxAnisotropy, size, fallbackHex, ...options })
  const sets = {
    limestone: stoneSet('limestone', maxAnisotropy), ashlar: stoneSet('ashlar', maxAnisotropy), plaster: stoneSet('plaster', maxAnisotropy), earth: stoneSet('earth', maxAnisotropy), crag: stoneSet('crag', maxAnisotropy),
    sand: load(DESERT_SAND_URL, '#d5b98a', { normalStrength: 3 }),
    carved: load(CARVED_SANDSTONE_URL, '#cfa976', { normalStrength: 5, roughnessMin: .6, roughnessMax: .95 }),
    granite: load(RED_GRANITE_URL, '#8d513d', { normalStrength: 2 }),
    bark: load(PALM_BARK_URL, '#6c5035', { normalStrength: 5 }),
  }
  const { limestone, ashlar, plaster, earth, crag, sand, carved, granite, bark } = sets, detail = limestone
  const mapped = (set, options) => new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, ...options })
  const sails = ['#8e291c', '#1e496e', '#b86e24'].map(color => createEgyptianSailTexture(color, maxAnisotropy))
  const paints = { column: columnPaint(maxAnisotropy), wall: wallPaint(maxAnisotropy), stars: starPaint(maxAnisotropy) }
  const metal = (rgb, roughness, more = {}) => new THREE.MeshStandardMaterial({ metalness: 1, roughness, color: new THREE.Color().setRGB(...rgb), ...more }), gold = [1, .56, .14]
  const paint = (tint, more = {}) => stoneMaterial(limestone, { tile: 3, tint, saturation: .15, normal: .35, dust: .06, macro: .3, ...more })

  const mats = {
    // ---- in the open
    core: broken(stoneMaterial(limestone, { blocks: true, tile: 4.4, tint: '#ecd9b8', saturation: .92, normal: 1.15, chip: .10, dust: .55, lowDust: .4, macro: .14 })),
    casing: laid(stoneMaterial(limestone, { blocks: true, tile: 5, tint: '#fffaf0', saturation: .5, normal: .4, chip: .03, roughness: .7, dust: .08, macro: .10 })),
    pale: broken(stoneMaterial(limestone, { blocks: true, tile: 3.4, tint: '#f6e4c6', saturation: .85, normal: .9, chip: .06, dust: .4, lowDust: .35, macro: .18 }), .4),
    tombs: broken(stoneMaterial(limestone, { blocks: true, tile: 3.2, tint: '#ead6b2', saturation: .9, normal: 1, chip: .08, dust: .5, lowDust: .45, macro: .2 }), .6),
    tombStone: stoneMaterial(limestone, { vertexAo: true, tile: 3.4, tint: '#f0dab4', saturation: .85, normal: 1, dust: .5, macro: .2, detail, detailTile: 1.1 }),
    paving: laid(stoneMaterial(limestone, { roughness: 1.35, blocks: true, tile: 3.6, tint: '#e6d5b6', saturation: .8, normal: .8, chip: .06, dust: .6, macro: .3 })),
    ashlar: stoneMaterial(ashlar, { tile: 5.2, tint: '#e6d2ac', saturation: .85, normal: 1.1, dust: .55, lowDust: .4, macro: .26 }),
    sphinx: stoneMaterial(limestone, { vertexAo: true, tile: 4.2, tint: '#f2d8ae', saturation: 1, normal: .8, dust: .4, macro: .24, detail, detailTile: 1.1 }),
    statue: stoneMaterial(limestone, { vertexAo: true, tile: 5, tint: '#ead2ac', saturation: .8, normal: .5, dust: .3, macro: .22, detail, detailTile: 1.4 }),
    darkStatue: stoneMaterial(limestone, { vertexAo: true, tile: 3, tint: '#6d6560', saturation: .3, normal: .3, roughness: .5, dust: .2, macro: .18 }),
    temple: stoneMaterial(limestone, { tile: 4, tint: '#f8e2be', saturation: .9, normal: .8, dust: .3, detail, detailTile: 1.2 }),
    rubble: stoneMaterial(limestone, { tile: 3, tint: '#ecd7b2', normal: 1, dust: .7 }),
    boulder: stoneMaterial(limestone, { tile: 4, tint: '#eed9b5', normal: 1.1, dust: .55 }),
    cliff: stoneMaterial(crag, { tile: 7, tint: '#dcbf90', saturation: .8, normal: 1.1, dust: .5, macro: .3 }),
    mudbrick: stoneMaterial(plaster, { tile: 3.4, tint: '#d0ae80', saturation: .75, normal: .9, dust: .35, macro: .3, dustColor: '#c4a47a' }),
    plaster: stoneMaterial(plaster, { tile: 4, tint: '#f1e2c6', saturation: .5, normal: .6, dust: .3, macro: .3, dustColor: '#c9ab80' }),
    ground: rippled(stoneMaterial(sand, { roughness: 1.6, tile: 9, tint: '#eed6ae', saturation: .66, normal: .7, dust: 0, macro: .13, greenColor: '#4a5426', plots: true, blend: { set: limestone, tile: 13, tint: '#f3dfbb' } })),
    drift: rippled(stoneMaterial(sand, { roughness: 1.6, tile: 9, tint: '#eed6ae', saturation: .66, normal: .7, dust: 0, macro: .13, blend: { set: limestone, tile: 13, tint: '#f3dfbb' } })),
    soil: stoneMaterial(earth, { tile: 5, tint: '#8a7050', saturation: .8, normal: 1, dust: 0, macro: .3 }),
    granite: stoneMaterial(granite, { tile: 1.6, tint: '#c4b0a6', saturation: .5, normal: .5, roughness: .75, dust: .2 }),
    carved: mapped(carved, { color: '#ecdcc2', normalScale: new THREE.Vector2(1.5, 1.5) }),
    carvedGranite: mapped(carved, { color: '#a3857a', normalScale: new THREE.Vector2(1.3, 1.3) }),
    painted: new THREE.MeshStandardMaterial({ color: '#dcc49a', map: paints.column, normalMap: limestone.normalMap, normalScale: new THREE.Vector2(.5, .5), roughness: .9 }),
    palmBark: mapped(bark, { color: '#a99679' }),
    electrumGold: metal([.92, .60, .22], .32), bronze: new THREE.MeshStandardMaterial({ color: '#6d4a26', metalness: .85, roughness: .45 }),
    cedarWood: new THREE.MeshStandardMaterial({ color: '#6a4a2e', normalMap: bark.normalMap, roughness: .85 }),
    terracottaMat: new THREE.MeshStandardMaterial({ color: '#a35c3a', roughness: .85 }),
    awningMat: new THREE.MeshStandardMaterial({ color: '#d9c6a0', map: sails[2], roughness: .92, side: THREE.DoubleSide }),
    linen: new THREE.MeshStandardMaterial({ color: '#bfae8c', roughness: .95, side: THREE.DoubleSide }),
    lapisAccent: new THREE.MeshStandardMaterial({ color: '#2f4a63', roughness: .7 }), dark: new THREE.MeshStandardMaterial({ color: '#2a1d12', roughness: 1 }),
    reedMat: new THREE.MeshStandardMaterial({ color: '#b59a5c', normalMap: bark.normalMap, roughness: .95 }), hide: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: .85 }),
  }
  mats.casing.color.setRGB(1.42, 1.36, 1.24) // polished facing stone is far brighter than the core
  // ---- inside the pyramid
  const rooms = {
    wall: laid(stoneMaterial(limestone, { blocks: true, tile: 4.2, tint: '#ead4ac', saturation: .85, normal: .75, chip: .045, dust: .1, dustColor: '#9c7f55', macro: .3 })),
    red: laid(stoneMaterial(granite, { blocks: true, tile: 1.5, tint: '#d9ae98', saturation: .6, normal: .5, roughness: .62, chip: .03, dust: .05, macro: .3 })),
    floor: laid(stoneMaterial(granite, { blocks: true, tile: 1.7, tint: '#b39f94', saturation: .4, normal: .5, roughness: .42, chip: .035, dust: .16, dustColor: '#a88c62', macro: .3 })),
    trim: stoneMaterial(granite, { tile: 1.4, tint: '#c79a88', saturation: .6, normal: .4, roughness: .5, dust: .04 }), lime: stoneMaterial(limestone, { tile: 3.6, tint: '#ecd8b2', saturation: .8, normal: .7, dust: .08, detail, detailTile: 1.2 }),
    column: new THREE.MeshStandardMaterial({ color: '#cfae7c', map: paints.column, normalMap: limestone.normalMap, normalScale: new THREE.Vector2(.4, .4), roughness: .75 }),
    scenes: new THREE.MeshStandardMaterial({ map: paints.wall, normalMap: limestone.normalMap, normalScale: new THREE.Vector2(.35, .35), roughness: .85 }), stars: new THREE.MeshStandardMaterial({ map: paints.stars, roughness: .8 }),
    relief: mapped(carved, { color: '#e8d2ac', normalScale: new THREE.Vector2(1.4, 1.4) }), blue: paint('#264a7c'), crimson: paint('#9a3522'), green: paint('#2f7061'),
    gilt: metal(gold, .28), giltFigure: metal(gold, .30, { vertexColors: true }), ebony: new THREE.MeshStandardMaterial({ color: '#241f1e', roughness: .34, vertexColors: true }), king: stoneMaterial(limestone, { vertexAo: true, tile: 3, tint: '#7a706a', saturation: .25, normal: .3, roughness: .4, dust: .04, macro: .3 }),
    alabaster: new THREE.MeshStandardMaterial({ color: '#c7a878', roughness: .3 }), wood: new THREE.MeshStandardMaterial({ color: '#7a4d2c', normalMap: bark.normalMap, roughness: .7 }), linenIn: new THREE.MeshStandardMaterial({ color: '#cdbd98', roughness: .95, side: THREE.DoubleSide }),
  }
  for (const [name, m] of Object.entries(rooms)) lit(m, { shine: m.metalness > .5 ? 1.7 : name === 'floor' || name === 'king' || name === 'ebony' ? .9 : name === 'red' || name === 'trim' ? .5 : .2, glow: name === 'scenes' || name === 'column' ? 1.15 : 1 })
  mats.carved.map.anisotropy = maxAnisotropy
  const sailMats = sails.map(map => new THREE.MeshStandardMaterial({ color: '#cdbfa2', map, roughness: .92, side: THREE.DoubleSide }))
  return {
    ...mats, rooms, sailMats,
    update: updateFlicker,
    dispose() { for (const item of [...Object.values(sets), ...sails, ...sailMats, ...Object.values(paints), ...Object.values(mats), ...Object.values(rooms)]) item.dispose() },
  }
}
