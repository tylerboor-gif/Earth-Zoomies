// The kinds of tree and shrub the game can draw, and how one planted tree is
// packed. Runs in workers and tests, so nothing here may touch the page.
//
// tools/plants bakes one model for each, in this order: the position in this
// list is the number stored with every tree.
export const SPECIES = [
  // Heights in metres are the usual range of grown trees. `spread` is crown width over height.
  { id: 'oak', height: [10, 22], spread: 1.05, broad: true },
  { id: 'maple', height: [9, 20], spread: .80, broad: true },
  { id: 'linden', height: [9, 22], spread: .66, broad: true },
  { id: 'locust', height: [9, 18], spread: .92, broad: true },
  { id: 'birch', height: [9, 20], spread: .46, broad: true },
  { id: 'pine', height: [13, 30], spread: .42, broad: false },
  { id: 'spruce', height: [10, 32], spread: .36, broad: false },
  { id: 'cypress', height: [6, 16], spread: .19, broad: false },
  { id: 'palm', height: [7, 18], spread: .48, broad: false },
  { id: 'acacia', height: [5, 11], spread: 1.45, broad: true },
  { id: 'eucalyptus', height: [12, 32], spread: .62, broad: true },
  { id: 'rainforest', height: [18, 42], spread: .62, broad: true },
  { id: 'olive', height: [4, 9], spread: 1.0, broad: true },
  { id: 'shrub', height: [1, 2.8], spread: 1.15, broad: true, low: true },
  { id: 'sagebrush', height: [.6, 1.7], spread: 1.35, broad: true, low: true },
  { id: 'blossom', height: [4, 9], spread: .85, broad: true },
]
export const KIND = Object.fromEntries(SPECIES.map(({ id }, index) => [id, index]))

/** A small kind cannot be as tall as a laser scan may find a tree to be, so a taller kind stands there. */
const LARGER = { cypress: 'spruce', shrub: 'oak', sagebrush: 'oak', acacia: 'locust', olive: 'oak', blossom: 'linden' }
export function grownKind(kind, height) {
  const { id, height: [, most] } = SPECIES[kind]
  return height > most * 1.3 && LARGER[id] ? KIND[LARGER[id]] : kind
}

export const TALLEST = 102.3

/**
 * How tall a tree stands that the photograph shows, guess metres by the width of its crown, where a laser
 * scan from some year measured leaves top metres up, and anything at all solid metres up. Bare winter crowns
 * look solid to it. Where the scan met nothing taller than a shrub, a dark patch of
 * lawn or a hedge was taken for a crown, or a tree was planted since: it has grown no more than a sapling does.
 */
export function measuredHeight(guess, top, year, solid = 0, now = 2025) {
  if (top > 2.5) return Math.min(TALLEST, top)
  if (solid > 2.5) return Math.min(guess, Math.max(4, solid))
  return Math.min(guess, 1.8 + .15 * Math.max(0, Math.min(14, now - (year ?? now - 8))))
}
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

/**
 * One tree in four 16-bit numbers: x, y (0 to 65535 east and south over the place), then
 * height in decimetres (10 bits) with the colour the photograph shows (lightness and warmth, 3 bits each,
 * 3.5 is neutral), then sun (5 bits), kind (4 bits) and a seed (7 bits).
 */
export function packTree(x, y, { height, kind, seed = 0, sun = 1, light = .5, warm = .5 }) {
  const size = clamp(Math.round(height * 10), 1, 1023)
  const shade = clamp(Math.round(light * 7), 0, 7) | clamp(Math.round(warm * 7), 0, 7) << 3
  return [x, y, size | shade << 10, clamp(Math.round(sun * 31), 0, 31) | kind << 5 | clamp(Math.floor(seed * 128), 0, 127) << 9]
}

export const kindOf = last => last >> 5 & 15
export const heightOf = third => (third & 1023) / 10
export const seedOf = last => (last >> 9) / 128

/** Prepared places were baked when a tree was only a conifer or an oak, in centimetres. */
export function upgradeTrees(trees, choose) {
  for (let i = 0; i < trees.length; i += 4) {
    const bits = trees[i + 3], height = trees[i + 2] / 100, seed = (bits >> 9) / 128
    const kind = choose({ broad: Boolean(bits >> 8 & 1), height, seed, x: trees[i], y: trees[i + 1] })
    const packed = packTree(trees[i], trees[i + 1], { height, kind, seed, sun: (bits & 255) / 255,
      light: .3 + .4 * (seed * 13 % 1), warm: .3 + .4 * (seed * 29 % 1) })
    trees[i + 2] = packed[2]
    trees[i + 3] = packed[3]
  }
  return trees
}
