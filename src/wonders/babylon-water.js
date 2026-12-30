import * as THREE from 'three'
import { randomFrom } from './masonry.js'

// Falling water: sheets that leave a lip and tear into threads, and the mist where they land.

function sheet(width, rise, run) {
  const across = 8, down = Math.max(10, Math.min(28, Math.round(rise))), v = [], uv = [], index = []
  for (let i = 0; i <= down; i++) { const t = i / down, d = 1 - t; for (let k = 0; k <= across; k++) { const u = k / across; v.push((u - .5) * width * (1 + d * .16), t * rise, d ** .52 * run + Math.sin(u * Math.PI) * .12); uv.push(u, t); if (i && k) { const q = i * (across + 1) + k, a = q - across - 2; index.push(a, q - 1, a + 1, q - 1, q, a + 1) } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); return g
}

/** falls: { x, z, y0, y1, width, run, yaw = 0, light = 1 }. Water drops from y1 to y0 and lands `run` metres out. */
export function createFalls(group, falls, clock, { low = false, name = 'Waterfalls' } = {}) {
  const uniforms = { time: clock }, position = [], uv = [], extra = [], index = []
  for (const { x, z, y0, y1, width, run, yaw = 0, light = 1 } of falls) {
    const g = sheet(width, y1 - y0, run).rotateY(yaw).translate(x, y0, z), at = position.length / 3
    position.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); for (let i = 0; i < g.attributes.position.count; i++) extra.push(y1 - y0, width, light); for (const i of g.index.array) index.push(at + i)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('fall', new THREE.Float32BufferAttribute(extra, 3)); g.setIndex(index)
  const water = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 fall; uniform float time; varying vec2 vUv; varying vec3 vFall; varying float vDrop;
      void main() { vUv = uv; vFall = fall; vDrop = 1. - uv.y; vec3 p = position; p.xz += sin(uv.y * fall.x * 1.1 + time * 7. + uv.x * 9. + p.x) * .05 * vDrop; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float time; varying vec2 vUv; varying vec3 vFall; varying float vDrop;
      float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main() {
        // threads: fine across, long down, stretching as the water gathers speed
        float down = vDrop * vFall.x, y = sqrt(down + .2) * 1.9 - time * 2.6, across = vUv.x * vFall.y;
        float threads = n(vec2(across * 8., y * .7)) * .5 + n(vec2(across * 21., y * 1.7)) * .32 + n(vec2(across * 47., y * 3.4)) * .18;
        float clumps = n(vec2(across * 1.7, y * 1.25 + 5.)), torn = smoothstep(0., 9., down);
        float white = smoothstep(.34, .78, threads * .72 + clumps * .34 + torn * .10);
        float rim = min(vUv.x, 1. - vUv.x) * vFall.y, edge = smoothstep(0., .34, rim + (threads - .5) * .5);
        float gaps = mix(1., smoothstep(.22, .55, threads * .6 + clumps * .5), torn);
        vec3 col = mix(vec3(.17, .26, .27), vec3(.98, 1.02, 1.03), white) * vFall.z;
        float alpha = edge * gaps * mix(.34, .90, white) * (1. - .30 * smoothstep(.75, 1., vDrop));
        if (alpha < .01) discard; gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  water.renderOrder = 3; water.userData.skipGtao = true; water.name = name; group.add(water)

  // mist: soft puffs that rise and drift off where the water lands
  const per = low ? 12 : 30, at = [], seed = [], r = randomFrom(9913)
  for (const { x, z, y0, y1, width, run, yaw = 0, light = 1 } of falls) for (let i = 0; i < per; i++) { const u = (r() - .5) * (width + 1.6), w = run + (r() - .4) * 2.2; at.push(x + Math.cos(yaw) * u + Math.sin(yaw) * w, y0 + .1 + r() * .7, z - Math.sin(yaw) * u + Math.cos(yaw) * w); seed.push(r(), 1.4 + r() * 1.7 + Math.min(2, (y1 - y0) * .06), light) }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); m.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 3))
  const mist = new THREE.Points(m, new THREE.ShaderMaterial({
    uniforms: { time: clock, uScale: { value: 800 } }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 seed; uniform float time, uScale; varying float vAlpha, vTurn, vLight;
      void main() {
        float life = fract(time * (.16 + seed.x * .12) + seed.x * 7.3); vec3 p = position; p.y += life * (1.6 + seed.x * 2.2);
        p.x += sin(time * .7 + seed.x * 19.) * .4 + life * .7; p.z += cos(time * .6 + seed.x * 13.) * .35 + life * .5;
        vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = min(seed.y * (1. + life * 1.5) * uScale / max(1., -v.z), 260.);
        vTurn = seed.x * 40.; vLight = seed.z; vAlpha = sin(life * 3.14159) * .15 * smoothstep(1.5, 6., -v.z) * (1. - smoothstep(160., 340., -v.z));
      }`,
    fragmentShader: `varying float vAlpha, vTurn, vLight; float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main() { vec2 q = gl_PointCoord - .5; float d = length(q), puff = smoothstep(.5, .05, d + (n(q * 5. + vTurn) - .5) * .30); if (puff < .01) discard; gl_FragColor = vec4(vec3(.92, .94, .93) * vLight, puff * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mist.frustumCulled = false; mist.renderOrder = 4; mist.name = 'Mist'; group.add(mist)
  return { update(pixels) { mist.material.uniforms.uScale.value = pixels } }
}

/** Lotus flowers and leaves on still water. pads and flowers are rows for scatter. */
export function lotusPad() {
  const g = new THREE.CircleGeometry(1, 22, .16, Math.PI * 2 - .32).rotateX(-Math.PI / 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const d = Math.hypot(p.getX(i), p.getZ(i)); p.setY(i, d * d * .07 + (d > .9 ? .035 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 7) : 0)) }
  g.computeVertexNormals(); g.deleteAttribute('uv'); return g
}
export function lotusFlower() {
  const v = [], c = [], index = []
  for (const [n, out, up, tone] of [[9, .62, .20, 0], [8, .46, .42, .5], [6, .26, .54, 1]]) for (let i = 0; i < n; i++) {
    const a = (i + tone * .5) / n * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), at = v.length / 3
    for (const [t, w] of [[0, .03], [.45, .15], [.8, .10], [1, 0]]) for (const s of [-1, 1]) { const d = out * t, y = up * t ** 1.4 + .05; v.push(cx * d - cz * w * s, y + w * .25, cz * d + cx * w * s); const pink = .35 + .65 * t; c.push(.95, .80 - .42 * pink * (1 - tone * .4), .84 - .30 * pink * (1 - tone * .4)) }
    for (let k = 0; k < 3; k++) { const q = at + k * 2; index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(index); g.computeVertexNormals(); return g
}
