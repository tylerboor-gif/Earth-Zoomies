import * as THREE from 'three'
import { gizaNoise as noise } from './giza-layout.js'
import { Masonry, randomFrom } from './masonry.js'
import { pave, stonePlatform } from './town-kit.js'
import { bladeTexture, foliageMaterial, leafTexture, leafTree, rock, scatter, tuft } from './flora.js'
import { createSmoke } from './pharos-fire.js'
import { STONE_NOISE } from './stone.js'
import { box, columnShade, doricColumn, lathe, merge, shade } from './olympia-temple.js'
import { ALTAR, GUESTHOUSE, HERA, KRONION, PALAESTRA, PHILIPPEION, RIVER_LEVEL, STADIUM, STOA, TERRACE, TREASURIES, VICTORY, WINNERS, WORKSHOP, grovePlan, olympiaTerrain, riverGap } from './olympia-layout.js'

// The Altis, the sacred grove around the temple: olives and planes after rain, the older temple of
// Hera, the round Philippeion, the treasuries under the hill of Kronos, two rivers and the hills.

const TAU = Math.PI * 2
const span = (a, b, step) => { const out = []; for (let v = a; v < b; v += step) out.push(v); out.push(b); return out }

/** How trodden the earth is: paths and squares are bare, everything else grows. */
const trodden = (x, z) => {
  const near = (d, w) => 1 - THREE.MathUtils.smoothstep(d, w * .5, w)
  const path = (ax, az, bx, bz, w) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return near(Math.hypot(x - ax - dx * t, z - az - dz * t) + (noise(x / 5, z / 5) - .5) * 4, w) }
  return Math.max(path(95, 0, 270, 1, 20), path(-110, 52, 110, 62, 14), path(-110, 52, -128, -170, 13), path(-125, -172, 200, -176, 13), path(125, 20, 140, -178, 14), path(140, -168, 230, -164, 11), path(-110, 52, -230, 90, 11), path(66, -80, 90, 0, 13),
    near(Math.hypot(x - ALTAR.x, z - ALTAR.z), 42), near(Math.max(Math.abs(x) - 82, Math.abs(z) - 37), 16), near(Math.max(STADIUM.x0 - x, x - STADIUM.x1, STADIUM.z0 - z, z - STADIUM.z1, 0), 4), near(Math.hypot(x - 262, (z - 6) * .8), 34))
}

function land(material, xs, zs, name) {
  const w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, y = olympiaTerrain(x, z), e = 1.6
    const slope = Math.hypot(olympiaTerrain(x + e, z) - olympiaTerrain(x - e, z), olympiaTerrain(x, z + e) - olympiaTerrain(x, z - e)) / (2 * e)
    const bank = 1 - THREE.MathUtils.smoothstep(riverGap(x, z), 5, 16), bare = Math.min(1, THREE.MathUtils.smoothstep(slope, .45, 1) + bank * .55)
    const grown = (.42 + .95 * noise(x / 27 + 3, z / 27)) * (1 - trodden(x, z)) * (1 - bank) * (1 - bare)
    position.set([x, y, z], i * 3); color.set([1, bare, Math.min(1, grown + (Math.hypot(x, z) > 500 ? .2 : 0))], i * 3)
    if (row && col) index.push(i - w - 1, i - 1, i - w, i - 1, i, i - w)
  }))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.name = name
  return mesh
}

/** Grows or shrinks every leaf card about its own middle. */
function resize(leaves, k) {
  const a = leaves.attributes.position.array
  for (let c = 0; c < a.length; c += 12) for (let q = 0; q < 3; q++) {
    const middle = (a[c + q] + a[c + 3 + q] + a[c + 6 + q] + a[c + 9 + q]) / 4
    for (let v = 0; v < 12; v += 3) a[c + v + q] = middle + (a[c + v + q] - middle) * k
  }
  return leaves
}

/** Slow green river water that mirrors the sky. */
function riverMaterial(clock) {
  const m = new THREE.MeshStandardMaterial({ color: '#39402c', roughness: .07, metalness: 0, envMapIntensity: 1.25 })
  m.customProgramCacheKey = () => 'olympia-river'
  m.onBeforeCompile = shader => {
    shader.uniforms.rClock = clock
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 rPos;').replace('#include <fog_vertex>', '#include <fog_vertex>\nrPos = (modelMatrix * vec4(transformed, 1.)).xyz;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 rPos; uniform float rClock; ${STONE_NOISE}
      float ripple(vec2 p) { return sNoise(p * .32 + vec2(rClock * .5, 0.)) * .9 + sNoise(p * 1.1 + vec2(rClock * .9, rClock * .3)) * .32 + sNoise(p * 3.1 - vec2(0., rClock * 1.1)) * .09; }`)
      .replace('#include <normal_fragment_maps>', `
        float calm = 1. - smoothstep(60., 500., length(cameraPosition - rPos)); vec2 rp = rPos.xz; float r0 = ripple(rp);
        vec3 wave = normalize(vec3(r0 - ripple(rp + vec2(.3, 0.)), 2.6 - calm, r0 - ripple(rp + vec2(0., .3)))); normal = normalize((viewMatrix * vec4(wave, 0.)).xyz);`)
  }
  return m
}

export function createGrove(group, mats, { low = false } = {}) {
  const r = randomFrom(3320), put = (...a) => { const m = scatter(...a); group.add(m); return m }
  const walls = new Masonry(601), pale = new Masonry(602), floor = new Masonry(603)
  const cores = [], roofs = [], trim = [], dark = [], blue = [], red = [], pillars = new Map()
  const column = (radius, height, row) => { const key = `${radius}|${height}`; if (!pillars.has(key)) pillars.set(key, []); pillars.get(key).push(row) }

  // ---- ground: one fine middle and coarser rings
  const k = low ? 2 : 1, X = [-270, 270], Z = [-240, 180]
  group.add(land(mats.ground, span(X[0], X[1], 4 * k), span(Z[0], Z[1], 4 * k), 'Sanctuary ground'))
  const ring = [[-560, X[0], -740, 640], [X[1], 620, -740, 640], [X[0], X[1], -740, Z[0]], [X[0], X[1], Z[1], 640]]
  for (const [a, b, c, d] of ring) group.add(land(mats.ground, span(a, b, 9 * k), span(c, d, 9 * k), 'Valley floor'))
  for (const [a, b, c, d] of [[-3000, -560, -3000, 3000], [620, 3000, -3000, 3000], [-560, 620, -3000, -740], [-560, 620, 640, 3000]]) group.add(land(mats.ground, span(a, b, 52), span(c, d, 52), 'Hills'))
  const clock = { value: 0 }, water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 2400).rotateX(-Math.PI / 2).translate(0, RIVER_LEVEL, 180), riverMaterial(clock)); water.name = 'Rivers'; water.receiveShadow = true; group.add(water)

  // ---- small temples
  const shrine = ({ x, z, w, d, h, y = 0, columns, front = 0, paint = blue, foot = 1.2 }) => {
    for (let i = 0; i < 2; i++) cores.push(stonePlatform(pale, floor, { left: x - w - .7 + i * .7, right: x + w + .7 - i * .7, back: z - d - .7 + i * .7, front: z + d + .7 - i * .7, bottom: i ? y + .4 : y - foot, top: y + .45 * (i + 1), course: .6, width: 2.2, slab: 2.1 }).geometry)
    const Y = y + .9, radius = h * .092
    if (columns) {
      const [nx, nz] = columns
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (!i || !j || i === nx - 1 || j === nz - 1) column(radius, h, [x - w + 1.3 + i * (2 * w - 2.6) / (nx - 1), Y, z - d + 1.3 + j * (2 * d - 2.6) / (nz - 1), 1, 1, 1])
    } else for (const e of [-.42, .42]) column(radius * .82, h, [x + e * w, Y, z + d - .8, 1, 1, 1])
    // walls of the room inside; treasuries open to the south between two columns
    const iw = columns ? w - 4.6 : w - .3, id = columns ? d - 4.6 : d - .3
    for (const [a, b, len, off] of [[0, 1, iw * 2, id], [0, -1, iw * 2, id], [1, 0, id * 2, iw], [-1, 0, id * 2, iw]]) {
      if (!columns && b === 1) { for (const e of [-1, 1]) pale.wall({ x: x + e * (iw - .35), y: Y, z: z + id, nx: 0, nz: 1, length: .8, height: h, course: .8, width: 1.4, depth: 1.2, rough: .01 }); continue }
      const door = columns && (front ? a === front : b === 1)
      pale.wall({ x: x + a * off, y: Y, z: z + b * off, nx: a, nz: b, length: len, height: h, course: .8, width: 1.9, depth: .9, rough: .012, ...(door ? { hole: t => (t < Y + h * .66 ? 1.5 : 0), sill: Y + h * .66 } : {}) })
    }
    if (columns) { cores.push(box(iw * 2 - 1.2, h, id * 2 - 1.2, x, Y + h / 2, z)); dark.push(box(front ? .2 : 3, h * .66, front ? 3 : .2, x + (front ? front * (iw - .5) : 0), Y + h * .33, z + (front ? 0 : id - .5))) }
    else { cores.push(box(w * 2 - 1.4, h, 1, x, Y + h / 2, z + d - 4.4)); dark.push(box(1.5, h * .7, .1, x, Y + h * .35, z + d - 3.86)) }
    const t = Y + h
    trim.push(box(w * 2 + .1, .9, d * 2 + .1, x, t + .45, z)); paint.push(box(w * 2 - .1, .9, d * 2 - .1, x, t + 1.3, z)); trim.push(box(w * 2 + 1, .35, d * 2 + 1, x, t + 1.9, z))
    const n = Math.round(w / .8), m = Math.round(d / .8)
    for (let i = 0; i <= n; i++) for (const s of [-1, 1]) trim.push(box(.85, .82, .2, x - w + i * 2 * w / n, t + 1.32, z + s * d))
    for (let i = 1; i < m; i++) for (const s of [-1, 1]) trim.push(box(.2, .82, .85, x + s * w, t + 1.32, z - d + i * 2 * d / m))
    // ridge runs along the long side; treasuries look south
    const along = columns ? 0 : 1, half = along ? w + .5 : d + .5, long = along ? d + .5 : w + .5, rise = half * .27, tilt = Math.atan2(rise, half)
    const gable = new THREE.ExtrudeGeometry(new THREE.Shape([[-half + .4, 0], [half - .4, 0], [0, rise - .1]].map(p => new THREE.Vector2(...p))), { depth: long * 2 - 1.6, bevelEnabled: false }).translate(0, 0, .8 - long)
    trim.push(gable.rotateY(along ? 0 : Math.PI / 2).translate(x, t + 2.05, z))
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(long * 2 + .5, .3, half / Math.cos(tilt) + .3).rotateX(s * tilt).translate(0, rise / 2 + .15, s * half / 2)
      roofs.push((along ? g.rotateY(Math.PI / 2) : g).translate(x, t + 2.1, z))
    }
  }
  shrine({ ...HERA, front: 1, paint: red })
  TREASURIES.forEach((t, i) => shrine({ ...t, y: TERRACE.y - .9, foot: .4, paint: i % 2 ? red : blue }))
  cores.push(stonePlatform(walls, floor, { left: TERRACE.x0, right: TERRACE.x1, back: TERRACE.z0, front: TERRACE.z1, bottom: -1.5, top: TERRACE.y, course: .85, width: 1.9, slab: 2.6, sides: 'sew' }).geometry)
  for (let i = 0; i < 7; i++) for (let x = TERRACE.x0; x < TERRACE.x1; x += 3.1) floor.block(x + 1.5, TERRACE.y * (1 - (i + .5) / 7) - .1 , TERRACE.z1 + i * .75 + .4, 0, 1, 3.05, TERRACE.y / 7 + .3, .8)

  // ---- the round Philippeion
  {
    const { x, z, radius, h, columns } = PHILIPPEION
    for (const [q, y, t] of [[radius + 1.6, -1.4, 1.75], [radius + 1, .35, .33], [radius + .5, .68, .32]]) trim.push(new THREE.CylinderGeometry(q, q, t, 72).translate(x, y + t / 2, z))
    for (let i = 0; i < columns; i++) { const a = i / columns * TAU; column(.72, h - 1, [x + Math.cos(a) * (radius - 1), 1, z + Math.sin(a) * (radius - 1), 1, 1, 1]) }
    const n = 26; for (let y = 1; y < h; y += .82) for (let i = 0; i < n; i++) { const a = (i + (Math.round(y / .82) % 2) / 2) / n * TAU; if (Math.abs(Math.sin(a - .5)) < .16 && Math.cos(a - .5) > 0 && y < 6.4) continue; pale.block(x + Math.cos(a) * 8, y + .41, z + Math.sin(a) * 8, Math.cos(a), Math.sin(a), TAU * 8.4 / n - .02, .8, .8) }
    { const c = Math.cos(.5), s = Math.sin(.5), at = u => [x + c * 8.2 - s * u, z + s * 8.2 + c * u]; for (const u of [-1.75, 1.75]) { const [a, b] = at(u); trim.push(box(1.5, 6.3, .8, a, 4.1, b, -.5)) } const [a, b] = at(0); trim.push(box(1.7, .9, 5, a, 7.5, b, -.5)); dark.push(box(.2, 6, 2.8, x + c * 7.75, 4, z + s * 7.75, -.5)) }
    cores.push(new THREE.CylinderGeometry(7.7, 7.7, h - 1, 40).translate(x, (h + 1) / 2, z))
    trim.push(lathe([[0, 0], [radius - .1, 0], [radius - .1, 1], [radius + .1, 1], [radius + .1, 1.7], [radius + .7, 1.9], [radius + .7, 2.3], [0, 2.3]], 72).translate(x, h, z))
    blue.push(new THREE.CylinderGeometry(radius + .13, radius + .13, .5, 72, 1, true).translate(x, h + 1.4, z))
    roofs.push(new THREE.ConeGeometry(radius + 1, 4, 60).translate(x, h + 4.3, z)); trim.push(lathe([[0, 0], [.9, 0], [.5, .5], [1, 1.2], [.7, 1.9], [0, 2.4]], 20).translate(x, h + 6, z))
    for (let i = 0; i < columns; i++) { const a = i / columns * TAU; trim.push(new THREE.SphereGeometry(.34, 8, 6).translate(x + Math.cos(a) * (radius + .6), h + 2.4, z + Math.sin(a) * (radius + .6))) }
  }

  // ---- echo stoa: painted hall open to the temple
  {
    const { x, z, depth, length, h, columns } = STOA
    cores.push(stonePlatform(walls, floor, { left: x - depth - 1, right: x + depth + 1, back: z - length - 1, front: z + length + 1, bottom: -1.5, top: .7, course: .75, width: 2, slab: 2.4 }).geometry)
    for (let i = 0; i < columns; i++) column(.52, h, [x - depth + .9, .7, z - length + 1 + i * (2 * length - 2) / (columns - 1), 1, 1, 1])
    for (const [nx, off] of [[1, depth], [-1, depth - 1]]) walls.wall({ x: x + off, y: .7, z, nx, nz: 0, length: length * 2, height: h, course: .85, width: 1.9, depth: .9, rough: .015 })
    for (const s of [-1, 1]) walls.wall({ x: x + 1, y: .7, z: z + s * length, nx: 0, nz: s, length: depth * 2 - 2, height: h, course: .85, width: 1.9, depth: .9, rough: .015 })
    red.push(box(.1, 2.6, length * 2 - 1, x + depth - 1.02, 2.6, z)); trim.push(box(1.5, 1.7, length * 2 + .6, x - depth + .9, h + 1.55, z)); blue.push(box(.12, .7, length * 2 + .5, x - depth + .12, h + 1.9, z))
    const tilt = Math.atan2(2.4, depth + 1); for (const s of [-1, 1]) roofs.push(new THREE.BoxGeometry((depth + 1.2) / Math.cos(tilt), .3, length * 2 + 2.4).rotateZ(-s * tilt).translate(x + s * (depth + 1) / 2, h + 3.5, z))
    cores.push(box(depth * 2, .2, length * 2, x, h + 2.3, z)); for (const s of [-1, 1]) trim.push(new THREE.ExtrudeGeometry(new THREE.Shape([[-depth - .5, 0], [depth + .5, 0], [0, 2.3]].map(p => new THREE.Vector2(...p))), { depth: .6, bevelEnabled: false }).translate(x, h + 2.2, z + s * length - .3))
  }

  // ---- Pheidias' workshop, the wrestling school and the guesthouse
  {
    const { x, z, w, d, h } = WORKSHOP
    for (const [nx, nz, len, off] of [[0, 1, w * 2, d], [0, -1, w * 2, d], [1, 0, d * 2, w], [-1, 0, d * 2, w]]) { const door = nx === 1; walls.wall({ x: x + nx * off, y: -1, z: z + nz * off, nx, nz, length: len, height: h + 1, course: .8, width: 1.8, depth: 1, ...(door ? { hole: t => (t < 8 ? 2.4 : 0), sill: 8 } : {}) }) }
    dark.push(box(.2, 8, 4.8, x + w - .9, 4, z)); cores.push(box(w * 2 - 1.6, h, d * 2 - 1.6, x, h / 2, z)); for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) { dark.push(box(1.3, 2.2, .12, x + i * 5.4, 9, z + s * (d + .02))); trim.push(box(1.9, .3, .4, x + i * 5.4, 7.7, z + s * (d + .05))) }
    const tilt = Math.atan2(2.6, d + .7); for (const s of [-1, 1]) roofs.push(new THREE.BoxGeometry(w * 2 + 1.4, .3, (d + .9) / Math.cos(tilt)).rotateX(s * tilt).translate(x, h + 1.35, z + s * (d + .7) / 2))
    for (const s of [-1, 1]) trim.push(new THREE.ExtrudeGeometry(new THREE.Shape([[-d, 0], [d, 0], [0, 2.4]].map(p => new THREE.Vector2(...p))), { depth: .6, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x + s * w - .3, h, z))
  }
  for (const [{ x, z, half, h, depth }, n] of [[PALAESTRA, 15], [GUESTHOUSE, 17]]) {
    cores.push(stonePlatform(walls, floor, { left: x - half, right: x + half, back: z - half, front: z + half, bottom: -2.5, top: .4, course: .8, width: 2, slab: 2.8 }).geometry)
    const court = half - depth, tilt = Math.atan2(1.7, depth)
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      walls.wall({ x: x + nx * half, y: .4, z: z + nz * half, nx, nz, length: half * 2, height: h + 1, course: .8, width: 1.8, depth: .8 }); walls.wall({ x: x + nx * (half - 1), y: .4, z: z + nz * (half - 1), nx: -nx, nz: -nz, length: half * 2 - 2, height: h, course: .8, width: 1.8, depth: .6 })
      for (let i = 0; i < n; i++) { const u = -court + i * 2 * court / (n - 1); if (i || nx || nz > 0) column(.42, h - .8, [x + nx * court + nz * u, .4, z + nz * court - nx * u, 1, 1, 1]) }
      trim.push(box(court * 2 + 1, .9, .9, x + nx * court, h + .05, z + nz * court, nx ? Math.PI / 2 : 0))
      roofs.push(new THREE.BoxGeometry(half * 2 - depth * .35, .28, (depth + .9) / Math.cos(tilt)).rotateX(-tilt * -1).translate(0, h + 1.15, court + depth / 2 - .1).rotateY(Math.atan2(nx, nz)).translate(x, 0, z))
    }
  }

  // ---- ash altar of Zeus
  cores.push(new THREE.CylinderGeometry(ALTAR.radius - .5, ALTAR.radius - .5, ALTAR.step + 1, 48).translate(ALTAR.x, ALTAR.step / 2 - .55, ALTAR.z))
  for (let y = -1; y < ALTAR.step - .2; y += .8) for (let i = 0; i < 68; i++) { const a = (i + (Math.round(y / .8) % 2) * .5) / 68 * TAU; walls.block(ALTAR.x + Math.cos(a) * (ALTAR.radius - .4), y + .4, ALTAR.z + Math.sin(a) * (ALTAR.radius - .4), Math.cos(a), Math.sin(a), 1.84, .78, .9) }
  {
    const g = new THREE.ConeGeometry(1, 1, 72, 34, true), p = g.attributes.position
    for (let i = 0; i < p.count; i++) { const t = p.getY(i) + .5, a = Math.atan2(p.getZ(i), p.getX(i)), q = (14.6 * (1 - t) ** .82 + 1.9 * (t < .999 ? 1 : 0)) * (1 + (noise(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + t * 5) - .5) * .26); p.setXYZ(i, ALTAR.x + Math.cos(a) * q, ALTAR.step - .2 + t * (ALTAR.top - ALTAR.step) + (noise(a * 6, t * 11) - .5) * .5, ALTAR.z + Math.sin(a) * q) }
    g.computeVertexNormals(); const m = new THREE.Mesh(g, mats.ash); m.castShadow = m.receiveShadow = true; m.name = 'Ash altar'; group.add(m)
    pave(floor, { left: ALTAR.x - 14, right: ALTAR.x + 14, back: ALTAR.z - 14, front: ALTAR.z + 14, y: ALTAR.step, slab: 2.2 })
  }
  const smoke = createSmoke(new THREE.Vector3(ALTAR.x, ALTAR.top - .6, ALTAR.z), low ? 26 : 44); smoke.uniforms.uAir.value.setRGB(.36, .32, .32); smoke.uniforms.uLit.value.setRGB(1, .62, .36); group.add(smoke.mesh)
  const embers = []; for (let i = 0; i < 26; i++) { const a = r() * TAU, d = r() * 1.7; embers.push([ALTAR.x + Math.cos(a) * d, ALTAR.top - .3 + r() * .4, ALTAR.z + Math.sin(a) * d, .16, .16, 1.3 + r(), r() * TAU, (r() - .5) * .5]) }
  put(new THREE.BoxGeometry(1, 1, 1), mats.core, embers, { name: 'Altar wood' })

  // ---- Paionios' tall pillar, statue bases, the race track
  trim.push(new THREE.CylinderGeometry(VICTORY.radius - .5, VICTORY.radius, 1.6, 3).rotateY(Math.PI / 2).translate(VICTORY.x, .4, VICTORY.z), new THREE.CylinderGeometry(VICTORY.radius - 1.3, VICTORY.radius - .9, 1.9, 3).rotateY(Math.PI / 2).translate(VICTORY.x, 2, VICTORY.z), new THREE.CylinderGeometry(2.3, 2.9, VICTORY.top - 3.8, 3, 9).rotateY(Math.PI / 2).translate(VICTORY.x, (VICTORY.top + 2.2) / 2, VICTORY.z), new THREE.CylinderGeometry(2.9, 2.5, .9, 3).rotateY(Math.PI / 2).translate(VICTORY.x, VICTORY.top - .45, VICTORY.z))
  for (const [x, z, yaw] of WINNERS) { trim.push(box(2.7, .5, 2.7, x, .1, z, yaw), box(2, 1.35, 2, x, 1, z, yaw), box(2.35, .28, 2.35, x, 1.76, z, yaw)) }
  for (const x of [STADIUM.x0 + 16, STADIUM.x1 - 16]) floor.wall({ x, y: -.55, z: -164, nx: 1, nz: 0, length: 40, height: .3, course: .3, width: 2, depth: 1, rough: .02 })
  // the sacred way
  const before = floor.rows.length, wear = randomFrom(4711); pave(floor, { left: 99, right: 236, back: -7.5, front: 7.5, y: .12, slab: 3.2 })
  // worn at the edges: some slabs are lost, others have sunk or slid, so the way has no ruled border
  floor.rows = floor.rows.filter((m, i) => {
    if (i < before) return true
    const edge = Math.max(0, (Math.abs(m[14]) - 3.4) / 4.1), end = Math.max(0, (m[12] - 218) / 18), r = wear(); if (r < edge * .38 + end * .6) return false
    m[14] += (wear() - .5) * .5 * edge; m[13] -= wear() * .07 * edge; m[1] += (wear() - .5) * .03 * edge; return true
  })

  const add = (geometry, material, name, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.name = name; m.castShadow = shadow; m.receiveShadow = true; group.add(m) }
  for (const [key, rows] of pillars) { const [radius, height] = key.split('|').map(Number); put(doricColumn(radius, height, { flutes: 16, across: 2, drums: radius > .7 ? 3 : 1, detail: 0 }), mats.column, rows, { name: 'Sanctuary columns', shadow: false }); shade(group, columnShade(radius, height), rows) }
  add(merge(cores), mats.core, 'Sanctuary cores'); add(merge(roofs), mats.roof, 'Tiled roofs'); add(merge(trim), mats.column, 'Sanctuary trim'); add(merge(dark), mats.dark, 'Doorways', false); add(merge(blue), mats.blue, 'Blue friezes', false); add(merge(red), mats.red, 'Red friezes', false)
  group.add(walls.mesh(mats.temple, { name: 'Sanctuary walls' }), pale.mesh(mats.temple, { name: 'Shrine walls' }), floor.mesh(mats.paving, { name: 'Sanctuary paving', shadow: false }))

  // ---- trees: full crowns close by, light ones in the valley
  const textures = [
    leafTexture({ hue: 82, spread: 14, saturation: 15, light: 33, seed: 51, size: 10, narrow: .22, count: 720 }), leafTexture({ hue: 84, saturation: 26, light: 21, seed: 52, size: 17, narrow: .62, count: 300 }),
    leafTexture({ hue: 92, saturation: 22, light: 17, seed: 53, size: 9, narrow: .24, count: 720 }), leafTexture({ hue: 98, saturation: 18, light: 13, seed: 54, size: 8, narrow: .26, count: 740 }), bladeTexture({ hue: 72, saturation: 32, light: 29, count: 100, seed: 8 }),
  ]
  const leaves = textures.map((t, i) => foliageMaterial(t, { sway: [.14, .18, .12, .08, .16][i], through: i === 4 ? .8 : .6 }))
  const plan = grovePlan()
  for (const [i, [name, shape, close, wide]] of [['olives', 'broad', 460, 64], ['planes', 'broad', 520, 70], ['pines', 'pine', 170, 60], ['cypresses', 'cypress', 90, 34]].entries()) {
    const near = [[], []], far = [[], [], [], []]
    for (const [x, y, z, s, a] of plan[name]) {
      const row = [x, y, z, s, s * (i === 3 ? 1.35 : 1), s, a]
      if (Math.abs(x) < 240 && z > -200 && z < 190) near[x > 0 ? 1 : 0].push(row); else far[(x > 0 ? 1 : 0) + (z > 0 ? 2 : 0)].push(row)
    }
    const tints = ['#ffffff', '#e2ebcb', '#ece2c4', '#cfdcb8']
    near.forEach((rows, j) => { if (!rows.length) return; const t = leafTree(61 + i * 4 + j, shape, low ? wide : close); if (!low && i < 2) resize(t.leaves, .74); put(t.wood, mats.bark, rows, { name: `${name} trunks` }); put(t.leaves, leaves[i], rows, { name: `${name} crowns`, tints }) })
    // fewer leaf cards, each a little larger, so far crowns stay as full
    const t = leafTree(64 + i * 4, shape, wide), broad = resize(t.leaves, 1.4)
    const stem = new THREE.CylinderGeometry(.16, .4, shape === 'broad' ? 3.6 : 6, 5, 1, true).translate(0, shape === 'broad' ? 1.4 : 2.6, 0)
    for (const rows of far) if (rows.length) { put(stem, mats.bark, rows, { name: `${name} trunks`, shadow: false }); put(broad, leaves[i], rows, { name: `${name} crowns`, tints, shadow: false }) }
  }
  // ---- wet grass and stones
  const grass = [[], [], [], []], count = low ? 2600 : 13000
  for (let i = 0, tries = 0; i < count && tries < count * 6; tries++) {
    const x = -235 + r() * 480, z = -192 + r() * 360, clear = Math.max(Math.abs(x) - 90, Math.abs(z) - 44)
    if (clear < 0 || trodden(x, z) > .3 || noise(x / 16 + 8, z / 16) < .34 || floorBlocked(x, z)) continue
    const s = .35 + r() * .5 + .3 * noise(x / 9, z / 9); grass[(x > 0 ? 1 : 0) + (z > 0 ? 2 : 0)].push([x, olympiaTerrain(x, z) - .06, z, s * 1.4, s * (.7 + r() * .6), s * 1.4, r() * TAU]); i++
  }
  for (const rows of grass) put(tuft(1.5, .85, 4, 9), leaves[4], rows, { name: 'Grass', shadow: false, tints: ['#ffffff', '#d8e6b0', '#efe0ab', '#c4d69a'] })
  const stones = [[], []]
  for (let i = 0; i < (low ? 120 : 420); i++) { const a = r() * TAU, d = Math.sqrt(r()) * 215, x = KRONION.x + Math.cos(a) * d * 1.1, z = Math.min(-236, KRONION.z + Math.sin(a) * d), s = .5 + r() ** 3 * 3.6; stones[i % 2].push([x, olympiaTerrain(x, z) - s * .25, z, s * 1.3, s, s, r() * TAU, r() * .6, r() * .6]) }
  stones.forEach((rows, i) => put(rock(91 + i, 2), mats.crag, rows, { name: 'Hill rocks', shadow: false }))

  return { water, update(time) { clock.value = time; smoke.update(time) }, setPixels(height) { smoke.uniforms.uScale.value = height }, dispose() { for (const t of textures) t.dispose() } }
}

const floors = [[HERA.x, HERA.z, HERA.w + 2, HERA.d + 2], [PHILIPPEION.x, PHILIPPEION.z, 15, 15], [STOA.x, STOA.z, STOA.depth + 2, STOA.length + 2], [WORKSHOP.x, WORKSHOP.z, WORKSHOP.w + 1, WORKSHOP.d + 1], [PALAESTRA.x, PALAESTRA.z, 32, 32], [GUESTHOUSE.x, GUESTHOUSE.z, 37, 37], [ALTAR.x, ALTAR.z, 21, 21], [74, -207, 92, 21], [168, 0, 70, 8.5]]
const floorBlocked = (x, z) => floors.some(([a, b, w, d]) => Math.abs(x - a) < w && Math.abs(z - b) < d)
