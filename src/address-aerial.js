import {
  Cartesian2, Cartesian4, Credit, ImageryLayer, Rectangle, Sampler, SingleTileImageryProvider, TextureMagnificationFilter,
  TextureMinificationFilter,
} from 'cesium'
import { inPhotoArea, photoSource } from './aerial-tiles.js'
import { pixelsOf } from './pixels.js'
import { YardMaps, fitTo } from './yards/maps.js'

const DATA = 'https://planetarycomputer.microsoft.com/api/data/v1/item/bbox'
const SEARCH = 'https://planetarycomputer.microsoft.com/api/stac/v1/search'
const METERS_PER_DEGREE = 111195
const DETAIL_CEILING = 2800
const CHICAGO_BOUNDS = [-87.642, 41.876, -87.608, 41.895]
const CREDIT = new Credit(
  '<a href="https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip" target="_blank" rel="noopener">USDA NAIP aerial imagery</a> · <a href="https://planetarycomputer.microsoft.com/dataset/naip" target="_blank" rel="noopener">Microsoft Planetary Computer</a>',
  true,
)

const covers = (bounds, lat, lon) =>
  lon >= bounds[0] && lon <= bounds[2] && lat >= bounds[1] && lat <= bounds[3]

function distance(point, lat, lon) {
  return METERS_PER_DEGREE * Math.hypot(lat - point.lat,
    (lon - point.lon) * Math.cos(lat * Math.PI / 180))
}

function neighborhoodBounds(lat, lon, half) {
  const dy = half / METERS_PER_DEGREE
  const dx = dy / Math.cos(lat * Math.PI / 180)
  return [lon - dx, lat - dy, lon + dx, lat + dy]
}

function overlap(a, b) {
  return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
    * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
}

async function chooseImage(lat, lon, bounds, signal) {
  const url = new URL(SEARCH)
  url.search = new URLSearchParams({
    collections: 'naip',
    bbox: bounds.join(','),
    limit: '12',
    sortby: '-properties.datetime',
  })
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('Aerial catalog unavailable')
  const { features } = await response.json()
  const area = overlap(bounds, bounds)
  const matches = (features ?? []).filter(item =>
    /^[a-z0-9_-]+$/i.test(item.id) && item.bbox?.length === 4 && covers(item.bbox, lat, lon))
    .map(item => ({ item, coverage: overlap(item.bbox, bounds) / area }))
  const full = matches.find(match => match.coverage > .995)
  const best = full ?? matches.sort((a, b) => b.coverage - a.coverage)[0]
  return best?.item
}

export function createChicagoAerial(layers) {
  const provider = new SingleTileImageryProvider({
    url: `${import.meta.env.BASE_URL}world/chicago/aerial-2025.webp`,
    rectangle: Rectangle.fromDegrees(...CHICAGO_BOUNDS),
    tileWidth: 2048,
    tileHeight: 2048,
    credit: CREDIT,
  })
  const layer = new ImageryLayer(provider, { show: false })
  layers.add(layer)
  return {
    provider,
    update(lat, lon, height) {
      layer.show = height < 4400 && covers(CHICAGO_BOUNDS, lat, lon)
      return layer.show
    },
  }
}

/** Photographs that come with the game, sharper or newer than the live ones. */
const BUNDLED = [
  { url: 'world/midtown/nyc-2024.jpg', bounds: [-73.9846802, 40.7493391, -73.9682024, 40.7659815] },
  { url: 'world/chicago/aerial-2025.webp', bounds: CHICAGO_BOUNDS },
]
// Two pictures around the player. The wide one shows the neighbourhood, the close one shows each car.
const LEVELS = {
  mid: { half: 2300, refresh: 850, below: 7000, slower: 420, interval: 2500, width: { low: 1024, balanced: 2048, high: 2048, phone: 1536 } },
  fine: { half: 420, refresh: 170, below: 2600, slower: 60, interval: 4500, width: { low: 1024, balanced: 1792, high: 2560, phone: 1536 } },
}

// Where no free photograph exists the street map draws the ground around the player. It knows nothing finer than this.
const MAPPED = { half: 800, refresh: 330, below: 5000, slower: 160, interval: 2500, width: 1280 }

const FINE_ZOOM = 18

/** Joins photo tiles in a worker. */
class Mosaics {
  constructor() {
    this.waiting = new Map()
    this.next = 1
    this.worker = new Worker(new URL('./aerial-worker.js', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }) => {
      const done = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      done?.(data)
    }
    this.worker.onerror = () => {
      for (const done of this.waiting.values()) done({})
      this.waiting.clear()
    }
  }

  /** Resolves to { image, blob }. The file is only made when asked for. */
  load(bounds, zoom, width, height, signal, file = false) {
    const id = this.next++
    return new Promise(resolve => {
      this.waiting.set(id, resolve)
      signal.addEventListener('abort', () => {
        if (!this.waiting.delete(id)) return
        this.worker.postMessage({ id, stop: true })
        resolve({})
      }, { once: true })
      this.worker.postMessage({ id, bounds, zoom, width, height, file })
    })
  }

  destroy() {
    this.worker.terminate()
    for (const done of this.waiting.values()) done({})
    this.waiting.clear()
  }
}

export class AddressAerial {
  constructor(layers, turns, uploads) {
    this.layers = layers
    this.uploads = uploads
    this.mosaics = new Mosaics()
    this.yards = new YardMaps(turns, uploads)
    this.quality = 'balanced'
    this.slots = Object.fromEntries(Object.keys(LEVELS).map(name => [name, { name, ...LEVELS[name], nextRequestAt: 0 }]))
    // How strongly the photograph replaces the modelled ground, houses and trees, from 0 to 1.
    this.look = 0
    this.mapped = { nextRequestAt: 0 }
    this.credits = {}
  }

  setQuality(quality) {
    this.quality = quality
    this.yards.wanted = quality !== 'low'
  }

  /** Fetch both photographs, and resolve once the neighbourhood can be recognised from the sky. */
  async prepare(lat, lon) {
    if (!inPhotoArea(lat, lon)) return this.drawMap(lat, lon)
    for (const slot of Object.values(this.slots)) this.request(slot, lat, lon)
    await this.slots.mid.pending?.settled
  }

  /** Asks for the yards around a place that no photograph shows. */
  drawMap(lat, lon) {
    if (this.mapped.lat !== undefined && distance(this.mapped, lat, lon) < MAPPED.refresh || !this.yards.wanted) return
    this.mapped = { lat, lon, nextRequestAt: performance.now() + MAPPED.interval }
    const bounds = neighborhoodBounds(lat, lon, MAPPED.half)
    this.yards.read({ bounds, width: MAPPED.width, height: MAPPED.width })
  }

  request(slot, lat, lon) {
    const near = point => point && distance(point, lat, lon) < slot.refresh
    if (near(slot.current) || near(slot.pending) || near(slot.missed) && performance.now() < slot.missed.until) return
    slot.pending?.controller.abort()
    const request = { controller: new AbortController(), lat, lon }
    slot.pending = request
    slot.nextRequestAt = performance.now() + slot.interval
    const timer = setTimeout(() => request.controller.abort(), 60000)
    const load = slot.name === 'mid' ? this.loadMid(slot, request) : this.loadFine(slot, request)
    request.settled = load.then(found => {
      if (slot.pending !== request) return
      const again = slot.current && covers(slot.current.bounds, lat, lon)
      this.release(slot.current)
      // The ground and the roofs share this one texture. The first to draw uploads it.
      slot.current = { lat, lon, born: again ? -Infinity : performance.now(), ...found }
      if (found.yards) this.yards.read(found.yards)
    }).catch(() => {
      if (slot.pending !== request) return
      slot.missed = { lat, lon, until: performance.now() + 15000 }
      // The map can still say what lies where.
      if (slot.name === 'fine' && !this.yards.current) this.drawMap(lat, lon)
    }).finally(() => {
      clearTimeout(timer)
      if (slot.pending === request) slot.pending = undefined
    })
  }

  size(slot, [west, south, east, north]) {
    const width = slot.width[this.quality] ?? slot.width.balanced
    return [width, Math.round(width * (north - south) / (east - west))]
  }

  async loadMid(slot, { lat, lon, controller }) {
    const bounds = neighborhoodBounds(lat, lon, slot.half)
    const [west, south, east, north] = bounds
    const { image } = await this.mosaics.load({ west, south, east, north }, 16, ...this.size(slot, bounds), controller.signal)
    controller.signal.throwIfAborted()
    if (!image) throw new Error('No aerial photo here')
    return { bounds, image }
  }

  async loadFine(slot, { lat, lon, controller }) {
    const { signal } = controller
    const bundled = BUNDLED.find(({ bounds }) => covers(bounds, lat, lon))
    if (bundled) {
      const response = await fetch(import.meta.env.BASE_URL + bundled.url, { signal })
      if (!response.ok) throw new Error('Aerial photo unavailable')
      return { bounds: bundled.bounds, image: await pixelsOf(await response.blob()) }
    }
    const bounds = neighborhoodBounds(lat, lon, slot.half).map(value => Number(value.toFixed(7)))
    const source = photoSource(lat, lon)
    if (source?.id !== 'us') {
      // Other surveys share their photographs as tiles, without the infrared that tells grass from green paint.
      const [width, height] = this.size(slot, bounds), [west, south, east, north] = bounds
      const { image, blob } = await this.mosaics.load({ west, south, east, north }, FINE_ZOOM, width, height, signal, true)
      signal.throwIfAborted()
      if (!image) throw new Error('No aerial photo here')
      return { bounds, image, source, yards: { photo: blob, bounds, width, height } }
    }
    const item = await chooseImage(lat, lon, bounds, signal)
    if (!item) throw new Error('No aerial photo for this location')
    const [width, height] = this.size(slot, bounds)
    const bands = numbers => {
      const url = new URL(`${DATA}/${bounds.join(',')}/${width}x${height}.jpg`)
      url.search = new URLSearchParams({
        collection: 'naip', item: item.id, assets: 'image', asset_bidx: `image|${numbers}`, dst_crs: 'EPSG:4326', reproject: 'bilinear',
      })
      return url.href
    }
    const response = await fetch(bands('1,2,3'), { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error('Aerial photo unavailable')
    const blob = await response.blob()
    // Until the living ground is ready the globe itself wears the picture. It goes to the graphics card in one piece, so it is a small one.
    const { copy, ...image } = await pixelsOf(blob, { small: 896 })
    const objectUrl = URL.createObjectURL(copy)
    const provider = await SingleTileImageryProvider.fromUrl(objectUrl, { rectangle: Rectangle.fromDegrees(...bounds), credit: CREDIT })
    const layer = new ImageryLayer(provider, { show: false })
    this.layers.add(layer)
    const found = { bounds, image, layer, objectUrl, yards: { photo: blob, infrared: bands('4'), bounds, width, height }, year: item.properties?.datetime?.slice(0, 4) }
    if (signal.aborted) {
      this.release(found)
      signal.throwIfAborted()
    }
    return found
  }

  /** True once a photograph of the neighbourhood is here. */
  get arrived() {
    return Boolean(this.slots.mid.current)
  }

  /** Who has to be named for the photographs on show. The USGS is named by the globe's own layer. */
  get credit() {
    const { mid, fine } = this.slots, shown = mid.current ?? fine.current
    const text = shown && photoSource(shown.lat, shown.lon)?.credit
    return text && (this.credits[text] ??= new Credit(text, true))
  }

  /** The picture in a slot as a texture, or nothing while none has arrived in full. */
  texture(name, context) {
    const { current } = this.slots[name]
    if (current?.image) {
      const { image } = current
      current.image = undefined
      current.sent = this.uploads.batch(context)
      current.texture = current.sent.picture({ source: image, sampler: new Sampler({
        minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 8 }) }, texture => {
        texture.generateMipmap()
        if (current.born > 0) current.born = performance.now()
      })
    }
    return current?.sent?.done ? current.texture : undefined
  }

  strength(name, context) {
    const { current } = this.slots[name]
    return this.texture(name, context) ? Math.min(1, (performance.now() - current.born) / 700) : 0
  }

  /** Turns metres east and north of a point into the picture, as offset and scale. */
  fit(name, lat, lon, eastDegree, northDegree, result) {
    const { current } = this.slots[name]
    return current ? fitTo(current.bounds, lat, lon, eastDegree, northDegree, result) : result
  }

  /** What every shader that shows the photograph needs, for a scene centred on this point. */
  uniforms(context, lat, lon, eastDegree, northDegree) {
    const fits = { mid: new Cartesian4(), fine: new Cartesian4() }
    const ready = new Cartesian2()
    return {
      u_airMid: () => this.texture('mid', context) ?? context.defaultTexture,
      u_airFine: () => this.texture('fine', context) ?? context.defaultTexture,
      u_airMidFit: () => this.fit('mid', lat, lon, eastDegree, northDegree, fits.mid),
      u_airFineFit: () => this.fit('fine', lat, lon, eastDegree, northDegree, fits.fine),
      u_look: () => this.look,
      ...this.yards.uniforms(context, lat, lon, eastDegree, northDegree),
      u_airReady: () => Cartesian2.fromElements(this.strength('mid', context), this.strength('fine', context), ready),
    }
  }

  update(lat, lon, height, speed) {
    const { mid, fine } = this.slots
    for (const slot of [mid, fine]) {
      if (inPhotoArea(lat, lon) && height < slot.below && speed < slot.slower && performance.now() >= slot.nextRequestAt) this.request(slot, lat, lon)
      // Let go of pictures of somewhere else.
      if (slot.current && distance(slot.current, lat, lon) > 40000) {
        this.release(slot.current)
        slot.current = undefined
      }
    }
    if (!inPhotoArea(lat, lon) && height < MAPPED.below && speed < MAPPED.slower && performance.now() >= this.mapped.nextRequestAt) this.drawMap(lat, lon)
    this.yards.update(lat, lon)
    if (fine.current?.layer) fine.current.layer.show = height < DETAIL_CEILING && covers(fine.current.bounds, lat, lon)
  }

  get label() {
    const { current, pending } = this.slots.fine
    if (current?.source) return current.source.name
    if (current?.layer?.show) return current.year ? `USDA aerial photography · ${current.year}` : 'USDA aerial photography'
    return pending ? 'Loading local aerial detail' : ''
  }

  release(found) {
    if (!found) return
    found.texture?.destroy()
    if (found.layer) this.layers.remove(found.layer)
    if (found.objectUrl) URL.revokeObjectURL(found.objectUrl)
  }

  destroy() {
    this.mosaics.destroy()
    this.yards.destroy()
    for (const slot of Object.values(this.slots)) {
      slot.pending?.controller.abort()
      slot.pending = undefined
      this.release(slot.current)
      slot.current = undefined
    }
  }
}
