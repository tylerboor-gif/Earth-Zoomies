import * as THREE from 'three';

// Harem pants. A coarse cage of cloth hangs from the waistband and the two cuffs and is simulated in the chase
// scene. The shader lays the fine mesh over it as a smooth surface, with the gathers standing off it.
//   _cage: column and row in the cage, which leg, and how far the gathers lift this vertex (see tools/flyer/pants.py)

const STEP = 1 / 120;
const PASSES = 5;
const REACH = .05; // farthest a point may move in one step
const CALM = .30; // share of a correction that does not turn into speed
const { clamp, lerp } = THREE.MathUtils;

// What the cloth lies on: [from bone, to bone, from radius, to radius]. A little more than his legs, for the space between points.
const LEGS = ['l', 'r'].map(side => [[`thigh_${side}`, `calf_${side}`, .112, .086], [`calf_${side}`, `foot_${side}`, .086, .058]]);
const HIPS = ['thigh_l', 'thigh_r', .125, .125];

export const pantsRipple = `
  uniform vec4 pantsWind;
  // Small waves that run down the cloth in moving air: height, and its slope round and down the leg.
  vec3 pantsRipple(vec2 at) {
    float gale = length(pantsWind.xyz), size = 0.0042 * smoothstep(2.0, 16.0, gale) * smoothstep(0.12, 0.30, at.y) * smoothstep(0.93, 0.80, at.y);
    float beat = pantsWind.w * (9.0 + gale * 1.3);
    vec2 a = vec2(6.2832 * 3.0, 34.0), b = vec2(-6.2832 * 5.0, 52.0);
    float p = dot(a, at) - beat, q = dot(b, at) - beat * 1.4;
    return size * vec3(sin(p) + 0.6 * sin(q), cos(p) * a + 0.6 * cos(q) * b);
  }
`;

export const pantsVertexHead = `
  attribute vec4 _cage;
  uniform highp sampler2D pantsCage;
  uniform vec3 pantsSize; // columns, rows, and points across the texture
  ${pantsRipple}
  vec3 pantsSpot, pantsAlong, pantsDown, pantsOut;
  vec4 pantsCurve(float t) { return 0.5 * vec4(((2.0 - t) * t - 1.0) * t, (3.0 * t - 5.0) * t * t + 2.0, ((4.0 - 3.0 * t) * t + 1.0) * t, (t - 1.0) * t * t); }
  vec4 pantsSlope(float t) { return 0.5 * vec4((4.0 - 3.0 * t) * t - 1.0, (9.0 * t - 10.0) * t, (8.0 - 9.0 * t) * t + 1.0, (3.0 * t - 2.0) * t); }
  void pantsPlace() {
    vec2 cell = min(floor(_cage.xy), pantsSize.xy - 1.0), part = _cage.xy - cell;
    vec4 a = pantsCurve(part.x), b = pantsCurve(part.y), da = pantsSlope(part.x), db = pantsSlope(part.y);
    ivec2 corner = ivec2(cell) + ivec2(0, int(_cage.z + 0.5) * (int(pantsSize.y) + 3));
    pantsSpot = pantsAlong = pantsDown = vec3(0.0);
    for (int j = 0; j < 4; j++) {
      vec3 line = vec3(0.0), run = vec3(0.0);
      for (int i = 0; i < 4; i++) {
        vec3 p = texelFetch(pantsCage, corner + ivec2(i, j), 0).xyz;
        line += p * a[i];
        run += p * da[i];
      }
      pantsSpot += line * b[j];
      pantsAlong += run * b[j];
      pantsDown += line * db[j];
    }
    pantsAlong *= pantsSize.x;
    pantsDown *= pantsSize.y;
    pantsOut = cross(pantsDown, pantsAlong) * (_cage.z > 0.5 ? -1.0 : 1.0);
    pantsOut /= max(length(pantsOut), 1e-5);
    pantsSpot += pantsOut * (_cage.w + pantsRipple(_cage.xy / pantsSize.xy).x);
  }`;

/** The pants' own shadow: the same cloth, drawn as plain depth. */
export function pantsDepthMaterial(uniforms) {
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  material.customProgramCacheKey = () => 'flyer-pants-depth';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${pantsVertexHead}`)
      .replace('#include <begin_vertex>', 'pantsPlace();\nvec3 transformed = pantsSpot;');
  };
  return material;
}

/** The points that are one and the same on both legs, or on both edges of one leg: the seams. */
function sew({ columns, rows, crotch }) {
  const wide = columns + 1, spots = new Int32Array(2 * rows * wide);
  let count = 0;
  for (let leg = 0; leg < 2; leg++) for (let row = 0; row < rows; row++) for (let column = 0; column < wide; column++) {
    const at = (leg * rows + row) * wide + column, edge = column === 0 || column === columns;
    if (row === crotch && edge) spots[at] = leg || column ? spots[row * wide] : count++;
    else if (row < crotch && edge && leg) spots[at] = spots[row * wide + column];
    else if (row > crotch && column === columns) spots[at] = spots[at - columns];
    else spots[at] = count++;
  }
  return { spots, count };
}

/**
 * @param skin the loaded flyer
 * @returns uniforms for the cloth's materials and the simulation that feeds them
 */
export function createPants(skin) {
  const cage = skin.getObjectByName('Flyer').userData.pants;
  const { columns, rows, crotch, waist, cuff } = cage;
  const wide = columns + 1;
  const { spots, count } = sew(cage);
  const mesh = skin.getObjectByName('Flyerpants');
  const bones = Object.fromEntries(mesh.skeleton.bones.map(bone => [bone.name, bone]));

  // Resting place of each point, seen from each of the three bones that carry it. The cage was laid out on
  // the standing pose, where no bone is turned, so only the bones' places matter.
  const heights = {};
  skin.updateWorldMatrix(true, true);
  const inverseSkin = skin.matrixWorld.clone().invert();
  for (const name of cage.bones) heights[name] = new THREE.Vector3().setFromMatrixPosition(bones[name].matrixWorld).applyMatrix4(inverseSkin);
  const rest = new Float32Array(count * 3);
  const carriers = new Int32Array(count * 3), shares = new Float32Array(count * 3), local = new Float32Array(count * 9);
  const names = cage.bones;
  const used = [...new Set(cage.joints.filter((_, i) => cage.weights[i] > 0))];
  const held = new Uint8Array(count);
  const sink = new Float32Array(count).fill(Infinity); // how far the cloth may sink in round the hips, where the gathers keep it standing
  const legOf = new Int8Array(count).fill(-1); // -1 on the seams both legs share
  for (let at = 0; at < spots.length; at++) {
    const p = spots[at], row = Math.floor(at / wide) % rows, leg = at < rows * wide ? 0 : 1, column = at % wide;
    rest.set(cage.points.slice(at * 3, at * 3 + 3), p * 3);
    if (row < waist || row >= rows - cuff) held[p] = 1;
    if (row >= waist && row <= crotch + 1) sink[p] = .008 + .014 * (row - waist);
    if (row > crotch || (column && column < columns)) legOf[p] = leg;
    for (let k = 0; k < 3; k++) {
      const bone = cage.joints[at * 3 + k];
      carriers[p * 3 + k] = used.indexOf(bone) < 0 ? 0 : used.indexOf(bone);
      shares[p * 3 + k] = cage.weights[at * 3 + k];
      const from = heights[names[bone]];
      for (let axis = 0; axis < 3; axis++) local[(p * 3 + k) * 3 + axis] = rest[p * 3 + axis] - from.getComponent(axis);
    }
  }

  // Threads: along and across hold their length but fold freely; diagonals and longer spans only soften the folds.
  const links = [];
  const known = new Set();
  const tie = (a, b, stretch, squeeze, spare = 1) => {
    const key = Math.min(a, b) * count + Math.max(a, b);
    if (a === b || (held[a] && held[b]) || known.has(key)) return;
    known.add(key);
    links.push([a, b, Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]) * spare, stretch, squeeze]);
  };
  for (let leg = 0; leg < 2; leg++) for (let row = 0; row < rows; row++) for (let column = 0; column < wide; column++) {
    const at = (c, r) => spots[(leg * rows + r) * wide + c];
    if (row + 1 < rows) tie(at(column, row), at(column, row + 1), .85, .09, 1.05);
    if (column < columns) tie(at(column, row), at(column + 1, row), .75, .09);
  }
  for (let leg = 0; leg < 2; leg++) for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const at = (c, r) => spots[(leg * rows + r) * wide + c];
    if (row + 1 < rows) { tie(at(column, row), at(column + 1, row + 1), .12, .03); tie(at(column + 1, row), at(column, row + 1), .12, .03); }
    if (row + 2 < rows) tie(at(column, row), at(column, row + 2), .10, .045);
    if (column + 2 <= columns) tie(at(column, row), at(column + 2, row), .10, .045);
  }
  const ends = new Int32Array(links.flatMap(link => [link[0] * 3, link[1] * 3]));
  const usual = new Float32Array(links.map(link => link[2]));
  const give = new Float32Array(links.flatMap(link => [link[3], link[4]]));
  const free = Float32Array.from(held, on => on ? 0 : 1);

  const position = new Float32Array(count * 3);
  const previous = new Float32Array(count * 3);
  const goal = new Float32Array(count * 3);
  const before = new Float32Array(count * 3); // the goal at the last step
  const out = new Float32Array(count * 3);
  const outward = new Float32Array(count * 3); // the same for the resting cloth
  const old = new Float32Array(count * 3); // where the cloth was a step ago
  const shown = new Float32Array(count * 3);
  const matrices = used.map(() => new Float32Array(12));
  const solids = new Float64Array(5 * 9);
  const shapes = [...LEGS.flat(), HIPS].map(([from, to, r0, r1]) => [bones[from], bones[to], r0, r1]);

  // The cage as a texture, one point wider on every side, with the cloth beyond each seam there.
  const across = wide + 2, tall = (rows + 2) * 2;
  const pixels = new Float32Array(across * tall * 4);
  const texture = new THREE.DataTexture(pixels, across, tall, THREE.RGBAFormat, THREE.FloatType);
  const source = new Int32Array((rows * 2) * across);
  for (let leg = 0; leg < 2; leg++) for (let row = 0; row < rows; row++) for (let column = -1; column <= wide; column++) {
    const other = row <= crotch ? 1 - leg : leg, near = row <= crotch;
    const at = column < 0 ? (other * rows + row) * wide + (near ? 1 : columns - 1)
      : column > columns ? (other * rows + row) * wide + (near ? columns - 1 : 1) : (leg * rows + row) * wide + column;
    source[(leg * rows + row) * across + column + 1] = spots[at] * 3;
  }
  // The shader places every vertex itself, in the space of the hips.
  const { skinIndex, skinWeight } = mesh.geometry.attributes, hips = mesh.skeleton.bones.indexOf(bones.pelvis);
  for (let i = 0; i < skinIndex.count; i++) { skinIndex.setXYZW(i, hips, 0, 0, 0); skinWeight.setXYZW(i, 1, 0, 0, 0); }
  const uniforms = {
    pantsCage: { value: texture }, pantsSize: { value: new THREE.Vector3(columns, rows - 1, across) }, pantsSlope: { value: cage.slope },
    pantsWind: { value: new THREE.Vector4() },
  };

  const inverse = new THREE.Matrix4(), matrix = new THREE.Matrix4();
  const bind = mesh.skeleton.boneInverses[hips];
  let settled = false;
  let remainder = 0;
  let clock = 0;
  let scale = 1;

  function readBody() {
    used.forEach((bone, index) => {
      const e = bones[names[bone]].matrixWorld.elements, m = matrices[index];
      m[0] = e[0]; m[1] = e[4]; m[2] = e[8]; m[3] = e[12];
      m[4] = e[1]; m[5] = e[5]; m[6] = e[9]; m[7] = e[13];
      m[8] = e[2]; m[9] = e[6]; m[10] = e[10]; m[11] = e[14];
    });
    scale = bones.pelvis.matrixWorld.getMaxScaleOnAxis();
    for (let i = 0; i < count; i++) {
      let x = 0, y = 0, z = 0;
      for (let k = i * 3; k < i * 3 + 3; k++) {
        const w = shares[k];
        if (!w) continue;
        const m = matrices[carriers[k]], a = local[k * 3], b = local[k * 3 + 1], c = local[k * 3 + 2];
        x += w * (m[0] * a + m[1] * b + m[2] * c + m[3]);
        y += w * (m[4] * a + m[5] * b + m[6] * c + m[7]);
        z += w * (m[8] * a + m[9] * b + m[10] * c + m[11]);
      }
      goal[i * 3] = x; goal[i * 3 + 1] = y; goal[i * 3 + 2] = z;
    }
    shapes.forEach(([from, to, r0, r1], index) => {
      const a = from.matrixWorld.elements, b = to.matrixWorld.elements;
      const ex = b[12] - a[12], ey = b[13] - a[13], ez = b[14] - a[14];
      solids.set([a[12], a[13], a[14], ex, ey, ez, 1 / (ex * ex + ey * ey + ez * ez + 1e-9), r0 * scale, (r1 - r0) * scale], index * 9);
    });
  }

  function reset() {
    position.set(goal);
    previous.set(goal);
    before.set(goal);
    old.set(goal);
    settled = true;
  }

  /** Which way each point of the cloth faces, away from the leg. */
  function face(position, out) {
    out.fill(0);
    for (let leg = 0; leg < 2; leg++) {
      const turn = leg ? -1 : 1;
      for (let row = 0; row < rows; row++) for (let column = 0; column < wide; column++) {
        const base = (leg * rows + row) * across + column + 1;
        const l = source[base - 1], r = source[base + 1];
        const u = row ? source[base - across] : source[base], d = row + 1 < rows ? source[base + across] : source[base];
        const ax = position[r] - position[l], ay = position[r + 1] - position[l + 1], az = position[r + 2] - position[l + 2];
        const bx = position[d] - position[u], by = position[d + 1] - position[u + 1], bz = position[d + 2] - position[u + 2];
        const i = source[base];
        out[i] += (by * az - bz * ay) * turn; out[i + 1] += (bz * ax - bx * az) * turn; out[i + 2] += (bx * ay - by * ax) * turn;
      }
    }
    for (let i = 0; i < out.length; i += 3) {
      const size = 1 / (Math.sqrt(out[i] ** 2 + out[i + 1] ** 2 + out[i + 2] ** 2) + 1e-9);
      out[i] *= size; out[i + 1] *= size; out[i + 2] *= size;
    }
  }

  function integrate(wind, gust, floor, blend) {
    const speed = Math.hypot(wind.x, wind.y, wind.z), flutter = gust * clamp(speed / 10, 0, 1);
    const puff = .3 + 15 * clamp(speed / 20, 0, 1); // air caught inside
    const drag = 3.4 / (1 + speed / 14), along = .9 / (1 + speed / 14);
    for (let p = 0; p < count; p++) {
      const i = p * 3;
      if (held[p]) {
        for (let axis = 0; axis < 3; axis++) previous[i + axis] = position[i + axis] = lerp(before[i + axis], goal[i + axis], blend);
        continue;
      }
      const nx = out[i], ny = out[i + 1], nz = out[i + 2];
      const vx = (position[i] - previous[i]) / STEP, vy = (position[i + 1] - previous[i + 1]) / STEP, vz = (position[i + 2] - previous[i + 2]) / STEP;
      const rx = wind.x - vx, ry = wind.y - vy, rz = wind.z - vz;
      // Cloth catches the air that meets it square on, and lets most of the rest slide by.
      const caught = (rx * nx + ry * ny + rz * nz) * drag;
      // Waves run down the cloth, faster in faster air.
      const beat = clock * (6 + speed * 1.1), far = rest[i + 1] * 13, round = rest[i] * 9 + rest[i + 2] * 11;
      const wave = flutter * (3 + speed * .95) * (Math.sin(beat + far + round) + .6 * Math.sin(beat * 1.7 + far * 1.9 - round * 1.6));
      const push = caught + puff + wave;
      const ax = push * nx + rx * along, ay = push * ny + ry * along - 9.8, az = push * nz + rz * along;
      const px = position[i], py = position[i + 1], pz = position[i + 2];
      position[i] += clamp((px - previous[i]) * .985 + ax * STEP * STEP, -REACH, REACH);
      position[i + 1] += clamp((py - previous[i + 1]) * .985 + ay * STEP * STEP, -REACH, REACH);
      position[i + 2] += clamp((pz - previous[i + 2]) * .985 + az * STEP * STEP, -REACH, REACH);
      previous[i] = px; previous[i + 1] = py; previous[i + 2] = pz;
      for (let axis = 0; axis < 3; axis++) position[i + axis] += (lerp(before[i + axis], goal[i + axis], blend) - position[i + axis]) * .004;
    }
    for (let pass = 0; pass < PASSES; pass++) {
      for (let k = 0; k < usual.length; k++) {
        const a = ends[k * 2], b = ends[k * 2 + 1];
        const fa = free[a / 3], fb = free[b / 3];
        const dx = position[b] - position[a], dy = position[b + 1] - position[a + 1], dz = position[b + 2] - position[a + 2];
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9, long = usual[k] * scale;
        const pull = (far - long) / far * (far > long ? give[k * 2] : give[k * 2 + 1]) / (fa + fb);
        const ma = pull * fa, mb = pull * fb;
        position[a] += dx * ma; position[a + 1] += dy * ma; position[a + 2] += dz * ma;
        position[b] -= dx * mb; position[b + 1] -= dy * mb; position[b + 2] -= dz * mb;
        previous[a] += dx * ma * CALM; previous[a + 1] += dy * ma * CALM; previous[a + 2] += dz * ma * CALM;
        previous[b] -= dx * mb * CALM; previous[b + 1] -= dy * mb * CALM; previous[b + 2] -= dz * mb * CALM;
      }
    }
    const { elements: e } = bones.pelvis.matrixWorld, sideways = 1 / (scale * scale);
    for (let p = 0; p < count; p++) {
      if (held[p]) continue;
      const i = p * 3, leg = legOf[p];
      let x = position[i], y = position[i + 1], z = position[i + 2], touched = false;
      if (leg >= 0) {
        // Each leg keeps to its own side.
        const side = ((x - e[12]) * e[0] + (y - e[13]) * e[1] + (z - e[14]) * e[2]) * sideways, over = leg ? side + .003 : .003 - side;
        if (over > 0) {
          const back = (leg ? -over : over) * .5;
          x += e[0] * back; y += e[1] * back; z += e[2] * back;
        }
      }
      for (let k = 0; k < 45; k += 9) {
        if (leg >= 0 && k < 36 && (k >= 18) !== (leg === 1)) continue;
        const ex = solids[k + 3], ey = solids[k + 4], ez = solids[k + 5];
        const px = x - solids[k], py = y - solids[k + 1], pz = z - solids[k + 2];
        const t = clamp((px * ex + py * ey + pz * ez) * solids[k + 6], 0, 1);
        const qx = px - ex * t, qy = py - ey * t, qz = pz - ez * t;
        const radius = solids[k + 7] + solids[k + 8] * t, squared = qx * qx + qy * qy + qz * qz;
        if (squared >= radius * radius || squared < 1e-12) continue;
        const more = radius / Math.sqrt(squared) - 1;
        x += qx * more; y += qy * more; z += qz * more;
        touched = true;
      }
      if (sink[p] < 1) {
        // Slack cloth under the waistband folds outward, never into a hollow.
        const nx = outward[i], ny = outward[i + 1], nz = outward[i + 2];
        const under = -(x - goal[i]) * nx - (y - goal[i + 1]) * ny - (z - goal[i + 2]) * nz - sink[p] * scale;
        if (under > 0) {
          const back = under * .4;
          x += nx * back; y += ny * back; z += nz * back;
          touched = true;
        }
      }
      if (y < floor) { y = floor; touched = true; }
      position[i] = x; position[i + 1] = y; position[i + 2] = z;
      if (touched) for (let axis = 0; axis < 3; axis++) previous[i + axis] += (position[i + axis] - previous[i + axis]) * .25;
    }
  }

  /** Hand the cloth to the shader, seen from the unposed hips, `ahead` steps on from the last one. */
  function send(ahead) {
    for (let p = 0; p < count; p++) for (let i = p * 3; i < p * 3 + 3; i++) shown[i] = held[p] ? goal[i] : position[i] + (position[i] - old[i]) * ahead;
    inverse.copy(bones.pelvis.matrixWorld).invert().premultiply(matrix.copy(bind).invert());
    const m = inverse.elements;
    for (let leg = 0; leg < 2; leg++) {
      const top = leg * (rows + 2) * across * 4, each = across * 4;
      for (let row = 0; row < rows; row++) for (let column = 0; column < across; column++) {
        const i = source[(leg * rows + row) * across + column], to = top + (row + 1) * each + column * 4;
        const x = shown[i], y = shown[i + 1], z = shown[i + 2];
        pixels[to] = m[0] * x + m[4] * y + m[8] * z + m[12];
        pixels[to + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        pixels[to + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
      for (let k = 0; k < each; k++) {
        pixels[top + k] = 2 * pixels[top + each + k] - pixels[top + 2 * each + k];
        pixels[top + (rows + 1) * each + k] = 2 * pixels[top + rows * each + k] - pixels[top + (rows - 1) * each + k];
      }
    }
    texture.needsUpdate = true;
  }

  readBody();
  reset();
  settled = false;
  send(0);
  return {
    uniforms,
    /** @param wind apparent wind in scene space, meters per second */
    update(dt, time, wind, gust = 1, floor = -Infinity) {
      uniforms.pantsWind.value.set(wind.x, wind.y, wind.z, time);
      readBody();
      face(goal, outward);
      if (!settled || Math.hypot(goal[0] - before[0], goal[1] - before[1], goal[2] - before[2]) > .9) {
        reset();
        // Let it fall into its folds before anyone sees it.
        for (let step = 0; step < 90; step++) {
          if (step % 2 === 0) face(position, out);
          integrate(wind, gust, floor, 1);
        }
        remainder = 0;
        old.set(position);
      } else if (dt > 0) {
        remainder = Math.min(remainder + dt, .05);
        const steps = Math.floor(remainder / STEP + 1e-6);
        remainder = Math.max(0, remainder - steps * STEP);
        for (let step = 1; step <= steps; step++) {
          clock += STEP;
          old.set(position);
          if (step % 2) face(position, out);
          integrate(wind, gust, floor, step / steps);
        }
        if (steps) before.set(goal);
        if (!Number.isFinite(position[count * 3 - 1] + position[count])) reset();
      }
      send(remainder / STEP);
    },
    forget() { settled = false; },
    dispose() { texture.dispose(); },
  };
}
