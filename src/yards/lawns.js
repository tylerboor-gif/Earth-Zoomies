// Neighbours mow on different days, water or don't, and sow another grass. So each lawn has a tone of its own, and it changes where one garden ends and the next begins,
// half way between two houses. The photograph is too coarse for that edge, but knows the usual colour of each lawn.

// Square metres: a smaller building is a garage and shares the lawn of its house. Metres from a house to which its lawn surely reaches, and at most.
const HOUSE = 75, SURE = 24, MOST = 36
// How far a lawn moves towards its usual colour, and how much darker than that it is at most. Never lighter or of another hue: the material of the ground takes that for bare earth or paving.
const SHARE = .6, DARKER = .2

const hash = text => { let n = 2166136261; for (const c of String(text)) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return ((n ^ n >>> 15) >>> 0) / 4294967296 }
const areaOf = ring => Math.abs(ring.reduce((sum, [a, b], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + a * q - p * b }, 0)) / 2

/**
 * In place. soft: the colour of the lawns, RGBA on a map half as fine as the others. homes: { id, ring } in pixels. isLawn(spot): whether grass grows at a pixel, homely: where gardens are.
 * Returns for each place of the half map how light its lawn is against the usual, or nothing without homes.
 */
export function ownLawns({ soft, width, height, metre }, homes, homely, isLawn) {
  const w = width >> 1, h = height >> 1, owner = new Int16Array(w * h).fill(-1), away = new Float32Array(w * h).fill(Infinity), reach = MOST * metre / 2
  const houses = homes.filter(({ ring }) => areaOf(ring) > HOUSE * metre ** 2)
  if (!houses.length) return undefined
  houses.forEach(({ ring }, index) => {
    const cx = ring.reduce((sum, [x]) => sum + x, 0) / ring.length / 2, cy = ring.reduce((sum, [, y]) => sum + y, 0) / ring.length / 2
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(h, cy + reach); y++) for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(w, cx + reach); x++) {
      const far = Math.hypot(x + .5 - cx, y + .5 - cy), at = y * w + x
      if (far < reach && far < away[at]) { away[at] = far; owner[at] = index }
    }
  })
  const sums = new Float64Array(houses.length * 4), spotOf = at => (at / w | 0) * 2 * width + at % w * 2
  for (let at = 0; at < owner.length; at++) {
    if (owner[at] < 0 || !homely[spotOf(at)] || !isLawn(spotOf(at))) continue
    for (let c = 0; c < 3; c++) sums[owner[at] * 4 + c] += soft[at * 4 + c]
    sums[owner[at] * 4 + 3]++
  }
  const tones = houses.map(({ id }) => 1 - hash(id) * DARKER), mown = new Float32Array(w * h).fill(1)
  for (let at = 0; at < owner.length; at++) {
    const one = owner[at], many = one < 0 ? 0 : sums[one * 4 + 3]
    if (!homely[spotOf(at)] || many < 40) continue
    const fade = Math.min(1, Math.max(0, (reach - away[at]) / (reach * (1 - SURE / MOST))))
    const tone = mown[at] = 1 + (tones[one] - 1) * fade
    for (let c = 0; c < 3; c++) soft[at * 4 + c] = (soft[at * 4 + c] + (sums[one * 4 + c] / many - soft[at * 4 + c]) * SHARE * fade) * tone
  }
  return mown
}
