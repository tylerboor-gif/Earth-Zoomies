import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { BABYLON, RETURN_GATE } from './babylon-layout.js'
import { createBabylonGarden } from './babylon-garden.js'
import { createBabylonLandscape, BABYLON_SUN } from './babylon-landscape.js'
import { createSky } from './wonder-sky.js'
import { WonderPipeline } from './wonder-pipeline.js'

function detectSoftwareGl() {
  try {
    const probe = document.createElement('canvas')
    const gl = probe.getContext('webgl2') || probe.getContext('webgl')
    if (!gl) return false
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : ''
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer)
  } catch {
    return false
  }
}

function createReturnMirage() {
  const group = new THREE.Group()
  group.name = 'Return Mirage Portal'
  group.position.set(RETURN_GATE.x, RETURN_GATE.y, RETURN_GATE.z)

  const portalMaterial = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: `
      varying vec2 uv0;
      void main() {
        uv0 = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 uv0;
      void main() {
        vec2 p = uv0 * 2.0 - 1.0;
        float r = length(p);
        float angle = atan(p.y, p.x);
        float shimmer = sin(angle * 18.0 - time * 2.2) * 0.5 + 0.5;
        float rim = exp(-pow((r - 0.90) * (28.0 + shimmer * 5.0), 2.0));
        float innerGlow = exp(-pow((r - 0.78) * 14.0, 2.0)) * 0.45;
        float fade = 1.0 - smoothstep(0.90, 1.0, r);
        float ripple = sin(p.x * 11.0 + p.y * 14.0 + sin(p.x * 8.0 - time * 0.45) * 1.1);
        float horizon = exp(-pow((p.y + 0.16 + 0.03 * ripple) * 5.2, 2.0));
        vec3 deepSky = mix(vec3(0.03, 0.22, 0.42), vec3(0.24, 0.78, 0.90), horizon);
        vec3 goldRim = mix(vec3(0.55, 0.94, 0.90), vec3(1.0, 0.84, 0.46), shimmer) * (rim * 1.7 + innerGlow);
        gl_FragColor = vec4(deepSky + goldRim, fade * (0.72 + 0.22 * horizon) + rim * 0.28);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const discGeo = new THREE.PlaneGeometry(2 * RETURN_GATE.radiusX, 2 * RETURN_GATE.radiusY)
  const disc = new THREE.Mesh(discGeo, portalMaterial)
  disc.renderOrder = 3
  disc.userData.skipGtao = true

  const ringMat = new THREE.MeshStandardMaterial({
    color: '#f2c15a',
    metalness: 0.9,
    roughness: 0.22,
    emissive: '#59370b',
    emissiveIntensity: 0.35,
  })
  const outerRingGeo = new THREE.TorusGeometry(RETURN_GATE.radiusX * 0.98, 0.42, 12, 56)
  const innerRingGeo = new THREE.TorusGeometry(RETURN_GATE.radiusX * 0.90, 0.20, 10, 48)
  const outerRing = new THREE.Mesh(outerRingGeo, ringMat)
  const innerRing = new THREE.Mesh(innerRingGeo, ringMat)
  outerRing.scale.set(1, RETURN_GATE.radiusY / RETURN_GATE.radiusX, 1)
  innerRing.scale.set(1, RETURN_GATE.radiusY / RETURN_GATE.radiusX, 1)

  group.add(disc, outerRing, innerRing)

  return {
    group,
    update(time) {
      portalMaterial.uniforms.time.value = time
      outerRing.rotation.z = time * 0.14
      innerRing.rotation.z = -time * 0.24
    },
    dispose() {
      discGeo.dispose()
      portalMaterial.dispose()
      outerRingGeo.dispose()
      innerRingGeo.dispose()
      ringMat.dispose()
      group.removeFromParent()
    },
  }
}

export class BabylonRealm {
  constructor(container, quality) {
    this.isSoftwareGl = detectSoftwareGl()
    this.contextLost = false
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(44, 1, 0.18, 4200)
    this.look = new THREE.Vector3()
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.AgXToneMapping
    this.renderer.toneMappingExposure = 1.3
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = true
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', BABYLON.name)
    this.container = container

    this.onContextLost = event => {
      event.preventDefault()
      this.contextLost = true
    }
    this.onContextRestored = () => {
      this.contextLost = false
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({
      sun: BABYLON_SUN, photo: { name: 'babylon', sunU: 0.5996, sunAltitude: 37.9 }, gain: 2.1, cover: .42,
      zenith: [.08, .21, .50], horizon: [.70, .72, .74], glow: [1.3, 1, .66], ground: [.36, .30, .22],
    })
    this.scene.add(this.sky.mesh)
    this.envTarget = this.sky.environment(this.renderer)
    this.scene.environment = this.envTarget.texture
    this.disposed = false
    const skyReady = this.sky.ready.then(loaded => {
      // Relight everything from the photographed sky once it has arrived.
      if (!loaded || this.disposed || this.contextLost) return
      const drawn = this.envTarget
      this.envTarget = this.sky.environment(this.renderer)
      this.scene.environment = this.envTarget.texture
      drawn.dispose()
    })
    this.scene.environmentIntensity = .8
    // Only seen where the full camera pipeline is off (low quality or no graphics card).
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(.70, .67, .63), .00045)

    this.inverse = Matrix4.inverseTransformation(
      Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(BABYLON.lon, BABYLON.lat, BABYLON.base)),
      new Matrix4(),
    )
    this.vector = new Cartesian3()

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4)
    this.garden = createBabylonGarden(this.scene, { quality, maxAnisotropy })
    this.landscape = createBabylonLandscape(this.scene, { quality, mats: this.garden.mats })
    this.exit = createReturnMirage()
    this.scene.add(this.exit.group)

    this.ready = skyReady
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: BABYLON_SUN, air: [.46, .53, .60], sunAir: [1.3, 1, .68], density: .0007, falloff: .012,
      mist: .0018, mistTop: 18, shafts: .3, ao: 3.5, bloom: .14, grade: { uContrast: 1, uSaturation: 1.2 },
    })

    this.lastTime = 0

    this.setQuality(quality)
    container.append(this.canvas)
  }

  setQuality(quality) {
    this.quality = quality
    const low = quality === 'low' || quality === 0
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && !low
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled
    this.pipelineOn = Boolean(this.pipeline) && !low
    this.pipeline?.setQuality(quality)
    if (this.scene.fog) this.scene.fog.density = this.pipelineOn ? 0 : .00045
  }

  follow(eye, direction, up, fov, time, pixelScale) {
    if (this.contextLost) return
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
    const maxDpr = this.isSoftwareGl ? 1 : 1.75
    const ratio = Math.min(maxDpr, globalThis.devicePixelRatio || 1) * pixelScale
    const { clientWidth: width, clientHeight: height } = this.container
    if (width > 0 && height > 0 && (width !== this.width || height !== this.height || ratio !== this.ratio)) {
      this.width = width
      this.height = height
      this.ratio = ratio
      this.camera.aspect = width / height
      this.renderer.setPixelRatio(ratio)
      this.renderer.setSize(width, height, false)
      this.pipeline?.setPixelRatio(ratio)
      this.pipeline?.setSize(width, height)
    }
    this.camera.updateProjectionMatrix()
    const dt = Math.min(0.1, Math.max(0.001, time - this.lastTime))
    this.lastTime = time
    this.exit.update(time)
    this.sky.update(time, this.camera)
    this.garden.update(time)
    this.landscape.update(time, this.camera, dt)
    this.render()
  }

  render() {
    if (this.contextLost) return
    if (this.pipelineOn) this.pipeline.render(this.lastTime)
    else this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false)
    this.landscape.dispose()
    this.garden.dispose()
    this.exit.dispose()
    this.pipeline?.dispose()
    this.sky.dispose()
    if (this.scene.environment === this.envTarget?.texture) this.scene.environment = null
    this.envTarget?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
