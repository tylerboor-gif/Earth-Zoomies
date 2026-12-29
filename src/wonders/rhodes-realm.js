import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { RHODES, RHODES_RETURN_GATE, TEMPLE, islandHeight } from './rhodes-layout.js'
import { SUN, createRhodesPalette } from './rhodes-palette.js'
import { createColossus } from './rhodes-colossus.js'
import { createSunTemple } from './rhodes-temple.js'
import { createHall, hallAir } from './rhodes-hall.js'
import { createTown } from './rhodes-town.js'
import { createQuay } from './rhodes-quay.js'
import { createHills } from './rhodes-hills.js'
import { plantTrees } from './rhodes-trees.js'
import { createFleet } from './rhodes-fleet.js'
import { createRhodesSea } from './rhodes-sea.js'
import { cityPlan } from './rhodes-plan.js'
import { forgetFigures } from './rhodes-kit.js'
import { createPilotWaterSpray, createSeagulls } from './rhodes-harbor.js'
import { setWind } from './flora.js'
import { createSky } from './wonder-sky.js'
import { createSunLight } from './sun-light.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

const HAZE = [.50, .58, .68]

let software
/** Without a graphics chip the wonders leave out their finishing. Asked once: a probe can take a whole second. */
export function detectSoftwareGl(gl) {
  if (software !== undefined && !gl) return software
  try {
    const probe = gl ?? document.createElement('canvas').getContext('webgl2')
    if (!probe) return false
    const ext = probe.getExtension('WEBGL_debug_renderer_info')
    const renderer = ext ? String(probe.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : ''
    if (!gl) probe.getExtension('WEBGL_lose_context')?.loseContext()
    return software = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer)
  } catch {
    return false
  }
}

export function createReturnMirage(gate = RHODES_RETURN_GATE) {
  const group = new THREE.Group()
  group.name = 'Return Mirage Portal'
  group.position.set(gate.x, gate.y, gate.z)
  group.rotation.y = gate.yaw ?? 0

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

  const discGeo = new THREE.PlaneGeometry(2 * gate.radiusX, 2 * gate.radiusY)
  const disc = new THREE.Mesh(discGeo, portalMat)
  disc.renderOrder = 3
  disc.userData.skipGtao = true

  const ringMat = new THREE.MeshStandardMaterial({
    color: '#f7c858',
    metalness: 0.92,
    roughness: 0.20,
    emissive: '#5c3808',
    emissiveIntensity: 0.45,
  })
  const outerGeo = new THREE.TorusGeometry(gate.radiusX * 0.98, 0.48, 12, 56)
  const innerGeo = new THREE.TorusGeometry(gate.radiusX * 0.90, 0.22, 10, 48)
  const outerRing = new THREE.Mesh(outerGeo, ringMat)
  const innerRing = new THREE.Mesh(innerGeo, ringMat)
  const oval = new THREE.Group() // the rings turn inside it, so they keep to the edge of the gate
  oval.scale.set(1, gate.radiusY / gate.radiusX, 1)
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

/** Rhodes a few hours after sunrise: the harbor, the Colossus, the town and the Temple of Helios. */
export class RhodesRealm extends Realm {
  * build(container, quality) {
    this.isSoftwareGl = detectSoftwareGl()
    this.contextLost = false
    this.disposed = false
    this.container = container
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(44, 1, .18, 32000)
    this.look = new THREE.Vector3()
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.isSoftwareGl, powerPreference: 'high-performance' })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.AgXToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', RHODES.name)
    this.onContextLost = event => { event.preventDefault(); this.contextLost = true }
    this.onContextRestored = () => {
      this.contextLost = false
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({ sun: SUN, photo: { name: 'rhodes', sunU: .6372, sunAltitude: 12.9 }, gain: 1.35, cover: 0, zenith: [.10, .22, .48], horizon: HAZE, glow: [1.15, .92, .66], ground: [.26, .28, .26] })
    yield
    this.scene.add(this.sky.mesh)
    yield

    const low = quality === 'low' || quality === 0, plan = cityPlan()
    const mats = this.mats = createRhodesPalette({ quality, maxAnisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4) })
    yield
    this.group = new THREE.Group(); this.group.name = 'Rhodes'; this.scene.add(this.group)
    this.colossus = createColossus(this.group, mats, quality)
    yield
    this.temple = createSunTemple(this.group, mats, quality)
    yield
    this.hall = createHall(this.group, mats, quality)
    yield
    this.hills = createHills(this.group, mats, quality, plan)
    yield
    this.trees = plantTrees(this.group, mats, quality, plan)
    yield
    this.town = createTown(this.group, mats, quality, plan)
    yield
    this.quay = createQuay(this.group, mats, quality)
    yield
    this.fleet = createFleet(this.group, mats, low)
    yield
    this.sea = createRhodesSea({ low, sky: this.sky, sun: SUN })
    yield
    this.spray = createPilotWaterSpray(low, islandHeight, [.95, .97, 1], SUN)
    this.gulls = createSeagulls(low)
    this.sun = createSunLight(SUN, { color: [1, .82, .60], intensity: 6.0, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 105, far: 260, reach: .5 })
    this.group.add(this.sea.mesh, this.spray.points, this.gulls, this.sun.light, this.sun.light.target)
    this.exit = createReturnMirage(RHODES_RETURN_GATE); this.scene.add(this.exit.group)

    this.scene.environmentIntensity = .85
    this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    yield
    const relit = this.sky.ready.then(loaded => {
      if (!loaded || this.disposed || this.contextLost) return
      this.envTarget.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    })
    const figures = Promise.all([this.colossus.ready, this.hall.ready, this.town.ready, this.quay.ready]).catch(error => console.warn('The statues of Rhodes could not load.', error))
    this.ready = Promise.all([this.trees.ready.catch(error => console.warn('The trees could not load.', error)), figures, relit])
    // Only seen where the full camera pipeline is off (low quality or no graphics card).
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...HAZE), .00055)

    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(RHODES.lon, RHODES.lat, RHODES.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: SUN, air: HAZE, sunAir: [.80, .66, .49], density: .00052, falloff: .011,
      mist: .0012, mistTop: 18, shafts: .13, ao: 4, bloom: .09, clear: .9, grade: { uContrast: .55, uSaturation: 1.16 }, room: hallAir(SUN),
    })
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
    this.scene.fog.density = this.pipelineOn ? 0 : .00055
  }

  follow(eye, direction, up, fov, time, pixelScale, pilot = null) {
    if (this.contextLost) return
    const { inverse, vector: v, camera } = this
    Matrix4.multiplyByPoint(inverse, eye, v); camera.position.set(v.x, v.z, -v.y)
    Matrix4.multiplyByPointAsVector(inverse, direction, v); this.look.set(v.x, v.z, -v.y).add(camera.position)
    Matrix4.multiplyByPointAsVector(inverse, up, v); camera.up.set(v.x, v.z, -v.y)
    camera.lookAt(this.look)
    camera.fov = fov
    const ratio = Math.min(this.isSoftwareGl ? 1 : 1.75, globalThis.devicePixelRatio || 1) * pixelScale
    const { clientWidth: width, clientHeight: height } = this.container
    if (width > 0 && height > 0 && (width !== this.width || height !== this.height || ratio !== this.ratio)) {
      Object.assign(this, { width, height, ratio })
      camera.aspect = width / height
      this.renderer.setPixelRatio(ratio); this.renderer.setSize(width, height, false)
      this.pipeline?.setPixelRatio(ratio); this.pipeline?.setSize(width, height)
    }
    camera.updateProjectionMatrix()
    const dt = Math.min(.1, Math.max(.001, time - this.lastTime))
    this.lastTime = time
    this.step(time, pilot, dt)
    this.render()
  }

  step(time, pilot, dt) {
    const { camera } = this, eye = camera.position, pixels = (this.height ?? 900) * (this.ratio ?? 1) / (2 * Math.tan(camera.fov * Math.PI / 360))
    setWind(time)
    this.exit.update(time); this.sky.update(time, camera); this.mats.update(time)
    this.colossus.update(time, eye, pixels); this.hall.update(time, eye)
    for (const part of [this.temple, this.hills, this.trees, this.town, this.quay]) part.update(eye)
    this.trees.sway(time, camera)
    this.sea.update(time, camera, pilot, dt); this.fleet.update(time); this.gulls.material.uniforms.clock.value = time; this.spray.update(Math.min(.1, dt), pilot)
    this.sun.update(camera, dt)
    // the eye opens in the hall, which can be seen only from inside or through its door and windows
    const { cella, floor, ceiling } = TEMPLE, inside = Math.abs(eye.x) < cella.half && eye.z > cella.z0 && eye.z < cella.z1 && eye.y > floor - 1 && eye.y < ceiling
    this.hall.yard.group.visible = inside || Math.hypot(eye.x, eye.y - 30, eye.z - 224) < 110 || eye.z > cella.z1 && eye.z < 480 && Math.abs(eye.x) < 9 + (eye.z - cella.z1) * .55 || eye.z < cella.z0 && eye.z > -120 && Math.abs(eye.x) < 9 + (cella.z0 - eye.z) * .55 && eye.y < 90
    this.renderer.toneMappingExposure += ((inside ? 1.55 : 1.05) - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6)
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
    const items = new Set()
    this.group.traverse(n => { if (n.geometry) items.add(n.geometry); for (const m of [n.material].flat()) if (m?.isMaterial) items.add(m); if (n.isInstancedMesh) items.add(n) })
    for (const i of items) i.dispose()
    this.hills.dispose(); this.trees.dispose(); this.sea.dispose(); this.sun.light.shadow.dispose(); this.mats.dispose(); forgetFigures()
    this.exit.dispose()
    this.pipeline?.dispose()
    this.sky.dispose()
    this.scene.environment = null
    this.envTarget?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
