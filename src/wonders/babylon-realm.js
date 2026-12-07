import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { BABYLON, RETURN_GATE } from './babylon-layout.js'
import { createBabylonGarden } from './babylon-garden.js'
import { createBabylonLandscape } from './babylon-landscape.js'

function returnMirage() {
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } }, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    vertexShader: `varying vec2 uv0;
void main() { uv0 = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float time; varying vec2 uv0;
void main() {
  vec2 p = uv0 * 2.0 - 1.0;
  float r = length(p);
  float shimmer = sin(atan(p.y, p.x) * 22.0 - time * 1.6) * .5 + .5;
  float rim = exp(-pow((r - .92) * (33.0 + shimmer * 4.0), 2.0));
  float fade = 1.0 - smoothstep(.91, 1.0, r);
  float cloud = sin(p.x * 12.0 + p.y * 15.0 + sin(p.x * 9.0 - time * .32) * .95);
  float horizon = exp(-pow((p.y + .2 + .026 * cloud) * 5.8, 2.0));
  vec3 sky = mix(vec3(.025, .20, .33), vec3(.24, .76, .88), horizon);
  vec3 light = vec3(.79, .93, .84) * rim * (1.5 + .35 * shimmer);
  gl_FragColor = vec4(sky + light, fade * (.76 + .19 * horizon) + rim * .23);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * RETURN_GATE.radiusX, 2 * RETURN_GATE.radiusY), material)
  mesh.position.set(RETURN_GATE.x, RETURN_GATE.y, RETURN_GATE.z)
  return mesh
}

export class BabylonRealm {
  constructor(container, quality) {
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(44, 1, .12, 2700)
    this.look = new THREE.Vector3()
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.08
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', BABYLON.name)
    this.container = container
    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(
      Cartesian3.fromDegrees(BABYLON.lon, BABYLON.lat, BABYLON.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.garden = createBabylonGarden(this.scene, { quality })
    this.landscape = createBabylonLandscape(this.scene, { quality })
    this.exit = returnMirage()
    this.scene.add(this.exit)
    this.setQuality(quality)
    container.append(this.canvas)
  }

  setQuality(quality) {
    this.quality = quality
    this.renderer.shadowMap.enabled = quality !== 'low'
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled
  }

  follow(eye, direction, up, fov, time, pixelScale) {
    const matrix = this.inverse
    const output = this.vector
    Matrix4.multiplyByPoint(matrix, eye, output)
    this.camera.position.set(output.x, output.z, -output.y)
    Matrix4.multiplyByPointAsVector(matrix, direction, output)
    this.look.set(output.x, output.z, -output.y).add(this.camera.position)
    Matrix4.multiplyByPointAsVector(matrix, up, output)
    this.camera.up.set(output.x, output.z, -output.y)
    this.camera.lookAt(this.look)
    this.camera.fov = fov
    const ratio = Math.min(1.5, globalThis.devicePixelRatio || 1) * pixelScale
    const { clientWidth: width, clientHeight: height } = this.container
    if (width > 0 && height > 0 && (width !== this.width || height !== this.height || ratio !== this.ratio)) {
      this.width = width
      this.height = height
      this.ratio = ratio
      this.camera.aspect = width / height
      this.renderer.setPixelRatio(ratio)
      this.renderer.setSize(width, height, false)
    }
    this.camera.updateProjectionMatrix()
    this.exit.material.uniforms.time.value = time
    this.garden.update(time, this.camera)
    this.landscape.update(time, this.camera)
    this.render()
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.garden.dispose()
    this.landscape.dispose()
    this.exit.geometry.dispose()
    this.exit.material.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
