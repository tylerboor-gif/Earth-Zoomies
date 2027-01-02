// Reads the ground out of an aerial photograph with a near infrared band: where it is paved, where
// things grow, where there is a pool, and what colour all of it has once shade, cars, trees and roofs
// are taken away. Pure numbers in and out, so that it runs in a worker and in a test.

import { straighten } from './outline.js'

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const smooth = (low, high, value) => {
  const t = clamp((value - low) / (high - low), 0, 1)
  return t * t * (3 - 2 * t)
}

/** A running mean over a square of 2 * reach + 1 pixels. */
export function blur(source, width, height, reach) {
  const span = 2 * reach + 1
  const middle = new Float32Array(source.length), result = new Float32Array(source.length)
  // Each row with its first and last pixel repeated, so that the sum needs no look at the edges. Of one type, whatever the source is: this is where most of the time goes.
  const padded = new Float32Array(width + span + 1), inner = source.subarray ? source : new Float32Array(source)
  for (let y = 0; y < height; y++) {
    const row = y * width
    padded.fill(inner[row], 0, reach)
    padded.set(inner.subarray(row, row + width), reach)
    padded.fill(inner[row + width - 1], reach + width)
    let sum = padded[0] * reach
    for (let x = 0; x <= reach; x++) sum += padded[reach + x]
    for (let x = 0; x < width; x++) {
      middle[row + x] = sum / span
      sum += padded[x + span] - padded[x]
    }
  }
  // Whole rows at a time, which is far kinder to the memory than column by column.
  const sums = new Float32Array(width)
  for (let y = -reach; y <= reach; y++) {
    const row = clamp(y, 0, height - 1) * width
    for (let x = 0; x < width; x++) sums[x] += middle[row + x]
  }
  for (let y = 0; y < height; y++) {
    const row = y * width, ahead = Math.min(height - 1, y + reach + 1) * width, behind = Math.max(0, y - reach) * width
    for (let x = 0; x < width; x++) {
      result[row + x] = sums[x] / span
      sums[x] += middle[ahead + x] - middle[behind + x]
    }
  }
  return result
}

/** The value that this share of the counted pixels stays under. */
function percentile(values, share, counts = () => true) {
  const bins = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < values.length; i += 3) {
    if (!counts(i)) continue
    bins[clamp(values[i] | 0, 0, 255)]++
    total++
  }
  let seen = 0
  for (let value = 0; value < 256; value++) if ((seen += bins[value]) >= total * share) return total ? value : undefined
}

/**
 * Fills the gaps in a picture from what lies around them: ever smaller copies carry the known colours
 * outwards, and on the way back each gap takes them. planes: Float32Array[], known: weights from 0 to 1.
 */
export function fillGaps(planes, known, width, height) {
  const levels = [{ planes: planes.map((plane) => plane.map((value, i) => value * known[i])), known: known.slice(), width, height }]
  while (levels.at(-1).width > 1 || levels.at(-1).height > 1) {
    const from = levels.at(-1), w = Math.max(1, from.width + 1 >> 1), h = Math.max(1, from.height + 1 >> 1)
    const to = { planes: planes.map(() => new Float32Array(w * h)), known: new Float32Array(w * h), width: w, height: h }
    for (let y = 0; y < from.height; y++) {
      for (let x = 0; x < from.width; x++) {
        const i = y * from.width + x, j = (y >> 1) * w + (x >> 1)
        to.known[j] += from.known[i]
        for (let p = 0; p < planes.length; p++) to.planes[p][j] += from.planes[p][i]
      }
    }
    // A few known pixels are as good as four, so that thin things count.
    for (let j = 0; j < w * h; j++) {
      const weight = to.known[j]
      if (weight > 1) {
        for (const plane of to.planes) plane[j] /= weight
        to.known[j] = 1
      }
    }
    levels.push(to)
  }
  const last = levels.at(-1)
  if (!(last.known[0] > 0)) return undefined
  for (const plane of last.planes) plane[0] /= last.known[0]
  for (let level = levels.length - 2; level >= 0; level--) {
    const to = levels[level], from = levels[level + 1]
    for (let y = 0; y < to.height; y++) {
      const v = clamp((y - .5) / 2, 0, from.height - 1), y0 = v | 0, y1 = Math.min(from.height - 1, y0 + 1), fy = v - y0
      for (let x = 0; x < to.width; x++) {
        const i = y * to.width + x, weight = to.known[i]
        if (weight >= 1) continue
        const u = clamp((x - .5) / 2, 0, from.width - 1), x0 = u | 0, x1 = Math.min(from.width - 1, x0 + 1), fx = u - x0
        for (let p = 0; p < planes.length; p++) {
          const plane = from.planes[p]
          const top = plane[y0 * from.width + x0] * (1 - fx) + plane[y0 * from.width + x1] * fx
          const bottom = plane[y1 * from.width + x0] * (1 - fx) + plane[y1 * from.width + x1] * fx
          to.planes[p][i] += (top * (1 - fy) + bottom * fy) * (1 - weight)
        }
      }
    }
  }
  return levels[0].planes
}

/** Drops patches of set pixels that are smaller than this many. */
export const dropSpecks = (mask, width, height, least) => dropPatches(mask, width, height, pixels => pixels.length < least)

/** Drops patches of set pixels that nowhere touch a pixel for which this holds. */
const dropApart = (mask, width, height, joins) => dropPatches(mask, width, height, pixels => !pixels.some(joins))

function dropPatches(mask, width, height, unwanted) {
  const seen = new Uint8Array(mask.length), queue = new Int32Array(mask.length)
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let head = 0, tail = 0
    queue[tail++] = start
    seen[start] = 1
    while (head < tail) {
      const i = queue[head++], x = i % width
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= mask.length || !mask[j] || seen[j]) continue
        seen[j] = 1
        queue[tail++] = j
      }
    }
    if (unwanted(queue.subarray(0, tail))) for (let k = 0; k < tail; k++) mask[queue[k]] = 0
  }
}

// Square metres that are left of a car park once four metres are taken off all around.
const LOT = 420

export const GROUND = { growing: 1, bare: 2, paved: 3, pool: 4, canopy: 5, shade: 6, roof: 7 }

/** How far a colour leans to red and away from blue. */
const warmth = (image, i) => (image[i * 4] - image[i * 4 + 2]) / (image[i * 4] + image[i * 4 + 1] + image[i * 4 + 2] + 1)

/**
 * What each pixel shows. image: RGBA bytes, infrared: one byte a pixel, or nothing where there is none.
 * roofs, roads: 1 where the map has them. metre: pixels in a metre.
 */
export function classifyGround({ image, infrared, roofs, roads, width, height, metre }) {
  const count = width * height
  const tone = new Float32Array(count), green = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const r = image[i * 4], g = image[i * 4 + 1], b = image[i * 4 + 2]
    tone[i] = r * .3 + g * .59 + b * .11
    // Leaves throw back infrared and swallow red. Without that band, green over the other two has to do.
    green[i] = infrared ? (infrared[i] - r) / (infrared[i] + r + 24) : (2 * g - r - b) / (r + g + b + 24) * 2.2
  }
  const near = Math.max(1, Math.round(metre * .8)), wide = Math.max(2, Math.round(metre * 2.2))
  const softTone = blur(tone, width, height, near), broadTone = blur(tone, width, height, wide)
  const squares = new Float32Array(count)
  for (let i = 0; i < count; i++) squares[i] = tone[i] * tone[i]
  const rough = blur(squares, width, height, near * 2), roughMean = blur(tone, width, height, near * 2)
  const softGreen = blur(green, width, height, 1)

  // New tarmac in dry country is as dark as shade is elsewhere.
  const usual = percentile(tone, .6, i => roads[i] && !roofs[i]) ?? 130, least = usual < 78 ? 24 : 60
  // Every state flies its own cameras. Roads are the one thing whose look is known everywhere.
  const roadGreens = new Uint32Array(64)
  let roadWarm = 0, roadCount = 0
  for (let i = 0; i < count; i += 5) {
    if (!roads[i] || roofs[i] || tone[i] < least) continue
    roadGreens[clamp((green[i] + .5) * 64 | 0, 0, 63)]++
    roadWarm += clamp(warmth(image, i), -.05, .10)
    roadCount++
  }
  // Trees reach over many streets and maps are a little off, so the greener half of it is not street.
  let bin = 0
  for (let seen = 0; bin < 63 && (seen += roadGreens[bin]) < roadCount * .4;) bin++
  const line = clamp((roadCount > 200 ? (bin + .5) / 64 - .5 : -.05) + .13, -.04, .16)
  // Dry grass is hardly greener than a street, but it is warmer.
  const grey = roadCount > 200 ? clamp(roadWarm / roadCount + .055, .045, .085) : .085
  const roadTone = roadCount > 200 ? percentile(tone, .5, i => roads[i] && !roofs[i] && tone[i] > least) : 130
  const lawnTone = percentile(softTone, .7, i => softGreen[i] > line + .08 && !roofs[i]) ?? 110
  const shadeTone = clamp(Math.min(roadTone * .55, lawnTone * .62), usual < 78 ? 20 : 38, 84)

  const kind = new Uint8Array(count)
  const pool = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const r = image[i * 4], g = image[i * 4 + 1], b = image[i * 4 + 2]
    const spread = Math.sqrt(Math.max(0, rough[i] - roughMean[i] * roughMean[i]))
    // Water swallows infrared, however bright and blue it looks. So does shade, but shade is dark.
    if (roads[i] || tone[i] < shadeTone * 1.45 || b < r + 8) pool[i] = 0
    else if (infrared) pool[i] = infrared[i] < tone[i] * .58 && (b - r > 26 || tone[i] > roadTone) ? 1 : 0
    else pool[i] = b > r * 1.4 && g > r * 1.22 ? 1 : 0
    if (roofs[i]) kind[i] = GROUND.roof
    else if (softGreen[i] > line) {
      // A crown is a lump of light and dark leaves, and a dark field is even.
      const dark = broadTone[i] < lawnTone * .80 && spread > 7, lively = spread > 13 + lawnTone * .05
      kind[i] = tone[i] < shadeTone * .9 ? GROUND.shade : dark || lively && softTone[i] < lawnTone * .97 || spread > 17 + lawnTone * .05 ? GROUND.canopy : GROUND.growing
    } else if (tone[i] < shadeTone) kind[i] = GROUND.shade
    else {
      const warm = warmth(image, i), grass = smooth(line - .10, line - .01, softGreen[i])
      // Dry earth and straw are warm. Concrete, gravel and asphalt are all but grey.
      kind[i] = warm > grey - grass * .035 ? GROUND.bare : GROUND.paved
    }
  }
  // Trees are lumps of light and dark leaves. Where most of a spot is tree, all of it is.
  const leaves = blur(blur(kind.map(k => k === GROUND.canopy || k === GROUND.shade ? 1 : 0), width, height, wide), width, height, near)
  for (let i = 0; i < count; i++) {
    if ((kind[i] === GROUND.growing || kind[i] === GROUND.bare) && leaves[i] > .42) kind[i] = GROUND.canopy
    else if (kind[i] === GROUND.canopy && leaves[i] < .10) kind[i] = GROUND.growing
  }
  // Everything blue stains the grass around it in the photograph, also what is too small for a pool.
  const stain = blur(pool, width, height, Math.max(1, Math.round(metre * .9)))
  // The sunlit tops of big trees look like lawns, but only a real clearing is wide.
  const forest = blur(blur(kind.map(k => k === GROUND.canopy || k === GROUND.shade ? 1 : 0), width, height, Math.round(metre * 6)), width, height, Math.round(metre * 4))
  for (let i = 0; i < count; i++) if (forest[i] > .56 && (kind[i] === GROUND.growing || kind[i] === GROUND.bare)) kind[i] = GROUND.canopy
  dropSpecks(pool, width, height, 7 * metre * metre)
  for (let i = 0; i < count; i++) if (pool[i] && kind[i] !== GROUND.roof) kind[i] = GROUND.pool
  return { kind, tone, stain, forest, roadTone, lawnTone, shadeTone, line }
}

/**
 * The finished yard map. Colours are half as fine as the photograph, and the outline of the paving is as fine as it.
 * homely: 1 where only homes stand around, if known.
 *   soft: colour of what grows, or of bare earth, everywhere, also under paving. Fourth value: how bare.
 *   hard: colour of paving everywhere. Fourth value: up to 115 how much like concrete, above it water in a pool.
 *   paved: how surely a spot is paved, 128 at the very edge.
 */
export function yardMap(input) {
  const { image, infrared, roofs, roads, homely, width, height, metre } = input
  // A lawn in a dry summer is as brown as earth, but its roots live, and living things shine in infrared.
  const lifeless = i => infrared ? 1 - smooth(.01, .11, (infrared[i] - image[i * 4]) / (infrared[i] + image[i * 4] + 1)) : 1
  const { kind, tone, stain, forest, roadTone, lawnTone } = classifyGround(input)
  const count = width * height

  // Paving, first as votes and then as one smooth field whose middle value is the edge.
  const votes = new Float32Array(count), sure = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const k = kind[i]
    votes[i] = k === GROUND.paved ? 1 : 0
    // A roof or a tree tells nothing about the ground under it, and shade hardly more.
    sure[i] = k === GROUND.roof ? 0 : k === GROUND.shade ? .06 : k === GROUND.canopy ? .25 : 1
    if (roads[i] && k !== GROUND.growing) votes[i] = sure[i] = 1
  }
  const field = (reach, passes) => {
    let a = votes.map((value, i) => value * sure[i]), b = sure
    for (let pass = 0; pass < passes; pass++) {
      a = blur(a, width, height, reach)
      b = blur(b, width, height, reach)
    }
    return a.map((value, i) => value / Math.max(b[i], .004))
  }
  // The wide look closes cars and shadows on a drive, and the narrow one keeps a garden path.
  const wide = field(Math.max(1, Math.round(metre * 1.0)), 2), narrow = field(Math.max(1, Math.round(metre * .4)), 2)
  const mask = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const hidden = kind[i] === GROUND.shade || kind[i] === GROUND.canopy || kind[i] === GROUND.roof
    // Under a tree or in its shade paving has to show clearly all around.
    votes[i] = hidden ? wide[i] - .1 : narrow[i] * .8 + wide[i] * .2
    mask[i] = votes[i] > .5 ? 1 : 0
  }
  dropSpecks(mask, width, height, 9 * metre * metre)
  // Holes in paving are parked cars and oil stains, unless they are as big as a bed.
  const holes = mask.map(value => 1 - value)
  dropSpecks(holes, width, height, 11 * metre * metre)
  for (let i = 0; i < count; i++) {
    if (mask[i] ? holes[i] : !holes[i]) votes[i] = holes[i] ? 0 : 1
    else if (!mask[i]) votes[i] = Math.min(votes[i], .48)
    if (!holes[i]) mask[i] = 1
    if (!mask[i]) votes[i] = Math.min(votes[i], .48)
  }
  // People pave from the street to the door. What lies apart from both is dry grass, rock or sand.
  const doorstep = blur(roofs, width, height, Math.round(metre * 9)), kerb = blur(roads, width, height, Math.max(1, Math.round(metre * 1.5)))
  const apart = mask.slice()
  dropApart(apart, width, height, i => doorstep[i] > .0005 || kerb[i] > .0005)
  for (let i = 0; i < count; i++) {
    if (!mask[i] || apart[i]) continue
    votes[i] = 0
    if (kind[i] === GROUND.paved) kind[i] = GROUND.bare
  }
  // Among homes nobody paves a block as wide as a house. It is a roof that no map has yet. Far wider ones are car parks, wherever they lie.
  let lots
  if (homely) {
    const kerbs = blur(roads, width, height, Math.round(metre * 4.5))
    const inner = blur(mask.map((value, i) => value && !roofs[i] && kerbs[i] < .002 ? 1 : 0), width, height, Math.round(metre * 4)).map(value => value > .985 ? 1 : 0)
    const block = blur(inner, width, height, Math.round(metre * 5.2)), large = new Uint8Array(inner)
    dropSpecks(large, width, height, LOT * metre * metre)
    lots = blur(large, width, height, Math.round(metre * 6)).map((value, i) => value > .002 && mask[i] && !roads[i] ? 1 : 0)
    for (let i = 0; i < count; i++) {
      if (block[i] < .002 || !homely[i] || lots[i] || roads[i] || !mask[i]) continue
      mask[i] = 0
      kind[i] = GROUND.roof
    }
  }
  // Slivers along walls and hedges are shade, and what is left gets the straight edges of poured concrete.
  const body = blur(mask, width, height, 1), solid = blur(body.map(value => value > .95 ? 1 : 0), width, height, 1).map((value, i) => value > .02 && mask[i] || roads[i] ? 1 : 0)
  dropSpecks(solid, width, height, 14 * metre * metre)
  const paved = straighten(solid, width, height, metre * .8)

  const w = width >> 1, h = height >> 1, size = w * h
  // Right beside a tree the colours are half shade.
  const shaded = blur(kind.map(k => k === GROUND.canopy || k === GROUND.shade ? 1 : 0), width, height, Math.round(metre * .8))
  const eaves = blur(roofs, width, height, Math.max(1, Math.round(metre * .7)))
  // The usual tint of the streets, against which paving in blue shade shows.
  let roadBlue = 0, roadGreen = 0, roadCount = 0
  for (let i = 0; i < count; i += 5) {
    if (!roads[i] || kind[i] !== GROUND.paved || tone[i] < roadTone * .85) continue
    roadBlue += image[i * 4 + 2] - image[i * 4]
    roadGreen += image[i * 4 + 1] - (image[i * 4] + image[i * 4 + 2]) / 2
    roadCount++
  }
  roadBlue = roadCount > 200 ? roadBlue / roadCount : 0
  roadGreen = roadCount > 200 ? roadGreen / roadCount : 0
  // The usual tint of open grass. What is far bluer or darker lies in the shade of a bush.
  let grassBlue = 0, grassGreen = 0, grassCount = 0
  for (let i = 0; i < count; i += 5) {
    if (kind[i] !== GROUND.growing || shaded[i] > .05 || tone[i] < lawnTone * .8) continue
    grassBlue += image[i * 4 + 2] / (image[i * 4 + 1] + 1)
    grassGreen += image[i * 4 + 1] / (image[i * 4] + 1)
    grassCount++
  }
  grassBlue = clamp(grassCount > 200 ? grassBlue / grassCount : .72, .5, .84)
  grassGreen = clamp(grassCount > 200 ? grassGreen / grassCount : 1.15, .95, 1.22)
  // Gravel is greyer than grass. Where there is more of it, it says itself how blue it is in the sun.
  // In a desert town most of what looks like paving among the homes is gravel too, as grey as concrete.
  const tally = { [GROUND.growing]: 0, [GROUND.bare]: 0, [GROUND.paved]: 0 }
  if (homely) for (let i = 0; i < count; i += 5) if (homely[i] && !roads[i] && kind[i] in tally) tally[kind[i]]++
  const desert = tally[GROUND.bare] > tally[GROUND.growing] * 1.2 && tally[GROUND.paved] > tally[GROUND.growing], gravel = i => desert && kind[i] === GROUND.paved && homely[i] && !roads[i] && !lots?.[i]
  let bareBlue = 0, bareCount = 0
  for (let i = 0; i < count; i += 5) if ((kind[i] === GROUND.bare || gravel(i)) && shaded[i] < .05) bareBlue += image[i * 4 + 2] / (image[i * 4 + 1] + 1), bareCount++
  bareBlue = bareCount > grassCount ? clamp(bareBlue / bareCount, grassBlue, .95) : grassBlue
  // There a bit of green is a bush or the crown of a tree, and the ground around it is still gravel.
  const lawns = bareCount > grassCount ? kind.map(k => k === GROUND.growing ? 1 : 0) : undefined
  if (lawns) dropSpecks(lawns, width, height, 90 * metre * metre)
  const leafy = clamp(lawnTone, 96, 128)
  const planes = () => [0, 1, 2].map(() => new Float32Array(size))
  const softly = planes(), softKnown = new Float32Array(size), bare = new Float32Array(size)
  const firmly = planes(), firmKnown = new Float32Array(size), water = new Float32Array(size), woods = new Float32Array(size)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * w + x
      let grown = 0, laid = 0
      for (const i of [y * 2 * width + x * 2, y * 2 * width + x * 2 + 1, (y * 2 + 1) * width + x * 2, (y * 2 + 1) * width + x * 2 + 1]) {
        const k = kind[i], share = paved[i]
        const r = image[i * 4], g = image[i * 4 + 1], b = image[i * 4 + 2]
        if (k === GROUND.pool) water[at] += .25
        if (k === GROUND.canopy || k === GROUND.shade) woods[at] += .25
        // Roof tiles that stick out past their outline are redder than any earth, and autumn leaves than any lawn.
        const stony = gravel(i), bald = k === GROUND.bare || stony
        const strange = stain[i] > .02 || b > g * ((bald ? bareBlue : grassBlue) + .10) + 6 || tone[i] < lawnTone * .70 || k === GROUND.growing && (r > g * 1.18 || lawns && !lawns[i]) || bald && (eaves[i] > .02 || r - b > (r + g + b) * .17)
        if ((k === GROUND.growing && share < 105 || k === GROUND.bare && share < 105 || stony) && shaded[i] < .22 && !strange) {
          grown++
          softly[0][at] += r
          softly[1][at] += g
          softly[2][at] += b
          if (bald) bare[at] += stony ? 1 : lifeless(i)
        }
        if (k === GROUND.paved && share > 150 && tone[i] > roadTone * .72 && stain[i] < .02 && b - r < roadBlue + 14 && g - (r + b) / 2 < roadGreen + 6 && (eaves[i] < .02 || r - b < 30)) {
          laid++
          firmly[0][at] += r
          firmly[1][at] += g
          firmly[2][at] += b
        }
      }
      if (grown) {
        for (const plane of softly) plane[at] /= grown
        bare[at] /= grown
        softKnown[at] = grown / 4
      }
      if (laid) {
        for (const plane of firmly) plane[at] /= laid
        firmKnown[at] = laid / 4
      }
    }
  }
  const deep = blur(woods, w, h, Math.max(2, Math.round(metre * 2.5)))
  // A bright spot in closed woods is the top of a tree and no lawn.
  for (let i = 0; i < size; i++) softKnown[i] *= 1 - smooth(.35, .65, deep[i])
  for (let i = 0; i < size; i++) if (softKnown[i] < .02) softKnown[i] = 0
  // Earth shows through thin grass here and there, but never pixel by pixel.
  const thin = blur(bare, w, h, Math.max(1, Math.round(metre * .5)))
  bare.set(thin)
  const pastel = [lawnTone * .92, lawnTone * 1.06, lawnTone * .72]
  const [softR, softG, softB, softBare] = fillGaps([...softly, bare], softKnown, w, h) ?? [...pastel.map(value => new Float32Array(size).fill(value)), new Float32Array(size)]
  const laid = fillGaps(firmly, firmKnown, w, h) ?? planes().map(plane => plane.fill(roadTone))
  // Cars and stains stand out from the paving around them.
  const calm = laid.map(plane => blur(plane, w, h, Math.max(2, Math.round(metre * 1.1))))
  const pools = blur(water, w, h, 1)
  // Curbs and sidewalks are one pour of concrete. In the photograph the street runs into them, so they get
  // the usual colour of the paler paving here.
  const pale = [0, 0, 0]
  let paleCount = 0
  for (let i = 0; i < size; i++) {
    const at = (i / w | 0) * 2 * width + i % w * 2, bright = (firmly[0][i] + firmly[1][i] + firmly[2][i]) / 3
    if (firmKnown[i] < .9 || roads[at] || bright < roadTone * 1.08 || bright > roadTone * 1.7) continue
    for (let c = 0; c < 3; c++) pale[c] += firmly[c][i]
    paleCount++
  }
  for (let c = 0; c < 3; c++) pale[c] = paleCount > 200 ? pale[c] / paleCount : roadTone * 1.2
  const curb = blur(roads, width, height, Math.round(metre * 2.5))

  const soft = new Uint8ClampedArray(size * 4), hard = new Uint8ClampedArray(size * 4)
  for (let i = 0; i < size; i++) {
    // Under closed woods the grass thins out into leaves and earth, whatever lies around the woods.
    const floor = smooth(.6, .95, deep[i]), inner = smooth(.6, .9, forest[(i / w | 0) * 2 * width + i % w * 2]) * .75
    // Leaves at the rim of a wood are greener than any lawn here.
    const lush = softR[i] * (grassGreen + .10), leaf = Math.min(softG[i], lush + Math.max(0, softG[i] - lush) * .3)
    const blue = Math.min(softB[i], leaf * (grassBlue + (bareBlue - grassBlue) * softBare[i] + .04))
    // Gravel is sand or stone, and what green it shows comes from the weeds and bushes around.
    const green = desert ? leaf + Math.min(0, (softR[i] * .6 + blue * .4) * 1.02 - leaf) * softBare[i] : leaf
    soft[i * 4] = (softR[i] + (leafy * .92 - softR[i]) * inner) * (1 - floor * .16)
    soft[i * 4 + 1] = (green + (leafy * .90 - green) * inner) * (1 - floor * .24)
    soft[i * 4 + 2] = (blue + (leafy * .64 - blue) * inner) * (1 - floor * .26)
    soft[i * 4 + 3] = Math.max(softBare[i], floor * .8) * 255
    const poured = smooth(.01, .12, curb[(i / w | 0) * 2 * width + i % w * 2]) * .85
    let bright = 0
    for (let c = 0; c < 3; c++) {
      const around = calm[c][i] + (pale[c] - calm[c][i]) * poured, own = laid[c][i] + around - calm[c][i]
      hard[i * 4 + c] = around + clamp(own - around, -13, 13)
      bright += around / 3
    }
    hard[i * 4 + 3] = pools[i] > .12 ? 128 + smooth(.12, .88, pools[i]) * 127 : smooth(roadTone * 1.05, roadTone * 1.28, bright) * 115
  }
  for (let i = 0; i < count; i++) if (gravel(i)) kind[i] = GROUND.bare
  return { width, height, soft, hard, paved, kind, lots }
}

/** How green the photograph is on average at these spots, x and y one after the other, all moved by so much. Every roof asks for this 242 times. */
function greenOf({ image, infrared, width, height }, spots, dx, dy) {
  let sum = 0
  for (let k = 0; k < spots.length; k += 2) {
    const x = spots[k] + dx, y = spots[k + 1] + dy
    if (x < 0 || y < 0 || x >= width || y >= height) continue
    const i = Math.floor(y) * width + Math.floor(x), r = image[i * 4], g = image[i * 4 + 1], b = image[i * 4 + 2]
    const green = infrared ? (infrared[i] - r) / (infrared[i] + r + 24) : (2 * g - r - b) / (r + g + b + 24) * 2.2
    sum += green < -.1 ? -.1 : green > .3 ? .3 : green
  }
  return sum / (spots.length / 2)
}

/**
 * Footprints were traced from other photographs, a few metres off. Finds how far the roof really
 * lies from its outline, in pixels: nothing grows on it, and something mostly does around it.
 */
export function roofShift(ring, { image, infrared, width, height, metre }) {
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1])
  const west = Math.min(...xs), east = Math.max(...xs), north = Math.min(...ys), south = Math.max(...ys)
  const middle = [(west + east) / 2, (north + south) / 2], far = Math.hypot(east - west, south - north) / 2
  if (far > metre * 45) return [0, 0]
  const inside = (x, y) => {
    let hit = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j]
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit
    }
    return hit
  }
  const within = [], around = [], grow = 1 + 2.2 * metre / far, step = Math.max(1, metre * .9)
  for (let y = north - metre * 3; y <= south + metre * 3; y += step) {
    for (let x = west - metre * 3; x <= east + metre * 3; x += step) {
      if (inside(x, y)) within.push(x, y)
      else if (inside(middle[0] + (x - middle[0]) / grow, middle[1] + (y - middle[1]) / grow)) around.push(x, y)
    }
  }
  if (within.length < 24 || !around.length) return [0, 0]
  const picture = { image, infrared, width, height }, own = Float64Array.from(within), other = Float64Array.from(around)
  let best = [0, 0], most = -Infinity
  for (let j = -5; j <= 5; j++) {
    for (let i = -5; i <= 5; i++) {
      const dx = i * metre * .8, dy = j * metre * .8
      const score = greenOf(picture, other, dx, dy) - greenOf(picture, own, dx, dy) - Math.hypot(i, j) * .006
      if (score > most) {
        most = score
        best = [dx, dy]
      }
    }
  }
  return best
}
