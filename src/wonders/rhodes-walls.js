import * as THREE from 'three'
import { opening, tinted } from './rhodes-house.js'
import { box } from './rhodes-kit.js'

// Greek fortification: square towers of coursed stone with shuttered windows, some open to the sky behind
// battlements, some under a low tiled roof.

/** Lays a square tower into `m` and adds its core, windows and roof to `out` = { core, tile, detail }. */
export function squareTower(m, out, { x, y, z, half, height, yaw = 0, roofed = false, foot = 5 }) {
  const c = Math.cos(yaw), s = Math.sin(yaw), at = (u, v) => [x + u * c + v * s, z - u * s + v * c], turn = (nx, nz) => [nx * c + nz * s, -nx * s + nz * c]
  const place = (g, u, h, v, ry = 0) => { const [px, pz] = at(u, v); return g.rotateY(ry + yaw).translate(px, h, pz) }
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const face = (h0, h, out_, extra = {}) => { const [px, pz] = at(nx * (half + out_), nz * (half + out_)), [wx, wz] = turn(nx, nz); m.wall({ x: px, y: y + h0, z: pz, nx: wx, nz: wz, length: (half + out_) * 2, height: h, course: .92, width: 1.9, depth: .8, rough: .05, ...extra }) }
    face(-foot, height + foot, 0, { batter: .004 }); face(-foot, foot + 1.1, .3); face(height - .1, .5, .35, { course: .5, depth: 1.2 })
    const ry = Math.atan2(nx, nz)
    // windows of the upper chambers, each with a pair of shutters
    for (const [k, h] of (roofed ? [height - 2.4, height - 7] : [height - 5.5]).entries()) for (const u of [-half * .48, half * .48]) {
      if (h < 3) continue
      const put = (g, color) => out.detail.push(place(tinted(g, color).rotateY(ry), nx * (half + .06) + nz * u, y + h, nz * (half + .06) - nx * u)), pane = opening(1.1, 1.6, (x * .13 + u + h + k) % 1 + 1, 0)
      out.detail.push(place(pane.rotateY(ry), nx * (half + .05) + nz * u, y + h, nz * (half + .05) - nx * u))
      put(box(1.7, .28, .3, 0, .95, 0), '#d8cdb6'); put(box(1.6, .2, .36, 0, -.9, 0), '#d8cdb6'); for (const e of [-1, 1]) put(box(.6, 1.6, .07, e * .28, 0, 0).rotateY(e * .5).translate(e * .72, 0, .2), '#6b4a30')
    }
  }
  const top = y + height
  if (roofed) {
    const r = half + .9, peak = half * .62, v = [], tri = (...p) => p.forEach(q => v.push(...q)), e = [[-r, 0, -r], [r, 0, -r], [r, 0, r], [-r, 0, r]]
    for (let i = 0; i < 4; i++) { const a = e[(i + 1) % 4], b = e[i], d = p => [p[0], -.3, p[2]]; tri(a, b, [0, peak, 0]); tri(b, a, d(a)); tri(b, d(a), d(b)) }
    tri([-r, -.3, -r], [r, -.3, -r], [r, -.3, r]); tri([-r, -.3, -r], [r, -.3, r], [-r, -.3, r])
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); out.tile.push(place(g, 0, top + .75, 0))
  } else for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const [wx, wz] = turn(nx, nz), n = Math.max(2, Math.round(half * 2 / 2.1))
    for (let i = 0; i < n; i++) { const u = ((i + .5) / n - .5) * (half * 2 + .4); for (const f of [1, -1]) { const [px, pz] = at(nx * (half - .05) + nz * u, nz * (half - .05) - nx * u); m.block(px, top + 1.15, pz, wx * f, wz * f, 1.25, 1.6, .8) } }
  }
  out.core.push(place(new THREE.BoxGeometry(half * 2 - .5, height + foot + .2, half * 2 - .5), 0, y + (height - foot) / 2 + .15, 0))
  return top
}
