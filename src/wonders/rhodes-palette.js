import * as THREE from 'three'
import { createRhodesMaterials, roofTileMaterial } from './rhodes-materials.js'
import { STONE_NOISE, stoneMaterial, stoneSet } from './stone.js'
import { BOWLS, TEMPLE } from './rhodes-layout.js'

// The stones, plasters, metals and paints of Rhodes. Everything that stands in the hall of Helios is also
// lit by its four fire bowls, worked out here in the shader, and kept from the light of the open sky.

/** Low in the east-north-east, a few hours after sunrise: it rakes the god's face and comes in at the temple's side windows. */
export const SUN = new THREE.Vector3(.80, .42, -.43).normalize()

const f = v => v.toFixed(2)
const chain = (material, key, edit) => {
  const compile = material.onBeforeCompile, old = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${old}|${key}`
  material.onBeforeCompile = (shader, renderer) => { compile.call(material, shader, renderer); edit(shader) }
  return material
}
const WORLD = `vec4 wP = vec4(transformed, 1.); vec3 wN = objectNormal;
  #ifdef USE_INSTANCING
    wP = instanceMatrix * wP; mat3 wM = mat3(instanceMatrix); wN = wM * (wN / vec3(dot(wM[0], wM[0]), dot(wM[1], wM[1]), dot(wM[2], wM[2])));
  #endif
  vAt = (modelMatrix * wP).xyz; vOut = mat3(modelMatrix) * wN;`

/** Fire bowls and dimmed daylight for whatever stands in the hall. */
function firelit(material, flicker, shine = .25) {
  const { cella, floor, ceiling, door, window: round } = TEMPLE
  return chain(material, `helios${shine}`, shader => {
    shader.uniforms.uFlicker = flicker
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut;').replace('#include <fog_vertex>', `#include <fog_vertex>\n${WORLD}`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vAt, vOut; uniform vec4 uFlicker; vec3 hLit, hN, hEye;
      void hearth(vec3 at, vec3 tint, float reach) {
        vec3 to = at - vAt; float d2 = dot(to, to); to /= sqrt(d2); float r = d2 / (reach * reach), fall = 1. / (.35 + r);
        fall *= fall * .35 + .65 * smoothstep(14., 1., r);
        hLit += tint * fall * (max(0., dot(hN, to)) * .86 + .14 + ${f(shine)} * pow(max(0., dot(reflect(-hEye, hN), to)), 14.));
      }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        hLit = vec3(0.); hN = normalize((vec4(normal, 0.) * viewMatrix).xyz); hEye = normalize(cameraPosition - vAt);
        vec3 warm = vec3(1.62, .92, .46);
        bool hall = abs(vAt.x) < ${f(cella.half + .1)} && vAt.z > ${f(cella.z0)} && vAt.z < ${f(cella.z1)} && vAt.y > ${f(floor - .3)} && vAt.y < ${f(ceiling + .3)};
        if (hall) {
          // daylight reaches in from the door, from the round window behind the god and from the windows in the side walls
          float day = .20 + .55 * smoothstep(22., 0., vAt.z - ${f(cella.z0)}) * smoothstep(${f(door.top + 6)}, ${f(door.top - 8)}, vAt.y) + .50 * smoothstep(24., 0., length(vAt - vec3(0., ${f(round.y)}, ${f(cella.z1)}))) + .30 * smoothstep(26., 4., length(vAt.yz - vec2(${f(floor + 12)}, 235.)));
          reflectedLight.indirectDiffuse *= day; reflectedLight.indirectSpecular *= .15 + day * .85;
          #if NUM_DIR_LIGHT_SHADOWS == 0
            reflectedLight.directDiffuse *= .12; reflectedLight.directSpecular *= .12;
          #endif
          ${BOWLS.slice(0, 4).map((b, i) => `hearth(vec3(${b.map(f).join(', ')}) + vec3(${f(-Math.sign(b[0]) * .4)}, 1.5, 0.), warm * uFlicker[${i}], 9.5);`).join('\n')}
          // sun thrown back up by the bright floor before the god
          hLit += vec3(.62, .46, .28) * smoothstep(20., 3., length(vAt - vec3(-3., ${f(floor + 3)}, 238.))) * (.6 + .4 * -hN.y) * .32;
        } else {
          ${BOWLS.slice(4).map((b, i) => `hearth(vec3(${b.map(f).join(', ')}) + vec3(0., 1.4, 0.), warm * .5 * uFlicker[${i}], 6.);`).join('\n')}
        }
        reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * (1. - metalness * .8) * hLit * 2.6;
        reflectedLight.directSpecular += diffuseColor.rgb * metalness * hLit * .55;`)
  })
}

/** Small parts with their own colours. Where a vertex carries a `cell`, it shows a furnished room behind a window. */
function detailMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86 })
  return chain(material, 'rhodes-detail', shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 cell; varying vec4 vCell; varying vec3 vAt, vOut;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${WORLD}
        vCell = cell; if (cell.w > 0.) { vCell.z = floor(cell.z) + fract(cell.z
        #ifdef USE_INSTANCING
          + instanceMatrix[3].x * .37 + instanceMatrix[3].z * .73
        #endif
        ) * .96; }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vCell; varying vec3 vAt, vOut; ${STONE_NOISE} vec3 gRoom = vec3(0.);`)
      .replace('#include <color_fragment>', `
        if (vCell.w > .01) {
          float id = fract(vCell.z), hw = floor(vCell.z) * .1, hh = vCell.w; vec2 p = vCell.xy;
          vec3 n = normalize(vOut), t = normalize(cross(vec3(0., 1., 0.), n)), v = normalize(vAt - cameraPosition);
          vec3 ray = vec3(dot(v, t), v.y, max(-dot(v, n), .05)), from = vec3(p.x * hw, p.y * hh, 0.);
          vec3 lo = vec3(-hw - 1.3, -max(hh, 1.2) - .3, 0.), hi = vec3(hw + .8, max(hh, 1.) + .8, 3.2);
          vec3 far = (mix(lo, hi, step(0., ray)) - from) / (sign(ray) * max(abs(ray), 1e-4)); float d = min(far.x, min(far.y, far.z)); vec3 hit = from + ray * d;
          vec3 wall = mix(vec3(.46, .30, .17), vec3(.40, .34, .26), step(.5, fract(id * 7.)));
          if (hit.y < lo.y + .9) wall = mix(vec3(.30, .07, .045), vec3(.09, .15, .20), step(.6, fract(id * 13.)));  // painted dado
          if (d == far.y) wall = ray.y > 0. ? vec3(.15, .09, .05) * (.6 + .6 * step(.4, fract(hit.z * 1.7))) : vec3(.34, .22, .13);
          // a shelf with jars on the back wall
          if (d == far.z) { float jar = length((vec2(fract(hit.x * 2.4), hit.y - .32) - vec2(.5, 0.)) * vec2(1., 2.4)); if (hit.y > .2 && hit.y < .55 && jar < .34) wall = mix(vec3(.38, .15, .07), vec3(.10, .07, .05), step(.5, sHash(vec2(floor(hit.x * 2.4), id)))); if (abs(hit.y - .14) < .04) wall = vec3(.13, .07, .04); }
          vec3 lamp = vec3((fract(id * 5.) - .5) * hw, .35, 2.5); float glow = 1. / (.5 + dot(hit - lamp, hit - lamp)), lit = step(.45, fract(id * 11.));
          gRoom = wall * (vec3(.20, .19, .18) * (1.2 - hit.z * .27) + vec3(1.5, .82, .36) * glow * (.30 + lit * .7));
          vec3 cloth = mix(vec3(.62, .50, .36), id < .3 ? vec3(.42, .10, .07) : id < .6 ? vec3(.16, .25, .34) : vec3(.62, .52, .36), .8);
          vec3 cover = vec3(0.); float on = 0.;
          if (vColor.r > .8) { vec2 g = abs(fract(vec2(p.x * hw + p.y * hh, p.x * hw - p.y * hh) / .19) - .5); on = smoothstep(.30, .36, max(g.x, g.y)); cover = vec3(.17, .105, .06); }
          else if (vColor.r > .3) { float open = .15 + .75 * fract(id * 17.), hang = p.x < 0. ? step(open, -p.x) : step(open, p.x); if (id < .25) hang = step(.15 - id, p.y); on = hang; cover = cloth * (.62 + .38 * sin(p.x * hw * 38. + sin(p.y * 3.) * 1.4)); }
          diffuseColor.rgb = cover * on; gRoom *= 1. - on; gRoom += cover * on * vec3(.30, .17, .08) * lit * .3;
          diffuseColor.rgb *= .55 + .45 * smoothstep(1., .5, p.y);
        } else {
          diffuseColor.rgb *= vColor.rgb * (.80 + .4 * sFbm(vAt.xz * .9 + vAt.y * 1.7)) * (.93 + .14 * sNoise(vAt.xy * 9. + vAt.z * 7.));
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gRoom * .85;')
  })
}

/** Weathered bronze: polished where wind and rain rub it, green where water stands in the folds. */
function bronzeMaterial({ color, green = .5, roughness = .34, metalness = .95, open = .28 }) {
  const material = new THREE.MeshStandardMaterial({ color, metalness, roughness, vertexColors: true })
  return chain(material, `rhodes-bronze${green}${open}`, shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vOut;').replace('#include <fog_vertex>', `#include <fog_vertex>\n${WORLD}`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vAt, vOut; ${STONE_NOISE} float bGreen, bSeam;`)
      .replace('#include <color_fragment>', `
        float ao = mix(${f(open)}, 1., vColor.r); vec3 n = normalize(vOut);
        float run = sFbm(vec2((vAt.x + vAt.z * .7) * .9, vAt.y * .07)), spot = sFbm(vAt.xy * .9 + vAt.z * .8), fine = sFbm(vAt.xy * 5. + vAt.z * 4.3);
        bGreen = smoothstep(.40, .80, (1. - ao) * .95 + run * .55 + spot * .30 + (fine - .5) * .35 + ${(green - .75).toFixed(2)} - max(n.y, 0.) * .05);
        // the plates he was cast and riveted from, course above course
        float px = length(fwidth(vAt)); vec2 plate = vec2(atan(vAt.z, vAt.x) * 5., vAt.y / 2.9); plate.x += floor(plate.y) * .5; vec2 e = min(fract(plate), 1. - fract(plate));
        bSeam = (1. - smoothstep(.006, .016 + px * .3, e.y)) * (1. - smoothstep(.05, .5, px));
        vec3 tone = mix(vec3(.78, .74, .70), vec3(1.16, 1.08, .98), sHash(floor(plate) + 4.)) * (.72 + .5 * run);
        vec3 verd = mix(vec3(.060, .150, .125), vec3(.20, .36, .30), spot * .5 + fine * .5);
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(1., tone.r, .55) * (1. - bSeam * .55), verd, bGreen * .85) * mix(vec3(.42, .36, .32), vec3(1.), smoothstep(.05, .8, ao));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness * (.75 + .6 * fine), .86, bGreen);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1. - bGreen * .92);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= .25 + .75 * ao;\n        { // what the sunlit moles, the town and the sea throw back up at him\n          float low_ = .5 - .5 * normalize(vOut).y, side = .5 + .5 * normalize(vOut).z;\n          reflectedLight.indirectDiffuse += diffuseColor.rgb * ao * mix(vec3(.34, .40, .46), vec3(.62, .50, .36), low_ * .6 + side * .4) * .55;\n        }\n#include <aomap_fragment>')
  })
}

export function createRhodesPalette({ quality, maxAnisotropy }) {
  const base = createRhodesMaterials({ quality, maxAnisotropy }), set = name => stoneSet(name, maxAnisotropy)
  const lime = set('limestone'), crag = set('crag'), earth = set('earth'), ashlar = set('ashlar'), lime_ = set('rhodes-plaster'), flicker = { value: new THREE.Vector4(1, 1, 1, 1) }
  const paint = (tint, more = {}) => stoneMaterial(lime, { tile: 3, tint, saturation: .15, normal: .35, dust: .05, dustColor: '#b8a88c', macro: .3, ...more })
  const metal = (color, roughness, more = {}) => new THREE.MeshStandardMaterial({ metalness: 1, roughness, ...more, color })
  const gold = new THREE.Color().setRGB(1.0, .68, .25)
  const mats = {
    // the island and the works of the harbor
    ground: stoneMaterial(earth, { tile: 11, tint: '#dcc898', saturation: .6, normal: .9, dust: 0, macro: .34, greenColor: '#7d8544', blend: { set: crag, tile: 15, tint: '#cfc6b2' } }),
    crag: stoneMaterial(crag, { tile: 8, tint: '#b0a692', saturation: .5, normal: 1.4, dust: .25, dustColor: '#8d8355', macro: .34, moss: .25 }),
    stem: stoneMaterial(crag, { tile: 1.6, tint: '#7d6a54', saturation: .4, normal: 1.6, dust: 0, macro: .4 }),
    dry: stoneMaterial(crag, { tile: 3.6, tint: '#b5aa92', saturation: .5, normal: 1.5, dust: .15, macro: .4, moss: .25 }),
    pier: stoneMaterial(lime, { blocks: true, tile: 3.6, tint: '#f0e3c6', saturation: .5, normal: 1.1, chip: .11, dust: .16, dustColor: '#a69a80', macro: .36, moss: .14 }),
    terrace: stoneMaterial(lime, { blocks: true, marble: .18, tile: 4, tint: '#fff2d8', saturation: .45, normal: .85, chip: .08, dust: .10, dustColor: '#b8a988', macro: .34, moss: .08 }),
    city: stoneMaterial(ashlar, { blocks: true, tile: 3.8, tint: '#cdb890', saturation: .75, normal: 1.1, chip: .10, dust: .14, dustColor: '#a8987a', macro: .38, moss: .12 }),
    cityCore: stoneMaterial(lime, { tile: 4, tint: '#a8987a', saturation: .6, normal: .8, dust: .2, macro: .3 }),
    paving: stoneMaterial(lime, { blocks: true, tile: 3.8, tint: '#efe0c0', saturation: .45, normal: .75, chip: .06, dust: .3, dustColor: '#c9b48c', macro: .4 }),
    plaster: stoneMaterial(lime_, { tile: 3.1, tint: '#ffffff', saturation: .5, normal: .55, dust: 0, macro: .20 }),
    roof: roofTileMaterial('#a35f42'),
    detail: detailMaterial(),
    // the temple
    marble: stoneMaterial(lime, { blocks: true, marble: .45, tile: 4.6, tint: '#f6ecd8', saturation: .3, normal: .5, chip: .05, dust: .08, dustColor: '#b9ab90', macro: .26 }),
    carved: stoneMaterial(lime, { marble: .4, tile: 4.2, tint: '#f6ecd8', saturation: .3, normal: .45, dust: .06, macro: .24 }),
    statues: stoneMaterial(lime, { vertexAo: true, marble: .35, tile: 6, tint: '#fbf3e6', saturation: .22, normal: .35, roughness: .62, dust: 0, macro: .16 }),
    tiles: stoneMaterial(lime, { marble: .3, tile: 4, tint: '#e9dcc2', saturation: .35, normal: .4, dust: .16, dustColor: '#b3a27f', macro: .3 }),
    hallStone: stoneMaterial(lime, { blocks: true, marble: .3, tile: 4.4, tint: '#e2d0ae', saturation: .45, normal: .6, chip: .05, dust: .06, macro: .3 }),
    floor: stoneMaterial(lime, { blocks: true, marble: .8, tile: 4.2, tint: '#cbbfa8', saturation: .3, normal: .25, chip: .03, dust: .03, macro: .3, roughness: .42 }),
    blue: paint('#1f4a86'), red: paint('#9a2f1e'), deep: paint('#16305c'), cream: paint('#ecdcb8'),
    gilt: metal(gold, .26), giltCarved: metal(gold, .30, { vertexColors: true }), leaves: metal('#8a5a2c', .38), bowl: metal('#7a4d26', .4),
    godRobe: new THREE.MeshStandardMaterial({ color: '#c06a2a', metalness: .85, roughness: .42, vertexColors: true }),
    fresco: new THREE.MeshStandardMaterial({ roughness: .9, color: '#d9cdb8' }),
    // the Colossus
    bronze: bronzeMaterial({ color: '#8e5c30', green: .60, roughness: .36 }), curls: bronzeMaterial({ color: '#6e4826', green: .62, roughness: .42 }),
    cloak: bronzeMaterial({ color: '#6a5234', green: .84, roughness: .46 }), rays: bronzeMaterial({ color: new THREE.Color().setRGB(1, .70, .27), green: .10, roughness: .24, open: .72 }),
    relief: stoneMaterial(lime, { vertexAo: true, patina: true, tile: 3, tint: '#a87440', saturation: .5, normal: .4, roughness: .55, dust: 0, macro: .3, metalness: .8 }),
  }
  // vertex colour red strews pale sand and trodden dust over the ground
  chain(mats.ground, 'sand', shader => { const line = 'alb = mix(alb, field, gField * .9);'; if (!shader.fragmentShader.includes(line)) console.warn('Rhodes: the stone shader has changed'); shader.fragmentShader = shader.fragmentShader.replace(line, line + ' alb = mix(alb, vec3(.70, .60, .43) * (.78 + .44 * mid), smoothstep(.15, .85, vColor.r + (mid - .5) * .35) * .9); float bushy = smoothstep(60., 200., gFar) * (1. - gRock * .75) * (1. - vColor.r) * smoothstep(3., 9., sPos.y); alb *= 1. - bushy * .15; alb = mix(alb, vec3(.105, .125, .055) * (.7 + .8 * sHash(floor(sPos.xz * .19))), bushy * .92 * smoothstep(.60, .72, sNoise(sPos.xz * .19) * .62 + sNoise(sPos.xz * .41 + 9.) * .30 + (big - .5) * .55 + .06)); alb = mix(alb, vec3(.60, .56, .49) * (.75 + .5 * mid), .55 * smoothstep(.80, .66, gN.y) * smoothstep(90., 260., gFar));') })
  mats.plaster.userData.uniforms.sNormalAmount.value = .55
  for (const m of [mats.marble, mats.carved, mats.hallStone, mats.blue, mats.red, mats.deep, mats.cream, mats.fresco]) firelit(m, flicker, .2)
  firelit(mats.floor, flicker, .8)
  for (const m of [mats.gilt, mats.giltCarved, mats.leaves, mats.bowl, mats.godRobe]) firelit(m, flicker, 2.4)
  return {
    ...base, ...mats,
    update(time) { flicker.value.set(...[0, 1.7, 3.1, 4.6].map(p => 1 + .10 * Math.sin(time * 8.3 + p * 3) + .08 * Math.sin(time * 14.9 + p * 7) + .05 * Math.sin(time * 23.7 + p))); base.update(time) },
    dispose() { base.dispose(); for (const s of [lime, crag, earth, ashlar, lime_, ...Object.values(mats)]) s.dispose() },
  }
}
