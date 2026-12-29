import {
  Cartesian2, Cartesian3, Cartesian4, Math as CesiumMath, Matrix4, PixelDatatype, PixelFormat, Sampler, Texture, Texture3D,
  TextureMagnificationFilter, TextureMinificationFilter, TextureWrap,
} from 'cesium'
import { Surfaces } from './surfaces/library.js'

const BASE = `${import.meta.env?.BASE_URL ?? './'}world/light/`
// Clouds and waves repeat after this many metres, so positions can wrap around and stay precise.
export const SKY_TILE = 16384
const CLOUD_BASE = 1750, CLOUD_DEPTH = 950
// Clouds thin out on the way to space.
const CLOUD_TOP_VIEW = 9000, CLOUD_LAST_VIEW = 14000
const WIND = [7.5, 3.2]
const METRES_PER_DEGREE = 111195
const wrap = value => ((value % SKY_TILE) + SKY_TILE) % SKY_TILE
const IDENTITIES = Array.from({ length: 4 }, () => Matrix4.clone(Matrix4.IDENTITY))
const NO_SPLITS = [new Cartesian4(), new Cartesian4()]

async function picture(name) {
  const response = await fetch(`${BASE}${name}.png`)
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`)
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

// The cube of cloud detail is stored as eight by eight slices in one picture.
function cubeOf(image) {
  const size = image.width / 8
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = image.width
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, image.width, image.height)
  const cube = new Uint8Array(size ** 3)
  for (let z = 0, at = 0; z < size; z++) {
    const left = z % 8 * size, top = (z >> 3) * size
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) cube[at++] = data[((top + y) * image.width + left + x) * 4]
  }
  return { cube, size }
}

/**
 * The light that everything outdoors shares: the sun's shadow map, the clouds that drift over
 * the land, and the flyer's own shadow. The matching GLSL is sunShared, below.
 */
export class Daylight {
  constructor(scene) {
    this.scene = scene
    this.spot = new Cartesian4()
    this.clouds = new Cartesian4(CLOUD_BASE, CLOUD_DEPTH, 0, 0)
    this.state = new Cartesian4()
    this.pilot = new Cartesian4()
    this.pilotAxis = new Cartesian3(0, 0, 1)
    // The depth of the nearest streets in this frame, see city/front-pass.js.
    this.front = undefined
    this.frontState = new Cartesian2()
    this.floor = undefined
    this.wind = [0, 0]
    this.softness = 8
    this.began = performance.now()
    this.surfaces = new Surfaces()
    this.pictures = Promise.all(['waves', 'cloud-cover', 'cloud-billows'].map(picture)).then(images => { this.images = images })
      .catch(error => console.warn('The clouds and waves could not load.', error))
  }

  // One clock for the waves, in the ground and in what they mirror.
  get time() {
    return (performance.now() - this.began) / 1000 % 3600
  }

  upload(context) {
    this.surfaces.upload(context)
    if (this.textures || !this.images) return
    const repeat = image => {
      const texture = new Texture({ context, source: image, flipY: false, sampler: new Sampler({ wrapS: TextureWrap.REPEAT, wrapT: TextureWrap.REPEAT,
        minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 }) })
      texture.generateMipmap()
      return texture
    }
    const [waves, cover, billows] = this.images
    const { cube, size } = cubeOf(billows)
    this.textures = {
      waves: repeat(waves), cover: repeat(cover),
      billows: new Texture3D({ context, width: size, height: size, depth: size, flipY: false, pixelFormat: PixelFormat.RED, pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
        source: { arrayBufferView: cube, width: size, height: size, depth: size },
        sampler: new Sampler({ wrapR: TextureWrap.REPEAT, wrapS: TextureWrap.REPEAT, wrapT: TextureWrap.REPEAT,
          minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR }) }),
    }
    for (const image of this.images) image.close()
    this.images = undefined
  }

  /** Follow the camera over the land, so that clouds and waves stay where they are when the ground is rebuilt around it. */
  update({ lat, lon, ground, height, dt, reach, volume }) {
    const { last, spot } = this
    if (last) {
      let turn = lon - last.lon
      if (turn > 180) turn -= 360
      if (turn < -180) turn += 360
      spot.x = wrap(spot.x + turn * METRES_PER_DEGREE * Math.cos(CesiumMath.toRadians(lat)))
      spot.y = wrap(spot.y + (lat - last.lat) * METRES_PER_DEGREE)
    }
    this.last = { lat, lon }
    this.wind[0] = wrap(this.wind[0] + WIND[0] * dt)
    this.wind[1] = wrap(this.wind[1] + WIND[1] * dt)
    spot.z = this.wind[0]
    spot.w = this.wind[1]
    if (Number.isFinite(ground)) {
      // Clouds stand higher over high country, and settle slowly so that nobody sees them move.
      const far = this.floor === undefined || Math.abs(ground - this.floor) > 1200
      this.floor = far ? ground : this.floor + (ground - this.floor) * (1 - Math.exp(-dt / 40))
    }
    this.clouds.x = (this.floor ?? 0) + CLOUD_BASE
    this.clouds.z = this.textures ? 1 - CesiumMath.clamp((height - CLOUD_TOP_VIEW) / (CLOUD_LAST_VIEW - CLOUD_TOP_VIEW), 0, 1) : 0
    this.clouds.w = volume && this.textures ? 1 : 0
    this.state.x = reach
    this.state.z = this.softness
  }

  /** Where the flyer is, in metres east, north and up of the camera, and which way his body lies. */
  setPilot(offset, axis) {
    if (!offset) {
      this.pilot.w = 0
      return
    }
    Cartesian4.fromElements(offset.x, offset.y, offset.z, 1, this.pilot)
    Cartesian3.clone(axis, this.pilotAxis)
  }

  /** Uniforms for a material that includes sunShared. */
  uniforms(context) {
    const { shadowMap } = this.scene
    const blank = () => context.defaultTexture
    const on = () => this.state.x > 0 && shadowMap.enabled && shadowMap._shadowMapTexture
    return {
      ...this.surfaces.uniforms(context),
      u_sunMap: () => on() ? shadowMap._shadowMapTexture : context.defaultTexture,
      u_sunCascades: () => on() ? shadowMap._cascadeMatrices : IDENTITIES,
      u_sunSplits: () => on() ? shadowMap._cascadeSplits : NO_SPLITS,
      u_sunState: () => {
        this.state.y = on() ? 1 / shadowMap._textureSize.x : 0
        return this.state
      },
      u_sunMapped: () => on() ? 1 : 0,
      u_spot: () => this.spot,
      u_front: () => this.front ?? context.defaultTexture,
      u_frontState: () => {
        this.frontState.x = this.front ? 1 : 0
        this.frontState.y = this.scene.msaaSamples > 1 ? 1 : 0
        return this.frontState
      },
      u_clouds: () => this.clouds,
      u_pilot: () => this.pilot,
      u_pilotAxis: () => this.pilotAxis,
      u_heavens: () => this.textures?.cover ?? blank(),
      u_waves: () => this.textures?.waves ?? blank(),
    }
  }

  destroy() {
    for (const texture of Object.values(this.textures ?? {})) texture.destroy()
    for (const image of this.images ?? []) image.close()
    this.textures = this.images = undefined
  }
}

// The colour of the sky along a ray, without clouds. Air, water, glass and the sky itself agree on it.
export const skyShared = `
const vec3 SUN_COLOUR = vec3(1.0, .775, .495) * 6.60;
// Shade is lit by a blue sky from above and by warm, sunlit ground from below.
const vec3 SKY_COLOUR = vec3(.585, .650, .755) * .95;
const vec3 BOUNCE_COLOUR = vec3(.60, .49, .32) * .62;

vec3 horizonLight(float sun) {
  return mix(vec3(.68, .79, .93), vec3(1.46, 1.13, .78), pow(max(sun, 0.0), 4.0) * .80);
}

vec3 skyAt(vec3 ray, vec3 toSun) {
  float up = max(ray.z, 0.0), sun = max(dot(ray, toSun), 0.0);
  vec3 low = horizonLight(sun);
  vec3 sky = mix(low, vec3(.315, .505, .80), 1.0 - exp(-up * 4.6));
  sky = mix(sky, vec3(.090, .215, .50), smoothstep(.15, 1.0, up));
  return sky + SUN_COLOUR * (pow(sun, 60.0) * .085 + pow(sun, 9.0) * .030);
}

// How the light of a scene is written into the frame. It is a curve that never reaches its end, so
// picture.js can turn it back into light, with the sun still brighter than white. Screens that only
// get this far see a plain film look.
vec3 toDisplay(vec3 x) {
  x = min(x, vec3(40.0)) * .72;
  x = (x * (2.51 * x + .13)) / (x * (2.43 * x + .63) + .15);
  return pow(max(x, 0.0), vec3(1.0 / 2.2));
}
vec3 fromDisplay(vec3 y) {
  y = min(pow(max(y, 0.0), vec3(2.2)), vec3(1.0305));
  vec3 a = 2.43 * y - 2.51, b = .63 * y - .13, c = .15 * y;
  return (-b - sqrt(max(b * b - 4.0 * a * c, 0.0))) / (2.0 * a) / .72;
}
`

// How much cumulus stands over a spot, from the repeating map.
export const cloudShared = `
const float SKY_TILE = ${SKY_TILE.toFixed(1)};

float cloudCover(sampler2D heavens, vec2 at, float level) {
  vec2 uv = at / SKY_TILE;
  float broad = textureLod(heavens, uv, level).r, ragged = textureLod(heavens, uv * 4.0 + .37, level + 1.0).g;
  return broad * .84 + ragged * .16;
}
`

/**
 * Shadows for materials in a place's own metres. Needs u_camera, u_sun, u_curve and czm_modelView.
 * Shade only takes the sunlight away: multiply SUN_COLOUR by sunReach, and leave skyLight alone.
 */
export const sunShared = `${cloudShared}
uniform highp sampler2D u_sunMap;
uniform mat4 u_sunCascades[4];
uniform vec4 u_sunSplits[2];
// Reach in metres, or zero without a shadow map. Size of a texel. Samples for each pixel.
uniform vec4 u_sunState;
// East and north of the camera in the repeating sky, then how far the wind has blown.
uniform vec4 u_spot;
// Base, depth, amount, and one when clouds are drawn in the round.
uniform vec4 u_clouds;
uniform vec4 u_pilot;
uniform vec3 u_pilotAxis;
uniform sampler2D u_heavens;
uniform sampler2D u_waves;

float cloudShade(vec3 p) {
  float rise = u_clouds.x + 150.0 - p.z;
  if (rise < 0.0 || u_clouds.z <= 0.0) return 1.0;
  vec2 at = p.xy - u_camera.xy + u_spot.xy + u_spot.zw + u_sun.xy / u_sun.z * rise;
  return 1.0 - .74 * u_clouds.z * smoothstep(.67, .85, cloudCover(u_heavens, at, 1.6));
}

// The flyer, as a rounded rod between the light and the ground.
float pilotShade(vec3 p) {
  if (u_pilot.w < .5) return 1.0;
  vec3 from = u_camera + u_pilot.xyz - p;
  float along = dot(from, u_sun);
  vec3 aside = from - u_sun * along;
  if (along < 0.0 || dot(aside, aside) > 4.0) return 1.0;
  vec3 axis = u_pilotAxis - u_sun * dot(u_pilotAxis, u_sun);
  float reach = clamp(-dot(aside, axis) / max(dot(axis, axis), .001), -.62, .62);
  float gap = length(aside + axis * reach), soft = .035 + along * .016;
  float body = .21 + .06 * smoothstep(-.4, .4, reach);
  return mix(1.0, smoothstep(body - soft, body + soft, gap), 1.0 / (1.0 + along * along * .0006));
}

// Soft where the thing that casts the shadow is far off, and crisp where it touches.
float castShade(vec3 p, vec3 n) {
#ifdef SHADOW_MAP
  return 1.0;
#else
  if (u_sunState.x <= 0.0) return 1.0;
  vec3 local = vec3(p.x * (1.0 - p.y * u_curve.x), p.y + p.x * p.x * u_curve.x * .5, p.z - dot(p.xy, p.xy) * u_curve.y);
  vec3 eye = (czm_modelView * vec4(local, 1.0)).xyz;
  float depth = -eye.z, reach = u_sunSplits[1].w;
  if (depth > reach || depth < 0.0) return 1.0;
  float grit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float hazy = depth * (1.0 + (grit - .5) * .12);
  int slice = hazy > u_sunSplits[1].z ? 3 : hazy > u_sunSplits[1].y ? 2 : hazy > u_sunSplits[1].x ? 1 : 0;
  mat4 m = u_sunCascades[slice];
  vec3 r0 = vec3(m[0][0], m[1][0], m[2][0]), r1 = vec3(m[0][1], m[1][1], m[2][1]), r2 = vec3(m[0][2], m[1][2], m[2][2]);
  vec2 scale = vec2(length(r0), length(r1));
  float deep = length(r2), texel = u_sunState.y / min(scale.x, scale.y);
  vec3 normal = normalize(mat3(czm_modelView) * n);
  vec3 at = (m * vec4(eye + normal * (texel * 1.1 + .012), 1.0)).xyz;
  // How the lit surface itself slopes across the map, so that wide samples do not shade it.
  float facing = dot(normal, r2) / (deep * deep);
  vec2 slope = -vec2(dot(normal, r0), dot(normal, r1)) / (scale * scale) / (abs(facing) < .12 / deep ? .12 / deep * sign(facing + 1e-9) : facing);
  vec2 low = vec2(float(slice % 2), float(slice / 2)) * .5 + u_sunState.y, high = low + .5 - u_sunState.y * 2.0;
  float turn = grit * 6.2832, bias = (texel * .35 + .012) * deep;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  float search = clamp(texel * 4.0, .55, 3.0), blocked = 0.0, blockers = 0.0;
  // With four looks, a spot in the thin shade of leaves often finds no leaf at all and shines out as a white dot.
  // On smooth car paint even a few of those dots show, so it always takes the full number.
#ifdef SMOOTH_SHADE
  float looks = 9.0;
#else
  float looks = u_sunState.z < 7.5 ? 4.0 : 9.0;
#endif
  for (int i = 0; i < 9; i++) {
    if (float(i) >= looks) break;
    float r = sqrt((float(i) + .5) / looks), a = float(i) * 2.39996;
    vec2 d = spin * vec2(cos(a), sin(a)) * r * search * scale;
    float found = textureLod(u_sunMap, clamp(at.xy + d, low, high), 0.0).r, here = at.z + clamp(dot(d, slope), -.02, .02) - bias;
    if (found < here) {
      blocked += here - found;
      blockers += 1.0;
    }
  }
  // Most ground is wholly in the sun or wholly out of it, and needs no closer look.
  float edge = smoothstep(reach * .8, reach, depth);
  if (blockers < .5) return 1.0;
  float gap = blocked / blockers / deep;
  // Wide enough to melt the steps of the map and the holes between leaves into one soft shade.
  float wide = clamp(gap * .021 + texel * .9, texel * 1.9, search);
  if (blockers > looks - .5 && wide < search * .6) return edge;
#ifdef SMOOTH_SHADE
  float lit = 0.0, count = max(u_sunState.z, 9.0);
#else
  float lit = 0.0, count = u_sunState.z;
#endif
  for (int i = 0; i < 12; i++) {
    if (float(i) >= count) break;
    float r = sqrt((float(i) + .5) / count), a = float(i) * 2.39996;
    vec2 d = spin * vec2(cos(a), sin(a)) * r * wide * scale;
    lit += step(at.z + clamp(dot(d, slope), -.02, .02) - bias, textureLod(u_sunMap, clamp(at.xy + d, low, high), 0.0).r);
  }
  return mix(lit / count, 1.0, edge);
#endif
}

// The share of sunlight that arrives. Skips the map where the surface faces away from the sun.
float sunReach(vec3 p, vec3 n) {
#ifdef SHADOW_MAP
  return 1.0;
#else
  if (dot(n, u_sun) <= 0.0) return 0.0;
  return min(castShade(p, n), pilotShade(p)) * cloudShade(p);
#endif
}

// The same for leaves, which let light through from behind. Crowns cover the screen many times
// over, so they ask the map only a few times and leave soft edges to the broken shape of the leaves.
float leafReach(vec3 p) {
#ifdef SHADOW_MAP
  return 1.0;
#else
  float lit = 1.0;
  if (u_sunState.x > 0.0) {
    vec3 local = vec3(p.x * (1.0 - p.y * u_curve.x), p.y + p.x * p.x * u_curve.x * .5, p.z - dot(p.xy, p.xy) * u_curve.y);
    vec3 eye = (czm_modelView * vec4(local, 1.0)).xyz;
    float depth = -eye.z, reach = u_sunSplits[1].w;
    if (depth < reach && depth > 0.0) {
      int slice = depth > u_sunSplits[1].z ? 3 : depth > u_sunSplits[1].y ? 2 : depth > u_sunSplits[1].x ? 1 : 0;
      vec3 at = (u_sunCascades[slice] * vec4(eye, 1.0)).xyz;
      float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 3.1416;
      vec2 d = vec2(cos(turn), sin(turn)) * u_sunState.y * 1.3;
      lit = (step(at.z - .0002, textureLod(u_sunMap, at.xy + d, 0.0).r) + step(at.z - .0002, textureLod(u_sunMap, at.xy - d, 0.0).r)) * .5;
      lit = mix(lit, 1.0, smoothstep(reach * .8, reach, depth));
    }
  }
  return lit * cloudShade(p);
#endif
}

// One where the shadow map draws, zero beyond it, where the baked shade of trees takes over.
float sunMapped(float range) { return u_sunState.x <= 0.0 ? 0.0 : 1.0 - smoothstep(u_sunState.x * .55, u_sunState.x * .8, range); }
`
