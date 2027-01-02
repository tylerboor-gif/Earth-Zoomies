// Which plants belong to which part of the world. tools/plants/bake_ecoregions.py sorts the 847
// ecoregions of the RESOLVE 2017 map into the floras below, by this order, one byte for each tenth of a degree.
import { isUpland } from '../city/adobe.js'
import { KIND, SPECIES } from './species.js'

export const FLORA_WIDTH = 3600
export const FLORA_HEIGHT = 1800

const mix = text => {
  const weights = new Float32Array(SPECIES.length)
  for (const part of text.split(' ')) {
    const [name, share] = part.split(':')
    if (!(name in KIND)) throw new Error(`Unknown plant ${name}`)
    weights[KIND[name]] = Number(share)
  }
  // Running totals, so that a number from 0 to 1 picks a kind.
  const total = weights.reduce((sum, weight) => sum + weight)
  let sum = 0
  return weights.map(weight => (sum += weight / total))
}

/**
 * wood: forests. town: yards, streets and parks. open: what is scattered over grass and dry country.
 * warm: the usual leaf colour, from blue-green (0) to yellow-green (1). tall: against the usual height of each kind.
 * cover: how much green grass, dry grass, fern and bare desert is on the ground, from 0 to 1.
 */
const flora = (id, wood, town, open, warm, tall, cover, alpine = 'spruce:1') =>
  ({ id, wood: mix(wood), town: mix(town), open: mix(open), alpine: mix(alpine), warm, tall, cover })

export const FLORA = [
  // Open sea and anything unknown. Never drawn in place of a known flora.
  flora('unknown', 'oak:3 maple:2 pine:3 spruce:1', 'maple:3 linden:3 oak:2 birch:1 pine:1', 'shrub:1', .5, 1, [1, .2, .1, 0]),
  flora('ice', 'spruce:1', 'spruce:2 birch:1', 'shrub:1', .4, .5, [.2, .2, 0, .4]),
  flora('tundra', 'spruce:3 birch:3 shrub:4', 'spruce:3 birch:4 shrub:2', 'shrub:1', .5, .45, [.6, .5, .1, 0]),
  flora('taiga', 'spruce:11 pine:4 birch:4', 'birch:4 spruce:4 pine:3 linden:1 maple:1', 'shrub:5 birch:1', .4, .75, [.8, .1, .5, 0]),
  flora('northern-mixed', 'spruce:4 maple:4 birch:4 pine:3 oak:1', 'maple:5 birch:2 linden:3 spruce:3 oak:2 pine:1 locust:1', 'shrub:1', .45, .95, [1, 0, .6, 0]),
  flora('northeast', 'oak:6 maple:6 linden:2 pine:2 birch:2 spruce:1', 'maple:6 oak:4 linden:3 locust:2 pine:1 spruce:1 blossom:0.28 birch:1', 'shrub:1', .5, 1.05, [1, 0, .6, 0]),
  flora('midwest', 'oak:7 maple:4 linden:2 locust:2', 'maple:6 locust:5 linden:4 oak:3 spruce:.7 blossom:0.2 birch:1 pine:.6', 'shrub:1', .52, 1, [1, .15, .2, 0]),
  flora('southeast', 'pine:9 oak:6 maple:3 linden:2', 'oak:6 pine:5 maple:4 blossom:0.64 linden:2 cypress:.7', 'shrub:1', .55, 1.08, [1, .15, .35, 0], 'spruce:2 pine:1'),
  flora('florida', 'pine:6 oak:4 palm:4', 'oak:5 palm:7 pine:2 blossom:0.4 eucalyptus:.3', 'shrub:4 palm:1', .58, .95, [1, .15, .5, 0]),
  flora('plains', 'oak:4 locust:3 linden:2 maple:1', 'locust:4 maple:3 oak:3 linden:3 pine:2 spruce:1 cypress:1 blossom:0.4', 'shrub:3 sagebrush:1', .6, .85, [.65, .65, 0, 0]),
  flora('rockies', 'spruce:8 pine:6 birch:3', 'spruce:3 pine:3 birch:3 maple:2 locust:2 linden:1 blossom:0.4', 'sagebrush:2 shrub:1', .4, .95, [.7, .5, .1, 0]),
  flora('pacific-northwest', 'spruce:12 pine:1 maple:3', 'maple:4 spruce:5 birch:2 linden:2 blossom:0.8 oak:1', 'shrub:1', .38, 1.3, [1, 0, 1, 0]),
  flora('sierra', 'pine:8 spruce:4 oak:3', 'pine:5 oak:4 maple:1 cypress:1', 'shrub:2 sagebrush:1', .45, 1.2, [.5, .7, .1, 0]),
  flora('california', 'oak:7 eucalyptus:1 pine:2 olive:2', 'palm:3 eucalyptus:2 oak:4 blossom:0.8 cypress:2 olive:3 linden:2 pine:2 maple:1', 'shrub:2 sagebrush:3', .55, .8, [.35, .9, 0, .1]),
  flora('great-basin', 'cypress:3 olive:3 pine:4', 'locust:3 linden:2 maple:2 pine:2 spruce:1 blossom:0.4 cypress:1', 'sagebrush:9 shrub:1', .5, .65, [.15, .7, 0, .5]),
  flora('sonoran', 'olive:6 locust:1 acacia:1', 'palm:4 olive:6 acacia:2 locust:1 cypress:1 pine:1', 'sagebrush:7 shrub:2 olive:1', .62, .75, [.05, .35, 0, .9]),
  flora('pine-oak', 'pine:7 oak:6', 'cypress:2 blossom:1.2 linden:3 oak:2 palm:1 eucalyptus:1 pine:1', 'shrub:3 sagebrush:1', .55, .9, [.6, .5, .2, 0], 'pine:1 spruce:1'),
  flora('rainforest', 'rainforest:12 palm:2', 'rainforest:5 palm:6 blossom:0.4 acacia:1 oak:1', 'shrub:3 palm:1', .6, .95, [1, 0, 1, 0], 'shrub:1 rainforest:1'),
  flora('tropical-dry', 'acacia:3 rainforest:3 oak:3 locust:3', 'palm:4 rainforest:3 acacia:2 blossom:0.8 oak:2 locust:1', 'shrub:4 sagebrush:1 palm:1', .66, .7, [.6, .6, .1, 0], 'pine:1 shrub:1'),
  flora('savanna', 'acacia:7 locust:2 oak:2', 'acacia:4 blossom:1.2 palm:2 oak:2 eucalyptus:2 cypress:1', 'shrub:4 acacia:3 sagebrush:1', .68, .8, [.4, .9, 0, 0], 'cypress:1 shrub:1'),
  flora('cerrado', 'acacia:3 oak:4 locust:3 palm:2', 'palm:4 rainforest:3 blossom:1.2 oak:2 acacia:1', 'shrub:5 acacia:1 palm:1', .66, .7, [.7, .6, .1, 0], 'shrub:1'),
  flora('hot-desert', 'acacia:3 palm:4 olive:1', 'palm:8 acacia:3 olive:3 eucalyptus:1 cypress:1', 'sagebrush:6 acacia:1', .62, .65, [0, .2, 0, 1], 'cypress:1 sagebrush:1'),
  flora('cold-steppe', 'birch:4 linden:2 spruce:2 pine:1', 'birch:5 linden:4 maple:1 cypress:1 spruce:1 locust:1', 'sagebrush:4 shrub:1', .55, .75, [.3, .9, 0, .25]),
  flora('europe', 'oak:6 linden:5 maple:3 birch:3 pine:3 spruce:3', 'linden:7 maple:5 oak:3 birch:2 locust:2 blossom:0.4 pine:1 cypress:.5', 'shrub:1', .47, 1, [1, 0, .5, 0]),
  flora('european-mountains', 'spruce:9 linden:3 pine:3 maple:1', 'linden:3 maple:3 spruce:3 birch:2 pine:1 blossom:0.4', 'shrub:1', .4, 1.05, [1, .1, .5, 0]),
  flora('mediterranean', 'oak:4 pine:5 olive:4 cypress:1', 'cypress:3 olive:3 pine:4 linden:4 palm:2 blossom:0.4 oak:1 locust:1', 'shrub:3 sagebrush:3 olive:2', .5, .72, [.3, .8, 0, .05], 'pine:1 spruce:1'),
  flora('east-australia', 'eucalyptus:12 rainforest:1 acacia:1', 'eucalyptus:6 blossom:0.8 linden:2 palm:2 oak:1 pine:1', 'shrub:3 eucalyptus:1', .5, 1, [.7, .5, .4, 0], 'eucalyptus:1'),
  flora('dry-australia', 'eucalyptus:8 acacia:4', 'eucalyptus:7 acacia:2 palm:1 blossom:0.4 olive:1', 'shrub:3 sagebrush:4 acacia:2', .55, .55, [.05, .7, 0, .7], 'eucalyptus:1'),
  flora('new-zealand', 'rainforest:4 linden:3 spruce:1 pine:2', 'linden:3 oak:2 maple:2 blossom:0.4 pine:2 cypress:1 palm:1', 'shrub:1', .42, .8, [1, .2, 1, 0], 'linden:1 shrub:1'),
  flora('east-asia', 'oak:5 pine:4 maple:3 cypress:1 linden:2', 'linden:5 oak:3 maple:2 blossom:0.8 pine:2 cypress:1 locust:1', 'shrub:1', .5, .85, [1, .1, .4, 0], 'spruce:2 pine:1'),
  flora('japan', 'spruce:5 oak:4 maple:4 pine:3', 'linden:4 blossom:1.6 maple:3 oak:2 pine:3 cypress:1', 'shrub:1', .45, .9, [1, 0, .8, 0]),
  flora('himalaya', 'spruce:4 pine:4 oak:4', 'pine:3 linden:2 oak:2 eucalyptus:1 birch:1', 'shrub:2 sagebrush:1', .48, .95, [.7, .4, .4, 0]),
  flora('high-plateau', 'birch:1 cypress:1 olive:1', 'birch:3 eucalyptus:2 cypress:2 linden:1', 'sagebrush:3 shrub:2', .55, .5, [.3, .8, 0, .3], 'shrub:1'),
  flora('pampas', 'acacia:2 olive:2 eucalyptus:2', 'linden:4 blossom:1.2 eucalyptus:2 locust:2 palm:1 cypress:1 pine:1', 'shrub:4 sagebrush:1', .55, .8, [.8, .4, 0, 0], 'shrub:1'),
  flora('patagonia', 'oak:2 birch:2 linden:3 cypress:1', 'birch:4 pine:2 spruce:1 linden:2', 'sagebrush:5 shrub:2', .5, .75, [.3, .8, .1, .2], 'linden:1 shrub:1'),
  flora('southern-africa', 'acacia:3 olive:3 eucalyptus:2 pine:2', 'oak:2 eucalyptus:3 pine:3 blossom:1.2 olive:2 palm:1 cypress:1', 'shrub:4 sagebrush:2', .55, .75, [.4, .8, 0, .1], 'shrub:1'),
]
const INDEX = Object.fromEntries(FLORA.map(({ id }, index) => [id, index]))
export const floraNamed = id => FLORA[INDEX[id]]

const MAP_URL = `${import.meta.env?.BASE_URL ?? './'}world/plants/ecoregions.bin`
let loading

/** The packed world map of floras, one byte for each cell, north-west corner first. */
export async function unpackFlora(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
  const cells = new Uint8Array(await new Response(stream).arrayBuffer())
  if (cells.length !== FLORA_WIDTH * FLORA_HEIGHT) throw new Error('The map of floras has an unexpected size.')
  return cells
}

/** Loads the map once. Without it every place gets a guess from its latitude. A worker needs the full address. */
export function loadFlora(url = MAP_URL) {
  return loading ??= fetch(url).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.arrayBuffer()
  }).then(unpackFlora).catch(() => {
    loading = undefined
    return undefined
  })
}

function guess(lat) {
  const away = Math.abs(lat)
  return floraNamed(away > 68 ? 'tundra' : away > 56 ? 'taiga' : away > 24 ? 'unknown' : 'rainforest')
}

export function floraAt(cells, lat, lon) {
  if (!cells) return guess(lat)
  const row = Math.max(0, Math.min(FLORA_HEIGHT - 1, Math.floor((90 - lat) * 10)))
  const column = (Math.floor((lon + 180) * 10) % FLORA_WIDTH + FLORA_WIDTH) % FLORA_WIDTH
  const index = cells[row * FLORA_WIDTH + column]
  const found = index && FLORA[index] || guess(lat)
  // The map counts the dry uplands of New Mexico among the Rocky Mountains around them.
  return found.id === 'rockies' && isUpland(lat, lon) ? floraNamed('great-basin') : found
}

/** Green grass, dry grass, fern and desert, each from 0 to 1. */
export async function groundCoverAt(lat, lon) {
  return floraAt(await loadFlora(), lat, lon).cover
}

/** The kind that a number from 0 to 1 picks from a mix. */
export function pick(running, roll) {
  let kind = 0
  while (kind < running.length - 1 && running[kind] <= roll) kind++
  return kind
}
