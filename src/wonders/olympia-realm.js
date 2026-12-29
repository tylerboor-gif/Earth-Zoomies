import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { OLYMPIA, OLYMPIA_RETURN_GATE, TEMPLE } from './olympia-layout.js'
import { createOlympiaMaterials, hallEnvironment } from './olympia-materials.js'
import { createTemple } from './olympia-temple.js'
import { createStatue } from './olympia-statue.js'
import { createGrove } from './olympia-grove.js'
import { createReturnMirage, detectSoftwareGl } from './rhodes-realm.js'
import { createSoaringBirds } from './babylon-life.js'
import { setWind } from './flora.js'
import { createSky } from './wonder-sky.js'
import { createSunLight } from './sun-light.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

// Sunrise as a storm moves off to the west. The sun stands low in line with the temple's doors, so
// its first light runs the length of the hall and climbs the statue.
const SUN = new THREE.Vector3(.9966, .0785, .022).normalize()
const HAZE = [.40, .335, .325]

/** Rain, a rainbow and far-off lightning in the western sky. */
const STORM = `
  float west = smoothstep(-.25, .85, dot(normalize(r.xz + 1e-5), -normalize(uSun.xz)));
  float az = atan(r.z, -r.x), edge = .30 + .10 * sFbm(vec2(az * 3., 4.));
  float bank = west * smoothstep(-.02, .06, y) * (1. - .75 * smoothstep(edge, edge + .5, y));
  vec3 slate = mix(vec3(.105, .115, .155), vec3(.215, .20, .225), sFbm(vec2(az * 5. + uClock * .004, y * 9.)));
  slate *= .8 + .5 * smoothstep(.25, 0., y);
  col = mix(col, slate + col * .16, bank * .86);
  float veil = sNoise(vec2(az * 60. + y * 9., y * 1.5)) * .5 + sNoise(vec2(az * 23. + y * 5., 3.)) * .5;
  col = mix(col, vec3(.30, .275, .285), bank * smoothstep(.34, .02, y) * smoothstep(.35, .8, veil) * .42);
  // primary bow, red outside, at 42 degrees from the point opposite the sun, and the faint second one at 51
  float away = degrees(acos(clamp(dot(r, -uSun), -1., 1.)));
  float t = (away - 40.4) / 2.3, t2 = (53.6 - away) / 3.1;
  vec3 bow = exp(-pow(vec3(t - .88, t - .52, t - .15) * vec3(2.9, 3.1, 3.0), vec3(2.)));
  vec3 bow2 = exp(-pow(vec3(t2 - .88, t2 - .52, t2 - .15) * vec3(2.9, 3.1, 3.0), vec3(2.)));
  float shower = bank * (.55 + .6 * sFbm(vec2(az * 4., y * 3. + 7.)));
  col += (bow * vec3(.19, .13, .165) + bow2 * vec3(.05, .035, .045) + smoothstep(40.4, 30., away) * .012) * shower;
  // one soft flicker inside the cloud every now and then
  float beat = floor(uClock / 11.), when = fract(uClock / 11.) * 11. - 2. - 6. * sHash(vec2(beat, 3.));
  float glow = smoothstep(0., .25, when) * exp(-max(when, 0.) * 2.4), at = -.9 + 1.8 * sHash(vec2(beat, 8.));
  col += vec3(.42, .46, .70) * glow * bank * exp(-pow((az - at) * 3.2, 2.) - pow((y - .13) * 6., 2.)) * (.4 + sFbm(vec2(az * 9., y * 14.)));
`

/** Sunlight and skylight hanging in the smoky air of the hall. */
const HALL_AIR = {
  lo: [TEMPLE.cella.wall[0] * -1, TEMPLE.floor, -TEMPLE.cella.inner], hi: [96, 46, TEMPLE.cella.inner],
  light: `
    vec3 roomLight(vec3 p) {
      vec3 sum = vec3(0.);
      // the sun has to clear the lintel, the front beam and the columns
      float door = (39.5 - p.x) / uSun.x, front = (77. - p.x) / uSun.x, porch = (54.5 - p.x) / uSun.x;
      vec3 a = p + uSun * max(door, 0.), b = p + uSun * max(front, 0.), c = p + uSun * max(porch, 0.);
      float open = door > 0. ? smoothstep(6.6, 6.1, abs(a.z)) * smoothstep(28.2, 27.5, a.y) : 1.;
      open *= smoothstep(30.4, 29.6, b.y) * (front > 0. ? smoothstep(2.0, 2.6, abs(mod(b.z + 12.8, 12.8) - 6.4)) : 1.) * (porch > 0. ? smoothstep(1.9, 2.4, abs(abs(c.z) - 6.4)) : 1.);
      float smoke = .5 + 1.1 * n3(p * .12 + vec3(uClock * .10, -uClock * .05, 0.)) * n3(p * .37 - vec3(0., uClock * .12, 0.)) * 1.6;
      sum += vec3(1., .62, .28) * open * smoke * .0022 * (p.x < 39. ? 1. : .35);
      float inside = step(p.x, 38.);
      vec2 hole = max(abs(p.xz - vec2(2., 0.)) - vec2(14., 6.2), 0.);
      float drop = max(46. - p.y, 0.);
      sum += vec3(.50, .66, 1.) * exp(-dot(hole, hole) / (2. + drop * .35)) * smoke * .0013 * inside * exp(-drop * .022);
      return sum + vec3(.55, .34, .17) * .0002 * inside;
    }`,
}

export class OlympiaRealm extends Realm {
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
    this.renderer.toneMappingExposure = 1.2
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', OLYMPIA.name)
    this.onContextLost = event => { event.preventDefault(); this.contextLost = true }
    this.onContextRestored = () => {
      this.contextLost = false
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
      if (this.hallLight) { this.hallLight.dispose(); this.hallLight = hallEnvironment(this.renderer); mats.setHall(this.hallLight.texture) }
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({
      sun: SUN, photo: { name: 'olympia', sunU: .6382, sunAltitude: 7.3 }, gain: .92, cover: .5, extra: STORM,
      zenith: [.12, .17, .30], horizon: HAZE, glow: [1.7, .92, .45], ground: [.07, .07, .055],
    })
    this.scene.add(this.sky.mesh)
    yield

    const low = quality === 'low' || quality === 0
    const mats = this.mats = createOlympiaMaterials({ quality, maxAnisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4) })
    yield
    this.group = new THREE.Group(); this.group.name = 'Olympia'; this.scene.add(this.group)
    this.grove = createGrove(this.group, mats, { low, quality })
    yield
    this.birds = createSoaringBirds(low); this.birds.position?.set(-30, 58, -60); this.group.add(this.birds)
    this.exit = createReturnMirage(OLYMPIA_RETURN_GATE); this.scene.add(this.exit.group)
    this.temple = createTemple(this.group, mats, { low })
    yield
    // the pool mirrors the hall alone
    const outdoors = () => [this.grovePart, this.temple.outside, this.exit.group]
    this.grovePart = new THREE.Group(); for (const child of [...this.group.children]) if (child !== this.temple.outside && child !== this.temple.hall) this.grovePart.add(child)
    this.group.add(this.grovePart)
    this.statue = createStatue(this.group, mats, { ...this.temple, hidden: outdoors, low })
    yield
    this.sun = createSunLight(SUN, { color: [1, .64, .36], intensity: 6.6, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 105, far: 230, reach: .5 })
    this.group.add(this.sun.light, this.sun.light.target)

    this.hallLight = hallEnvironment(this.renderer)
    yield
    mats.setHall(this.hallLight.texture)
    const light = () => {
      const old = this.envTarget
      this.envTarget = this.sky.environment(this.renderer)
      this.scene.environment = this.envTarget.texture
      old?.dispose()
    }
    light()
    yield
    const skyReady = this.sky.ready.then(loaded => { if (loaded && !this.disposed && !this.contextLost) light() })
    this.scene.environmentIntensity = 1.5
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...HAZE), .0006)

    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(OLYMPIA.lon, OLYMPIA.lat, OLYMPIA.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.ready = Promise.all([this.grove.trees.ready.catch(error => console.warn('The trees could not load.', error)), this.statue.ready.catch(error => console.warn('The statues of Olympia could not load.', error)), skyReady])
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: SUN, air: HAZE, sunAir: [.86, .50, .27], density: .00034, falloff: .009,
      mist: .0011, mistTop: 9, shafts: .2, ao: 3.4, bloom: .15, grade: { uContrast: .5, uSaturation: 1.14 }, room: HALL_AIR,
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
    this.scene.fog.density = this.pipelineOn ? 0 : .0006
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
    this.exit.update(time); this.sky.update(time, camera); this.mats.update(time)
    this.grove.setPixels(pixels); this.statue.setPixels(pixels); this.grove.update(time, camera); this.statue.update(time)
    if (this.birds.material?.uniforms?.clock) this.birds.material.uniforms.clock.value = time
    this.sun.update(camera, dt)
    // eyes adjust on the way out of the dim hall
    const { x, y, z } = camera.position, { cella } = TEMPLE
    const indoors = Math.abs(x) < cella.wall[0] && Math.abs(z) < cella.inner && y < 46
    this.renderer.toneMappingExposure += ((indoors ? .82 : 1.2) - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6)
    // the hall can be seen only from inside, through its doors or through the roof
    const seen = Math.hypot(x, z) < 480 && (x > cella.wall[0] || y > 42 || indoors)
    this.temple.hall.visible = seen
    if (this.statue.pool) this.statue.pool.visible = seen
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
    this.statue.dispose()
    const items = new Set()
    this.group.traverse(n => { if (n.geometry) items.add(n.geometry); for (const m of [n.material].flat()) if (m?.isMaterial) items.add(m); if (n.isInstancedMesh) items.add(n) })
    for (const i of items) i.dispose()
    this.grove.dispose(); this.sun.light.shadow.dispose(); this.mats.dispose()
    this.exit.dispose()
    this.pipeline?.dispose()
    this.sky.dispose()
    this.scene.environment = null
    this.envTarget?.dispose(); this.hallLight.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
