import * as THREE from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { createFlame, createLamps } from './pharos-fire.js'
import { scatter } from './flora.js'
import { STONE_NOISE } from './stone.js'
import { BOWLS } from './olympia-materials.js'
import { box, lathe, merge, palmette } from './olympia-temple.js'
import { TEMPLE, VICTORY, WINNERS, ZEUS } from './olympia-layout.js'

// Pheidias' Zeus: ivory and gold, on a throne of ebony, enamel and gold, above a black pool of oil.
// The figures come from tools/wonders/build_olympia_figures.py; the throne is built here.

const FRONT = Math.PI / 2   // the models look along +z, the god looks out of the door along +x

/** Every sculpted figure in one file: { name: mesh }. */
export function loadFigures() {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder)
  return loader.loadAsync(`${import.meta.env?.BASE_URL ?? './'}world/wonders/olympia-figures.glb`).then(({ scene }) => {
    const found = {}; scene.updateMatrixWorld(true)
    scene.traverse(n => { if (n.isMesh) found[n.name] = n })
    return found
  })
}

/**
 * Hides the join where a finely made head overlaps the plainer body. Along the open edges the baked shade is too
 * dark and the surface leans the wrong way, so both are taken from the skin around them, within `reach` metres,
 * and a narrow hem closes the gaps between the two.
 */
export function mendJoin({ geometry, matrixWorld }, { reach = .3, except = null } = {}) {
  const { position, normal, color } = geometry.attributes, index = geometry.index
  if (!index || !color) return 0
  const uses = new Map(), n = position.count, key = (a, b) => a < b ? a * n + b : b * n + a
  const each = visit => { for (let i = 0; i < index.count; i += 3) for (let k = 0; k < 3; k++) visit(index.getX(i + k), index.getX(i + (k + 1) % 3)) }
  each((a, b) => { const k = key(a, b); uses.set(k, (uses.get(k) ?? 0) + 1) })
  const edge = new Set(); each((a, b) => { if (uses.get(key(a, b)) === 1) edge.add(a).add(b) })
  if (!edge.size) return 0
  // the edge and the next two rows of corners in from it
  const band = new Set(edge); for (let ring = 0; ring < 2; ring++) { const next = []; each((a, b) => { if (band.has(a) !== band.has(b)) next.push(a, b) }); for (const v of next) band.add(v) }
  const at = Array.from({ length: n }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrixWorld)), cells = new Map()
  const cell = (x, y, z) => `${x},${y},${z}`, home = p => [p.x, p.y, p.z].map(c => Math.floor(c / reach))
  at.forEach((p, i) => { if (band.has(i)) return; const k = cell(...home(p)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i) })
  const lean = new THREE.Vector3(), own = new THREE.Vector3(), other = new THREE.Vector3(), mended = []
  for (const i of band) {
    const [x, y, z] = home(at[i]); let shade = 0, sum = 0; lean.set(0, 0, 0); own.fromBufferAttribute(normal, i)
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const j of cells.get(cell(x + a, y + b, z + c)) ?? []) {
      const d = at[i].distanceTo(at[j]); if (d > reach) continue
      other.fromBufferAttribute(normal, j); if (own.dot(other) < 0) continue
      const w = (1 - d / reach) ** 2; shade += color.getX(j) * w; sum += w; lean.addScaledVector(other, w)
    }
    if (sum > 0) mended.push([i, shade / sum, lean.clone().normalize()])
    else mended.push([i, Math.max(.8, color.getX(i)), own.clone()])
  }
  for (const [i, shade, way] of mended) { color.setX(i, shade); normal.setXYZ(i, way.x, way.y, way.z) }
  // a narrow hem along the open edges, just under the skin beyond them, closes what gaps are left between the two
  const hem = [], back = matrixWorld.clone().invert(), along = new THREE.Vector3(), up = new THREE.Vector3()
  each((a, b) => { if (uses.get(key(a, b)) === 1 && !(except?.containsPoint(at[a]))) hem.push([a, b]) })
  const grow = a => { const array = new a.array.constructor((n + hem.length * 4) * a.itemSize); for (let i = 0; i < n; i++) for (let k = 0; k < a.itemSize; k++) array[i * a.itemSize + k] = a.isInterleavedBufferAttribute ? a.data.array[i * a.data.stride + a.offset + k] : a.array[i * a.itemSize + k]; return new THREE.BufferAttribute(array, a.itemSize, a.normalized) }
  const P = grow(position), N = grow(normal), C = grow(color), corners = Array.from(index.array)
  hem.forEach(([a, b], q) => {
    const from = n + q * 4; up.fromBufferAttribute(N, a).add(other.fromBufferAttribute(N, b)).normalize()
    along.subVectors(at[b], at[a]).cross(up).normalize().multiplyScalar(.14).addScaledVector(up, -.022)
    ;[[a, 0], [b, 0], [b, 1], [a, 1]].forEach(([v, out], k) => {
      own.copy(at[v]).addScaledVector(along, out).addScaledVector(up, -.002).applyMatrix4(back); P.setXYZ(from + k, own.x, own.y, own.z)
      N.setXYZ(from + k, up.x, up.y, up.z); for (let c = 0; c < C.itemSize; c++) C.setComponent(from + k, c, C.getComponent(v, c))
    })
    corners.push(from + 1, from, from + 3, from + 1, from + 3, from + 2)
  })
  geometry.setAttribute('position', P); geometry.setAttribute('normal', N); geometry.setAttribute('color', C); geometry.setIndex(corners)
  return mended.length
}

/** The dark pool of olive oil that kept the ivory from cracking. It mirrors the hall, and only the hall. */
function createPool(hidden, { size = 768 } = {}) {
  const { x0, x1, half, y } = TEMPLE.pool
  const mirror = new Reflector(new THREE.PlaneGeometry(x1 - x0, half * 2), {
    textureWidth: size, textureHeight: size, multisample: 0, clipBias: .02,
    shader: {
      name: 'OilPool', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uClock: { value: 0 } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vAt; varying vec3 vPos; void main() { vAt = textureMatrix * vec4(position, 1.); vPos = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uClock; varying vec4 vAt; varying vec3 vPos; ${STONE_NOISE}
        void main() {
          vec3 eye = normalize(cameraPosition - vPos); vec2 p = vPos.xz * .8;
          vec2 slope = vec2(sNoise(p + uClock * .11) - sNoise(p + vec2(.3, 0.) + uClock * .11), sNoise(p + 9. - uClock * .09) - sNoise(p + vec2(9., 9.3) - uClock * .09));
          vec4 at = vAt; at.xy += slope * .030 * at.w;
          float mirror = .16 + .84 * pow(1. - max(eye.y, 0.), 3.2);
          vec3 col = texture2DProj(tDiffuse, at).rgb * mirror * vec3(1., .93, .80) + vec3(.010, .007, .003);
          gl_FragColor = vec4(col, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  })
  mirror.rotateX(-Math.PI / 2); mirror.position.set((x0 + x1) / 2, y, 0); mirror.name = 'Pool of oil'
  const reflect = mirror.onBeforeRender, eye = new THREE.Vector3()
  mirror.onBeforeRender = (renderer, scene, camera) => {
    eye.setFromMatrixPosition(camera.matrixWorld)
    if (Math.abs(eye.z) > 60 || Math.abs(eye.x) > 120) return
    const seen = hidden().filter(o => o.visible); for (const o of seen) o.visible = false
    reflect.call(mirror, renderer, scene, camera)
    for (const o of seen) o.visible = true
  }
  return mirror
}

export function createStatue(scene, mats, { outside, hall, put, hidden, low = false }) {
  const { base, floor, pool, column, beam, roof } = TEMPLE, gold = [], ebony = [], slate = [], panels = [], marble = []
  const panel = (w, h, d, x, y, z, nx, nz) => { // enamel square, repeated to fit
    const g = new THREE.PlaneGeometry(w, h).rotateY(Math.atan2(nx, nz)).translate(x + nx * d, y, z + nz * d), uv = g.attributes.uv, n = Math.max(1, Math.round(w / h)), m = Math.max(1, Math.round(h / w))
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * n, uv.getY(i) * m)
    panels.push(g.toNonIndexed())
  }

  // ---- base of dark Eleusinian stone with gilded mouldings
  const bx = (base.x0 + base.x1) / 2, bw = base.x1 - base.x0, bz = base.half * 2, bh = base.top - floor
  slate.push(box(bw + 1, .5, bz + 1, bx, floor + .25, 0), box(bw, bh, bz, bx, floor + bh / 2, 0), box(bw + .8, .45, bz + .8, bx, base.top - .22, 0))
  gold.push(box(bw + .62, .12, bz + .62, bx, floor + .56, 0), box(bw + .5, .14, bz + .5, bx, base.top - .52, 0))
  // rim of the pool in pale marble
  const px = (pool.x0 + pool.x1) / 2, pw = pool.x1 - pool.x0
  for (const s of [-1, 1]) { marble.push(box(pw + 2, .42, 1, px, floor + .25, s * (pool.half + .5)), box(1, .42, pool.half * 2, s > 0 ? pool.x1 + .5 : pool.x0 - .5, floor + .25, 0)); gold.push(box(pw + .3, .06, .12, px, floor + .48, s * (pool.half + .12)), box(.12, .06, pool.half * 2, s > 0 ? pool.x1 + .12 : pool.x0 - .12, floor + .48, 0)) }

  // ---- footstool
  const Y = base.top, stool = [ZEUS.x + .6, 8.6, 10.6]
  ebony.push(box(stool[1], .8, stool[2], stool[0], Y + .5, 0)); gold.push(box(stool[1] + .3, .14, stool[2] + .3, stool[0], Y + .93, 0), box(stool[1] + .3, .12, stool[2] + .3, stool[0], Y + .12, 0))
  for (let i = 0; i < 7; i++) gold.push(new THREE.SphereGeometry(.2, 12, 8).scale(.4, 1, 1).translate(stool[0] + stool[1] / 2 + .02, Y + .52, -4.5 + i * 1.5))

  // ---- throne
  const back = -30.6, front = -20.4, seat = ZEUS.seat, half = 6.8, mid = (back + front) / 2, deep = front - back
  const post = (x, z, y0, y1, r) => {
    const h = y1 - y0
    ebony.push(box(r * 1.7, h, r * 1.7, x, y0 + h / 2, z))
    for (const t of [.02, .24, .5, .76, .98]) gold.push(box(r * 2.2, h * .018 + .1, r * 2.2, x, y0 + h * t, z))
    for (const t of [.12, .37, .63, .87]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) gold.push(lathe([[0, .13], [.12, .12], [.16, .04], [.34, .1], [.4, .03], [.42, 0]], 16).rotateX(FRONT).scale(r * 1.25, r * 1.25, 1).rotateY(Math.atan2(a, b)).translate(x + a * r * .86, y0 + h * t, z + b * r * .86))
  }
  for (const s of [-1, 1]) { post(front, s * half, Y, 19.4, .85); post(back, s * half, Y, 33, .85) }
  ebony.push(box(deep + 2.2, 1.1, half * 2 + 2.2, mid, seat - .55, 0), box(1, 18, half * 2, back, 24, 0))
  gold.push(box(deep + 2.5, .2, half * 2 + 2.5, mid, seat - 1.05, 0), box(deep + 2.5, .16, half * 2 + 2.5, mid, seat - .1, 0))
  for (const s of [-1, 1]) {
    // rails between the legs, and Panainos' painted screens behind them
    for (const y of [Y + 1.4, Y + 5]) { ebony.push(box(deep, .5, .5, mid, y, s * half), box(.5, .5, half * 2, front, y, 0)); gold.push(box(deep, .1, .56, mid, y + .3, s * half), box(.56, .1, half * 2, front, y + .3, 0)) }
    panel(deep - 1.4, 5.6, .06, mid, Y + 3.3, s * (half - .2), 0, s); slate.push(box(deep - 1.4, 5.8, .1, mid, Y + 3.3, s * (half - .26)))
    // armrests
    ebony.push(box(deep + 1.4, .7, 1.5, mid + .3, 19.6, s * half)); gold.push(box(deep + 1.7, .16, 1.75, mid + .3, 20, s * half), box(deep + 1.6, .1, 1.6, mid + .3, 19.3, s * half))
    panel(deep - 1.6, 4, .3, mid, 17, s * half, 0, s); ebony.push(box(deep - 1.6, 4.4, .5, mid, 17, s * half))
    gold.push(lathe([[0, 0], [.5, 0], [.7, .3], [.5, .7], [.85, 1.1], [1, 1.6], [.8, 2], [0, 2.3]], 20).translate(back, 33, s * half))
  }
  slate.push(box(.1, 5.8, half * 2 - 1.4, front - .26, Y + 3.3, 0)); panel(half * 2 - 1.6, 5.6, .0, front - .19, Y + 3.3, 0, 1, 0)
  panel(half * 2 - 1.8, 5.8, .56, back, 29.6, 0, 1, 0); panel(half * 2 - 1.8, 5.8, .56, back, 23.6, 0, 1, 0); panel(half * 2 - 1.8, 12, .56, back, 24, 0, -1, 0)
  // carved crest above the god's head
  ebony.push(box(1.1, 1.2, half * 2 + 1, back, 33.2, 0)); gold.push(box(1.3, .16, half * 2 + 1.3, back, 33.9, 0), box(1.3, .14, half * 2 + 1.3, back, 32.6, 0))
  hall.add(scatter(palmette(1), mats.hallGold, Array.from({ length: 5 }, (_, i) => [back, 33.9, (i - 2) * 1.55, ...[0, 1].map(() => 1.15 + 1.1 * Math.cos((i - 2) / 2 * 1.35)), 1.2, FRONT]), { name: 'Throne crest' }))
  put(hall, merge(gold), mats.hallGold, 'Throne gold'); put(hall, merge(ebony), mats.ebony, 'Throne ebony'); put(hall, merge(slate), mats.slate, 'Statue base'); put(hall, merge(marble), mats.hallColumn, 'Pool rim', false)
  const enamel = panels.length > 1 ? mergeUv(panels) : panels[0]; put(hall, enamel, mats.panel, 'Enamel panels', false)

  // ---- fire bowls on tripods
  const bowls = [], flames = [], glow = []
  for (const [x, y, z] of BOWLS) {
    bowls.push(lathe([[0, -1], [.5, -.95], [1.2, -.55], [1.62, .05], [1.8, .1], [1.8, .22], [1.5, .2], [1.1, -.1], [0, -.3]], 32).translate(x, y, z), new THREE.TorusGeometry(1.05, .09, 8, 28).rotateX(FRONT).translate(x, 7, z), new THREE.CylinderGeometry(1.8, 2, .5, 3).translate(x, floor + .25, z))
    for (let k = 0; k < 3; k++) { const a = k * 2.094 + .5; const leg = new THREE.CylinderGeometry(.13, .19, y - floor, 10).translate(0, (y - floor) / 2, 0).rotateZ(.055).rotateY(-a); bowls.push(leg.translate(x + Math.cos(a) * 1.42, floor, z + Math.sin(a) * 1.42), new THREE.SphereGeometry(.34, 12, 8).scale(1.2, .7, 1).translate(x + Math.cos(a) * 1.45, floor + .6, z + Math.sin(a) * 1.45)) }
    glow.push([x, y + 1.7, z, 5, .1])
    if (!low) { const f = createFlame(new THREE.Vector3(x, y - .1, z), 1.45, 4.2, { steps: 12 }); f.mesh.name = 'Bowl flame'; hall.add(f.mesh); flames.push(f) }
  }
  put(hall, merge(bowls), mats.bowl, 'Fire bowls')
  const lamps = createLamps(glow, { pull: 0 }); hall.add(lamps.mesh)

  const mirror = low ? null : createPool(hidden)
  if (mirror) scene.add(mirror)
  else put(hall, new THREE.PlaneGeometry(pw, pool.half * 2).rotateX(-FRONT).translate(px, pool.y, 0), mats.oil, 'Pool of oil', false)

  // ---- figures
  let disposed = false
  const model = new THREE.Matrix4(), place = (at, yaw, size) => new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), Array.isArray(size) ? new THREE.Vector3(...size) : new THREE.Vector3(size, size, size))
  const crowd = (group, source, material, rows, name, shadow = true) => {
    const mesh = new THREE.InstancedMesh(source.geometry, material, rows.length)
    rows.forEach((row, i) => mesh.setMatrixAt(i, model.multiplyMatrices(place(...row), source.matrixWorld)))
    mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh); return mesh
  }
  const ready = loadFigures().then(found => {
    if (disposed) { for (const n of Object.values(found)) n.geometry.dispose(); return }
    mendJoin(found.zeus_skin, { except: new THREE.Sphere(new THREE.Vector3(.13, 23.72, -4.2), 1.3) })   // the lips have open edges of their own
    const god = [[ZEUS.x, ZEUS.y, ZEUS.z], FRONT, ZEUS.scale]
    for (const [part, material] of Object.entries({ skin: mats.ivory, robe: mats.robe, hair: mats.hair, wreath: mats.wreath, sceptre: mats.statueGold })) crowd(hall, found[`zeus_${part}`], material, [god], `Zeus ${part}`)
    const palm = [ZEUS.x + 1.15 * ZEUS.scale, ZEUS.y + 16.9 * ZEUS.scale, 7.2 * ZEUS.scale]
    const legs = [-1, 1].flatMap(s => [[[front + 1.15, Y + 5.3, s * half], FRONT, .72], [[mid, Y + 5.3, s * (half + .55)], s > 0 ? 0 : Math.PI, .60]])
    crowd(hall, found.nike, mats.statueGold, [[palm, FRONT, 1.0], ...legs, ...[-1, 1].flatMap(s => [[[back, 34, s * 4.4], FRONT, .5], [[back, 34, s * 5.7], FRONT, .42]])], 'Golden victories', false)
    crowd(hall, found.sphinx, mats.statueGold, [-1, 1].map(s => [[front - .1, 20.05, s * half], FRONT, 3.1]), 'Throne sphinxes')
    // the birth of Aphrodite around the base, gods in low relief
    const relief = []; for (let i = 0; i < 13; i++) relief.push([[base.x1 + .02, floor + .62, -7.8 + i * 1.3], FRONT, i % 3 === 1 ? [.8, .8, .4] : [.86, .84, .4]])
    crowd(hall, found.athlete, mats.statueGold, relief, 'Base relief', false)
    // gable groups, tallest in the middle
    const X = column.x + beam.half - .3
    for (const s of [1, -1]) {
      const gable = { athlete: [], nike: [], river: [] }
      const yaw = s * FRONT, at = (z, y = beam.top + .35) => [s * X, y, z]
      gable.athlete.push([at(0), yaw, 3.5]); for (const [z, k] of [[4.2, 3.1], [8.2, 2.75], [15.8, 2.05], [19, 1.75]]) for (const e of [-1, 1]) gable.athlete.push([at(e * z), yaw + e * .3, k])
      for (const e of [-1, 1]) { gable.nike.push([at(e * 12), yaw + e * .2, [1.02, 1.12, 1.02]]); gable.river.push([at(e * 25), s > 0 === e > 0 ? yaw + .25 : yaw - .25, [(s > 0 === e > 0 ? -1 : 1) * 3.4, 3, 3]]) }
      crowd(outside, found.athlete, mats.marbleFigure, gable.athlete, 'Gable heroes', false)
      crowd(outside, found.nike, mats.marbleFigure, gable.nike, 'Gable goddesses', false)
      crowd(outside, found.river, mats.marbleFigure, gable.river, 'River gods', false)
    }
    crowd(outside, found.nike, mats.giltFigure, [[[X - .5, roof.ridge + 1.6, 0], FRONT, 1.7], [[.5 - X, roof.ridge + 1.6, 0], -FRONT, 1.7]], 'Victories on the ridge')
    crowd(outside, found.nike, mats.marbleFigure, [[[VICTORY.x, VICTORY.top, VICTORY.z], FRONT, 1.75]], 'Victory of Paionios')
    // three groups, so that the ones behind you cost nothing
    const winners = WINNERS.map(([x, z, yaw], i) => [[x, 1.9, z], yaw, 1.95 + (i * 7 % 5) * .06])
    for (const [from, to] of [[0, 8], [8, 14], [14, 20]]) crowd(outside, found.athlete, mats.bronzeFigure, winners.slice(from, to), 'Bronze winners')
  }).catch(error => console.warn('The statues of Olympia could not load.', error))

  return {
    ready, pool: mirror,
    update(time) { for (const [i, f] of flames.entries()) f.update(time + i * 3.7); lamps.update(time); if (mirror) mirror.material.uniforms.uClock.value = time },
    setPixels(height) { lamps.uniforms.uScale.value = height },
    dispose() { disposed = true; if (mirror) { mirror.removeFromParent(); mirror.geometry.dispose(); mirror.dispose() } },
  }
}

function mergeUv(list) {
  const total = list.reduce((n, g) => n + g.attributes.position.count, 0), out = new THREE.BufferGeometry()
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) { const a = new Float32Array(total * size); let at = 0; for (const g of list) { a.set(g.attributes[name].array, at); at += g.attributes[name].array.length } out.setAttribute(name, new THREE.BufferAttribute(a, size)) }
  return out
}
