import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import { N8AOPass } from 'n8ao'

// Camera look shared by the wonders: contact shading, air you can see, sun shafts, bloom, film grade.
const AirShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, uInverse: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunUv: { value: new THREE.Vector3() }, uAir: { value: new THREE.Color() }, uSunAir: { value: new THREE.Color() },
    uDensity: { value: .0005 }, uFalloff: { value: .012 }, uMist: { value: 0 }, uMistTop: { value: 20 }, uShafts: { value: .3 }, uClock: { value: 0 }, uAspect: { value: 1 }, uClear: { value: 0 },
    uBeamAt: { value: new THREE.Vector3() }, uBeam: { value: new THREE.Vector3(1, 0, 0) }, uBeamLight: { value: new THREE.Color(0, 0, 0) },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uInverse; uniform vec3 uEye, uSun, uSunUv, uAir, uSunAir, uBeamAt, uBeam, uBeamLight;
    uniform float uDensity, uFalloff, uMist, uMistTop, uShafts, uClock, uAspect, uClear; varying vec2 vUv;
    float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + 1.), f.x), f.y), f.z); }
    // Light scattered by a searchlight: solved at the point where the view passes closest to its axis.
    float shaft(vec3 eye, vec3 ray, float far, vec3 axis, float grain) {
      vec3 w = eye - uBeamAt; float b = dot(ray, axis), d = dot(ray, w), e = dot(axis, w), k = max(1. - b * b, .0004);
      float t = clamp((b * e - d) / k, 0., far), s = e + t * b;
      if (s < 0.) { t = clamp(-e / (abs(b) < .001 ? .001 : b), 0., far); s = max(0., e + t * b); }
      float wide = 1.7 + s * .028, gap = length(w + ray * t - axis * s) / wide;
      float path = min(wide / sqrt(k), 26. + wide * 3.) * (1. - exp(-(far - t) / wide));
      vec3 p = eye + ray * (t + (grain - .5) * wide);
      float dust = .55 + .9 * n3(p * .045 - vec3(uClock * .35, uClock * .05, 0.)) * n3(p * .16 + vec3(uClock * .5, 0., 0.));
      return exp(-gap * gap * 1.8) * path / (wide * wide) * (3. + s * .03) * exp(-s * .0019) * smoothstep(1.5, 9., s) * dust;
    }
    /*ROOM*/
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      float depth = texture2D(tDepth, vUv).x;
      vec4 w = uInverse * vec4(vUv * 2. - 1., depth * 2. - 1., 1.);
      vec3 to = w.xyz / w.w - uEye;
      float dist = length(to); vec3 ray = to / dist;
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      float toward = max(dot(ray, uSun), 0.);
      vec3 air = mix(uAir, uSunAir, pow(toward, 5. + uClear * 9.) * .85);
      float thin = 1. - uClear * pow(toward, 1.5);      // how much of the haze is left where the view turns to the sun
      if (depth < .999997) {
        float dy = to.y * uFalloff;
        float optical = uDensity * exp(-max(uEye.y, 0.) * uFalloff) * dist * thin * (abs(dy) > 1e-3 ? (1. - exp(-dy)) / dy : 1.);
        col = mix(col, air, 1. - exp(-optical));
      }
      if (uMist > 0.) {
        // Drifting low haze, marched in a handful of dithered steps.
        float reach = min(dist, 900.), sum = 0.;
        for (int i = 0; i < 7; i++) {
          float t = reach * pow((float(i) + grain) / 7., 1.6);
          vec3 p = uEye + ray * t;
          float low = exp(-max(p.y, 0.) / uMistTop);
          sum += low * smoothstep(.42, .82, n3(p * vec3(.011, .03, .011) + vec3(uClock * .03, 0., uClock * .015)) * .65 + n3(p * vec3(.04, .08, .04)) * .35) * reach / 7.;
        }
        col = mix(col, air * 1.02, (1. - exp(-sum * uMist * thin)) * .8);
      }
      if (uSunUv.z > 0.) {
        vec2 step2 = (uSunUv.xy - vUv) / 22.; float glow = 0.;
        vec2 at = vUv + step2 * grain;
        for (int i = 0; i < 22; i++) { glow += step(.999997, texture2D(tDepth, clamp(at, 0., 1.)).x) * (1. - float(i) / 30.); at += step2; }
        vec2 off = (uSunUv.xy - vUv) * vec2(uAspect, 1.);
        col += uSunAir * (glow / 22.) * uShafts * uSunUv.z * exp(-dot(off, off) * (2.2 + uClear * 6.)) * (depth < .999997 ? 1. - uClear * .85 : 1.);
      }
      if (uBeamLight.r > 0.) {
        float far = depth < .999997 ? dist : 2600.;
        col += uBeamLight * (shaft(uEye, ray, far, uBeam, grain) + .22 * shaft(uEye, ray, far, normalize(vec3(-uBeam.x, uBeam.y, -uBeam.z)), grain));
      }
      #ifdef AIR_ROOM
        // Light hanging in the air of one room, marched only where the view passes through it.
        vec3 ra = (uRoomLo - uEye) / ray, rb = (uRoomHi - uEye) / ray, rn = min(ra, rb), rf = max(ra, rb);
        float t0 = max(max(rn.x, max(rn.y, rn.z)), 0.), t1 = min(min(rf.x, min(rf.y, rf.z)), dist);
        if (t1 > t0) {
          float ds = (t1 - t0) / 14.; vec3 sum = vec3(0.);
          for (int i = 0; i < 14; i++) sum += roomLight(uEye + ray * (t0 + (float(i) + grain) * ds));
          col += sum * ds;
        }
      #endif
      gl_FragColor = vec4(col, tex.a);
    }`,
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uContrast: { value: .2 }, uSaturation: { value: 1.12 }, uShadow: { value: new THREE.Color(.97, .99, 1.04) }, uLight: { value: new THREE.Color(1.03, 1., .96) }, uClock: { value: 0 } },
  vertexShader: AirShader.vertexShader,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uContrast, uSaturation, uClock; uniform vec3 uShadow, uLight; varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv); vec3 c = tex.rgb;
      c = mix(c, c * c * (3. - 2. * c), uContrast);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, uSaturation) * mix(uShadow, uLight, smoothstep(.1, .8, l));
      vec2 p = vUv * 2. - 1.; c *= 1. - smoothstep(.7, 1.7, length(p)) * .26;
      c += (fract(sin(dot(gl_FragCoord.xy + fract(uClock) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .014;
      gl_FragColor = vec4(clamp(c, 0., 1.), tex.a);
    }`,
}

export class WonderPipeline {
  constructor(renderer, scene, camera, { sun, air, sunAir, density, falloff, mist = 0, mistTop = 20, shafts = .3, ao = 5, bloom = .12, clear = 0, grade = {}, room = null }) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.sun = sun
    this.composer = new EffectComposer(renderer)
    this.ao = new N8AOPass(scene, camera, 1280, 720)
    this.ao.configuration.aoRadius = ao
    this.ao.configuration.distanceFalloff = 1
    this.ao.configuration.intensity = 3
    this.ao.configuration.color = new THREE.Color(.05, .035, .025)
    this.ao.configuration.halfRes = true
    this.ao.configuration.gammaCorrection = false
    this.ao.configuration.transparencyAware = false
    // room: { lo, hi, light } lets a wonder fill one indoor space with its own lit air.
    this.air = new ShaderPass(room ? {
      ...AirShader, defines: { AIR_ROOM: '' }, uniforms: { ...AirShader.uniforms, uRoomLo: { value: new THREE.Vector3(...room.lo) }, uRoomHi: { value: new THREE.Vector3(...room.hi) } },
      fragmentShader: AirShader.fragmentShader.replace('/*ROOM*/', `uniform vec3 uRoomLo, uRoomHi; ${room.light}`),
    } : AirShader)
    const u = this.air.uniforms
    u.uSun.value.copy(sun); u.uAir.value.setRGB(...air); u.uSunAir.value.setRGB(...sunAir)
    u.uDensity.value = density; u.uFalloff.value = falloff; u.uMist.value = mist; u.uMistTop.value = mistTop; u.uShafts.value = shafts; u.uClear.value = clear
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), bloom, .55, 1.1)
    this.grade = new ShaderPass(GradeShader)
    for (const [key, value] of Object.entries(grade)) this.grade.uniforms[key].value = value
    for (const pass of [this.ao, this.air, this.bloom, new OutputPass(), this.grade, new SMAAPass()]) this.composer.addPass(pass)
    this.point = new THREE.Vector3(); this.matrix = new THREE.Matrix4()
    this.setQuality('balanced')
  }

  setQuality(quality) {
    const high = quality === 'high'
    this.ao.setQualityMode(high ? 'Medium' : 'Low')
    this.ao.configuration.halfRes = true
    const samples = high ? 4 : 2
    if (this.ao.beautyRenderTarget.samples !== samples) { this.ao.beautyRenderTarget.dispose(); this.ao.beautyRenderTarget.samples = samples }
  }

  setPixelRatio(value) { this.composer.setPixelRatio(value) }
  setSize(width, height) { this.composer.setSize(width, height); this.air.uniforms.uAspect.value = width / height }

  render(time = 0) {
    const { camera } = this, u = this.air.uniforms
    camera.updateMatrixWorld()
    u.tDepth.value = this.ao.beautyRenderTarget.depthTexture
    u.uInverse.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
    u.uEye.value.copy(camera.position); u.uClock.value = time; this.grade.uniforms.uClock.value = time
    const p = this.point.copy(this.sun).multiplyScalar(1000).add(camera.position).project(camera)
    const ahead = this.sun.dot(camera.getWorldDirection(new THREE.Vector3()))
    u.uSunUv.value.set(p.x * .5 + .5, p.y * .5 + .5, THREE.MathUtils.smoothstep(ahead, .05, .5))
    this.composer.render()
  }

  /** The shaders of all passes, to be made before their first use. */
  get materials() {
    const found = new Set(), look = (value, deep) => {
      if (value?.isMaterial) found.add(value)
      else if (Array.isArray(value)) for (const item of value) look(item, deep)
      else if (deep && value && typeof value === 'object' && !value.isScene && !value.isTexture && !value.isWebGLRenderTarget) for (const item of Object.values(value)) look(item, deep - 1)
    }
    for (const pass of this.composer.passes) look(pass, 3)
    return [...found]
  }

  /** Let the passes run for the first time one after the other. */
  * warmUp() {
    const { composer } = this, { passes } = composer
    composer.renderToScreen = false
    try {
      for (let i = 0; i < passes.length; i++) {
        passes.forEach((pass, j) => { pass.enabled = j <= i })
        this.render()
        yield
      }
    } finally {
      composer.renderToScreen = true
      for (const pass of passes) pass.enabled = true
    }
  }

  dispose() { for (const pass of this.composer.passes) pass.dispose?.(); this.composer.dispose() }
}
