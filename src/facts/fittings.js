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
export function addOpenRoofs(mesh, porches, { angle, eave, ground, trim, floor: indoors, brick, seed = 0, door }) {
  const dir = [Math.cos(angle), Math.sin(angle)]
  for (const porch of porches) {
    const { posts, beams, floor, ceiling } = porch
    if (porch.old) {
      addOldPorch(mesh, porch, { dir, eave, ground, trim, indoors, brick: brick ?? [122, 74, 60], seed, door })
      continue
    }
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

/** The front porch of an old house: a floor as high as the one indoors on a brick foot, piers or columns, and a railing with a gap where the steps are. */
function addOldPorch(mesh, { posts, beams, floor, ceiling }, { dir, eave, ground, trim, indoors, brick, seed, door }) {
  const high = indoors - .05, middle = [0, 1].map(k => floor.reduce((sum, p) => sum + p[k], 0) / 4), size = [[1, 0], [3, 0]].map(([a, b]) => Math.hypot(floor[a][0] - floor[b][0], floor[a][1] - floor[b][1]) / 2)
  post(mesh, middle, size[0], size[1], dir, Math.min(...floor.map(point => ground(...point))) - .4, high - .1, brick, BRICKS)
  mesh.box(middle, size[0] + .06, size[1] + .06, dir, high - .1, high, CONCRETE)
  // Brick up to the roof, brick up to the railing with a column on it, or wood all the way.
  const kind = seed * 419.3 % 1, pier = kind < .4 ? Infinity : kind < .75 ? .85 : 0, lowest = Math.min(...posts.map(([,, z]) => z))
  const stands = posts.length > 4 ? posts.filter((_, i) => i % 2 === 0 || i === posts.length - 1) : posts
  for (const [x, y, z] of stands) {
    const top = eave + z - .2, foot = Math.min(top, high + pier)
    if (pier) post(mesh, [x, y], .21, .21, dir, high, foot, brick, BRICKS, { lid: foot < top })
    if (foot < top) post(mesh, [x, y], .13, .13, dir, foot, top, trim, PAINTED, { taper: pier ? .7 : .92 })
  }
  for (const [a, b, roof] of beams) {
    const wide = Math.hypot(b[0] - a[0], b[1] - a[1]), along = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide], across = [-along[1], along[0]], at = s => [a[0] + along[0] * s, a[1] + along[1] * s]
    post(mesh, at(wide / 2), wide / 2 + .12, .11, along, eave + lowest - .26, eave + a[2], trim, PAINTED)
    // Boards close the side between the beam and the slope of the roof.
    if (Math.max(...roof) > a[2] + .12) for (const way of [1, -1]) {
      const end = (p, z) => [p[0], p[1], eave + z], points = [end(a, a[2] - .02), end(b, b[2] - .02), end(b, roof[1]), end(a, roof[0])]
      panel(mesh, way > 0 ? points : points.reverse(), [along[1] * way, -along[0] * way, 0], trim, PAINTED)
    }
    // Where the door looks out, the railing leaves room for the steps.
    const facing = door && Math.abs(door.normal[0] * across[0] + door.normal[1] * across[1]) > .8, s = facing ? (door.foot[0] - a[0]) * along[0] + (door.foot[1] - a[1]) * along[1] : NaN
    const stretches = s > -.5 && s < wide + .5 ? [[0, s - .95], [s + .95, wide]] : [[0, wide]]
    for (const [from, to] of stretches) {
      if (to - from < .5) continue
      for (const up of [.1, .82]) post(mesh.small, at((from + to) / 2), (to - from) / 2, .035, along, high + up, high + up + .06, trim, PAINTED, { lid: up > .5 })
      const many = Math.round((to - from) / .17)
      for (let i = 1; i < many; i++) {
        const [x, y] = at(from + (to - from) * i / many), q = .018
        const points = way => [[x - along[0] * q * way, y - along[1] * q * way, high + .16], [x + along[0] * q * way, y + along[1] * q * way, high + .16], [x + along[0] * q * way, y + along[1] * q * way, high + .82], [x - along[0] * q * way, y - along[1] * q * way, high + .82]]
        for (const way of [1, -1]) panel(mesh.small, points(way), [along[1] * way, -along[0] * way, 0], trim, PAINTED)
      }
    }
  }
  for (const plane of ceiling) panel(mesh, plane.map(([x, y, z]) => [x, y, eave + z]).reverse(), [0, 0, -1], [214, 220, 222], PAINTED)
}
