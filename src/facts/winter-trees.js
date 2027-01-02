// What a photograph taken while the trees are bare says about the crowns that summer's photograph shows, see winter.js: which of them stay green all year, and which are no trees
// but the shadow of a house or a dark spot of lawn. Whoever lives there knows where the pines stand.
import { smallest, spread } from '../yards/spread.js'

import { isSeen } from './winter.js'

// Metres: what of a crown is looked at, and the patch around it that it is compared with.
const CROWN = 3, AROUND = 10
/** What is measured of a crown, in this order. */
export const LOOKS = ['green', 'blue', 'warm', 'rough', 'light', 'dark', 'sharp', 'even']

// Weights of LOOKS and where they begin, learned from 104 crowns that somebody looked at one by one, half in Pennsylvania and half in North Carolina.
// Of each other's they find 15 of 22 evergreens and 27 of 41 that are none, and are wrong in 3 and 1.
const GREEN = [4.082, -4.467, -1.935, -.496, -12.545, .375, -4.159, 10.999, 7.669], NONE = [-6.65, -3.191, -12.339, 3.43, 10.507, 3.802, 5.007, -20.342, -8.505], SURE = 1
// A young tree without its leaves is too thin to be seen, metres.
const THIN = 2.2

const weigh = (looks, weights) => looks.reduce((sum, value, i) => sum + value * weights[i], weights[looks.length])

/** What winter says about each crown { x, y, radius } of the summer, in shares of the picture and metres: 1 for an evergreen, 2 for one that drops its leaves, 3 where nothing grows, 0 where nobody knows. */
export function crownKinds(winter, crowns, spots, wide) {
  const tint = tintOf(winter, spots), metre = winter.size / wide
  return spread(Uint8Array, crowns, ({ x, y, radius }) => {
    const looks = tint && looksOf(winter, x * winter.size, y * winter.size, metre, tint)
    if (!looks) return 0
    const green = weigh(looks, GREEN), none = weigh(looks, NONE)
    return green > SURE && green > none ? 1 : none > SURE && radius >= THIN ? 3 : green < -.5 ? 2 : 0
  })
}

const middle = list => smallest(list, list.length >> 1)

/** The tint of a camera, which its streets tell: red and blue against green, and how light they are. spots: pixels across and down the middle of streets. */
export function tintOf({ size, rgb }, spots) {
  const reds = [], blues = [], greens = []
  for (const [x, y] of spots) {
    const at = (Math.floor(y) * size + Math.floor(x)) * 3
    if (x < 0 || y < 0 || x >= size || y >= size || rgb[at + 1] < 70 || !isSeen(rgb, at)) continue
    greens.push(rgb[at + 1])
    reds.push(rgb[at] / rgb[at + 1])
    blues.push(rgb[at + 2] / rgb[at + 1])
  }
  return reds.length < 50 ? undefined : [middle(reds), middle(blues), middle(greens)]
}

/** The looks of a crown at a pixel, in the order of LOOKS. metre: pixels in a metre. */
export function looksOf({ size, rgb }, x, y, metre, [red, blue, tone]) {
  const reach = Math.round(AROUND * metre), wide = reach * 2 + 1, left = Math.round(x) - reach, top = Math.round(y) - reach, near = CROWN * metre
  if (left < 0 || top < 0 || left + wide > size || top + wide > size) return
  const light = new Float32Array(wide * wide)
  for (let v = 0, to = 0; v < wide; v++) for (let u = 0, at = ((top + v) * size + left) * 3; u < wide; u++, at += 3) light[to++] = rgb[at] / red * .3 + rgb[at + 1] * .59 + rgb[at + 2] / blue * .11
  const bright = smallest(new Float32Array(light), Math.floor(light.length * .85)), own = Math.ceil(near), steps = []
  let many = 0, sum = 0, green = 0, blues = 0, warm = 0, dark = 0, most = 0, all = 0
  for (let v = reach - own; v <= reach + own; v++) for (let u = reach - own; u <= reach + own; u++) {
    if (Math.hypot(u - reach, v - reach) >= near) continue
    const k = v * wide + u, at = ((top + v) * size + left + u) * 3, r = rgb[at] / red, g = rgb[at + 1], b = rgb[at + 2] / blue, l = light[k]
    let mean = 0
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) mean += light[k + j * wide + i] / 9
    const step = Math.abs(l - mean)
    many++
    sum += l
    green += (g - Math.max(r, b)) / (l + 10)
    blues += (b - r) / (l + 10)
    warm += (r - g) / (l + 10)
    if (l < bright * .45) dark++
    all += step
    most = Math.max(most, step)
    steps.push(step)
  }
  const mean = sum / many + 15
  return [green / many, blues / many, warm / many, all / many / mean, sum / many / tone, dark / many, most / mean, middle(steps) / mean]
}
