import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { surveyTile } from '../city/overture.js'
import { KIND } from './species.js'

// Single trees that people and city gardeners have put on OpenStreetMap, often with their kind.
const ZOOM = 13
const ROW_SPACING = 8
const METRES = 111195

const GENERA = {
  oak: 'quercus castanea juglans carya fagus',
  maple: 'acer platanus liquidambar aesculus liriodendron catalpa',
  linden: 'tilia ulmus zelkova carpinus corylus ostrya celtis morus ginkgo ficus magnolia cinnamomum',
  locust: 'gleditsia robinia fraxinus styphnolobium sophora gymnocladus koelreuteria sorbus ailanthus pterocarya cladrastis cercidiphyllum',
  birch: 'betula populus alnus salix',
  pine: 'pinus',
  spruce: 'picea abies larix pseudotsuga tsuga cedrus sequoia sequoiadendron metasequoia taxodium cryptomeria araucaria',
  cypress: 'cupressus juniperus thuja chamaecyparis cupressocyparis taxus calocedrus platycladus',
  palm: 'phoenix washingtonia cocos syagrus trachycarpus sabal roystonea butia livistona chamaerops archontophoenix arecaceae',
  acacia: 'acacia albizia delonix vachellia senegalia enterolobium samanea',
  eucalyptus: 'eucalyptus corymbia angophora melaleuca casuarina lophostemon',
  rainforest: 'mangifera swietenia terminalia ceiba hevea tectona artocarpus',
  olive: 'olea prosopis schinus parkinsonia elaeagnus quillaja',
  blossom: 'prunus malus pyrus crataegus cercis jacaranda lagerstroemia amelanchier cornus syringa laburnum bauhinia tabebuia handroanthus paulownia',
  shrub: 'ilex buxus ligustrum laurus nerium viburnum photinia',
}
const BY_GENUS = new Map(Object.entries(GENERA).flatMap(([kind, names]) => names.split(' ').map(name => [name, KIND[kind]])))
const metres = text => {
  const value = Number.parseFloat(text)
  return value > 0 ? /ft|'/.test(text) ? value * .3048 : value : undefined
}

/** What the map says about one tree: the kind if it is known, whether it has needles, and its height. */
export function readTags(tags) {
  const genus = (tags.genus || tags.species || tags['genus:en'] || tags.taxon || '').trim().toLowerCase().split(/[\s;,]+/)[0]
  const kind = BY_GENUS.get(genus) ?? (/^palm/.test(tags.leaf_type ?? '') || tags.type === 'palm' ? KIND.palm : undefined)
  const height = metres(tags.height), crown = metres(tags.diameter_crown)
  return {
    kind,
    needles: tags.leaf_type === 'needleleaved' ? true : tags.leaf_type === 'broadleaved' ? false : undefined,
    height: height > 1.5 && height < 70 ? height : undefined,
    crown: crown > .8 && crown < 35 ? crown : undefined,
  }
}

/** Every tree in one tile, as { lat, lon, ...what the map says }, closer than `reach` to the spot. */
export function readTrees(data, x, y, spot, reach) {
  if (!data?.byteLength) return []
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.land
  const found = []
  if (!layer) return found
  const n = 2 ** ZOOM, across = METRES * Math.cos(spot.lat * Math.PI / 180)
  const put = (px, py, tags) => {
    const lon = (x + px / layer.extent) / n * 360 - 180
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / layer.extent) / n))) * 180 / Math.PI
    // Tiles overlap a little. Each tree belongs to the one that it stands in.
    if (px < 0 || py < 0 || px >= layer.extent || py >= layer.extent) return
    if (Math.hypot((lon - spot.lon) * across, (lat - spot.lat) * METRES) < reach) found.push({ lat, lon, ...tags })
  }
  const unit = across * 360 / n / layer.extent
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i), { class: kind, source_tags: source } = feature.properties
    if (kind !== 'tree' && kind !== 'tree_row') continue
    let tags = {}
    // Most trees carry nothing but the word tree.
    if (source?.length > 20) {
      try {
        tags = JSON.parse(source)
      } catch {
        // A broken note still marks a tree.
      }
    }
    const known = readTags(tags)
    for (const line of feature.loadGeometry()) {
      if (feature.type === 1) for (const point of line) put(point.x, point.y, known)
      if (feature.type !== 2) continue
      let rest = 0
      for (let j = 1; j < line.length; j++) {
        const a = line[j - 1], b = line[j], length = Math.hypot(b.x - a.x, b.y - a.y) * unit
        let along = rest
        for (; along < length; along += ROW_SPACING) put(a.x + (b.x - a.x) * along / length, a.y + (b.y - a.y) * along / length, known)
        rest = along - length
      }
    }
  }
  return found
}

/** The mapped trees around a spot. A failure only means that the game guesses instead. */
export async function mappedTrees(spot, reach) {
  const n = 2 ** ZOOM, dLat = reach / METRES, dLon = dLat / Math.cos(spot.lat * Math.PI / 180)
  const column = lon => Math.floor((lon + 180) / 360 * n)
  const row = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)
  const jobs = []
  for (let y = row(spot.lat + dLat); y <= row(spot.lat - dLat); y++) {
    for (let x = column(spot.lon - dLon); x <= column(spot.lon + dLon); x++) {
      jobs.push(surveyTile('base', ZOOM, (x % n + n) % n, y).then(data => readTrees(data, x, y, spot, reach)).catch(() => []))
    }
  }
  return (await Promise.all(jobs)).flat()
}

