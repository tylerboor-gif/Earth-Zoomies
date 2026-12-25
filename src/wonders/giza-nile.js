import * as THREE from 'three'
import { STONE_NOISE } from './stone.js'
import { gizaTerrain } from './giza-layout.js'
import { NILE } from './giza-boats.js'

// The river in the morning: slow, brown-green and nearly smooth. It mirrors the photographed sky, the trees of
// both banks and the pyramids, worked out ray by ray, so no second picture of the world has to be drawn.

const WAKES = 8, MAP = { x: 340, z: -760, w: 560, d: 1520 }

/** How deep the water is, for its colour and the foam at the edge. */
function depthMap() {
  const w = 256, h = 512, data = new Uint8Array(w * h * 4)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data.set([Math.max(0, Math.min(255, (NILE - gizaTerrain(MAP.x + (i + .5) * MAP.w / w, MAP.z + (j + .5) * MAP.d / h) + .4) * 60)), 0, 0, 255], (j * w + i) * 4)
  const t = new THREE.DataTexture(data, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t
}

export function createNile({ sky, sun, low = false }) {
  const s = sky.uniforms, depth = depthMap(), g = new THREE.PlaneGeometry(700, 3600, low ? 40 : 90, low ? 90 : 200).rotateX(-Math.PI / 2).translate(660, NILE, 0)
  const uniforms = {
    uClock: { value: 0 }, uSun: { value: sun }, uDepth: { value: depth }, uZenith: s.uZenith, uHorizon: s.uHorizon, uGlow: s.uGlow, uPhoto: s.uPhoto, uHasPhoto: s.uHasPhoto, uGain: s.uGain, uTurn: s.uTurn, uLift: s.uLift,
    uFog: { value: 0 }, uPilot: { value: new THREE.Vector4(0, 999, 0, 0) }, uWake: { value: Array.from({ length: WAKES }, () => new THREE.Vector4(0, -9999, 1, 0)) },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `uniform float uClock; uniform vec4 uPilot; varying vec3 vPos;
      void main() {
        vec3 p = position; float near = 1. - smoothstep(1., 30., max(uPilot.y - ${NILE.toFixed(1)}, 0.)), r = length(p.xz - uPilot.xz), fast = clamp(uPilot.w / 140., 0., 1.);
        p.y += sin(p.z * .11 - uClock * .9 + p.x * .05) * .035;
        if (near > .01 && r < 60.) p.y += near * (-exp(-r * r / 60.) * (.4 + fast) + sin(r * .8 - uClock * 8.) * exp(-r / 16.) * .28);
        vPos = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `uniform float uClock, uFog, uGain, uTurn; uniform vec2 uLift; uniform vec3 uSun, uZenith, uHorizon, uGlow; uniform sampler2D uPhoto, uDepth; uniform bool uHasPhoto; uniform vec4 uPilot, uWake[${WAKES}]; varying vec3 vPos; ${STONE_NOISE}
      vec3 heaven(vec3 r) {
        float y = max(r.y, .0); vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-.02, .75, y), .55));
        if (uHasPhoto) {
          float rise = asin(clamp(y, 0., 1.)) * .63661977; rise = rise < uLift.x ? rise * uLift.y / uLift.x : uLift.y + (rise - uLift.x) * (1. - uLift.y) / (1. - uLift.x);
          col = mix(col, textureLod(uPhoto, vec2(atan(r.z, r.x) * .15915494 + .5 + uTurn, rise), 2.5).rgb * uGain, smoothstep(-.005, .12, y));
        }
        return col;
      }
      // where a ray meets a pyramid: how far, and which face, or -1
      vec4 pyramid(vec3 o, vec3 d, vec3 at, float a, float tall) {
        o -= at; float t0 = 0., t1 = 1e5, k = a / tall; vec3 n = vec3(0.);
        for (int i = 0; i < 4; i++) { vec3 m = i == 0 ? vec3(1., k, 0.) : i == 1 ? vec3(-1., k, 0.) : i == 2 ? vec3(0., k, 1.) : vec3(0., k, -1.); float f = a - dot(m, o), v = dot(m, d); if (abs(v) < 1e-4) { if (f < 0.) return vec4(-1.); continue; } float t = f / v; if (v < 0.) { if (t > t0) { t0 = t; n = m; } } else t1 = min(t1, t); }
        return t0 < t1 && t0 > 0. && o.y + d.y * t0 > 0. ? vec4(t0, normalize(n)) : vec4(-1.);
      }
      float swell(vec2 p) { return sNoise(p * vec2(.32, .13) + vec2(uClock * .05, uClock * .22)) * .62 + sNoise(p * vec2(1.1, .55) + vec2(-uClock * .1, uClock * .45)) * .26 + sNoise(p * vec2(3.4, 2.1) + uClock * .5) * .08; }
      void main() {
        vec3 eye = cameraPosition - vPos; float far = length(eye); eye /= far; vec2 p = vPos.xz;
        float deep = texture2D(uDepth, clamp((p - vec2(${MAP.x}., ${MAP.z}.)) / vec2(${MAP.w}., ${MAP.d}.), 0., 1.)).r * 4.25 - .4; if (abs(p.y) > 750.) deep = 3.;
        // cat's paws: light airs roughen some reaches and leave others like oil
        float air = smoothstep(.40, .70, sFbm(p * vec2(.011, .006) + uClock * .008)), rough = (.16 + .95 * air) * (1. - .72 * smoothstep(40., 700., far));
        float s0 = swell(p); vec2 slope = vec2(s0 - swell(p + vec2(.3, 0.)), s0 - swell(p + vec2(0., .3))) * rough * .75;
        float lowly = 1. - smoothstep(1., 30., max(uPilot.y - ${NILE.toFixed(1)}, 0.)), foam = 0., fast = clamp(uPilot.w / 120., 0., 1.); vec2 q = p - uPilot.xz; float r = length(q);
        if (lowly > .01 && r < 90.) { slope += q / max(r, .5) * sin(r * 1.3 - uClock * 9.) * exp(-r / (11. + 10. * fast)) * lowly * (.3 + .5 * fast); foam += lowly * (.2 + fast) * smoothstep(10., 2., r) * smoothstep(.42, .75, sNoise(p * 2.6 + uClock * 3.)); }
        for (int i = 0; i < ${WAKES}; i++) { vec4 w = uWake[i]; if (w.w < .01) continue; vec2 d = p - w.xy; float k = length(d), ring = exp(-pow((k - w.z) / 3.4, 2.)); slope += d / max(k, .5) * sin((k - w.z) * 1.4) * ring * w.w * .4; foam += ring * w.w * .5 * smoothstep(.45, .8, sNoise(p * 2.2 + uClock)); }
        vec3 n = normalize(vec3(slope.x, 1., slope.y)), d = reflect(-eye, n); d.y = abs(d.y) + .004; d = normalize(d);
        vec3 seen = heaven(d);
        // the far trees, dark and green, and through the gaps the pyramids
        vec3 stone = vec3(.40, .315, .205); float best = 1e5;
        for (int i = 0; i < 3; i++) { vec3 at = i == 0 ? vec3(0.) : i == 1 ? vec3(-295., 0., 255.) : vec3(-520., 0., 470.); float a = i == 0 ? 115. : i == 1 ? 100. : 54., h = i == 0 ? 146.6 : i == 1 ? 136. : 66.; vec4 hit = pyramid(vPos, d, at, a, h); if (hit.x > 0. && hit.x < best) { best = hit.x; seen = mix(stone * (.34 + 2.3 * max(dot(hit.yzw, uSun), 0.) * vec3(1.12, .92, .68)), uHorizon, 1. - exp(-hit.x * .00055)); } }
        bool west = d.x < 0.; float wall = west ? 352. : 800., t = (wall - p.x) / d.x, h = ${NILE.toFixed(1)} + d.y * t, z = p.y + d.z * t;
        float quay = west ? smoothstep(-84., -78., z) * smoothstep(182., 176., z) : 0., crowns = mix(5. + 9. * sFbm(vec2(z * .06, west ? 1. : 5.)) + 3. * sNoise(vec2(z * .4, 2.)), 1.6, quay);
        float leaf = smoothstep(crowns + 1. + t * .008, crowns - 1. - t * .008, h) * step(0., t); seen = mix(seen, mix(mix(vec3(.052, .058, .026), stone, quay), uHorizon, 1. - exp(-t * .0011)), leaf * .94);
        float facing = max(dot(n, eye), 0.), F = .035 + .965 * pow(1. - facing, 4.6);
        float silt = sFbm(p * vec2(.05, .018) + uClock * .004); vec3 body = mix(vec3(.165, .125, .068), mix(vec3(.040, .047, .032), vec3(.062, .062, .036), silt), smoothstep(.05, 1.7, deep));
        vec3 col = mix(body, seen, F), white = uHorizon * .5 + uGlow * .28;
        float glint = max(dot(d, uSun), 0.); col += uGlow * (pow(glint, 900.) * 7. + pow(glint, 90.) * .32) * (1. - leaf);
        // damp mud shines through and a thin line of froth lies along the shore
        foam += smoothstep(.16, .02, abs(deep - .07 - .05 * sNoise(p * .6 + uClock * .2))) * smoothstep(.35, .7, sNoise(p * 2.1)) * .35;
        col = mix(col, white, clamp(foam, 0., .85)); col = mix(col, uHorizon, 1. - exp(-far * far * uFog * uFog));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(g, material); mesh.name = 'The Nile'; mesh.receiveShadow = false
  let next = 0, lastX = 0, lastZ = 0
  return {
    mesh, uniforms,
    update(time, pilot, dt) {
      uniforms.uClock.value = time; for (const w of uniforms.uWake.value) { w.w *= Math.exp(-dt * .6); w.z += dt * 6 }
      if (!pilot) { uniforms.uPilot.value.y = 999; return }
      const { x, y, z } = pilot, up = y - NILE; uniforms.uPilot.value.set(x, y, z, pilot.speed ?? 0)
      if (up < 12 && x > 350 && x < 800 && Math.hypot(x - lastX, z - lastZ) > 8) { uniforms.uWake.value[next].set(x, z, 1.5, 1 - up / 12); next = (next + 1) % WAKES; lastX = x; lastZ = z }
    },
    dispose() { depth.dispose() },
  }
}

/** Kites and falcons circling on the warm air over the pyramids. */
export function createFalcons(count) {
  const wing = s => [[s * .10, 0, .30, s * .62, .10, .16, s * .10, 0, -.18], [s * .62, .10, .16, s * .60, .10, -.16, s * .10, 0, -.18], [s * .62, .10, .16, s * 1.25, .04, -.20, s * .60, .10, -.16]], fix = s => wing(s).flatMap(t => s < 0 ? t : [t[0], t[1], t[2], t[6], t[7], t[8], t[3], t[4], t[5]])
  const verts = [...fix(1), ...fix(-1), 0, .03, .56, .11, 0, .1, -.11, 0, .1, .11, 0, .1, .07, 0, -.35, -.11, 0, .1, -.11, 0, .1, .07, 0, -.35, -.07, 0, -.35, 0, 0, -.3, .2, 0, -.72, -.2, 0, -.72]
  const g = new THREE.InstancedBufferGeometry(), centre = [], orbit = []; g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.instanceCount = count
  for (let i = 0; i < count; i++) { const h = k => { const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5; return v - Math.floor(v) }; centre.push(40 + (h(1) - .5) * 260, 80 + h(2) * 95, 20 + (h(3) - .5) * 240); orbit.push(34 + h(4) * 70, (h(5) > .5 ? 1 : -1) * (.10 + h(6) * .10), h(7) * 6.283, h(8)) }
  g.setAttribute('aCentre', new THREE.InstancedBufferAttribute(new Float32Array(centre), 3)); g.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(new Float32Array(orbit), 4))
  const uniforms = { uClock: { value: 0 } }, material = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aCentre; attribute vec4 aOrbit; uniform float uClock; varying float vLit;
      void main() {
        float a = aOrbit.z + uClock * aOrbit.y, dir = sign(aOrbit.y), beat = smoothstep(.5, .9, sin(uClock * .35 + aOrbit.z * 7.)); vec3 p = position * 1.5;
        p.y += sin(uClock * 7. + aOrbit.w * 40.) * .5 * abs(position.x) * beat; p.y -= p.x * dir * .35;
        float h = -a + (dir > 0. ? 0. : 3.14159), c = cos(h), s = sin(h); p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
        vLit = .5 + position.y * 3.; gl_Position = projectionMatrix * viewMatrix * vec4(aCentre + vec3(cos(a) * aOrbit.x, sin(a * 2. + aOrbit.z) * 4., sin(a) * aOrbit.x) + p, 1.);
      }`,
    fragmentShader: 'varying float vLit; void main() { gl_FragColor = vec4(mix(vec3(.055, .036, .022), vec3(.20, .13, .075), vLit), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  })
  const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.userData.skipGtao = true; mesh.name = 'Falcons'
  return { mesh, update: time => { uniforms.uClock.value = time } }
}
