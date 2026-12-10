import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { RHODES, RHODES_RETURN_GATE } from './rhodes-layout.js'
import { createColossusMonument } from './rhodes-colossus.js'
import { createRhodesHarbor } from './rhodes-harbor.js'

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

// Custom procedural Aegean Golden-Hour Sky + Sun + Sea IBL Environment Map!
// Makes Helios's bronze statue & golden crown reflect real sunlit Aegean sky & ocean instead of dim grey studio walls!
function createAegeanEnvTexture(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const skyGeo = new THREE.SphereGeometry(20, 32, 16)
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        vec3 sunDir = normalize(vec3(-0.74, 0.27, -0.61));
        float y = vDir.y;
        float towardSun = max(dot(vDir, sunDir), 0.0);
        vec3 zenith = vec3(0.14, 0.34, 0.68);
        vec3 horizon = vec3(0.92, 0.74, 0.56);
        vec3 seaBounce = vec3(0.12, 0.34, 0.42);
        vec3 col = y >= 0.0
          ? mix(horizon, zenith, smoothstep(0.0, 0.72, y))
          : mix(horizon * 0.75, seaBounce, smoothstep(0.0, -0.45, y));
        // Intense warm Mediterranean sun disk & golden corona for rich bronze speculars
        col += vec3(1.8, 1.15, 0.52) * pow(towardSun, 12.0);
        col += vec3(6.5, 4.4, 2.0) * pow(towardSun, 96.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const envMesh = new THREE.Mesh(skyGeo, skyMat)
  envScene.add(envMesh)
  const target = pmrem.fromScene(envScene, 0.03)
  skyGeo.dispose()
  skyMat.dispose()
  pmrem.dispose()
  return target
}

function createReturnMirage() {
  const group = new THREE.Group()
  group.name = 'Rhodes Return Mirage Portal'
  group.position.set(RHODES_RETURN_GATE.x, RHODES_RETURN_GATE.y, RHODES_RETURN_GATE.z)

  const portalMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float angle = atan(p.y, p.x);
        float shimmer = sin(angle * 16.0 - time * 2.4) * 0.5 + 0.5;
        float rim = exp(-pow((r - 0.90) * (26.0 + shimmer * 5.0), 2.0));
        float innerGlow = exp(-pow((r - 0.78) * 14.0, 2.0)) * 0.45;
        float fade = 1.0 - smoothstep(0.90, 1.0, r);
        float ripple = sin(p.x * 11.0 + p.y * 14.0 + sin(p.x * 8.0 - time * 0.5) * 1.1);
        float horizon = exp(-pow((p.y + 0.14 + 0.03 * ripple) * 5.2, 2.0));
        vec3 aegean = mix(vec3(0.03, 0.24, 0.48), vec3(0.28, 0.80, 0.96), horizon);
        vec3 goldRim = mix(vec3(0.32, 0.88, 1.0), vec3(1.0, 0.84, 0.44), shimmer) * (rim * 1.7 + innerGlow);
        gl_FragColor = vec4(aegean + goldRim, fade * (0.72 + 0.22 * horizon) + rim * 0.28);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const discGeo = new THREE.PlaneGeometry(2 * RHODES_RETURN_GATE.radiusX, 2 * RHODES_RETURN_GATE.radiusY)
  const disc = new THREE.Mesh(discGeo, portalMat)
  disc.renderOrder = 3

  const ringMat = new THREE.MeshStandardMaterial({
    color: '#f7c858',
    metalness: 0.92,
    roughness: 0.20,
    emissive: '#5c3808',
    emissiveIntensity: 0.45,
  })
  const outerGeo = new THREE.TorusGeometry(RHODES_RETURN_GATE.radiusX * 0.98, 0.48, 12, 56)
  const innerGeo = new THREE.TorusGeometry(RHODES_RETURN_GATE.radiusX * 0.90, 0.22, 10, 48)
  const outerRing = new THREE.Mesh(outerGeo, ringMat)
  const innerRing = new THREE.Mesh(innerGeo, ringMat)
  outerRing.scale.set(1, RHODES_RETURN_GATE.radiusY / RHODES_RETURN_GATE.radiusX, 1)
  innerRing.scale.set(1, RHODES_RETURN_GATE.radiusY / RHODES_RETURN_GATE.radiusX, 1)
  group.add(disc, outerRing, innerRing)

  return {
    group,
    update(time) {
      portalMat.uniforms.time.value = time
      outerRing.rotation.z = time * 0.16
      innerRing.rotation.z = -time * 0.26
    },
    dispose() {
      discGeo.dispose()
      portalMat.dispose()
      outerGeo.dispose()
      innerGeo.dispose()
      ringMat.dispose()
      group.removeFromParent()
    },
  }
}

export class RhodesRealm {
  constructor(container, quality) {
    this.isSoftwareGl = detectSoftwareGl()
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(44, 1, 0.14, 3800)
    this.look = new THREE.Vector3()
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.04
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = true
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', RHODES.name)
    this.container = container

    // Custom Mediterranean golden-hour sky & sea IBL environment map
    this.envTarget = createAegeanEnvTexture(this.renderer)
    this.scene.environment = this.envTarget.texture
    this.scene.environmentIntensity = 0.68

    this.inverse = Matrix4.inverseTransformation(
      Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(RHODES.lon, RHODES.lat, RHODES.base)),
      new Matrix4(),
    )
    this.vector = new Cartesian3()

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4)
    this.monument = createColossusMonument(this.scene, { quality, maxAnisotropy })
    this.harbor = createRhodesHarbor(this.scene, this.monument.mats, { quality })
    this.exit = createReturnMirage()
    this.scene.add(this.exit.group)

    // Subtle cinematic bloom on GPU (skipped cleanly on software WebGL for smooth performance)
    this.composer = null
    this.bloomPass = null
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer)
      this.composer.addPass(new RenderPass(this.scene, this.camera))
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.19, 0.52, 0.99)
      this.composer.addPass(this.bloomPass)
      this.composer.addPass(new OutputPass())
    }

    this.pilotState = { x: 0, y: 80, z: -120, vx: 0, vz: 0, speed: 0 }
    this.lastTime = 0

    this.setQuality(quality)
    container.append(this.canvas)
  }

  setQuality(quality) {
    this.quality = quality
    const low = quality === 'low' || quality === 0
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && !low
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled
    if (this.bloomPass) this.bloomPass.enabled = !low
  }

  follow(eye, direction, up, fov, time, pixelScale, pilot = null) {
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
      if (this.composer) {
        this.composer.setPixelRatio(ratio)
        this.composer.setSize(width, height)
        if (this.bloomPass) this.bloomPass.resolution.set(width, height)
      }
    }
    this.camera.updateProjectionMatrix()
    const dt = Math.min(0.1, Math.max(0.001, time - this.lastTime))
    this.lastTime = time
    if (pilot) {
      this.pilotState.x = pilot.x
      this.pilotState.y = pilot.y
      this.pilotState.z = pilot.z
      this.pilotState.vx = pilot.vx
      this.pilotState.vz = pilot.vz
      this.pilotState.speed = pilot.speed
    }
    this.exit.update(time)
    this.monument.update(time)
    this.harbor.update(time, this.camera, pilot ? this.pilotState : null, dt)
    this.render()
  }

  render() {
    if (this.composer && this.bloomPass?.enabled) {
      this.composer.render()
    } else {
      this.renderer.render(this.scene, this.camera)
    }
  }

  dispose() {
    this.harbor.dispose()
    this.monument.dispose()
    this.exit.dispose()
    this.composer?.dispose()
    if (this.scene.environment === this.envTarget?.texture) this.scene.environment = null
    this.envTarget?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
