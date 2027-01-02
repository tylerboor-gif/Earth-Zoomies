// What the laser scan shows on a house beside its walls and roof: chimneys at their true places, and porches and carports that stand open.
import { BRICKS, PAINTED, inRing, panel, post } from '../city/homes-roof.js'

const CONCRETE = [158, 153, 143]

/** Chimneys from where the scan has them, [x, y, top above the eaves]. One beside the wall stands on the ground. */
export function addTrueChimneys(mesh, chimneys, { ring, angle, eave, floor, ground, brick }) {
  const dir = [Math.cos(angle), Math.sin(angle)], paint = brick ?? [122, 74, 60]
  for (const [x, y, top] of chimneys) {
    let spot = [x, y], low = eave - .2, out, near = Infinity
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], wide = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (wide < .8) return
      const along = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide], at = Math.max(.6, Math.min(wide - .6, (x - a[0]) * along[0] + (y - a[1]) * along[1])), foot = [a[0] + along[0] * at, a[1] + along[1] * at], away = Math.hypot(foot[0] - x, foot[1] - y)
      if (away < near) { near = away; out = { foot, normal: [along[1], -along[0]] } }
    })
    const inside = inRing(ring, x, y)
    // On the outer wall, where brick homes show it all the way down.
    if (!inside || near < .75) {
      if (!inside && near > 1.6) continue
      spot = [out.foot[0] + out.normal[0] * .28, out.foot[1] + out.normal[1] * .28]
      const shoulder = Math.min(eave - .3, floor + 2.5), wall = [-out.normal[1], out.normal[0]]
      low = ground(...spot) - .4
      post(mesh, spot, .78, .32, wall, low, shoulder, paint, BRICKS, { lid: true })
      post(mesh, spot, .46, .32, wall, shoulder, eave + top, paint, BRICKS)
      post(mesh.small, spot, .53, .39, wall, eave + top - .09, eave + top, CONCRETE, PAINTED, { lid: true })
      continue
    }
    post(mesh, spot, .46, .36, dir, low, eave + top, paint, BRICKS)
    post(mesh.small, spot, .53, .43, dir, eave + top - .09, eave + top, CONCRETE, PAINTED, { lid: true })
  }
}

/** Roofs on posts: a slab below, posts and beams along the open sides, and boards under the roof. */
export function addOpenRoofs(mesh, porches, { angle, eave, ground, trim }) {
  const dir = [Math.cos(angle), Math.sin(angle)]
  for (const { posts, beams, floor, ceiling } of porches) {
    for (const [x, y, z] of posts) post(mesh, [x, y], .075, .075, dir, ground(x, y) - .3, eave + z - .18, trim, PAINTED)
    for (const [a, b] of beams) {
      const wide = Math.hypot(b[0] - a[0], b[1] - a[1]), along = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide]
      post(mesh, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], wide / 2 + .08, .06, along, eave + a[2] - .24, eave + a[2], trim, PAINTED)
    }
    const high = Math.max(...floor.map(point => ground(...point))) + .1, middle = [0, 1].map(k => floor.reduce((sum, p) => sum + p[k], 0) / 4)
    const size = [[1, 0], [3, 0]].map(([a, b]) => Math.hypot(floor[a][0] - floor[b][0], floor[a][1] - floor[b][1]) / 2)
    mesh.box(middle, size[0], size[1], dir, high - 1.2, high, CONCRETE)
    for (const plane of ceiling) panel(mesh, plane.map(([x, y, z]) => [x, y, eave + z]).reverse(), [0, 0, -1], [226, 223, 214], PAINTED)
  }
}
