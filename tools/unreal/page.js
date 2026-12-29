import * as THREE from 'three'
import { unitBlock } from '/src/wonders/masonry.js'
import { SPECIES } from '/src/plants/species.js'
import { kindsOf, sculptBlock } from './blocks.js'

// Runs in the browser next to a wonder and writes it out as glTF: every part once, with its places apart.
// Driven by export_wonder.mjs. Metres, y up, as the wonder has it.

const camel = s => (s || '').replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('')
const round = (v, k = 1e4) => Math.round(v * k) / k, lin = c => [c.r, c.g, c.b].map(v => round(v))

/** A name for every material, from where the wonder keeps it. */
function nameMaterials(root) {
  const names = new Map(), seen = new Set(), queue = [[root, []]]
  while (queue.length) {
    const [o, path] = queue.shift()
    for (const [k, v] of Object.entries(o)) {
      if (!v || typeof v !== 'object' || seen.has(v) || v.isObject3D || v.isTexture || v.isBufferGeometry || v.isWebGLRenderer || v instanceof Node || ArrayBuffer.isView(v) || path.length > 6) continue
      seen.add(v); if (v.isMaterial) { names.set(v, [...path.slice(-1).filter(p => ['rooms', 'sailMats', 'mats'].includes(p) && p !== 'mats'), k].join(' ')); continue }
      if (Array.isArray(v) && v.length > 60) continue
      queue.push([v, [...path, k]])
    }
  }
  return names
}

/** Lays a picture on from the side a face looks to; 'slope': always down the slope, for tiles; 'along': along z, for ships' planks. */
function box(geometry, world, { tile: metres, way }) {
  const p = geometry.position, n = p.length / 9, uv = new Float32Array(p.length / 3 * 2), at = [0, 1, 2].map(() => new THREE.Vector3()), e = new THREE.Vector3(), f = new THREE.Vector3(), scale = 1 / metres
  for (let t = 0; t < n; t++) {
    at.forEach((v, i) => v.fromArray(p, t * 9 + i * 3).applyMatrix4(world)); e.subVectors(at[1], at[0]); f.subVectors(at[2], at[0]).cross(e); const x = Math.abs(f.x), y = Math.abs(f.y), z = Math.abs(f.z)
    if (way === 'slope' && y > 1e-9 && x + z > .02 * y) { f.normalize(); if (f.y < 0) f.negate(); e.set(f.z, 0, -f.x).normalize(); const down = new THREE.Vector3().crossVectors(f, e); if (down.y > 0) down.negate(); at.forEach((v, i) => { uv[(t * 3 + i) * 2] = v.dot(e) * scale; uv[(t * 3 + i) * 2 + 1] = v.dot(down) * scale }); continue }
    if (way === 'along') { at.forEach((v, i) => { uv[(t * 3 + i) * 2] = v.z * scale; uv[(t * 3 + i) * 2 + 1] = (y > x ? v.x : v.y) * scale }); continue }
    at.forEach((v, i) => { const [a, b] = x > y && x > z ? [v.z, v.y] : y > z ? [v.x, v.z] : [v.x, v.y]; uv[(t * 3 + i) * 2] = a * scale; uv[(t * 3 + i) * 2 + 1] = 1 - b * scale })
  }
  return uv
}

/** Corners that agree in everything become one. rows: { name: [array, items] }, all unindexed. */
function weld(rows) {
  const parts = Object.values(rows), count = parts[0][0].length / parts[0][1], width = parts.reduce((s, [, k]) => s + k, 0), data = new Float32Array(count * width); let from = 0
  for (const [a, k] of parts) { for (let i = 0; i < count; i++) for (let c = 0; c < k; c++) data[i * width + from + c] = a[i * k + c] + 0; from += k }
  const bits = new Int32Array(data.buffer), size = 2 ** Math.ceil(Math.log2(count * 1.6 + 2)), table = new Int32Array(size).fill(-1), index = new Uint32Array(count), keep = new Uint32Array(count); let kept = 0
  for (let i = 0; i < count; i++) {
    const at = i * width; let h = 0; for (let c = 0; c < width; c++) h = Math.imul(h ^ bits[at + c], 0x5bd1e995) ^ (h >>> 15)
    for (h = h >>> 0 & size - 1; ; h = h + 1 & size - 1) {
      const j = table[h]; if (j < 0) { table[h] = kept; keep[kept] = i; index[i] = kept++; break }
      const other = keep[j] * width; let c = 0; while (c < width && bits[at + c] === bits[other + c]) c++; if (c === width) { index[i] = j; break }
    }
  }
  const out = {}; for (const [name, [a, k]] of Object.entries(rows)) { const b = new Float32Array(kept * k); for (let i = 0; i < kept; i++) for (let c = 0; c < k; c++) b[i * k + c] = a[keep[i] * k + c]; out[name] = b }
  return { index, ...out }
}
const flat = (attribute, index) => {                                             // one row per corner, plain floats
  const n = index ? index.count : attribute.count, k = attribute.itemSize, a = new Float32Array(n * k)
  for (let i = 0; i < n; i++) { const v = index ? index.getX(i) : i; for (let c = 0; c < k; c++) a[i * k + c] = attribute.getComponent(v, c) }
  return a
}
/** Every stone's own tone, by the same rule as the game's stone shader. */
function tone(e) { const f = v => { v = Math.sin(v) * 4375.85; return v - Math.floor(v) }, z = f(e[14] * 37.71 + e[13]), warm = f(e[12] * 12.98 + e[14]) > .8 ? .8 : 0, mix = (a, b, w) => (a + (b - a) * z) * (1 + (w - 1) * warm); return { r: mix(.80, 1.13, 1.06), g: mix(.77, 1.11, .95), b: mix(.72, 1.07, .82) } }
const ONE = new THREE.Matrix4(), HALF = new THREE.Matrix4().makeRotationZ(Math.PI)   // every other stone is laid upside down, so that fewer look alike
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Waits until nothing new has turned up in the scene for a while. */
export async function settled(realm, pause = 5000) {
  let last = -1, since = performance.now()
  while (performance.now() - since < pause) { await new Promise(ok => setTimeout(ok, 500)); let n = 0; realm.scene.traverse(() => n++); if (n !== last) { last = n; since = performance.now() } }
}

const photos = new Map(), spot = new THREE.Vector3()
/** The colour of the hillside photo under a corner of the mesh. */
function sampled(land, p, i, world) {
  if (!photos.has(land)) { const { image } = land.photo, c = new OffscreenCanvas(1024, 1024), x = c.getContext('2d'); x.drawImage(image, 0, 0, 1024, 1024); photos.set(land, x.getImageData(0, 0, 1024, 1024).data) }
  const d = photos.get(land), [x, z, w, h] = land.box; spot.fromArray(p, i * 3).applyMatrix4(world); const q = v => Math.min(1023, Math.max(0, Math.floor(v * 1024))), at = (q((spot.z - z) / h) * 1024 + q((spot.x - x) / w)) * 4
  return land.tint.map((t, k) => (d[at + k] / 255) ** 2.2 * t)
}

/** Boats, wheels and carts stand at the centre until the game's first frame: take that step, but keep every set of copies that was laid out already. */
function setOut(realm) {
  const kept = []; realm.scene.traverse(o => { kept.push([o, o.visible, o.isInstancedMesh && o.count, o.isInstancedMesh && o.instanceMatrix.array.slice(), o.geometry]) })
  realm.lastTime = 12; realm.step(12, null, .05)
  for (const [o, visible, count, places, geometry] of kept) {
    o.visible = visible; if (geometry) o.geometry = geometry; if (!places) continue
    let laid = false; for (let i = 0; i < count && !laid; i++) for (const k of [12, 13, 14]) if (places[i * 16 + k] !== places[k]) laid = true
    o.count = count; if (laid) o.instanceMatrix.array.set(places)
  }
  realm.scene.traverse(o => { if (o.userData.finest) o.geometry = o.userData.finest() })
}

// The noise of the stone shader, for bronze whose verdigris the game draws by formula.
const fract = v => v - Math.floor(v), clamp1 = v => Math.min(1, Math.max(0, v)), mixed = (a, b, t) => a + (b - a) * t
function sHash(x, y) { let a = fract(x * .1031), b = fract(y * .1031), c = a; const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d; return fract((a + b) * c) }
function sNoise(x, y) { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return mixed(mixed(sHash(i, j), sHash(i + 1, j), f), mixed(sHash(i, j + 1), sHash(i + 1, j + 1), f), g) }
const sFbm = (x, y) => sNoise(x, y) * .5 + sNoise(x * 2.03 + 7.1, y * 2.03 + 7.1) * .27 + sNoise(x * 4.1 + 3.7, y * 4.1 + 3.7) * .15 + sNoise(x * 8.3, y * 8.3) * .08
/** Colour and share of verdigris at a corner of a bronze statue (see bronzeMaterial in rhodes-palette.js). */
function weathered(own, { green, open }, [x, y, z], up, raw) {
  const ao = mixed(open, 1, raw), run = sFbm((x + z * .7) * .9, y * .07), spot = sFbm(x * .9 + z * .8, y * .9 + z * .8), fine = sFbm(x * 5 + z * 4.3, y * 5 + z * 4.3)
  const verd = smooth((1 - ao) * .95 + run * .55 + spot * .3 + (fine - .5) * .35 + green - .75 - Math.max(up, 0) * .05, .4, .8), tone = mixed(1, .95 * (.72 + .5 * run), .55), deep = smooth(ao, .05, .8)
  return [[[.06, .2, .42], [.15, .36, .36], [.125, .3, .32]].map(([a, b, shade], k) => clamp1(mixed(own[k] * tone, mixed(a, b, spot * .5 + fine * .5), verd * .85) * mixed(shade, 1, deep))), verd]
}

const at_ = new THREE.Vector3(), up_ = new THREE.Vector3()
/** The same for the stone shader's STONE_PATINA: only the share of verdigris. */
function verdigris(p, n, i, world, raw) {
  const { x, y, z } = at_.fromArray(p, i * 3).applyMatrix4(world), up = up_.fromArray(n, i * 3).transformDirection(world).y
  return smooth((1 - raw) * .75 + sFbm((x + z * .6) * 1.6, y * .16) * .42 + sFbm(x * 1.9 + z * 1.5, y * 1.9 + z * 1.5) * .34 + (sFbm(x * 7 + z * 6, y * 7 + z * 6) - .5) * .34 + up * .1 - .1, .4, .74)
}

/** A tree of the game (src/wonders/real-trees.js) as plain shapes: its cards no longer turn to the eye, and twigs that repeat on a card become cards of their own. */
function treeParts(g, tall, kind) {
  const { position: p, normal: n, leaf, rise } = g.attributes, idx = g.index.array, make = () => ({ position: [], normal: [], uv: [], color: [] }), bark = make(), leaves = make(), twigs = /oak|maple|linden|locust|birch/.test(kind), needles = /pine|spruce|cypress/.test(kind) ? 1.24 : 1.17
  const own = i => [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), leaf.getY(i), leaf.getZ(i) * 4, leaf.getW(i) * 4], put = (v, [cx, cy], times) => {
    const o = clamp1(v[6]); let u = (v[7] - cx) * times, w = (v[8] - cy) * times; u -= v.tile[0]; w -= v.tile[1]; if ((v.tile[0] + v.tile[1]) % 2) u = 1 - u
    leaves.position.push(v[0], v[1], v[2]); leaves.normal.push(v[3], v[4], v[5]); leaves.uv.push((cx + Math.min(.996, Math.max(.004, u))) / 4, (cy + Math.min(.996, Math.max(.004, w))) / 4)
    const shade = .3 + .7 * o; leaves.color.push(...[[.66, .86], [.84, .96], [.74, .8]].map(([a, b]) => clamp1(mixed(a, b, o) * needles / 1.24 * shade)))
  }
  for (let t = 0; t < idx.length; t += 3) {
    const three = [idx[t], idx[t + 1], idx[t + 2]]
    if (leaf.getX(three[0]) < -1e-5) {
      const column = Math.min(7, Math.floor(Math.min(...three.map(i => leaf.getZ(i))) * 8 + 1e-3))
      for (const i of three) { const o = .45 + .55 * clamp1(leaf.getY(i)); bark.position.push(p.getX(i), p.getY(i), p.getZ(i)); bark.normal.push(n.getX(i), n.getY(i), n.getZ(i)); bark.uv.push((column + .02 + .96 * clamp1(leaf.getZ(i) * 8 - column)) / 8, leaf.getW(i) * 8); bark.color.push(o, o, o) }
      continue
    }
    const v = three.map(own), cell = [Math.floor(v[0][7] * 1.0001), Math.floor(v[0][8] * 1.0001)].map((c, k) => Math.min(3, Math.floor((v[0][7 + k] + v[1][7 + k] + v[2][7 + k]) / 3))), size = Math.hypot(rise.getX(three[0]), rise.getY(three[0]), rise.getZ(three[0]))
    const next = t + 3 < idx.length ? idx[t + 5] : -1, quad = twigs && size > 0 && idx[t + 3] === three[0] && idx[t + 4] === three[2], times = quad ? Math.min(4, Math.max(1, Math.floor(2.5 * size * .5 * tall + .5))) : 1
    if (times === 1) { for (const c of v) { c.tile = [0, 0]; put(c, cell, 1) } continue }
    // corners a b c d around the card: cut it into times x times
    const [a, b, c] = v, d = own(next), at = (x, y) => a.map((q, k) => mixed(mixed(q, b[k], x), mixed(d[k], c[k], x), y)); t += 3
    for (let i = 0; i < times; i++) for (let j = 0; j < times; j++) {
      const q = [at(i / times, j / times), at((i + 1) / times, j / times), at((i + 1) / times, (j + 1) / times), at(i / times, (j + 1) / times)], mid = [7, 8].map((k, e) => (q[0][k] + q[2][k]) / 2 - cell[e]), tile = mid.map(m => Math.min(times - 1, Math.floor(m * times)))
      for (const r of [0, 1, 2, 0, 2, 3]) { q[r].tile = tile; put(q[r], cell, times) }
    }
  }
  const build = o => { if (!o.position.length) return null; const g = new THREE.BufferGeometry(); for (const [k, v] of Object.entries(o)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, k === 'uv' ? 2 : 3)); return g }
  return { bark: build(bark), leaves: build(leaves) }
}

export async function exportWonder(name, realm, { post, skip = [], note = () => {}, blockKinds = 24 }) {
  const Name = camel(name), names = nameMaterials(realm), scene = realm.scene, report = { left: {}, hidden: {}, sheared: 0, scans: {} }
  setOut(realm)
  scene.updateMatrixWorld(true)
  const gltf = { asset: { version: '2.0', generator: 'Earth Zoomies tools/unreal' }, extensionsUsed: [], scene: 0, scenes: [{ name: Name, nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }, { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], accessors: [], bufferViews: [], buffers: [{ uri: `${name}.bin`, byteLength: 0 }] }
  const book = { wonder: name, units: 'metres, y up, right-handed (x east, z south)', places: 'x y z, turn as quaternion x y z w, size x y z, then tint r g b (linear) if there is one', parts: [], materials: {}, lights: [], effects: [], trees: [] }

  // ---- numbers
  const accessor = async (array, type, componentType, extra = {}) => {
    const items = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type]; if (gltf.buffers[0].byteLength % 4) throw Error('not aligned')
    const target = extra.target; delete extra.target
    gltf.bufferViews.push({ buffer: 0, byteOffset: gltf.buffers[0].byteLength, byteLength: array.byteLength, ...target && { target } }); gltf.buffers[0].byteLength += array.byteLength
    await post(`bin`, new Blob([array])); gltf.accessors.push({ bufferView: gltf.bufferViews.length - 1, componentType, count: array.length / items, type, ...extra }); return gltf.accessors.length - 1
  }

  // ---- pictures
  const pictures = new Map(), taken = new Set()
  async function picture(t, title, kind, mask = null) {
    const image = t.image; if (!image) return null
    const url = image.currentSrc || image.src || '', scan = /wonders\/stone\/([\w-]+)\.jpg/.exec(url)?.[1], upside = !t.flipY && !scan, key = `${t.source.uuid}|${kind}|${upside}|${mask?.source.uuid ?? ''}`
    if (!pictures.has(key)) pictures.set(key, (async () => {
      let file = `T_${Name}_${camel(title)}_${kind}`; for (let i = 2; taken.has(file); i++) file = `T_${Name}_${camel(title)}${i}_${kind}`; taken.add(file)
      if (scan) return { uri: `../stone/${scan}.jpg`, about: 'scan' }
      const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height, c = new OffscreenCanvas(image.__real?.[0] ?? w, image.__real?.[1] ?? h), x = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height
      if (image.data) x.putImageData(new ImageData(new Uint8ClampedArray(image.data.length === w * h * 4 ? image.data : Uint8Array.from({ length: w * h * 4 }, (_, i) => i % 4 === 3 ? 255 : image.data[(i >> 2) * (image.data.length / w / h) + Math.min(i % 4, image.data.length / w / h - 1)])), w, h), 0, 0)
      else x.drawImage(image, 0, 0, W, H)
      if (mask) { const im = x.getImageData(0, 0, W, H), o = new OffscreenCanvas(W, H), y = o.getContext('2d'); y.drawImage(mask.image, 0, 0, W, H); const a = y.getImageData(0, 0, W, H).data; for (let i = 0; i < a.length; i += 4) { if (mask === t) im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = a[i + 1] } x.putImageData(im, 0, 0) }
      if (upside) { const o = new OffscreenCanvas(W, H), y = o.getContext('2d'); y.scale(1, -1); y.drawImage(c, 0, -H); x.clearRect(0, 0, W, H); x.drawImage(o, 0, 0) }
      const d = x.getImageData(0, 0, W, H).data; let clear = false; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { clear = true; break }
      if (kind === 'ORM') { const im = x.getImageData(0, 0, W, H); for (let i = 0; i < im.data.length; i += 4) { im.data[i] = 255; im.data[i + 2] = 255; im.data[i + 3] = 255 } x.putImageData(im, 0, 0) }
      const png = clear || kind === 'N', blob = await c.convertToBlob(png ? { type: 'image/png' } : { type: 'image/jpeg', quality: .95 }), uri = `textures/${file}.${png ? 'png' : 'jpg'}`
      await post(uri, blob); return { uri, clear, size: [W, H] }
    })())
    return pictures.get(key)
  }
  const images = new Map(), texture = (pic, clamp) => {
    if (!images.has(pic.uri)) { gltf.images.push({ uri: pic.uri }); images.set(pic.uri, gltf.images.length - 1) }
    const source = images.get(pic.uri), sampler = clamp ? 1 : 0; let at = gltf.textures.findIndex(t => t.source === source && t.sampler === sampler); if (at < 0) { gltf.textures.push({ source, sampler }); at = gltf.textures.length - 1 } return at
  }

  // ---- materials
  const scan = (set, wrap = 0) => { const at = part => texture({ uri: `../stone/${set}_${part}.jpg` }, wrap); report.scans[set] = 1; return { color: at('color'), normal: at('normal'), rough: at('rough') } }
  const wear = (out, set, strength = 1) => { const t = scan(set), p = out.pbrMetallicRoughness; p.baseColorTexture = { index: t.color }; p.metallicRoughnessTexture = { index: t.rough }; p.metallicFactor = 0; p.roughnessFactor = 1; out.normalTexture = { index: t.normal, scale: strength } }
  /** What the game draws by formula gets a scan: [scan, metres it covers, how the picture lies, brightness lost in it]. */
  const FORMULAS = [[/roof-tiles/, 'roof', 4, 'slope', 1.7], [/planks[xy]/, 'planks', 3.4, 'along', 1.7], [/plank$|plank\|/, 'planks', 3.4, 'box', 1.7]]
  const materials = new Map(), alike = new Map(), used = new Set()
  function materialName(m, hint) { let n = `M_${Name}_${camel(m.name || names.get(m) || hint)}`; const base = n; for (let i = 2; used.has(n); i++) n = `${base}${i}`; used.add(n); return n }
  async function material(m, hint) {
    if (materials.has(m)) return materials.get(m)
    const title = materialName(m, hint), short = title.slice(3 + Name.length), u = m.userData.uniforms, stone = u?.sMap && u, look = { type: m.type, color: m.color ? lin(m.color) : [1, 1, 1], roughness: m.roughness ?? 1, metalness: m.metalness ?? 0, sides: m.side === THREE.FrontSide ? 1 : 2, textures: {} }, pbr = {}, out = { name: title, pbrMetallicRoughness: pbr }
    const add = async (slot, t, kind, mask) => { if (!t) return null; const p = await picture(t, short, kind, mask); if (!p) return null; look.textures[slot] = p.uri; return { index: texture(p, t.wrapS === THREE.ClampToEdgeWrapping), pic: p } }
    pbr.baseColorFactor = [...look.color.map(v => Math.min(1, Math.max(0, v))), m.transparent ? m.opacity : 1]
    let base, normal, rough
    if (stone) {
      const v = k => u[k]?.value
      look.stone = { flags: [...new Set((m.customProgramCacheKey().match(/#define STONE_\w+/g) ?? []).map(f => f.slice(14)))], tile: round(1 / v('sTile')), normal: v('sNormalAmount'), roughness: v('sRoughAmount'), dust: v('sDust').x, lowDust: v('sDust').y, macro: v('sDust').z, dustColor: lin(v('sDustColor')), chip: v('sChip'), moss: v('sMoss'), saturation: v('sSat'), wet: v('sWet'), marble: +(/STONE_MARBLE ([\d.]+)/.exec(m.customProgramCacheKey())?.[1] ?? 0), key: m.customProgramCacheKey().replace(/#define[^\n]*\n?/g, ' ').trim() }
      base = await add('color', v('sMap'), 'BC'); normal = await add('normal', v('sNormal'), 'N'); rough = await add('roughness', v('sRough'), 'R')
      if (v('sDetail')) { await add('detailNormal', v('sDetail'), 'N'); look.stone.detailTile = round(1 / v('sDetailTile')) }
      if (v('sMap2')) { await add('color2', v('sMap2'), 'BC'); await add('normal2', v('sNormal2'), 'N'); Object.assign(look.stone, { tile2: round(1 / v('sTile2')), tint2: lin(v('sTint2')), green: lin(v('sGreen')), plots: v('sPlots') }) }
      pbr.roughnessFactor = Math.min(1, v('sRoughAmount')); pbr.metallicFactor = m.metalness > .5 && !rough ? 1 : 0; out.normalTexture = normal && { index: normal.index, scale: Math.min(2, v('sNormalAmount')) }
    } else {
      base = await add('color', m.map ?? m.alphaMap, 'BC', m.alphaMap); normal = await add('normal', m.normalMap, 'N'); if (m.roughnessMap) rough = await add('roughness', m.roughnessMap, m.metalness > 0 ? 'ORM' : 'R')
      const glow = await add('emissive', m.emissiveMap, 'E'); await add('bump', m.bumpMap, 'H'); await add('ao', m.aoMap, 'AO')
      pbr.roughnessFactor = Math.min(1, look.roughness); pbr.metallicFactor = look.metalness; if (m.type === 'MeshBasicMaterial') pbr.roughnessFactor = 1
      if (normal) { look.normalScale = m.normalScale.x; out.normalTexture = { index: normal.index, scale: m.normalScale.x } }
      if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) * m.emissiveIntensity > 0) { look.emissive = lin(m.emissive); look.emissiveIntensity = m.emissiveIntensity; out.emissiveFactor = look.emissive.map(v => Math.min(1, v * m.emissiveIntensity)); if (glow) out.emissiveTexture = { index: glow.index } }
      for (const k of ['transmission', 'clearcoat', 'clearcoatRoughness', 'ior', 'thickness', 'sheen', 'envMapIntensity']) if (m[k] !== undefined && m[k] !== { envMapIntensity: 1, ior: 1.5 }[k] && m[k] !== 0) look[k] = m[k]
      if (Object.hasOwn(m, 'onBeforeCompile')) look.shader = m.customProgramCacheKey().slice(0, 80)
    }
    let lies = null
    const formula = !stone && FORMULAS.find(([k]) => k.test(look.shader ?? '')), marble = look.stone?.marble >= .5, granite = look.stone?.flags.includes('GRANITE')
    if (formula) { wear(out, formula[1]); lies = { tile: formula[2], way: formula[3] }; pbr.baseColorFactor = [...look.color.map(v => Math.min(1, v * formula[4])), 1]; look.scan = { set: formula[1], tile: formula[2] } }
    if (marble || granite) { const set = marble ? 'marble' : 'granite'; wear(out, set, .6); pbr.roughnessFactor = Math.min(1, look.stone.roughness); lies = { tile: marble ? 6 : 1.6, way: 'box' }; look.scan = { set, tile: lies.tile }; base = rough = null }
    if (/^water|river/.test(look.shader ?? '')) look.water = true
    if (base) pbr.baseColorTexture = { index: base.index }
    if (stone && base) { const c = mean(stone.sMap.value), f = faded(c, stone.sSat.value); pbr.baseColorFactor = [...look.color.map((v, i) => Math.min(1, Math.max(0, v * f[i] / c[i]))), 1] }
    if (rough) pbr.metallicRoughnessTexture = { index: rough.index }
    if (m.side !== THREE.FrontSide) out.doubleSided = true
    if (m.alphaTest > 0 || (base?.pic.clear && !m.transparent)) { out.alphaMode = 'MASK'; out.alphaCutoff = m.alphaTest || .5; look.cutoff = out.alphaCutoff } else if (m.transparent) { out.alphaMode = 'BLEND'; look.opacity = m.opacity }
    look.vertexColors = m.vertexColors
    const bronze = /rhodes-bronze(0\.\d+?)(0\.\d+)$/.exec(m.customProgramCacheKey()); if (bronze) { look.bronze = { green: +bronze[1], open: +bronze[2], note: 'COLOR_0 is the whole colour; TEXCOORD_1 is occlusion and verdigris (metal = metalness * (1 - .92 * verdigris))' }; pbr.baseColorFactor = [1, 1, 1, 1] }
    const same = JSON.stringify([look, { ...out, name: '' }]), twin = alike.get(same); if (twin && !stone) { used.delete(title); materials.set(m, twin); return twin }
    book.materials[title] = look; gltf.materials.push(out); const made = { index: gltf.materials.length - 1, title, look, stone, base, lies, tone: null }
    if (stone?.sMap2) { made.tone = await tones(stone, m, short); pbr.baseColorTexture = { index: made.tone.grain }; pbr.baseColorFactor = [1, 1, 1, 1] } materials.set(m, made); alike.set(same, made); return made
  }
  let glass = null
  async function panes() {                                                         // small windows with a wooden lattice and a lamp behind it
    if (glass) return glass
    const c = new OffscreenCanvas(256, 384), x = c.getContext('2d'), title = `M_${Name}_Windows`; x.fillStyle = '#3a1804'; x.fillRect(0, 0, 256, 384); const g = x.createRadialGradient(120, 235, 10, 120, 235, 260); g.addColorStop(0, '#ffc878'); g.addColorStop(.45, '#d9822c'); g.addColorStop(1, '#4a1c06'); x.fillStyle = g; x.fillRect(0, 0, 256, 384)
    x.fillStyle = '#120a05'; for (let i = 0; i <= 4; i++) x.fillRect(i * 64 - 7, 0, 14, 384); for (let i = 0; i <= 6; i++) x.fillRect(0, i * 64 - 7, 256, 14)
    const uri = `textures/T_${Name}_Windows_E.png`; await post(uri, await c.convertToBlob({ type: 'image/png' })); const index = texture({ uri }, 1)
    gltf.materials.push({ name: title, pbrMetallicRoughness: { baseColorFactor: [.05, .035, .025, 1], roughnessFactor: .5, metallicFactor: 0 }, emissiveTexture: { index }, emissiveFactor: [1, 1, 1], extensions: { KHR_materials_emissive_strength: { emissiveStrength: 2 } } }); report.glow = true
    book.materials[title] = { type: 'windows', color: [.05, .035, .025], roughness: .5, metalness: 0, sides: 1, emissive: [1, 1, 1], emissiveIntensity: 2, textures: { emissive: uri }, note: 'the game shows a furnished room here, lit in about half of them' }; return glass = { index: gltf.materials.length - 1, title, look: {} }
  }
  const grounds = new Map()
  async function terrain(land, k, m) {
    const key = `${land.photo.uuid}|${k}`; if (grounds.has(key)) return grounds.get(key)
    const title = `M_${Name}_${{ 2: 'HillPhoto', 3: 'HillPaving', 4: 'HillMasonry', 5: 'HillYards' }[k]}`, set = k === 4 ? land.masonry : land.paving, pbr = { metallicFactor: 0, roughnessFactor: 1 }, out = { name: title, pbrMetallicRoughness: pbr }, look = { type: 'land', sides: 1, metalness: 0, roughness: 1, textures: {}, ground: names.get(m) }
    const pic = async (slot, t, kind) => { const q = await picture(t, title.slice(3 + Name.length), kind); look.textures[slot] = q.uri; return texture(q, k === 2) }
    if (k === 2) { look.color = land.tint; pbr.baseColorTexture = { index: await pic('color', land.photo, 'BC') }; await pic('form', land.form, 'F'); await pic('rock', land.rock.map, 'BC'); Object.assign(look, { leaf: land.leaf, box: land.box }) }
    else { look.color = { 3: [.55, .52, .46], 4: [.31, .29, .24], 5: [.46, .39, .30] }[k]; look.tile = { 3: 3.6, 4: 5.2, 5: 6 }[k]; pbr.baseColorTexture = { index: await pic('color', set.map, 'BC') }; out.normalTexture = { index: await pic('normal', set.normalMap, 'N') } }
    pbr.baseColorFactor = [...look.color, 1]; gltf.materials.push(out); book.materials[title] = look; const made = { index: gltf.materials.length - 1, title, look }; grounds.set(key, made); return made
  }
  const means = new Map(), mean = t => {                                          // a picture's average colour, linear
    if (means.has(t)) return means.get(t)
    const c = new OffscreenCanvas(64, 64), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(t.image, 0, 0, 64, 64); const d = x.getImageData(0, 0, 64, 64).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += (d[i + k] / 255) ** 2.2 / 4096; means.set(t, s); return s
  }
  const faded = (c, sat) => { const l = c[0] * .2126 + c[1] * .7152 + c[2] * .0722; return c.map(v => l + (v - l) * sat) }
  /** Ground of several kinds: a picture of its grain alone, and the colours of each kind for the corners of the mesh. */
  async function tones(u, m, title) {
    const [a, b] = [mean(u.sMap.value), mean(u.sMap2.value)], tint = m.color.toArray(), W = 2048, c = new OffscreenCanvas(W, W), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(u.sMap.value.image, 0, 0, W, W)
    const im = x.getImageData(0, 0, W, W), d = im.data, l = a[0] * .3 + a[1] * .6 + a[2] * .1; for (let i = 0; i < d.length; i += 4) { const v = ((d[i] / 255) ** 2.2 * .3 + (d[i + 1] / 255) ** 2.2 * .6 + (d[i + 2] / 255) ** 2.2 * .1) / l * .5; d[i] = d[i + 1] = d[i + 2] = 255 * Math.min(1, v) ** (1 / 2.2) } x.putImageData(im, 0, 0)
    const uri = `textures/T_${Name}_${title}_Grain.jpg`; await post(uri, await c.convertToBlob({ type: 'image/jpeg', quality: .95 }))
    const sat = u.sSat.value, wet = u.sWet.value ? .75 : 1; return { grain: texture({ uri }), own: faded(a, sat).map((v, i) => v * tint[i] * wet), rock: b.map((v, i) => v * u.sTint2.value.toArray()[i] * tint[i] * wet), green: u.sGreen.value.toArray().map((v, i) => v * tint[i] * wet) }
  }

  // ---- what stands where
  const plants = []
  const groups = new Map(), titleOf = o => { for (let q = o; q && q !== scene; q = q.parent) if (q.name) return q.name; return '' }
  const inside = (o, test) => { for (let q = o; q; q = q.parent) if (test(q)) return true; return false }
  const count = (table, k, n = 1) => { table[k] = (table[k] ?? 0) + n }, M = new THREE.Matrix4(), color = new THREE.Color()
  scene.traverse(o => {
    if (o.isLight) { const p = o.getWorldPosition(new THREE.Vector3()), l = { type: o.type, name: o.name, color: lin(o.color), intensity: o.intensity, at: p.toArray().map(v => round(v)) }; if (o.target) l.target = o.target.getWorldPosition(new THREE.Vector3()).toArray().map(v => round(v)); if (o.distance) l.distance = o.distance; if (o.decay !== undefined) l.decay = o.decay; if (o.groundColor) l.ground = lin(o.groundColor); book.lights.push(l); return }
    if (!o.isMesh && !o.isPoints && !o.isSprite && !o.isLine) return
    const title = titleOf(o) || names.get(o.material) || o.type
    if (inside(o, q => skip.some(s => s.test(q.name)))) return count(report.left, title)
    if (o.name === 'Tree pictures') {
      const { tree, about, hue } = o.geometry.attributes; for (let i = 0; i < tree.count; i++) book.trees.push([SPECIES[about.getX(i)].id, ...[tree.getX(i), tree.getY(i), tree.getZ(i), tree.getW(i), about.getY(i) * 6.2832, about.getZ(i), hue.getX(i), hue.getY(i), hue.getZ(i)].map(v => round(v, 1e3))]); return
    }
    if (o.parent?.children.some(c => c.name === 'Tree pictures') && / (full|plain)$/.test(o.name)) { if (o.name.endsWith('full')) plants.push([o.name.slice(0, -5), o.geometry]); return }
    if (o.userData.level > 0) return
    const m = Array.isArray(o.material) ? o.material[0] : o.material
    if (!o.geometry.attributes.position?.count) return count(report.left, `${title} (empty)`)
    if (m.colorWrite === false) return count(report.left, `${title} (only for shadows)`)
    if (!o.isMesh || m.isShaderMaterial || m.type === 'ShadowMaterial') {
      const b = new THREE.Box3().setFromObject(o), values = {}; for (const [k, v] of Object.entries(m.uniforms ?? {})) { const q = v.value; if (typeof q === 'number') values[k] = round(q); else if (q?.isColor) values[k] = lin(q); else if (q?.toArray && !q.isMatrix4) values[k] = q.toArray().map(x => round(x)) }
      book.effects.push({ name: title, kind: m.type, material: names.get(m), at: o.getWorldPosition(new THREE.Vector3()).toArray().map(v => round(v)), box: b.isEmpty() ? null : [b.min.toArray().map(v => round(v)), b.max.toArray().map(v => round(v))], values, ...o.isInstancedMesh && { count: o.count } }); return
    }
    if (inside(o, q => !q.visible)) count(report.hidden, title)
    const places = []
    if (o.userData.places) for (const p of o.userData.places) places.push([new THREE.Matrix4().multiplyMatrices(o.matrixWorld, p.m), p.tint])
    else if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M); let tint = null; if (o.instanceColor) { o.getColorAt(i, color); tint = color.clone() } places.push([new THREE.Matrix4().multiplyMatrices(o.matrixWorld, M), tint]) }
    else places.push([o.matrixWorld.clone(), null])
    const real = places.filter(([p]) => Math.abs(p.determinant()) > 1e-12); if (!real.length) return count(report.left, `${title} (no places)`)
    const blocks = o.geometry === unitBlock() || (o.isInstancedMesh && o.geometry.type === 'BoxGeometry' && o.geometry.attributes.position.count === 24 && !!m.userData.uniforms?.sMap), key = `${title}|${m.uuid}|${blocks ? 'blocks' : o.geometry.uuid}`
    if (!groups.has(key)) groups.set(key, { title, m, geometry: o.geometry, blocks, places: [] }); const list = groups.get(key).places
    // a plain box gets its size into its places, so that all blocks start from the same cube
    if (blocks && o.geometry !== unitBlock()) { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, mid = b.getCenter(new THREE.Vector3()), full = b.getSize(new THREE.Vector3()); for (const [p] of real) p.multiply(new THREE.Matrix4().makeTranslation(mid.x, mid.y, mid.z)).scale(full) }
    if (/lily pads/i.test(title)) for (const [p] of real) p.elements[13] += .04          // the game draws them over the water by a depth trick
    for (const q of real) list.push(q)
  })
  // the trees of all hillsides, as models: bark, and leaves on cards
  if (plants.length) {
    const picture = async file => { const t = await new THREE.TextureLoader().loadAsync(`/world/plants/${file}.webp`); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t }, sprays = await picture('sprays'), bark = await picture('bark')
    const leaves = new THREE.MeshStandardMaterial({ map: sprays, alphaTest: .47, side: THREE.DoubleSide, roughness: .9, vertexColors: true }), wood = new THREE.MeshStandardMaterial({ map: bark, color: new THREE.Color(.9, .9, .9), roughness: .9, vertexColors: true }); leaves.name = 'Tree leaves'; wood.name = 'Tree bark'
    for (const [kind, geometry] of plants) {
      const places = book.trees.filter(t => t[0] === kind).map(([, x, y, z, height, turn, wide, ...hue]) => [new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(height * wide, height, height * wide)), new THREE.Color(...hue)]), title = `Tree ${kind}`
      const tall = places.reduce((a, [m]) => a + m.elements[5], 0) / places.length, parts = treeParts(geometry, tall, kind)
      for (const [m, g] of [[wood, parts.bark], [leaves, parts.leaves]]) if (g) groups.set(`${title}|${m.name}`, { title: `${title} ${m === wood ? 'bark' : 'leaves'}`, m, geometry: g, blocks: false, places: m === wood ? places.map(([p]) => [p, null]) : places })
    }
  }
  const many = new Map(); for (const g of groups.values()) many.set(g.title, (many.get(g.title) ?? 0) + 1)
  note(`${groups.size} parts`)

  // ---- parts
  const partNames = new Set(), turn = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3(), back = new THREE.Matrix4()
  const partName = (title, extra) => { const base = `SM_${Name}_${camel(title)}${extra ? '_' + extra : ''}`; let n = base; for (let i = 2; partNames.has(n); i++) n = `${base}_${String(i).padStart(2, '0')}`; partNames.add(n); return n }
  async function write(title, mat, rows, places, group) {
    const g = weld(rows), n = g.position.length / 3, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < g.position.length; i++) { const k = i % 3, v = g.position[i]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v }
    if (!min.every(Number.isFinite) || !max.every(Number.isFinite)) throw Error(`${title}: broken numbers`)
    const attributes = { POSITION: await accessor(g.position, 'VEC3', 5126, { min, max, target: 34962 }), NORMAL: await accessor(g.normal, 'VEC3', 5126, { target: 34962 }), TEXCOORD_0: await accessor(g.uv, 'VEC2', 5126, { target: 34962 }) }
    if (g.data1) attributes.TEXCOORD_1 = await accessor(g.data1, 'VEC2', 5126, { target: 34962 })
    if (g.data2) attributes.TEXCOORD_2 = await accessor(g.data2, 'VEC2', 5126, { target: 34962 })
    if (g.color) { const c = new Uint16Array(n * 4).fill(65535); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[i * 4 + k] = Math.round(Math.min(1, Math.max(0, g.color[i * 3 + k])) * 65535); attributes.COLOR_0 = await accessor(c, 'VEC4', 5123, { normalized: true, target: 34962 }) }
    const index = n > 65535 ? g.index : new Uint16Array(g.index.length + g.index.length % 2); if (n <= 65535) index.set(g.index)
    const indices = await accessor(index, 'SCALAR', n > 65535 ? 5125 : 5123, { target: 34963 }); gltf.accessors[indices].count = g.index.length
    gltf.meshes.push({ name: title, primitives: [{ attributes, indices, material: mat.index }] }); const mesh = gltf.meshes.length - 1
    const T = [], R = [], S = [], C = [], tinted = places.some(p => p[1]), list = places.map(([m, tint]) => {
      m.decompose(at, turn, size); back.compose(at, turn, size); if (m.elements.some((v, i) => Math.abs(v - back.elements[i]) > .02 * Math.max(1e-3, size.length()) && i < 12)) report.sheared++
      T.push(...at); R.push(turn.x, turn.y, turn.z, turn.w); S.push(...size); if (tinted) { const c = tint ?? { r: 1, g: 1, b: 1 }; C.push(c.r, c.g, c.b) }
      return [...at.toArray().map(v => round(v, 1e3)), ...turn.toArray().map(v => round(v, 1e5)), ...size.toArray().map(v => round(v)), ...tinted ? C.slice(-3).map(v => round(v, 1e3)) : []]
    })
    const node = { name: title, mesh }
    if (list.length === 1) { if (T.some(v => v)) node.translation = T; if (Math.abs(R[3]) < 1) node.rotation = R; if (S.some(v => v !== 1)) node.scale = S } else {
      const f = a => new Float32Array(a); node.extensions = { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: await accessor(f(T), 'VEC3', 5126), ROTATION: await accessor(f(R), 'VEC4', 5126), SCALE: await accessor(f(S), 'VEC3', 5126), ...tinted && { _COLOR_0: await accessor(f(C), 'VEC3', 5126) } } } }
    }
    gltf.nodes.push(node); gltf.scenes[0].nodes.push(gltf.nodes.length - 1)
    book.parts.push({ name: title, group: camel(group), material: mat.title, triangles: g.index.length / 3, box: [min.map(v => round(v)), max.map(v => round(v))], places: list })
  }
  for (const g of groups.values()) {
    const mat = await material(g.m, g.title), extra = many.get(g.title) > 1 ? mat.title.slice(3 + Name.length) : ''
    if (g.blocks) {
      const chip = mat.stone?.sChip.value ?? .05, sizes = g.places.map(([m]) => [0, 4, 8].map(i => Math.hypot(...m.elements.slice(i, i + 3)))), broken = +(/broken([\d.]+)/.exec(mat.look.stone?.key ?? '')?.[1] ?? 0), kinds = kindsOf(sizes, g.places.length > 5000 ? blockKinds * 3 : blockKinds)
      for (const [i, kind] of kinds.entries()) {
        const made = sculptBlock(kind.size, chip * .8, i + 1, broken), geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(made.position, 3)); geometry.setIndex(new THREE.BufferAttribute(made.index, 1)); geometry.computeVertexNormals()
        const rows = { position: [flat(geometry.attributes.position, geometry.index), 3], normal: [flat(geometry.attributes.normal, geometry.index), 3] }; rows.uv = [box({ position: rows.position[0] }, new THREE.Matrix4(), mat.lies ?? { tile: mat.look.stone?.tile ?? 2, way: 'box' }), 2]
        const places = kind.members.map(j => { const [m, tint = null] = g.places[j]; return [m.clone().multiply(broken && j % 2 ? HALF : ONE).scale(new THREE.Vector3(...kind.size.map(v => 1 / v))), tint ?? tone(m.elements)] })
        await write(partName(g.title, [extra, `Block${String(i + 1).padStart(2, '0')}`].filter(Boolean).join('_')), mat, rows, places, g.title)
      }
      continue
    }
    const { geometry } = g, a = geometry.attributes, rows = { position: [flat(a.position, geometry.index), 3] }, land = g.m.userData.land; let source = geometry
    if (!a.normal) { source = geometry.clone(); source.computeVertexNormals() } rows.normal = [flat(source.attributes.normal, geometry.index), 3]
    { const n = rows.normal[0]; for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (l > 1e-6) { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l } else { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0 } } }
    const world = g.places.length === 1 ? g.places[0][0] : (() => { let s = 0; const v = new THREE.Vector3(); for (const [m] of g.places) { v.setFromMatrixScale(m); s += (v.x + v.y + v.z) / 3 } s /= g.places.length; return new THREE.Matrix4().makeScale(s, s, s) })()
    const lies = mat.lies ?? { tile: mat.look.stone?.tile ?? 2, way: 'box' }
    if (mat.stone || mat.lies || !a.uv) rows.uv = [box({ position: rows.position[0] }, world, lies), 2]
    else { const uv = flat(a.uv, geometry.index), t = g.m.map ?? g.m.normalMap, r = t?.repeat ?? { x: 1, y: 1 }, f = t?.offset ?? { x: 0, y: 0 }; for (let i = 0; i < uv.length; i += 2) { uv[i] = uv[i] * r.x + f.x; uv[i + 1] = 1 - (uv[i + 1] * r.y + f.y) } rows.uv = [uv, 2] }
    if (a.color && g.m.vertexColors) {
      const ground = land && a.kind && flat(a.kind, geometry.index), c = flat(a.color, geometry.index), k = a.color.itemSize, n = c.length / k, out = new Float32Array(n * 3), flags = mat.look.stone?.flags ?? []
      if (mat.stone) {
        const ao = flags.includes('VERTEX_AO'), mix = mat.tone, one = new Float32Array(n * 2), two = mix && new Float32Array(n * 2)
        for (let i = 0; i < n; i++) {
          const [r, gr, b] = [c[i * k], c[i * k + 1], c[i * k + 2]], s = ao ? smooth(r, 0, .85) : 1, q = ao ? [.5, .42, .36].map(v => v + (1 - v) * s) : mix ? [0, 0, 0] : [r, gr, b]; one[i * 2] = ao ? r : 1; one[i * 2 + 1] = mix ? gr : flags.includes('PATINA') ? verdigris(rows.position[0], rows.normal[0], i, g.places[0][0], r) : 0
          if (mix) {
            two[i * 2] = b; const rock = smooth(gr, .32, .68), field = smooth(b, .3, .7) * .9, seen = land?.share && ground ? ground[i * 2 + 1] : 0, photo = seen > 0 ? sampled(land, rows.position[0], i, g.places[0][0]) : q
            for (let j = 0; j < 3; j++) { let v = mix.own[j]; v += (mix.rock[j] - v) * rock; v += (mix.green[j] - v) * field; q[j] = 2 * (v + (photo[j] - v) * seen) }
          }
          out.set(q, i * 3)
        }
        rows.data1 = [one, 2]; if (two) rows.data2 = [two, 2]
      } else if (mat.look.bronze) {
        const one = new Float32Array(n * 2), p = new THREE.Vector3(), q = new THREE.Vector3(), first = g.places[0][0]
        for (let i = 0; i < n; i++) { p.fromArray(rows.position[0], i * 3).applyMatrix4(first); q.fromArray(rows.normal[0], i * 3).transformDirection(first); const [tone, verd] = weathered(mat.look.color, mat.look.bronze, p.toArray(), q.y, c[i * k]); out.set(tone, i * 3); one[i * 2] = c[i * k]; one[i * 2 + 1] = verd }
        rows.data1 = [one, 2]
      } else for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = c[i * k + j]
      rows.color = [out, 3]
    }
    // panes of glass, and ground that is a photograph, paving or a wall in one mesh, become parts of their own
    const cell = a.cell && flat(a.cell, geometry.index), kind = land && a.kind && flat(a.kind, geometry.index), n = rows.position[0].length / 9, of = new Uint8Array(n), title = partName(g.title, extra)
    for (let t = 0; t < n; t++) of[t] = cell ? (cell[t * 12 + 3] > .01 ? 1 : 0) : kind ? (kind[t * 6] < .5 ? (land.share && kind[t * 6 + 1] < .97 ? 0 : 2) : 2 + Math.round(kind[t * 6])) : 0
    for (const k of new Set(of)) {
      const mine = []; of.forEach((v, t) => { if (v === k) mine.push(t) })
      const cut = (a, w) => { const b = new Float32Array(mine.length * 3 * w); mine.forEach((t, i) => b.set(a.subarray(t * 3 * w, (t + 1) * 3 * w), i * 3 * w)); return b }, some = mine.length === n ? rows : Object.fromEntries(Object.entries(rows).map(([name, [a, w]]) => [name, [cut(a, w), w]]))
      if (k === 0) { await write(title, mat, some, g.places, g.title); continue }
      const p = some.position[0]
      if (k === 1) { const c = cut(cell, 4), uv = new Float32Array(c.length / 2); for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = c[i * 4] * .5 + .5; uv[i * 2 + 1] = .5 - c[i * 4 + 1] * .5 } delete some.color; delete some.data1; await write(partName(g.title, 'Windows'), await panes(), { ...some, uv: [uv, 2] }, g.places, g.title); continue }
      delete some.color; delete some.data1; delete some.data2
      if (k === 2) { const uv = new Float32Array(p.length / 3 * 2), [x, z, w, d] = land.box, at = new THREE.Vector3(); for (let i = 0; i < p.length / 3; i++) { at.fromArray(p, i * 3).applyMatrix4(g.places[0][0]); uv[i * 2] = (at.x - x) / w; uv[i * 2 + 1] = 1 - (at.z - z) / d } some.uv = [uv, 2] }
      else some.uv = [box({ position: p }, world, { tile: { 3: 3.6, 4: 5.2, 5: 6 }[k], way: 'box' }), 2]
      await write(partName(g.title, { 2: 'Photo', 3: 'Paving', 4: 'Masonry', 5: 'Yards' }[k]), await terrain(land, k, g.m), some, g.places, g.title)
    }
  }
  if (report.glow) gltf.extensionsUsed.push('KHR_materials_emissive_strength')
  if (gltf.nodes.some(n => n.extensions)) gltf.extensionsUsed.push('EXT_mesh_gpu_instancing'); if (!gltf.extensionsUsed.length) delete gltf.extensionsUsed
  if (scene.fog) book.fog = { color: lin(scene.fog.color), density: scene.fog.density, near: scene.fog.near, far: scene.fog.far }
  await post(`${name}.gltf`, new Blob([JSON.stringify(gltf)])); await post(`${name}.json`, new Blob([JSON.stringify(book)]))
  const sum = f => book.parts.reduce((s, p) => s + f(p), 0)
  return { parts: book.parts.length, places: sum(p => p.places.length), triangles: sum(p => p.triangles), drawn: sum(p => p.triangles * p.places.length), materials: gltf.materials.length, pictures: gltf.images.length, megabytes: round(gltf.buffers[0].byteLength / 1e6, 10), trees: book.trees.length, effects: book.effects.length, lights: book.lights.length, ...report }
}
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
