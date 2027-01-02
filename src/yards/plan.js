// The yards of a street of homes as they were laid out: a drive from the garage to the street, a patio
// behind the house, a sidewalk along the block, and lawn everywhere else. The photograph decides where each
// of them is. What it cannot do is draw them: half a metre a pixel turns every shadow, car and dry patch
// into another grey smear, and a street of smears looks like no street at all.

import { blur } from './yard-map.js'
import { frontOf } from './tidy.js'

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const STRIP = .25
// Between here and the street lie the sidewalk and a strip of grass.
const KERB = 3.2
const FARTHEST = 32
// From here on, in metres, a front yard is a suburb's, where nearly every home has a drive.
const DEEP = 15
const ONE_CAR = 3, TWO_CARS = 5.4
// How far a lot reaches past its house, to the sides and behind.
const BESIDE = 6, BEHIND = 13
// An edge is a ramp this many steps of 255 steep for each pixel, so that it stays sharp and straight close up.
const RAMP = 44
const CONCRETE = [186, 183, 176]
// Brighter than this in the photograph a drive is concrete, and else asphalt.
const CONCRETE_FROM = 138
// How far a spot of lawn moves towards the lawn around it.
const CALM = .8
// From here on the fourth value of the paving's colour is water, as yard-map.js writes it.
const WATER = 128

/** Draws a rectangle into the plan as the distance to its edge. from, to: middle of the short sides. */
function draw(plan, width, height, from, to, half, paint) {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1])
  if (long < .5) return
  const dx = (to[0] - from[0]) / long, dy = (to[1] - from[1]) / long, wide = half + 3
  const xs = [from[0], to[0]], ys = [from[1], to[1]]
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - wide)), x1 = Math.min(width - 1, Math.ceil(Math.max(...xs) + wide))
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - wide)), y1 = Math.min(height - 1, Math.ceil(Math.max(...ys) + wide))
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + .5 - from[0], py = y + .5 - from[1], along = px * dx + py * dy, across = Math.abs(px * dy - py * dx)
      const inside = Math.min(half - across, along, long - along)
      if (inside < -3) continue
      const value = clamp(127.5 + inside * RAMP, 0, 255), i = y * width + x
      if (value > plan[i]) plan[i] = value
      if (paint && value > 0) paint(x, y)
    }
  }
}

/** The longest stretch of values above half, near `wanted` if given: [from, to) or nothing. */
function bestRun(values, least, score = size => size) {
  let best, from = -1
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && values[i] >= .5
    if (on && from < 0) from = i
    if (on || from < 0) continue
    const worth = score(i - from)
    if (i - from >= least && !(worth <= best?.worth)) best = { from, to: i, worth }
    from = -1
  }
  return best
}

const softened = (values, reach) => values.map((_, i) => {
  const part = values.slice(Math.max(0, i - reach), i + reach + 1)
  return part.reduce((sum, value) => sum + value, 0) / part.length
})

/**
 * Lays the yards out again, in place. homes: { id, ring } in pixels. drives: what findDriveways found, or what a photograph of bare trees shows (sure, or none), if `winter` says so.
 * walks: middle lines of sidewalks in pixels. Homes that stand far from any street keep the photograph's paving.
 * Returns how many lots were laid out.
 */
export function layOut({ paved, hard, roads, width, height, metre }, homes, drives, walks, sidewalk, patios, winter) {
  const seen = paved.slice(), lots = new Uint8Array(paved.length), plan = new Float32Array(paved.length)
  // One pour has one colour. In the photograph it is a mix of shade, oil and parked cars.
  const w = width >> 1, h = height >> 1
  const painter = ([r, g, b, a]) => (x, y) => {
    const i = x >> 1, j = y >> 1
    // No patio is poured over a pool.
    if (i < w && j < h && hard[(j * w + i) * 4 + 3] < WATER) hard.set([r, g, b, a], (j * w + i) * 4)
  }
  let planned = 0
  for (const { id, ring } of homes) {
    const drive = drives.get(id), front = drive?.front ?? frontOf(ring, { roads, width, height, metre })
    if (!front) continue
    const { along, out, wall } = front
    const place = (u, v) => [u * along[0] + v * out[0], u * along[1] + v * out[1]]
    const pixel = (u, v) => {
      const [x, y] = place(u, v).map(Math.floor)
      return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x
    }
    const us = ring.map(([x, y]) => x * along[0] + y * along[1]), vs = ring.map(([x, y]) => x * out[0] + y * out[1])
    const west = Math.min(...us), east = Math.max(...us), back = Math.min(...vs)
    const left = west - 4 * metre, step = STRIP * metre, count = Math.ceil((east + 4 * metre - left) / step)
    const share = new Array(count).fill(0), street = new Array(count).fill(0)
    for (let i = 0; i < count; i++) {
      const u = left + (i + .5) * step
      let v = wall + .6 * metre
      while (v < wall + FARTHEST * metre && pixel(u, v) >= 0 && !roads[pixel(u, v)]) v++
      if (pixel(u, v) < 0 || !roads[pixel(u, v)]) continue
      street[i] = v
      let hits = 0, all = 0
      for (let at = wall + .8 * metre; at < v - KERB * metre; at++, all++) if (seen[pixel(u, at)] > 127) hits++
      share[i] = all ? hits / all : 0
    }
    const reached = street.filter(Boolean)
    // A drive around a turning circle has its own end at the curb, see winter-drives.js.
    const foot = drive?.foot
    if (!foot && reached.length < count * .6) continue
    const smooth = softened(share, 3)
    // A front yard that is paved all over is somebody's choice, and a round drive is too.
    if (smooth.filter(value => value >= .5).length > count * .8) continue
    planned++

    // The lot is cleared up to its street, and then gets back what was built on it.
    const depth = foot ? foot[0] * out[0] + foot[1] * out[1] : Math.max(...reached), reach = Math.hypot(east - west, depth - back) / 2 + (BESIDE + BEHIND) * metre
    const [mx, my] = place((west + east) / 2, (back + depth) / 2)
    for (let y = Math.max(0, Math.floor(my - reach)); y < Math.min(height, my + reach); y++) {
      for (let x = Math.max(0, Math.floor(mx - reach)); x < Math.min(width, mx + reach); x++) {
        const u = x * along[0] + y * along[1], v = x * out[0] + y * out[1]
        if (u > west - BESIDE * metre && u < east + BESIDE * metre && v > back - BEHIND * metre && v < depth + metre) lots[y * width + x] = 1
      }
    }

    /** How far out the front stands there. */
    const faceAt = at => {
      const crossings = ring.flatMap((_, i) => {
        const j = (i + 1) % ring.length, t = (at - us[i]) / (us[j] - us[i])
        return t >= 0 && t <= 1 ? [vs[i] + (vs[j] - vs[i]) * t] : []
      })
      return crossings.length ? Math.max(...crossings) : wall
    }
    const ideal = TWO_CARS / STRIP, run = bestRun(smooth, 2 / STRIP, size => Math.min(size, ideal) - Math.max(0, size - ideal * 1.4) * .6)
    let middle, wide
    // Near the street summer's shadows look like drives, so there the photograph of bare trees has the last word.
    if (run && !drive?.sure && !drive?.none && (!winter || depth - wall > DEEP * metre)) {
      middle = left + (run.from + run.to) / 2 * step
      wide = (run.to - run.from) * STRIP
    } else if (drive?.point && !drive.traced) {
      middle = drive.point[0] * along[0] + drive.point[1] * along[1]
      wide = drive.width
    }
    if (middle !== undefined) {
      const size = wide > 4.3 ? TWO_CARS : ONE_CAR
      // Beside the house a drive goes on to its back corner. In front of it, it ends at the garage.
      const past = middle < west - .5 * metre || middle > east + .5 * metre
      // The usual brightness along the middle says whether it is concrete or asphalt.
      const tones = []
      for (let v = wall + 2 * metre; v < depth - KERB * metre; v += metre) {
        const [x, y] = place(middle, v), at = ((y >> 1) * w + (x >> 1)) * 4
        if (hard[at + 3] < 128) tones.push(hard[at] * .3 + hard[at + 1] * .59 + hard[at + 2] * .11)
      }
      const tone = drive?.sure ? drive.pale ? 190 : 90 : tones.sort((a, b) => a - b)[tones.length >> 1] ?? 130, luck = Math.abs(Math.sin(middle * 12.9 + wall * 78.2)) * 14
      // A garage often stands back behind the rest of the front.
      const face = patios && !past ? faceAt(middle) : wall
      // Whoever builds drives of their own has to know about this one, or the garage opens onto the lawn beside it.
      if (patios) drives.set(id, { ...drive, point: place(middle, face), width: wide, beside: past })
      const paint = painter(tone > CONCRETE_FROM ? [CONCRETE[0] - luck, CONCRETE[1] - luck, CONCRETE[2] - luck, 115] : [84 + luck, 84 + luck, 86 + luck, 0])
      const end = street[clamp(Math.floor((middle - left) / step), 0, count - 1)] || depth
      let near = place(middle, past ? Math.max(back, wall - 9 * metre) : face - .1 * metre), far = place(middle, end + .4 * metre), behind = place(middle, past ? Math.max(back, wall - 9 * metre) : face - 1.5 * metre), beyond = place(middle, end + metre)
      if (foot) {
        // It meets the wall at an angle, so it begins a little behind it.
        const start = place(middle, face), long = Math.hypot(foot[0] - start[0], foot[1] - start[1]) / metre, on = (p, far) => p.map((value, k) => value + (foot[k] - start[k]) / long * far)
        near = on(start, past ? -2.5 : -1)
        behind = on(start, past ? -2.5 : -1.5)
        far = on(foot, .4)
        beyond = on(foot, 1)
      }
      // Whoever pours slabs needs their ends.
      if (patios) patios.push({ id, near, far, half: size / 2, pale: tone > CONCRETE_FROM, grey: drive?.grey })
      draw(plan, width, height, behind, beyond, (size / 2 - (patios ? .5 : 0)) * metre, paint)
      // Every other home under this roof has its own.
      const more = patios && !foot && drive?.more?.map(one => {
        const at = one.point[0] * along[0] + one.point[1] * along[1], face = faceAt(at), end = street[clamp(Math.floor((at - left) / step), 0, count - 1)] || depth, half = (one.width > 4.3 ? TWO_CARS : ONE_CAR) / 2
        patios.push({ id, near: place(at, face - .1 * metre), far: place(at, end + .4 * metre), half, pale: one.pale, grey: one.grey })
        draw(plan, width, height, place(at, face - 1.5 * metre), place(at, end + metre), (half - .5) * metre, painter(one.pale ? [...CONCRETE, 115] : [84, 84, 86, 0]))
        return { ...one, point: place(at, face) }
      })
      if (more) drives.set(id, { ...drives.get(id), more })
    }

    // Behind the house: where most of the first metres is paved, there is a patio.
    const rear = Array.from({ length: Math.ceil((east - west) / step) }, (_, i) => {
      let hits = 0
      for (let k = 1; k <= 8; k++) if (seen[pixel(west + (i + .5) * step, back - k * .5 * metre)] > 127) hits++
      return hits / 8
    })
    const patio = bestRun(softened(rear, 3), 2.4 / STRIP)
    if (patio) {
      const at = west + (patio.from + patio.to) / 2 * step, size = clamp((patio.to - patio.from) * STRIP, 3, 7)
      const near = place(at, back + .5 * metre), far = place(at, back - clamp(size * .7, 2.6, 4.2) * metre)
      // Who builds patios as slabs wants none in the picture.
      if (patios) patios.push({ near, far, half: size / 2 })
      else draw(plan, width, height, near, far, size / 2 * metre, painter([...CONCRETE, 115]))
    }
  }

  const slab = painter([...CONCRETE, 115])
  for (const walk of walks) for (let i = 1; i < walk.length; i += 1) {
    const a = walk[i - 1], b = walk[i], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    // Each piece reaches past its ends, so that the edge has no notch where two meet.
    const x = (b[0] - a[0]) / long * 4, y = (b[1] - a[1]) / long * 4
    draw(plan, width, height, [a[0] - x, a[1] - y], [b[0] + x, b[1] + y], sidewalk / 2 * metre, slab)
  }
  // The paving around a pool stays as the photograph shows it.
  const water = new Float32Array(w * h)
  for (let i = 0; i < water.length; i++) water[i] = hard[i * 4 + 3] >= WATER ? 1 : 0
  const deck = blur(water, w, h, Math.max(1, Math.round(metre * 1.25)))
  for (let i = 0; i < paved.length; i++) {
    const x = Math.min(w - 1, i % width >> 1), y = Math.min(h - 1, (i / width | 0) >> 1)
    const old = lots[i] && !roads[i] && deck[y * w + x] < .002 ? 0 : seen[i]
    paved[i] = Math.max(old, plan[i])
  }
  return { planned, lots }
}

/**
 * Lawns among homes, in place. Every lawn keeps the colour it has in the photograph, green or dry, but as one
 * lawn: each spot moves towards the usual colour of the grass some metres around it. Pixel by pixel the photograph
 * mixes grass with leaves, toys and shade.
 */
export function calmLawns({ soft, kind, width, height, metre }, lots, GROUND) {
  const w = width >> 1, h = height >> 1, size = w * h, reach = Math.max(1, Math.round(metre * 1.5))
  const open = new Float32Array(size), planes = [0, 1, 2, 3].map(() => new Float32Array(size))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = y * w + x, k = kind[y * 2 * width + x * 2]
    if (k !== GROUND.growing && k !== GROUND.bare) continue
    open[at] = 1
    for (let c = 0; c < 4; c++) planes[c][at] = soft[at * 4 + c]
  }
  const twice = plane => blur(blur(plane, w, h, reach), w, h, reach)
  const known = twice(open), around = planes.map(twice)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = y * w + x
    if (!lots[y * 2 * width + x * 2] || known[at] < .02) continue
    for (let c = 0; c < 4; c++) soft[at * 4 + c] += (around[c][at] / known[at] - soft[at * 4 + c]) * CALM
  }
}
