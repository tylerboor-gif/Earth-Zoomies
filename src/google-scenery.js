import { Cesium3DTileset, Credit, RequestScheduler, Resource } from 'cesium'
import { importLibrary, setOptions } from '@googlemaps/js-api-loader'
import { KEY_PATTERN, isFinal, rejectionKind, rejectionMessage } from './google-key.js'

const TILE_URL = 'https://tile.googleapis.com/v1/3dtiles/root.json'
const ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio'
const ROOT_TIMEOUT = 25000
const QUALITY = {
  low: { maximumScreenSpaceError: 12, cacheBytes: 224 * 1024 * 1024, maxMemoryMegabytes: 512, dynamicSse: true },
  balanced: { maximumScreenSpaceError: 4.0, cacheBytes: 448 * 1024 * 1024, maxMemoryMegabytes: 1152, dynamicSse: false },
  phone: { maximumScreenSpaceError: 8, cacheBytes: 192 * 1024 * 1024, maxMemoryMegabytes: 512, dynamicSse: true },
  high: { maximumScreenSpaceError: 2.0, cacheBytes: 576 * 1024 * 1024, maxMemoryMegabytes: 1536, dynamicSse: false },
}
const dataUrl = path => `${import.meta.env.BASE_URL}world/${path}`
const logo = () => new Credit(`<img class="google-maps-credit" src="${dataUrl('google/attribution.png')}" alt="Google Maps" height="17">`, true)

const QUOTA_PATTERN = /(?:429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|OverQuotaMapError|QuotaExceededError)/i

function isQuotaError(errorOrMessage) {
  if (!errorOrMessage) return false
  if (typeof errorOrMessage === 'string') return QUOTA_PATTERN.test(errorOrMessage)
  const status = errorOrMessage.status ?? errorOrMessage.statusCode ?? errorOrMessage.code
  if (status === 429 || status === 'RESOURCE_EXHAUSTED' || status === 'OVER_QUERY_LIMIT') return true
  const text = `${errorOrMessage.name ?? ''} ${errorOrMessage.message ?? ''}`
  return QUOTA_PATTERN.test(text)
}

function notifyQuotaExceeded() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'))
  }
}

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

let loaderConfiguredKey
const libraryPromises = new Map()
function loadMapsLibrary(key, libraryName) {
  if (loaderConfiguredKey && loaderConfiguredKey !== key) {
    throw new Error('Reload to use Google Maps Platform with a different key.')
  }
  if (!loaderConfiguredKey) {
    setOptions({
      key,
      v: 'weekly',
      language: 'en',
      region: 'US',
    })
    loaderConfiguredKey = key
  }
  if (!libraryPromises.has(libraryName)) {
    const promise = importLibrary(libraryName).catch(error => {
      libraryPromises.delete(libraryName)
      if (isQuotaError(error)) notifyQuotaExceeded()
      throw error
    })
    libraryPromises.set(libraryName, promise)
  }
  return libraryPromises.get(libraryName)
}

/** Google's map library keeps the first key it is given until the page is reloaded. */
export const needsReload = key => Boolean(loaderConfiguredKey && loaderConfiguredKey !== key)

export class GoogleScenery {
  constructor(scene, container, onChange) {
    this.scene = scene
    this.container = container
    this.onChange = onChange
    this.status = 'open'
    this.engine = null // 'cesium-tiles' | 'maps3d' | null
    this.qualityName = 'balanced'
    this.quality = QUALITY.balanced
    this.quotaLatched = false
    this.searchCache = new Map()
    this.map3d = null
    this.maps3dLib = null
    this.targetMarker = null
    this.lastCamera = null
    RequestScheduler.requestsByServer['tile.googleapis.com:443'] = 24

    if (typeof window !== 'undefined') {
      this.onGlobalQuota = () => {
        if (!this.active && this.status !== 'loading') return
        this.quotaLatched = true
        this.disconnect()
        this.setStatus('error', 'Google Maps Platform quota reached. Switched back to open scenery.')
      }
      window.addEventListener('gmp-quota-exceeded', this.onGlobalQuota)
      this.onAuthFailure = () => {
        if (this.engine !== 'maps3d' || !this.session) return
        this.fail(this.session, this.session.reason ?? 'Google does not accept this key for its 3D map. Open scenery is active.')
      }
      window.addEventListener('gmp-auth-failure', this.onAuthFailure)
    }
  }

  get active() {
    return this.status === 'active'
  }

  get isMaps3D() {
    return this.active && this.engine === 'maps3d' && Boolean(this.map3d)
  }

  async connect(key) {
    this.disconnect()
    if (!KEY_PATTERN.test(key ?? '')) {
      this.setStatus('error', 'Add your Google Maps key to use Google Photorealistic 3D. Open scenery is active.')
      return
    }
    this.key = key
    this.quotaLatched = false
    const session = {}
    this.session = session
    this.setStatus('loading', 'Connecting to Google Photorealistic 3D…')
    const expire = () => {
      if (this.session !== session) return
      // Nothing of the globe is drawn inside a wonder or in a hidden tab, so nothing can have arrived.
      if (this.tileset && (globalThis.document?.hidden || globalThis.document?.body?.dataset.wonder)) session.timeout = setTimeout(expire, ROOT_TIMEOUT)
      else this.fail(session, 'Google 3D timed out. Open scenery is active.')
    }
    session.timeout = setTimeout(expire, ROOT_TIMEOUT)

    // Path 1: Try Map Tiles API (tile.googleapis.com) directly in CesiumJS.
    // If unavailable on the key (e.g. Maps Demo Key, which supports maps3d via Maps JS API),
    // automatically fall back to Path 2: Google Maps 3D (Map3DElement).
    try {
      const connectedTiles = await this.connectCesiumTiles(key, session)
      if (connectedTiles || this.session !== session) return
    } catch (error) {
      if (this.session !== session) return
      // Cesium's error carries Google's reply. Only its reason is used, never the request URL.
      const status = error?.statusCode
      const kind = isQuotaError(error) ? 'quota' : rejectionKind(status, error?.response)
      session.reason = rejectionMessage(kind, { origin: globalThis.location?.origin, status })
      if (kind === 'quota') {
        this.quotaLatched = true
        notifyQuotaExceeded()
      }
      if (isFinal(kind)) {
        this.fail(session, session.reason)
        return
      }
    }

    // Path 2: Google Photorealistic 3D via Maps JavaScript API (maps3d / Map3DElement).
    try {
      await this.connectMaps3D(key, session)
    } catch (error) {
      if (this.session !== session) return
      if (isQuotaError(error)) {
        this.quotaLatched = true
        notifyQuotaExceeded()
        this.fail(session, 'Google Maps Platform quota reached. Open scenery is active.')
      } else {
        this.fail(session, session.reason ?? 'Google Photorealistic 3D could not connect. Open scenery is active.')
      }
    }
  }

  async connectCesiumTiles(key, session) {
    // Uses the Map Tiles API OGC 3D Tiles endpoint with mandatory on-screen credits and solution header.
    // Reference: https://developers.google.com/maps/documentation/tile/3d-tiles?utm_campaign=gmp_mcp_codeassist_v1_aistudio
    const [tileset, geoid] = await Promise.all([
      Cesium3DTileset.fromUrl(new Resource({
        url: TILE_URL,
        queryParameters: { key },
        headers: { 'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID },
        credits: [logo()],
        retryAttempts: 0,
      }), {
        maximumScreenSpaceError: this.quality.maximumScreenSpaceError,
        cacheBytes: this.quality.cacheBytes,
        maximumCacheOverflowBytes: 256 * 1024 * 1024,
        showCreditsOnScreen: true,
        enableCollision: false,
        dynamicScreenSpaceError: this.quality.dynamicSse,
        dynamicScreenSpaceErrorDensity: 0.0012,
        dynamicScreenSpaceErrorFactor: 2.0,
        foveatedScreenSpaceError: false,
        loadSiblings: true,
        preloadFlightDestinations: true,
        cullRequestsWhileMoving: false,
      }),
      loadGeoid().catch(() => undefined),
    ])
    if (this.session !== session) {
      tileset.destroy()
      return false
    }
    this.geoid = geoid
    this.engine = 'cesium-tiles'
    tileset.tileVisible.addEventListener(() => {
      if (this.session !== session || this.active) return
      clearTimeout(session.timeout)
      this.setStatus('active', 'Google Photorealistic 3D is active.')
    })
    tileset.tileFailed.addEventListener(({ message }) => {
      if (isQuotaError(message)) {
        this.quotaLatched = true
        notifyQuotaExceeded()
        queueMicrotask(() => this.fail(session, 'Google Maps Platform quota reached. Switched back to open scenery.'))
        return
      }
      // Cesium's full message can include the request URL and credential; avoid surfacing raw details.
      if (/\b(?:401|403)\b/.test(message ?? '')) {
        queueMicrotask(() => this.fail(session, 'Google rejected a 3D tile request. Check Map Tiles API access and key restrictions.'))
      }
    })
    this.tileset = this.scene.primitives.add(tileset)
    this.setQuality(this.qualityName)
    this.scene.requestRender()
    return true
  }

  async connectMaps3D(key, session) {
    // Uses Maps JavaScript API Photorealistic 3D Maps (Map3DElement), supported on Maps Demo Key and standard keys.
    // Reference: https://developers.google.com/maps/documentation/javascript/3d/overview?utm_campaign=gmp_mcp_codeassist_v1_aistudio
    if (!this.container) throw new Error('Map container unavailable.')
    const maps3dLib = await loadMapsLibrary(key, 'maps3d')
    if (this.session !== session) return

    const { Map3DElement, MapMode } = maps3dLib
    if (!Map3DElement) throw new Error('Google 3D Maps library unavailable.')

    const mapEl = new Map3DElement({
      mode: MapMode?.SATELLITE ?? 'SATELLITE',
      defaultUIHidden: true,
      center: { lat: 24, lng: -102, altitude: 0 },
      range: 12_800_000,
      tilt: 0,
      heading: 0,
      fov: 45,
      internalUsageAttributionIds: [ATTRIBUTION_ID],
    })
    mapEl.className = 'google-map-3d'
    mapEl.setAttribute('aria-hidden', 'true')
    if ('maxMemoryMegabytes' in mapEl && this.quality.maxMemoryMegabytes) {
      mapEl.maxMemoryMegabytes = this.quality.maxMemoryMegabytes
    }

    mapEl.addEventListener('gmp-error', event => {
      if (this.session !== session) return
      const detail = event?.detail ?? event?.message ?? ''
      if (isQuotaError(detail)) {
        this.quotaLatched = true
        notifyQuotaExceeded()
        this.fail(session, 'Google Maps Platform quota reached. Switched back to open scenery.')
      } else {
        this.fail(session, session.reason ?? 'Google’s 3D map could not load. Open scenery is active.')
      }
    })

    this.container.append(mapEl)
    this.map3d = mapEl
    this.maps3dLib = maps3dLib
    this.engine = 'maps3d'

    await new Promise(resolve => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(done, 450)
      mapEl.addEventListener('gmp-steadychange', done, { once: true })
    })

    if (this.session !== session) {
      mapEl.remove()
      return
    }
    clearTimeout(session.timeout)
    this.setStatus('active', 'Google Photorealistic 3D is active.')
  }

  syncOrbit({ lat, lng, range, fov = 45 }) {
    if (!this.isMaps3D) return
    const map = this.map3d
    const safeRange = Math.max(500, Math.min(60_000_000, range))
    if ('cameraPosition' in map) {
      map.cameraPosition = { lat, lng, altitude: safeRange }
    } else {
      map.center = { lat, lng, altitude: 0 }
      map.range = safeRange
    }
    map.tilt = 0
    map.heading = 0
    map.roll = 0
    map.fov = Math.max(5, Math.min(80, fov))
  }

  syncCamera({ lat, lng, altitude, headingDeg, tiltDeg, rollDeg, fovDeg }) {
    if (!this.isMaps3D) return
    const map = this.map3d
    const safeAlt = Math.max(1.5, Math.min(60_000_000, altitude))
    const safeTilt = Math.max(0, Math.min(89.5, tiltDeg))
    const safeHeading = ((headingDeg % 360) + 360) % 360
    const safeRoll = Math.max(-85, Math.min(85, rollDeg))
    const safeFov = Math.max(15, Math.min(78, fovDeg))

    // Deadzone tiny sub-pixel camera jitter so Map3DElement enters steady-state
    // and streams its sharpest high-LOD photogrammetry meshes immediately when hovering!
    const prev = this.lastCamera
    if (prev) {
      const dLat = Math.abs(lat - prev.lat)
      const dLng = Math.abs(lng - prev.lng)
      const dAlt = Math.abs(safeAlt - prev.altitude)
      const dHead = Math.min(Math.abs(safeHeading - prev.heading), 360 - Math.abs(safeHeading - prev.heading))
      const dTilt = Math.abs(safeTilt - prev.tilt)
      const dRoll = Math.abs(safeRoll - prev.roll)
      const dFov = Math.abs(safeFov - prev.fov)
      if (dLat < 1e-6 && dLng < 1e-6 && dAlt < 0.06 && dHead < 0.08 && dTilt < 0.08 && dRoll < 0.12 && dFov < 0.08) {
        return
      }
    }
    this.lastCamera = { lat, lng, altitude: safeAlt, heading: safeHeading, tilt: safeTilt, roll: safeRoll, fov: safeFov }

    if ('cameraPosition' in map) {
      map.cameraPosition = { lat, lng, altitude: safeAlt }
      map.heading = safeHeading
      map.tilt = safeTilt
      map.roll = safeRoll
      map.fov = safeFov
    } else {
      // Fallback for older builds without cameraPosition: place center ahead of the camera.
      const range = 25
      const tiltRad = (safeTilt * Math.PI) / 180
      const headRad = (safeHeading * Math.PI) / 180
      const horiz = range * Math.sin(tiltRad)
      const down = range * Math.cos(tiltRad)
      const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180))
      map.center = {
        lat: lat + (horiz * Math.cos(headRad)) / 111195,
        lng: lng + (horiz * Math.sin(headRad)) / (111195 * cosLat),
        altitude: Math.max(0, safeAlt - down),
      }
      map.range = range
      map.heading = safeHeading
      map.tilt = safeTilt
      map.roll = safeRoll
      map.fov = safeFov
    }
  }

  setHidden(hidden) {
    if (this.map3d) this.map3d.hidden = Boolean(hidden)
  }

  setTarget(place) {
    if (this.targetMarker) {
      this.targetMarker.remove()
      this.targetMarker = null
    }
    if (!place || !this.isMaps3D || !this.maps3dLib?.Marker3DElement) return
    const { Marker3DElement, AltitudeMode } = this.maps3dLib
    const marker = new Marker3DElement({
      position: { lat: place.latitude, lng: place.longitude, altitude: 65 },
      label: place.name,
      altitudeMode: AltitudeMode?.RELATIVE_TO_GROUND ?? 'RELATIVE_TO_GROUND',
      extruded: true,
      drawsWhenOccluded: true,
    })
    this.map3d.append(marker)
    this.targetMarker = marker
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
    this.engine = null
    if (this.targetMarker) {
      this.targetMarker.remove()
      this.targetMarker = null
    }
    if (this.map3d) {
      this.map3d.remove()
      this.map3d = null
    }
    if (this.tileset) {
      this.scene.primitives.remove(this.tileset)
      this.tileset = undefined
    }
    if (this.status !== 'open') this.setStatus('open', 'Open scenery is active.')
  }

  dispose() {
    this.disconnect()
    if (typeof window !== 'undefined' && this.onGlobalQuota) {
      window.removeEventListener('gmp-quota-exceeded', this.onGlobalQuota)
      window.removeEventListener('gmp-auth-failure', this.onAuthFailure)
    }
  }

  setStatus(status, message) {
    this.status = status
    this.onChange(status, message)
    this.scene.requestRender()
  }

  setQuality(name = 'balanced') {
    this.qualityName = name
    this.quality = QUALITY[name] ?? QUALITY.balanced
    this.lastCamera = null
    if (this.tileset) {
      this.tileset.maximumScreenSpaceError = this.quality.maximumScreenSpaceError
      this.tileset.dynamicScreenSpaceError = this.quality.dynamicSse
      this.tileset.cacheBytes = this.quality.cacheBytes
    }
    if (this.map3d && 'maxMemoryMegabytes' in this.map3d && this.quality.maxMemoryMegabytes) {
      this.map3d.maxMemoryMegabytes = this.quality.maxMemoryMegabytes
    }
  }

  elevationOffset(lat, lon) {
    if (!this.active || this.engine !== 'cesium-tiles' || !this.geoid) return 0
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
    if (!key || !this.active || this.quotaLatched) return []
    const normalized = text.trim().toLowerCase()
    if (this.searchCache.has(normalized)) return this.searchCache.get(normalized)

    try {
      // Uses Places API (New) Place.searchByText instead of deprecated Geocoder/PlacesService.
      // Reference: https://developers.google.com/maps/documentation/javascript/place-search?utm_campaign=gmp_mcp_codeassist_v1_aistudio
      const { Place } = await loadMapsLibrary(key, 'places')
      signal?.throwIfAborted()
      if (this.key !== key || !this.active) return []

      const response = await Place.searchByText({
        textQuery: text,
        fields: ['id', 'displayName', 'formattedAddress', 'location'],
        maxResultCount: 6,
        language: 'en-US',
        region: 'US',
        internalUsageAttributionIds: [ATTRIBUTION_ID],
      })
      signal?.throwIfAborted()

      const places = Array.isArray(response?.places) ? response.places : []
      const mapped = places
        .filter(place => place?.location)
        .map(place => {
          const latitude = typeof place.location.lat === 'function' ? place.location.lat() : place.location.lat
          const longitude = typeof place.location.lng === 'function' ? place.location.lng() : place.location.lng
          return {
            id: place.id || `${latitude}-${longitude}`,
            name: place.displayName || place.formattedAddress || text,
            region: place.formattedAddress && place.formattedAddress !== place.displayName ? place.formattedAddress : '',
            latitude,
            longitude,
            spawnLatitude: latitude,
            spawnLongitude: longitude,
            source: 'google',
          }
        })
        .filter(place => Number.isFinite(place.latitude) && Number.isFinite(place.longitude))

      this.searchCache.set(normalized, mapped)
      if (this.searchCache.size > 24) {
        this.searchCache.delete(this.searchCache.keys().next().value)
      }
      return mapped
    } catch (error) {
      if (signal?.aborted) throw error
      if (isQuotaError(error)) {
        this.quotaLatched = true
        notifyQuotaExceeded()
      }
      throw error
    }
  }
}
