import * as THREE from 'three';
import { linear, noiseChunk, patchMaterial, standardLight } from './look.js';

const COLUMNS = 21;
const ROWS = 24;
const FINE = 3; // drawn quads per simulated one, along each side
const LENGTH = .96;
const STEP = 1 / 120;
const OUTWARD = 1; // which way the sheet's normals face when it hangs
const REACH = .055; // farthest a cloth point may move in one step
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;

// Body shapes the cloth slides over: [from bone, to bone, from radius, to radius].
const SHAPES = [
  ['pelvis', 'spine_03', .142, .140], ['spine_03', 'neck_01', .144, .102], ['head', 'head', .118, .118],
  ['clavicle_l', 'upperarm_l', .070, .080], ['clavicle_r', 'upperarm_r', .070, .080],
  ['upperarm_l', 'lowerarm_l', .066, .052], ['upperarm_r', 'lowerarm_r', .066, .052],
  ['thigh_l', 'calf_l', .112, .072], ['thigh_r', 'calf_r', .112, .072],
  ['calf_l', 'foot_l', .068, .058], ['calf_r', 'foot_r', .068, .058],
  ['foot_l', 'ball_l', .062, .056], ['foot_r', 'ball_r', .062, .056],
];

function capeMaterial(wear, daylight) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: .86, side: THREE.DoubleSide, transparent: true, forceSinglePass: true,
    // Wins where it lies flat on the suit.
    polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -60, envMap: daylight, envMapIntensity: .5, specularIntensity: .5,
    sheen: .5, sheenRoughness: .5, sheenColor: new THREE.Color('#6b5248'),
  });
  material.name = 'Flyer.cape';
  return patchMaterial(material, 'flyer-cape', {
    flyerWear: wear, cOuter: { value: linear('orange') }, cInner: { value: linear('navy').multiplyScalar(1.1) },
    cCream: { value: linear('cream') },
  }, {
    vertexHead: 'varying vec2 vCloth;',
    vertexBody: 'vCloth = uv;',
    fragmentHead: `varying vec2 vCloth;\nuniform float flyerWear;\nuniform vec3 cOuter, cInner, cCream;\n${noiseChunk}`,
    color: `
      vec2 cloth = vCloth * vec2(0.95, 0.96);
      float hem = 1.0 - vCloth.y;
      // A few scrapes only soil the cloth. Real damage frays the hem, then opens holes.
      // Cuts fade over a pixel, and no detail is finer than the eye can follow.
      float frayed = smoothstep(0.12, 1.0, flyerWear), holed = smoothstep(0.30, 1.0, flyerWear);
      float ragged = flyNoise(vec3(cloth.x * 26.0, cloth.y * 5.0, 1.7)) + 0.35 * flyNoise(vec3(cloth.x * 70.0, cloth.y * 16.0, 4.0));
      float cut = hem - frayed * 0.17 * ragged * ragged;
      float hole = 1.02 - holed * 0.24 - flyNoise(vec3(cloth * vec2(11.0, 7.0), 9.0)) - 0.05 * flyNoise(vec3(cloth * 55.0, 2.0));
      float kept = mix(1.0, clamp(cut / max(fwidth(cut), 1e-5), 0.0, 1.0), step(0.0001, frayed))
        * mix(1.0, clamp(hole / max(fwidth(hole), 1e-5), 0.0, 1.0), step(0.0001, holed));
      if (kept < 0.02) discard;
      diffuseColor.a = kept;
      // The lining starts below a facing of the outer cloth.
      // Seen edge-on, in a crease, it would only draw a dark line.
      float edgeOn = 1.0 - smoothstep(0.10, 0.34, abs(dot(normalize(vNormal), normalize(vViewPosition))));
      vec3 dyed = gl_FrontFacing ? cOuter : mix(cInner, cOuter * 0.8, max(edgeOn, smoothstep(0.13, 0.11, vCloth.y)));
      float mottle = flyNoise(vec3(cloth * 7.0, 2.0)) * 0.55 + flyNoise(vec3(cloth * vec2(60.0, 22.0), 5.0)) * 0.3 + flyNoise(vec3(cloth * 160.0, 8.0)) * 0.15;
      dyed *= 0.76 + 0.48 * mottle;
      // A turned, double-stitched hem.
      float border = min(min(vCloth.x, 1.0 - vCloth.x) * 0.95, hem * 0.96);
      float turned = 1.0 - smoothstep(0.0215, 0.0230, border);
      float stitching = (1.0 - smoothstep(0.0005, 0.0012, abs(border - 0.0195))) * step(0.36, fract((cloth.x + cloth.y) * 210.0)) * flyVisible(0.0070);
      dyed = mix(dyed * mix(1.0, 0.80, turned), cCream * 0.8, stitching);
      float weaveFade = flyVisible(0.0026);
      float weave = sin(cloth.x * 2400.0) * sin(cloth.y * 2400.0);
      dyed *= 1.0 + 0.12 * weave * weaveFade;
      float clothHeight = 0.0002 * weave * weaveFade + 0.0012 * turned + 0.0010 * flyNoise(vec3(cloth * vec2(52.0, 18.0), 11.0));
      float soot = flyNoise(vec3(cloth * 9.0, 3.0)) * 0.6 + flyNoise(vec3(cloth * 30.0, 6.0)) * 0.4;
      dyed = mix(dyed, vec3(0.09, 0.07, 0.05), clamp(flyerWear * 1.1, 0.0, 0.65) * smoothstep(0.45, 1.0, soot + vCloth.y * 0.25));
      // Threadbare, scorched edges around the damage.
      float rim = max(frayed * (1.0 - smoothstep(0.0, 0.016, cut)), holed * (1.0 - smoothstep(0.0, 0.045, hole)));
      dyed *= 1.0 - 0.45 * rim;
      diffuseColor.rgb = dyed;`,
    normal: 'normal = flyRelief(normal, clothHeight);',
    // Sun behind the cloth glows through it.
    direct: `
      ${standardLight}
      reflectedLight.directDiffuse += saturate(-dot(geometryNormal, directLight.direction)) * directLight.color * cOuter * vec3(0.20, 0.15, 0.10) * RECIPROCAL_PI;`,
    ambient: 'reflectedLight.indirectDiffuse *= gl_FrontFacing ? 0.85 : 0.6;',
  });
}

function sheetNormals(points, out, columns, rows) {
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const l = (row * columns + Math.max(0, column - 1)) * 3, r = (row * columns + Math.min(columns - 1, column + 1)) * 3;
      const t = (Math.max(0, row - 1) * columns + column) * 3, b = (Math.min(rows - 1, row + 1) * columns + column) * 3;
      const ax = points[r] - points[l], ay = points[r + 1] - points[l + 1], az = points[r + 2] - points[l + 2];
      const bx = points[b] - points[t], by = points[b + 1] - points[t + 1], bz = points[b + 2] - points[t + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
      const length = Math.sqrt(x * x + y * y + z * z) || 1;
      const i = (row * columns + column) * 3;
      out[i] = x / length; out[i + 1] = y / length; out[i + 2] = z / length;
    }
  }
}

/**
 * A cloth cape simulated in the chase scene. The scene travels with the flyer,
 * so airspeed reaches the cloth as wind.
 */
export function createCape(skin, wear, daylight) {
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
  const anchors = [];
  const links = [];
  const at = (row, column) => row * COLUMNS + column;

  // The sewn edge wraps from one collarbone, behind the neck, to the other.
  const seam = skin.getObjectByName('Flyer').userData.capeSeam;
  for (let column = 0; column < COLUMNS; column++) {
    const u = column / (COLUMNS - 1) * 2 - 1;
    const point = new THREE.Vector3().fromArray(seam, column * 3);
    const side = u > 0 ? 'l' : 'r';
    const parts = [['spine_03', 1 - Math.abs(u) * .6], [`clavicle_${side}`, Math.abs(u) * .6]]
      .map(([name, weight]) => ({ bone: bones[name], weight, local: point.clone().applyMatrix4(inverseBind[name]) }));
    anchors.push(parts);
  }
  const halfWidth = v => lerp(.215, .50, v ** .95);
  const rest = (row, column) => {
    const v = row / (ROWS - 1);
    return [(column / (COLUMNS - 1) * 2 - 1) * halfWidth(v), v * LENGTH];
  };
  const connect = (a, b, stiffness) => {
    const [ax, ay] = rest(Math.floor(a / COLUMNS), a % COLUMNS);
    const [bx, by] = rest(Math.floor(b / COLUMNS), b % COLUMNS);
    links.push(a, b, Math.hypot(ax - bx, ay - by), stiffness);
  };
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const index = at(row, column);
      if (column + 1 < COLUMNS && row > 0) connect(index, at(row, column + 1), 1);
      if (row + 1 < ROWS) connect(index, at(row + 1, column), 1);
      if (row + 1 < ROWS && column + 1 < COLUMNS) {
        connect(index, at(row + 1, column + 1), .35);
        connect(at(row, column + 1), at(row + 1, column), .35);
      }
      if (row + 2 < ROWS) connect(index, at(row + 2, column), .16);
      if (column + 2 < COLUMNS && row > 0) connect(index, at(row, column + 2), .10);
    }
  }

  // Nothing in the links stops a corner from folding flat against the cloth and
  // staying there, so points this far apart also refuse to come close together.
  const braces = [];
  const brace = (a, b, share) => {
    const [ax, ay] = rest(Math.floor(a / COLUMNS), a % COLUMNS);
    const [bx, by] = rest(Math.floor(b / COLUMNS), b % COLUMNS);
    braces.push([a * 3, b * 3, Math.hypot(ax - bx, ay - by) * share]);
  };
  for (let row = 2; row < ROWS; row += 2) {
    for (let column = 0; column + 5 < COLUMNS; column += 5) brace(at(row, column), at(row, column + 5), .62);
    for (let column = 0; column + 10 < COLUMNS; column += 5) brace(at(row, column), at(row, column + 10), .45);
  }
  for (let column = 0; column < COLUMNS; column += 2) {
    for (let row = 1; row + 6 < ROWS; row += 3) brace(at(row, column), at(row + 6, column), .6);
  }

  const braceEnds = Uint16Array.from(braces.flatMap(([a, b]) => [a, b]));
  const braceLeast = Float64Array.from(braces, ([, , least]) => least);

  // Flat arrays and plain square roots: this runs hundreds of thousands of times a second.
  const linkCount = links.length / 4;
  const ends = new Uint16Array(linkCount * 2);
  const lengths = new Float64Array(linkCount);
  const shares = new Float64Array(linkCount * 2);
  for (let k = 0; k < linkCount; k++) {
    const [a, b, length, stiffness] = links.slice(k * 4, k * 4 + 4);
    const pinnedA = a < COLUMNS, pinnedB = b < COLUMNS;
    ends[k * 2] = a * 3;
    ends[k * 2 + 1] = b * 3;
    lengths[k] = length;
    shares[k * 2] = pinnedA ? 0 : pinnedB ? stiffness : stiffness * .5;
    shares[k * 2 + 1] = pinnedB ? 0 : pinnedA ? stiffness : stiffness * .5;
  }

  // The drawn cloth is a smooth, finer sheet through the simulated points,
  // gathered into pleats where it is sewn on.
  const wide = (COLUMNS - 1) * FINE + 1;
  const tall = (ROWS - 1) * FINE + 1;
  const drawn = new Float32Array(wide * tall * 3);
  const drawnNormals = new Float32Array(wide * tall * 3);
  const uv = new Float32Array(wide * tall * 2);
  const pleats = new Float32Array(wide * tall);
  const strips = new Float32Array(ROWS * wide * 3);
  const stripNormals = new Float32Array(ROWS * wide * 3);
  const triangles = [];
  for (let row = 0; row < tall; row++) {
    for (let column = 0; column < wide; column++) {
      const index = row * wide + column;
      const u = column / (wide - 1), v = row / (tall - 1);
      uv[index * 2] = u;
      uv[index * 2 + 1] = v;
      const gather = Math.sin(u * 61 + Math.sin(u * 17) * 1.4) * .65 + Math.sin(u * 103 + 1.7) * .35;
      const edge = Math.min(1, Math.min(u, 1 - u) * 14);
      pleats[index] = gather * edge * (.0065 * Math.exp(-v * 5) + .0030 * Math.exp(-v * 1.3)) * Math.min(1, v * 26);
      if (row + 1 < tall && column + 1 < wide) triangles.push(index, index + 1, index + wide, index + 1, index + wide + 1, index + wide);
    }
  }
  const weights = Array.from({ length: FINE }, (_, k) => {
    const t = k / FINE, t2 = t * t, t3 = t2 * t;
    return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
  });

  // Catmull-Rom along one direction: `lines` runs of `size` points.
  function refine(from, to, size, lines, step, lineStep, toStep, toLineStep) {
    const last = (size - 1) * FINE;
    for (let line = 0; line < lines; line++) {
      for (let i = 0; i <= last; i++) {
        const cell = Math.min(size - 2, Math.floor(i / FINE));
        const base = line * lineStep;
        const out = (line * toLineStep + i * toStep) * 3;
        if (i === last) {
          for (let axis = 0; axis < 3; axis++) to[out + axis] = from[(base + (size - 1) * step) * 3 + axis];
          continue;
        }
        const w = weights[i - cell * FINE];
        const a = (base + Math.max(0, cell - 1) * step) * 3, b = (base + cell * step) * 3;
        const c = (base + (cell + 1) * step) * 3, d = (base + Math.min(size - 1, cell + 2) * step) * 3;
        for (let axis = 0; axis < 3; axis++) {
          to[out + axis] = from[a + axis] * w[0] + from[b + axis] * w[1] + from[c + axis] * w[2] + from[d + axis] * w[3];
        }
      }
    }
  }

  function draw() {
    refine(position, strips, COLUMNS, ROWS, 1, COLUMNS, 1, wide);
    refine(strips, drawn, ROWS, wide, wide, 1, wide, 1);
    refine(normals, stripNormals, COLUMNS, ROWS, 1, COLUMNS, 1, wide);
    refine(stripNormals, drawnNormals, ROWS, wide, wide, 1, wide, 1);
    for (let i = 0; i < pleats.length; i++) {
      for (let axis = 0; axis < 3; axis++) drawn[i * 3 + axis] += drawnNormals[i * 3 + axis] * pleats[i];
    }
    sheetNormals(drawn, drawnNormals, wide, tall);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(drawn, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(drawnNormals, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(triangles);
  const material = capeMaterial(wear, daylight);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'flyer-cape';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const point = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  const pins = new Float32Array(COLUMNS * 3);
  const shapes = SHAPES.map(([from, to, r0, r1]) => ({ from: bones[from], to: bones[to], r0, r1, a: new THREE.Vector3(), b: new THREE.Vector3() }));
  const solids = new Float64Array(shapes.length * 9); // start, direction, 1 / length squared, radius, taper
  let settled = false;
  let tangled = 0; // seconds spent in a knot
  let tidying = 0; // seconds left of putting it right
  const hung = new Float32Array(count * 3);
  const down = new THREE.Vector3();
  const back = new THREE.Vector3();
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
    shapes.forEach(({ a, b, r0, r1 }, index) => {
      const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
      solids.set([a.x, a.y, a.z, ex, ey, ez, 1 / (ex * ex + ey * ey + ez * ez + 1e-9), r0 + .018, r1 - r0], index * 9);
    });
  }

  /** How the cape hangs with no wind, straight down his back. */
  function hang(out) {
    down.set(0, -1, 0).transformDirection(bones.spine_03.matrixWorld);
    back.set(0, 0, -1).transformDirection(bones.spine_03.matrixWorld);
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const index = at(row, column) * 3;
        const v = row / (ROWS - 1);
        for (let axis = 0; axis < 3; axis++) {
          const center = pins[Math.floor(COLUMNS / 2) * 3 + axis];
          const spread = 1 + v * 1.2;
          out[index + axis] = center + (pins[column * 3 + axis] - center) * spread
            + down.getComponent(axis) * v * LENGTH + back.getComponent(axis) * Math.min(.06, v * .4);
        }
      }
    }
  }

  function reset() {
    hang(position);
    previous.set(position);
    settled = true;
    tangled = tidying = 0;
  }

  /** The share of the cloth that is inside out or lying on his front. */
  function tangle() {
    back.set(0, 0, -1).transformDirection(bones.spine_03.matrixWorld);
    const middle = Math.floor(COLUMNS / 2) * 3;
    let wrong = 0;
    for (let index = 6 * COLUMNS; index < count; index++) {
      const i = index * 3;
      const outward = normals[i] * back.x + normals[i + 1] * back.y + normals[i + 2] * back.z;
      const behind = (position[i] - pins[middle]) * back.x + (position[i + 1] - pins[middle + 1]) * back.y + (position[i + 2] - pins[middle + 2]) * back.z;
      if (outward * OUTWARD < -.2 || behind < -.16) wrong++;
    }
    return wrong / (count - 6 * COLUMNS);
  }

  /** A tumble can leave the cape wrapped round him. On his feet again, he shrugs it back into place. */
  function tidy(dt, wind, afoot) {
    if (!afoot) tangled = tidying = 0;
    else if (!tidying) {
      // A cape streaming out behind a run may flip over for a moment on its own.
      tangled = tangle() > (Math.abs(wind.z) > 3 ? .34 : .16) ? tangled + dt : 0;
      if (tangled > .3) tidying = .55;
    } else {
      tidying = Math.max(0, tidying - dt);
      tangled = 0;
      hang(hung);
      const pull = 1 - Math.exp(-dt * 9);
      for (let i = COLUMNS * 3; i < count * 3; i++) {
        const move = (hung[i] - position[i]) * pull;
        position[i] += move;
        previous[i] += move;
      }
    }
  }

  function integrate(wind, gust, floor) {
    const speed = Math.hypot(wind.x, wind.y, wind.z);
    const flutter = gust * clamp(speed / 14, 0, 1);
    sheetNormals(position, normals, COLUMNS, ROWS);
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
    for (let pass = 0; pass < 10; pass++) {
      for (let k = 0; k < linkCount; k++) {
        const a = ends[k * 2], b = ends[k * 2 + 1];
        const dx = position[b] - position[a], dy = position[b + 1] - position[a + 1], dz = position[b + 2] - position[a + 2];
        const pull = 1 - lengths[k] / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6);
        const pullA = pull * shares[k * 2], pullB = pull * shares[k * 2 + 1];
        position[a] += dx * pullA; position[a + 1] += dy * pullA; position[a + 2] += dz * pullA;
        position[b] -= dx * pullB; position[b + 1] -= dy * pullB; position[b + 2] -= dz * pullB;
      }
    }
    for (let k = 0; k < braceLeast.length; k++) {
      const a = braceEnds[k * 2], b = braceEnds[k * 2 + 1], least = braceLeast[k];
      const dx = position[b] - position[a], dy = position[b + 1] - position[a + 1], dz = position[b + 2] - position[a + 2];
      const squared = dx * dx + dy * dy + dz * dz;
      if (squared >= least * least || squared < 1e-9) continue;
      const pull = (1 - least / Math.sqrt(squared)) * .06;
      position[a] += dx * pull; position[a + 1] += dy * pull; position[a + 2] += dz * pull;
      position[b] -= dx * pull; position[b + 1] -= dy * pull; position[b + 2] -= dz * pull;
    }
    for (let index = COLUMNS; index < count; index++) {
      const i = index * 3;
      for (let k = tidying ? solids.length : 0; k < solids.length; k += 9) {
        const ex = solids[k + 3], ey = solids[k + 4], ez = solids[k + 5];
        const px = position[i] - solids[k], py = position[i + 1] - solids[k + 1], pz = position[i + 2] - solids[k + 2];
        const t = clamp((px * ex + py * ey + pz * ez) * solids[k + 6], 0, 1);
        const qx = px - ex * t, qy = py - ey * t, qz = pz - ez * t;
        const radius = solids[k + 7] + solids[k + 8] * t;
        const squared = qx * qx + qy * qy + qz * qz;
        if (squared >= radius * radius || squared < 1e-12) continue;
        const distance = Math.sqrt(squared);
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

  /**
   * @param wind apparent wind in scene space, meters per second
   * @param afoot whether he is on his feet, where a tangled cape gets put right
   */
  function update(dt, wind, gust = 1, floor = -Infinity, afoot = false) {
    skin.updateWorldMatrix(true, true);
    const oldX = pins[0], oldY = pins[1], oldZ = pins[2];
    const start = Float32Array.from(pins);
    readBody();
    if (!settled || Math.hypot(pins[0] - oldX, pins[1] - oldY, pins[2] - oldZ) > .9) {
      reset();
    } else if (dt > 0) {
      remainder = Math.min(remainder + dt, .05);
      tidy(dt, wind, afoot);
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
    sheetNormals(position, normals, COLUMNS, ROWS);
    draw();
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
    get tangle() { return tangle(); },
    forget() { settled = false; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
