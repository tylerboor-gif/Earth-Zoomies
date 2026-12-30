import * as THREE from 'three'
import { STONE_NOISE } from './stone.js'

// The beacon: a real volume of flame you can fly through, with embers, smoke and glowing lamps.

const VERTEX = 'varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'

/** Flame marched inside an upright box. centre is its foot, radius and height its size in metres. */
export function createFlame(centre, radius, height, { steps = 26 } = {}) {
  const uniforms = { uClock: { value: 0 }, uFoot: { value: centre.clone() }, uSize: { value: new THREE.Vector2(radius, height) } }
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: VERTEX,
    fragmentShader: `
      uniform float uClock; uniform vec3 uFoot; uniform vec2 uSize; varying vec3 vAt;
      float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + 1.), f.x), f.y), f.z); }
      float heat(vec3 q) {
        // q: xz in radii, y 0..1. A ring of flame that leans inwards and closes into one tongue.
        float t = uClock;
        vec3 flow = vec3(q.x * 2.2, q.y * 3.1 - t * 1.75, q.z * 2.2);
        float turb = n3(flow) * .6 + n3(flow * 2.3 + 5.) * .28 + n3(flow * 5.1 - t * .6) * .14 - .5;
        float sway = .16 * q.y * sin(t * 1.9 + q.y * 3.);
        float r = length(q.xz + vec2(sway, sway * .6)) + turb * (.24 + .5 * q.y);
        float ringAt = mix(.74, .0, smoothstep(0., .42, q.y)), thick = mix(.24, .52, smoothstep(0., .4, q.y)) * (1.08 - q.y);
        float body = 1. - smoothstep(0., thick, abs(r - ringAt));
        return body * smoothstep(-.02, .05, q.y) * (1. - smoothstep(.45, 1., q.y + turb * .55));
      }
      void main() {
        vec3 dir = normalize(vAt - cameraPosition), size = vec3(uSize.x, uSize.y, uSize.x);
        vec3 lo = uFoot - vec3(uSize.x, 0., uSize.x), hi = uFoot + size;
        vec3 a = (lo - cameraPosition) / dir, b = (hi - cameraPosition) / dir, near = min(a, b);
        float t0 = max(0., max(near.x, max(near.y, near.z))), t1 = length(vAt - cameraPosition);
        float ds = (t1 - t0) / ${steps}., jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + uClock * 7.);
        vec3 sum = vec3(0.); float clear = 1.;
        for (int i = 0; i < ${steps}; i++) {
          vec3 q = (cameraPosition + dir * (t0 + (float(i) + jitter) * ds) - uFoot) / size;
          float h = heat(q);
          if (h < .01) continue;
          float hot = h * (1.25 - q.y);
          vec3 c = mix(vec3(1.5, .16, .012), vec3(3.4, 1.15, .13), smoothstep(.1, .62, hot));
          c = mix(c, vec3(5.2, 3.1, 1.15), smoothstep(.66, 1.12, hot));
          float take = 1. - exp(-h * ds * 1.3);
          sum += c * .8 * take * clear; clear *= 1. - take * .75;
        }
        if (clear > .995) discard;
        gl_FragColor = vec4(sum, 1. - clear);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(radius * 2, height, radius * 2).translate(centre.x, centre.y + height / 2, centre.z), material)
  mesh.renderOrder = 6; mesh.name = 'Beacon flame'
  return { mesh, update: time => { uniforms.uClock.value = time } }
}

function points(count, seeds, uniforms, vertex, fragment, name, additive = true) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
  const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, vertexShader: `attribute vec4 seed; uniform float uClock, uScale; varying float vLife; varying vec4 vSeed; ${vertex}`,
    fragmentShader: `uniform float uClock; varying float vLife; varying vec4 vSeed; ${STONE_NOISE} void main() { ${fragment}
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` })
  const mesh = new THREE.Points(g, m)
  mesh.frustumCulled = false; mesh.name = name
  return mesh
}

export function createEmbers(centre, count = 220) {
  const seeds = new Float32Array(count * 4).map(() => Math.random())
  const uniforms = { uClock: { value: 0 }, uScale: { value: 1 }, uFrom: { value: centre } }
  const mesh = points(count, seeds, uniforms, `uniform vec3 uFrom;
    void main() {
      vLife = fract(uClock * (.10 + seed.y * .09) + seed.x); vSeed = seed;
      float a = seed.z * 6.283 + uClock * (seed.w - .5), r = 4.2 * (1. - vLife * .6) * sqrt(seed.w), out_ = smoothstep(.28, 1., vLife);
      vec3 p = uFrom + vec3(cos(a) * r + out_ * (16. + seed.y * 26.) , min(vLife * 26., 9. + seed.y * 2.) + out_ * (seed.z * 16. - 3.), sin(a) * r + out_ * (seed.x - .3) * 22.);
      p += vec3(sin(uClock * 2. + seed.x * 40.), cos(uClock * 1.7 + seed.y * 30.), sin(uClock * 1.4 + seed.z * 50.)) * .5;
      vec4 v = viewMatrix * vec4(p, 1.);
      gl_Position = projectionMatrix * v; gl_PointSize = clamp(150. / -v.z, 1.2, 9.);
    }`, `float d = length(gl_PointCoord - .5), glow = exp(-d * d * 22.) * smoothstep(0., .06, vLife) * (1. - smoothstep(.55, 1., vLife));
      gl_FragColor = vec4(mix(vec3(5., 2.1, .5), vec3(2.4, .4, .05), vLife) * glow, 1.);`, 'Beacon embers')
  mesh.renderOrder = 7
  return { mesh, update: time => { uniforms.uClock.value = time } }
}

/** Smoke pulled off the roof by the sea wind, lit from below by the fire. */
export function createSmoke(centre, count = 46) {
  const seeds = new Float32Array(count * 4).map((_, i) => (i % 4 ? Math.random() : i / 4 / count))
  const uniforms = { uClock: { value: 0 }, uScale: { value: 900 }, uFrom: { value: centre }, uLit: { value: new THREE.Color(.9, .34, .10) }, uAir: { value: new THREE.Color(.085, .068, .085) } }
  const mesh = points(count, seeds, uniforms, `uniform vec3 uFrom;
    void main() {
      vLife = fract(uClock * .034 + seed.x); vSeed = seed;
      vec3 p = uFrom + vec3(4. + vLife * 150., pow(vLife, .7) * 58. + (seed.y - .5) * 10. * vLife, vLife * 46. + (seed.z - .5) * 20. * vLife);
      vec4 v = viewMatrix * vec4(p, 1.);
      gl_Position = projectionMatrix * v; gl_PointSize = min((7. + vLife * 46.) * uScale / -v.z, 620.);
    }`, `vec2 q = gl_PointCoord - .5; float c = cos(vSeed.y * 6.3 + uClock * .05), s = sin(vSeed.y * 6.3 + uClock * .05); q = mat2(c, -s, s, c) * q;
      float d = length(q), puff = sFbm(q * 3.6 + vSeed.zw * 17.) ;
      float a = smoothstep(.5, .08, d + (puff - .5) * .42) * smoothstep(0., .05, vLife) * pow(1. - vLife, 1.5) * .34;
      if (a < .004) discard;
      gl_FragColor = vec4(mix(uAir * (.7 + puff * .8), uLit, exp(-vLife * 15.) * .8), a);`, 'Beacon smoke', false)
  mesh.material.fragmentShader = mesh.material.fragmentShader.replace('uniform float uClock;', 'uniform float uClock; uniform vec3 uLit, uAir;')
  mesh.renderOrder = 5
  return { mesh, uniforms, update: time => { uniforms.uClock.value = time } }
}

/** Oil lamps seen from afar: rows of [x, y, z, size, warmth 0..1]. pull draws them in front of what they sit on. */
export function createLamps(rows, { pull = .0004 } = {}) {
  const seeds = new Float32Array(rows.length * 4), g = new Float32Array(rows.length * 3)
  rows.forEach(([x, y, z, size, warm = .5], i) => { g.set([x, y, z], i * 3); seeds.set([size, warm, (i * .618) % 1, 0], i * 4) })
  const uniforms = { uClock: { value: 0 }, uScale: { value: 900 }, uPull: { value: pull } }
  const mesh = points(rows.length, seeds, uniforms, `uniform float uPull;
    void main() {
      vSeed = seed; vec4 v = viewMatrix * vec4(position, 1.);
      vLife = clamp(seed.x * uScale / -v.z / 5., .25, 1.);
      gl_Position = projectionMatrix * v; gl_Position.z -= uPull * gl_Position.w; gl_PointSize = clamp(seed.x * uScale / -v.z, 2.4, 90.);
    }`, `float d = length(gl_PointCoord - .5) * 2., flick = .86 + .14 * sin(uClock * (7. + vSeed.z * 6.) + vSeed.z * 60.);
      float glow = exp(-d * d * 7.) * .75 + exp(-d * d * 60.) * 3.4;
      gl_FragColor = vec4(mix(vec3(1.5, .5, .10), vec3(1.6, .86, .34), vSeed.y) * glow * flick * vLife * (1. - smoothstep(.8, 1., d)), 1.);`, 'Oil lamps')
  mesh.geometry.setAttribute('position', new THREE.BufferAttribute(g, 3))
  mesh.renderOrder = 4
  return { mesh, uniforms, update: time => { uniforms.uClock.value = time } }
}
