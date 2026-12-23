import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { GIZA, GIZA_RETURN_GATE } from './giza-layout.js'
import { createGizaMonument } from './giza-monument.js'
import { createGizaLandscape, GIZA_SUN } from './giza-landscape.js'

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

// Custom Saharan Golden-Hour Sky & Desert Sand PMREM IBL Environment Map synced to GIZA_SUN!
function createSaharanEnvTexture(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const skyGeo = new THREE.SphereGeometry(20, 32, 16)
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uSun: { value: GIZA_SUN } },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uSun;
      varying vec3 vDir;
      void main() {
        vec3 sunDir = normalize(uSun);
        float y = vDir.y;
        float towardSun = max(dot(vDir, sunDir), 0.0);
        vec3 zenith = vec3(0.11, 0.30, 0.64);
        vec3 horizon = vec3(0.92, 0.72, 0.48);
        vec3 sandBounce = vec3(0.56, 0.39, 0.21);
        vec3 col = y >= 0.0
          ? mix(horizon, zenith, smoothstep(0.0, 0.72, y))
          : mix(horizon * 0.74, sandBounce, smoothstep(0.0, -0.45, y));
        col += vec3(1.85, 1.15, 0.48) * pow(towardSun, 12.0);
        col += vec3(6.6, 4.4, 2.1) * pow(towardSun, 92.0);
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

// Subtle Filmic Saharan Split-Tone Color Grade & Delicate Optical Vignette (runs cleanly after ACES OutputPass)
const SaharanGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Gentle cinematic contrast lift & warm-highlight / cool-shadow split-tone
      vec3 shadowTint = vec3(0.95, 0.98, 1.05);
      vec3 highTint = vec3(1.03, 1.00, 0.95);
      col *= mix(shadowTint, highTint, smoothstep(0.12, 0.78, luma));
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.14);

      // Subtle natural saturation lift so sunlit limestone, desert gold & cobalt Nile sing
      float g = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(g), col, 1.07);

      // Delicate optical lens edge framing (never muddy!)
      vec2 p = vUv * 2.0 - 1.0;
      float vig = 1.0 - smoothstep(0.75, 1.55, length(p)) * 0.18;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
    }
  `,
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
  outerRing.scale.set(1, GIZA_RETURN_GATE.radiusY / GIZA_RETURN_GATE.radiusX, 1)
  innerRing.scale.set(1, GIZA_RETURN_GATE.radiusY / GIZA_RETURN_GATE.radiusX, 1)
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

export class GizaRealm {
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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.00
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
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
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.envTarget = createSaharanEnvTexture(this.renderer)
    this.scene.environment = this.envTarget.texture
    // Restrained IBL intensity so deep raking shadows & GTAO crevices stay rich and dimensional!
    this.scene.environmentIntensity = 0.46

    this.inverse = Matrix4.inverseTransformation(
      Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(GIZA.lon, GIZA.lat, GIZA.base)),
      new Matrix4(),
    )
    this.vector = new Cartesian3()

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4)
    this.monument = createGizaMonument(this.scene, { quality, maxAnisotropy })
    this.landscape = createGizaLandscape(this.scene, this.monument.mats, { quality })
    this.exit = createReturnMirage()
    this.scene.add(this.exit.group)

    this.composer = null
    this.gtaoPass = null
    this.bloomPass = null
    this.gradePass = null
    this.smaaPass = null
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer)
      this.composer.addPass(new RenderPass(this.scene, this.camera))

      // Ground-Truth Ambient Occlusion for rich crevice & contact shadows around Sphinx, columns, boulders & stairs!
      const gtaoPass = new GTAOPass(this.scene, this.camera, 1280, 720)
      gtaoPass.output = GTAOPass.OUTPUT.Default
      gtaoPass.blendIntensity = 0.78
      gtaoPass.updateGtaoMaterial({
        radius: 1.75,
        distanceExponent: 1.7,
        thickness: 2.4,
        distanceFallOff: 0.9,
        scale: 1.0,
        samples: quality === 'high' ? 16 : 12,
      })
      gtaoPass.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2.2,
        normalPhi: 3.2,
        radius: 6,
        radiusExponent: 2,
        rings: 2,
        samples: 12,
      })
      // Hide sky dome, flames, dust motes & portal disc during GTAO depth/normal capture so they never cause AO halos!
      const origOverrideVis = gtaoPass._overrideVisibility.bind(gtaoPass)
      gtaoPass._overrideVisibility = () => {
        origOverrideVis()
        this.scene.traverse(obj => {
          if (obj.visible && obj.userData?.skipGtao) {
            obj.visible = false
            gtaoPass._visibilityCache.push(obj)
          }
        })
      }
      this.gtaoPass = gtaoPass
      this.composer.addPass(gtaoPass)

      // Tight HDR Bloom strictly for electrum gold capstones, roaring embers & blinding Nile solar sparkle
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.16, 0.48, 1.04)
      this.composer.addPass(this.bloomPass)

      // SMAA operates in linear space before OutputPass per Three.js r187 spec
      this.smaaPass = new SMAAPass()
      this.composer.addPass(this.smaaPass)

      this.composer.addPass(new OutputPass())

      this.gradePass = new ShaderPass(SaharanGradeShader)
      this.composer.addPass(this.gradePass)
    }

    this.pilotState = { x: 340, y: 60, z: 0, vx: 0, vz: 0, speed: 0 }
    this.lastTime = 0

    this.setQuality(quality)
    container.append(this.canvas)
  }

  setQuality(quality) {
    this.quality = quality
    const low = quality === 'low' || quality === 0
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && !low
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled
    if (this.gtaoPass) this.gtaoPass.enabled = !low
    if (this.bloomPass) this.bloomPass.enabled = !low
    if (this.gradePass) this.gradePass.enabled = !low
    if (this.smaaPass) this.smaaPass.enabled = !low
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
    this.landscape.update(time, this.camera, pilot ? this.pilotState : null, dt)
    this.render()
  }

  render() {
    if (this.contextLost) return
    if (this.composer && this.bloomPass?.enabled) {
      if (this.gtaoPass?.enabled) {
        // Keep GTAO projection matrices synced whenever flight speed dynamically widens FOV!
        this.gtaoPass.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix)
        this.gtaoPass.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse)
        this.gtaoPass.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse)
      }
      this.composer.render()
    } else {
      this.renderer.render(this.scene, this.camera)
    }
  }

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false)
    this.landscape.dispose()
    this.monument.dispose()
    this.exit.dispose()
    this.gtaoPass?.dispose()
    this.bloomPass?.dispose()
    this.composer?.dispose()
    if (this.scene.environment === this.envTarget?.texture) this.scene.environment = null
    this.envTarget?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
