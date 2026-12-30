import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createPants } from '../src/flyer/pants.js';

const file = readFileSync(new URL('../assets/flyer.glb', import.meta.url));
const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)));

/** His skeleton, with an empty mesh in place of the drawn cloth. */
function flyer() {
  const nodes = gltf.nodes.map(({ name, translation, rotation, scale, extras }) => {
    const node = /^(Flyer|root|[a-z]+(_|$))/.test(name) ? new THREE.Bone() : new THREE.Object3D();
    node.name = name.replaceAll('.', '');
    if (translation) node.position.fromArray(translation);
    if (rotation) node.quaternion.fromArray(rotation);
    if (scale) node.scale.fromArray(scale);
    node.userData = extras ?? {};
    return node;
  });
  gltf.nodes.forEach((node, index) => node.children?.forEach(child => nodes[index].add(nodes[child])));
  const skin = new THREE.Group();
  gltf.scenes[0].nodes.forEach(index => skin.add(nodes[index]));
  skin.updateMatrixWorld(true);
  const { skin: which } = gltf.nodes.find(node => node.name === 'Flyer.pants');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  mesh.name = 'Flyerpants';
  skin.getObjectByName('Flyerpants').removeFromParent();
  mesh.bind(new THREE.Skeleton(gltf.skins[which].joints.map(index => nodes[index])), new THREE.Matrix4());
  skin.add(mesh);
  return skin;
}

function run(fps, seconds, wind, swing) {
  const skin = flyer(), pants = createPants(skin);
  const legs = ['l', 'r'].map(side => skin.getObjectByName(`thigh_${side}`)), standing = legs.map(leg => leg.quaternion.clone());
  const turn = new THREE.Quaternion(), across = new THREE.Vector3(1, 0, 0);
  const cloth = pants.uniforms.pantsCage.value.image.data;
  let before;
  for (let frame = 1; frame <= Math.round(seconds * fps); frame++) {
    const time = frame / fps;
    before = cloth.slice();
    legs.forEach((leg, index) => leg.quaternion.copy(standing[index]).premultiply(turn.setFromAxisAngle(across, (index ? -1 : 1) * swing * Math.sin(time * 9))));
    skin.updateMatrixWorld(true);
    pants.update(1 / fps, time, wind, 1);
  }
  return { cloth, moved: Math.max(...cloth.map((value, index) => Math.abs(value - before[index]))) };
}

test('the harem pants settle when he stands still', () => {
  assert.ok(run(60, 4, new THREE.Vector3(), 0).moved < .001);
});

test('the harem pants keep their shape however fast the frames come', () => {
  const usual = run(60, 4, new THREE.Vector3(0, 0, 14), .7).cloth;
  for (const fps of [30, 144]) {
    const { cloth } = run(fps, 4, new THREE.Vector3(0, 0, 14), .7);
    const off = cloth.reduce((sum, value, index) => sum + Math.abs(value - usual[index]), 0) / cloth.length;
    assert.ok(off < .02, `${fps} frames a second: ${off} m apart`);
  }
});
