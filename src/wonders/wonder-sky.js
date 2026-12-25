import * as THREE from 'three'
import { STONE_NOISE } from './stone.js'

// Shared daylight sky: graded air, a real-looking sun glow and lit cumulus, plus the
// matching image-based light for every surface underneath it.
const FRAGMENT = `
  uniform vec3 uSun, uZenith, uHorizon, uGlow, uGround;
  uniform float uClock, uCover, uGain, uTurn;
  uniform sampler2D uPhoto; uniform bool uHasPhoto; uniform vec2 uLift;
  varying vec3 vRay;
  ${STONE_NOISE}
  float cloud(vec2 p) {
    float base = sFbm(p), billow = 1. - abs(sNoise(p * 2.9 + 4.) * 2. - 1.);
    float fine = sFbm(p * 5.3 + 1.7);
    return base * .74 + billow * .17 + fine * .17;
  }
  void main() {
    vec3 r = normalize(vRay);
    float y = r.y, s = max(dot(r, uSun), 0.);
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-.02, .75, y), .55));
    col = mix(col, uGlow, .55 * pow(s, 3.) * exp(-max(y, 0.) * 2.2));
    col += uGlow * (.55 * pow(s, 10.) + 1.4 * pow(s, 90.) + 5. * pow(s, 900.));
    if (uHasPhoto) {
      // The photograph holds the upper half only; bend it so its sun sits exactly on ours.
      float rise = asin(clamp(y, 0., 1.)) * .63661977;
      rise = rise < uLift.x ? rise * uLift.y / uLift.x : uLift.y + (rise - uLift.x) * (1. - uLift.y) / (1. - uLift.x);
      vec2 uv = vec2(atan(r.z, r.x) * .15915494 + .5 + uTurn, rise);
      vec2 dx = dFdx(uv), dy = dFdy(uv); dx.x -= round(dx.x); dy.x -= round(dy.x);
      vec3 photo = textureGrad(uPhoto, uv, dx, dy).rgb * uGain;
      col = mix(col, photo, smoothstep(-.005, .15, y));
    } else if (y > .005) {
      vec2 p = r.xz / (y + .17) * 1.15 + vec2(uClock * .004, uClock * .0015);
      float d = cloud(p), a = smoothstep(1. - uCover, 1.16 - uCover, d);
      float lit = clamp((d - cloud(p + normalize(uSun.xz) * .11)) * 3.6 + .56, 0., 1.);
      vec3 shade = mix(uZenith * 1.25 + .16, uHorizon * .9, .5);
      vec3 white = mix(vec3(1.02, 1., .97), uGlow, .42) * 1.25;
      vec3 c = mix(shade, white, lit * (1. - .35 * smoothstep(.5, 1., a)));
      c += uGlow * pow(s, 6.) * (1. - a) * 1.5;
      col = mix(col, c, a * smoothstep(.015, .16, y) * .94);
    }
    /*EXTRA*/
    if (y < 0.) col = mix(uHorizon, uGround, smoothstep(0., -.25, y));
    gl_FragColor = vec4(col, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

export function createSky({ sun, zenith, horizon, glow, ground, cover = .45, photo = null, extra = '', gain = 1.1, radius = 3400 }) {
  // extra: GLSL that may repaint `col` along the ray `r` (height `y`), for weather.
  // photo: { name, sunU, sunAltitude } of a baked sky in public/world/wonders/sky.
  const sunU = Math.atan2(sun.z, sun.x) / (2 * Math.PI) + .5
  const uniforms = {
    uSun: { value: sun }, uZenith: { value: new THREE.Color(...zenith) }, uHorizon: { value: new THREE.Color(...horizon) },
    uGlow: { value: new THREE.Color(...glow) }, uGround: { value: new THREE.Color(...ground) }, uClock: { value: 0 },
    uCover: { value: cover }, uPhoto: { value: null }, uHasPhoto: { value: false }, uGain: { value: gain }, uTurn: { value: photo ? photo.sunU - sunU : 0 },
    uLift: { value: new THREE.Vector2(Math.asin(sun.y) / Math.PI * 2, (photo?.sunAltitude ?? 45) / 90) },
  }
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false, fragmentShader: FRAGMENT.replace('/*EXTRA*/', extra),
    vertexShader: `varying vec3 vRay; void main() { vRay = position; vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = vec4(c.xy, c.w * .9999999, c.w); }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -100
  let disposed = false
  const ready = photo ? new THREE.TextureLoader().loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/sky/${photo.name}.jpg`).then(texture => {
    if (disposed) { texture.dispose(); return false }
    texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = THREE.RepeatWrapping; texture.anisotropy = 4
    uniforms.uPhoto.value = texture; uniforms.uHasPhoto.value = true
    return true
  }).catch(() => false) : Promise.resolve(false)
  return {
    mesh, uniforms, ready,
    environment(renderer) {
      const pmrem = new THREE.PMREMGenerator(renderer), scene = new THREE.Scene()
      const tone = renderer.toneMapping
      renderer.toneMapping = THREE.NoToneMapping
      const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), material)
      scene.add(dome)
      const target = pmrem.fromScene(scene, .02)
      renderer.toneMapping = tone
      dome.geometry.dispose(); pmrem.dispose()
      return target
    },
    update(time, camera) { uniforms.uClock.value = time; if (camera) mesh.position.copy(camera.position) },
    dispose() { disposed = true; mesh.geometry.dispose(); material.dispose(); uniforms.uPhoto.value?.dispose(); mesh.removeFromParent() },
  }
}
