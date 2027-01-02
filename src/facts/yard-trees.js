// The trees and bushes of yards as the laser scan shows them: where each stands, how high it is, how wide and of
// what shape. A photograph shows a green spot; whoever lives there knows the tall one beside the drive.
import { KIND, SPECIES } from '../plants/species.js'
import { inside } from './unmapped.js'

const CELL = .5, LOW = .55, HIGH = 45
// So much of the land around a tree lies under leaves in a wood.
const WOOD = .62, AROUND = 14
// From this share of the lower top on, a dip lies within one crown.
const DIP = .8

const toLine = ([ax, ay], [bx, by], x, y) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y) }

/**
 * points: { east, north, kind }, above: their heights over the ground, rings: outlines of everything with a roof, fences: [{ a, b }], all in metres of the scan.
 * Returns [{ x, y, tall, wide: its radius, cone: how pointed, 0 to 1, base: where its leaves begin, wood }].
 */
export function treesIn({ east, north, kind }, above, rings, fences, reach) {
  const side = Math.ceil(reach * 2 / CELL), count = side * side, top = new Float32Array(count), low = new Float32Array(count).fill(99), hits = new Uint16Array(count), roofed = new Uint8Array(count)
  const spot = value => Math.floor((value + reach) / CELL)
  for (const ring of rings) {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y), x0 = Math.max(0, spot(Math.min(...xs) - 1)), x1 = Math.min(side - 1, spot(Math.max(...xs) + 1)), y0 = Math.max(0, spot(Math.min(...ys) - 1)), y1 = Math.min(side - 1, spot(Math.max(...ys) + 1))
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const x = (i + .5) * CELL - reach, y = (j + .5) * CELL - reach
      if (inside(ring, x, y) || ring.some((point, k) => toLine(point, ring[(k + 1) % ring.length], x, y) < .55)) roofed[j * side + i] = 1
    }
  }
  for (const { a, b } of fences) for (let s = 0, long = Math.hypot(b[0] - a[0], b[1] - a[1]); s <= long; s += CELL / 2) for (const off of [-.3, 0, .3]) {
    const i = spot(a[0] + (b[0] - a[0]) * s / long - (b[1] - a[1]) / long * off), j = spot(a[1] + (b[1] - a[1]) * s / long + (b[0] - a[0]) / long * off)
    if (i >= 0 && j >= 0 && i < side && j < side) roofed[j * side + i] = Math.max(roofed[j * side + i], 2)
  }
  for (let n = 0; n < above.length; n++) {
    const z = above[n]
    if (!(z >= LOW && z < HIGH) || kind[n] === 2 || kind[n] === 6) continue
    const i = spot(east[n]), j = spot(north[n])
    if (i < 0 || j < 0 || i >= side || j >= side) continue
    const at = j * side + i
    // Branches over a roof belong to the tree, the roof doesn't, and a fence ends where a tree begins.
    if (roofed[at] === 1 || roofed[at] === 2 && z < 2.3) continue
    hits[at]++
    if (z > top[at]) top[at] = z
    if (z < low[at]) low[at] = z
  }
  // Holes between the points close, and wires go: nothing beside them is as high.
  const solid = new Float32Array(count)
  for (let j = 1; j < side - 1; j++) for (let i = 1; i < side - 1; i++) {
    const at = j * side + i
    let high = 0, many = 0
    for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const z = top[at + v * side + u]; if (z) { many++; if (z > high) high = z } }
    if (many >= 3 && (top[at] || many > 3)) solid[at] = top[at] || high * .9
  }
  const smooth = new Float32Array(count)
  for (let j = 2; j < side - 2; j++) for (let i = 2; i < side - 2; i++) {
    const at = j * side + i
    if (!solid[at]) continue
    let sum = 0, share = 0
    for (let v = -2; v < 3; v++) for (let u = -2; u < 3; u++) { const weight = [6, 4, 1][Math.abs(u)] * [6, 4, 1][Math.abs(v)]; sum += solid[at + v * side + u] * weight; share += weight }
    smooth[at] = sum / share
  }
  // Every cell climbs to the top of its crown.
  const own = new Int32Array(count).fill(-1), climb = at => {
    const path = []
    while (own[at] < 0) {
      path.push(at)
      const reachUp = smooth[at] > 9 ? 3 : smooth[at] > 4 ? 2 : 1
      let best = at
      for (let v = -reachUp; v <= reachUp; v++) for (let u = -reachUp; u <= reachUp; u++) { const next = at + v * side + u; if (next >= 0 && next < count && smooth[next] > smooth[best]) best = next }
      if (best === at) { own[at] = at; break }
      at = best
    }
    for (const one of path) own[one] = own[at]
    return own[at]
  }
  const crowns = new Map()
  for (let at = 0; at < count; at++) if (smooth[at] > .25 && solid[at]) { const peak = climb(at); crowns.has(peak) ? crowns.get(peak).push(at) : crowns.set(peak, [at]) }
  // A broad crown has several tops, with shallow dips between them. A dip shows how deep it is from the lower one of the two.
  const dips = new Map()
  for (let j = 1; j < side - 1; j++) for (let i = 1; i < side - 1; i++) {
    const at = j * side + i, one = own[at]
    if (one < 0) continue
    for (const next of [at + 1, at + side]) {
      const two = own[next]
      if (two < 0 || two === one) continue
      const key = Math.min(one, two) * count + Math.max(one, two), high = Math.min(smooth[at], smooth[next])
      if (high > (dips.get(key) ?? 0)) dips.set(key, high)
    }
  }
  const lead = new Map(), leader = one => { while (lead.has(one)) one = lead.get(one); return one }
  const pairs = [...dips].map(([key, high]) => { const one = Math.floor(key / count), two = key % count; return { one, two, share: high / Math.min(smooth[one], smooth[two]) } }).filter(({ share }) => share > DIP).sort((a, b) => b.share - a.share)
  for (const pair of pairs) {
    const one = leader(pair.one), two = leader(pair.two)
    if (one === two || !crowns.has(one) || !crowns.has(two)) continue
    const [first, second] = smooth[one] > smooth[two] ? [one, two] : [two, one], area = (crowns.get(first).length + crowns.get(second).length) * CELL * CELL, tall = smooth[first]
    // No crown is much wider than its tree is high.
    if (Math.sqrt(area / Math.PI) > tall * .5 + .4 || Math.hypot(first % side - second % side, Math.floor(first / side) - Math.floor(second / side)) * CELL > tall * .75 + .6) continue
    crowns.get(first).push(...crowns.get(second))
    crowns.delete(second)
    lead.set(second, first)
  }
  // How much lies under tall leaves, in squares of two metres, summed up.
  const big = Math.ceil(side / 4), sums = new Uint32Array((big + 1) * (big + 1))
  for (let j = 0; j < big; j++) for (let i = 0, row = 0; i < big; i++) { row += solid[Math.min(side - 1, j * 4 + 2) * side + Math.min(side - 1, i * 4 + 2)] > 4 ? 1 : 0; sums[(j + 1) * (big + 1) + i + 1] = sums[j * (big + 1) + i + 1] + row }
  const under = (i, j) => { const r = Math.round(AROUND / CELL / 4), a = Math.max(0, (i >> 2) - r), b = Math.min(big, (i >> 2) + r + 1), c = Math.max(0, (j >> 2) - r), d = Math.min(big, (j >> 2) + r + 1); return (sums[d * (big + 1) + b] - sums[c * (big + 1) + b] - sums[d * (big + 1) + a] + sums[c * (big + 1) + a]) / ((b - a) * (d - c)) }
  const found = []
  for (const cells of crowns.values()) {
    let tall = 0, points = 0
    for (const at of cells) { if (top[at] > tall) tall = top[at]; points += hits[at] }
    const body = cells.filter(at => solid[at] > tall * .28), area = body.length * CELL * CELL
    if (points < 4 || area < (tall > 3 ? 1.5 : .7)) continue
    let sx = 0, sy = 0, weight = 0, mean = 0, base = []
    for (const at of body) { const w = solid[at], i = at % side, j = Math.floor(at / side); sx += i * w; sy += j * w; weight += w; mean += solid[at] / tall / body.length; if (low[at] < 99) base.push(low[at]) }
    const i = sx / weight, j = sy / weight, x = (i + .5) * CELL - reach, y = (j + .5) * CELL - reach
    // How far it spreads in both directions: a hedge is long, a wire too.
    let xx = 0, yy = 0, xy = 0
    for (const at of body) { const u = at % side - i, v = Math.floor(at / side) - j; xx += u * u; yy += v * v; xy += u * v }
    const half = (xx + yy) / 2, rest = Math.hypot((xx - yy) / 2, xy), slim = Math.sqrt((half - rest + body.length * .1) / (half + rest + body.length * .1))
    base.sort((a, b) => a - b)
    const wide = Math.sqrt(area / Math.PI), foot = base[Math.floor(base.length * .15)] ?? 0
    // What is left of a wire or a pole: thin, or with nothing below it.
    if (tall > 4 && (wide < tall * .1 || slim < .24 || foot > tall * .8 && wide < 1.6)) continue
    found.push({ x, y, tall, wide, slim, turn: Math.atan2(2 * xy, xx - yy) / 2, cone: 1 - mean, base: foot, points, wood: under(Math.round(i), Math.round(j)) > WOOD })
  }
  return found
}

/** Numbers of each tree in a list. */
export const NUMBERS = 8
export const treeRow = ({ x, y, tall, wide, slim, turn, base, cone }) => [x, y, tall, wide, slim, turn, base, cone]

// Metres: from here on a plant is a tree.
const TREE = 2.6, FELLED = 6
const ROUND = [KIND.oak, KIND.maple, KIND.linden, KIND.locust, KIND.birch]
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

/** Which kind looks like a tree so tall and so wide, and how tall it is drawn then. green: 1 if it keeps its leaves in winter, 2 if not. kind: what usually grows there. */
export function kindFor(tall, width, kind, green, seed) {
  const fit = (one, low, high) => ({ kind: one, tall: clamp(width / SPECIES[one].spread, tall * low, tall * high) }), ratio = width / tall, needles = !SPECIES[kind].broad
  // A cedar or a magnolia is as wide as it is high.
  if (green === 1 && ratio > .7 && tall > 7) return fit(KIND.oak, .9, 1.25)
  if (green === 1 || needles && green !== 2) return ratio < .28 ? fit(KIND.cypress, .9, 1.35) : tall > 11 ? fit(kind === KIND.spruce ? kind : KIND.pine, .9, 1.15) : ratio < .75 ? fit(KIND.spruce, .9, 1.35) : fit(KIND.olive, .9, 1.2)
  if (kind === KIND.blossom && tall < 7.5 && ratio > .5) return fit(kind, .9, 1.25)
  if (!needles && !ROUND.includes(kind) && kind !== KIND.blossom) return fit(kind, .9, 1.25)
  const off = one => Math.abs(Math.log(SPECIES[one].spread / ratio)), least = Math.min(...ROUND.map(off)), close = ROUND.filter(one => off(one) < least + .15)
  return fit(close.includes(kind) ? kind : close[Math.floor(seed * close.length) % close.length], .9, 1.25)
}

/**
 * Puts the trees that the scan shows in yards in the place of those that were guessed from above.
 * list: the planted ones, [east, north, height of the ground, tall, kind, seed, light, warm]. rows: of treeRow(), in the same metres, reach: how far around `middle` the scan shows them.
 * crowns: [{ east, north, radius, light, warm, green }] of the summer photograph, green as kindFor() has it and 3 where nothing grows. leaves(east, north, radius): which share of a spot is green there, or nothing where nobody knows.
 * gone(east, north, radius, tall): whether the photograph shows nothing but lawn in the sun there. bare(east, north): whether the scan saw nothing but the ground. closed(east, north): a wood, which stays as it is. ground(east, north): its height. years: how long ago the scan was made.
 * Returns { trees, bushes }, both as lists like `list`.
 */
export function plantYards(list, { rows, reach, middle, crowns, leaves, gone, bare, closed, ground, years }) {
  const cell = 12, key = (x, y) => Math.floor(x / cell) * 8192 + Math.floor(y / cell), binned = (all, at) => { const bins = new Map(); for (const one of all) { const [x, y] = at(one), k = key(x, y); bins.has(k) ? bins.get(k).push(one) : bins.set(k, [one]) } return bins }
  const around = (bins, x, y) => { const found = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) found.push(...bins.get(key(x + i * cell, y + j * cell)) ?? []); return found }
  const yard = [], bushes = [], empty = [], photo = binned(crowns, ({ east, north }) => [east, north]), old = binned(list.filter(one => !SPECIES[one[4]].low), one => one)
  const nearest = (bins, x, y, at, most) => { let best, least = most; for (const one of around(bins, x, y)) { const [u, v] = at(one), away = Math.hypot(u - x, v - y); if (away < least) { least = away; best = one } } return best }
  const all = binned(Array.from({ length: rows.length / NUMBERS }, (_, i) => rows.subarray(i * NUMBERS, (i + 1) * NUMBERS)).filter(([, , tall]) => tall > 3), one => one)
  // A tall tree that stands alone and has been felled since. Among others one can't tell, and it matters less.
  const felled = (x, y, tall, wide) => gone && tall > FELLED && wide > 2.2 && years > 0 && around(all, x, y).reduce((sum, one) => { const away = Math.hypot(one[0] - x, one[1] - y); return away > .01 && away < 12 ? sum + one[3] ** 2 : sum }, 0) < 144 * .3 && gone(x, y, wide, tall)
  for (let i = 0; i < rows.length; i += NUMBERS) {
    const [x, y, tall, wide, slim, turn] = rows.subarray(i, i + NUMBERS), share = leaves?.(x, y, Math.max(.8, wide * .8))
    // Swings, parked cars and trees that are gone since are not green in summer.
    if (share !== undefined && share < (tall < TREE ? .4 : .3) || share === undefined && tall < TREE) continue
    if (felled(x, y, tall, wide)) { empty.push([x, y, wide]); continue }
    const seed = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1, seen = nearest(photo, x, y, ({ east, north }) => [east, north], Math.max(2.5, wide + 1)), like = nearest(old, x, y, one => one, 11.9)
    const light = seen?.light ?? like?.[6] ?? .3 + seed * .3, warm = seen?.warm ?? like?.[7] ?? .3 + seed * .3
    if (tall < TREE) {
      // A hedge is a row of them.
      const long = wide / Math.sqrt(Math.max(.15, slim)), short = wide * wide / long, many = Math.max(1, Math.round(long / Math.max(.5, short) * .8)), high = clamp(short * 2 / SPECIES[KIND.shrub].spread, tall, tall * 1.7)
      for (let k = 0; k < many; k++) { const off = many < 2 ? 0 : (k + .5) / many * 2 * long - long, u = x + Math.cos(turn) * off, v = y + Math.sin(turn) * off; bushes.push([u, v, ground(u, v) - (high - tall) * .8, high, KIND.shrub, (seed + k * .618) % 1, light * .8, warm]) }
      continue
    }
    // A crown beside a wall is cut off by it in the scan, and the photograph has the whole of it.
    const width = 2 * Math.max(wide, seen && seen.radius < wide * 2.2 ? Math.min(seen.radius, wide * 1.35) : 0), { kind, tall: high } = kindFor(tall, width, like?.[4] ?? KIND.maple, seen?.green ?? 0, seed)
    yard.push([x, y, ground(x, y), high, kind, seed, light, warm])
    yard.at(-1).wide = wide
  }
  const mine = binned(yard, one => one), kept = list.filter(one => {
    const [x, y, , tall, kind] = one
    if (SPECIES[kind].low || Math.hypot(x - middle[0], y - middle[1]) > reach || closed(x, y)) return true
    for (const other of around(mine, x, y)) if (Math.hypot(other[0] - x, other[1] - y) < Math.max(2.4, other.wide + 1)) return false
    if (empty.some(([u, v, wide]) => Math.hypot(u - x, v - y) < wide + 1)) return false
    if (!bare(x, y)) return true
    // Nothing stood there. A young tree may have been planted since, a large dark spot is a shadow on the lawn.
    const seen = nearest(photo, x, y, ({ east, north }) => [east, north], 2.5)
    return seen && seen.green !== 3 && years > 1.5 && seen.radius < 1.3 + years * .16 && tall < 2.5 + years * .6
  })
  return { trees: [...kept, ...yard], bushes }
}
