import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { PHAROS, PHAROS_RETURN_GATE, pharosTerrain } from './pharos-layout.js'
import { createPharosMaterials } from './pharos-materials.js'
import { createPharosTower } from './pharos-tower.js'
import { createAlexandria } from './pharos-city.js'
import { createBreakers, createPharosSea, swellHeight } from './pharos-sea.js'
import { createPilotWaterSpray, createTriremes } from './rhodes-harbor.js'
import { createReturnMirage, detectSoftwareGl } from './rhodes-realm.js'
import { createLamps } from './pharos-fire.js'
import { createSoaringBirds } from './babylon-life.js'
import { setWind } from './flora.js'
import { createSky } from './wonder-sky.js'
import { createSunLight } from './sun-light.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

// Last light: the sun sits just above the sea to the west, in line with the tower's west window.
const SUN = new THREE.Vector3(-.955, .118, -.215).normalize()
const FIRE = new THREE.Vector3(0, 135.5, 0)
const HAZE = [.23, .175, .235]

/** Everything in the scene apart from the renderer, so it can be built and timed on its own. */
function createScenery(scene, sky, { quality, maxAnisotropy }) {
  const low = quality === 'low' || quality === 0
  const mats = createPharosMaterials({ quality, maxAnisotropy })
  const tower = createPharosTower(scene, mats, { quality, maxAnisotropy })
  const group = new THREE.Group(); group.name = 'Alexandria'; scene.add(group)
  const beam = new THREE.Vector3(1, 0, 0)
  const city = createAlexandria(group, mats, { quality })
  const sea = createPharosSea({ low, sky, sun: SUN, fire: FIRE, beam })
  const breakers = createBreakers(low), spray = createPilotWaterSpray(low, pharosTerrain, [.42, .35, .42])
  const fleet = createTriremes(group, mats, low, {
    ride: swellHeight, light: .34,
    sailing: [
      { mode: 'sea', cx: 165, cz: 118, rx: 74, rz: 34, speed: .035, phase: 2.6, scale: 1.5, sail: 0 },
      { mode: 'sea', cx: 60, cz: 290, rx: 170, rz: 62, speed: -.026, phase: .5, scale: 1.7, sail: 1 },
      { mode: 'sea', cx: 230, cz: -250, rx: 190, rz: 60, speed: .022, phase: 4.2, scale: 1.8, sail: 2 },
      { mode: 'sea', cx: -120, cz: 300, rx: 110, rz: 90, speed: .03, phase: 3.4, scale: 1.35, sail: 1 },
      { mode: 'sea', cx: -190, cz: -330, rx: 240, rz: 70, speed: -.018, phase: 1.2, scale: 1.8, sail: 0 },
    ],
    moored: Array.from({ length: 14 }, (_, i) => i < 4 ? [i % 2 ? 1 : -17, 58 + i * 9] : [-210 + i * 34, 464 - (i % 3) * 1.4]),
  })
  const lanterns = createLamps([[0, 3.7, -7.2, 3.4, .3], [0, 4.4, 8.6, 2.2, .6]])
  for (const ship of fleet.ships) { const l = lanterns.mesh.clone(); l.scale.setScalar(1); ship.add(l) }
  const gulls = createSoaringBirds(low)
  gulls.position?.set(0, 70, 0)
  const sun = createSunLight(SUN, { color: [1, .52, .26], intensity: 5.2, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 120, far: 250 })
  const lamp = new THREE.SpotLight('#ffc98a', 2600, 1500, .075, .75, 1); lamp.position.copy(FIRE)
  group.add(sea.mesh, breakers.mesh, spray.points, gulls, sun.light, sun.light.target, lamp, lamp.target)
  // Seen only where the full camera pipeline is off.
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(16, 1.7, 560, 24, 1, true).translate(0, 280, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffb56a', transparent: true, opacity: .06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }))
  cone.position.copy(FIRE); cone.name = 'Beam'; group.add(cone)
  return {
    mats, tower, beam, cone, ready: tower.ready,
    update(time, camera, pilot, dt) {
      setWind(time * 1.35)
      const turn = 1.95 - time * .16
      beam.set(Math.cos(turn), -.055, Math.sin(turn)).normalize()
      lamp.target.position.copy(FIRE).addScaledVector(beam, 100); lamp.target.updateMatrixWorld()
      cone.lookAt(cone.position.x + beam.x, cone.position.y + beam.y, cone.position.z + beam.z)
      tower.update(time, beam, camera); city.update(time, camera); sea.update(time, camera, pilot, dt); breakers.update(time); fleet.update(time); lanterns.update(time)
      spray.update(Math.min(.1, dt), pilot)
      if (gulls.material?.uniforms?.clock) gulls.material.uniforms.clock.value = time
      if (camera) sun.update(camera, dt)
    },
    setPixels(height) { tower.setPixels(height); for (const u of [city.lights.uniforms, breakers.uniforms, lanterns.uniforms]) u.uScale.value = height },
    dispose() {
      const items = new Set()
      group.traverse(n => { if (n.geometry) items.add(n.geometry); for (const m of [n.material].flat()) if (m?.isMaterial) items.add(m); if (n.isInstancedMesh) items.add(n) })
      for (const i of items) i.dispose()
      city.dispose(); sea.dispose(); sun.light.shadow.dispose(); tower.dispose(); mats.dispose(); group.removeFromParent()
    },
  }
}

export class PharosRealm extends Realm {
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
    this.renderer.toneMappingExposure = 1.25
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', PHAROS.name)
    this.onContextLost = event => { event.preventDefault(); this.contextLost = true }
    this.onContextRestored = () => {
      this.contextLost = false
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture; this.scenery?.mats.setSky(this.envTarget.texture)
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({
      sun: SUN, photo: { name: 'pharos', sunU: .685, sunAltitude: 3 }, gain: .74, cover: .5,
      zenith: [.075, .08, .17], horizon: HAZE, glow: [1.5, .62, .26], ground: [.03, .035, .05],
    })
    this.scene.add(this.sky.mesh)
    yield
    this.scenery = createScenery(this.scene, this.sky, { quality, maxAnisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4) })
    yield
    const light = () => {
      const old = this.envTarget
      this.envTarget = this.sky.environment(this.renderer)
      this.scene.environment = this.envTarget.texture
      this.scenery.mats.setSky(this.envTarget.texture)
      old?.dispose()
    }
    light()
    yield
    const skyReady = this.sky.ready.then(loaded => { if (loaded && !this.disposed && !this.contextLost) light() })
    this.scene.environmentIntensity = .85
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...HAZE), .0007)

    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(PHAROS.lon, PHAROS.lat, PHAROS.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.exit = createReturnMirage(PHAROS_RETURN_GATE)
    this.scene.add(this.exit.group)
    this.ready = Promise.all([this.scenery.ready, skyReady])
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: SUN, air: HAZE, sunAir: [.66, .31, .17], density: .0008, falloff: .010,
      mist: .0030, mistTop: 20, shafts: .16, ao: 4, bloom: .24, grade: { uContrast: .55, uSaturation: 1.18 },
    })
    if (this.pipeline) {
      const u = this.pipeline.air.uniforms
      u.uBeamAt.value.copy(FIRE); u.uBeam.value = this.scenery.beam; u.uBeamLight.value.setRGB(.46, .28, .125)
    }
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
    this.scene.fog.density = this.pipelineOn ? 0 : .0007
    this.scenery.cone.visible = !this.pipelineOn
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
    this.exit.update(time)
    this.sky.update(time, this.camera)
    this.scenery.setPixels((this.height ?? 900) * (this.ratio ?? 1) / (2 * Math.tan(this.camera.fov * Math.PI / 360)))
    this.scenery.update(time, this.camera, pilot, dt)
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
    this.scenery.dispose()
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
