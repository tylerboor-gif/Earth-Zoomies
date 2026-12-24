import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// River traffic and birds over Babylon.
const HAZE = new THREE.Color().setRGB(.78, .72, .64)
const TAU = Math.PI * 2;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Course of the Euphrates past the gardens. */
export function riverCenter(z) {
  return -226 + 17 * Math.sin(z * 0.012 + 0.21) + 38 * Math.sin(z * 0.0034 - 0.33);
}

export function riverCenterSlope(z) {
  return 17 * 0.012 * Math.cos(z * 0.012 + 0.21) + 38 * 0.0034 * Math.cos(z * 0.0034 - 0.33);
}

export function riverWidth(z) {
  return 54 + 12 * Math.sin(z * 0.0067 + 0.60) + 7 * Math.cos(z * 0.018);
}

/** Boats on the river: sailing boats with cedar hulls, and round coracles of reed and pitch drifting down with the current. */
export function createRiverBoats(group, low) {
  const paint = (g, color) => { const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i); n.deleteAttribute('uv'); n.setAttribute('color', new THREE.BufferAttribute(a, 3)); return n }
  const beamAt = t => Math.sin(Math.pow(t, .9) * Math.PI) * 1.48, sheerAt = t => Math.pow(Math.abs(t - .5) * 2, 2.3) * 1.65
  const skin = (rows, cols, at) => { const v = [], index = []; for (let i = 0; i <= rows; i++) for (let k = 0; k <= cols; k++) { v.push(...at(i / rows, k / cols)); if (i && k) { const d = i * (cols + 1) + k, a = d - cols - 2; index.push(a, a + 1, d - 1, d - 1, a + 1, d) } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2)); g.setIndex(index); g.computeVertexNormals(); return g }
  const tube = (points, r, n = 14, sides = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), n, r, sides, false)
  const rod = (a, b, r) => tube([a, a.map((v, i) => (v + b[i]) / 2), b], r, 1, 5)
  const parts = [
    paint(skin(18, 12, (t, u) => { const a = (u * 2 - 1) * Math.PI / 2; return [Math.sin(a) * beamAt(t) * (1 + Math.sin(Math.abs(u * 2 - 1) * 15.7) * .02), -.22 + (1 - Math.cos(a)) * .96 + sheerAt(t), -5.8 + 11.6 * t] }), '#6e492a'),
    paint(skin(14, 4, (t, u) => [(u * 2 - 1) * beamAt(t) * .9, .58 + sheerAt(t) * .88, -5.3 + 10.6 * t]), '#9c7548'),
    ...[-1, 1].map(s => paint(tube(Array.from({ length: 11 }, (_, i) => [s * beamAt(i / 10) * .98, .76 + sheerAt(i / 10), -5.7 + 1.14 * i]), .08), '#a06f38')),
    ...[-1, 1].map(s => paint(tube([[0, 2.15, s * 5.65], [0, 2.85, s * 6.25], [0, 3.32, s * 5.95], [0, 3.15, s * 5.55]], .1, 8), '#5b3c22')),
    paint(new THREE.CylinderGeometry(1.1, 1.1, 2.5, 14, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, .85, -1.9), '#c4a468'),
    paint(new THREE.CylinderGeometry(.065, .11, 7.2, 7).translate(0, 4.05, .55), '#5b3c22'), paint(rod([.82, 1.6, -4], [1.7, -.7, -5.6], .06), '#8a6238'), paint(new THREE.BoxGeometry(.32, 1.1, .05).rotateX(.6).translate(1.65, -.5, -5.5), '#8a6238'),
    paint(rod([0, 7.4, .55], [0, 2.4, 5.7], .02), '#baa075'), paint(rod([0, 7.4, .55], [0, 2.3, -5.5], .02), '#baa075'), paint(rod([0, 7.4, .55], [-1.4, .95, .4], .02), '#baa075'), paint(rod([0, 7.4, .55], [1.4, .95, .4], .02), '#baa075'),
    ...[[-.45, 2.1], [.38, 2.35], [.05, 2.9], [-.3, 3.3]].map(([x, z]) => paint(new THREE.LatheGeometry([[.01, 0], [.11, .1], [.24, .42], [.2, .66], [.08, .82], [.11, .92]].map(p => new THREE.Vector2(...p)), 9).translate(x, .72, z), '#b5613b')),
  ]
  // the sail hangs in the boat's own frame, bellied by the wind
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(0, 6.4); shape.quadraticCurveTo(2.7, 3.8, 4.8, .45); shape.closePath()
  const cloth = new THREE.ShapeGeometry(shape, 12), sp = cloth.attributes.position; for (let i = 0; i < sp.count; i++) sp.setZ(i, Math.sin(sp.getX(i) / 4.8 * Math.PI) * Math.sin(sp.getY(i) / 6.4 * Math.PI) * .8)
  cloth.computeVertexNormals(); cloth.rotateY(Math.PI / 2 + .3).translate(0, 1.15, .55)
  const wood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86, side: THREE.DoubleSide }), canvas = new THREE.MeshStandardMaterial({ color: '#f0e4ca', roughness: .9, side: THREE.DoubleSide })
  const bowl = mergeGeometries([paint(new THREE.SphereGeometry(1.5, 22, 8, 0, TAU, Math.PI * .5, Math.PI * .36).scale(1, .72, 1).translate(0, .75, 0), '#2e2620'), paint(new THREE.TorusGeometry(1.5, .1, 6, 26).rotateX(Math.PI / 2).translate(0, .76, 0), '#9a7a48'), paint(new THREE.CylinderGeometry(1.3, 1.25, .1, 18).translate(0, .1, 0), '#8a6c44'), paint(rod([.9, .5, 0], [2.5, 1.5, .8], .04), '#8a6238'), paint(new THREE.DodecahedronGeometry(.42).scale(1, .8, 1).translate(-.4, .5, .3), '#b89a62'), paint(new THREE.DodecahedronGeometry(.36).translate(.3, .45, -.5), '#a5603c')])
  const wakeClock = { value: 0 }, wake = new THREE.ShaderMaterial({
    uniforms: { uClock: wakeClock }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uClock; varying vec2 vUv;
      void main() { float along = 1. - vUv.y, dx = abs(vUv.x - .5), edge = exp(-pow((dx - mix(.12, .46, along)) * 15., 2.)), ripple = .55 + .45 * sin(along * 24. - uClock * 4.8 + dx * 10.);
        float alpha = clamp(edge * .5 * ripple * smoothstep(0., .14, along) * (1. - smoothstep(.3, 1., along)), 0., .4); if (alpha < .015) discard; gl_FragColor = vec4(.80, .82, .76, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` })
  const boats = low ? 5 : 9, coracles = low ? 6 : 14, rand = seededRandom(5192), make = (g, m, n, name, shadow = !low) => { const mesh = new THREE.InstancedMesh(g, m, n); mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh); return mesh }
  const hulls = make(mergeGeometries(parts), wood, boats, 'River boats'), sails = make(cloth, canvas, boats, 'Sails'), round = make(bowl, wood, coracles, 'Coracles'), foam = make(new THREE.PlaneGeometry(5.6, 12.5).rotateX(-Math.PI / 2).translate(0, .05, -11.5), wake, boats, 'Wakes', false); foam.renderOrder = 2; foam.userData.skipGtao = true
  const plan = Array.from({ length: boats }, (_, i) => { sails.setColorAt(i, new THREE.Color(['#ffffff', '#e2a650', '#c86a4a', '#f4ead2'][i % 4])); return { z: -540 + i / boats * 920 + (rand() - .5) * 40, lane: (rand() - .5) * 20, speed: (i % 2 ? -1 : 1) * (2.6 + rand() * 2), phase: rand() * TAU, size: .95 + rand() * .4 } })
  const drift = Array.from({ length: coracles }, () => ({ z: -560 + rand() * 940, lane: (rand() - .5) * 38, speed: .7 + rand() * .5, phase: rand() * TAU, size: .8 + rand() * .5 }))
  const o = new THREE.Object3D(), along = (b, clock) => ((b.z + clock * b.speed + 580) % 960 + 960) % 960 - 580
  return {
    update(clock) {
      wakeClock.value = clock
      plan.forEach((b, i) => { const z = along(b, clock), way = b.speed > 0 ? 1 : -1; o.position.set(riverCenter(z) + b.lane, -.45 + Math.sin(clock * 1.9 + b.phase) * .07, z); o.rotation.set(Math.sin(clock * 1.4 + b.phase) * .026, Math.atan2(riverCenterSlope(z) * way, way), Math.cos(clock * 1.7 + b.phase) * .036); o.scale.setScalar(b.size); o.updateMatrix(); for (const m of [hulls, sails, foam]) m.setMatrixAt(i, o.matrix) })
      drift.forEach((b, i) => { const z = along(b, clock); o.position.set(riverCenter(z) + b.lane, -.85 + Math.sin(clock * 1.6 + b.phase) * .05, z); o.rotation.set(Math.sin(clock + b.phase) * .05, clock * .12 + b.phase, 0); o.scale.setScalar(b.size); o.updateMatrix(); round.setMatrixAt(i, o.matrix) })
      for (const m of [hulls, sails, foam, round]) m.instanceMatrix.needsUpdate = true
    },
  }
}

export function createSoaringBirds(low) {
  const count = low ? 14 : 28;
  const rand = seededRandom(8831);

  // Swept-wing gull/falcon silhouette (wingspan ~1.9m, body ~0.9m)
  const wingVerts = [
    // Left inner wing
    0, 0, 0.35, -0.45, 0.04, 0.05, 0, 0, -0.35,
    // Left outer wingtip
    -0.45, 0.04, 0.05, -0.95, 0.02, -0.18, 0, 0, -0.35,
    // Right inner wing
    0, 0, 0.35, 0, 0, -0.35, 0.45, 0.04, 0.05,
    // Right outer wingtip
    0.45, 0.04, 0.05, 0, 0, -0.35, 0.95, 0.02, -0.18,
  ];
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.setAttribute('position', new THREE.Float32BufferAttribute(wingVerts, 3));
  const centers = new Float32Array(count * 3);
  const orbits = new Float32Array(count * 4); // radius, angularSpeed, phase, flapSpeed

  for (let i = 0; i < count; i++) {
    const overRiver = i % 3 === 0;
    centers[i * 3] = overRiver ? -160 + (rand() - 0.5) * 140 : (rand() - 0.5) * 180;
    centers[i * 3 + 1] = 34 + rand() * 54;
    centers[i * 3 + 2] = overRiver ? -60 + (rand() - 0.5) * 260 : -15 + (rand() - 0.5) * 170;

    orbits[i * 4] = 24 + rand() * 52;
    orbits[i * 4 + 1] = (rand() > 0.5 ? 1 : -1) * (0.09 + rand() * 0.11);
    orbits[i * 4 + 2] = rand() * TAU;
    orbits[i * 4 + 3] = 5.2 + rand() * 3.2;
  }
  instGeo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
  instGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbits, 4));
  instGeo.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, haze: { value: HAZE } },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 aCenter;
      attribute vec4 aOrbit;
      uniform float clock;
      varying float vFog;
      varying float vSunLit;
      void main() {
        float rad = aOrbit.x;
        float spd = aOrbit.y;
        float ph = aOrbit.z;
        float flapSpd = aOrbit.w;
        float angle = ph + clock * spd;

        // Wing flap concentrated toward outer wingtips with occasional serene gliding pauses
        float glide = smoothstep(-0.2, 0.5, sin(clock * 0.55 + ph * 3.0));
        float tip = abs(position.x);
        float flap = sin(clock * flapSpd + ph * 7.0) * 0.38 * tip * (0.25 + 0.75 * glide);

        vec3 local = position * 1.15;
        local.y += flap;

        // Bank into the thermal circle and face the tangent heading
        float dir = spd >= 0.0 ? 1.0 : -1.0;
        float bank = -dir * 0.24;
        float cb = cos(bank), sb = sin(bank);
        local.xy = vec2(local.x * cb - local.y * sb, local.x * sb + local.y * cb);

        float heading = angle + dir * 1.5707963;
        float ch = cos(heading), sh = sin(heading);
        vec3 rotated = vec3(local.x * ch + local.z * sh, local.y, -local.x * sh + local.z * ch);

        vec3 worldPos = aCenter + vec3(cos(angle) * rad, sin(angle * 2.0 + ph) * 3.2, sin(angle) * rad) + rotated;
        vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz) * .0006;
        vFog = 1.0 - exp(-d * d);
        vSunLit = clamp(0.45 + 0.55 * abs(position.x), 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 haze;
      varying float vFog;
      varying float vSunLit;
      void main() {
        vec3 wingCol = mix(vec3(0.16, 0.13, 0.11), vec3(0.92, 0.84, 0.70), vSunLit * 0.72);
        vec3 col = mix(wingCol, haze, vFog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(instGeo, material);
  mesh.frustumCulled = false;
  mesh.name = 'Soaring birds';
  mesh.userData.skipGtao = true;
  return mesh;
}
