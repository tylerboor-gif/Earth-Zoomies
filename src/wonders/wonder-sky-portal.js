import * as THREE from 'three'
import { BABYLON } from './babylon-layout.js'
import { RHODES } from './rhodes-layout.js'
import { GIZA } from './giza-layout.js'
import { PHAROS } from './pharos-layout.js'
import { OLYMPIA } from './olympia-layout.js'
import { MAUSOLEUM } from './mausoleum-layout.js'
import { ARTEMIS } from './artemis-layout.js'
import { createPortalWindow } from './portal-window.js'

const METERS_PER_DEG_LAT = 111_195
const EARTH_DIAMETER = 12_742_000
const VISIBLE_RANGE = 3600

function wrappedLonDelta(lonA, lonB) {
  let diff = lonA - lonB
  if (diff > 180) diff -= 360
  if (diff < -180) diff += 360
  return diff
}

function createBeamMaterial(style, sharedTime) {
  const primaryHex = style === 'rhodes' ? '#38c8ff' : style === 'giza' ? '#ffcf54' : style === 'pharos' ? '#ff8f4a' : style === 'olympia' ? '#ffd98a' : style === 'mausoleum' ? '#b8d0ff' : style === 'artemis' ? '#ffc4d4' : '#3ee6d2'
  const accentHex = style === 'rhodes' ? '#ffd166' : style === 'giza' ? '#24b4cc' : style === 'pharos' ? '#7a6cff' : style === 'olympia' ? '#7fb4ff' : style === 'mausoleum' ? '#ffb45e' : style === 'artemis' ? '#a6e08c' : '#ffbf47'
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedTime,
      uOpacity: { value: 1 },
      uPrimary: { value: new THREE.Color(primaryHex) },
      uAccent: { value: new THREE.Color(accentHex) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uPrimary;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float facing = pow(abs(dot(normalize(vNormal), normalize(vViewPos))), 0.65);
        float ribbons = 0.55 + 0.45 * sin(vUv.x * 25.1327 + vUv.y * 10.0 - uTime * 2.4);
        float rise = 0.65 + 0.35 * sin(vUv.y * 18.0 - uTime * 3.1);
        float vertical = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
        vec3 col = mix(uPrimary, uAccent, 0.45 + 0.45 * sin(vUv.y * 6.28 - uTime * 1.4));
        float alpha = facing * ribbons * rise * vertical * 0.24 * uOpacity;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

function buildPortalAssembly(config, style, sharedTime) {
  const holder = new THREE.Group()
  holder.name = `${style}-portal-assembly`
  holder.visible = false

  // 1. Upper Sky Mirage Portal (matches high-altitude sky gate)
  const skyHolder = new THREE.Group()
  skyHolder.rotation.x = config.tilt
  holder.add(skyHolder)

  const discMat = createPortalWindow(style, sharedTime, config.radiusX / config.radiusY)
  const skyDiscGeo = new THREE.PlaneGeometry(config.radiusX * 2.35, config.radiusY * 2.35)
  const skyDisc = new THREE.Mesh(skyDiscGeo, discMat)
  skyDisc.frustumCulled = false
  skyDisc.renderOrder = 4
  skyHolder.add(skyDisc)

  const ringMat = new THREE.MeshStandardMaterial({
    color: style === 'rhodes' ? '#f7c95c' : '#f4c65c',
    metalness: 0.90,
    roughness: 0.22,
    emissive: style === 'rhodes' ? '#6a4408' : '#6e430c',
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 1,
  })
  const outerGeo = new THREE.TorusGeometry(config.radiusX * 0.98, 1.35, 12, 64)
  const innerGeo = new THREE.TorusGeometry(config.radiusX * 0.90, 0.62, 10, 56)
  const outerRing = new THREE.Mesh(outerGeo, ringMat)
  const innerRing = new THREE.Mesh(innerGeo, ringMat)
  const aspectY = config.radiusY / config.radiusX
  outerRing.frustumCulled = false
  innerRing.frustumCulled = false
  // The rings turn inside the oval, so they keep to the edge of the window.
  const skyOval = new THREE.Group()
  skyOval.scale.set(1, aspectY, 1)
  skyOval.add(outerRing, innerRing)
  skyHolder.add(skyOval)

  // 2. Lower Ground / Harbor Accessible Mirage Archway (always visible even on foot or low flight!)
  const lowRadiusX = config.lowRadiusX ?? 28
  const lowRadiusY = config.lowRadiusY ?? 24
  const lowHeightOffset = (config.lowGateHeight ?? 26) - config.gateHeight
  const lowHolder = new THREE.Group()
  lowHolder.position.y = lowHeightOffset
  if (config.lowEast) { lowHolder.position.x = config.lowEast; lowHolder.rotation.y = Math.PI / 2 }
  holder.add(lowHolder)

  const lowDiscGeo = new THREE.PlaneGeometry(lowRadiusX * 2.3, lowRadiusY * 2.3)
  const lowDisc = new THREE.Mesh(lowDiscGeo, discMat)
  lowDisc.frustumCulled = false
  lowDisc.renderOrder = 4
  lowHolder.add(lowDisc)

  const lowRingGeo = new THREE.TorusGeometry(lowRadiusX * 0.97, 0.95, 10, 52)
  const lowRing = new THREE.Mesh(lowRingGeo, ringMat)
  lowRing.frustumCulled = false
  const lowOval = new THREE.Group()
  lowOval.scale.set(1, lowRadiusY / lowRadiusX, 1)
  lowOval.add(lowRing)
  lowHolder.add(lowOval)

  // 3. Shimmering Ground-to-Sky Mirage Vortex Pillar connecting ground -> lower gate -> sky portal
  const beamHeight = config.gateHeight + 45
  const beamGeo = new THREE.CylinderGeometry(16, 26, beamHeight, 24, 1, true)
  const beamMat = createBeamMaterial(style, sharedTime)
  const beam = new THREE.Mesh(beamGeo, beamMat)
  beam.position.y = -config.gateHeight + beamHeight * 0.5 - 6
  beam.frustumCulled = false
  beam.renderOrder = 3
  holder.add(beam)

  // Ground halo ring right over the ruins / harbor entrance
  const haloGeo = new THREE.TorusGeometry(30, 0.85, 8, 48)
  haloGeo.rotateX(Math.PI / 2)
  const halo = new THREE.Mesh(haloGeo, ringMat)
  halo.position.set(config.lowEast ?? 0, -config.gateHeight + 2.5, 0)
  halo.frustumCulled = false
  holder.add(halo)

  return {
    style,
    config,
    holder,
    outerRing,
    innerRing,
    lowRing,
    halo,
    discMat,
    ringMat,
    beamMat,
    geometries: [skyDiscGeo, outerGeo, innerGeo, lowDiscGeo, lowRingGeo, beamGeo, haloGeo],
    materials: [discMat, ringMat, beamMat],
  }
}

// Always-visible Three.js Real-World Sky + Ground Mirage Portals for every Ancient Wonder.
// Works seamlessly over both Google Maps Photorealistic 3D AND Open Scenery!
export class WonderSkyPortals {
  constructor() {
    this.root = new THREE.Group()
    this.root.name = 'wonder-sky-portals'
    this.root.visible = false

    this.sharedTime = { value: 0 }
    this.portals = {
      babylon: buildPortalAssembly(BABYLON, 'babylon', this.sharedTime),
      rhodes: buildPortalAssembly(RHODES, 'rhodes', this.sharedTime),
      giza: buildPortalAssembly(GIZA, 'giza', this.sharedTime),
      pharos: buildPortalAssembly(PHAROS, 'pharos', this.sharedTime),
      olympia: buildPortalAssembly(OLYMPIA, 'olympia', this.sharedTime),
      mausoleum: buildPortalAssembly(MAUSOLEUM, 'mausoleum', this.sharedTime),
      artemis: buildPortalAssembly(ARTEMIS, 'artemis', this.sharedTime),
    }
    for (const portal of Object.values(this.portals)) {
      this.root.add(portal.holder)
    }

    this.fpScene = new THREE.Scene()
    this.fpScene.add(new THREE.HemisphereLight(0xfff1d4, 0x7c5d3a, 2.2))
    const fpSun = new THREE.DirectionalLight(0xffe0a6, 2.4)
    fpSun.position.set(-40, 70, 50)
    this.fpScene.add(fpSun)
    this.fpCamera = new THREE.PerspectiveCamera(45, 1, 0.3, 4500)
    this.fpTarget = new THREE.Vector3()
    this.active = false
  }

  update(dt, { inRealm = false, worldView = null, portalAltitudes = null, paused = false } = {}) {
    if (!paused) this.sharedTime.value += dt
    if (inRealm || !worldView || !portalAltitudes) {
      this.active = false
      this.root.visible = false
      return false
    }

    const t = this.sharedTime.value
    const lonMeters = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(worldView.lat * Math.PI / 180))
    let anyVisible = false

    for (const [key, portal] of Object.entries(this.portals)) {
      const portalAltitude = portalAltitudes[key]
      if (!Number.isFinite(portalAltitude)) {
        portal.holder.visible = false
        continue
      }
      const { config } = portal
      const dEast = wrappedLonDelta(config.lon, worldView.lon) * lonMeters
      const dNorth = (config.lat - worldView.lat) * METERS_PER_DEG_LAT
      const dAlt = portalAltitude - worldView.altitude
      const distance = Math.hypot(dEast, dNorth, dAlt)

      if (!Number.isFinite(distance) || distance > VISIBLE_RANGE) {
        portal.holder.visible = false
        continue
      }

      const fade = 1 - THREE.MathUtils.smoothstep(distance, VISIBLE_RANGE * 0.72, VISIBLE_RANGE)
      portal.discMat.uniforms.uOpacity.value = fade
      portal.beamMat.uniforms.uOpacity.value = fade
      portal.ringMat.opacity = fade
      portal.outerRing.rotation.z = t * 0.16
      portal.innerRing.rotation.z = -t * 0.28
      portal.lowRing.rotation.z = -t * 0.22
      portal.halo.rotation.z = t * 0.14

      const curvatureDrop = (dEast * dEast + dNorth * dNorth) / EARTH_DIAMETER
      portal.holder.position.set(dEast, dAlt - curvatureDrop, -dNorth)
      portal.holder.visible = fade > 0.01
      if (portal.holder.visible) anyVisible = true
    }

    this.active = anyVisible
    this.root.visible = anyVisible
    return anyVisible
  }

  mountInChaseScene(chaseScene, footLevel, bodyHeading) {
    if (this.root.parent !== chaseScene) chaseScene.add(this.root)
    this.root.position.set(0, footLevel, 0)
    this.root.rotation.set(0, bodyHeading, 0)
  }

  renderFirstPerson(renderer, aspect, worldView) {
    if (!this.active || !worldView) return
    if (this.root.parent !== this.fpScene) this.fpScene.add(this.root)
    this.root.position.set(0, 0, 0)
    this.root.rotation.set(0, 0, 0)
    this.fpCamera.aspect = aspect
    this.fpCamera.fov = Math.max(10, Math.min(120, worldView.fov || 45))
    this.fpCamera.updateProjectionMatrix()
    this.fpCamera.position.fromArray(worldView.position)
    this.fpCamera.up.fromArray(worldView.up)
    this.fpTarget.fromArray(worldView.direction).add(this.fpCamera.position)
    this.fpCamera.lookAt(this.fpTarget)
    renderer.render(this.fpScene, this.fpCamera)
  }

  dispose() {
    this.root.removeFromParent()
    for (const portal of Object.values(this.portals)) {
      for (const g of portal.geometries) g.dispose()
      for (const m of portal.materials) m.dispose()
    }
  }
}
