// Street furniture seen from close by: turned shapes with smooth sides, in the same enamel as car bodies.
// Further away the plain posts and boxes of street-life.js stand in.
const SHINY = 6, METAL = 3
const DARK = [40, 42, 44], STEEL = [122, 125, 128]

const unit = v => {
  const size = Math.hypot(...v) || 1
  return v.map(value => value / size)
}

/** A shape turned on a lathe. profile: [radius, how far along the axis], from one end to the other. */
export function turned(mesh, origin, profile, colour, { axis = [0, 0, 1], sides = 8, family = METAL, open = false } = {}) {
  const side = Math.abs(axis[2]) > .9 ? [1, 0, 0] : unit([-axis[1], axis[0], 0])
  const up = [axis[1] * side[2] - axis[2] * side[1], axis[2] * side[0] - axis[0] * side[2], axis[0] * side[1] - axis[1] * side[0]]
  mesh.family = family
  const place = (r, h, c, s) => origin.map((value, i) => value + axis[i] * h + (side[i] * c + up[i] * s) * r)
  for (let p = 1; p < profile.length; p++) {
    const [r0, h0] = profile[p - 1], [r1, h1] = profile[p]
    // Corners sharper than about forty degrees stay sharp, and gentler ones are rounded.
    const slope = i => {
      const a = profile[i - 1], b = profile[i]
      return a && b ? unit([b[1] - a[1], a[0] - b[0]]) : undefined
    }
    const own = slope(p), blend = other => other && other[0] * own[0] + other[1] * own[1] > .76 ? unit([own[0] + other[0], own[1] + other[1]]) : own
    const start = mesh.count
    for (const [r, h, n] of [[r0, h0, blend(slope(p - 1))], [r1, h1, blend(slope(p + 1))]]) for (let k = 0; k < sides; k++) {
      const c = Math.cos(k / sides * 2 * Math.PI), s = Math.sin(k / sides * 2 * Math.PI)
      mesh.vertex(place(r, h, c, s), k / sides, h, 0, 0, colour, axis.map((value, i) => value * n[1] + (side[i] * c + up[i] * s) * n[0]), SHINY)
    }
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides
      mesh.indices.push(start + k, start + n, start + sides + n, start + k, start + sides + n, start + sides + k)
    }
  }
  const [r, h] = profile.at(-1)
  if (!open && r > .004) {
    const start = mesh.count
    for (let k = 0; k < sides; k++) mesh.vertex(place(r, h, Math.cos(k / sides * 2 * Math.PI), Math.sin(k / sides * 2 * Math.PI)), 0, 0, 0, 0, colour, axis, SHINY)
    for (let k = 2; k < sides; k++) mesh.indices.push(start, start + k - 1, start + k)
  }
  mesh.family = 0
}

/** A pipe through a few points. */
function pipe(mesh, points, radius, colour, sides = 8) {
  for (let i = 1; i < points.length; i++) {
    const way = points[i].map((value, k) => value - points[i - 1][k]), long = Math.hypot(...way)
    turned(mesh, points[i - 1], [[radius(i - 1), 0], [radius(i), long]], colour, { axis: unit(way), sides, open: i < points.length - 1 })
  }
}

export function hydrant(mesh, [x, y], along, z, red, cap) {
  turned(mesh, [x, y, z], [[.17, 0], [.17, .04], [.115, .05], [.11, .42], [.15, .43], [.15, .47], [.13, .48], [.13, .56], [.155, .57], [.155, .60]], red, { open: true })
  turned(mesh, [x, y, z], [[.155, .60], [.135, .61], [.12, .68], [.075, .74], [.035, .76], [.035, .81]], cap)
  const across = [-along[1], along[0]]
  for (const [dir, r, out] of [[along, .052, .20], [along.map(v => -v), .052, .20], [across, .075, .19]]) {
    turned(mesh, [x, y, z + .50], [[r, .08], [r, out - .05], [r * 1.25, out - .045], [r * 1.25, out], [.022, out + .005], [.022, out + .035]], cap, { axis: [...dir, 0], sides: 8 })
  }
}

/** The tall steel lamp of American streets: a tapered pole, a bent arm and a flat head. */
export function highLamp(mesh, [x, y], [dx, dy], z) {
  turned(mesh, [x, y, z - .3], [[.17, 0], [.17, .62], [.105, .70], [.06, 8.3]], STEEL)
  const at = (out, up) => [x + dx * out, y + dy * out, z + up]
  pipe(mesh, [at(0, 7.7), at(.35, 8.25), at(.95, 8.5), at(1.75, 8.58)], () => .035, STEEL, 6)
  turned(mesh, at(1.6, 8.57), [[.03, 0], [.09, .10], [.13, .28], [.13, .55], [.07, .74], [.02, .78]], [96, 99, 102], { axis: [dx, dy, 0], sides: 8 })
}

/** A lantern on a cast column. */
export function lantern(mesh, [x, y], z, iron) {
  turned(mesh, [x, y, z - .3], [[.20, 0], [.20, .42], [.17, .46], [.16, .92], [.18, .95], [.18, 1.0], [.09, 1.12], [.075, 1.3], [.055, 4.05], [.09, 4.1], [.09, 4.16], [.05, 4.22], [.12, 4.4]], iron, { sides: 10 })
  turned(mesh, [x, y, z + 4.1], [[.12, 0], [.22, .44]], [226, 220, 200], { sides: 8, open: true })
  turned(mesh, [x, y, z + 4.54], [[.26, 0], [.26, .03], [.17, .13], [.06, .22], [.03, .24], [.035, .29], [.008, .36]], iron, { sides: 8 })
}

/** The three lights of a signal, each a round lens under a hood. */
export function signalHead(mesh, [x, y], [dx, dy], low, shown, shell) {
  mesh.box([x, y], .11, .17, [dx, dy], low, low + .98, shell)
  ;[[70, 14, 12], [70, 48, 8], [10, 54, 34]].forEach((dim, i) => {
    const tint = i === shown ? [[255, 60, 44], [255, 180, 40], [70, 245, 170]][i] : dim, z = low + .82 - i * .33
    const front = [x + dx * .112, y + dy * .112, z], axis = [dx, dy, 0]
    turned(mesh, front, [[.115, 0], [.08, .022], [.003, .036]], tint, { axis })
    // The hood covers the upper half, and is dark on both faces.
    const side = [-dy, dx], ring = [0, 1, 2, 3, 4, 5, 6].map(k => k / 6 * Math.PI * 1.24 - Math.PI * .12)
    for (const inner of [0, 1]) {
      const start = mesh.count, r = .135 - inner * .008
      mesh.family = METAL
      for (const a of ring) for (const out of [0, .12 + .10 * Math.max(0, Math.sin(a))]) {
        const c = Math.cos(a), s = Math.sin(a), turn = inner ? -1 : 1
        mesh.vertex([front[0] + side[0] * c * r + dx * out, front[1] + side[1] * c * r + dy * out, z + s * r], 0, 0, 0, 0, inner ? [16, 17, 18] : shell, [side[0] * c * turn, side[1] * c * turn, s * turn], SHINY)
      }
      for (let k = 0; k < ring.length - 1; k++) mesh.indices.push(start + k * 2, start + k * 2 + 2, start + k * 2 + 3, start + k * 2, start + k * 2 + 3, start + k * 2 + 1)
      mesh.family = 0
    }
  })
}

export function bin(mesh, [x, y], z, colour) {
  turned(mesh, [x, y, z], [[.21, 0], [.21, .03], [.23, .05], [.255, .82], [.28, .84], [.28, .90], [.25, .91]], colour, { sides: 10, open: true })
  turned(mesh, [x, y, z], [[.25, .91], [.24, .74], [.02, .72]], [18, 19, 20], { sides: 10 })
}

/** Slats on a cast frame. move(a, b): metres along the bench and towards the road. */
export function bench(mesh, move, along, z) {
  const wood = [118, 84, 54]
  for (let i = 0; i < 5; i++) mesh.box(move(0, -.17 + i * .095), .88, .038, along, z + .415, z + .45, wood)
  for (let i = 0; i < 4; i++) mesh.box(move(0, -.235 - i * .018), .88, .016, along, z + .53 + i * .105, z + .61 + i * .105, wood)
  for (const a of [-.72, 0, .72]) {
    const at = (b, up) => [...move(a, b), z + up]
    pipe(mesh, [at(.24, 0), at(.20, .40), at(-.20, .40), at(-.26, 0)], () => .022, DARK, 6)
    pipe(mesh, [at(-.19, .38), at(-.30, .95)], () => .02, DARK, 6)
    if (a) pipe(mesh, [at(.20, .40), at(.18, .62), at(-.24, .66)], () => .018, DARK, 6)
  }
}
