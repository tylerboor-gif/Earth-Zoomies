import * as THREE from 'three';

// Everything the air does around the flyer, drawn in the chase scene:
// passing streaks, trails off the hands and boots, the condensation cloud that
// forms near Mach 1, the shock that throws it off, and the bow shock beyond.

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ease = (start, end, value) => THREE.MathUtils.smoothstep(value, start, end);
const BACK = new THREE.Vector3(0, 0, 1);
const STREAKS = 170;
const TRAIL_POINTS = 44;
const TRAIL_LIFE = .55;

const noise = `
  float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

function makeStreaks() {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = new Float32Array(STREAKS * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = STREAKS;
  const uniforms = {
    travel: { value: 0 }, reach: { value: 1 }, amount: { value: 0 }, axis: { value: new THREE.Vector3(0, 0, 1) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      attribute vec4 seed;
      uniform float travel, reach, amount;
      uniform vec3 axis;
      varying float along, across, strength;
      void main() {
        vec3 side = normalize(cross(axis, vec3(0.13, 1.0, 0.07)));
        vec3 lift = cross(side, axis);
        float angle = seed.x * 6.2831853;
        float radius = 1.9 + 15.0 * seed.y * seed.y;
        float place = mod(seed.z * 96.0 + travel * (0.8 + 0.4 * seed.w), 96.0) - 70.0;
        vec3 center = (side * cos(angle) + lift * sin(angle)) * radius + axis * place;
        vec4 view = viewMatrix * vec4(center + axis * reach * (position.y - 0.5) * (0.6 + seed.w), 1.0);
        vec3 direction = mat3(viewMatrix) * axis;
        vec3 wide = normalize(cross(direction, view.xyz) + vec3(1e-5));
        float distance = max(0.5, -view.z);
        view.xyz += wide * position.x * (0.0022 + 0.0011 * distance);
        along = position.y;
        across = position.x;
        strength = amount * (0.35 + 0.65 * seed.w) * smoothstep(-70.0, -40.0, place) * smoothstep(1.2, 4.0, distance);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying float along, across, strength;
      void main() {
        float a = strength * smoothstep(0.0, 0.35, along) * smoothstep(1.0, 0.8, along) * (1.0 - across * across);
        gl_FragColor = vec4(0.90, 0.95, 1.0, a);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return { mesh, uniforms };
}

function makeTrail() {
  const position = new Float32Array(TRAIL_POINTS * 6);
  const tangent = new Float32Array(TRAIL_POINTS * 6);
  const info = new Float32Array(TRAIL_POINTS * 6); // side, age, strength
  const index = [];
  for (let i = 0; i < TRAIL_POINTS; i++) {
    info[i * 6] = -1; info[i * 6 + 3] = 1;
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('tangentDirection', new THREE.BufferAttribute(tangent, 3));
  geometry.setAttribute('info', new THREE.BufferAttribute(info, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 tangentDirection;
      attribute vec3 info;
      varying vec3 vInfo;
      varying float close;
      void main() {
        vec4 view = viewMatrix * vec4(position, 1.0);
        vec3 wide = normalize(cross(mat3(viewMatrix) * tangentDirection, view.xyz) + vec3(1e-5));
        view.xyz += wide * info.x * (0.010 + info.y * 0.085);
        vInfo = info;
        close = smoothstep(0.8, 3.0, -view.z);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec3 vInfo;
      varying float close;
      void main() {
        float edge = 1.0 - vInfo.x * vInfo.x;
        float fade = (1.0 - vInfo.y) * smoothstep(0.0, 0.04, vInfo.y);
        gl_FragColor = vec4(0.94, 0.97, 1.0, edge * fade * fade * vInfo.z * close);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  const points = Array.from({ length: TRAIL_POINTS }, () => ({ at: new THREE.Vector3(), age: 1, strength: 0 }));
  return { mesh, points, geometry, position, tangent, info };
}

function makeCloud() {
  const uniforms = {
    amount: { value: 0 }, clock: { value: 0 }, throwOff: { value: 0 }, bloom: { value: 0 },
    eye: { value: new THREE.Vector3() }, up: { value: new THREE.Vector3(0, 1, 0) },
  };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthTest: false, depthWrite: false, side: THREE.BackSide,
    vertexShader: `
      varying vec3 spot;
      void main() {
        spot = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(spot, 1.0);
      }`,
    fragmentShader: `
      uniform float amount, clock, throwOff, bloom;
      uniform vec3 eye, up;
      uniform mat4 modelMatrix;
      varying vec3 spot;
      ${noise}
      // Local z runs downstream. The cloud opens from his shoulders like a
      // skirt and ends in a sharp disc, where the shock restores the pressure.
      float density(vec3 p) {
        float r = length(p.xy);
        float z = p.z - throwOff;
        float skirt = 0.40 + bloom + max(0.0, z + 0.55) * (0.92 + bloom * 0.25);
        float thick = 0.13 + 0.17 * max(0.0, z + 0.55) + bloom * 0.30;
        float shell = exp(-pow((r - skirt) / thick, 2.0));
        float veil = 0.22 * smoothstep(skirt, skirt * 0.55, r) * smoothstep(0.55, 0.95, z);
        float body = (shell + veil) * smoothstep(-0.60, 0.15, z) * (1.0 - smoothstep(0.98, 1.10 + bloom * 0.6, z));
        float wisps = vnoise(vec3(p.xy * 2.6, z * 1.7 - clock * 11.0)) * 0.65 + vnoise(vec3(p.xy * 6.5, z * 3.5 - clock * 19.0)) * 0.35;
        return body * smoothstep(0.26, 0.74, wisps + 0.04);
      }
      void main() {
        mat3 turn = mat3(normalize(modelMatrix[0].xyz), normalize(modelMatrix[1].xyz), normalize(modelMatrix[2].xyz));
        vec3 half_ = 0.5 * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        vec3 from = (eye - modelMatrix[3].xyz) * turn;
        vec3 ray = normalize(spot - eye) * turn;
        vec3 a = (-half_ - from) / ray, b = (half_ - from) / ray;
        vec3 lo = min(a, b), hi = max(a, b);
        float start = max(0.0, max(lo.x, max(lo.y, lo.z))), stop = min(hi.x, min(hi.y, hi.z));
        if (stop <= start) discard;
        const int STEPS = 26;
        float stride = (stop - start) / float(STEPS);
        float t = start + stride * hash(vec3(gl_FragCoord.xy, clock));
        vec3 lamp = normalize(up + vec3(0.3, 0.0, 0.25)) * turn;
        float clear = 1.0, light = 0.0;
        for (int i = 0; i < STEPS; i++) {
          vec3 p = from + ray * t;
          float d = density(p) * amount;
          if (d > 0.004) {
            float block = 1.0 - exp(-d * stride * 3.4);
            float lit = 0.70 + 0.30 * clamp(dot(normalize(vec3(p.xy, 0.3)), lamp), -1.0, 1.0);
            light += clear * block * lit;
            clear *= 1.0 - block;
          }
          t += stride;
        }
        float alpha = 1.0 - clear;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(mix(vec3(0.70, 0.79, 0.90), vec3(1.0), light / max(alpha, 1e-4)), alpha * 0.94);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 30;
  return { mesh, uniforms };
}

function makeBowShock() {
  // A paraboloid of revolution, apex upstream.
  const profile = [];
  for (let i = 0; i <= 26; i++) {
    const s = i / 26;
    profile.push(new THREE.Vector2(Math.max(.001, 1.05 * s ** .5 * (1 + s * .6)), s * 3.6));
  }
  const geometry = new THREE.LatheGeometry(profile, 48);
  geometry.rotateX(Math.PI / 2);
  const uniforms = { amount: { value: 0 }, heat: { value: 0 }, clock: { value: 0 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vNormal2, vView, vSpot;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal2 = normalize(normalMatrix * normal);
        vView = normalize(-view.xyz);
        vSpot = position;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform float amount, heat, clock;
      varying vec3 vNormal2, vView, vSpot;
      ${noise}
      void main() {
        float graze = pow(1.0 - abs(dot(normalize(vNormal2), normalize(vView))), 2.6);
        float ring = atan(vSpot.y, vSpot.x);
        float flow = vnoise(vec3(cos(ring) * 5.0, sin(ring) * 5.0, vSpot.z * 1.1 - clock * 16.0)) * 0.6
          + vnoise(vec3(cos(ring) * 17.0, sin(ring) * 17.0, vSpot.z * 0.8 - clock * 26.0)) * 0.4;
        float tail = 1.0 - smoothstep(0.35, 3.4, vSpot.z);
        float a = amount * tail * (graze * (0.35 + flow) + heat * smoothstep(0.42, 0.9, flow) * 0.30);
        vec3 cool = vec3(0.62, 0.80, 1.0);
        vec3 hot = mix(vec3(1.0, 0.36, 0.10), vec3(1.0, 0.80, 0.52), smoothstep(0.7, 0.0, vSpot.z));
        gl_FragColor = vec4(mix(cool, hot, heat), a);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 25;
  return { mesh, uniforms };
}

export class FlyerAir {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.name = 'flyer-air';
    scene.add(this.root);
    this.streaks = makeStreaks();
    this.trails = [0, 1, 2, 3].map(makeTrail);
    this.cloud = makeCloud();
    this.burst = makeCloud();
    this.bow = makeBowShock();
    this.root.add(this.streaks.mesh, ...this.trails.map(trail => trail.mesh), this.cloud.mesh, this.burst.mesh, this.bow.mesh);
    this.axis = new THREE.Vector3(0, 0, 1);
    this.turn = new THREE.Quaternion();
    this.velocity = new THREE.Vector3();
    this.boomAge = 10;
    this.heading = null;
    this.clock = 0;
    this.moist = 0;
  }

  boom() { this.boomAge = 0; }

  clear() {
    this.root.visible = false;
    this.heading = null;
    this.boomAge = 10;
    for (const trail of this.trails) for (const point of trail.points) point.strength = 0;
  }

  /**
   * @param emitters world positions of the hands and boots
   */
  update(dt, { camera, center, emitters, speed, mach, verticalSpeed, groundSpeed, turnRate, heading, density, accelerating, firstPerson }) {
    this.root.visible = true;
    this.clock += dt;
    this.boomAge += dt;
    this.axis.set(0, -verticalSpeed, Math.max(.01, groundSpeed)).normalize();
    this.turn.setFromUnitVectors(BACK, this.axis);

    const { uniforms } = this.streaks;
    uniforms.axis.value.copy(this.axis);
    uniforms.travel.value = (uniforms.travel.value + dt * Math.min(speed, 460) * .55) % 9600;
    uniforms.reach.value = clamp(speed * .013, .15, 11);
    uniforms.amount.value = (.05 * ease(18, 70, speed) + .17 * ease(90, 420, speed)) * Math.sqrt(density);
    this.streaks.mesh.visible = uniforms.amount.value > .004;

    // The cloud needs humid air and only forms in a narrow band around Mach 1.
    const band = Math.exp(-(((mach - .985) / .062) ** 2)) * (accelerating ? 1 : .55);
    const flicker = .78 + .22 * Math.sin(this.clock * 23) * Math.sin(this.clock * 37 + 1);
    const wanted = this.boomAge < .5 ? 0 : band * flicker * ease(.12, .45, density);
    this.moist += (wanted - this.moist) * (1 - Math.exp(-dt * (this.boomAge < .5 ? 40 : 9)));
    const gone = this.boomAge;
    this.place(this.cloud, center, camera, 6, this.moist, 0, 0);
    this.place(this.burst, center, camera, 6 + gone * 90, ease(.12, .45, density) * .95 * Math.max(0, 1 - gone / .5) ** 1.8, gone * 17 + gone * gone * 60, gone * 13);

    const supersonic = ease(1.02, 1.7, mach) * Math.sqrt(density);
    const heat = ease(2.6, 5.5, mach);
    this.bow.mesh.visible = supersonic > .01;
    if (this.bow.mesh.visible) {
      const slim = lerp(1.15, .72, ease(1, 4, mach));
      this.bow.mesh.position.copy(center).addScaledVector(this.axis, -1.72);
      this.bow.mesh.quaternion.copy(this.turn);
      this.bow.mesh.scale.set(slim, slim, 1);
      this.bow.uniforms.amount.value = supersonic * (.24 + .5 * heat);
      this.bow.uniforms.heat.value = heat * .85;
      this.bow.uniforms.clock.value = this.clock;
    }

    if (firstPerson) this.cloud.mesh.visible = this.burst.mesh.visible = this.bow.mesh.visible = false;

    const spin = this.heading === null ? 0 : Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    this.heading = heading;
    const pull = clamp(Math.abs(turnRate) * speed / 95, 0, 1);
    const strength = Math.sqrt(density) * clamp(.05 * ease(110, 260, speed) + .60 * pull * ease(45, 110, speed) + .13 * ease(320, 700, speed), 0, .7);
    const pace = Math.min(speed, 150) / Math.max(speed, .01);
    this.velocity.set(0, -verticalSpeed, groundSpeed).multiplyScalar(pace * dt);
    this.trails.forEach((trail, index) => this.updateTrail(trail, emitters[index], dt, spin, strength * (index < 2 ? 1 : .6)));
  }

  place(cloud, center, camera, size, amount, throwOff, bloom) {
    cloud.mesh.visible = amount > .012;
    if (!cloud.mesh.visible) return;
    cloud.mesh.position.copy(center);
    cloud.mesh.quaternion.copy(this.turn);
    cloud.mesh.scale.setScalar(size);
    cloud.uniforms.amount.value = amount;
    cloud.uniforms.clock.value = this.clock;
    cloud.uniforms.throwOff.value = throwOff;
    cloud.uniforms.bloom.value = bloom;
    cloud.uniforms.eye.value.copy(camera.position);
  }

  updateTrail(trail, emitter, dt, spin, strength) {
    const { points, position, tangent, info } = trail;
    const cos = Math.cos(spin), sin = Math.sin(spin);
    let alive = false;
    if (dt > 0) {
      const newest = points.pop();
      points.unshift(newest);
      for (let i = 1; i < points.length; i++) {
        const { at } = points[i];
        const x = at.x * cos + at.z * sin;
        at.z = -at.x * sin + at.z * cos;
        at.x = x;
        at.add(this.velocity);
        points[i].age += dt / TRAIL_LIFE;
      }
      newest.at.copy(emitter);
      newest.age = 0;
      newest.strength = strength;
    }
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const before = points[Math.max(0, i - 1)].at, after = points[Math.min(points.length - 1, i + 1)].at;
      const visible = point.age < 1 ? point.strength : 0;
      if (visible > .01) alive = true;
      for (let side = 0; side < 2; side++) {
        const at = (i * 2 + side) * 3;
        position[at] = point.at.x; position[at + 1] = point.at.y; position[at + 2] = point.at.z;
        tangent[at] = after.x - before.x; tangent[at + 1] = after.y - before.y; tangent[at + 2] = after.z - before.z;
        info[at + 1] = Math.min(1, point.age); info[at + 2] = visible;
      }
    }
    trail.mesh.visible = alive;
    if (!alive) return;
    for (const name of ['position', 'tangentDirection', 'info']) trail.geometry.attributes[name].needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse(node => {
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }
}
