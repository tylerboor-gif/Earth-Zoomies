import * as THREE from 'three'
import { STONE_NOISE } from './stone.js'
import { gizaNoise } from './giza-layout.js'
import { BRIDGES, CAUSEWAY, COURT, MOLE, QUAY, pharosTerrain } from './pharos-layout.js'

// A winter sea off Alexandria: long swell from the north-west that breaks on the island's rocks,
// calmer water inside the harbor, and reflections of the real sky, the fire, the beam and the city.

const WAKES = 8
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

// direction, wavelength, height, steepness
const WAVES = [[.55, .83, 74, .95, .62], [.24, .97, 47, .62, .6], [.86, .5, 31, .36, .62], [.02, 1, 19, .2, .6], [.68, .73, 11.5, .11, .55]]
const WAVE_GLSL = WAVES.map(([x, z, length, height, steep], i) => {
  const k = 2 * Math.PI / length, speed = Math.sqrt(9.81 * k), n = Math.hypot(x, z)
  return `{ vec2 d = vec2(${(x / n).toFixed(4)}, ${(z / n).toFixed(4)}); float f = dot(d, p) * ${k.toFixed(5)} - t * ${speed.toFixed(4)} + ${(i * 1.7).toFixed(2)}, a = ${height.toFixed(3)} * grow, s = sin(f), c = cos(f);
    move.xz += d * c * a * ${steep}; move.y += a * s; slope += d * c * a * ${k.toFixed(5)}; crest += s * ${(height * k * 6).toFixed(4)} * grow; }`
}).join('\n')
const SWELL = `void swell(vec2 p, float t, float grow, out vec3 move, out vec2 slope, out float crest) { move = vec3(0.); slope = vec2(0.); crest = 0.; ${WAVE_GLSL} }`

const FAR = new THREE.Vector3(0, -1e5, 0), UP = new THREE.Vector3(0, 1, 0)

/** Height of the swell under a hull, for ships to ride. */
export function swellHeight(x, z, t) {
  const calm = 1 - .8 * smooth(z, 10, 150)
  let y = 0
  WAVES.forEach(([dx, dz, length, height], i) => { const k = 2 * Math.PI / length, n = Math.hypot(dx, dz); y += height * Math.sin((dx * x + dz * z) / n * k - t * Math.sqrt(9.81 * k) + i * 1.7) })
  return y * calm * .85
}

/** Alexandria's shore: the ground, the built edges, and how open each patch of water is to the swell. */
function pharosShore() {
  const away = (x, z, cx, cz, hx, hz) => { const a = Math.abs(x - cx) - hx, b = Math.abs(z - cz) - hz; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(0, Math.max(a, b)) }
  const mx = MOLE.bx - MOLE.ax, mz = MOLE.bz - MOLE.az, ml = Math.hypot(mx, mz)
  return {
    map: { x: -760, z: -360, w: 1600, d: 1100 }, terrain: pharosTerrain,
    height(x, z) {
      let d = Math.min(away(x, z, 0, 0, COURT.half, COURT.half), away(x, z, (QUAY.left + QUAY.right) / 2, (QUAY.back + QUAY.front) / 2, (QUAY.right - QUAY.left) / 2, 15))
      if (!BRIDGES.some(([a, b]) => z > a && z < b)) d = Math.min(d, away(x, z, CAUSEWAY.x, (CAUSEWAY.from + CAUSEWAY.to) / 2, CAUSEWAY.half, (CAUSEWAY.to - CAUSEWAY.from) / 2))
      const u = Math.max(0, Math.min(1, ((x - MOLE.ax) * mx + (z - MOLE.az) * mz) / ml ** 2))
      d = Math.min(d, Math.hypot(x - MOLE.ax - mx * u, z - MOLE.az - mz * u) - MOLE.half)
      return Math.max(pharosTerrain(x, z), 1 - d * .75)
    },
    open: (x, z) => 1 - .8 * smooth(z, 10, 150) * (1 - .8 * smooth(x, 300, 620) * (1 - smooth(z, 150, 260))),
    // lamps of the waterfront, mirrored in the harbor: facade plane, its ends and its height
    front: { z: 478, left: -250, right: 430, top: 34, from: -40, to: 470 },
  }
}

/** Red: ground height near the shore. Green: how open the water is to the swell. */
function shoreMap(low, { map: MAP, height, open }) {
  const w = low ? 400 : 800, h = low ? 275 : 550, data = new Uint8Array(w * h * 4)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = MAP.x + (i + .5) / w * MAP.w, z = MAP.z + (j + .5) / h * MAP.d
    const y = height(x, z)
    data.set([Math.max(0, Math.min(255, (y + 12) / 18 * 255)), open(x, z) * 255, 0, 255], (j * w + i) * 4)
  }
  const t = new THREE.DataTexture(data, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true
  return t
}

function seaGeometry(low) {
  const axis = [0], step = low ? 6 : 3
  for (let at = 0, s = step; at < 31000;) { at += s; axis.push(at); if (at > (low ? 60 : 90)) s *= low ? 1.09 : 1.045 }
  const line = [...axis.slice(1).reverse().map(v => -v), ...axis], n = line.length, p = new Float32Array(n * n * 3), index = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i; p.set([line[i], 0, line[j]], k * 3)
    if (i && j) index.push(k - n - 1, k - 1, k - n, k - 1, k, k - n)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(index)
  return g
}

/**
 * site: { map, terrain, height, open, front } describes another harbor in place of Alexandria's.
 * depth: brightness of the water's own colour. glint: strength of the light path under the sun or moon.
 */
export function createPharosSea({ low, sky, sun, fire = FAR, beam = UP, site = pharosShore(), depth = 1, glint = 1 }) {
  const shore = shoreMap(low, site), { map: MAP, front } = site, north = front.z < front.from, num = v => v.toFixed(1), s = sky.uniforms
  const uniforms = {
    uClock: { value: 0 }, uShore: { value: shore }, uMap: { value: new THREE.Vector4(MAP.x, MAP.z, 1 / MAP.w, 1 / MAP.d) }, uCentre: { value: new THREE.Vector2() },
    uSun: s.uSun, uPhoto: s.uPhoto, uHasPhoto: s.uHasPhoto, uTurn: s.uTurn, uLift: s.uLift, uGain: s.uGain, uZenith: s.uZenith, uHorizon: s.uHorizon, uGlow: s.uGlow,
    uFire: { value: fire }, uBeam: { value: beam }, uHaze: { value: 0 },
    uPilot: { value: new THREE.Vector4(0, 999, 0, 0) }, uWake: { value: Array.from({ length: WAKES }, () => new THREE.Vector4(0, -9999, 10, 0)) },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform float uClock; uniform vec2 uCentre; uniform sampler2D uShore; uniform vec4 uMap, uPilot, uWake[${WAKES}];
      varying vec3 vAt; varying vec2 vRest; varying float vChurn;
      ${SWELL}
      void main() {
        vec2 p = position.xz + uCentre; vRest = p;
        vec2 uv = (p - uMap.xy) * uMap.zw; vec4 m = texture2D(uShore, clamp(uv, 0., 1.));
        float deep = 1. - smoothstep(.18, .66, m.r), open = m.g, away = 1. - smoothstep(500., 1900., length(position.xz));
        vec3 move; vec2 slope; float crest;
        swell(p, uClock, mix(.18, 1., deep) * open * away, move, slope, crest);
        // air pushed down by a low pilot, and the furrow left behind
        float churn = 0., low = 1. - smoothstep(1., 44., max(uPilot.y, 0.)), fast = clamp(uPilot.w / 140., 0., 1.), r = length(p - uPilot.xz);
        if (low > .01 && r < 90.) {
          float bowl = mix(8., 17., fast) + uPilot.y * .26;
          move.y += low * (-exp(-pow(r / (bowl * .65), 2.)) * (.6 + fast * 1.3) + exp(-pow((r - bowl * 1.15) / (bowl * .45), 2.)) * (.45 + fast) + sin(r * .78 - uClock * 9.) * exp(-r / 30.) * .25);
          churn = low * exp(-pow(r / (bowl * 1.4), 2.));
        }
        for (int i = 0; i < ${WAKES}; i++) { vec4 w = uWake[i]; if (w.w < .01) continue; float d = length(p - w.xy); if (d > w.z * 2.8) continue;
          move.y += w.w * (exp(-pow((d - w.z) / (w.z * .42), 2.)) - exp(-pow(d / (w.z * .5), 2.))) * .8; churn = max(churn, w.w * exp(-pow(d / (w.z * 1.3), 2.))); }
        vChurn = churn;
        vec3 at = vec3(p.x, 0., p.y) + move; vAt = at;
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
      }`,
    fragmentShader: `
      uniform float uClock, uTurn, uGain, uHaze; uniform sampler2D uShore, uPhoto; uniform bool uHasPhoto; uniform vec2 uLift; uniform vec4 uMap, uPilot;
      uniform vec3 uSun, uZenith, uHorizon, uGlow, uFire, uBeam; varying vec3 vAt; varying vec2 vRest; varying float vChurn;
      ${STONE_NOISE} ${SWELL}
      /** Distance to the nearest of a set of drifting bubbles, 0 at a middle. */
      float bubble(vec2 p) {
        vec2 i = floor(p), f = fract(p); float near = 2.;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(x, y), o = vec2(sHash(i + g), sHash(i + g + 17.3)), d = g + .5 + .42 * sin(uClock * .7 + o * 6.283) - f; near = min(near, dot(d, d));
        }
        return sqrt(near);
      }
      vec3 heaven(vec3 r, float blur) {
        float y = max(r.y, .015), s = max(dot(r, uSun), 0.);
        vec3 c = mix(uHorizon, uZenith, pow(smoothstep(-.02, .75, y), .55));
        if (uHasPhoto) {
          float rise = asin(clamp(y, 0., 1.)) * .63661977;
          rise = rise < uLift.x ? rise * uLift.y / uLift.x : uLift.y + (rise - uLift.x) * (1. - uLift.y) / (1. - uLift.x);
          c = mix(c, textureLod(uPhoto, vec2(atan(r.z, r.x) * .15915494 + .5 + uTurn, rise), blur).rgb * uGain, smoothstep(-.005, .1, y));
        }
        return c + uGlow * (.35 * pow(s, 14.) + 1.6 * pow(s, 180.) + 14. * pow(s, 1400.)) * ${glint.toFixed(2)};
      }
      void main() {
        vec3 to = vAt - cameraPosition; float dist = length(to); vec3 view = to / dist;
        vec4 m = texture2D(uShore, clamp((vRest - uMap.xy) * uMap.zw, 0., 1.));
        float bed = m.r * 18. - 12., deep = 1. - smoothstep(.18, .66, m.r), open = m.g, away = 1. - smoothstep(500., 1900., length(vRest - cameraPosition.xz));
        vec3 move; vec2 slope; float crest;
        swell(vRest, uClock, mix(.18, 1., deep) * open * away, move, slope, crest);
        // wind chop on top of the swell, fading with distance before it can sparkle
        vec2 p = vRest; float t = uClock, chop = 0.; vec2 fine = vec2(0.);
        float sharp = 1. + .9 * exp(-dist * .035), amp = .19 * (.45 + .55 * open), scale = .16;
        for (int i = 0; i < 6; i++) {
          float keep = 1. - smoothstep(.25, .9, scale * dist * .0026);
          vec2 q = p * scale + vec2(t * (.35 + float(i) * .16), t * (.5 - float(i) * .23)); float e = .35;
          float a = sNoise(q), b = sNoise(q + vec2(e, 0.)), c = sNoise(q + vec2(0., e));
          fine += vec2(b - a, c - a) / e * amp * keep * (i > 2 ? sharp : 1.); chop += a * .17;
          p = mat2(.8, .6, -.6, .8) * p; scale *= 2.35; amp *= .82;
        }
        float still = 1. - .72 * exp(-dist * .004) ;
        vec3 n = normalize(vec3(-slope.x - fine.x, 1., -slope.y - fine.y));
        float ndv = max(dot(n, -view), .02), fresnel = .02 + .98 * pow(1. - ndv, 5.) / (1. + still * .9);
        vec3 r = reflect(view, n); r.y = abs(r.y) + still * .06; r = normalize(r);
        vec3 col = heaven(r, 2. + 3. * smoothstep(60., 1200., dist)) * fresnel * 1.05;
        // body colour, brighter where low sun shines through a rising crest and over sandy shallows
        vec3 deepC = vec3(.0065, .017, .024), shoal = vec3(.026, .062, .060);
        vec3 body = mix(deepC, shoal, smoothstep(-8., -.5, bed));
        body *= ${depth.toFixed(2)};
        float through = pow(max(dot(normalize(view * vec3(1., .2, 1.)), uSun), 0.), 3.) * smoothstep(.2, 1.4, move.y + crest * .3) * open;
        body += vec3(.07, .105, .075) * ${depth.toFixed(2)} * through + vec3(.02, .05, .048) * vChurn;
        body *= mix(.42 + 1.15 * clamp(chop + .1, 0., .5), 1., smoothstep(30., 160., dist));
        col += body * (1. - fresnel);
        // glitter path of the beacon
        vec3 fire = uFire - vAt; float fd = length(fire); fire /= fd;
        float g = max(dot(r, fire), 0.);
        float lift = 1. / (1. + fd * fd * .00002);
        col += vec3(3.4, 1.35, .36) * (pow(g, 90.) * .5 + pow(g, 700.) * 2.2) * lift * (.5 + fresnel * 3.);
        // the sweeping beam lights a patch of sea
        vec3 along = vAt - uFire; float reach = dot(along, uBeam), off = length(along - uBeam * reach) / (4. + reach * .06);
        float lit = step(0., reach) * exp(-off * off * 1.6) * exp(-reach * .0011);
        col += vec3(1., .74, .42) * lit * (.05 + .22 * pow(max(dot(r, -uBeam), 0.), 6.) + .5 * smoothstep(.5, .9, chop) * .3);
        // lamps of the waterfront, mirrored in the harbor
        if (r.z ${north ? '< -.05' : '> .05'} && vAt.z < ${num(front.to)} && vAt.z > ${num(front.from)}) {
          float k = (${num(front.z)} - vAt.z) / r.z; vec2 h = vec2(vAt.x + r.x * k, r.y * k);
          if (h.x > ${num(front.left)} && h.x < ${num(front.right)} && h.y < ${num(front.top)}) {
            vec2 cell = floor(h / vec2(7., 6.)), f = fract(h / vec2(7., 6.)) - .5;
            float on = step(.52, sHash(cell + 3.)) * exp(-dot(f, f) * 5.);
            col += vec3(1.5, .62, .18) * on * fresnel * 1.5 * (1. - smoothstep(${num(front.top * .53)}, ${num(front.top)}, h.y));
          }
        }
        // foam: whitecaps, surf rolling in over the shallows, lace against the rocks, and the pilot's wake
        float lace = sFbm(vRest * .55 + vec2(t * .16, -t * .1)), fineLace = sFbm(vRest * 1.9 - vec2(t * .2, t * .14));
        float caps = smoothstep(1.02, 1.6, crest * .42 + chop * .75) * open * deep * smoothstep(.35, .62, lace);
        float shoreN = smoothstep(-4.6, -.2, bed), roll = sin(bed * 1.7 - t * 1.15 + lace * 3.4 + (move.y) * 1.2) * .5 + .5;
        float surf = shoreN * smoothstep(.62, .96, roll) * (.35 + .65 * open), edge = smoothstep(-1.5, .4, bed + move.y * .5);
        float foam = max(caps * .8, max(surf, edge * (.35 + .65 * open)) * smoothstep(.30, .62, fineLace * .6 + lace * .5));
        foam = max(foam, vChurn * smoothstep(.3, .7, fineLace * .6 + lace * .55));
        vec3 skyLight = heaven(vec3(-.1, .8, -.2), 7.) * .55 + uGlow * .22 * max(dot(n, uSun) + .25, 0.);
        // Close to, foam is a net of bubbles that tears open as it thins.
        float froth = 1.;
        if (foam > .01 && dist < 75.) {
          float close_ = 1. - smoothstep(28., 75., dist); vec2 warp = vRest + vec2(lace, fineLace) * .9 + vec2(t * .12, -t * .08);
          float big = bubble(warp * 1.35), small = bubble(warp * 4.6 + 3.7), tiny = dist < 24. ? bubble(warp * 15. + 9.1) : .5;
          float net = max(smoothstep(.26, .60, big), smoothstep(.28, .60, small) * .9), thick = smoothstep(.28, .8, foam);
          foam *= mix(1., mix(net, .72 + .28 * smoothstep(.15, .6, small), thick), close_);
          froth = mix(1., .62 + .30 * smoothstep(.2, .7, small) + .34 * smoothstep(.2, .65, tiny), close_);
        }
        vec3 white = skyLight * .75 * froth + vec3(1., .72, .42) * lit * .5 + vec3(1., .42, .13) * 2. / (1. + fd * fd * .0006);
        col = mix(col, white, clamp(foam, 0., .94));
        col = mix(col, uHorizon, uHaze * smoothstep(300., 4200., dist));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(seaGeometry(low), material)
  mesh.frustumCulled = false; mesh.name = 'Sea'
  let cursor = 0, lastX = 0, lastZ = -9999
  return {
    mesh, uniforms,
    update(time, camera, pilot, dt) {
      uniforms.uClock.value = time
      const snap = low ? 6 : 3
      if (camera) uniforms.uCentre.value.set(Math.round(camera.position.x / snap) * snap, Math.round(camera.position.z / snap) * snap)
      const wakes = uniforms.uWake.value
      for (const w of wakes) if (w.w > 0) { w.z += dt * 7.5; w.w = Math.max(0, w.w - dt * .4) }
      if (!pilot) return
      uniforms.uPilot.value.set(pilot.x, pilot.y, pilot.z, pilot.speed)
      const close = 1 - THREE.MathUtils.smoothstep(pilot.y, 1.5, 42)
      if (close > .04 && pilot.speed > 10 && site.terrain(pilot.x, pilot.z) < 0 && Math.hypot(pilot.x - lastX, pilot.z - lastZ) > 8.5) {
        const k = Math.min(1, pilot.speed / 140); wakes[cursor].set(pilot.x, pilot.z, 6.5 + k * 7.5, close * (.45 + k * .7)); cursor = (cursor + 1) % WAKES; lastX = pilot.x; lastZ = pilot.z
      }
    },
    dispose() { shore.dispose() },
  }
}

/** Waves bursting on the seaward rocks. */
export function createBreakers(low) {
  const spots = []
  for (let i = 0; i < 400 && spots.length < (low ? 8 : 20); i++) {
    const x = 74 - (i % 40) * 15 - gizaNoise(i, 3) * 8
    for (let z = -170; z < 0; z += 2) if (pharosTerrain(x, z) > -1.2) { if (!spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 26)) spots.push([x, z]); break }
  }
  spots.push([55, -40], [56, -8], [54, 26], [20, -56], [-20, -57])
  const each = low ? 10 : 26, n = spots.length * each, seed = new Float32Array(n * 4), at = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { const [x, z] = spots[Math.floor(i / each)]; at.set([x + (Math.random() - .5) * 13, 0, z - Math.random() * 3], i * 3); seed.set([Math.random(), Math.random(), Math.random(), Math.floor(i / each) * .37 % 1], i * 4) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4))
  const uniforms = { uClock: { value: 0 }, uScale: { value: 900 }, uTint: { value: new THREE.Color(.36, .30, .36) } }
  const mesh = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 seed; uniform float uClock, uScale; varying float vLife, vSeed;
      void main() {
        float round_ = uClock / 7.4 + seed.w, force = .45 + .75 * fract(sin(floor(round_) * 12.9 + seed.w * 78.) * 4375.5);
        vLife = clamp(fract(round_) * 2.5 - seed.x * .22, 0., 1.); vSeed = seed.y;
        float t = vLife * 2.4; vec3 p = position + vec3((seed.y - .5) * 9. * t + t * 2., (4. + 11. * seed.z) * force * t - 4.9 * t * t, (1.5 + seed.y * 4.) * t);
        vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = min((1.6 + 4.6 * vLife) * uScale / -v.z, 260.);
      }`,
    fragmentShader: `uniform vec3 uTint; varying float vLife, vSeed; ${STONE_NOISE}
      void main() {
        if (vLife <= 0. || vLife >= 1.) discard;
        vec2 q = gl_PointCoord - .5; float d = length(q), a = smoothstep(.5, .05, d + (sFbm(q * 7. + vSeed * 31.) - .5) * .5) * smoothstep(0., .08, vLife) * pow(1. - vLife, 1.3) * .5;
        if (a < .01) discard;
        gl_FragColor = vec4(uTint, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.name = 'Breakers'
  return { mesh, uniforms, update: time => { uniforms.uClock.value = time } }
}
