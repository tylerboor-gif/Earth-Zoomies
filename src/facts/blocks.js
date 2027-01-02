// The true form of a house, from the laser points on its roof alone: a few blocks, each a rectangle under one to four slopes of its own.
// Together they are the house: the roof is the highest of them everywhere. So a split level gets its two heights and a wing its own gable,
// where the outline on a map knows neither. After tools/showcase/s2_roofs.py and s3_blocks.py, which made the test area.
import { mainAngle } from '../city/roofs.js'
import { spread } from '../yards/spread.js'

const TOL = .09 // metres from a slope that still belong to it
const CAP = 3.4, GROUND_COST = 1.7, BLOCK_COST = 9, PLANE_COST = 4
const MEND = .35 // the share of a slope's points that may speak against its counterpart
// Several homes under one roof have as many gables as they have apart: how much more such a roof may be made of, up to twice as much.
const MOST_PLANES = 22, MOST_BLOCKS = 12, TRIES = 220, ONE_HOME = 360
const timesOf = area => Math.max(1, Math.min(2, area / ONE_HOME))

/** Small squares that say which points are near. */
class Near {
  constructor(u, v, count, cell) {
    this.cell = cell
    this.bins = new Map()
    for (let i = 0; i < count; i++) {
      const key = this.key(u[i], v[i]), bin = this.bins.get(key)
      if (bin) bin.push(i)
      else this.bins.set(key, [i])
    }
  }

  key(x, y) { return (Math.floor(x / this.cell) + 512) * 1024 + Math.floor(y / this.cell) + 512 }

  /** Every point in the squares that a circle touches. */
  around(x, y, reach) {
    const { cell, bins } = this, found = [], a = Math.floor((x - reach) / cell), b = Math.floor((x + reach) / cell), c = Math.floor((y - reach) / cell), d = Math.floor((y + reach) / cell)
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) {
      const bin = bins.get((i + 512) * 1024 + j + 512)
      if (bin) for (const k of bin) found.push(k)
    }
    return found
  }
}

/** The largest lot of these points that hangs together, or the lot that holds most of `held`. */
function largest(u, v, list, held) {
  const cell = .8, bins = new Map()
  for (const i of list) {
    const key = (Math.floor(u[i] / cell) + 512) * 1024 + Math.floor(v[i] / cell) + 512, bin = bins.get(key)
    if (bin) bin.push(i)
    else bins.set(key, [i])
  }
  let best = [], most = -1
  while (bins.size) {
    const [[start, first]] = bins, lot = first.slice(), open = [start]
    bins.delete(start)
    while (open.length) {
      const key = open.pop()
      for (const step of [-1025, -1024, -1023, -1, 1, 1023, 1024, 1025]) {
        const bin = bins.get(key + step)
        if (!bin) continue
        bins.delete(key + step)
        for (const i of bin) lot.push(i)
        open.push(key + step)
      }
    }
    const size = held ? lot.reduce((sum, i) => sum + held[i], 0) : lot.length
    if (size > most) {
      most = size
      best = lot
    }
  }
  return best
}

const median = values => Float64Array.from(values).sort()[values.length >> 1]

function quantiles(values, a, b) {
  const sorted = Float64Array.from(values).sort(), at = share => sorted[Math.round((sorted.length - 1) * share)]
  return [at(a), at(b)]
}

/** Slopes z = a u + b v + c that many points lie on. Those that fall along the walls come first, as most do. */
function slopesIn({ u, v, z, count }, least, next, limit = MOST_PLANES) {
  const taken = new Uint8Array(count), held = new Uint8Array(count), found = []
  let left = Array.from({ length: count }, (_, i) => i)
  while (left.length >= least && found.length < limit) {
    const near = new Near(u, v, count, 1.5)
    let most = 0, best
    for (let n = 0; n < TRIES; n++) {
      const i = left[next(left.length)], others = near.around(u[i], v[i], n % 5 < 4 ? 2.4 : 2).filter(k => !taken[k])
      if (others.length < 4) continue
      let a = 0, b = 0, c, square = true
      if (n % 5 < 4) {
        const j = others[next(others.length)], axis = n % 2 ? v : u, far = axis[j] - axis[i]
        if (Math.abs(far) < .5) continue
        let slope = (z[j] - z[i]) / far
        if (Math.abs(slope) > 1.9) continue
        if (Math.abs(slope) < .045) slope = 0
        if (n % 2) b = slope
        else a = slope
        c = z[i] - slope * axis[i]
      } else {
        const j = others[next(others.length)], k = others[next(others.length)]
        const du = u[j] - u[i], dv = v[j] - v[i], eu = u[k] - u[i], ev = v[k] - v[i], size = du * ev - eu * dv
        if (Math.abs(size) < .4) continue
        a = ((z[j] - z[i]) * ev - (z[k] - z[i]) * dv) / size
        b = ((z[k] - z[i]) * du - (z[j] - z[i]) * eu) / size
        if (Math.hypot(a, b) > 1.7) continue
        c = z[i] - a * u[i] - b * v[i]
        square = false
      }
      const worth = square ? 1 : .72
      let on = 0
      for (const k of left) if (Math.abs(a * u[k] + b * v[k] + c - z[k]) < TOL) on++
      if (on * worth <= most) continue
      const lot = largest(u, v, left.filter(k => Math.abs(a * u[k] + b * v[k] + c - z[k]) < TOL))
      if (lot.length * worth <= most) continue
      most = lot.length * worth
      best = { a, b, c, square, points: lot }
    }
    if (!best || best.points.length < least) break
    let { a, b, c, points } = best
    for (let pass = 0; pass < 2; pass++) {
      if (best.square && !a && !b) c = median(points.map(k => z[k]))
      else if (best.square) {
        const axis = a ? u : v
        let n = 0, st = 0, sz = 0, stt = 0, stz = 0
        for (const k of points) { n++; st += axis[k]; sz += z[k]; stt += axis[k] * axis[k]; stz += axis[k] * z[k] }
        const slope = (n * stz - st * sz) / (n * stt - st * st || 1)
        if (a) a = slope
        else b = slope
        c = (sz - slope * st) / n
      } else {
        // The plane through their middle with the least squares.
        let mu = 0, mv = 0, mz = 0, uu = 0, uv = 0, vv = 0, uz = 0, vz = 0
        for (const k of points) { mu += u[k] / points.length; mv += v[k] / points.length; mz += z[k] / points.length }
        for (const k of points) { const p = u[k] - mu, q = v[k] - mv, r = z[k] - mz; uu += p * p; uv += p * q; vv += q * q; uz += p * r; vz += q * r }
        const size = uu * vv - uv * uv || 1
        a = (uz * vv - vz * uv) / size
        b = (vz * uu - uz * uv) / size
        c = mz - a * mu - b * mv
      }
      for (const k of points) held[k] = 1
      const more = largest(u, v, left.filter(k => Math.abs(a * u[k] + b * v[k] + c - z[k]) < TOL * 1.25), held)
      for (const k of points) held[k] = 0
      points = more
    }
    if (!points.length) break
    for (const k of points) taken[k] = 1
    left = left.filter(k => !taken[k])
    found.push({ p: [a, b, c], square: best.square, points })
  }
  return found
}

/** Carpenters give one house one pitch. Slopes that are nearly as steep as each other become equal. */
function evenPitches(slopes, { u, v, z }) {
  const groups = []
  for (const slope of slopes.filter(({ p, square }) => square && (p[0] || p[1])).sort((a, b) => b.points.length - a.points.length)) {
    const steep = Math.abs(slope.p[0]) + Math.abs(slope.p[1]), group = groups.find(one => Math.abs(one.steep - steep) < .05)
    if (!group) groups.push({ steep, list: [slope] })
    else {
      group.list.push(slope)
      const all = group.list.reduce((sum, one) => sum + one.points.length, 0)
      group.steep = group.list.reduce((sum, one) => sum + (Math.abs(one.p[0]) + Math.abs(one.p[1])) * one.points.length, 0) / all
    }
  }
  for (const { steep, list } of groups) for (const { p, points } of list) {
    const k = p[0] ? 0 : 1, axis = k ? v : u
    p[k] = Math.sign(p[k]) * steep
    p[2] = median(points.map(i => z[i] - p[k] * axis[i]))
  }
}

/** One slope that the scan saw as two. */
function joined(slopes, { u, v, z }) {
  const out = []
  for (const slope of slopes.slice().sort((a, b) => b.points.length - a.points.length)) {
    const same = slope.square && out.find(one => {
      if (!one.square || Math.abs(one.p[0] - slope.p[0]) > .06 || Math.abs(one.p[1] - slope.p[1]) > .06) return false
      one.off = median(slope.points.map(i => z[i] - one.p[0] * u[i] - one.p[1] * v[i] - one.p[2]))
      if (Math.abs(one.off) > .22) return false
      const near = new Near(Float64Array.from(one.points, i => u[i]), Float64Array.from(one.points, i => v[i]), one.points.length, 3)
      return slope.points.some(i => near.around(u[i], v[i], 2).length)
    })
    if (!same) {
      out.push({ ...slope, p: slope.p.slice() })
      continue
    }
    same.p[2] += same.off * slope.points.length / (same.points.length + slope.points.length)
    same.points = same.points.concat(slope.points)
  }
  return out
}

/** Blocks that the slopes suggest: each alone, two that lean against each other, and those with sloping ends. */
function suggested(slopes, { u, v }) {
  const axes = [u, v], out = []
  const all = slopes.map(({ p, points }) => {
    const sides = axes.map(axis => points.map(i => axis[i])), [u0, u1] = quantiles(sides[0], .02, .98), [v0, v1] = quantiles(sides[1], .02, .98)
    const [a0, a1] = quantiles(sides[0], .01, .99), [b0, b1] = quantiles(sides[1], .01, .99)
    out.push({ planes: [p], r: [a0 - .15, b0 - .15, a1 + .15, b1 + .15] })
    return { p, points, low: [u0, v0], high: [u1, v1] }
  })
  for (const k of [0, 1]) {
    const o = 1 - k
    for (const one of all) {
      if (!(one.p[k] > .05 && Math.abs(one.p[o]) < .03)) continue
      for (const two of all) {
        if (!(two.p[k] < -.05 && Math.abs(two.p[o]) < .03)) continue
        const ridge = (two.p[2] - one.p[2]) / (one.p[k] - two.p[k]), share = (list, test) => list.filter(test).length / list.length
        if (share(one.points, i => axes[k][i] < ridge + .3) < .85 || share(two.points, i => axes[k][i] > ridge - .3) < .85) continue
        const top = one.points.filter(i => ridge - axes[k][i] < 2.2), side = two.points.filter(i => axes[k][i] - ridge < 2.2)
        if (top.length < 2 || side.length < 2) continue
        const [la, ha] = quantiles(top.map(i => axes[o][i]), .02, .98), [lb, hb] = quantiles(side.map(i => axes[o][i]), .02, .98)
        const both = Math.min(ha, hb) - Math.max(la, lb)
        if (both < .35 * Math.min(ha - la, hb - lb) || both < .3) continue
        const low = Math.min(la, lb), high = Math.max(ha, hb), r = [0, 0, 0, 0]
        r[k] = one.low[k] - .15
        r[k + 2] = two.high[k] + .15
        r[o] = low - .15
        r[o + 2] = high + .15
        const planes = [one.p, two.p]
        out.push({ planes, r })
        if (both < .8 * (high - low)) {
          const slim = r.slice()
          slim[o] = Math.max(la, lb) - .15
          slim[o + 2] = Math.min(ha, hb) + .15
          out.push({ planes, r: slim })
        }
        const ends = [[undefined], [undefined]]
        for (const end of all) {
          if (Math.abs(end.p[k]) > .03 || Math.abs(end.p[o]) < .05 || end.low[k] < r[k] - 1 || end.high[k] > r[k + 2] + 1) continue
          ends[end.p[o] > 0 ? 0 : 1].push(end)
        }
        for (const first of ends[0]) for (const last of ends[1]) {
          if (!first && !last || first && first.low[o] > low + 3 || last && last.high[o] < high - 3) continue
          const long = r.slice(), more = planes.slice()
          if (first) { more.push(first.p); long[o] = first.low[o] - .15 }
          if (last) { more.push(last.p); long[o + 2] = last.high[o] + .15 }
          out.push({ planes: more, r: long })
        }
      }
    }
  }
  return out
}

const heightOf = (planes, x, y) => {
  let low = Infinity
  for (const [a, b, c] of planes) low = Math.min(low, a * x + b * y + c)
  return low
}

/** The first of these values in order that is not below x. */
function firstFrom(values, count, step, x) {
  let low = 0, high = count
  while (low < high) {
    const middle = low + high >> 1
    if (values[middle * step] < x) low = middle + 1
    else high = middle
  }
  return low
}

/** How well a set of blocks tells what the scan saw: near the points, off the bare ground, and not where the laser found nothing. */
class Likeness {
  constructor(points, bare, density) {
    Object.assign(this, { points, bare })
    const { u, v, count } = points, near = new Near(u, v, count, 1.4)
    const [u0, u1] = [Math.min(...u) - 1, Math.max(...u) + 1], [v0, v1] = [Math.min(...v) - 1, Math.max(...v) + 1]
    const cells = []
    for (let x = u0 + .25; x < u1; x += .5) for (let y = v0 + .25; y < v1; y += .5) {
      let close = 2
      for (const i of near.around(x, y, 1.35)) close = Math.min(close, (u[i] - x) ** 2 + (v[i] - y) ** 2)
      const cost = Math.max(0, Math.min(1, (Math.sqrt(close) - .75) / .6)) * .25 * density * .9
      if (cost > 0) cells.push(x, y, cost)
    }
    this.cells = Float64Array.from(cells)
  }

  /** What stands so far: the height at every point, what each costs under it, and the sum. */
  none() {
    return this.summed({ height: new Float64Array(this.points.count).fill(-1e9), onGround: new Uint8Array(this.bare.length / 2), empty: new Uint8Array(this.cells.length / 3) })
  }

  summed(state) {
    const { z, count } = this.points, { cells } = this, paid = state.paid = new Float64Array(count)
    let sum = 0
    for (let i = 0; i < count; i++) sum += paid[i] = Math.min(Math.abs(z[i] - state.height[i]) / TOL, CAP)
    for (const one of state.onGround) if (one) sum += GROUND_COST
    for (let k = 0; k < state.empty.length; k++) if (state.empty[k]) sum += cells[k * 3 + 2]
    state.sum = sum
    return state
  }

  /** The cost of all that stands already (`under`) with one more block on it. */
  cost({ height, onGround, empty, paid, sum }, block) {
    if (!block) return sum
    const { u, v, z, count } = this.points, { bare, cells } = this, { planes, r: [x0, y0, x1, y1] } = block
    // Everything lies in order from west to east.
    for (let i = firstFrom(u, count, 1, x0); i < count && u[i] <= x1; i++) {
      if (v[i] < y0 || v[i] > y1) continue
      let top = Infinity
      for (let k = 0; k < planes.length; k++) top = Math.min(top, planes[k][0] * u[i] + planes[k][1] * v[i] + planes[k][2])
      if (top > height[i]) sum += Math.min(Math.abs(z[i] - top) / TOL, CAP) - paid[i]
    }
    for (let k = firstFrom(bare, bare.length / 2, 2, x0); k * 2 < bare.length && bare[k * 2] < x1; k++) if (!onGround[k] && bare[k * 2 + 1] > y0 && bare[k * 2 + 1] < y1) sum += GROUND_COST
    for (let k = firstFrom(cells, cells.length / 3, 3, x0); k * 3 < cells.length && cells[k * 3] < x1; k++) if (!empty[k] && cells[k * 3 + 1] > y0 && cells[k * 3 + 1] < y1) sum += cells[k * 3 + 2]
    return sum
  }

  stand(blocks) {
    const state = this.none(), { u, v, count } = this.points, { bare, cells } = this
    for (const { planes, r: [x0, y0, x1, y1] } of blocks) {
      for (let i = 0; i < count; i++) if (u[i] >= x0 && u[i] <= x1 && v[i] >= y0 && v[i] <= y1) state.height[i] = Math.max(state.height[i], heightOf(planes, u[i], v[i]))
      for (let i = 0, k = 0; i < bare.length; i += 2, k++) if (bare[i] > x0 && bare[i] < x1 && bare[i + 1] > y0 && bare[i + 1] < y1) state.onGround[k] = 1
      for (let i = 0, k = 0; i < cells.length; i += 3, k++) if (cells[i] > x0 && cells[i] < x1 && cells[i + 1] > y0 && cells[i + 1] < y1) state.empty[k] = 1
    }
    return this.summed(state)
  }

  /** Moves the sides of a block to where it costs least. */
  tune(rest, { planes, r }, steps) {
    const state = Array.isArray(rest) ? this.stand(rest) : rest
    let best = this.cost(state, { planes, r }), now = r.slice()
    for (const step of steps) for (let pass = 0; pass < 4; pass++) {
      let moved = false
      for (let k = 0; k < 4; k++) for (const by of [step, -step]) {
        const next = now.slice()
        next[k] += by
        if (next[2] - next[0] < .8 || next[3] - next[1] < .8) continue
        const cost = this.cost(state, { planes, r: next })
        if (cost < best - .4) {
          best = cost
          now = next
          moved = true
        }
      }
      if (!moved) break
    }
    return { block: { planes, r: now }, cost: best }
  }
}

const priceOf = ({ planes }) => BLOCK_COST + PLANE_COST * planes.length

const onRoof = ({ height }, { z, count }) => {
  let on = 0
  for (let i = 0; i < count; i++) if (Math.abs(z[i] - height[i]) < .15) on++
  return on / count
}

/** Where one slope alone ends in the air at its high side: { k, side }, which way it rises and the number of that side in r. Half a gable, that is. */
export function halfOf(block, others) {
  const { planes: [p], planes: { length }, r } = block, k = Math.abs(p[0]) > Math.abs(p[1]) ? 0 : 1, o = 1 - k
  if (length !== 1 || Math.abs(p[k]) < .2 || Math.abs(p[o]) > .05) return undefined
  const up = p[k] > 0, side = up ? k + 2 : k, at = [0, 0]
  let free = 0
  at[k] = r[side] + (up ? .1 : -.1)
  for (let n = 0; n < 15; n++) {
    at[o] = r[o] + (r[o + 2] - r[o]) * (n + .5) / 15
    const [x, y] = at, over = Math.max(-1e9, ...others.filter(({ r }) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]).map(({ planes }) => heightOf(planes, x, y)))
    if (over < heightOf(block.planes, x, y) - .7) free++
  }
  return free > 2 ? { k, side } : undefined
}

/** A gable of which one side is much shorter than the other: { k, side, ridge }, with the number of its short side in r. */
function lopsided({ planes, r }) {
  if (planes.length !== 2) return undefined
  const [p, q] = planes, k = Math.abs(p[0]) > Math.abs(p[1]) ? 0 : 1, ridge = (q[2] - p[2]) / (p[k] - q[k]), low = ridge - r[k], high = r[k + 2] - ridge
  return p[k] * q[k] < 0 && low > 0 && high > 0 && Math.min(low, high) < .6 * Math.max(low, high) ? { k, side: low < high ? k : k + 2, ridge } : undefined
}

/**
 * Hardly any house has half a gable. Mostly the scan saw too little of its other slope, which lay in the shade of a tree or is short.
 * So such a slope gets its counterpart, or goes, where that says nearly as well what the scan saw. inHouse says whether a spot is on the outline.
 */
function mended(like, blocks, density, inHouse) {
  let now = like.cost(like.stand(blocks))
  for (let i = blocks.length - 1; i >= 0 && blocks.length > 1; i--) {
    const block = blocks[i], others = blocks.filter(one => one !== block), half = halfOf(block, others), short = half ? undefined : lopsided(block)
    if (!half && !short) continue
    const { k, side } = half ?? short, o = 1 - k, { planes: [p], r } = block, state = like.stand(others), way = side > 1 ? 1 : -1, wide = r[k + 2] - r[k], long = short && Math.abs(r[(side + 2) % 4] - short.ridge)
    // What is added has to stand on the house, not in the yard.
    const stands = whole => {
      let on = 0
      for (let n = 0; n < 16; n++) {
        const at = [0, 0]
        at[k] = r[side] + (whole[side] - r[side]) * ((n & 3) + .5) / 4
        at[o] = r[o] + (r[o + 2] - r[o]) * ((n >> 2) + .5) / 4
        if (inHouse(...at)) on++
      }
      return on > 11
    }
    let best = half && { blocks: others, cost: state.sum - priceOf(block) }
    const offer = (planes, whole, ridge, price) => {
      if ((whole[side] - r[side]) * way > .1 && !stands(whole)) return
      const { block: made, cost } = like.tune(state, { planes, r: whole }, [.5, .25]), sides = [ridge - made.r[k], made.r[k + 2] - ridge]
      // Both slopes stay, or it would be half a gable again.
      if (Math.min(...sides) < .6 * Math.max(...sides)) return
      if (!best || cost + price < best.cost) best = { blocks: [...others.slice(0, i), made, ...others.slice(i)], cost: cost + price }
    }
    // The ridge may lie a little further in, or the slope reached too far.
    if (half) for (const back of [0, .4, .8, 1.2]) {
      if (back > wide * .4) break
      const ridge = r[side] - way * back, other = p.slice(), whole = r.slice()
      other[k] = -p[k]
      other[2] = p[2] + 2 * p[k] * ridge
      for (const share of [1, .7]) {
        whole[side] = ridge + way * (wide - back) * share
        offer([p, other], whole.slice(), ridge, PLANE_COST)
      }
    } else for (const share of [1, .7]) {
      const whole = r.slice()
      whole[side] = short.ridge + way * long * share
      offer(block.planes, whole, short.ridge, 0)
    }
    if (!best || best.cost > now + MEND * density * CAP * (short ? long : wide) * (r[o + 2] - r[o])) continue
    blocks = best.blocks
    now = like.cost(like.stand(blocks))
  }
  return blocks
}

function assemble(points, bare, slopes, density, inHouse, limit = MOST_BLOCKS) {
  const like = new Likeness(points, bare, density), ideas = suggested(slopes, points)
  let blocks = [], state = like.none(), now = like.cost(state)
  const settle = () => { state = like.stand(blocks); now = like.cost(state) }
  for (let round = 0; round < limit; round++) {
    const gains = ideas.map(idea => [now - like.cost(state, idea) - priceOf(idea), idea]).sort((a, b) => b[0] - a[0]).slice(0, 4)
    let best, most = 0
    for (const [gain, idea] of gains) {
      if (gain < -10) continue
      const { block, cost } = like.tune(state, idea, [.5, .25, .12]), more = now - cost - priceOf(block)
      if (more > most) {
        most = more
        best = block
      }
    }
    if (!best) break
    blocks.push(best)
    if (blocks.length > 1 && round % 2) blocks.forEach((block, i) => { blocks[i] = like.tune(blocks.filter(one => one !== block), block, [.25, .12]).block })
    settle()
    // What the others tell as well goes again.
    for (let i = blocks.length - 1; i >= 0 && blocks.length > 1; i--) {
      const rest = blocks.filter((_, k) => k !== i)
      if (like.cost(like.stand(rest)) - now >= priceOf(blocks[i])) continue
      blocks = rest
      settle()
    }
  }
  if (!blocks.length) return undefined
  const before = onRoof(like.stand(blocks), points)
  blocks = mended(like, blocks, density, inHouse)
  now = like.cost(like.stand(blocks))
  // Edges that nearly meet do meet.
  for (const k of [0, 1]) {
    const edges = blocks.flatMap(({ r }, i) => [[r[k], i, k], [r[k + 2], i, k + 2]]).sort((a, b) => a[0] - b[0]), groups = []
    for (const edge of edges) {
      if (groups.length && edge[0] - groups.at(-1).at(-1)[0] < .34) groups.at(-1).push(edge)
      else groups.push([edge])
    }
    for (const group of groups) {
      if (group.length < 2) continue
      const weight = ([, i]) => { const { r } = blocks[i]; return Math.sqrt((r[2] - r[0]) * (r[3] - r[1])) }, all = group.reduce((sum, edge) => sum + weight(edge), 0)
      const line = group.reduce((sum, edge) => sum + edge[0] * weight(edge), 0) / all, before = blocks.map(({ r }) => r.slice())
      for (const [, i, side] of group) blocks[i].r[side] = line
      const cost = like.cost(like.stand(blocks))
      if (cost > now + 7) blocks.forEach((block, i) => { block.r = before[i] })
      else now = cost
    }
  }
  // An end that runs into a higher roof goes on until it is under it, so that no gap shows.
  for (const [i, block] of blocks.entries()) for (let side = 0; side < 4; side++) {
    const k = side % 2, o = 1 - k, others = blocks.filter((_, n) => n !== i), way = side > 1 ? 1 : -1
    const look = r => {
      let open = false, covered = 0
      for (let n = 0; n < 9; n++) {
        const at = [0, 0]
        at[k] = r[side] + way * -.02
        at[o] = r[o] + .05 + (r[o + 2] - r[o] - .1) * n / 8
        const over = Math.max(-1e9, ...others.filter(({ r }) => at[0] >= r[0] && at[0] <= r[2] && at[1] >= r[1] && at[1] <= r[3]).map(({ planes }) => heightOf(planes, ...at)))
        if (heightOf(block.planes, ...at) > over - .02) open = true
        if (over > -1e8) covered++
      }
      return { open, covered: covered / 9 }
    }
    const first = look(block.r)
    if (!first.open || first.covered <= .6) continue
    for (let by = .1; by < 4.2; by += .1) {
      const r = block.r.slice()
      r[side] += by * way
      const next = look(r)
      if (next.covered < 1) break
      if (next.open) continue
      const cost = like.cost(like.stand(others), { planes: block.planes, r })
      if (cost < now + 12) {
        block.r = r
        now = cost
      }
      break
    }
  }
  // What was mended on purpose says nothing against the scan.
  return { blocks, on: Math.max(before, onRoof(like.stand(blocks), points)) }
}

/** The direction in which the slopes themselves fall, within a quarter turn, or undefined where too little of the roof slopes. */
function fallOf({ u, v, z, count }) {
  const near = new Near(u, v, count, 1), votes = []
  for (let i = 0; i < count; i++) {
    const others = near.around(u[i], v[i], .8)
    if (others.length < 6) continue
    const n = normalOf(others, u, v, z)
    if (n.rough > .05 || n.steep < .15 || n.steep > 2) continue
    votes.push(((Math.atan2(n.b, n.a) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2))
  }
  if (votes.length < 20) return undefined
  const off = (a, b) => ((a - b + Math.PI * 2.25) % (Math.PI / 2)) - Math.PI / 4
  let best = 0, most = -1
  for (let k = 0; k < 180; k++) {
    const at = k * Math.PI / 360, sum = votes.reduce((total, a) => total + Math.exp(-((off(a, at) / .03) ** 2)), 0)
    if (sum > most) {
      most = sum
      best = at
    }
  }
  return best + median(votes.map(a => off(a, best)).filter(a => Math.abs(a) < .06))
}

/** The plane through a few points: how steep it is, which way, and how far they stray from it. */
function normalOf(list, u, v, z) {
  const n = list.length
  let mu = 0, mv = 0, mz = 0, uu = 0, uv = 0, vv = 0, uz = 0, vz = 0, zz = 0
  for (const k of list) { mu += u[k] / n; mv += v[k] / n; mz += z[k] / n }
  for (const k of list) { const p = u[k] - mu, q = v[k] - mv, r = z[k] - mz; uu += p * p; uv += p * q; vv += q * q; uz += p * r; vz += q * r; zz += r * r }
  const size = uu * vv - uv * uv
  if (size < 1e-4) return { a: 0, b: 0, steep: 0, rough: 9 }
  const a = (uz * vv - vz * uv) / size, b = (vz * uu - uz * uv) / size, steep = Math.hypot(a, b)
  return { a, b, steep, rough: Math.sqrt(Math.max(0, zz - a * uz - b * vz) / n) / Math.sqrt(1 + steep * steep) }
}

function inside(ring, x, y) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit
  }
  return hit
}

function within(ring, x, y, reach) {
  if (inside(ring, x, y)) return true
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) < reach
  })
}

function measured(ring, near, angle, reach, others) {
  const c = Math.cos(angle), s = Math.sin(angle), [mx, my] = near.middle, u = [], v = [], z = [], bare = []
  for (const [x, y, up, above, roof] of near.points) {
    if (!within(ring, x, y, reach) || others.some(other => within(other, x, y, .3))) continue
    const a = (x - mx) * c + (y - my) * s, b = (y - my) * c - (x - mx) * s
    if (above < .7) bare.push([a, b])
    else if (roof && above > 1.9) { u.push(a); v.push(b); z.push(up) }
  }
  if (z.length < 14) return undefined
  // Leaves and wires: points whose neighbours don't lie flat.
  const mesh = new Near(u, v, z.length, .7), flat = []
  for (let i = 0; i < z.length; i++) {
    const close = mesh.around(u[i], v[i], .7).filter(k => Math.abs(z[k] - z[i]) < 1.2)
    if (close.length > 3 && normalOf(close, u, v, z).rough < .17) flat.push(i)
  }
  if (flat.length < 14) return undefined
  flat.sort((a, b) => u[a] - u[b])
  const points = { u: Float64Array.from(flat, i => u[i]), v: Float64Array.from(flat, i => v[i]), z: Float64Array.from(flat, i => z[i]), count: flat.length }
  let area = 0
  ring.forEach(([x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; area += x * q - p * y })
  const size = Math.max(1, Math.abs(area / 2)), density = Math.max(points.count / size, 1), times = timesOf(size)
  // The same house gives the same answer every time.
  let seed = 7
  const next = many => (seed = seed * 16807 % 2147483647) % many
  const slopes = slopesIn(points, Math.max(5, Math.round(.0018 * points.count)), next, MOST_PLANES * times)
  if (!slopes.length) return undefined
  evenPitches(slopes, points)
  const whole = joined(slopes, points), square = whole.filter(slope => slope.square), made = assemble(points, Float64Array.from(bare.sort((a, b) => a[0] - b[0]).flat()), square.length ? square : whole, density, (a, b) => within(ring, mx + a * c - b * s, my + a * s + b * c, .8), MOST_BLOCKS * times)
  return made && { ...made, angle, points, seen: points.count / size }
}

/** Chimneys: a few points close together that stand above the roof with nothing else so high around them, as leaves would have. [u, v, top] each. */
function chimneysOn({ blocks, angle }, near) {
  const c = Math.cos(angle), s = Math.sin(angle), [mx, my] = near.middle, high = []
  for (const [x, y, up, above] of near.points) {
    if (above < 2.6) continue
    const u = (x - mx) * c + (y - my) * s, v = (y - my) * c - (x - mx) * s
    let top = -Infinity
    for (const { planes, r: [x0, y0, x1, y1] } of blocks) if (u > x0 - 1 && u < x1 + 1 && v > y0 - 1 && v < y1 + 1) top = Math.max(top, heightOf(planes, Math.max(x0, Math.min(x1, u)), Math.max(y0, Math.min(y1, v))))
    // Branches that hang far above say nothing for or against it.
    if (top > -1e8 && up > top + .3 && up < top + 3.3) high.push([u, v, up, up - top])
  }
  const found = [], left = new Set(high)
  for (const start of high.slice().sort((a, b) => b[2] - a[2])) {
    if (!left.has(start)) continue
    const lot = [start]
    left.delete(start)
    for (let n = 0; n < lot.length; n++) for (const one of left) if (Math.hypot(one[0] - lot[n][0], one[1] - lot[n][1]) < .75) { left.delete(one); lot.push(one) }
    if (lot.length < 3 || lot.length > 40) continue
    const us = lot.map(one => one[0]), vs = lot.map(one => one[1]), wide = Math.max(...us) - Math.min(...us), deep = Math.max(...vs) - Math.min(...vs), tops = lot.map(one => one[2]).sort((a, b) => b - a), top = tops[Math.floor(tops.length / 4)]
    const rise = Math.max(...lot.map(one => one[3])), beside = high.filter(one => !lot.includes(one) && Math.hypot(one[0] - start[0], one[1] - start[1]) < 3).length
    if (wide > 2.3 || deep > 2.3 || rise < .45 || beside > lot.length * .5 || lot.filter(one => one[2] > top - .25).length < 2) continue
    found.push([(Math.max(...us) + Math.min(...us)) / 2, (Math.max(...vs) + Math.min(...vs)) / 2, top, lot.length])
  }
  return found.sort((a, b) => b[3] - a[3]).slice(0, 2).map(([u, v, top]) => [u, v, top])
}

/**
 * Porches and carports: where the laser came in under a low roof from the side and met the ground there. Returns up to two rectangles,
 * to the edge of the roof where they reach it.
 */
function openOn({ blocks, angle }, near) {
  const c = Math.cos(angle), s = Math.sin(angle), [mx, my] = near.middle, holds = (x, y) => blocks.some(({ r: [x0, y0, x1, y1] }) => x > x0 && x < x1 && y > y0 && y < y1)
  const under = (x, y, by) => { for (let k = 0; k < 8; k++) if (!holds(x + Math.cos(k * Math.PI / 4) * by, y + Math.sin(k * Math.PI / 4) * by)) return false; return true }
  const low = [0, 1].map(k => Math.min(...blocks.map(({ r }) => r[k]))), wide = Math.ceil(Math.max(...blocks.map(({ r }) => r[2])) - low[0]), deep = Math.ceil(Math.max(...blocks.map(({ r }) => r[3])) - low[1]), met = new Uint8Array(wide * deep)
  for (const [x, y, up, above] of near.points) {
    const u = (x - mx) * c + (y - my) * s, v = (y - my) * c - (x - mx) * s
    if (above > 1.9 || !under(u, v, .8)) continue
    // Under a roof as high as two storeys it would be a mistake of the fit.
    const roof = Math.max(...blocks.filter(({ r: [x0, y0, x1, y1] }) => u > x0 && u < x1 && v > y0 && v < y1).map(({ planes }) => heightOf(planes, u, v))) - up + above
    if (roof > 1.9 && roof < 4.4) met[Math.floor(v - low[1]) * wide + Math.floor(u - low[0])] = 1
  }
  const found = []
  while (found.length < 2 && met.reduce((sum, one) => sum + (one === 1 ? 1 : 0), 0) > 3) {
    let best, most = 3.9
    const worth = spread(Float32Array, met, (one, at) => one === 1 ? 1 : one === 2 || !holds(low[0] + at % wide + .5, low[1] + Math.floor(at / wide) + .5) ? -9 : -.5)
    for (let j0 = 0; j0 < deep; j0++) for (let i0 = 0; i0 < wide; i0++) for (let j1 = j0 + 1; j1 < deep; j1++) {
      let sum = 0
      for (let i1 = i0; i1 < wide; i1++) {
        for (let j = j0; j <= j1; j++) sum += worth[j * wide + i1]
        if (i1 > i0 && sum > most) { most = sum; best = [i0, j0, i1 + 1, j1 + 1] }
      }
    }
    if (!best) break
    for (let j = best[1]; j < best[3]; j++) for (let i = best[0]; i < best[2]; i++) met[j * wide + i] = 2
    // The first metre from the edge says nothing, so go on to it.
    const r = best.map((value, k) => value + low[k % 2])
    for (const k of [0, 1, 2, 3]) {
      const way = k > 1 ? 1 : -1, at = by => { const spot = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; spot[k % 2] = r[k] + way * by; return holds(...spot) }
      let by = -1
      while (by < 1.5 && at(by)) by += .05
      if (by < 1.5) r[k] += way * by
    }
    if (r[2] - r[0] > 1.6 && r[3] - r[1] > 1.6) found.push(r)
  }
  return found
}

/** A deck behind the house is as flat as a low roof, but nobody could stand below it. */
function withoutDecks({ blocks, angle }, near) {
  if (blocks.length < 2) return blocks
  const c = Math.cos(angle), s = Math.sin(angle), [mx, my] = near.middle, heights = blocks.map(() => [])
  for (const [x, y, up, above] of near.points) {
    const u = (x - mx) * c + (y - my) * s, v = (y - my) * c - (x - mx) * s
    let most = .35, mine = -1
    blocks.forEach(({ r: [x0, y0, x1, y1], planes }, i) => { const off = u > x0 && u < x1 && v > y0 && v < y1 ? Math.abs(heightOf(planes, u, v) - up) : 1; if (off < most) { most = off; mine = i } })
    if (mine >= 0) heights[mine].push(above)
  }
  return blocks.filter(({ planes }, i) => { const list = heights[i].sort((a, b) => a - b), flat = planes.every(([a, b]) => Math.hypot(a, b) < .05); return !list.length || list[list.length >> 1] > 2 && !(flat && list[list.length >> 2] < 2.05) })
}

/**
 * ring: the outline on the map, moved to where the scan has the house. near: { middle, points: [x, y, height, height above the ground, a last return that
 * isn't ground], every }, where only each so many-th point counts for walls and slopes. others: outlines of the neighbours.
 * Returns { angle, middle, blocks: [{ r: [u0, v0, u1, v1], planes: [[a, b, c], ...] }], on, chimneys: [[u, v, top], ...], open: [r, ...] }, or undefined. r goes to the edge of the roof, heights are the scan's,
 * and on says how many of the points lie on what was built.
 */
export function blocksOf(ring, all, others = []) {
  const near = all.every > 1 ? { middle: all.middle, points: Array.from({ length: Math.floor(all.points.length / all.every) }, (_, i) => all.points[Math.floor(i * all.every)]) } : all
  const angle = mainAngle(ring), first = measured(ring, near, angle, 1.5, others)
  if (!first) return undefined
  let best = first
  if (first.on < .82) {
    // Outlines are often a few degrees off, and wings are missing from them.
    const fall = fallOf(first.points), worth = ({ on, blocks, points }) => on - .004 * blocks.length + .03 * Math.log(points.count / first.points.count)
    for (const [turn, reach] of [[fall, 1.5], [0, 3.2], [fall, 3.2]]) {
      if (turn === undefined) continue
      const again = measured(ring, near, angle + turn, reach, others)
      if (again && worth(again) > worth(best)) best = again
    }
  }
  const { on, seen } = best, blocks = withoutDecks(best, near)
  if (!blocks.length) return undefined
  best = { ...best, blocks }
  return { angle: best.angle, middle: near.middle, blocks, on, seen, chimneys: chimneysOn(best, all), open: openOn(best, all) }
}
