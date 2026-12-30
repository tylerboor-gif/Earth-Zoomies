import * as THREE from 'three'

// Lamplight on a whole town for the price of one picture seen from above: red is how bright the lamps
// make a spot, green how high its lamps' ground lies, blue how much of the moon or sun the houses leave it.

const SPOT = 1.25

/**
 * box: { x, z, w, d } in metres. lamps: [x, ground, z, brightness, reach]. blocks: { x, z, halfX, halfZ, height, turn }
 * sun: towards the light. Returns { finish(material, { ground }), dispose }.
 */
export function createTownLight({ box, lamps, blocks, sun, top = 200, color = [1, .52, .2] }) {
  const w = Math.round(box.w / SPOT), d = Math.round(box.d / SPOT), glow = new Float32Array(w * d), foot = new Float32Array(w * d), best = new Float32Array(w * d), data = new Uint8Array(w * d * 4)
  const around = (x, z, reach, put) => {
    const u = (x - box.x) / SPOT - .5, v = (z - box.z) / SPOT - .5, r = reach / SPOT
    for (let k = Math.max(0, Math.ceil(v - r)); k <= Math.min(d - 1, v + r); k++) for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(w - 1, u + r); i++) put(k * w + i, (i - u) * SPOT, (k - v) * SPOT)
  }
  for (const [x, y, z, power, reach] of lamps) around(x, z, reach * 1.5, (at, dx, dz) => {
    const q = Math.hypot(dx, dz) / reach, light = power * Math.max(0, 1 - q * q) ** 2 / (1 + q * q * 5)
    glow[at] += light; const near = 2 - q; if (near > best[at]) { best[at] = near; foot[at] = y }
  })
  for (let i = 0; i < w * d; i++) { data[i * 4] = 255 * (1 - Math.exp(-glow[i])); data[i * 4 + 1] = Math.max(0, foot[i] / top * 255); data[i * 4 + 2] = 255; data[i * 4 + 3] = 255 }
  // shadows of the houses: the plan of each, drawn again and again on the way down from its roof
  for (const { x, z, halfX, halfZ, height, turn } of blocks) {
    const c = Math.cos(turn), s = Math.sin(turn), n = 5, throwX = -sun.x / sun.y * height, throwZ = -sun.z / sun.y * height
    for (let j = 1; j <= n; j++) around(x + throwX * j / n, z + throwZ * j / n, Math.hypot(halfX, halfZ), (at, dx, dz) => { if (Math.abs(dx * c - dz * s) <= halfX && Math.abs(dx * s + dz * c) <= halfZ) data[at * 4 + 2] = 40 })
  }
  const map = new THREE.DataTexture(data, w, d); map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.needsUpdate = true
  const uniforms = { townMap: { value: map }, townBox: { value: new THREE.Vector4(box.x, box.z, 1 / box.w, 1 / box.d) }, townColor: { value: new THREE.Color().setRGB(...color) } }
  return {
    /** Adds the lamps to a material. ground: the shadows of the houses fall on it. */
    finish(material, { ground = false, strength = 1 } = {}) {
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey()
      material.customProgramCacheKey = () => `${key}|town${ground}${strength}`
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer); Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D townMap; uniform vec4 townBox; uniform vec3 townColor;')
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            vec3 townAt = cameraPosition - (vec4(vViewPosition, 0.) * viewMatrix).xyz, townN = (vec4(normal, 0.) * viewMatrix).xyz; vec2 townUv = (townAt.xz - townBox.xy) * townBox.zw;
            if (min(townUv.x, townUv.y) > 0. && max(townUv.x, townUv.y) < 1.) {
              // a wall is lit by the lamps in front of it, not by those of the court behind
              vec4 town = texture2D(townMap, townUv + townN.xz * 1.6 * townBox.zw); float up = max(townAt.y - town.g * ${top.toFixed(1)} - 1.8, 0.);
              reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * townColor * -log(max(1. - town.r, .01)) * exp(-up * up * .085) * (.62 + .38 * max(townN.y, 0.)) * step(-.3, townN.y) * ${(9 * strength).toFixed(2)};
            }`)
        if (ground) shader.fragmentShader = shader.fragmentShader.replace('vec3 townAt =', `{ vec2 u = (cameraPosition - (vec4(vViewPosition, 0.) * viewMatrix).xyz).xz; u = (u - townBox.xy) * townBox.zw; if (min(u.x, u.y) > 0. && max(u.x, u.y) < 1.) reflectedLight.directDiffuse *= texture2D(townMap, u).b; }
            vec3 townAt =`)
      }
      return material
    },
    dispose() { map.dispose() },
  }
}
