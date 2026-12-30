import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { ARTEMIS, ARTEMIS_RETURN_GATE, TEMPLE, artemisTerrain, seesCourt } from './artemis-layout.js'
import { createArtemisMaterials } from './artemis-materials.js'
import { createArtemision } from './artemis-temple.js'
import { createMarsh } from './artemis-marsh.js'
import { createPilotWaterSpray } from './rhodes-harbor.js'
import { createReturnMirage, detectSoftwareGl } from './rhodes-realm.js'
import { setWind } from './flora.js'
import { createSky } from './wonder-sky.js'
import { createSunLight } from './sun-light.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

// A still spring day in the river meadows. Haze lies on the water, and a low, soft sun in the
// south-west reaches the front of the temple, its long side and deep in between the columns.
const SUN = new THREE.Vector3(-.50, .34, .80).normalize()
const HAZE = [.74, .75, .77]

/** The photographed sky, paler towards the ground, with a blush of rose and a few high veils of cloud. */
const SPRING = `
  float lowSky = exp(-max(y, 0.) * 6.5); col = mix(col, vec3(.94, .87, .82), lowSky * .72); col *= 1.12;
  vec2 vp = r.xz / (max(y, 0.) + .20) * vec2(.9, 1.7) + vec2(uClock * .0016, 0.);
  float veil = smoothstep(.50, .84, sFbm(vp) * .72 + sFbm(vp * vec2(3.1, 5.3) + 4.) * .34) * smoothstep(.03, .30, y);
  col = mix(col, vec3(.98, .93, .91) * (1. + 1.2 * pow(s, 8.)), veil * .55);
`

/** Sunlit dust and pollen over the garden, under the open roof. */
const COURT_AIR = {
  lo: [TEMPLE.garden.x0, TEMPLE.garden.y, -TEMPLE.garden.half], hi: [TEMPLE.garden.x1, TEMPLE.beam.top, TEMPLE.garden.half],
  light: `
    vec3 roomLight(vec3 p) {
      vec3 up = p + uSun * ((52. - p.y) / uSun.y);
      float lit = step(-48., up.x) * step(up.x, 66.) * step(abs(up.z), 18.4) * smoothstep(17.5, 14., abs(p.z));
      return vec3(1., .86, .62) * .0011 * lit * (.4 + 1.2 * n3(p * .16 + vec3(uClock * .05, uClock * .03, 0.)));
    }`,
}

export class ArtemisRealm extends Realm {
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
    this.renderer.toneMappingExposure = .92
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', ARTEMIS.name)
    this.onContextLost = event => { event.preventDefault(); this.contextLost = true }
    this.onContextRestored = () => {
      this.contextLost = false
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({ sun: SUN, cover: 0, extra: SPRING, photo: { name: 'artemis', sunU: .6001, sunAltitude: 19.2 }, zenith: [.20, .34, .58], horizon: HAZE, glow: [1.05, .86, .62], ground: [.30, .28, .20], gain: 1.45 })
    yield
    this.scene.add(this.sky.mesh)
    yield

    const low = quality === 'low' || quality === 0
    const mats = this.mats = createArtemisMaterials({ quality, maxAnisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4) })
    yield
    this.group = new THREE.Group(); this.group.name = 'Ephesus'; this.scene.add(this.group)
    this.temple = createArtemision(this.group, mats, { low })
    yield
    this.marsh = createMarsh(this.group, mats, { low, high: quality === 'high', quality, horizon: HAZE })
    yield
    // from the water nobody sees into the garden
    this.marsh.hidden.push(this.temple.court, ...this.temple.notMirrored); this.marsh.mirrorOnly.push(...this.temple.mirrorOnly)
    this.spray = createPilotWaterSpray(low, artemisTerrain, [.86, .88, .90])
    this.sun = createSunLight(SUN, { color: [1, .83, .62], intensity: 6.2, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 105, far: 250, reach: .5 })
    this.group.add(this.spray.points, this.sun.light, this.sun.light.target)
    this.exit = createReturnMirage(ARTEMIS_RETURN_GATE); this.scene.add(this.exit.group)

    this.scene.environmentIntensity = .85
    // Lit at once by the plain sky, and again when its photograph is there. The statues may come later, or never.
    const light = () => {
      const old = this.envTarget
      this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
      old?.dispose()
    }
    light()
    yield
    const figures = this.temple.ready.then(found => { if (!this.disposed) this.marsh.settle(found) })
      .catch(error => console.warn('The figures of Ephesus could not load.', error))
    this.ready = Promise.all([figures, this.marsh.trees.ready.catch(error => console.warn('The trees could not load.', error)), this.sky.ready.then(() => { if (!this.disposed && !this.contextLost) light() })])
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...HAZE), .0007)

    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(ARTEMIS.lon, ARTEMIS.lat, ARTEMIS.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: SUN, air: HAZE, sunAir: [.84, .69, .50], density: .00030, falloff: .010,
      mist: .0026, mistTop: 9, shafts: .20, ao: 3.4, bloom: .16, grade: { uContrast: .72, uSaturation: 1.24 }, room: COURT_AIR,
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
    this.scene.fog.density = this.pipelineOn ? 0 : .0007
    this.marsh.water.uniforms.uFog.value = this.scene.fog.density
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
    const { camera } = this, pixels = (this.height ?? 900) * (this.ratio ?? 1) / (2 * Math.tan(camera.fov * Math.PI / 360))
    setWind(time)
    this.exit.update(time); this.sky.update(time, camera)
    this.temple.update(time, camera); this.marsh.update(time, camera, pilot, dt, pixels); this.spray.update(Math.min(.1, dt), pilot)
    this.sun.update(camera, dt)
    // the eye opens a little in the shade behind the columns
    const { x, y, z } = camera.position, { cella, open, column } = TEMPLE, ax = Math.abs(x), az = Math.abs(z)
    const shaded = ax < 92 && az < 42 && y < column.top && !(x > open.x0 && x < cella.x1 && az < cella.half)
    const inside = x > open.x0 && x < cella.x1 && az < cella.half && y < column.top; this.marsh.water.mesh.visible = !inside
    this.temple.court.visible = seesCourt(camera.position)
    this.renderer.toneMappingExposure += ((shaded ? 1.35 : inside ? 1.25 : .92) - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6)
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
    this.marsh.dispose(); this.sun.light.shadow.dispose(); this.mats.dispose()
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
