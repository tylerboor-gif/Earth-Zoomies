import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkin } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SuburbFill } from './suburb-fill.js';
import { WonderSkyPortals } from './wonders/wonder-sky-portal.js';
import { FlyerWater } from './flyer/water.js';
import { FlyerAir } from './flyer/air.js';
import { hypersonicSurge, sonicBoom } from './flyer/boom-sound.js';
import { createCape } from './flyer/cape.js';
import { FlightPose } from './flyer/flight-pose.js';
import { dressFlyer, setShape } from './flyer/look.js';

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const damp = (value, target, dt, rate = 12) => THREE.MathUtils.damp(value, target, rate, dt);
const asNumber = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const ease = (start, end, value) => THREE.MathUtils.smoothstep(value, start, end);

const pilotAsset = new URL('../assets/flyer.glb', import.meta.url).href;
const FOOT_LEVEL = -1.20;
const UP = new THREE.Vector3(0, 1, 0);
const SUN_WORLD_POS = new THREE.Vector3(-48, 86, 54);
const SUN_DEFAULT_POS = new THREE.Vector3(-3, 5, 4);
// Low sun over the sea to the west, as in the lighthouse scene.
const SUN_DUSK_POS = new THREE.Vector3(-6.6, 1.9, -1.5);
const lerp = THREE.MathUtils.lerp;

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
    mesh.castShadow = true;
    mesh.receiveShadow = true;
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

// Joints that only the skinned model has: the upper spine, neck, collarbones,
// wrists and toes. Poses that leave them alone should call relax().
function makeExtraJoints() {
  const pair = () => [new THREE.Object3D(), new THREE.Object3D()];
  const extra = {
    chest: new THREE.Object3D(), neck: new THREE.Object3D(),
    clavicles: pair(), hands: pair(), toes: pair(), fist: 0,
    alarm: 0, strain: 0, // how frightened and how hard at work his face looks
    relax(dt, rate = 10) {
      for (const node of [extra.chest, extra.neck, ...extra.clavicles, ...extra.hands, ...extra.toes]) {
        node.rotation.set(damp(node.rotation.x, 0, dt, rate), damp(node.rotation.y, 0, dt, rate), damp(node.rotation.z, 0, dt, rate));
      }
      extra.fist = damp(extra.fist, .22, dt, rate);
      extra.alarm = damp(extra.alarm, 0, dt, rate);
      extra.strain = damp(extra.strain, 0, dt, rate);
    },
  };
  return extra;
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
    const foot = joint(calf, 0, -.397);
    part(thigh, [0, 0, 0], [1, 1, 1], 'pants', upperPants);
    part(calf, [0, 0, 0], [1, 1, 1], 'pants', lowerPants);
    part(thigh, [side * .081, -.177, .002], [.031, .087, .055], 'pants');
    part(thigh, [side * .095, -.14, .033], [.022, .031, .048], 'seam');
    part(foot, [0, .041, .007], [.07, .077, .07], 'dark');
    part(foot, [0, .01, -.053], [.084, .058, .118], 'dark');
    part(foot, [0, -.020, -.053], [.084, .03, .118], 'sole');
    part(foot, [0, -.017, -.067], [.086, .021, .111], 'lace');
    for (let eyelet = 0; eyelet < 3; eyelet++) {
      part(foot, [0, .042 + eyelet * .008, -.112 + eyelet * .031], [.034, .006, .009], 'lace', round, (eyelet % 2 ? 1 : -1) * .1);
    }
    patch(thigh, slash, [side * -.018, -.22, .102], [.065, .032, 1], 'lining', side > 0 ? .23 : .52, side * .8);
    patch(calf, rip, [side * -.001, -.071, .085], [.057, .045, 1], 'lining', side > 0 ? .59 : .39, side * -.47);
    if (side > 0) {
      const knee = patch(calf, rip, [0, -.045, -.087], [.047, .044, 1], 'skin', .65);
      knee.rotation.y = Math.PI;
    }
    return { thigh, calf, foot };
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
    body, torso, head, chaseArms, legs, extra: makeExtraJoints(), fpRig, fpArms, chaseDraw, firstPersonDraw,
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
  for (const [name, list] of Object.entries(source.morphAttributes)) geometry.morphAttributes[name] = list;
  geometry.morphTargetsRelative = source.morphTargetsRelative;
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
  let dress;
  let viewDress;
  let cape;
  let nextBlink = 2;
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

  function handShape(root) {
    const hands = [];
    root.traverse(node => { if (node.morphTargetDictionary) hands.push(node); });
    return amount => setShape(hands, 'fist', amount);
  }

  function makeViewArm(skin, side, driver) {
    const pivot = new THREE.Group();
    const arm = cloneSkin(skin);
    const shed = [];
    arm.traverse(node => {
      if (!node.isSkinnedMesh) return;
      const material = node.material.name;
      const geometry = material === 'Flyer.suit' || material === 'Flyer.leather' || material === 'Flyer.skin'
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

  let restMap = null;
  const lightShapes = new Map();

  new GLTFLoader().load(pilotAsset, ({ scene: skin, parser }) => {
    const links = [
      ['spine_01', suit.torso],
      ['head', suit.head],
      ['upperarm_l', suit.chaseArms[0].upper], ['lowerarm_l', suit.chaseArms[0].fore],
      ['upperarm_r', suit.chaseArms[1].upper], ['lowerarm_r', suit.chaseArms[1].fore],
      ['thigh_l', suit.legs[0].thigh], ['calf_l', suit.legs[0].calf],
      ['thigh_r', suit.legs[1].thigh], ['calf_r', suit.legs[1].calf],
      ['foot_l', suit.legs[0].foot], ['foot_r', suit.legs[1].foot],
      ['spine_03', suit.extra.chest], ['neck_01', suit.extra.neck],
      ['clavicle_l', suit.extra.clavicles[0]], ['clavicle_r', suit.extra.clavicles[1]],
      ['hand_l', suit.extra.hands[0]], ['hand_r', suit.extra.hands[1]],
      ['ball_l', suit.extra.toes[0]], ['ball_r', suit.extra.toes[1]],
    ].map(([name, driver]) => ({ name, bone: skin.getObjectByName(name), driver }));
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
    skin.traverse(node => {
      if (!node.isMesh) return;
      node.frustumCulled = false;
      node.castShadow = true;
      // Shadows between thousands of hair cards read as noise; the strands carry their own shading.
      node.receiveShadow = node.name !== 'Flyer.hair';
      // The replicas draw fewer triangles over the same vertices.
      parser.getDependency('accessor', node.geometry.userData.light).then(index => {
        const light = new THREE.BufferGeometry();
        Object.assign(light.attributes, node.geometry.attributes);
        Object.assign(light.morphAttributes, node.geometry.morphAttributes);
        light.morphTargetsRelative = node.geometry.morphTargetsRelative;
        light.setIndex(index);
        lightShapes.set(node.geometry, light);
      });
    });
    dress = dressFlyer(skin, wear, renderer);
    restMap = new Map(links.map(({ name, bone }) => [name, bone.quaternion.clone()]));
    joints = links.map(({ bone, driver }) => link(bone, driver));
    viewArms = ['l', 'r'].map((side, i) => makeViewArm(skin, side, suit.fpArms[i]));
    viewDress = handShape(viewRig);
    group.add(skin);
    cape = createCape(skin, wear, dress.daylight);
    scene.add(cape.mesh);
    model = skin;
  }, undefined, () => {});

  return {
    group,
    viewRig,
    get ready() { return Boolean(model); },
    cloneRagdoll() {
      if (!model || !restMap) return null;
      const copy = cloneSkin(model);
      copy.traverse(node => {
        if (!node.isMesh) return;
        node.frustumCulled = false;
        node.geometry = lightShapes.get(node.geometry) ?? node.geometry;
        node.castShadow = true;
      });
      const bones = {};
      for (const [name, rest] of restMap.entries()) {
        const bone = copy.getObjectByName(name);
        if (bone?.isBone) {
          bone.quaternion.copy(rest);
          bones[name] = { bone, rest };
        }
      }
      const drape = cape?.snapshot();
      if (drape) {
        // The bind-pose spine carries the still cape as the replica tumbles.
        drape.castShadow = true;
        drape.frustumCulled = false;
        copy.add(drape);
        copy.userData.drape = drape;
      }
      return { skin: copy, bones, flip, inverseFlip };
    },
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
        viewDress(suit.extra.fist);
      } else {
        group.position.copy(suit.body.position);
        group.quaternion.copy(suit.body.quaternion);
        drive(joints);
        dress.shape('fist', suit.extra.fist);
        dress.shape('alarm', suit.extra.alarm);
        dress.shape('strain', suit.extra.strain * (1 - suit.extra.alarm));
      }
    },
    /** Move the cape and hair with the air. Wind is in scene space. */
    blow(dt, time, wind, gust, floor, visible) {
      if (!cape) return;
      cape.mesh.visible = visible;
      if (!visible) {
        cape.forget();
        return;
      }
      cape.update(dt, wind, gust, floor);
      nextBlink -= dt;
      if (nextBlink < -.16) nextBlink = 1.6 + Math.random() * 3.4;
      dress.shape('blink', nextBlink < 0 ? Math.sin(-nextBlink / .16 * Math.PI) : 0);
      dress.breeze(time, clamp(Math.hypot(wind.x, wind.y, wind.z) / 22, 0, 1.4) * gust);
    },
    dispose() {
      disposed = true;
      group.removeFromParent();
      viewRig.removeFromParent();
      cape?.mesh.removeFromParent();
      cape?.dispose();
      dress?.dispose();
      if (model) release(model, viewRig);
    },
  };
}

function makeContactShadow() {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { opacity: { value: 0 } },
    vertexShader: `varying vec2 point;
      void main() { point = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 point; uniform float opacity;
      void main() { float d = dot(point, point); float mask = exp(-d * 4.3) * (1.0 - smoothstep(0.38, 1.0, d));
        gl_FragColor = vec4(0.024, 0.021, 0.016, opacity * mask); }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return mesh;
}

// Lens-level effects: the shock front and mist that sweep the view when he
// goes supersonic, and the grit and dust of a crash. Air in the world itself
// (streaks, trails, the vapor cone) lives in flyer/air.js.
function makeAir() {
  const uniforms = {
    time: { value: 0 },
    aspect: { value: 1 },
    front: { value: 0 },
    frontAge: { value: 0 },
    mist: { value: 0 },
    impact: { value: 0 },
    dust: { value: 0 },
    center: { value: new THREE.Vector2(0, -.06) },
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
      uniform float time, aspect, front, frontAge, mist, impact, dust;
      uniform vec2 center;
      varying vec2 screenPos;

      float hash(float n) { return fract(sin(n * 162.71) * 48376.281); }
      float cell(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float smoke(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(cell(i), cell(i + vec2(1.0, 0.0)), f.x), mix(cell(i + vec2(0.0, 1.0)), cell(i + 1.0), f.x), f.y);
      }
      void main() {
        vec2 p = screenPos - center;
        p.x *= aspect;
        float radius = length(p);
        float angle = atan(p.y, p.x);

        // A pressure front bends light: a thin dark line chased by a bright one.
        float reach = 0.10 + frontAge * 5.4;
        float width = 0.016 + frontAge * 0.16;
        float gap = (radius - reach) / width;
        float shine = exp(-gap * gap) * front * 0.12;
        float shadow = exp(-(gap - 1.7) * (gap - 1.7)) * front * 0.05;

        vec2 drift = p * (1.6 - frontAge * 1.4);
        float haze = smoke(drift * 2.3 + 3.0) * 0.6 + smoke(drift * 5.7) * 0.4;
        float fog = mist * (0.35 + 0.75 * haze) * (0.45 + 0.55 * smoothstep(0.1, 1.2, radius));

        float edge = smoothstep(0.43, 1.43, radius);
        float grit = (0.76 + 0.24 * sin(angle * 15.0 + radius * 6.0)) * impact * edge * 0.31;
        vec2 particles = (p + vec2(sin(time * 2.0) * 0.06, -time * 0.022)) * 31.0;
        float seed = dot(floor(particles), vec2(1.3, 61.7));
        vec2 offset = vec2(hash(seed + 0.8), hash(seed + 3.4)) * 0.6 + 0.2;
        float speck = (1.0 - smoothstep(0.018, 0.13, length(fract(particles) - offset))) * hash(seed);
        float cloud = (0.20 + 0.59 * speck) * (1.0 - smoothstep(-0.93, -0.17, p.y)) * dust;

        float air = clamp(shine + fog, 0.0, 0.9);
        float dirt = clamp(grit + cloud, 0.0, 0.94);
        float alpha = clamp(air + dirt + shadow, 0.0, 0.94);
        vec3 hue = (vec3(0.95, 0.98, 1.0) * air + vec3(0.51, 0.43, 0.32) * dirt + vec3(0.05, 0.08, 0.13) * shadow) / max(alpha, 1e-4);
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

function wilhelmScream(audio) {
  let phase = 0;
  let prevNoise = 0;
  const resonance = (frequency, center, width) => 1 / (1 + ((frequency - center) / width) ** 2);
  return soundBuffer(audio, 1.12, t => {
    // Classic 3-stage Wilhelm scream pitch contour:
    // sharp leap ("AAH!") -> strained high falsetto with frantic hitch -> dramatic plunging ("—AAUGH!")
    let pitch;
    if (t < 0.13) {
      const u = t / 0.13;
      pitch = 315 + 285 * (1 - (1 - u) * (1 - u));
    } else if (t < 0.44) {
      const u = (t - 0.13) / 0.31;
      const hitch = -54 * Math.exp(-Math.pow((t - 0.25) / 0.032, 2));
      pitch = 600 - 38 * u + hitch + Math.sin(t * TAU * 27) * 16;
    } else {
      const u = clamp((t - 0.44) / 0.62, 0, 1);
      pitch = 562 * Math.exp(-u * 1.18) + 32 * Math.sin(t * TAU * 19) * (1 - u);
    }
    const tremor = 1 + Math.sin(t * TAU * 34) * 0.022;
    const freq = Math.max(135, pitch * tremor);
    phase += freq * TAU / audio.sampleRate;

    // Vowel shifts from wide open panic "AA" -> strained "AE" -> falling "AW/UH"
    const fallBlend = ease(0.42, 0.96, t);
    const f1 = lerp(790, 510, fallBlend);
    const f2 = lerp(1380, 910, fallBlend);
    const f3 = lerp(2780, 2320, fallBlend);

    let voice = 0;
    for (let h = 1; h <= 16; h++) {
      const harm = h * freq;
      const formant = resonance(harm, f1, 130)
        + 0.78 * resonance(harm, f2, 185)
        + 0.42 * resonance(harm, f3, 290);
      // Slight odd-harmonic grit for classic vintage film-mic scream clipping
      const weight = (h % 2 === 1 ? 1.12 : 0.88) / Math.pow(h, 0.74);
      voice += Math.sin(phase * h + h * 0.31) * formant * weight;
    }

    const n = Math.random() * 2 - 1;
    const rasp = (n - prevNoise * 0.55) * (0.28 + 0.26 * ease(0.10, 0.65, t));
    prevNoise = n;

    const attack = 1 - Math.exp(-t * 68);
    const tail = 1 - ease(0.84, 1.10, t);
    const swell = 0.86 + 0.22 * Math.exp(-Math.pow((t - 0.34) / 0.16, 2));
    const env = attack * tail * swell;
    return Math.tanh((voice * 2.15 + rasp * 0.48) * env) * 0.78;
  });
}

// A slap, then the hiss of falling water over a low gulp.
function waterSplash(audio) {
  let low = 0, body = 0;
  return soundBuffer(audio, 1.9, t => {
    const n = Math.random() * 2 - 1;
    low += (n - low) * (0.10 + 0.55 * Math.exp(-t * 5));
    body += (n - body) * 0.045;
    const slap = n * Math.exp(-t * 46) * 0.8;
    const rush = low * ease(0, 0.05, t) * Math.exp(-t * 2.7) * 1.25;
    const patter = n * (Math.random() < 0.035 ? 1 : 0) * ease(0.22, 0.5, t) * Math.exp(-t * 2.1) * 0.55;
    const gulp = Math.sin(TAU * (74 * t + 34 * Math.exp(-t * 9))) * Math.exp(-t * 8) * 0.75;
    return Math.tanh((slap + rush + patter + gulp + body * 2.4 * Math.exp(-t * 5)) * 1.3) * (1 - ease(1.5, 1.9, t));
  });
}

function splatPop(audio) {
  let squelch = 0;
  return soundBuffer(audio, 0.30, t => {
    const n = Math.random() * 2 - 1;
    squelch = squelch * 0.78 + n * 0.22;
    const popFreq = 165 + 480 * Math.exp(-t * 36) + 210 * Math.exp(-Math.max(0, t - 0.045) * 42);
    const bubble = Math.sin(t * TAU * popFreq) * strikeEnvelope(t, 420, 24);
    const wet = squelch * (strikeEnvelope(t, 650, 32) + strikeEnvelope(t - 0.055, 520, 28) * 0.75);
    return Math.tanh((bubble * 0.85 + wet * 1.45) * 1.55) * (1 - ease(0.24, 0.30, t));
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
        this.waterFilter = audio.createBiquadFilter();
        this.waterFilter.type = 'bandpass';
        this.waterFilter.frequency.value = 1370;
        this.waterFilter.Q.value = .60;
        this.waterGain = audio.createGain();
        this.waterGain.gain.value = 0;
        this.source.connect(this.waterFilter).connect(this.waterGain).connect(this.master);
        this.source.start();
      }
      this.prepareBooms();
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      // The overlays still work with browser audio disabled.
    }
  }

  update(flow, surge, altitudeFactor, muted, gardenWater = 0, machNorm = 0, supersonic = 0) {
    if (!this.windGain) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : this.volume, now, .035);
    // Past Mach 1 he leaves his own noise behind, so the roar turns low and close.
    const hushed = now < (this.hush ?? 0);
    const tone = (190 + flow * 2650 + surge * 1350 + machNorm * 900) * lerp(1, .36, supersonic);
    this.windFilter.frequency.setTargetAtTime(tone, now, .10);
    this.windGain.gain.setTargetAtTime(hushed ? 0 : (flow * .34 + surge * .18 + machNorm * .10) * altitudeFactor, now, hushed ? .018 : .12);
    this.waterGain.gain.setTargetAtTime(gardenWater * (1 - flow * .6), now, .32);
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

  prepareBooms() {
    if (this.boomBuffer) return;
    const { context } = this;
    const store = samples => {
      const buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.copyToChannel(samples, 0);
      return buffer;
    };
    this.boomBuffer = store(sonicBoom(context.sampleRate));
    this.surgeBuffer = store(hypersonicSurge(context.sampleRate));
  }

  boom(strength, tier = 1) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.prepareBooms();
    if (tier >= 2) {
      this.play(this.surgeBuffer, Math.min(1, strength * .9));
      return;
    }
    // The wind drops away for a heartbeat, then the crack lands.
    this.hush = this.context.currentTime + .34;
    this.play(this.boomBuffer, Math.min(1.1, strength * 1.1), .07);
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

  bounceHit(strength) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.thudBuffer ??= groundThud(this.context);
    const pitch = .95 + Math.random() * .38;
    this.play(this.thudBuffer, .24 + strength * .46, 0, pitch);
    if (strength > .25) {
      this.oofBuffer ??= oof(this.context);
      this.play(this.oofBuffer, .45 + strength * .35, .02, .92 + Math.random() * .26);
    }
  }

  heroSlam(strength) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.thudBuffer ??= groundThud(this.context);
    this.play(this.thudBuffer, .55 + strength * .45, 0, .68);
    this.boom(.55 + strength * .45);
  }

  wilhelm(strength = 1) {
    if (this.context?.state !== 'running' || this.volume <= 0) return false;
    this.wilhelmBuffer ??= wilhelmScream(this.context);
    const pitch = 0.96 + Math.random() * 0.08;
    this.play(this.wilhelmBuffer, clamp(0.62 * strength, 0.25, 0.88), 0, pitch);
    return true;
  }

  splatMultiply(strength = 1) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.splatBuffer ??= splatPop(this.context);
    this.oofBuffer ??= oof(this.context);
    this.play(this.splatBuffer, 0.56 + strength * 0.30, 0, 0.94 + Math.random() * 0.14);
    this.play(this.splatBuffer, 0.38 + strength * 0.20, 0.06, 1.18 + Math.random() * 0.18);
    // Comedic staggered chorus of mini-oofs as the 7 clones explode outward
    for (let i = 0; i < 4; i++) {
      this.play(this.oofBuffer, 0.26 + strength * 0.16, 0.04 + i * 0.065 + Math.random() * 0.03, 0.84 + Math.random() * 0.42);
    }
  }

  splash(strength) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.splashBuffer ??= waterSplash(this.context);
    this.play(this.splashBuffer, .16 + strength * .84, 0, (1.42 - strength * .62) * (.95 + Math.random() * .1));
  }

  cloneThud(strength = 0.4) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    this.thudBuffer ??= groundThud(this.context);
    this.play(this.thudBuffer, clamp(0.14 + strength * 0.24, 0.08, 0.42), 0, 1.05 + Math.random() * 0.45);
  }

  dispose() {
    this.source?.stop();
    this.context?.close().catch(() => {});
  }
}

function createRagdoll() {
  const joints = {
    bodyX: { a: 0, v: 0, min: -24, max: 24, k: 0, d: 1.9 },
    bodyY: { a: 0, v: 0, min: -24, max: 24, k: 0, d: 1.6 },
    bodyZ: { a: 0, v: 0, min: -24, max: 24, k: 0, d: 1.8 },
    torsoX: { a: 0, v: 0, min: -.95, max: 1.05, k: 14, d: 3.1 },
    torsoY: { a: 0, v: 0, min: -.85, max: .85, k: 12, d: 3.0 },
    torsoZ: { a: 0, v: 0, min: -.85, max: .85, k: 12, d: 3.0 },
    headX: { a: 0, v: 0, min: -.95, max: 1.05, k: 18, d: 2.6 },
    headY: { a: 0, v: 0, min: -1.1, max: 1.1, k: 14, d: 2.8 },
    headZ: { a: 0, v: 0, min: -.85, max: .85, k: 16, d: 2.6 },
    lArmX: { a: 0, v: 0, min: -2.9, max: 2.5, k: 7, d: 2.1 },
    lArmZ: { a: 0, v: 0, min: -2.6, max: .55, k: 8, d: 2.2 },
    lForeX: { a: 0, v: 0, min: -.15, max: 2.45, k: 9, d: 2.4 },
    rArmX: { a: 0, v: 0, min: -2.9, max: 2.5, k: 7, d: 2.1 },
    rArmZ: { a: 0, v: 0, min: -.55, max: 2.6, k: 8, d: 2.2 },
    rForeX: { a: 0, v: 0, min: -.15, max: 2.45, k: 9, d: 2.4 },
    lThighX: { a: 0, v: 0, min: -1.65, max: 2.25, k: 8, d: 2.3 },
    lThighZ: { a: 0, v: 0, min: -1.15, max: .35, k: 10, d: 2.5 },
    lCalfX: { a: 0, v: 0, min: -2.35, max: .12, k: 9, d: 2.4 },
    rThighX: { a: 0, v: 0, min: -1.65, max: 2.25, k: 8, d: 2.3 },
    rThighZ: { a: 0, v: 0, min: -.35, max: 1.15, k: 10, d: 2.5 },
    rCalfX: { a: 0, v: 0, min: -2.35, max: .12, k: 9, d: 2.4 },
  };
  let offsetX = 0;
  let offsetVX = 0;
  let settleTilt = -1.52;
  let settleRoll = .22;

  const rand = (min, max) => min + Math.random() * (max - min);

  function blast(strength, side, wall = false, bounce = false) {
    const power = (.65 + strength * 1.35) * (bounce ? .72 : 1);
    if (!bounce) {
      for (const joint of Object.values(joints)) {
        joint.a = 0;
        joint.v = 0;
      }
      joints.bodyX.a = wall ? .35 : -1.1;
      joints.bodyZ.a = side * .45;
      offsetX = 0;
      settleTilt = Math.random() < .52 ? -1.52 : 1.48;
      settleRoll = side * rand(.18, .65);
    }
    offsetVX = side * rand(1.1, 2.5) * power * (bounce ? (Math.random() < .5 ? -1 : 1) : 1);
    joints.bodyX.v += (wall ? rand(7, 13) : rand(-14, -7.5)) * power;
    joints.bodyY.v += side * rand(5.5, 13.5) * power;
    joints.bodyZ.v += side * rand(6.5, 14.5) * power * (Math.random() < .35 ? -1 : 1);
    joints.torsoX.v += rand(-11, 11) * power;
    joints.torsoY.v += rand(-10, 10) * power;
    joints.torsoZ.v += rand(-10, 10) * power;
    joints.headX.v += rand(-18, 18) * power;
    joints.headY.v += rand(-15, 15) * power;
    joints.headZ.v += rand(-16, 16) * power;
    for (const key of ['lArmX', 'rArmX', 'lForeX', 'rForeX', 'lThighX', 'rThighX', 'lCalfX', 'rCalfX']) {
      joints[key].v += rand(-19, 19) * power;
    }
    joints.lArmZ.v += rand(-17, 6) * power;
    joints.rArmZ.v += rand(-6, 17) * power;
    joints.lThighZ.v += rand(-11, 5) * power;
    joints.rThighZ.v += rand(-5, 11) * power;
  }

  function step(dt, airborne, settling) {
    const sub = clamp(dt, 0, .05);
    const dampBoost = settling ? 3.2 : airborne ? .62 : 1.55;
    offsetVX *= Math.exp(-sub * (airborne ? 1.4 : 4.6));
    offsetX = clamp(offsetX + offsetVX * sub, -.85, .85);

    for (const [name, j] of Object.entries(joints)) {
      const isBody = name.startsWith('body');
      const spring = isBody ? 0 : j.k * (settling ? .25 : .55);
      const accel = -j.a * spring - j.v * j.d * dampBoost;
      j.v += accel * sub;
      j.a += j.v * sub;
      if (!isBody) {
        if (j.a < j.min) {
          j.a = j.min;
          j.v = Math.abs(j.v) * .48;
        } else if (j.a > j.max) {
          j.a = j.max;
          j.v = -Math.abs(j.v) * .48;
        }
      }
    }
    if (settling) {
      joints.bodyX.a = damp(joints.bodyX.a, settleTilt, sub, 5.5);
      joints.bodyZ.a = damp(joints.bodyZ.a, settleRoll, sub, 5.5);
      joints.bodyY.v *= Math.exp(-sub * 7);
    }
  }

  return { joints, blast, step, get offsetX() { return offsetX; } };
}

function createSplatClones(pilot, sound) {
  const MAX_CLONES = 28;
  const CLONE_LIFETIME = 54;
  const GRAVITY = -19.5;
  const METERS_PER_DEG_LAT = 111_195;

  const root = new THREE.Group();
  root.name = 'splat-clones-root';

  // Dedicated lightweight scene for viewing exploded clones in First-Person mode too
  const fpScene = new THREE.Scene();
  fpScene.add(new THREE.HemisphereLight(0xcbe4ff, 0x4b5244, 0.94));
  const fpSun = new THREE.DirectionalLight(0xfff1d6, 2.25);
  fpSun.position.set(-48, 86, 54);
  fpScene.add(fpSun);
  const fpCamera = new THREE.PerspectiveCamera(45, 1, 0.15, 650);
  const fpTarget = new THREE.Vector3();

  // Shared soft contact shadow geometry & material for grounded clones
  const shadowGeo = new THREE.PlaneGeometry(1.45, 1.45);
  const shadowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vUv; void main() { float r = length(vUv); float a = smoothstep(1.0, 0.15, r) * 0.42; if (a < 0.01) discard; gl_FragColor = vec4(0.05, 0.06, 0.07, a); }',
  });

  // Fallback simple humanoid geometries if GLB pilot hasn't loaded yet
  const fbTorsoGeo = new THREE.CapsuleGeometry(0.18, 0.44, 4, 8);
  const fbHeadGeo = new THREE.SphereGeometry(0.13, 8, 8);
  const fbLimbGeo = new THREE.CapsuleGeometry(0.065, 0.36, 4, 6);
  const fbJacketMat = new THREE.MeshStandardMaterial({ color: '#394b54', roughness: 0.85 });
  const fbSkinMat = new THREE.MeshStandardMaterial({ color: '#e2b89a', roughness: 0.78 });
  const fbPantsMat = new THREE.MeshStandardMaterial({ color: '#3a424c', roughness: 0.88 });

  const clones = [];
  const tempEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const tempQuat = new THREE.Quaternion();

  function buildFallbackBody() {
    const g = new THREE.Group();
    const torso = new THREE.Mesh(fbTorsoGeo, fbJacketMat);
    torso.position.y = 0.08;
    const head = new THREE.Mesh(fbHeadGeo, fbSkinMat);
    head.position.y = 0.50;
    const lArm = new THREE.Mesh(fbLimbGeo, fbJacketMat);
    lArm.position.set(-0.26, 0.14, 0);
    lArm.rotation.z = 0.4;
    const rArm = new THREE.Mesh(fbLimbGeo, fbJacketMat);
    rArm.position.set(0.26, 0.14, 0);
    rArm.rotation.z = -0.4;
    const lLeg = new THREE.Mesh(fbLimbGeo, fbPantsMat);
    lLeg.position.set(-0.11, -0.36, 0);
    const rLeg = new THREE.Mesh(fbLimbGeo, fbPantsMat);
    rLeg.position.set(0.11, -0.36, 0);
    for (const m of [torso, head, lArm, rArm, lLeg, rLeg]) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      g.add(m);
    }
    return g;
  }

  function disposeClone(entry) {
    entry.holder.removeFromParent();
    entry.shadowMesh.removeFromParent();
    if (entry.rig?.skin) {
      entry.rig.skin.userData.drape?.geometry.dispose();
      entry.rig.skin.traverse(node => {
        if (node.isSkinnedMesh && node.skeleton) node.skeleton.dispose();
      });
    }
  }

  function applyBonePose(rig, name, rx, ry, rz) {
    const slot = rig.bones[name];
    if (!slot) return;
    tempEuler.set(rx, ry, rz, 'XYZ');
    tempQuat.setFromEuler(tempEuler);
    slot.bone.quaternion.copy(rig.flip).multiply(tempQuat).multiply(rig.inverseFlip).multiply(slot.rest);
  }

  function burst(count, { strength = 0.85, worldView = null, heightAboveSurface = 0, onWater = null } = {}) {
    const lat = worldView?.lat ?? 0;
    const lon = worldView?.lon ?? 0;
    const alt = worldView?.altitude ?? 0;
    const groundAlt = alt - Math.max(0, heightAboveSurface);
    const baseAngle = Math.random() * TAU;
    const power = clamp(0.68 + strength * 0.72, 0.65, 1.55);

    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (i / count) * TAU + (Math.random() - 0.5) * 0.42;
      const horizSpeed = (4.0 + Math.random() * 5.8) * power;
      const upSpeed = (7.2 + Math.random() * 6.0) * power;

      const holder = new THREE.Group();
      const bodyPivot = new THREE.Group();
      holder.add(bodyPivot);

      const rig = pilot.cloneRagdoll();
      if (rig) {
        bodyPivot.add(rig.skin);
      } else {
        bodyPivot.add(buildFallbackBody());
      }

      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.frustumCulled = false;

      root.add(holder, shadowMesh);

      const rag = createRagdoll();
      const side = Math.random() < 0.5 ? -1 : 1;
      rag.blast(clamp(strength * (0.75 + Math.random() * 0.45), 0.45, 1.2), side, false, false);

      clones.push({
        holder,
        bodyPivot,
        shadowMesh,
        rig,
        rag,
        anchorLat: lat,
        anchorLon: lon,
        groundAlt,
        east: Math.sin(angle) * 0.35,
        up: 0.42 + Math.random() * 0.25,
        north: Math.cos(angle) * 0.35,
        vEast: Math.sin(angle) * horizSpeed,
        vUp: upSpeed,
        vNorth: Math.cos(angle) * horizSpeed,
        yaw: angle + Math.PI + (Math.random() - 0.5) * 1.2,
        baseScale: 0.93 + Math.random() * 0.14,
        age: 0,
        dying: false,
        deathAge: 0,
        bounces: 0,
        settled: false,
        side,
        sprawlSpin: (Math.random() - 0.5) * 2.2,
        onWater, // called with a strength and a place each time this one hits the water
      });
    }

    // Keep live clone count bounded so even repeated crash marathons stay silky 60fps
    let activeCount = 0;
    for (const c of clones) if (!c.dying) activeCount++;
    for (let i = 0; i < clones.length && activeCount > MAX_CLONES; i++) {
      if (!clones[i].dying) {
        clones[i].dying = true;
        activeCount--;
      }
    }
  }

  function step(dt, worldView, paused) {
    if (!clones.length) return false;
    const stepDt = paused ? 0 : clamp(dt, 0, 0.05);
    const hasWorld = Boolean(worldView && Number.isFinite(worldView.lat));
    const lonMeters = hasWorld
      ? METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(worldView.lat * Math.PI / 180))
      : METERS_PER_DEG_LAT;

    for (let i = clones.length - 1; i >= 0; i--) {
      const c = clones[i];
      if (!paused) {
        c.age += stepDt;
        if (c.age > CLONE_LIFETIME) c.dying = true;
        if (c.dying) c.deathAge += stepDt;

        if (!c.settled) {
          c.vUp += GRAVITY * stepDt;
          c.east += c.vEast * stepDt;
          c.north += c.vNorth * stepDt;
          c.up += c.vUp * stepDt;
          // Mild air drag
          const drag = Math.exp(-stepDt * 0.35);
          c.vEast *= drag;
          c.vNorth *= drag;

          // Ground bounce & splat!
          const floorUp = c.onWater ? 0.02 : 0.22;
          if (c.up <= floorUp && c.vUp < 0) {
            c.up = floorUp;
            const impactSpd = -c.vUp;
            c.bounces += 1;
            if (c.onWater && impactSpd > 1.5) c.touched = clamp(impactSpd / 60, 0.03, 0.2);
            if (impactSpd > 2.3 && c.bounces <= 3) {
              c.vUp = impactSpd * (0.42 + Math.random() * 0.12);
              c.vEast *= 0.66;
              c.vNorth *= 0.66;
              c.rag.blast(clamp(impactSpd / 14, 0.28, 0.95), c.side, false, true);
              if (c.bounces === 1 && !c.onWater && Math.random() < 0.55) {
                sound.cloneThud(clamp(impactSpd / 16, 0.2, 0.85));
              }
            } else {
              c.vUp = 0;
              c.settled = true;
            }
          }
        } else {
          // Ground slide deceleration into final splayed-out splat pose
          const slide = Math.exp(-stepDt * 5.8);
          c.vEast *= slide;
          c.vNorth *= slide;
          c.east += c.vEast * stepDt;
          c.north += c.vNorth * stepDt;
        }

        const airborne = !c.settled && c.up > 0.32;
        const settling = c.settled && Math.hypot(c.vEast, c.vNorth) < 1.8;
        c.rag.step(stepDt, airborne, settling);
      }

      // Compute ENU offset from current player position so clones stay world-locked on the ground
      let relEast = c.east;
      let relNorth = c.north;
      let relGroundY = 0;
      if (hasWorld) {
        let dLon = c.anchorLon - worldView.lon;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        relEast += dLon * lonMeters;
        relNorth += (c.anchorLat - worldView.lat) * METERS_PER_DEG_LAT;
        relGroundY = c.groundAlt - worldView.altitude;
      }

      // Cull clones far away or finished shrinking out
      const distSq = relEast * relEast + relNorth * relNorth;
      if (c.deathAge > 0.65 || distSq > 360 * 360) {
        disposeClone(c);
        clones.splice(i, 1);
        continue;
      }

      // Snappy elastic pop-in scale (splat-and-multiply spring!) and clean pop-out shrink
      const popIn = c.age < 0.18
        ? lerp(0.18, 1.0, Math.min(1, c.age / 0.12)) + Math.sin(clamp(c.age / 0.18, 0, 1) * Math.PI) * 0.22
        : 1.0;
      const popOut = c.dying ? Math.max(0.001, 1 - ease(0, 0.62, c.deathAge)) : 1.0;
      const s = c.baseScale * popIn * popOut;

      if (c.touched) {
        c.onWater(c.touched, relEast, -relNorth);
        c.touched = 0;
      }
      const bob = c.onWater && c.settled ? Math.sin(c.age * 2.1 + c.yaw * 5) * 0.07 - 0.02 : 0;
      c.holder.position.set(relEast, relGroundY + c.up + bob, -relNorth);
      c.holder.rotation.set(0, c.yaw, 0);
      c.holder.scale.setScalar(s);

      // Apply full ragdoll body + limb articulation
      const j = c.rag.joints;
      c.bodyPivot.rotation.set(j.bodyX.a, j.bodyY.a + c.sprawlSpin, j.bodyZ.a);
      if (c.rig) {
        applyBonePose(c.rig, 'spine_01', j.torsoX.a, j.torsoY.a, j.torsoZ.a);
        applyBonePose(c.rig, 'head', j.headX.a, j.headY.a, j.headZ.a);
        applyBonePose(c.rig, 'upperarm_l', j.lArmX.a, 0, j.lArmZ.a);
        applyBonePose(c.rig, 'lowerarm_l', j.lForeX.a, 0, 0);
        applyBonePose(c.rig, 'upperarm_r', j.rArmX.a, 0, j.rArmZ.a);
        applyBonePose(c.rig, 'lowerarm_r', j.rForeX.a, 0, 0);
        applyBonePose(c.rig, 'thigh_l', j.lThighX.a, 0, j.lThighZ.a);
        applyBonePose(c.rig, 'calf_l', j.lCalfX.a, 0, 0);
        applyBonePose(c.rig, 'thigh_r', j.rThighX.a, 0, j.rThighZ.a);
        applyBonePose(c.rig, 'calf_r', j.rCalfX.a, 0, 0);
      }

      // Ground contact shadow directly beneath each airborne/settled clone
      const hFrac = clamp(1 - c.up / 9, 0.18, 1);
      c.shadowMesh.position.set(relEast, relGroundY + 0.05, -relNorth);
      c.shadowMesh.scale.setScalar(s * (0.95 + (1 - hFrac) * 0.45) * popOut);
      c.shadowMesh.visible = c.up < 12 && !c.onWater;
    }

    root.visible = clones.length > 0;
    return clones.length > 0;
  }

  function mountInChaseScene(chaseScene, footLevel, bodyHeading) {
    if (root.parent !== chaseScene) chaseScene.add(root);
    root.position.set(0, footLevel, 0);
    root.rotation.set(0, bodyHeading, 0);
  }

  function unmountFromScene(scene) {
    if (root.parent === scene) scene.remove(root);
  }

  function renderFirstPerson(renderer, aspect, worldView) {
    if (!clones.length || !worldView) return;
    if (root.parent !== fpScene) fpScene.add(root);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    fpCamera.aspect = aspect;
    fpCamera.fov = clamp(worldView.fov || 45, 10, 120);
    fpCamera.updateProjectionMatrix();
    fpCamera.position.fromArray(worldView.position);
    fpCamera.up.fromArray(worldView.up);
    fpTarget.fromArray(worldView.direction).add(fpCamera.position);
    fpCamera.lookAt(fpTarget);
    renderer.render(fpScene, fpCamera);
  }

  function dispose() {
    for (const c of clones) disposeClone(c);
    clones.length = 0;
    root.removeFromParent();
    shadowGeo.dispose();
    shadowMat.dispose();
    fbTorsoGeo.dispose();
    fbHeadGeo.dispose();
    fbLimbGeo.dispose();
    fbJacketMat.dispose();
    fbSkinMat.dispose();
    fbPantsMat.dispose();
  }

  return {
    root,
    fpScene,
    get count() { return clones.length; },
    burst,
    step,
    mountInChaseScene,
    unmountFromScene,
    renderFirstPerson,
    dispose,
  };
}

function createFlightSprings() {
  const channels = {
    pitchKick: { x: 0, v: 0, k: 24, d: 5.2 },
    rollSlip: { x: 0, v: 0, k: 18, d: 3.8 },
    yawDrift: { x: 0, v: 0, k: 14, d: 3.6 },
    bob: { x: 0, v: 0, k: 16, d: 3.4 },
    armFlap: { x: 0, v: 0, k: 22, d: 4.4 },
    brakeLean: { x: 0, v: 0, k: 26, d: 5.8 },
  };
  let nextSlipIn = 1.6;
  let pedalPhase = 0;
  let wasFlight = false;
  let wasBraking = false;
  let wasBoosting = false;

  function impulse(name, amount) {
    if (channels[name]) channels[name].v += amount;
  }

  function step(dt, { flight, braking, boosting, speed, acceleration, turnRate, liftInput }) {
    const sub = clamp(dt, 0, .05);
    if (flight && !wasFlight) {
      // Awkward takeoff wobble impulse ("wait, I'm actually floating?!")
      const side = Math.random() < .5 ? -1 : 1;
      impulse('pitchKick', -2.6);
      impulse('rollSlip', side * 3.4);
      impulse('yawDrift', -side * 2.2);
      impulse('bob', 2.4);
      impulse('armFlap', 4.2);
      nextSlipIn = 1.4 + Math.random() * 1.8;
    }
    if (flight && braking && !wasBraking && speed > 18) {
      // Sudden air-brake heel-dig kick!
      const brakePower = clamp(speed / 140, .35, 1.35);
      impulse('pitchKick', 4.6 * brakePower);
      impulse('armFlap', 5.2 * brakePower);
      impulse('rollSlip', (Math.random() < .5 ? -1 : 1) * 2.4 * brakePower);
    }
    if (flight && boosting && !wasBoosting) {
      // Unexpected burst of thrust whips legs back & makes arms scramble
      impulse('pitchKick', -3.2);
      impulse('armFlap', 2.6);
    }
    wasFlight = flight;
    wasBraking = braking;
    wasBoosting = boosting;

    const hover = flight ? 1 - ease(12, 95, speed) : 0;
    const midCruise = flight ? ease(15, 70, speed) * (1 - ease(190, 380, speed)) : 0;

    if (flight) {
      nextSlipIn -= sub;
      if (nextSlipIn <= 0) {
        // Periodic novice balance slip & nervous catch
        const slipSide = Math.random() < .5 ? -1 : 1;
        const mag = hover * 1.9 + midCruise * 1.15;
        if (mag > .15) {
          impulse('rollSlip', slipSide * mag * (.7 + Math.random() * .7));
          impulse('yawDrift', -slipSide * mag * .55);
          impulse('armFlap', mag * 1.65);
          impulse('bob', (Math.random() - .5) * mag * .9);
        }
        nextSlipIn = 1.9 + Math.random() * 2.6;
      }

      // Pedal / air-tread phase speeds up when climbing, launching, or nervously hovering
      const pedalRate = (hover * (3.1 + Math.abs(liftInput) * 3.4) + (braking ? 5.2 : 0) + midCruise * 1.6);
      pedalPhase = (pedalPhase + sub * pedalRate) % TAU;
    }

    const brakeTarget = flight && braking ? clamp(speed / 45, .25, 1) : 0;
    const accelKick = flight ? clamp(-acceleration / 140, -.45, .45) : 0;
    const turnKick = flight ? clamp(-turnRate * .14, -.42, .42) : 0;
    const liftKick = flight ? clamp(liftInput * .16, -.22, .22) : 0;

    const targets = {
      pitchKick: accelKick + liftKick * .6,
      rollSlip: turnKick,
      yawDrift: turnKick * .6,
      bob: liftKick,
      armFlap: Math.abs(turnRate) * .25 + (braking ? .65 : 0),
      brakeLean: brakeTarget,
    };

    for (const [name, ch] of Object.entries(channels)) {
      const a = (targets[name] - ch.x) * ch.k - ch.v * ch.d;
      ch.v += a * sub;
      ch.x = clamp(ch.x + ch.v * sub, -1.6, 1.6);
    }
  }

  return { channels, step, get pedalPhase() { return pedalPhase; } };
}

export class AvatarEffects {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.suit = makeSuit();
    this.air = makeAir();
    this.flightPose = new FlightPose(this.suit);
    this.sound = new FlightSound();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.06, 3400);
    this.effectCamera = new THREE.Camera();
    this.target = new THREE.Vector3();
    this.suburbFill = new SuburbFill();
    this.skyPortal = new WonderSkyPortals();
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    // Asking for shader errors makes the page wait for every shader.
    this.renderer.debug.checkShaderErrors = Boolean(import.meta.env?.DEV);
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.isSoftwareGl = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
      const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      this.isSoftwareGl = false;
    }
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.38;
    this.suburbFill.offscreenScene.environment = this.envTarget.texture;
    this.suburbFill.offscreenScene.environmentIntensity = 0.38;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', display: 'none',
    });
    this.container.appendChild(this.canvas);
    this.scene.add(this.suit.chaseDraw.group, this.suit.firstPersonDraw.group);
    this.pilot = loadPilot(this.scene, this.suit, this.renderer);
    this.shadow = makeContactShadow();
    this.scene.add(this.shadow);
    this.flyerAir = new FlyerAir(this.scene);
    this.flyerWater = new FlyerWater();
    this.emitters = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.airCenter = new THREE.Vector3();
    this.screenSpot = new THREE.Vector3();
    this.skyFill = new THREE.HemisphereLight(0xcbe4ff, 0x4b5244, 0.94);
    this.scene.add(this.skyFill);
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.25);
    sun.position.copy(SUN_DEFAULT_POS);
    sun.castShadow = false;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -112;
    sun.shadow.camera.right = 112;
    sun.shadow.camera.top = 112;
    sun.shadow.camera.bottom = -112;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 310;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    this.sunLight = sun;
    const rim = new THREE.DirectionalLight(0x98d4ff, 0.62);
    rim.position.set(3, 1, -3);
    this.rimLight = rim;
    this.scene.add(sun, sun.target, rim);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.quality = 1.5;
    this.time = 0;
    this.gait = 0;
    this.walkWeight = 0;
    this.flightAge = 0;
    this.ankleTarget = new THREE.Vector3();
    this.wind = new THREE.Vector3();
    this.inverseBody = new THREE.Quaternion();
    this.shock = 0;
    this.mist = 0;
    this.impact = 0;
    this.impactAge = 1;
    this.surge = 0;
    this.previousSpeed = null;
    this.previousImpact = 0;
    this.previousWear = null;
    this.supersonic = false;
    this.lastBoom = false;
    this.lastBoomCount = 0;
    this.boomTier = 1;
    this.wasCrashing = false;
    this.wasDropping = false;
    this.lastSplash = 0;
    this.pendingWilhelm = false;
    this.lastWilhelmTime = -10;
    this.crashSide = 1;
    this.lastRagdollBounces = 0;
    this.ragdoll = createRagdoll();
    this.splatClones = createSplatClones(this.pilot, this.sound);
    this.splatClones.fpScene.environment = this.envTarget.texture;
    this.splatClones.fpScene.environmentIntensity = 0.38;
    this.flightSprings = createFlightSprings();
    this.jumpAge = 0;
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

  setQuality(value, preset = 'balanced') {
    this.quality = clamp(asNumber(value, 1.5), 0.65, 2);
    this.suburbFill.setQuality(preset);
    if (this.sunLight && !this.isSoftwareGl) {
      const sz = preset === 'low' ? 1024 : 2048;
      if (this.sunLight.shadow.mapSize.x !== sz) {
        this.sunLight.shadow.mapSize.set(sz, sz);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.resize();
  }

  setSuburbFillMode(mode) {
    this.suburbFill.setMode(mode);
  }

  get suburbFillActive() {
    return this.suburbFill.active;
  }

  setVolume(value) {
    this.sound.volume = clamp(asNumber(value, 0.52), 0, 1);
  }

  /** Prepare the pilot's shaders, and his water's, ahead of the first drop. */
  warmUp() {
    this.scene.add(this.flyerWater.root);
    const ready = this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    this.flyerWater.unmountFromScene(this.scene);
    return ready;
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
    const travelPitch = clamp(asNumber(state.travelPitch, pitch), -1.6, 1.6);
    const verticalSpeed = asNumber(state.verticalSpeed);
    const turnRate = clamp(asNumber(state.turnRate), -3, 3);
    const groundSpeed = Math.max(0, asNumber(state.groundSpeed, speed));
    const flight = mode === 'flight' || mode === 'flying';
    const drop = mode === 'drop' || mode === 'fall' || mode === 'falling';
    const crashing = mode === 'crash';
    const crashProgress = clamp(asNumber(state.crashProgress), 0, 1);
    const crashStrength = clamp(asNumber(state.crashStrength, .85), 0, 1);
    const turbulence = drop ? clamp(asNumber(state.dropTurbulence, .7), 0, 1) : 0;
    const jump = mode === 'jump' || mode === 'airborne';
    const running = mode === 'run' || Boolean(state.running);
    const moving = !flight && !drop && !jump && !crashing && (state.moving ?? (groundSpeed > .18 || mode === 'walk' || mode === 'run'));
    const runBlend = moving && running ? ease(2.3, 7.5, groundSpeed) : 0;
    const strideLength = lerp(1.18, 2.3, runBlend);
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
      this.walkWeight = damp(this.walkWeight, moving ? ease(.01, 1.5, groundSpeed) : 0, dt, 13);
      if (moving) this.gait = (this.gait + dt * groundSpeed / strideLength * TAU) % TAU;
      this.flightAge = flight ? this.flightAge + dt : 0;
      this.jumpAge = jump ? this.jumpAge + dt : 0;
      this.shock = Math.max(0, this.shock - dt * 1.9);
      this.mist = Math.max(0, this.mist - dt * 2.6);
      this.impact = Math.max(0, this.impact - dt * 3.1);
      this.impactAge += dt;
      const boom = Boolean(state.boom);
      const boomCount = Number.isFinite(state.boomCount) ? state.boomCount : null;
      const boomTier = state.boomTier >= 2 ? 2 : 1;
      const crossedMach = !this.supersonic && mach >= 1;
      const triggered = boomCount !== null
        ? boomCount > this.lastBoomCount
        : (state.boom === undefined ? crossedMach : boom && !this.lastBoom);
      if (atmosphere > .17 && triggered) {
        this.boomTier = boomTier;
        if (boomTier < 2) {
          this.shock = .8;
          this.mist = .6 * clamp(atmosphere * 1.4 - .4, 0, 1);
          this.flyerAir.boom();
        }
        this.sound.boom(audibleAtmosphere, boomTier);
      }
      if (boomCount !== null) this.lastBoomCount = boomCount;
      this.lastBoom = boom;
      if (mach >= 1 || mach < 0.97) this.supersonic = mach >= 1;

      const inferredAcceleration = this.previousSpeed !== null && dt > 0 ? (speed - this.previousSpeed) / dt : 0;
      const acceleration = asNumber(state.acceleration, inferredAcceleration);
      this.previousSpeed = speed;
      const braking = Boolean(state.braking);
      const liftInput = clamp(asNumber(state.liftInput), -1, 1);
      this.flightSprings.step(dt, {
        flight, braking, boosting: Boolean(state.boosting),
        speed, acceleration, turnRate, liftInput,
      });
      const thrust = flight ? clamp(acceleration / 115, state.boosting ? .24 : 0, 1) : 0;
      this.surge = damp(this.surge, thrust, dt, thrust > this.surge ? 6.5 : 2.9);
      const wearDelta = this.previousWear === null ? 0 : Math.max(0, wear - this.previousWear);
      const impact = state.impact === true ? 1 : clamp(asNumber(state.impact, wearDelta * 3), 0, 1);
      const crashStyle = state.crashStyle ?? 'ragdoll';
      const ragdollBounces = Math.max(0, asNumber(state.ragdollBounces));
      const dropStarted = drop && !this.wasDropping;
      const surfaceHeight = asNumber(state.heightAboveSurface);
      if (dropStarted && surfaceHeight > 6) {
        this.pendingWilhelm = true;
      }
      if (!drop) {
        this.pendingWilhelm = false;
      } else if (this.pendingWilhelm && this.time - this.lastWilhelmTime > 3.2) {
        if (this.sound.wilhelm(clamp(0.75 + turbulence * 0.25, 0.7, 1))) {
          this.pendingWilhelm = false;
          this.lastWilhelmTime = this.time;
        }
      }
      this.wasDropping = drop;

      const crashStarted = crashing && !this.wasCrashing;
      const hardContact = !crashing && impact > this.previousImpact + .08;
      if (crashStarted || hardContact) {
        this.impact = crashing ? Math.max(crashStrength, impact) : impact;
        this.impactAge = 0;
        if (crashing) {
          this.crashSide = bank < -.05 || (Math.abs(bank) <= .05 && Math.sin(this.time * 2.1) < 0) ? -1 : 1;
          this.lastRagdollBounces = ragdollBounces;
        }
        this.wallContact = state.impactKind === 'wall';
        const wet = state.impactKind === 'water';
        // Every ground crash triggers a 7-clone splat-and-multiply ragdoll burst!
        if (crashStarted && !this.wallContact) {
          this.splatClones.burst(7, {
            strength: Math.max(0.6, crashStrength),
            worldView: state.worldView,
            heightAboveSurface: surfaceHeight,
            onWater: wet ? (strength, x, z) => this.flyerWater.splash(strength, x, z) : null,
          });
          this.sound.splatMultiply(Math.max(0.55, crashStrength));
        }
        if (crashStarted && crashStyle === 'superhero' && !this.wallContact) {
          this.shock = Math.max(this.shock, .55 + crashStrength * .45);
          this.sound.heroSlam(this.impact);
        } else {
          if (crashStarted && crashStyle === 'ragdoll') {
            this.ragdoll.blast(crashStrength, this.crashSide, this.wallContact, false);
          }
          if (!wet) this.sound.hit(this.impact, crashing);
        }
      } else if (crashing && crashStyle === 'ragdoll' && ragdollBounces > this.lastRagdollBounces) {
        const bounceStrength = clamp(crashStrength * (1 - crashProgress * .75), .22, 1);
        this.impact = Math.max(this.impact, bounceStrength * .78);
        this.impactAge = 0;
        this.ragdoll.blast(bounceStrength, this.crashSide, false, true);
        if (state.impactKind !== 'water') this.sound.bounceHit(bounceStrength);
        this.lastRagdollBounces = ragdollBounces;
      }
      if (!crashing) this.lastRagdollBounces = 0;
      if (asNumber(state.splashCount) > this.lastSplash) this.sound.splash(clamp(asNumber(state.splash), 0, 1));
      this.lastSplash = asNumber(state.splashCount);
      this.wasCrashing = crashing;
      this.previousImpact = impact;
      this.previousWear = wear;
    }
    const machNorm = flight ? clamp((mach - 0.55) / 5.4, 0, 1) : 0;
    const hypersonic = flight ? ease(2.2, 4.4, mach) : 0;
    const windSurge = this.surge + turbulence * (.18 + .1 * Math.sin(this.time * 14));
    this.sound.update(crashing ? 0 : flow, windSurge, audibleAtmosphere, paused, Math.max(asNumber(state.gardenWater), this.flyerWater.loudness), crashing ? 0 : machNorm, flight ? ease(.99, 1.12, mach) : 0);
    this.suit.updateWear(wear);
    this.suit.flutter(this.time, flow * atmosphere);
    const { chaseDraw, firstPersonDraw } = this.suit;
    const view = firstPerson ? null : state.pilotView;
    const submerged = Boolean(state.submerged);
    const chaseVisible = !firstPerson && !view?.obscured && !submerged;
    chaseDraw.group.visible = chaseVisible && !this.pilot.ready;
    this.pilot.group.visible = chaseVisible && this.pilot.ready;
    firstPersonDraw.group.visible = firstPerson && !this.pilot.ready;
    this.pilot.viewRig.visible = firstPerson && this.pilot.ready && !submerged;
    const chaseRate = paused ? 0 : dt;
    const jolt = speedEffects ? this.impact * Math.cos(this.impactAge * 40) * .22 : 0;
    const gustJolt = speedEffects ? turbulence * (Math.sin(this.time * 7.8) + Math.sin(this.time * 18.3) * .25) * .08 : 0;
    const desiredFov = speedEffects ? 38 + flow * 7 + this.surge * 5 : 38;
    const fov = view ? clamp(asNumber(view.fov, 38), 10, 120) : damp(this.camera.fov, desiredFov, chaseRate, 7);
    if (Math.abs(fov - this.camera.fov) > .025) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.up.copy(UP);
    if (!flight || firstPerson) {
      this.suit.extra.relax(chaseRate);
      if (drop) this.suit.extra.alarm = damp(this.suit.extra.alarm, 1, chaseRate, 20);
      else if (crashing) this.suit.extra.strain = damp(this.suit.extra.strain, 1, chaseRate, 20);
      this.flightPose.end();
    }
    const braking = Boolean(state.braking);
    const liftInput = clamp(asNumber(state.liftInput), -1, 1);
    if (firstPerson) {
      this.camera.position.set(jolt * .35 + gustJolt * .23, -jolt * .48 + gustJolt * .14, 0.2);
      this.target.set(0, 0, -1);
      this.poseFirstPerson(chaseRate, { flight, drop, jump, moving, running, bank, turbulence, crashing, crashProgress, speed, verticalSpeed, turnRate, braking, liftInput });
      if (this.pilot.ready) this.pilot.update(wear, true);
      else firstPersonDraw.update();
    } else {
      if (view) {
        this.camera.position.fromArray(view.position);
        this.camera.position.y += FOOT_LEVEL;
        this.camera.up.fromArray(view.up);
        this.target.fromArray(view.direction).add(this.camera.position);
      } else {
        this.camera.position.set((flight ? .77 : .48) + jolt + gustJolt, (flight ? 1.32 : 1.16) + jolt, flight ? 4.8 : 5.85);
        this.target.set(0, flight ? .31 : .52 - (crashing ? .27 * (1 - ease(.57, .98, crashProgress)) : 0), 0);
      }
      if (crashing) {
        const crashStyle = state.crashStyle ?? 'ragdoll';
        if (crashStyle === 'superhero' && !this.wallContact) {
          this.poseSuperheroLanding(crashProgress, crashStrength);
        } else if (crashStyle === 'ragdoll') {
          this.poseRagdollCrash(chaseRate, crashProgress, crashStrength, state.crashPhase, asNumber(state.heightAboveSurface));
        } else {
          this.poseCrash(crashProgress, crashStrength, state.crashPhase);
        }
      } else {
        this.poseChase(chaseRate, {
          flight, drop, jump, moving, bank, pitch, speed, mach, acceleration: asNumber(state.acceleration), turbulence, travelPitch, verticalSpeed, turnRate,
          braking, boosting: Boolean(state.boosting), liftInput,
          strideLength, runBlend, groundSpeed, forward: asNumber(state.forwardSpeed, groundSpeed), strafe: asNumber(state.sideSpeed),
        });
      }
      if (this.pilot.ready) this.pilot.update(wear);
      else chaseDraw.update();
    }
    this.updateWind(chaseRate, state, { flight, drop, chaseVisible, turnRate, verticalSpeed, groundSpeed, atmosphere });
    this.camera.lookAt(this.target);
    if (firstPerson) this.camera.rotation.z += jolt * .31 + gustJolt * .47;
    this.updateShadow(chaseVisible && !state.overWater, state.heightAboveSurface, crashing, crashProgress);

    this.updateAir(chaseRate, state, { flight, firstPerson, chaseVisible, speedEffects, speed, mach, verticalSpeed, groundSpeed, turnRate, atmosphere });

    const uniforms = this.air.uniforms;
    uniforms.time.value += paused ? 0 : dt;
    uniforms.front.value = this.shock;
    uniforms.frontAge.value = (this.shock > 0 ? 1 - this.shock : 0) / 1.9;
    uniforms.mist.value = this.mist;
    uniforms.impact.value = this.impact;
    uniforms.dust.value = state.impactKind === 'water' ? 0 : crashing ? crashStrength * (1 - ease(.06, .46, crashProgress)) : this.impact * .42;
    if (firstPerson) uniforms.center.value.set(0, -.06);
    else {
      const spot = this.screenSpot.copy(this.suit.body.position).project(this.camera);
      uniforms.center.value.set(clamp(spot.x, -1, 1), clamp(spot.y, -1, 1));
    }
    const suburbVisible = this.suburbFill.update(dt, {
      googleActive: Boolean(state.googleActive),
      inRealm: Boolean(state.inRealm),
      heightAboveSurface: asNumber(state.heightAboveSurface),
      worldView: state.worldView,
      tiles: state.suburbTiles,
      paused,
    });
    const portalVisible = this.skyPortal.update(dt, {
      inRealm: Boolean(state.inRealm),
      worldView: state.worldView,
      portalAltitudes: state.wonderPortalAltitudes,
      paused,
    });

    const clonesVisible = this.splatClones.step(dt, state.worldView, paused);
    const bodyHeading = state.worldView?.bodyHeading ?? 0;
    const water = this.flyerWater;
    const waterVisible = state.worldView ? water.update(chaseRate, {
      overWater: Boolean(state.overWater), height: asNumber(state.heightAboveSurface), altitude: asNumber(state.altitude),
      lat: state.worldView.lat, lon: state.worldView.lon, speed: groundSpeed * asNumber(state.travelScale, 1),
      direction: asNumber(state.travelHeading, bodyHeading), submerged, dusk: Boolean(state.dusk),
      splashCount: asNumber(state.splashCount), splash: asNumber(state.splash), detail: this.quality < 1 ? .5 : 1,
    }) : false;
    // The modeled city ground draws its water a little above the terrain.
    if (suburbVisible) water.drop -= .18;
    this.setDusk(Boolean(state.dusk));
    const directGroundWorld = suburbVisible && !firstPerson && this.suburbFill.fade >= 0.985;
    if (directGroundWorld) {
      // Keep sunlight & cast shadows world-locked to true geographic orientation as the player turns
      this.sunLight.position.copy(SUN_WORLD_POS).applyAxisAngle(UP, bodyHeading);
      this.frameSunShadow(112, 10, 310, -.0005, .045);
      this.sunLight.target.position.set(0, 0, 0);
    } else {
      // With no scenery to light, the whole shadow map goes to the flyer.
      this.sunLight.target.position.copy(this.suit.body.position);
      if (this.dusk) this.sunLight.position.copy(SUN_DUSK_POS).applyAxisAngle(UP, bodyHeading).add(this.sunLight.target.position);
      else this.sunLight.position.copy(SUN_DEFAULT_POS).add(this.sunLight.target.position);
      this.frameSunShadow(1.7, 1, 14, -.0004, .006);
    }
    this.sunLight.castShadow = !this.isSoftwareGl;

    this.renderer.clear();
    if (!suburbVisible) {
      this.suburbFill.unmountFromScene(this.scene);
    }
    if (!clonesVisible) {
      this.splatClones.unmountFromScene(this.scene);
    }
    if (!waterVisible || firstPerson) water.unmountFromScene(this.scene);
    else water.mountInChaseScene(this.scene, FOOT_LEVEL, bodyHeading);
    if ((suburbVisible || portalVisible || clonesVisible || waterVisible) && firstPerson) {
      if (suburbVisible) {
        this.suburbFill.unmountFromScene(this.scene);
        this.suburbFill.renderFirstPerson(this.renderer, this.camera.aspect, state.worldView);
      }
      if (portalVisible) this.skyPortal.renderFirstPerson(this.renderer, this.camera.aspect, state.worldView);
      if (clonesVisible) {
        this.splatClones.unmountFromScene(this.scene);
        this.splatClones.renderFirstPerson(this.renderer, this.camera.aspect, state.worldView);
      }
      if (waterVisible) water.renderFirstPerson(this.renderer, this.camera.aspect, state.worldView);
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.camera);
    } else if (suburbVisible && !directGroundWorld) {
      // Smooth full-scene alpha crossfade during altitude transitions (zero checkerboard dithering!)
      this.suburbFill.unmountFromScene(this.scene);
      this.suburbFill.renderCrossfade(this.renderer, this.camera.aspect, state.worldView);
      this.renderer.clearDepth();
      if (clonesVisible) {
        this.splatClones.mountInChaseScene(this.scene, FOOT_LEVEL, bodyHeading);
      }
      if (portalVisible) {
        this.skyPortal.mountInChaseScene(this.scene, FOOT_LEVEL, bodyHeading);
      }
      this.renderer.render(this.scene, this.camera);
    } else {
      if (suburbVisible) {
        this.suburbFill.mountInChaseScene(this.scene, FOOT_LEVEL, bodyHeading);
      }
      if (clonesVisible) {
        this.splatClones.mountInChaseScene(this.scene, FOOT_LEVEL, bodyHeading);
      }
      if (portalVisible) {
        this.skyPortal.mountInChaseScene(this.scene, FOOT_LEVEL, bodyHeading);
      }
      this.renderer.render(this.scene, this.camera);
    }
    if (speedEffects && (this.shock > 0 || this.mist > 0 || this.impact > 0 || uniforms.dust.value > 0)) {
      this.renderer.render(this.air.scene, this.effectCamera);
    }
  }

  /** Warm, dim light for scenes that take place at sunset. */
  setDusk(dusk) {
    if (dusk === Boolean(this.dusk)) return;
    this.dusk = dusk;
    this.sunLight.color.set(dusk ? 0xff9458 : 0xfff1d6);
    this.sunLight.intensity = dusk ? 2.6 : 2.25;
    this.skyFill.color.set(dusk ? 0x9a8fb8 : 0xcbe4ff);
    this.skyFill.groundColor.set(dusk ? 0x2b2a36 : 0x4b5244);
    this.skyFill.intensity = dusk ? .7 : .94;
    this.rimLight.color.set(dusk ? 0xffa060 : 0x98d4ff);
    this.scene.environmentIntensity = dusk ? .2 : .38;
  }

  frameSunShadow(reach, near, far, bias, normalBias) {
    const { shadow } = this.sunLight;
    if (shadow.camera.right === reach) return;
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near, far });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = bias;
    shadow.normalBias = normalBias;
  }

  updateAir(dt, state, { flight, firstPerson, chaseVisible, speedEffects, speed, mach, verticalSpeed, groundSpeed, turnRate, atmosphere }) {
    if (!speedEffects || !flight || (!firstPerson && !chaseVisible)) {
      this.flyerAir.clear();
      return;
    }
    const { body, chaseArms, legs } = this.suit;
    this.airCenter.set(0, .15, 0).applyQuaternion(body.quaternion).add(body.position);
    if (firstPerson) {
      for (const emitter of this.emitters) emitter.set(0, -40, 0);
    } else {
      body.updateMatrixWorld(true);
      this.emitters[0].set(0, -.32, 0).applyMatrix4(chaseArms[0].fore.matrixWorld);
      this.emitters[1].set(0, -.32, 0).applyMatrix4(chaseArms[1].fore.matrixWorld);
      this.emitters[2].set(0, -.06, 0).applyMatrix4(legs[0].foot.matrixWorld);
      this.emitters[3].set(0, -.06, 0).applyMatrix4(legs[1].foot.matrixWorld);
    }
    this.flyerAir.update(dt, {
      camera: this.camera, center: this.airCenter, emitters: this.emitters, firstPerson,
      speed, mach, verticalSpeed, groundSpeed, turnRate, density: atmosphere,
      heading: state.worldView?.bodyHeading ?? 0, accelerating: asNumber(state.acceleration) > 1,
    });
  }

  // Air rushing past the flyer, compressed so cloth stays readable at Mach 3.
  updateWind(dt, state, { flight, drop, chaseVisible, turnRate, verticalSpeed, groundSpeed, atmosphere }) {
    const squash = speed => Math.sign(speed) * 30 * (1 - Math.exp(-Math.abs(speed) / 55));
    const breeze = .5 + .35 * Math.sin(this.time * .7);
    const aloft = flight || drop;
    this.wind.set(
      Math.sin(this.time * .9) * .5 - turnRate * (flight ? 3.2 : 0) + breeze * .3,
      aloft ? -squash(verticalSpeed) : 0,
      squash(groundSpeed) * (aloft ? 1 : .6) + breeze,
    ).multiplyScalar(lerp(.25, 1, atmosphere));
    const floor = FOOT_LEVEL - Math.max(0, asNumber(state.heightAboveSurface)) + .02;
    this.pilot.blow(dt, this.time, this.wind, aloft ? 1 : .6, floor, chaseVisible && this.pilot.ready);
  }

  updateShadow(chaseVisible, surfaceDistance, crashing, progress) {
    const height = Math.max(0, asNumber(surfaceDistance, Infinity));
    const visible = chaseVisible && height < 5 && this.camera.position.lengthSq() < 170;
    this.shadow.visible = visible;
    if (!visible) return;
    const prone = crashing ? ease(.03, .18, progress) * (1 - ease(.73, .98, progress)) : 0;
    this.shadow.position.set(this.suit.body.position.x * .55, FOOT_LEVEL - height + .008, -.10);
    this.shadow.scale.set(1.10 + height * .22, .94 + prone * .85 + height * .20, 1);
    this.shadow.material.uniforms.opacity.value = .43 * (1 - ease(.12, 4.9, height));
  }

  poseChase(dt, { flight, drop, jump, bank, pitch, speed, mach, acceleration, turbulence, travelPitch, verticalSpeed, turnRate, braking, boosting, liftInput, strideLength, runBlend, groundSpeed, forward, strafe }) {
    if (!flight && !drop && !jump) {
      this.poseGround(dt, { bank, pitch, strideLength, runBlend, groundSpeed, forward, strafe });
      return;
    }
    const { body, torso, head, chaseArms, legs } = this.suit;
    const t = this.time;

    // 1. Dynamic velocity-driven jump (takeoff drive -> apex hang -> landing scramble)
    if (jump) {
      const rise = clamp(verticalSpeed / 5.5, -1.2, 1.1);
      const falling = clamp(-verticalSpeed / 7.5, 0, 1);
      const apex = 1 - Math.min(1, Math.abs(verticalSpeed) / 3.2);
      const cycle = Math.sin(this.jumpAge * 9.5) * falling;
      const lateral = clamp(strafe / 8, -1, 1);
      const rate = 13;

      body.position.x = damp(body.position.x, lateral * .09, dt, rate);
      body.position.y = damp(body.position.y, -.24 + rise * .06 - falling * .05, dt, rate);
      body.position.z = damp(body.position.z, -.04 * rise, dt, rate);
      body.rotation.x = damp(body.rotation.x, -.12 + rise * .14 - falling * .22, dt, rate);
      body.rotation.y = damp(body.rotation.y, -lateral * .16, dt, rate);
      body.rotation.z = damp(body.rotation.z, -bank * .24 - lateral * .14, dt, rate);

      torso.rotation.set(
        damp(torso.rotation.x, -.10 - falling * .14 + apex * .06, dt, rate),
        damp(torso.rotation.y, .16 * (1 - falling * .5), dt, rate),
        damp(torso.rotation.z, -lateral * .12, dt, rate),
      );
      head.rotation.set(
        damp(head.rotation.x, rise * .14 - falling * .26, dt, 10),
        damp(head.rotation.y, -bank * .24, dt, 10),
        damp(head.rotation.z, lateral * .08, dt, 10),
      );

      for (let index = 0; index < 2; index++) {
        const side = index === 0 ? -1 : 1;
        const arm = chaseArms[index];
        const leg = legs[index];
        const lead = index === 0 ? 1 : -1;
        const armUp = .42 * rise + (falling * (.95 + cycle * side * .55)) + apex * .35;
        const armSpread = .36 + apex * .28 + falling * .48 + Math.abs(cycle) * .16;
        const elbowBend = .92 - falling * .24 + lead * .18 * rise;
        const thighAngle = lead > 0
          ? lerp(.84, .42 + cycle * .48, falling)
          : lerp(-.18, .38 - cycle * .48, falling);
        const kneeBend = lead > 0
          ? -lerp(1.22, .62 + Math.max(0, -cycle) * .45, falling)
          : -lerp(.46, .58 + Math.max(0, cycle) * .45, falling);

        arm.upper.rotation.x = damp(arm.upper.rotation.x, armUp + lead * .35 * Math.max(0, rise), dt, rate);
        arm.upper.rotation.y = damp(arm.upper.rotation.y, -side * (.12 + falling * .18), dt, rate);
        arm.upper.rotation.z = damp(arm.upper.rotation.z, side * armSpread, dt, rate);
        arm.fore.rotation.x = damp(arm.fore.rotation.x, clamp(elbowBend, .12, 1.85), dt, rate);
        leg.thigh.rotation.x = damp(leg.thigh.rotation.x, thighAngle, dt, rate);
        leg.thigh.rotation.z = damp(leg.thigh.rotation.z, side * (.09 + falling * .14), dt, rate);
        leg.calf.rotation.x = damp(leg.calf.rotation.x, clamp(kneeBend, -1.9, -.08), dt, rate);
        leg.foot.rotation.x = damp(leg.foot.rotation.x, -.24 * rise + .14 * falling, dt, rate);
        leg.foot.rotation.z = damp(leg.foot.rotation.z, 0, dt, rate);
      }
      return;
    }

    // 2. Panicked freefall / ragdoll dive (flailing arms, bicycling legs, tumbling torso)
    if (drop) {
      const panic = clamp(turbulence + .42, .42, 1.15);
      const fallRoll = panic * (Math.sin(t * 5.8) * .55 + Math.sin(t * 10.3 + 1.4) * .24);
      const fallPitch = panic * (Math.sin(t * 6.9 + .4) * .42 + Math.sin(t * 12.7 + 2.2) * .18);
      const rate = 13;

      body.position.x = damp(body.position.x, fallRoll * .22, dt, rate);
      body.position.y = damp(body.position.y, -.28 + Math.sin(t * 8.2) * .05 * panic, dt, rate);
      body.position.z = damp(body.position.z, 0, dt, rate);
      body.rotation.x = damp(body.rotation.x, -.68 + fallPitch * .48 + clamp(travelPitch, -1, .6) * .14, dt, rate);
      body.rotation.y = damp(body.rotation.y, fallPitch * .38 + Math.sin(t * 4.4) * .22 * panic, dt, rate);
      body.rotation.z = damp(body.rotation.z, -bank * .42 + fallRoll * .72, dt, rate);

      torso.rotation.set(
        damp(torso.rotation.x, .16 + fallPitch * .24, dt, rate),
        damp(torso.rotation.y, Math.sin(t * 7.6) * .32 * panic, dt, rate),
        damp(torso.rotation.z, fallRoll * -.28, dt, rate),
      );
      head.rotation.set(
        damp(head.rotation.x, .24 - fallPitch * .34, dt, 10),
        damp(head.rotation.y, Math.sin(t * 6.2 + .9) * .46 * panic, dt, 10),
        damp(head.rotation.z, -fallRoll * .28, dt, 10),
      );

      for (let index = 0; index < 2; index++) {
        const side = index === 0 ? -1 : 1;
        const arm = chaseArms[index];
        const leg = legs[index];
        const windmill = Math.sin(t * (10.4 + index * 2.3) + index * 2.9) * panic;
        const kick = Math.sin(t * (8.6 + index * 1.9) + index * 3.1) * panic;
        arm.upper.rotation.x = damp(arm.upper.rotation.x, -.42 + windmill * 1.35, dt, rate);
        arm.upper.rotation.y = damp(arm.upper.rotation.y, side * (.22 + windmill * .35), dt, rate);
        arm.upper.rotation.z = damp(arm.upper.rotation.z, side * (1.08 + Math.cos(t * (9.2 + index * 2.1)) * .44 * panic), dt, rate);
        arm.fore.rotation.x = damp(arm.fore.rotation.x, clamp(.78 - windmill * .48, .12, 1.85), dt, rate);
        leg.thigh.rotation.x = damp(leg.thigh.rotation.x, .22 + kick * .72, dt, rate);
        leg.thigh.rotation.z = damp(leg.thigh.rotation.z, side * (.24 + Math.abs(kick) * .16), dt, rate);
        leg.calf.rotation.x = damp(leg.calf.rotation.x, clamp(-.72 + kick * .55, -1.9, -.1), dt, rate);
        leg.foot.rotation.x = damp(leg.foot.rotation.x, -.18 + kick * .28, dt, rate);
        leg.foot.rotation.z = damp(leg.foot.rotation.z, 0, dt, rate);
      }
      return;
    }

    // 3. Flight: see flyer/flight-pose.js.
    this.flightPose.update(dt, t, {
      speed, travelPitch, verticalSpeed, acceleration, turnRate, bank, braking, boosting, liftInput, mach,
      firstFlight: this.flightAge < .1,
    });
  }

  poseGround(dt, { bank, pitch, strideLength, runBlend, groundSpeed, forward, strafe }) {
    const { body, torso, head, chaseArms, legs } = this.suit;
    const gait = this.gait;
    const weight = this.walkWeight;
    const idle = 1 - weight;
    const breath = Math.sin(this.time * 1.85) * idle;
    const sway = Math.sin(this.time * .72) * idle;
    const lookAround = (Math.sin(this.time * .58) * .18 + Math.sin(this.time * .27 + 1.4) * .11) * idle;

    // Realistic stance duty cycle (~62% walk, ~44% run)
    const stance = lerp(.62, .44, runBlend);
    const front = clamp(forward / Math.max(.1, groundSpeed), -1, 1);
    const sideMotion = clamp(strafe / Math.max(.1, groundSpeed), -1, 1);
    const bracing = this.impact * (this.wallContact ? 1.18 : .75);

    // Double-frequency vertical center-of-mass bob: smooth rise at mid-stance, gentle cushion at heel-strike
    const doubleStep = -Math.cos(gait * 2);
    const walkBob = doubleStep * lerp(.036, .078, runBlend) * weight;
    const lateralShift = Math.sin(gait) * lerp(.044, .032, runBlend) * weight;
    const pelvicTwist = Math.cos(gait) * lerp(.11, .16, runBlend) * weight * front;
    const pelvicList = Math.sin(gait) * lerp(.058, .082, runBlend) * weight;

    const bodyRate = 14;
    body.position.x = damp(body.position.x, (.020 + sway * .018) * idle + lateralShift, dt, bodyRate);
    body.position.y = damp(body.position.y, -.29 + breath * .007 - weight * lerp(.042, .088, runBlend) + walkBob - bracing * .17, dt, 16);
    body.position.z = damp(body.position.z, -this.surge * .025 + Math.sin(gait * 2) * .012 * weight * front, dt, bodyRate);
    body.rotation.x = damp(body.rotation.x, weight * front * lerp(-.055, -.22, runBlend) + bracing * (this.wallContact ? .41 : -.35), dt, bodyRate);
    body.rotation.y = damp(body.rotation.y, -sideMotion * weight * .24 + pelvicTwist + sway * .05, dt, bodyRate);
    body.rotation.z = damp(body.rotation.z, -pelvicList - bank * .14 - sideMotion * weight * .08 + sway * .024, dt, bodyRate);

    // Counter-rotating upper spine absorbs pelvic twist & adds organic shoulder roll
    torso.rotation.set(
      damp(torso.rotation.x, bracing * -.14 + breath * .024 + weight * lerp(.02, .08, runBlend) * front, dt, bodyRate),
      damp(torso.rotation.y, -pelvicTwist * 1.85 - sway * .045, dt, bodyRate),
      damp(torso.rotation.z, pelvicList * 1.15 - sway * .028, dt, bodyRate),
    );
    // Stabilized head counters subtle bob/sway so gaze tracks smoothly ahead
    head.rotation.x = damp(head.rotation.x, -pitch * .15 + bracing * .30 + breath * .022 - walkBob * .55, dt, 11);
    head.rotation.y = damp(head.rotation.y, bank * -.26 + pelvicTwist * .55 + lookAround, dt, 11);
    head.rotation.z = damp(head.rotation.z, -pelvicList * .45 + sway * .025, dt, 11);
    this.inverseBody.copy(body.quaternion).invert();

    const legRate = weight > .08 ? 24 : 13;
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const arm = chaseArms[index];
      const leg = legs[index];
      const phase = (gait / TAU + index * .5) % 1;
      const inStance = phase < stance;
      const stanceFrac = inStance ? phase / stance : 0;
      const swing = inStance ? 0 : clamp((phase - stance) / (1 - stance), 0, 1);

      // Smoothly eased forward/backward foot trajectory matching actual ground speed during stance
      const swingEase = swing * swing * (3 - 2 * swing);
      const halfSpan = strideLength * stance * .5;
      const travel = (inStance
        ? lerp(halfSpan, -halfSpan, stanceFrac)
        : lerp(-halfSpan, halfSpan, swingEase)) * weight;

      // Natural asymmetric swing arc: quick toe clearance off push-off, gentle descent into heel-strike
      const arc = Math.sin(swing * Math.PI);
      const liftShape = (arc ** 1.35) * (1 + .22 * Math.sin(swing * TAU));
      const stepHeight = inStance
        ? -Math.sin(stanceFrac * Math.PI) * .012 * weight
        : Math.max(0, liftShape) * lerp(.145, .36, runBlend) * weight;

      const idleFootZ = (index === 0 ? -.045 : .035) * idle;
      const footWidth = lerp(.126, .106, weight * (1 - Math.abs(sideMotion))) + .012 * idle;
      const ankle = this.ankleTarget.set(
        side * footWidth + sideMotion * travel,
        FOOT_LEVEL + .062 + stepHeight,
        -front * travel + idleFootZ,
      );
      ankle.sub(body.position).applyQuaternion(this.inverseBody);
      ankle.x -= side * .102;
      ankle.y += .004;
      ankle.z -= .010;

      // Soft-knee-cushion 2-bone IK prevents rigid mechanical knee-lock popping at full extension
      const a = .445;
      const b = .408;
      const maxReach = a + b - .014;
      const rawLen = ankle.length();
      const softLen = rawLen > maxReach - .055
        ? (maxReach - .055) + Math.tanh((rawLen - (maxReach - .055)) / .055) * .055
        : rawLen;
      const length = clamp(softLen, .22, maxReach);
      const knee = Math.acos(clamp((length ** 2 - a ** 2 - b ** 2) / (2 * a * b), -1, 1));
      const hip = Math.atan2(-ankle.z, Math.hypot(ankle.x, ankle.y)) + Math.acos(clamp((a ** 2 + length ** 2 - b ** 2) / (2 * a * length), -1, 1));
      const hipRoll = Math.atan2(ankle.x, -ankle.y);

      leg.thigh.rotation.x = damp(leg.thigh.rotation.x, hip, dt, legRate);
      leg.thigh.rotation.y = damp(leg.thigh.rotation.y, side * (.04 * idle - .025 * weight), dt, legRate);
      leg.thigh.rotation.z = damp(leg.thigh.rotation.z, hipRoll, dt, legRate);
      leg.calf.rotation.x = damp(leg.calf.rotation.x, -knee, dt, legRate);

      // Authentic heel-strike -> flat-foot -> push-off toe roll -> swing dorsiflexion
      let footPitch;
      if (inStance) {
        const heelContact = (1 - ease(0, .18, stanceFrac)) * -.24;
        const toeOff = ease(.68, 1, stanceFrac) * .36;
        footPitch = heelContact + toeOff;
      } else {
        // Plantarflexed push-off release smoothly curling into dorsiflexed heel prep
        footPitch = lerp(.34, -.22, swingEase) + Math.sin(swing * Math.PI) * .10;
      }
      const targetFootX = footPitch * weight * front - body.rotation.x - hip + knee;
      const targetFootZ = -body.rotation.z - hipRoll;
      leg.foot.rotation.x = damp(leg.foot.rotation.x, targetFootX, dt, legRate);
      leg.foot.rotation.z = damp(leg.foot.rotation.z, targetFootZ, dt, legRate);

      // Natural phase-lagged arm counter-swing with dynamic elbow flexion (bends forward, relaxes back)
      const armPhase = phase * TAU - .24;
      const armSwing = -Math.cos(armPhase) * weight * front;
      const forwardBoost = Math.max(0, armSwing);
      const idleArmDrift = (Math.sin(this.time * 1.35 + index * 1.9) * .032 + breath * .02) * idle;
      const targetArmX = armSwing * lerp(.42, .88, runBlend) + bracing * 1.03 + .055 + idleArmDrift;
      const targetArmY = side * (bracing * -.26 + .05 * idle - forwardBoost * lerp(.14, .26, runBlend));
      const targetArmZ = side * (.115 + breath * .016 + weight * lerp(.035, .09, runBlend) + bracing * .34);
      const targetElbow = .24 + (index === 0 ? .05 : 0) * idle
        + weight * (lerp(.12, .88, runBlend) + forwardBoost * lerp(.36, .46, runBlend))
        + bracing * .29;

      arm.upper.rotation.x = damp(arm.upper.rotation.x, targetArmX, dt, 15);
      arm.upper.rotation.y = damp(arm.upper.rotation.y, targetArmY, dt, 15);
      arm.upper.rotation.z = damp(arm.upper.rotation.z, targetArmZ, dt, 15);
      arm.fore.rotation.x = damp(arm.fore.rotation.x, clamp(targetElbow, .08, 1.82), dt, 15);
    }
  }

  poseRagdollCrash(dt, progress, strength, phase, heightAboveSurface) {
    const { body, torso, head, chaseArms, legs } = this.suit;
    const settling = phase === 'stunned' || progress >= .58;
    const rise = ease(.78, 1, progress);
    const plant = ease(.76, .87, progress) * (1 - ease(.88, 1, progress));
    const ragdollWeight = 1 - rise;
    const airborne = heightAboveSurface > .22 && !settling;

    if (dt > 0 && rise < .98) {
      this.ragdoll.step(dt, airborne, settling);
    }
    const j = this.ragdoll.joints;
    const twitch = settling && rise < .15 ? Math.sin(this.time * 9.5) * .04 * (1 - ease(.58, .78, progress)) : 0;
    const groundY = airborne ? -.38 : -.98;
    const y = lerp(groundY + plant * .42, -.29, rise);
    const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

    body.position.set(this.ragdoll.offsetX * ragdollWeight, y, 0);
    body.rotation.set(
      lerp(rise > .05 ? wrapAngle(j.bodyX.a) : j.bodyX.a, 0, rise) + plant * .46,
      lerp(rise > .05 ? wrapAngle(j.bodyY.a) : j.bodyY.a, 0, rise),
      lerp(rise > .05 ? wrapAngle(j.bodyZ.a) : j.bodyZ.a, 0, rise) - this.crashSide * plant * .24,
    );
    torso.rotation.set(
      j.torsoX.a * ragdollWeight - plant * .26,
      j.torsoY.a * ragdollWeight,
      j.torsoZ.a * ragdollWeight,
    );
    head.rotation.set(
      (j.headX.a + twitch) * ragdollWeight + plant * .55,
      j.headY.a * ragdollWeight,
      j.headZ.a * ragdollWeight,
    );

    const leftArm = chaseArms[0];
    const rightArm = chaseArms[1];
    leftArm.upper.rotation.set(lerp(j.lArmX.a + twitch, .065, rise) + plant * .85, 0, lerp(j.lArmZ.a, -.11, rise));
    leftArm.fore.rotation.x = lerp(j.lForeX.a, .19, rise) + plant * .35;
    rightArm.upper.rotation.set(lerp(j.rArmX.a - twitch, .065, rise) + plant * .85, 0, lerp(j.rArmZ.a, .11, rise));
    rightArm.fore.rotation.x = lerp(j.rForeX.a, .19, rise) + plant * .35;

    const leftLeg = legs[0];
    const rightLeg = legs[1];
    leftLeg.thigh.rotation.set(lerp(j.lThighX.a, 0, rise) + plant * .95, 0, lerp(j.lThighZ.a, 0, rise));
    leftLeg.calf.rotation.x = lerp(j.lCalfX.a, 0, rise) - plant * 1.15;
    leftLeg.foot.rotation.set(lerp(-.22, 0, rise), 0, 0);
    rightLeg.thigh.rotation.set(lerp(j.rThighX.a + twitch * 1.5, 0, rise) + plant * .65, 0, lerp(j.rThighZ.a, 0, rise));
    rightLeg.calf.rotation.x = lerp(j.rCalfX.a, 0, rise) - plant * 1.35;
    rightLeg.foot.rotation.set(lerp(-.18, 0, rise), 0, 0);
  }

  poseSuperheroLanding(progress, strength) {
    const { body, torso, head, chaseArms, legs } = this.suit;
    const slam = ease(0, .09, progress);
    const hold = 1 - ease(.66, 1, progress);
    const crouch = slam * hold;
    const lookUp = ease(.24, .62, progress) * hold;
    const tremor = (1 - ease(0, .22, progress)) * Math.sin(this.time * 48) * .025 * strength;

    body.position.set(0, lerp(-.29, -.76, crouch) + tremor, lerp(0, -.06, crouch));
    body.rotation.set(lerp(0, -.38, crouch), lerp(0, .26, crouch), lerp(0, -.06, crouch));
    torso.rotation.set(lerp(0, -.44, crouch), lerp(0, -.28, crouch), lerp(0, .08, crouch));
    head.rotation.set(lerp(0, .48, crouch) - lookUp * .68, lerp(0, -.18, crouch) + lookUp * .18, 0);

    // Left leg braced forward, right knee dropped down for the iconic three-point crouch.
    const leftLeg = legs[0];
    const rightLeg = legs[1];
    leftLeg.thigh.rotation.set(lerp(0, 1.52, crouch), 0, lerp(0, -.26, crouch));
    leftLeg.calf.rotation.x = lerp(0, -1.78, crouch);
    leftLeg.foot.rotation.set(lerp(0, .45, crouch), 0, 0);

    rightLeg.thigh.rotation.set(lerp(0, -.12, crouch), 0, lerp(0, .18, crouch));
    rightLeg.calf.rotation.x = lerp(0, -1.92, crouch);
    rightLeg.foot.rotation.set(lerp(0, .82, crouch), 0, 0);

    // Right fist slammed onto the ground, left arm swept dramatically back & out.
    const leftArm = chaseArms[0];
    const rightArm = chaseArms[1];
    rightArm.upper.rotation.set(lerp(.065, 1.18, crouch), lerp(0, -.24, crouch), lerp(.11, .28, crouch));
    rightArm.fore.rotation.x = lerp(.19, .24, crouch);

    leftArm.upper.rotation.set(lerp(.065, -1.08, crouch), lerp(0, -.28, crouch), lerp(-.11, -.96, crouch));
    leftArm.fore.rotation.x = lerp(.19, .62, crouch);
  }

  poseCrash(progress, strength, phase) {
    const { body, torso, head, chaseArms, legs } = this.suit;
    const side = this.crashSide;
    const contact = ease(0, .051, progress);
    const rotation = ease(.048, .44, progress);
    const settle = ease(.32, .44, progress);
    const stunned = phase === 'stunned' || (progress >= .44 && progress < .72);
    const recovery = ease(.72, .82, progress);
    const plant = recovery * (1 - ease(.85, .98, progress));
    const rise = ease(.83, 1, progress);
    const limp = contact * (1 - settle);
    const breath = stunned ? Math.sin(this.time * 5.2) * .006 : 0;
    const rebound = Math.sin(rotation * TAU) ** 2 * limp * (.06 + .20 * strength);
    const wall = this.wallContact ? 1 : 0;

    body.position.set(side * (.31 * Math.sin(rotation * Math.PI) * strength + settle * .15 * (1 - rise)),
      lerp(-.43 - contact * .59 + rebound + plant * .38 + breath, -.29, rise), settle * (1 - rise) * .04);
    body.rotation.set(lerp(lerp(wall ? .41 : -.78, -1.45, contact) + rebound * .70 + plant * .53, 0, rise),
      rotation < 1 ? side * TAU * rotation : 0,
      side * (limp * Math.sin(rotation * TAU * 1.23) * .82 + settle * .16 * (1 - rise) - plant * .29));
    torso.rotation.set(-plant * .28, side * plant * .25, -side * plant * .14);
    head.rotation.set(limp * Math.sin(rotation * TAU * 1.3) * .42 - settle * (1 - rise) * .24 + plant * .61,
      side * (settle * .25 * (1 - rise) - plant * .40), side * (limp * Math.sin(rotation * TAU * 1.2) * .35 + settle * .19 * (1 - rise)));

    for (let index = 0; index < 2; index++) {
      const limbSide = index === 0 ? -1 : 1;
      const arm = chaseArms[index];
      const leg = legs[index];
      const loose = Math.sin(rotation * TAU * 1.38 + index * 2.7);
      const kick = Math.sin(rotation * TAU * 1.18 + index * 2.8 + .8);
      const hand = limbSide === side ? 1 : .66;
      const still = settle * (1 - rise);
      arm.upper.rotation.set(limp * (1.42 + loose * .90) + still * (.38 + index * .28) + plant * hand * .92,
        limbSide * (limp * .14 - plant * .22), limbSide * (.11 + limp * (.70 + loose * .25) + still * .20 + plant * .20));
      arm.fore.rotation.x = .18 + limp * (.66 - loose * .38) + still * .28 + plant * hand * .45;
      leg.thigh.rotation.set(limp * (.45 + kick * .69) + still * (.11 + index * .19) + plant * (limbSide === side ? 1.13 : .65),
        0, limbSide * (.04 + limp * (.24 + kick * .11) + still * .09 + plant * .15));
      leg.calf.rotation.x = -limp * (.61 - kick * .43) - still * (.21 + index * .29) - plant * (limbSide === side ? 1.11 : 1.58);
      leg.foot.rotation.set(limp * -.18 + plant * .41, 0, 0);
    }
  }

  poseFirstPerson(dt, { flight, drop, jump, moving, running, bank, turbulence, crashing, crashProgress, speed, verticalSpeed, turnRate, braking, liftInput }) {
    const { fpRig, fpArms } = this.suit;
    const sp = this.flightSprings.channels;
    const traversal = flight || drop;
    const hover = flight ? 1 - ease(14, 96, speed) : 0;
    const streak = flight ? ease(185, 450, speed) : 0;
    const launch = flight ? 1 - ease(.08, 1.35, this.flightAge) : 0;
    const brake = flight ? clamp(sp.brakeLean.x, 0, 1) : 0;
    const bracing = crashing ? 1 - ease(.24, .44, crashProgress) + ease(.73, .84, crashProgress) * (1 - ease(.84, 1, crashProgress)) * .67 : 0;
    const tumble = bracing * Math.sin(crashProgress * 31) * (1 - ease(.27, .43, crashProgress));
    const seesaw = hover * clamp(Math.sin(this.time * 2.55) * .48 + sp.rollSlip.x * .65 - turnRate * .42 - bank * .25, -1.2, 1.2);
    fpRig.rotation.z = damp(fpRig.rotation.z, -bank * (traversal ? .30 : .10) + tumble * .66 + turbulence * Math.sin(this.time * 8.1) * .18 + seesaw * .24, dt, crashing ? 21 : 12);
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const arm = fpArms[index];
      const stride = Math.sin(this.gait + index * Math.PI);
      const flail = turbulence * (Math.sin(this.time * (9.8 + index * 2.7) + index * 2.8) + .34 * Math.sin(this.time * 18.6 + index * 4.2));
      const balance = (hover + launch * .7) * Math.sin(this.time * (3.4 + index * .65) + index * 2.3) * .68 + seesaw * side * .52;
      const catchGround = bracing * (1 + .22 * Math.sin(crashProgress * 37 + index * 2.5)) + brake * .65;
      const lift = moving ? stride * this.walkWeight * (running ? .11 : .052) : Math.sin(this.time * 2.1 + index) * .011;
      const reach = flight ? (this.surge + streak * .65) * (index === 0 ? 1 : .28) * (1 - brake) : 0;
      const z = flight ? -.93 - reach * .16 + hover * .12 + balance * .10 + brake * .14 : -1.02 - flail * .15 + catchGround * .13;
      const frameBottom = (0.2 - z) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const x = side * (drop ? .53 + flail * .12 : flight ? .46 - reach * .11 + hover * .14 + balance * .10 + brake * .12 : .46 + catchGround * .10);
      const y = -frameBottom - (traversal ? .08 : .14) + lift + this.impact * .08 + flail * .08 + catchGround * .12
        + balance * .125 + hover * clamp(-verticalSpeed / 150 + liftInput * .05, -.12, .11) - index * streak * .16 + launch * .06;
      const response = crashing || drop ? 19 : 12;
      arm.upper.position.x = damp(arm.upper.position.x, x, dt, response);
      arm.upper.position.y = damp(arm.upper.position.y, y, dt, response);
      arm.upper.position.z = damp(arm.upper.position.z, z, dt, response);
      arm.upper.rotation.x = damp(arm.upper.rotation.x, traversal ? 1.88 + reach * .24 + flail * .49 + balance * .52 - hover * .28 + brake * .32 : 1.10 - lift * 4 + catchGround * .88, dt, response);
      arm.upper.rotation.z = damp(arm.upper.rotation.z, side * (traversal ? -.43 + flail * .35 + hover * .40 + balance * .32 + brake * .28 : -.54 + catchGround * .14), dt, response);
      arm.fore.rotation.x = damp(arm.fore.rotation.x, clamp(traversal ? .18 - flail * .34 + hover * .58 - balance * .42 + brake * .35 : .95 + lift * 2 - catchGround * .36, .08, 1.8), dt, response);
      arm.fore.rotation.y = damp(arm.fore.rotation.y, side * (flight ? -0.24 : -0.13), dt);
    }
  }

  dispose() {
    this.observer.disconnect();
    this.sound.dispose();
    this.air.dispose();
    this.flyerAir.dispose();
    this.flyerWater.dispose();
    this.suburbFill.dispose();
    this.splatClones.dispose();
    this.skyPortal.dispose();
    this.pilot.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.suit.dispose();
    this.envTarget?.dispose();
    this.pmrem?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
