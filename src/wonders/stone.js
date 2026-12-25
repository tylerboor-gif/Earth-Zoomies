import * as THREE from 'three'

// One stone shader for every wonder: scanned textures projected in world space (so nothing
// stretches), broken-up tiling, chipped block edges, vertex-baked occlusion and settled dust.

const NOISE = `
  float sHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float sNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + 1.), f.x), f.y);
  }
  float sFbm(vec2 p) { return sNoise(p) * .5 + sNoise(p * 2.03 + 7.1) * .27 + sNoise(p * 4.1 + 3.7) * .15 + sNoise(p * 8.3) * .08; }
`

/** Loads a tiling texture trio from public/world/wonders/stone: <name>_color, _normal and _rough. */
export function stoneSet(name, anisotropy = 8) {
  const loader = new THREE.TextureLoader()
  const load = (part, srgb) => {
    const t = loader.load(`${import.meta.env?.BASE_URL ?? './'}world/wonders/stone/${name}_${part}.jpg`)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = anisotropy
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  const set = { map: load('color', true), normalMap: load('normal'), roughnessMap: load('rough') }
  set.dispose = () => { set.map.dispose(); set.normalMap.dispose(); set.roughnessMap.dispose() }
  return set
}

/**
 * set: { map, normalMap, roughnessMap } tiling textures.
 * tile: metres covered by one repeat. blocks: true for masonry.js instances.
 */
export function stoneMaterial(set, {
  tile = 4, tint = '#ffffff', normal = 1, roughness = 1, blocks = false, chip = .07, vertexAo = false,
  dust = .3, dustColor = '#cdb287', macro = .22, lowDust = 0, metalness = 0, moss = 0, detail = null, detailTile = .9, saturation = 1,
  blend = null, patina = false, plain = false, granite = false, marble = 0, wet = 0, greenColor = '#5d6a2f', plots = false,
} = {}) {
  const material = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness })
  const uniforms = {
    sMap: { value: set.map }, sNormal: { value: set.normalMap }, sRough: { value: set.roughnessMap },
    sTile: { value: 1 / tile }, sNormalAmount: { value: normal }, sRoughAmount: { value: roughness },
    sDust: { value: new THREE.Vector3(dust, lowDust, macro) }, sDustColor: { value: new THREE.Color(dustColor) },
    sChip: { value: chip }, sMoss: { value: moss }, sSat: { value: saturation },
    sWet: { value: wet },
    sDetail: { value: detail?.normalMap ?? null }, sDetailTile: { value: 1 / detailTile },
  }
  material.userData.uniforms = uniforms
  const flags = [blocks && '#define STONE_BLOCKS', vertexAo && '#define STONE_VERTEX_AO', detail && '#define STONE_DETAIL', blend && '#define STONE_BLEND', patina && '#define STONE_PATINA', plain && '#define STONE_PLAIN', granite && '#define STONE_GRANITE', wet && '#define STONE_WET', marble && `#define STONE_MARBLE ${marble.toFixed(2)}`].filter(Boolean).join('\n') + '\n'
  if (blend) {
    // Vertex colour green mixes in a second ground (rock under sand), blue lays planted earth on top.
    Object.assign(uniforms, {
      sMap2: { value: blend.set.map }, sNormal2: { value: blend.set.normalMap }, sTile2: { value: 1 / (blend.tile ?? tile) },
      sTint2: { value: new THREE.Color(blend.tint ?? '#ffffff') }, sGreen: { value: new THREE.Color(greenColor) }, sPlots: { value: plots ? 1 : 0 }, // plots: farmed in squares; otherwise a meadow that changes softly
    })
    material.vertexColors = true
  }
  if (vertexAo) material.vertexColors = true
  material.customProgramCacheKey = () => `stone${flags}`
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = flags + shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 sPos, sNor, sSeed;
        #ifdef STONE_BLOCKS
          varying vec3 sLocal, sSize, sAxisN, sAxisX, sAxisY, sAxisZ;
        #endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 sP = vec4(transformed, 1.);
        vec3 sN = objectNormal;
        sSeed = vec3(0.);
        #ifdef USE_INSTANCING
          mat3 sM = mat3(instanceMatrix);
          vec3 sL = vec3(length(sM[0]), length(sM[1]), length(sM[2]));
          sP = instanceMatrix * sP;
          sN = sM * (sN / (sL * sL));
          #ifdef STONE_BLOCKS
            sSeed = fract(sin(instanceMatrix[3].xyz * vec3(12.98, 78.23, 37.71) + instanceMatrix[3].zxy) * 4375.85);
            sLocal = position * sL; sSize = sL * .5; sAxisN = normal;
            mat3 sW = mat3(modelMatrix);
            sAxisX = normalize(sW * sM[0]); sAxisY = normalize(sW * sM[1]); sAxisZ = normalize(sW * sM[2]);
          #endif
        #endif
        sPos = (modelMatrix * sP).xyz;
        sNor = normalize(mat3(modelMatrix) * sN);`)
    shader.fragmentShader = flags + shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 sPos, sNor, sSeed;
        #ifdef STONE_BLOCKS
          varying vec3 sLocal, sSize, sAxisN, sAxisX, sAxisY, sAxisZ;
        #endif
        uniform sampler2D sMap, sNormal, sRough, sDetail;
        uniform float sWet, sTile, sNormalAmount, sRoughAmount, sChip, sMoss, sSat, sDetailTile;
        uniform vec3 sDust, sDustColor;
        #ifdef STONE_BLEND
          uniform sampler2D sMap2, sNormal2; uniform float sTile2; uniform float sPlots; uniform vec3 sTint2, sGreen; float gRock, gField;
        #endif
        ${NOISE}
        vec3 gW, gN, gUvw, gNormal; float gPool = 0., gRough, gVerd, gEdge, gDust, gFar, gNear;
        // Most faces look along one axis, so the pictures for the other two are never read.
        vec4 sTri(sampler2D t, vec3 p) {
          vec4 c = vec4(0.);
          if (gW.x > 0.) c += texture2D(t, p.zy) * gW.x;
          if (gW.y > 0.) c += texture2D(t, p.xz) * gW.y;
          if (gW.z > 0.) c += texture2D(t, p.xy) * gW.z;
          return c;
        }
        vec3 sTriN(sampler2D t, vec3 p, vec3 n, float k) {
          vec3 a = vec3(0.), b = vec3(0.), c = vec3(0.);
          if (gW.x > 0.) a = texture2D(t, p.zy).xyz * 2. - 1.;
          if (gW.y > 0.) b = texture2D(t, p.xz).xyz * 2. - 1.;
          if (gW.z > 0.) c = texture2D(t, p.xy).xyz * 2. - 1.;
          a.xy *= k; b.xy *= k; c.xy *= k;
          return normalize(vec3(0., a.y, a.x) * gW.x + vec3(b.x, 0., b.y) * gW.y + vec3(c.x, c.y, 0.) * gW.z + n);
        }`)
      .replace('#include <map_fragment>', `
        gN = normalize(sNor) * (gl_FrontFacing ? 1. : -1.);
        gFar = length(cameraPosition - sPos);
        float px = max(length(dFdx(sPos)), length(dFdy(sPos)));
        gEdge = 0.; float joint = 1.;
        #ifdef STONE_BLOCKS
          // Rounded, chipped arrises: lean the normal towards whichever neighbouring face is close.
          vec3 room = sSize - abs(sLocal);
          float wear = sChip * (.45 + 1.5 * sNoise(sPos.xz * 1.7 + sPos.y * 2.3 + sSeed.x * 9.)) * (.6 + .8 * sSeed.y);
          vec3 lean = (1. - smoothstep(vec3(0.), vec3(wear), room)) * (1. - abs(sAxisN)) * sign(sLocal);
          float visible = 1. - smoothstep(wear * .8, wear * 3., px);
          gN = normalize(gN + (sAxisX * lean.x + sAxisY * lean.y + sAxisZ * lean.z) * .85 * visible);
          gEdge = max(max(abs(lean.x), abs(lean.y)), abs(lean.z)) * visible;
          // Grime collects where a block meets the ledge below and in the vertical joints.
          float low = 1. - smoothstep(0., .38, sLocal.y + sSize.y);
          float sideGap = 1. - smoothstep(0., .10, sSize.x - abs(sLocal.x));
          sideGap *= 1. - .85 * abs(sAxisN.x); // a corner stone's end is an outside face, not a joint
          joint = 1. - (1. - abs(sAxisN.y)) * max(low * .48, sideGap * .55 * (1. - smoothstep(.1, .5, px)));
          joint *= 1. - sAxisN.y * (1. - smoothstep(0., .9, sLocal.z + sSize.z - 0.)) * 0.;
        #endif
        gW = pow(abs(gN), vec3(5.)); gW = max(gW / (gW.x + gW.y + gW.z) - .015, 0.); gW /= gW.x + gW.y + gW.z;
        gUvw = sPos * sTile + sSeed * 7.;
        vec3 alb = sTri(sMap, gUvw).rgb;
        float rgh = sTri(sRough, gUvw).g;
        #if !defined(STONE_BLOCKS) && !defined(STONE_PLAIN)
          vec3 uvB = gUvw.zyx * .37 + vec3(3.1, 7.7, 1.3);
          float swap = smoothstep(.36, .64, sFbm(sPos.xz * sTile * .55 + sPos.y * sTile * .4));
          alb = mix(alb, sTri(sMap, uvB).rgb, swap * .6);
        #endif
        // From a few metres away the scan runs out of pixels, so a finer copy of it takes over.
        gNear = 1. - smoothstep(7., 24., gFar);
        if (gNear > 0.) {
          float grit = sTri(sMap, gUvw * 5.3 + .37).g / max(textureLod(sMap, vec2(.5), 20.).g, .05);
          alb *= mix(1., clamp(grit, .45, 1.6), gNear * .62);
        }
        alb = mix(vec3(dot(alb, vec3(.2126, .7152, .0722))), alb, sSat);
        #ifdef STONE_MARBLE
          // Polished white marble: soft clouds and a few thin grey-gold veins, shifted from block to block.
          vec2 mp = (gW.x > .5 ? sPos.zy : gW.y > .5 ? sPos.xz : sPos.xy) + sSeed.xy * 23.;
          float warp = sFbm(mp * .42), vein = 1. - abs(sFbm(mp * .27 + warp * 2.6) * 2. - 1.), fine = 1. - abs(sFbm(mp * .8 + warp * 3.4 + 5.) * 2. - 1.);
          vec3 white = mix(vec3(.80, .77, .71), vec3(.71, .68, .63), smoothstep(.35, .7, warp));
          white = mix(white, vec3(.44, .40, .35), .34 * smoothstep(.90, 1., vein) + .22 * smoothstep(.93, 1., fine) * (1. - smoothstep(.01, .06, px)));
          alb = mix(alb, white, STONE_MARBLE); rgh = mix(rgh, .5, STONE_MARBLE);
        #endif
        float big = sFbm(sPos.xz * .045 + sPos.y * .061), mid = sFbm(sPos.xy * .31 + sPos.z * .27);
        alb *= 1. + (big - .5) * sDust.z * 2.2 + (mid - .5) * sDust.z * 1.3;
        #ifdef STONE_BLOCKS
          alb *= mix(vec3(.80, .77, .72), vec3(1.13, 1.11, 1.07), sSeed.z);
          alb = mix(alb, alb * vec3(1.06, .95, .82), step(.8, sSeed.x) * .8);
          // Rain streaks and dark patina run down the courses.
          float streak = sFbm(vec2(dot(sPos, sAxisX) * .5, sPos.y * .04));
          alb *= 1. - .30 * smoothstep(.52, .78, streak);
          alb *= 1. + gEdge * .20;
        #endif
        alb *= joint;
        #ifdef STONE_BLEND
          vec3 alb2 = mix(sTri(sMap2, sPos * sTile2).rgb, sTri(sMap2, sPos.zyx * sTile2 * .41 + 2.7).rgb, .4) * sTint2;
          gRock = smoothstep(.32, .68, vColor.g + (mid - .5) * .8 + (dot(alb2, vec3(.33)) - .45) * .35);
          alb = mix(alb, alb2 * (.75 + .5 * big), gRock) ;
          gField = smoothstep(.3, .7, vColor.b + (sFbm(sPos.xz * .12) - .5) * .7);
          vec3 field = sGreen * (.45 + 1.1 * sFbm(sPos.xz * vec2(.9, .23))) * mix(vec3(1.25, 1.02, .7), vec3(.8, 1.05, .75), mix(smoothstep(.3, .7, big), step(.5, sHash(floor(sPos.xz / vec2(46., 31.)))), sPlots));
          alb = mix(alb, field, gField * .9);
        #endif
        #ifdef STONE_GRANITE
          // Aswan granite: pink feldspar, grey quartz and black mica, settling to one tone far away.
          vec2 sp = gW.x > .5 ? sPos.zy : gW.y > .5 ? sPos.xz : sPos.xy;
          vec3 grain = mix(vec3(.45, .29, .24), vec3(.62, .48, .42), smoothstep(.25, .75, sNoise(sp * 58. + 5.)));
          grain = mix(grain, vec3(.50, .47, .45), .8 * smoothstep(.5, .75, sNoise(sp * 83. + 31.)));
          grain = mix(grain, vec3(.09, .08, .08), .85 * smoothstep(.62, .8, sNoise(sp * 97. + 9.)));
          alb = mix(grain, vec3(.42, .35, .325), smoothstep(.005, .020, px)) * (1. + (big - .5) * sDust.z * 2. + (mid - .5) * .35) * (.86 + .28 * sNoise(sp * 9.));
        #endif
        gDust = clamp(smoothstep(.55, .95, gN.y) * sDust.x * (.45 + mid) + sDust.y * (1. - smoothstep(0., 7., sPos.y + big * 4.)), 0., .92);
        alb = mix(alb, sDustColor * (.82 + .36 * mid), gDust);
        float green = sMoss * smoothstep(.45, .7, mid * .6 + big * .4 + gN.y * .16) ;
        alb = mix(alb, vec3(.075, .095, .032) * (.6 + mid), green);
        gVerd = 0.;
        #ifdef STONE_PATINA
          // Weathered bronze: rain draws verdigris down from every ledge and into every hollow.
          float run = sFbm(vec2(sPos.x + sPos.z * .6, sPos.y * .10) * 1.6), spots = sFbm(sPos.xy * 1.9 + sPos.z * 1.5);
          float speck = sFbm(sPos.xy * 7. + sPos.z * 6.);
          gVerd = smoothstep(.40, .74, (1. - vColor.r) * .75 + run * .42 + spots * .34 + (speck - .5) * .34 + gN.y * .10 - .10);
          vec3 verd = mix(vec3(.07, .14, .115), vec3(.24, .36, .29), spots * .6 + speck * .4) * (.75 + .6 * dot(alb, vec3(.33)));
          alb = mix(alb * mix(.55, 1.25, run), verd / max(diffuse, vec3(.05)), gVerd * .88);
        #endif
        #ifdef STONE_WET
          // After rain: soaked and darker all over, with standing water in the low places.
          float level = gN.y * smoothstep(.8, .97, gN.y);
          gPool = level * smoothstep(1. - sWet, 1.06 - sWet, sFbm(sPos.xz * .11 + 3.) * .72 + sFbm(sPos.xz * .63) * .28 + .12 - gEdge * .2) ;
          #ifdef STONE_BLEND
            gPool *= 1. - gField * .8;
          #endif
          alb *= mix(vec3(.80), vec3(.42, .40, .38), gPool);
        #endif
        diffuseColor.rgb *= alb;`)
      .replace('#include <color_fragment>', `
        #if defined(USE_COLOR) && !defined(STONE_VERTEX_AO) && !defined(STONE_BLEND)
          diffuseColor.rgb *= vColor.rgb;
        #endif
        #ifdef STONE_VERTEX_AO
          float vAo = vColor.r;
          #ifdef STONE_GRANITE
            vAo = mix(.4, 1., vAo); // polished stone picks up light from the pavement even in its hollows
            diffuseColor.rgb *= mix(vec3(.62), vec3(1.), smoothstep(.4, .9, vAo));
          #else
            diffuseColor.rgb *= mix(vec3(.50, .42, .36), vec3(1.), smoothstep(.0, .85, vAo));
          #endif
        #endif`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = clamp(mix(rgh * sRoughAmount, .96, max(max(gDust, green), gVerd * .9)), .05, 1.);
        #ifdef STONE_WET
          roughnessFactor = mix(roughnessFactor * .82, .045, gPool);
        #endif`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1. - gVerd * .95) * (1. - gDust);')
      .replace('#include <normal_fragment_maps>', `
        float nk = sNormalAmount * (1. - gDust * .7) * (1. - gPool * .97);
        gNormal = sTriN(sNormal, gUvw, gN, nk);
        if (gNear > 0.) gNormal = sTriN(sNormal, gUvw * 5.3 + .37, gNormal, nk * .75 * gNear);
        #ifdef STONE_BLEND
          gNormal = normalize(mix(gNormal, sTriN(sNormal2, sPos * sTile2, gN, sNormalAmount), gRock));
        #endif
        #ifdef STONE_DETAIL
          if (gFar < 60.) gNormal = sTriN(sDetail, sPos * sDetailTile, gNormal, nk * .7 * (1. - smoothstep(25., 60., gFar)));
        #endif
        normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);`)
      .replace('#include <aomap_fragment>', `
        #ifdef STONE_VERTEX_AO
          reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo;
        #endif
        #ifdef STONE_BLOCKS
          reflectedLight.indirectDiffuse *= joint; reflectedLight.indirectSpecular *= joint;
        #endif
        #include <aomap_fragment>`)
  }
  return material
}

export { NOISE as STONE_NOISE }
