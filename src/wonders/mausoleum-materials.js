import * as THREE from 'three'
import { createPharosMaterials } from './pharos-materials.js'
import { stoneMaterial, stoneSet } from './stone.js'
import { landMaterial } from './mausoleum-ground.js'
import { BOWLS, COURT, TOMB } from './mausoleum-layout.js'

// Marble, paint and gold by moonlight. The moon and the sky light everything out of doors; the fire
// bowls and the lamps behind the columns are added here, and kept inside the rooms they burn in.

const chain = (material, key, edit) => {
  const compile = material.onBeforeCompile, old = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${old}|${key}`
  material.onBeforeCompile = (shader, renderer) => { compile.call(material, shader, renderer); edit(shader) }
  return material
}
const f = v => v.toFixed(2)

/** Flames flicker on their own; four slow and fast sines shared by every fire bowl and every wall they light. */
export function createMausoleumMaterials({ quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const base = createPharosMaterials({ quality, maxAnisotropy })
  const lime = stoneSet('limestone', maxAnisotropy), earth = stoneSet('earth', maxAnisotropy), crag = stoneSet('crag', maxAnisotropy), ashlar = stoneSet('ashlar', maxAnisotropy)
  const flicker = { value: new THREE.Vector4(1, 1, 1, 1) }, { cella, chamber, column, floor, beam, vault, door, tiers } = TOMB
  const walkX = (cella.halfX + column.x) / 2, walkZ = (cella.halfZ + column.z) / 2, lampY = column.top - 5

  const firelit = (material, { shine = .25 } = {}) => chain(material, `firelit${shine}`, shader => {
    shader.uniforms.fFlicker = flicker
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 fPos;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 fP = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        fP = instanceMatrix * fP;
      #endif
      fPos = (modelMatrix * fP).xyz;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 fPos; uniform vec4 fFlicker;
      vec3 fLit; vec3 fWorld; vec3 fEye;
      void fire(vec3 at, vec3 tint, float reach) {
        vec3 to = at - fPos; float d2 = dot(to, to); to /= sqrt(d2);
        float fall = 1. / (.35 + d2 / (reach * reach)); fall *= fall * .35 + .65 * smoothstep(14., 1., d2 / (reach * reach));
        fLit += tint * fall * (max(0., dot(fWorld, to)) * .88 + .12 + ${f(shine)} * pow(max(0., dot(reflect(-fEye, fWorld), to)), 14.));
      }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 fp = abs(fPos);
        bool hall = fp.x < ${f(cella.halfX + .2)} && fp.z < ${f(cella.halfZ + .2)} && fPos.y > ${f(chamber.top - .5)} && fPos.y < ${f(vault.to + 1)};
        bool chamberIn = fPos.y < ${f(chamber.top + .2)} && fPos.y > ${f(COURT.y + .3)} && ((fp.x < ${f(chamber.halfX + .4)} && fp.z < ${f(chamber.halfZ + .4)}) || (fp.x < ${f(door.half + .1)} && fPos.z > 0. && fPos.z < ${f(tiers[0].halfZ - .4)}));
        fLit = vec3(0.); fWorld = normalize((vec4(normal, 0.) * viewMatrix).xyz); fEye = normalize(cameraPosition - fPos);
        vec3 warm = vec3(1.62, .96, .52);
        if (hall || chamberIn) {
          float open = chamberIn ? smoothstep(10., ${f(tiers[0].halfZ)}, fPos.z) * .5 : .10;
          reflectedLight.indirectDiffuse *= .10 + open; reflectedLight.indirectSpecular *= .16 + open;
          #if NUM_DIR_LIGHT_SHADOWS == 0
            reflectedLight.directDiffuse *= .1; reflectedLight.directSpecular *= .1;
          #endif
        }
        if (chamberIn || hall) {
          ${[4, 5, 6, 7].map((n, i) => `if (fPos.y < ${f(floor + 6)}) fire(vec3(${BOWLS[n].map(f).join(', ')}) + vec3(0., 1.5, 0.), warm * fFlicker[${i}], 9.5);`).join('\n')}
          ${[8, 9, 10, 11].map((n, i) => `if (fPos.y > ${f(floor - 11.5)}) fire(vec3(${BOWLS[n].map(f).join(', ')}) + vec3(0., 1.5, 0.), warm * fFlicker[${i}], 10.5);`).join('\n')}
        } else {
          ${[0, 1, 2, 3].map((n, i) => `fire(vec3(${BOWLS[n].map(f).join(', ')}) + vec3(0., 1.6, 0.), warm * .85 * fFlicker[${i}], 8.);`).join('\n')}
          // lamps hang in the walk between the columns and the wall, one behind every gap
          if (fPos.y > ${f(floor - 1.2)} && fPos.y < ${f(beam.top)} && fp.x < ${f(column.x + 3.4)} && fp.z < ${f(column.z + 3.4)}) {
            vec2 near = (floor(fPos.xz / 7.6 * vec2(1., 1.)) + .5) * 7.6;
            float on = 1. - .5 * smoothstep(${f(floor + 3)}, ${f(floor - 1)}, fPos.y);
            fire(vec3(near.x, ${f(lampY)}, sign(fPos.z) * ${f(walkZ)}), warm * .62 * on * smoothstep(${f(walkZ - 9)}, ${f(walkZ - 5)}, fp.z), 7.);
            fire(vec3(sign(fPos.x) * ${f(walkX)}, ${f(lampY)}, near.y), warm * .62 * on * smoothstep(${f(walkX - 9)}, ${f(walkX - 5)}, fp.x), 7.);
          }
        }
        reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * (1. - metalness * .8) * fLit * 2.6;
        reflectedLight.directSpecular += diffuseColor.rgb * metalness * fLit * .5;`)
  })

  const metal = (color, roughness, more = {}) => new THREE.MeshStandardMaterial({ metalness: 1, roughness, ...more, color })
  const goldTone = new THREE.Color().setRGB(1.0, .66, .235)
  const paint = tint => stoneMaterial(lime, { tile: 3, tint, saturation: .15, normal: .35, dust: .06, dustColor: '#b8a88c', macro: .3 })
  const mats = {
    tomb: stoneMaterial(lime, { blocks: true, marble: .55, tile: 4.6, tint: '#f8f1e4', saturation: .24, normal: .5, chip: .05, dust: .07, dustColor: '#b9ab90', macro: .24 }),
    carved: stoneMaterial(lime, { marble: .5, tile: 4.2, tint: '#f8f1e4', saturation: .24, normal: .45, dust: .06, macro: .24 }),
    dark: stoneMaterial(ashlar, { blocks: true, tile: 4.2, tint: '#8f9aa6', saturation: .3, normal: .8, chip: .07, dust: .1, macro: .3 }),                    // blue-grey limestone courses
    statues: stoneMaterial(lime, { vertexAo: true, marble: .35, tile: 6, tint: '#fbf3e6', saturation: .22, normal: .35, roughness: .62, dust: 0, macro: .16 }),
    room: stoneMaterial(lime, { blocks: true, marble: .3, tile: 4.4, tint: '#d9c6a8', saturation: .5, normal: .8, chip: .06, dust: .1, dustColor: '#8d7c62', macro: .34 }),
    roomTrim: stoneMaterial(lime, { marble: .4, tile: 4, tint: '#e6d6ba', saturation: .4, normal: .5, dust: .05, macro: .24 }),
    alabaster: new THREE.MeshStandardMaterial({ color: '#f3e2c4', roughness: .22 }),
    court: stoneMaterial(lime, { blocks: true, tile: 4.2, tint: '#d8d0c0', saturation: .35, normal: .75, chip: .06, dust: .16, dustColor: '#9c927c', macro: .34, wet: .25 }),
    blue: paint('#234272'), azure: paint('#3f74b8'), crimson: paint('#a03a28'), red: paint('#8c2a1c'), gilt: metal(goldTone, .30), giltCarved: metal(goldTone, .32, { vertexColors: true }), bowl: metal('#7a4d26', .4),
    slope: stoneMaterial(earth, { tile: 12, tint: '#6f6c58', saturation: .45, normal: .9, dust: 0, macro: .3, greenColor: '#3c4a2a', blend: { set: crag, tile: 17, tint: '#a29d90' } }),
  }
  const picture = (part, srgb) => { const t = new THREE.TextureLoader().load(`${import.meta.env?.BASE_URL ?? './'}world/wonders/land/halicarnassus_${part}.jpg`); t.flipY = false; t.anisotropy = maxAnisotropy; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t }
  const photo = picture('color', true), form = picture('form', false); landMaterial(mats.slope, { photo, form, rock: crag, masonry: ashlar, paving: lime })
  for (const m of [mats.tomb, mats.carved, mats.dark, mats.statues, mats.room, mats.roomTrim, mats.alabaster, mats.court, mats.blue, mats.red, mats.azure, mats.crimson, mats.gilt, mats.giltCarved, mats.bowl]) firelit(m, { shine: m === mats.court || m === mats.alabaster ? .8 : m.metalness > .5 ? 2.4 : .2 })
  return {
    ...base, ...mats,
    update(time) { flicker.value.set(...[0, 1.7, 3.1, 4.6].map(p => 1 + .10 * Math.sin(time * 8.3 + p * 3) + .08 * Math.sin(time * 14.9 + p * 7) + .05 * Math.sin(time * 23.7 + p))) },
    dispose() { base.dispose(); for (const s of [lime, earth, crag, ashlar, photo, form, ...Object.values(mats)]) s.dispose() },
  }
}
