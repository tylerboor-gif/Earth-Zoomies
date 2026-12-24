import * as THREE from 'three';

// Materials for assets/flyer.glb (built by tools/flyer/build.py). Panels, seams
// and wear on the suit are painted in the shader, so they stay sharp at any
// distance; the folds come from a simulated drape baked into its normal map.
//   _paint:   position on the unposed body (xyz) and arm weight (w)
//   _limb:    sleeve coordinates: across, minus the distance down it, depth
//   _leather: leather coordinates (xyz) and distance past the wrist (w)
//   _strand:  along the lock, random, height off the scalp, looseness

const palette = {
  navy: '#262e3d', slate: '#4b5866', orange: '#9a421b', cream: '#cdbf9f', dark: '#12161f', hide: '#4a2c1a',
};
const linear = name => new THREE.Color(palette[name]);

const noiseChunk = `
  float flyHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float flyNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(flyHash(i), flyHash(i + vec3(1,0,0)), f.x), mix(flyHash(i + vec3(0,1,0)), flyHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(flyHash(i + vec3(0,0,1)), flyHash(i + vec3(1,0,1)), f.x), mix(flyHash(i + vec3(0,1,1)), flyHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

// Tilts a normal by a height in metres, so painted seams and grain catch light.
const reliefChunk = `
  vec3 flyRelief(vec3 n, float height) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1);
    vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
    return normalize(abs(det) * n - slope);
  }
  float flyVisible(float period) { return 1.0 - smoothstep(0.22, 0.6, length(fwidth(vViewPosition)) / period); }`;

/**
 * Adds stages to a built-in material: color, roughness, normal, ambient
 * (after lighting) and direct, which replaces the response to each light.
 */
function patchMaterial(material, key, uniforms, { vertexHead = '', vertexBody = '', fragmentHead = '', color = '', surface = '', normal = '', ambient = '', direct = '' }) {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBody}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_pars_begin>', `${reliefChunk}\n${fragmentHead}\n#include <lights_pars_begin>`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${direct && `
        void RE_Direct_Flyer(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal,
          const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
          ${direct}
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Flyer`}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${surface}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${ambient}`);
  };
  return material;
}

const standardLight = 'RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);';

// --- Suit ------------------------------------------------------------------

const suitHead = `
  varying vec4 vPaint;
  varying vec4 vLimb;
  uniform float flyerWear;
  uniform vec3 cNavy, cSlate, cOrange, cCream, cDark;
  float suitHeight, suitShade, suitTorn, suitGloss;
  ${noiseChunk}
  float flyFill(float d) { float w = max(fwidth(d), 0.0004); return 1.0 - smoothstep(-w, w, d); }
  float flyLine(float d, float halfWidth) { return flyFill(abs(d) - halfWidth); }
  float flyRidge(float d, float width) { return exp(-d * d / (width * width)); }`;

const suitColor = `
  vec3 bp = vPaint.xyz;
  vec3 ap = vLimb.xyz;
  float ax = abs(bp.x);
  float sleeve = smoothstep(0.35, 0.65, vPaint.w);
  bool onArm = vPaint.w > 0.5;
  bool front = bp.z > 0.0;
  suitShade = texture2D(normalMap, vNormalMapUv).b;
  suitHeight = 0.0;
  suitGloss = 0.0;
  vec3 suit = cNavy;
  float seam = 0.0;

  // Stretch panel down the flank and the outside of the leg.
  float legX = 0.114 + max(0.0, 0.978 - bp.y) * 0.090;
  float legZ = -0.006 + 0.036 * smoothstep(0.98, 0.52, bp.y);
  float flank = onArm ? 1.0 : bp.y > 0.98
    ? abs(bp.z - 0.004) - (0.020 + 0.034 * smoothstep(1.02, 1.32, bp.y))
    : max(abs(bp.z - legZ) - mix(0.030, 0.020, smoothstep(0.55, 0.98, bp.y)), legX + 0.020 - ax);
  float panel = flyFill(flank) * step(bp.y, 1.44);
  suit = mix(suit, cSlate, panel);
  seam = max(seam, flyLine(flank, 0.0012) * step(bp.y, 1.36));
  suitHeight -= 0.0007 * panel;

  // Yoke over the chest, shoulders and sleeve caps, with a corded edge.
  float hem = front ? 1.322 + 0.56 * ax : 1.352 + 0.36 * ax;
  float yoke = mix(hem - bp.y, -0.112 - ap.y - 0.16 * ap.x, sleeve);
  float yokeFill = flyFill(yoke);
  suit = mix(suit, cOrange, yokeFill);
  suitHeight += 0.0009 * yokeFill;
  float cord = flyLine(yoke, 0.0026);
  suitHeight += 0.0022 * flyRidge(yoke, 0.0026);
  float run = onArm ? atan(ap.z, ap.x) * 0.052 : ax;
  float threads = step(0.38, fract(run * 260.0));
  float stitch = flyLine(yoke + 0.0072, 0.00055) * threads + flyLine(yoke + 0.0100, 0.00055) * threads;

  // Elbow and knee patches, quilted.
  vec2 pad = onArm ? vec2(ap.x, ap.y + 0.267) * vec2(1.0, 0.82) : vec2(ax - 0.156, bp.y - 0.540) * vec2(1.0, 0.80);
  float patchEdge = length(pad) - 0.047 + (onArm ? step(0.0, ap.z) : step(bp.z, 0.03));
  float patchFill = flyFill(patchEdge);
  suit = mix(suit, cDark * 1.7, patchFill * 0.85);
  float quilt = max(flyRidge(fract((pad.x + pad.y) * 58.0) - 0.5, 0.10), flyRidge(fract((pad.x - pad.y) * 58.0) - 0.5, 0.10));
  suitHeight += patchFill * (0.0014 - 0.0012 * quilt);
  stitch = max(stitch, flyLine(patchEdge + 0.0035, 0.0005) * step(0.4, fract(atan(pad.y, pad.x) * 13.0)));

  // Raised seams: center back, thighs, inner sleeve.
  if (!onArm && !front && bp.y > 1.03) seam = max(seam, flyLine(bp.x, 0.0010));
  if (!onArm && front && bp.y < 1.30 && bp.y > 1.04) seam = max(seam, flyLine(ax - 0.086 - 0.22 * (bp.y - 1.05), 0.0010));
  if (onArm) seam = max(seam, flyLine(ap.x + 0.012, 0.0010) * step(ap.z, 0.0));
  suitHeight -= 0.0012 * seam;

  // Ribbed collar.
  float collar = onArm ? 1.0 : max(1.528 - (bp.y + 0.62 * (bp.z - 0.014)), length(bp.xz - vec2(0.0, 0.012)) - 0.088);
  float collarFill = flyFill(collar);
  suit = mix(suit, cNavy * 0.8, collarFill);
  suitHeight += collarFill * (0.0008 + 0.0006 * sin(atan(bp.x, bp.z - 0.01) * 95.0));

  // Chest badge: a ringed planet, matching the game's logo. A heavy sewn patch.
  if (!onArm && front) {
    vec2 e = vec2(bp.x, bp.y - 1.402);
    float disc = length(e) - 0.0370;
    float discFill = flyFill(disc);
    suitHeight = mix(suitHeight, 0.0022 + 0.0010 * flyRidge(disc + 0.0022, 0.0018), discFill);
    seam *= 1.0 - discFill; cord *= 1.0 - discFill; stitch *= 1.0 - discFill;
    suit = mix(suit, cCream * 0.9, discFill);
    suit = mix(suit, cNavy * 0.8, flyFill(disc + 0.0040));
    vec2 r = mat2(0.87, 0.49, -0.49, 0.87) * e;
    float planet = length(e) - 0.0165;
    float planetFill = flyFill(planet);
    float orbit = abs(length(r * vec2(1.0, 2.9)) - 0.0290) - 0.0030;
    float orbitFill = flyFill(orbit) * (1.0 - planetFill * step(0.0, r.y));
    suit = mix(suit, cCream, planetFill);
    suit = mix(suit, cOrange * 1.1, orbitFill);
    suitHeight += 0.0008 * max(planetFill, orbitFill);
  }
  // Threads merge into the cloth with distance instead of sparkling.
  stitch *= flyVisible(0.0060);
  suit = mix(suit, cCream * 0.75, max(cord * 0.9, stitch * 0.85));
  suitHeight += 0.0004 * stitch;

  // Cloth is never one flat color: uneven dye, and paler where folds rub.
  vec3 wp = onArm ? ap + 3.0 : bp;
  float dye = flyNoise(wp * 9.0) * 0.55 + flyNoise(wp * 31.0) * 0.30 + flyNoise(wp * 140.0) * 0.15;
  suit *= 0.80 + 0.40 * dye;
  suit = mix(suit, suit * 1.25 + 0.012, 0.6 * smoothstep(0.80, 1.0, suitShade) * smoothstep(0.42, 0.72, dye));
  suit *= mix(0.55, 1.0, smoothstep(0.25, 0.85, suitShade)) * (1.0 - 0.45 * seam);

  // Twill weave, faded out before it can shimmer.
  float girth = onArm ? atan(ap.z, ap.x) * 0.048 : abs(bp.x) + bp.z;
  float twillFade = flyVisible(0.0022);
  float twill = sin((girth + wp.y) * 2850.0) * (0.75 + 0.25 * sin((girth - wp.y) * 2850.0));
  suitHeight += 0.00016 * twill * twillFade * (1.0 - patchFill);
  suit *= 1.0 + 0.10 * twill * twillFade;

  // Wear: grime first, then ragged tears.
  suitTorn = 0.0;
  if (flyerWear > 0.002) {
    float grime = flyNoise(wp * 13.0) * 0.6 + flyNoise(wp * 37.0) * 0.4;
    suit = mix(suit, vec3(0.105, 0.078, 0.050), clamp(flyerWear * 1.15, 0.0, 0.72) * smoothstep(0.70 - flyerWear * 0.42, 0.92, grime + 0.12));
    // Cloth only tears after real punishment, in a few clear rips rather than flecks.
    float ripped = smoothstep(0.28, 1.0, flyerWear) * (1.0 - collarFill);
    float slashes = flyNoise(vec3(wp.x * 13.0 + wp.y * 8.0, wp.y * 19.0 - wp.x * 11.0, wp.z * 8.0) + 7.3) + 0.05 * flyNoise(wp * 70.0);
    float rip = slashes - (1.03 - ripped * 0.23);
    float ripEdge = max(fwidth(rip), 0.004);
    suitTorn = smoothstep(-ripEdge, ripEdge, rip) * step(0.0001, ripped);
    float fray = smoothstep(-0.030, 0.0, rip) * (1.0 - suitTorn) * smoothstep(0.0, 0.2, ripped);
    suit = mix(suit, suit * 1.7 + 0.02, fray * 0.6);
    suit = mix(suit, vec3(0.50, 0.27, 0.18), suitTorn);
    suitHeight += 0.0012 * fray - 0.0025 * suitTorn;
  }
  diffuseColor.rgb = suit;`;

function suitMaterial(source, wear) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: .82, metalness: 0, normalMap: source.normalMap, normalScale: new THREE.Vector2(1.15, 1.15),
    sheen: .55, sheenRoughness: .55, sheenColor: new THREE.Color('#5a6272'), specularIntensity: .55,
  });
  material.name = 'Flyer.suit';
  const uniforms = { flyerWear: wear };
  for (const name of ['navy', 'slate', 'orange', 'cream', 'dark']) uniforms[`c${name[0].toUpperCase()}${name.slice(1)}`] = { value: linear(name) };
  return patchMaterial(material, 'flyer-suit', uniforms, {
    vertexHead: 'attribute vec4 _paint;\nattribute vec4 _limb;\nvarying vec4 vPaint;\nvarying vec4 vLimb;',
    vertexBody: 'vPaint = _paint;\nvLimb = _limb;',
    fragmentHead: suitHead,
    color: suitColor,
    surface: 'roughnessFactor = mix(roughnessFactor, 0.95, suitTorn);',
    // Red and green hold the folds; blue holds their occlusion.
    normal: `
      vec2 fold = (texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0) * normalScale;
      normal = normalize(tbn * vec3(fold, sqrt(max(0.05, 1.0 - dot(fold, fold)))));
      normal = flyRelief(normal, suitHeight);`,
    ambient: `
      float suitAmbient = smoothstep(0.0, 1.0, suitShade);
      reflectedLight.indirectDiffuse *= suitAmbient * 0.85;
      reflectedLight.indirectSpecular *= suitAmbient * 0.7;
      reflectedLight.directDiffuse *= mix(0.72, 1.0, suitAmbient);`,
  });
}

// --- Skin, eyes and hair -------------------------------------------------------

function skinMaterial(source) {
  const material = new THREE.MeshPhysicalMaterial({ map: source.map, roughness: .50, vertexColors: true, specularIntensity: .85 });
  material.name = 'Flyer.skin';
  material.color.setRGB(.98, .86, .80);
  return patchMaterial(material, 'flyer-skin', {}, {
    vertexHead: 'varying vec3 vFlesh;',
    vertexBody: 'vFlesh = position;',
    fragmentHead: `varying vec3 vFlesh;\n${noiseChunk}`,
    // The photographed lips and gums are redder than daylight makes them.
    color: `
      float flush = smoothstep(2.2, 5.0, diffuseColor.r / max(diffuseColor.g, 0.004));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 1.05, 0.95) * diffuseColor.rgb, flush);`,
    surface: `
      float pores = flyNoise(vFlesh * 900.0) * 0.6 + flyNoise(vFlesh * 1900.0) * 0.4;
      roughnessFactor *= 0.82 + 0.36 * flyNoise(vFlesh * 60.0);`,
    normal: 'normal = flyRelief(normal, pores * 0.00007 * flyVisible(0.0026));',
    // Light bleeds past the shadow edge under the skin, red the farthest.
    direct: `
      ${standardLight}
      float facing = dot(geometryNormal, directLight.direction);
      vec3 reach = vec3(0.36, 0.17, 0.11);
      vec3 soft = saturate((vec3(facing) + reach) / (1.0 + reach));
      reflectedLight.directDiffuse += max(soft * soft - saturate(facing) * soft, 0.0) * directLight.color * BRDF_Lambert(material.diffuseContribution) * 1.1;`,
    ambient: 'reflectedLight.indirectDiffuse *= vec3(0.98, 0.86, 0.80);',
  });
}

function eyeMaterial(source) {
  const material = new THREE.MeshPhysicalMaterial({ map: source.map, roughness: .28, clearcoat: 1, clearcoatRoughness: .03 });
  material.name = 'Flyer.eyes';
  material.color.setRGB(.80, .78, .76);
  // The upper lid shades the eyeball.
  return patchMaterial(material, 'flyer-eyes', {}, {
    vertexHead: 'varying float vLid;',
    vertexBody: 'vLid = normal.y;',
    fragmentHead: 'varying float vLid;',
    color: 'diffuseColor.rgb *= mix(1.0, 0.30, smoothstep(0.02, 0.45, vLid));',
  });
}

function hairMaterial(source, breeze, soft = false) {
  const material = new THREE.MeshPhysicalMaterial({
    map: source.map, roughness: .6, side: THREE.DoubleSide, specularIntensity: .4,
    // Solid locks first; `soft` then draws only their fine edges, blended.
    ...(soft ? { transparent: true, depthWrite: false, forceSinglePass: true, alphaTest: .02 } : { alphaTest: .6 }),
  });
  material.name = 'Flyer.hair';
  source.map.colorSpace = THREE.NoColorSpace;
  return patchMaterial(material, soft ? 'flyer-wisps' : 'flyer-hair', breeze, {
    vertexHead: 'attribute vec4 _strand;\nattribute vec3 _along;\nvarying vec4 vStrand;\nvarying vec3 vAlong;\nuniform float hairWind;\nuniform float hairTime;',
    vertexBody: `vStrand = _strand;
      vec3 along = _along;
      #ifdef USE_SKINNING
        along = (bindMatrixInverse * skinMatrix * bindMatrix * vec4(along, 0.0)).xyz;
      #endif
      vAlong = normalMatrix * along;
      float loose = _strand.w * hairWind;
      float quiver = sin(hairTime * 27.0 + position.x * 70.0 + _strand.y * 6.0) * 0.35 + sin(hairTime * 15.0 + position.y * 50.0) * 0.4;
      transformed += loose * (vec3(0.0, -0.010, -0.034) + vec3(0.35, 0.8, 0.35) * quiver * 0.010);`,
    fragmentHead: 'varying vec4 vStrand;\nvarying vec3 vAlong;\nvec3 hairAlong;\nfloat hairShift;',
    color: `
      float tone = diffuseColor.r, buried = diffuseColor.g;
      vec3 hair = mix(vec3(0.024, 0.013, 0.008), vec3(0.185, 0.098, 0.048), clamp(tone * 0.75 + vStrand.y * 0.35 - 0.08 + vStrand.x * 0.14, 0.0, 1.0));
      diffuseColor.rgb = hair * mix(0.35, 1.0, smoothstep(0.0, 0.42, vStrand.x + vStrand.z * 0.25)) * mix(0.55, 1.0, buried);
      // Thin locks keep their weight as the texture shrinks.
      diffuseColor.a *= 1.0 + ${soft ? "-0.45" : "0.35"} * smoothstep(0.004, 0.03, length(fwidth(vMapUv)));
      hairAlong = normalize(vAlong);
      hairShift = (tone - 0.5) * 0.22;`,
    // Two highlights along the strand: a pale one, and a warm one that has been through the hair.
    direct: `
      float along = dot(hairAlong, directLight.direction);
      float across = sqrt(max(0.0, 1.0 - along * along));
      float facing = dot(geometryNormal, directLight.direction);
      float lit = saturate(facing * 0.65 + 0.35);
      vec3 halfway = normalize(directLight.direction + geometryViewDir);
      float a = dot(normalize(hairAlong + geometryNormal * (hairShift - 0.10)), halfway);
      float b = dot(normalize(hairAlong + geometryNormal * (hairShift + 0.16)), halfway);
      float pale = pow(sqrt(max(0.0, 1.0 - a * a)), 130.0), warm = pow(sqrt(max(0.0, 1.0 - b * b)), 26.0);
      float open = saturate(facing * 1.6 + 0.35);
      reflectedLight.directDiffuse += directLight.color * lit * across * BRDF_Lambert(material.diffuseContribution);
      reflectedLight.directSpecular += directLight.color * open * (pale * vec3(0.042) + warm * material.diffuseContribution * 0.55);`,
    // Locks are shaded as one mass, whichever way each card happens to face.
    normal: 'normal = normalize(vNormal);',
    ambient: 'reflectedLight.indirectSpecular *= 0.35;',
  });
}

function coverMaterial(source, name) {
  const material = new THREE.MeshStandardMaterial({ map: source.map, roughness: .85, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.name = name;
  return patchMaterial(material, 'flyer-cover', {}, {
    color: 'diffuseColor.rgb = mix(vec3(0.030, 0.017, 0.011), diffuseColor.rgb, 0.3);\ndiffuseColor.a *= 0.88;',
  });
}

// --- Leather and metal ------------------------------------------------------------

const hideChunk = `
  ${noiseChunk}
  float flyGrain(vec3 p) {
    float cells = abs(flyNoise(p * 620.0) - 0.5) + 0.5 * abs(flyNoise(p * 1300.0) - 0.5);
    float creases = 1.0 - smoothstep(0.0, 0.16, abs(flyNoise(p * vec3(70.0, 110.0, 70.0)) - 0.5));
    return cells * 0.0005 * flyVisible(0.0030) - creases * 0.00035 * flyVisible(0.02);
  }`;

function leatherMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: .52, specularIntensity: .8 });
  material.name = 'Flyer.leather';
  return patchMaterial(material, 'flyer-leather', { cHide: { value: linear('hide') } }, {
    vertexHead: 'attribute vec4 _leather;\nvarying vec4 vLeather;',
    vertexBody: 'vLeather = _leather;',
    fragmentHead: `varying vec4 vLeather;\nuniform vec3 cHide;\n${hideChunk}`,
    color: `
      bool belt = vLeather.w < -1.0;
      float rub = flyNoise(vLeather.xyz * 38.0) * 0.6 + flyNoise(vLeather.xyz * 120.0) * 0.4;
      vec3 hide = cHide * (0.62 + 0.75 * rub);
      float edge = belt ? abs(vLeather.y) - 0.0165 : abs(vLeather.w + 0.020);
      float run = belt ? vLeather.x : atan(vLeather.x - sign(vLeather.x) * 0.53, vLeather.z - 0.2) * 0.04;
      float line = 1.0 - smoothstep(0.0005, 0.0010, abs(edge));
      float thread = line * step(0.35, fract(run * 230.0)) * flyVisible(0.0060);
      hide = mix(hide, vec3(0.42, 0.33, 0.22), thread * 0.8);
      diffuseColor.rgb *= hide;`,
    surface: 'roughnessFactor *= 0.80 + 0.45 * rub;',
    normal: 'normal = flyRelief(normal, flyGrain(vLeather.xyz) + 0.0006 * thread - 0.0008 * line);',
  });
}

function bootMaterial(source) {
  const material = new THREE.MeshPhysicalMaterial({ map: source.map, roughness: .50, specularIntensity: .8 });
  material.name = 'Flyer.boots';
  return patchMaterial(material, 'flyer-boots', {}, {
    vertexHead: 'varying vec3 vHide;',
    vertexBody: 'vHide = position;',
    fragmentHead: `varying vec3 vHide;\n${hideChunk}`,
    color: `
      float scuff = flyNoise(vHide * 24.0) * 0.55 + flyNoise(vHide * 90.0) * 0.45;
      diffuseColor.rgb *= 0.70 + 0.60 * scuff;
      // Road dust on the soles and toes.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.135, 0.095), 0.55 * smoothstep(0.075, 0.0, vHide.y) * smoothstep(0.25, 0.7, scuff));
      float strap = abs(vHide.y - 0.205) - 0.011;
      float strapped = 1.0 - smoothstep(-0.0008, 0.0008, strap);
      diffuseColor.rgb *= mix(1.0, 0.62, strapped);`,
    surface: 'roughnessFactor *= 0.75 + 0.6 * scuff;',
    normal: 'normal = flyRelief(normal, flyGrain(vHide) + 0.0028 * strapped);',
  });
}

// Daylight for reflections and fill: a clear sky, haze at the horizon, a warm
// glow toward the sun and dull ground below.
function makeDaylight(renderer) {
  const generator = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 ray; void main() { ray = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 ray;
      void main() {
        vec3 d = normalize(ray);
        vec3 sky = mix(vec3(0.62, 0.74, 0.88), vec3(0.10, 0.23, 0.52), smoothstep(0.0, 0.75, d.y));
        vec3 ground = mix(vec3(0.20, 0.18, 0.14), vec3(0.09, 0.085, 0.07), smoothstep(0.0, -0.6, d.y));
        vec3 light = mix(ground, sky, smoothstep(-0.03, 0.05, d.y));
        float sun = max(0.0, dot(d, normalize(vec3(-3.0, 5.0, 4.0))));
        light += vec3(1.0, 0.86, 0.66) * (pow(sun, 6.0) * 0.5 + pow(sun, 90.0) * 5.0);
        gl_FragColor = vec4(light, 1.0);
      }`,
  }));
  scene.add(dome);
  const target = generator.fromScene(scene, .02);
  dome.geometry.dispose();
  dome.material.dispose();
  generator.dispose();
  return target;
}

/** Swap in the hero materials on a freshly loaded flyer model. */
export function dressFlyer(root, wear, renderer) {
  const breeze = { hairWind: { value: 0 }, hairTime: { value: 0 } };
  const daylight = makeDaylight(renderer);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const make = {
    'Flyer.suit': source => suitMaterial(source, wear), 'Flyer.skin': skinMaterial, 'Flyer.eyes': eyeMaterial,
    'Flyer.hair': source => hairMaterial(source, breeze), 'Flyer.leather': leatherMaterial, 'Flyer.boots': bootMaterial,
    'Flyer.brows': source => coverMaterial(source, 'Flyer.brows'), 'Flyer.lashes': source => coverMaterial(source, 'Flyer.lashes'),
    'Flyer.metal': () => new THREE.MeshStandardMaterial({ name: 'Flyer.metal', color: '#a39a86', metalness: 1, roughness: .34 }),
  };
  const made = new Map();
  const meshes = [];
  root.traverse(node => {
    if (!node.isMesh) return;
    const source = node.material;
    if (!made.has(source)) {
      const material = make[source.name](source);
      material.envMap = daylight.texture;
      material.envMapIntensity = .55;
      for (const texture of [material.map, material.normalMap]) if (texture) texture.anisotropy = anisotropy;
      made.set(source, material);
    }
    node.material = made.get(source);
    if (node.morphTargetDictionary) meshes.push(node);
  });
  for (const mesh of root.getObjectsByProperty('isSkinnedMesh', true)) {
    if (mesh.material.name !== 'Flyer.hair') continue;
    const wisps = mesh.clone();
    wisps.name = 'Flyer.wisps';
    wisps.material = hairMaterial(mesh.material, breeze, true);
    wisps.material.name = 'Flyer.wisps';
    wisps.material.envMap = daylight.texture;
    wisps.material.envMapIntensity = .55;
    wisps.castShadow = false;
    wisps.renderOrder = 1;
    mesh.parent.add(wisps);
  }
  for (const source of made.keys()) source.dispose();
  return {
    daylight: daylight.texture,
    breeze(time, wind) {
      breeze.hairTime.value = time;
      breeze.hairWind.value = wind;
    },
    /** Set a shape by name: fist, blink, strain or alarm. */
    shape(name, amount) { setShape(meshes, name, amount); },
    dispose() { daylight.dispose(); },
  };
}

export function setShape(meshes, name, amount) {
  for (const mesh of meshes) {
    const index = mesh.morphTargetDictionary[name];
    if (index !== undefined) mesh.morphTargetInfluences[index] = amount;
  }
}

export { linear, noiseChunk, patchMaterial, standardLight };
