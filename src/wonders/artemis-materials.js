import LAND from './land/ephesus.js'
import { landMaterial, landPictures } from './land-material.js'
import * as THREE from 'three'
import { stoneMaterial, stoneSet } from './stone.js'
import { TEMPLE } from './artemis-layout.js'

// Marble in soft spring light. The deep walks between the columns get less of the sky the further in
// one goes; what they do get comes back warm from the sunlit floor.

const chain = (material, key, edit) => {
  const compile = material.onBeforeCompile, old = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${old}|${key}`
  material.onBeforeCompile = (shader, renderer) => { compile.call(material, shader, renderer); edit(shader) }
  return material
}
const f = v => v.toFixed(2)

function sheltered(material) {
  const { floor, column, garden, cella, open, shrine } = TEMPLE, fire = [-1, 1].map(s => `vec3(${f(shrine.x - shrine.deep - 4.2)}, ${f(garden.y + 6)}, ${f(s * 6.2)})`)
  return chain(material, 'sheltered', shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 hPos;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 hP = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        hP = instanceMatrix * hP;
      #endif
      hPos = (modelMatrix * hP).xyz;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 hPos;').replace('#include <aomap_fragment>', `#include <aomap_fragment>
      {
        vec2 hq = abs(hPos.xz); float hIn = min(${f(column.x + 3)} - hq.x, ${f(47)} - hq.y);
        bool hCourt = hPos.x > ${f(cella.x0 + 1.4)} && hPos.x < ${f(cella.x1 - 1.4)} && hq.y < ${f(garden.half + 1.2)};
        float hDim = 1.;
        if (hCourt) hDim = mix(1., .80, smoothstep(${f(cella.top + 6)}, ${f(garden.y + 6)}, hPos.y)) * mix(1., .55, smoothstep(${f(open.x0 + 2)}, ${f(open.x0 - 6)}, hPos.x) * step(hPos.y, ${f(column.top + 4)}));
        else if (hPos.y < ${f(column.top + 3.8)} && hPos.y > ${f(floor - .3)}) hDim = mix(1., .34, smoothstep(-.5, 15., hIn)) * mix(1., .8, smoothstep(${f(floor + 14)}, ${f(column.top)}, hPos.y) * step(1., hIn));
        reflectedLight.indirectDiffuse *= hDim; reflectedLight.indirectSpecular *= hDim * hDim;
        // two bowls of fire burn before the goddess
        if (hCourt && hPos.x > 14.) { vec3 hF = vec3(0.); ${fire.map(p => `{ vec3 to = ${p} - hPos; float d2 = dot(to, to); hF += vec3(1.9, 1.02, .42) * (.25 + .75 * max(0., dot(normalize((vec4(normal, 0.) * viewMatrix).xyz), to / sqrt(d2)))) / (1. + d2 / 60.) * smoothstep(1100., 300., d2); }`).join(' ')} reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * hF * 2.1; }
        // sunlight thrown up from the marble floor and the water
        vec3 hN = normalize((vec4(normal, 0.) * viewMatrix).xyz);
        reflectedLight.indirectDiffuse += BRDF_Lambert(diffuseColor.rgb) * vec3(1., .80, .56) * (1. - hDim) * (.62 - .5 * hN.y) * (hCourt ? 2.6 : 1.5);
      }`)
  })
}

export function createArtemisMaterials({ quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const lime = stoneSet('limestone', maxAnisotropy), stucco = stoneSet('plaster', maxAnisotropy), earth = stoneSet('earth', maxAnisotropy), crag = stoneSet('crag', maxAnisotropy)
  const metal = (rgb, roughness, more = {}) => { const m = new THREE.MeshStandardMaterial({ metalness: 1, roughness, ...more }); m.color.setRGB(...rgb); return m }
  const paint = tint => stoneMaterial(lime, { tile: 3, tint, saturation: .15, normal: .35, dust: .05, dustColor: '#c8bca8', macro: .3 }), GOLD = [1.0, .67, .26]
  const mats = {
    temple: stoneMaterial(stucco, { blocks: true, marble: 1, tile: 5.2, tint: '#fff6e6', saturation: .8, normal: .14, chip: .03, dust: .02, dustColor: '#d8c8a8', macro: .12 }),
    column: stoneMaterial(lime, { marble: .7, tile: 4.4, tint: '#fbf4ea', saturation: .20, normal: .42, dust: .05, macro: .22 }),
    figures: stoneMaterial(lime, { vertexAo: true, marble: .3, tile: 6, tint: '#fdf5ea', saturation: .2, normal: .3, roughness: .62, dust: 0, macro: .14 }),
    floor: stoneMaterial(stucco, { blocks: true, marble: 1, tile: 4.4, tint: '#e4d6bc', saturation: .8, normal: .14, roughness: .62, chip: .03, dust: .08, dustColor: '#b3a68a', macro: .2 }),
    paving: stoneMaterial(lime, { blocks: true, tile: 3.8, tint: '#efe5d0', saturation: .35, normal: .7, chip: .06, dust: .14, dustColor: '#a39c7c', macro: .3, moss: .2 }),
    foot: stoneMaterial(lime, { blocks: true, marble: .6, tile: 4.6, tint: '#fff6e8', saturation: .2, normal: .55, chip: .05, dust: .06, dustColor: '#b3a988', macro: .24, moss: .12 }),
    tiles: stoneMaterial(lime, { tile: 3.2, tint: '#e4d9c6', saturation: .35, normal: .7, dust: .1, dustColor: '#8d8468', macro: .45, moss: .25 }),
    core: stoneMaterial(lime, { tile: 5, tint: '#d8cdb8', saturation: .4, normal: .7, dust: .1, macro: .3 }),
    blue: paint('#2f5f9c'), red: paint('#a8402c'), timber: stoneMaterial(stucco, { tile: 4, tint: '#8f7152', saturation: .3, normal: .4, dust: .05, macro: .14 }),
    gilt: metal(GOLD, .30), giltCarved: metal(GOLD, .30, { vertexColors: true }), bronze: metal([.62, .38, .17], .38, { vertexColors: true }), leaves: metal([.55, .33, .15], .42),
    ivory: new THREE.MeshPhysicalMaterial({ color: '#ffdc96', metalness: .45, roughness: .42, vertexColors: true, clearcoat: .25, clearcoatRoughness: .4 }),
    cedar: new THREE.MeshPhysicalMaterial({ color: '#6b4a34', roughness: .42, vertexColors: true, clearcoat: .25, clearcoatRoughness: .35 }),
    ground: stoneMaterial(earth, { tile: 10, tint: '#a8a27c', saturation: .42, normal: .9, dust: 0, macro: .32, greenColor: '#b6c862', wet: .3, blend: { set: crag, tile: 14, tint: '#8f8a78' } }),
    crag: stoneMaterial(crag, { tile: 6, tint: '#a29a88', saturation: .5, normal: 1.3, dust: .2, dustColor: '#7c7a52', macro: .4, moss: .5 }),
    bark: stoneMaterial(crag, { tile: 1.6, tint: '#6d5a4a', saturation: .5, normal: 1.4, dust: .1, macro: .4 }),
    hide: new THREE.MeshStandardMaterial({ color: '#a9713f', roughness: .85, vertexColors: true }), feathers: new THREE.MeshStandardMaterial({ color: '#dfe2e2', roughness: .8, vertexColors: true }),
    twigs: new THREE.MeshStandardMaterial({ color: '#7b6448', roughness: 1 }),
  }
  const pictures = landPictures('ephesus', maxAnisotropy); landMaterial(mats.ground, { land: LAND, ...pictures, rock: crag, share: true, tint: [.34, .37, .19], leaf: [[.030, .046, .014], [.080, .105, .034]] })
  // a fallow deer: pale spots on the back, white belly and rump; dark horn. A crane: grey, with black flight feathers and neck, red crown
  const coat = (m, key, code) => chain(m, key, shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 cAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\ncAt = position;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 cAt; float cH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }').replace('#include <color_fragment>', `#include <color_fragment>\n${code}`)
  })
  coat(mats.hide, 'deer', `
    float belly = smoothstep(.74, .60, cAt.y) * smoothstep(.55, .62, cAt.y) * step(-.62, cAt.z) * step(cAt.z, .5), rump = smoothstep(-.58, -.66, cAt.z) * smoothstep(.62, .72, cAt.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .63, .50), max(belly, rump) * .85);
    vec2 cg = vec2(cAt.z * 13., (cAt.y + abs(cAt.x) * .8) * 13.), ci = floor(cg), cf = fract(cg) - .5; vec2 co = (vec2(cH(ci), cH(ci + 7.)) - .5) * .5;
    float spot = smoothstep(.30, .18, length(cf - co)) * smoothstep(.72, .80, cAt.y) * step(cAt.z, .40) * step(-.62, cAt.z) * step(cAt.y, 1.05);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.74, .62, .46), spot * .8); if (cAt.y > 1.52) diffuseColor.rgb = vec3(.23, .17, .11);
    if (cAt.y < .06) diffuseColor.rgb = vec3(.05, .04, .035);`)
  coat(mats.feathers, 'crane', `
    float high = smoothstep(.98, 1.02, cAt.y), neck = smoothstep(.17, .22, cAt.z) * smoothstep(.02, .30, abs(cAt.y - .62));
    if (cAt.z < -.24 && cAt.y < .74) diffuseColor.rgb *= .12; if (cAt.y < .56 && cAt.z < .2) diffuseColor.rgb = vec3(.05); 
    if (cAt.y > .88 && cAt.z < .345) diffuseColor.rgb *= mix(.14, 1., smoothstep(1.16, 1.22, cAt.y)); if (cAt.y > 1.318) diffuseColor.rgb = vec3(.55, .04, .03);`)
  for (const m of [mats.temple, mats.column, mats.figures, mats.floor, mats.core, mats.blue, mats.red, mats.gilt, mats.giltCarved, mats.ivory, mats.cedar, mats.leaves, mats.timber, mats.bronze]) sheltered(m)
  return { ...mats, dispose() { for (const s of [pictures, lime, stucco, earth, crag, ...Object.values(mats)]) s.dispose() } }
}
