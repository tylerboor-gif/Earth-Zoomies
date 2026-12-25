import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { gizaNoise as noise } from './giza-layout.js'
import { randomFrom } from './masonry.js'
import { bladeTexture, creeper, foliageMaterial, leafTexture, leafTree, rock, scatter, tuft } from './flora.js'
import { scatterByDistance } from './detail.js'
import { STONE_NOISE } from './stone.js'
import { ALTAR, BROOK_LEVEL, CAUSEWAY, LONE, TEMPLE, artemisTerrain, brook, gardenHeight, woodsPlan } from './artemis-layout.js'

// The flooded meadows of the Kaystros in spring: still water that mirrors the temple, reeds and water
// lilies, almond trees in blossom, poppies, and the animals of the goddess, deer and cranes.

const TAU = Math.PI * 2

/** Grid lines that are fine in the middle and widen outwards, so that one sheet reaches the hills without seams. */
function axis(from, to, step, reach) {
  const out = []; for (let v = from; v <= to + .01; v += step) out.push(v)
  const grow = (start, sign) => { const line = []; for (let v = start, s = step; Math.abs(v) < reach;) { s *= 1.07; v += sign * s; line.push(v) } return line }
  return [...grow(from, -1).reverse(), ...out, ...grow(out.at(-1), 1)]
}

function sheet(xs, zs, make) {
  const w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, [y, bare, green] = make(x, z)
    position.set([x, y, z], i * 3); color.set([1, bare, green], i * 3)
    if (row && col) index.push(i - w - 1, i - 1, i - w, i - 1, i, i - w)
  }))
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  return g
}

/** Poppies, asphodel or blossoms painted on a card. */
function flowerTexture(draw, count, seed, stem = '#5d7a34') {
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256
  const c = canvas.getContext('2d'), r = randomFrom(seed); c.fillStyle = 'rgba(96,124,52,.01)'; c.fillRect(0, 0, 256, 256)
  for (let i = 0; i < count; i++) { const x = 30 + r() * 196, y = 26 + r() * 130; c.strokeStyle = stem; c.lineWidth = 3; c.beginPath(); c.moveTo(128 + (x - 128) * .5, 256); c.quadraticCurveTo(x, 200, x, y); c.stroke(); draw(c, x, y, r) }
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}

/** Depth of the water, for its colour near the shore. */
function depthMap() {
  const w = 512, h = 512, data = new Uint8Array(w * h * 4)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data.set([Math.max(0, Math.min(255, -artemisTerrain(-560 + (i + .5) * 1000 / w, -400 + (j + .5) * 800 / h) * 100)), 0, 0, 255], (j * w + i) * 4)
  const t = new THREE.DataTexture(data, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t
}

const WAKES = 6
/** Still, shallow water. It mirrors the temple, the trees and the sky; a low pilot sends rings across it. */
function createWater(hidden, mirrorOnly, { width, height }, horizon) {
  const depth = depthMap(), mirror = new Reflector(new THREE.PlaneGeometry(6400, 6400), {
    textureWidth: width, textureHeight: height, multisample: 0, clipBias: .02,
    shader: {
      name: 'MarshWater', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uClock: { value: 0 }, uDepth: { value: null }, uHorizon: { value: new THREE.Color(...horizon) }, uFog: { value: 0 }, uPilot: { value: new THREE.Vector4(0, 999, 0, 0) }, uWake: { value: Array.from({ length: WAKES }, () => new THREE.Vector4(0, -9999, 1, 0)) } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vAt; varying vec3 vPos; void main() { vAt = textureMatrix * vec4(position, 1.); vPos = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse, uDepth; uniform float uClock, uFog; uniform vec3 uHorizon; uniform vec4 uPilot, uWake[${WAKES}]; varying vec4 vAt; varying vec3 vPos; ${STONE_NOISE}
        float swell(vec2 p) { return sNoise(p * .55 + vec2(uClock * .32, uClock * .1)) * .55 + sNoise(p * 1.9 - vec2(uClock * .2, uClock * .5)) * .22 + sNoise(p * 5.3 + uClock * .7) * .05; }
        void main() {
          vec3 eye = cameraPosition - vPos; float far = length(eye); eye /= far; vec2 p = vPos.xz;
          float deep = texture2D(uDepth, clamp((p + vec2(560., 400.)) / vec2(1000., 800.), 0., 1.)).r * 2.55;
          // light airs ruffle patches of the water and leave the rest like glass
          float breath = .25 + 1.5 * smoothstep(.48, .74, sFbm(p * .013 + uClock * .006)), calm = breath * (1. - smoothstep(30., 420., far) * .8);
          float s0 = swell(p); vec2 slope = vec2(s0 - swell(p + vec2(.25, 0.)), s0 - swell(p + vec2(0., .25))) * calm * .55;
          float low = 1. - smoothstep(1., 26., max(uPilot.y, 0.)), foam = 0.;
          vec2 q = p - uPilot.xz; float r = length(q), fast = clamp(uPilot.w / 120., 0., 1.);
          if (low > .01 && r < 80.) { float ring = sin(r * 1.5 - uClock * 9.) * exp(-r / (10. + 10. * fast)) * low; slope += q / max(r, .5) * ring * (.34 + .5 * fast); foam += low * (.2 + fast) * smoothstep(9., 2., r) * smoothstep(.42, .75, sNoise(p * 3.2 + uClock * 3.)); }
          for (int i = 0; i < ${WAKES}; i++) { vec4 w = uWake[i]; if (w.w < .01) continue; vec2 d = p - w.xy; float k = length(d); slope += d / max(k, .5) * sin((k - w.z) * 1.5) * exp(-pow((k - w.z) / 3.2, 2.)) * w.w * .4; }
          vec4 at = vAt; at.xy += slope * vec2(.16, .22) * at.w * min(1., 26. / far + .25);
          vec3 up = normalize(vec3(slope.x, 1., slope.y)); float F = mix(.06, 1., pow(1. - max(dot(up, eye), 0.), 3.4));
          float silt = sFbm(p * .09) * .5 + sNoise(p * 1.3) * .12;
          vec3 body = mix(vec3(.125, .115, .062), vec3(.020, .036, .030), smoothstep(.0, 1.15, deep + silt * .5 - .2));
          // a skin of duckweed in the quiet corners
          float weed = smoothstep(.56, .66, sFbm(p * .045 + 7.) * .72 + sNoise(p * .7) * .22) * smoothstep(1.05, .55, deep) * smoothstep(.36, .52, sNoise(p * 4.) * .5 + sNoise(p * 11.) * .5 + .08) * (1. - low * smoothstep(16., 5., r));
          vec3 col = mix(body, texture2DProj(tDiffuse, at).rgb, F * (1. - weed * .92)); col = mix(col, vec3(.135, .185, .045) * (.75 + .5 * sNoise(p * 7.)), weed * .85) + vec3(.55, .56, .55) * foam;
          col = mix(col, uHorizon, 1. - exp(-far * far * uFog * uFog));
          gl_FragColor = vec4(col, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  })
  const u = mirror.material.uniforms; u.uDepth.value = depth
  mirror.rotateX(-Math.PI / 2); mirror.name = 'Marsh water'; mirror.frustumCulled = false
  const reflect = mirror.onBeforeRender, eye = new THREE.Vector3()
  mirror.onBeforeRender = (renderer, scene, camera) => {
    eye.setFromMatrixPosition(camera.matrixWorld); if (eye.y < .02) return
    const back = hidden.filter(o => o.visible); for (const o of back) o.visible = false; for (const o of mirrorOnly) o.visible = true
    reflect.call(mirror, renderer, scene, camera)
    for (const o of back) o.visible = true; for (const o of mirrorOnly) o.visible = false
  }
  let next = 0, lastX = 0, lastZ = 0
  return {
    mesh: mirror, uniforms: u,
    update(time, pilot, dt) {
      u.uClock.value = time; for (const w of u.uWake.value) { w.w *= Math.exp(-dt * .7); w.z += dt * 6 }
      if (!pilot) { u.uPilot.value.y = 999; return }
      const { x, y, z } = pilot; u.uPilot.value.set(x, y, z, pilot.speed ?? 0)
      if (y < 7 && Math.hypot(x - lastX, z - lastZ) > 7) { u.uWake.value[next].set(x, z, 1.5, 1 - y / 7); next = (next + 1) % WAKES; lastX = x; lastZ = z }
    },
    dispose() { depth.dispose(); mirror.dispose() },
  }
}

/** Cranes crossing the marsh in a loose wedge, slow and high. */
function createFlock(material, count) {
  const body = new THREE.SphereGeometry(.17, 8, 6).scale(1, 1, 2.4), neck = new THREE.CylinderGeometry(.03, .06, .9, 6).rotateX(Math.PI / 2).translate(0, .02, .8), legs = new THREE.CylinderGeometry(.015, .02, .8, 5).rotateX(Math.PI / 2).translate(0, -.02, -.75)
  const wing = s => { const g = new THREE.PlaneGeometry(1.25, .5, 5, 1).rotateX(-Math.PI / 2).translate(.68, .05, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) * (1 - .35 * x) + .05 - .12 * x * x); p.setX(i, x * s) } if (s < 0) g.scale(1, 1, 1); g.computeVertexNormals(); return g }
  const geometry = mergeGeometries([body, neck, legs, wing(1), wing(-1)].map(g => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n }))
  const m = new THREE.MeshStandardMaterial({ color: '#c9cdd0', roughness: .8, side: THREE.DoubleSide }), clock = { value: 0 }
  m.onBeforeCompile = s => { s.uniforms.bClock = clock; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float bClock;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat bAway = max(abs(position.x) - .10, 0.); transformed.y += sin(bClock * 5.2 + instanceMatrix[3].x * .31 + instanceMatrix[3].z * .2 - bAway * 1.1) * bAway * .55;') }
  const mesh = new THREE.InstancedMesh(geometry, m, count), o = new THREE.Object3D(); mesh.name = 'Cranes in flight'; mesh.frustumCulled = false
  return {
    mesh,
    update(time) {
      clock.value = time
      for (let i = 0; i < count; i++) {
        const group = i < count * .6 ? 0 : 1, k = group ? i - Math.ceil(count * .6) : i, side = k % 2 ? 1 : -1, back = Math.ceil(k / 2), R = group ? 190 : 270, w = (group ? -.035 : .028) * time + group * 2.2 + (group ? 1 : -1) * back * 3.6 / R, q = R + side * back * 3.1
        o.position.set((group ? -120 : -30) + Math.cos(w) * q, (group ? 46 : 86) + Math.sin(time * .3 + k) * .8, (group ? 110 : 40) + Math.sin(w) * q * .8); o.rotation.set(0, Math.atan2(-Math.sin(w), .8 * Math.cos(w)) + (group ? Math.PI : 0), 0); o.scale.setScalar(1.7); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

/** Almond petals drifting down around the camera. */
function createPetals(count) {
  const g = new THREE.BufferGeometry(), r = randomFrom(9), seeds = new Float32Array(count * 3).map(() => r()); g.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const uniforms = { uClock: { value: 0 }, uEye: { value: new THREE.Vector3() }, uScale: { value: 900 }, uLight: { value: 1 } }
  const mesh = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `uniform float uClock, uScale; uniform vec3 uEye; varying float vTurn, vFade;
      void main() { vec3 box = vec3(64., 26., 64.), p = position * box + vec3(uClock * .9, -uClock * .75, uClock * .35) + vec3(sin(uClock * .9 + position.y * 40.), 0., cos(uClock * .7 + position.x * 40.)) * .7;
        p = mod(p - uEye + box * .5, box) - box * .5; vFade = 1. - smoothstep(18., 31., length(p.xz)); vTurn = uClock * (1.5 + position.x * 3.) + position.z * 40.; p += uEye;
        vFade *= smoothstep(0., .4, p.y) * (1. - smoothstep(16., 26., p.y)); vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = clamp(.075 * uScale / max(.1, -v.z), 1., 14.); if (vFade < .02) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: `uniform float uLight; varying float vTurn, vFade; void main() { vec2 p = gl_PointCoord - .5; float c = cos(vTurn), s = sin(vTurn); p = mat2(c, -s, s, c) * p; p.y *= 1.4 + .9 * sin(vTurn * 1.7); float d = length(p); if (d > .5) discard;
      gl_FragColor = vec4(mix(vec3(.95, .78, .80), vec3(.88, .50, .58), smoothstep(.2, .5, d)) * uLight, vFade * .92);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }))
  mesh.frustumCulled = false; mesh.name = 'Petals'
  return { mesh, uniforms }
}

export function createMarsh(group, mats, { low = false, high = false, horizon }) {
  const r = randomFrom(3565), hidden = [], mirrorOnly = [], byDistance = [], T = artemisTerrain
  const put = (geometry, material, rows, options = {}) => { const m = scatter(geometry, material, rows, options); group.add(m); if (options.small) hidden.push(m); return m }
  const single = (geometry, material, name, shadow = false) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.receiveShadow = true; m.castShadow = shadow; group.add(m); return m }

  // ---- land
  const k = low ? 6 : 3
  single(sheet(axis(-354, 246, k, 3300), axis(-150, 210, k, 3300), (x, z) => {
    const y = T(x, z), slope = Math.hypot(T(x + 2, z) - T(x - 2, z), T(x, z + 2) - T(x, z - 2)) / 4, wet = 1 - THREE.MathUtils.smoothstep(y, -.05, .55)
    return [y, Math.min(1, THREE.MathUtils.smoothstep(slope, .5, 1.1) + .8 * THREE.MathUtils.smoothstep(noise(x / 37 + 9, z / 37) * .6 + noise(x / 11, z / 11) * .4, .56, .72) * THREE.MathUtils.smoothstep(y, 12, 40) + (Math.abs(z) < CAUSEWAY.half && x > CAUSEWAY.x0 && x < CAUSEWAY.x1 ? .4 : 0)), (.72 + .6 * noise(x / 24 + 3, z / 24)) * (1 - wet * .9)]
  }), mats.ground, 'Flooded meadows')
  const water = createWater(hidden, mirrorOnly, { width: low ? 480 : high ? 1400 : 1024, height: low ? 270 : high ? 788 : 576 }, horizon); group.add(water.mesh)

  // ---- the garden's soil, with a brook
  const { garden, shrine } = TEMPLE, xs = [], zs = []; for (let x = garden.x0; x <= garden.x1; x += .75) xs.push(x); for (let z = -garden.half; z <= garden.half + .01; z += garden.half / 24) zs.push(z)
  single(sheet(xs, zs, (x, z) => { const d = Math.abs(z - brook(x)), y = gardenHeight(x, z); return [y, x < shrine.x - 9 ? .75 * (1 - THREE.MathUtils.smoothstep(d, 1.6, 3.4)) : .5, .45 + .8 * THREE.MathUtils.smoothstep(d, 2.4, 5)] }), mats.ground, 'Garden')
  {
    const from = garden.x0 + 11.5, to = shrine.x - 9.4, g = new THREE.PlaneGeometry(to - from, 7, 90, 1).rotateX(-Math.PI / 2).translate((from + to) / 2, BROOK_LEVEL, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + brook(p.getX(i)))
    single(g, new THREE.MeshStandardMaterial({ color: '#1d2a20', roughness: .06, envMapIntensity: 1.3 }), 'Brook')
    const stones = []; for (let i = 0; i < 90; i++) { const x = from + r() * (to - from), s = .16 + r() ** 2 * .55, side = r() < .5 ? -1 : 1, z = brook(x) + side * (1.7 + r() * 1.3); stones.push([x, gardenHeight(x, z), z, s * 1.3, s, s, r() * TAU]) }
    put(rock(5, 2), mats.crag, stones, { name: 'Brook stones', shadow: false })
  }

  // ---- trees
  const petal = (c, x, y, q) => { for (let j = 0; j < 5; j++) { const a = j * TAU / 5 + q() * .4; c.fillStyle = `hsl(${342 + q() * 14} ${50 + q() * 20}% ${87 + q() * 9}%)`; c.beginPath(); c.ellipse(x + Math.cos(a) * 7, y + Math.sin(a) * 7, 8, 5.4, a, 0, TAU); c.fill() } c.fillStyle = '#a93e58'; c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill() }
  const blossom = (() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; const c = canvas.getContext('2d'), q = randomFrom(77); c.fillStyle = 'rgba(244,214,220,.01)'; c.fillRect(0, 0, 512, 512); c.strokeStyle = '#4d3a32'
    for (let i = 0; i < 10; i++) { c.lineWidth = 2 + q() * 3; c.beginPath(); c.moveTo(256, 500); c.quadraticCurveTo(256 + (q() - .5) * 200, 330, 50 + q() * 412, 40 + q() * 300); c.stroke() }
    for (let i = 0; i < 26; i++) { c.fillStyle = `hsl(${88 + q() * 14} 42% ${40 + q() * 16}%)`; c.beginPath(); c.ellipse(60 + q() * 390, 50 + q() * 380, 10, 4, q() * 6, 0, TAU); c.fill() }
    for (let i = 0; i < 250; i++) { const a = q() * TAU, d = Math.sqrt(q()) * 215; petal(c, 256 + Math.cos(a) * d, 238 + Math.sin(a) * d * .95, q) }
    const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
  })()
  const textures = [blossom, leafTexture({ hue: 74, saturation: 34, light: 36, seed: 62, size: 13, narrow: .2, count: 640 }), leafTexture({ hue: 92, saturation: 24, light: 19, seed: 53, size: 9, narrow: .24, count: 720 }), leafTexture({ hue: 98, saturation: 20, light: 15, seed: 54, size: 8, narrow: .26, count: 740 }),
    bladeTexture({ hue: 82, saturation: 42, light: 35, count: 100, seed: 8 }), bladeTexture({ hue: 66, saturation: 34, light: 42, count: 46, tips: true, seed: 12 }),
    flowerTexture((c, x, y, q) => { c.fillStyle = `hsl(${2 + q() * 8} 82% ${42 + q() * 10}%)`; for (let j = 0; j < 4; j++) { const a = j * 1.57 + q(); c.beginPath(); c.ellipse(x + Math.cos(a) * 6, y + Math.sin(a) * 5, 11, 9, a, 0, TAU); c.fill() } c.fillStyle = '#1c1210'; c.beginPath(); c.arc(x, y, 4, 0, TAU); c.fill() }, 13, 3),
    flowerTexture((c, x, y, q) => { for (let j = 0; j < 9; j++) { c.fillStyle = j % 3 ? '#f4efe6' : '#f0c83c'; c.beginPath(); c.arc(x + (q() - .5) * 26, y + (q() - .5) * 26, 4, 0, TAU); c.fill() } }, 15, 5)]
  const leaves = textures.map((t, i) => foliageMaterial(t, { sway: [.10, .22, .10, .07, .16, .30, .22, .22][i], through: i === 0 ? .9 : i > 3 ? .8 : .6, boost: i === 0 ? .2 : .26 })); leaves[0].roughness = .9
  const plan = woodsPlan(), kinds = [['almonds', 'broad', low ? 70 : 340, 60, 0], ['willows', 'broad', low ? 70 : 340, 62, 1], ['pines', 'pine', low ? 60 : 150, 42, 2], ['cypresses', 'cypress', 90, 26, 3]]
  for (const [name, shape, close, wide, leaf] of kinds) {
    const near = [[], []], far = [[], [], [], []]
    for (const [x, y, z, s, a] of plan[name]) { const row = [x, y, z, s, s * (leaf === 3 ? 1.35 : leaf === 1 ? 1.15 : .92), s, a]; if (x > -345 && x < 190 && z > -165 && z < 190) near[Math.floor(Math.abs(x * 7 + z)) % 2].push(row); else far[(x > 0 ? 1 : 0) + (z > 0 ? 2 : 0)].push(row) }
    const tints = leaf ? ['#ffffff', '#e2ebcb', '#ece2c4', '#cfdcb8'] : ['#ffffff', '#ffe9ec', '#fff6f2', '#ffdde4', '#ffffff']
    near.forEach((rows, j) => { if (!rows.length) return; const t = leafTree(161 + leaf * 4 + j, shape, close); put(t.wood, mats.bark, rows, { name: `${name}, trunks` }); put(t.leaves, leaves[leaf], rows, { name: `${name}, crowns`, tints }) })
    const t = leafTree(164 + leaf * 4, shape, wide), stem = new THREE.CylinderGeometry(.16, .4, shape === 'broad' ? 3.6 : 6, 5, 1, true).translate(0, shape === 'broad' ? 1.4 : 2.6, 0); { const a = t.leaves.attributes.position.array; for (let c = 0; c < a.length; c += 12) for (let q = 0; q < 3; q++) { const m = (a[c + q] + a[c + 3 + q] + a[c + 6 + q] + a[c + 9 + q]) / 4; for (let v = 0; v < 12; v += 3) a[c + v + q] = m + (a[c + v + q] - m) * 1.45 } }
    for (const rows of far) if (rows.length) { put(stem, mats.bark, rows, { name: `${name}, trunks`, shadow: false }); put(t.leaves, leaves[leaf], rows, { name: `${name}, crowns`, tints, shadow: false }) }
  }
  { const t = leafTree(172, 'broad', low ? 90 : 420), rows = plan.court.map(([x, y, z, s, a]) => [x, y, z, s, s, s, a]); put(t.wood, mats.bark, rows, { name: 'Garden trees, trunks' }); put(t.leaves, leaves[0], rows, { name: 'Garden trees, crowns' }) }

  // ---- reeds, grass, flowers, lilies
  const reeds = [[], [], [], []], grass = [[], [], [], []], poppies = [], daisies = [], pads = [], lilies = []
  const free = (x, z) => Math.max(Math.abs(x) - 118, Math.abs(z) - 66) > 0 && !(Math.abs(z) < CAUSEWAY.half + .8 && x > CAUSEWAY.x0 - 1 && x < CAUSEWAY.x1 + 4) && !(Math.abs(x - ALTAR.x) < ALTAR.halfX + 5 && Math.abs(z) < ALTAR.halfZ + 5) && Math.hypot(x - LONE.x, z - LONE.z) > 5
  const quarter = (list, x, z) => list[(x > -110 ? 1 : 0) + (z > 0 ? 2 : 0)], many = low ? .22 : high ? 1 : .65
  for (let i = 0; i < 130000 * many; i++) {
    const x = -380 + r() * 660, z = -190 + r() * 430, y = T(x, z), patch = noise(x / 13 + 4, z / 13); if (!free(x, z)) continue
    if (y > -.75 && y < .18 && patch > .60 && noise(x / 60 + 9, z / 60) > .42) { if (r() < .55) { const s = .7 + r() * .6; quarter(reeds, x, z).push([x, y - .1, z, s, s * (.85 + r() * .5), s, r() * TAU]) } }
    else if (y > .16) { const s = .32 + r() * .45 + .35 * noise(x / 9, z / 9); if (r() < .36) quarter(grass, x, z).push([x, y - .06, z, s * 1.4, s * (.6 + r() * .7), s * 1.4, r() * TAU]); const bloom = noise(x / 17 + 30, z / 17); if (y > .5 && bloom > .60 && r() < .22) poppies.push([x, y - .05, z, .8 + r() * .5, .7 + r() * .5, .8 + r() * .5, r() * TAU]); else if (y > .4 && bloom < .36 && r() < .16) daisies.push([x, y - .05, z, .8 + r() * .5, .6 + r() * .4, .8 + r() * .5, r() * TAU]) }
    else if (y < -.35 && y > -1.6 && noise(x / 19 + 50, z / 19) > .63 && r() < .55) { const s = .35 + r() * .6; pads.push([x, .015 + r() * .012, z, s, s, s, r() * TAU]); if (r() < .13) lilies.push([x + s * .8, .03, z, .8 + r() * .6, .8 + r() * .6, .8 + r() * .6, r() * TAU]) }
  }
  for (let i = 0; i < 9000 * many; i++) {                                       // the garden inside
    const x = garden.x0 + 12 + r() * (garden.x1 - garden.x0 - 13), z = (r() * 2 - 1) * (garden.half - .6), d = Math.abs(z - brook(x)); if (d < 2.6 || (x > shrine.x - 13 && Math.abs(z) < 10) || Math.abs(Math.abs(z) - 16.6) < 1.4 && r() < .6) continue
    const y = gardenHeight(x, z), s = .3 + r() * .4; if (noise(x / 6 + 2, z / 6) > .62) (r() < .6 ? poppies : daisies).push([x, y - .05, z, .7 + r() * .4, .6 + r() * .4, .7 + r() * .4, r() * TAU]); else quarter(grass, x, z).push([x, y - .05, z, s * 1.4, s, s * 1.4, r() * TAU])
  }
  for (const rows of reeds) if (rows.length) put(tuft(1.5, 3.1, low ? 3 : 4, 9), leaves[5], rows, { name: 'Reeds', shadow: false, tints: ['#ffffff', '#e8e0b8', '#d8e4b0', '#f0dcae'] })
  for (const rows of grass) if (rows.length) put(tuft(.95, 1, low ? 2 : 3, 9), leaves[4], rows, { name: 'Grass', shadow: false, small: true, tints: ['#ffffff', '#dcecb4', '#f0e6b0', '#c8dc9c'] })
  put(tuft(.95, .8, 3, 4), leaves[6], poppies, { name: 'Poppies', shadow: false, small: true }); put(tuft(.95, .7, 3, 6), leaves[7], daisies, { name: 'Daisies', shadow: false, small: true })
  const pad = new THREE.CircleGeometry(1, 14, .22, TAU - .44).rotateX(-Math.PI / 2), pp = pad.attributes.position; for (let i = 1; i < pp.count; i++) pp.setY(i, .02 + .015 * Math.sin(i * 2.1))
  // two centimetres above the water is too little for the depth buffer from afar, so they are drawn a little nearer
  put(pad, new THREE.MeshStandardMaterial({ color: '#4f7a34', roughness: .38, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), pads, { name: 'Lily pads', shadow: false, small: true, tints: ['#ffffff', '#d8e8a8', '#c8b088', '#e6f0c8'] })
  const cup = mergeGeometries([[8, .34, .9], [7, .27, .5], [5, .18, .2]].flatMap(([n, q, open], ring) => Array.from({ length: n }, (_, i) => new THREE.CircleGeometry(.5, 6).rotateX(-Math.PI / 2).scale(.24, 1, .56).translate(0, 0, .24).rotateX(-(1.2 - open)).scale(q / .34, q / .34, q / .34).rotateY((i + ring * .5) / n * TAU))))
  put(cup, new THREE.MeshStandardMaterial({ color: '#ffd9e2', roughness: .5, side: THREE.DoubleSide }), lilies, { name: 'Water lilies', shadow: false, small: true })
  const rocks = []; for (let i = 0; i < (low ? 60 : 260); i++) { const x = 130 + r() * 260, z = -240 - r() * 200, s = .6 + r() ** 3 * 4.5; rocks.push([x, T(x, z) - s * .3, z, s * 1.3, s, s, r() * TAU]) } put(rock(91, 2), mats.crag, rocks, { name: 'Hill rocks', shadow: false })
  // ivy down the walls of the garden
  const ivy = []; for (const s of [-1, 1]) for (let i = 0; i < 26; i++) { const x = -46 + r() * 108, tall = 1 + r() * 1.1; if (Math.abs(((x + 38 + 7.6) % 15.2) - 7.6) < 2) continue; ivy.push([x, 5 + r() * 6, s * (17.5 + (r() - .5) * .1), 1, tall, 1, s > 0 ? Math.PI : 0]) }
  put(creeper(4, low ? 16 : 34), leaves[1], ivy.map(([x, y, z, ...m]) => [x, y, y > TEMPLE.floor + 1 ? Math.sign(z) * 18.2 : z, ...m]), { name: 'Ivy', shadow: false })

  // ---- petals and birds
  const petals = createPetals(low ? 220 : 900), flock = createFlock(mats.feathers, low ? 12 : 23); group.add(petals.mesh, flock.mesh); hidden.push(petals.mesh)
  for (const o of group.children) if (o.name === 'Hill rocks' || o.name === 'Garden') hidden.push(o)

  return {
    water, petals, hidden, mirrorOnly,
    /** Deer and cranes, once the figures have been loaded. */
    settle(figures) {
      const deer = [[], []], cranes = [[], []], taken = []
      const spot = (test, x0, x1, z0, z1, apart) => { for (let i = 0; i < 400; i++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), y = T(x, z); if (test(y) && free(x, z) && !taken.some(p => Math.hypot(p[0] - x, p[1] - z) < apart) && !plan.almonds.concat(plan.willows).some(p => Math.hypot(p[0] - x, p[2] - z) < 2.5)) { taken.push([x, z]); return [x, y, z] } } }
      const wild = (n, list, test, area, apart, size, flat) => { for (let i = 0; i < n; i++) { const p = spot(test, ...area, apart); if (p) list[i % 2].push([p[0], flat ? Math.max(p[1], -.45) : p[1] - .03, p[2], size, size, size, r() * TAU]) } }
      wild(8, deer, y => y > .5, [-300, -130, 14, 90], 5, 1.5); wild(9, deer, y => y > .6, [-280, 160, -120, -72], 5, 1.5); wild(16, cranes, y => y < -.05 && y > -.5, [-300, -110, 30, 130], 4, 1.5, true); wild(12, cranes, y => y < -.05 && y > -.5, [-110, 200, 66, 150], 4, 1.5, true); wild(8, cranes, y => y < 0 && y > -.5, [-320, 100, -120, -66], 4, 1.5, true)
      cranes[0].push([LONE.x + .4, LONE.top + .45, LONE.z, 1.5, 1.5, 1.5, 2.6])
      for (const [n, rows, m, name] of [['stag', deer[0], mats.hide, 'Stags'], ['doe', deer[1], mats.hide, 'Does'], ['crane', cranes[0], mats.feathers, 'Cranes'], ['cranefeed', cranes[1], mats.feathers, 'Feeding cranes']]) {
        const far = figures[`${n}_far`]; if (far && rows.length) byDistance.push(scatterByDistance(group, [...n === 'crane' && !low ? [{ geometry: figures.crane, within: 30, most: 4 }] : [], { geometry: far }], m, rows, { name }))
      }
    },
    update(time, camera, pilot, dt, pixels) { for (const set of byDistance) set.update(camera.position); water.update(time, pilot, dt); flock.update(time); petals.uniforms.uClock.value = time; petals.uniforms.uEye.value.copy(camera.position); petals.uniforms.uScale.value = pixels },
    dispose() { water.dispose(); for (const t of textures) t.dispose() },
  }
}
