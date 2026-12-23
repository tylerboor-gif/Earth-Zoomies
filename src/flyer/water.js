import * as THREE from 'three';

// What water does around the flyer, drawn in the chase scene over whichever sea,
// river or lake is on screen: a pushed-down patch under a hover, sheets of spray
// and a foaming wake when he skims, and a crown and column when he goes in.
// Positions are metres east, up and south of him; the water itself stays put.

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ease = (start, end, value) => THREE.MathUtils.smoothstep(value, start, end);
const TAU = Math.PI * 2;
const DROPS = 2200;
const RINGS = 16;
const WAKE_POINTS = 96;
const WAKE_ACROSS = [-1, -.72, -.36, 0, .36, .72, 1];
const WAKE_LIFE = 5;
const METERS_PER_DEGREE = 111195;
// Mostly fine droplets, with a few heavy ones.
const bead = (fine, heavy) => fine + (heavy - fine) * Math.random() ** 5;
const random = (low, high) => low + Math.random() * (high - low);

const lace = `
  float wHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float wNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + 1.0), f.x), f.y);
  }
  // Broken foam: clumps, threads between them and fine bubbles, each fading before it can shimmer.
  float wLace(vec2 p) {
    float grain = max(length(dFdx(p)), length(dFdy(p)));
    vec2 warp = vec2(wNoise(p * 0.6 + 3.1), wNoise(p * 0.6 + 17.0)) * 2.2;
    float a = wNoise(p * 0.9 + warp), b = wNoise(p * 2.3 - warp * 1.3);
    float c = mix(wNoise(p * 6.1 + warp), 0.5, smoothstep(0.05, 0.16, grain));
    float d = mix(wNoise(p * 15.0), 0.5, smoothstep(0.02, 0.07, grain));
    float thread = 1.0 - smoothstep(0.0, 0.13, abs(b - 0.5));
    return smoothstep(0.44, 0.80, a * 0.34 + b * 0.22 + c * 0.26 + d * 0.18 + thread * 0.17);
  }`;

const surface = parameters => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...parameters });

/** The dent under a low flyer, with ripples racing outwards. */
function makePatch(light) {
  const rings = 44, spokes = 72, reach = 15;
  const position = [], index = [];
  for (let i = 0; i <= rings; i++) {
    const r = reach * (i / rings) ** 1.35;
    for (let j = 0; j < spokes; j++) {
      position.push(Math.cos(j / spokes * TAU) * r, 0, Math.sin(j / spokes * TAU) * r);
      if (!i) continue;
      const a = (i - 1) * spokes + j, b = (i - 1) * spokes + (j + 1) % spokes;
      index.push(a, b, a + spokes, b, b + spokes, a + spokes);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  const uniforms = {
    push: { value: 0 }, fast: { value: 0 }, clock: { value: 0 }, churn: { value: 0 },
    drift: { value: new THREE.Vector2() }, along: { value: new THREE.Vector2(0, -1) }, light,
  };
  const wave = `
    uniform float push, fast, clock, churn;
    uniform vec2 along;
    float stretched(vec2 p) { float a = dot(p, along); return length(vec2(length(p - along * a), a * mix(1.0, 0.5, fast))); }
    float level(vec2 p) {
      float r = stretched(p), bowl = 1.5 + fast * 0.8;
      return push * (-0.42 * exp(-pow(r / bowl, 2.0)) + 0.30 * exp(-pow((r - bowl * 1.55) / (bowl * 0.5), 2.0))
        + 0.10 * sin(r * 2.7 - clock * 11.0) * exp(-r * 0.26) * smoothstep(bowl, bowl * 2.0, r));
    }`;
  const mesh = new THREE.Mesh(geometry, surface({
    uniforms,
    vertexShader: `${wave}
      varying vec2 spot;
      varying vec3 seen;
      void main() {
        spot = position.xz;
        vec4 view = modelViewMatrix * vec4(position.x, level(position.xz) + 0.03, position.z, 1.0);
        seen = view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `${wave}${lace}
      uniform vec2 drift;
      uniform vec3 light;
      varying vec2 spot;
      varying vec3 seen;
      void main() {
        float e = 0.05, r = stretched(spot), bowl = 1.5 + fast * 0.8;
        vec2 slope = vec2(level(spot + vec2(e, 0.0)) - level(spot - vec2(e, 0.0)), level(spot + vec2(0.0, e)) - level(spot - vec2(0.0, e))) / (2.0 * e);
        vec3 normal = normalize((viewMatrix * vec4(-slope.x, 1.0, -slope.y, 0.0)).xyz);
        float facing = max(dot(normal, normalize(-seen)), 0.0);
        float mirror = 0.04 + 0.96 * pow(1.0 - facing, 4.0);
        vec3 water = mix(vec3(0.05, 0.19, 0.24), vec3(0.74, 0.86, 0.96), clamp(mirror + slope.x * 0.25 + slope.y * 0.15, 0.0, 1.0));
        float web = wLace((spot - drift) * 1.15), fine = wLace((spot - drift) * 2.9 + clock * 0.3);
        float rim = exp(-pow((r - bowl * 1.6) / (bowl * 0.62), 2.0));
        float ridge = smoothstep(0.35, 0.95, sin(r * 2.7 - clock * 11.0)) * exp(-r * 0.22) * smoothstep(bowl, bowl * 2.2, r);
        float foam = clamp((rim * 1.15 + ridge * 0.55) * (0.10 + 0.95 * web) + churn * exp(-r * r * 0.10) * (0.20 + 0.75 * max(web, fine)), 0.0, 1.0);
        // At speed the water only breaks once he has passed over it.
        float ahead = mix(1.0, 1.0 - smoothstep(-0.5, 3.2, dot(spot, along)), fast);
        foam *= mix(0.80, 0.70, fast) * ahead;
        float shaped = smoothstep(0.02, 0.34, length(slope)) * 0.78 * mix(1.0, 0.35 + 0.65 * ahead, fast);
        float edge = 1.0 - smoothstep(9.0, 14.5, length(spot));
        float a = max(shaped, foam * 0.94) * edge * clamp(max(push * 1.4, churn), 0.0, 1.0);
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(water, vec3(0.96, 0.985, 1.0), foam) * light, a);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, uniforms, geometry };
}

/** The foaming V he leaves behind him. */
function makeWake(light) {
  const wide = WAKE_ACROSS.length;
  const position = new Float32Array(WAKE_POINTS * wide * 3);
  const info = new Float32Array(WAKE_POINTS * wide * 4); // across, metres along, age, strength
  const breadth = new Float32Array(WAKE_POINTS * wide);
  const index = [];
  for (let i = 1; i < WAKE_POINTS; i++) for (let j = 1; j < wide; j++) {
    const a = (i - 1) * wide + j - 1;
    index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('info', new THREE.BufferAttribute(info, 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('breadth', new THREE.BufferAttribute(breadth, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, surface({
    uniforms: { light },
    vertexShader: `
      attribute vec4 info;
      attribute float breadth;
      varying vec4 vInfo;
      varying float vBreadth;
      void main() { vInfo = info; vBreadth = breadth; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${lace}
      uniform vec3 light;
      varying vec4 vInfo;
      varying float vBreadth;
      void main() {
        float x = abs(vInfo.x), age = vInfo.z;
        vec2 p = vec2(vInfo.x * vBreadth, vInfo.y);
        float web = wLace(p * 0.8), fine = wLace(p * 2.1 + 9.0);
        float arms = exp(-pow((x - 0.74) / mix(0.24, 0.13, smoothstep(0.0, 0.3, age)), 2.0)), middle = 1.0 - smoothstep(0.10, 0.62, x);
        float fade = pow(1.0 - age, 1.4) * smoothstep(0.0, 0.10, age);
        float solid = mix(0.22, 0.08, smoothstep(0.0, 0.5, age));
        float foam = (arms * 0.95 + middle * 0.80) * (solid + (1.0 - solid) * max(web, fine * 0.7));
        float a = clamp(foam * fade * vInfo.w, 0.0, 0.92);
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(vec3(0.60, 0.82, 0.86), vec3(0.96, 0.985, 1.0), clamp(foam * 1.3, 0.0, 1.0)) * light, a);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, geometry, position, info, breadth, points: [] };
}

/** Rings that spread from a splash or a boot. */
function makeRings(light) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  const spots = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 4), 4); // x, z, radius, seed
  const looks = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 2), 2); // age, strength
  geometry.setAttribute('spot', spots);
  geometry.setAttribute('look', looks);
  geometry.instanceCount = RINGS;
  const mesh = new THREE.Mesh(geometry, surface({
    uniforms: { light },
    vertexShader: `
      attribute vec4 spot;
      attribute vec2 look;
      varying vec2 at, vLook;
      varying float size, seed;
      void main() {
        at = position.xz; vLook = look; size = spot.z; seed = spot.w;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(spot.x + position.x * spot.z, 0.02, spot.y + position.z * spot.z, 1.0);
      }`,
    fragmentShader: `${lace}
      uniform vec3 light;
      varying vec2 at, vLook;
      varying float size, seed;
      void main() {
        float r = length(at);
        if (r > 1.0 || vLook.y < 0.004) discard;
        float web = wLace(at * size * 0.75 + seed * 40.0);
        float thick = clamp(0.75 / size, 0.05, 0.30);
        float ring = exp(-pow((r - 0.86 + thick * 0.4) / thick, 2.0)), inside = (1.0 - smoothstep(0.55, 0.85, r)) * smoothstep(0.25, 0.7, vLook.y);
        float a = clamp((ring * (0.15 + 0.80 * web) + inside * (0.06 + 0.72 * web * web) * pow(1.0 - vLook.x, 2.0)) * vLook.y * pow(1.0 - vLook.x, 1.5), 0.0, 0.92);
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.94, 0.975, 1.0) * light, a);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, geometry, spots, looks, list: Array.from({ length: RINGS }, () => ({ x: 0, z: 0, age: 1, life: 1, grow: 1, strength: 0, seed: 0 })), next: 0 };
}

/** Droplets and mist. Fast ones stretch along their path. */
function makeSpray(light) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const place = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4).setUsage(THREE.DynamicDrawUsage); // position, size
  const motion = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4).setUsage(THREE.DynamicDrawUsage); // stretch, opacity
  const seeds = new THREE.InstancedBufferAttribute(Float32Array.from({ length: DROPS }, () => Math.random()), 1);
  geometry.setAttribute('place', place);
  geometry.setAttribute('motion', motion);
  geometry.setAttribute('seed', seeds);
  geometry.instanceCount = 0;
  const mesh = new THREE.Mesh(geometry, surface({
    uniforms: { light },
    vertexShader: `
      attribute vec4 place, motion;
      attribute float seed;
      varying vec2 at;
      varying float vSeed, strength;
      void main() {
        vec4 view = modelViewMatrix * vec4(place.xyz, 1.0);
        vec2 path = (modelViewMatrix * vec4(motion.xyz, 0.0)).xy;
        float far = max(0.1, -view.z), run = length(path);
        vec2 long_ = run > 1e-4 ? path / run : vec2(0.0, 1.0);
        view.xy += long_ * position.y * (place.w + min(run, place.w * 4.5)) + vec2(long_.y, -long_.x) * position.x * place.w;
        at = position.xy; vSeed = seed;
        strength = motion.w * smoothstep(0.7, 2.6, far);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `${lace}
      uniform vec3 light;
      varying vec2 at;
      varying float vSeed, strength;
      void main() {
        float d = length(at), grain = wNoise(at * 2.3 + vSeed * 71.0) * 0.5 + wNoise(at * 5.3 + vSeed * 31.0) * 0.3 + wNoise(at * 12.0 + vSeed * 11.0) * 0.2;
        float a = smoothstep(1.0, 0.0, d + (0.5 - grain) * 0.8) * strength;
        if (a < 0.006) discard;
        gl_FragColor = vec4(mix(vec3(0.80, 0.89, 0.94), vec3(1.0), 0.35 + 0.65 * grain) * light, a);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 22;
  const drops = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 0, alpha: 0, drag: 0 }));
  return { mesh, geometry, place, motion, drops, next: 0 };
}

export class FlyerWater {
  constructor() {
    this.light = { value: new THREE.Color(1, 1, 1) };
    this.root = new THREE.Group();
    this.root.name = 'flyer-water';
    this.patch = makePatch(this.light);
    this.wake = makeWake(this.light);
    this.rings = makeRings(this.light);
    this.spray = makeSpray(this.light);
    this.root.add(this.wake.mesh, this.patch.mesh, this.rings.mesh, this.spray.mesh);
    this.firstPersonScene = new THREE.Scene();
    this.firstPersonCamera = new THREE.PerspectiveCamera(45, 1, .1, 4000);
    this.target = new THREE.Vector3();
    this.last = null;
    this.surface = 0;
    this.push = 0;
    this.churn = 0;
    this.clock = 0;
    this.travelled = 0;
    this.sprayDue = 0;
    this.ringDue = 0;
    this.splashes = 0;
    this.loudness = 0;
    this.active = false;
  }

  clear() {
    for (const drop of this.spray.drops) drop.life = 0;
    for (const ring of this.rings.list) ring.strength = 0;
    this.wake.points.length = 0;
    this.push = this.churn = this.loudness = 0;
  }

  emit(x, y, z, vx, vy, vz, size, life, alpha, drag = 1.2) {
    const drop = this.spray.drops[this.spray.next];
    this.spray.next = (this.spray.next + 1) % DROPS;
    Object.assign(drop, { x, y, z, vx, vy, vz, size, life, alpha, drag, age: 0 });
  }

  ring(x, z, strength, grow, life) {
    const ring = this.rings.list[this.rings.next];
    this.rings.next = (this.rings.next + 1) % RINGS;
    Object.assign(ring, { x, z, strength, grow, life, age: 0, seed: Math.random() });
  }

  /** A crown, a column and spreading rings. Strength runs from 0 to 1. */
  splash(strength, x = 0, z = 0, vx = 0, vz = 0) {
    const count = Math.round(40 + 1050 * strength);
    const tall = Math.sqrt(strength);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU, column = i % 3 === 0;
      const out = column ? random(0, 1.6) * tall : random(3, 10) * tall;
      const up = column ? random(7, 21) * tall : random(4, 12) * tall;
      const start = column ? random(0, .5) : random(.4, 1.3) * (1 + strength);
      const carry = random(.15, .55);
      this.emit(x + Math.cos(angle) * start, .1, z + Math.sin(angle) * start,
        Math.cos(angle) * out + vx * carry, up, Math.sin(angle) * out + vz * carry,
        bead(.018, .20) * (1 + .9 * strength), random(.9, 1.5) + 1.3 * strength, random(.45, .9), .55);
    }
    for (let i = 0; i < 34 * strength; i++) {
      const angle = Math.random() * TAU;
      this.emit(x, random(.2, 1.5), z, Math.cos(angle) * random(1, 5), random(.5, 5) * tall, Math.sin(angle) * random(1, 5), random(.6, 1.4) * tall, random(.6, 1.3), .08, 2.2);
    }
    this.ring(x, z, .55 + .35 * strength, 2 + 4.5 * strength, 2.2 + 2 * strength);
    if (strength > .3) this.ring(x, z, .8, 1.2 + 2 * strength, 3);
  }

  /**
   * @param {object} state overWater, height above the water, altitude, lat, lon, speed over
   *   the ground, direction of travel in radians, splashCount, splash, submerged and dusk
   */
  update(dt, state) {
    const { overWater, height, altitude, lat, lon, speed, direction, vertical = 0, submerged, detail = 1 } = state;
    if (overWater) this.surface = altitude - height;
    const east = Math.sin(direction), south = -Math.cos(direction);
    if (this.last && dt > 0) {
      const dx = ((lon - this.last.lon + 540) % 360 - 180) * METERS_PER_DEGREE * Math.cos(lat * Math.PI / 180);
      const dz = -(lat - this.last.lat) * METERS_PER_DEGREE;
      if (Math.hypot(dx, dz) > 2500) this.clear();
      else this.shift(dx, dz);
    }
    this.last = { lat, lon };
    const newSplash = state.splashCount > this.splashes;
    this.splashes = state.splashCount;
    this.light.value.setRGB(...(state.dusk ? [.66, .53, .56] : [1, 1, 1]));
    if (dt <= 0) return this.active;
    this.clock += dt;

    const near = overWater ? 1 - ease(1.6, 13, height) : 0;
    const fast = ease(12, 110, speed);
    const pushing = submerged ? 0 : near * lerp(.85, 1, fast);
    this.push += (pushing - this.push) * (1 - Math.exp(-dt * 7));
    this.churn += ((submerged ? 1 : near * .35 * (1 - fast)) - this.churn) * (1 - Math.exp(-dt * (submerged ? 9 : 2)));
    this.loudness = Math.max(near * (.22 + .5 * fast), submerged ? .5 : 0);

    if (newSplash) this.splash(state.splash, 0, 0, east * speed, south * speed);
    if (near > .02 && !submerged) {
      // Downwash throws mist outwards; at speed it becomes two sheets peeling off either side.
      this.sprayDue += dt * near * near * detail * lerp(300, 1150, fast);
      const step = speed * dt;
      for (; this.sprayDue >= 1; this.sprayDue--) {
        if (Math.random() > fast) {
          const angle = Math.random() * TAU, r = random(1.2, 2.3), out = random(2.5, 6) * (.5 + near);
          this.emit(Math.cos(angle) * r, .06, Math.sin(angle) * r, Math.cos(angle) * out + east * speed * .8, random(.5, 2.3) * near, Math.sin(angle) * out + south * speed * .8,
            bead(.012, .11), random(.4, .95), random(.4, .9), 2.4);
        } else {
          const side = Math.random() < .5 ? -1 : 1, across = side * random(.5, 1.5), back = random(-1.2, .8) - Math.random() * step;
          const out = side * random(2, 9) * (.6 + fast * .7), carry = random(.72, .97);
          this.emit(east * back - south * across, .08, south * back + east * across,
            east * speed * carry - south * out, random(2, 8.5) * (.4 + .6 * fast) * near, south * speed * carry + east * out,
            bead(.018, .20), random(.5, 1.2), random(.4, .9), .35);
        }
      }
      this.ringDue -= dt;
      if (this.ringDue <= 0 && speed < 14) {
        this.ring(0, 0, .34 * near, 3.4, 2);
        this.ringDue = .42;
      }
    }
    if (submerged && Math.random() < dt * 70) {
      const angle = Math.random() * TAU, r = Math.random() * 1.1;
      this.emit(Math.cos(angle) * r, 0, Math.sin(angle) * r, random(-.6, .6), random(1, 3.2), random(-.6, .6), random(.10, .26), random(.35, .7), .7, .8);
    }

    this.layWake(dt, near * ease(5, 30, speed) * (submerged ? 0 : 1), speed, east, south);
    this.moveDrops(dt);
    this.growRings(dt);
    const { uniforms } = this.patch;
    uniforms.push.value = this.push;
    uniforms.churn.value = this.churn;
    uniforms.fast.value = fast;
    uniforms.clock.value = this.clock;
    if (speed > 1) uniforms.along.value.set(east, south);
    this.patch.mesh.visible = this.push > .01 || this.churn > .01;
    this.active = this.patch.mesh.visible || this.wake.mesh.visible || this.rings.mesh.visible || this.spray.geometry.instanceCount > 0;
    // Where the water lies under him, for the chase scene.
    this.drop = altitude - this.surface;
    return this.active;
  }

  /** He moved, so everything lying on the water slides the other way. */
  shift(dx, dz) {
    for (const drop of this.spray.drops) { drop.x -= dx; drop.z -= dz; }
    for (const ring of this.rings.list) { ring.x -= dx; ring.z -= dz; }
    for (const point of this.wake.points) { point.x -= dx; point.z -= dz; }
    const drift = this.patch.uniforms.drift.value;
    drift.set((drift.x - dx) % 4096, (drift.y - dz) % 4096);
    this.travelled += Math.hypot(dx, dz);
  }

  moveDrops(dt) {
    const { drops, place, motion, geometry } = this.spray;
    let shown = 0;
    for (const drop of drops) {
      if (drop.life <= 0) continue;
      drop.age += dt;
      const slow = Math.exp(-dt * drop.drag);
      drop.vx *= slow; drop.vz *= slow;
      drop.vy = drop.vy * Math.exp(-dt * drop.drag * .5) - 9.8 * dt;
      drop.x += drop.vx * dt; drop.y += drop.vy * dt; drop.z += drop.vz * dt;
      if (drop.age >= drop.life || drop.y < -.25) { drop.life = 0; continue; }
      const t = drop.age / drop.life;
      place.setXYZW(shown, drop.x, drop.y, drop.z, drop.size * (.7 + 1.5 * t));
      motion.setXYZW(shown, drop.vx * .018, drop.vy * .018, drop.vz * .018, drop.alpha * Math.min(1, t * 14) * (1 - t) ** 1.3);
      shown++;
    }
    place.needsUpdate = motion.needsUpdate = true;
    geometry.instanceCount = shown;
  }

  growRings(dt) {
    const { list, spots, looks, mesh } = this.rings;
    let any = false;
    list.forEach((ring, i) => {
      if (ring.strength > 0) {
        ring.age += dt;
        if (ring.age >= ring.life) ring.strength = 0;
        any = true;
      }
      spots.setXYZW(i, ring.x, ring.z, .5 + ring.grow * Math.sqrt(ring.age) * 1.25, ring.seed);
      looks.setXY(i, Math.min(1, ring.age / ring.life), ring.strength);
    });
    spots.needsUpdate = looks.needsUpdate = true;
    mesh.visible = any;
  }

  layWake(dt, strength, speed, east, south) {
    const { points, position, info, breadth, geometry, mesh } = this.wake;
    for (const point of points) point.age += dt / WAKE_LIFE;
    while (points.length && points.at(-1).age >= 1) points.pop();
    const apart = points.length > 1 ? Math.hypot(points[1].x, points[1].z) : Infinity;
    if (!points.length || apart > Math.max(1.2, speed * WAKE_LIFE / (WAKE_POINTS - 8))) points.unshift({});
    Object.assign(points[0], { x: 0, z: 0, age: 0, strength, speed, east, south, along: this.travelled });
    if (points.length > WAKE_POINTS) points.length = WAKE_POINTS;
    const wide = WAKE_ACROSS.length;
    let any = false;
    points.forEach((point, i) => {
      const half = .7 + Math.min(1.6, point.speed * .008) + point.age * WAKE_LIFE * (1.1 + Math.min(3.4, point.speed * .02));
      if (point.strength > .01) any = true;
      WAKE_ACROSS.forEach((across, j) => {
        const k = i * wide + j;
        position.set([point.x - point.south * across * half, .015, point.z + point.east * across * half], k * 3);
        info.set([across, point.along % 4096, point.age, point.strength], k * 4);
        breadth[k] = half;
      });
    });
    geometry.setDrawRange(0, Math.max(0, points.length - 1) * (wide - 1) * 6);
    mesh.visible = any && points.length > 1;
    if (!mesh.visible) return;
    for (const name of ['position', 'info', 'breadth']) geometry.attributes[name].needsUpdate = true;
  }

  mountInChaseScene(scene, footLevel, bodyHeading) {
    if (this.root.parent !== scene) scene.add(this.root);
    this.root.position.set(0, footLevel - this.drop, 0);
    this.root.rotation.set(0, bodyHeading, 0);
  }

  unmountFromScene(scene) {
    if (this.root.parent === scene) scene.remove(this.root);
  }

  renderFirstPerson(renderer, aspect, worldView) {
    if (!worldView) return;
    const { firstPersonCamera: camera, firstPersonScene: scene, root } = this;
    if (root.parent !== scene) scene.add(root);
    root.position.set(0, -this.drop, 0);
    root.rotation.set(0, 0, 0);
    camera.aspect = aspect;
    camera.fov = clamp(worldView.fov || 45, 10, 120);
    camera.updateProjectionMatrix();
    camera.position.fromArray(worldView.position);
    camera.up.fromArray(worldView.up);
    camera.lookAt(this.target.fromArray(worldView.direction).add(camera.position));
    renderer.render(scene, camera);
  }

  dispose() {
    this.root.removeFromParent();
    for (const { mesh } of [this.patch, this.wake, this.rings, this.spray]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
