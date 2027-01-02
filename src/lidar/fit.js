// Finds the roof of a house in the laser points over its footprint.
import { wings } from '../city/roofs.js'

const CLOSE = .22 // metres between a point and the roof it belongs to
const median = values => {
  if (!values.length) return NaN
  const sorted = Float32Array.from(values).sort()
  return sorted[sorted.length >> 1]
}

function inside(ring, x, y) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit
  }
  return hit
}

/** Points in square bins, so that each house only looks at its own. */
export class Bins {
  constructor({ east, north, first, kind }, above, cell = 8) {
    this.cell = cell
    this.bins = new Map()
    this.points = { east, north, above, first, kind }
    for (let i = 0; i < above.length; i++) {
      const key = Math.floor(east[i] / cell) * 65536 + Math.floor(north[i] / cell)
      const bin = this.bins.get(key)
      if (bin) bin.push(i)
      else this.bins.set(key, [i])
    }
  }

  /** [east, north, height above ground, whether the pulse stopped there, whether the scan calls it a building] of every point in a box. */
  within(x0, y0, x1, y1) {
    const { east, north, above, first, kind } = this.points
    return this.select(x0, y0, x1, y1, k => [east[k], north[k], above[k], first[k] === 1, kind[k] === 6])
  }

  /** What `take` makes of the number of every point in a box. */
  select(x0, y0, x1, y1, take) {
    const { cell } = this, { east, north } = this.points, found = []
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
      for (const k of this.bins.get(i * 65536 + j) ?? []) if (east[k] >= x0 && east[k] <= x1 && north[k] >= y0 && north[k] <= y1) found.push(k)
    }
    // In the order of the scan, not of the bins, which lie differently for each landing spot.
    return Array.from(Int32Array.from(found).sort(), take)
  }
}

const boundsOf = ring => ring.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity])

/** How far the footprints lie from the roofs in the scan, as one shift for the whole neighbourhood. */
export function drift(rings, bins, limit = 4) {
  const votes = new Map()
  for (const ring of rings) {
    const [x0, y0, x1, y1] = boundsOf(ring)
    const points = bins.within(x0 - limit - 2, y0 - limit - 2, x1 + limit + 2, y1 + limit + 2)
    if (points.length < 40) continue
    for (let dx = -limit; dx <= limit; dx++) for (let dy = -limit; dy <= limit; dy++) {
      let score = 0
      // Roof points belong inside the walls, and ground points outside.
      for (let i = 0; i < points.length; i += 3) {
        const [x, y, z] = points[i]
        if (z > 7) continue
        score += inside(ring, x - dx, y - dy) === z > 2 ? 1 : -1
      }
      const key = `${dx},${dy}`
      votes.set(key, (votes.get(key) ?? 0) + score / points.length)
    }
  }
  let best = [0, 0], most = -Infinity
  for (const [key, score] of votes) {
    const shift = key.split(',').map(Number)
    const value = score - Math.hypot(...shift) * .02
    if (value > most) {
      most = value
      best = shift
    }
  }
  return best
}

/** Where the roof of one house really lies: footprints traced from pictures are off by a metre or two, each its own way. */
function settle(ring, points, reach) {
  const useful = points.filter(([,, z]) => z < 14)
  const stride = Math.max(1, useful.length / 220)
  const count = Math.floor(useful.length / stride)
  const tries = []
  let most = -Infinity
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    let score = 0
    for (let i = 0; i < count; i++) {
      const point = useful[Math.floor(i * stride)]
      if (inside(ring, point[0] - dx, point[1] - dy)) score += point[2] > 1.8 ? 1 : -1.5
    }
    score *= 1 - Math.hypot(dx, dy) * .02
    tries.push([dx, dy, score])
    most = Math.max(most, score)
  }
  if (most <= 0) return [0, 0]
  // The eaves reach past the walls, so several places do about equally well. The middle one is right.
  let x = 0, y = 0, n = 0
  for (const [dx, dy, score] of tries) {
    const weight = Math.max(0, score / most - .94)
    x += dx * weight; y += dy * weight; n += weight
  }
  return [x / n, y / n]
}

// How far up the slope a spot is, from 0 at the eave to 1 at the ridge. u and v run from the middle
// of the rectangle, U and V are half its sides.
const SHAPES = {
  flat: () => 0,
  gable: (u, v, U, V) => 1 - Math.abs(v) / V,
  cross: (u, v, U) => 1 - Math.abs(u) / U,
  hip: (u, v, U, V) => Math.min(V - Math.abs(v), U - Math.abs(u)) / Math.min(U, V),
  // One slope, rising to the left or the right of the ridge line or towards one of its ends.
  shedLeft: (u, v, U, V) => (1 + v / V) / 2,
  shedRight: (u, v, U, V) => (1 - v / V) / 2,
  shedFar: (u, v, U) => (1 + u / U) / 2,
  shedNear: (u, v, U) => (1 - u / U) / 2,
}

/** The line z = low + rise * t that most points lie on, whatever trees hang over it. */
function line(samples, flat) {
  let best
  const count = samples.length
  let seed = 7
  const next = () => (seed = seed * 16807 % 2147483647) % count
  const judge = (low, rise) => {
    let good = 0, above = 0
    for (const [t, z] of samples) {
      const off = z - low - rise * t
      if (Math.abs(off) < CLOSE) good += 1 - Math.abs(off) / CLOSE * .5
      else if (off > 0) above++
    }
    return { low, rise, good, above }
  }
  for (let tries = 0; tries < (flat ? 24 : 90); tries++) {
    const a = samples[next()]
    let low = a[1], rise = 0
    if (!flat) {
      const b = samples[next()]
      if (Math.abs(a[0] - b[0]) < .3) continue
      rise = (b[1] - a[1]) / (b[0] - a[0])
      low = a[1] - rise * a[0]
      if (rise < .25 || rise > 9) continue
    }
    if (low < 1.4 || low > 30) continue
    const found = judge(low, rise)
    if (!best || found.good > best.good) best = found
  }
  if (!best) return undefined
  // Settle on the least squares line through the points that agree.
  for (let pass = 0; pass < 3; pass++) {
    let n = 0, st = 0, sz = 0, stt = 0, stz = 0
    for (const [t, z] of samples) {
      if (Math.abs(z - best.low - best.rise * t) > CLOSE * 1.3) continue
      n++; st += t; sz += z; stt += t * t; stz += t * z
    }
    if (n < 5) break
    const spread = n * stt - st * st
    const rise = flat || spread < 1e-6 ? 0 : (n * stz - st * sz) / spread
    const found = judge((sz - rise * st) / n, rise)
    if (found.good < best.good) break
    best = found
  }
  return best
}

/** The line that lies nearest to all the points, for roofs too broken up to follow one plane. */
function nearest(samples, flat) {
  let low = 0, rise = 0
  let weights = new Float32Array(samples.length).fill(1), off
  for (let pass = 0; pass < 8; pass++) {
    let n = 0, st = 0, sz = 0, stt = 0, stz = 0
    samples.forEach(([t, z], i) => {
      const w = weights[i]
      n += w; st += w * t; sz += w * z; stt += w * t * t; stz += w * t * z
    })
    const spread = n * stt - st * st
    rise = flat || spread < 1e-6 ? 0 : (n * stz - st * sz) / spread
    low = (sz - rise * st) / n
    off = samples.map(([t, z]) => Math.abs(z - low - rise * t))
    weights = off.map(value => 1 / Math.max(.1, value))
  }
  return { low, rise, off: off.reduce((sum, value) => sum + Math.min(value, 2), 0) / off.length }
}

function estimate(spots, U, V) {
  let best
  for (const shape of ['flat', 'gable', 'hip', 'cross']) {
    const samples = spots.map(([u, v, z]) => [SHAPES[shape](u, v, U, V), z])
    const found = nearest(samples, shape === 'flat')
    if (found.low < 1.9 || found.rise < 0 || found.rise > 9) continue
    const score = found.off * { flat: 1.15, gable: 1, hip: 1, cross: 1.12 }[shape]
    if (!best || score < best.score) best = { ...found, shape, score, near: samples.filter(([t, z]) => Math.abs(z - found.low - found.rise * t) < .7).length / samples.length }
  }
  return best && best.near > .55 ? best : undefined
}

/** Only the size of a roof with too many corners for one shape: its edge, its top, and whether the ends slope as well. */
function sizeOnly(spots, U, V) {
  const heights = list => median(list.map(spot => spot[2]))
  const sides = spots.filter(([u, v]) => V - Math.abs(v) < 1.6 && U - Math.abs(u) > 1.6)
  const ends = spots.filter(([u, v]) => U - Math.abs(u) < 1.6 && Math.abs(v) < V * .5)
  if (sides.length < 6 || ends.length < 3) return undefined
  const ridge = [...spots.map(spot => spot[2])].sort((a, b) => a - b)[Math.floor(spots.length * .93)]
  const edge = heights(sides), rise = (ridge - edge) / Math.max(.4, 1 - 1 / V)
  const low = ridge - rise
  if (low < 1.9 || rise < 0 || rise > 9 || rise / V > 1.6) return undefined
  return { low, rise, shape: rise < .5 ? 'flat' : heights(ends) > low + rise * .55 ? 'gable' : 'hip' }
}

/**
 * One slope over a whole house is rare, and low where there is one. A steep one that fits only half of the points is a gable with its ridge
 * off the middle, or with trees over one side, and would get a blank wall up to the ridge.
 */
const leans = ({ rise }, off) => rise < 3 && off.filter(value => Math.abs(value) < CLOSE * 1.5).length > off.length * .65

function fitRectangle(points, { x0, x1, y0, y1 }, patience) {
  const alongX = x1 - x0 >= y1 - y0
  const U = (alongX ? x1 - x0 : y1 - y0) / 2, V = (alongX ? y1 - y0 : x1 - x0) / 2
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const spots = []
  for (const [x, y, z, solid] of points) {
    const u = alongX ? x - cx : y - cy, v = alongX ? y - cy : x - cx
    if (Math.abs(u) < U - .35 && Math.abs(v) < V - .35 && z > 1.4) spots.push([u, v, z, solid])
  }
  if (spots.length < Math.max(12, U * V * 4 * .25)) return undefined
  let best
  for (const [shape, slope] of Object.entries(SHAPES)) {
    const found = line(spots.map(([u, v, z]) => [slope(u, v, U, V), z]), shape === 'flat')
    if (!found || shape.startsWith('shed') && !leans(found, spots.map(([u, v, z]) => z - found.low - found.rise * slope(u, v, U, V)))) continue
    // A plainer or commoner roof wins when the points can hardly tell them apart.
    const score = found.good * ({ flat: .97, gable: 1, hip: 1, cross: .93 }[shape] ?? .85)
    if (!best || score > best.score) best = { ...found, shape, score }
  }
  const agree = best && spots.filter(([u, v, z]) => Math.abs(z - best.low - best.rise * SHAPES[best.shape](u, v, U, V)) < CLOSE * 1.5).length / spots.length
  let rough = false
  if (!best || agree < .55) {
    // Dormers, porches and crossing gables. The nearest simple roof still has the right size, as
    // long as this is a roof. Treetops let the pulses through, so only those that stopped count.
    const firm = spots.filter(spot => spot[3])
    const guess = firm.length > Math.max(14, spots.length * .4) && (estimate(firm, U, V) ?? (firm.length > spots.length * .75 && sizeOnly(firm, U, V)))
    if (guess) {
      best = guess
      rough = true
    }
  }
  if (!best) return undefined
  const slope = SHAPES[best.shape]
  const off = spots.map(([u, v, z]) => Math.abs(z - best.low - best.rise * slope(u, v, U, V)))
  const close = off.filter(value => value < CLOSE * 1.5)
  // Still nothing like the points: a treetop, or a building with a story of its own.
  if (rough && median(off) > patience) return undefined
  return { ...best, rough, alongX, share: close.length / spots.length, error: median(close), off: median(off), count: spots.length }
}

/**
 * A house, measured. ring: its footprint in metres, shift: where the scan has it.
 * Returns { eave, ridge, shape, turn, wings } with heights in metres above the ground around it, or
 * undefined where the scan shows no roof there or none that these shapes can follow.
 * turn is the direction of the ridge in radians, east to north. shape is 'gable', 'hip', 'flat' or 'shed'.
 * wings lie in the same order as the rectangles that wings() in roofs.js finds, undefined where a wing
 * could not be measured. alongX: its ridge follows the x axis of the turned rectangles, high: the side
 * (1 or -1 along the other axis) that a shed roof rises to. rough: only its size is right, not each slope.
 */
const STOREY = 2.8

/**
 * Builders put the eaves of one house at one height, or a whole storey lower over a garage or a porch.
 * A wing with dormers or trees over it is measured badly, so it keeps its height and takes the rest from the house.
 */
export function agree(parts, rectangles) {
  const size = ({ x0, x1, y0, y1 }) => (x1 - x0) * (y1 - y0)
  const votes = parts.flatMap((part, i) => part ? [[part.eave, size(rectangles[i]) * (part.rough ? part.share : part.share + .4) * (i ? 1 : 1.5)]] : []).sort((a, b) => a[0] - b[0])
  const half = votes.reduce((sum, vote) => sum + vote[1], 0) / 2
  let seen = 0
  const [eave] = votes.find(vote => (seen += vote[1]) >= half)
  const sure = part => !part.rough && part.share > .55
  const shape = ['hip', 'gable'].includes(parts[0].shape) ? parts[0].shape : parts.find(part => part && ['hip', 'gable'].includes(part.shape))?.shape
  return parts.map((part, i) => {
    if (!part || sure(part)) return part
    const { x0, x1, y0, y1 } = rectangles[i], slim = Math.min(x1 - x0, y1 - y0)
    // A flat or leaning roof is only believed where it is plain to see, and over a slim part.
    if (!shape || !i && part.share > .5 && part.shape === 'flat') return part
    if (i && (slim < 2.6 || size(rectangles[i]) < 12)) return undefined
    const low = eave > 4.6 && part.eave < eave - 1.7 && part.ridge < eave + 1.2
    const level = low ? eave - STOREY : eave
    const alongX = part.share > .45 && part.alongX !== undefined ? part.alongX : x1 - x0 >= y1 - y0
    const reach = (alongX ? y1 - y0 : x1 - x0) / 2
    return { ...part, eave: level, ridge: level + Math.max(reach * .3, Math.min(reach * 1.05, part.ridge - level)), shape, alongX, high: undefined }
  })
}

export function fitRoof(ring, bins, shift = [0, 0]) {
  const { angle, rectangles, fit } = wings(ring)
  if (fit < .8) return undefined
  const [x0, y0, x1, y1] = boundsOf(ring)
  const c = Math.cos(angle), s = Math.sin(angle)
  const margin = 4
  const around = bins.within(x0 - margin + shift[0], y0 - margin + shift[1], x1 + margin + shift[0], y1 + margin + shift[1])
    .map(([x, y, z, solid, named]) => [x - shift[0], y - shift[1], z, solid, named])
  const [mx, my] = settle(ring, around, 4)
  let all = around.map(([x, y, z, solid, named]) => [x - mx, y - my, z, solid, named]).filter(([x, y]) => inside(ring, x, y))
    .map(([x, y, z, solid, named]) => [x * c + y * s, y * c - x * s, z, solid, named])
  // Scans that name their buildings settle what is roof and what is tree.
  const roofs = all.filter(point => point[4])
  if (roofs.length > 14 && roofs.length > all.filter(([,, z]) => z > 1.8).length * .5) {
    all = [...all.filter(([,, z]) => z <= 1.8), ...roofs.map(([x, y, z]) => [x, y, z, true])]
  }
  if (all.length < 14) return undefined
  // Bare ground inside the walls: the house was built after the scan, or stands somewhere else.
  if (all.filter(([,, z]) => z > 1.8).length < all.length * .6) return undefined
  const holds = ({ x0: a, x1: b, y0: d, y1: e }, x, y) => x > a - .2 && x < b + .2 && y > d - .2 && y < e + .2
  // Some scans do not say which pulses went on through leaves, so those need a closer likeness.
  const patience = around.some(point => !point[3]) ? 1.5 : .8
  const measured = rectangles.map((rectangle, index) => {
    const own = all.filter(([x, y]) => holds(rectangle, x, y))
    // Where wings run into each other the higher roof hides the lower one.
    const alone = own.filter(([x, y]) => !rectangles.some((other, k) => k !== index && holds(other, x, y)))
    return fitRectangle(alone.length > own.length * .45 ? alone : own, rectangle, patience)
  })
  const [main] = measured
  if (!main || !main.rough && main.share < .5) return undefined
  const usable = roof => roof && (roof.rough || roof.share >= .45) && roof.low + roof.rise > 1.9
  const roof = ({ low, rise, shape, alongX, share, rough }) => {
    const shed = shape.startsWith('shed'), across = ['cross', 'shedFar', 'shedNear'].includes(shape)
    const level = shape === 'flat' || rise < .45
    return { eave: level ? low + rise / 2 : low, ridge: level ? low + rise / 2 : low + rise, shape: level ? 'flat' : shed ? 'shed' : shape === 'hip' ? 'hip' : 'gable', alongX: across ? !alongX : alongX, share, rough, ...(shed && !level ? { high: shape === 'shedLeft' || shape === 'shedFar' ? 1 : -1 } : {}) }
  }
  if (!usable(main)) return undefined
  const parts = agree(measured.map(found => usable(found) ? roof(found) : undefined), rectangles)
  const { eave, ridge, shape, alongX } = parts[0]
  return { eave, ridge: Math.max(...parts.map(part => part?.ridge ?? 0)), shape, turn: angle + (alongX ? 0 : Math.PI / 2), wings: parts, share: main.share, rough: main.rough, off: main.off, moved: [mx, my], points: all.length }
}
