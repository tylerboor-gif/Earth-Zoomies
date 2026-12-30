import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { BABYLON, HALL, PALACE, RETURN_GATE, SHAFT } from './babylon-layout.js'
import { createBabylonMaterials } from './babylon-materials.js'
import { createBabylonGarden } from './babylon-garden.js'
import { createBabylonHall } from './babylon-hall.js'
import { createBabylonPalace } from './babylon-palace.js'
import { createIshtarGate } from './babylon-gate.js'
import { createBabylonPlants } from './babylon-plants.js'
import { createBabylonCity } from './babylon-city.js'
import { createZiggurat } from './babylon-ziggurat.js'
import { createBabylonLandscape } from './babylon-landscape.js'
import { createReturnMirage, detectSoftwareGl } from './rhodes-realm.js'
import { setWind } from './flora.js'
import { createSunLight } from './sun-light.js'
import { createSky } from './wonder-sky.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

// Late afternoon over Babylon. The sun stands low in the south-west: it lights the gate and the gardens from
// the left, throws palm shadows across the way, and falls through the wells into the hall under the terraces.
export const BABYLON_SUN = new THREE.Vector3(-.70, .40, .58).normalize()
const HAZE = [.80, .74, .65]

const SKY = { name: 'babylon', sunU: .5967, sunAltitude: 10 }, SKY_GAIN = 1.6
/** Warms the photographed sky towards the horizon, as dust does at the end of a hot day. */
const GOLDEN = `
  float lowSky = exp(-max(y, 0.) * 5.); col = mix(col, vec3(1., .88, .70) * (.86 + .5 * pow(s, 3.)), lowSky * .34);
`

const f = v => v.toFixed(1)
/** Light in the dusty air of the hall and the shaft. */
const HALL_AIR = {
  lo: [-HALL.half, 0, HALL.z0], hi: [HALL.half, 45, HALL.portal.z],
  light: `
    vec3 roomLight(vec3 p) {
      bool shaft_ = abs(p.x) < ${f(SHAFT.half)} && p.z > ${f(SHAFT.z0)} && p.z < ${f(SHAFT.z1)};
      if (p.y > ${f(HALL.top)} && !shaft_) return vec3(0.);
      vec3 up = p + uSun * ((15. - p.y) / uSun.y); float x = abs(up.x) - 15.75;
      float well = step(abs(x), 4.2) * max(step(abs(up.z + 4.), 3.4), step(abs(up.z + 14.4), 4.));
      vec3 out_ = p + uSun * ((${f(HALL.portal.z)} - p.z) / uSun.z); float door = step(abs(out_.x), 7.) * step(out_.y, 11.);
      float dust = .35 + 1.3 * n3(p * .22 + vec3(uClock * .05, -uClock * .03, 0.));
      vec3 sum = vec3(1., .74, .44) * .034 * max(well, door * .5) * dust;
      vec2 q = p.xz - vec2(0., ${f((SHAFT.z0 + SHAFT.z1) / 2)});
      sum += vec3(.62, .74, .86) * .0052 * exp(-dot(q, q) / 60.) * (.6 + p.y * .035) * dust;
      return sum + vec3(.55, .40, .26) * .0011 * dust * step(p.y, 13.);
    }`,
}

export class BabylonRealm extends Realm {
  * build(container, quality) {
    this.isSoftwareGl = detectSoftwareGl()
    this.contextLost = false
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(44, 1, 0.18, 6000)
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
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({
      sun: BABYLON_SUN, photo: SKY, gain: SKY_GAIN, cover: .42,
      zenith: [.10, .22, .46], horizon: HAZE, glow: [1.3, .94, .56], ground: [.36, .30, .22], extra: GOLDEN,
    })
    this.scene.add(this.sky.mesh)
    yield
    this.disposed = false
    const low = quality === 'low' || quality === 0, clock = this.clock = { value: 0 }, reach = low ? .45 : quality === 'high' ? 1.25 : .7
    const mats = this.mats = createBabylonMaterials(Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4), clock, { quality })
    yield
    const garden = createBabylonGarden(this.scene, mats, clock, { low })
    yield
    const hall = createBabylonHall(this.scene, mats, clock, { low })
    yield
    const palace = createBabylonPalace(this.scene, mats, { low })
    yield
    Object.assign(this, { garden, hall, palace })
    this.gate = createIshtarGate(this.scene, mats, { low })
    yield
    this.plants = createBabylonPlants(this.scene, mats, clock, { garden, hall, palace, quality })
    yield
    this.city = createBabylonCity(this.scene, mats, { low, reach })
    yield
    this.ziggurat = createZiggurat(this.scene, mats, { low })
    yield
    this.landscape = createBabylonLandscape(this.scene, mats, { low, reach })
    yield
    this.sun = createSunLight(BABYLON_SUN, { color: [1, .79, .52], intensity: 8.2, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 95, far: 240, reach: .5 })
    this.scene.add(this.sun.light, this.sun.light.target)
    this.exit = createReturnMirage(RETURN_GATE); this.scene.add(this.exit.group)

    this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    yield
    this.scene.environmentIntensity = .85
    this.ready = this.sky.ready.then(loaded => {
      // Relight everything from the photographed sky once it has arrived.
      if (!loaded || this.disposed || this.contextLost) return
      const drawn = this.envTarget
      this.envTarget = this.sky.environment(this.renderer)
      this.scene.environment = this.envTarget.texture
      drawn.dispose()
    })
    // Only seen where the full camera pipeline is off (low quality or no graphics card).
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...HAZE), .0005)

    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(BABYLON.lon, BABYLON.lat, BABYLON.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: BABYLON_SUN, air: [.72, .68, .61], sunAir: [1.25, .92, .56], density: .00058, falloff: .011,
      mist: .0011, mistTop: 14, shafts: .28, ao: 3.4, bloom: .16, grade: { uContrast: .55, uSaturation: 1.2 }, room: HALL_AIR,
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
    if (this.scene.fog) this.scene.fog.density = this.pipelineOn ? 0 : .0005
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
    const { camera } = this, eye = camera.position, pixels = (this.height ?? 900) * (this.ratio ?? 1) / (2 * Math.tan(camera.fov * Math.PI / 360)), { x, y, z } = eye
    this.clock.value = time; setWind(time)
    this.exit.update(time); this.sky.update(time, camera); this.sun.update(camera, dt)
    const inHall = Math.abs(x) < HALL.half && z > HALL.z0 && z < HALL.portal.z && y < HALL.top, inShaft = Math.abs(x) < SHAFT.half && z > SHAFT.z0 && z < SHAFT.z1 && y < 43
    const inRoom = Math.abs(x) < PALACE.half && z > PALACE.back && z < PALACE.front && y > PALACE.y - .5 && y < PALACE.y + PALACE.ceiling, enclosed = inHall || inShaft
    // the hall shows only through its arch, its wells and the shaft; from inside it, most of the city cannot be seen
    this.hall.group.visible = enclosed || (Math.hypot(x, z + 30) < 210 && (z > HALL.portal.z || y > 14))
    this.city.group.visible = this.ziggurat.group.visible = !(enclosed && z < -34)
    this.garden.update(eye, pixels); if (this.hall.group.visible) this.hall.update(time, eye, pixels); this.palace.update(time, eye, pixels)
    this.gate.update(eye); this.plants.update(eye); this.city.update(eye); this.ziggurat.update(eye); this.landscape.update(time, eye)
    this.renderer.toneMappingExposure += ((enclosed ? 1.75 : inRoom ? 1.55 : 1.2) - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6)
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
    this.scene.traverse(n => { if (n.geometry) items.add(n.geometry); for (const m of [n.material].flat()) if (m?.isMaterial) items.add(m); if (n.isInstancedMesh) items.add(n) })
    for (const i of items) i.dispose()
    this.landscape.dispose(); this.plants.dispose(); this.mats.dispose(); this.sun.light.shadow.dispose()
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
