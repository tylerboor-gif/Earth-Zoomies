import * as THREE from 'three'
import { BEAMS, FIRES, INSIDE, SHAFT_END, GALLERY_SLOPE } from './giza-inside.js'

// Light inside the pyramid: fire bowls, thin wells of daylight in the gallery, and the broad beam that
// comes down the shaft into the King's Chamber. Only the materials of the rooms carry this.

const f = v => v.toFixed(3)
export const chain = (material, key, edit) => {
  const compile = material.onBeforeCompile, old = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${old}|${key}`
  material.onBeforeCompile = (shader, renderer) => { compile.call(material, shader, renderer); edit(shader) }
  return material
}

const { court, chamber, shaft, gallery } = INSIDE
const fall = Math.hypot(1, shaft.slope)
/** Direction towards the light in the shaft. */
export const SHAFT_LIGHT = new THREE.Vector3(0, shaft.slope / fall, 1 / fall)
const inside = FIRES.slice(2)
export const flicker = { value: new THREE.Vector4(1, 1, 1, 1) }

/** How much of the shaft's beam reaches a point, 0 to 1, with soft edges. Needs only the point. */
export const SHAFT_BEAM = `
  float shaftBeam(vec3 p) {
    float up = p.y - ${f(shaft.floor)} - (p.z - ${f(shaft.from)}) * ${f(shaft.slope)};
    return smoothstep(5.1, 4.2, abs(p.x - ${f(shaft.x)})) * smoothstep(${f(shaft.tall + .1)}, ${f(shaft.tall - 1.2)}, up) * smoothstep(-.3, .3, up + .2);
  }`

/** Lights a material by the rooms' own fires and daylight in place of the sun outside. */
export function lit(material, { shine = .25, glow = 1 } = {}) {
  return chain(material, `giza-lit${shine}|${glow}`, shader => {
    shader.uniforms.fFlicker = flicker
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 fPos;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 fP = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        fP = instanceMatrix * fP;
      #endif
      fPos = (modelMatrix * fP).xyz;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 fPos; uniform vec4 fFlicker; vec3 fLit, fWorld, fEye; ${SHAFT_BEAM}
      void fire(vec3 at, vec3 tint, float reach) {
        vec3 to = at - fPos; float d2 = dot(to, to); if (d2 > reach * reach * 22.) return; to /= sqrt(d2);
        float fall = 1. / (.62 + d2 / (reach * reach)); fall *= fall * .35 + .65 * smoothstep(20., 1., d2 / (reach * reach));
        fLit += tint * fall * (max(0., dot(fWorld, to)) * .86 + .14 + ${f(shine)} * pow(max(0., dot(reflect(-fEye, fWorld), to)), 14.));
      }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        fLit = vec3(0.); fWorld = normalize((vec4(normal, 0.) * viewMatrix).xyz); fEye = normalize(cameraPosition - fPos);
        // daylight creeps in at both ends
        float fDoor = smoothstep(72., ${f(court.x + 2)}, fPos.x) * step(fPos.y, 24.), fExit = smoothstep(20., ${f(SHAFT_END.floor)}, fPos.z);
        float open = .035 + .60 * fDoor * fDoor + .75 * fExit * fExit;
        reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open + .05;
        reflectedLight.directDiffuse *= 0.; reflectedLight.directSpecular *= 0.;
        vec3 warm = vec3(1.70, .92, .44);
        ${inside.map(([x, y, z], i) => `if (${i < 4 ? 'fPos.x > 24.' : 'fPos.x < 30.'}) fire(vec3(${f(x)}, ${f(y + 1.3)}, ${f(z)}), warm * fFlicker[${i % 4}], ${i < 4 ? '6.4' : '7.6'});`).join('\n')}
        // the beam in the shaft, and what it throws back off the floor
        vec3 day = vec3(2.9, 2.35, 1.62);
        if (fPos.x < ${f(chamber.x1 + 1)}) {
          float beam = shaftBeam(fPos + fWorld * .05); vec3 sun = vec3(${SHAFT_LIGHT.toArray().map(f)});
          fLit += day * beam * (1.5 * max(0., dot(fWorld, sun)) + .06 + ${f(shine)} * 2. * pow(max(0., dot(reflect(-fEye, fWorld), sun)), 24.));
          fire(vec3(${f(shaft.x)}, ${f(chamber.floor + 2.2)}, 5.), day * .34, 7.5);
          fire(vec3(${f(shaft.x)}, 50., 38.), day * .30, 9.);
        } else {
          // light wells in the gallery: a bright spot under each, and its glow on the walls
          ${BEAMS.map(b => `{ vec2 q = fPos.xz - vec2(${f(b.x)}, ${f(b.z)}) - (fPos.y - ${f(b.y)}) * vec2(${f(b.dx)}, ${f(b.dz)}); float d = dot(q, q) / ${f((b.wide * .62) ** 2)};
            fLit += day * exp(-d * d) * (.10 + 1.5 * max(0., fWorld.y)); fire(vec3(${f(b.x)}, ${f(b.y + 1.5)}, ${f(b.z)}), day * .16, 5.); }`).join('\n')}
        }
        reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * (1. - metalness * .72) * fLit * ${f(2.5 * glow)};
        // gold shows the room in itself: dark walls, bright bands of fire and ceiling
        vec3 fR = reflect(-fEye, fWorld); float fBand = pow(.5 + .5 * sin(fR.y * 6. + fR.x * 3.1 + sin(fR.z * 4.) * 1.3), 4.) + .35 * smoothstep(.55, .95, fR.y);
        reflectedLight.directSpecular += diffuseColor.rgb * metalness * fLit * (.04 + .85 * fBand);`)
  })
}

/** The thin beams you can see: soft round shafts of lit dust, solved along the line of sight. */
export function createBeams() {
  const uniforms = { uClock: { value: 0 } }, positions = [], centre = [], axis = [], width = [], index = []
  for (const b of BEAMS) {
    const a = new THREE.Vector3(b.dx, 1, b.dz).normalize(), n = positions.length / 3, r = b.wide * 1.7
    for (const t of [0, b.tall]) for (let i = 0; i < 6; i++) { const q = i / 6 * Math.PI * 2; positions.push(b.x + b.dx * t + Math.cos(q) * r, b.y + t, b.z + b.dz * t + Math.sin(q) * r); centre.push(b.x, b.y, b.z); axis.push(...a.toArray()); width.push(b.wide) }
    for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; index.push(n + i, n + j, n + 6 + i, n + 6 + i, n + j, n + 6 + j) }
  }
  const g = new THREE.BufferGeometry(); for (const [name, data, size] of [['position', positions, 3], ['aCentre', centre, 3], ['aAxis', axis, 3], ['aWide', width, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size)); g.setIndex(index)
  const m = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 aCentre, aAxis; attribute float aWide; varying vec3 vAt, vCentre, vAxis; varying float vWide; void main() { vAt = position; vCentre = aCentre; vAxis = aAxis; vWide = aWide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uClock; varying vec3 vAt, vCentre, vAxis; varying float vWide;
      float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + 1.), f.x), f.y), f.z); }
      void main() {
        vec3 ray = normalize(vAt - cameraPosition), w = cameraPosition - vCentre; float b = dot(ray, vAxis), d = dot(ray, w), e = dot(vAxis, w), k = max(1. - b * b, .02), t = max(0., (b * e - d) / k), s = e + t * b;
        vec3 at = cameraPosition + ray * t; float gap = length(at - vCentre - vAxis * s) / vWide;
        float dust = .45 + 1.1 * n3(at * .9 + vec3(0., uClock * .12, uClock * .05)) * n3(at * 2.7 - vec3(uClock * .1, 0., 0.)) * 1.6;
        // half of it is drawn by the near side of the hull and half by the far side
        float a = exp(-gap * gap * 3.2) * min(1. / sqrt(k), 3.) * dust * smoothstep(-.4, 1.5, s) * (.35 + .65 * smoothstep(0., 16., s)) * .10 * smoothstep(1.5, 6., length(vAt - cameraPosition));
        gl_FragColor = vec4(vec3(1., .82, .56) * a, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(g, m); mesh.name = 'Light wells'; mesh.renderOrder = 5; mesh.userData.skipGtao = true
  return { mesh, update: time => { uniforms.uClock.value = time } }
}

/** Air of the rooms for the camera pipeline: lamp smoke, and the dusty beam of the shaft. */
export const PYRAMID_AIR = {
  lo: [chamber.x0, 2, -chamber.half], hi: [court.x - 1, 80, SHAFT_END.roof],
  light: `
    ${SHAFT_BEAM}
    vec3 roomLight(vec3 p) {
      bool chamber_ = p.x < ${f(chamber.x1)} && p.y > ${f(chamber.floor)} && p.y < ${f(chamber.top)} && p.z < ${f(chamber.half)};
      float up = p.y - ${f(gallery.low)} - (${f(gallery.from)} - p.x) * ${f(GALLERY_SLOPE)};
      bool gallery_ = p.x > ${f(gallery.to)} && p.x < ${f(gallery.from)} && abs(p.z) < 5.6 && up > 0. && up < 19.;
      float rise = p.y - ${f(shaft.floor)} - (p.z - ${f(shaft.from)}) * ${f(shaft.slope)};
      bool shaft_ = p.z > ${f(chamber.half - .1)} && abs(p.x - ${f(shaft.x)}) < 5. && rise > 0. && rise < ${f(shaft.tall)};
      if (!chamber_ && !gallery_ && !shaft_) return vec3(0.);
      float smoke = .45 + 1.6 * n3(p * .16 + vec3(uClock * .06, -uClock * .08, 0.)) * n3(p * .47 - vec3(0., uClock * .12, 0.));
      vec3 sum = vec3(.60, .33, .15) * .0011 * smoke;
      sum += vec3(1., .80, .54) * shaftBeam(p) * smoke * (shaft_ ? .0035 : .0125);
      return sum;
    }`,
}
export const updateFlicker = time => flicker.value.set(...[0, 1.7, 3.1, 4.6].map(p => 1 + .10 * Math.sin(time * 8.3 + p * 3) + .08 * Math.sin(time * 14.9 + p * 7) + .05 * Math.sin(time * 23.7 + p)))
