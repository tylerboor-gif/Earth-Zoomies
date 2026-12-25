import * as THREE from 'three'

// Dry-laid stonework: every visible block is its own instance, so walls and pyramids get real
// ledges, gaps and shadows instead of a brick picture on a flat face.

export function randomFrom(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6D2B79F5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A box without the faces nobody sees: the back (-z) and the underside.
function blockGeometry() {
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed()
  const p = box.attributes.position, n = box.attributes.normal
  const pos = [], nor = []
  for (let i = 0; i < p.count; i++) {
    if (n.getY(i) < -.5 || n.getZ(i) < -.5) continue
    pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i))
  }
  box.dispose()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  return geometry
}
let shared
export const unitBlock = () => (shared ??= blockGeometry())

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4()

export class Masonry {
  /** coarse: how much larger than asked the stones of walls and floors are laid; 1.5 leaves fewer than half as many to draw. */
  constructor(seed = 1, coarse = 1) { this.rand = randomFrom(seed); this.rows = []; this.coarse = coarse }

  /** Centre c, outward direction n (unit, horizontal), size (width, height, depth), lean back in radians. */
  block(cx, cy, cz, nx, nz, w, h, d, lean = 0, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const ax = nx * c - nz * s, az = nx * s + nz * c
    X.set(az, 0, -ax)
    Z.set(ax * Math.cos(lean), Math.sin(lean), az * Math.cos(lean))
    Y.crossVectors(Z, X)
    M.makeBasis(X.multiplyScalar(w), Y.multiplyScalar(h), Z.multiplyScalar(d)).setPosition(cx, cy, cz)
    this.rows.push(M.toArray())
  }

  /**
   * A straight wall face. (x, z) is the middle of its foot, n its outward direction.
   * batter: metres the face leans back per metre of height. taper: how much each end closes in per metre.
   * hole(y): half-width of an opening in the middle of the wall at that height, or 0.
   */
  wall({ x, y = 0, z, nx, nz, length, height, batter = 0, taper = 0, course = 1, width = 1.8, depth = 1, rough = .06, missing = 0, ruin = null, hole = null, sill = null }) {
    const r = this.rand; course *= this.coarse; width *= this.coarse
    for (let y0 = 0; y0 < height - .05;) {
      let h = Math.min(course * (.82 + r() * .4), height - y0)
      // One course ends exactly at the foot of the opening, so no light shows under it.
      if (sill > y + y0 + .05 && sill < y + y0 + h + .3) h = sill - y - y0
      const half = length / 2 - taper * y0
      // Under an arch the foot of a course is where the opening is widest.
      const gap = hole ? Math.max(hole(y + y0 + .02), hole(y + y0 + h * .5)) : 0
      let u = -half - r() * width * .5
      while (u < half) {
        const w = width * (.6 + r() * .85)
        let a = Math.max(u, -half), b = Math.min(u + w, half)
        u += w
        if (gap) { if (a > -gap && a < gap) a = gap; if (b > -gap && b < gap) b = -gap }
        if (b - a < .12) continue
        const mid = (a + b) / 2
        if (ruin && y0 > ruin(mid)) continue
        const out = -batter * (y0 + h / 2) - depth / 2 + (r() - .5) * 2 * rough - (r() < missing ? depth * .45 : 0)
        this.block(x + nz * mid + nx * out, y + y0 + h / 2, z - nx * mid + nz * out, nx, nz, b - a - .015, h - .012, depth, 0, (r() - .5) * rough * .25)
      }
      y0 += h
    }
    return this
  }

  /** Wedge stones of a barrel vault along x, seen from below. */
  vault({ x0, x1, half, spring, courses = 13, width = 1.7, depth = .8 }) {
    const step = Math.PI / courses, tall = 2 * half * Math.tan(step / 2) + .02, reach = half + depth / 2
    for (let i = 0; i < courses; i++) {
      const a = (i + .5) * step, c = Math.cos(a), s = Math.sin(a)
      for (let u = x0 - this.rand() * width * .5; u < x1;) {
        const w = width * (.7 + this.rand() * .6), from = Math.max(u, x0), to = Math.min(u + w, x1)
        u += w
        if (to - from < .1) continue
        const out = reach + this.rand() * .035
        X.set(to - from - .012, 0, 0); Y.set(0, -c * tall, s * tall); Z.set(0, -s * depth, -c * depth)
        this.rows.push(M.makeBasis(X, Y, Z).setPosition((from + to) / 2, spring + s * out, c * out).toArray())
      }
    }
    return this
  }

  mesh(material, { geometry = unitBlock(), shadow = true, name = 'Masonry' } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, this.rows.length)
    this.rows.forEach((m, i) => mesh.instanceMatrix.array.set(m, i * 16))
    mesh.name = name
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    this.rows = []
    return mesh
  }
}

/** One stepped pyramid with a band of surviving smooth casing. Returns four faces for culling. */
export function buildPyramid({
  cx, cz, halfBase, height, course = 1.05, width = 2, seed = 1, casingFrom = .8, casingRagged = .1, casingFoot = 0,
  coreMaterial, casingMaterial, capMaterial, cap = .04, shadow = true, y = 0,
}) {
  const group = new THREE.Group()
  group.position.set(cx, y, cz)
  const slope = halfBase / height
  const lean = Math.atan(slope)
  const top = height * (1 - cap)
  const noise = randomFrom(seed + 9)
  const waves = Array.from({ length: 7 }, (_, i) => [(.5 + noise()) * (i + 1) * 1.7, noise() * 7, 1 / (i + 1.4)])
  const wave = (side, t) => waves.reduce((sum, [f, p, a]) => sum + Math.sin(t * f + p + side * 2.4) * a, 0) / 2
  const heights = []
  const r = randomFrom(seed)
  for (let at = 0; at < top - .02;) {
    // Khufu's courses are tallest at the bottom, with a second thick band partway up.
    const band = 1 + .45 * Math.exp(-(((at / height) * 34) ** 2)) + .28 * Math.exp(-((((at / height) - .27) * 26) ** 2))
    const h = Math.min(course * band * (.82 + r() * .36), top - at)
    heights.push([at, h]); at += h
  }
  const faces = []
  for (let side = 0; side < 4; side++) {
    const nx = [1, 0, -1, 0][side], nz = [0, 1, 0, -1][side]
    const core = new Masonry(seed * 31 + side), casing = new Masonry(seed * 57 + side)
    const smoothAt = u => casingFrom * height + wave(side, u / halfBase * 3) * casingRagged * height
    const footAt = u => casingFoot * (1 + 1.4 * wave(side + 5, u / halfBase * 5))
    for (const [y0, h] of heights) {
      const half = halfBase - y0 * slope
      const run = h * slope
      for (let u = -half - r() * width * .5; u < half;) {
        const w = width * (.55 + core.rand() * .95)
        const a = Math.max(u, -half + .05), b = Math.min(u + w, half - .05)
        u += w
        if (b - a < .15) continue
        const mid = (a + b) / 2
        const clad = y0 > smoothAt(mid) || y0 + h < footAt(mid)
        const depth = run + 1.6
        if (clad) {
          const thick = 1
          const out = half - run / 2 - thick / 2 * Math.cos(lean) + (casing.rand() - .5) * .05
          casing.block(nx * out + nz * mid, y0 + h / 2 - thick / 2 * Math.sin(lean), nz * out - nx * mid, nx, nz,
            b - a - .012, Math.hypot(h, run) + .01, thick, lean)
          if (y0 > smoothAt(mid) + h * 2) continue
        }
        const gone = core.rand() < .035 ? .55 + core.rand() * .7 : 0
        const out = half - 1.05 - depth / 2 + (core.rand() - .5) * .34 - gone
        core.block(nx * out + nz * mid, y0 + h / 2 - core.rand() * .05, nz * out - nx * mid, nx, nz,
          b - a - .03, h * (1 - core.rand() * .045), depth, 0, (core.rand() - .5) * .035)
      }
    }
    const parts = []
    if (core.rows.length) parts.push(core.mesh(coreMaterial, { shadow: false, name: 'Pyramid courses' }))
    if (casing.rows.length) parts.push(casing.mesh(casingMaterial, { shadow: false, name: 'Pyramid casing' }))
    group.add(...parts)
    faces.push({ nx, nz, parts })
  }
  // A plain inner solid closes the gaps and throws the big shadow.
  const inner = new THREE.ConeGeometry((halfBase - 1.7) * Math.SQRT2, height - 2.2, 4, 1)
  inner.rotateY(Math.PI / 4); inner.translate(0, (height - 2.2) / 2, 0)
  const solid = new THREE.Mesh(inner, new THREE.MeshStandardMaterial({ color: '#3a2f22', roughness: 1 }))
  solid.castShadow = shadow
  group.add(solid)
  if (capMaterial) {
    const capGeometry = new THREE.ConeGeometry((height - top) * slope * Math.SQRT2 + .1, height - top, 4, 6)
    capGeometry.rotateY(Math.PI / 4); capGeometry.translate(0, (height + top) / 2, 0)
    group.add(new THREE.Mesh(capGeometry.toNonIndexed(), capMaterial))
    group.children.at(-1).geometry.computeVertexNormals()
  }
  const eye = new THREE.Vector3()
  return {
    group,
    /** Hide the faces that point away from the viewer. */
    update(camera) {
      eye.copy(camera.position).sub(group.position)
      for (const { nx, nz, parts } of faces) {
        const facing = (eye.x * nx + eye.z * nz - halfBase) * Math.cos(lean) + eye.y * Math.sin(lean) > -6
        for (const part of parts) part.visible = facing
      }
    },
  }
}
