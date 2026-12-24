import * as THREE from 'three'
import { Masonry, randomFrom, unitBlock } from './masonry.js'
import { gizaNoise as noise } from './giza-layout.js'

// Pyramids laid block by block. Courses differ in height as the real ones do; most of the white casing is gone,
// and what is left ends in a torn, stepped edge. Each face is cut into fields that turn plainer with distance.

/** The visible faces of a block, split up so that its edges can break unevenly. */
function splitBlock() {
  const box = new THREE.BoxGeometry(1, 1, 1, 3, 2, 1).toNonIndexed(), p = box.attributes.position, n = box.attributes.normal, pos = [], nor = []
  for (let i = 0; i < p.count; i++) { if (n.getY(i) < -.5 || n.getZ(i) < -.5) continue; pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g
}

/**
 * hole(side, at, y, half): true where a face has been cut away. sides: 0 east, 1 south, 2 west, 3 north; at is x or z along the face, half the block's half width.
 * casing: { from, ragged, foot }: height share where the white begins, how far it is torn, metres left at the foot.
 */
export function buildPyramid({ cx, cz, halfBase, height, course = 1.6, width = 2.8, seed = 1, casing = {}, cap = 0, mats, fields = 1, near = 110, hole = null, cuts = null }) {
  const group = new THREE.Group(); group.position.set(cx, 0, cz); group.name = 'Pyramid'
  const { from = .8, ragged = .1, foot = 0 } = casing, slope = halfBase / height, lean = Math.atan(slope), top = height * (1 - cap), r = randomFrom(seed), split = fields > 1 ? splitBlock() : null
  // thick courses at the foot, thinner ones higher up, now and then a tall one again
  const courses = []; for (let y = 0; y < top - .2;) { const t = y / height; let h = course * (1.32 - .62 * t) * (.8 + r() * .42) * (r() < .1 ? 1.35 : 1); if (y + h > top - .5) h = top - y; courses.push([y, h]); y += h }
  /** How white a spot is: above 0 the casing is still there. Torn in long tongues, down the arrises most of all. */
  const white = (side, u, y, half) => {
    const s = side * 31.7 + seed * 5.3, t = y / height, corner = Math.exp(-(half - Math.abs(u)) / (halfBase * .05)) * .5
    const tongues = noise(u / (halfBase * .13) + s, t * 2.2 + s) * .9 + noise(u / (halfBase * .045) + s, t * 7 + 4) * .45 - .72, crumbs = noise(u / 4.6 + s, y / 3.1) - .5
    return (t - from) / Math.max(ragged, .01) + tongues * 1.5 + corner + crumbs * .5
  }
  const all = []
  for (let side = 0; side < 4; side++) {
    const nx = [1, 0, -1, 0][side], nz = [0, 1, 0, -1][side], cells = Array.from({ length: fields * fields }, (_, i) => ({ core: new Masonry(seed * 31 + side * 97 + i), skin: new Masonry(seed * 57 + side * 89 + i) }))
    for (const [y0, h] of courses) {
      const half = halfBase - y0 * slope, run = h * slope, depth = run + 1.9, broad = width * (.75 + h / course * .3)
      for (let u = -half - r() * broad * .5; u < half;) {
        const w = broad * (.55 + r() * .95), a = Math.max(u, -half + .05), b = Math.min(u + w, half - .05); u += w
        if (b - a < .25) continue
        const mid = (a + b) / 2; if (hole?.(side, nz ? mid * nz : -mid * nx, y0 + h / 2, (b - a) / 2)) continue
        const { core, skin } = cells[Math.min(fields - 1, Math.floor((mid / halfBase * .5 + .5) * fields)) + fields * Math.min(fields - 1, Math.floor(y0 / height * fields * 1.35))]
        const place = (list, out, y, ww, hh, dd, tilt, yaw) => list.block(nx * out + nz * mid, y, nz * out - nx * mid, nx, nz, ww, hh, dd, tilt, yaw)
        const shine = white(side, mid, y0, half), clad = shine > 0 || y0 + h * .6 < foot * (.3 + 1.7 * noise(mid / 13 + side * 9, seed))
        if (clad) { place(skin, half - run / 2 - .5 * Math.cos(lean) + (r() - .5) * .04, y0 + h / 2 - .5 * Math.sin(lean), b - a - .014, Math.hypot(h, run) + .01, 1, lean, 0); if (shine > .5) continue }
        // blocks sit a little in and out; some have fallen, more of them along the edges
        const lost = r() < .045 ? .5 + r() * 1.1 : 0
        place(core, half - 1.05 - depth / 2 + (r() - .5) * .46 - lost, y0 + h / 2 - r() * .07, b - a - .03 - r() * .05, h * (1 - r() * .05), depth, 0, (r() - .5) * .045)
      }
    }
    for (const { core, skin } of cells) {
      if (!core.rows.length && !skin.rows.length) continue
      const parts = [], cell = { side, nx, nz, parts, fine: null, plain: null, middle: new THREE.Vector3() }
      if (core.rows.length) {
        const rows = core.rows; cell.plain = core.mesh(mats.core, { shadow: false, name: 'Pyramid courses' }); parts.push(cell.plain); cell.middle.copy(cell.plain.boundingSphere.center); cell.reach = cell.plain.boundingSphere.radius
        if (split) { core.rows = rows; cell.fine = core.mesh(mats.core, { geometry: split, name: 'Pyramid blocks near' }); parts.push(cell.fine) }
      }
      if (skin.rows.length) parts.push(cell.skin = skin.mesh(mats.casing, { shadow: false, name: 'Pyramid casing' }))
      group.add(...parts); all.push(cell)
    }
  }
  // A plain inner solid closes the gaps and throws the big shadow. cuts[side]: outline of a hole, as [u, y] points.
  const lift = 2.4, inHalf = halfBase - lift, inTall = height - lift * 1.1, faces = [], flat = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  flat.forEach(([nx, nz], side) => {
    const s = new THREE.Shape([[-inHalf, 0], [inHalf, 0], [0, inTall]].map(p => new THREE.Vector2(...p))); if (cuts?.[side]) s.holes.push(new THREE.Path(cuts[side].map(p => new THREE.Vector2(...p))))
    const g = new THREE.ShapeGeometry(s), p = g.attributes.position
    for (let i = 0; i < p.count; i++) { const u = p.getX(i), y = p.getY(i), out = inHalf * (1 - y / inTall); p.setXYZ(i, nx * out + nz * u, y, nz * out - nx * u) }
    g.computeVertexNormals(); faces.push(g)
  })
  const dark = new THREE.MeshStandardMaterial({ color: '#4a3b28', roughness: 1, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide })
  for (const g of faces) { const m = new THREE.Mesh(g, dark); m.castShadow = true; m.name = 'Pyramid heart'; group.add(m) }
  if (cap) {
    const g = new THREE.ConeGeometry((height - top) * slope * Math.SQRT2 + .1, height - top, 4, 6).rotateY(Math.PI / 4).translate(0, (height + top) / 2, 0).toNonIndexed(); g.computeVertexNormals()
    const m = new THREE.Mesh(g, mats.electrumGold); m.castShadow = true; m.name = 'Capstone'; group.add(m)
  }
  const eye = new THREE.Vector3()
  return {
    group,
    /** Hides the faces that point away from the viewer, and gives the nearest fields their broken blocks. */
    update(camera) {
      eye.copy(camera.position).sub(group.position)
      for (const c of all) {
        const facing = (eye.x * c.nx + eye.z * c.nz - halfBase) * Math.cos(lean) + eye.y * Math.sin(lean) > -6, close = facing && c.fine && eye.distanceTo(c.middle) - c.reach < near * .35
        if (c.plain) c.plain.visible = facing && !close; if (c.fine) c.fine.visible = close; if (c.skin) c.skin.visible = facing
      }
    },
  }
}
