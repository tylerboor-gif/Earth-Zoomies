import * as THREE from 'three';

// Long hair. A few dozen guide locks are simulated in the chase scene, and every
// drawn card follows three of them in the vertex shader (see tools/flyer/hair.py).
//   _guide:  the three guides
//   _mix:    how much each one counts
//   _offset: from where they meet to this vertex, as a share of 0.1 m
//   _lean:   the direction the guides run at rest

const SAMPLES = 32; // points along each guide in the texture
const STEP = 1 / 120;
const CALM = .85; // share of a length correction that does not turn into speed
const CARRY = .85;
const REACH = .05; // farthest a point may move in one step
const { clamp, lerp } = THREE.MathUtils;

// What the hair slides over: [from bone, to bone, from radius, to radius].
const SHAPES = [
  ['neck_01', 'head', .064, .062], ['pelvis', 'spine_03', .150, .150], ['spine_03', 'neck_01', .152, .098],
  ['clavicle_l', 'upperarm_l', .080, .092], ['clavicle_r', 'upperarm_r', .080, .092],
  ['upperarm_l', 'lowerarm_l', .078, .062], ['upperarm_r', 'lowerarm_r', .078, .062],
];
// The skull, measured from the head bone: center and radii.
const SKULL = [0, .070, .006, .077, .089, .105];

export const hairVertexHead = `
  attribute vec4 _guide;
  attribute vec4 _mix;
  attribute vec4 _offset;
  attribute vec3 _lean;
  attribute vec4 _strand;
  uniform sampler2D hairGuides;
  uniform vec3 hairOrigin;
  uniform float hairCount;
  uniform float hairWind;
  uniform float hairTime;
  vec3 hairFrom, hairInto;
  vec3 guideAt(float guide, float t) {
    return texture2D(hairGuides, vec2((clamp(t, 0.0, 1.0) * ${SAMPLES - 1}.0 + 0.5) / ${SAMPLES}.0, (guide + 0.5) / hairCount)).xyz;
  }
  vec3 guidesAt(float t) { return guideAt(_guide.x, t) * _mix.x + guideAt(_guide.y, t) * _mix.y + guideAt(_guide.z, t) * _mix.z; }
  // The shortest turn from the resting direction to the present one.
  vec3 hairTurn(vec3 v) {
    vec3 axis = cross(hairFrom, hairInto);
    float along = dot(hairFrom, hairInto);
    return v * along + cross(axis, v) + axis * dot(axis, v) / max(1.0 + along, 0.05);
  }
  void hairBend() {
    hairFrom = normalize(_lean);
    hairInto = normalize(guidesAt(_strand.x + 0.05) - guidesAt(_strand.x - 0.05) + _lean * 1e-4);
  }
  vec3 hairPlace() {
    float loose = _strand.x * _strand.x * min(hairWind, 1.4);
    float beat = hairTime * 17.0 - _strand.x * 9.0 + _strand.y * 40.0;
    vec3 stray = vec3(sin(beat), sin(beat * 0.83 + 2.0), sin(beat * 1.21 + 4.0)) * loose * (0.002 + 0.009 * _strand.y * _strand.y);
    return hairOrigin + guidesAt(_strand.x) / dot(_mix.xyz, vec3(1.0)) + hairTurn(_offset.xyz * 0.1) + stray;
  }`;

/** The hair's own shadow: the same bend, drawn as plain depth. */
export function hairDepthMaterial(uniforms) {
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  material.customProgramCacheKey = () => 'flyer-hair-depth';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${hairVertexHead}`)
      .replace('#include <begin_vertex>', 'hairBend();\nvec3 transformed = hairPlace();');
  };
  return material;
}

/**
 * @param skin the loaded flyer
 * @returns uniforms for the hair materials and the simulation that feeds them
 */
export function createHair(skin) {
  const { hairNodes: NODES, hairGuides } = skin.getObjectByName('Flyer').userData;
  const GUIDES = hairGuides.length / 3 / NODES;
  const bones = {};
  let bindHead;
  skin.traverse(node => {
    if (!node.isSkinnedMesh || bones.head) return;
    node.skeleton.bones.forEach((bone, index) => {
      bones[bone.name] = bone;
      if (bone.name === 'head') bindHead = node.skeleton.boneInverses[index].clone();
    });
  });
  // Rest points in the space of the head bone.
  const count = GUIDES * NODES;
  const rest = new Float32Array(hairGuides);
  const point = new THREE.Vector3();
  for (let i = 0; i < count; i++) point.fromArray(rest, i * 3).applyMatrix4(bindHead).toArray(rest, i * 3);
  const unbind = bindHead.clone().invert();
  const origin = new THREE.Vector3().setFromMatrixPosition(unbind);
  const turnBack = new THREE.Matrix3().setFromMatrix4(unbind).elements;

  const lengths = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (i % NODES) lengths[i] = Math.hypot(rest[i * 3] - rest[i * 3 - 3], rest[i * 3 + 1] - rest[i * 3 - 2], rest[i * 3 + 2] - rest[i * 3 - 1]);
  }
  // Each guide holds on to its neighbours, so the hair moves as a mass.
  const ties = [];
  for (let a = 0; a < GUIDES; a++) {
    const near = [];
    for (let b = 0; b < GUIDES; b++) {
      if (b === a) continue;
      const middle = (NODES >> 1) * 3, i = a * NODES * 3 + middle, j = b * NODES * 3 + middle;
      near.push([Math.hypot(rest[i] - rest[j], rest[i + 1] - rest[j + 1], rest[i + 2] - rest[j + 2]), b]);
    }
    near.sort((x, y) => x[0] - y[0]);
    for (const [, b] of near.slice(0, 4)) if (a < b || !near.length) ties.push([a, b]);
  }

  const position = new Float32Array(count * 3);
  const previous = new Float32Array(count * 3);
  const goal = new Float32Array(count * 3);
  const before = new Float32Array(count * 3);
  const shapes = SHAPES.map(([from, to, r0, r1]) => ({ from: bones[from], to: bones[to], r0, r1, a: new THREE.Vector3(), b: new THREE.Vector3() }));
  // The combed hair may already lie closer than these round shapes; never push it off its place.
  {
    const hang = new THREE.Vector3(), start = new THREE.Vector3(), line = new THREE.Vector3();
    const bind = {};
    skin.traverse(node => {
      if (!node.isSkinnedMesh || bind.head) return;
      node.skeleton.bones.forEach((bone, index) => { bind[bone.name] = new THREE.Vector3().setFromMatrixPosition(node.skeleton.boneInverses[index].clone().invert()); });
    });
    for (const [index, [from, to]] of SHAPES.entries()) {
      const shape = shapes[index];
      start.copy(bind[from]);
      line.copy(bind[to]).sub(start);
      let share = 1;
      for (let i = 0; i < count; i++) {
        if (i % NODES < 2) continue;
        hang.fromArray(hairGuides, i * 3).sub(start);
        const t = clamp(hang.dot(line) / line.lengthSq(), 0, 1);
        share = Math.min(share, hang.addScaledVector(line, -t).length() / lerp(shape.r0, shape.r1, t));
      }
      share = Math.max(.6, share * .99);
      shape.r0 *= share;
      shape.r1 *= share;
    }
  }
  const solids = new Float64Array(shapes.length * 9);
  const pixels = new Uint16Array(SAMPLES * GUIDES * 4);
  const texture = new THREE.DataTexture(pixels, SAMPLES, GUIDES, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const uniforms = {
    hairGuides: { value: texture }, hairOrigin: { value: origin }, hairCount: { value: GUIDES },
    hairWind: { value: 0 }, hairTime: { value: 0 },
  };
  const toHead = new THREE.Matrix4();
  let settled = false;
  let clock = 0;
  let remainder = 0;
  let scale = 1;
  let most = 8; // top speed of the air that reaches the hair

  const spans = Array.from({ length: SAMPLES }, (_, k) => {
    const s = k / (SAMPLES - 1) * (NODES - 1), cell = Math.min(NODES - 2, Math.floor(s)), t = s - cell, t2 = t * t, t3 = t2 * t;
    return [Math.max(0, cell - 1), cell, cell + 1, Math.min(NODES - 1, cell + 2),
      (-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
  });

  /** Hand the present shape to the shader, seen from the unposed head. */
  function send(points) {
    const m = toHead.elements, r = turnBack;
    for (let guide = 0; guide < GUIDES; guide++) {
      const base = guide * NODES * 3;
      for (let k = 0; k < SAMPLES; k++) {
        const [a, b, c, d, wa, wb, wc, wd] = spans[k];
        const at = axis => points[base + a * 3 + axis] * wa + points[base + b * 3 + axis] * wb + points[base + c * 3 + axis] * wc + points[base + d * 3 + axis] * wd;
        const x = at(0), y = at(1), z = at(2);
        const hx = m[0] * x + m[4] * y + m[8] * z + m[12], hy = m[1] * x + m[5] * y + m[9] * z + m[13], hz = m[2] * x + m[6] * y + m[10] * z + m[14];
        const out = (guide * SAMPLES + k) * 4;
        pixels[out] = THREE.DataUtils.toHalfFloat(r[0] * hx + r[3] * hy + r[6] * hz);
        pixels[out + 1] = THREE.DataUtils.toHalfFloat(r[1] * hx + r[4] * hy + r[7] * hz);
        pixels[out + 2] = THREE.DataUtils.toHalfFloat(r[2] * hx + r[5] * hy + r[8] * hz);
      }
    }
    texture.needsUpdate = true;
  }

  function readBody() {
    const m = bones.head.matrixWorld;
    toHead.copy(m).invert();
    scale = m.getMaxScaleOnAxis();
    for (let i = 0; i < count; i++) point.fromArray(rest, i * 3).applyMatrix4(m).toArray(goal, i * 3);
    shapes.forEach((shape, index) => {
      const a = shape.a.setFromMatrixPosition(shape.from.matrixWorld), b = shape.b.setFromMatrixPosition(shape.to.matrixWorld);
      const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
      solids.set([a.x, a.y, a.z, ex, ey, ez, 1 / (ex * ex + ey * ey + ez * ez + 1e-9), shape.r0 * scale, (shape.r1 - shape.r0) * scale], index * 9);
    });
  }

  function reset() {
    position.set(goal);
    previous.set(goal);
    settled = true;
  }

  function integrate(air, gust, floor, target) {
    // On foot the hair streams at a slant and shows its length; in flight it lies along his back.
    const blowing = Math.hypot(air.x, air.y, air.z);
    const ease = most / (most + blowing);
    const wind = { x: air.x * ease, y: air.y * ease, z: air.z * ease };
    const speed = blowing * ease;
    const flutter = gust * clamp(speed / 12, 0, 1);
    // Most of the head's own bobbing is carried along; the rest makes the hair swing.
    const lx = (target[0] - position[0]) * CARRY, ly = (target[1] - position[1]) * CARRY, lz = (target[2] - position[2]) * CARRY;
    for (let i = 0; i < position.length; i += 3) {
      position[i] += lx; position[i + 1] += ly; position[i + 2] += lz;
      previous[i] += lx; previous[i + 1] += ly; previous[i + 2] += lz;
    }
    // It was combed while it hung, so its own set carries its weight as long as he holds his head up; the ends hang free.
    const up = bones.head.matrixWorld.elements, weight = 9.8 / scale;
    const setX = up[4] * weight, setY = up[5] * weight, setZ = up[6] * weight;
    for (let guide = 0; guide < GUIDES; guide++) {
      // Neighbours wave together.
      const root = guide * NODES * 3;
      const own = rest[root] * 24 + rest[root + 2] * 15 + (guide % 5) * .12;
      for (let node = 0; node < NODES; node++) {
        const i = (guide * NODES + node) * 3;
        const v = node / (NODES - 1);
        if (node < 2) {
          for (let axis = 0; axis < 3; axis++) previous[i + axis] = position[i + axis] = target[i + axis];
          continue;
        }
        const vx = (position[i] - previous[i]) / STEP, vy = (position[i + 1] - previous[i + 1]) / STEP, vz = (position[i + 2] - previous[i + 2]) / STEP;
        // Hair near the scalp sits in still air. Waves run down the length, faster in faster air.
        const open = .25 + .75 * Math.min(1, v * 1.8);
        const beat = clock * (5 + speed * .9) - v * 6.5;
        const swirl = flutter * v * (2.5 + speed * .55);
        const drag = 2.6 * open, set = 1 - .7 * v;
        const ax = (wind.x - vx) * drag + setX * set + swirl * (Math.sin(beat + own) + .5 * Math.sin(beat * 1.9 + own * 3.1));
        const ay = (wind.y - vy) * drag - 9.8 + setY * set + swirl * .8 * Math.sin(beat * 1.13 + own * 1.7);
        const az = (wind.z - vz) * drag + setZ * set + swirl * .6 * Math.sin(beat * .87 + own * 2.3);
        const px = position[i], py = position[i + 1], pz = position[i + 2];
        position[i] += clamp((px - previous[i]) * .975 + ax * STEP * STEP, -REACH, REACH);
        position[i + 1] += clamp((py - previous[i + 1]) * .975 + ay * STEP * STEP, -REACH, REACH);
        position[i + 2] += clamp((pz - previous[i + 2]) * .975 + az * STEP * STEP, -REACH, REACH);
        previous[i] = px; previous[i + 1] = py; previous[i + 2] = pz;
        // It remembers how it was combed, most of all at the roots.
        const hold = .16 * (1 - v) ** 4 + .0025;
        for (let axis = 0; axis < 3; axis++) position[i + axis] += (target[i + axis] - position[i + axis]) * hold;
      }
    }
    for (let k = 0; k < ties.length; k++) {
      const a = ties[k][0] * NODES * 3, b = ties[k][1] * NODES * 3;
      for (let node = 3; node < NODES; node++) {
        const i = a + node * 3, j = b + node * 3;
        const dx = position[j] - position[i], dy = position[j + 1] - position[i + 1], dz = position[j + 2] - position[i + 2];
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const gx = target[j] - target[i], gy = target[j + 1] - target[i + 1], gz = target[j + 2] - target[i + 2];
        const usual = Math.sqrt(gx * gx + gy * gy + gz * gz);
        const widest = usual * 1.3 + .008, least = usual * .2;
        if (far <= widest && far >= least) continue;
        const pull = (1 - (far > widest ? widest : least) / far) * .10;
        position[i] += dx * pull; position[i + 1] += dy * pull; position[i + 2] += dz * pull;
        position[j] -= dx * pull; position[j + 1] -= dy * pull; position[j + 2] -= dz * pull;
      }
    }
    // Taut hair does not kink: each piece leans toward the piece above it and the way the air pulls.
    const taut = .20 * clamp(speed / 6, 0, 1);
    const fx = wind.x * 2.6, fy = wind.y * 2.6 - 9.8, fz = wind.z * 2.6, force = Math.hypot(fx, fy, fz) || 1;
    if (taut > 0) for (let index = 0; index < count; index++) {
      const node = index % NODES;
      if (node < 3) continue;
      const i = index * 3, along = lengths[index] / (lengths[index - 1] || 1) * .4, reach = lengths[index] * scale * .6 / force, pull = taut * node / NODES;
      position[i] += (position[i - 3] + (position[i - 3] - position[i - 6]) * along + fx * reach - position[i]) * pull;
      position[i + 1] += (position[i - 2] + (position[i - 2] - position[i - 5]) * along + fy * reach - position[i + 1]) * pull;
      position[i + 2] += (position[i - 1] + (position[i - 1] - position[i - 4]) * along + fz * reach - position[i + 2]) * pull;
    }
    const m = bones.head.matrixWorld.elements, h = toHead.elements;
    for (let pass = 0; pass < 3; pass++) {
      for (let index = 0; index < count; index++) {
        const node = index % NODES;
        if (node < 2) continue;
        const i = index * 3;
        // Keep each piece its length, moving the lower end. That must not count as speed, or the ends whip up.
        const dx = position[i] - position[i - 3], dy = position[i + 1] - position[i - 2], dz = position[i + 2] - position[i - 1];
        const pull = lengths[index] * scale / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6);
        previous[i] += dx * (pull - 1) * CALM; previous[i + 1] += dy * (pull - 1) * CALM; previous[i + 2] += dz * (pull - 1) * CALM;
        let x = position[i - 3] + dx * pull, y = position[i - 2] + dy * pull, z = position[i - 1] + dz * pull;
        // The skull, as an ellipsoid in the head's own space.
        const sx = (h[0] * x + h[4] * y + h[8] * z + h[12] - SKULL[0]) / SKULL[3];
        const sy = (h[1] * x + h[5] * y + h[9] * z + h[13] - SKULL[1]) / SKULL[4];
        const sz = (h[2] * x + h[6] * y + h[10] * z + h[14] - SKULL[2]) / SKULL[5];
        const inside = Math.sqrt(sx * sx + sy * sy + sz * sz);
        let touched = false;
        if (inside < 1 && inside > 1e-6) {
          const lx = sx / inside * SKULL[3] + SKULL[0], ly = sy / inside * SKULL[4] + SKULL[1], lz = sz / inside * SKULL[5] + SKULL[2];
          x = m[0] * lx + m[4] * ly + m[8] * lz + m[12]; y = m[1] * lx + m[5] * ly + m[9] * lz + m[13]; z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
          touched = true;
        }
        for (let k = 0; k < solids.length; k += 9) {
          const ex = solids[k + 3], ey = solids[k + 4], ez = solids[k + 5];
          const px = x - solids[k], py = y - solids[k + 1], pz = z - solids[k + 2];
          const t = clamp((px * ex + py * ey + pz * ez) * solids[k + 6], 0, 1);
          const qx = px - ex * t, qy = py - ey * t, qz = pz - ez * t;
          const radius = solids[k + 7] + solids[k + 8] * t;
          const squared = qx * qx + qy * qy + qz * qz;
          if (squared >= radius * radius || squared < 1e-12) continue;
          const out = radius / Math.sqrt(squared) - 1;
          x += qx * out; y += qy * out; z += qz * out;
          touched = true;
        }
        if (y < floor) { y = floor; touched = true; }
        position[i] = x; position[i + 1] = y; position[i + 2] = z;
        if (touched) for (let axis = 0; axis < 3; axis++) previous[i + axis] += (position[i + axis] - previous[i + axis]) * .08;
      }
    }
  }

  const target = new Float32Array(count * 3);
  send(Float32Array.from(rest)); // identity until the first update
  return {
    uniforms,
    /** @param wind apparent wind in scene space, meters per second */
    update(dt, time, wind, gust = 1, floor = -Infinity, afoot = false) {
      most += ((afoot ? 7 : 22) - most) * (1 - Math.exp(-dt * 3));
      uniforms.hairTime.value = time;
      uniforms.hairWind.value = clamp(Math.hypot(wind.x, wind.y, wind.z) / 22, 0, 1.4) * gust;
      before.set(goal);
      readBody();
      if (!settled || Math.hypot(goal[0] - before[0], goal[1] - before[1], goal[2] - before[2]) > .9) reset();
      else if (dt > 0) {
        remainder = Math.min(remainder + dt, .05);
        const steps = Math.floor(remainder / STEP);
        remainder -= steps * STEP;
        for (let step = 1; step <= steps; step++) {
          clock += STEP;
          const blend = step / steps;
          for (let i = 0; i < target.length; i++) target[i] = lerp(before[i], goal[i], blend);
          integrate(wind, gust, floor, target);
        }
        if (!steps) goal.set(before);
        if (!Number.isFinite(position[count * 3 - 1])) reset();
      }
      send(position);
    },
    forget() { settled = false; },
    dispose() { texture.dispose(); },
  };
}
