import { Credit, ImageryLayer, Rectangle, SingleTileImageryProvider } from 'cesium'

const DATA = 'https://planetarycomputer.microsoft.com/api/data/v1/item/bbox'
const SEARCH = 'https://planetarycomputer.microsoft.com/api/stac/v1/search'
const METERS_PER_DEGREE = 111195
const HALF_WIDTH = 365
const REFRESH_DISTANCE = 250
const REFRESH_INTERVAL = 4500
const DETAIL_CEILING = 2800
const CHICAGO_BOUNDS = [-87.642, 41.876, -87.608, 41.895]
const CREDIT = new Credit(
  '<a href="https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip" target="_blank" rel="noopener">USDA NAIP aerial imagery</a> · <a href="https://planetarycomputer.microsoft.com/dataset/naip" target="_blank" rel="noopener">Microsoft Planetary Computer</a>',
  true,
)

const covers = (bounds, lat, lon) =>
  lon >= bounds[0] && lon <= bounds[2] && lat >= bounds[1] && lat <= bounds[3]
const inServiceArea = (lat, lon) => lat > 24 && lat < 50 && lon > -125 && lon < -66

function distance(point, lat, lon) {
  return METERS_PER_DEGREE * Math.hypot(lat - point.lat,
    (lon - point.lon) * Math.cos(lat * Math.PI / 180))
}

function neighborhoodBounds(lat, lon) {
  const dy = HALF_WIDTH / METERS_PER_DEGREE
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

export class AddressAerial {
  constructor(layers) {
    this.layers = layers
    this.size = 1280
    this.nextRequestAt = 0
  }

  setQuality(quality) {
    this.size = { low: 960, balanced: 1280, high: 1536 }[quality] ?? 1280
  }

  prepare(lat, lon) {
    if (!inServiceArea(lat, lon)) return
    if (this.current && distance(this.current, lat, lon) < REFRESH_DISTANCE) return
    if (this.pending && distance(this.pending, lat, lon) < REFRESH_DISTANCE) return
    if (this.missed && distance(this.missed, lat, lon) < REFRESH_DISTANCE && performance.now() < this.missed.until) return
    this.pending?.controller.abort()
    const controller = new AbortController()
    const request = { controller, lat, lon, bounds: neighborhoodBounds(lat, lon) }
    this.pending = request
    this.nextRequestAt = performance.now() + REFRESH_INTERVAL
    void this.load(request)
  }

  async load(request) {
    const { controller, lat, lon, bounds } = request
    const signal = controller.signal
    const timer = setTimeout(() => controller.abort(), 22000)
    let objectUrl
    try {
      const item = await chooseImage(lat, lon, bounds, signal)
      if (!item) throw new Error('No aerial photo for this location')
      const rounded = bounds.map(value => value.toFixed(7))
      const url = new URL(`${DATA}/${rounded.join(',')}/${this.size}x${this.size}.png`)
      url.search = new URLSearchParams({
        collection: 'naip',
        item: item.id,
        assets: 'image',
        asset_bidx: 'image|1,2,3',
        dst_crs: 'EPSG:4326',
        reproject: 'bilinear',
      })
      const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (!response.ok) throw new Error('Aerial photo unavailable')
      objectUrl = URL.createObjectURL(await response.blob())
      const provider = await SingleTileImageryProvider.fromUrl(objectUrl, {
        rectangle: Rectangle.fromDegrees(...rounded.map(Number)),
        credit: CREDIT,
      })
      if (this.pending !== request) return
      signal.throwIfAborted()
      const layer = new ImageryLayer(provider, { show: false })
      this.layers.add(layer)
      if (this.current) {
        this.layers.remove(this.current.layer)
        URL.revokeObjectURL(this.current.url)
      }
      this.current = { lat, lon, bounds, layer, provider, url: objectUrl,
        year: item.properties?.datetime?.slice(0, 4) }
      objectUrl = undefined
    } catch {
      if (this.pending === request) this.missed = { lat, lon, until: performance.now() + 40000 }
    } finally {
      clearTimeout(timer)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      if (this.pending === request) this.pending = undefined
    }
  }

  update(lat, lon, height, speed) {
    if (this.current) this.current.layer.show = height < DETAIL_CEILING && covers(this.current.bounds, lat, lon)
    if (height < 2400 && speed < 75 && performance.now() >= this.nextRequestAt) this.prepare(lat, lon)
    return this.current?.layer.show ? this.current.provider : null
  }

  get label() {
    if (this.current?.layer.show) return this.current.year ? `USDA aerial photography · ${this.current.year}` : 'USDA aerial photography'
    return this.pending ? 'Loading local aerial detail' : ''
  }

  destroy() {
    const pending = this.pending
    this.pending = undefined
    pending?.controller.abort()
    if (this.current) {
      this.layers.remove(this.current.layer)
      URL.revokeObjectURL(this.current.url)
      this.current = undefined
    }
  }
}
