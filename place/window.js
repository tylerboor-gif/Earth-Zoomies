// A piece of a tile, as if it were a tile of its own. What the photographs tell about the homes around him comes from such a piece long before the whole tile is through.
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

/** The layers of a tile of streets: its bytes, or those of a piece that cutLand() made. */
export const layersOf = streets => streets?.layers ?? (streets?.byteLength ?? streets?.length ? new VectorTile(new PbfReader(new Uint8Array(streets))).layers : {})

/** land: rings, ids, streets, wide and circles of a tile, see lotsOf(). piece: { u, v, share }, its corner in the north-west and how much of the tile's width it has. */
export function cutLand({ rings, ids, shared, streets, wide, circles = [] }, { u, v, share }) {
  const near = (x, y, more) => x > -more && y > -more && x < 1 + more && y < 1 + more, kept = [], names = []
  for (let at = 0, index = 0; at < rings.length; index++) {
    const count = rings[at++], ring = Array.from({ length: count }, (_, k) => [(rings[at + k * 2] - u) / share, (rings[at + k * 2 + 1] - v) / share])
    at += count * 2
    if (!ring.some(([x, y]) => near(x, y, .1))) continue
    kept.push(count, ...ring.flat())
    names.push(ids?.[index])
  }
  const layers = Object.fromEntries(Object.entries(layersOf(streets)).filter(([name]) => name === 'transportation' || name === 'water' || name === 'landcover').map(([name, layer]) => {
    const { extent } = layer, moved = (value, from) => (value / extent - from) / share * extent
    return [name, { extent, length: layer.length, feature: i => {
      const feature = layer.feature(i)
      return { type: feature.type, properties: feature.properties, loadGeometry: () => feature.loadGeometry().map(line => line.map(({ x, y }) => ({ x: moved(x, u), y: moved(y, v) }))) }
    } }]
  }))
  return { rings: new Float32Array(kept), ids: names, shared, streets: { layers, byteLength: 1 }, wide: wide * share, circles: circles.map(([x, y, r]) => [(x - u) / share, (y - v) / share, r]).filter(([x, y]) => near(x, y, .1)) }
}

/** What was found in a piece, in the measure of the whole tile. */
export function uncut({ drives = {}, walks = [], parked, pools, told = {}, ...rest }, { u, v, share }) {
  const put = ([x, y]) => [u + x * share, v + y * share]
  return {
    ...rest,
    drives: Object.fromEntries(Object.entries(drives).map(([id, [x, y, width, beside, pale, more]]) => [id, width ? [...put([x, y]), width, beside, ...pale === undefined ? [] : [pale], ...more ? [more.map(([x, y, width]) => [...put([x, y]), width])] : []] : [0, 0, 0]])),
    walks: walks.map(walk => ({ ...walk, points: walk.points.map(put) })),
    parked: parked && Float32Array.from(parked, (value, i) => i % 4 === 0 ? u + value * share : i % 4 === 1 ? v + value * share : value),
    // See clearYards().
    told: Object.fromEntries(Object.entries(told).map(([id, { point, foot, traced, front, more, ...drive }]) => [id, drive.none ? drive : { ...drive, point: put(point), ...more && { more: more.map(one => ({ ...one, point: put(one.point) })) }, foot: foot && put(foot), traced: traced?.map(put), front: front && { ...front, wall: front.wall * share + u * front.out[0] + v * front.out[1] } }])),
    pools: pools?.map(pool => ({ ...pool, u: u + pool.u * share, v: v + pool.v * share })),
  }
}

/** The pieces of `side` pixels around a spot, [across, down] the tile from 0 to 1, at steps of `step` pixels. Nothing where it lies further than `reach` pixels outside. */
export function pieceAt([x, y], size, side, step, reach) {
  const beyond = value => Math.max(0, -value, value - 1) * size
  if (Math.hypot(beyond(x), beyond(y)) > reach) return undefined
  const from = value => Math.max(0, Math.min(size - side, Math.round((value * size - side / 2) / step) * step))
  return { u: from(x) / size, v: from(y) / size, share: side / size }
}

/** Without the homes so close to a cut side of their piece that their drive may run out of it. found: in the measure of the piece, see uncut(). margin: metres. */
export function wholeOnes(found, { rings, ids, wide }, { u, v, share }, margin) {
  const more = margin / wide, [west, north, east, south] = [u > 0 ? more : 0, v > 0 ? more : 0, u + share < 1 ? 1 - more : 1, v + share < 1 ? 1 - more : 1], cut = new Set()
  for (let at = 0, index = 0; at < rings.length; index++) {
    const count = rings[at++]
    let x = 0, y = 0
    for (let k = 0; k < count; k++, at += 2) { x += rings[at] / count; y += rings[at + 1] / count }
    if (x < west || y < north || x > east || y > south) cut.add(ids[index])
  }
  const inside = list => Object.fromEntries(Object.entries(list ?? {}).filter(([id]) => !cut.has(id)))
  return { ...found, drives: inside(found.drives), told: inside(found.told), walks: found.walks.filter(({ id }) => !id || !cut.has(id)) }
}

/** What a first look at a piece has told, in what the whole tile tells: no drive and no parked car changes before his eyes. */
export function settled({ drives, walks, parked }, first) {
  if (!first) return { drives, walks, parked }
  const { u, v, share } = first.piece, within = (x, y) => x > u && y > v && x < u + share && y < v + share, known = id => id !== undefined && id in first.drives, cars = (list, wanted) => Array.from({ length: list.length / 4 }, (_, i) => list.subarray(i * 4, i * 4 + 4)).filter(([x, y]) => within(x, y) === wanted).flatMap(car => [...car])
  return {
    drives: { ...drives, ...first.drives },
    walks: [...walks.filter(({ id }) => !known(id)), ...first.walks.filter(({ id }) => known(id))],
    parked: parked && first.parked ? new Float32Array([...cars(parked, false), ...cars(first.parked, true)]) : parked,
  }
}
