import * as THREE from 'three'
import { Cartesian3, Matrix4, Transforms } from 'cesium'
import { MAUSOLEUM, MAUSOLEUM_RETURN_GATE, MOLE, MOLES, QUAY, TOMB, COURT, mausoleumSwell, mausoleumTerrain } from './mausoleum-layout.js'
import { createMausoleumMaterials } from './mausoleum-materials.js'
import { createTomb } from './mausoleum-tomb.js'
import { createHalicarnassus } from './mausoleum-city.js'
import { createPharosSea, swellHeight } from './pharos-sea.js'
import { createLamps } from './pharos-fire.js'
import { createPilotWaterSpray, createTriremes } from './rhodes-harbor.js'
import { createReturnMirage, detectSoftwareGl } from './rhodes-realm.js'
import { setWind } from './flora.js'
import { createSky } from './wonder-sky.js'
import { createSunLight } from './sun-light.js'
import { WonderPipeline } from './wonder-pipeline.js'
import { Realm } from './realm.js'

// A clear night with a full moon over the sea to the south-east. It whitens the front of the tomb,
// lays a path of light across the harbor, and leaves the rest to lamps and fire bowls.
const MOON = new THREE.Vector3(.60, .44, .67).normalize()
const HAZE = [.040, .060, .108]

/** Stars, the Milky Way, the moon's face with its ring, thin lit cloud, and the last blue in the west. */
const NIGHT = `
  float up = smoothstep(-.02, .12, y);
  float west = pow(max(dot(normalize(r.xz + 1e-5), vec2(-.93, .37)), 0.), 2.);
  col = mix(vec3(.040, .062, .115), vec3(.0065, .012, .034), pow(smoothstep(-.02, .72, y), .6));
  col += vec3(.060, .050, .075) * west * exp(-max(y, 0.) * 5.5) + vec3(.045, .020, .012) * west * exp(-max(y, 0.) * 16.);
  // the Milky Way, a ragged band with a dark rift
  vec3 pole = normalize(vec3(.52, .42, .74)); float lat = dot(r, pole), lon = atan(dot(r, normalize(cross(pole, vec3(0., 1., 0.)))), dot(r, normalize(cross(cross(pole, vec3(0., 1., 0.)), pole))));
  vec2 mw = vec2(lon * 2.6, lat * 5.); float clouds = sFbm(mw * 1.7 + 3.), rift = smoothstep(.42, .66, sFbm(mw * vec2(1.3, 3.1) + 11.)) * exp(-lat * lat * 90.);
  float band = exp(-lat * lat * 26.) * (.35 + 1.1 * clouds) * (1. - .75 * rift);
  float moon = max(dot(r, uSun), 0.), dim = 1. - .75 * smoothstep(.55, .99, moon);
  col += vec3(.050, .056, .082) * band * up * dim;
  // stars: three sizes, on a grid wrapped around the sky so they never swim
  vec3 a3 = abs(r); vec3 face = a3.x > max(a3.y, a3.z) ? vec3(r.yz / a3.x, sign(r.x)) : a3.y > a3.z ? vec3(r.xz / a3.y, 2. * sign(r.y)) : vec3(r.xy / a3.z, 3. * sign(r.z));
  float wide = max(length(fwidth(r)), .00045);
  for (int k = 0; k < 3; k++) {
    float grid = k == 0 ? 26. : k == 1 ? 62. : 130.; vec2 cell = floor(face.xy * grid), at = fract(face.xy * grid) - .5; vec2 seed = cell + face.z * 71. + float(k) * 13.;
    float h = sHash(seed), size = wide * grid * (k == 0 ? 1.15 : .85); vec2 off = (vec2(sHash(seed + 5.), sHash(seed + 9.)) - .5) * .7;
    float on = step(k == 0 ? .955 : k == 1 ? .93 : .88 - .42 * band, h), d = length(at - off) / size;
    float twinkle = .75 + .25 * sin(uClock * (2. + h * 5.) + h * 90.);
    vec3 tint = mix(vec3(1., .78, .58), vec3(.70, .82, 1.), sHash(seed + 3.));
    col += tint * on * exp(-d * d * 1.6) * (k == 0 ? 1.7 : k == 1 ? .55 : .20) * twinkle * up * dim * smoothstep(0., .25, y + .02);
  }
  // thin high cloud, bright near the moon
  vec2 p2 = r.xz / (max(y, 0.) + .22) * 1.3 + vec2(uClock * .003, uClock * .0012);
  float veil = smoothstep(.50, .86, sFbm(p2 * vec2(1., 2.1)) * .75 + sFbm(p2 * 4.3 + 2.) * .32) * smoothstep(.02, .22, y);
  col = mix(col, vec3(.030, .040, .066) + vec3(.40, .46, .56) * pow(moon, 9.) + vec3(.09, .11, .15) * pow(moon, 2.), veil * .62);
  // the moon: a soft ring, a glow, then its disc with the dark seas on it
  col += vec3(.20, .25, .36) * (.16 * pow(moon, 12.) + .45 * pow(moon, 130.) + 1.1 * pow(moon, 1500.)) + vec3(.07, .06, .05) * exp(-pow((degrees(acos(min(moon, 1.))) - 9.5) / 1.6, 2.)) * (.2 + veil);
  vec3 mx = normalize(cross(vec3(0., 1., 0.), uSun)), my = cross(uSun, mx); vec2 disc = vec2(dot(r, mx), dot(r, my)) / .0165; float rim = length(disc), edge = wide / .0165;
  if (moon > .9 && rim < 1. + edge) {
    float seas = smoothstep(.44, .66, sFbm(disc * 1.25 + vec2(4.3, 1.7))) * .55, craters = sNoise(disc * 9.) * .10 + sNoise(disc * 21.) * .06;
    col = mix(col, vec3(2.5, 2.42, 2.2) * (1. - seas) * (.92 + craters) * (1. - .28 * rim * rim), 1. - smoothstep(1. - edge, 1. + edge, rim));
  }
`

/** Firelight, lamplight and a little moonlight hanging in the air of the chamber and the hall. */
const TOMB_AIR = {
  lo: [-TOMB.cella.halfX, COURT.y, -TOMB.cella.halfZ], hi: [TOMB.cella.halfX, TOMB.vault.to, TOMB.tiers[0].halfZ],
  light: `
    vec3 roomLight(vec3 p) {
      float smoke = .4 + 1.3 * n3(p * .13 + vec3(uClock * .08, -uClock * .10, 0.)) * n3(p * .4 - vec3(0., uClock * .16, 0.)) * 1.7;
      vec2 q = abs(p.xz);
      bool room = p.y < ${TOMB.chamber.top.toFixed(1)} && q.x < 14.5 && q.y < 17.5, hall = p.y > ${TOMB.floor.toFixed(1)}, shaft_ = max(q.x, q.y) < 7.;
      if (!room && !hall && !shaft_) return vec3(0.);
      vec3 sum = vec3(.60, .30, .12) * .0007 * smoke * (room ? 1.4 : .6);
      sum += vec3(.70, .42, .20) * .0015 * smoke * exp(-pow(max(q.x, q.y) / 6., 4.)) * exp(-abs(p.y - ${TOMB.chamber.top.toFixed(1)}) * .05);
      return sum;
    }`,
}

const HARBOR = {
  map: { x: -900, z: 120, w: 1800, d: 900 }, terrain: mausoleumTerrain,
  height(x, z) {
    const a = Math.abs(x - (QUAY.left + QUAY.right) / 2) - (QUAY.right - QUAY.left) / 2, b = Math.abs(z - (QUAY.back + QUAY.front) / 2) - (QUAY.front - QUAY.back) / 2
    let d = Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(0, Math.max(a, b))
    for (const { ax, az, bx, bz } of MOLES) { const mx = bx - ax, mz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * mx + (z - az) * mz) / (mx * mx + mz * mz))); d = Math.min(d, Math.hypot(x - ax - mx * u, z - az - mz * u) - MOLE.half) }
    return Math.max(mausoleumTerrain(x, z), 1 - d * .75)
  },
  open: mausoleumSwell,
  front: { z: 332, left: -230, right: 270, top: 44, from: 346, to: 760 },
}
const ride = (x, z, t) => swellHeight(x, z, t) * mausoleumSwell(x, z)

export class MausoleumRealm extends Realm {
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
    this.renderer.toneMappingExposure = 1.7
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    this.canvas.className = 'wonder-scene'
    this.canvas.setAttribute('aria-label', MAUSOLEUM.name)
    this.onContextLost = event => { event.preventDefault(); this.contextLost = true }
    this.onContextRestored = () => {
      this.contextLost = false
      // the sky's light was drawn on the graphics card and is gone after a reset: draw it again
      if (!this.envTarget) return
      this.envTarget?.dispose(); this.envTarget = this.sky.environment(this.renderer); this.scene.environment = this.envTarget.texture
    }
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.sky = createSky({ sun: MOON, cover: 0, extra: NIGHT, zenith: [.0065, .012, .034], horizon: HAZE, glow: [.20, .23, .30], ground: [.010, .014, .022] })
    yield
    this.scene.add(this.sky.mesh)
    yield

    const low = quality === 'low' || quality === 0
    const mats = this.mats = createMausoleumMaterials({ quality, maxAnisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4) })
    yield
    this.group = new THREE.Group(); this.group.name = 'Halicarnassus'; this.scene.add(this.group)
    this.tomb = createTomb(this.group, mats, { quality })
    yield
    this.city = createHalicarnassus(this.group, mats, { quality, low, moon: MOON })
    yield
    this.lamps = createLamps(this.city.lamps.concat(this.tomb.glow)); this.group.add(this.lamps.mesh)
    this.sea = createPharosSea({ low, sky: this.sky, sun: MOON, site: HARBOR, depth: .30, glint: 2.2 })
    yield
    this.spray = createPilotWaterSpray(low, mausoleumTerrain, [.34, .40, .52])
    this.fleet = createTriremes(this.group, mats, low, {
      ride, light: .12,
      sailing: [
        { mode: 'sea', cx: 60, cz: 500, rx: 90, rz: 46, speed: .028, phase: 2.6, scale: 1.5, sail: 0 },
        { mode: 'sea', cx: 40, cz: 780, rx: 260, rz: 80, speed: -.018, phase: .9, scale: 1.8, sail: 1 },
        { mode: 'sea', cx: 260, cz: 980, rx: 240, rz: 90, speed: .014, phase: 3.6, scale: 1.8, sail: 2 },
      ],
      moored: Array.from({ length: 11 }, (_, i) => [-172 + i * 37, 353 + (i % 3) * 1.4]),
    })
    const lanterns = this.lanterns = createLamps([[0, 3.7, -7.2, 3.4, .3], [0, 4.4, 8.6, 2.2, .6]])
    for (const ship of this.fleet.ships) { const l = lanterns.mesh.clone(); l.scale.setScalar(1); ship.add(l) }
    this.moon = createSunLight(MOON, { color: [.58, .73, 1], intensity: 3.1, resolution: low ? 1024 : quality === 'high' ? 4096 : 2048, near: 100, far: 230, reach: .55 })
    this.group.add(this.sea.mesh, this.spray.points, this.moon.light, this.moon.light.target)
    this.exit = createReturnMirage(MAUSOLEUM_RETURN_GATE); this.scene.add(this.exit.group)

    this.envTarget = this.sky.environment(this.renderer)
    yield
    this.scene.environment = this.envTarget.texture
    this.scene.environmentIntensity = 1.7
    this.scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...HAZE), .0005)

    this.inverse = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(MAUSOLEUM.lon, MAUSOLEUM.lat, MAUSOLEUM.base)), new Matrix4())
    this.vector = new Cartesian3()
    this.ready = Promise.all([this.tomb.ready.catch(error => console.warn('The statues of Halicarnassus could not load.', error)), this.city.trees.ready.catch(error => console.warn('The trees of Halicarnassus could not load.', error))])
    this.pipeline = this.isSoftwareGl ? null : new WonderPipeline(this.renderer, this.scene, this.camera, {
      sun: MOON, air: HAZE, sunAir: [.13, .165, .24], density: .00042, falloff: .009,
      mist: .0022, mistTop: 16, shafts: .06, ao: 3.6, bloom: .30, grade: { uContrast: .42, uSaturation: 1.12 }, room: TOMB_AIR,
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
    this.scene.fog.density = this.pipelineOn ? 0 : .0005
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
    this.tomb.update(time, camera); this.city.update(time, camera); this.lamps.update(time); this.lanterns.update(time)
    for (const u of [this.lamps.uniforms, this.lanterns.uniforms]) u.uScale.value = pixels
    this.sea.update(time, camera, pilot, dt); this.fleet.update(time); this.spray.update(Math.min(.1, dt), pilot)
    this.moon.update(camera, dt)
    const { x, y, z } = camera.position, { cella, vault, chamber, tiers } = TOMB, ax = Math.abs(x), az = Math.abs(z)
    const indoors = (ax < cella.halfX && az < cella.halfZ && y > chamber.top && y < vault.to) || (y < chamber.top && ax < chamber.halfX && z > -chamber.halfZ && z < tiers[0].halfZ && (z < chamber.halfZ || ax < TOMB.door.half))
    this.renderer.toneMappingExposure += ((indoors ? 1.15 : 1.7) - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6)
    // the rooms can be seen only from inside or through a door
    this.tomb.inside.visible = indoors || Math.hypot(x, y - 60, z) < 420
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
    this.city.dispose(); this.sea.dispose(); this.moon.light.shadow.dispose(); this.mats.dispose()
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
