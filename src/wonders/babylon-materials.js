import * as THREE from 'three'
import { loadPhotorealPbrSet } from './pbr-synth.js'

const BABYLON_GLAZED_URL = new URL('../assets/images/babylon_glazed_brick_1796949065716.jpg', import.meta.url).href
const BABYLON_MUDBRICK_URL = new URL('../assets/images/babylon_mudbrick_stone_1796949065677.jpg', import.meta.url).href
const BABYLON_SANDSTONE_URL = new URL('../assets/images/giza_carved_sandstone_1796934689988.jpg', import.meta.url).href
const BABYLON_LIMESTONE_URL = new URL('../assets/images/giza_tura_limestone_1796934690494.jpg', import.meta.url).href
const BABYLON_CLIFF_URL = new URL('../assets/images/giza_sphinx_bedrock_1796934690785.jpg', import.meta.url).href
const BABYLON_DESERT_SAND_URL = new URL('../assets/images/giza_desert_sand_1796934691610.jpg', import.meta.url).href
const BABYLON_PALM_BARK_URL = new URL('../assets/images/giza_palm_bark_1796934691513.jpg', import.meta.url).href

/**
 * Full 3-axis fragment-space triplanar photoreal PBR shader (Albedo + Tangent Normal + Roughness)
 * with Mesopotamian masonry weathering, damp terrace-ledge moss & crevice grounding AO.
 */
function applyWorldTriplanarPBR(material, {
  scale = 0.20,
  weather = true,
  mossStrength = 0.24,
  macroStrength = 0.14,
  roughMin = 0.22,
  roughMax = 0.96,
} = {}) {
  const key = `babylon-pbr-tri-${scale.toFixed(3)}-${weather ? 1 : 0}-${mossStrength.toFixed(2)}-${roughMin.toFixed(2)}`
  material.customProgramCacheKey = () => key
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBabWPos;\nvarying vec3 vBabWNorm;')
      .replace('#include <worldpos_vertex>', `
        #include <worldpos_vertex>
        vec4 babPos = vec4(transformed, 1.0);
        vec3 babNorm = objectNormal;
        #ifdef USE_INSTANCING
          babPos = instanceMatrix * babPos;
          babNorm = mat3(instanceMatrix) * babNorm;
        #endif
        vBabWPos = (modelMatrix * babPos).xyz;
        vBabWNorm = normalize(mat3(modelMatrix) * babNorm);
      `)

    const s = scale.toFixed(4)
    let frag = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBabWPos;
        varying vec3 vBabWNorm;
        float babHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float babNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(babHash(i), babHash(i + vec2(1.0, 0.0)), u.x),
            mix(babHash(i + vec2(0.0, 1.0)), babHash(i + 1.0), u.x),
            u.y
          );
        }
        float babFbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * babNoise(p);
            p = r * p * 2.03 + vec2(11.4, 7.2);
            a *= 0.5;
          }
          return v;
        }
      `)
      .replace('#include <map_fragment>', `
        vec3 triW = pow(abs(normalize(vBabWNorm)), vec3(4.0));
        triW /= max(0.0001, triW.x + triW.y + triW.z);
        vec2 triUvX = vBabWPos.zy * ${s};
        vec2 triUvY = vBabWPos.xz * ${s};
        vec2 triUvZ = vBabWPos.xy * ${s};
        #ifdef USE_MAP
          vec4 sampledDiffuseColor =
            texture2D(map, triUvX) * triW.x +
            texture2D(map, triUvY) * triW.y +
            texture2D(map, triUvZ) * triW.z;
          diffuseColor *= sampledDiffuseColor;
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          float triRough =
            texture2D(roughnessMap, triUvX).g * triW.x +
            texture2D(roughnessMap, triUvY).g * triW.y +
            texture2D(roughnessMap, triUvZ).g * triW.z;
          roughnessFactor *= triRough;
        #endif
        float rVar = (babFbm(vBabWPos.xz * 0.22 + vBabWPos.y * 0.16) - 0.5) * 0.12;
        roughnessFactor = clamp(roughnessFactor + rVar, ${roughMin.toFixed(2)}, ${roughMax.toFixed(2)});
      `)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 wnTri = normalize(vBabWNorm);
          vec3 tnX = texture2D(normalMap, triUvX).xyz * 2.0 - 1.0;
          vec3 tnY = texture2D(normalMap, triUvY).xyz * 2.0 - 1.0;
          vec3 tnZ = texture2D(normalMap, triUvZ).xyz * 2.0 - 1.0;
          tnX.xy *= normalScale;
          tnY.xy *= normalScale;
          tnZ.xy *= normalScale;
          vec3 nX = vec3(wnTri.x, tnX.y + wnTri.y, tnX.x * (wnTri.x < 0.0 ? -1.0 : 1.0) + wnTri.z);
          vec3 nY = vec3(tnY.x + wnTri.x, wnTri.y, tnY.y * (wnTri.y < 0.0 ? -1.0 : 1.0) + wnTri.z);
          vec3 nZ = vec3(tnZ.x * (wnTri.z < 0.0 ? -1.0 : 1.0) + wnTri.x, tnZ.y + wnTri.y, wnTri.z);
          vec3 worldNFinal = normalize(nX * triW.x + nY * triW.y + nZ * triW.z);
          normal = normalize((viewMatrix * vec4(worldNFinal, 0.0)).xyz);
        #endif
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bwp = vBabWPos;
        vec3 bwn = normalize(vBabWNorm);
        float macroA = babFbm(bwp.xz * 0.042 + vec2(bwp.y * 0.025, -bwp.y * 0.017));
        float macroB = babFbm(bwp.xy * 0.095 + bwp.zy * 0.082);
        ${weather ? `
          float varTone = 1.0 + (macroA - 0.5) * ${(macroStrength * 2.0).toFixed(3)} + (macroB - 0.5) * ${(macroStrength * 1.1).toFixed(3)};
          float baseAo = mix(0.76, 1.03, smoothstep(0.0, 2.2, mod(bwp.y, 7.5)));
          float groundAo = mix(0.78, 1.0, smoothstep(-0.3, 1.8, bwp.y));
          float sunWarm = 1.0 + 0.07 * smoothstep(8.0, 28.0, bwp.y);
          diffuseColor.rgb *= varTone * baseAo * groundAo * sunWarm;
          // Damp emerald moss clinging to horizontal terrace ledges & garden masonry crevices
          float ledgeMoss = smoothstep(0.64, 0.94, bwn.y) * smoothstep(0.32, 0.78, macroB) * ${mossStrength.toFixed(3)};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.34, 0.14) * (0.85 + 0.3 * macroA), ledgeMoss);
        ` : `
          float patina = 0.93 + 0.14 * macroA;
          float groundAo = mix(0.84, 1.0, smoothstep(-0.2, 1.4, bwp.y));
          diffuseColor.rgb *= patina * groundAo;
        `}
      `)

    shader.fragmentShader = frag
  }
  return material
}

// Photoreal stratified Mesopotamian sandstone cliff rock with lush emerald moss on upward-facing shelves
function createCliffRockMaterial(cliffPbr) {
  const material = new THREE.MeshStandardMaterial({
    color: '#d8ab7c',
    map: cliffPbr.map,
    normalMap: cliffPbr.normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: cliffPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.01,
    envMapIntensity: 0.55,
  })
  material.customProgramCacheKey = () => 'babylon-cliff-pbr-moss-v2'
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockWPos;\nvarying vec3 vRockWNorm;')
      .replace('#include <worldpos_vertex>', `
        #include <worldpos_vertex>
        vec4 rPos = vec4(transformed, 1.0);
        vec3 rNorm = objectNormal;
        #ifdef USE_INSTANCING
          rPos = instanceMatrix * rPos;
          rNorm = mat3(instanceMatrix) * rNorm;
        #endif
        vRockWPos = (modelMatrix * rPos).xyz;
        vRockWNorm = normalize(mat3(modelMatrix) * rNorm);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockWPos;\nvarying vec3 vRockWNorm;')
      .replace('#include <map_fragment>', `
        vec3 triW = pow(abs(normalize(vRockWNorm)), vec3(4.0));
        triW /= max(0.0001, triW.x + triW.y + triW.z);
        vec2 triUvX = vRockWPos.zy * 0.15;
        vec2 triUvY = vRockWPos.xz * 0.15;
        vec2 triUvZ = vRockWPos.xy * 0.15;
        #ifdef USE_MAP
          vec4 rockTex =
            texture2D(map, triUvX) * triW.x +
            texture2D(map, triUvY) * triW.y +
            texture2D(map, triUvZ) * triW.z;
          diffuseColor *= rockTex;
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= (
            texture2D(roughnessMap, triUvX).g * triW.x +
            texture2D(roughnessMap, triUvY).g * triW.y +
            texture2D(roughnessMap, triUvZ).g * triW.z
          );
        #endif
        roughnessFactor = clamp(roughnessFactor, 0.55, 0.98);
      `)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 wnTri = normalize(vRockWNorm);
          vec3 tnX = texture2D(normalMap, triUvX).xyz * 2.0 - 1.0;
          vec3 tnY = texture2D(normalMap, triUvY).xyz * 2.0 - 1.0;
          vec3 tnZ = texture2D(normalMap, triUvZ).xyz * 2.0 - 1.0;
          tnX.xy *= normalScale; tnY.xy *= normalScale; tnZ.xy *= normalScale;
          vec3 nX = vec3(wnTri.x, tnX.y + wnTri.y, tnX.x * (wnTri.x < 0.0 ? -1.0 : 1.0) + wnTri.z);
          vec3 nY = vec3(tnY.x + wnTri.x, wnTri.y, tnY.y * (wnTri.y < 0.0 ? -1.0 : 1.0) + wnTri.z);
          vec3 nZ = vec3(tnZ.x * (wnTri.z < 0.0 ? -1.0 : 1.0) + wnTri.x, tnZ.y + wnTri.y, wnTri.z);
          normal = normalize((viewMatrix * vec4(normalize(nX * triW.x + nY * triW.y + nZ * triW.z), 0.0)).xyz);
        #endif
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 wp = vRockWPos;
        float grain = 0.5 + 0.5 * sin(wp.x * 1.9 + wp.y * 1.4) * cos(wp.z * 1.7 - wp.y * 1.2);
        // Wet darkened rock near water & terrace footings
        diffuseColor.rgb *= mix(0.68, 1.05, smoothstep(0.0, 2.2, wp.y));
        // Lush emerald-olive moss & clinging grass on upward-facing cliff shelves
        float mossPatch = smoothstep(0.50, 0.84, normalize(vRockWNorm).y) * (0.62 + 0.38 * grain);
        vec3 mossCol = mix(vec3(0.15, 0.34, 0.12), vec3(0.27, 0.46, 0.17), grain);
        diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, clamp(mossPatch * 0.84, 0.0, 0.88));
      `)
  }
  return material
}

// Gentle wind sway injected into MeshStandardMaterial for palms, ferns, vines, canopies, and leafy trees.
export function applyBabylonWind(material, timeUniform, { strength = 0.14, speed = 1.6, baseLift = 0.35 } = {}) {
  material.customProgramCacheKey = () => `babylon-wind-${strength.toFixed(2)}-${speed.toFixed(2)}-${baseLift.toFixed(2)}`
  material.onBeforeCompile = shader => {
    shader.uniforms.uBabylonTime = timeUniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBabylonTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = instanceMatrix[3].xyz;
        #endif
        float wPhase = uBabylonTime * ${speed.toFixed(3)} + dot(instOrigin.xz, vec2(0.09, 0.13));
        float flex = smoothstep(${baseLift.toFixed(3)}, ${(baseLift + 3.4).toFixed(3)}, abs(transformed.y) + length(transformed.xz) * 0.48);
        transformed.x += (sin(wPhase + transformed.y * 0.6) + 0.35 * sin(wPhase * 1.9 + 1.1)) * flex * ${strength.toFixed(4)};
        transformed.z += cos(wPhase * 0.85 + transformed.x * 0.5) * flex * ${(strength * 0.72).toFixed(4)};
      `)
  }
  return material
}

export function createBabylonMaterials(maxAnisotropy = 8, timeUniform = { value: 0 }, { quality = 'balanced' } = {}) {
  const texSize = quality === 'low' || quality === 0 ? 256 : 512
  const resources = new Set()
  const track = r => { resources.add(r); return r }

  // Photorealistic PBR Material Sets (Albedo + Scharr Tangent Normal + Roughness + Cavity AO)
  const mudbrickPbr = loadPhotorealPbrSet(BABYLON_MUDBRICK_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.3, roughnessMin: 0.52, roughnessMax: 0.95, cavityStrength: 0.36,
    fallbackHex: '#cfa172',
  })
  const glazedPbr = loadPhotorealPbrSet(BABYLON_GLAZED_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.5, roughnessMin: 0.16, roughnessMax: 0.56, cavityStrength: 0.28,
    fallbackHex: '#18598a',
  })
  const carvedPbr = loadPhotorealPbrSet(BABYLON_SANDSTONE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.1, roughnessMin: 0.48, roughnessMax: 0.92, cavityStrength: 0.34,
    fallbackHex: '#dfc092',
  })
  const flagstonePbr = loadPhotorealPbrSet(BABYLON_LIMESTONE_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.4, roughnessMin: 0.42, roughnessMax: 0.86, cavityStrength: 0.28,
    fallbackHex: '#ebd6b0',
  })
  const cliffPbr = loadPhotorealPbrSet(BABYLON_CLIFF_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 3.6, roughnessMin: 0.62, roughnessMax: 0.96, cavityStrength: 0.38,
    fallbackHex: '#c89b6e',
  })
  const desertSandPbr = loadPhotorealPbrSet(BABYLON_DESERT_SAND_URL, {
    repeat: [1, 1], maxAnisotropy, size: texSize,
    normalStrength: 2.4, roughnessMin: 0.68, roughnessMax: 0.96, cavityStrength: 0.22,
    fallbackHex: '#cfa874',
  })
  const barkPbr = loadPhotorealPbrSet(BABYLON_PALM_BARK_URL, {
    repeat: [2, 6], maxAnisotropy, size: texSize,
    normalStrength: 3.8, roughnessMin: 0.72, roughnessMax: 0.98, cavityStrength: 0.40,
    fallbackHex: '#664a30',
  })

  const pbrSets = [mudbrickPbr, glazedPbr, carvedPbr, flagstonePbr, cliffPbr, desertSandPbr, barkPbr]

  const wall = track(applyWorldTriplanarPBR(new THREE.MeshStandardMaterial({
    color: '#f5dab4',
    map: mudbrickPbr.map,
    normalMap: mudbrickPbr.normalMap,
    normalScale: new THREE.Vector2(1.30, 1.30),
    roughnessMap: mudbrickPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.62,
  }), { scale: 0.22, weather: true, mossStrength: 0.24, roughMin: 0.48, roughMax: 0.96 }))

  const trim = track(applyWorldTriplanarPBR(new THREE.MeshStandardMaterial({
    color: '#f8e6c6',
    map: flagstonePbr.map,
    normalMap: flagstonePbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: flagstonePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.03,
    envMapIntensity: 0.70,
  }), { scale: 0.24, weather: false, mossStrength: 0.12, roughMin: 0.36, roughMax: 0.88 }))

  const inset = track(applyWorldTriplanarPBR(new THREE.MeshStandardMaterial({
    color: '#a87d56',
    map: mudbrickPbr.map,
    normalMap: mudbrickPbr.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: mudbrickPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.52,
  }), { scale: 0.24, weather: true, mossStrength: 0.28, roughMin: 0.56, roughMax: 0.96 }))

  const cliffRock = track(createCliffRockMaterial(cliffPbr))

  const cobaltTile = track(applyWorldTriplanarPBR(new THREE.MeshPhysicalMaterial({
    color: '#d8e8ff',
    map: glazedPbr.map,
    normalMap: glazedPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: glazedPbr.roughnessMap,
    roughness: 0.82,
    metalness: 0.08,
    clearcoat: 0.90,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.15,
  }), { scale: 0.32, weather: false, roughMin: 0.16, roughMax: 0.58 }))

  const lapisTile = track(applyWorldTriplanarPBR(new THREE.MeshPhysicalMaterial({
    color: '#a8f0f8',
    map: glazedPbr.map,
    normalMap: glazedPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: glazedPbr.roughnessMap,
    roughness: 0.78,
    metalness: 0.10,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.20,
  }), { scale: 0.35, weather: false, roughMin: 0.14, roughMax: 0.54 }))

  const gold = track(new THREE.MeshStandardMaterial({
    color: '#f4c35a',
    normalMap: carvedPbr.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.90,
    roughness: 0.22,
    envMapIntensity: 1.35,
  }))

  const domeGold = track(new THREE.MeshPhysicalMaterial({
    color: '#f4c052',
    normalMap: carvedPbr.normalMap,
    normalScale: new THREE.Vector2(0.26, 0.26),
    metalness: 0.88,
    roughness: 0.22,
    clearcoat: 0.48,
    clearcoatRoughness: 0.20,
    envMapIntensity: 1.40,
  }))

  const bronze = track(new THREE.MeshStandardMaterial({
    color: '#7a5c3a',
    normalMap: carvedPbr.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    metalness: 0.78,
    roughness: 0.36,
    envMapIntensity: 1.10,
  }))

  const terracotta = track(new THREE.MeshStandardMaterial({
    color: '#c46c43',
    normalMap: cliffPbr.normalMap,
    normalScale: new THREE.Vector2(0.50, 0.50),
    roughness: 0.78,
    metalness: 0.03,
  }))

  const carvedStone = track(applyWorldTriplanarPBR(new THREE.MeshStandardMaterial({
    color: '#eed6ac',
    map: carvedPbr.map,
    normalMap: carvedPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: carvedPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.03,
    envMapIntensity: 0.65,
  }), { scale: 0.26, weather: false, roughMin: 0.44, roughMax: 0.92 }))

  const earth = track(new THREE.MeshStandardMaterial({
    color: '#4a3622',
    normalMap: desertSandPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.96,
    metalness: 0.0,
  }))

  const bark = track(new THREE.MeshStandardMaterial({
    color: '#7a5a3a',
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  }))

  const foliage = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.80,
    metalness: 0.0,
    side: THREE.DoubleSide,
    emissive: '#182b10',
    emissiveIntensity: 0.14,
  }), timeUniform, { strength: 0.11, speed: 1.5, baseLift: 0.15 }))

  const fernMat = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.0,
    emissive: '#1d3412',
    emissiveIntensity: 0.16,
  }), timeUniform, { strength: 0.16, speed: 1.7, baseLift: 0.1 }))

  const palmMat = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0.0,
    emissive: '#1c2d12',
    emissiveIntensity: 0.15,
  }), timeUniform, { strength: 0.19, speed: 1.55, baseLift: 1.8 }))

  const vineMat = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
    emissive: '#16280f',
    emissiveIntensity: 0.12,
  }), timeUniform, { strength: 0.18, speed: 1.85, baseLift: 0.15 }))

  const blossomCrimson = track(new THREE.MeshStandardMaterial({
    color: '#e03c6d',
    roughness: 0.58,
    emissive: '#4d0a1f',
    emissiveIntensity: 0.22,
  }))

  const blossomGold = track(new THREE.MeshStandardMaterial({
    color: '#f7ac38',
    roughness: 0.56,
    emissive: '#542a06',
    emissiveIntensity: 0.22,
  }))

  const silkCrimson = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    color: '#ad2a36',
    roughness: 0.72,
    side: THREE.DoubleSide,
    emissive: '#33080d',
    emissiveIntensity: 0.16,
  }), timeUniform, { strength: 0.24, speed: 2.3, baseLift: 0.0 }))

  const silkSaffron = track(applyBabylonWind(new THREE.MeshStandardMaterial({
    color: '#e8a83c',
    roughness: 0.70,
    side: THREE.DoubleSide,
    emissive: '#3d2405',
    emissiveIntensity: 0.16,
  }), timeUniform, { strength: 0.24, speed: 2.3, baseLift: 0.0 }))

  // Luminous emerald-turquoise pool water with dancing caustics & expanding waterfall splash ripples
  const poolWater = track(new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float w1 = sin(dot(p, vec2(2.6, 1.1)) + time * 2.4);
        float w2 = sin(dot(p, vec2(-1.4, 3.3)) - time * 1.9);
        float w3 = sin(dot(p, vec2(4.2, -2.1)) + time * 1.3);
        vec3 n = normalize(vec3((w1 + w3 * 0.35) * 0.11, 1.0, (w2 + w3 * 0.30) * 0.11));
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, n)), 3.0);
        vec3 sunDir = normalize(vec3(-0.72, 0.36, -0.59));
        vec3 halfVec = normalize(sunDir + viewDir);
        float glint = pow(max(0.0, dot(n, halfVec)), 76.0);
        float caustics = pow(smoothstep(0.32, 0.96, sin(w1 * 2.1 + w2 * 1.9 + sin(p.x * 5.2 + time * 0.7)) * 0.5 + 0.5), 2.0);

        // Expanding concentric plunge-pool splash rings near the waterfall drop zone
        float splashDist = length((vUv - vec2(0.5, 0.74)) * vec2(1.4, 1.8));
        float rings = sin(splashDist * 28.0 - time * 6.5) * 0.5 + 0.5;
        float splashFoam = smoothstep(0.65, 0.08, splashDist) * (0.38 + 0.45 * rings);

        float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float edgeFoam = (1.0 - smoothstep(0.0, 0.10, edgeDist)) * 0.34;
        float foam = clamp(edgeFoam + splashFoam * 0.65, 0.0, 0.92);

        vec3 deep = vec3(0.02, 0.30, 0.34);
        vec3 shallow = vec3(0.10, 0.64, 0.60);
        vec3 skyRefl = vec3(0.80, 0.88, 0.90);
        vec3 col = mix(deep, shallow, 0.40 + caustics * 0.46);
        col = mix(col, skyRefl, fresnel * 0.68);
        col += vec3(0.22, 0.46, 0.40) * caustics * 0.45;
        col += vec3(1.0, 0.86, 0.58) * glint * 1.05;
        col = mix(col, vec3(0.92, 0.98, 0.96), foam);
        gl_FragColor = vec4(col, 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
  }))

  // Multi-layered aerated foaming waterfall curtain for parabolic plunging arcs
  const waterfall = track(new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float sway = sin(uv.y * 14.0 + time * 10.5 + uv.x * 7.5) * 0.055 * sin(uv.y * 3.14159);
        p.z += sway;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv;
        float accel = p.y * p.y;
        float streak1 = sin(p.x * 64.0 + sin(p.y * 12.0 + time * 4.2) * 2.4) * 0.5 + 0.5;
        float streak2 = sin(p.x * 128.0 - time * 1.6 + sin(p.y * 24.0 + time * 7.2) * 1.7) * 0.5 + 0.5;
        float surge = sin((p.y + accel * 0.3) * 42.0 + time * 15.0 + sin(p.x * 26.0)) * 0.5 + 0.5;
        float crestFoam = smoothstep(0.76, 0.99, p.y) * 0.72;
        float baseFoam = (1.0 - smoothstep(0.0, 0.26, p.y)) * 0.85;
        float foam = clamp(streak1 * 0.44 + streak2 * 0.28 + surge * 0.28 + crestFoam + baseFoam, 0.0, 1.0);
        vec3 teal = vec3(0.09, 0.55, 0.60);
        vec3 spray = vec3(0.94, 0.99, 0.97);
        vec3 color = mix(teal, spray, smoothstep(0.22, 0.86, foam));
        color += vec3(0.22, 0.16, 0.06) * smoothstep(0.50, 0.95, foam);
        float edge = smoothstep(0.0, 0.15, p.x) * (1.0 - smoothstep(0.85, 1.0, p.x));
        float alpha = edge * clamp(0.60 + foam * 0.38, 0.0, 0.96);
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))

  // Flickering animated brazier fire shader
  const fire = track(new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float time;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vec3 p = position;
        float seed = 0.0;
        #ifdef USE_INSTANCING
          seed = dot(instanceMatrix[3].xz, vec2(0.37, 0.71));
        #endif
        vSeed = seed;
        float lick = sin(time * 8.5 + seed + uv.y * 5.0) * 0.14 * uv.y;
        p.x += lick;
        p.z += cos(time * 7.2 + seed * 1.4 + uv.y * 4.0) * 0.11 * uv.y;
        vec4 mv = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          mv = instanceMatrix * mv;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float flicker = 0.82 + 0.18 * sin(time * 13.0 + vSeed * 3.1) * cos(time * 7.7 + vSeed);
        float taper = mix(0.85, 0.08, vUv.y);
        float dist = abs(p.x) / max(0.05, taper);
        float shape = (1.0 - smoothstep(0.25, 1.0, dist)) * (1.0 - smoothstep(0.75, 1.0, vUv.y)) * smoothstep(0.0, 0.16, vUv.y);
        vec3 core = vec3(1.0, 0.94, 0.68);
        vec3 mid = vec3(1.0, 0.56, 0.14);
        vec3 tip = vec3(0.85, 0.18, 0.03);
        vec3 col = mix(core, mid, smoothstep(0.15, 0.55, vUv.y));
        col = mix(col, tip, smoothstep(0.55, 0.95, vUv.y));
        gl_FragColor = vec4(col * 1.45 * flicker, shape * 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))

  return {
    wall,
    trim,
    inset,
    cliffRock,
    cobaltTile,
    lapisTile,
    gold,
    domeGold,
    bronze,
    terracotta,
    carvedStone,
    earth,
    bark,
    foliage,
    fernMat,
    palmMat,
    vineMat,
    blossomCrimson,
    blossomGold,
    silkCrimson,
    silkSaffron,
    poolWater,
    waterfall,
    fire,
    mudbrickPbr,
    glazedPbr,
    desertSandPbr,
    cliffPbr,
    barkPbr,
    dispose() {
      for (const p of pbrSets) p.dispose()
      for (const r of resources) r.dispose()
      resources.clear()
    },
  }
}
