import * as THREE from 'three'

/** Sunlight whose shadow map follows the viewer, snapped to whole texels so shadows never crawl. */
export function createSunLight(direction, { color = [1, .84, .62], intensity = 5, resolution = 2048, near = 120, far = 270, reach = .72 } = {}) {
  const light = new THREE.DirectionalLight(new THREE.Color().setRGB(...color), intensity)
  light.castShadow = true
  light.shadow.mapSize.set(resolution, resolution)
  let span = near
  const camera = light.shadow.camera
  const fit = () => { Object.assign(camera, { left: -span, right: span, bottom: -span, top: span, near: 20, far: 1100 }); camera.updateProjectionMatrix() }
  fit()
  light.shadow.normalBias = .12
  light.shadow.bias = -.0002
  light.shadow.radius = 1.6
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize()
  const up = new THREE.Vector3().crossVectors(direction, right).normalize()
  const focus = new THREE.Vector3(), ahead = new THREE.Vector3()
  return {
    light,
    update(viewer, dt) {
      const want = THREE.MathUtils.lerp(near, far, THREE.MathUtils.smoothstep(viewer.position.y, 25, 150))
      if (Math.abs(want - span) > 4) { span = THREE.MathUtils.lerp(span, want, Math.min(1, dt * 3)); fit() }
      viewer.getWorldDirection(ahead).setY(0)
      if (ahead.lengthSq() > 1e-4) ahead.normalize()
      focus.copy(viewer.position).addScaledVector(ahead, span * reach).setY(Math.min(viewer.position.y * .3, 45))
      const texel = span * 2 / resolution
      const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel
      light.target.position.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(direction, focus.dot(direction))
      light.position.copy(light.target.position).addScaledVector(direction, 520)
      light.target.updateMatrixWorld()
    },
  }
}
