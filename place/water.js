// The water of a tile as a surface of its own: the shapes of the street map, laid a hand's breadth over the ground they cover.
import earcut from 'earcut'
import { classifyRings } from '@mapbox/vector-tile'
import { SLOTS, Skin } from './skin.js'

const LIFT = .1
/** How far the surface goes on beyond the tile's edge, a little more than the ground there, and how far down from there. */
const HEM = .4, SIDE = 4

/** The part of a convex shape where side(point) is not negative. */
function cut(points, side) {
  const result = []
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length], p = side(a), q = side(b)
    if (p >= 0) result.push(a)
    if (p >= 0 !== q >= 0) result.push([a[0] + (b[0] - a[0]) * p / (p - q), a[1] + (b[1] - a[1]) * p / (p - q)])
  })
  return result
}

// Metres from the shore to where nothing of the shallows is left.
const SHALLOW = 90, BIN = 90

/** How near the shore a spot is: 1 on it, 0 from SHALLOW metres on. Edges along the rim of the map's piece are no shore. */
function shoreOf(features, wide, deep) {
  const bins = new Map(), key = (x, y) => Math.floor(x / BIN) * 65536 + Math.floor(y / BIN), extent = features[0]?.extent ?? 4096
  const beyond = value => value <= 0 || value >= extent
  for (const feature of features) for (const ring of feature.loadGeometry()) for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1], ring[i]]
    if (a.x === b.x && beyond(a.x) || a.y === b.y && beyond(a.y)) continue
    const [p, q] = [a, b].map(({ x, y }) => [(x / extent - .5) * wide, (.5 - y / extent) * deep]), long = Math.hypot(q[0] - p[0], q[1] - p[1]), steps = Math.ceil(long / BIN) || 1, line = [...p, ...q], seen = new Set()
    for (let k = 0; k <= steps; k++) for (const j of [-1, 0, 1]) for (const i of [-1, 0, 1]) seen.add(key(p[0] + (q[0] - p[0]) * k / steps + i * BIN, p[1] + (q[1] - p[1]) * k / steps + j * BIN))
    for (const bin of seen) bins.has(bin) ? bins.get(bin).push(line) : bins.set(bin, [line])
  }
  return (x, y) => {
    let best = SHALLOW ** 2
    for (const [ax, ay, bx, by] of bins.get(key(x, y)) ?? []) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
      best = Math.min(best, (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2)
    }
    return 1 - Math.sqrt(best) / SHALLOW
  }
}

/**
 * layer: the water of the street map. grid: heights as in builder.js, size to a side with half a cell beyond each edge. The surface bends where
 * the drawn ground bends, so the ground never comes through, or lies at level(u, v) where level-water.js gave it a bed. The first number of the colour says how high the waves go, the third how near the shore is.
 */
export function waterOf(layer, grid, size, wide, deep, level) {
  const cells = size - 2, skin = new Skin(1024), list = [], edge = value => Math.max(.5, Math.min(cells + .5, value))
  const features = Array.from({ length: layer?.length ?? 0 }, (_, i) => layer.feature(i)).filter(({ type, properties: { brunnel, intermittent } }) => type === 3 && brunnel !== 'tunnel' && !intermittent)
  // Tidal rivers come twice, once as part of the sea. Two surfaces in one place would flicker.
  const sea = new Set(), isSea = ({ properties }) => properties.class === 'ocean', spot = ({ x, y }) => y * 65536 + x
  const shoreAt = shoreOf(features.filter(({ properties }) => properties.class !== 'swimming_pool'), wide, deep)
  for (const feature of features) if (isSea(feature)) for (const ring of feature.loadGeometry()) for (const point of ring) sea.add(spot(point))
  for (const feature of features) {
    const { class: kind } = feature.properties, shape = feature.loadGeometry(), lift = isSea(feature) ? LIFT : LIFT + .03
    if (sea.size && !isSea(feature) && shape.every(ring => ring.every(point => sea.has(spot(point))))) continue
    for (const rings of classifyRings(shape)) {
      const flat = [], holes = []
      rings.forEach((ring, k) => {
        if (k) holes.push(flat.length / 2)
        for (const { x, y } of ring) flat.push(edge(x / layer.extent * cells + .5), edge(y / layer.extent * cells + .5))
      })
      const indices = earcut(flat, holes), at = index => [flat[index * 2], flat[index * 2 + 1]]
      let area = 0
      for (let k = 0; k < indices.length; k += 3) {
        const [a, b, c] = [0, 1, 2].map(n => at(indices[k + n]))
        area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2 * (wide / cells) * (deep / cells)
      }
      // The second number is for pools.
      const pool = kind === 'swimming_pool' ? 255 : 0, calm = Math.round(255 * (kind === 'ocean' ? 1 : Math.max(.12, Math.min(.7, Math.sqrt(area) / 700))))
      for (let k = 0; k < indices.length; k += 3) {
        const three = [0, 1, 2].map(n => at(indices[k + n])), [west, east] = [Math.min, Math.max].map(pick => pick(...three.map(([x]) => x))), [north, south] = [Math.min, Math.max].map(pick => pick(...three.map(([, y]) => y)))
        for (let row = Math.floor(north); row < south; row++) {
          const strip = cut(cut(three, ([, y]) => y - row), ([, y]) => row + 1 - y)
          if (strip.length < 3) continue
          for (let column = Math.floor(west); column < east; column++) {
            const square = cut(cut(strip, ([x]) => x - column), ([x]) => column + 1 - x)
            if (square.length < 3) continue
            const [nw, ne, sw, se] = [0, 1, size, size + 1].map(step => grid[row * size + column + step])
            // The ground's two triangles meet from north-west to south-east.
            for (const way of [1, -1]) {
              const part = cut(square, ([x, y]) => (y - row - x + column) * way)
              if (part.length < 3) continue
              const first = skin.count
              while (first + part.length > skin.room) skin.make(skin.room * 2)
              part.forEach(([x, y], n) => {
                const fx = x - column, fy = y - row, ground = level && !pool ? level((x - .5) / cells, (y - .5) / cells) : way > 0 ? nw + (sw - nw) * fy + (se - sw) * fx : nw + (ne - nw) * fx + (se - ne) * fy
                const place = [((x - .5) / cells - .5) * wide, (.5 - (y - .5) / cells) * deep]
                skin.position.set([...place, Math.max(ground + lift, kind === 'ocean' ? 0 : -500)], (first + n) * 3)
                skin.normal.set([0, 0, 1], (first + n) * 3)
                skin.uv.set(place, (first + n) * 2)
                skin.colour.set([calm, pool, pool ? 0 : Math.round(255 * shoreAt(...place)), 255], (first + n) * 4)
              })
              skin.count += part.length
              // Along the tile's edge it goes on a little and then down: a lake beyond may lie lower, and there one saw the brown side of the tile as a line.
              part.forEach(([x, y], n) => {
                const [u, v] = part[(n + 1) % part.length], out = x === .5 && u === .5 ? [-1, 0] : x === cells + .5 && u === x ? [1, 0] : y === .5 && v === .5 ? [0, 1] : y === cells + .5 && v === y ? [0, -1] : undefined
                if (!out || Math.abs(x - u) + Math.abs(y - v) < 1e-6) return
                const ends = [first + n, first + (n + 1) % part.length], start = skin.count
                while (start + 4 > skin.room) skin.make(skin.room * 2)
                for (const [down, k] of [[0, 0], [0, 1], [SIDE, 0], [SIDE, 1]]) {
                  const [east, north, up] = skin.position.subarray(ends[k] * 3, ends[k] * 3 + 3), to = skin.count++
                  skin.position.set([east + out[0] * HEM, north + out[1] * HEM, up - .01 - down], to * 3)
                  skin.normal.set([0, 0, 1], to * 3)
                  skin.uv.set([east + out[0] * HEM, north + out[1] * HEM], to * 2)
                  skin.colour.set(skin.colour.subarray(ends[k] * 4, ends[k] * 4 + 4), to * 4)
                }
                // Which way round they turn, seen from above and from outside.
                const turn = (i, j, k) => { const [a, b, c] = [i, j, k].map(at => [skin.position[at * 3], skin.position[at * 3 + 1]]); return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) }
                const [a, b] = turn(ends[0], ends[1], start) > 0 ? [0, 1] : [1, 0], [p, q] = [ends[a], ends[b]], [r, t] = [start + a, start + b]
                list.push(p, q, t, p, t, r, r, t, t + 2, r, t + 2, r + 2)
              })
              for (let n = 2; n < part.length; n++) {
                const [a, b, c] = [part[0], part[n - 1], part[n]], turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
                // South is down in the map, so what turns right there turns left here.
                if (Math.abs(turn) > 1e-7) list.push(first, ...turn < 0 ? [first + n - 1, first + n] : [first + n, first + n - 1])
              }
            }
          }
        }
      }
    }
  }
  if (list.length) skin.lists[SLOTS.indexOf('Water')] = list
  return skin.finish()
}
