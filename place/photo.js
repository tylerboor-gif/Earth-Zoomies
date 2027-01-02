// The aerial photograph of a street tile, in the tile's own grid, so that it lies on the ground without stretching.
// A context of its own, since a sharp one is a lot of pixels and homes should not wait for it.
import './shims.js'
import { choosePictures, isFine, seriesOf } from './archive.js'
import { EMPTY_BYTES, photoSource } from '../src/aerial-tiles.js'
import { SATELLITE_URL } from '../src/satellite.js'
import { calmYards } from './calm.js'
import { claimed, setClaims } from './claims.js'
import { sharpCrowns } from './crowns.js'
import { degreeMetres } from '../src/live-ground/recipe.js'
import { evenGrass } from './even.js'
import { layLawns, leavePools } from './grass.js'
import { latOf, load, ZOOM } from './load.js'
import { findPonds, withPonds } from './ponds.js'
import { clearBays, findBays } from './parking.js'
import { dryRims } from './pools.js'
import { desertAt, drynessAt, models, trees } from './trees.js'
import { isAwake, letRest, squaresWithHomes, winterSources, winterUrl } from '../src/facts/winter.js'
import { clearYards, curbCars, grade, gradeOf, mappedPools, streetSpots, warmthOf } from './yards.js'
import { whiteLines } from '../src/facts/fences.js'
import { findPools } from '../src/facts/pools.js'
import { roofColours, sameRoofs } from '../src/facts/roof-colours.js'
import { crownKinds } from '../src/facts/winter-trees.js'

const SATELLITE_ZOOM = 12, PLAIN = [92, 104, 66]
// How long the winter photograph may take, in milliseconds.
const WAIT = 20000
const NAIP = 'https://planetarycomputer.microsoft.com/api'
// The American survey shares its tiles up to this zoom. Finer pictures come from the archive.
const COARSE_ZOOM = 16
const lonOf = column => column / 2 ** ZOOM * 360 - 180
const pool = (count, jobs, one) => {
  let next = 0
  return Promise.all(Array.from({ length: Math.min(count, jobs.length) }, async () => { while (next < jobs.length) await one(jobs[next++]) }))
}

/** Lays a picture into the sheet, red, green, blue to blue, green, red as graphics chips like it. */
function lay(sheet, size, { width, height, data }, left, top, skipBlack) {
  if (skipBlack) blacken(data, width, height)
  for (let row = 0; row < height; row++) for (let from = row * width * 4, to = ((top + row) * size + left) * 4, end = from + width * 4; from < end; from += 4, to += 4) {
    // Beyond the edge of a photograph the archive draws black.
    if (skipBlack && data[from] + data[from + 1] + data[from + 2] < 9) continue
    sheet[to] = data[from + 2]
    sheet[to + 1] = data[from + 1]
    sheet[to + 2] = data[from]
    sheet[to + 3] = 255
  }
}

/** Beyond its edge a picture is black, and its last blocks are smeared. They go black as a whole. */
function blacken(data, width, height) {
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
    let black = 0
    for (let j = y; j < y + 8; j++) for (let i = (j * width + x) * 4, end = i + 32; i < end; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 9) black++
    if (black > 5 && black < 64) for (let j = y; j < y + 8; j++) data.fill(0, (j * width + x) * 4, (j * width + x + 8) * 4)
  }
}

/** The survey's tiles side by side. Says which are missing. */
async function survey(source, x, y, zoom) {
  const parts = 2 ** (zoom - ZOOM), size = parts * 256, pixels = new Uint8Array(size * size * 4), missing = []
  await pool(16, Array.from({ length: parts * parts }, (_, at) => [at % parts, Math.floor(at / parts)]), async ([i, j]) => {
    try {
      const blob = source && await (await load(source.url(zoom, x * parts + i, y * parts + j), 9000))?.blob()
      const image = blob?.size >= EMPTY_BYTES ? await createImageBitmap(blob) : undefined
      if (image?.width === 256 && image.height === 256) lay(pixels, size, image, i * 256, j * 256)
      else missing.push([i, j])
    } catch {
      missing.push([i, j])
    }
  })
  if (missing.length) await satellite(pixels, size, missing, x, y)
  return { size, pixels, share: 1 - missing.length / (parts * parts) }
}

/**
 * The tile while the trees are bare, { size, rgb, credit }, where the state has such a photograph: about half a metre to a pixel, like summer's.
 * Only the squares with homes are asked for, each once, and never for longer than the sharp photograph can wait.
 */
async function winterOf(x, y, { rings, wide }) {
  const size = 4096, began = performance.now()
  for (const source of winterSources(latOf(y + .5), lonOf(x + .5)).filter(source => isAwake(source, Date.now()))) {
    const parts = source.whole ? 4 : 16, side = size / parts, zoom = ZOOM + Math.log2(parts), jobs = squaresWithHomes(rings, parts, wide)
    if (!jobs.length) return
    // What doesn't come stays as green as a lawn, which looks like no drive.
    const rgb = new Uint8Array(size * size * 3)
    for (let k = 0; k < rgb.length; k += 3) { rgb[k] = 110; rgb[k + 1] = 130; rgb[k + 2] = 80 }
    let found = 0, empty = 0, failed = 0
    await pool(source.whole ? 3 : 12, jobs, async job => {
      // Two states may share a box. Where nothing comes, the next one has it.
      if (empty > 3 && !found || failed > 3 && failed > found || performance.now() - began > WAIT) return
      const i = job % parts, j = Math.floor(job / parts), answer = await load(winterUrl(source, zoom, x * parts + i, y * parts + j, side), 9000, 0).catch(() => { failed++ })
      const blob = await answer?.blob(), image = blob && await createImageBitmap(blob).catch(() => undefined), data = image?.data, at = k => data[k] * 65536 + data[k + 1] * 256 + data[k + 2]
      if (image?.width !== side || image.height !== side || [.2, .4, .6, .8].every(share => at(Math.floor(side * side * share) * 4 + 120) === at(0))) { empty++; return }
      for (let row = 0; row < side; row++) for (let from = row * side * 4, to = ((j * side + row) * size + i * side) * 3, end = from + side * 4; from < end; from += 4, to += 3) { rgb[to] = data[from]; rgb[to + 1] = data[from + 1]; rgb[to + 2] = data[from + 2] }
      found++
    })
    if (failed > 3 && failed > found) letRest(source, Date.now())
    if (found > jobs.length * .6) return { size, rgb, credit: source.credit, squares: found, time: performance.now() - began }
  }
}

/** Satellite colour in the gaps. Its map has even steps of longitude and latitude. */
async function satellite(pixels, size, missing, x, y) {
  const across = 2 ** (SATELLITE_ZOOM + 1), sheets = new Map(), wanted = []
  const columnOf = px => (lonOf(x + px / size) + 180) / 360 * across * 256, rowOf = py => (90 - latOf(y + py / size)) / 360 * across * 256
  for (let row = Math.floor(rowOf(-1) / 256); row <= Math.floor(rowOf(size + 1) / 256); row++) {
    for (let column = Math.floor(columnOf(-1) / 256 - .01); column <= Math.floor(columnOf(size + 1) / 256 + .01); column++) wanted.push([column, row])
  }
  await pool(8, wanted, async ([column, row]) => {
    try {
      const url = SATELLITE_URL.replace('{z}', SATELLITE_ZOOM).replace('{y}', row).replace('{x}', (column + across) % across)
      const blob = await (await load(url, 9000))?.blob(), image = blob && await createImageBitmap(blob)
      if (image?.width === 256) sheets.set(`${column}/${row}`, image.data)
    } catch { /* The ground keeps a plain colour here. */ }
  })
  const pixel = (sx, sy, c) => sheets.get(`${Math.floor(sx / 256)}/${Math.floor(sy / 256)}`)?.[((sy & 255) * 256 + (sx & 255)) * 4 + c] ?? PLAIN[c]
  for (const [i, j] of missing) for (let row = 0; row < 256; row++) {
    const py = j * 256 + row, sy = rowOf(py + .5) - .5, y0 = Math.floor(sy), fy = sy - y0
    for (let column = 0; column < 256; column++) {
      const px = i * 256 + column, sx = columnOf(px + .5) - .5, x0 = Math.floor(sx), fx = sx - x0, to = (py * size + px) * 4
      for (let c = 0; c < 3; c++) pixels[to + 2 - c] = (pixel(x0, y0, c) * (1 - fx) + pixel(x0 + 1, y0, c) * fx) * (1 - fy) + (pixel(x0, y0 + 1, c) * (1 - fx) + pixel(x0 + 1, y0 + 1, c) * fx) * fy
      pixels[to + 3] = 255
    }
  }
}

/** Four times as wide, smoothly. */
function enlarge({ size, pixels }, times) {
  const wide = size * times, made = new Uint8Array(wide * wide * 4), steps = Array.from({ length: wide }, (_, i) => {
    const at = Math.max(0, Math.min(size - 1.001, (i + .5) / times - .5)), low = Math.floor(at)
    return [low * 4, Math.round((at - low) * 256)]
  })
  for (let j = 0, to = 0; j < wide; j++) {
    const [top, fy] = steps[j], a = top * size, b = a + size * 4
    for (let i = 0; i < wide; i++, to += 4) {
      const [left, fx] = steps[i]
      for (let c = 0; c < 3; c++) {
        const k = left + c, high = pixels[a + k] * (256 - fx) + pixels[a + k + 4] * fx, low = pixels[b + k] * (256 - fx) + pixels[b + k + 4] * fx
        made[to + c] = (high * (256 - fy) + low * fy) >> 16
      }
      made[to + 3] = 255
    }
  }
  return made
}

const PICTURE = item => `collection=naip&item=${item}&assets=image&asset_bidx=image%7C`
// How each picture of the archive is developed. Read from the whole of it, since tiles that each went by their own part fell apart into squares.
const developed = new Map()
function developing(item) {
  if (!developed.has(item)) {
    if (developed.size > 23) developed.delete(developed.keys().next().value)
    const preview = async bands => createImageBitmap(await (await load(`${NAIP}/data/v1/item/preview.jpg?${PICTURE(item)}${bands}&max_size=2048`, 20000)).blob())
    developed.set(item, Promise.all([preview('1,2,3'), preview('4').catch(() => undefined)]).then(([image, warm]) => {
      const tables = gradeOf(image)
      return { tables, warmth: tables && warm?.width === image.width ? warmthOf(image, warm, tables) : undefined }
    }).catch(() => { developed.delete(item) }))
  }
  return developed.get(item)
}

// Pictures of 30 cm that the archive is too slow to cut out even in small pieces. Those of 60 cm come instead.
const slow = new Set()
async function cutOut(url, item) {
  if (!isFine(item)) return load(url, 20000)
  return load(url, 14000, 1).catch(error => {
    if (error.name === 'TimeoutError') slow.add(seriesOf(item))
    throw error
  })
}

/** Asks for a square picture in parts by parts pieces and puts them together. The archive needs 20 s and more for a large piece of Ohio's pictures of 30 cm, but 5 s for all of its small ones. */
async function inPieces(parts, wide, [west, north, across, down], ask) {
  const side = wide / parts, data = new Uint8Array(wide * wide * 4), pieces = await Promise.all(Array.from({ length: parts * parts }, async (_, k) => {
    const i = k % parts, j = Math.floor(k / parts), blob = await (await ask([lonOf(west + across * i / parts), latOf(north + down * (j + 1) / parts), lonOf(west + across * (i + 1) / parts), latOf(north + down * j / parts)], side))?.blob()
    const image = blob && await createImageBitmap(blob)
    if (image?.width !== side || image.height !== side) return false
    for (let row = 0; row < side; row++) data.set(image.data.subarray(row * side * 4, (row + 1) * side * 4), ((j * side + row) * wide + i * side) * 4)
    return true
  }))
  return pieces.every(Boolean) ? { width: wide, height: wide, data } : undefined
}

/** The newest photographs of the archive, some 60 cm to a pixel, over the coarse ones. */
async function archive(x, y, land) {
  const base = await survey(photoSource(latOf(y + .5), lonOf(x + .5)), x, y, COARSE_ZOOM), size = 4096, half = size / 2, pixels = enlarge(base, size / base.size)
  const near = new Uint8Array(half * half), bare = land?.rings?.length ? winterOf(x, y, land).catch(() => undefined) : undefined
  let found = 0, alive = 0
  const parts = [[0, 0], [1, 0], [0, 1], [1, 1]], quarters = parts.map(([i, j]) => [lonOf(x + i / 2), latOf(y + (j + 1) / 2), lonOf(x + (i + 1) / 2), latOf(y + j / 2)])
  const list = await load(`${NAIP}/stac/v1/search?collections=naip&bbox=${[lonOf(x), latOf(y + 1), lonOf(x + 1), latOf(y)].join(',')}&limit=60&sortby=-properties.datetime`, 9000)
  const features = (await list?.json())?.features ?? [], known = () => features.filter(({ id }) => !slow.has(seriesOf(id)))
  const cut = choice => Promise.all(parts.map(async ([i, j], at) => {
    for (const item of choice[at]) {
      const picture = (bands, wide, parts) => inPieces(parts, wide, [x + i / 2, y + j / 2, .5, .5], (bounds, side) =>
        cutOut(`${NAIP}/data/v1/item/bbox/${bounds.join(',')}/${side}x${side}.jpg?${PICTURE(item)}${bands}&dst_crs=EPSG:3857&reproject=bilinear`, item))
      // The infrared band tells what is alive.
      const [image, warm, look] = await Promise.all([picture('1,2,3', half, isFine(item) ? 2 : 1), land ? picture('4', half / 2, 1).catch(() => undefined) : undefined, developing(item)])
      if (!image) continue
      grade(image, undefined, look?.tables)
      if (warm) {
        for (let row = 0, wide = half / 2; row < wide; row++) for (let k = 0; k < wide; k++) {
          const value = warm.data[(row * wide + k) * 4], to = (j * wide + row) * half + i * wide + k
          if (value > 3) near[to] = look?.warmth?.[value] ?? value
        }
        alive++
      }
      lay(pixels, size, image, i * half, j * half, true)
      found++
    }
  }))
  await cut(choosePictures(known(), quarters)).catch(error => {
    const others = known()
    if (others.length === features.length || !others.length) throw error
    found = alive = 0
    return cut(choosePictures(others, quarters))
  })
  if (!found) throw new Error('The archive has no photograph of this tile.')
  const infrared = alive >= found ? near : undefined, bays = land ? findBays({ size, pixels }, infrared, land) : undefined
  let crowns, closed, leafy, ponds
  if (infrared) {
    const began = performance.now(), image = new Uint8Array(half * half * 4)
    for (let row = 0, to = 0; row < half; row++) for (let k = 0; k < half; k++, to += 4) {
      const a = (row * 2 * size + k * 2) * 4, b = a + size * 4
      for (let c = 0; c < 3; c++) image[to + 2 - c] = pixels[a + c] + pixels[a + 4 + c] + pixels[b + c] + pixels[b + 4 + c] >> 2
      image[to + 3] = 255
    }
    const started = performance.now()
    ponds = findPonds({ image, infrared, size: half }, land)
    if (ponds.length) console.log(`Ponds of ${x}/${y}: ${ponds.length} that the street map lacks, in ${Math.round(performance.now() - started)} ms.`)
    // From here on they are water for the yards and the lawn too.
    if (ponds.length) land.streets = withPonds(land.streets, ponds)
    const seen = sharpCrowns(image, infrared, half, half / land.wide)
    closed = seen.closed
    leafy = seen.leafy
    crowns = new Float32Array(seen.crowns.flatMap(({ x: px, y: py, radius, light, warm }) => [px / half, py / half, radius, light, warm]))
    console.log(`Trees of ${x}/${y}: ${crowns.length / 5} crowns in the sharp photograph in ${Math.round(performance.now() - began)} ms.`)
  }
  // Before the photograph is cleared of everything that stands on it.
  const winter = await bare, roofs = land ? roofsOf({ size, pixels }, winter, land) : undefined, pools = land?.rings?.length ? findPools({ size, data: pixels, step: 4, red: 2 }, land.rings, mappedPools(land.streets), land.wide) : undefined, began = performance.now(), { done, drives, walks, woods, sure } = land ? await clearYards({ size, pixels }, infrared, land, () => rest(x, y), closed, winter, await drynessAt(latOf(y + .5), lonOf(x + .5))) : {}
  if (land) console.log(`Yards of ${x}/${y}: ${done} of 4 parts and ${Object.keys(drives).length} drives${winter ? `, ${sure} of them seen while the trees are bare (${winter.credit}, ${winter.squares} squares in ${Math.round(winter.time / 100) / 10} s)` : ''} in ${Math.round(performance.now() - began)} ms, ${alive} of ${found} pictures with infrared.`)
  if (pools?.length) {
    dryRims({ size, pixels }, pools, land.wide)
    console.log(`Pools of ${x}/${y}: ${pools.length}, ${pools.filter(({ round }) => round).length} of them round.`)
  }
  if (bays?.length) {
    clearBays({ size, pixels }, bays, land.wide)
    console.log(`Car parks of ${x}/${y}: ${bays.filter((_, i) => i % 6 === 4 && bays[i]).length} cars in ${bays.length / 6} bays.`)
  }
  const then = performance.now(), parked = winter ? curbCars(winter, land) : undefined
  if (parked) console.log(`Curbs of ${x}/${y}: ${parked.length / 4} cars in ${Math.round(performance.now() - then)} ms.`)
  // Fences come from the laser scan. Only which of them are white, a photograph has to say.
  const kinds = winter && crowns ? crownKinds(winter, Array.from({ length: crowns.length / 5 }, (_, i) => ({ x: crowns[i * 5], y: crowns[i * 5 + 1], radius: crowns[i * 5 + 2] })), streetSpots(land.streets, winter.size), land.wide) : undefined
  if (kinds) console.log(`Trees of ${x}/${y}: ${kinds.filter(kind => kind === 1).length} stay green in winter and ${kinds.filter(kind => kind === 3).length} are none.`)
  const white = winter ? whiteLines(winter) : undefined
  return { size, pixels, share: base.share, drives, walks, bays, parked, white, roofs, pools, crowns, kinds, leafy, closed, woods, ponds }
}

/** The colours of the roofs of a tile by both photographs. */
function roofsOf({ size, pixels }, winter, land) {
  const began = performance.now(), summer = roofColours({ size, data: pixels, step: 4, red: 2 }, land, streetSpots(land.streets, size), land.wide)
  const roofs = winter ? sameRoofs(roofColours({ size: winter.size, data: winter.rgb, step: 3, red: 0 }, land, streetSpots(land.streets, winter.size), land.wide), summer) : summer
  console.log(`Roofs: the colours of ${Object.keys(roofs).length} in ${Math.round(performance.now() - began)} ms.`)
  return roofs
}

// The newest tile that somebody waits for.
let centre
/** Lets quick work in between, and gives up on a place that he has left. */
async function rest(x, y) {
  await new Promise(resolve => setTimeout(resolve, 0))
  if (centre && Math.hypot(x - centre.x, y - centre.y) > 8) throw new Error('He has left this place.')
}

// The coarse sheets of the last tiles, since trees are read from them, and again after a laser scan.
const sheets = new Map()
function sheetOf(x, y, zoom) {
  const source = photoSource(latOf(y + .5), lonOf(x + .5)), key = `${x}/${y}`
  if (!sheets.has(key)) {
    if (sheets.size > 11) sheets.delete(sheets.keys().next().value)
    sheets.set(key, survey(source, x, y, source?.id === 'us' ? COARSE_ZOOM : source ? zoom : ZOOM))
  }
  return sheets.get(key)
}

self.onmessage = async ({ data: { id, op, x, y, zoom, ...job } }) => {
  try {
    if (op === 'claims') {
      setClaims(job.list)
      return self.postMessage({ id, op })
    }
    if (op === 'models') return self.postMessage({ id, op, ...await models() })
    if (op === 'sheet') {
      centre = { x, y }
      await sheetOf(x, y, 17)
      return self.postMessage({ id, op })
    }
    if (op === 'trees') {
      const sheet = await sheetOf(x, y, 17)
      return self.postMessage({ id, op, x, y, ...await trees({ x, y, ...job }, sheet, sheet.share > .9) })
    }
    const source = photoSource(latOf(y + .5), lonOf(x + .5)), american = source?.id === 'us'
    const picture = zoom < 18 ? await sheetOf(x, y, zoom) : american ? await archive(x, y, job.land) : await survey(source, x, y, source ? zoom : ZOOM), { size, share, drives, walks, bays, parked, white, roofs, pools, crowns, kinds, leafy, closed, woods, ponds } = picture
    // Trees are read from the coarse one as it came.
    const pixels = zoom < 18 ? picture.pixels.slice() : picture.pixels
    if (zoom < 18 && american && share > .9) grade({ width: size, height: size, data: pixels }, [2, 1, 0])
    if (share > .5) {
      const began = performance.now()
      const here = [latOf(y + .5), lonOf(x + .5)], bare = american ? Math.max(await desertAt(...here), await drynessAt(...here) * .6) : 0
      if (zoom < 18 && american && job.lots && calmYards({ size, pixels }, job.lots, bare)) console.log(`Coarse yards of ${x}/${y} calmed in ${Math.round(performance.now() - began)} ms.`)
      evenGrass({ size, pixels }, bare)
      if (size > 2048) console.log(`Grass of ${x}/${y} evened in ${Math.round(performance.now() - began)} ms.`)
    }
    let lawn
    if (job.land) {
      const began = performance.now(), wide = job.land.wide, deep = (latOf(y) - latOf(y + 1)) * degreeMetres(latOf(y + .5)).north
      lawn = layLawns({ size, pixels }, { ...job.land, deep }, claimed({ x, y, wide, deep }))
      if (pools?.length) leavePools(lawn, pools, wide, deep)
      console.log(`Lawns of ${x}/${y} in ${Math.round(performance.now() - began)} ms.`)
    }
    self.postMessage({ id, op, x, y, zoom, size, share, pixels, drives, walks, bays, parked, white, roofs, pools, crowns, kinds, leafy, closed, woods, ponds, lawn })
  } catch (error) {
    self.postMessage({ id, op, x, y, zoom, error: error.message })
  }
}
