import * as THREE from 'three';

// Materials for assets/flyer.glb. The suit is painted in the shader from the
// sculpt coordinates baked by tools/build-flyer.py, so seams stay sharp at any
// distance and wear can tear through the fabric.
//   _paint: body-space position (xyz) and arm weight (w)
//   _limb:  arm-space position (xyz) and baked occlusion (w)

const palette = {
  navy: '#1c2f55', slate: '#3a608f', orange: '#d94a14', cream: '#efe2c4', dark: '#141a26',
};
const linear = name => new THREE.Color(palette[name]);

function patchMaterial(material, key, uniforms, { vertexHead = '', vertexBody = '', fragmentHead = '', color = '', surface = '', glow = '' }) {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBody}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fragmentHead}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${surface}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  return material;
}

const noiseChunk = `
  float flyHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float flyNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(flyHash(i), flyHash(i + vec3(1,0,0)), f.x), mix(flyHash(i + vec3(0,1,0)), flyHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(flyHash(i + vec3(0,0,1)), flyHash(i + vec3(1,0,1)), f.x), mix(flyHash(i + vec3(0,1,1)), flyHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

// A cool edge light keeps the silhouette readable against dark ground.
const rimChunk = strength => `
  float flyRim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.2);
  totalEmissiveRadiance += vec3(0.42, 0.62, 0.86) * flyRim * ${strength};`;

const suitHead = `
  varying vec4 vPaint;
  varying vec4 vLimb;
  uniform float flyerWear;
  uniform vec3 cNavy, cSlate, cOrange, cCream, cDark;
  ${noiseChunk}
  float flyFill(float d) { float w = max(fwidth(d), 0.0004); return 1.0 - smoothstep(-w, w, d); }
  float flyLine(float d, float halfWidth) { return flyFill(abs(d) - halfWidth); }`;

const suitColor = `
  vec3 bp = vPaint.xyz;
  vec3 ap = vLimb.xyz;
  float ax = abs(bp.x);
  bool onArm = vPaint.w > 0.5;
  bool front = bp.z > 0.0;
  vec3 suit = cNavy;
  float seam = 0.0;
  float gloss = 0.0;

  // Racing panel from the armpit to the boot.
  float flank = onArm ? 1.0 : bp.y > 0.95
    ? abs(bp.z + 0.004) - (0.030 + 0.020 * smoothstep(1.12, 1.30, bp.y) + 0.010 * smoothstep(1.08, 0.97, bp.y))
    : max(abs(bp.z + 0.004) - mix(0.018, 0.040, smoothstep(0.38, 0.95, bp.y)), 0.112 - ax);
  suit = mix(suit, cSlate, flyFill(flank) * step(bp.y, 1.40));
  seam = max(seam, flyLine(flank, 0.0016) * step(bp.y, 1.33));

  // Muscle-following seams on the thighs and abdomen.
  if (!onArm && front && bp.y < 1.24 && bp.y > 1.05) seam = max(seam, 0.55 * flyLine(ax - 0.070 - 0.25 * (bp.y - 1.05), 0.0011));
  if (!onArm && bp.y < 0.90 && bp.y > 0.56) seam = max(seam, 0.6 * flyLine(bp.y - 0.585 - 1.1 * abs(ax - 0.109) * (front ? 1.0 : 0.3), 0.0012));

  // Yoke across the chest, shoulders and sleeve caps.
  float hem = front ? 1.312 + 0.72 * ax : 1.330 + 0.42 * ax;
  float yoke = onArm ? -0.118 - ap.y - 0.22 * ap.x : hem - bp.y;
  suit = mix(suit, cOrange, flyFill(yoke));
  float piping = flyLine(yoke, 0.0052);
  float stitch = flyLine(abs(yoke) - 0.0098, 0.0009) * step(0.42, fract((onArm ? atan(ap.z, ap.x) * 0.05 : ax) * 105.0));

  // Elbow and knee ribs.
  float knee = onArm ? 1.0 : max(abs(bp.y - 0.507) - 0.042, 0.004 - bp.z);
  float elbow = onArm ? max(abs(ap.y + 0.272) - 0.034, ap.z + 0.004) : 1.0;
  float ribs = max(flyFill(knee), flyFill(elbow));
  suit = mix(suit, cDark * 1.5, ribs * 0.75);
  seam = max(seam, ribs * smoothstep(0.15, 0.6, sin((onArm ? ap.y : bp.y) * 560.0)) * 0.5);

  // Belt.
  float belt = onArm ? 1.0 : abs(bp.y - 1.012 + 0.022 * smoothstep(0.02, 0.12, bp.z) * (1.0 - ax * 5.0)) - 0.0185;
  suit = mix(suit, cDark, flyFill(belt));
  piping = max(piping, flyLine(belt, 0.0024));
  if (!onArm && front) {
    vec2 b = vec2(bp.x, bp.y - 0.994);
    float buckle = max(abs(b.x) * 0.92 + abs(b.y) * 0.45 - 0.026, abs(b.y) - 0.021);
    suit = mix(suit, cCream, flyFill(buckle));
    suit = mix(suit, cOrange, flyFill(buckle + 0.007));
    gloss = max(gloss, flyFill(buckle));
  }

  // Boots and gauntlets.
  float boot = onArm ? 1.0 : bp.y - 0.354;
  float glove = onArm ? ap.y + 0.366 : 1.0;
  float trim = min(boot, glove);
  suit = mix(suit, cOrange * 0.94, flyFill(trim));
  piping = max(piping, max(flyFill(abs(boot + 0.006) - 0.010), flyFill(abs(glove + 0.010) - 0.008)));
  gloss = max(gloss, flyFill(trim) * 0.7);
  if (!onArm && bp.y < 0.34) {
    seam = max(seam, 0.8 * flyLine(bp.z - 0.052 - 0.35 * (bp.y - 0.05), 0.0015) * step(bp.y, 0.13));
    seam = max(seam, 0.7 * flyLine(bp.y - 0.118 - 0.18 * bp.z, 0.0014));
    suit = mix(suit, cCream * 0.92, flyFill(bp.y - 0.027));
    seam = max(seam, flyLine(bp.y - 0.028, 0.0014));
  }

  // Chest badge: a ringed planet, matching the game's logo.
  if (!onArm && front) {
    vec2 e = vec2(bp.x, bp.y - 1.372);
    float disc = length(e) - 0.0415;
    suit = mix(suit, cCream, flyFill(disc));
    suit = mix(suit, cNavy, flyFill(disc + 0.0045));
    piping *= 1.0 - flyFill(disc);
    stitch *= 1.0 - flyFill(disc - 0.004);
    vec2 r = mat2(0.87, 0.49, -0.49, 0.87) * e;
    float planet = length(e) - 0.0185;
    suit = mix(suit, cCream, flyFill(planet));
    float orbit = abs(length(r * vec2(1.0, 2.9)) - 0.0325) - 0.0036;
    float hidden = flyFill(planet) * step(0.0, r.y);
    suit = mix(suit, cOrange, flyFill(orbit) * (1.0 - hidden));
  }
  suit = mix(suit, cCream, max(piping, stitch * 0.8));
  suit *= 1.0 - 0.58 * seam;

  // Hand-sewn patch on the left thigh.
  if (!onArm) {
    vec2 q = mat2(0.96, -0.28, 0.28, 0.96) * vec2(bp.x - 0.118, bp.y - 0.735);
    float patchEdge = max(abs(q.x) - 0.030, abs(q.y) - 0.026) + (front ? 0.0 : 1.0);
    suit = mix(suit, cSlate * 1.25, flyFill(patchEdge));
    suit = mix(suit, cCream, flyLine(patchEdge + 0.004, 0.001) * step(0.45, fract((q.x + q.y) * 130.0)));
  }

  // Knit, fading out before it can shimmer.
  vec2 knit = (onArm ? vec2(atan(ap.z, ap.x) * 0.045, ap.y) : vec2(atan(bp.x, bp.z) * 0.12, bp.y)) * 820.0;
  float knitFade = 1.0 - smoothstep(0.5, 1.8, max(fwidth(knit.y), 0.0));
  suit *= 1.0 + 0.16 * knitFade * sin(knit.x + sin(knit.y) * 1.2) * sin(knit.y);

  // Wear: scuffs and grime first, then ragged tears.
  float torn = 0.0;
  if (flyerWear > 0.002) {
    vec3 wp = onArm ? ap * vec3(1.0, 1.0, 1.0) + 3.0 : bp;
    float grime = flyNoise(wp * 13.0) * 0.6 + flyNoise(wp * 37.0) * 0.4;
    suit = mix(suit, vec3(0.105, 0.078, 0.050), clamp(flyerWear * 1.15, 0.0, 0.72) * smoothstep(0.70 - flyerWear * 0.42, 0.92, grime + 0.12));
    float slashes = flyNoise(vec3(wp.x * 15.0 + wp.y * 9.0, wp.y * 24.0 - wp.x * 13.0, wp.z * 9.0) + 7.3) + 0.12 * flyNoise(wp * 190.0);
    float edge = 1.03 - flyerWear * 0.24;
    torn = smoothstep(edge, edge + 0.018, slashes) * step(0.05, flyerWear);
    float fray = smoothstep(edge - 0.035, edge, slashes) * (1.0 - torn) * step(0.05, flyerWear);
    suit = mix(suit, cCream * 0.62, fray * 0.8);
    suit = mix(suit, vec3(0.56, 0.31, 0.20), torn);
  }
  diffuseColor.rgb = suit * mix(0.42, 1.0, smoothstep(0.05, 0.88, vLimb.w));`;

function suitMaterial(wear) {
  const material = new THREE.MeshStandardMaterial({ roughness: .74, metalness: 0 });
  material.name = 'Flyer.suit';
  const uniforms = { flyerWear: wear };
  for (const name of Object.keys(palette)) uniforms[`c${name[0].toUpperCase()}${name.slice(1)}`] = { value: linear(name) };
  return patchMaterial(material, 'flyer-suit', uniforms, {
    vertexHead: 'attribute vec4 _paint;\nattribute vec4 _limb;\nvarying vec4 vPaint;\nvarying vec4 vLimb;',
    vertexBody: 'vPaint = _paint;\nvLimb = _limb;',
    fragmentHead: suitHead,
    color: suitColor,
    surface: 'roughnessFactor = mix(roughnessFactor, 0.40, gloss); roughnessFactor = mix(roughnessFactor, 0.95, torn);',
    glow: rimChunk('0.30'),
  });
}

function hairMaterial(breeze) {
  const material = new THREE.MeshStandardMaterial({ roughness: .52, metalness: 0, side: THREE.DoubleSide });
  material.name = 'Flyer.hair';
  return patchMaterial(material, 'flyer-hair', breeze, {
    vertexHead: 'attribute vec4 _limb;\nvarying vec3 vStrand;\nuniform float hairWind;\nuniform float hairTime;',
    vertexBody: `vStrand = _limb.xyz;
      float loose = _limb.w * hairWind;
      float quiver = sin(hairTime * 31.0 + position.x * 90.0 + _limb.z * 20.0) * 0.35 + sin(hairTime * 17.0 + position.y * 60.0) * 0.4;
      transformed += loose * (vec3(0.0, -0.016, -0.030) + vec3(0.35, 0.8, 0.35) * quiver * 0.012);`,
    fragmentHead: 'varying vec3 vStrand;',
    color: `
      float fine = 0.5 + 0.5 * sin(vStrand.x * 38.0 + vStrand.z * 50.0 + sin(vStrand.y * 5.0));
      float broad = 0.5 + 0.5 * sin(vStrand.x * 11.0 + vStrand.z * 90.0);
      vec3 hair = mix(vec3(0.019, 0.011, 0.008), vec3(0.105, 0.052, 0.026), 0.42 * fine + 0.34 * broad * vStrand.y + 0.24 * vStrand.z);
      diffuseColor.rgb = hair * mix(0.42, 1.12, smoothstep(0.0, 0.55, vStrand.y));`,
    glow: rimChunk('0.16'),
  });
}

/** Swap in the hero materials on a freshly loaded flyer model. */
export function dressFlyer(root, wear, anisotropy = 1) {
  const breeze = { hairWind: { value: 0 }, hairTime: { value: 0 } };
  const suit = suitMaterial(wear);
  const glove = new THREE.MeshStandardMaterial({ color: linear('orange').multiplyScalar(.94), roughness: .5 });
  glove.name = 'Flyer.glove';
  patchMaterial(glove, 'flyer-glove', {}, { glow: rimChunk('0.24') });
  const hair = hairMaterial(breeze);
  const frame = new THREE.MeshStandardMaterial({ color: linear('dark').multiplyScalar(1.3), roughness: .42, metalness: .25 });
  frame.name = 'Flyer.frame';
  const lens = new THREE.MeshPhysicalMaterial({
    color: '#ff9a2a', roughness: .08, metalness: .55, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: 3,
    emissive: '#7a2a04', emissiveIntensity: .35, side: THREE.DoubleSide,
  });
  lens.name = 'Flyer.lens';
  const byName = { 'Flyer.suit': suit, 'Flyer.glove': glove, 'Flyer.hair': hair, 'Flyer.frame': frame, 'Flyer.lens': lens };
  const hands = [];
  root.traverse(node => {
    if (!node.isMesh) return;
    const replacement = byName[node.material.name];
    if (replacement) {
      node.material.dispose();
      node.material = replacement;
    } else if (node.material.map) {
      node.material.map.anisotropy = anisotropy;
    }
    if (node.material.name === 'Human.body') {
      node.material.roughness = .62;
      node.material.color.setRGB(1, .90, .80);
    }
    if (node.morphTargetInfluences) hands.push(node);
  });
  return {
    breeze(time, wind) {
      breeze.hairTime.value = time;
      breeze.hairWind.value = wind;
    },
    fist(amount) {
      for (const hand of hands) hand.morphTargetInfluences[0] = amount;
    },
  };
}

export { linear, noiseChunk, patchMaterial, rimChunk };
