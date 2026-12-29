import * as THREE from 'three';
import { hairDepthMaterial, hairVertexHead } from './hair.js';
import { pantsDepthMaterial, pantsRipple, pantsVertexHead } from './pants.js';

// Materials for assets/flyer.glb (built by tools/flyer/build.py). The weave of the
// denim is a scan (assets/denim.jpg); seams, stitches, pockets and fading are drawn
// in the shader, so they stay sharp at any distance. The folds come from a simulated
// drape baked into the normal maps.
//   _paint: position on the unposed body (xyz) and arm weight (w), 2 on the collar
//   _limb:  along an arm: outward, minus the distance down it, forward.
//           On the collar: distance in from its edge, and up its cross-section
//   _weave: metres across and along the cloth, looseness in the wind, and 1 on the inside
//   _strand: along the lock, random, openness to the light, height off the skin

const denimScan = new URL('../../assets/denim.jpg', import.meta.url).href;
// Navy, orange and cream belong to the cape, which he can still wear (see WEARS_CAPE in avatar.js).
const palette = { navy: '#262e3d', orange: '#9a421b', cream: '#cdbf9f' };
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
function patchMaterial(material, key, uniforms, { vertexHead = '', vertexNormal = '', vertexBody = '', fragmentHead = '', color = '', surface = '', normal = '', ambient = '', direct = '' }) {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexHead}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${vertexNormal}`)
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

// --- Clothes ---------------------------------------------------------------

const clothVertexHead = `
  attribute vec4 _paint;
  attribute vec4 _limb;
  attribute vec4 _weave;
  varying vec4 vPaint;
  varying vec4 vLimb;
  varying vec4 vWeave;
  uniform vec4 clothWind;`;

// The open front and the hems lift and flap: away from the body, never into it.
const clothVertexBody = `
  vPaint = _paint;
  vLimb = _limb;
  vWeave = _weave;
  float gale = length(clothWind.xyz);
  vec3 push = clothWind.xyz / (gale + 9.0) * 0.050;
  push -= objectNormal * min(0.0, dot(push, objectNormal));
  float flap = sin(clothWind.w * (9.0 + gale * 0.55) - position.y * 17.0 + position.x * 11.0) + 0.5 * sin(clothWind.w * (15.0 + gale * 0.9) - position.y * 31.0);
  transformed += _weave.z * (push + objectNormal * (0.020 + 0.013 * flap) * smoothstep(1.0, 16.0, gale));`;

const clothHead = `
  varying vec4 vPaint;
  varying vec4 vLimb;
  varying vec4 vWeave;
  uniform float flyerWear;
  uniform sampler2D denimScan;
  float clothHeight, clothShade;
  vec2 weaveTilt;
  ${noiseChunk}
  float flyFill(float d) { float w = max(fwidth(d), 0.0003); return 1.0 - smoothstep(-w, w, d); }
  // A line that keeps its weight as it gets thinner than a pixel.
  float flyLine(float d, float halfWidth) {
    float w = max(fwidth(d), 0.0002);
    return clamp((halfWidth + w - abs(d)) / (2.0 * w), 0.0, 1.0) * min(1.0, 2.0 * halfWidth / w + 0.25);
  }
  float flyRidge(float d, float width) { return exp(-d * d / (width * width)); }
  // Tilt a normal by the scan, in the direction the weave runs.
  vec3 flyWeave(vec3 n, vec2 tilt) {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec2 st0 = dFdx(vWeave.xy), st1 = dFdy(vWeave.xy);
    vec3 a = cross(q1, n), b = cross(n, q0);
    vec3 t = a * st0.x + b * st1.x, u = a * st0.y + b * st1.y;
    float size = max(dot(t, t), dot(u, u));
    return normalize(n + (size > 0.0 ? inversesqrt(size) : 0.0) * (t * tilt.x + u * tilt.y));
  }`;

// Every seam adds to these: thread, the groove or fold beside it, and rubbed cloth.
const denimColor = `
  vec3 bp = vPaint.xyz, ap = vLimb.xyz;
  float ax = abs(bp.x);
  bool collar = vPaint.w > 1.5, onArm = vPaint.w > 0.5 && !collar;
  bool front = bp.z > 0.0;
  bool inside = vWeave.w > 0.6 || !gl_FrontFacing;
  vec3 baked = texture2D(map, vMapUv).rgb;
  clothShade = collar ? 0.92 : baked.r;
  float ridge = collar ? 0.55 : baked.g;
  clothHeight = 0.0;
  float thread = 0.0, groove = 0.0, rubbed = 0.0, run = vWeave.y;
  float side = bp.x < 0.0 ? -1.0 : 1.0;

  // Two rows of stitching beside a seam at d = 0, on the side where d is positive.
  #define FELLED(d, along) { float e = (d); groove = max(groove, flyLine(e, 0.0007)); clothHeight += 0.0009 * smoothstep(-0.0010, 0.0010, e) * (1.0 - smoothstep(0.0085, 0.0105, e)); \
    float dash = step(0.30, fract((along) * 330.0)); thread = max(thread, max(flyLine(e - 0.0022, 0.00042), flyLine(e - 0.0080, 0.00042)) * dash); rubbed = max(rubbed, flyRidge(e - 0.004, 0.006)); }
  #define TOPSTITCH(d, along) { float dash = step(0.30, fract((along) * 330.0)); thread = max(thread, flyLine((d), 0.00042) * dash); clothHeight -= 0.0003 * flyRidge((d), 0.0012); }
  // A patch sewn on top: a raised plate with a rubbed, stitched edge. d is negative inside it.
  #define PATCH(d, along) { float e = (d); float in_ = flyFill(e); clothHeight += 0.0013 * in_; groove = max(groove, flyRidge(e - 0.0008, 0.0011) * 0.8); rubbed = max(rubbed, in_ * flyRidge(e, 0.0030)); \
    float dash = step(0.30, fract((along) * 330.0)); thread = max(thread, max(flyLine(e + 0.0024, 0.00042), flyLine(e + 0.0082, 0.00042)) * dash); }

  float faded = 0.0;
  if (collar) {
    float rim = vLimb.x;
    TOPSTITCH(rim - 0.0050, vWeave.x)
    rubbed = max(rubbed, flyRidge(rim, 0.0030));
    rubbed = max(rubbed, 0.8 * flyRidge(vLimb.y - 0.0015, 0.0040));
  } else if (onArm) {
    float down = -ap.y;
    float turn = atan(ap.z, ap.x);
    // Armhole, the seam behind the arm, the cuff and its placket.
    FELLED((vPaint.w - 0.62) * 0.10, vWeave.x)
    if (ap.z < 0.0 && down > 0.05) FELLED(ap.x - 0.004, bp.x)
    float cuff = down - 0.480;
    PATCH(-cuff, vWeave.x)
    TOPSTITCH(cuff - 0.046, vWeave.x)
    rubbed = max(rubbed, flyRidge(cuff - 0.052, 0.0045));
    // Elbows and the outside of the forearm.
    faded += 0.32 * exp(-pow((down - 0.268) / 0.070, 2.0)) * smoothstep(0.2, 0.9, -ap.z / max(length(ap.xz), 0.001));
    faded += 0.25 * exp(-pow((down - 0.12) / 0.09, 2.0)) * smoothstep(0.1, 0.9, ap.x / max(length(ap.xz), 0.001));
  } else {
    float open = 0.040 + 0.030 * smoothstep(1.30, 1.46, bp.y) + 0.026 * smoothstep(1.22, 0.98, bp.y);
    // Waistband.
    float band = bp.y - 1.018;
    PATCH(band, vWeave.x)
    TOPSTITCH(bp.y - 0.981, vWeave.x)
    rubbed = max(rubbed, flyRidge(bp.y - 0.976, 0.0045));
    if (front) {
      // Placket, chest seam, pointed pocket flaps, and the two slanting seams below them.
      float placket = ax - open;
      if (band > 0.0) PATCH(placket - 0.030, bp.y)
      rubbed = max(rubbed, flyRidge(placket, 0.0040));
      if (placket > 0.031) {
        float chest = bp.y - 1.334;
        if (ax < 0.185) FELLED(chest, bp.x)
        vec2 at = vec2(ax - 0.123, bp.y - 1.334);
        float flapEdge = max(max(abs(at.x) - 0.046, at.y), -at.y - 0.040 - 0.018 * (1.0 - abs(at.x) / 0.046));
        PATCH(flapEdge, at.y < -0.034 ? at.x : bp.y)
        clothHeight += 0.0010 * flyFill(flapEdge);
        if (chest < 0.0 && band > 0.0 && flapEdge > 0.0) {
          float fall = 1.334 - bp.y;
          FELLED(ax - 0.100 + 0.030 * smoothstep(0.0, 0.32, fall), bp.y)
          FELLED(0.150 - 0.028 * smoothstep(0.0, 0.32, fall) - ax, bp.y)
        }
      }
    } else {
      // Yoke and two seams that narrow to the waist.
      float yoke = bp.y - 1.372 + 0.05 * ax;
      FELLED(yoke, bp.x)
      if (yoke < 0.0 && band > 0.0) FELLED(ax - 0.062 - 0.10 * (bp.y - 1.02), bp.y)
      faded += 0.18 * exp(-pow((bp.y - 1.42) / 0.06, 2.0));
    }
    if (bp.y < 1.30 && band > 0.0) FELLED(bp.z - 0.004, bp.y)
    faded += 0.16 * smoothstep(1.36, 1.44, bp.y);
  }
  if (inside) { thread *= 0.7; groove *= 0.6; clothHeight *= -0.6; faded = 0.0; rubbed = 0.0; }

  // The scanned weave, at its real size.
  vec3 scan = texture2D(denimScan, vWeave.xy / 0.271).rgb;
  float yarn = scan.r * 2.5;
  weaveTilt = (scan.gb * 2.0 - 1.0) * 1.5;
  vec3 wp = collar ? bp : onArm ? ap + 3.0 : bp;
  float blotch = flyNoise(wp * 7.0) * 0.5 + flyNoise(wp * 24.0) * 0.3 + flyNoise(wp * 90.0) * 0.2;
  // Cloth puckers along its seams, and the high spots rub pale.
  float pucker = 0.5 + 0.5 * sin(run * 700.0 + 4.0 * flyNoise(wp * 60.0));
  rubbed *= 0.70 + 0.45 * (pucker - 0.35) * flyVisible(0.012);
  float wash = 0.27 + (blotch - 0.5) * 0.42 + (ridge - 0.5) * 0.70 + faded * 0.60 + rubbed * 0.30 - groove * 0.35 - (1.0 - clothShade) * 0.30;
  wash = clamp(wash + (yarn - 1.0) * 0.16, 0.0, 1.0);
  vec3 deep = vec3(0.029, 0.044, 0.073), mid = vec3(0.102, 0.148, 0.212), pale = vec3(0.330, 0.420, 0.520);
  vec3 dye = mix(mix(deep, mid, smoothstep(0.0, 0.45, wash)), pale, smoothstep(0.38, 1.0, wash));
  if (inside) dye = vec3(0.250, 0.315, 0.385) * (0.80 + 0.4 * blotch);
  dye *= mix(1.0, yarn, 0.62);
  dye *= mix(0.42, 1.0, smoothstep(0.20, 0.85, clothShade)) * (1.0 - 0.55 * groove);
  // Thread: tobacco yellow, catching a little light. It fades into the cloth with distance.
  thread *= mix(0.45, 1.0, flyVisible(0.0035));
  dye = mix(dye, vec3(0.470, 0.235, 0.062) * (0.8 + 0.5 * blotch), thread * 0.92);
  clothHeight += 0.00055 * thread;
  // Dust and scorch from hard knocks.
  if (flyerWear > 0.002) {
    float grime = flyNoise(wp * 13.0) * 0.6 + flyNoise(wp * 37.0) * 0.4;
    dye = mix(dye, vec3(0.120, 0.092, 0.062), clamp(flyerWear, 0.0, 0.62) * smoothstep(0.72 - flyerWear * 0.40, 0.94, grime + 0.12));
  }
  diffuseColor.rgb = dye;`;

const foldNormal = `
  vec2 fold = (texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0) * normalScale;
  normal = normalize(tbn * vec3(fold, sqrt(max(0.05, 1.0 - dot(fold, fold)))));`;

const clothAmbient = `
  float open_ = smoothstep(0.0, 1.0, clothShade);
  reflectedLight.indirectDiffuse *= open_ * 0.85;
  reflectedLight.indirectSpecular *= open_ * 0.6;
  reflectedLight.directDiffuse *= mix(0.70, 1.0, open_);`;

function denimMaterial(source, shared) {
  const material = new THREE.MeshPhysicalMaterial({
    map: source.map, normalMap: source.normalMap, normalScale: new THREE.Vector2(.78, .78), side: THREE.DoubleSide, shadowSide: THREE.BackSide,
    roughness: .86, metalness: 0, sheen: .22, sheenRoughness: .7, sheenColor: new THREE.Color('#6b7c96'), specularIntensity: .28,
  });
  material.name = 'Flyer.denim';
  source.map.colorSpace = THREE.NoColorSpace;
  return patchMaterial(material, 'flyer-denim', shared, {
    vertexHead: clothVertexHead, vertexBody: clothVertexBody, fragmentHead: clothHead,
    color: denimColor,
    surface: 'roughnessFactor = mix(roughnessFactor, 0.55, thread);',
    normal: `${foldNormal}
      normal = flyWeave(normal, weaveTilt * faceDirection);
      normal = flyRelief(normal, clothHeight);`,
    ambient: clothAmbient,
  });
}

function cottonMaterial(source, shared) {
  const material = new THREE.MeshPhysicalMaterial({
    normalMap: source.normalMap, normalScale: new THREE.Vector2(1.1, 1.1), side: THREE.DoubleSide, shadowSide: THREE.BackSide,
    roughness: .92, metalness: 0, sheen: .5, sheenRoughness: .5, sheenColor: new THREE.Color('#3a3c42'), specularIntensity: .35,
  });
  material.name = 'Flyer.cotton';
  return patchMaterial(material, 'flyer-cotton', shared, {
    vertexHead: clothVertexHead, vertexBody: clothVertexBody, fragmentHead: clothHead,
    color: `
      vec3 bp = vPaint.xyz;
      clothShade = texture2D(normalMap, vNormalMapUv).b;
      clothHeight = 0.0;
      // A ribbed band at the neck, a doubled hem.
      float neckline = 0.0205 - (1.4765 - (bp.y + 0.62 * (bp.z - 0.014)));
      float band = flyFill(-neckline) * step(1.36, bp.y);
      clothHeight += band * (0.0011 + 0.0004 * sin(atan(bp.x, bp.z - 0.01) * 230.0) * flyVisible(0.004));
      float hem = bp.y - 0.972;
      clothHeight += 0.0005 * flyFill(hem) - 0.0004 * flyRidge(hem, 0.0011) - 0.0004 * flyRidge(hem + 0.004, 0.0011);
      float dye = flyNoise(bp * 12.0) * 0.6 + flyNoise(bp * 60.0) * 0.4;
      float knit = sin(vWeave.x * 5200.0) * (0.7 + 0.3 * sin(vWeave.y * 4200.0)) * flyVisible(0.0015);
      vec3 cotton = vec3(0.0170, 0.0175, 0.0190) * (0.75 + 0.5 * dye + 0.18 * knit);
      cotton *= 1.0 - 0.5 * flyRidge(neckline, 0.0012) * step(1.36, bp.y);
      clothHeight += 0.00008 * knit;
      if (flyerWear > 0.002) cotton = mix(cotton, vec3(0.115, 0.090, 0.062), clamp(flyerWear, 0.0, 0.5) * smoothstep(0.55, 0.95, flyNoise(bp * 15.0) * 0.6 + dye * 0.5));
      diffuseColor.rgb = cotton;`,
    normal: `${foldNormal}\n normal = flyRelief(normal, clothHeight);`,
    ambient: clothAmbient,
  });
}

/** Harem pants of soft purple viscose. The cloth's shape comes from pants.js, its gathers from a painted map. */
function pantsMaterial(source, shared, uniforms) {
  const material = new THREE.MeshPhysicalMaterial({
    normalMap: source.normalMap, side: THREE.DoubleSide, shadowSide: THREE.BackSide,
    roughness: .58, metalness: 0, sheen: .55, sheenRoughness: .42, sheenColor: new THREE.Color('#9a62b8'), specularIntensity: .55,
  });
  material.name = 'Flyer.pants';
  const toView = `#ifdef USE_SKINNING
        mat3 carry = mat3(bindMatrixInverse * skinMatrix * bindMatrix);
        vAlongLeg = normalMatrix * (carry * pantsAlong); vDownLeg = normalMatrix * (carry * pantsDown);
      #endif`;
  return patchMaterial(material, 'flyer-pants', { ...shared, ...uniforms }, {
    vertexHead: `${pantsVertexHead}
      varying vec4 vCage;
      varying vec3 vAlongLeg, vDownLeg;`,
    vertexNormal: 'pantsPlace();\nobjectNormal = pantsOut;',
    vertexBody: `transformed = pantsSpot;
      vCage = vec4(_cage.xy / pantsSize.xy, _cage.zw);
      ${toView}`,
    fragmentHead: `
      varying vec4 vCage;
      varying vec3 vAlongLeg, vDownLeg;
      uniform float flyerWear, pantsSlope;
      vec3 gathers, drape;
      float outer;
      ${pantsRipple}
      ${noiseChunk}`,
    color: `
      gathers = texture2D(normalMap, vNormalMapUv).rgb;
      bool inside = !gl_FrontFacing;
      vec2 cloth = vec2(vCage.x * 1.05, vCage.y);
      vec3 spot = vec3(cloth * 9.0, vCage.z * 7.0);
      float blotch = flyNoise(spot) * 0.6 + flyNoise(spot * 4.1) * 0.4;
      // Crossing threads, seen only up close: some are thicker than others.
      vec2 threads = cloth * 1500.0;
      float slub = 0.6 * flyNoise(vec3(threads.x * 0.31, threads.y * 0.012, 1.0)) + 0.4 * flyNoise(vec3(threads.x * 0.012, threads.y * 0.31, 4.0));
      float near = flyVisible(0.0022);
      float weave = (sin(threads.x * 3.1416) * sin(threads.y * 3.1416) * 0.10 + (slub - 0.5) * 0.30) * near;
      float held = gathers.b;
      vec3 deep = vec3(0.080, 0.012, 0.082), rich = vec3(0.270, 0.050, 0.235);
      vec3 dye = mix(deep, rich, clamp(0.30 + 0.62 * held + 0.18 * (blotch - 0.5), 0.0, 1.0)) * (1.0 + weave);
      if (inside) dye *= 0.80;
      // The top of the band is lined in the shirt's black: it only ever shows in the gap under the jacket.
      outer = smoothstep(1.15, 1.45, vCage.y * 18.0);
      dye = mix(vec3(0.006), dye, outer);
      if (flyerWear > 0.002) {
        float grime = flyNoise(spot * 1.6) * 0.6 + flyNoise(spot * 5.0) * 0.4;
        dye = mix(dye, vec3(0.115, 0.085, 0.070), clamp(flyerWear, 0.0, 0.55) * smoothstep(0.72 - flyerWear * 0.40, 0.94, grime + 0.12));
      }
      diffuseColor.rgb = dye;`,
    normal: `
      {
        // The gathers and the running waves stand off the cloth and tilt it.
        vec2 slope = (gathers.rg * 2.0 - 1.0) * pantsSlope + pantsRipple(vCage.xy).yz;
        vec3 up = cross(vDownLeg, vAlongLeg) * (vCage.z > 0.5 ? -1.0 : 1.0);
        up /= max(length(up), 1e-6);
        drape = up * faceDirection;
        vec3 bent = cross(vDownLeg + slope.y * up, vAlongLeg + slope.x * up) * (vCage.z > 0.5 ? -1.0 : 1.0);
        normal = normalize(bent) * faceDirection;
      }`,
    ambient: `
      float open_ = mix(0.35, 1.0, gathers.b) * (inside ? 0.75 : 1.0) * mix(0.3, 1.0, outer);
      sheenSpecularDirect *= outer;
      sheenSpecularIndirect *= outer * open_;
      reflectedLight.indirectDiffuse *= open_;
      reflectedLight.indirectSpecular *= open_;
      reflectedLight.directDiffuse *= mix(0.62, 1.0, gathers.b);`,
    // Light dies away softly where the leg turns from it, before the shadow map's coarse edge.
    direct: `
      IncidentLight soft = directLight;
      soft.color *= smoothstep(0.0, 0.40, dot(drape, directLight.direction));
      ${standardLight.replace('directLight', 'soft')}`,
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
    fragmentHead: `varying vec3 vFlesh;\nfloat scalp;\n${noiseChunk}
      // How much hair grows here. The line of tools/flyer/hair.py, broken up into single short hairs.
      float scalpAt(vec3 at) {
        vec3 q = at - vec3(0.0, 1.66774, 0.04950);
        float x = abs(q.x), front = smoothstep(0.045, 0.085, q.z);
        float line = -0.020 + 0.060 * smoothstep(-0.062, -0.020, q.z);
        line = mix(line, 0.110 - 0.012 * smoothstep(0.028, 0.058, x), front);
        float temple = smoothstep(0.045, 0.068, x) * smoothstep(0.0, 0.035, q.z);
        line = max(line, 0.086 * temple * smoothstep(0.090, 0.050, q.z));
        float burn = smoothstep(0.034, 0.004, abs(q.z - 0.018)) * smoothstep(0.050, 0.066, x);
        line = mix(line, 0.046, burn);
        float fine = flyNoise(vec3(q.x * 1500.0, q.y * 260.0, q.z * 700.0)), clump = flyNoise(q * 170.0);
        float over = q.y - line + (fine - 0.5) * 0.010 + (clump - 0.5) * 0.007;
        return smoothstep(-0.004, 0.011, over) * step(-0.04, q.y);
      }
      float skinLight(vec2 at) { return dot(texture2D(map, at).rgb, vec3(0.3, 0.6, 0.1)); }`,
    // The photographed lips and gums are redder than daylight makes them.
    color: `
      vec3 photo = diffuseColor.rgb;
      float flush = smoothstep(2.2, 5.0, diffuseColor.r / max(diffuseColor.g, 0.004)) * smoothstep(0.02, 0.0, vFlesh.y - 1.715);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 1.05, 0.95) * diffuseColor.rgb, flush);
      // Freckles and small blood vessels break up the photograph's smoothness up close.
      float mottled = flyNoise(vFlesh * 210.0) * 0.5 + flyNoise(vFlesh * 560.0) * 0.5;
      float nearby = flyVisible(0.0060);
      diffuseColor.rgb *= 1.0 + (mottled - 0.5) * vec3(0.10, 0.17, 0.17) * nearby;
      // A day's stubble on the jaw and lip, in the head's own measurements.
      vec3 jaw = vFlesh - vec3(0.0, 1.590, 0.112);
      float beard = smoothstep(0.034, -0.004, jaw.y) * smoothstep(-0.125, -0.030, jaw.z) * smoothstep(-0.095, -0.062, jaw.y);
      beard *= 1.0 - smoothstep(1.55, 2.05, photo.r / max(photo.g, 0.004));
      float bristle = smoothstep(0.62, 0.80, flyNoise(vFlesh * vec3(1500.0, 1100.0, 1500.0)));
      diffuseColor.rgb *= 1.0 - beard * (0.13 + 0.40 * bristle * flyVisible(0.0022)) * vec3(1.0, 0.92, 0.84);
      scalp = scalpAt(vFlesh);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.014, 0.010), smoothstep(0.10, 0.95, scalp) * 0.94);`,
    surface: `
      float pores = flyNoise(vFlesh * 900.0) * 0.6 + flyNoise(vFlesh * 1900.0) * 0.4;
      // Oilier on the forehead, nose and lips.
      float shine = smoothstep(0.55, 1.0, normalize(vNormal).y * 0.5 + 0.5) * 0.10;
      roughnessFactor *= 0.80 + 0.36 * flyNoise(vFlesh * 60.0) - shine;
      roughnessFactor = mix(roughnessFactor, 0.36, flush * 0.7);
      roughnessFactor = mix(roughnessFactor, 1.0, scalp);`,
    // The photograph's own light and dark carries the pores, creases and lip lines.
    normal: `
      vec2 texel = vec2(0.75 / 2048.0, 0.0);
      float relief = 0.0;
      {
        float here = skinLight(vMapUv);
        vec2 rise = vec2(skinLight(vMapUv + texel.xy) - skinLight(vMapUv - texel.xy), skinLight(vMapUv + texel.yx) - skinLight(vMapUv - texel.yx)) / max(here, 0.05);
        vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
        vec2 st0 = dFdx(vMapUv), st1 = dFdy(vMapUv);
        vec3 a = cross(q1, normal), b = cross(normal, q0);
        vec3 t = a * st0.x + b * st1.x, u = a * st0.y + b * st1.y;
        float size = max(dot(t, t), dot(u, u));
        if (size > 0.0) normal = normalize(normal - inversesqrt(size) * (t * rise.x + u * rise.y) * 1.5 * (1.0 - scalp));
      }
      normal = flyRelief(normal, (pores * 0.00008 + bristle * beard * 0.00006) * flyVisible(0.0026));`,
    // Light bleeds past the shadow edge under the skin, red the farthest.
    direct: `
      ${standardLight}
      float facing = dot(geometryNormal, directLight.direction);
      vec3 reach = vec3(0.36, 0.17, 0.11);
      vec3 soft = saturate((vec3(facing) + reach) / (1.0 + reach));
      reflectedLight.directDiffuse += max(soft * soft - saturate(facing) * soft, 0.0) * (1.0 - scalp) * directLight.color * BRDF_Lambert(material.diffuseContribution) * 1.1;`,
    ambient: `
      reflectedLight.indirectDiffuse *= vec3(0.98, 0.86, 0.80);
      reflectedLight.directSpecular *= 1.0 - scalp;
      reflectedLight.indirectSpecular *= 1.0 - scalp;`,
  });
}

function eyeMaterial(source) {
  const material = new THREE.MeshPhysicalMaterial({ map: source.map, roughness: .28, clearcoat: 1, clearcoatRoughness: .02 });
  material.name = 'Flyer.eyes';
  material.color.setRGB(.92, .90, .88);
  return patchMaterial(material, 'flyer-eyes', {}, {
    vertexHead: 'varying float vLid;\nvarying float vCorner;',
    vertexBody: 'vLid = normal.y;\nvCorner = abs(normal.x);',
    fragmentHead: 'varying float vLid;\nvarying float vCorner;',
    // The upper lid shades the eyeball, and the white turns pink toward the corners.
    color: `
      diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.12)) * 1.10;
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.88, 0.62, 0.56), 0.75 * smoothstep(0.38, 0.80, vCorner));
      diffuseColor.rgb *= mix(1.0, 0.30, smoothstep(0.04, 0.42, vLid));`,
  });
}

function hairMaterial(source, uniforms, soft = false) {
  const material = new THREE.MeshPhysicalMaterial({
    map: source.map, roughness: .6, side: THREE.DoubleSide, specularIntensity: .4,
    // Solid locks first; `soft` then draws only their fine edges, blended.
    ...(soft ? { transparent: true, depthWrite: false, forceSinglePass: true, alphaTest: .02 } : { alphaTest: .55 }),
  });
  material.name = 'Flyer.hair';
  source.map.colorSpace = THREE.NoColorSpace;
  return patchMaterial(material, soft ? 'flyer-wisps' : 'flyer-hair', uniforms, {
    vertexHead: `${hairVertexHead}\nattribute vec3 _along;\nvarying vec4 vStrand;\nvarying vec3 vAlong;`,
    vertexNormal: 'hairBend();\nobjectNormal = hairTurn(objectNormal);',
    vertexBody: `vStrand = _strand;
      transformed = hairPlace();
      vec3 along = hairTurn(_along);
      #ifdef USE_SKINNING
        along = (bindMatrixInverse * skinMatrix * bindMatrix * vec4(along, 0.0)).xyz;
      #endif
      vAlong = normalMatrix * along;`,
    fragmentHead: 'varying vec4 vStrand;\nvarying vec3 vAlong;\nvec3 hairAlong;\nfloat hairShift, hairOpen;',
    color: `
      float tone = diffuseColor.r, buried = diffuseColor.g;
      // Dark brown, a little warmer and lighter toward the ends.
      float depth_ = clamp(tone * 0.80 + vStrand.y * 0.34 - 0.10 + vStrand.x * 0.16, 0.0, 1.0);
      vec3 hair = mix(vec3(0.0105, 0.0060, 0.0040), vec3(0.072, 0.0405, 0.0245), depth_);
      hairOpen = smoothstep(0.02, 0.62, vStrand.z);
      diffuseColor.rgb = hair * mix(0.30, 1.0, hairOpen) * mix(0.50, 1.0, buried);
      // Thin locks keep their weight as the texture shrinks.
      diffuseColor.a *= 1.0 + ${soft ? '-0.45' : '0.55'} * smoothstep(0.002, 0.02, length(fwidth(vMapUv)));
      // Single strands leave the scalp one by one, not as a cut edge.
      diffuseColor.a *= smoothstep(0.0, 0.018, vStrand.x - 0.012 * tone);
      hairAlong = normalize(vAlong);
      hairShift = (tone - 0.5) * 0.30 + (vStrand.y - 0.5) * 0.10;`,
    // Two highlights along the strand: a pale one, and a warm one that has been through the hair.
    direct: `
      float along = dot(hairAlong, directLight.direction);
      float across = sqrt(max(0.0, 1.0 - along * along));
      float facing = dot(geometryNormal, directLight.direction);
      float lit = saturate(facing * 0.65 + 0.35);
      vec3 halfway = normalize(directLight.direction + geometryViewDir);
      float a = dot(normalize(hairAlong + geometryNormal * (hairShift - 0.10)), halfway);
      float b = dot(normalize(hairAlong + geometryNormal * (hairShift + 0.16)), halfway);
      float pale = pow(sqrt(max(0.0, 1.0 - a * a)), 170.0), warm = pow(sqrt(max(0.0, 1.0 - b * b)), 28.0);
      float open = saturate(facing * 1.6 + 0.35) * mix(0.25, 1.0, hairOpen);
      reflectedLight.directDiffuse += directLight.color * lit * across * BRDF_Lambert(material.diffuseContribution);
      reflectedLight.directSpecular += directLight.color * open * (pale * vec3(0.020, 0.017, 0.014) + warm * material.diffuseContribution * 0.30);`,
    // Locks are shaded as one mass, whichever way each card happens to face.
    normal: 'normal = normalize(vNormal);',
    ambient: 'reflectedLight.indirectSpecular *= 0.16 * hairOpen;\n reflectedLight.indirectDiffuse *= vec3(1.35, 1.15, 1.0);',
  });
}

function coverMaterial(source, name) {
  const material = new THREE.MeshStandardMaterial({ map: source.map, roughness: .85, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.name = name;
  return patchMaterial(material, 'flyer-cover', {}, {
    color: 'diffuseColor.rgb = mix(vec3(0.030, 0.017, 0.011), diffuseColor.rgb, 0.3);\ndiffuseColor.a *= 0.88;',
  });
}

// --- Shoes and buttons ------------------------------------------------------------

const hideChunk = `
  ${noiseChunk}
  float flyGrain(vec3 p) {
    float cells = abs(flyNoise(p * 620.0) - 0.5) + 0.5 * abs(flyNoise(p * 1300.0) - 0.5);
    float creases = 1.0 - smoothstep(0.0, 0.16, abs(flyNoise(p * vec3(70.0, 110.0, 70.0)) - 0.5));
    return cells * 0.0005 * flyVisible(0.0030) - creases * 0.00035 * flyVisible(0.02);
  }`;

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
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.135, 0.095), 0.55 * smoothstep(0.075, 0.0, vHide.y) * smoothstep(0.25, 0.7, scuff));`,
    surface: 'roughnessFactor *= 0.75 + 0.6 * scuff;',
    normal: 'normal = flyRelief(normal, flyGrain(vHide));',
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

/** The denim scan: brightness in red, tilt in green and blue. Plain cloth until it has arrived. */
function loadScan(uniform, anisotropy, size) {
  uniform.value = new THREE.DataTexture(new Uint8Array([102, 128, 128, 255]), 1, 1);
  uniform.value.needsUpdate = true;
  return new Promise(done => new THREE.TextureLoader().load(denimScan, scan => {
    if (size) {
      const small = document.createElement('canvas');
      small.width = small.height = size;
      small.getContext('2d').drawImage(scan.image, 0, 0, size, size);
      scan.image = small;
    }
    scan.wrapS = scan.wrapT = THREE.RepeatWrapping;
    scan.anisotropy = anisotropy;
    uniform.value.dispose();
    uniform.value = scan;
    done();
  }, undefined, done));
}

/**
 * Swap in the hero materials on a freshly loaded flyer model.
 * @param hair uniforms of the simulated hair
 * @param pants uniforms of the simulated pants
 * @param light for a phone: a smaller denim scan, and two of every three hair cards without the fine edges
 */
export function dressFlyer(root, wear, renderer, hair, pants, light = false) {
  const daylight = makeDaylight(renderer);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scan = { value: null };
  const ready = loadScan(scan, anisotropy, light ? 1024 : 0);
  const clothWind = { value: new THREE.Vector4() };
  const shared = { flyerWear: wear, denimScan: scan, clothWind };
  const make = {
    'Flyer.denim': source => denimMaterial(source, shared), 'Flyer.cotton': source => cottonMaterial(source, shared),
    'Flyer.pants': source => pantsMaterial(source, { flyerWear: wear }, pants),
    'Flyer.skin': skinMaterial, 'Flyer.eyes': eyeMaterial, 'Flyer.hair': source => hairMaterial(source, hair), 'Flyer.boots': bootMaterial,
    'Flyer.brows': source => coverMaterial(source, 'Flyer.brows'), 'Flyer.lashes': source => coverMaterial(source, 'Flyer.lashes'),
    'Flyer.metal': () => new THREE.MeshStandardMaterial({ name: 'Flyer.metal', color: '#a8794a', metalness: 1, roughness: .36 }),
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
    if (mesh.material.name === 'Flyer.pants') mesh.customDepthMaterial = pantsDepthMaterial(pants);
    if (mesh.material.name !== 'Flyer.hair') continue;
    mesh.customDepthMaterial = hairDepthMaterial(hair);
    if (light) {
      const cards = mesh.geometry.index, each = 84; // indices per card, see STEPS in tools/flyer/hair.py
      mesh.geometry.setIndex(new THREE.BufferAttribute(cards.array.filter((_, i) => Math.floor(i / each) % 3), 1));
      continue;
    }
    const wisps = mesh.clone();
    wisps.name = 'Flyer.wisps';
    wisps.material = hairMaterial(mesh.material, hair, true);
    wisps.material.name = 'Flyer.wisps';
    wisps.material.envMap = daylight.texture;
    wisps.material.envMapIntensity = .55;
    wisps.castShadow = false;
    wisps.renderOrder = 1;
    mesh.parent.add(wisps);
  }
  for (const source of made.keys()) source.dispose();
  return {
    /** Settles once the scanned denim is in. */
    ready,
    daylight: daylight.texture,
    /** Let the loose edges of the clothes flap. Wind is in the unposed body's space. */
    flap(time, wind) { clothWind.value.set(wind.x, wind.y, wind.z, time); },
    /** Set a shape by name: fist, blink, strain or alarm. */
    shape(name, amount) { setShape(meshes, name, amount); },
    dispose() {
      daylight.dispose();
      scan.value.dispose();
    },
  };
}

export function setShape(meshes, name, amount) {
  for (const mesh of meshes) {
    const index = mesh.morphTargetDictionary[name];
    if (index !== undefined) mesh.morphTargetInfluences[index] = amount;
  }
}

export { linear, noiseChunk, patchMaterial, standardLight };
