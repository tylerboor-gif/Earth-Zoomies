import { smooth } from '../live-ground/recipe.js'
import { fieldOf, lawnOf, pavingOf } from '../live-ground/plot-colours.js'

// The ground of a neighbourhood that no free photograph shows, drawn from the street map alone:
// what the photograph reader finds in the US (what grows, what is paved), from parks, squares, paths and plots.

/** What each kind of ground looks like. bare: 0 grows, 1 lies open. concrete: 0 asphalt, 1 pale slabs. */
export const GROUND = {
  lawn: 1, wood: 2, sand: 3, gravel: 4, square: 6, path: 7, road: 8, roof: 9, bed: 10, field: 11, open: 12, scrub: 13, walk: 14,
}

/** The ground a mapped area asks for, or nothing where the map says too little to draw. */
export function groundOf(layer, { class: kind, subclass }) {
  if (layer === 'landuse') {
    if (kind === 'cemetery' || kind === 'pitch') return 'lawn'
    if (kind === 'railway' || kind === 'playground') return 'gravel'
  }
  if (layer === 'landcover') {
    if (kind === 'wood') return 'wood'
    if (kind === 'farmland') return 'field'
    if (kind === 'sand' || subclass === 'sand' || subclass === 'beach') return 'sand'
    if (kind === 'rock') return 'open'
    if (kind === 'grass') return subclass === 'flowerbed' ? 'bed' : ['scrub', 'heath', 'grassland'].includes(subclass) ? 'scrub' : 'lawn'
  }
  if (layer === 'transportation') return kind === 'path' ? 'square' : kind === 'pier' ? 'path' : undefined
  return undefined
}

const paths = { footway: 2.2, pedestrian: 5, path: 1.6, cycleway: 2.2, steps: 2.4, bridleway: 1.8 }
export function pathWidth({ class: kind, subclass, brunnel, surface }) {
  if (kind === 'track') return 3
  return kind === 'path' && !brunnel ? (paths[subclass] ?? 0) * (surface === 'unpaved' ? .8 : 1) : 0
}

/** Later ones lie on top of earlier ones. */
export const ORDER = ['field', 'scrub', 'lawn', 'wood', 'open', 'sand', 'gravel', 'bed', 'square', 'walk', 'path', 'road', 'roof']
const HARD = ['square', 'walk', 'path', 'road', 'roof']

/** Adds one drawn layer. alpha: how much of each pixel it covers, 0 to 255, every fourth byte of RGBA. */
export function lay(name, alpha, { ground, edges }) {
  const code = GROUND[name], hard = HARD.includes(name)
  for (let i = 0; i < ground.length; i++) {
    const share = alpha[i * 4 + 3]
    if (!share) continue
    if (share > 127) ground[i] = code
    edges[i] = hard ? Math.max(edges[i], share) : Math.min(edges[i], 255 - share)
  }
}

/**
 * ground: one code for each pixel (0: nothing mapped), soft-edged paving comes from `edges` (0 to 255).
 * tint(x, y): the broad satellite colour there. Returns the three sheets the shader reads.
 */
export function mappedYards({ ground, edges, built, water, tint, width, height, metre }) {
  const count = width * height
  // How closely built the block is. Between the walls of a city lie yards of stone, in a suburb gardens.
  const dense = blurRect(built, width, height, Math.max(1, Math.round(22 * metre)))
  // Far from any house the ground is a field, whatever the map forgot to say.
  const lived = blurRect(built, width, height, Math.max(1, Math.round(80 * metre)))
  const soft = new Uint8ClampedArray(count * 4), hard = new Uint8ClampedArray(count * 4), paved = new Uint8Array(count)
  const noiseAt = (x, y, size) => {
    const u = x / metre / size, v = y / metre / size, i = Math.floor(u), j = Math.floor(v)
    const f = u - i, g = v - j, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g)
    return (hash(i, j) * (1 - s) + hash(i + 1, j) * s) * (1 - t) + (hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s) * t
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x, seen = tint(x / width, y / height)
      // A road through open country has no sidewalk.
      const kind = ground[i] === GROUND.walk && dense[i] < .05 ? 0 : ground[i]
      const lawn = lawnOf(seen), stone = pavingOf(seen)
      const patch = noiseAt(x, y, 26) * .6 + noiseAt(x, y, 7) * .4 - .5
      let grow = lawn, bare = .05, slab = stone, concrete = 60, share = kind || !ground[i] ? edges[i] / 255 : 0
      const yard = smooth(.20, .36, dense[i])
      if (kind === GROUND.wood) { grow = [lawn[0] * .74, lawn[1] * .68, lawn[2] * .72]; bare = .62 }
      else if (kind === GROUND.sand) { grow = [198, 180, 146]; bare = 1 }
      else if (kind === GROUND.gravel) { grow = [150, 142, 128]; bare = .9 }
      else if (kind === GROUND.bed) { grow = [104, 88, 66]; bare = .7 }
      else if (kind === GROUND.open) { grow = seen; bare = .85 }
      else if (kind === GROUND.field) { grow = fieldOf(seen); bare = .35 }
      else if (kind === GROUND.scrub) { grow = lawn.map((part, k) => part * .6 + seen[k] * .36); bare = .22 }
      else if (kind === GROUND.lawn) bare = .03
      else if (!kind) {
        // Nobody mapped it. The town around it decides.
        if (share < yard) share = yard
        concrete = 34
        const open = 1 - smooth(.008, .05, lived[i]), field = open > 0 ? fieldOf(seen) : seen
        grow = lawn.map((part, k) => (part * .8 + seen[k] * .18) * (1 - open * .85) + field[k] * open * .85)
        bare = .16
      }
      if (kind === GROUND.square) { slab = [stone[0] * 1.24 + 6, stone[1] * 1.21 + 4, stone[2] * 1.14]; concrete = 104 }
      else if (kind === GROUND.path || kind === GROUND.walk) { slab = [stone[0] * 1.16 + 8, stone[1] * 1.12 + 5, stone[2] * 1.02]; concrete = 84 }
      else if (kind === GROUND.road) { slab = [86, 86, 87]; concrete = 8 }
      else if (kind === GROUND.roof) { slab = stone.map(part => part * 1.08); concrete = 40; share = 1 }
      const light = 1 + patch * (bare < .3 ? .26 : .18)
      for (let k = 0; k < 3; k++) {
        soft[i * 4 + k] = grow[k] * light
        hard[i * 4 + k] = slab[k] * (1 + patch * .16)
      }
      soft[i * 4 + 3] = bare * 255
      hard[i * 4 + 3] = concrete
      paved[i] = water[i] ? 0 : share * 255
    }
  }
  return { soft: halve(soft, width, height), hard: halve(hard, width, height), paved }
}

const hash = (i, j) => {
  let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0
  n = Math.imul(n ^ n >>> 13, 1274126177)
  return ((n ^ n >>> 16) >>> 0) / 4294967296
}

function blurRect(values, width, height, radius) {
  let from = Float32Array.from(values), to = new Float32Array(from.length)
  const line = (start, step, length) => {
    let sum = 0
    for (let k = -radius; k < length; k++) {
      const enters = k + radius, leaves = k - radius - 1
      if (enters < length) sum += from[start + enters * step]
      if (leaves >= 0) sum -= from[start + leaves * step]
      if (k >= 0) to[start + k * step] = sum / (Math.min(length - 1, k + radius) - Math.max(0, k - radius) + 1)
    }
  }
  for (let y = 0; y < height; y++) line(y * width, 1, width)
  ;[from, to] = [to, from]
  for (let x = 0; x < width; x++) line(x, width, height)
  return to
}

/** Colours need half the detail the edge of the paving does. */
function halve(data, width, height) {
  const w = width >> 1, h = height >> 1, result = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w * 4; x++) {
      const i = y * 2 * width * 4 + (x >> 2) * 8 + (x & 3), down = width * 4
      result[y * w * 4 + x] = (data[i] + data[i + 4] + data[i + down] + data[i + down + 4]) / 4
    }
  }
  return result
}
