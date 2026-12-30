import * as THREE from 'three'
import { scatter } from './flora.js'
import { gizaShore } from './giza-layout.js'
import { Heap, cavetto } from './giza-parts.js'

// Everything that floats on the Nile: the king's cedar barques, freighters under sail, and fishermen's
// little boats of bundled reed. Each boat is one mesh per material, so a river full of them stays cheap.

export const NILE = -3.4

/** A long curved hull along z, bow at +z: { hull, deck, rails, posts, at(t) }. rise: how far the ends lift. */
export function buildHull({ long = 20, beam = 2.2, rise = 2.4, posts = true, segments = 30, around = 14 }) {
  const wide = t => Math.sin(Math.pow(t, .92) * Math.PI) ** .8 * beam, lift = t => Math.abs(t - .5) ** 2.4 * 5.28 * rise, sheet = (n, make) => {
    const pos = [], uv = [], index = []
    for (let i = 0; i <= segments; i++) for (let k = 0; k <= n; k++) { const [x, y, z, a, b] = make(i / segments, k / n * 2 - 1); pos.push(x, y, z); uv.push(a, b); if (i && k) { const d = i * (n + 1) + k; index.push(d - n - 2, d - n - 1, d - 1, d - 1, d - n - 1, d) } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); return g
  }
  const depth = 1.5, hull = sheet(around, (t, u) => { const a = u * Math.PI / 2, plank = 1 + Math.sin(Math.abs(u) * Math.PI * 6) * .018; return [Math.sin(a) * wide(t) * plank, -.35 + (1 - Math.cos(a)) * depth + lift(t), (t - .5) * long, t * long * .2, u] })
  const deck = sheet(4, (t, u) => [u * wide(t) * .93, .84 + lift(t) * .95 + (1 - u * u) * .08, (t - .5) * long * .95, u * 2.5, t * long * .4]), rail = s => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, i) => { const t = i / 16; return new THREE.Vector3(s * wide(t) * .98, 1.17 + lift(t), (t - .5) * long) })), 26, .10, 5)
  { const i = deck.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; deck.computeVertexNormals() }                // the deck faces up, the hull down
  const both = new Heap(), M = {}; both.add(M, rail(-1), rail(1)); const rails = both.merged(M)
  let stems = null
  if (posts) {
    const h = new Heap(), top = rise + 1, end = long / 2, N = {}
    for (const s of [-1, 1]) { h.add(N, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, top - .5, s * end * .955], [0, top + .9, s * end * 1.05], [0, top + 2.1, s * end * 1.07], [0, top + 2.8, s * end * 1.0], [0, top + 2.6, s * end * .955]].map(p => new THREE.Vector3(...p))), 16, .17, 8), new THREE.LatheGeometry([[.01, 0], [.18, .08], [.15, .24], [.34, .44], [.5, .74], [.3, .92], [.01, .9]].map(p => new THREE.Vector2(...p)), 12).rotateX(s * -2.3).translate(0, top + 2.6, s * end * .955)) }
    stems = h.merged(N)
  }
  return { hull, deck, rails, posts: stems, wide, lift }
}

function sail(w, h, belly) {
  const g = new THREE.PlaneGeometry(w, h, 12, 10), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w * 2, v = p.getY(i) / h * 2; p.setZ(i, Math.cos(u * 1.57) * Math.cos(v * 1.5) * belly + Math.sin(v * 9) * .03) }
  g.computeVertexNormals(); return g
}

/** A boat's parts by material. kind 0: royal barque, 1: freighter. */
function barque(mats, kind, colour) {
  const h = new Heap(), long = kind ? 17 : 21, B = buildHull({ long, beam: kind ? 2.5 : 2.2, rise: kind ? 1.3 : 2.4, posts: !kind }), wood = mats.cedarWood
  h.add(wood, B.hull, B.deck).add(kind ? wood : mats.electrumGold, B.rails); if (B.posts) h.add(mats.electrumGold, B.posts)
  const y = 1
  if (!kind) {
    // an open pavilion for the king
    h.box(wood, 2.5, .24, 4, 0, y + .1, -3); for (const x of [-1.06, 1.06]) for (const z of [-4.6, -3, -1.4]) h.add(mats.electrumGold, new THREE.CylinderGeometry(.07, .09, 2.3, 8).translate(x, y + 1.3, z), new THREE.CylinderGeometry(.2, .08, .3, 8).translate(x, y + 2.4, z))
    h.box(mats.lapisAccent, 2.8, .16, 4.3, 0, y + 2.6, -3).add(mats.electrumGold, cavetto(2.7, 4.2, .2, .35).translate(0, y + 2.68, -3)); h.add(mats.sailMats[0], new THREE.PlaneGeometry(2.1, 2.1, 5, 1).translate(0, y + 1.35, -4.65)); h.box(mats.electrumGold, 1, .9, 1, 0, y + .6, -3.6)
  } else {
    h.box(mats.reedMat, 2.6, 1.7, 3.4, 0, y + .85, -3.6).add(mats.reedMat, new THREE.CylinderGeometry(1.45, 1.45, 3.7, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).scale(1, .5, 1).translate(0, y + 1.65, -3.6))
    for (let i = 0; i < 9; i++) h.add(mats.terracottaMat, new THREE.SphereGeometry(.34, 10, 8).scale(1, 1.5, 1).translate((i % 3 - 1) * .75, y + .5, 3.4 + Math.floor(i / 3) * .8)); for (let i = 0; i < 4; i++) h.box(mats.linen, .9, .55, .7, (i % 2 - .5) * 1.1, y + .3, 1.6 + Math.floor(i / 2) * .8, i * .2)
  }
  const mast = kind ? 9.4 : 10.8, w = kind ? 8.4 : 7.2, m = .9; h.pole(wood, [0, .6, m], [0, mast, m], .17, .1, 8).pole(wood, [-w / 2 - .4, mast - 1.1, m + .2], [w / 2 + .4, mast - 1.1, m + .2], .09, .07).pole(wood, [-w / 2 - .2, 2.9, m + .2], [w / 2 + .2, 2.9, m + .2], .07, .07)
  h.add(mats.sailMats[colour], sail(w, mast - 4.1, 1.5).translate(0, (mast + 1.8) / 2, m + .3))
  const rope = (a, b) => h.pole(mats.reedMat, a, b, .025, .025, 4), head = [0, mast - .1, m]
  rope(head, [0, B.lift(.96) + 1, long * .46]); rope(head, [0, B.lift(.05) + 1, -long * .45]); for (const s of [-1, 1]) { rope(head, [s * 2.1, 1.2, m - .6]); rope(head, [s * w / 2, mast - 1.1, m + .2]); h.pole(wood, [s * 1.2, y, -long * .33], [s * 1.2, y + 2.6, -long * .33], .09, .07).pole(wood, [s * 1.3, y + 2.3, -long * .3], [s * 1.8, -.6, -long * .47], .07, .06).add(mats.lapisAccent, new THREE.BoxGeometry(.08, 1.7, .5).rotateX(.7).translate(s * 1.75, -.4, -long * .455)) }
  return h
}

/** A one-man boat of bound papyrus. */
export function reedBoat() {
  const parts = []
  for (const x of [-.36, 0, .36]) for (const y of [0, .2]) { if (y && !x) continue; const pts = Array.from({ length: 11 }, (_, i) => { const t = i / 10 * 2 - 1; return new THREE.Vector3(x * (1 - Math.abs(t) ** 2.5 * .85), .02 + y * (1 - Math.abs(t) ** 2) + Math.abs(t) ** 3.2 * 1.15, t * 2.7) }); parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, .21, 7)) }
  const h = new Heap(), K = {}; h.add(K, ...parts); for (const z of [-1.8, -1, -.2, .6, 1.4, 2.1]) h.add(K, new THREE.TorusGeometry(.44, .035, 5, 14).scale(1.2, .72, 1).translate(0, .12 + Math.abs(z / 2.7) ** 3.2 * 1.1, z)); return h.merged(K)
}

export function createBoats(group, mats, { low = false } = {}) {
  const clock = { value: 0 }, wakeMat = new THREE.ShaderMaterial({
    uniforms: { uClock: clock }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uClock; varying vec2 vUv;
      void main() {
        float along = 1. - vUv.y, spread = mix(.11, .48, along), dx = abs(vUv.x - .5), edge = exp(-pow((dx - spread) * 16., 2.)), ripple = .55 + .45 * sin(along * 26. - uClock * 5.2 + dx * 12.);
        float a = clamp((edge * .62 + exp(-pow(dx * 9.5, 2.)) * (1. - along) * .45) * ripple * smoothstep(0., .14, along) * (1. - smoothstep(.28, 1., along)), 0., .34);
        if (a < .015) discard; gl_FragColor = vec4(.80, .74, .66, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), wakeGeo = new THREE.PlaneGeometry(9.5, 19).rotateX(-Math.PI / 2).translate(0, .16, -18.5)
  const kits = [barque(mats, 0, 0), barque(mats, 1, 2), barque(mats, 1, 1)].map(h => [...h.lists.keys()].map(m => [h.merged(m), m]))
  const lanes = [[412, -160, 2.6, 1.15, 0], [452, 90, -2.2, 1.05, 1], [520, -40, 3, 1.2, 2], [600, 180, -2.4, 1, 1], [662, -210, 2.2, 1.1, 2]], boats = []
  const launch = (kit, s, wake) => { const boat = new THREE.Group(); for (const [g, m] of kits[kit]) { const mesh = new THREE.Mesh(g, m); mesh.castShadow = m !== mats.reedMat; mesh.receiveShadow = true; mesh.name = 'Boat'; boat.add(mesh) } if (wake) { const w = new THREE.Mesh(wakeGeo, wakeMat); w.userData.skipGtao = true; w.renderOrder = 2; boat.add(w) } boat.scale.setScalar(s); group.add(boat); return boat }
  for (const [i, [x, z, speed, s, kit]] of (low ? lanes.slice(0, 3) : lanes).entries()) boats.push({ x, z, speed, boat: launch(kit, s, true), phase: i * 1.4 })
  // two lie moored at the quay, one either side of the water stairs
  for (const [kit, z, s] of low ? [[0, 47, 1.2]] : [[0, 47, 1.2], [1, -42, 1.05]]) { const boat = launch(kit, s, false); boat.position.set(367.4, NILE, z); boats.push({ boat, moored: true, phase: z }) }
  // fishermen's boats, pulled up on the mud or drifting by the reeds
  const reeds = []; for (const z of [-96, -103, -131, -168, 196, 203, 232, 281, 312, -214]) { const wet = Math.round(z) % 2, x = gizaShore(z) + (wet ? 9 : -.6); reeds.push([x, wet ? NILE + .1 : NILE + .55, z, 1.25, 1.25, 1.25, wet ? z : 1.35 + z % 3 * .2, 0, wet ? 0 : .06]) }
  group.add(scatter(reedBoat(), mats.reedMat, reeds, { name: 'Reed boats', shadow: false }))
  return {
    update(time) {
      clock.value = time
      for (const b of boats) {
        if (!b.moored) { const z = ((b.z + time * b.speed + 310) % 620 + 620) % 620 - 310; b.boat.position.x = b.x + Math.sin(z * .018 + b.phase) * 5; b.boat.position.z = z }
        b.boat.position.y = NILE + Math.sin(time * 1.1 + b.phase) * .06
        b.boat.rotation.set(Math.sin(time * .8 + b.phase) * .010, b.speed < 0 ? Math.PI : 0, Math.cos(time * .9 + b.phase) * .018)
      }
    },
  }
}
