// Decides which plant stands where in a square of living ground. Pure arithmetic, so it runs in a worker and in the tests.
import { FAR_CELL, REGION, TREE_CELL, clamp, degreeMetres, noise, smooth } from '../live-ground/recipe.js'
import { floraAt, pick } from './climate.js'
import { KIND, SPECIES, packTree } from './species.js'

const TREE_SPACING = 11.5
// In closed forest near the player the crowns touch.
const FOREST_SPACING = 8.2
// No guessed tree stands closer than this to a tree that is known to be there.
const ELBOW_ROOM = 7
// With this many mapped trees in a block, whoever mapped it did not leave any out.
const BLOCK = 100
const WELL_MAPPED = 12
const CONIFERS = new Set([KIND.pine, KIND.spruce, KIND.cypress])

// Near the sea and on lone mountains it lies much lower than in the heart of a continent: [south, north, west, east, metres less].
const LOWER = [
  [30, 42, 128, 146, 900], [42, 46, 138, 149, 1200], [43, 49, 5, 17, 250], [42, 43.3, -2, 3.5, 450], [36, 42, 8, 24, 900], [27, 30, -19, -13, 1600], [50, 61, -11, 2, 900], [63, 67, -25, -13, 400],
  [41, 48, -76, -66, 1200], [42, 60, -130, -120.6, 400], [18, 23, -161, -154, 1000], [-48, -34, 166, 179, 1400], [-44, -40, 144, 149, 1500], [-56, -38, -76, -66, 1100],
]
const lowerBy = (lat, lon) => LOWER.find(([south, north, west, east]) => lat > south && lat < north && lon > west && lon < east)?.[4]

/** Metres above the sea up to which trees grow. */
export function treeLine(lat, lon) {
  return Math.max(200, (lat > -30 && lat < 30 ? 3900 : 3900 - (Math.abs(lat) - 30) * 88) - (lowerBy(lat, lon) ?? 0))
}

/** How likely a tree or a shrub is, from the satellite's colour and the mapped land cover. */
export function growth({ red, green, blue, wood, grass, urban, farm, height, steep, lat, lon }) {
  const tone = (red * .3 + green * .5 + blue * .2) / 255
  const green2 = clamp((green - red * .62 - blue * .38) / 255 * 13)
  const dark = 1 - smooth(.25, .40, tone)
  let chance = green2 * dark * .92
  if (wood > .5) chance = Math.max(chance, .93 * (1 - smooth(.42, .62, tone)))
  chance = Math.max(chance, grass * .10)
  chance *= 1 - farm * .93
  chance = Math.max(chance * (1 - urban * .45), urban * green2 * .30)
  chance *= 1 - smooth(.9, 1.5, steep)
  chance *= 1 - smooth(-160, 120, height - treeLine(lat, lon))
  // Dry country: scattered low shrubs, until it is too bright and bare to hold any.
  const dry = clamp((red - blue) / 255 * 5) * (1 - green2 * .6) * smooth(.16, .28, tone) * (1 - smooth(.50, .62, tone))
  const shrub = dry * .30 * (1 - farm) * (1 - urban) * (1 - smooth(.5, .9, steep))
  return { chance, shrub }
}

/** The crown colour that the satellite sees from far above, as lightness and warmth around .5. */
export function satelliteLeaves({ red, green, blue }) {
  return { light: clamp(.5 + ((red * .3 + green * .5 + blue * .2) / 255 - .20) * 2.2), warm: clamp(.5 + (red / Math.max(green, 1) - .86) * 1.4) }
}

/** Which of the world's plants one tree is, and how tall. `site` may already know part of the answer. */
export function choosePlant(flora, spot, { lat, lon }, rolls, site) {
  const town = !site?.wood && (spot.urban > .2 || site && spot.wood <= .5)
  // Down by the sea grows what grows in any lowland, even where the tree line is near.
  const alpine = smooth(-1500, -350, spot.height - treeLine(lat, lon)) * (lowerBy(lat, lon) ? smooth(0, 500, spot.height) : 1)
  const running = town ? flora.town : flora.wood
  const width = (site?.radius ?? 0) * 2 || site?.crown
  const fitting = kind => {
    const { height: [low, high], spread } = SPECIES[kind], tall = width / spread
    return Math.abs(Math.log(tall / clamp(tall, low * .5 * flora.tall, high * flora.tall)))
  }
  let kind = site?.kind
  if (kind === undefined) {
    const from = rolls.alpine < alpine ? flora.alpine : running
    kind = pick(from, rolls.kind)
    let miss = width ? fitting(kind) : 0
    // A crown of a known width, or known needles, rules some kinds out. Try a few others from the same place.
    for (let i = 1; i < 7 && (miss > .12 || site?.needles !== undefined && CONIFERS.has(kind) !== site.needles); i++) {
      const other = pick(from, (rolls.kind + i * .381966) % 1)
      const fits = site?.needles === undefined || CONIFERS.has(other) === site.needles
      const otherMiss = width ? fitting(other) : 0
      if (fits && (otherMiss < miss || CONIFERS.has(kind) !== site?.needles && site?.needles !== undefined)) [kind, miss] = [other, otherMiss]
    }
    if (site?.needles !== undefined && CONIFERS.has(kind) !== site.needles) kind = site.needles ? KIND.pine : KIND.linden
  }
  const { height: [low, high], spread, low: bush } = SPECIES[kind]
  // Street and yard trees are kept smaller than those in a forest.
  const usual = bush ? 1 : flora.tall * (town ? .78 : 1) * (1 - alpine * .45)
  let height = site?.height ?? (width ? width / spread : (low + (high - low) * rolls.age) * usual)
  if (!site?.height && width) height = clamp(height, low * .55, high * 1.12 * Math.max(1, flora.tall))
  return { kind, height }
}

/** A quick look-up of things that already stand somewhere, by metres east and south. */
function crowd(sites) {
  // Cells from a little before the square to a little behind it. Every spot of a wood asks for nine of them.
  const columns = Math.ceil(REGION / ELBOW_ROOM) + 6, near = new Array(columns * columns).fill(undefined), blocks = new Map()
  const key = (x, y) => x * 40000 + y
  for (const site of sites) {
    const x = site.u * REGION, y = site.v * REGION
    const column = Math.floor(x / ELBOW_ROOM) + 3, row = Math.floor(y / ELBOW_ROOM) + 3
    if (column >= 0 && row >= 0 && column < columns && row < columns) (near[row * columns + column] ??= []).push(x, y, Math.max(site.mapped ? ELBOW_ROOM : 0, (site.radius ?? 0) * 1.25, 4.5))
    if (!site.mapped) continue
    const block = key(Math.floor(x / BLOCK), Math.floor(y / BLOCK))
    blocks.set(block, (blocks.get(block) ?? 0) + 1)
  }
  return {
    taken(x, y) {
      const column = Math.floor(x / ELBOW_ROOM) + 3, row = Math.floor(y / ELBOW_ROOM) + 3
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const list = near[(row + j) * columns + column + i]
          if (!list) continue
          for (let k = 0; k < list.length; k += 3) if (Math.hypot(list[k] - x, list[k + 1] - y) < list[k + 2]) return true
        }
      }
      return false
    },
    wellMapped: (x, y) => (blocks.get(key(Math.floor(x / BLOCK), Math.floor(y / BLOCK))) ?? 0) >= WELL_MAPPED,
  }
}

/**
 * Bring the known trees together, best evidence first: the map, then crowns in the photograph,
 * then rows along streets. `settle` moves a trunk off a road or a roof, or refuses it.
 * heightAt(u, v), if there is a laser survey, measures the crown over a spot in metres.
 * Everything is { u, v } over the square, with whatever is known: kind, needles, height, crown, radius, light, warm.
 */
export function gatherSites({ mapped = [], crowns = [], rows = [], settle = site => site, heightAt }) {
  const first = []
  const taken = new Set()
  for (const site of mapped) {
    // Two mappers, or a row and its trees, may have drawn the same one.
    const key = Math.round(site.u * REGION / 2.5) * 65536 + Math.round(site.v * REGION / 2.5)
    if (site.u <= 0 || site.v <= 0 || site.u >= 1 || site.v >= 1 || taken.has(key)) continue
    taken.add(key)
    first.push(settle({ ...site, mapped: true }) ?? { ...site, mapped: true })
  }
  // A crown seen in the photograph gives its width and colour to the mapped tree under it.
  const seen = new Map(), cell = 6
  const key = (x, y) => Math.floor(x / cell) * 40000 + Math.floor(y / cell)
  for (const crown of crowns) seen.set(key(crown.u * REGION, crown.v * REGION), crown)
  for (const site of first) {
    let best, least = 5
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const crown = seen.get(key(site.u * REGION + i * cell, site.v * REGION + j * cell))
        const away = crown && Math.hypot(crown.u - site.u, crown.v - site.v) * REGION
        if (away < least) [best, least] = [crown, away]
      }
    }
    if (best) Object.assign(site, { light: best.light, warm: best.warm, radius: site.crown ? site.crown / 2 : best.radius })
  }
  const known = crowd(first)
  const sites = first
  for (const list of [crowns, rows]) {
    for (const candidate of list) {
      const x = candidate.u * REGION, y = candidate.v * REGION
      if (candidate.u <= 0 || candidate.v <= 0 || candidate.u >= 1 || candidate.v >= 1) continue
      if (known.taken(x, y) || known.wellMapped(x, y) && !(candidate.radius > 3)) continue
      const site = settle(candidate)
      if (site) sites.push(site)
    }
  }
  if (heightAt) {
    for (const site of sites) {
      const height = heightAt(site.u, site.v)
      if (height > 2 && height < 80) site.height ??= height
    }
  }
  return sites
}

/**
 * Plant the square. Unknown ground gets sites from one jittered lattice for the whole planet,
 * so a tree keeps its spot when the next region takes over.
 *
 * known.sites: trees that are really there, from gatherSites. known.leavesAt(u, v): how leafy the
 * photograph is, or nothing outside it. known.colourAt(u, v): its leaf colour. known.cells: the map of floras.
 */
export function plantTrees(place, sample, budget, { sites = [], leavesAt, colourAt, photoBox, cells } = {}) {
  const metres = degreeMetres(place.lat)
  const columns = REGION / TREE_CELL
  const buckets = Array.from({ length: columns * columns }, () => [])
  // Ecoregions change slowly, so ask once for each kilometre.
  const floras = Array.from({ length: 256 }, (_, i) => floraAt(cells,
    place.lat + (.5 - ((i >> 4) + .5) / 16) * REGION / metres.north, place.lon + ((i & 15) + .5 - 8) / 16 * REGION / metres.east))
  const floraOf = (u, v) => floras[(Math.min(15, Math.floor(v * 16)) << 4) + Math.min(15, Math.floor(u * 16))]
  const known = crowd(sites)
  let planted = 0
  const rolls = {}

  const put = (u, v, spot, a, b, roll, site, shrub) => {
    const flora = floraOf(u, v)
    rolls.age = noise(b, a + 53)
    rolls.alpine = noise(a + 13, b + 3)
    // Neighbours are often of one kind, as they are in a real wood or along one street.
    const wide = site?.mapped ? 16 : 6
    const stand = noise(Math.floor(a / wide) + 91, Math.floor(b / wide) + 17)
    rolls.kind = noise(a + 211, b + 5) < (site?.mapped ? .72 : .42) ? stand : noise(a + 29, b + 131)
    let plant
    if (shrub) {
      const kind = pick(flora.open, rolls.kind), { height: [low, high], low: bush } = SPECIES[kind]
      plant = { kind, height: bush ? low + (high - low) * rolls.age ** 1.6 : low * (.6 + rolls.age * .5) * flora.tall }
    } else plant = choosePlant(flora, spot, place, rolls, site)
    const colour = site?.light !== undefined ? site : satelliteLeaves(spot)
    const vary = noise(a + 7, b + 401) - .5, other = noise(b + 7, a + 401) - .5
    const known = site?.light !== undefined ? .8 : .55
    const light = clamp(.5 + (colour.light - .5) * known + vary * .34)
    const warm = clamp(flora.warm + (colour.warm - .5) * known + other * .34)
    const x = Math.round(u * 65535), y = Math.round(v * 65535)
    const bucket = Math.min(columns - 1, Math.floor(y / 65535 * columns)) * columns + Math.min(columns - 1, Math.floor(x / 65535 * columns))
    const packed = packTree(x, y, { ...plant, seed: noise(a, b), sun: spot.sun, light, warm })
    buckets[bucket].push(packed[0], packed[1], packed[2], packed[3], roll)
    planted++
  }

  // Far above the tree line the photograph's dark spots are rocks. Only what the map names grows there.
  const line = treeLine(place.lat, place.lon) + (lowerBy(place.lat, place.lon) ? 200 : 600)
  const tooHigh = spot => !(spot.wood > .5) && spot.height > line

  for (const site of sites) {
    const spot = sample(site.u, site.v, true)
    if (!spot || !site.mapped && tooHigh(spot)) continue
    // Numbers that stay the same whichever region this tree is planted from.
    const a = Math.round((place.lon + (site.u - .5) * REGION / metres.east) * 5e4), b = Math.round((place.lat + (.5 - site.v) * REGION / metres.north) * 5e4)
    put(site.u, site.v, spot, a, b, noise(a + 401, b + 77), site)
  }

  const lattice = (spacing, box, close) => {
    const spacingLat = spacing / 111195
    const perRow = Math.round(360 * degreeMetres(Math.round(place.lat)).east / spacing)
    const spacingLon = 360 / perRow
    const north = place.lat + (.5 - box[1]) * REGION / metres.north, south = place.lat + (.5 - box[3]) * REGION / metres.north
    const west = place.lon + (box[0] - .5) * REGION / metres.east, east = place.lon + (box[2] - .5) * REGION / metres.east
    for (let row = Math.ceil(south / spacingLat); row <= Math.floor(north / spacingLat); row++) {
      for (let column = Math.ceil(west / spacingLon); column <= Math.floor(east / spacingLon); column++) {
        const seed = noise(column, row), other = noise(row + 7919, column)
        const u = ((column + seed * .84 - .42) * spacingLon - place.lon) * metres.east / REGION + .5
        const v = .5 - ((row + other * .84 - .42) * spacingLat - place.lat) * metres.north / REGION
        if (u <= 0 || v <= 0 || u >= 1 || v >= 1) continue
        const inPhoto = photoBox && u > photoBox[0] && u < photoBox[2] && v > photoBox[1] && v < photoBox[3]
        const leaves = inPhoto ? leavesAt(u, v) : undefined
        // Each spot belongs to one of the two lattices: the photograph's, or the wide one.
        if (close && !(leaves >= .5)) continue
        // Low desert shrubs are too small for the photograph to tell, so there the climate says how many there are.
        const desert = leaves === undefined ? 1 : Math.min(1, floraOf(u, v).cover[3] * 1.3)
        if (!close && (!desert || leaves >= .5)) continue
        const x = u * REGION, y = v * REGION
        if (sites.length && (known.taken(x, y) || known.wellMapped(x, y))) continue
        const spot = sample(u, v)
        if (!spot || close && tooHigh(spot)) continue
        const roll = noise(column + 401, row + 77)
        if (close) {
          // The photograph shows leaves here but no single crown: closed forest.
          if (roll < .94) put(u, v, spot, column, row, roll, { ...colourAt(u, v), wood: true })
          continue
        }
        const { chance, shrub } = growth({ ...spot, lat: place.lat, lon: place.lon })
        if (leaves === undefined && roll < chance) put(u, v, spot, column, row, roll)
        else if (roll <= (leaves === undefined ? chance + shrub : shrub * desert)) put(u, v, spot, column, row, roll, undefined, true)
      }
    }
  }
  if (photoBox) lattice(FOREST_SPACING, photoBox, true)
  lattice(TREE_SPACING, [0, 0, 1, 1], false)

  // When a region is all forest, thin it evenly instead of dropping one corner.
  const keep = Math.min(1, budget / Math.max(1, planted))
  const pack = groups => {
    const packed = new Uint16Array(planted * 4)
    let end = 0
    for (const group of groups) {
      const order = []
      for (let i = 0; i < group.length; i += 5) if (keep === 1 || group[i + 4] * 7919 % 1 < keep) order.push(i)
      // Random order, so any first part of a group is evenly spread.
      const rank = i => group[i + 4] * 104729 % 1
      order.sort((a, b) => rank(a) - rank(b))
      for (const i of order) for (let k = 0; k < 4; k++) packed[end++] = group[i + k]
    }
    return packed.slice(0, end)
  }
  const blocks = REGION / FAR_CELL, inBlock = FAR_CELL / TREE_CELL
  const merged = Array.from({ length: blocks * blocks }, () => [])
  buckets.forEach((bucket, index) => {
    const block = merged[Math.floor(Math.floor(index / columns) / inBlock) * blocks + Math.floor(index % columns / inBlock)]
    for (let i = 0; i < bucket.length; i++) block.push(bucket[i])
  })
  return { trees: pack(buckets), farTrees: pack(merged) }
}

/**
 * Trees beside the streets of a town, where neither the map nor a photograph shows any.
 * A street is { points: [[x, y]] in metres over the square, half: half its width, seed: 0 to 1 }.
 */
export function streetRows(streets) {
  const rows = []
  for (const { points, half, seed } of streets) {
    // Not every street has trees, and some have them on one side only.
    if (seed > .55) continue
    const spacing = 9 + seed * 9, away = half + 2.6, sides = seed < .38 ? [-1, 1] : [seed < .46 ? -1 : 1]
    let rest = spacing * .6, count = 0
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], length = Math.hypot(bx - ax, by - ay)
      let along = rest
      for (; along < length; along += spacing) {
        const t = along / length, nx = -(by - ay) / length * away, ny = (bx - ax) / length * away
        for (const side of sides) {
          if (noise(Math.floor(seed * 1e6), ++count) > .84) continue
          rows.push({ u: (ax + (bx - ax) * t + nx * side) / REGION, v: (ay + (by - ay) * t + ny * side) / REGION })
        }
      }
      rest = along - length
    }
  }
  return rows
}

/** The kinds in the two prepared places, whose trees were baked as conifer or oak. For upgradeTrees. */
export function bakedKind(placeId) {
  if (placeId === 'canyon') {
    // Ponderosa on the rims, pinyon and juniper below them, and brush on the terraces.
    return ({ broad, height, seed }) => height < 2.2 ? KIND.sagebrush : height > 10 ? KIND.pine
      : broad ? (seed < .55 ? KIND.olive : KIND.shrub) : seed < .5 ? KIND.olive : seed < .78 ? KIND.cypress : KIND.pine
  }
  return ({ broad, height, seed }) => broad ? (height < 2.5 ? KIND.shrub : KIND.oak) : seed < .34 ? KIND.pine : KIND.spruce
}

