// Lawns: the ground of parks is painted as one, and a map tells where blades of grass stand around the player.
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { blur } from '../src/yards/yard-map.js'
import { DOTS, FINE, fillShapes } from './cover.js'
import { LAWN } from './even.js'
import { SLOTS } from './skin.js'

// Kinds of the street map that are grass from edge to edge. The rest of a park also has squares and gravel.
const MOWN = new Set(['grass', 'recreation_ground', 'village_green', 'meadow', 'grassland']), PARK = new Set(['park', 'garden', 'golf_course', 'allotments', 'flowerbed'])
const ROADS = { motorway: 13, trunk: 11, primary: 12, secondary: 10, tertiary: 9, minor: 7.5, service: 4.6, track: 3, path: 2.4, rail: 3, transit: 3 }
const LINEAR = Float32Array.from({ length: 256 }, (_, value) => (value / 255) ** 2.2)
const smooth = (low, high, value) => { const t = Math.max(0, Math.min(1, (value - low) / (high - low))); return t * t * (3 - 2 * t) }

/** What the map says about each dot, 0 to 255: mown grass, parks, and where nothing grows. */
function coverOf({ rings, streets, wide, stone }) {
  const layers = streets?.byteLength ?? streets?.length ? new VectorTile(new PbfReader(new Uint8Array(streets))).layers : {}, metre = DOTS / wide, mown = [], park = [], hard = []
  for (let i = 0; i < rings.length; i += rings[i] * 2 + 1) hard.push([Array.from({ length: rings[i] }, (_, k) => [rings[i + 1 + k * 2] * DOTS, rings[i + 2 + k * 2] * DOTS])])
  const each = (name, use) => { for (let i = 0, layer = layers[name]; i < (layer?.length ?? 0); i++) { const feature = layer.feature(i); use(feature.properties, feature.type, () => feature.loadGeometry().map(ring => ring.map(({ x, y }) => [x / layer.extent * DOTS, y / layer.extent * DOTS]))) } }
  each('landcover', ({ subclass }, type, shape) => { if (type === 3) MOWN.has(subclass) ? mown.push(shape()) : PARK.has(subclass) && park.push(shape()) })
  each('landuse', ({ class: kind }, type, shape) => { if (type === 3 && ['pitch', 'track', 'playground'].includes(kind)) hard.push(shape()) })
  each('water', ({ brunnel }, type, shape) => { if (type === 3 && brunnel !== 'tunnel') hard.push(shape()) })
  // The streets as they are drawn, or as the map has them.
  if (!stone) each('transportation', ({ class: kind, subclass, brunnel }, type, shape) => {
    if (brunnel === 'tunnel') return
    if (type === 3) return hard.push(shape())
    const half = (subclass === 'pedestrian' ? 5 : ROADS[kind] ?? 0) / 2 * metre
    if (type === 2 && half) for (const line of shape()) for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]], x = b[0] - a[0], y = b[1] - a[1], size = Math.hypot(x, y) || 1, p = x / size * half, q = y / size * half
      hard.push([[[a[0] - p - q, a[1] - q + p], [b[0] + p - q, b[1] + q + p], [b[0] + p + q, b[1] + q - p], [a[0] - p + q, a[1] - q - p]]])
    }
  })
  const cover = fillShapes(hard, DOTS)
  return { mown: mown.length && fillShapes(mown, DOTS), park: park.length && fillShapes(park, DOTS), hard: cover, metre }
}

/**
 * photo: { size, pixels: blue, green, red, 255 }, a fine one changed in place: a mown lawn shows only its lights and darks, not the tents and
 * brown shades of the day the picture was taken. taken: tells which spots, in metres from the middle, belong to others.
 * Returns where grass grows, one bit a dot.
 */
export function layLawns({ size, pixels }, land, taken) {
  const { mown, park, hard, metre } = coverOf(land), count = DOTS * DOTS, step = size / DOTS, odd = new Uint8Array(count)
  const at = (x, y) => (Math.floor((y + .5) * step) * size + Math.floor((x + .5) * step)) * 4
  const paved = k => land.stone ? land.stone[k >> 3] >> (k & 7) & 1 : 0
  const light = new Float32Array(count), living = new Float32Array(count)
  for (let y = 0, k = 0; y < DOTS; y++) for (let x = 0; x < DOTS; x++, k++) {
    const i = at(x, y), b = pixels[i], g = pixels[i + 1], r = pixels[i + 2]
    light[k] = r * .3 + g * .59 + b * .11
    living[k] = g > Math.max(r, b) + 3 ? 1 : 0
    // Gravel and stone are warm and pale. Tents are blue or white, and the shade of trees is dark.
    odd[k] = b > r + 4 || light[k] > 205 || light[k] < 88 ? 1 : 0
  }
  if ((mown || park) && step >= 1) {
    const reach = Math.max(1, Math.round(2.5 * metre)), around = blur(blur(living, DOTS, DOTS, reach), DOTS, DOTS, reach), broad = blur(light, DOTS, DOTS, reach), wider = blur(broad, DOTS, DOTS, reach * 6)
    const sure = new Float32Array(count)
    for (let k = 0; k < count; k++) {
      // The middle of the dot.
      if (hard[k] > 127 || paved(((k / DOTS | 0) * 2 + 1) * FINE + k % DOTS * 2 + 1)) continue
      if (mown && mown[k] > 127) sure[k] = 1
      else if (park && park[k] > 127) sure[k] = living[k] ? 1 : odd[k] ? smooth(.12, .35, around[k]) : smooth(.45, .75, around[k])
    }
    const soft = blur(sure, DOTS, DOTS, 1), mix = (plane, x, y) => {
      const u = Math.max(0, Math.min(DOTS - 1.001, (x + .5) / step - .5)), v = Math.max(0, Math.min(DOTS - 1.001, (y + .5) / step - .5)), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, k = j * DOTS + i
      return (plane[k] * (1 - p) + plane[k + 1] * p) * (1 - q) + (plane[k + DOTS] * (1 - p) + plane[k + DOTS + 1] * p) * q
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const near = Math.floor(y / step) * DOTS + Math.floor(x / step)
      if (!soft[near]) continue
      const share = mix(soft, x, y)
      if (share < .01) continue
      const i = (y * size + x) * 4, tone = Math.max(.78, Math.min(1.2, 1 + (mix(broad, x, y) / Math.max(20, mix(wider, x, y)) - 1) * .7)), own = pixels[i] * .11 + pixels[i + 1] * .59 + pixels[i + 2] * .3, fine = Math.max(-5, Math.min(5, (own - mix(broad, x, y)) * .2))
      for (let c = 0; c < 3; c++) pixels[i + 2 - c] += (LAWN[c] * tone + fine - pixels[i + 2 - c]) * share * .7
    }
  }
  const bits = new Uint8Array(FINE * FINE / 8), deep = land.deep ?? land.wide, share = size / FINE, times = FINE / DOTS
  for (let y = 0, k = 0; y < FINE; y++) for (let x = 0; x < FINE; x++, k++) {
    if (hard[Math.floor(y / times) * DOTS + Math.floor(x / times)] > 60 || paved(k)) continue
    const i = (Math.floor((y + .5) * share) * size + Math.floor((x + .5) * share)) * 4
    // As green as the ground has to be to lose its slabs in M_Ground.
    const green = LINEAR[pixels[i + 1]], lead = green - LINEAR[Math.max(pixels[i], pixels[i + 2])]
    if (lead < Math.min(.021, .2 * Math.max(green, .02)) || taken?.(((x + .5) / FINE - .5) * land.wide, (.5 - (y + .5) / FINE) * deep)) continue
    bits[k >> 3] |= 1 << (k & 7)
  }
  return bits
}

// A square of grass, metres to a side. Its edges are soft, so that squares side by side show neither seams nor rows. Blades of each form: how many, how wide, and in how many pieces they bend.
export const SQUARE = .5, BLUR = .32
const FORMS = [{ blades: 441, wide: .0075, bends: 2 }, { blades: 121, wide: .016, bends: 1 }, { blades: 36, wide: .045, bends: 1 }]
/** Blades for close by, further off, and far away. Colour: the blade's own tone, how dry it is, and how high up a corner lies. */
export function turf(form) {
  const { blades, wide, bends } = FORMS[form], position = [], uv = [], normal = [], colour = [], indices = [], rows = Math.ceil(Math.sqrt(blades))
  let state = 77 + form
  const roll = () => (state = state * 48271 % 2147483647) / 2147483647
  for (let i = 0; i < blades; i++) {
    const x = ((i % rows + roll()) / rows - .5 + (roll() + roll() - 1) * BLUR) * SQUARE, y = ((Math.floor(i / rows) + roll()) / Math.ceil(blades / rows) - .5 + (roll() + roll() - 1) * BLUR) * SQUARE, turn = roll() * Math.PI * 2, tall = .040 + roll() * .038, lean = (.25 + roll() * .8) * tall, half = wide * (.75 + roll() * .5) / 2
    const way = [Math.cos(turn), Math.sin(turn)], tone = 105 + roll() * 90, dry = roll() < .07 ? 255 : roll() * 60, first = position.length / 3
    for (let k = 0; k <= bends; k++) for (const side of k < bends ? [-1, 1] : [0]) {
      const up = k / bends, width = half * (k ? .8 : 1) * side
      // The roots go below the ground, which is never quite even.
      position.push(x + way[0] * lean * up * up - way[1] * width, y + way[1] * lean * up * up + way[0] * width, k ? tall * up : -.02)
      // Lit like the lawn as a whole, or it would look like straw thrown on it.
      const n = [way[0] * -.25 - way[1] * side * .25, way[1] * -.25 + way[0] * side * .25, 1], long = Math.hypot(...n)
      normal.push(...n.map(value => value / long))
      uv.push(side / 2 + .5, up)
      colour.push(tone, dry, up * 255, 255)
    }
    for (let k = 0; k < bends - 1; k++) indices.push(first + k * 2, first + k * 2 + 1, first + k * 2 + 3, first + k * 2, first + k * 2 + 3, first + k * 2 + 2)
    indices.push(first + bends * 2 - 2, first + bends * 2 - 1, first + bends * 2)
  }
  // A blade is seen from both sides. Its front is the one that its light belongs to.
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => position.slice(indices[i + k] * 3, indices[i + k] * 3 + 3)), p = b.map((value, k) => value - a[k]), q = c.map((value, k) => value - a[k]), n = [0, 1, 2].map(k => [0, 1, 2].reduce((sum, j) => sum + normal[indices[i + j] * 3 + k], 0))
    if ((p[1] * q[2] - p[2] * q[1]) * n[0] + (p[2] * q[0] - p[0] * q[2]) * n[1] + (p[0] * q[1] - p[1] * q[0]) * n[2] < 0) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]]
  }
  return { position: new Float32Array(position), uv: new Float32Array(uv), normal: new Float32Array(normal), colour: new Uint8Array(colour), indices: new Uint32Array(indices), sections: [{ slot: SLOTS.indexOf('Grass'), first: 0, count: indices.length }] }
}

/** No blade grows in a pool or on its rim. pools: see findPools(). */
export function leavePools(bits, pools, wide, deep) {
  for (const { u, v, ring } of pools) {
    const far = Math.max(...ring) + 1, [left, right] = [u - far / wide, u + far / wide].map(value => Math.max(0, Math.min(FINE - 1, Math.floor(value * FINE)))), [top, bottom] = [v - far / deep, v + far / deep].map(value => Math.max(0, Math.min(FINE - 1, Math.floor(value * FINE))))
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const east = ((x + .5) / FINE - u) * wide, north = (v - (y + .5) / FINE) * deep, k = (Math.atan2(north, east) / (2 * Math.PI) + 1) % 1 * ring.length, i = Math.floor(k), reach = ring[i % ring.length] * (1 - k + i) + ring[(i + 1) % ring.length] * (k - i)
      if (Math.hypot(east, north) < reach + .6) bits[(y * FINE + x) >> 3] &= ~(1 << (x & 7))
    }
  }
}
