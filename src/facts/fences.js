// Fences, as the laser scan shows them: a row of points as straight as a string, from the knee to a little over a head high, with bare lawn on both sides.
// No photograph shows them as well, and the scan is there for the whole country.
import { Bins } from '../lidar/fit.js'

// Metres above the ground between which a fence is looked for, and above which something hides it.
// Nobody fences a yard with less.
const LOWEST = 1
const LOW = .5, HIGH = 2.3, OVER = 3.2
// How near a wall of a house nothing is believed: rails of decks, bushes and eaves.
const WALL = .9
// A fence goes on over a gate or behind a bush: so far at most, and as far to a corner with another or to a house.
const GATE = 5.5, CORNER = 5
// First those one sees clearly, then those of wire: how far around a point its neighbours are looked at, how far apart two may stand, the shortest, points for each metre, how far beside its line one may lie.
const PASSES = [{ around: 2.4, gap: 2.8, short: 4, dense: .7, off: .3 }, { around: 4.5, gap: 5.2, short: 11, dense: .28, off: .2 }]

const insideOf = (ring, x, y) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > y !== ring[j][1] > y && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit; return hit }
const toEdge = ([ax, ay], [bx, by], x, y) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y) }
/** How far a spot lies from the walls of a house, 0 inside. */
const toHouse = (ring, x, y) => insideOf(ring, x, y) ? 0 : ring.reduce((least, a, i) => Math.min(least, toEdge(a, ring[(i + 1) % ring.length], x, y)), Infinity)

/** The line through points: their middle, its direction, and how far they stray from it. */
function through(list, x, y) {
  let mx = 0, my = 0, xx = 0, xy = 0, yy = 0
  for (const k of list) { mx += x[k]; my += y[k] }
  mx /= list.length; my /= list.length
  for (const k of list) { const p = x[k] - mx, q = y[k] - my; xx += p * p; xy += p * q; yy += q * q }
  const angle = Math.atan2(2 * xy, xx - yy) / 2, half = Math.hypot(xx - yy, 2 * xy) / 2, mean = (xx + yy) / 2
  return { mx, my, dx: Math.cos(angle), dy: Math.sin(angle), long: Math.sqrt((mean + half) / list.length), off: Math.sqrt(Math.max(0, mean - half) / list.length) }
}

/**
 * points: { east, north } in metres, above: how high each lies over the ground. homes: outlines of the buildings there. reach: how far from the middle to look.
 * Returns [{ a, b, tall, dense }]: both ends, the height of its top, and how many points each metre of it has: many on boards, few on wire.
 */
export function fencesIn({ east, north, kind }, above, homes, reach) {
  const chosen = [], high = []
  for (let i = 0; i < above.length; i++) {
    if (Math.abs(east[i]) > reach || Math.abs(north[i]) > reach) continue
    if (above[i] > OVER) high.push(i)
    else if (above[i] >= LOW && above[i] <= HIGH && kind?.[i] !== 2) chosen.push(i)
  }
  const pick = list => ({ east: Float64Array.from(list, i => east[i]), north: Float64Array.from(list, i => north[i]), above: Float64Array.from(list, i => above[i]) })
  const some = pick(chosen), tops = pick(high), near = new Bins(some, some.above, 4), crowns = new Bins(tops, tops.above, 4), { east: x, north: y, above: z } = some, count = x.length
  const walls = new Bins({ east: homes.map(ring => ring[0][0]), north: homes.map(ring => ring[0][1]) }, homes, 40), state = new Uint8Array(count)
  const boxes = homes.map(ring => ring.reduce(([a, b, c, d], [p, q]) => [Math.min(a, p), Math.min(b, q), Math.max(c, p), Math.max(d, q)], [Infinity, Infinity, -Infinity, -Infinity]))
  const around = (bins, k, far) => bins.select(x[k] - far, y[k] - far, x[k] + far, y[k] + far, j => j)
  for (let k = 0; k < count; k++) {
    if (around(crowns, k, .9).length > 1) { state[k] = 2; continue }
    for (const j of walls.select(x[k] - 70, y[k] - 70, x[k] + 70, y[k] + 70, i => i)) {
      const [a, b, c, d] = boxes[j]
      if (x[k] > a - WALL && x[k] < c + WALL && y[k] > b - WALL && y[k] < d + WALL && toHouse(homes[j], x[k], y[k]) < WALL) { state[k] = 2; break }
    }
  }
  const found = []
  for (const { around: far, gap, short, dense, off } of PASSES) {
    const seeds = []
    for (let k = 0; k < count; k++) {
      if (state[k]) continue
      const list = around(near, k, far).filter(j => !state[j] && Math.hypot(x[j] - x[k], y[j] - y[k]) < far)
      if (list.length < 4) continue
      const line = through(list, x, y)
      if (line.off < off * .8 && line.long > far * .3) seeds.push([line.off / line.long, k, line])
    }
    seeds.sort((a, b) => a[0] - b[0])
    for (const [, seed, first] of seeds) {
      if (state[seed]) continue
      let line = first, members = []
      // Along the line both ways, as long as the next point comes soon. What it gathers makes the line surer.
      for (let turn = 0; turn < 4; turn++) {
        const at = (x[seed] - line.mx) * line.dx + (y[seed] - line.my) * line.dy, px = line.mx + line.dx * at, py = line.my + line.dy * at, gathered = []
        for (const way of [1, -1]) {
          let end = 0
          for (;;) {
            const cx = px + line.dx * way * (end + gap / 2), cy = py + line.dy * way * (end + gap / 2)
            let next = -1
            for (const j of near.select(cx - gap * .6, cy - gap * .6, cx + gap * .6, cy + gap * .6, i => i)) {
              if (state[j]) continue
              const u = ((x[j] - px) * line.dx + (y[j] - py) * line.dy) * way, v = Math.abs((y[j] - py) * line.dx - (x[j] - px) * line.dy)
              if (u > end && u <= end + gap && v < off) { gathered.push(j); next = Math.max(next, u) }
            }
            if (next < 0) break
            end = next
          }
        }
        gathered.push(seed)
        if (gathered.length <= members.length && turn) break
        members = gathered
        if (members.length < 4) break
        line = through(members, x, y)
      }
      members = [...new Set(members)]
      if (members.length < 5) continue
      const along = members.map(j => (x[j] - line.mx) * line.dx + (y[j] - line.my) * line.dy).sort((a, b) => a - b), from = along[0], to = along.at(-1), long = to - from
      if (long < short || members.length / long < dense) continue
      const tops = members.map(j => z[j]).sort((a, b) => a - b), part = share => tops[Math.floor((tops.length - 1) * share)]
      // Bushes, cars and steps are as full beside the line as on it.
      let beside = 0
      const half = long / 2 + 1, cx = line.mx + line.dx * (from + to) / 2, cy = line.my + line.dy * (from + to) / 2
      for (const j of near.select(cx - half, cy - half, cx + half, cy + half, i => i)) {
        const u = (x[j] - cx) * line.dx + (y[j] - cy) * line.dy, v = Math.abs((y[j] - cy) * line.dx - (x[j] - cx) * line.dy)
        if (Math.abs(u) < long / 2 && v > off * 1.6 && v < 1.7) beside++
      }
      // Boards are hit from top to bottom, but their top is level.
      if (beside > members.length * .5 || part(.9) - part(.55) > .35) continue
      for (const j of members) state[j] = 1
      found.push({ a: [line.mx + line.dx * from, line.my + line.dy * from], b: [line.mx + line.dx * to, line.my + line.dy * to], tall: part(.85), dense: members.length / long, solid: members.filter(j => z[j] < part(.85) - .4).length / members.length, count: members.length })
    }
  }
  return joined(found, homes).filter(one => one.tall > LOWEST && !isHedge(one, near, some))
}

const longOf = ({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1])
/** Where a line, longer than it is, meets another: how far along each of them, in metres from its first end. */
function crossing(one, two) {
  const l = longOf(one), m = longOf(two), dx = (one.b[0] - one.a[0]) / l, dy = (one.b[1] - one.a[1]) / l, ex = (two.b[0] - two.a[0]) / m, ey = (two.b[1] - two.a[1]) / m, turn = dx * ey - dy * ex
  if (Math.abs(turn) < .35) return undefined
  const x = two.a[0] - one.a[0], y = two.a[1] - one.a[1]
  return [(x * ey - y * ex) / turn, (x * dy - y * dx) / turn, l, m]
}

/** Pieces of one fence become one, and their ends go on to the corner where they meet another, or to the wall of a house. */
function joined(list, homes) {
  const all = list.sort((one, two) => two.count - one.count)
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const one = all[i], two = all[j], l = longOf(one), dx = (one.b[0] - one.a[0]) / l, dy = (one.b[1] - one.a[1]) / l
    const along = [two.a, two.b].map(([x, y]) => (x - one.a[0]) * dx + (y - one.a[1]) * dy), across = [two.a, two.b].map(([x, y]) => (y - one.a[1]) * dx - (x - one.a[0]) * dy), low = Math.min(...along), high = Math.max(...along)
    // What lies beside a longer one is its foot, or a bed along it.
    if (Math.max(...across.map(Math.abs)) < 1.1 && low > -1 && high < l + 1) { all.splice(j--, 1); continue }
    if (Math.max(...across.map(Math.abs)) > .7 || Math.abs(across[0] - across[1]) > .12 * (high - low) + .15 || low > l + GATE || high < -GATE || Math.abs(one.tall - two.tall) > .45) continue
    const from = Math.min(0, low), to = Math.max(l, high), count = one.count + two.count, share = value => (one[value] * one.count + two[value] * two.count) / count, far = low < 0 ? [low === along[0] ? two.a : two.b, one.b] : [one.a, high === along[0] ? two.a : two.b]
    Object.assign(one, { a: far[0], b: far[1], tall: share('tall'), solid: share('solid'), dense: count / (to - from), count })
    all.splice(j, 1)
    j = i
  }
  toCorners(all, homes)
  // A short piece that meets nothing is a bench, a rail or the side of a shed.
  const kept = all.filter(one => longOf(one) > (one.met ? 3 : 7))
  // What meets was put up by the same people, so it gets the same number.
  for (const one of kept) one.seed ??= spread(one, kept, Math.abs(Math.sin(one.a[0] * 12.9898 + one.a[1] * 78.233) * 43758.5453) % 1)
  return kept
}

/** Fences, { a, b }, go on to the corner where they meet another, or to the wall of a house. `met` tells how many of the two ends do. */
export function toCorners(all, homes = []) {
  for (const one of all) for (const end of ['a', 'b']) {
    let best, least = CORNER
    for (const two of all) {
      const met = two !== one && crossing(one, two)
      if (!met) continue
      const [s, t, l, m] = met, past = end === 'a' ? -s : s - l, beyond = Math.max(-t, t - m, 0)
      if (past < -1.2 || past > least || beyond > CORNER) continue
      least = past
      best = [one.a[0] + (one.b[0] - one.a[0]) * s / l, one.a[1] + (one.b[1] - one.a[1]) * s / l]
    }
    if (!best) {
      // On to the house, if it lies straight ahead.
      const l = longOf(one), other = end === 'a' ? one.b : one.a, [x, y] = one[end], dx = (x - other[0]) / l, dy = (y - other[1]) / l
      for (let far = .2; far <= CORNER && !best; far += .2) if (homes.some(ring => Math.abs(ring[0][0] - x) < 60 && Math.abs(ring[0][1] - y) < 60 && insideOf(ring, x + dx * far, y + dy * far))) best = [x + dx * far, y + dy * far]
    }
    if (best) one.ends = { ...one.ends, [end]: best }
  }
  for (const one of all) { Object.assign(one, one.ends); one.met = Object.keys(one.ends ?? {}).length; delete one.ends }
  return all
}

/** Boards and wire stand in one line, leaves to both sides of it. */
function isHedge({ a, b, tall }, bins, { east, north, above }) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / long, dy = (b[1] - a[1]) / long, off = []
  for (const k of bins.select(Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1, j => j)) {
    const u = (east[k] - a[0]) * dx + (north[k] - a[1]) * dy, v = (north[k] - a[1]) * dx - (east[k] - a[0]) * dy
    if (u > .5 && u < long - .5 && Math.abs(v) < 1 && above[k] < tall + .3) off.push(v)
  }
  if (off.length < 8) return false
  off.sort((p, q) => p - q)
  const middle = off[off.length >> 1], away = off.map(v => Math.abs(v - middle)).sort((p, q) => p - q)
  return away[away.length >> 1] > .235 || away[Math.floor(away.length * .8)] > .42 && tall < 1.5
}

function spread(first, all, seed) {
  const open = [first]
  first.seed = seed
  for (const one of open) for (const two of all) {
    if (two.seed !== undefined || ![one.a, one.b].some(([x, y]) => toEdge(two.a, two.b, x, y) < .6) && ![two.a, two.b].some(([x, y]) => toEdge(one.a, one.b, x, y) < .6)) continue
    two.seed = seed
    open.push(two)
  }
  return seed
}

/** Numbers of each fence in a list: where it begins and ends, its height, which share of its points lies below the top, points a metre, and a number that those who meet have in common. */
export const NUMBERS = 8
export const fenceRow = ({ a, b, tall, solid, dense, seed }) => [...a, ...b, tall, solid, dense, seed]

/** What is new of `more`, beside `known`: both lists of fences in metres. A second scan, from a few streets further, sees most of them again. */
export const unknownFences = (known, more) => more.filter(two => !known.some(one => { const x = (two.a[0] + two.b[0]) / 2, y = (two.a[1] + two.b[1]) / 2; return toEdge(one.a, one.b, x, y) < 1.6 || toEdge(two.a, two.b, (one.a[0] + one.b[0]) / 2, (one.a[1] + one.b[1]) / 2) < 1.6 }))

// Spots of the photograph to a side of its map, a little under half a metre each, a little over two metres for both sides of a line, and how much lighter a white fence is than its lawn.
const SIDE = 2048, WHITE = 30, LIGHT = 150, LAYER = SIDE * SIDE / 8
// How much a line differs from both its sides at least: fences, their shadows, and the strip that no mower reaches.
const LINE = .1
/** Where the photograph { size, rgb } has thin lines, or a piece of it of `size` whose corner lies at left, top of `whole` pixels: one bit for every spot of a map of SIDE times SIDE, in three layers: white ones, dark ones, light ones. */
export function whiteLines({ size, rgb, whole = size, left = 0, top = 0 }) {
  const bits = new Uint8Array(LAYER * 3), step = whole / SIDE, far = Math.round(whole / SIDE * 1.5), row = size * 3, tone = new Uint8Array(size * size), ways = [far, far * size, far * (size + 1), far * (size - 1)]
  for (let i = 0, k = 0; k < tone.length; k++, i += 3) tone[k] = (rgb[i] * 77 + rgb[i + 1] * 151 + rgb[i + 2] * 28) >> 8
  for (let y = far; y < size - far; y++) for (let x = far + (y & 1); x < size - far; x += 2) {
    const k = y * size + x, own = tone[k], least = (own + 20) * LINE, at = Math.floor((y + top) / step) * SIDE + Math.floor((x + left) / step)
    for (const way of ways) {
      const one = tone[k + way] - own, two = tone[k - way] - own
      if (one > least && two > least) { bits[LAYER + (at >> 3)] |= 1 << (at & 7); break }
      if (-one > least && -two > least) { bits[LAYER * 2 + (at >> 3)] |= 1 << (at & 7); break }
    }
  }
  for (let y = far; y < size - far; y++) for (let x = far; x < size - far; x++) {
    const i = (y * size + x) * 3, r = rgb[i], g = rgb[i + 1], b = rgb[i + 2]
    if (g < LIGHT || Math.max(r, g, b) - Math.min(r, g, b) > 42) continue
    const darker = at => g - rgb[i + 1 + at] > WHITE
    if (!(darker(far * 3) && darker(-far * 3) || darker(far * row) && darker(-far * row) || darker(far * (row + 3)) && darker(-far * (row + 3)) || darker(far * (row - 3)) && darker(-far * (row - 3)))) continue
    const at = Math.floor((y + top) / step) * SIDE + Math.floor((x + left) / step)
    bits[at >> 3] |= 1 << (at & 7)
  }
  return bits
}

// A fence of the scan that lies on a line of the photograph goes on as far as the line does: at most so far, as long as so much of the next metres shows it.
const FARTHEST = 40, AHEAD = 4, SHOWS = .8, TRUST = .6
/**
 * Where a fence really ends, { a, b }, and whether the photograph shows it at all, `seen`: wire hardly shows in the scan, and its line in the lawn does in the photograph.
 * Ends in metres east and north of the middle of a tile that is wide by deep. stop(x, y): whether something stands there that a fence ends at.
 */
export function goesOn({ a, b }, bits, wide, deep, stop) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / long, dy = (b[1] - a[1]) / long
  // The share of a stretch of the line from `from` to `to` metres after a, `off` beside it.
  const shown = (layer, off, from, to) => {
    const many = Math.max(1, Math.round((to - from) / .4))
    let hit = 0
    for (let k = 0; k < many; k++) {
      const s = from + (to - from) * (k + .5) / many, x = Math.floor(((a[0] + dx * s - dy * off) / wide + .5) * SIDE), y = Math.floor((.5 - (a[1] + dy * s + dx * off) / deep) * SIDE), at = y * SIDE + x
      if (x >= 0 && y >= 0 && x < SIDE && y < SIDE && bits[LAYER * layer + (at >> 3)] >> (at & 7) & 1) hit++
    }
    return hit / many
  }
  let best = TRUST, layer = 0, off = 0
  for (const one of [1, 2]) for (const beside of [0, .4, -.4, .8, -.8, 1.2, -1.2, 1.6, -1.6, 2, -2]) { const share = shown(one, beside, 0, long); if (share > best) { best = share; layer = one; off = beside } }
  if (!layer) return { a, b, longer: 0, seen: false }
  const spot = s => [a[0] + dx * s, a[1] + dy * s], follow = way => {
    const from = way > 0 ? long : 0
    const ahead = (far, more) => shown(layer, off, Math.min(from + way * far, from + way * (far + more)), Math.max(from + way * far, from + way * (far + more)))
    // It ends at a corner already.
    if (stop(...spot(from))) return 0
    for (let far = 0; far < FARTHEST; far++) {
      if (ahead(far, AHEAD) < SHOWS) { const rest = far && [3, 2, 1].find(more => ahead(far, more) > .9); return far + (rest || 0) }
      if (stop(...spot(from + way * (far + 1)))) return far + 1
    }
    return FARTHEST
  }
  const before = follow(-1), after = follow(1)
  return { a: spot(-before), b: spot(long + after), longer: before + after, seen: true }
}

/** Whether it is of wire: low, and hardly in the way of the light of the scanner. */
export const isWire = ({ tall, solid, dense }) => tall < 1.45 && !(solid > .12 || dense > 1.3)

/** Which share of a fence lies on such lines. Both ends from 0 to 1 across and down the tile. Scan and photograph are up to two metres apart. */
export function whiteShare(bits, [u0, v0], [u1, v1]) {
  const long = Math.hypot(u1 - u0, v1 - v0) * SIDE, many = Math.max(2, Math.round(long)), nx = -(v1 - v0) * SIDE / long, ny = (u1 - u0) * SIDE / long
  let best = 0
  for (let off = -2; off <= 2; off++) {
    let hit = 0
    for (let k = 0; k < many; k++) {
      const t = (k + .5) / many, x = Math.floor((u0 + (u1 - u0) * t) * SIDE + nx * off), y = Math.floor((v0 + (v1 - v0) * t) * SIDE + ny * off), at = y * SIDE + x
      if (x >= 0 && y >= 0 && x < SIDE && y < SIDE && bits[at >> 3] >> (at & 7) & 1) hit++
    }
    best = Math.max(best, hit / many)
  }
  return best
}
