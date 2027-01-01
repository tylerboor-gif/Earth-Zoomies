// Draws the scene of look.mjs. The code of each material is the one in ZoomiesWorld_setup.py, read as GLSL.
const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
canvas.width = innerWidth
canvas.height = innerHeight
gl.getExtension('EXT_texture_filter_anisotropic')
const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
const { pieces, copies, materials } = await (await fetch('scene.json')).json(), scene = await (await fetch('scene.bin')).arrayBuffer()

// Hour 16:30 in June, as ZoomiesGlobe sets it. Light in units where a white wall in full sun gives back 1.
const LIGHT = { sun: [-.80, .10, .59], sunColour: [1.00, .91, .78], sky: [.21, .235, .265], ground: [.17, .15, .13], exposure: 1.8, ...window.LIGHT }

const HLSL = `
#define float2 vec2
#define float3 vec3
#define float4 vec4
#define lerp mix
#define frac fract
#define ddx dFdx
#define ddy dFdy
#define fmod mod
#define saturate(x) clamp(x, 0.0, 1.0)
#define static
float Pow(float a, float b) { return pow(a, b); }
vec2 Pow(vec2 a, float b) { return pow(a, vec2(b)); }
vec3 Pow(vec3 a, float b) { return pow(a, vec3(b)); }
vec3 Pow(vec3 a, vec3 b) { return pow(a, b); }
#define pow Pow
#define Texture2DSample(T, S, UV) texture(T, UV)
#define Texture2DSampleGrad(T, S, UV, X, Y) textureGrad(T, UV, X, Y)
#define Texture2DSampleLevel(T, S, UV, L) textureLod(T, UV, L)
`
const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
`
// The card of a far tree turns to the eye, and for its shadow to the sun, as TURN in the setup script has it.
const turning = () => {
  const found = (materials.M_TreeFar ?? []).find(({ inputs }) => inputs.Gaze)
  return found ? `#define lerp mix\n#define float2 vec2\n#define float3 vec3\n#define fmod mod\nuniform vec3 u_light; uniform float u_cast;\nvec3 turnTo(vec3 Raw, vec3 Tint, vec2 Corner, vec3 Gaze, float Shade, inout vec2 Leaf, inout vec3 Along, inout vec3 Upward, inout vec3 Toward) {\n${found.code}\n}\n` : ''
}
const VERTEX = (stand, far) => `${COMMON}
${far ? `${turning()}out vec3 v_along, v_upward, v_toward;` : ''}
layout(location=0) in vec3 place; layout(location=1) in vec4 st; layout(location=2) in vec4 normal; layout(location=3) in vec4 colour;
${stand ? 'layout(location=4) in vec4 where; layout(location=5) in vec4 more; layout(location=6) in float girth;' : ''}
uniform mat4 u_view; uniform vec3 u_eye; uniform float u_thick;
out vec3 v_place, v_normal; out vec4 v_st, v_colour, v_more;
void main() {
  vec3 p = place, n = normal.xyz; vec2 leaf = st.xy;
  v_more = vec4(0);
  ${stand ? `float c = cos(more.x), s = sin(more.x);
  ${far ? `vec3 gaze = u_cast > .5 ? u_light : u_eye - where.xyz; gaze = vec3(gaze.x * c + gaze.y * s, gaze.y * c - gaze.x * s, gaze.z);
  vec3 raw = vec3(p.x, -p.y, p.z) * 100.0, off = turnTo(raw, colour.rgb, st.xy, vec3(gaze.x, -gaze.y, gaze.z), u_cast, leaf, v_along, v_upward, v_toward) + raw; p = vec3(off.x, -off.y, off.z) / 100.0; mat3 back = mat3(c, s, 0, -s, c, 0, 0, 0, 1) * mat3(1, 0, 0, 0, -1, 0, 0, 0, 1) * where.w; v_along = back * v_along; v_upward = back * v_upward; v_toward = back * v_toward;` : ''}
  p *= vec3(girth, girth, where.w);
  p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z) + where.xyz;
  n = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  v_more = more;` : ''}
  p += n * u_thick * max(0.0, length(p - u_eye) * .0004 - .011);
  v_place = p - u_eye; v_normal = n; v_st = vec4(leaf, st.zw); v_colour = colour;
  gl_Position = u_view * vec4(v_place, 1);
}`
const DEPTH = `${COMMON} in vec4 v_st, v_colour, v_more; in vec3 v_place, v_normal; uniform sampler2D u_cut; uniform int u_masked; void main() {
  if (u_masked == 1) { float cell = floor(v_colour.g * 255.0 / 16.0 + .5), times = max(1.0, floor(v_colour.b * 255.0 / 60.0 + .5)); vec2 spot = v_st.xy * times, part = min(floor(spot), times - 1.0), i = spot - part; if (mod(part.x + part.y, 2.0) > .5) i.x = 1.0 - i.x;
    if (texture(u_cut, (vec2(mod(cell, 4.0), floor(cell / 4.0)) + clamp(i, .004, .996)) * .25).a < .42) discard; }
  if (u_masked == 2 && texture(u_cut, v_st.xy).a * 1.25 < .42) discard;
}`
const LIT = `
in vec3 v_place, v_normal; in vec4 v_st, v_colour, v_more;
uniform mat4 u_shadow[2]; uniform sampler2DShadow u_shade0, u_shade1; uniform vec3 u_sun, u_sunColour, u_sky, u_ground, u_eye; uniform float u_exposure, u_time; uniform vec2 u_fit;
out vec4 result;
vec3 skyAt(vec3 ray, float rough) {
  float up = ray.z;
  vec3 high = vec3(.10, .23, .55), low = vec3(.62, .72, .84);
  vec3 sky = mix(low, high, pow(clamp(up, 0.0, 1.0), .55)) * .75 + u_sunColour * pow(max(dot(ray, u_sun), 0.0), 8.0) * .35;
  vec3 land = u_ground * 2.0;
  return mix(land, sky, smoothstep(-.02 - rough * .6, .02 + rough * .6, up));
}
float shade(vec3 p, vec3 n) {
  for (int k = 0; k < 2; k++) {
    float texel = k == 0 ? .11 : .75;
    vec3 q = p + n * texel * 1.6;
    vec4 at = u_shadow[k] * vec4(q, 1); vec3 s = at.xyz * .5 + .5;
    if (max(abs(at.x), abs(at.y)) > .98) continue;
    float sum = 0.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) { vec3 t = vec3(s.xy + vec2(i, j) / 4096.0, s.z - .0006); sum += k == 0 ? texture(u_shade0, t) : texture(u_shade1, t); }
    return sum / 9.0;
  }
  return 1.0;
}
vec3 tone(vec3 c) {
  // Close to the film curve of Unreal.
  c *= u_exposure;
  mat3 a = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777), b = mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602);
  c = a * c; c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081); return clamp(b * c, 0.0, 1.0);
}
vec3 air(vec3 colour, vec3 ray, float away) { float k = 1.0 - exp(-away / 14000.0); return mix(colour, vec3(.60, .70, .82) * .8, k); }
void light(vec3 base, vec3 n, float rough, float metal, float specular, float open, vec3 through, vec3 glow) {
  float away = length(v_place); vec3 ray = v_place / away, h = normalize(u_sun - ray);
  float facing = dot(n, u_sun), ndl = max(facing, 0.0), ndv = max(dot(n, -ray), .001), ndh = max(dot(n, h), 0.0), vdh = max(dot(-ray, h), 0.0);
  float reach = shade(v_place + u_eye, normalize(v_normal));
  vec3 diffuse = base * (1.0 - metal), f0 = mix(vec3(.08 * specular), base, metal);
  float a = max(rough * rough, .02), a2 = a * a, d = ndh * ndh * (a2 - 1.0) + 1.0;
  float k = a * .5, vis = .25 / ((ndl * (1.0 - k) + k) * (ndv * (1.0 - k) + k));
  vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - vdh, 5.0);
  vec3 sun = u_sunColour * 3.1416 * reach;
  vec3 colour = sun * ndl * (diffuse / 3.1416 + min(a2 / (3.1416 * d * d), 40.0) * vis * fresnel);
  colour += through * (sun * max(-facing, 0.0) / 3.1416 + u_sky);
  vec3 around = mix(u_ground, u_sky, n.z * .5 + .5) * 1.25;
  colour += diffuse * around * open;
  vec3 env = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - ndv, 5.0);
  colour += env * skyAt(reflect(ray, n), rough) * mix(open, 1.0, .3);
  colour += glow;
  result = vec4(pow(tone(air(colour, ray, away)), vec3(1.0 / 2.2)), 1);
}
`
// Which HLSL input is what here.
const FEEDS = { Side: '1.0', Along: 'v_along', Upward: 'v_upward', Toward: 'v_toward', Sun: 'u_sun', Bounce: '0.0', Tint: 'v_colour.rgb', Kinds: 'v_colour.a', Away: 'dot(v_place, u_forward) * 100.0', Lightness: 'v_more.y', Warmth: 'v_more.z', Seed: 'v_more.w', Red: 'v_more.y', Green: 'v_more.z', Blue: 'v_more.w', Seconds: 'u_time', Look: 'normalize(-v_place) * turn', Sunward: 'u_sun * turn', Sunlight: 'u_sunColour * 3.1416', Horizon: 'skyAt(normalize(vec3(reflect(v_place, v_normal).xy, length(v_place) * .03)), 0.0)', HasPhoto: '1.0', HasTones: '0.0', OpenWest: '0.0', OpenEast: '0.0', OpenNorth: '0.0', OpenSouth: '0.0', Place: 'v_place', Spot: '(v_place + u_eye) * vec3(100, -100, 100)', Wide: 'WIDE', Deep: 'DEEP' }
const textures = new Map()
function textureOf(name, colour) {
  const key = `${name}/${colour}`
  if (!textures.has(key)) textures.set(key, (async () => {
    const blob = await (await fetch(name)).blob(), image = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, colour ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    return texture
  })())
  return textures.get(key)
}
function link(vertex, fragment, name) {
  const program = gl.createProgram()
  for (const [kind, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.log(name, gl.getShaderInfoLog(shader), code.split('\n').map((line, i) => `${i + 1}: ${line}`).slice(+(/0:(\d+)/.exec(gl.getShaderInfoLog(shader))?.[1] ?? 1) - 3, +(/0:(\d+)/.exec(gl.getShaderInfoLog(shader))?.[1] ?? 1) + 1).join('\n'))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  return program
}
const lastOf = (source, kind) => source.kind === kind ? source : Object.values(source.into ?? {}).map(one => lastOf(one, kind)).find(Boolean)
async function programOf(slot, stand, carKind) {
  const [main] = materials[`M_${slot}`].filter(({ inputs }) => !inputs.Gaze && !inputs.Outward && !inputs.Out && !inputs.Reach), images = []
  let { code } = main, helpers = ''
  // Unreal has functions only inside a struct. Here they stand on their own.
  code = code.replace(/struct (\w+)\s*\{([\s\S]*?)\n\};\s*\1 (\w+);/g, (_, __, body, name) => { helpers += body; return `/*${name}*/` })
  for (const [, name] of main.code.matchAll(/\}\;\s*\w+ (\w+);/g)) code = code.replaceAll(`${name}.`, '')
  const taken = [], given = [], before = []
  for (const [name, source] of Object.entries(main.inputs)) {
    if (source.kind.startsWith('TextureSample') || source.kind.startsWith('TextureObject')) {
      const own = carKind !== undefined && ({ colour: 'colour', shape: 'shape', metal: 'metal' })[source.set.parameter_name]
      const file = own ? `T_car_${CARS[carKind]}_${own}` : name === 'Picture' || name === 'Tones' || name === 'Air' ? 'photo.bin' : String(source.set.texture).split('/').pop(), coordinate = lastOf(source, 'TextureCoordinate')
      before.push(`uniform sampler2D i_${name};`)
      images.push({ name: `i_${name}`, file, colour: !String(source.set.sampler_type).endsWith('LINEAR_COLOR') })
      if (source.kind.startsWith('TextureObject')) {
        before.push(`#define ${name} i_${name}`)
        continue
      }
      const { u_tiling: u = 1, v_tiling: v = 1 } = coordinate?.set ?? {}
      taken.push(`${source.out === 'R' ? 'float' : 'vec3'} ${name}`)
      given.push(`texture(i_${name}, v_st.${coordinate?.set?.coordinate_index ? 'zw' : 'xy'} * vec2(${u.toFixed(6)}, ${v.toFixed(6)})).${source.out === 'R' ? 'r' : 'rgb'}`)
      continue
    }
    const feed = name === 'UV' ? 'v_st.xy' : name === 'More' ? 'v_st.zw' : FEEDS[name]
    if (!feed) console.log(slot, 'does not know', name)
    taken.push(`${['UV', 'More'].includes(name) ? 'vec2' : ['Tint', 'Look', 'Sunward', 'Sunlight', 'Horizon', 'Place', 'Spot', 'Along', 'Upward', 'Toward', 'Sun'].includes(name) ? 'vec3' : 'float'} ${name}`)
    given.push(feed.replace('WIDE', (window.place.wide * 100).toFixed(1)).replace('DEEP', (window.place.deep * 100).toFixed(1)))
  }
  for (const [name, kind] of Object.entries(main.outputs)) { taken.push(`inout ${kind.replace('float3', 'vec3')} ${name}`); given.push(`o_${name}`) }
  const has = name => name in main.outputs, usual = { Metal: ({ Metal: .6, RoofMetal: .7 })[slot] ?? 0, Specular: slot === 'Glass' ? 1 : .5 }
  const fragment = `${COMMON}${LIT}uniform vec3 u_forward;\n${HLSL}${slot === 'TreeFar' ? 'in vec3 v_along, v_upward, v_toward;\n' : ''}${before.join('\n')}\n${helpers}\nvec3 paint(${taken.join(', ')}) {\n${code}\n}
void main() {
  vec3 n = normalize(v_normal) ${['Leaves', 'TreeFar', 'CarSkin', 'CarPanel'].includes(slot) ? '' : '* (dot(v_normal, v_place) > 0.0 && false ? -1.0 : 1.0)'};
  vec3 dx = dFdx(v_place), dy = dFdy(v_place); vec2 sx = dFdx(v_st.xy), sy = dFdy(v_st.xy);
  float area = sx.x * sy.y - sy.x * sx.y;
  vec3 t = abs(area) > 1e-14 ? (dx * sy.y - dy * sx.y) / area : vec3(1, 0, 0), b0 = abs(area) > 1e-14 ? (dy * sx.x - dx * sy.x) / area : vec3(0, 1, 0);
  t = t - n * dot(t, n); t = dot(t, t) > 1e-12 ? normalize(t) : normalize(cross(vec3(0, 1, .01), n));
  vec3 b = cross(n, t); if (dot(b, b0) < 0.0) b = -b;
  mat3 turn = mat3(t, b, n);
  ${Object.entries(main.outputs).map(([name, kind]) => `${kind.replace('float3', 'vec3')} o_${name} = ${kind.replace('float3', 'vec3')}(${name === 'Occlusion' ? 1 : 0});`).join(' ')}
  vec3 base = paint(${given.join(', ')});
  ${has('Opacity') ? 'if (o_Opacity < .42) discard;' : ''}
  vec3 lean = ${slot === 'TreeFar' ? 'o_Normal' : 'turn * o_Normal'};
  ${slot === 'Leaves' ? 'if (dot(lean, v_place) > 0.0) lean = -lean;' : ''}
  light(max(base, 0.0), normalize(lean), clamp(o_Roughness, .03, 1.0), ${has('Metal') ? 'o_Metal' : usual.Metal.toFixed(2)}, ${has('Shine') ? 'o_Shine' : usual.Specular.toFixed(2)}, ${has('Occlusion') ? 'o_Occlusion' : has('Open') ? 'o_Open' : '1.0'}, ${has('Through') ? 'o_Through' : 'vec3(0)'}, ${has('Glow') ? 'o_Glow' : 'vec3(0)'});
}`
  const program = link(VERTEX(stand, slot === 'TreeFar'), fragment, slot)
  return { program, images: await Promise.all(images.map(async image => ({ ...image, texture: image.file === 'photo.bin' ? await photo() : await textureOf(image.file, image.colour) }))) }
}
const CARS = ['sedan', 'muscle', 'coupe', 'compact', 'suv', 'electric', 'bus', 'taxi', 'pickup', 'minivan', 'wagon', 'hatchback', 'offroad']
let photograph
function photo() {
  return photograph ??= (async () => {
    const answer = await fetch('photo.bin'), texture = gl.createTexture(), data = answer.ok ? new Uint8Array(await answer.arrayBuffer()) : new Uint8Array([92, 104, 66, 255]), size = Math.sqrt(data.length / 4)
    for (let i = 0; i < data.length; i += 4) { const red = data[i + 2]; data[i + 2] = data[i]; data[i] = red }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    return texture
  })()
}

const draws = []
for (const one of [...pieces, ...copies]) {
  if (one.slot === 'CarGlass' && !materials.M_CarGlass) continue
  const vao = gl.createVertexArray(), stand = Boolean(one.stand)
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(scene, ...one.corners), gl.STATIC_DRAW)
  ;[[0, 3, gl.FLOAT, false, 0], [1, 4, gl.FLOAT, false, 12], [2, 4, gl.BYTE, true, 28], [3, 4, gl.UNSIGNED_BYTE, true, 32]].forEach(([at, size, type, norm, offset]) => { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, type, norm, 36, offset) })
  if (stand) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(scene, ...one.stand), gl.STATIC_DRAW)
    ;[[4, 4, 0], [5, 4, 16], [6, 1, 32]].forEach(([at, size, offset]) => { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 36, offset); gl.vertexAttribDivisor(at, 1) })
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(scene, ...one.index), gl.STATIC_DRAW)
  draws.push({ ...one, vao, stand })
}
const programs = new Map()
for (const draw of draws) {
  const car = ['CarSkin', 'CarPanel'].includes(draw.slot) ? draw.kind : undefined, key = `${draw.slot}/${draw.stand}/${car}`
  if (!programs.has(key)) programs.set(key, programOf(draw.slot, draw.stand, car))
  draw.program = await programs.get(key)
}
const depths = [[false], [true], [true, true]].map(one => link(VERTEX(...one), DEPTH, 'depth')), sprays = await textureOf('T_sprays', true), farTrees = await textureOf('T_trees_far', true)
const maps = [0, 1].map(() => {
  const texture = gl.createTexture(), frame = gl.createFramebuffer()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, 4096, 4096)
  for (const [name, value] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value)
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0)
  return { texture, frame }
})
const skyProgram = link(`${COMMON} out vec2 at; void main() { at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; gl_Position = vec4(at, .99999, 1); }`,
  `${COMMON}${LIT.replace('in vec3 v_place, v_normal; in vec4 v_st, v_colour, v_more;', 'in vec2 at; vec3 v_place, v_normal; uniform vec3 u_right, u_up, u_forward; uniform vec2 u_wide;')} void main() { vec3 ray = normalize(u_forward + u_right * at.x * u_wide.x + u_up * at.y * u_wide.y); result = vec4(pow(tone(skyAt(ray, .02)), vec3(1.0 / 2.2)), 1); }`, 'sky')

const unit = v => { const size = Math.hypot(...v); return v.map(value => value / size) }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const set = (program, values) => { gl.useProgram(program); for (const [name, value] of Object.entries(values)) { const at = gl.getUniformLocation(program, name); if (at) value.length === 16 ? gl.uniformMatrix4fv(at, false, value) : value.length === 32 ? gl.uniformMatrix4fv(at, false, value) : value.length === 3 ? gl.uniform3fv(at, value) : value.length === 2 ? gl.uniform2fv(at, value) : gl.uniform1f(at, value) } }

window.draw = ({ eye, heading = 0, pitch = 0, fov = 90, light = {} }) => {
  const L = { ...LIGHT, ...light }, h = heading * Math.PI / 180, p = pitch * Math.PI / 180, forward = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)], right = unit(cross(forward, [0, 0, 1.0001])), up = cross(right, forward), sun = unit(L.sun)
  const look = (r, u, f, sx, sy, sz, tz, w) => new Float32Array([r[0] * sx, u[0] * sy, f[0] * sz, w ? f[0] : 0, r[1] * sx, u[1] * sy, f[1] * sz, w ? f[1] : 0, r[2] * sx, u[2] * sy, f[2] * sz, w ? f[2] : 0, 0, 0, tz, w ? 0 : 1])
  const tan = Math.tan(fov * Math.PI / 360), high = tan * canvas.height / canvas.width, n = .3, f = 14000, view = look(right, up, forward, 1 / tan, 1 / high, (f + n) / (f - n), -2 * f * n / (f - n), true)
  const sr = unit(cross([0, 0, 1], sun)), su = cross(sun, sr), shadows = new Float32Array(32)
  const common = { u_sun: sun, u_sunColour: L.sunColour, u_sky: L.sky, u_ground: L.ground, u_exposure: L.exposure, u_time: 3, u_eye: eye, u_forward: forward }
  gl.enable(gl.DEPTH_TEST)
  gl.disable(gl.CULL_FACE)
  ;[170, 1500].forEach((reach, k) => {
    const middle = eye.map((value, i) => value + forward[i] * reach * .75 * (i < 2 ? 1 : .3)), way = sun.map(value => -value)
    const m = look(sr, su, way, 1 / reach, 1 / reach, 1 / 2500, 0, false)
    ;[sr, su, way].forEach((axis, i) => { m[12 + i] = -dot(axis, middle) * [1 / reach, 1 / reach, 1 / 2500][i] })
    shadows.set(m, k * 16)
    gl.bindFramebuffer(gl.FRAMEBUFFER, maps[k].frame)
    gl.viewport(0, 0, 4096, 4096)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    for (const draw of draws) {
      if (['LAND', 'Water', 'Wire', 'CarGlass', 'Paving'].includes(draw.slot)) continue
      const program = depths[draw.slot === 'TreeFar' ? 2 : +draw.stand]
      set(program, { u_view: (() => { const c = m.slice(); for (let i = 0; i < 3; i++) c[12 + i] += m[i] * eye[0] + m[4 + i] * eye[1] + m[8 + i] * eye[2]; return c })(), u_eye: eye, u_thick: 0, u_cast: 1, u_light: sun })
      gl.uniform1i(gl.getUniformLocation(program, 'u_masked'), draw.slot === 'Leaves' ? 1 : draw.slot === 'TreeFar' ? 2 : 0)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, draw.slot === 'TreeFar' ? farTrees : sprays)
      gl.uniform1i(gl.getUniformLocation(program, 'u_cut'), 0)
      gl.bindVertexArray(draw.vao)
      draw.stand ? gl.drawElementsInstanced(gl.TRIANGLES, draw.count, gl.UNSIGNED_INT, 0, draw.times) : gl.drawElements(gl.TRIANGLES, draw.count, gl.UNSIGNED_INT, 0)
    }
  })
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  for (const draw of [...draws].sort((a, b) => (a.slot === 'CarGlass') - (b.slot === 'CarGlass'))) {
    const { program, images } = draw.program
    // The front faces only, as in Unreal, or a wall wound the wrong way would not show.
    ;['Leaves', 'TreeFar', 'Grass', 'CarSkin', 'CarPanel', 'CarGlass'].includes(draw.slot) ? gl.disable(gl.CULL_FACE) : gl.enable(gl.CULL_FACE)
    set(program, { ...common, u_view: view, u_shadow: shadows, u_thick: draw.slot === 'Wire' ? 1 : 0 })
    ;[maps[0].texture, maps[1].texture].forEach((texture, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(gl.getUniformLocation(program, `u_shade${k}`), k) })
    images.forEach(({ name, texture }, k) => { gl.activeTexture(gl.TEXTURE2 + k); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(gl.getUniformLocation(program, name), 2 + k) })
    gl.bindVertexArray(draw.vao)
    draw.stand ? gl.drawElementsInstanced(gl.TRIANGLES, draw.count, gl.UNSIGNED_INT, 0, draw.times) : gl.drawElements(gl.TRIANGLES, draw.count, gl.UNSIGNED_INT, 0)
  }
  set(skyProgram, { ...common, u_right: right, u_up: up, u_wide: [tan, high] })
  gl.disable(gl.CULL_FACE)
  gl.depthFunc(gl.LEQUAL)
  gl.bindVertexArray(null)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 3)
  gl.depthFunc(gl.LESS)
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  const error = gl.getError()
  if (error) console.log('GL error', error)
}
