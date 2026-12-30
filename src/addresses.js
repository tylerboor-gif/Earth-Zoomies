import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { surveyTile } from './city/overture.js'

// Finds house numbers. OpenStreetMap lacks most of those in the United States, so two public lists
// help out: the Census Bureau knows between which numbers each block runs, and Overture's address
// layer, built from the National Address Database, has a point for nearly every front door in most states.

const CENSUS = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress'
const CENSUS_TIMEOUT = 7000
const ZOOM = 14
const TILES = 2 ** ZOOM
// Long, because a busy game or a slow network can take seconds over each tile. The player sees the area meanwhile.
const SCAN_TIMEOUT = 75000
const PATIENCE = 3000
const TRIES = 3
const RETRY_AFTER = 400
const AT_ONCE = 8
// New suburbs lie far from the middle of their town: tiles to each side, about 2 km each.
const TOWN_REACH = 5

const TYPES = {
  street: 'st str', avenue: 'ave av', road: 'rd', drive: 'dr drv', lane: 'ln', court: 'ct crt', circle: 'cir', boulevard: 'blvd boul', parkway: 'pkwy pky',
  highway: 'hwy', place: 'pl', terrace: 'ter terr', trail: 'trl tr', way: 'wy', loop: 'lp', cove: 'cv', crossing: 'xing', square: 'sq', alley: 'aly', point: 'pt pte',
  ridge: 'rdg', run: '', path: '', pike: 'pk', turnpike: 'tpke', row: '', view: 'vw', bend: 'bnd', landing: 'lndg', heights: 'hts', plaza: 'plz', walk: '', pass: '',
  expressway: 'expy', freeway: 'fwy', extension: 'ext', trace: 'trce', hollow: 'holw', creek: 'crk', manor: 'mnr', glen: 'gln', grove: 'grv',
}
const WAYS = { north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' }
const OTHERS = {
  saint: 'st.', mount: 'mt', fort: 'ft', county: 'co cnty', route: 'rte rt', first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th',
  seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th', doctor: 'dr.', junior: 'jr', martin: '', cr: '', sr: '', fm: '', us: '',
}
const flip = table => new Map(Object.entries(table).flatMap(([full, short]) => [full, ...short.split(' ').filter(Boolean)].map(word => [word, full])))
const typeWords = flip(TYPES), wayWords = flip(WAYS), otherWords = flip(OTHERS)
// These also stand inside names, as in Oak Ridge or View Point, so they only count as a type at the end.
const isType = word => typeWords.has(word), isWay = word => wayWords.has(word)

const STATES = ('al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy '
  + 'alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland '
  + 'massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming').split(' ')
const LONG_STATES = /\b(new (?:hampshire|jersey|mexico|york)|(?:north|south) (?:carolina|dakota)|rhode island|west virginia)$/u

const tidy = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/gu, '').replace(/[^\p{L}\p{N}#,]+/gu, ' ').trim()
const canonical = word => typeWords.get(word) ?? wayWords.get(word) ?? otherWords.get(word) ?? word

/** Splits "123 N Elm St Apt 4, Springfield, IL 62704". Returns nothing when it doesn't begin with a house number. */
export function parseAddress(text) {
  const found = /^\s*(\d+)(\s?[a-z](?=[\s,])|-\d+)?\s*,?\s+(.*\p{L}.*)$/iu.exec(text)
  if (!found) return undefined
  // "12 E Main St" goes east. Only a letter right behind the number is a part of it.
  const glued = found[2] && !/^\s/u.test(found[2]) ? found[2] : ''
  let rest = tidy(`${found[2] && !glued ? found[2] : ''} ${found[3]}`)
  rest = rest.replace(/(?:^|[\s,])(?:apt|apartment|unit|suite|ste|lot|trlr|#)\s*#?\s*[\p{L}\p{N}]+(?=[\s,]|$)/gu, ' ').replace(/,?\s*(?:usa|united states(?: of america)?|us)$/u, '')
  const zip = /(?:^|[\s,])(\d{5})(?:\s\d{4})?$/u.exec(rest)?.[1]
  if (zip) rest = rest.slice(0, rest.lastIndexOf(zip))
  rest = rest.replace(/[\s,]+$/u, '')
  const last = rest.split(/[\s,]+/u).at(-1)
  const state = LONG_STATES.exec(rest)?.[1] ?? (STATES.includes(last) ? last : undefined)
  const parts = rest.split(',').map(part => part.trim()).filter(Boolean)
  return {
    number: (found[1].replace(/^0+(?=\d)/u, '') + glued).toLowerCase(), zip, state,
    // Without a comma nothing says where the street ends and the town begins.
    street: (parts[0] ?? '').split(/\s+/u).filter(Boolean).map(canonical), closed: parts.length > 1,
    town: parts.length > 1 ? parts[1] : undefined,
  }
}

/** The name of a street without its directions and its type, and those apart. */
function streetParts(words) {
  let from = 0, to = words.length
  const ways = []
  if (to - from > 1 && isWay(words[from])) ways.push(words[from++])
  if (to - from > 1 && isWay(words[to - 1])) ways.push(words[--to])
  let type
  if (to - from > 1 && isType(words[to - 1])) type = words[--to]
  if (to - from > 1 && isWay(words[from]) && !ways.length) ways.push(words[from++])
  return { core: words.slice(from, to), ways, type }
}

/** How well a street from a list fits what the player typed: 0 not at all, 3 in every word. */
export function streetScore(listed, { street, closed }) {
  const own = streetParts(tidy(listed).split(/[\s,]+/u).filter(Boolean).map(canonical))
  if (!own.core.length) return 0
  let at = 0
  const ways = []
  if (street.length > 1 && isWay(street[0]) && own.core[0] !== street[0]) ways.push(street[at++])
  if (!own.core.every((word, i) => word === street[at + i])) return 0
  at += own.core.length
  let type
  if (isType(street[at])) type = street[at++]
  if (type && isType(street[at])) return 0
  if (isWay(street[at])) ways.push(street[at++])
  // "Elm" is not "Elm Grove Road". With no comma, a type further on gives that away.
  if (closed ? at < street.length : !type && street.slice(at, at + 3).some(isType)) return 0
  if (type && own.type && type !== own.type) return 0
  // "Southbridge Street" is not "Southbridge Street Court".
  if (!type && own.type && isType(own.core.at(-1))) return 0
  if (ways.length && own.ways.length && !ways.some(way => own.ways.includes(way))) return 0
  return 1 + (type === own.type ? 1 : 0) + (ways.length === own.ways.length ? 1 : 0)
}

const columnOf = lon => (lon + 180) / 360 * TILES
const rowOf = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * TILES
const metres = (a, b) => Math.hypot((a.latitude - b.latitude) * 111195, (a.longitude - b.longitude) * 111195 * Math.cos(a.latitude * Math.PI / 180))

/** House points in one tile that stand on the street the player typed. */
function readTile(data, x, y, wanted) {
  const layer = data?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(data))).layers.address : undefined
  const scores = new Map(), found = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { number, street, postal_city, postcode, address_levels } = feature.properties
    if (!number || !street) continue
    let score = scores.get(street)
    if (score === undefined) scores.set(street, score = streetScore(street, wanted))
    if (!score) continue
    const [[point]] = feature.loadGeometry()
    const row = (y + point.y / layer.extent) / TILES
    let levels = []
    try { levels = JSON.parse(address_levels ?? '[]').map(({ value }) => value).filter(Boolean) } catch { /* Only names are lost. */ }
    found.push({
      number: String(number).toLowerCase(), street, score, town: postal_city ?? levels.slice(1).at(-1), state: levels[0], zip: postcode,
      latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * row))) * 180 / Math.PI, longitude: (x + point.x / layer.extent) / TILES * 360 - 180,
    })
  }
  return found
}

/**
 * Looks for the house in the tiles around some places, nearest first.
 * reach: how many tiles to each side. trusted: the street itself is known to run there. Returns { exact } or { nearest } or neither, and whether all tiles could be read.
 */
export async function scanAddresses(wanted, anchors, { reach = 0, trusted = false, signal, tile = surveyTile } = {}) {
  const tiles = new Map()
  for (const { latitude, longitude } of anchors) {
    const column = columnOf(longitude), row = rowOf(latitude)
    for (let dy = -Math.ceil(reach); dy <= Math.ceil(reach); dy++) {
      for (let dx = -Math.ceil(reach); dx <= Math.ceil(reach); dx++) {
        const x = Math.floor(column) + dx, y = Math.floor(row) + dy
        const away = Math.hypot(Math.max(x - column, 0, column - x - 1), Math.max(y - row, 0, row - y - 1))
        if (away <= reach && away < (tiles.get(`${x}/${y}`)?.away ?? Infinity)) tiles.set(`${x}/${y}`, { x, y, away })
      }
    }
  }
  const queue = [...tiles.values()].sort((a, b) => a.away - b.away), until = Date.now() + SCAN_TIMEOUT
  let exact, nearest, read = 0, missed = 0, failures = 0
  const plain = value => parseInt(value, 10)
  // Someone who gave a ZIP code or a state means the house there, not its twin across the border.
  const fits = ({ zip, score }) => score + (wanted.zip && zip ? (zip.startsWith(wanted.zip) ? 1 : -1) : 0)
  // Every town has a Main Street. The house next door has to be in the right one.
  const town = wanted.town && tidy(wanted.town)
  const here = house => trusted || wanted.zip && house.zip?.startsWith(wanted.zip) || town && house.town && tidy(house.town) === town
  // The right door ends the search at once, without waiting for the tiles still on their way.
  let found
  const door = new Promise(resolve => { found = resolve })
  await Promise.race([door, Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length && Date.now() < until && !signal?.aborted && !(exact && exact.fit >= 3)) {
      const next = queue.shift(), { x, y } = next, data = await tile('addresses', ZOOM, x, y)
      if (!data) {
        // Not one answer in three rounds: the list is down.
        const down = !read && ++failures >= AT_ONCE * TRIES
        next.tries = (next.tries ?? 0) + 1
        if (down) queue.length = 0
        if (down || next.tries >= TRIES) { missed++; continue }
        queue.unshift(next)
        await new Promise(resolve => setTimeout(resolve, RETRY_AFTER))
        continue
      }
      read++
      for (const house of readTile(data, x, y, wanted)) {
        const fit = fits(house), off = Math.abs(plain(house.number) - plain(wanted.number))
        if (house.number === wanted.number) {
          if (!exact || fit > exact.fit) exact = { ...house, fit }
          if (exact.fit >= 3) found()
        } else if (Number.isFinite(off) && here(house)) {
          // The other side of the street has the other half of the numbers.
          const cost = off + (off % 2 ? 6 : 0) - fit * 40
          if (!nearest || cost < nearest.cost) nearest = { ...house, cost, off }
        }
      }
    }
  }))])
  signal?.throwIfAborted()
  return { exact, nearest: exact || nearest?.off > 400 ? undefined : nearest, complete: read > 0 && !missed && !queue.length }
}

/**
 * Asks the Census Bureau. Its server lets no web page read its answers, except as a script, so the
 * script runs in a frame that can reach neither this page nor its storage and only hands over the text.
 */
function askInFrame(url, signal) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('sandbox', 'allow-scripts')
    const finish = (action, value) => {
      clearTimeout(timer)
      removeEventListener('message', listen)
      signal?.removeEventListener('abort', stop)
      frame.remove()
      action(value)
    }
    const listen = event => {
      if (event.source !== frame.contentWindow || typeof event.data !== 'string') return
      try { finish(resolve, JSON.parse(event.data)) } catch (error) { finish(reject, error) }
    }
    const stop = () => finish(reject, signal.reason)
    const timer = setTimeout(() => finish(reject, new Error('The Census Bureau took too long.')), CENSUS_TIMEOUT)
    addEventListener('message', listen)
    signal?.addEventListener('abort', stop, { once: true })
    const source = `${url}&format=jsonp&callback=answer`.replaceAll('&', '&amp;').replaceAll('"', '%22')
    frame.srcdoc = `<!doctype html><meta name="referrer" content="no-referrer"><script>const say=data=>parent.postMessage(JSON.stringify(data),'*');function answer(data){say(data)}</script><script src="${source}" onerror="say({failed:true})"></script>`
    document.body.append(frame)
  })
}

const capital = text => text.toLowerCase().replace(/(^|[\s-])\p{L}/gu, letter => letter.toUpperCase())
  .replace(/\b(?:[ns][ew])\b|\b\d+[a-z]\b/giu, part => part.toUpperCase())

/** Street addresses in the United States as the Census Bureau has them, to within a few houses. */
export async function askCensus(text, { signal, ask = askInFrame } = {}) {
  const url = new URL(CENSUS)
  url.searchParams.set('address', text.slice(0, 100))
  url.searchParams.set('benchmark', 'Public_AR_Current')
  const data = await ask(url.href, signal)
  if (!Array.isArray(data?.result?.addressMatches)) throw new Error('The Census Bureau sent no answer.')
  return data.result.addressMatches.slice(0, 4).flatMap(({ coordinates, matchedAddress }) => {
    const latitude = Number(coordinates?.y), longitude = Number(coordinates?.x)
    const [street, town, state, zip] = String(matchedAddress ?? '').split(',').map(part => part.trim())
    if (!street || !coordinates || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !Number.isFinite(latitude + longitude)) return []
    return [{ line: capital(street), town: town && capital(town), state, zip, latitude, longitude }]
  })
}

let zipLoad
export function readZips(text) {
  let code = 0
  return new Map(text.trim().split(' ').map(record => {
    const [step, latitude, longitude] = record.split(',').map(Number)
    code += step
    return [String(code).padStart(5, '0'), { latitude: latitude / 100, longitude: longitude / 100 }]
  }))
}
function zipCentre(zip) {
  zipLoad ??= fetch(`${import.meta.env?.BASE_URL ?? './'}places/us-zips.txt`, { signal: AbortSignal.timeout(7000) }).then(async response => {
    if (!response.ok) throw new Error(`The bundled ZIP codes returned HTTP ${response.status}.`)
    return readZips(await response.text())
  }).catch(() => { zipLoad = undefined })
  return zipLoad.then(zips => zips?.get(zip))
}

const nameOf = ({ number, street }) => `${number.toUpperCase()} ${capital(street)}`
const regionOf = ({ town, state, zip }) => [town && capital(town), [state, zip].filter(Boolean).join(' '), 'United States'].filter(Boolean).join(', ')
const toPlace = (house, extra = {}) => ({
  id: `address-${house.latitude.toFixed(5)}-${house.longitude.toFixed(5)}`, name: house.line ?? nameOf(house), region: regionOf(house),
  latitude: house.latitude, longitude: house.longitude, spawnLatitude: house.latitude, spawnLongitude: house.longitude, aliases: [], source: 'address', ...extra,
})

/**
 * Finds a US street address. streets: places another search already found, a promise.
 * cities: centres of towns by that name. onWait: called with the area of the ZIP code when the house takes a while.
 * Returns { places, failed }: failed when no list could be asked. A place is unsure when part of the list went unread.
 */
export async function findAddress(text, { signal, streets, cities = [], census = askCensus, tile, centre = zipCentre, onWait } = {}) {
  const wanted = parseAddress(text)
  if (!wanted?.street.length) return { places: [], failed: false }
  const area = Promise.resolve(wanted.zip ? centre(wanted.zip) : undefined).catch(() => undefined)
  const areaPlace = zip => zip ? [toPlace({ ...zip, line: `ZIP code ${wanted.zip}`, state: wanted.state?.toUpperCase() }, { closest: true })] : []
  let settled = false
  const waiting = onWait && setTimeout(async () => {
    const places = areaPlace(await area)
    if (!settled && !signal?.aborted) onWait(places)
  }, PATIENCE)
  try {
    return await look()
  } finally {
    settled = true
    clearTimeout(waiting)
  }

  async function look() {
    let failed = false
    const matches = await census(text, { signal }).catch(() => { failed = true; return [] })
    signal?.throwIfAborted()
    if (matches.length) {
      const places = []
      for (const match of matches) {
        const own = parseAddress(`${match.line}, ${match.town}, ${match.state} ${match.zip}`) ?? wanted
        const { exact } = await scanAddresses(own, [match], { reach: .25, signal, tile }).catch(() => ({}))
        signal?.throwIfAborted()
        // A house of that number far from the block the Census Bureau means is another house.
        places.push(toPlace(exact && metres(exact, match) < 900 ? { ...match, latitude: exact.latitude, longitude: exact.longitude } : match, { exact: true }))
      }
      return { places, failed: false }
    }
    // New streets reach the address list years before the Census Bureau's.
    const patience = new Promise(resolve => setTimeout(resolve, 4000, []))
    const near = (await Promise.race([streets?.catch(() => []) ?? [], patience])).slice(0, 3)
    const zip = await area
    let nearest, unsure = false
    for (const [anchors, reach, trusted] of [[near, 1, true], [zip ? [zip] : cities.slice(0, 2), TOWN_REACH, false]]) {
      if (!anchors.length) continue
      const found = await scanAddresses(wanted, anchors, { reach, trusted, signal, tile })
      if (found.exact) return { places: [toPlace(found.exact, { exact: true })], failed: false }
      if (found.nearest && (!nearest || found.nearest.cost < nearest.cost)) nearest = found.nearest
      if (found.complete) failed = false
      else unsure = true
    }
    if (nearest) return { places: [toPlace(nearest, { closest: true, unsure })], failed }
    // Better the right neighbourhood than nothing.
    return { places: areaPlace(zip).map(place => ({ ...place, unsure })), failed: failed || unsure }
  }
}
