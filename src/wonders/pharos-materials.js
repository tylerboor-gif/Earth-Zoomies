import * as THREE from 'three'
import { createRhodesMaterials, roofTileMaterial } from './rhodes-materials.js'
import { stoneMaterial, stoneSet } from './stone.js'

/** The shared Mediterranean stones, retuned for the tower and for lamplight. */
export function createPharosMaterials({ quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const base = createRhodesMaterials({ quality, maxAnisotropy })
  const lime = stoneSet('limestone', maxAnisotropy), crag = stoneSet('crag', maxAnisotropy), earth = stoneSet('earth', maxAnisotropy), ashlar = stoneSet('ashlar', maxAnisotropy)
  const mats = {
    lit: new THREE.MeshStandardMaterial({ color: '#0d0805', roughness: .8 }), homes: new THREE.MeshStandardMaterial({ color: '#0d0805', roughness: .8 }),
    roof: roofTileMaterial('#6e4735'),
    towerBlocks: stoneMaterial(lime, { blocks: true, tile: 4.2, tint: '#efe6d6', saturation: .42, normal: .85, chip: .07, dust: .12, dustColor: '#b3a68c', macro: .36 }),
    towerTrim: stoneMaterial(lime, { tile: 4, tint: '#ece2d0', saturation: .4, normal: .6, dust: .1, macro: .3 }),
    innerBlocks: stoneMaterial(lime, { blocks: true, tile: 3.6, tint: '#d8c7aa', saturation: .5, normal: 1.1, chip: .09, dust: .15, dustColor: '#8d7c62', macro: .4 }),
    innerStone: stoneMaterial(ashlar, { plain: true, tile: 4.6, tint: '#cdbb9d', saturation: .6, normal: 1.2, dust: .1, macro: .34 }),
    core: new THREE.MeshStandardMaterial({ color: '#241c15', roughness: 1, side: THREE.DoubleSide }),
    gold: new THREE.MeshStandardMaterial({ color: '#c9943e', metalness: .95, roughness: .34 }),
    granite: stoneMaterial(crag, { tile: 2.6, tint: '#d8cbc4', normal: .3, roughness: .5, dust: 0, macro: .3, vertexAo: true, granite: true, plain: true }),
    crag: stoneMaterial(crag, { tile: 7, tint: '#8f8370', saturation: .5, normal: 1.6, dust: .12, dustColor: '#6d654a', macro: .5, moss: .2 }),
    reef: stoneMaterial(earth, { tile: 9, tint: '#a4926c', saturation: .7, normal: 1, dust: 0, macro: .3, greenColor: '#4d5a2a', blend: { set: crag, tile: 11, tint: '#978a74' } }),
  }
  mats.granite.color.multiplyScalar(1.5)
  for (const m of [mats.reef, mats.crag]) m.color.multiplyScalar(1.6)
  for (const m of [mats.towerBlocks, mats.towerTrim]) m.color.multiplyScalar(1.55)
  // Lamplit lattice windows: attribute cell runs -1..1 across the pane, z is its number, w half its height.
  for (const m of [mats.lit, mats.homes]) {
    const home = m === mats.homes
    m.customProgramCacheKey = () => `lattice${home}`
    m.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 cell; varying vec4 vCell;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vCell = cell;
        #ifdef USE_INSTANCING
          vCell.z = fract(cell.z + fract(sin(instanceMatrix[3].x * 12.98 + instanceMatrix[3].z * 78.2) * 437.5));
        #endif`)
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vCell;')
        .replace('#include <emissivemap_fragment>', `
          vec2 c = vCell.xy, metres = c * vCell.w; float near = 1. - smoothstep(.05, .22, length(fwidth(metres)));
          vec2 bar = abs(fract(metres * ${home ? '2.6' : '1.7'} + .5) - .5);
          float lattice = mix(.72, smoothstep(.07, .11, min(bar.x, bar.y)), near);
          vec2 lamp = c * vec2(.75, .85) + vec2((vCell.z - .5) * .9, .45);
          float on = ${home ? 'smoothstep(.55, .57, fract(vCell.z * 7.31))' : '1.'};
          totalEmissiveRadiance = mix(vec3(.30, .075, .014), vec3(2.6, 1.05, .27) * ${home ? '.75' : '1.'}, exp(-dot(lamp, lamp) * 1.5)) * lattice * on * (.55 + .75 * vCell.z);`)
    }
  }
  const inside = [mats.innerBlocks, mats.innerStone]
  // Lamplight inside the shaft is worked out here, so it cannot leak through the walls.
  for (const m of inside) {
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey()
    m.customProgramCacheKey = () => `${key}lamplit`
    m.onBeforeCompile = shader => {
      compile(shader)
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        bool hall = sPos.y < 76.4 && max(abs(sPos.x), abs(sPos.z)) < 10.9, neck = sPos.y >= 76.4 && sPos.y < 128. && length(sPos.xz) < 8.5, porch = sPos.y < 36. && abs(sPos.z) < 6.5 && abs(sPos.x) < 18.6;
        if (hall || neck || porch) {
          vec3 lamps = vec3(.016, .0085, .004);
          for (int i = 0; i < 5; i++) {
            vec3 to = vec3(i == 1 ? 3. : i == 2 ? -3. : 0., 23. + float(i) * 20., i == 1 ? -3. : i == 3 ? 3. : 0.) - sPos; float d2 = dot(to, to);
            lamps += vec3(1.45, .78, .33) * max(0., dot(gNormal, to) / sqrt(d2) * .85 + .15) * 46. / (d2 + 60.);
          }
          reflectedLight.directDiffuse += diffuseColor.rgb * lamps * joint;
        }`)
      if (!shader.fragmentShader.includes('float joint')) shader.fragmentShader = shader.fragmentShader.replace('* lamps * joint', '* lamps')
    }
  }
  // The oil lamps under the two colonnades light the walls and paving around them.
  for (const m of [base.wallBlocks, base.paving, base.marble, mats.towerTrim]) {
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey()
    m.customProgramCacheKey = () => `${key}arcade`
    m.onBeforeCompile = shader => {
      compile(shader)
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 lampTo = vec3(0.); float side = abs(sPos.z);
        if (sPos.z > 498. && sPos.z < 511. && sPos.y < 12.) lampTo = vec3(-(mod(sPos.x + 244., 4.4) - 2.2), 8.5 - sPos.y, 505. - sPos.z);
        else if (side > 39. && side < 49.6 && abs(sPos.x) < 43. && sPos.y > 8.9 && sPos.y < 15.) lampTo = vec3(-(mod(sPos.x + 40., 10.) - 5.), 13.1 - sPos.y, (44.4 - side) * sign(sPos.z));
        float lampD = dot(lampTo, lampTo);
        if (lampD > 0.) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.5, .70, .24) * max(0., dot(gNormal, lampTo) / sqrt(lampD) * .85 + .15) * 2.6 / (1.2 + lampD * .55);`)
    }
  }
  return {
    ...base, ...mats,
    /** The shaft sees almost no sky, so it gets its own faint share of it. */
    setSky(texture) { for (const m of inside) { m.envMap = texture; m.envMapIntensity = .10; m.needsUpdate = true } },
    dispose() { base.dispose(); for (const s of [lime, crag, earth, ashlar, ...Object.values(mats)]) s.dispose() },
  }
}
