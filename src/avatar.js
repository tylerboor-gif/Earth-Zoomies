import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkin } from 'three/addons/utils/SkeletonUtils.js';

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const damp = (value, target, dt, rate = 12) => THREE.MathUtils.damp(value, target, rate, dt);
const asNumber = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const ease = (start, end, value) => THREE.MathUtils.smoothstep(value, start, end);

const pilotAsset = new URL('../assets/pilot.glb', import.meta.url).href;

function batchSuit(root) {
  const buckets = new Map();
  root.traverse(part => {
    if (!part.isMesh) return;
    const key = `${part.geometry.id}:${part.material.id}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(part);
  });
  const group = new THREE.Group();
  const batches = Array.from(buckets.values(), parts => {
    const { geometry, material } = parts[0];
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { mesh, parts };
  });
  return {
    group,
    update() {
      root.updateMatrixWorld();
      for (const { mesh, parts } of batches) {
        let count = 0;
        for (const part of parts) {
          if (part.visible) mesh.setMatrixAt(count++, part.matrixWorld);
        }
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const { mesh } of batches) mesh.dispose();
    },
  };
}

function makeSuit() {
  const cleanJacket = new THREE.Color('#35444e');
  const cleanPants = new THREE.Color('#353b32');
  const fadedCloth = new THREE.Color('#6b6457');
  const clothPixels = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const pixel = (y * 64 + x) * 4;
      const weave = 221 + 13 * ((x % 2 + y % 2) % 2) + (x * 13 + y * 41 + x * y * 7) % 19;
      clothPixels.set([weave, weave, weave, 255], pixel);
    }
  }
  const weave = new THREE.DataTexture(clothPixels, 64, 64);
  weave.magFilter = THREE.LinearFilter;
  weave.minFilter = THREE.LinearMipmapLinearFilter;
  weave.generateMipmaps = true;
  weave.needsUpdate = true;

  const material = (color, roughness = 0.82, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const cloth = color => material(color, 0.99, { map: weave });
  const materials = {
    jacket: cloth(cleanJacket), cuff: cloth('#293742'), pants: cloth(cleanPants),
    shirt: cloth('#aaa291'), seam: cloth('#55606a'), lining: cloth('#625e50'),
    stripe: cloth('#ca724e'), dark: material('#242019'), sole: material('#151a1b', 0.94),
    lace: cloth('#8b775e'), skin: material('#ba825f', 0.74), crease: material('#955b48', 0.88),
    lip: material('#83513f'), hair: material('#241d1a', 0.9), hairLight: material('#382a25'),
    eyes: material('#d8c6ad', 0.48), iris: material('#302722', 0.55),
  };
  const round = new THREE.SphereGeometry(1, 20, 14);
  const block = new THREE.BoxGeometry(1, 1, 1);
  const geometries = [round, block];
  const outlines = new Map();
  const damageLayers = [];
  const tails = [];

  function part(parent, position, size, type, geometry = round, angle = 0) {
    const mesh = new THREE.Mesh(geometry, materials[type]);
    mesh.position.set(...position);
    mesh.scale.set(...size);
    mesh.rotation.z = angle;
    parent.add(mesh);
    return mesh;
  }

  function joint(parent, x, y, z = 0) {
    const node = new THREE.Group();
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  }

  function profile(rows, segments = 24) {
    const positions = [];
    const uv = [];
    const indices = [];
    for (const [row, [y, rx, rz, shift = 0]] of rows.entries()) {
      for (let side = 0; side <= segments; side++) {
        const angle = side / segments * TAU;
        positions.push(Math.sin(angle) * rx, y, Math.cos(angle) * rz + shift);
        uv.push(side / segments, row / (rows.length - 1));
        if (row === 0 || side === 0) continue;
        const here = row * (segments + 1) + side;
        const below = here - segments - 1;
        indices.push(below - 1, below, here, below - 1, here, here - 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometries.push(geometry);
    return geometry;
  }

  function patch(parent, outline, position, scale, type, threshold = 0, rotation = 0) {
    if (!outlines.has(outline)) {
      const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      const geometry = new THREE.ShapeGeometry(shape);
      geometries.push(geometry);
      outlines.set(outline, geometry);
    }
    const geometry = outlines.get(outline);
    const mesh = part(parent, position, scale, type, geometry, rotation);
    if (threshold) damageLayers.push({ mesh, threshold });
    return mesh;
  }

  const rip = [[-1, .22], [-.64, -.08], [-.49, -.79], [-.13, -.26], [.15, -.57], [.24, .13], [.58, -.04], [1, .71], [.28, .46], [.03, .77], [-.39, .52]];
  const slash = [[-1, -.48], [-.42, -.29], [-.12, -.52], [.19, .02], [.51, .29], [1, .52], [.43, .57], [.05, .31], [-.3, .14]];
  const strip = [[-1, 0], [-.79, -.38], [-.13, -.45], [.46, -.8], [.88, -.29], [1, 0]];

  const upperSleeve = profile([
    [-.34, .037, .046], [-.30, .058, .061], [-.23, .064, .066], [-.14, .072, .075],
    [-.065, .092, .093], [-.016, .100, .099], [.047, .069, .078], [.072, .012, .018],
  ]);
  const cleanForearm = profile([
    [-.245, .044, .047], [-.204, .05, .052], [-.151, .057, .06], [-.088, .066, .069],
    [-.018, .065, .069], [.037, .059, .061], [.070, .026, .026],
  ]);
  const tornForearm = cleanForearm.clone();
  geometries.push(tornForearm);
  const cuff = profile([[-.244, .045, .048], [-.222, .049, .051], [-.203, .049, .052]]);
  const upperPants = profile([
    [-.454, .039, .045], [-.415, .075, .077], [-.366, .081, .081], [-.246, .098, .096],
    [-.093, .122, .116], [.013, .122, .119], [.084, .057, .05],
  ]);
  const lowerPants = profile([
    [-.369, .067, .074], [-.304, .069, .075], [-.21, .081, .083], [-.118, .087, .086],
    [-.038, .079, .08], [.037, .073, .071], [.074, .029, .037],
  ]);
  const coat = profile([
    [-.031, .218, .119], [.018, .223, .125], [.071, .208, .119], [.162, .208, .126, -.004],
    [.279, .241, .144, -.007], [.363, .256, .133, -.01], [.411, .228, .111],
    [.444, .156, .095, .004], [.475, .074, .067, .008],
  ]);
  const collar = profile([[.432, .102, .084, .01], [.465, .085, .073, .01], [.485, .073, .066, .01]]);

  function arm(parent, side, x, y, z = 0) {
    const upper = joint(parent, x, y, z);
    const fore = joint(upper, 0, -0.296);
    part(upper, [0, 0, 0], [1, 1, 1], 'jacket', upperSleeve);
    part(upper, [side * .078, -.066, .009], [.022, .07, .052], 'seam', round, side * .2);
    const shoulderStripe = part(upper, [side * .093, -.027, .014], [.014, .038, .046], 'stripe', round, side * .26);
    shoulderStripe.rotation.x = .16;
    part(fore, [0, -.147, -.005], [.043, .115, .043], 'skin');
    part(fore, [0, 0, 0], [1, 1, 1], 'jacket', side < 0 ? tornForearm : cleanForearm);
    const sleeveCuff = part(fore, [0, 0, 0], [1, 1, 1], 'cuff', cuff);
    part(fore, [0, -.259, -.012], [.05, .062, .035], 'skin');
    part(fore, [0, -.265, .006], [.048, .052, .028], 'dark');
    part(fore, [-side * .043, -.26, -.03], [.017, .037, .018], 'skin', round, -side * .34);
    for (let finger = 0; finger < 4; finger++) {
      part(fore, [side * (.013 + finger * .021 - .045), -.297 + finger * .006, -.013], [.012, .026 - finger * .002, .022], 'skin');
    }
    part(fore, [0, -.233, .018], [.048, .024, .02], 'cuff');
    patch(upper, slash, [side * .023, -.155, .078], [.052, .021, 1], 'lining', .39, side * .38);
    if (side > 0) patch(fore, rip, [.023, -.124, .058], [.043, .023, 1], 'lining', .62, -.19);
    return { upper, fore, sleeveCuff, side };
  }

  function leg(parent, side) {
    const thigh = joint(parent, side * .12, -.081);
    const calf = joint(thigh, 0, -.404);
    part(thigh, [0, 0, 0], [1, 1, 1], 'pants', upperPants);
    part(calf, [0, 0, 0], [1, 1, 1], 'pants', lowerPants);
    part(thigh, [side * .081, -.177, .002], [.031, .087, .055], 'pants');
    part(thigh, [side * .095, -.14, .033], [.022, .031, .048], 'seam');
    part(calf, [0, -.356, .007], [.07, .077, .07], 'dark');
    part(calf, [0, -.387, -.053], [.084, .058, .118], 'dark');
    part(calf, [0, -.417, -.053], [.084, .03, .118], 'sole');
    part(calf, [0, -.414, -.067], [.086, .021, .111], 'lace');
    for (let eyelet = 0; eyelet < 3; eyelet++) {
      part(calf, [0, -.355 + eyelet * .008, -.112 + eyelet * .031], [.034, .006, .009], 'lace', round, (eyelet % 2 ? 1 : -1) * .1);
    }
    patch(thigh, slash, [side * -.018, -.22, .102], [.065, .032, 1], 'lining', side > 0 ? .23 : .52, side * .8);
    patch(calf, rip, [side * -.001, -.071, .085], [.057, .045, 1], 'lining', side > 0 ? .59 : .39, side * -.47);
    if (side > 0) {
      const knee = patch(calf, rip, [0, -.045, -.087], [.047, .044, 1], 'skin', .65);
      knee.rotation.y = Math.PI;
    }
    return { thigh, calf };
  }

  const body = new THREE.Group();
  const torso = joint(body, 0, 0, 0);
  part(body, [0, -.033, .008], [.224, .135, .121], 'pants');
  part(torso, [0, 0, 0], [1, 1, 1], 'jacket', coat);
  part(torso, [0, 0, 0], [1, 1, 1], 'cuff', collar);
  part(torso, [0, .245, -.148], [.012, .353, .009], 'seam', block);
  part(torso, [0, .383, -.126], [.012, .031, .01], 'lace', block);
  part(torso, [-.122, .301, -.126], [.069, .008, .014], 'stripe', block, -.13);
  const yoke = [[-1, -.02], [-.7, .39], [-.22, .36], [0, .12], [.23, .36], [.7, .39], [1, -.02], [.71, -.25], [0, -.54], [-.72, -.25]];
  patch(torso, yoke, [0, .348, .137], [.147, .043, 1], 'stripe');
  part(torso, [0, .308, .145], [.070, .008, .003], 'seam', block);
  for (const side of [-1, 1]) {
    part(torso, [side * .137, .099, -.087], [.073, .01, .021], 'cuff', round, side * -.41);
    part(torso, [side * .148, .212, .1], [.012, .091, .015], 'seam', round, side * -.19);
    const tail = joint(torso, side * .106, -.015, .092);
    patch(tail, strip, [0, 0, 0], [.115, .115, 1], 'jacket', .38, side * .035);
    patch(tail, slash, [side * .073, -.031, .003], [.031, .021, 1], 'lining', .63);
    tails.push(tail);
  }
  patch(torso, slash, [-.047, .259, .139], [.096, .039, 1], 'lining', .16, .25);
  patch(torso, rip, [.062, .17, .132], [.091, .068, 1], 'shirt', .42, -.3);
  patch(torso, slash, [-.084, .116, .126], [.091, .041, 1], 'shirt', .61, .96);
  patch(torso, rip, [.045, .326, .144], [.078, .029, 1], 'shirt', .79, -.2);

  const head = joint(torso, 0, .462);
  const face = profile([
    [.038, .025, .038, -.027], [.05, .054, .064, -.018], [.069, .076, .079, -.011],
    [.095, .093, .092, -.001], [.119, .102, .101, .003], [.154, .107, .105, .004],
    [.191, .105, .104, .007], [.229, .089, .094, .014], [.251, .063, .072, .017],
    [.266, .025, .031, .014], [.269, .001, .001, .014],
  ]);
  part(head, [0, .018, .011], [.065, .078, .064], 'skin');
  part(head, [0, 0, 0], [1, 1, 1], 'skin', face);
  part(head, [0, .134, -.096], [.025, .041, .031], 'skin').rotation.x = -.23;
  part(head, [0, .115, -.111], [.023, .014, .023], 'skin');
  part(head, [0, .083, -.09], [.034, .013, .015], 'lip');
  part(head, [0, .092, -.093], [.031, .009, .011], 'skin');
  for (const side of [-1, 1]) {
    part(head, [side * .104, .131, .008], [.024, .038, .022], 'skin', round, side * -.17);
    part(head, [side * .118, .135, -.001], [.009, .021, .014], 'crease', round, side * -.19);
    part(head, [side * .043, .156, -.096], [.027, .009, .012], 'eyes', round, side * .049);
    part(head, [side * .043, .156, -.106], [.008, .009, .004], 'iris');
    part(head, [side * .045, .171, -.096], [.03, .008, .01], 'hair', round, side * -.08);
    part(head, [side * .098, .178, .015], [.015, .039, .066], 'hair', round, side * -.16);
  }
  part(head, [0, .186, .056], [.109, .080, .072], 'hair');
  part(head, [.002, .230, .013], [.112, .062, .109], 'hair');
  part(head, [0, .192, .078], [.101, .056, .047], 'hair');
  for (let index = 0; index < 7; index++) {
    const x = -.077 + index * .023;
    const forelock = part(head, [x, .235 + (index % 3) * .006, -.039 - index * .004], [.041, .032, .082], index % 3 === 0 ? 'hairLight' : 'hair', round, -.28);
    forelock.rotation.y = -.36;
    forelock.rotation.x = .2;
  }

  const sides = [-1, 1];
  const chaseArms = sides.map(side => arm(torso, side, side * .246, .352));
  const legs = sides.map(side => leg(body, side));
  const fpRig = new THREE.Group();
  const fpArms = sides.map(side => arm(fpRig, side, side * .435, -.51, -1.02));
  const chaseDraw = batchSuit(body);
  const firstPersonDraw = batchSuit(fpRig);
  let lastWear = -1;

  return {
    body, head, chaseArms, legs, fpRig, fpArms, chaseDraw, firstPersonDraw,
    updateWear(wear) {
      if (Math.abs(lastWear - wear) < .001) return;
      lastWear = wear;
      materials.jacket.color.copy(cleanJacket).lerp(fadedCloth, wear * .29);
      materials.pants.color.copy(cleanPants).lerp(fadedCloth, wear * .35);
      for (const { mesh, threshold } of damageLayers) mesh.visible = wear >= threshold;
      const tear = clamp((wear - .25) / .58, 0, 1);
      for (const arm of [...chaseArms, ...fpArms]) arm.sleeveCuff.visible = arm.side > 0 || tear < .21;
      const original = cleanForearm.attributes.position;
      const current = tornForearm.attributes.position;
      for (let i = 0; i < current.count; i++) {
        const y = original.getY(i);
        const angle = Math.atan2(original.getX(i), original.getZ(i));
        const edge = clamp((-y - .095) / .15, 0, 1);
        const jagged = .63 + .25 * Math.sin(angle * 3 + .65) + .12 * Math.sin(angle * 11 + .44);
        current.setY(i, y + tear * edge * jagged * .155);
      }
      current.needsUpdate = true;
      tornForearm.computeVertexNormals();
    },
    flutter(time, stress) {
      for (const [index, tail] of tails.entries()) {
        tail.rotation.x = -.08 - stress * (.42 + .16 * Math.sin(time * (8 + index) + index * 2));
      }
    },
    dispose() {
      chaseDraw.dispose();
      firstPersonDraw.dispose();
      for (const item of [...Object.values(materials), ...geometries, weave]) item.dispose();
    },
  };
}

function applyClothWear(material, wear) {
  material.roughness = .94;
  material.onBeforeCompile = shader => {
    shader.uniforms.pilotWear = wear;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 pilotGarment;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npilotGarment = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 pilotGarment;
      uniform float pilotWear;

      float snag(vec2 p, vec2 center, float slope, float span, float width, float seed) {
        vec2 v = p - center;
        float line = v.y - v.x * slope + 0.003 * sin(v.x * 412.0 + seed) + 0.0016 * sin(v.x * 850.0 - seed);
        float tip = max(0.0, 1.0 - abs(v.x) / span);
        float body = width * tip * (0.54 + 0.46 * abs(sin(v.x * 79.0 + seed)));
        return (1.0 - smoothstep(body, body + 0.0016, abs(line))) * smoothstep(0.01, 0.27, tip);
      }
    `).replace('#include <map_fragment>', `
      #include <map_fragment>
      if (pilotWear > 0.001) {
        vec3 p = pilotGarment;
        float back = 1.0 - smoothstep(-0.034, 0.045, p.z);
        float face = smoothstep(0.014, 0.107, p.z);
        float abrasion = clamp(0.58 + 0.31 * sin(p.x * 48.1 + p.z * 23.7)
           + 0.23 * sin(p.y * 31.5 - p.x * 12.7), 0.0, 1.0);
        float ripped = back * (snag(p.xy, vec2(-0.046, 1.352), 0.30, 0.107, 0.022, 2.1) * smoothstep(0.10, 0.38, pilotWear)
           + snag(p.xy, vec2(0.079, 1.182), -0.40, 0.065, 0.019, 5.2) * smoothstep(0.30, 0.65, pilotWear));
        ripped += snag(p.xy, vec2(-0.197, 1.066), -0.24, 0.056, 0.020, 7.4) * smoothstep(0.45, 0.78, pilotWear);
        ripped += (0.65 + 0.35 * face) * snag(p.xy, vec2(0.107, 0.558), 0.31, 0.057, 0.02, 0.2) * smoothstep(0.20, 0.52, pilotWear);
        ripped += snag(p.xy, vec2(-0.116, 0.442), -0.44, 0.047, 0.022, 9.2) * smoothstep(0.55, 0.9, pilotWear);
        float dirty = pilotWear * (0.14 + 0.35 * abrasion);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.135, 0.084, 0.045), dirty);
        float threads = 0.53 + 0.40 * sin(p.y * 1900.0 + p.z * 230.0) * sin(p.x * 1730.0);
        vec3 torn = mix(vec3(0.082, 0.063, 0.045), vec3(0.57, 0.48, 0.36), threads);
        diffuseColor.rgb = mix(diffuseColor.rgb, torn, clamp(ripped * 0.87, 0.0, 0.9));
      }
    `);
  };
}

function armGeometry(mesh, side) {
  const source = mesh.geometry;
  const keys = ['clavicle', 'upperarm', 'lowerarm', 'hand'].map(part => `${part}_${side}`);
  const bones = mesh.skeleton.bones.map(bone => keys.includes(bone.name));
  const joints = source.getAttribute('skinIndex');
  const weights = source.getAttribute('skinWeight');
  const accepted = new Uint8Array(joints.count);
  for (let i = 0; i < joints.count; i++) {
    let influence = 0;
    for (let slot = 0; slot < 4; slot++) {
      if (bones[joints.getComponent(i, slot)]) influence += weights.getComponent(i, slot);
    }
    accepted[i] = influence > .62;
  }
  const triangles = [];
  const { array } = source.index;
  for (let i = 0; i < array.length; i += 3) {
    const a = array[i];
    const b = array[i + 1];
    const c = array[i + 2];
    if (accepted[a] && accepted[b] && accepted[c]) triangles.push(a, b, c);
  }
  if (!triangles.length) return null;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(triangles);
  return geometry;
}

function loadPilot(scene, suit, renderer) {
  const group = new THREE.Group();
  const viewRig = new THREE.Group();
  group.visible = false;
  viewRig.visible = false;
  scene.add(group, viewRig);
  const wear = { value: 0 };
  const flip = new THREE.Quaternion(0, 1, 0, 0);
  const inverseFlip = flip.clone().invert();
  let model;
  let joints;
  let viewArms;
  let disposed = false;

  function release(...roots) {
    const resources = new Set();
    for (const root of roots) {
      root.traverse(node => {
        if (!node.isMesh) return;
        resources.add(node.geometry);
        if (node.skeleton) resources.add(node.skeleton);
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
          resources.add(material);
          for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
        }
      });
    }
    for (const resource of resources) resource.dispose();
  }

  const link = (bone, driver) => ({ bone, driver, rest: bone.quaternion.clone() });

  function drive(links) {
    for (const { bone, driver, rest } of links) {
      bone.quaternion.copy(flip).multiply(driver.quaternion).multiply(inverseFlip).multiply(rest);
    }
  }

  function makeViewArm(skin, side, driver) {
    const pivot = new THREE.Group();
    const arm = cloneSkin(skin);
    const shed = [];
    arm.traverse(node => {
      if (!node.isSkinnedMesh) return;
      const material = node.material.name;
      const geometry = material === 'Human.body' || material === 'Human.male_casualsuit05'
        ? armGeometry(node, side) : null;
      if (geometry) node.geometry = geometry;
      else shed.push(node);
    });
    for (const mesh of shed) mesh.removeFromParent();
    const upper = arm.getObjectByName(`upperarm_${side}`);
    const forearm = arm.getObjectByName(`lowerarm_${side}`);
    arm.scale.multiplyScalar(1.12);
    arm.position.sub(upper.getWorldPosition(new THREE.Vector3()));
    pivot.add(arm);
    viewRig.add(pivot);
    return { pivot, driver, links: [link(upper, driver.upper), link(forearm, driver.fore)] };
  }

  new GLTFLoader().load(pilotAsset, ({ scene: skin }) => {
    const links = [
      ['head', suit.head],
      ['upperarm_l', suit.chaseArms[0].upper], ['lowerarm_l', suit.chaseArms[0].fore],
      ['upperarm_r', suit.chaseArms[1].upper], ['lowerarm_r', suit.chaseArms[1].fore],
      ['thigh_l', suit.legs[0].thigh], ['calf_l', suit.legs[0].calf],
      ['thigh_r', suit.legs[1].thigh], ['calf_r', suit.legs[1].calf],
    ].map(([name, driver]) => ({ bone: skin.getObjectByName(name), driver }));
    const pelvis = skin.getObjectByName('pelvis');
    if (disposed || !pelvis || links.some(({ bone }) => !bone?.isBone)) {
      release(skin);
      return;
    }
    const hipHeight = pelvis.getWorldPosition(new THREE.Vector3()).y;
    skin.scale.setScalar(.92 / hipHeight);
    skin.position.y = -.92;
    // The source rig faces +Z and the chase pose is authored toward -Z.
    skin.quaternion.copy(flip);
    const textureQuality = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    skin.traverse(node => {
      if (!node.isMesh) return;
      node.frustumCulled = false;
      const { material } = node;
      if (material.map) material.map.anisotropy = textureQuality;
      if (material.name === 'Human.male_casualsuit05') applyClothWear(material, wear);
      if (material.name === 'Human.body') material.roughness = .72;
    });
    joints = links.map(({ bone, driver }) => link(bone, driver));
    viewArms = ['l', 'r'].map((side, i) => makeViewArm(skin, side, suit.fpArms[i]));
    group.add(skin);
    model = skin;
  }, undefined, () => {});

  return {
    group,
    viewRig,
    get ready() { return Boolean(model); },
    update(wearAmount, firstPerson = false) {
      if (!model) return;
      wear.value = wearAmount;
      if (firstPerson) {
        viewRig.quaternion.copy(suit.fpRig.quaternion);
        for (const { pivot, driver, links } of viewArms) {
          pivot.position.copy(driver.upper.position);
          // Keep the shoulder seam below the camera while preserving the reaching pose.
          pivot.position.y -= .10;
          drive(links);
        }
      } else {
        group.position.copy(suit.body.position);
        group.quaternion.copy(suit.body.quaternion);
        drive(joints);
      }
    },
    dispose() {
      disposed = true;
      group.removeFromParent();
      viewRig.removeFromParent();
      if (model) release(model, viewRig);
    },
  };
}

function makeAir() {
  const uniforms = {
    time: { value: 0 },
    aspect: { value: 1 },
    flow: { value: 0 },
    transonic: { value: 0 },
    shock: { value: 0 },
    surge: { value: 0 },
    impact: { value: 0 },
    dust: { value: 0 },
    turbulence: { value: 0 },
    heightFade: { value: 1 },
    tilt: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenPos;
      void main() {
        screenPos = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform float time, aspect, flow, transonic, shock, surge, impact, dust, turbulence, heightFade, tilt;
      varying vec2 screenPos;

      float hash(float n) { return fract(sin(n * 162.71) * 48376.281); }
      float bell(float d) { return exp(-d * d); }
      void main() {
        vec2 p = screenPos - vec2(tilt * 0.15, -0.09);
        p.x *= aspect;
        float radius = length(p);
        float angle = atan(p.y, p.x);
        float direction = angle * 29.0 + turbulence * sin(angle * 5.0 + radius * 6.0 + time * 3.0) * 1.2;
        float rayId = floor(direction);
        float noise = hash(rayId);
        float streak = 1.0 - smoothstep(0.01, 0.058 + surge * 0.025, abs(fract(direction) - 0.5));
        float travel = fract(radius * (0.8 + 0.65 * noise) - time * (0.47 + noise * 0.63) + noise);
        float trail = smoothstep(0.46 - surge * 0.18, 0.87, travel) * (1.0 - smoothstep(0.87, 0.99, travel));
        float wind = streak * trail * smoothstep(0.21, 1.08, radius) * flow * (0.18 + 0.43 * noise + surge * 0.31);
        float wave = 0.0;
        if (shock > 0.001) {
          float ringRadius = 0.18 + pow(1.0 - shock, 0.8) * (0.8 + aspect);
          float displaced = radius + sin(12.0 * angle + time * 2.4) * 0.018;
          float rim = bell((displaced - ringRadius) * 38.0);
          float halo = bell((displaced - ringRadius + 0.046) * 14.0);
          wave = (rim * 0.55 + halo * 0.20) * shock;
        }
        float shockFront = length(vec2(p.x * 0.78, p.y * 1.33)) - 0.67;
        float curve = sin(angle * 5.0 + time * 6.0) * 0.018;
        float cone = bell((shockFront + curve) * 19.0);
        cone *= (0.3 + 0.7 * pow(abs(sin(angle)), 2.7)) * transonic * 0.1;
        float edge = smoothstep(0.43, 1.43, radius);
        float grit = (0.76 + 0.24 * sin(angle * 15.0 + radius * 6.0)) * impact * edge * 0.31;
        vec2 particles = (p + vec2(sin(time * 2.0) * 0.06, -time * 0.022)) * 31.0;
        float seed = dot(floor(particles), vec2(1.3, 61.7));
        vec2 offset = vec2(hash(seed + 0.8), hash(seed + 3.4)) * 0.6 + 0.2;
        float speck = (1.0 - smoothstep(0.018, 0.13, length(fract(particles) - offset))) * hash(seed);
        float cloud = (0.20 + 0.59 * speck) * (1.0 - smoothstep(-0.93, -0.17, p.y)) * dust;
        float alpha = (wind + wave + cone) * heightFade + grit + cloud;
        vec3 hue = mix(vec3(0.51, 0.70, 0.83), vec3(0.93, 0.98, 1.0), clamp(wave * 3.0, 0.0, 1.0));
        hue = mix(hue, vec3(0.51, 0.43, 0.32), clamp(impact * 0.85 + dust * 0.66, 0.0, 1.0));
        gl_FragColor = vec4(hue, alpha);
      }`,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const screen = new THREE.Mesh(geometry, material);
  screen.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(screen);
  return { scene, uniforms, dispose: () => { material.dispose(); geometry.dispose(); } };
}

function soundBuffer(audio, seconds, sample) {
  const buffer = audio.createBuffer(1, Math.round(audio.sampleRate * seconds), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = sample(index / audio.sampleRate);
  return buffer;
}

function strikeEnvelope(time, rise, decay) {
  return (1 - Math.exp(-Math.max(0, time) * rise)) * Math.exp(-Math.max(0, time) * decay);
}

function groundThud(audio) {
  let rumble = 0;
  let previousNoise = 0;
  return soundBuffer(audio, .43, t => {
    const noise = Math.random() * 2 - 1;
    rumble = rumble * .89 + noise * .11;
    const grit = noise - previousNoise;
    previousNoise = noise;
    const weight = Math.sin(t * TAU * (45 + 35 * Math.exp(-t * 25))) * strikeEnvelope(t, 550, 19) * .78;
    const smack = (rumble * .85 + grit * .11) * strikeEnvelope(t, 1550, 44);
    const scrape = (rumble * .7 + noise * .08) * strikeEnvelope(t - .045, 92, 26);
    return Math.tanh((weight + smack + scrape) * 1.7) * (1 - ease(.35, .43, t));
  });
}

function oof(audio) {
  let phase = 0;
  let previousNoise = 0;
  const resonance = (frequency, center, width) => 1 / (1 + ((frequency - center) / width) ** 2);
  return soundBuffer(audio, .34, t => {
    // A pitch drop and moving vowel resonances make a short voiced exhale.
    const frequency = 97 + 45 * Math.exp(-t * 9) + 11 * Math.sin(t * 41) * Math.exp(-t * 18);
    phase += frequency * TAU / audio.sampleRate;
    const vowelEnd = ease(.12, .24, t);
    let voice = 0;
    for (let number = 1; number <= 19; number++) {
      const harmonic = number * frequency;
      const mouth = resonance(harmonic, 367 + vowelEnd * 102, 95)
        + .58 * resonance(harmonic, 860 + vowelEnd * 175, 134)
        + .20 * resonance(harmonic, 2240, 230);
      voice += Math.sin(phase * number + number * .24) * mouth / number ** .84;
    }
    const noise = Math.random() * 2 - 1;
    const breath = (noise - previousNoise * .72) * strikeEnvelope(t - .137, 90, 19);
    previousNoise = noise;
    const vowel = voice * strikeEnvelope(t, 93, 6.4) * (1 - vowelEnd);
    return Math.tanh(vowel * 2.6 + breath * .32) * (1 - ease(.28, .34, t));
  });
}

class FlightSound {
  volume = 0.52;
  context = null;

  async unlock() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!this.context) {
        this.context = new Audio();
        const audio = this.context;
        this.master = audio.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(audio.destination);
        const wind = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
        const samples = wind.getChannelData(0);
        let brown = 0;
        for (let index = 0; index < samples.length; index++) {
          brown = brown * 0.962 + (Math.random() * 2 - 1) * 0.052;
          samples[index] = brown * 1.85 + (Math.random() * 2 - 1) * 0.13;
        }
        this.source = audio.createBufferSource();
        this.source.buffer = wind;
        this.source.loop = true;
        this.windFilter = audio.createBiquadFilter();
        this.windFilter.type = 'lowpass';
        this.windFilter.frequency.value = 320;
        this.windGain = audio.createGain();
        this.windGain.gain.value = 0;
        this.source.connect(this.windFilter).connect(this.windGain).connect(this.master);
        this.source.start();
      }
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      // The overlays still work with browser audio disabled.
    }
  }

  update(flow, surge, altitudeFactor, muted) {
    if (!this.windGain) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : this.volume, now, .035);
    this.windFilter.frequency.setTargetAtTime(190 + flow * 2650 + surge * 1350, now, 0.12);
    this.windGain.gain.setTargetAtTime((flow * 0.34 + surge * 0.18) * altitudeFactor, now, 0.10);
  }

  play(buffer, amplitude, offset = 0, rate = 1) {
    const audio = this.context;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = audio.createGain();
    gain.gain.value = amplitude;
    source.connect(gain).connect(this.master);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(audio.currentTime + offset);
  }

  boom(strength) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    if (!this.boomBuffer) {
      let rumble = 0;
      this.boomBuffer = soundBuffer(this.context, .72, t => {
        const envelope = strikeEnvelope(t, 190, 15) + strikeEnvelope(t - .098, 185, 22) * .58;
        rumble = rumble * .89 + (Math.random() * 2 - 1) * .11;
        return clamp((rumble * 1.6 + Math.sin(t * TAU * 54 * Math.exp(-t * 1.6)) * .58) * envelope, -1, 1);
      });
    }
    this.play(this.boomBuffer, strength * .72);
  }

  hit(strength, tumble) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.thudBuffer ??= groundThud(this.context);
    this.play(this.thudBuffer, .26 + strength * .64, 0, 1.12 - strength * .22);
    if (tumble) {
      this.play(this.thudBuffer, strength * .34, .18, 1.12);
      this.play(this.thudBuffer, strength * .2, .36, 1.35);
    }
    if (tumble || strength >= .56) {
      this.oofBuffer ??= oof(this.context);
      this.play(this.oofBuffer, .76 + strength * .22, .045, .99 - strength * .045);
    }
  }

  dispose() {
    this.source?.stop();
    this.context?.close().catch(() => {});
  }
}

export class AvatarEffects {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.suit = makeSuit();
    this.air = makeAir();
    this.sound = new FlightSound();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.045, 40);
    this.effectCamera = new THREE.Camera();
    this.target = new THREE.Vector3();
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', display: 'none',
    });
    this.container.appendChild(this.canvas);
    this.scene.add(this.suit.chaseDraw.group, this.suit.firstPersonDraw.group);
    this.pilot = loadPilot(this.scene, this.suit, this.renderer);
    this.scene.add(new THREE.HemisphereLight(0xcce6fb, 0x666756, 2.0));
    const sun = new THREE.DirectionalLight(0xfff3dd, 2.5);
    sun.position.set(-3, 5, 4);
    const rim = new THREE.DirectionalLight(0xa3e3ff, 1.5);
    rim.position.set(3, 1, -3);
    this.scene.add(sun, rim);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.quality = 1.5;
    this.time = 0;
    this.gait = 0;
    this.shock = 0;
    this.impact = 0;
    this.impactAge = 1;
    this.surge = 0;
    this.previousSpeed = null;
    this.previousImpact = 0;
    this.previousWear = null;
    this.supersonic = false;
    this.lastBoom = false;
    this.wasCrashing = false;
    this.crashSide = 1;
    this.resize();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    const ratio = Math.min(this.quality, globalThis.devicePixelRatio || 1);
    if (this.width !== width || this.height !== height || this.pixelRatio !== ratio) {
      this.width = width;
      this.height = height;
      this.pixelRatio = ratio;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.air.uniforms.aspect.value = this.camera.aspect;
    }
  }

  setQuality(value) {
    this.quality = clamp(asNumber(value, 1.5), 0.65, 2);
    this.resize();
  }

  setVolume(value) {
    this.sound.volume = clamp(asNumber(value, 0.52), 0, 1);
  }

  unlockAudio() {
    return this.sound.unlock();
  }

  update(dt, state = {}) {
    dt = clamp(asNumber(dt), 0, 0.08);
    const mode = state.mode ?? 'idle';
    const visible = state.visible !== false;
    const paused = Boolean(state.paused);
    const firstPerson = Boolean(state.firstPerson);
    const speedEffects = state.speedEffects !== false;
    const speed = Math.max(0, asNumber(state.speed));
    const mach = Math.max(0, asNumber(state.mach));
    const wear = clamp(asNumber(state.wear), 0, 1);
    const bank = clamp(asNumber(state.bank), -1, 1);
    const pitch = clamp(asNumber(state.pitch), -1.6, 1.6);
    const flight = mode === 'flight' || mode === 'flying';
    const drop = mode === 'drop' || mode === 'fall' || mode === 'falling';
    const crashing = mode === 'crash';
    const crashProgress = clamp(asNumber(state.crashProgress), 0, 1);
    const crashStrength = clamp(asNumber(state.crashStrength, .85), 0, 1);
    const turbulence = drop ? clamp(asNumber(state.dropTurbulence, .7), 0, 1) : 0;
    const jump = mode === 'jump' || mode === 'airborne';
    const running = mode === 'run' || Boolean(state.running);
    const moving = !flight && !drop && !jump && !crashing && (state.moving ?? (speed > .45 || mode === 'walk' || mode === 'run'));
    const altitude = asNumber(state.altitude);
    const atmosphere = clamp(Math.exp(-Math.max(0, altitude - 8000) / 24500), 0, 1);
    const audibleAtmosphere = altitude < 36000 ? atmosphere : atmosphere * clamp((45000 - altitude) / 9000, 0, 1);
    const flow = 1 - Math.exp(-Math.max(0, speed - 13) / 205);
    this.canvas.style.display = visible ? 'block' : 'none';
    if (!visible || !this.width) {
      this.sound.update(0, 0, 0, true);
      this.previousSpeed = null;
      this.wasCrashing = false;
      return;
    }

    if (!paused) {
      this.time += dt;
      this.shock = Math.max(0, this.shock - dt * 0.86);
      this.impact = Math.max(0, this.impact - dt * 3.1);
      this.impactAge += dt;
      const boom = Boolean(state.boom);
      const crossedMach = !this.supersonic && mach >= 1;
      if (atmosphere > .17 && (state.boom === undefined ? crossedMach : boom && !this.lastBoom)) {
        this.shock = 1;
        this.sound.boom(audibleAtmosphere);
      }
      this.lastBoom = boom;
      if (mach >= 1 || mach < 0.97) this.supersonic = mach >= 1;

      const inferredAcceleration = this.previousSpeed !== null && dt > 0 ? (speed - this.previousSpeed) / dt : 0;
      const acceleration = asNumber(state.acceleration, inferredAcceleration);
      this.previousSpeed = speed;
      const thrust = flight ? clamp(acceleration / 115, state.boosting ? .24 : 0, 1) : 0;
      this.surge = damp(this.surge, thrust, dt, thrust > this.surge ? 6.5 : 2.9);
      const wearDelta = this.previousWear === null ? 0 : Math.max(0, wear - this.previousWear);
      const impact = state.impact === true ? 1 : clamp(asNumber(state.impact, wearDelta * 3), 0, 1);
      const crashStarted = crashing && !this.wasCrashing;
      const hardContact = !crashing && impact > this.previousImpact + .08;
      if (crashStarted || hardContact) {
        this.impact = crashing ? Math.max(crashStrength, impact) : impact;
        this.impactAge = 0;
        if (crashing) this.crashSide = bank < -.05 || (Math.abs(bank) <= .05 && Math.sin(this.time * 2.1) < 0) ? -1 : 1;
        this.sound.hit(this.impact, crashing);
      }
      this.wasCrashing = crashing;
      this.previousImpact = impact;
      this.previousWear = wear;
    }
    const windSurge = this.surge + turbulence * (.18 + .1 * Math.sin(this.time * 14));
    this.sound.update(crashing ? 0 : flow, windSurge, audibleAtmosphere, paused);
    this.suit.updateWear(wear);
    this.suit.flutter(this.time, flow * atmosphere);
    const { chaseDraw, firstPersonDraw } = this.suit;
    chaseDraw.group.visible = !firstPerson && !this.pilot.ready;
    this.pilot.group.visible = !firstPerson && this.pilot.ready;
    firstPersonDraw.group.visible = firstPerson && !this.pilot.ready;
    this.pilot.viewRig.visible = firstPerson && this.pilot.ready;
    const chaseRate = paused ? 0 : dt;
    const jolt = speedEffects ? this.impact * Math.cos(this.impactAge * 40) * .22 : 0;
    const gustJolt = speedEffects ? turbulence * (Math.sin(this.time * 7.8) + Math.sin(this.time * 18.3) * .25) * .08 : 0;
    const desiredFov = speedEffects ? 38 + flow * 7 + this.surge * 5 : 38;
    const fov = damp(this.camera.fov, desiredFov, chaseRate, 7);
    if (Math.abs(fov - this.camera.fov) > .025) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (firstPerson) {
      this.camera.position.set(jolt * .35 + gustJolt * .23, -jolt * .48 + gustJolt * .14, 0.2);
      this.target.set(0, 0, -1);
      this.poseFirstPerson(chaseRate, { flight, drop, jump, moving, running, bank, turbulence, crashing, crashProgress });
      if (this.pilot.ready) this.pilot.update(wear, true);
      else firstPersonDraw.update();
    } else {
      this.camera.position.set((flight ? .77 : .48) + jolt + gustJolt, (flight ? 1.32 : 1.16) + jolt, flight ? 4.8 : 5.85);
      this.target.set(0, flight ? .31 : .52 - (crashing ? .27 * (1 - ease(.57, .98, crashProgress)) : 0), 0);
      if (crashing) this.poseCrash(crashProgress, crashStrength);
      else this.poseChase(chaseRate, { flight, drop, jump, moving, running, bank, pitch, speed, turbulence });
      if (this.pilot.ready) this.pilot.update(wear);
      else chaseDraw.update();
    }
    this.camera.lookAt(this.target);
    if (firstPerson) this.camera.rotation.z += jolt * .31 + gustJolt * .47;

    const uniforms = this.air.uniforms;
    uniforms.time.value += paused ? 0 : dt * (0.55 + flow * 3.9 + this.surge * 2.0);
    uniforms.flow.value = moving || crashing ? 0 : flow;
    uniforms.transonic.value = clamp(1 - Math.abs(mach - 1.12) * 1.9, 0, 1);
    uniforms.shock.value = this.shock;
    uniforms.surge.value = this.surge;
    uniforms.impact.value = this.impact;
    uniforms.dust.value = crashing ? crashStrength * (1 - ease(.06, .46, crashProgress)) : this.impact * .42;
    uniforms.turbulence.value = turbulence;
    uniforms.heightFade.value = atmosphere;
    uniforms.tilt.value = bank;
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (speedEffects && (uniforms.flow.value > .005 || this.shock > 0 || this.impact > 0 || uniforms.dust.value > 0)) {
      this.renderer.render(this.air.scene, this.effectCamera);
    }
  }

  poseChase(dt, { flight, drop, jump, moving, running, bank, pitch, speed, turbulence }) {
    const { body, head, chaseArms, legs } = this.suit;
    const cruise = clamp(speed / 350 + this.surge * .34, 0, 1);
    const brace = this.impact * (flight || drop ? 0 : 1);
    const resting = !flight && !drop && !jump && !moving;
    const gaitRate = running ? 2.7 : 1.65;
    const yawing = (Math.sin(this.time * 6.1) + Math.sin(this.time * 9.1 + 1.3) * .37) * turbulence;
    const pitching = (Math.sin(this.time * 7.3) + Math.sin(this.time * 12.2 + 2.1) * .29) * turbulence;
    this.gait += moving ? dt * TAU * gaitRate : 0;
    const bob = moving ? Math.abs(Math.sin(this.gait)) * (running ? 0.097 : 0.05) : Math.sin(this.time * 2.4) * 0.013;
    const forward = flight ? -0.68 - cruise * 0.83 : drop ? -0.77 : jump ? -0.19 : running && moving ? -0.16 : 0;
    body.position.x = damp(body.position.x, yawing * .18, dt);
    body.position.y = damp(body.position.y, -0.28 + bob - (flight ? .07 + this.surge * .08 : 0) - brace * .19, dt);
    body.rotation.x = damp(body.rotation.x, forward + pitching * .4 - brace * .32 + (flight || drop ? pitch * 0.25 : 0), dt);
    body.rotation.y = damp(body.rotation.y, flight ? -0.09 : pitching * .32, dt);
    body.rotation.z = damp(body.rotation.z, -bank * (flight ? .65 : .29) + yawing * .55 + (resting ? .025 + Math.sin(this.time * 1.45) * .01 : 0), dt);
    head.rotation.x = damp(head.rotation.x, flight ? 0.46 : drop ? 0.20 - pitching * .25 : jump ? 0.09 : -pitch * 0.13, dt);
    head.rotation.y = damp(head.rotation.y, flight ? -bank * .24 : resting ? Math.sin(this.time * .7) * .17 : 0, dt);
    head.rotation.z = damp(head.rotation.z, yawing * -.18, dt);
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const stride = Math.sin(this.gait + index * Math.PI);
      const arm = chaseArms[index];
      const leg = legs[index];
      let swing = moving ? -stride * (running ? 0.77 : 0.42) : 0.02;
      let elbow = running && moving ? 1.08 : 0.16;
      let spread = 0.085;
      let step = moving ? stride * (running ? 0.88 : 0.56) : 0;
      let knee = moving ? Math.max(0, -stride) * (running ? 0.94 : 0.66) : 0;
      if (flight) {
        swing = index === 0 ? -2.22 - cruise * .72 : -1.97 + cruise * 1.67;
        elbow = index === 0 ? -0.13 : -0.43;
        spread = 0.10 + (1 - cruise) * 0.41;
        step = side * 0.10;
        knee = 0.12 + index * 0.16 * (1 - cruise);
      } else if (drop) {
        const armFlail = Math.sin(this.time * (9.2 + index * 2.9) + index * 2.4) * turbulence;
        const legFlail = Math.sin(this.time * (7.4 + index * 1.8) + index * 3.4) * turbulence;
        swing = -.18 + armFlail * 1.1;
        elbow = .72 - armFlail * .56;
        spread = .96 + armFlail * .48;
        step = side * .10 + legFlail * .45;
        knee = .58 + index * .19 - legFlail * .45;
      } else if (jump) {
        swing = side * 0.61 - 0.56;
        elbow = 0.84;
        spread = 0.19;
        step = -0.37 + side * 0.45;
        knee = 0.66 + side * 0.24;
      }
      arm.upper.rotation.x = damp(arm.upper.rotation.x, swing + brace * .41, dt);
      arm.upper.rotation.z = damp(arm.upper.rotation.z, side * spread, dt);
      arm.fore.rotation.x = damp(arm.fore.rotation.x, elbow, dt);
      leg.thigh.rotation.x = damp(leg.thigh.rotation.x, step + brace * .32, dt);
      leg.thigh.rotation.z = damp(leg.thigh.rotation.z, side * (drop ? 0.22 : 0.035), dt);
      leg.calf.rotation.x = damp(leg.calf.rotation.x, knee + brace * .73, dt);
    }
  }

  poseCrash(progress, strength) {
    const { body, head, chaseArms, legs } = this.suit;
    const side = this.crashSide;
    const contact = ease(0, .07, progress);
    const roll = ease(.07, .55, progress);
    const prone = contact * (1 - ease(.44, .78, progress));
    const recovery = ease(.44, .68, progress) * (1 - ease(.68, 1, progress));
    const loose = contact * (1 - ease(.46, .64, progress));
    const bounce = (Math.sin(roll * TAU * 1.5) ** 2) * loose * (.10 + .14 * strength);

    body.position.x = side * .51 * Math.sin(roll * Math.PI) * strength;
    body.position.y = -.28 - prone * .68 - recovery * .35 + bounce;
    body.rotation.x = -.77 * (1 - contact) - prone * 1.18 - recovery * .71 + bounce * .72;
    body.rotation.y = roll < 1 ? side * TAU * roll : 0;
    body.rotation.z = side * (loose * Math.sin(roll * TAU * 1.3) * .73 - recovery * .35);
    head.rotation.x = loose * (.35 + Math.sin(progress * 38) * .31) + recovery * .2;
    head.rotation.y = side * recovery * .30;
    head.rotation.z = side * loose * Math.sin(progress * 32 + .6) * .38;

    for (let index = 0; index < 2; index++) {
      const limbSide = index === 0 ? -1 : 1;
      const arm = chaseArms[index];
      const leg = legs[index];
      const armFlop = Math.sin(roll * TAU * 1.38 + index * 2.7);
      const legFlop = Math.sin(roll * TAU * 1.18 + index * 2.8 + .8);
      const push = recovery * (limbSide === side ? .86 : 1.35);
      arm.upper.rotation.x = loose * (1.15 + armFlop * 1.01) + push * .92;
      arm.upper.rotation.z = limbSide * (.085 + loose * (.68 + armFlop * .29) + push * .26);
      arm.fore.rotation.x = .16 + loose * (.45 - armFlop * .35) + push * .69;
      leg.thigh.rotation.x = loose * (.38 + legFlop * .67) + recovery * (limbSide === side ? .92 : .54);
      leg.thigh.rotation.z = limbSide * (.035 + loose * (.24 + legFlop * .11) + recovery * .12);
      leg.calf.rotation.x = loose * (.58 - legFlop * .40) + recovery * (limbSide === side ? .99 : 1.43);
    }
  }

  poseFirstPerson(dt, { flight, drop, jump, moving, running, bank, turbulence, crashing, crashProgress }) {
    const { fpRig, fpArms } = this.suit;
    const traversal = flight || drop;
    const bracing = crashing ? 1 - ease(.43, .94, crashProgress) : 0;
    const tumble = bracing * Math.sin(crashProgress * 29) * (1 - ease(.33, .55, crashProgress));
    this.gait += moving ? dt * TAU * (running ? 2.7 : 1.65) : 0;
    fpRig.rotation.z = damp(fpRig.rotation.z, -bank * (traversal ? .30 : .10) + tumble * .66 + turbulence * Math.sin(this.time * 8.1) * .18, dt, crashing ? 21 : 12);
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const arm = fpArms[index];
      const stride = Math.sin(this.gait + index * Math.PI);
      const flail = turbulence * (Math.sin(this.time * (9.8 + index * 2.7) + index * 2.8) + .34 * Math.sin(this.time * 18.6 + index * 4.2));
      const catchGround = bracing * (1 + .22 * Math.sin(crashProgress * 37 + index * 2.5));
      const lift = moving ? stride * (running ? 0.11 : 0.052) : Math.sin(this.time * 2.4 + index) * 0.009;
      const reach = flight ? this.surge * (index === 0 ? 1 : .42) : 0;
      const z = flight ? -.93 - reach * .16 : -1.02 - flail * .15 + catchGround * .13;
      const frameBottom = (0.2 - z) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const x = side * (drop ? .53 + flail * .12 : flight ? .44 - reach * .10 : .46 + catchGround * .10);
      const y = -frameBottom - (traversal ? .09 : .14) + lift + this.impact * .08 + flail * .08 + catchGround * .11;
      const response = crashing || drop ? 19 : 12;
      arm.upper.position.x = damp(arm.upper.position.x, x, dt, response);
      arm.upper.position.y = damp(arm.upper.position.y, y, dt, response);
      arm.upper.position.z = damp(arm.upper.position.z, z, dt, response);
      arm.upper.rotation.x = damp(arm.upper.rotation.x, traversal ? 1.91 + reach * .23 + flail * .49 : 1.10 - lift * 4 + catchGround * .88, dt, response);
      arm.upper.rotation.z = damp(arm.upper.rotation.z, side * (traversal ? -.43 + flail * .35 : -.54 + catchGround * .14), dt, response);
      arm.fore.rotation.x = damp(arm.fore.rotation.x, traversal ? .14 - flail * .34 : .95 + lift * 2 - catchGround * .36, dt, response);
      arm.fore.rotation.y = damp(arm.fore.rotation.y, side * (flight ? -0.24 : -0.13), dt);
    }
  }

  dispose() {
    this.observer.disconnect();
    this.sound.dispose();
    this.air.dispose();
    this.pilot.dispose();
    this.suit.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
