// A photograph from an aeroplane shows a drive with soft, wavy edges: a car hides one side, a tree the
// other. People pour drives straight. In front of each house this looks at strips that run from the wall
// to the street, decides for each whether it is paved, and draws the paved ones with clean edges.

const STRIP = .25
// Beside the house a drive may pass.
const BESIDE = 4
// Between here and the street lie the sidewalk and a strip of grass.
const KERB = 3.2
const SIDEWALK = 1.4
const NARROWEST = 2.2
const FARTHEST = 32

/** The front of a house as a frame: where along the wall, how far out, and where the wall and the street are. */
export function frontOf(ring, { roads, width, height, metre }) {
  let turn = 0, best
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) turn += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  ring.forEach((a, side) => {
    const b = ring[(side + 1) % ring.length], length = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (length < 4 * metre) return
    const out = [(b[1] - a[1]) / length, (a[0] - b[0]) / length].map(value => turn > 0 ? value : -value)
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2
    for (let reach = metre; reach < FARTHEST * metre; reach++) {
      const px = Math.floor(x + out[0] * reach), py = Math.floor(y + out[1] * reach)
      if (px < 0 || py < 0 || px >= width || py >= height) return
      if (!roads[py * width + px]) continue
      // A long wall a little further away is more of a front than a corner that is close.
      const cost = reach / metre - Math.min(length / metre, 12) * .5
      if (!(cost >= best?.cost)) best = { cost, out, along: [-out[1], out[0]] }
      return
    }
  })
  if (!best) return undefined
  const us = ring.map(([x, y]) => x * best.along[0] + y * best.along[1]), vs = ring.map(([x, y]) => x * best.out[0] + y * best.out[1])
  return { ...best, left: Math.min(...us) - BESIDE * metre, right: Math.max(...us) + BESIDE * metre, wall: Math.max(...vs) }
}

/** Straightens the paving between houses and their street, in place. homes: { ring } in pixels. Returns how many. */
export function tidyFronts({ paved, roads, width, height, metre }, homes) {
  const seen = paved.slice()
  let tidied = 0
  for (const { ring } of homes) {
    const front = frontOf(ring, { roads, width, height, metre })
    if (!front) continue
    const { along, out, left, right, wall } = front
    const pixel = (u, v) => {
      const x = Math.floor(u * along[0] + v * out[0]), y = Math.floor(u * along[1] + v * out[1])
      return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x
    }
    const step = STRIP * metre, count = Math.ceil((right - left) / step), share = new Float32Array(count), street = new Float32Array(count)
    let known = 0
    for (let i = 0; i < count; i++) {
      const u = left + (i + .5) * step
      let v = wall + .6 * metre
      while (v < wall + FARTHEST * metre && pixel(u, v) >= 0 && !roads[pixel(u, v)]) v++
      street[i] = pixel(u, v) >= 0 && roads[pixel(u, v)] ? v : 0
      const end = street[i] - KERB * metre
      let hits = 0, all = 0
      for (let at = wall + .8 * metre; at < end; at++) {
        all++
        if (seen[pixel(u, at)] > 127) hits++
      }
      if (all < 2 * metre) street[i] = 0
      else known++
      share[i] = all ? hits / all : 0
    }
    if (known < count * .7) continue
    const reach = 3, smooth = share.map((_, i) => {
      let sum = 0, n = 0
      for (let k = Math.max(0, i - reach); k <= Math.min(count - 1, i + reach); k++) if (street[k]) { sum += share[k]; n++ }
      return n ? sum / n : 0
    })
    // A round drive or a front yard that is paved all over is nothing to straighten.
    const mixed = smooth.filter(value => value > .3 && value < .7).length, full = smooth.filter(value => value >= .5).length
    if (mixed > count * .4 || full > count * .75) continue
    const runs = []
    for (let i = 0, from = -1; i <= count; i++) {
      const on = i < count && smooth[i] >= .5
      if (on && from < 0) from = i
      if (on || from < 0) continue
      if ((i - from) * STRIP >= NARROWEST) runs.push([left + from * step, left + i * step])
      from = -1
    }
    // Streets are drawn a little narrower than some are, and what is left of them looked like a wide slab.
    let slab = 0, band = 0
    for (let i = 0; i < count; i++) {
      for (let v = street[i] - KERB * metre; street[i] && v < street[i] - .5 * metre; v++) {
        band++
        if (seen[pixel(left + (i + .5) * step, v)] > 127) slab++
      }
    }
    const walk = slab > band * .6
    tidied++
    // Every pixel between the wall and the kerb is one or the other now, with an edge one pixel soft.
    const far = Math.max(...street), corners = [[left, wall], [right, wall], [right, far], [left, far]].map(([u, v]) => [u * along[0] + v * out[0], u * along[1] + v * out[1]])
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map(p => p[0])))), x1 = Math.min(width - 1, Math.ceil(Math.max(...corners.map(p => p[0]))))
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map(p => p[1])))), y1 = Math.min(height - 1, Math.ceil(Math.max(...corners.map(p => p[1]))))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = (x + .5) * along[0] + (y + .5) * along[1], v = (x + .5) * out[0] + (y + .5) * out[1]
        const strip = Math.floor((u - left) / step)
        if (v < wall + .2 * metre || strip < 0 || strip >= count || !street[strip] || v >= street[strip]) continue
        let inside = -Infinity
        for (const [from, to] of runs) inside = Math.max(inside, Math.min(u - from, to - u))
        // The drive goes on over the sidewalk, and the sidewalk goes on beside the drive.
        const kerb = v - street[strip] + KERB * metre
        if (kerb > 0 && inside < .5) {
          if (!walk) continue
          inside = Math.max(inside, Math.min(kerb, SIDEWALK * metre - kerb))
        }
        // At the far ends the neighbour's yard begins, and the photograph takes over again.
        const near = Math.min(u - left, right - u) / metre
        if (near < .5 && inside < 0 && !walk) continue
        paved[y * width + x] = Math.round(Math.max(0, Math.min(1, .5 + inside * .5)) * 255)
      }
    }
  }
  return tidied
}
