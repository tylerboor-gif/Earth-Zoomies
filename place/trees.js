// Where the trees of a street tile stand, and their models. The rules are those of the browser game (src/plants); only
// what it draws on canvases there is worked out from shapes here.
import { GRID, CLOSED } from './crowns.js'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { unzlibSync } from 'fflate'
import { LEAFY } from '../src/lidar/grid.js'
import { REGION, clamp, degreeMetres, noise } from '../src/live-ground/recipe.js'
import { besideCar, parkedAround } from '../src/plants/beside-cars.js'
import { adobeShare } from '../src/city/adobe.js'
import { floraAt } from '../src/plants/climate.js'
import { mappedTrees } from '../src/plants/mapped-trees.js'
import { findCrowns, leafColour } from '../src/plants/photo-crowns.js'
import { gatherSites, plantTrees, streetRows } from '../src/plants/planting.js'
import { KIND, SPECIES, grownKind, heightOf, kindOf, measuredHeight, seedOf } from '../src/plants/species.js'
import { plantYards } from '../src/facts/yard-trees.js'
import { LEAFY as SPOTS } from './crowns.js'
import { ROAD_RADIUS, makeRoadClearance } from '../src/vegetation-sites.js'
import { claimed } from './claims.js'
import { FINE, fillShapes } from './cover.js'
import { turf } from './grass.js'
import { latOf, load, ZOOM } from './load.js'
import { Packer, addMesh } from './pack.js'
import { SLOTS } from './skin.js'
import { drynessOf } from './dry.js'
import { packThings } from './things.js'
import { bushes } from './woods.js'

const EXTENT = 4096, MASK = 1024, MOST = 20000, STEEP = 1.5
const URBAN = new Set(['commercial', 'industrial', 'retail', 'school', 'university', 'hospital', 'railway', 'garages', 'quarter', 'suburb', 'neighbourhood'])
let flora
const floras = () => flora ??= load('game://ecoregions.bin').then(response => response.arrayBuffer()).then(bytes => unzlibSync(new Uint8Array(bytes))).catch(() => undefined)
/** What the map of plants says about a place, without a step where one cell of it meets the next. */
async function coverAt(lat, lon, read) {
  const cells = await floras(), x = lon * 10 - .5, y = lat * 10 - .5, i = Math.floor(x), j = Math.floor(y), of = (i, j) => read(floraAt(cells, (j + .5) / 10, (i + .5) / 10).cover)
  const row = j => of(i, j) * (1 - x + i) + of(i + 1, j) * (x - i)
  return row(j) * (1 - y + j) + row(j + 1) * (y - j)
}

/** How far a place is desert, from 0 to 1. */
export const desertAt = (lat, lon) => coverAt(lat, lon, cover => cover[3])
/** How dry it is there, from 0 to 1, see dry.js. */
export const drynessAt = (lat, lon) => coverAt(lat, lon, drynessOf)

/** How wide the crown is that the sharp photograph shows at a spot, in metres. sharp: see crowns.js. */
function widths(sharp, wide) {
  const cells = new Map(), side = 8 / wide, key = (i, j) => i * 4096 + j
  for (let i = 0; i < sharp.length; i += 5) {
    const at = key(Math.floor(sharp[i] / side), Math.floor(sharp[i + 1] / side))
    cells.has(at) ? cells.get(at).push(i) : cells.set(at, [i])
  }
  return (s, t) => {
    let best, least = 3
    for (let i = Math.floor(s / side) - 1; i <= Math.floor(s / side) + 1; i++) for (let j = Math.floor(t / side) - 1; j <= Math.floor(t / side) + 1; j++) for (const k of cells.get(key(i, j)) ?? []) {
      const away = Math.hypot(sharp[k] - s, sharp[k + 1] - t) * wide
      if (away < least) least = away, best = sharp[k + 2] * 2
    }
    return best
  }
}

/** The share of leaves in the coarse photograph that makes a wood around homes. */
const THICK = .6
/** How wide a crown in a yard really is against what the coarse photograph shows, where its shade and the dark lawn beside it count too: measured where both are known. */
const NARROWER = .72
const ROUND = [KIND.birch, KIND.linden, KIND.maple, KIND.locust, KIND.oak]
/** A tree as tall as it is known to be and as wide as the photograph shows it: of a kind that grows so, or else a little taller or lower. */
export function fitted(kind, tall, width, seed) {
  if (!width) return { kind: grownKind(kind, tall), tall }
  const off = one => Math.abs(Math.log(tall * SPECIES[one].spread / width))
  // Among those that fit about as well, its own kind or chance decides, or a street would be one kind.
  if (ROUND.includes(kind) && off(kind) > .22) {
    const least = Math.min(...ROUND.map(off)), close = ROUND.filter(one => off(one) < least + .18)
    kind = close[Math.floor(seed * close.length) % close.length]
  }
  const usual = width / SPECIES[kind].spread
  return { kind, tall: clamp(tall, usual * .85, usual * 1.2) }
}

const NEEDLES = new Set([KIND.pine, KIND.spruce, KIND.cypress, KIND.oak, KIND.maple, KIND.linden, KIND.locust, KIND.birch])
/** Pinyon and juniper of dry country are low and as wide as they are tall, which the gnarled olive shows best. wild: no yard or street. known: a scan measured it. */
export function dryTree({ kind, tall }, width, wild, known) {
  if (!wild || !NEEDLES.has(kind)) return { kind, tall }
  if (known ? tall > 8.5 : !width || width > 6.5) return { kind, tall }
  return { kind: KIND.olive, tall: known ? Math.max(2.2, tall) : clamp(width * .95, 2.2, 6.5) }
}

/** Ground cover of a tile as masks from 0 to 255, north-west corner first. */
function covers(layers, footprints) {
  // The street map gives some rivers twice, so each shape is filled by itself.
  const shapes = { roof: footprints.map(ring => [ring]), urban: [], wood: [], farm: [], grass: [], water: [] }
  const add = (name, feature, layer) => shapes[name].push(feature.loadGeometry().map(ring => ring.map(({ x, y }) => [x / layer.extent * MASK, y / layer.extent * MASK])))
  const each = (name, choose) => {
    const layer = layers[name]
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i), found = feature.type === 3 && choose(feature.properties)
      if (found) add(found, feature, layer)
    }
  }
  each('landuse', ({ class: kind }) => kind === 'residential' || URBAN.has(kind) ? 'urban' : ['cemetery', 'pitch'].includes(kind) ? 'grass' : undefined)
  each('landcover', ({ class: kind, subclass }) => kind === 'wood' ? 'wood' : kind === 'farmland' ? 'farm' : kind === 'grass' && !['scrub', 'heath'].includes(subclass) ? 'grass' : undefined)
  each('water', ({ intermittent, brunnel }) => !intermittent && brunnel !== 'tunnel' ? 'water' : undefined)
  each('transportation', () => 'roof')
  return Object.fromEntries(Object.entries(shapes).map(([name, list]) => [name, fillShapes(list, MASK)]))
}

/** The mean colour in small squares, as the satellite would see it. sheet: blue, green, red. */
function calmed({ size, pixels }, cells = 128) {
  const wide = size / cells, result = new Float32Array(cells * cells * 3)
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    let red = 0, green = 0, blue = 0
    for (let y = 0; y < wide; y++) for (let x = 0, at = ((j * wide + y) * size + i * wide) * 4; x < wide; x++, at += 4) {
      red += pixels[at + 2]
      green += pixels[at + 1]
      blue += pixels[at]
    }
    const to = (j * cells + i) * 3
    result[to] = red / wide / wide
    result[to + 1] = green / wide / wide
    result[to + 2] = blue / wide / wide
  }
  return (u, v) => {
    const at = (Math.min(cells - 1, Math.floor(v * cells)) * cells + Math.min(cells - 1, Math.floor(u * cells))) * 3
    return { red: result[at], green: result[at + 1], blue: result[at + 2] }
  }
}

/** Asks a laser scan about a spot in metres from the middle of the tile. */
function scanned(grid, lat, lon) {
  if (!grid) return undefined
  const metres = degreeMetres(lat), east = (grid.lon - lon) * metres.east, north = (grid.lat - lat) * metres.north
  const { size, reach, height, marks, year } = grid
  const cell = (x, y) => [Math.floor(x - east + reach), Math.floor(y - north + reach)]
  const top = (x, y, radius, any) => {
    const [cx, cy] = cell(x, y)
    let best = 0
    for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
      const u = cx + i, v = cy + j
      if (i * i + j * j > radius * radius + 1 || u < 0 || v < 0 || u >= size || v >= size || !any && !(marks[v * size + u] & LEAFY)) continue
      best = Math.max(best, height[v * size + u])
    }
    return best / 10
  }
  // Where the scan has a hole, everything is zero for many metres around.
  const seen = (x, y) => {
    const [cx, cy] = cell(x, y)
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) return false
    for (let v = Math.max(0, cy - 9); v <= Math.min(size - 1, cy + 9); v += 3) for (let u = Math.max(0, cx - 9); u <= Math.min(size - 1, cx + 9); u += 3) if (height[v * size + u] || marks[v * size + u]) return true
    return false
  }
  return {
    sees: seen,
    year,
    /** Nothing but the ground, and the scan was there. */
    bare: (x, y) => seen(x, y) && top(x, y, 2, true) < 1.2,
    /** The true height of a tree that was guessed to be so tall. */
    measure(x, y, guess) {
      if (!seen(x, y)) return guess
      const leaves = top(x, y, 3)
      return measuredHeight(guess, leaves, year, leaves > 2.5 ? 0 : top(x, y, 3, true))
    },
    /** Crowns that nobody planted yet. taken: [x, y, height] in metres. */
    missing(planted) {
      const taken = new Uint8Array(size * size), found = []
      const clear = (cx, cy, wide) => { for (let v = Math.max(0, cy - wide); v <= Math.min(size - 1, cy + wide); v++) for (let u = Math.max(0, cx - wide); u <= Math.min(size - 1, cx + wide); u++) taken[v * size + u] = 1 }
      for (const [x, y, tall] of planted) {
        const [cx, cy] = cell(x, y)
        if (cx >= 0 && cy >= 0 && cx < size && cy < size) clear(cx, cy, Math.round(clamp(tall * .36, 3, 7)))
      }
      const tops = []
      for (let y = 3; y < size - 3; y++) for (let x = 3; x < size - 3; x++) {
        const at = y * size + x, tall = height[at]
        if (tall < 45 || taken[at] || !(marks[at] & LEAFY)) continue
        const radius = tall > 160 ? 3 : 2
        let highest = true, leafy = 0
        for (let j = -radius; j <= radius && highest; j++) for (let i = -radius; i <= radius; i++) {
          const other = at + j * size + i
          if (height[other] > tall || height[other] === tall && other < at) { highest = false; break }
          if (marks[other] & LEAFY) leafy++
        }
        if (highest && leafy > 5) tops.push([x, y, tall])
      }
      tops.sort((a, b) => b[2] - a[2])
      for (const [x, y, tall] of tops) {
        if (taken[y * size + x]) continue
        clear(x, y, Math.round(clamp(tall * .032, 3, 6)))
        found.push([x + .5 - reach + east, y + .5 - reach + north, tall / 10])
      }
      return found
    },
  }
}

/**
 * The trees of a tile. rings: footprints as numbers from 0 to 1 across the tile, each led by how many points follow.
 * shrubs and cars: as composeTile() gives them. sharp: crowns out of the sharp photograph, five numbers each, see archive() in photo.js. closed: where its leaves close, see crowns.js.
 * sheet: its photograph, or the satellite's colours if photographed is false. ground: heights on a grid as in builder.js.
 */
export async function trees({ x, y, rings, streets, ground, gridSize, wide, grid, shrubs = [], cars = [], poles = [], lanes, sharp, closed, woods, kinds, leafy, yards }, sheet, photographed) {
  const lat = latOf(y + .5), lon = (x + .5) / 2 ** ZOOM * 360 - 180, metres = degreeMetres(lat), deep = (latOf(y) - latOf(y + 1)) * metres.north
  const layers = streets?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(streets))).layers : {}
  const limit = new Promise(resolve => setTimeout(resolve, 6000, []))
  const [mapped, cells] = await Promise.all([Promise.race([mappedTrees({ lat, lon }, wide * .71).catch(() => []), limit]), floras()])
  const footprints = []
  for (let i = 0; i < rings.length; i += rings[i] * 2 + 1) footprints.push(Array.from({ length: rings[i] }, (_, k) => [rings[i + 1 + k * 2] * MASK, rings[i + 2 + k * 2] * MASK]))
  const masks = covers(layers, footprints), colours = calmed(sheet), onRoad = makeRoadClearance(layers.transportation, { x, y, extent: EXTENT }, ZOOM)

  // The planting rules work on a larger square around the middle of the tile.
  const place = { lat, lon }, across = REGION / wide, down = REGION / deep
  const inTile = (u, v) => [(u - .5) * across + .5, (v - .5) * down + .5]
  const inPlace = (s, t) => ({ u: (s - .5) / across + .5, v: (t - .5) / down + .5 })
  const maskAt = (s, t) => Math.min(MASK - 1, Math.floor(t * MASK)) * MASK + Math.min(MASK - 1, Math.floor(s * MASK))
  const outside = (s, t) => s < 0 || t < 0 || s >= 1 || t >= 1
  const heightAt = (s, t) => {
    const fx = clamp(s, 0, .9999) * (gridSize - 2) + .5, fy = clamp(t, 0, .9999) * (gridSize - 2) + .5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, i = y0 * gridSize + x0
    // As the ground is folded, see landOf() in place/tiles.js.
    return ty > tx ? ground[i] + (ground[i + gridSize] - ground[i]) * ty + (ground[i + gridSize + 1] - ground[i + gridSize]) * tx : ground[i] + (ground[i + 1] - ground[i]) * tx + (ground[i + gridSize + 1] - ground[i + 1]) * ty
  }
  const onLane = (east, north) => {
    const column = Math.floor((east / wide + .5) * FINE), row = Math.floor((.5 - north / deep) * FINE), k = row * FINE + column
    return column >= 0 && row >= 0 && column < FINE && row < FINE && lanes[k >> 3] >> (k & 7) & 1
  }
  /** known: the map has the tree. seen: so has a photo or scan. Those may stand as close to the street's real edge as they do, on a median too. */
  const blocked = (s, t, known, seen = known) => {
    if (outside(s, t)) return true
    const at = maskAt(s, t)
    return !known && (masks.roof[at] > 90 || masks.water[at] > 90) || Boolean(seen && lanes ? onLane((s - .5) * wide, (.5 - t) * deep) : onRoad(s * EXTENT, t * EXTENT))
  }
  const settle = site => {
    const [s, t] = inTile(site.u, site.v), seen = site.mapped || site.radius > 0
    if (!blocked(s, t, site.mapped, seen)) return site
    for (const step of site.mapped ? [1.5, 3] : [2, 4, 6]) for (let turn = 0; turn < 8; turn++) {
      const u = site.u + Math.cos(turn * Math.PI / 4) * step / REGION, v = site.v + Math.sin(turn * Math.PI / 4) * step / REGION
      if (!blocked(...inTile(u, v), site.mapped, seen)) return { ...site, u, v }
    }
    return undefined
  }
  const sample = (u, v, known) => {
    const [s, t] = inTile(u, v)
    if (outside(s, t) || !known && blocked(s, t)) return undefined
    const at = maskAt(s, t), height = heightAt(s, t), step = 30 / wide
    return { ...colours(s, t), wood: masks.wood[at] / 255, urban: masks.urban[at] / 255 * .5, farm: masks.farm[at] / 255, grass: masks.grass[at] / 255, height, sun: 1,
      steep: Math.min(STEEP, Math.hypot(heightAt(s + step, t) - height, heightAt(s, t + step) - height) / 30) }
  }

  // In the coarse photograph lawns in the shade look like leaves too.
  let crowns, wooded, thick = () => false
  const known = { cells }, inWood = (s, t) => closed ? closed[Math.floor(t * GRID) * GRID + Math.floor(s * GRID)] > CLOSED : thick(s, t)
  if (photographed) {
    const { size, pixels } = sheet, data = new Uint8ClampedArray(pixels.length)
    for (let i = 0; i < data.length; i += 4) data[i] = pixels[i + 2], data[i + 1] = pixels[i + 1], data[i + 2] = pixels[i], data[i + 3] = 255
    const found = findCrowns(data, size, wide / size)
    thick = (s, t) => found.shareAt(s * size, t * size, 15) > THICK
    // Away from homes the smallest ones are weeds and the shady edges of crops.
    const around = new Set(footprints.map(([[px, py]]) => `${px >> 5}/${py >> 5}`)), lived = (s, t) => [-1, 0, 1].some(i => [-1, 0, 1].some(j => around.has(`${(s * MASK >> 5) + i}/${(t * MASK >> 5) + j}`)))
    // Leaves without a single crown are a closed wood. Around a home they are so only where the sharp
    // photograph is full of leaves too. Else they are shade, hedges or dark lawn.
    const YARD = 24 / wide, yards = new Set(footprints.flatMap(ring => ring.map(([px, py]) => `${Math.floor(px / MASK / YARD)}/${Math.floor(py / MASK / YARD)}`)))
    const yard = (s, t) => [-1, 0, 1].some(i => [-1, 0, 1].some(j => yards.has(`${Math.floor(s / YARD) + i}/${Math.floor(t / YARD) + j}`)))
    // What was a wood in the coarse picture may be last year's corn.
    if (sharp?.length) {
      const step = 24 / wide, full = new Set(Array.from({ length: sharp.length / 5 }, (_, i) => `${Math.floor(sharp[i * 5] / step)}/${Math.floor(sharp[i * 5 + 1] / step)}`))
      wooded = (s, t) => full.has(`${Math.floor(s / step)}/${Math.floor(t / step)}`)
    }
    // The sharp photograph comes later, and knows every young tree.
    crowns = sharp?.length ? Array.from({ length: sharp.length / 5 }, (_, i) => { const [s, t, radius, light, warm] = sharp.subarray(i * 5, i * 5 + 5); return { s, t, ...inPlace(s, t), radius, light, warm } }).filter(({ s, t, radius }) => radius > 2 || lived(s, t)) : found.crowns.map(({ x: px, y: py, radius, light, warm }) => ({ ...inPlace(px / size, py / size), radius: yard(px / size, py / size) && !thick(px / size, py / size) ? radius * NARROWER : radius, light, warm }))
    const [low, high] = [inPlace(0, 0), inPlace(1, 1)]
    Object.assign(known, { photoBox: [low.u, low.v, high.u, high.v], leavesAt: (u, v) => { const [s, t] = inTile(u, v), leaves = found.leavesAt(s * size, t * size); return leaves > .4 && (wooded && !wooded(s, t) || yard(s, t) && !inWood(s, t)) ? .4 : leaves }, colourAt: (u, v) => found.colourAt(...inTile(u, v).map(at => at * size)) })
  }
  const rows = []
  if (!photographed) for (let i = 0, layer = layers.transportation; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { class: kind, brunnel } = feature.properties
    if (feature.type !== 2 || brunnel || !['minor', 'tertiary', 'secondary'].includes(kind)) continue
    for (const line of feature.loadGeometry()) {
      const [first] = line
      if (outside(first.x / layer.extent, first.y / layer.extent) || masks.urban[maskAt(first.x / layer.extent, first.y / layer.extent)] < 80) continue
      rows.push({ half: ROAD_RADIUS[kind], seed: noise(x * 4096 + first.x, y * 4096 + first.y), points: line.map(point => { const { u, v } = inPlace(point.x / layer.extent, point.y / layer.extent); return [u * REGION, v * REGION] }) })
    }
  }
  const sites = gatherSites({ settle, crowns, rows: streetRows(rows), mapped: mapped.map(({ lat: north, lon: east, ...tree }) => ({ ...tree, u: (east - lon) * metres.east / REGION + .5, v: .5 - (north - lat) * metres.north / REGION })) })
    .filter(({ u, v }) => !outside(...inTile(u, v)))
  const { trees: planted } = plantTrees(place, sample, MOST, { ...known, sites })

  const dry = await drynessAt(lat, lon), adobe = adobeShare(lat, lon) > .3, scan = scanned(grid, lat, lon), list = [], widthAt = sharp?.length ? widths(sharp, wide) : undefined
  for (let i = 0; i < planted.length; i += 4) {
    const [s, t] = inTile(planted[i] / 65535, planted[i + 1] / 65535), last = planted[i + 3], tone = planted[i + 2] >> 10
    if (outside(s, t)) continue
    const east = (s - .5) * wide, north = (.5 - t) * deep, kind = kindOf(last), guess = heightOf(planted[i + 2]), measured = scan && !SPECIES[kind].low ? scan.measure(east, north, guess) : guess
    // The scan may be older than the tree. A crown that the sharp photograph shows has the height that belongs to it, or nearly.
    const tall = sharp?.length ? Math.max(measured, guess * .8) : measured
    const fit = widthAt && !SPECIES[kind].low && !inWood(s, t) ? fitted(kind, tall, widthAt(s, t), seedOf(last)) : { kind: grownKind(kind, tall), tall }
    if (dry > .2) Object.assign(fit, dryTree(scan ? { kind: fit.kind, tall: measured } : fit, widthAt?.(s, t), adobe || masks.urban[maskAt(s, t)] < 90, Boolean(scan?.sees(east, north))))
    list.push([east, north, heightAt(s, t), fit.tall, fit.kind, seedOf(last), (tone & 7) / 7, (tone >> 3) / 7])
  }
  if (scan) {
    // Trees that hide in closed woods take after a neighbour.
    const bins = new Map(), key = (east, north) => `${Math.floor(east / 60)}/${Math.floor(north / 60)}`
    for (const one of list) if (!SPECIES[one[4]].low) bins.set(key(one[0], one[1]), one)
    for (const [east, north, tall] of scan.missing(list)) {
      const s = east / wide + .5, t = .5 - north / deep, like = bins.get(key(east, north)) ?? [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => bins.get(key(east + i * 60, north + j * 60))).find(Boolean)
      if (!like || blocked(s, t, false, true)) continue
      const { red, green, blue } = colours(s, t), { light, warm } = photographed && green > red && green > blue ? leafColour(red, green, blue) : { light: like[6], warm: like[7] }
      list.push([east, north, heightAt(s, t), tall, grownKind(like[4], tall), noise(Math.round(east), Math.round(north)), light, warm])
    }
  }
  // In yards the scan knows every tree and bush, see src/facts/yard-trees.js.
  let bushy = [], standing = list
  if (scan && yards && dry <= .2) {
    const [dx, dy] = [(yards.lon - lon) * metres.east, (yards.lat - lat) * metres.north], rows = yards.rows.map((value, i) => i % 8 === 0 ? value + dx : i % 8 === 1 ? value + dy : value)
    // Which share of the spots around a place has a layer of crowns.js, and only of those that `only` picks.
    const shareOf = (layer, east, north, radius, only) => {
      const step = wide / SPOTS, reach = Math.ceil(radius / step), i = Math.floor((east / wide + .5) * SPOTS), j = Math.floor((.5 - north / deep) * SPOTS), from = layer * SPOTS * SPOTS / 8
      let sum = 0, many = 0
      for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) {
        const at = (j + v) * SPOTS + i + u, away = Math.hypot(u, v) * step
        if (away <= radius + (only ? 0 : step * .6) && (!only || only(away, -v * step)) && i + u >= 0 && j + v >= 0 && i + u < SPOTS && j + v < SPOTS) { many++; sum += leafy[from + (at >> 3)] >> (at & 7) & 1 }
      }
      return many ? sum / many : 0
    }
    const grows = leafy && ((east, north, radius) => shareOf(0, east, north, radius))
    // No leaves, and no shade where the sun would throw it, which stands in the south all day: only lawn is left.
    const gone = leafy && ((east, north, radius, tall) => shareOf(1, east, north, radius + .5) < .05 && shareOf(2, east, north, radius + tall * .5, (away, up) => away > radius * .6 && up > -radius * .3) < .05)
    const found = plantYards(list, {
      rows, reach: yards.reach, middle: [dx, dy], years: new Date().getFullYear() - (scan.year ?? 2018), leaves: grows, gone, bare: scan.bare,
      crowns: sharp?.length ? Array.from({ length: sharp.length / 5 }, (_, i) => ({ east: (sharp[i * 5] - .5) * wide, north: (.5 - sharp[i * 5 + 1]) * deep, radius: sharp[i * 5 + 2], light: sharp[i * 5 + 3], warm: sharp[i * 5 + 4], green: kinds?.[i] ?? 0 })) : [],
      closed: (east, north) => { const s = east / wide + .5, t = .5 - north / deep; return outside(s, t) || inWood(s, t) }, ground: (east, north) => heightAt(east / wide + .5, .5 - north / deep),
    }), here = ([east, north]) => !outside(east / wide + .5, .5 - north / deep)
    standing = found.trees.filter(here)
    bushy = found.bushes.filter(here)
    console.log(`Yards of ${x}/${y}: ${list.length - standing.length} trees less, ${bushy.length} bushes from the scan.`)
  }
  // A trunk that would stand in a parked car or on a walk moves beside it, or goes.
  // Branches would grow through a pole.
  const posts = new Map(), POST = 3.5, postKey = (east, north) => `${Math.floor(east / POST)}/${Math.floor(north / POST)}`
  for (let i = 0; i < poles.length; i += 2) { const at = postKey(poles[i], poles[i + 1]); posts.set(at, [...posts.get(at) ?? [], [poles[i], poles[i + 1]]]) }
  const byPost = (east, north) => posts.size && [-1, 0, 1].some(i => [-1, 0, 1].some(j => posts.get(postKey(east + i * POST, north + j * POST))?.some(([x, y]) => Math.hypot(x - east, y - north) < POST)))
  // Nobody lets a trunk stand against the wall, though the crown hangs over the roof.
  const WALL = 2.2, houses = fillShapes(footprints.map(ring => [ring]), MASK), inHouse = (east, north) => { const s = east / wide + .5, t = .5 - north / deep; return !outside(s, t) && houses[maskAt(s, t)] > 100 }
  const byWall = (east, north) => [[1, 0], [.7, .7], [0, 1], [-.7, .7], [-1, 0], [-.7, -.7], [0, -1], [.7, -.7]].some(([x, y]) => inHouse(east + x * WALL, north + y * WALL))
  const trodden = (east, north, trunk) => byPost(east, north) || byWall(east, north) || lanes && onLane(east, north) || lanes && [[1, 0], [.7, .7], [0, 1], [-.7, .7], [-1, 0], [-.7, -.7], [0, -1], [.7, -.7]].some(([x, y]) => onLane(east + x * trunk, north + y * trunk))
  const besideLane = ([east, north, , tall]) => {
    const trunk = clamp(tall * .05, .35, .9)
    if (!trodden(east, north, trunk)) return undefined
    for (const step of [.6, 1.2, 1.8, 2.6, 3.6, 4.6]) for (let turn = 0; turn < 12; turn++) {
      const spot = [east + Math.cos(turn * Math.PI / 6) * step, north + Math.sin(turn * Math.PI / 6) * step]
      if (!trodden(...spot, trunk) && !blocked(spot[0] / wide + .5, .5 - spot[1] / deep, false, true)) return spot
    }
    return false
  }
  const carAt = parkedAround(cars), kept = standing.filter(one => {
    for (const spot of [besideLane(one), besideCar(carAt, one[0], one[1])]) {
      if (spot === false) return false
      if (spot) [one[0], one[1]] = spot
    }
    one[2] = heightAt(one[0] / wide + .5, .5 - one[1] / deep)
    return true
  })
  for (let i = 0; i < shrubs.length; i += 4) {
    const [east, north, tall, seed] = shrubs.subarray(i, i + 4), s = east / wide + .5, t = .5 - north / deep
    if (!outside(s, t)) kept.push([east, north, heightAt(s, t), tall, KIND.shrub, seed, .15 + seed * 5 % 1 * .5, .2 + seed * 11 % 1 * .5])
  }
  for (const one of bushy) if (!blocked(one[0] / wide + .5, .5 - one[1] / deep, false, true) && !(lanes && onLane(one[0], one[1]))) kept.push(one)
  const BLOCK = 16, settled = new Uint8Array((MASK / BLOCK) ** 2)
  if (woods) for (let at = 0; at < masks.roof.length; at++) if (masks.roof[at] > 127) settled[(Math.floor(at / MASK) / BLOCK | 0) * (MASK / BLOCK) + (at % MASK / BLOCK | 0)] = 1
  const lived = (s, t) => [-.5, .5].some(i => [-.5, .5].some(j => settled[clamp(Math.floor(t * MASK / BLOCK + j), 0, MASK / BLOCK - 1) * (MASK / BLOCK) + clamp(Math.floor(s * MASK / BLOCK + i), 0, MASK / BLOCK - 1)]))
  if (woods) for (const [east, north, tall, seed] of bushes(woods, wide, deep, lived)) {
    const s = east / wide + .5, t = .5 - north / deep
    if (!outside(s, t) && !blocked(s, t, false, true) && !trodden(east, north, .9)) kept.push([east, north, heightAt(s, t) - .08, tall, KIND.shrub, seed, .1 + seed * 5 % 1 * .35, .25 + seed * 11 % 1 * .45])
  }
  const taken = claimed({ x, y, wide, deep }), ours = taken ? kept.filter(([east, north]) => !taken(east, north)) : kept, packer = new Packer()
  packer.add('TREE', new Float32Array(ours.flat()))
  return { bytes: packer.finish(), trees: ours.length, measured: Boolean(scan) }
}

const FRAMES = 6, COLUMNS = 4, BARK = [.6, 1.2], TWIG = .8
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = v => { const size = Math.hypot(...v) || 1; return v.map(value => value / size) }

/**
 * The model of a kind in one of two forms, one metre tall. Leaves: the texture runs from 0 to 1 over a card, red is how open it lies,
 * green the picture in the sheet times 16, blue how often it repeats times 60. Bark: green is the strip of the picture times 32.
 */
function modelOf(view, { vertices: [at, bytes], indices: [from, count] }, kind) {
  const total = bytes / 24, { height: [low, high] } = SPECIES[kind], usual = (low + high) / 2
  const source = new Uint16Array(view.buffer, from, count), made = { position: [], uv: [], normal: [], colour: [] }, lists = [[], []], seen = new Map()
  const small = (offset, i) => view.getInt8(at + i * 24 + offset) / 127
  const look = i => [view.getUint16(at + i * 24 + 12, true) / 65535, view.getUint16(at + i * 24 + 14, true) / 65535]
  const placeOf = i => [0, 2, 4].map(offset => view.getInt16(at + i * 24 + offset, true) / 32767 * 1.6)
  const normalOf = i => unit([small(8, i), small(9, i), small(10, i) + 1e-4])
  const faceOf = three => { const [p, q, r] = three.map(placeOf); return cross(q.map((value, k) => value - p[k]), r.map((value, k) => value - p[k])) }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], isBark = i => view.getInt16(at + source[i] * 24 + 6, true) < 0
  // Bark is rough, so a single corner's normal says little about which side of a triangle is outside, and a wrong guess leaves a hole.
  // The file's own order holds for a whole piece of wood. Only some thin twigs are inside out.
  const parent = Uint32Array.from({ length: total }, (_, i) => i), outward = new Float32Array(total), size = new Uint32Array(total)
  const rootOf = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
  for (let i = 0; i < count; i += 3) if (isBark(i)) parent[rootOf(source[i])] = rootOf(source[i + 1]), parent[rootOf(source[i])] = rootOf(source[i + 2])
  for (let i = 0; i < count; i += 3) if (isBark(i)) {
    const three = [source[i], source[i + 1], source[i + 2]], face = faceOf(three)
    for (const one of three) outward[rootOf(one)] += dot(face, normalOf(one))
    size[rootOf(three[0])]++
  }
  // side: which way a bark triangle faces, its normal included. All its corners take the picture from there, or it would be smeared in zigzags.
  // A twig is too thin for that to show, and keeps its corners together.
  const corner = (i, cell, side) => {
    let n = normalOf(i), own = ''
    if (side && !side.twig && dot(n, side.normal) < 0) n = side.normal, own = side.name
    const axis = side.twig ? +(Math.abs(n[0]) <= Math.abs(n[1])) : side.axis, key = side ? `${i}/${cell}/${axis}/${own}` : `${i}/${cell}`
    if (seen.has(key)) return seen.get(key)
    const p = placeOf(i), open = Math.max(0, small(11, i)), [u, v] = look(i)
    if (side) {
      const [across, up] = [[1, 2], [0, 2], [0, 1]][axis]
      made.uv.push(p[across] * usual / BARK[0], p[up] * usual / BARK[1])
    } else made.uv.push(clamp(u * 4 - cell % 4, 0, 1), clamp(v * 4 - Math.floor(cell / 4), 0, 1))
    made.position.push(...p)
    made.normal.push(...n)
    const rise = Math.hypot(...[16, 17, 18].map(offset => small(offset, i) ** 2)) * usual * .5
    const times = !side && kind <= KIND.birch && rise > 0 ? clamp(Math.floor(2 * rise / TWIG + .5), 1, 4) : 1
    made.colour.push(Math.round(open * 255), side ? cell * 32 : cell * 16, times * 60, 255)
    seen.set(key, made.position.length / 3 - 1)
    return seen.get(key)
  }
  for (let i = 0; i < count; i += 3) {
    const three = [source[i], source[i + 1], source[i + 2]], bark = isBark(i), face = faceOf(three)
    const [u, v] = [0, 1].map(k => three.reduce((sum, one) => sum + look(one)[k], 0) / 3)
    const cell = bark ? clamp(Math.floor(u * 8), 0, 7) : clamp(Math.floor(v * 4), 0, 3) * 4 + clamp(Math.floor(u * 4), 0, 3)
    const back = bark ? outward[rootOf(three[0])] < 0 : dot(face, normalOf(three[0])) < 0
    const normal = unit(back ? face.map(value => -value) : face), [x, y, z] = normal.map(Math.abs)
    const [a, b, c] = three.map(one => corner(one, cell, bark && { twig: size[rootOf(three[0])] < 12, axis: z > .8 ? 2 : x > y ? 0 : 1, normal, name: i }))
    lists[bark ? 0 : 1].push(...(back ? [a, c, b] : [a, b, c]))
  }
  if (!total) throw new Error('This model is empty.')
  return whole(made, [['Bark', lists[0]], ['Leaves', lists[1]]])
}

const whole = ({ position, uv, normal, colour }, lists) => {
  const sections = [], indices = []
  for (const [slot, list] of lists) {
    if (!list.length) continue
    sections.push({ slot: SLOTS.indexOf(slot), first: indices.length, count: list.length })
    for (const one of list) indices.push(one)
  }
  return { position: new Float32Array(position), uv: new Float32Array(uv), normal: new Float32Array(normal), colour: new Uint8Array(colour), indices: new Uint32Array(indices), sections }
}

/**
 * From afar: one card, which M_TreeFar turns to whoever looks, with the picture taken from nearest to there. Its corners lie as far apart as they ever
 * get, so that the engine knows how much room it needs. Colour: which tree. TURN in ZoomiesWorld_setup.py does the rest.
 */
function pictureOf(kind, reach) {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  return whole({ position: corners.flatMap(([a, b]) => [a * reach, a * reach, b * reach + .5]), uv: corners.flatMap(([a, b]) => [a * .5 + .5, b * .5 + .5]), normal: corners.flatMap(() => [0, 0, 1]), colour: corners.flatMap(() => [kind, 0, 0, 255]) },
    [['TreeFar', [0, 1, 2, 0, 2, 3]]])
}

// Kinds with more triangles than this get a form in between, for the middle distance.
const HEAVY = 4000, FEWER = 4, WOOD = 450
/** A model with every fourth of its cards, grown so that the crown stays as dense, and only the stoutest wood. */
function thinned({ position, uv, normal, colour, indices, sections }) {
  const old = position.length / 3, parent = Uint32Array.from({ length: old }, (_, i) => i), moved = new Float32Array(position)
  const rootOf = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
  for (let i = 0; i < indices.length; i += 3) parent[rootOf(indices[i])] = rootOf(indices[i + 1]), parent[rootOf(indices[i])] = rootOf(indices[i + 2])
  // Bark has corners twice where its picture is taken from another side, but it is one piece of wood.
  const places = new Map()
  for (const { slot, first, count } of sections) if (SLOTS[slot] === 'Bark') for (let i = first; i < first + count; i++) {
    const one = indices[i], key = `${position[one * 3]}/${position[one * 3 + 1]}/${position[one * 3 + 2]}`
    places.has(key) ? parent[rootOf(one)] = rootOf(places.get(key)) : places.set(key, one)
  }
  const lists = sections.map(({ slot, first, count }) => {
    const parts = new Map(), bark = SLOTS[slot] === 'Bark'
    for (let i = first; i < first + count; i += 3) {
      const root = rootOf(indices[i])
      if (!parts.has(root)) parts.set(root, [])
      parts.get(root).push(indices[i], indices[i + 1], indices[i + 2])
    }
    if (bark) {
      let left = WOOD * 3
      const stout = [...parts.values()].sort((a, b) => b.length - a.length).filter((list, i) => { if (i && left < list.length) return false; left -= list.length; return true })
      return [SLOTS[slot], stout.flat()]
    }
    const cards = [...parts.values()].filter((_, i) => i % FEWER === 0)
    for (const card of cards) {
      const corners = [...new Set(card)], middle = [0, 1, 2].map(k => corners.reduce((sum, i) => sum + position[i * 3 + k], 0) / corners.length)
      for (const i of corners) for (let k = 0; k < 3; k++) moved[i * 3 + k] = middle[k] + (position[i * 3 + k] - middle[k]) * 1.85
    }
    return [SLOTS[slot], cards.flat()]
  })
  const next = new Map(), made = { position: [], uv: [], normal: [], colour: [] }
  const renumbered = lists.map(([slot, list]) => [slot, list.map(i => {
    if (!next.has(i)) {
      next.set(i, next.size)
      made.position.push(...moved.subarray(i * 3, i * 3 + 3))
      made.normal.push(...normal.subarray(i * 3, i * 3 + 3))
      made.uv.push(...uv.subarray(i * 2, i * 2 + 2))
      made.colour.push(...colour.subarray(i * 4, i * 4 + 4))
    }
    return next.get(i)
  })])
  return whole(made, renumbered)
}

/** Every kind: TMDL with the kind and the form: full, lighter, for heavy kinds thinned, and last pictures. */
export async function models() {
  const [about, bytes] = await Promise.all([load('game://trees.json').then(response => response.json()), load('game://trees.bin').then(response => response.arrayBuffer())])
  const view = new DataView(bytes), packer = new Packer()
  about.trees.forEach(({ full, plain, reach }, kind) => {
    const lighter = modelOf(view, plain, kind)
    ;[modelOf(view, full, kind), lighter, ...lighter.indices.length > HEAVY * 3 ? [thinned(lighter)] : [], pictureOf(kind, reach)].forEach((mesh, form) => addMesh(packer, 'TMDL', [kind, form], mesh))
  })
  for (let form = 0; form < 3; form++) addMesh(packer, 'GMDL', [form, 0], turf(form))
  await packThings(packer)
  return { bytes: packer.finish() }
}
