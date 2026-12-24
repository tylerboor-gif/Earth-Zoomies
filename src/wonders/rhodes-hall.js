import * as THREE from 'three'
import { Masonry } from './masonry.js'
import { pave } from './town-kit.js'
import { ionicColumn } from './mausoleum-tomb.js'
import { columnShade } from './olympia-temple.js'
import { createFlame } from './pharos-fire.js'
import { BOWLS, TEMPLE, naveColumns } from './rhodes-layout.js'
import { TAU, V, Yard, beam, box, lathe, loadFigures, merge, ray, rosette, sunburst, tripod, tube, wave } from './rhodes-kit.js'
import { doorHole, roundHole, windowedWall } from './rhodes-temple.js'

// The hall of Helios: two rows of tall Ionic columns under a blue and gold ceiling, four fire bowls, and at the
// end, before the round window, the god driving his four horses up out of the sea.

const F = TEMPLE.floor

/** Sun falling in slanting beams from the two windows on the morning side, for the pipeline's room air. */
export function hallAir(sun) {
  const { cella, light, ceiling, window: round } = TEMPLE, f = v => v.toFixed(3)
  return {
    lo: [-cella.half, F, cella.z0], hi: [cella.half, ceiling, cella.z1],
    light: `
      vec3 roomLight(vec3 p) {
        float smoke = .35 + 1.5 * n3(p * .16 + vec3(uClock * .06, -uClock * .09, 0.)) * n3(p * .47 - vec3(0., uClock * .12, 0.)) * 1.8, beams = 0.;
        vec2 q = p.yz + vec2(${f(sun.y / sun.x)}, ${f(sun.z / sun.x)}) * (${f(cella.half)} - p.x);
        if (q.x > ${f(light.y0)} && q.x < ${f(light.y1)}) { ${light.z.map(z => `beams += smoothstep(${f(light.half)}, ${f(light.half - .35)}, abs(q.y - ${f(z)}));`).join(' ')} }
        float halo = exp(-length(p - vec3(0., ${f(round.y)}, ${f(cella.z1)})) * .13);
        return vec3(1.25, .92, .52) * (beams * .026 * smoke) + vec3(.80, .86, .95) * halo * .0035 * smoke + vec3(.60, .34, .14) * .0008 * smoke;
      }`,
  }
}

export function createHall(parent, mats, quality) {
  const yard = new Yard(parent, 'Hall of Helios', quality), { low } = yard
  const { cella, door, nave, ceiling, car, light, window: round } = TEMPLE, C = car.top
  const room = new Masonry(821), polished = new Masonry(822), rock = new Masonry(823)
  const cream = yard.of(mats.cream, false), carved = yard.of(mats.carved), blue = yard.of(mats.blue, false), deep = yard.of(mats.deep, false), red = yard.of(mats.red, false), gilt = yard.of(mats.gilt), thin = yard.of(mats.gilt, false), bronze = yard.of(mats.leaves)
  const z0 = cella.z0 + .8, z1 = cella.z1 - .8, mid = (z0 + z1) / 2, deepZ = z1 - z0

  // ---- floor of polished marble with a dark border and a lighter carpet of squares up the middle
  pave(polished, { left: -cella.half, right: cella.half, back: cella.z0 - .8, front: z1, y: F + .06, slab: 2.6 })
  for (const s of [-1, 1]) { deep.push(box(.5, .06, 32, s * 7.4, F + .05, 207)); thin.push(box(.10, .07, 32, s * 7.0, F + .05, 207), box(.10, .07, 32, s * 7.8, F + .05, 207)) }
  for (let i = 0; i < 6; i++) { deep.push(lathe([[1.9, .0], [1.9, .075], [2.35, .075], [2.35, 0]], 40).translate(0, F + .015, 196 + i * 4.7)); thin.push(sunburst(1.5, 12).rotateX(-Math.PI / 2).scale(1, .10, 1).translate(0, F + .05, 196 + i * 4.7)) }

  // ---- walls: a dark foot, painted panels, a frieze of waves, plain marble, and a band of blue under the ceiling
  for (const s of [-1, 1]) windowedWall(room, s * cella.half, -s, z0, z1, ceiling)
  const wall = { x: 0, y: F, nx: 0, length: cella.half * 2, height: ceiling - F, width: 3.8, depth: .9, rough: .006 }
  room.wall({ ...wall, z: z0, nz: 1, course: 1.86, hole: doorHole, sill: door.top }); room.wall({ ...wall, z: z1, nz: -1, course: .93, width: 2.6, hole: roundHole })
  const waves = [], crest = []
  const along = (s, a, b, y, h, list, out = .1) => list.push(box(out, h, b - a, s * (cella.half - out / 2 + .01), y, (a + b) / 2))
  for (const s of [-1, 1]) {
    along(s, z0, z1, F + .5, 1, deep, .16); along(s, z0, z1, F + 1.08, .16, thin, .22); along(s, z0, z1, F + 8.2, 1.3, deep, .12); for (const y of [F + 7.45, F + 8.95]) along(s, z0, z1, y, .14, thin, .2); along(s, z0, z1, F + 20.6, 1.7, blue, .12); for (const y of [F + 19.65, F + 21.5]) along(s, z0, z1, y, .16, thin, .24)
    for (let z = z0 + .9; z < z1 - .5; z += 1.42) waves.push([s * (cella.half - .16), F + 7.72, z, 1, 1, 1, -s * Math.PI / 2])
    for (let i = 0; i < 9; i++) { const z = z0 + (i + .5) * deepZ / 9, w = deepZ / 9 - 1.3; along(s, z - w / 2, z + w / 2, F + 4.25, 5.3, red, .10); for (const [a, h, y] of [[w, .09, F + 1.9], [w, .09, F + 6.6]]) thin.push(box(.12, h, a, s * (cella.half - .14), y, z)); for (const e of [-1, 1]) thin.push(box(.12, 4.7, .09, s * (cella.half - .14), F + 4.25, z + e * (w / 2 - .35))); crest.push([s * (cella.half - .13), F + 4.3, z, 1, 1, 1, -s * Math.PI / 2]) }
    for (let i = 1; i < 9; i++) { const z = z0 + i * deepZ / 9; if (!light.z.some(l => Math.abs(l - z) < light.half + .9)) carved.push(box(.5, ceiling - F - 2.4, 1.05, s * (cella.half - .24), (ceiling + F) / 2, z), box(.7, .6, 1.4, s * (cella.half - .3), ceiling - 2.0, z)) }
    for (const z of light.z) for (const e of [-1, 1]) thin.push(box(.14, light.y1 - light.y0, .16, s * (cella.half - .30), (light.y0 + light.y1) / 2, z + e * (light.half + .52)))
    for (const [z, o] of [[z0, .06], [z1, -.06]]) { const inner = z === z0 ? door.half + 1.5 : 0, w = cella.half - inner; deep.push(box(w, 1, .16, s * (inner + w / 2), F + .5, z + o)); thin.push(box(w, .16, .22, s * (inner + w / 2), F + 1.08, z + o)); blue.push(box(cella.half, 1.7, .12, s * cella.half / 2, F + 20.6 + (z === z1 ? .3 : 0), z + o)) }
  }
  yard.many(wave(1.15, .055), mats.gilt, waves, 'Wave frieze', false); yard.many(sunburst(.95, 16), mats.gilt, crest, 'Painted suns', false)
  // rays around the round window: from the door the god seems to stand in the sun itself
  for (let i = 0; i < 40; i++) { const a = i / 40 * TAU, long = i % 2 ? 1.0 : 2.0; thin.push(ray(long, .72).translate(0, round.radius + 1.2, 0).rotateZ(a).rotateY(Math.PI).translate(0, round.y, z1 - .04)) }

  // ---- columns of the nave with painted feet, their beams, and the ceiling
  const tall = nave.top - F, fine = ionicColumn(nave.radius, tall, low ? { flutes: 16, across: 2, drums: 4, curl: 20 } : {}), rows = naveColumns().map(([x, z]) => [x, F, z, 1, 1, 1, 0])
  yard.near([[fine, 40], [ionicColumn(nave.radius, tall, { flutes: 16, across: 2, drums: 2, curl: 16 })]], mats.carved, rows, 'Nave columns', { shadow: false }); yard.shade(columnShade(nave.radius, tall), rows)
  for (const [x, z] of naveColumns()) for (const [y, h, list, r] of [[F + 3.2, 3.6, red, 1.03], [F + 5.1, .22, thin, 1.09], [F + 1.4, .18, thin, 1.10]]) list.push(new THREE.CylinderGeometry(nave.radius * r * .985, nave.radius * r, h, 24, 1, true).translate(x, y, z))
  const inner = nave.x - 1.2, outer = nave.x + 1.2, stars = [], bosses = []
  for (const s of [-1, 1]) {
    cream.push(box(2.2, ceiling - nave.top, deepZ, s * nave.x, (ceiling + nave.top) / 2, mid)); for (const e of [-1, 1]) { blue.push(box(.08, .95, deepZ, s * nave.x + e * 1.13, nave.top + 1.5, mid)); for (const y of [.35, .85, 2.15]) thin.push(box(.12, .10, deepZ, s * nave.x + e * 1.15, nave.top + y, mid)) }
    for (let z = z0 + .8; z < z1; z += 1.05) bosses.push([s * (nave.x - 1.18), nave.top + 1.18, z, .8, .8, .8, -s * Math.PI / 2])
  }
  yard.many(wave(.95, .05), mats.gilt, bosses, 'Beam waves', false)
  const coffers = (x0, x1, nx, nz, size) => {
    const dx = (x1 - x0) / nx, dz = deepZ / nz; deep.push(box(x1 - x0, .2, deepZ, (x0 + x1) / 2, ceiling + .32, mid))
    for (let i = 0; i <= nx; i++) { const x = x0 + i * dx; cream.push(box(.5, .75, deepZ, x, ceiling - .05, mid)); red.push(box(.86, .3, deepZ, x, ceiling + .12, mid)); thin.push(box(.12, .06, deepZ, x, ceiling - .45, mid)) }
    for (let k = 0; k <= nz; k++) { const z = z0 + k * dz; cream.push(box(x1 - x0, .74, .5, (x0 + x1) / 2, ceiling - .05, z)); red.push(box(x1 - x0, .3, .86, (x0 + x1) / 2, ceiling + .125, z)); thin.push(box(x1 - x0, .06, .12, (x0 + x1) / 2, ceiling - .448, z)) }
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) stars.push([x0 + (i + .5) * dx, ceiling + .22, z0 + (k + .5) * dz, size, size, size])
  }
  coffers(-inner, inner, 5, 21, 1.15); for (const s of [-1, 1]) coffers(s < 0 ? -cella.half : outer, s < 0 ? -outer : cella.half, 2, 26, .8)
  yard.many(rosette(1), mats.gilt, stars, 'Ceiling flowers', false)

  // ---- two bronze door leaves, folded back into the hall
  const bossRows = [], h = door.top - F - .3, w = door.half - .15
  for (const s of [-1, 1]) {
    const x = s * (door.half + .35), at = z0 + .1 + w / 2, face = -s
    bronze.push(box(.32, h, w, x, F + .15 + h / 2, at))
    for (let r = 0; r < 5; r++) for (let c = 0; c < 2; c++) {
      const pw = w / 2 - .3, ph = h / 5 - .4, z = at + (c - .5) * w / 2, y = F + .15 + (r + .5) * h / 5
      for (const f of [-1, 1]) { for (const [a, b, u, v] of [[pw, .13, 0, ph / 2], [pw, .13, 0, -ph / 2], [.13, ph, pw / 2, 0], [.13, ph, -pw / 2, 0], [pw - .5, .06, 0, ph / 2 - .28], [pw - .5, .06, 0, .28 - ph / 2]]) bronze.push(box(.12, b, a, x + f * .2, y + v, z + u)); bossRows.push([x + f * .16, y, z, .62, .62, .62, f * Math.PI / 2]) }
    }
    for (let r = 0; r <= 5; r++) for (let c = 0; c < 6; c++) bossRows.push([x + face * .16, F + .2 + r * (h - .1) / 5, at - w / 2 + .3 + c * (w - .6) / 5, .10, .10, .25, face * Math.PI / 2])
  }
  yard.many(sunburst(1, 12), mats.gilt, bossRows, 'Door suns', false)

  // ---- fire bowls
  const flames = [], coals = []
  for (const [i, [x, y, z]] of BOWLS.entries()) {
    const foot = i < 4 ? F : 17.5; yard.of(mats.bowl).push(tripod(y - foot, .78).rotateY(i * 1.3).translate(x, foot, z))
    for (let k = 0; k < 9; k++) coals.push(new THREE.DodecahedronGeometry(.2).translate(x + Math.cos(k * 2.4) * .42 * Math.sqrt(k / 9), y - .05, z + Math.sin(k * 2.4) * .42 * Math.sqrt(k / 9)))
    const flame = createFlame(V(x, y + .02, z), .50, 2.3, { steps: low ? 10 : 16 }); yard.group.add(flame.mesh); flames.push(flame)
  }
  yard.put(merge(coals), new THREE.MeshStandardMaterial({ color: '#2a1710', emissive: '#ff5312', emissiveIntensity: 2.2, roughness: 1 }), 'Coals', false)

  // ---- the car rising out of the sea: a stepped base, waves in blue glass and gold, then horses, car and god
  const W = car.halfX, D = (car.z1 - car.z0) / 2, M = (car.z0 + car.z1) / 2
  for (const [out, y, tall_] of [[0, F, .5], [-.35, F + .5, C - F - .5]]) for (const [nx, nz, length, off] of [[0, 1, (W + out) * 2, D + out], [0, -1, (W + out) * 2, D + out], [1, 0, (D + out) * 2, W + out], [-1, 0, (D + out) * 2, W + out]]) rock.wall({ x: nx * off, y, z: M + nz * off, nx, nz, length, height: tall_, course: tall_, width: 2.6, depth: .8, rough: .005 })
  carved.push(box(W * 2 + .3, .28, D * 2 + .3, 0, C - .10, M)); deep.push(box(W * 2 - .6, 1.2, D * 2 - .56, 0, F + 1.25, M)); thin.push(box(W * 2 + .36, .08, D * 2 + .36, 0, C - .28, M))
  const swell = [], dolphins = []
  for (const s of [-1, 1]) { for (let i = 0; i < 15; i++) swell.push([s * (W - .32), F + .66, car.z0 + 1 + i * 1.44, 1, 1, 1, s * Math.PI / 2]); for (let i = 0; i < 4; i++) swell.push([s * (1 + i * 1.5) - (s > 0 ? .3 : -.3), F + .66, car.z0 + .32, s, 1, 1, Math.PI]) }
  yard.many(wave(1.25, .07), mats.gilt, swell, 'Waves of the base', false)
  // real waves that break around the hooves
  const foam = new THREE.PlaneGeometry(W * 2 - .4, 13, 60, 60).rotateX(-Math.PI / 2), p = foam.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), edge = Math.min(1, (W - .2 - Math.abs(x)) * 1.2, (6.5 - Math.abs(z)) * 1.2), a = Math.sin(z * 1.7 + Math.sin(x * 1.1) * 1.3), curl = Math.max(0, a) ** 3; p.setXYZ(i, x + Math.sin(z * 2.1) * .1, Math.max(0, edge) * (.22 + curl * .75 + Math.sin(x * 3.1 + z) * .10), z - curl * .35) }
  foam.computeVertexNormals(); yard.put(foam.translate(0, C + .02, 230.6), mats.sea ??= new THREE.MeshStandardMaterial({ color: '#0f4f66', metalness: .25, roughness: .16 }), 'Glass waves')
  for (let k = 0; k < 7; k++) gilt.push(tube(Array.from({ length: 12 }, (_, i) => { const x = -W + .5 + i * (W * 2 - 1) / 11, z = 224.7 + k * 1.95 + Math.sin(x * 1.1 + k) * .5; return [x, C + .72 + Math.sin(x * 2.3 + k * 2) * .18, z] }), .075, 50, 5))
  // the car: spoked wheels, a curved breastwork with the sun on it, a pole to the yoke
  const deck = C + 2.15, cz = 240.5
  for (const s of [-1, 1]) {
    gilt.push(new THREE.TorusGeometry(1.72, .16, 8, 48).rotateY(Math.PI / 2).translate(s * 2.45, C + 1.86, cz + .5), new THREE.TorusGeometry(1.42, .05, 6, 40).rotateY(Math.PI / 2).translate(s * 2.45, C + 1.86, cz + .5), new THREE.CylinderGeometry(.36, .36, .7, 16).rotateZ(Math.PI / 2).translate(s * 2.45, C + 1.86, cz + .5))
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; gilt.push(beam([s * 2.45, C + 1.86, cz + .5], [s * 2.45, C + 1.86 + Math.sin(a) * 1.62, cz + .5 + Math.cos(a) * 1.62], .15, .08, 8)) }
    gilt.push(tube([[s * 1.95, deck, cz + 1.9], [s * 1.98, deck + 1.9, cz + 1.7], [s * 2.02, deck + 3.0, cz + .4], [s * 1.7, deck + 3.3, cz - 1.0], [0, deck + 3.45, cz - 2.0]], .13, 40, 8))
  }
  gilt.push(new THREE.CylinderGeometry(.2, .2, 5.4, 12).rotateZ(Math.PI / 2).translate(0, C + 1.86, cz + .5), box(4, .22, 4, 0, deck, cz + .1), beam([0, deck - .2, cz - 1.8], [0, C + 4.2, 230.6], .17, .12, 8), beam([-5.4, C + 4.25, 230.4], [5.4, C + 4.25, 230.4], .13, .13, 8))
  const breast = new THREE.CylinderGeometry(2.05, 1.95, 3.1, 40, 1, true, Math.PI / 2, Math.PI).scale(1, 1, 1.02).translate(0, deck + 1.6, cz); yard.put(breast, mats.carGold ??= Object.assign(mats.gilt.clone(), { side: THREE.DoubleSide, onBeforeCompile: mats.gilt.onBeforeCompile, customProgramCacheKey: mats.gilt.customProgramCacheKey }), 'Breastwork of the car')
  gilt.push(sunburst(1.35, 16).rotateY(Math.PI).translate(0, deck + 1.7, cz - 2.16)); for (const e of [-1, 1]) for (let i = 1; i < 4; i++) { const a = e * i * .42; gilt.push(new THREE.TorusGeometry(.30, .07, 6, 18).rotateY(Math.PI - a).translate(Math.sin(a) * 2.1, deck + 1.6, cz - Math.cos(a) * 2.12)) }

  yard.masonry(room, mats.hallStone, 'Hall walls'); yard.masonry(polished, mats.floor, 'Hall floor', false); yard.masonry(rock, mats.hallStone, 'Base of the car')
  yard.finish()
  const S = 2.75, team = [[-4.55, 'horsea', 231.8], [-1.55, 'horseb', 231.2], [1.55, 'horsea', 231.2], [4.55, 'horseb', 231.8]]
  const ready = Promise.all([loadFigures('mausoleum'), loadFigures('rhodes')]).then(([beasts, ours]) => {
    for (const name of ['horsea', 'horseb']) { const at = team.filter(t => t[1] === name).map(([x, , z]) => [x, C + .1, z, S, S, S, Math.PI]); yard.figures(beasts[`${name}_body`], mats.giltCarved, at, 'Horses of the sun', { within: 60, cells: 70 }); yard.figures(beasts[`${name}_gear`], mats.leaves, at, 'Harness', { within: 60, cells: 60, shadow: false }) }
    const god = [[0, deck + .1, cz - .1, 2.85, 2.85, 2.85, Math.PI]]
    yard.figures(ours.driver_skin, mats.giltCarved, god, 'Helios', { within: 70, cells: 90 }); yard.figures(ours.driver_robe, mats.godRobe, god, 'His robe', { within: 70, cells: 80 }); yard.figures(ours.driver_gold, mats.giltCarved, god, 'His crown', { within: 70, cells: 90 })
    // reins from his two hands to the bits
    const reins = []; for (const [x, , z] of team) for (const e of [-1, 1]) { const hand = [Math.sign(x) * 1.2, deck + 5.15, cz - 1.85]; reins.push(tube([hand, [(hand[0] + x) / 2, deck + 3.6, 236], [x + e * .4, C + 5.0, z - 1.6], [x + e * .32, C + 5.25, z - 3.55]], .045, 22, 4)) }
    yard.put(merge(reins), mats.leaves, 'Reins'); yard.update(yard.eye ?? V(0, 40, -170))
  })
  return { yard, ready, update(time, eye) { yard.eye = eye.clone(); flames.forEach((f, i) => { f.update(time); f.mesh.visible = Math.hypot(eye.x - BOWLS[i][0], eye.z - BOWLS[i][2]) < 190 }); yard.update(eye) } }
}
