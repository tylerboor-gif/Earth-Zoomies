import * as THREE from 'three'
import { KIND, SPECIES } from '../plants/species.js'

// The game's own trees (tools/plants) for the wonders: a leafy model close by, a plain one further off, and
// beyond that one square with pictures taken from 36 sides, so a hillside of thousands costs next to nothing.

const BASE = `${import.meta.env?.BASE_URL ?? './'}world/plants/`, FRAMES = 6, COLUMNS = 4
const NEAR = { low: [0, 26], balanced: [16, 56], high: [30, 95] }

let files
/** Loads once for all wonders. */
function treeFiles() {
  const bytes = async name => { const response = await fetch(BASE + name); if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`); return response }
  const picture = async name => createImageBitmap(await (await bytes(name)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  return files ??= Promise.all([bytes('trees.json').then(r => r.json()), bytes('trees.bin').then(r => r.arrayBuffer()), ...['sprays', 'bark', 'far-colour', 'far-shape', 'far-grain'].map(n => picture(`${n}.webp`))]).catch(error => { files = undefined; throw error })
}

/** The packed model stands with z up and 1 metre tall; here y is up. */
function unpack(buffer, { vertices: [at, size], indices: [from, count] }) {
  const n = size / 24, view = new DataView(buffer, at, size), position = new Float32Array(n * 3), normal = new Float32Array(n * 3), leaf = new Float32Array(n * 4), up = new Float32Array(n * 3), side = new Float32Array(n * 3)
  const byte = (i, o) => view.getInt8(i * 24 + o) / 127, short = (i, o) => view.getInt16(i * 24 + o, true) / 32767, turned = (out, i, x, y, z) => { out[i * 3] = x; out[i * 3 + 1] = z; out[i * 3 + 2] = -y }
  for (let i = 0; i < n; i++) {
    turned(position, i, short(i, 0) * 1.6, short(i, 2) * 1.6, short(i, 4) * 1.6); turned(normal, i, byte(i, 8), byte(i, 9), byte(i, 10))
    leaf.set([short(i, 6), byte(i, 11), view.getUint16(i * 24 + 12, true) / 65535, view.getUint16(i * 24 + 14, true) / 65535], i * 4)
    const long = (out, o) => { const v = [byte(i, o), byte(i, o + 1), byte(i, o + 2)].map(c => c * Math.abs(c)); turned(out, i, ...v) }
    long(up, 16); long(side, 20)
  }
  const g = new THREE.BufferGeometry()
  for (const [name, data, items] of [['position', position, 3], ['normal', normal, 3], ['leaf', leaf, 4], ['rise', up, 3], ['reach', side, 3]]) g.setAttribute(name, new THREE.BufferAttribute(data, items))
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer.slice(from, from + count * 2)), 1)); return g
}

const wind = { value: 0 }
const SWAY = `vec3 breeze(vec3 at, float up, float size) { return vec3(sin(tClock * 1.1 + at.x * .07), 0., cos(tClock * .9 + at.z * .06)) * up * up * min(size, 14.) * .0045 * (.65 + .35 * sin(tClock * .5 + at.x * .011 + at.z * .008)); }`
const GLOW = `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse *= .30 + .95 * tOpen; reflectedLight.directDiffuse *= mix(.25, 1.1, smoothstep(.1, .7, tOpen)); reflectedLight.indirectSpecular *= .4; reflectedLight.directSpecular *= .3;
  #if NUM_DIR_LIGHTS > 0
    if (tBark < .5) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.02, 1.04, .5) * directionalLights[0].color * (pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.), 3.) * .16 + max(-dot(normal, directionalLights[0].direction), 0.) * .09) * (.3 + .7 * tOpen);
  #endif`

function modelMaterial(sprays, bark, twigs, needles) {
  const m = new THREE.MeshStandardMaterial({ roughness: .9, side: THREE.DoubleSide }), uniforms = { tSprays: { value: sprays }, tBarkMap: { value: bark }, tClock: wind, tTwigs: { value: twigs ? 1 : 0 }, tMatch: { value: needles ? 1.24 : 1.17 } }
  m.customProgramCacheKey = () => 'real-tree'
  const vertex = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 leaf; attribute vec3 rise, reach; uniform float tClock, tTwigs; varying vec3 tLook; varying float tOpen, tRange, tSize; flat varying vec3 tCell; ${SWAY}
        vec3 across(vec3 way, vec3 eye) { vec3 t = way - eye * dot(way, eye) * .8; return t * sqrt(dot(way, way) / max(dot(t, t), 1e-12)); }`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position; vec3 tAt = instanceMatrix[3].xyz; tSize = length(instanceMatrix[1].xyz); float bark = step(leaf.x, -1e-5), times = 1.;
        vec3 toEye = (vec4(cameraPosition - tAt, 0.) * instanceMatrix).xyz / (tSize * tSize); tRange = length(toEye - position) * tSize;
        if (bark < .5 && dot(rise, rise) > 0.) {
          vec3 a = rise * .5, b = reach * .5, middle = transformed - a - b, eye = normalize(toEye - middle);
          transformed = middle + across(a, eye) + across(b, eye); if (tTwigs > .5) times = clamp(floor(2.5 * length(a) * tSize + .5), 1., 4.);
        }
        transformed += (vec4(breeze(tAt, position.y, tSize), 0.) * instanceMatrix).xyz / (tSize * tSize);
        tOpen = leaf.y; tCell = vec3(floor(leaf.zw * 4.), times); tLook = bark > .5 ? vec3(leaf.z, leaf.w * 16., 1.) : vec3((leaf.zw * 4. - tCell.xy) * times, 0.);`)
  }
  const cut = `
      varying vec3 tLook; varying float tOpen, tRange, tSize; flat varying vec3 tCell; uniform sampler2D tSprays, tBarkMap; uniform float tMatch; float tBark;
      vec4 spray() {
        vec2 dx = dFdx(tLook.xy) * .25, dy = dFdy(tLook.xy) * .25, tile = min(floor(tLook.xy), tCell.z - 1.), local = tLook.xy - tile; if (mod(tile.x + tile.y, 2.) > .5) local.x = 1. - local.x;
        float texels = sqrt(length(dx) * length(dy)) * float(textureSize(tSprays, 0).x), level = clamp(log2(max(texels, 1.)) - .6, 0., 5.);
        vec4 c = textureLod(tSprays, (tCell.xy + clamp(local, .004, .996)) * .25, level); if (c.a < mix(1.6, .47 + level * .02, smoothstep(.5, 1.7, tRange))) discard; return c;
      }`
  m.onBeforeCompile = shader => {
    vertex(shader)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${cut}`)
      .replace('#include <map_fragment>', `tBark = step(.5, tLook.z);
        if (tBark > .5) { float column = clamp(floor(tLook.x * 8.), 0., 7.); diffuseColor.rgb = texture2D(tBarkMap, vec2((column + .02 + .96 * fract(tLook.x * 8.)) / 8., tLook.y * .5)).rgb * .9; }
        else { vec4 c = spray(); diffuseColor.rgb = c.rgb * tMatch * mix(vec3(.66, .84, .74), vec3(.86, .96, .8), tOpen); }`)
      .replace('#include <color_fragment>', '#ifdef USE_COLOR\n if (tBark < .5) diffuseColor.rgb *= vColor.rgb;\n#endif')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal + vec3(0., 1e-4, 0.)); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', GLOW)
  }
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide })
  depth.customProgramCacheKey = () => 'real-tree-depth'
  depth.onBeforeCompile = shader => { vertex(shader); shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${cut}`).replace('#include <map_fragment>', 'if (tLook.z < .5) spray();') }
  return { m, depth }
}

function pictureMaterial(colour, shape, grain, reaches, limit) {
  const m = new THREE.MeshStandardMaterial({ roughness: .9, side: THREE.DoubleSide })
  m.customProgramCacheKey = () => 'tree-picture'
  m.userData.limit = limit
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { tColour: { value: colour }, tShape: { value: shape }, tGrain: { value: grain }, tReach: { value: reaches }, tClock: wind, tLimit: limit })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 tree; attribute vec4 about; attribute vec3 hue; uniform float tClock, tLimit, tReach[16]; varying vec2 tAt0, tAt1, tAt2; varying vec3 tGrainAt; varying vec3 tHue; flat varying vec4 tSpot01, tShift01; flat varying vec3 tSpot2, tWeight, tRight, tUp, tOut; flat varying vec2 tShift2; ${SWAY}
      // the pictures were taken with z up
      vec3 toZ(vec3 v) { return vec3(v.x, -v.z, v.y); } vec3 toY(vec3 v) { return vec3(v.x, v.z, -v.y); }
      vec3 spin(vec3 q, vec2 t) { return vec3(q.x * t.x - q.y * t.y, q.x * t.y + q.y * t.x, q.z); }
      vec3 sideOf(vec2 frame) { vec2 g = frame / 5. * 2. - 1.; vec2 d = vec2(g.x + g.y, g.x - g.y) * .5; return normalize(vec3(d, 1. - abs(d.x) - abs(d.y))); }
      void onto(vec2 frame, vec3 q, vec3 d, out vec2 at, out vec2 shift) { vec3 side = sideOf(frame), right = normalize(vec3(-side.y, side.x, 0.)), up = cross(side, right); at = vec2(dot(q, right), -dot(q, up)); shift = vec2(dot(d, right), -dot(d, up)); }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0., 1., 0.);')
      .replace('#include <begin_vertex>', `
        float size = tree.w, wide = about.z, r = tReach[int(about.x)]; vec2 turn = vec2(cos(about.y * 6.2832), sin(about.y * 6.2832));
        vec3 middle = tree.xyz + vec3(0., size * .5, 0.), eye = toZ(cameraPosition - middle); float away = length(eye);
        vec3 d = vec3((eye.x * turn.x + eye.y * turn.y) / wide, (eye.y * turn.x - eye.x * turn.y) / wide, max(eye.z, length(eye.xy) * .01)); d = normalize(d + vec3(1e-4, 0., 0.));
        vec3 right = normalize(vec3(-d.y, d.x, 0.)), up = cross(d, right), q = right * position.x + up * position.y;
        vec3 transformed = middle + toY(spin(vec3(q.xy * wide, q.z), turn)) * r * size + breeze(tree.xyz, clamp(q.z * r + .5, 0., 1.), size);
        if (away < min(tLimit, size * 13.)) transformed = vec3(0., -9e5, 0.);
        tGrainAt = vec3(position.xy * r * size / 7. + about.y * vec2(7.3, 3.7), about.x >= 5. && about.x <= 7. ? 1. : 0.);
        vec3 folded = d / (abs(d.x) + abs(d.y) + abs(d.z)); vec2 grid = clamp(vec2(folded.x + folded.y, folded.x - folded.y) * .5 + .5, 0., 1.) * 5., low = min(floor(grid), 4.), f = grid - low;
        vec2 a = low, b = low + (f.x > f.y ? vec2(1., 0.) : vec2(0., 1.)), c = low + 1.; vec3 weight = f.x > f.y ? vec3(1. - f.x, f.x - f.y, f.y) : vec3(1. - f.y, f.y - f.x, f.x);
        weight *= weight; weight /= weight.x + weight.y + weight.z; if (away > size * 34.) { float most = max(weight.x, max(weight.y, weight.z)); weight = weight.x == most ? vec3(1., 0., 0.) : weight.y == most ? vec3(0., 1., 0.) : vec3(0., 0., 1.); }
        weight = max(weight - .14, 0.); tWeight = weight / (weight.x + weight.y + weight.z);
        vec2 s0, s1, s2; onto(a, q, d, tAt0, s0); onto(b, q, d, tAt1, s1); onto(c, q, d, tAt2, s2); tShift01 = vec4(s0, s1) / r; tShift2 = s2 / r;
        vec2 block = vec2(mod(about.x, 4.), floor(about.x / 4.)) * 6.; tSpot01 = vec4(block + a, block + b); tSpot2 = vec3(block + c, 0.); tHue = hue;
        tRight = toY(normalize(spin(vec3(right.xy / wide, right.z), turn))); tUp = toY(normalize(spin(vec3(up.xy / wide, up.z), turn))); tOut = toY(normalize(spin(vec3(d.xy / wide, d.z), turn)));`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tColour, tShape, tGrain; varying vec2 tAt0, tAt1, tAt2; varying vec3 tGrainAt; varying vec3 tHue; flat varying vec4 tSpot01, tShift01; flat varying vec3 tSpot2, tWeight, tRight, tUp, tOut; flat varying vec2 tShift2;
      vec4 tC = vec4(0.), tS = vec4(0.); float tOpen; const float tBark = 0.; vec2 tBunch;
      void look(vec2 at, vec2 spot, vec2 shift, float weight, float level) {
        if (weight < .02) return; float rim = .5 / 64. * exp2(min(level, 3.)); vec2 uv = clamp(at * .5 + .5, rim, 1. - rim);
        vec4 s = textureLod(tShape, (spot + uv) / 24., max(0., level - 1.)); uv = clamp(uv + shift * (s.a * 2. - 1.) * .5, rim, 1. - rim);
        vec4 c = textureLod(tColour, (spot + uv) / 24., level); float share = weight * c.a; tC += vec4(c.rgb * share, share); tS += vec4(s.rgb, 1.) * share;
      }`)
      .replace('#include <map_fragment>', `
        float texels = max(length(dFdx(tAt0)), length(dFdy(tAt0))) * .5 * float(textureSize(tColour, 0).x) / 24., level = clamp(log2(max(texels, 1.)), 0., 4.);
        look(tAt0, tSpot01.xy, tShift01.xy, tWeight.x, level); look(tAt1, tSpot01.zw, tShift01.zw, tWeight.y, level); look(tAt2, tSpot2.xy, tShift2, tWeight.z, level);
        float larger = 1. - smoothstep(.45, 1.1, texels), leaves = mix(.5, dot(texture2D(tGrain, tGrainAt.xy).rg, vec2(1. - tGrainAt.z, tGrainAt.z)), larger);
        tBunch = texture2D(tGrain, tGrainAt.yx * .31 + .37).rg - .5; vec2 boughs = textureLod(tGrain, tGrainAt.xy * .11 + .71, 2.).rg - .5; float bunch = (tBunch.x * 1.5 + boughs.y * 1.3) * (1. - .5 * tGrainAt.z); leaves = .5 + (leaves - .5) * 1.1;
        if (tC.a + (leaves - .5) * .55 + bunch * .55 < mix(.46, .36, level / 4.)) discard;
        tOpen = clamp(tS.b / max(tS.a, .01) + bunch * .8, 0., 1.);
        diffuseColor.rgb = tC.rgb / max(tC.a, .01) * tHue * max(.22, .1 + 1.8 * leaves) * clamp(1. + bunch * 1.5, .35, 1.9) * mix(vec3(.66, .84, .74), vec3(.86, .96, .8), tOpen);`)
      .replace('#include <normal_fragment_begin>', `vec2 lean = tS.xy / max(tS.a, .01) * 2. - 1.; vec3 tN = normalize(tRight * lean.x + tUp * lean.y + tOut * sqrt(max(.02, 1. - dot(lean, lean)))); tN = normalize(tN + (tRight * tBunch.x + tUp * tBunch.y) * 1.8);
        vec3 normal = normalize((viewMatrix * vec4(tN, 0.)).xyz); vec3 nonPerturbedNormal = normal;`).replace('#include <lights_fragment_end>', GLOW)
  }
  return m
}

/**
 * trees: [{ kind, x, y, z, height, tone? }], kind a name from src/plants/species.js.
 * bright: lighter leaves for a sunlit place. finish(material) may add a wonder's own light. Returns at once; the trees stand when `ready` resolves.
 */
export function createRealTrees(group, trees, { quality = 'balanced', finish = null, shadow = true, bright = 1 } = {}) {
  const [full, plain] = NEAR[quality] ?? NEAR.balanced, garbage = [], last = new THREE.Vector3(1e6, 0, 0), limit = { value: plain }; let sets = [], gone = false
  const spots = trees.map(({ kind, x, y, z, height, tone }, i) => {
    const h = Math.abs(Math.sin(x * 12.98 + z * 78.23) * 43758.5) % 1, g = (h * 57.3) % 1, w = (h * 311.7) % 1, light = (tone ?? .8 + .4 * w) * bright
    return { kind: KIND[kind], x, y, z, height, seed: h, wide: .86 + .3 * ((h * 11.3) % 1), hue: [light * (.86 + .3 * g), light * (.98 + .05 * g), light * (1.1 - .28 * g)], d: 0 }
  })
  const ready = treeFiles().then(([about, buffer, ...pictures]) => {
    if (gone) return
    const texture = (image, srgb, repeat, anisotropy = 1) => { const t = new THREE.Texture(image); t.flipY = false; t.premultiplyAlpha = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; t.needsUpdate = true; garbage.push(t); return t }
    const [sprays, bark, colour, shape, grain] = [texture(pictures[0], true, false, 2), texture(pictures[1], true, true, 4), texture(pictures[2], true), texture(pictures[3], false), texture(pictures[4], false, true)]
    // ---- pictures of all of them, in one call
    const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3])
    for (const [name, items, of] of [['tree', 4, s => [s.x, s.y, s.z, s.height]], ['about', 4, s => [s.kind, s.seed, s.wide, 0]], ['hue', 3, s => s.hue]]) quad.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap(of)), items))
    quad.instanceCount = spots.length
    const far = pictureMaterial(colour, shape, grain, about.trees.map(t => t.reach), limit); finish?.(far)
    const mesh = new THREE.Mesh(quad, far); mesh.frustumCulled = false; mesh.name = 'Tree pictures'; mesh.receiveShadow = true; group.add(mesh); garbage.push(quad, far)
    // ---- models near by
    const most = 320
    for (const kind of new Set(spots.map(s => s.kind))) {
      const mine = spots.filter(s => s.kind === kind), { m, depth } = modelMaterial(sprays, bark, SPECIES[kind].broad && kind <= KIND.birch, kind >= KIND.pine && kind <= KIND.cypress); finish?.(m); garbage.push(m, depth)
      const levels = ['full', 'plain'].map((part, i) => {
        if (!i && !full) return null
        const g = unpack(buffer, about.trees[kind][part]), k = new THREE.InstancedMesh(g, m, Math.min(most, mine.length)); k.count = 0; k.name = `${SPECIES[kind].id} ${part}`; k.castShadow = shadow; k.receiveShadow = true; k.frustumCulled = false; k.customDepthMaterial = depth
        k.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(k.instanceMatrix.count * 3), 3); group.add(k); garbage.push(g, k); return k
      })
      sets.push({ mine, levels })
    }
  })
  const o = new THREE.Object3D(), color = new THREE.Color()
  return {
    ready,
    update(time, camera) {
      wind.value = time
      if (!sets.length || last.distanceToSquared(camera.position) < 4) return
      const eye = last.copy(camera.position)
      for (const { mine, levels } of sets) {
        for (const k of levels) if (k) k.count = 0
        for (const s of mine) {
          const dx = s.x - eye.x, dz = s.z - eye.z, reach = Math.min(plain, s.height * 13); if (dx * dx + dz * dz > reach * reach) continue
          const dy = s.y + s.height / 2 - eye.y, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d >= reach) continue
          const k = (d < Math.min(full, s.height * 3.4) && levels[0]?.count < levels[0]?.instanceMatrix.count && levels[0]) || levels[1]; if (k.count >= k.instanceMatrix.count) continue
          // the model turns the other way round from its pictures' z-up space: same angle, seen with y up
          o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.seed * 6.2832, 0); o.scale.set(s.height * s.wide, s.height, s.height * s.wide); o.updateMatrix(); k.setMatrixAt(k.count, o.matrix); k.setColorAt(k.count++, color.setRGB(...s.hue))
        }
        for (const k of levels) if (k) { k.visible = k.count > 0; k.instanceMatrix.needsUpdate = true; k.instanceColor.needsUpdate = true }
      }
    },
    dispose() { gone = true; for (const g of garbage) g.dispose() },
  }
}
