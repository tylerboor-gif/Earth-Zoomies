// A city from afar: the plain bodies of its buildings where no whole tile stands yet. All the tall ones, so that a downtown can be seen from
// its suburbs, and the largest of the others where a town is built closely. Without them Paris was a meadow with single towers, two kilometres away.
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import earcut from 'earcut'
import { PbfReader } from 'pbf'
import { Skin } from './skin.js'
import { tilesOf } from '../src/city/tiled.js'

// Metres.
const TALL = 32, HIGHEST = 1100
// The lower ones of a close town: how much of the ground is built on there, from which size and height on, and how many corners they may have together.
const CLOSE = .2, LARGE = 90, LOW = 9, ROOM = 6000
const STONES = [[196, 184, 162], [178, 168, 150], [160, 128, 104], [206, 200, 190], [128, 92, 78], [150, 146, 138]], GLASS = [[96, 120, 134], [84, 106, 124], [112, 130, 128], [74, 90, 104]]
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

/** Which of the city's fronts it wears, by the numbers of Facade.hlsl: 1 stone, 2 piers, 3 bands, 4 glass, 5 framed glass. */
function dressOf(height, seed) {
  const luck = seed * 7.31 % 1, family = height <= TALL ? luck < .8 ? 1 : 2 : height > 120 ? luck < .45 ? 4 : luck < .7 ? 2 : luck < .85 ? 5 : 3 : luck < .3 ? 1 : luck < .65 ? 2 : luck < .82 ? 3 : 4
  const paints = family > 3 ? GLASS : STONES, colour = paints[Math.floor(seed * 31.7 % 1 * paints.length)], shade = .92 + seed * 91.3 % 1 * .16
  return { family, colour: colour.map(value => value * shade), bay: family > 3 ? 1.6 : family === 1 ? 3.1 : 3.6, storey: family === 1 ? 3.3 : 3.9, variant: Math.floor(seed * 53.9 % 1 * 16) }
}

/** The same outline without what nobody sees from two kilometres: corners close to each other, and those hardly out of line. */
function plain(ring) {
  const far = ring.filter(([x, y], i) => { const [u, v] = ring[(i + ring.length - 1) % ring.length]; return Math.hypot(x - u, y - v) > 2.5 })
  const kept = far.filter(([x, y], i) => {
    const [a, b] = far[(i + far.length - 1) % far.length], [c, d] = far[(i + 1) % far.length]
    return Math.abs((c - a) * (b - y) - (a - x) * (d - b)) > 2 * Math.hypot(c - a, d - b)
  })
  return kept.length > 2 ? kept : ring
}
const areaOf = ring => ring.reduce((sum, [x, y], n) => { const [p, q] = ring[(n + 1) % ring.length]; return sum + x * q - p * y }, 0) / 2

/** streets: the tile of the street map. groundAt: metres above the sea at u, v from 0 to 1. taken: tells whether a spot belongs to others. tiled: how many of the old houses have tiles, see tiled.js. */
export function skylineOf(streets, groundAt, wide, deep, taken, tiled = 0) {
  const layer = streets?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(streets))).layers.building : undefined, skin = new Skin(2048)
  const tall = [], others = []
  let built = 0
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { render_height: height, render_min_height: bottom = 0, hide_3d: hidden } = feature.properties
    if (feature.type !== 3 || hidden || height > HIGHEST || bottom >= height) continue
    for (const rings of classifyRings(feature.loadGeometry())) {
      const units = rings.map(ring => ring.slice(0, -1)).filter(ring => ring.length > 2)
      if (!units.length) continue
      const middle = ['x', 'y'].map(k => units[0].reduce((sum, point) => sum + point[k], 0) / units[0].length / layer.extent)
      // Neighbours overlap a little.
      if (middle.some(value => value < 0 || value >= 1)) continue
      const metres = units.map(ring => ring.map(({ x, y }) => [(x / layer.extent - .5) * wide, (.5 - y / layer.extent) * deep])), area = Math.abs(areaOf(metres[0]))
      if (height > TALL) tall.push({ metres, middle, height, bottom })
      else if (area > LARGE && !(bottom > 2)) others.push({ metres: metres.filter((ring, k) => !k || Math.abs(areaOf(ring)) > 900).map(plain), middle, area, known: height > 5 ? height : undefined })
      built += area
    }
  }
  const share = built / (wide * deep)
  if (share > CLOSE) {
    // The map knows the height of one in two. The others are as high as houses are where they stand so close.
    const usual = 6 + Math.min(.5, share) * 20
    for (const one of others) one.height = one.known ?? usual * (.8 + Math.abs(Math.sin(one.area)) * .4) * Math.min(1, .6 + one.area / 800)
    let room = ROOM
    for (const one of others.filter(({ height }) => height > LOW).sort((a, b) => b.area * b.height - a.area * a.height)) {
      if ((room -= one.metres.reduce((sum, ring) => sum + ring.length, 0)) < 0) break
      tall.push({ ...one, bottom: 0 })
    }
  }
  let count = 0
  for (const { metres, middle, height, bottom } of tall) {
    const spot = [(middle[0] - .5) * wide, (.5 - middle[1]) * deep]
    if (taken?.(...spot)) continue
    const seed = Math.abs(Math.sin(Math.round(spot[0]) * 12.9898 + Math.round(spot[1]) * 78.233) * 43758.5453) % 1, { family, colour, bay, storey, variant } = dressOf(height, seed)
    const ground = groundAt(...middle.map(value => clamp(value, 0, 1))), foot = bottom > 2 ? bottom : -6, floors = Math.max(1, Math.round(height / storey)), one = height / floors
    const pack = [clamp(Math.round(bay * 100), 0, 1023) + clamp(Math.round(one * 100), 0, 1023) * 1024, family + variant * 256 + Math.min(floors, 127) * 4096]
    metres.forEach((ring, k) => {
      const around = ring.reduce((sum, [x, y], n) => { const [p, q] = ring[(n + 1) % ring.length]; return sum + x * q - p * y }, 0), turn = around > 0 === (k === 0) ? 1 : -1
      let run = 0
      ring.forEach((a, n) => {
        const b = ring[(n + 1) % ring.length], long = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (long < .3) return
        const [from, to] = [run / bay, (run + long) / bay], [low, high] = [Math.max(foot, 0) / one, floors - 1e-3]
        run += long
        skin.face('Facade', [[...a, ground + foot], [...b, ground + foot], [...b, ground + height], [...a, ground + height]], [(b[1] - a[1]) / long * turn, (a[0] - b[0]) / long * turn, 0],
          [[from, low], [to, low], [to, high], [from, high]], colour, Math.round(seed * 255), pack)
      })
    })
    const flat = metres.flat(2), holes = metres.slice(0, -1).reduce((list, ring) => [...list, (list.at(-1) ?? 0) + ring.length], []), corners = metres.flat(), stone = 96 + seed * 17 % 1 * 70
    const roof = tilesOf({ kind: 'apartments', height, seed }, tiled) ?? [stone, stone * .98, stone * .94]
    const indices = earcut(flat, holes)
    for (let k = 0; k < indices.length; k += 3) skin.face('RoofFlat', [0, 1, 2].map(n => [...corners[indices[k + n]], ground + height]), [0, 0, 1], [0, 1, 2].map(n => corners[indices[k + n]]), roof, 0,
      [0, 1, 2].map(n => { const [x, y] = corners[indices[k + n]]; return [x / wide + .5, .5 - y / deep] }))
    count++
  }
  return { count, mesh: skin.finish() }
}
