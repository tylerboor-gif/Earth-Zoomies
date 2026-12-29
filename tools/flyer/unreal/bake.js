// Draws the flyer's shader-painted materials into flat pictures, for engines that
// cannot run src/flyer/look.js. Opened by bake.cjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHair } from '../../../src/flyer/hair.js';
import { dressFlyer } from '../../../src/flyer/look.js';
import { createPants } from '../../../src/flyer/pants.js';

const url = new URL('../../../assets/flyer.glb', import.meta.url).href;
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const { scene } = await new GLTFLoader().loadAsync(url);
const wear = { value: 0 };
const dress = dressFlyer(scene, wear, renderer, createHair(scene).uniforms, createPants(scene).uniforms);
await dress.ready;
scene.updateMatrixWorld(true);

// What each pass writes. Normals are tangent space, green down the picture (Unreal's way round).
const PASSES = {
  color: `vec3 c_ = max(diffuseColor.rgb, 0.0); gl_FragColor = vec4(mix(c_ * 12.92, 1.055 * pow(c_, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c_)), 1.0);`,
  normal: `vec3 n0_ = normalize(vNormal), px_ = dFdx(vBakePlace), py_ = dFdy(vBakePlace);
    vec3 t_ = normalize(px_ - n0_ * dot(px_, n0_)), b_ = py_ - n0_ * dot(py_, n0_); b_ = normalize(b_ - t_ * dot(b_, t_));
    gl_FragColor = vec4(vec3(dot(normal, t_), dot(normal, b_), dot(normal, n0_)) * 0.5 + 0.5, 1.0);`,
  surface: 'gl_FragColor = vec4(BAKE_SHADE, clamp(roughnessFactor, 0.0, 1.0), metalnessFactor, 1.0);',
  alpha: 'gl_FragColor = vec4(vec3(diffuseColor.a), 1.0);',
};

/** @returns base64 of size x size RGBA; the first row is v = 0. Alpha is 0 where the mesh has no cloth. */
window.bake = (name, pass, size, box, attribute) => {
  const mesh = scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
  const source = mesh.material;
  const cloth = Boolean(mesh.geometry.attributes._weave);
  const material = source.clone();
  material.side = THREE.DoubleSide;
  material.transparent = false;
  material.alphaTest = 0;
  material.blending = THREE.NoBlending;
  // The weave repeats in its own texture; here it would only blur.
  const still = { value: new THREE.DataTexture(new Uint8Array([102, 128, 128, 255]), 1, 1) };
  still.value.needsUpdate = true;
  material.customProgramCacheKey = () => `bake-${name}-${pass}`;
  material.onBeforeCompile = shader => {
    source.onBeforeCompile(shader);
    if (shader.uniforms.denimScan) shader.uniforms.denimScan = still;
    shader.uniforms.bakeBox = { value: new THREE.Vector4(...box) };
    const at = shader.vertexShader.lastIndexOf('}');
    shader.vertexShader = `varying vec3 vBakePlace;\nuniform vec4 bakeBox;\n${shader.vertexShader.slice(0, at)}
      vBakePlace = -vViewPosition;
      gl_Position = vec4((${attribute === 'weave' ? '_weave.xy' : 'uv'} - bakeBox.xy) / (bakeBox.zw - bakeBox.xy) * 2.0 - 1.0, 0.0, 1.0);}`;
    shader.fragmentShader = `varying vec3 vBakePlace;\n${shader.fragmentShader}`
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin)
      .replace('#include <opaque_fragment>', PASSES[pass].replace('BAKE_SHADE', cloth ? 'clamp(clothShade, 0.0, 1.0)' : '1.0'))
      .replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '')
      .replaceAll('gl_FrontFacing', 'true');
  };
  const own = new THREE.Scene();
  const draw = mesh.clone();
  draw.material = material;
  draw.frustumCulled = false;
  own.add(draw);
  draw.bind(mesh.skeleton, mesh.bindMatrix);
  const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 0);
  renderer.clear();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1, 3);
  renderer.render(own, camera);
  const pixels = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
  target.dispose();
  material.dispose();
  let text = '';
  for (let i = 0; i < pixels.length; i += 49152) text += btoa(String.fromCharCode(...pixels.subarray(i, i + 49152)));
  return text;
};
window.bakeReady = true;
