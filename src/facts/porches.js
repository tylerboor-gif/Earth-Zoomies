// The wide front porches of homes from before the war. The laser scan shows the low roof before the front, and rarely what stands below it. In those years
// that was a porch nearly everywhere, as wide as the house, and only few have been closed in since.
import { heightOf } from './house.js'

const LATEST = 1942, CLOSED_IN = .1, WALL = .4
// Metres from the wall of the house to the edge of the porch roof, and how high that edge lies.
const DEEP = [1.2, 4.3], HIGH = [2, 6]

/**
 * known: { parts: [{ r: [u0, v0, u1, v1], planes }], angle, open } as the scan has them, heights above the ground around the house. toRoad: which way the street lies, east and north.
 * Returns the land below the porch roof as one more open rectangle, or undefined.
 */
export function oldPorch({ facts, seed = 0 }, { parts, angle, open = [] }, toRoad) {
  if (!(facts?.year < LATEST) || !toRoad || parts.length < 2 || (seed * 733.1 % 1) < CLOSED_IN) return undefined
  const c = Math.cos(angle), s = Math.sin(angle), way = [toRoad[0] * c + toRoad[1] * s, toRoad[1] * c - toRoad[0] * s], k = Math.abs(way[0]) > Math.abs(way[1]) ? 0 : 1, sign = Math.sign(way[k])
  if (Math.abs(way[k]) < .75 * Math.hypot(...way)) return undefined
  const size = ({ r }) => (r[2] - r[0]) * (r[3] - r[1]), edge = ({ r }) => sign > 0 ? r[k + 2] : -r[k], middle = ({ r }) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], height = part => heightOf(part.planes, ...middle(part))
  // One low block often reaches from the front porch through the house to the one behind it, and is larger than the house itself.
  const tallest = Math.max(...parts.filter(part => size(part) > 25).map(height)), main = parts.filter(part => height(part) > tallest * .75).reduce((best, part) => size(part) > size(best ?? part) ? part : best ?? part, undefined)
  if (!main) return undefined
  const wall = edge(main) - WALL, top = height(main), eave = Math.min(...[1 - k, 3 - k].map(side => { const spot = []; spot[k] = sign * edge(main); spot[1 - k] = main.r[side]; return heightOf(main.planes, ...spot) }))
  let best
  for (const part of parts) {
    const deep = edge(part) - wall, wide = part.r[3 - k] - part.r[1 - k], spot = middle(part)
    if (part === main || deep < DEEP[0] || deep > DEEP[1] || wide < 2.8 || wide < deep * .9) continue
    // The height where its roof ends, and not where it meets the house.
    spot[k] = sign * (edge(part) - .2)
    const low = heightOf(part.planes, ...spot)
    // On a slope it lies high above the ground, but always below the windows upstairs, or below the roof of a bungalow.
    if (low < HIGH[0] || low > HIGH[1] || !(eave - low > 1.5 || low < 5 && top - low > 2) || parts.some(other => other !== part && edge(other) > edge(part) + .5)) continue
    // Another roof over it belongs to a room above, which is no porch either way.
    if (!(best?.wide >= wide)) best = { part, wide }
  }
  if (!best) return undefined
  const r = best.part.r.slice()
  r[sign > 0 ? k : k + 2] = sign * wall
  return open.some(one => one[0] < r[2] && one[2] > r[0] && one[1] < r[3] && one[3] > r[1]) ? undefined : r
}

/** How far it is from a spot at the wall to the edge of the porch before it, or nothing. floor: the four corners of the porch. */
export function porchBefore(porches, [x, y], [nx, ny]) {
  for (const { floor } of porches ?? []) {
    const inside = (px, py) => floor.every(([ax, ay], i) => { const [bx, by] = floor[(i + 1) % 4], [cx, cy] = floor[(i + 2) % 4]; return ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) >= 0 })
    if (!inside(x + nx * .6, y + ny * .6)) continue
    for (let t = .8; t < 6; t += .1) if (!inside(x + nx * t, y + ny * t)) return t - .1
  }
  return undefined
}
