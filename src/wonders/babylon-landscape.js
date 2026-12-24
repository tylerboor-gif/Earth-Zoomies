import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gizaNoise as noise } from './giza-layout.js'
import { CITY, WAY, babylonTerrain, fromRiver, outsideCity, smooth } from './babylon-site.js'
import { createRiverBoats, createSoaringBirds, riverCenter, riverWidth } from './babylon-life.js'
import { randomFrom } from './masonry.js'
import { bladeTexture, foliageMaterial, rock, scatter, tuft } from './flora.js'
import { scatterByDistance } from './detail.js'

// The land the city stands on: the Euphrates with its reeds and boats, the moat, trodden dust in the streets,
// and beyond the walls barley fields and date groves between irrigation canals, thinning out to the desert.

const TAU = Math.PI * 2
/** Canals that lead water out to the fields: [x0, z0, x1, z1, half width]. */
const CANALS = [[-150, 125, -150, 620, 2.4], [70, 125, 70, 620, 2], [240, 125, 240, 640, 2.6], [-150, 300, 380, 300, 1.7], [-330, -420, -330, 420, 2.4], [-470, -420, -470, 420, 2], [-600, 120, -300, 120, 2], [-600, -90, -300, -90, 1.8]]

function terrain(material) {
  const axis = (from, to, step, end) => { const out = []; for (let v = from; v <= to; v += step) out.push(v); const grow = (v, sign) => { const line = []; for (let s = step; Math.abs(v) < end;) { s *= 1.14; v += sign * s; line.push(v) } return line }; return [...grow(from, -1).reverse(), ...out, ...grow(out.at(-1), 1)] }
  const xs = axis(-320, 480, 5, 2900), zs = axis(-540, 460, 5, 2900), w = xs.length, position = new Float32Array(w * zs.length * 3), color = new Float32Array(w * zs.length * 3), index = []
  zs.forEach((z, row) => xs.forEach((x, col) => {
    const i = row * w + col, river = fromRiver(x, z), out = Math.max(outsideCity(x, z), riverCenter(z) - x - 40), water = CANALS.reduce((d, [a, b, c, e]) => Math.min(d, Math.max(Math.min(a, c) - x, x - Math.max(a, c), Math.min(b, e) - z, z - Math.max(b, e))), 999)
    const y = babylonTerrain(x, z) - (Math.abs(x) < 95 && z > -140 && z < WAY.z1 ? .12 : 0); position.set([x, y, z], i * 3)
    const near = Math.max(1 - smooth(river, 120, 520), (1 - smooth(water, 60, 260)) * .95), field = smooth(out, 52, 78) * near * (.62 + .7 * noise(x / 60 + 6, z / 60)), bank = smooth(river, 5, 11) * (1 - smooth(river, 16, 34)) * .9
    const desert = smooth(Math.hypot(x, z), 700, 1500), road = Math.abs(x) < WAY.half + 6 && z > 60 ? 0 : 1
    color.set([1, Math.min(1, .18 * noise(x / 30, z / 30) + desert * .9 + (river < 7 ? .1 : 0)), Math.min(1, Math.max(field, bank) * road)], i * 3)
    if (row && col) index.push(i - w - 1, i - 1, i - w, i - 1, i, i - w)
  }))
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.name = 'Floodplain'; return mesh
}

/** All open water in one sheet: the river, the moat and the canals. */
function waters(material) {
  const v = [], index = [], level = CITY.moat.level, { from, to } = CITY.moat, { east, north, south } = CITY
  for (let i = 0; i <= 420; i++) { const z = -2700 + i * 13, c = riverCenter(z), half = riverWidth(z) * .62; v.push(c - half, level, z, c + half, level, z); if (i) { const a = i * 2 - 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) } }
  const quad = (x0, x1, z0, z1, y) => { const a = v.length / 3; v.push(x0, y, z0, x1, y, z0, x0, y, z1, x1, y, z1); index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  quad(-206, -18, south + from, south + to, level); quad(18, east + to, south + from, south + to, level); quad(east + from, east + to, north - to, south + from, level); quad(-262, east + from, north - to, north - from, level)
  for (const [a, b, c, d, h] of CANALS) for (let i = 0, n = 24; i < n; i++) { const p = i / n, q = (i + 1) / n, x0 = a + (c - a) * p, x1 = a + (c - a) * q, z0 = b + (d - b) * p, z1 = b + (d - b) * q, y = Math.max(babylonTerrain(x0, z0), babylonTerrain(x1, z1)) + .1; a === c ? quad(x0 - h, x0 + h, z0, z1, y) : quad(x0, x1, z0 - h, z0 + h, y) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(index); g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material); mesh.name = 'Euphrates'; mesh.receiveShadow = true; return mesh
}

/** A square of standing corn, 4.4 m wide. */
function standing(count, wide = 1) {
  const r = randomFrom(12); return mergeGeometries(Array.from({ length: count }, (_, i) => tuft(1.35 * wide, .95, 1, i + 2).rotateY(r() * TAU).translate((r() - .5) * 4.2, 0, (r() - .5) * 4.2)))
}

export function createBabylonLandscape(scene, mats, { low = false } = {}) {
  const group = new THREE.Group(); group.name = 'Euphrates plain'; scene.add(group)
  const r = randomFrom(2262), T = babylonTerrain, birds = createSoaringBirds(low), boats = createRiverBoats(group, low), sets = []
  group.add(terrain(mats.ground), waters(mats.river), birds)
  const textures = [bladeTexture({ tips: true, hue: 78, light: 34, saturation: 30 }), bladeTexture({ hue: 56, saturation: 36, light: 38, count: 120, seed: 8 }), bladeTexture({ hue: 70, saturation: 24, light: 36, count: 60, seed: 9 })]
  const leaves = textures.map(t => foliageMaterial(t, { through: .8 })), many = low ? .3 : 1, reach = low ? .5 : 1
  const reeds = [], barley = [], scrub = [], stones = []
  for (let i = 0; i < 3600 * many; i++) { const z = (r() - .5) * 1000, side = r() < .5 ? -1 : 1, x = riverCenter(z) + side * (riverWidth(z) * .5 + 1.5 + r() ** 1.5 * 7), s = .7 + r() * .7; if (noise(x / 20, z / 20) > .36) reeds.push([x, Math.max(-.8, T(x, z)) - .2, z, s, s, s, r() * TAU]) }
  for (const [a, b, c, d, h] of CANALS) for (let i = 0; i < 260 * many; i++) { const u = r(), s = .3 + r() * .45, q = (r() < .5 ? -1 : 1) * (h + r() * 1.2), x = a + (c - a) * u + (a === c ? q : 0), z = b + (d - b) * u + (a === c ? 0 : q); reeds.push([x, T(x, z) - .1, z, s, s, s, r() * TAU]) }
  // standing barley in strips by the road and the moat
  for (let x = -128; x < 128; x += 4.2) for (let z = 128; z < 330; z += 4.2) { const X = x + r(), Z = z + r(), plot = noise(Math.floor((x + 200) / 27) * 3.3, Math.floor(z / 41) * 2.7); if (Math.abs(x) < 42 || plot < .44 || (z + 400) % 41 < 4.2 || fromRiver(X, Z) < 16 || Math.abs(x - 70) < 7 || low && r() < .4) continue; const s = .95 + r() * .2; barley.push([X, T(X, Z) - .08, Z, s, .8 + plot * .5, s, Math.floor(r() * 4) * Math.PI / 2]) }
  for (let i = 0; i < 2600 * many; i++) { const x = -200 + r() * 620, z = -480 + r() * 900, out = outsideCity(x, z), s = .35 + r() * .5; if (Math.abs(x) < 20 || (Math.abs(x) < 92 && z > -146 && z < 62) || fromRiver(x, z) < 6 || (out > 24 && out < 52)) continue; (r() < .82 ? scrub : stones).push(r() < 2 ? [x, T(x, z) - .08, z, s, s * .7, s, r() * TAU] : 0) }
  const lod = (levels, m, rows, name, tints) => sets.push(scatterByDistance(group, levels.map(l => ({ ...l, within: l.within && l.within * reach })), m, rows, { name, shadow: false, tints }))
  lod([{ geometry: tuft(2.2, 3.2, 6), within: 90 }, { geometry: tuft(2.6, 3.2, 2), within: 420 }], leaves[0], reeds, 'Papyrus and reeds')
  lod([{ geometry: standing(26), within: 70 }, { geometry: standing(10, 1.6), within: 300 }], leaves[1], barley, 'Barley', ['#ffffff', '#f4ecc8', '#eceab8'])
  lod([{ geometry: tuft(1.6, 1, 4, 7), within: 80 }, { geometry: tuft(1.8, 1, 2, 7), within: 180 }], leaves[2], scrub, 'Scrub')
  group.add(scatter(rock(5, 1), mats.trim, stones.map(([x, y, z, s, , , a]) => [x, y, z, s * .5, s * .4, s * .5, a]), { name: 'Stones', shadow: false }))

  return {
    group,
    update(time, eye) { birds.material.uniforms.clock.value = time; boats.update(time); for (const s of sets) s.update(eye) },
    dispose() { for (const t of textures) t.dispose() },
  }
}
