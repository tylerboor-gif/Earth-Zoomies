import { Cesium3DTileset, Credit, RequestScheduler, Resource } from 'cesium'

const TILE_URL = 'https://tile.googleapis.com/v1/3dtiles/root.json'
const ROOT_TIMEOUT = 25000
const QUALITY = {
  low: { maximumScreenSpaceError: 25, cacheBytes: 96 * 1024 * 1024 },
  balanced: { maximumScreenSpaceError: 16, cacheBytes: 192 * 1024 * 1024 },
  high: { maximumScreenSpaceError: 10, cacheBytes: 256 * 1024 * 1024 },
}
const dataUrl = path => `${import.meta.env.BASE_URL}world/${path}`
const logo = () => new Credit(`<img class="google-maps-credit" src="${dataUrl('google/attribution.png')}" alt="Google Maps" height="17">`, true)

let geoidRequest
function loadGeoid() {
  geoidRequest ??= fetch(dataUrl('datum/egm96-degree.bin')).then(async response => {
    if (!response.ok) throw new Error('Elevation datum unavailable.')
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength !== 360 * 181 * 2) throw new Error('Invalid elevation datum.')
    return new DataView(bytes)
  }).catch(error => {
    geoidRequest = undefined
    throw error
  })
  return geoidRequest
}

let geocoderConnection
function googleGeocoder(key) {
  if (geocoderConnection) {
    if (geocoderConnection.key !== key) throw new Error('Reload to use address lookup with a different Google key.')
    return geocoderConnection.promise
  }

  const script = document.createElement('script')
  const url = new URL('https://maps.googleapis.com/maps/api/js')
  url.search = new URLSearchParams({ key, loading: 'async', v: 'weekly', callback: 'earthZoomiesGoogleReady' })
  script.async = true
  script.src = url.href

  const promise = new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      delete globalThis.earthZoomiesGoogleReady
    }
    const fail = () => {
      finish()
      script.remove()
      reject(new Error('Google address search is unavailable. Check that Maps JavaScript API and Geocoding API are enabled.'))
    }
    const timer = setTimeout(fail, 12000)
    script.onerror = fail
    globalThis.earthZoomiesGoogleReady = async () => {
      finish()
      try {
        const { Geocoder } = await globalThis.google.maps.importLibrary('geocoding')
        resolve(new Geocoder())
      } catch {
        fail()
      }
    }
    document.head.append(script)
  }).catch(error => {
    geocoderConnection = undefined
    throw error
  })

  geocoderConnection = { key, promise }
  return promise
}

const KEY_PATTERN = /^[\w-]{20,120}$/

export class GoogleScenery {
  constructor(scene, onChange) {
    this.scene = scene
    this.onChange = onChange
    this.status = 'open'
    this.quality = QUALITY.balanced
    RequestScheduler.requestsByServer['tile.googleapis.com:443'] = 12
  }

  get active() {
    return this.status === 'active'
  }

  async connect(key) {
    this.disconnect()
    if (!KEY_PATTERN.test(key)) {
      this.setStatus('error', 'Enter a Google Maps Platform browser key.')
      return
    }
    this.key = key
    const session = {}
    this.session = session
    this.setStatus('loading', 'Connecting to Google 3D…')
    session.timeout = setTimeout(() => this.fail(session, 'Google 3D did not load in time. Open scenery is available.'), ROOT_TIMEOUT)
    try {
      const [tileset, geoid] = await Promise.all([
        Cesium3DTileset.fromUrl(new Resource({
          url: TILE_URL,
          queryParameters: { key },
          credits: [logo()],
          retryAttempts: 0,
        }), {
          ...this.quality,
          maximumCacheOverflowBytes: 96 * 1024 * 1024,
          showCreditsOnScreen: true,
          enableCollision: false,
          dynamicScreenSpaceError: true,
          cullRequestsWhileMoving: false,
        }),
        loadGeoid().catch(() => undefined),
      ])
      if (this.session !== session) {
        tileset.destroy()
        return
      }
      this.geoid = geoid
      tileset.tileVisible.addEventListener(() => {
        if (this.session !== session || this.active) return
        clearTimeout(session.timeout)
        this.setStatus('active', 'Google 3D is active.')
      })
      tileset.tileFailed.addEventListener(({ message }) => {
        // Cesium's full message can include the request URL and credential.
        if (/\b(?:401|403|429)\b/.test(message ?? '')) {
          queueMicrotask(() => this.fail(session, 'Google rejected a tile request. Check the key, project, and quota.'))
        }
      })
      this.tileset = this.scene.primitives.add(tileset)
      this.setQuality(this.qualityName)
      this.scene.requestRender()
    } catch {
      this.fail(session, 'Google 3D could not connect. Check the key, Map Tiles API, billing, and browser restrictions.')
    }
  }

  fail(session, message) {
    if (this.session !== session) return
    this.disconnect()
    this.setStatus('error', message)
  }

  disconnect() {
    clearTimeout(this.session?.timeout)
    this.session = undefined
    this.key = undefined
    this.geoid = undefined
    if (this.tileset) {
      this.scene.primitives.remove(this.tileset)
      this.tileset = undefined
    }
    if (this.status !== 'open') this.setStatus('open', 'Open scenery is active.')
  }

  setStatus(status, message) {
    this.status = status
    this.onChange(status, message)
    this.scene.requestRender()
  }

  setQuality(name = 'balanced') {
    this.qualityName = name
    this.quality = QUALITY[name] ?? QUALITY.balanced
    if (this.tileset) Object.assign(this.tileset, this.quality)
  }

  elevationOffset(lat, lon) {
    if (!this.active || !this.geoid) return 0
    const x = ((lon + 180) % 360 + 360) % 360
    const y = Math.max(0, Math.min(180, lat + 90))
    const left = Math.floor(x)
    const lower = Math.floor(y)
    const right = (left + 1) % 360
    const upper = Math.min(180, lower + 1)
    const mix = (a, b, t) => a + (b - a) * t
    const value = (column, row) => this.geoid.getInt16((row * 360 + column) * 2, true) / 100
    return mix(
      mix(value(left, lower), value(right, lower), x - left),
      mix(value(left, upper), value(right, upper), x - left),
      y - lower,
    )
  }

  async search(text, signal) {
    const key = this.key
    if (!key || !this.active) return []
    const geocoder = await googleGeocoder(key)
    signal.throwIfAborted()
    if (this.key !== key || !this.active) return []
    const { results } = await geocoder.geocode({ address: text, fulfillOnZeroResults: true })
    signal.throwIfAborted()
    return results.slice(0, 6).map(result => {
      const latitude = result.geometry.location.lat()
      const longitude = result.geometry.location.lng()
      return {
        id: result.place_id,
        name: result.formatted_address,
        region: '',
        latitude,
        longitude,
        spawnLatitude: latitude,
        spawnLongitude: longitude,
        source: 'google',
      }
    })
  }
}
