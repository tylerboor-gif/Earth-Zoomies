import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TERRACES } from './babylon-layout.js'
import { createBabylonMaterials } from './babylon-materials.js'
import { Masonry, randomFrom } from './masonry.js'
import { arcade, pave } from './town-kit.js'
import { bush, creeper, datePalm, foliageMaterial, leafTexture, leafTree, palmFrondTexture, palmShade, scatter, setWind, shade } from './flora.js'

// The terraced garden: vaulted brick arcades, glazed friezes, water stepping down beside the great
// stair, and planting deep enough to spill over every parapet. Footprints match TERRACES.

const TAU = Math.PI * 2
export const FALL_X = 13.6

/** Collects plain boxes and merges them into one mesh per material. */
export class Parts {
  constructor() { this.lists = new Map() }
  add(material, geometry) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    if (!this.lists.has(material)) this.lists.set(material, [])
    this.lists.get(material).push(g)
    return this
  }
  /** Box from low to high corner; batter leans the sides in by that many metres at the top. */
  box(material, x0, x1, y0, y1, z0, z1, batter = 0) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), p = g.attributes.position
    if (batter) { for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * batter); p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * batter) } g.computeVertexNormals() }
    return this.add(material, g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
  }
  build(group, { shadow = true } = {}) {
    for (const [material, list] of this.lists) {
      const keepUv = Boolean(material.map) || Boolean(material.normalMap)
      for (const g of list) for (const name of Object.keys(g.attributes)) if (!['position', 'normal', ...(keepUv ? ['uv'] : [])].includes(name)) g.deleteAttribute(name)
      const mesh = new THREE.Mesh(mergeGeometries(list), material)
      mesh.castShadow = shadow; mesh.receiveShadow = true
      group.add(mesh)
    }
  }
}

/** Glazed band around a rectangle, with the rosettes at a constant size. */
export function friezeBand(parts, material, x0, x1, z0, z1, y, height, out = .12, sides = 'nsew') {
  const face = (length, x, z, turn) => {
    const g = new THREE.BoxGeometry(length, height, .3), uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * Math.round(length / (height * 4) * 4) / 4)
    parts.add(material, g.rotateY(turn).translate(x, y + height / 2, z))
  }
  const w = x1 - x0 + out * 2, d = z1 - z0 + out * 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  if (sides.includes('s')) face(w, cx, z1 + out - .15, 0)
  if (sides.includes('n')) face(w, cx, z0 - out + .15, Math.PI)
  if (sides.includes('e')) face(d, x1 + out - .15, cz, Math.PI / 2)
  if (sides.includes('w')) face(d, x0 - out + .15, cz, -Math.PI / 2)
}

/** The stepped battlement of Mesopotamian walls. */
export function steppedMerlon() {
  const parts = [[1.7, .5, 0], [1.1, .5, .5], [.5, .5, 1]].map(([w, h, y]) => new THREE.BoxGeometry(w, h, .7).translate(0, y + h / 2, 0))
  const g = mergeGeometries(parts); g.deleteAttribute('uv'); return g
}

export function merlonRow(rows, x0, z0, x1, z1, y, gap = 2.2) {
  const length = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(length / gap)), yaw = Math.atan2(-(z1 - z0), x1 - x0)
  for (let i = 0; i < n; i++) { const t = (i + .5) / n; rows.push([x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t, 1, 1, 1, yaw]) }
}

/** Square buttressed tower with recessed panels, glazed crown and stepped battlements. */
export function brickTower(parts, mats, merlons, { x, z, w, d, y, height, wall = mats.brick, crown = mats.glazed }) {
  const a = w / 2, b = d / 2
  parts.box(wall, x - a + .35, x + a - .35, y, y + height, z - b + .35, z + b - .35)
  const strips = (length, put) => { const n = Math.max(2, Math.round(length / 1.9)); for (let i = 0; i <= n; i++) put(-length / 2 + i / n * length) }
  strips(w - 1.1, u => { for (const s of [-1, 1]) parts.box(wall, x + u - .55, x + u + .55, y, y + height - 2.2, z + s * (b - .3) - .3, z + s * (b - .3) + .3) })
  strips(d - 1.1, u => { for (const s of [-1, 1]) parts.box(wall, x + s * (a - .3) - .3, x + s * (a - .3) + .3, y, y + height - 2.2, z + u - .55, z + u + .55) })
  parts.box(crown, x - a - .1, x + a + .1, y + height - 2.2, y + height, z - b - .1, z + b + .1)
  friezeBand(parts, mats.frieze, x - a, x + a, z - b, z + b, y + height - 1.6, 1, .24)
  parts.box(mats.trim, x - a - .3, x + a + .3, y + height, y + height + .3, z - b - .3, z + b + .3)
  const top = y + height + .3
  merlonRow(merlons, x - a, z - b, x + a, z - b, top); merlonRow(merlons, x - a, z + b, x + a, z + b, top)
  merlonRow(merlons, x - a, z - b, x - a, z + b, top); merlonRow(merlons, x + a, z - b, x + a, z + b, top)
}

function createWaterfallMist(mistOrigins, timeUniform, low) {
  const perFall = low ? 20 : 48
  const positions = []
  const seeds = []
  const sizes = []
  const rand = randomFrom(9913)
  for (const { x, y, z, width } of mistOrigins) {
    for (let i = 0; i < perFall; i++) {
      positions.push(
        x + (rand() - 0.5) * (width + 2.6),
        y + 0.25 + rand() * 0.85,
        z + (rand() - 0.5) * 3.8,
      )
      seeds.push(rand())
      sizes.push(2.0 + rand() * 2.6)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1))
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1))

  const material = new THREE.ShaderMaterial({
    uniforms: { time: timeUniform },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aSeed;
      attribute float aSize;
      uniform float time;
      varying float vAlpha;
      void main() {
        float cycle = fract(time * (0.24 + aSeed * 0.16) + aSeed * 7.3);
        vec3 p = position;
        p.y += cycle * (2.8 + aSeed * 2.5);
        p.x += sin(time * 0.9 + aSeed * 19.0) * (0.45 + cycle * 1.2);
        p.z += cycle * 1.6 + cos(time * 0.7 + aSeed * 13.0) * 0.55;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * (1.0 + cycle * 1.4) * 200.0) / max(2.0, -mv.z), 4.0, 104.0);
        vAlpha = sin(cycle * 3.14159) * 0.20 * (1.0 - smoothstep(145.0, 340.0, -mv.z));
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float puff = smoothstep(0.5, 0.08, d);
        vec3 col = vec3(0.96, 0.98, 0.94);
        gl_FragColor = vec4(col, puff * puff * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 4
  return { points, geometry, material }
}

function parabolicWaterfallGeometry(width, rise, run) {
  const segX = 10
  const segY = 16
  const positions = []
  const uvs = []
  const indices = []
  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY // 0 = splash base, 1 = upper spillway lip
    const drop = 1 - v // 0 at lip, 1 at bottom
    const y = v * rise
    const z = Math.pow(drop, 0.52) * run
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX
      const x = (u - 0.5) * width * (1 + drop * 0.12)
      const bow = Math.sin(u * Math.PI) * 0.18 * (1 - drop * 0.3)
      positions.push(x, y, z + bow)
      uvs.push(u, v)
      if (iy > 0 && ix > 0) {
        const d = iy * (segX + 1) + ix
        const a = d - (segX + 1) - 1
        indices.push(a, d - 1, d - (segX + 1), d - 1, d, d - (segX + 1))
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export function createBabylonGarden(scene, { quality = 'balanced', maxAnisotropy = 4 } = {}) {
  const low = quality === 'low' || quality === 0
  const group = new THREE.Group()
  group.name = 'Hanging Gardens of Babylon'
  scene.add(group)
  const clock = { value: 0 }, r = randomFrom(604)
  const mats = createBabylonMaterials(maxAnisotropy, clock, { quality })
  const parts = new Parts(), merlons = [], floor = new Masonry(12), stairs = new Masonry(13), mist = []
  const spots = { broad: [], cypress: [], palm: [], bush: [], bloom: [], vine: [], flowerVine: [] }

  const plant = (x, y, z, big) => {
    const k = r()
    if (big && k < .30) spots.broad.push([x, y, z, .75 + r() * .45, .75 + r() * .4, .75 + r() * .45, r() * TAU])
    else if (big && k < .58) spots.cypress.push([x, y, z, .75 + r() * .3, .8 + r() * .45, .75 + r() * .3, r() * TAU])
    else if (big && k < .92) { const s = .55 + r() * .4; spots.palm.push([x, y, z, s, s * (.85 + r() * .3), s, r() * TAU, (r() - .5) * .14, (r() - .5) * .14]) }
  }
  /** A walled bed of dark earth along one axis, crowded with planting. */
  const bed = (x0, x1, z0, z1, y, spacing = 5.2) => {
    if (x1 - x0 < 1 || z1 - z0 < 1) return
    parts.box(mats.trim, x0, x1, y, y + .62, z0, z1); parts.box(mats.soil, x0 + .3, x1 - .3, y + .5, y + .68, z0 + .3, z1 - .3)
    const long = Math.max(x1 - x0, z1 - z0), alongX = x1 - x0 >= z1 - z0, wide = alongX ? z1 - z0 : x1 - x0
    const at = (u, v) => alongX ? [x0 + u, z0 + v] : [x0 + v, z0 + u]
    for (let u = spacing * .4; u < long - 1; u += spacing * (.75 + r() * .5)) { const [x, z] = at(u, wide * (.3 + r() * .4)); plant(x, y + .6, z, true) }
    for (let i = 0; i < long * wide * (low ? .35 : .8); i++) {
      const [x, z] = at(.5 + r() * (long - 1), .4 + r() * (wide - .8)), s = .6 + r() * .75
      ;(r() < .16 ? spots.bloom : spots.bush).push([x, y + .45, z, s * 1.2, s, s * 1.2, r() * TAU])
    }
  }
  const drape = (x, y, z, nx, nz, room) => {
    const s = .75 + r() * .8, drop = Math.min(1.5, room / 4.8) * (.22 + r() * r() * .75)
    ;(r() < .13 ? spots.flowerVine : spots.vine).push([x + nx * .2, y, z + nz * .2, s, drop, 1, Math.atan2(nx, nz)])
  }

  TERRACES.forEach((tier, index) => {
    const base = TERRACES[index - 1]?.y ?? 0, next = TERRACES[index + 1], h = tier.y - base
    const X = tier.width / 2, F = tier.z + tier.depth / 2, B = tier.z - tier.depth / 2, s2 = tier.stairWidth / 2
    // vaulted substructure: open arcades in front of a shadowed inner wall
    const deck = .95, arch = { height: h - deck, depth: 2.6, span: index === 3 ? 3.6 : 4.6, pier: 1.9 }
    const run = (length, place) => {
      const n = Math.max(1, Math.round((length - arch.pier) / (arch.span + arch.pier)))
      const a = arcade({ ...arch, count: n, spring: Math.max(1.2, arch.height - arch.span / 2 - 1.5) })
      a.geometry.scale(length / a.length, 1, 1); place(a.geometry); parts.add(mats.brick, a.geometry)
    }
    for (const s of [-1, 1]) {
      const from = s2 + 1.1, to = X - 3
      run(to - from, g => g.translate(s * (from + to) / 2, base, F - 1.4))
      run(tier.depth - 6, g => g.rotateY(Math.PI / 2).translate(s * (X - 1.4), base, tier.z))
    }
    run(tier.width - 6, g => g.translate(0, base, B + 1.4))
    parts.box(mats.brick, -X + 5, X - 5, base, tier.y - deck, B + 5, F - 5)
    parts.box(mats.brick, -X + .1, X - .1, tier.y - deck, tier.y - .3, B + .1, F - .1)
    friezeBand(parts, mats.frieze, -X, X, B, F, tier.y - deck, .8)
    pave(floor, { left: -X, right: X, back: B, front: F, y: tier.y, slab: 1.7 })

    // corner towers
    for (const s of [-1, 1]) for (const [z, extra] of [[F - 2.6, 2.6], [B + 2.6, 2.6]]) brickTower(parts, mats, merlons, { x: s * (X - 2.6), z, w: 6.4, d: 6.4, y: base, height: h + extra })

    // parapets with stepped battlements, broken where the water leaves
    const rail = (x0, z0, x1, z1) => {
      parts.box(mats.brick, Math.min(x0, x1) - .3, Math.max(x0, x1) + .3, tier.y - .3, tier.y + .75, Math.min(z0, z1) - .3, Math.max(z0, z1) + .3)
      parts.box(mats.trim, Math.min(x0, x1) - .42, Math.max(x0, x1) + .42, tier.y + .75, tier.y + .92, Math.min(z0, z1) - .42, Math.max(z0, z1) + .42)
    }
    for (const s of [-1, 1]) {
      rail(s * (s2 + .4), F - .4, s * (FALL_X - 2.3), F - .4); rail(s * (FALL_X + 2.3), F - .4, s * (X - 6), F - .4)
      rail(s * (X - .4), F - 6, s * (X - .4), B + 6)
    }
    rail(-X + 6, B + .4, X - 6, B + .4)

    // stair with solid cheek walls
    const n = Math.round(h / .30), rise = h / n, tread = tier.stairRun / n
    for (let i = 0; i < n; i++) for (let x = -s2; x < s2 - .05;) { const w = Math.min(1.8 + r() * 2.2, s2 - x); stairs.block(x + w / 2, tier.y - (i + .5) * rise - .35, F + (i + .5) * tread, 0, 1, w - .02, rise + .7, tread + .05); x += w }
    for (const s of [-1, 1]) {
      const steps = Math.round(tier.stairRun / 2.6)
      for (let i = 0; i < steps; i++) {
        const z0 = F + i * tier.stairRun / steps, z1 = F + (i + 1) * tier.stairRun / steps, top = tier.y - i * h / steps + .9
        const x0 = s < 0 ? -s2 - 1.5 : s2, x1 = x0 + 1.5
        parts.box(mats.brick, x0, x1, base, top - .2, z0, z1); parts.box(mats.trim, x0 - .12, x1 + .12, top - .2, top, z0 - .05, z1 + .1)
        const q = .75 + r() * .3; (i % 3 ? spots.bush : spots.bloom).push([(x0 + x1) / 2, top - .1, (z0 + z1) / 2, q, q, q, r() * TAU])
      }
    }

    // water: a rill from the foot of the wall above to the lip, then a free fall
    const wall = next ? next.z + next.depth / 2 : F - 9
    for (const s of [-1, 1]) {
      const x = s * FALL_X, y = tier.y
      for (const q of [-1, 1]) parts.box(mats.trim, x + q * 2.1 - .3, x + q * 2.1 + .3, y - .1, y + .55, wall, F - .2)
      parts.box(mats.pool, x - 1.9, x + 1.9, y - .05, y + .34, wall, F - .1)
      const run2 = 1.7 + h * .06, fall = new THREE.Mesh(parabolicWaterfallGeometry(3.3, h + .3, run2), mats.waterfall)
      fall.position.set(x, base + .3, F - .15); fall.renderOrder = 3; fall.userData.skipGtao = true
      group.add(fall)
      if (index === 0) { parts.box(mats.trim, x - 4, x + 4, 0, .5, F + .2, F + 7); parts.box(mats.pool, x - 3.6, x + 3.6, .3, .54, F + .5, F + 6.6) }
      mist.push({ x, y: base + .2, z: F + run2, width: 3 })
    }

    // planting: a deep bed behind every parapet and a second against the wall above
    const y = tier.y, side = next ? (tier.width - next.width) / 2 : 6
    for (const s of [-1, 1]) {
      const span = (a, b, ...rest) => bed(s < 0 ? -b : a, s < 0 ? -a : b, ...rest)
      span(FALL_X + 2.8, X - 6.4, F - 5, F - .9, y); if (FALL_X - 2.6 > s2 + 2.2) span(s2 + 2.0, FALL_X - 2.6, F - 4.2, F - .9, y, 3.6)
      span(X - 4.8, X - .9, B + 6.6, F - 6.6, y)
      if (next) { span(FALL_X + 3, next.width / 2 - 3, wall + 1.6, wall + 4.4, y); span(next.width / 2 + 1.2, next.width / 2 + 3.8, B + 7, wall - 3, y) }
      for (let x = s2 + 1.4; x < X - 5.5; x += 1.2 + r()) if (Math.abs(x - FALL_X) > 2.6 && Math.sin(x * .57 + index * 2 + s) + r() * .8 > -.1) drape(s * x, y + .8, F, 0, 1, h)
      for (let z = B + 6; z < F - 6; z += 1.3 + r()) if (Math.sin(z * .5 + index) + r() * .8 > -.1) drape(s * X, y + .8, z, s, 0, h)
    }
    bed(-X + 7, X - 7, B + .9, B + 4.4, y)
    for (let x = -X + 7; x < X - 7; x += 1.6 + r()) drape(x, y + .8, B, 0, -1, h)
    if (index) for (const s of [-1, 1]) for (let x = s2 + 4; x < X - 6; x += 6.5) if (Math.abs(x - FALL_X) > 3) spots.bush.push([s * x, base + .1, F - 2.6, 1.3, 1.5, 1.3, r() * TAU])
  })

  // ---- crowning gate of glazed brick, colonnades and a roof garden
  const top = TERRACES[3], Y = top.y, gz = -29
  const gate = arcade({ count: 1, span: 5.4, pier: 3.4, height: 11.5, depth: 5, spring: 5 })
  parts.add(mats.glazed, gate.geometry.translate(0, Y, gz))
  friezeBand(parts, mats.frieze, -6.1, 6.1, gz - 2.5, gz + 2.5, Y + 9.2, 1.4)
  merlonRow(merlons, -6, gz + 2.1, 6, gz + 2.1, Y + 11.5); merlonRow(merlons, -6, gz - 2.1, 6, gz - 2.1, Y + 11.5)
  for (const s of [-1, 1]) {
    brickTower(parts, mats, merlons, { x: s * 8.2, z: gz, w: 5.6, d: 7.4, y: Y, height: 14.5, wall: mats.glazed, crown: mats.glazed })
    parts.box(mats.brick, s < 0 ? -19 : 11, s < 0 ? -11 : 19, Y, Y + 6.6, gz - 4.6, gz - 1.6)
    parts.box(mats.timber, s < 0 ? -19.6 : 10.8, s < 0 ? -10.8 : 19.6, Y + 6.6, Y + 7.1, gz - 5, gz + 4.6)
    parts.box(mats.brick, s < 0 ? -19.4 : 10.9, s < 0 ? -10.9 : 19.4, Y + 7.1, Y + 8, gz - 4.8, gz + 4.4)
    friezeBand(parts, mats.frieze, s < 0 ? -19.4 : 10.9, s < 0 ? -10.9 : 19.4, gz - 4.8, gz + 4.4, Y + 7.15, .8)
    bed(s < 0 ? -19 : 11.2, s < 0 ? -11.2 : 19, gz - 4.4, gz + 4, Y + 8, 3)
    for (let x = 11.4; x < 19.4; x += 1.1) drape(s * x, Y + 8.1, gz + 4.5, 0, 1, 4)
    for (let z = gz - 4; z < gz + 4; z += 1.2) drape(s * 19.5, Y + 8.1, z, s, 0, 5)
  }
  const column = new THREE.LatheGeometry([[.62, 0], [.72, .25], [.5, .5], [.46, 1], [.4, 4.9], [.46, 5.1], [.4, 5.3], [.55, 5.8], [.95, 6.4], [1, 6.6], [0, 6.6]].map(p => new THREE.Vector2(...p)), 20)
  const columns = []
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) columns.push([s * (12 + i * 2.25), Y, gz + 3.6, 1, 1, 1])
  group.add(scatter(column, mats.trim, columns, { name: 'Palm columns' }))
  parts.box(mats.dark, -2.6, 2.6, Y, Y + 7.6, gz - 2.45, gz - 2.3)

  // ---- foot of the stair: fire bowls and planted beds
  for (const s of [-1, 1]) for (const [x0, x1, z0, z1] of [[21, 60, 34.5, 38.5], [15, 27, 47, 55], [32, 46, 44, 52]]) bed(s < 0 ? -x1 : x0, s < 0 ? -x0 : x1, z0, z1, 0, 4.6)

  parts.build(group)
  group.add(floor.mesh(mats.paving, { name: 'Terrace paving', shadow: false }), stairs.mesh(mats.steps, { name: 'Great stair', shadow: false }))
  group.add(scatter(steppedMerlon(), mats.brick, merlons, { name: 'Stepped battlements' }))

  const textures = [
    leafTexture({ hue: 82, saturation: 25, light: 22, seed: 21, size: 17, narrow: .5 }), leafTexture({ hue: 70, saturation: 15, light: 15, seed: 13, size: 12, narrow: .3, count: 380 }),
    leafTexture({ hue: 84, saturation: 28, light: 20, seed: 23, size: 22, narrow: .62, count: 170 }), leafTexture({ hue: 336, spread: 34, saturation: 19, light: 43, seed: 24, size: 13, narrow: .8, count: 260 }),
    palmFrondTexture(), palmFrondTexture(true),
  ]
  const leaf = textures.map((t, i) => foliageMaterial(t, { sway: [.12, .06, .08, .07, .16, .14][i], through: i === 5 ? .25 : .55, boost: i > 3 ? .1 : .26 }))
  const tints = ['#ffffff', '#dfe8c6', '#f0ebcf', '#cfdcb8']
  const put = (rows, geometry, material, options) => { if (rows.length) group.add(scatter(geometry, material, rows, options)) }
  const split = (rows, n) => Array.from({ length: n }, (_, k) => rows.filter((_, i) => i % n === k))
  split(spots.broad, 3).forEach((rows, i) => { const t = leafTree(41 + i, 'broad', low ? 80 : 150); put(rows, t.wood, mats.bark, { name: 'Fig and pomegranate trunks' }); put(rows, t.leaves, leaf[0], { name: 'Fig and pomegranate crowns', tints }) })
  { const t = leafTree(47, 'cypress', low ? 70 : 120); put(spots.cypress, t.wood, mats.bark, { shadow: false }); put(spots.cypress, t.leaves, leaf[1], { name: 'Cypresses', tints }) }
  split(spots.palm, 3).forEach((rows, i) => { const p = datePalm(5 + i * 6); put(rows, p.trunk, mats.bark, { name: 'Palm trunks', shadow: false }); if (rows.length) shade(group, palmShade(5 + i * 6), rows); put(rows, p.crown, leaf[4], { name: 'Palm crowns', tints }); put(rows, p.skirt, leaf[5], { name: 'Dry fronds', shadow: false }) })
  split(spots.bush, 3).forEach((rows, i) => put(rows, bush(51 + i), leaf[2], { name: 'Shrubs', tints }))
  put(spots.bloom, bush(57), leaf[3], { name: 'Oleander and roses', tints: ['#fff6ee', '#f2dccb', '#efe6ea', '#e2b9b0'] })
  split(spots.vine, 3).forEach((rows, i) => put(rows, creeper(61 + i, low ? 24 : 40), leaf[2], { name: 'Hanging vines', tints }))
  put(spots.flowerVine, creeper(67, low ? 24 : 40), leaf[3], { name: 'Flowering vines' })
  const spray = createWaterfallMist(mist, clock, low)
  group.add(spray.points)

  return {
    mats, clock,
    update(time) { const t = Number.isFinite(time) ? time : 0; clock.value = t; setWind(t) },
    dispose() {
      const resources = new Set()
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material?.isMaterial) resources.add(node.material)
        if (node.isInstancedMesh) resources.add(node)
      })
      for (const item of [...resources, ...textures]) item.dispose()
      mats.dispose()
      group.removeFromParent()
    },
  }
}
