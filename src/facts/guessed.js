// Large homes and rows of joined ones have outlines with so many corners that no simple roof fits them, and until a laser scan knows better, or where none
// can, they stood there like warehouses, flat and white. Here each gets the blocks that such a home is usually made of: a main roof, and a gable over every part that juts out.
import { wings } from '../city/roofs.js'

// Square metres from which on a home is looked at, and what share of it simple roofs have to cover, see pitchedRoof().
const LARGE = 150, SIMPLE = .8
// Metres from corner to corner that count as one line, finer first. What share of the home the blocks should miss or add at most, and may.
const STEPS = [.7, 1.1, 1.6, 2.3, 3.2], ENOUGH = .1, MOST = .35
// So much of a home may be a court that gets a roof, too: no other form is known for a ring.
const COURT = .15
// How far a roof reaches over its wall, the narrowest part, and how high a roof rises at most.
const OVER = .4, NARROW = 2.6, HIGHEST = 4.6
const FLOOR = 2.75, FOOT = .35

const sizeOf = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0)
const areaOf = ring => Math.abs(ring.reduce((sum, [a, b], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + a * q - p * b }, 0)) / 2

/** The area that rectangles cover together. */
function together(rectangles) {
  const [xs, ys] = [0, 1].map(k => [...new Set(rectangles.flatMap(r => [r[k], r[k + 2]]))].sort((a, b) => a - b))
  let sum = 0
  for (let i = 1; i < xs.length; i++) for (let j = 1; j < ys.length; j++) {
    const x = (xs[i - 1] + xs[i]) / 2, y = (ys[j - 1] + ys[j]) / 2
    if (rectangles.some(r => x > r[0] && x < r[2] && y > r[1] && y < r[3])) sum += (xs[i] - xs[i - 1]) * (ys[j] - ys[j - 1])
  }
  return sum
}

/** The rectangles of an outline in metres, largest first, each as [x0, y0, x1, y1] along its main angle. A part that runs through the main block ends under its ridge. */
export function partsOf(ring) {
  const size = areaOf(ring)
  let best, all
  for (const step of STEPS) {
    const found = wings(ring, step), rectangles = found.rectangles.map(({ x0, y0, x1, y1 }) => [x0, y0, x1, y1]).filter(r => Math.min(r[2] - r[0], r[3] - r[1]) >= NARROW).sort((a, b) => sizeOf(b) - sizeOf(a))
    const off = Math.abs(together(rectangles) / size - 1) + 1 - found.fit
    if (!best || off < best.off) { best = { ...found, off }; all = rectangles }
    if (off < ENOUGH) break
  }
  if (best.off > MOST) return undefined
  const [main] = all
  if (!main) return undefined
  const k = main[2] - main[0] >= main[3] - main[1] ? 1 : 0, ridge = (main[k] + main[k + 2]) / 2
  for (const r of all.slice(1)) {
    if (r[3 - k] - r[1 - k] > main[3 - k] - main[1 - k] || r[1 - k] < main[1 - k] - .1 || r[3 - k] > main[3 - k] + .1) continue
    const before = main[k] - r[k], behind = r[k + 2] - main[k + 2]
    if (before > .1 && behind <= .1 && r[k + 2] > ridge) r[k + 2] = ridge
    else if (behind > .1 && before <= .1 && r[k] < ridge) r[k] = ridge
  }
  return { angle: best.angle, rectangles: all }
}

/** What a scan would say about a home with such an outline, in the same form as blocks in lidar/worker.js. known: what the scan could say, without its blocks. */
export function guessedForm({ metres: [ring], facts, height, seed = 0 }, known) {
  const found = partsOf(ring)
  if (!found) return undefined
  const modern = !(facts?.year < 1985), pitch = (modern ? .5 : .38) + seed * 317 % 1 * .14, { angle, rectangles } = found, c = Math.cos(angle), s = Math.sin(angle)
  const [main] = rectangles, half = r => Math.min(r[2] - r[0], r[3] - r[1]) / 2 + OVER, slopeOf = r => Math.min(pitch, HIGHEST / half(r)), rise = half(main) * slopeOf(main)
  const usual = Math.max(1, facts?.floors ?? 1) * FLOOR + FOOT, eave = known?.eave > 2.2 ? known.eave : Math.max(usual, Math.min(usual + 1.2, (height ?? 0) - rise * .6)), at = [ring[0][0], ring[0][1]], u = at[0] * c + at[1] * s, v = at[1] * c - at[0] * s
  const parts = rectangles.map((all, i) => {
    const r = [all[0] - u - OVER, all[1] - v - OVER, all[2] - u + OVER, all[3] - v + OVER], slope = slopeOf(all), k = r[2] - r[0] >= r[3] - r[1] ? 1 : 0, low = eave - OVER * slope
    const side = (axis, sign) => { const plane = [0, 0, low]; plane[axis] = sign * slope; plane[2] -= sign * slope * r[sign > 0 ? axis : axis + 2]; return plane }
    // A main roof often ends in a hip, the parts before it in gables.
    return { r, planes: [side(k, 1), side(k, -1), ...!i && seed * 91 % 1 < .5 ? [side(1 - k, 1), side(1 - k, -1)] : []] }
  })
  return { eave, ridge: eave + rise - OVER * slopeOf(main), shape: 'gable', turn: angle, wings: [], ...known && { move: known.move }, blocks: { angle, at: [0, 0], on: 0, guessed: true, parts, chimneys: [], open: [] } }
}

/** The surveys, and a guess for every large home whose outline is too odd for a simple roof, until a scan has its blocks. */
export function withGuesses(buildings, surveys) {
  const all = { ...surveys }
  for (const building of buildings) {
    const { listed, facts, metres, hasParts, key, roofShape } = building, known = surveys?.[key]
    if (!listed || !facts?.home || hasParts || building.adobe || roofShape === 'flat') continue
    const size = areaOf(metres[0])
    if (metres.length > 1) {
      if (metres.slice(1).reduce((sum, ring) => sum + areaOf(ring), 0) > size * COURT) continue
      building.metres = [metres[0]]
      building.rings = [building.rings[0]]
    }
    if (known?.blocks) continue
    if (size < LARGE || size > 2600 || wings(metres[0]).fit >= SIMPLE) continue
    const form = guessedForm(building, known)
    if (form) all[key] = form
  }
  return all
}
