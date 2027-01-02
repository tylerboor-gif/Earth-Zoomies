import { drawSign } from './signs.js'
import { BANK, strokes } from './record.js'
import { apart, stepped } from './twins.js'
import { areaOf, coverByte, furnish, parapet } from './roofs.js'
import { gableDress, homeWall, otherWall } from './openings.js'

/** What a surface is made of. The Unreal side has one material for each, in this order, so only ever add at the end. */
export const SLOTS = ['Siding', 'Battens', 'Shakes', 'Brick', 'Stone', 'Stucco', 'Concrete', 'Tile', 'Metal', 'Barn', 'Foundation', 'Trim', 'Glass', 'Door', 'RoofShingle', 'RoofTile', 'RoofMetal', 'RoofFlat', 'Facade', 'Paving', 'Soil', 'Ground', 'Bark', 'Leaves', 'TreeFar', 'Enamel', 'CarPaint', 'CarSkin', 'CarPanel', 'CarGlass', 'Wire', 'Water', 'Sign', 'Grass']
const SLOT = Object.fromEntries(SLOTS.map((name, i) => [name, i]))
const clamp = (value, min, max) => Math.max(min, Math.min(value, max))
const byte = value => clamp(Math.round(value), 0, 255)
/** How much of a building is made: its bare shape for miles away, flat windows and doors, or everything. */
export const BARE = -1, FLAT = 0, FULL = 1

/** Triangles in metres east, north and up, counter-clockwise from outside, sorted by slot. */
export class Skin {
  constructor(room = 256) {
    this.count = 0
    this.lists = SLOTS.map(() => undefined)
    this.make(room)
  }

  make(room) {
    const { position, normal, uv, more, colour } = this
    this.room = room
    Object.assign(this, { position: new Float32Array(room * 3), normal: new Float32Array(room * 3), uv: new Float32Array(room * 2), more: new Float32Array(room * 2), colour: new Uint8Array(room * 4) })
    if (!position) return
    this.position.set(position)
    this.normal.set(normal)
    this.uv.set(uv)
    this.more.set(more)
    this.colour.set(colour)
  }

  /** more: two numbers for the material, the same for all corners, or one pair for each. */
  face(slot, points, n, uvs, colour, extra = 0, more) {
    const [a] = points, start = this.count, list = this.lists[SLOT[slot]] ??= [], before = list.length
    for (let i = 2; i < points.length; i++) {
      const b = points[i - 1], c = points[i]
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
      if (x * x + y * y + z * z < 1e-13) continue
      if (x * n[0] + y * n[1] + z * n[2] < 0) list.push(start, start + i, start + i - 1)
      else list.push(start, start + i - 1, start + i)
    }
    if (list.length === before) return false
    while (start + points.length > this.room) this.make(this.room * 2)
    const size = Math.hypot(n[0], n[1], n[2]) || 1, { position, normal, uv } = this
    for (let i = 0; i < points.length; i++) {
      const at = start + i, p = points[i]
      position[at * 3] = p[0]
      position[at * 3 + 1] = p[1]
      position[at * 3 + 2] = p[2]
      normal[at * 3] = n[0] / size
      normal[at * 3 + 1] = n[1] / size
      normal[at * 3 + 2] = n[2] / size
      uv[at * 2] = uvs[i][0]
      uv[at * 2 + 1] = uvs[i][1]
      this.colour[at * 4] = byte(colour[0])
      this.colour[at * 4 + 1] = byte(colour[1])
      this.colour[at * 4 + 2] = byte(colour[2])
      this.colour[at * 4 + 3] = extra
      if (more) this.more.set(more[i]?.length ? more[i] : more, at * 2)
    }
    this.count += points.length
    return true
  }

  finish() {
    const sections = [], indices = new Uint32Array(this.lists.reduce((sum, list) => sum + (list?.length ?? 0), 0)), { count } = this
    let first = 0
    this.lists.forEach((list, slot) => {
      if (!list?.length) return
      sections.push({ slot, first, count: list.length })
      indices.set(list, first)
      first += list.length
    })
    return { position: this.position.subarray(0, count * 3), normal: this.normal.subarray(0, count * 3), uv: this.uv.subarray(0, count * 2), more: this.more.subarray(0, count * 2), colour: this.colour.subarray(0, count * 4), indices, sections }
  }
}

/** Draws on one upright wall: x along it, y up from the floor, out towards the street. */
class Easel {
  constructor(skin, wall, detail) {
    const [a, b] = wall.corners
    this.width = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) || 1e-6
    this.t = [(b.p[0] - a.p[0]) / this.width, (b.p[1] - a.p[1]) / this.width]
    this.a = a.p
    this.floor = a.p[2] - a.v
    this.n = wall.n
    this.first = a.u
    this.skin = skin
    this.detail = detail
  }

  at(x, y, out = 0) {
    return [this.a[0] + this.t[0] * x + this.n[0] * out, this.a[1] + this.t[1] * x + this.n[1] * out, this.floor + y]
  }

  /** corners: x and y of each. */
  flat(slot, corners, out, colour, { extra, uv, more } = {}) {
    this.skin.face(slot, corners.map(([x, y]) => this.at(x, y, out)), this.n, uv ?? corners.map(([x, y]) => [x + this.first, y]), colour, extra, more)
  }

  rect(slot, x0, x1, y0, y1, out, colour, options) {
    if (x1 - x0 > .001 && y1 - y0 > .001) this.flat(slot, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], out, colour, options)
  }

  /** The four sides between two depths: those of a box that stands out, or of a hole that goes in. */
  sides(slot, x0, x1, y0, y1, near, far, colour, inwards = false) {
    const sign = inwards ? -1 : 1, deep = Math.abs(far - near)
    const t = [this.t[0], this.t[1], 0], side = (p, q, n) => this.skin.face(slot, [this.at(...p, near), this.at(...q, near), this.at(...q, far), this.at(...p, far)], n.map(value => value * sign),
      [[0, 0], [Math.hypot(q[0] - p[0], q[1] - p[1]), 0], [Math.hypot(q[0] - p[0], q[1] - p[1]), deep], [0, deep]], colour)
    side([x0, y0], [x0, y1], t.map(value => -value))
    side([x1, y0], [x1, y1], t)
    side([x0, y0], [x1, y0], [0, 0, -1])
    side([x0, y1], [x1, y1], [0, 0, 1])
  }

  box(slot, x0, x1, y0, y1, back, front, colour) {
    if (x1 - x0 < .002 || y1 - y0 < .002) return
    this.rect(slot, x0, x1, y0, y1, front, colour)
    this.sides(slot, x0, x1, y0, y1, front, back, colour)
  }

  /** A plane with rectangular holes, as few upright strips as possible. low and high may slope along the wall. */
  pierced(low, high, holes, draw) {
    const cuts = [0, this.width]
    for (const { x, hx } of holes) cuts.push(x - hx, x + hx)
    const xs = [...new Set(cuts.map(value => Math.round(clamp(value, 0, this.width) * 1e4) / 1e4))].sort((p, q) => p - q)
    const line = ([p, q], x) => p + (q - p) * x / this.width
    for (let i = 1; i < xs.length; i++) {
      const x0 = xs[i - 1], x1 = xs[i], middle = (x0 + x1) / 2
      if (x1 - x0 < .001) continue
      const inside = holes.filter(({ x, hx }) => Math.abs(middle - x) < hx).sort((p, q) => p.y - q.y)
      let from = [line(low, x0), line(low, x1)]
      for (const { y, hy } of inside) {
        const to = [y - hy, y - hy]
        if (to[0] > from[0] + .001 || to[1] > from[1] + .001) draw([[x0, from[0]], [x1, from[1]], [x1, to[1]], [x0, to[0]]])
        from = [y + hy, y + hy]
      }
      const to = [line(high, x0), line(high, x1)]
      if (to[0] > from[0] + .001 || to[1] > from[1] + .001) draw([[x0, from[0]], [x1, from[1]], [x1, to[1]], [x0, to[0]]])
    }
  }
}

const shade = (colour, by) => colour.map(value => value * by)

function drawWindow(easel, w, brick) {
  const { x, y, hx, hy, depth, casing, colour, sash } = w, [x0, x1, y0, y1] = [x - hx, x + hx, y - hy, y + hy]
  const pane = { extra: w.shop ? 1 : w.stained ? 2 : 0, uv: [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]] }, glass = [Math.round((w.id ?? .5) * 255), byte(hx * 80), byte(hy * 80)]
  if (!easel.detail) return easel.rect('Glass', x0, x1, y0, y1, 0, glass, pane)
  easel.sides('Trim', x0, x1, y0, y1, 0, -depth, colour, true)
  easel.rect('Glass', x0, x1, y0, y1, -depth, glass, pane)
  const back = -depth, bar = (a, b, c, d, out = .032) => easel.box('Trim', a, b, c, d, back, back + out, sash), rim = .044
  bar(x0, x1, y0, y0 + rim)
  bar(x0, x1, y1 - rim, y1)
  bar(x0, x0 + rim, y0 + rim, y1 - rim)
  bar(x1 - rim, x1, y0 + rim, y1 - rim)
  const units = Math.round(w.units), one = 2 * hx / units
  for (let i = 1; i < units; i++) bar(x0 + i * one - .045, x0 + i * one + .045, y0 + rim, y1 - rim, .04)
  if (w.hung) bar(x0 + rim, x1 - rim, y - .022, y + .022, .045)
  for (let i = 0; i < units; i++) for (const [low, high, [across, up]] of w.hung ? [[y0, y, w.lower], [y, y1, w.upper]] : [[y0, y1, w.upper]]) {
    for (let k = 1; k < across; k++) bar(x0 + (i + k / across) * one - .010, x0 + (i + k / across) * one + .010, low + .02, high - .02, .018)
    for (let k = 1; k < up; k++) bar(x0 + i * one + .02, x0 + (i + 1) * one - .02, low + (high - low) * k / up - .010, low + (high - low) * k / up + .010, .016)
  }
  if (casing > 0) {
    const c = casing
    easel.box('Trim', x0 - c, x0, y0, y1, 0, .042, colour)
    easel.box('Trim', x1, x1 + c, y0, y1, 0, .042, colour)
    easel.box('Trim', x0 - c, x1 + c, y1, y1 + c, 0, .042, colour)
    easel.box('Trim', x0 - c - .05, x1 + c + .05, y1 + c, y1 + c + .05, 0, .10, colour)
    easel.box('Trim', x0 - c - .055, x1 + c + .055, y0 - .066, y0, 0, .11, colour)
  }
  const c = casing
  if (w.dress === 'soldier') {
    easel.box('Brick', x0 - .10, x1 + .10, y1 + c + (c ? .05 : 0), y1 + c + .23, 0, .012, shade(brick, .93))
    if (!c) easel.box('Brick', x0 - .10, x1 + .10, y0 - .11, y0, 0, .045, shade(brick, .96))
  } else if (w.dress === 'lintel') {
    easel.box('Stone', x0 - .14, x1 + .14, y1, y1 + .24, 0, .03, [214, 207, 187])
    easel.box('Stone', x0 - .13, x1 + .13, y0 - .11, y0, 0, .09, [214, 207, 187])
  } else if (w.dress === 'sill') easel.box('Stone', x0 - .08, x1 + .08, y0 - .07, y0, 0, .06, [168, 163, 153])
  else if (w.dress === 'surround') {
    easel.box('Stucco', x0 - .13, x0, y0 - .13, y1 + .13, 0, .035, colour)
    easel.box('Stucco', x1, x1 + .13, y0 - .13, y1 + .13, 0, .035, colour)
    easel.box('Stucco', x0, x1, y1, y1 + .13, 0, .035, colour)
    easel.box('Stucco', x0, x1, y0 - .13, y0, 0, .06, colour)
  }
  if (w.shutters) for (const way of [-1, 1]) {
    const leaf = hx * .5, middle = x + way * (hx + c + leaf + .015), low = y0 - .04, high = y1 + .04
    easel.box('Trim', middle - leaf, middle + leaf, low, high, 0, .028, shade(w.shutters, .8))
    // A frame, and slats that lean.
    for (const [p, q, r, s] of [[middle - leaf, middle - leaf + .045, low, high], [middle + leaf - .045, middle + leaf, low, high], [middle - leaf, middle + leaf, low, low + .06], [middle - leaf, middle + leaf, high - .06, high], [middle - leaf, middle + leaf, y - .035, y + .035]]) easel.box('Trim', p, q, r, s, .028, .042, w.shutters)
  }
  if (w.rail) {
    const out = depth > 1 ? -.04 : .10, low = y0, high = Math.min(y1, y0 + 1.02), iron = [38, 40, 42]
    easel.box('Metal', x0, x1, high - .04, high, out - .02, out + .02, iron)
    easel.box('Metal', x0, x1, low + .08, low + .11, out - .015, out + .015, iron)
    const count = Math.min(24, Math.ceil(2 * hx / .13))
    for (let i = 0; i <= count; i++) easel.box('Metal', x0 + 2 * hx * i / count - .008, x0 + 2 * hx * i / count + .008, low + .11, high - .04, out - .008, out + .008, iron)
  }
}

function drawDoor(easel, d) {
  const { x, y, hx, hy, colour, trim } = d, [x0, x1, y0, y1] = [x - hx, x + hx, y - hy, y + hy]
  if (!easel.detail) return easel.rect('Door', x0, x1, y0, y1, 0, colour)
  const depth = d.depth ?? .09, back = -depth, c = d.casing ?? 0, glass = (a, b, e, f, out) => easel.rect('Glass', a, b, e, f, out, [90, byte((b - a) * 40), byte((f - e) * 40)], { extra: 3, uv: [[a - x, e - y], [b - x, e - y], [b - x, f - y], [a - x, f - y]] })
  easel.sides('Trim', x0, x1, y0, y1, 0, back, trim, true)
  if (c) {
    easel.box('Trim', x0 - c, x0, y0, y1 + c, 0, .03, trim)
    easel.box('Trim', x1, x1 + c, y0, y1 + c, 0, .03, trim)
    easel.box('Trim', x0, x1, y1, y1 + c, 0, .03, trim)
    if (d.head) easel.box('Trim', x0 - c - .08, x1 + c + .08, y1 + c, y1 + c + .10, 0, .09, trim)
  }
  // A panel sunk into the door, with a raised field in it.
  const panel = (a, b, e, f) => {
    easel.sides('Door', a, b, e, f, back, back - .014, colour, true)
    easel.rect('Door', a, b, e, f, back - .014, colour)
    if (b - a > .16 && f - e > .16) easel.box('Door', a + .045, b - .045, e + .045, f - .045, back - .014, back - .003, colour)
  }
  if (d.type === 'garage') {
    const rows = 4, tall = 2 * hy / rows, across = d.across, wide = 2 * hx / across
    const holes = []
    for (let row = 0; row < rows; row++) for (let k = 0; k < across; k++) if (!d.flat || d.lights && row === 3) holes.push({ x: x0 + (k + .5) * wide, y: y0 + (row + .5) * tall, hx: wide / 2 - .075, hy: tall / 2 - .085, light: d.lights && row === 3 })
    leaf(easel, 'Door', x0, x1, y0, y1, back, holes, colour)
    for (const h of holes) h.light ? (easel.sides('Door', h.x - h.hx, h.x + h.hx, h.y - h.hy, h.y + h.hy, back, back - .02, colour, true), glass(h.x - h.hx, h.x + h.hx, h.y - h.hy, h.y + h.hy, back - .02)) : panel(h.x - h.hx, h.x + h.hx, h.y - h.hy, h.y + h.hy)
    for (let row = 1; row < rows; row++) easel.box('Trim', x0, x1, y0 + row * tall - .004, y0 + row * tall + .004, back, back + .001, shade(colour, .35))
    return
  }
  if (d.type === 'barn') {
    for (const way of [-1, 1]) {
      const [a, b] = way < 0 ? [x0, x] : [x, x1]
      easel.box('Barn', a + .01, b - .01, y0, y1, 0, .05, colour)
      for (const [p, q, r, s] of [[a, a + .14, y0, y1], [b - .14, b, y0, y1], [a, b, y0, y0 + .14], [a, b, y1 - .14, y1], [a, b, y - .07, y + .07]]) easel.box('Trim', p + .01, q - .01, r, s, .05, .075, trim)
    }
    easel.box('Metal', x - hx * 1.5, x + hx * 1.5, y1 + .03, y1 + .13, 0, .09, [70, 70, 72])
    return
  }
  const half = d.plain ? hx : .46
  if (d.flanked) for (const way of [-1, 1]) {
    const [a, b] = way < 0 ? [x0, x - half] : [x + half, x1]
    leaf(easel, 'Trim', a, b, y0, y1, back + .02, [{ x: (a + b) / 2, y: y + .14, hx: .13, hy: .80 }], trim)
    glass((a + b) / 2 - .13, (a + b) / 2 + .13, y - .66, y + .94, back)
  }
  const E = d.era, holes = d.plain ? [-1, 1].flatMap(way => [[-.5, .42], [.45, .40]].map(([up, tall]) => ({ x: x + way * half * .5, y: y + up * hy, hx: half * .5 - .09, hy: tall * hy })))
    : E === 5 ? [{ x: x + .26, y: y + .05, hx: .07, hy: .74, light: true }]
      : E === 4 ? [-1, 1].flatMap(way => [{ x: x + way * .165, y: y + .66, hx: .145, hy: .20, light: true }, { x: x + way * .165, y: y - .30, hx: .12, hy: .56 }])
        : E === 1 || E === 3 ? [{ x, y: y + .70, hx: .30, hy: .13, light: true }, ...[-1, 1].flatMap(way => [{ x: x + way * .20, y: y - .42, hx: .135, hy: .42 }, { x: x + way * .20, y: y + .30, hx: .135, hy: .17 }])]
          : [-1, 1].flatMap(way => [[-.58, .30], [.16, .32], [.75, .14]].map(([up, tall]) => ({ x: x + way * .20, y: y + up, hx: .135, hy: tall })))
  leaf(easel, 'Door', x - half, x + half, y0, y1, back, holes, colour)
  for (const h of holes) h.light ? (easel.sides('Door', h.x - h.hx, h.x + h.hx, h.y - h.hy, h.y + h.hy, back, back - .02, colour, true), glass(h.x - h.hx, h.x + h.hx, h.y - h.hy, h.y + h.hy, back - .02)) : panel(h.x - h.hx, h.x + h.hx, h.y - h.hy, h.y + h.hy)
  if (!d.plain) {
    easel.box('Metal', x + .36, x + .41, y - .10, y - .02, back, back + .06, [184, 158, 97])
    easel.box('Metal', x - half, x + half, y0, y0 + .03, back, back + .05, [115, 110, 102])
  }
}

/** A board with holes in it, which need not reach the ends of the wall. */
function leaf(easel, slot, x0, x1, y0, y1, out, holes, colour) {
  const part = Object.assign(Object.create(Easel.prototype), easel, { a: easel.at(x0, 0).slice(0, 2).concat(0), width: x1 - x0, first: easel.first + x0 })
  part.pierced([y0, y0], [y1, y1], holes.map(hole => ({ ...hole, x: hole.x - x0 })), corners => part.flat(slot, corners, out, colour))
}

/**
 * The front of a city building stays one flat piece: Facade.hlsl works out its windows. Across a bay is one and up a storey is one, and the
 * ground floor lies from -1 to 0. The numbers fit exactly into floats. First: the bay's width and the storey's height in centimetres, below
 * 1024 each. Second: the kind of front, what side it is, shops, attic, variant, floors.
 */
function drawFront(easel, wall, from, to) {
  const bays = Math.floor(wall.width / 2048), floors = Math.floor(wall.top / 2048), run = wall.width - bays * 2048, tall = wall.top - floors * 2048, step = wall.family >> 4, ground = step ? 2.4 + step * .3 : 0
  const storey = floors ? (tall - ground) / floors : Math.max(tall - ground, 3), bay = run / Math.max(1, bays), first = wall.corners[0].u, { flag } = wall
  const side = run < 1.3 ? 2 : flag & 3, cm = value => clamp(Math.round(value * 100), 0, 1023), up = y => y < ground ? (y - ground) / Math.max(ground, .1) : (y - ground) / storey
  const second = (wall.family & 15) + side * 16 + (flag & 8 ? 64 : 0) + (flag & 4 ? 128 : 0) + (flag >> 4) * 256 + Math.min(floors, 127) * 4096
  // Nothing of the wall shows below the street, so only the ground floor may start lower.
  for (const [p, q] of from < ground && to > ground ? [[from, ground], [ground, to]] : [[from, to]]) {
    easel.flat('Facade', [[0, p], [easel.width, p], [easel.width, q], [0, q]], 0, wall.colour, { extra: byte(wall.seed * 255), more: [cm(bay) + cm(q <= ground ? ground : storey) * 1024, second],
      uv: [[first / bay, up(p)], [(first + easel.width) / bay, up(p)], [(first + easel.width) / bay, q <= ground ? -1e-5 : up(q)], [first / bay, q <= ground ? -1e-5 : up(q)]] })
  }
}

function drawWall(skin, wall, detail) {
  const easel = new Easel(skin, wall, detail), [a, b, c, d] = wall.corners, { kind } = wall
  const low = [a.v, b.v], high = [d.v, c.v], width = easel.width
  let look
  if (kind === 19) return drawFront(easel, wall, low[0], high[0])
  if (detail === BARE) {
    look = kind === 4 || kind === 12 ? otherWall({ ...wall, width: 0 }) : homeWall({ ...wall, flag: wall.flag & 248 | ((wall.flag & 7) === 4 ? 4 : 3), width: 0 })
    look.openings = []
  } else if (kind === 4 || kind === 12) look = otherWall({ ...wall, width })
  else look = homeWall({ ...wall, width: wall.width || width })
  const bottom = Math.max(...low), ceiling = Math.min(...high)
  const holes = look.openings.filter(({ type, x, y, hx, hy }) => x - hx > -.001 && x + hx < width + .001 && (type !== 'window' || y - hy > bottom + .01) && y + hy < ceiling - .01 && y + hy > bottom + .1)
    .map(hole => { const foot = Math.max(hole.y - hole.hy, type(hole) ? bottom : -1e9), top = hole.y + hole.hy; return { ...hole, y: (foot + top) / 2, hy: (top - foot) / 2, trim: look.trim } })
  const skirt = look.skirt && look.skirt.high < ceiling && look.skirt.high > bottom ? look.skirt : undefined, colour = look.colour ?? wall.colour
  const paint = (slot, from, to, colour) => easel.pierced(from, to, holes.filter(({ type }) => type !== 'barn').flatMap(({ x, y, hx, hy }) => {
    const foot = Math.max(y - hy, Math.min(...from)), top = Math.min(y + hy, Math.max(...to))
    return top > foot + .001 ? [{ x, hx, y: (foot + top) / 2, hy: (top - foot) / 2 }] : []
  }), corners => easel.flat(slot, corners, 0, colour))
  if (skirt) {
    paint(skirt.slot, low, [skirt.high, skirt.high], skirt.colour)
    paint(look.slot, [skirt.high, skirt.high], high, colour)
  } else paint(look.slot, low, high, colour)
  for (const hole of holes) hole.type === 'window' ? drawWindow(easel, hole, colour) : drawDoor(easel, hole)
  if (detail <= 0) return
  for (const { x0, x1, y0, y1, out, colour, slot } of look.boards) {
    // Boards stop at the frames of doors and windows.
    let runs = [[x0, x1]]
    for (const { x, y, hx, hy, casing = 0 } of holes) if (y0 < y + hy + casing && y1 > y - hy) runs = runs.flatMap(([p, q]) => [[p, Math.min(q, x - hx - casing)], [Math.max(p, x + hx + casing), q]].filter(([p, q]) => q - p > .02))
    const from = Math.max(y0, bottom), to = Math.min(y1, Math.min(...high))
    if (to > from) for (const [p, q] of runs) easel.box(slot, p, q, from, to, 0, out, colour)
  }
}
const type = hole => hole.type !== 'window'

/** The side of a small stand, a ticket hall or a park kiosk: panels below, glass between posts, and a board that reaches out under the roof. */
function drawStand(skin, corners, n, colour, seed, detail) {
  const [a, b] = corners, easel = new Easel(skin, { corners, n }, detail), wide = easel.width, foot = Math.min(a.v, b.v), top = Math.max(...corners.map(({ v }) => v)), head = Math.min(2.45, top - .5), sill = .78, bays = Math.max(1, Math.round(wide / 1.35)), bay = wide / bays
  const door = wide > 2.4 ? Math.floor(seed * bays) : -1, dark = shade(colour, .8), pale = shade(colour, 1.12)
  for (let i = 0; i < bays; i++) {
    const from = i === door ? .06 : sill
    easel.rect('Trim', i * bay, (i + 1) * bay, foot, from, 0, dark)
    easel.rect('Glass', i * bay, (i + 1) * bay, from, head, 0, [Math.round((seed * 7.3 + i * .37) % 1 * 255), byte(bay * 40), byte((head - from) * 40)], { extra: 1, uv: [[-bay / 2, -(head - from) / 2], [bay / 2, -(head - from) / 2], [bay / 2, (head - from) / 2], [-bay / 2, (head - from) / 2]] })
  }
  easel.rect('Trim', 0, wide, head, top, 0, colour)
  if (detail <= 0) return
  for (let i = 0; i <= bays; i++) easel.box('Trim', Math.max(0, i * bay - .045), Math.min(wide, i * bay + .045), 0, head, 0, .05, colour)
  for (let i = 0; i < bays; i++) if (i !== door) {
    easel.box('Trim', i * bay + .045, (i + 1) * bay - .045, sill - .04, sill + .03, 0, .07, pale)
    easel.box('Trim', i * bay + .14, (i + 1) * bay - .14, .16, sill - .14, 0, .02, colour)
  } else easel.box('Trim', i * bay + bay - .16, i * bay + bay - .12, .85, 1.25, 0, .07, [196, 196, 190])
  easel.box('Trim', 0, wide, head, head + .07, 0, .07, pale)
  easel.box('Trim', -.22, wide + .22, top - .26, top - .08, 0, .22, colour)
  easel.box('Trim', -.27, wide + .27, top - .08, top, 0, .27, pale)
}

function drawGable(skin, { corners, ...one }, detail) {
  const look = gableDress({ ...one, width: corners[0].width, top: corners[0].top }), points = corners.map(({ p }) => p)
  skin.face(look.slot, points, one.n, corners.map(({ u, v }) => [u, v]), one.colour)
  if (detail <= 0) return
  // The first corner tells where the drawing starts.
  const { p, u, v } = corners[0], far = corners.reduce((best, other) => Math.abs(other.u - u) > Math.abs(best.u - u) ? other : best)
  const run = far.u - u || 1, t = [(far.p[0] - p[0]) / run, (far.p[1] - p[1]) / run], size = Math.hypot(...t) || 1
  const easel = new Easel(skin, { n: one.n, corners: [{ p: [p[0] - t[0] / size * u, p[1] - t[1] / size * u, p[2]], u: 0, v }, { p: [p[0] - t[0] / size * (u - 10), p[1] - t[1] / size * (u - 10), p[2]] }] }, true)
  // Nothing hangs above the slope, where a roof rises to one side only.
  const over = at => Math.max(-Infinity, ...corners.map((from, i) => { const to = corners[(i + 1) % corners.length], t = (at - from.u) / (to.u - from.u); return t >= 0 && t <= 1 ? from.v + (to.v - from.v) * t : -Infinity }))
  const fits = ({ x, y }, half, tall) => Math.min(over(x - half), over(x + half)) > y + tall
  if (look.window && fits(look.window, .55, .6)) drawWindow(easel, look.window, one.colour)
  if (look.vent && fits(look.vent, .33, .45)) {
    const { x, y } = look.vent, half = .33, tall = .42
    easel.box('Trim', x - half, x + half, y - tall, y + tall, 0, .025, look.trim)
    for (let i = 0; i < 9; i++) easel.box('Trim', x - half + .07, x + half - .07, y - tall + .08 + i * .075, y - tall + .11 + i * .075, .025, .045, shade(look.trim, .8))
  }
}

const within = (ring, x, y) => ring.reduce((hit, [bx, by], i) => { const [ax, ay] = ring[(i + ring.length - 1) % ring.length]; return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !hit : hit }, false)
/** The rings around a flat cover of triangles, the outer one first, counter-clockwise. Holes run the other way. */
function outlines(list) {
  const name = ([x, y]) => `${Math.round(x * 20)}/${Math.round(y * 20)}`, edges = new Map(), points = new Map(), rings = []
  for (const each of list) for (let i = 2; i < each.length; i++) {
    let [a, b, c] = [each[0], each[i - 1], each[i]]
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [b, c] = [c, b]
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const from = name(p), to = name(q)
      points.set(from, [p[0], p[1]])
      if (from === to || edges.get(to)?.delete(from)) continue
      edges.has(from) ? edges.get(from).add(to) : edges.set(from, new Set([to]))
    }
  }
  for (const [start, next] of edges) while (next.size) {
    const ring = []
    let at = start
    do {
      const [to] = edges.get(at) ?? []
      if (!to) break
      ring.push(points.get(at))
      edges.get(at).delete(to)
      at = to
    } while (at !== start && ring.length < 5000)
    if (at === start && ring.length > 2) rings.push(ring)
  }
  return rings.sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)))
}
/** A place well inside a building, in the photograph of its tile. */
function spotOf({ metres: [ring], centre }, { wide = 1, deep = 1 }) {
  let best = centre, most = 0
  const ys = ring.map(([, y]) => y), low = Math.min(...ys), high = Math.max(...ys)
  for (const share of [.5, .35, .65, .2, .8]) {
    const y = low + (high - low) * share, cuts = ring.flatMap(([ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]; return ay > y === by > y ? [] : [ax + (bx - ax) * (y - ay) / (by - ay)] }).sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2) if (cuts[i] - cuts[i - 1] > most * 1.2) { most = cuts[i] - cuts[i - 1]; best = [(cuts[i] + cuts[i - 1]) / 2, y] }
  }
  return [best[0] / wide + .5, .5 - best[1] / deep]
}
/** What is left of a polygon on one side: where value() is above 0. Its corners are [metres, u, v]. */
function cut(polygon, value) {
  return polygon.flatMap((a, i) => {
    const b = polygon[(i + 1) % polygon.length], x = value(a), y = value(b), t = x / (x - y)
    const middle = x > 0 !== y > 0 ? [[a[0].map((one, k) => one + (b[0][k] - one) * t), a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]] : []
    return x > 0 ? [a, ...middle] : middle
  })
}

/** The roof of a greenhouse, or the pyramid of the Louvre: panes in a pale frame. As one pane of 30 metres it was a window with a brown curtain. */
function glaze(skin, { corners, n }, detail) {
  // Along the roof and up its slope, in metres.
  const level = Math.hypot(n[0], n[1]), along = level > .01 ? [-n[1] / level, n[0] / level, 0] : [1, 0, 0], up = [n[1] * along[2] - n[2] * along[1], n[2] * along[0] - n[0] * along[2], n[0] * along[1] - n[1] * along[0]]
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], from = corners[0].p, whole = corners.map(({ p }) => { const way = p.map((one, k) => one - from[k]); return [p, dot(way, along), dot(way, up)] })
  const [west, east, low, high] = [1, 2].flatMap(k => [Math.min(...whole.map(one => one[k])), Math.max(...whole.map(one => one[k]))])
  const step = clamp(Math.sqrt((east - west) * (high - low) / (detail === BARE ? 30 : 260)), 1.9, 6), frame = detail === BARE ? 0 : .05
  if (frame) skin.face('Metal', whole.map(([p]) => p), n, whole.map(([, u, v]) => [u, v]), [176, 182, 184])
  for (let j = 0; j * step < high - low; j++) for (let i = 0; i * step < east - west; i++) {
    const u = west + (i + .5) * step, v = low + (j + .5) * step, half = step / 2 - frame
    let pane = cut(cut(whole, one => half + one[1] - u), one => half - one[1] + u)
    pane = cut(cut(pane, one => half + one[2] - v), one => half - one[2] + v)
    // The first number picks the room behind it: here only the gray ones.
    if (pane.length > 2) skin.face('Glass', pane.map(([p]) => p.map((one, k) => one + n[k] * (frame ? .03 : 0))), n, pane.map(one => [one[1] - u, one[2] - v]), [5 + (i * 7 + j * 13) % 5 * 50, byte(half * 80), byte(half * 80)], 1)
  }
}

const ROOFS = { 20: 'RoofShingle', 21: 'RoofTile', 22: 'RoofMetal', 23: 'RoofFlat' }

/** One piece of street, sidewalk, drive or path, with the numbers that Paving.hlsl unpacks. */
function pave(paving, { corners, kind, flag, family, seed, colour }) {
  const points = corners.map(({ p }) => p), [one] = corners, up = [0, 0, 1], st = corners.map(({ u, v }) => [u, v])
  if (kind === 37) {
    const cross = clamp(Math.round(one.width * 100), 0, 1023) + clamp(one.sink, 0, 15) * 1024 + (flag & 127) * 16384, along = clamp(Math.round(one.top * 10), 0, 32767) + (family & 127) * 32768
    paving.face('Paving', points, up, st, [seed * 255, 0, 0], 37, [cross, along])
  } else if (kind === 38) {
    // Slabs lie along the street, and run on from piece to piece and around corners.
    const angle = seed * Math.PI / 2, c = Math.cos(angle), s = Math.sin(angle)
    paving.face('Paving', points, up, points.map(([x, y]) => [x * c + y * s, y * c - x * s]), colour, 200 + (family & 31), corners.map(({ u, width }) => [u, width]))
  } else paving.face('Paving', points, up, kind === 39 ? points.map(([x, y]) => [x, y]) : st, colour, kind, [one.width, seed])
}

/** Ties and rails on a railway deck, which is given as left and right at its beginning, then right and left at its end, with metres beside the track and along it. */
function layTrack(skin, [left, right, , end]) {
  const wide = left.u - right.u, long = end.v - left.v
  if (!(Math.abs(wide) > 1 && long > .1)) return
  const at = (u, v, up) => { const s = (left.u - u) / wide, t = (v - left.v) / long; return left.p.map((value, i) => value + (right.p[i] - value) * s + (end.p[i] - value) * t + (i === 2 ? up : 0)) }
  const out = [left.p[0] - right.p[0], left.p[1] - right.p[1]].map(value => value / wide), flat = points => points.map(([x, y]) => [x, y])
  const strip = (slot, u0, u1, v0, v1, up, colour) => { const points = [at(u1, v0, up), at(u0, v0, up), at(u0, v1, up), at(u1, v1, up)]; skin.face(slot, points, [0, 0, 1], flat(points), colour) }
  for (let k = Math.ceil(left.v / .7); k * .7 + .24 < end.v; k++) strip('Trim', -1.25, 1.25, k * .7, k * .7 + .24, .07, k % 5 ? [58, 50, 43] : [74, 65, 56])
  for (const middle of [-.72, .72]) {
    strip('Metal', middle - .045, middle + .045, left.v, end.v, .2, [172, 168, 162])
    for (const side of [-1, 1]) { const u = middle + side * .045, points = [at(u, left.v, 0), at(u, end.v, 0), at(u, end.v, .2), at(u, left.v, .2)]; skin.face('Metal', points, [out[0] * side, out[1] * side, 0], points.map(([x, y, z]) => [x + y, z]), [112, 78, 56]) }
  }
}

/** Whether a face is wider than any board or gutter. */
function broad(corners) {
  const at = corners.map(({ p }) => p), [a] = at
  let long = 0
  const twice = [0, 0, 0]
  at.forEach((b, i) => {
    const c = at[(i + 1) % at.length], u = b.map((value, k) => value - a[k]), v = c.map((value, k) => value - a[k])
    long = Math.max(long, Math.hypot(...c.map((value, k) => value - b[k])))
    for (let k = 0; k < 3; k++) twice[k] += u[(k + 1) % 3] * v[(k + 2) % 3] - u[(k + 2) % 3] * v[(k + 1) % 3]
  })
  return Math.hypot(...twice) / 2 > long * .9
}

/** Everything of a building that shows from outside. detail: BARE, FLAT or FULL. wires: takes the lines that hang over streets, two ends each. */
export function skinOf(mesh, range, detail, wires) {
  const skin = new Skin(), paving = new Skin(), { walls: asMapped, faces } = strokes(mesh, range, detail > 0), walls = apart(asMapped).map(wall => stepped(wall, range.building))
  for (const wall of walls) drawWall(skin, wall, detail)
  const { building } = range, front = walls.find(({ kind }) => kind === 19), family = front ? front.family & 15 : -1, cover = building && coverByte(building, family), standing = new Map(), levels = new Map()
  let spot
  for (const face of faces) {
    const { corners, kind, flag, n, colour } = face
    if (kind === BANK) {
      const points = corners.map(({ p }) => p), wide = mesh.wide || 1, deep = mesh.deep || 1
      paving.face('Ground', points, n, points.map(([x, y]) => [x / wide + .5, .5 - y / deep]), colour)
      continue
    }
    if (kind >= 30) {
      pave(paving, face)
      continue
    }
    // The deck of a railway above the street, which goes on below as all else does. Without rails it looks like a long roof from the air.
    if (kind === 6 && face.family === 4 && !building && corners.length === 4 && n[2] > .9) layTrack(skin, corners)
    if (kind === 7) {
      drawSign(skin, face, mesh.names)
      continue
    }
    if ([1, 2, 3, 5].includes(kind) && Math.abs(n[2]) < .02 && face.box === undefined) {
      drawGable(skin, face, detail)
      continue
    }
    // Boards and gutters are too thin to show from afar. What has no walls, such as an iron tower, is made of nothing else.
    // But domes are made of it, too: without them the lantern of St. Peter's hung in the sky over a stump.
    if (detail === BARE && !kind && face.box === undefined && walls.length && !building?.crowned && !broad(corners)) continue
    const far = wires && corners.length === 3 && corners.findIndex(({ p }, i) => p.every((value, k) => value === corners[(i + 1) % 3].p[k]))
    if (far !== false && far !== undefined && far >= 0) {
      // A line is given as strips of no width, more than once.
      const [one, two] = [corners[far].p, corners[(far + 2) % 3].p], line = one[0] < two[0] || one[0] === two[0] && one[1] < two[1] ? [...one, ...two] : [...two, ...one]
      let known = false
      for (let back = 6; back <= 48 && !known && back <= wires.length; back += 6) known = line.every((value, i) => value === wires[wires.length - back + i])
      if (!known) wires.push(...line)
      continue
    }
    if (kind === 23 && face.box === undefined && building) {
      // Flat roofs wear their aerial photo, so they carry their place in it.
      const points = corners.map(({ p }) => p), wide = mesh.wide || 1, deep = mesh.deep || 1
      skin.face('RoofFlat', points, n, points.map(([x, y]) => [x, y]), front ? cover.colour : colour, cover.extra, points.map(([x, y]) => [x / wide + .5, .5 - y / deep]))
      if (n[2] > .9) { const z = Math.round(points[0][2] * 10); levels.has(z) ? levels.get(z).push(points) : levels.set(z, [points]) }
      continue
    }
    if (face.box !== undefined && building) for (const { p: [x, y, z] } of corners) {
      const known = standing.get(face.box) ?? [Infinity, Infinity, -Infinity, -Infinity, -Infinity]
      standing.set(face.box, [Math.min(known[0], x), Math.min(known[1], y), Math.max(known[2], x), Math.max(known[3], y), Math.max(known[4], z)])
    }
    if (kind === 24) {
      glaze(skin, face, detail)
      continue
    }
    const use = flag & 15, slot = ROOFS[kind] ?? ([1, 5].includes(kind) ? 'Siding' : kind === 2 || kind === 0 && use === 6 ? 'Brick' : kind === 0 && use === 7 || kind === 12 || kind === 17 ? 'Stone' : kind === 0 && use === 8 ? 'Soil' : kind === 0 ? 'Trim'
      : kind === 14 ? 'Glass' : kind === 10 ? 'Metal' : kind === 3 ? 'Stucco' : 'Concrete')
    // Without its photograph the browser game lifts shingles by the same share.
    const measured = building?.roofTone && (kind === 20 || kind === 21), paint = kind === 20 && !measured ? shade(colour, 1.3) : colour
    if (kind === 15 && building && detail > BARE && corners.length === 4 && Math.abs(n[2]) < .02) {
      const [low, high] = [Math.min, Math.max].map(pick => pick(...corners.map(({ v }) => v))), [a, b] = corners
      if (low < .3 && high > 2.6 && high < 7 && Math.abs(a.p[2] - b.p[2]) < .01 && Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > .9) {
        drawStand(skin, corners, n, colour, Math.abs(Math.sin(a.p[0] * 3.7 + a.p[1] * 9.1) * 437.5) % 1, detail)
        continue
      }
    }
    // Panels are given in the order of their corners, whichever way they face.
    const points = corners.map(({ p }) => p), uvs = corners.map(({ p, u, v }) => u || v ? [u, v] : [p[0] + p[1], p[2]])
    // Shingles and tiles take the colour of this roof from the photo, which keeps it as one patch under the house, unless it was measured, see src/facts/roof-colours.js.
    skin.face(slot, points, n, uvs, paint, measured ? 255 : 0, building && (kind === 20 || kind === 21) ? spot ??= spotOf(building, mesh) : undefined)
    if (detail < FULL || face.box !== undefined) continue
    // The boards under an eave, and the backs of gutters and trim, which are single sheets.
    if (kind >= 20 && kind <= 22 && n[2] > .1 && n[2] < .999 && !face.small) skin.face('Trim', points.map(([x, y, z]) => [x, y, z - .16]), n.map(value => -value), uvs, [218, 215, 205])
    else if (!kind) skin.face(slot, points, n.map(value => -value), uvs, shade(paint, .9))
  }
  if (building && !building.gable) {
    // A tower may stand on a wider foot of its own, so every height has its own outline.
    const wall = (front ?? walls[0])?.colour ?? [150, 146, 138], parts = mesh.parts?.get(building.parent), decks = [...levels].map(([z, list]) => ({ z: z / 10, rings: outlines(list) })).filter(({ rings }) => rings.length)
    for (const { z, rings } of decks) {
      const rim = walls.reduce((high, { corners }) => corners[2].p[2] > z + .05 && corners[2].p[2] < z + 1.6 ? Math.max(high, corners[2].p[2]) : high, z)
      const above = [...decks.filter(other => other.z > z + 1).flatMap(({ rings }) => rings), ...(parts ?? []).filter(other => other !== building && other.roof > z + 1).map(({ metres }) => metres[0])]
      if (detail > BARE && rim > z) parapet(skin, rings, z, rim, detail > 0 ? .3 : .05, shade(wall, .8))
      if (detail > BARE || building.height > 12) furnish(skin, building, { rings, top: z, tall: z - building.floor, family, wall, covered: (x, y) => above.some(ring => within(ring, x, y)), level: detail + 1,
        standing: [...standing.values()].filter(one => one[4] > z + .3).map(([a, b, c, d]) => [(a + c) / 2, (b + d) / 2, Math.hypot(c - a, d - b) / 2]) })
    }
  }
  return { ...skin.finish(), paving: paving.finish() }
}
