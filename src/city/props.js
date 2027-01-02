// Things that stand in streets and yards in many copies: poles, mailboxes, bins. Each is built once,
// around its own middle and facing east, and the graphics card draws it wherever the tile says one stands.
import { turned } from './ironwork.js'
import { Mesh } from './tile.js'

/** Takes the colour of its copy. No real thing is painted like this. */
export const PAINTED = [255, 0, 254]
const SHINY = 6
const WOOD = [86, 81, 75], GREY = [132, 136, 138], DARK = [38, 40, 42], WHITE = [226, 224, 218]

/** A box between two corners. */
function slab(mesh, [x0, y0, z0], [x1, y1, z1], colour, kind) {
  mesh.box([(x0 + x1) / 2, (y0 + y1) / 2], (x1 - x0) / 2, (y1 - y0) / 2, [1, 0], z0, z1, colour, kind)
}

/** Flat shapes with a normal of their own, in enamel. */
function sheet(mesh, points, normal, colour) {
  const start = mesh.count
  mesh.family = 3
  for (const point of points) mesh.vertex(point, 0, point[2], 0, 0, colour, normal, SHINY)
  for (let k = 2; k < points.length; k++) mesh.indices.push(start, start + k - 1, start + k)
  mesh.family = 0
}

/** A wooden utility pole. Its arm lies across the street, along x. */
export const POLE = { top: 10.9, arm: 10.25, neutral: 8.7, cable: 6.7, reach: 1.05 }
function pole(mesh, sides, transformer) {
  turned(mesh, [0, 0, -1], [[.185, 0], [.175, 2], [.115, POLE.top + 1]], WOOD, { sides })
  slab(mesh, [-1.2, -.055, POLE.arm - .12], [1.2, .055, POLE.arm], WOOD)
  for (const x of [-POLE.reach, .35, POLE.reach]) turned(mesh, [x, 0, POLE.arm], [[.03, 0], [.055, .03], [.04, .08], [.055, .11], [.02, .17]], [92, 66, 54], { sides: Math.max(4, sides - 2) })
  // The braces under the arm.
  for (const x of [-.7, .7]) sheet(mesh, [[x, -.07, POLE.arm - .1], [x - .05, -.07, POLE.arm - .1], [-.02, -.12, POLE.arm - .78], [.03, -.12, POLE.arm - .78]], [0, -1, 0], GREY)
  slab(mesh, [-.16, -.16, POLE.cable - .1], [.16, .16, POLE.cable + .02], DARK)
  if (!transformer) return
  turned(mesh, [0, .42, 8.05], [[.02, 0], [.25, .02], [.25, .95], [.27, .96], [.27, 1.0], [.12, 1.08]], [150, 154, 155], { sides: sides + 3 })
  for (const x of [-.12, .12]) turned(mesh, [x, .42, 9.1], [[.05, 0], [.035, .05], [.05, .1], [.03, .24]], [96, 70, 58], { sides: 5 })
  slab(mesh, [-.05, .1, 8.3], [.05, .22, 8.9], GREY)
}

/** The arm of a street lamp on a wooden pole, reaching out along x. */
function lampArm(mesh, sides) {
  const points = [[.1, 7.2], [.7, 7.85], [1.5, 8.1], [2.3, 8.15]]
  for (let i = 1; i < points.length; i++) {
    const [x0, z0] = points[i - 1], [x1, z1] = points[i], long = Math.hypot(x1 - x0, z1 - z0)
    turned(mesh, [x0, 0, z0], [[.03, 0], [.03, long]], GREY, { axis: [(x1 - x0) / long, 0, (z1 - z0) / long], sides, open: true })
  }
  turned(mesh, [2.1, 0, 8.14], [[.03, 0], [.1, .1], [.14, .3], [.13, .55], [.06, .74]], [168, 171, 172], { axis: [1, 0, 0], sides: sides + 2 })
}

/** A curbside mailbox whose door faces the street, along x. */
function mailbox(mesh, sides) {
  slab(mesh, [-.05, -.05, -.3], [.05, .05, 1.02], [214, 210, 200])
  slab(mesh, [-.26, -.085, 1.02], [.26, .085, 1.13], PAINTED)
  turned(mesh, [-.26, 0, 1.13], [[.085, 0], [.085, .5], [.088, .51], [.088, .525]], PAINTED, { axis: [1, 0, 0], sides: sides * 2 })
  sheet(mesh, [[-.02, .09, 1.12], [.02, .09, 1.12], [.02, .09, 1.3], [-.02, .09, 1.3]], [0, 1, 0], [186, 30, 26])
}

/** A bin on two wheels, its handle away from the street. */
function rollBin(mesh, sides) {
  const ring = (x, y, z) => [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]
  const low = ring(.23, .21, .05), high = ring(.31, .29, .98)
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4, out = [[0, -1, -.1], [1, 0, -.1], [0, 1, -.1], [-1, 0, -.1]][k], size = Math.hypot(...out)
    sheet(mesh, [low[k], low[n], high[n], high[k]], out.map(value => value / size), PAINTED)
  }
  const lid = ring(.34, .31, .98), top = ring(.27, .25, 1.06)
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4, out = [[0, -.6, .8], [.6, 0, .8], [0, .6, .8], [-.6, 0, .8]][k]
    sheet(mesh, [lid[k], lid[n], top[n], top[k]], out, PAINTED)
  }
  sheet(mesh, top, [0, 0, 1], PAINTED)
  turned(mesh, [-.36, -.24, .96], [[.018, 0], [.018, .48]], DARK, { axis: [0, 1, 0], sides })
  for (const y of [-.27, .21]) turned(mesh, [-.24, y, .11], [[.11, 0], [.11, .06]], DARK, { axis: [0, 1, 0], sides: sides * 2 })
}

/** A basketball hoop beside a drive, its board facing along x. */
function hoop(mesh, sides) {
  turned(mesh, [-.95, 0, -.1], [[.06, 0], [.055, 2.9]], DARK, { sides })
  turned(mesh, [-.95, 0, 2.75], [[.045, 0], [.045, .95]], DARK, { axis: [.87, 0, .49], sides })
  slab(mesh, [-.13, -.61, 2.95], [-.09, .61, 3.77], [196, 200, 202])
  // A frame around the board, its two arms behind, and the square to aim at.
  for (const [low, high] of [[2.92, 2.98], [3.74, 3.80]]) slab(mesh, [-.145, -.64, low], [-.080, .64, high], DARK)
  for (const side of [-1, 1]) {
    slab(mesh, [-.145, side * .64 - .03, 2.95], [-.080, side * .64 + .03, 3.77], DARK)
    slab(mesh, [-.55, side * .22 - .02, 3.18], [-.13, side * .22 + .02, 3.24], DARK)
    slab(mesh, [-.088, side * .29 - .02, 3.1], [-.084, side * .29 + .02, 3.52], [170, 40, 34])
  }
  slab(mesh, [-.088, -.3, 3.1], [-.084, .3, 3.12], [170, 40, 34])
  slab(mesh, [-.088, -.3, 3.5], [-.084, .3, 3.52], [170, 40, 34])
  const around = sides * 2
  for (let k = 0; k < around; k++) {
    const at = angle => [.15 + Math.cos(angle) * .23, Math.sin(angle) * .23, 3.05], a = at(k / around * 6.2832), b = at((k + 1) / around * 6.2832), long = Math.hypot(b[0] - a[0], b[1] - a[1])
    turned(mesh, a, [[.011, 0], [.011, long]], [214, 88, 30], { axis: [(b[0] - a[0]) / long, (b[1] - a[1]) / long, 0], sides: 4, open: true })
  }
}

/** The outdoor part of an air conditioner, against a wall behind it. */
function cooler(mesh, sides) {
  slab(mesh, [-.42, -.42, -.1], [.42, .42, .06], [160, 157, 150])
  slab(mesh, [-.37, -.37, .06], [.37, .37, .78], [164, 163, 154])
  turned(mesh, [0, 0, .78], [[.33, 0], [.33, .03], [.30, .035], [.05, .04], [.05, .06]], [62, 64, 64], { sides: sides * 2 })
}

/** A flag on a slanted pole beside the front door. The wall is behind it, the street along x. */
function flag(mesh, detail) {
  const RED = [150, 34, 44], BLUE = [36, 44, 88], lean = [.77, 0, .64], close = detail > 4
  turned(mesh, [0, 0, 2.05], [[.013, 0], [.013, 1.75]], WHITE, { axis: lean, sides: close ? 6 : 3 })
  // Cloth hangs from the pole and swings out in folds, so it is built in strips.
  const strips = close ? 8 : 2, top = t => [.42 + t * .70, 0, 2.40 + t * .58]
  const hang = (t, down) => { const [x, , z] = top(t); return [x - down * .10, Math.sin(t * 9 + down * 2.2) * .07 * down, z - down * .98] }
  const rows = close ? 13 : 3
  for (let i = 0; i < strips; i++) for (let k = 0; k < rows; k++) {
    const a = i / strips, b = (i + 1) / strips, low = k / rows, high = (k + 1) / rows
    const blue = low < .53 && a >= .6 - .01, colour = blue ? BLUE : k % 2 ? WHITE : RED, slope = Math.cos((a + b) * 4.5 + low * 2.2) * .5
    const points = [hang(a, high), hang(b, high), hang(b, low), hang(a, low)], size = Math.hypot(1, slope)
    sheet(mesh, points, [-slope / size, 1 / size, 0], colour)
    sheet(mesh, points.toReversed(), [slope / size, -1 / size, 0], colour)
  }
}

/** One length of fence along x, PANEL metres long, TALL high, its foot deep enough for a slope. Those lower than that stand deeper. */
export const FENCE = { panel: 2.44, boards: 1.83, pickets: 1.12, wire: 1.22 }
function boards(mesh, detail) {
  const half = FENCE.panel / 2, top = FENCE.boards
  if (detail < 5) return slab(mesh, [-half, -.03, -.75], [half, .03, top], PAINTED)
  // Every second board stands a finger further back, and each ends a little higher or lower.
  const many = 16
  for (let k = 0; k < many; k++) {
    const x = -half + (k + .5) * FENCE.panel / many, back = k % 2 ? .011 : 0
    slab(mesh, [x - .073, -.026 + back, -.75], [x + .073, back, top - (k * 7 % 5) * .004], PAINTED)
  }
  for (const z of [.3, 1.5]) slab(mesh, [-half, .0, z], [half, .05, z + .09], PAINTED)
  slab(mesh, [-half - .055, -.05, -.75], [-half + .055, .06, top + .04], PAINTED)
}

function pickets(mesh, detail) {
  const half = FENCE.panel / 2, top = FENCE.pickets, many = detail < 5 ? 8 : 17, wide = detail < 5 ? .075 : .037
  for (let k = 0; k < many; k++) { const x = -half + (k + .5) * FENCE.panel / many; slab(mesh, [x - wide, -.012, k % 2 && detail > 4 ? .05 : .06], [x + wide, .008, top], PAINTED) }
  for (const z of [.25, .8]) slab(mesh, [-half, .008, z], [half, .04, z + .08], PAINTED)
  slab(mesh, [-half - .055, -.05, -.7], [-half + .055, .06, top + .07], PAINTED)
}

/** Posts and a rail. The wire between them is too thin to be seen but from close by. */
function wireFence(mesh, sides) {
  const half = FENCE.panel / 2, top = FENCE.wire
  turned(mesh, [-half, 0, -.6], [[.028, 0], [.028, top + .6]], PAINTED, { sides })
  turned(mesh, [-half, 0, top], [[.021, 0], [.021, FENCE.panel]], PAINTED, { axis: [1, 0, 0], sides, open: true })
  if (sides < 5) return
  for (const way of [-1, 1]) for (let k = -5; k < 12; k++) {
    // Strands from the foot to the rail, slanting both ways.
    const from = -half + k * FENCE.panel / 11, to = from + top * .9, low = Math.max(0, (-half - from) / (to - from)), high = Math.min(1, (half - from) / (to - from))
    if (high - low < .05) continue
    const at = t => [(from + (to - from) * t) * way, way * .004, .03 + (top - .04) * t], [a, b] = [at(low), at(high)], q = .004
    for (const side of [1, -1]) sheet(mesh, [[a[0] - q, a[1], a[2]], [a[0] + q, a[1], a[2]], [b[0] + q, b[1], b[2]], [b[0] - q, b[1], b[2]]], [0, side, 0], PAINTED)
  }
}

// near: up to how many metres the first version is drawn. far: where the second ends.
const both = (build, near, far) => ({ build: [mesh => build(mesh, 8), mesh => build(mesh, 4)], near, far })
export const PROPS = [
  { name: 'pole', ...both(pole, 40, 420) },
  { name: 'transformer', ...both((mesh, sides) => pole(mesh, sides, true), 40, 420) },
  { name: 'lampArm', ...both(lampArm, 40, 320) },
  { name: 'mailbox', ...both(mailbox, 30, 170) },
  { name: 'rollBin', ...both(rollBin, 30, 220) },
  { name: 'hoop', ...both(hoop, 40, 220) },
  { name: 'cooler', ...both(cooler, 30, 160) },
  { name: 'flag', ...both(flag, 40, 200) },
  { name: 'boards', ...both(boards, 45, 420) },
  { name: 'pickets', ...both(pickets, 40, 260) },
  { name: 'wire', ...both(wireFence, 26, 130) },
]

/** One prop as a mesh of its own: detail 0 for close by, 1 for further away. */
export function propMesh({ build }, detail) {
  const mesh = new Mesh(1024)
  mesh.anchor = [32768, 32768]
  build[detail](mesh)
  const { vertices, indices } = mesh.finish(64)
  return { vertices, indices }
}
