import * as THREE from 'three';
import { linear, noiseChunk, patchMaterial, rimChunk } from './look.js';

const COLUMNS = 13;
const ROWS = 16;
const LENGTH = .92;
const STEP = 1 / 120;
const REACH = .055; // farthest a cloth point may move in one step
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;

// Body shapes the cloth slides over: [from bone, to bone, from radius, to radius].
const SHAPES = [
  ['pelvis', 'spine_03', .118, .128], ['spine_03', 'neck_01', .118, .066], ['head', 'head', .118, .118],
  ['clavicle_l', 'upperarm_l', .07, .078], ['clavicle_r', 'upperarm_r', .07, .078],
  ['upperarm_l', 'lowerarm_l', .066, .052], ['upperarm_r', 'lowerarm_r', .066, .052],
  ['thigh_l', 'calf_l', .098, .066], ['thigh_r', 'calf_r', .098, .066],
  ['calf_l', 'foot_l', .068, .058], ['calf_r', 'foot_r', .068, .058],
];

function capeMaterial(wear) {
  const material = new THREE.MeshStandardMaterial({ roughness: .82, side: THREE.DoubleSide });
  material.name = 'Flyer.cape';
  return patchMaterial(material, 'flyer-cape', {
    flyerWear: wear, cOuter: { value: linear('orange') }, cInner: { value: linear('navy').multiplyScalar(1.15) },
    cCream: { value: linear('cream') },
  }, {
    vertexHead: 'varying vec2 vCloth;',
    vertexBody: 'vCloth = uv;',
    fragmentHead: `varying vec2 vCloth;\nuniform float flyerWear;\nuniform vec3 cOuter, cInner, cCream;\n${noiseChunk}`,
    color: `
      vec2 cloth = vCloth * vec2(0.95, 0.92);
      float ragged = flyNoise(vec3(cloth.x * 34.0, cloth.y * 9.0, 1.7)) + 0.5 * flyNoise(vec3(cloth * 90.0, 4.0));
      float hem = 1.0 - vCloth.y;
      if (hem < flyerWear * 0.20 * ragged * ragged) discard;
      float hole = flyNoise(vec3(cloth * vec2(17.0, 11.0), 9.0)) + 0.14 * flyNoise(vec3(cloth * 120.0, 2.0));
      if (hole > 1.10 - flyerWear * 0.30) discard;
      vec3 dye = gl_FrontFacing ? cOuter : cInner;
      float border = min(min(vCloth.x, 1.0 - vCloth.x) * 0.95, hem * 0.92);
      float edgeWidth = max(fwidth(border), 0.0006);
      float band = smoothstep(0.016 - edgeWidth, 0.016 + edgeWidth, border) * (1.0 - smoothstep(0.027 - edgeWidth, 0.027 + edgeWidth, border));
      dye = mix(dye, cCream, band);
      float thread = sin(cloth.x * 2600.0) * sin(cloth.y * 2600.0);
      dye *= 1.0 + 0.07 * thread * (1.0 - smoothstep(0.4, 1.5, fwidth(cloth.y) * 2600.0));
      float soot = flyNoise(vec3(cloth * 9.0, 3.0)) * 0.6 + flyNoise(vec3(cloth * 30.0, 6.0)) * 0.4;
      dye = mix(dye, vec3(0.09, 0.07, 0.05), clamp(flyerWear * 1.1, 0.0, 0.65) * smoothstep(0.5, 0.95, soot + vCloth.y * 0.25));
      diffuseColor.rgb = dye;`,
    glow: rimChunk('0.14'),
  });
}

/**
 * A cloth cape simulated in the chase scene. The scene travels with the flyer,
 * so airspeed reaches the cloth as wind.
 */
export function createCape(skin, wear) {
  const bones = {};
  const inverseBind = {};
  skin.traverse(node => {
    if (!node.isSkinnedMesh || bones.pelvis) return;
    node.skeleton.bones.forEach((bone, index) => {
      bones[bone.name] = bone;
      inverseBind[bone.name] = node.skeleton.boneInverses[index];
    });
  });

  const count = COLUMNS * ROWS;
  const position = new Float32Array(count * 3);
  const previous = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const anchors = [];
  const links = [];
  const at = (row, column) => row * COLUMNS + column;

  // The collar edge wraps from one collarbone, behind the neck, to the other.
  for (let column = 0; column < COLUMNS; column++) {
    const u = column / (COLUMNS - 1) * 2 - 1;
    const angle = u * 1.92;
    const point = new THREE.Vector3(Math.sin(angle) * .128, 1.528 - .034 * Math.abs(Math.sin(angle)), -.022 - Math.cos(angle) * (angle > -1.57 && angle < 1.57 ? .070 : .118));
    const side = u > 0 ? 'l' : 'r';
    const parts = [['spine_03', 1 - Math.abs(u) * .6], [`clavicle_${side}`, Math.abs(u) * .6]]
      .map(([name, weight]) => ({ bone: bones[name], weight, local: point.clone().applyMatrix4(inverseBind[name]) }));
    anchors.push(parts);
  }
  const halfWidth = v => lerp(.215, .50, v ** .75);
  const rest = (row, column) => {
    const v = row / (ROWS - 1);
    return [(column / (COLUMNS - 1) * 2 - 1) * halfWidth(v), v * LENGTH];
  };
  const connect = (a, b, stiffness) => {
    const [ax, ay] = rest(Math.floor(a / COLUMNS), a % COLUMNS);
    const [bx, by] = rest(Math.floor(b / COLUMNS), b % COLUMNS);
    links.push(a, b, Math.hypot(ax - bx, ay - by), stiffness);
  };
  const triangles = [];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const index = at(row, column);
      uv[index * 2] = column / (COLUMNS - 1);
      uv[index * 2 + 1] = row / (ROWS - 1);
      if (column + 1 < COLUMNS && row > 0) connect(index, at(row, column + 1), 1);
      if (row + 1 < ROWS) connect(index, at(row + 1, column), 1);
      if (row + 1 < ROWS && column + 1 < COLUMNS) {
        connect(index, at(row + 1, column + 1), .35);
        connect(at(row, column + 1), at(row + 1, column), .35);
        const a = index, b = at(row, column + 1), c = at(row + 1, column), d = at(row + 1, column + 1);
        triangles.push(a, b, c, b, d, c);
      }
      if (row + 2 < ROWS) connect(index, at(row + 2, column), .16);
      if (column + 2 < COLUMNS && row > 0) connect(index, at(row, column + 2), .10);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(triangles);
  const material = capeMaterial(wear);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'flyer-cape';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const point = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  const pins = new Float32Array(COLUMNS * 3);
  const shapes = SHAPES.map(([from, to, r0, r1]) => ({ from: bones[from], to: bones[to], r0, r1, a: new THREE.Vector3(), b: new THREE.Vector3() }));
  let settled = false;
  let clock = 0;
  let remainder = 0;

  function readBody() {
    for (let column = 0; column < COLUMNS; column++) {
      point.set(0, 0, 0);
      for (const { bone, weight, local } of anchors[column]) {
        point.addScaledVector(scratch.copy(local).applyMatrix4(bone.matrixWorld), weight);
      }
      point.toArray(pins, column * 3);
    }
    for (const shape of shapes) {
      shape.a.setFromMatrixPosition(shape.from.matrixWorld);
      shape.b.setFromMatrixPosition(shape.to.matrixWorld);
      if (shape.from === shape.to) {
        shape.b.set(0, .10, .05).applyMatrix4(shape.from.matrixWorld);
        shape.a.copy(shape.b);
      }
    }
  }

  function reset() {
    const down = new THREE.Vector3(0, -1, 0).transformDirection(bones.spine_03.matrixWorld);
    const back = new THREE.Vector3(0, 0, -1).transformDirection(bones.spine_03.matrixWorld);
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const index = at(row, column) * 3;
        const v = row / (ROWS - 1);
        for (let axis = 0; axis < 3; axis++) {
          const center = pins[Math.floor(COLUMNS / 2) * 3 + axis];
          const spread = 1 + v * 1.2;
          position[index + axis] = center + (pins[column * 3 + axis] - center) * spread
            + down.getComponent(axis) * v * LENGTH + back.getComponent(axis) * Math.min(.06, v * .4);
        }
      }
    }
    previous.set(position);
    settled = true;
  }

  function integrate(wind, gust, floor) {
    const speed = Math.hypot(wind.x, wind.y, wind.z);
    const flutter = gust * clamp(speed / 14, 0, 1);
    computeNormals();
    for (let index = COLUMNS; index < count; index++) {
      const i = index * 3;
      const v = Math.floor(index / COLUMNS) / (ROWS - 1);
      const u = index % COLUMNS / (COLUMNS - 1);
      const vx = (position[i] - previous[i]) / STEP;
      const vy = (position[i + 1] - previous[i + 1]) / STEP;
      const vz = (position[i + 2] - previous[i + 2]) / STEP;
      // Ripples travel down the cloth, faster in faster air.
      const ripple = Math.sin(clock * (7 + speed * .62) - v * 9.5 + u * 3.1) + .55 * Math.sin(clock * (12 + speed * .95) - v * 17 - u * 7.3);
      const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
      const rx = wind.x - vx, ry = wind.y - vy, rz = wind.z - vz;
      const push = clamp((rx * nx + ry * ny + rz * nz) * 2.6 + ripple * flutter * (.25 + v) * 34, -260, 260);
      const drag = .85;
      const ax = nx * push + rx * drag;
      const ay = ny * push + ry * drag - 8.2;
      const az = nz * push + rz * drag;
      const px = position[i], py = position[i + 1], pz = position[i + 2];
      position[i] += clamp((px - previous[i]) * .988 + ax * STEP * STEP, -REACH, REACH);
      position[i + 1] += clamp((py - previous[i + 1]) * .988 + ay * STEP * STEP, -REACH, REACH);
      position[i + 2] += clamp((pz - previous[i + 2]) * .988 + az * STEP * STEP, -REACH, REACH);
      previous[i] = px; previous[i + 1] = py; previous[i + 2] = pz;
    }
    for (let pass = 0; pass < 7; pass++) {
      for (let k = 0; k < links.length; k += 4) {
        const a = links[k] * 3, b = links[k + 1] * 3;
        const dx = position[b] - position[a], dy = position[b + 1] - position[a + 1], dz = position[b + 2] - position[a + 2];
        const length = Math.hypot(dx, dy, dz) || 1e-6;
        const pull = (length - links[k + 2]) / length * links[k + 3];
        const pinnedA = links[k] < COLUMNS, pinnedB = links[k + 1] < COLUMNS;
        const shareA = pinnedA ? 0 : pinnedB ? 1 : .5;
        const shareB = pinnedB ? 0 : pinnedA ? 1 : .5;
        position[a] += dx * pull * shareA; position[a + 1] += dy * pull * shareA; position[a + 2] += dz * pull * shareA;
        position[b] -= dx * pull * shareB; position[b + 1] -= dy * pull * shareB; position[b + 2] -= dz * pull * shareB;
      }
    }
    for (let index = COLUMNS; index < count; index++) {
      const i = index * 3;
      for (const { a, b, r0, r1 } of shapes) {
        const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
        const px = position[i] - a.x, py = position[i + 1] - a.y, pz = position[i + 2] - a.z;
        const t = clamp((px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez + 1e-9), 0, 1);
        const qx = px - ex * t, qy = py - ey * t, qz = pz - ez * t;
        const radius = r0 + (r1 - r0) * t + .012;
        const distance = Math.hypot(qx, qy, qz);
        if (distance >= radius || distance < 1e-6) continue;
        const out = (radius - distance) / distance;
        position[i] += qx * out; position[i + 1] += qy * out; position[i + 2] += qz * out;
        // Friction against the body.
        for (let axis = 0; axis < 3; axis++) previous[i + axis] += (position[i + axis] - previous[i + axis]) * .12;
      }
      if (position[i + 1] < floor) {
        position[i + 1] = floor;
        previous[i] += (position[i] - previous[i]) * .4;
        previous[i + 2] += (position[i + 2] - previous[i + 2]) * .4;
      }
    }
  }

  function computeNormals() {
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const l = at(row, Math.max(0, column - 1)) * 3, r = at(row, Math.min(COLUMNS - 1, column + 1)) * 3;
        const t = at(Math.max(0, row - 1), column) * 3, b = at(Math.min(ROWS - 1, row + 1), column) * 3;
        const ax = position[r] - position[l], ay = position[r + 1] - position[l + 1], az = position[r + 2] - position[l + 2];
        const bx = position[b] - position[t], by = position[b + 1] - position[t + 1], bz = position[b + 2] - position[t + 2];
        const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
        const length = Math.hypot(x, y, z) || 1;
        const i = at(row, column) * 3;
        normals[i] = x / length; normals[i + 1] = y / length; normals[i + 2] = z / length;
      }
    }
  }

  /** @param wind apparent wind in scene space, meters per second */
  function update(dt, wind, gust = 1, floor = -Infinity) {
    skin.updateWorldMatrix(true, true);
    const oldX = pins[0], oldY = pins[1], oldZ = pins[2];
    const start = Float32Array.from(pins);
    readBody();
    if (!settled || Math.hypot(pins[0] - oldX, pins[1] - oldY, pins[2] - oldZ) > .9) {
      reset();
    } else if (dt > 0) {
      remainder = Math.min(remainder + dt, .05);
      const steps = Math.floor(remainder / STEP);
      remainder -= steps * STEP;
      for (let step = 1; step <= steps; step++) {
        clock += STEP;
        const blend = step / steps;
        for (let i = 0; i < COLUMNS * 3; i++) {
          position[i] = lerp(start[i], pins[i], blend);
          previous[i] = position[i];
        }
        integrate(wind, gust, floor);
      }
      if (!steps) pins.set(start);
      if (!Number.isFinite(position[count * 3 - 1])) reset();
    }
    position.set(pins);
    computeNormals();
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
  }

  /** A still copy for the replicas, in the model's own space. */
  function snapshot() {
    if (!settled) return null;
    const copy = geometry.clone();
    copy.applyMatrix4(new THREE.Matrix4().copy(skin.matrixWorld).invert());
    return new THREE.Mesh(copy, material);
  }

  return {
    mesh, update, snapshot,
    forget() { settled = false; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
