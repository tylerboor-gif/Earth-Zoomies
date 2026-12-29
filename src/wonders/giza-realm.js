import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { GIZA, GIZA_RETURN_GATE } from './giza-layout.js'
import { createGizaMonument } from './giza-monument.js'
import { createGizaLandscape, GIZA_SUN } from './giza-landscape.js'
import { PYRAMID_AIR } from './giza-light.js'
import { createSky } from './wonder-sky.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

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
  group.name = 'Giza Return Mirage Portal'
  group.position.set(GIZA_RETURN_GATE.x, GIZA_RETURN_GATE.y, GIZA_RETURN_GATE.z)
  group.rotation.y = Math.PI / 2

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
        vec3 desertSky = mix(vec3(0.08, 0.28, 0.54), vec3(0.98, 0.78, 0.42), horizon);
        vec3 goldRim = mix(vec3(1.0, 0.84, 0.36), vec3(0.32, 0.86, 0.96), shimmer) * (rim * 1.7 + innerGlow);
        gl_FragColor = vec4(desertSky + goldRim, fade * (0.72 + 0.22 * horizon) + rim * 0.28);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const discGeo = new THREE.PlaneGeometry(2 * GIZA_RETURN_GATE.radiusX, 2 * GIZA_RETURN_GATE.radiusY)
  const disc = new THREE.Mesh(discGeo, portalMat)
  disc.renderOrder = 3
  disc.userData.skipGtao = true

  const ringMat = new THREE.MeshStandardMaterial({
    color: '#f7c858',
    metalness: 0.92,
    roughness: 0.20,
    emissive: '#6a4008',
    emissiveIntensity: 0.45,
  })
  const outerGeo = new THREE.TorusGeometry(GIZA_RETURN_GATE.radiusX * 0.98, 0.48, 12, 56)
  const innerGeo = new THREE.TorusGeometry(GIZA_RETURN_GATE.radiusX * 0.90, 0.22, 10, 48)
  const outerRing = new THREE.Mesh(outerGeo, ringMat)
  const innerRing = new THREE.Mesh(innerGeo, ringMat)
  const oval = new THREE.Group() // the rings turn inside it, so they keep to the edge of the gate
  oval.scale.set(1, GIZA_RETURN_GATE.radiusY / GIZA_RETURN_GATE.radiusX, 1)
  oval.add(outerRing, innerRing)
  group.add(disc, oval)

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

export class GizaRealm extends Realm {
  * build(container, quality) {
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
    this.renderer.toneMappingExposure = 1.45
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = true
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', GIZA.name)
    this.container = container

    this.onContextLost = event => {
      event.preventDefault()
      this.contextLost = true
    }
    this.onContextRestored = () => {
      this.contextLost = false
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({
      sun: GIZA_SUN, photo: { name: 'giza', sunU: .5967, sunAltitude: 10 }, gain: 1.9, cover: .42,
      zenith: [.10, .20, .42], horizon: [.74, .60, .47], glow: [1.35, .84, .42], ground: [.42, .31, .20],
    })
    this.scene.add(this.sky.mesh)
    yield
    this.envTarget = this.sky.environment(this.renderer)
    yield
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
    this.scene.environmentIntensity = .62
    // Only seen where the full camera pipeline is off (low quality or no graphics card).
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(.74, .60, .47), .00045)

    this.inverse = Matrix4.inverseTransformation(
      Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(GIZA.lon, GIZA.lat, GIZA.base)),
      new Matrix4(),
    )
    this.vector = new Cartesian3()

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4)
    this.monument = createGizaMonument(this.scene, { quality, maxAnisotropy })
    yield
    this.landscape = createGizaLandscape(this.scene, this.monument.mats, { quality, sky: this.sky })
    yield
    this.exit = createReturnMirage()
    this.scene.add(this.exit.group)

    this.ready = Promise.all([this.monument.ready.then(figures => { if (figures && !this.disposed) this.landscape.settle(figures) }), skyReady])
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: GIZA_SUN, air: [.56, .50, .46], sunAir: [.88, .54, .28], density: .00042, falloff: .010,
      mist: .0016, mistTop: 14, shafts: .15, ao: 4, bloom: .09, clear: .9, grade: { uContrast: .85, uSaturation: 1.16 }, room: PYRAMID_AIR,
    })

    this.pilotState = { x: 340, y: 60, z: 0, vx: 0, vz: 0, speed: 0 }
    this.lastTime = 0

    this.setQuality(quality)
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

  follow(eye, direction, up, fov, time, pixelScale, pilot = null) {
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
    if (pilot) {
      this.pilotState.x = pilot.x
      this.pilotState.y = pilot.y
      this.pilotState.z = pilot.z
      this.pilotState.vx = pilot.vx
      this.pilotState.vz = pilot.vz
      this.pilotState.speed = pilot.speed
    }
    this.step(time, pilot ? this.pilotState : null, dt)
    this.render()
  }

  /** Moves the world on. Eyes take a moment to get used to the dark inside, and to the sun outside. */
  step(time, pilot, dt) {
    this.exit.update(time)
    this.sky.update(time, this.camera)
    this.monument.update(time, this.camera)
    this.landscape.update(time, this.camera, pilot, dt)
    const want = this.monument.indoors(this.camera.position) ? 1.75 : 1.4
    this.renderer.toneMappingExposure += (want - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6)
    this.exit.group.visible = !this.monument.indoors(this.camera.position)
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
    this.monument.dispose()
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
