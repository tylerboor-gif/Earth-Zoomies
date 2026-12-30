import { BodyHeading, ChaseCamera, FramingHandoff, parachuteFraming } from './flyer/chase-camera.js'
import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Color,
  Credit,
  CreditDisplay,
  CustomHeightmapTerrainProvider,
  DirectionalLight,
  DistanceDisplayCondition,
  Ellipsoid,
  GeographicTilingScheme,
  HeightReference,
  GltfImageLoader,
  ImageryLayer,
  LabelStyle,
  Math as CesiumMath,
  Matrix4,
  Rectangle,
  RequestScheduler,
  SingleTileImageryProvider,
  SkyBox,
  Transforms,
  UrlTemplateImageryProvider,
  VerticalOrigin,
  Viewer,
  WebMercatorTilingScheme,
} from 'cesium'
import { CityBuildings } from './buildings.js'
import { LaserSurvey } from './lidar/survey.js'
import { SUNWARD } from './sun.js'
import { Turns } from './turns.js'
import { Uploads } from './uploads.js'
import { leanContext } from './lean-context.js'
import { pixelsOf } from './pixels.js'
import { YorkAerial } from './nyc-aerial.js'
import { AddressAerial, createChicagoAerial } from './address-aerial.js'
import { CLOUD_GATE, createChicagoLandmark } from './chicago-landmark.js'
import { GoogleScenery } from './google-scenery.js'
import { PhotoDistricts } from './photo-world.js'
import { RealPlaces } from './real-places.js'
import { createGroundDetail } from './ground-detail.js'
import { Daylight } from './daylight.js'
import { takeTurns } from './shadow-turns.js'
import { keepShaders, steadyGlobe, steadyShadows } from './steady-shaders.js'
import { Picture } from './picture.js'
import { levelTile } from './level-ground.js'
import { frontNear, frontIn, frontUrl, loadFront } from './riverfront/front.js'
import { RiverfrontScene } from './riverfront/scene.js'
import { FINEST, PHONE_STEPS, PLAINEST, PictureLadder } from './picture-ladder.js'
import { byTouch } from './phone/device.js'
import { shrinkModelPictures } from './lean-memory.js'
import { catchUp, fewShaders, throughWindow } from './short-frames.js'
import { BabylonRealm } from './wonders/babylon-realm.js'
import { BABYLON, RETURN_GATE, babylonApproach, babylonLocal, babylonPosition, crossGate, gardenFloor, gardenWater, resolveGarden, traceGarden } from './wonders/babylon-layout.js'
import { PharosRealm } from './wonders/pharos-realm.js'
import {
  PHAROS, PHAROS_ENTRY, crossPharosReturnGate, pharosFloor, pharosLocal, pharosPosition, pharosTerrain, resolvePharos, tracePharos,
} from './wonders/pharos-layout.js'
import { swellHeight } from './wonders/pharos-sea.js'
import { OlympiaRealm } from './wonders/olympia-realm.js'
import {
  OLYMPIA, OLYMPIA_ENTRY, RIVER_LEVEL, crossOlympiaReturnGate, olympiaFloor, olympiaLocal, olympiaPosition, olympiaWater, resolveOlympia, traceOlympia,
} from './wonders/olympia-layout.js'
import { MausoleumRealm } from './wonders/mausoleum-realm.js'
import {
  MAUSOLEUM, MAUSOLEUM_ENTRY, crossMausoleumReturnGate, mausoleumFloor, mausoleumLocal, mausoleumPosition, mausoleumSwell, mausoleumWater, resolveMausoleum,
  traceMausoleum,
} from './wonders/mausoleum-layout.js'
import { ArtemisRealm } from './wonders/artemis-realm.js'
import {
  ARTEMIS, ARTEMIS_ENTRY, WATER, artemisFloor, artemisLocal, artemisPosition, artemisWater, crossArtemisReturnGate, resolveArtemis, traceArtemis,
} from './wonders/artemis-layout.js'
import { RhodesRealm, detectSoftwareGl } from './wonders/rhodes-realm.js'
import { RHODES, RHODES_RETURN_GATE, harborFloor, islandHeight, resolveHarbor, rhodesLocal, rhodesPosition, traceHarbor } from './wonders/rhodes-layout.js'
import { ride as rhodesWaves } from './wonders/rhodes-sea.js'
import { inPhotoArea } from './aerial-tiles.js'
import { SATELLITE_CREDIT, SATELLITE_TONE, SATELLITE_URL } from './satellite.js'
import { GizaRealm } from './wonders/giza-realm.js'
import { GIZA, crossGizaLowGate, crossGizaReturnGate, gizaFloor, gizaLocal, gizaPosition, resolveGiza, traceGiza } from './wonders/giza-layout.js'

const TERRARIUM_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium'
const BUNDLED_TERRAIN = `${import.meta.env.BASE_URL}world/terrain/`
const USGS_URL = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'
const TERRAIN_CREDIT = '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles</a>'
const NASA_CREDIT = '<a href="https://earthdata.nasa.gov/data/tools/gibs" target="_blank" rel="noopener">NASA Blue Marble / GIBS</a>'
const USGS_CREDIT = '<a href="https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer" target="_blank" rel="noopener">USDA / USGS The National Map: Orthoimagery</a>'
const TILE_EDGE = 256
const MESH_EDGE = 33
const COARSE_MESH = new Float32Array(MESH_EDGE * MESH_EDGE)
const MAX_TERRAIN_DOWNLOADS = 4
const MAX_SOURCE_LEVEL = 13
const REALMS = { rhodes: RhodesRealm, giza: GizaRealm, pharos: PharosRealm, olympia: OlympiaRealm, mausoleum: MausoleumRealm, artemis: ArtemisRealm, babylon: BabylonRealm }
// Where the player comes in, in metres from the middle of each wonder.
const ARRIVALS = {
  rhodes: { x: 0, y: 38, z: -128, heading: Math.PI }, giza: { x: 355, y: 52, z: 24, heading: -Math.PI / 2 }, babylon: { x: 0, y: 40, z: 124, heading: 0 },
  pharos: PHAROS_ENTRY, olympia: OLYMPIA_ENTRY, mausoleum: MAUSOLEUM_ENTRY, artemis: ARTEMIS_ENTRY,
}
const wonderKey = id => Object.entries({ rhodes: RHODES, giza: GIZA, pharos: PHAROS, olympia: OLYMPIA, mausoleum: MAUSOLEUM, artemis: ARTEMIS })
  .find(([key, place]) => id === key || id === place.id)?.[0] ?? 'babylon'
// Milliseconds. With a slow connection the statues and trees come after the player.
const LONGEST_WONDER = 8000
// Metres per second at most on the way into a wonder.
const ENTRY_SPEED = 60
const MAX_MESH_LEVEL = 15
const NILE_LEVEL = -3.4
const MAX_MERCATOR_LAT = Math.atan(Math.sinh(Math.PI))
// How far shadows reach, by height above ground. Low down a shorter reach makes them finer and cheaper.
const SHADOW_REACH = [[70, 600], [260, 950], [Infinity, 1500]]
// Nothing of the outdoor picture is worth its cost from higher up than this.
const PICTURE_BELOW = 30000
const SUNLIGHT = new Cartesian3(...SUNWARD.map(value => -value))
const QUALITY = {
  low: { resolution: 0.78, error: 3.6, cache: 130 },
  balanced: { error: 1.9, cache: 200 },
  high: { error: 1.2, cache: 280 },
  phone: { error: 2.2, cache: 90 },
}

function mercatorPixel(longitude, latitude, level) {
  const width = (1 << level) * TILE_EDGE
  const safeLatitude = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, latitude))
  return [
    ((longitude + Math.PI) / (2 * Math.PI)) * width - 0.5,
    (0.5 - Math.asinh(Math.tan(safeLatitude)) / (2 * Math.PI)) * width - 0.5,
  ]
}

function tileAddress(x, y, level) {
  const width = (1 << level) * TILE_EDGE
  const px = ((x % width) + width) % width
  const py = Math.max(0, Math.min(y, width - 1))
  const tileX = Math.floor(px / TILE_EDGE)
  const tileY = Math.floor(py / TILE_EDGE)
  return { tileX, tileY, key: `${level}/${tileX}/${tileY}`, index: (py % TILE_EDGE) * TILE_EDGE + px % TILE_EDGE }
}

function omitCoarseImagery(provider, detailLevel) {
  const requestImage = provider.requestImage.bind(provider)
  const transparentTile = document.createElement('canvas')
  transparentTile.width = transparentTile.height = 1
  provider.requestImage = (x, y, level, request) => level < detailLevel
    ? Promise.resolve(transparentTile)
    : requestImage(x, y, level, request)
  provider.errorEvent.addEventListener(error => { error.retry = false })
}

class TerrariumTiles {
  constructor(places) {
    this.places = places
    this.cache = new Map()
    this.globeTiling = new GeographicTilingScheme()
    this.activeMeshes = 0
    this.activeDownloads = 0
    this.downloadQueue = []
    this.focus = new Cartographic()
    this.hasFocus = false
    this.bundledKeys = fetch(`${BUNDLED_TERRAIN}tiles.json`)
      .then(response => response.ok ? response.json() : [])
      .then(keys => new Set(keys)).catch(() => new Set())
  }

  load({ key }, urgent = false) {
    const cached = this.cache.get(key)
    if (cached && !(cached.retryAfter <= performance.now())) {
      this.cache.delete(key)
      this.cache.set(key, cached)
      return cached.promise
    }

    const entry = { pixels: undefined, promise: undefined }
    entry.promise = this.decode(key, urgent).then(pixels => {
      entry.pixels = pixels
      if (!pixels) entry.retryAfter = performance.now() + 20000
      // Keep an active request in the cache until it settles so adjacent meshes can share it.
      for (const [oldKey, oldEntry] of this.cache) {
        if (this.cache.size <= 160) break
        if (oldEntry.pixels !== undefined) this.cache.delete(oldKey)
      }
      return pixels
    })
    this.cache.set(key, entry)
    return entry.promise
  }

  async requestTile(key, urgent) {
    if ((await this.bundledKeys).has(key)) {
      const bundled = await fetch(`${BUNDLED_TERRAIN}${key}.png`, { signal: AbortSignal.timeout(3000) }).catch(() => undefined)
      if (bundled?.ok) return bundled.blob()
    }
    if (this.activeDownloads >= MAX_TERRAIN_DOWNLOADS) {
      await new Promise(resolve => {
        if (urgent) this.downloadQueue.unshift(resolve)
        else this.downloadQueue.push(resolve)
      })
    } else {
      this.activeDownloads++
    }
    try {
      const response = await fetch(`${TERRARIUM_URL}/${key}.png`, { signal: AbortSignal.timeout(8000) })
      return response.ok ? await response.blob() : null
    } finally {
      const next = this.downloadQueue.shift()
      if (next) next()
      else this.activeDownloads--
    }
  }

  async decode(key, urgent) {
    try {
      const blob = await this.requestTile(key, urgent)
      if (!blob) return null
      const { arrayBufferView: data } = await pixelsOf(blob)
      const heights = new Float32Array(TILE_EDGE * TILE_EDGE)
      for (let i = 0; i < heights.length; i++) {
        const offset = i * 4
        const height = data[offset] * 256 + data[offset + 1] + data[offset + 2] / 256 - 32768
        // Water surfaces are traversable at sea level in the pilot.
        heights[i] = Math.max(0, height)
      }
      const [zoom, tileX, tileY] = key.split('/').map(Number)
      return levelTile(heights, zoom, tileX, tileY, TILE_EDGE)
    } catch {
      return null
    }
  }

  addresses(x, y, level) {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    return [tileAddress(ix, iy, level), tileAddress(ix + 1, iy, level), tileAddress(ix, iy + 1, level), tileAddress(ix + 1, iy + 1, level)]
  }

  height(x, y, level, getTile) {
    const [nw, ne, sw, se] = this.addresses(x, y, level)
    const nwTile = getTile(nw.key)
    const neTile = getTile(ne.key)
    const swTile = getTile(sw.key)
    const seTile = getTile(se.key)
    if (!nwTile || !neTile || !swTile || !seTile) return undefined
    const fx = x - Math.floor(x)
    const fy = y - Math.floor(y)
    const north = CesiumMath.lerp(nwTile[nw.index], neTile[ne.index], fx)
    const south = CesiumMath.lerp(swTile[sw.index], seTile[se.index], fx)
    return CesiumMath.lerp(north, south, fy)
  }

  async point(longitude, latitude) {
    if (Math.abs(latitude) >= MAX_MERCATOR_LAT) return 0
    const lat = CesiumMath.toDegrees(latitude), lon = CesiumMath.toDegrees(longitude)
    if (this.places.covers(lat, lon)) {
      await this.places.prepare(lat, lon)
      const surveyed = this.places.ground(lat, lon)
      if (surveyed !== undefined) return surveyed
    }
    const [x, y] = mercatorPixel(longitude, latitude, MAX_SOURCE_LEVEL)
    const addresses = this.addresses(x, y, MAX_SOURCE_LEVEL)
    const tiles = await Promise.all(addresses.map(address => this.load(address, true)))
    const byKey = new Map(addresses.map((address, index) => [address.key, tiles[index]]))
    const height = this.height(x, y, MAX_SOURCE_LEVEL, key => byKey.get(key))
    const front = height !== undefined && await loadFront(frontUrl(frontNear(lat, lon)))
    return front ? front.floor(lat, lon, height) : height
  }

  cachedPoint(longitude, latitude) {
    if (Math.abs(latitude) >= MAX_MERCATOR_LAT) return 0
    const surveyed = this.places.ground(CesiumMath.toDegrees(latitude), CesiumMath.toDegrees(longitude))
    if (surveyed !== undefined) return surveyed
    const [x, y] = mercatorPixel(longitude, latitude, MAX_SOURCE_LEVEL)
    const height = this.height(x, y, MAX_SOURCE_LEVEL, key => this.cache.get(key)?.pixels)
    if (!this.front || height === undefined) return height
    return this.front.floor(CesiumMath.toDegrees(latitude), CesiumMath.toDegrees(longitude), height)
  }

  isSea(lat, lon) {
    const [x, y] = mercatorPixel(CesiumMath.toRadians(lon), CesiumMath.toRadians(lat), MAX_SOURCE_LEVEL)
    return this.height(x, y, MAX_SOURCE_LEVEL, key => this.cache.get(key)?.pixels) === 0
  }

  async samplerForTile(tileX, tileY, zoom) {
    const scale = 2 ** (MAX_SOURCE_LEVEL - zoom) * TILE_EDGE
    const left = tileX * scale - 0.5
    const top = tileY * scale - 0.5
    const addresses = new Map()
    for (const x of [left, left + scale]) {
      for (const y of [top, top + scale]) {
        for (const address of this.addresses(x, y, MAX_SOURCE_LEVEL)) addresses.set(address.key, address)
      }
    }
    const tiles = await Promise.all([...addresses.values()].map(async address => [address.key, await this.load(address, true)]))
    const byKey = new Map(tiles)
    const surveyed = (u, v) => {
      const world = (1 << zoom)
      const lat = CesiumMath.toDegrees(Math.atan(Math.sinh(Math.PI * (1 - 2 * (tileY + v) / world))))
      return this.places.ground(lat, (tileX + u) / world * 360 - 180)
    }
    // Asked tens of thousands of times in one go, so remember the last elevation tile.
    const width = (1 << MAX_SOURCE_LEVEL) * TILE_EDGE
    let lastX, lastY, last
    const pixel = (x, y) => {
      const px = ((x % width) + width) % width, py = Math.max(0, Math.min(y, width - 1))
      const column = Math.floor(px / TILE_EDGE), row = Math.floor(py / TILE_EDGE)
      if (column !== lastX || row !== lastY) {
        last = byKey.get(`${MAX_SOURCE_LEVEL}/${column}/${row}`)
        lastX = column
        lastY = row
      }
      return last?.[(py % TILE_EDGE) * TILE_EDGE + px % TILE_EDGE] ?? NaN
    }
    const mapped = (u, v) => {
      const x = left + u * scale, y = top + v * scale, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
      const north = pixel(ix, iy) * (1 - fx) + pixel(ix + 1, iy) * fx
      const height = north * (1 - fy) + (pixel(ix, iy + 1) * (1 - fx) + pixel(ix + 1, iy + 1) * fx) * fy
      return Number.isNaN(height) ? undefined : height
    }
    const world = 2 ** zoom, latAt = v => CesiumMath.toDegrees(Math.atan(Math.sinh(Math.PI * (1 - 2 * (tileY + v) / world)))), lonAt = u => (tileX + u) / world * 360 - 180
    const front = await loadFront(frontUrl(frontIn({ west: lonAt(0), east: lonAt(1), south: latAt(1), north: latAt(0) })))
    const built = front ? (u, v) => {
      const height = mapped(u, v)
      return height === undefined ? height : front.built(latAt(v), lonAt(u), height)
    } : mapped
    const sample = (u, v) => (this.places.current ? surveyed(u, v) : undefined) ?? built(u, v)
    const fallback = sample(0.5, 0.5)
    // A city built at sea level would stay there, buried under any higher ground. Better to ask again later.
    if (fallback === undefined) throw new Error('The elevation of this tile did not arrive.')
    return (u, v) => sample(u, v) ?? fallback
  }

  mesh(x, y, level) {
    // An immediate, coarse ellipsoid keeps the planet visible while real elevations stream in.
    if (level < 6) return COARSE_MESH
    const rectangle = this.globeTiling.tileXYToRectangle(x, y, level)
    const focused = this.hasFocus && Rectangle.contains(rectangle, this.focus)
    // Reserve slots for the tile under the player when a dense horizon is streaming.
    if (this.activeMeshes >= (focused ? 9 : 6)) return undefined
    return this.loadMesh(rectangle, level, focused)
  }

  prioritize(lat, lon, height) {
    this.hasFocus = height < 2600
    if (this.hasFocus) Cartographic.fromDegrees(lon, lat, 0, this.focus)
  }

  async loadMesh(rectangle, level, focused) {
    const result = new Float32Array(MESH_EDGE * MESH_EDGE)
    if (rectangle.south >= MAX_MERCATOR_LAT || rectangle.north <= -MAX_MERCATOR_LAT) return result

    this.activeMeshes++
    try {
      const center = (rectangle.north + rectangle.south) * 0.5
      // Aim for comparable meters per sample across latitudes and cap polar tile fan-out.
      const correction = Math.round(Math.log2(1 / Math.max(0.078, Math.cos(center))))
      const sourceLevel = Math.max(0, Math.min(MAX_SOURCE_LEVEL, level + 1 - correction))
      const addresses = new Map()
      const points = []
      for (let iy = 0; iy < MESH_EDGE; iy++) {
        const lat = CesiumMath.lerp(rectangle.north, rectangle.south, iy / (MESH_EDGE - 1))
        for (let ix = 0; ix < MESH_EDGE; ix++) {
          const lon = CesiumMath.lerp(rectangle.west, rectangle.east, ix / (MESH_EDGE - 1))
          const [px, py] = mercatorPixel(lon, lat, sourceLevel)
          points.push([px, py, Math.abs(lat) < MAX_MERCATOR_LAT])
          if (Math.abs(lat) >= MAX_MERCATOR_LAT) continue
          for (const address of this.addresses(px, py, sourceLevel)) addresses.set(address.key, address)
        }
      }
      const tiles = await Promise.all([...addresses.values()].map(async address => [address.key, await this.load(address, focused)]))
      // Without its heights the globe keeps stretching the coarser tile above this one.
      if (tiles.some(([, heights]) => !heights)) throw new Error('The elevation of this tile did not arrive.')
      const byKey = new Map(tiles)
      for (let i = 0; i < points.length; i++) {
        const [px, py, covered] = points[i]
        if (covered) result[i] = this.height(px, py, sourceLevel, key => byKey.get(key)) ?? 0
      }
      return result
    } finally {
      this.activeMeshes--
    }
  }

  provider(onTileReady) {
    const provider = new CustomHeightmapTerrainProvider({
      tilingScheme: this.globeTiling,
      width: MESH_EDGE,
      height: MESH_EDGE,
      callback: (x, y, level) => {
        const tile = this.mesh(x, y, level)
        if (tile instanceof Promise) void tile.then(onTileReady, onTileReady)
        return tile
      },
      credit: new Credit(TERRAIN_CREDIT, true),
    })
    provider.getTileDataAvailable = (x, y, level) => level <= MAX_MESH_LEVEL ? undefined : false
    return provider
  }
}

// Heights in metres above the first city, and frames at each, that show the graphics card everything a drop needs.
// Height, frames and how far down to look. A level view also meets the tall and the coarse ground far away, which have shaders of their own.
const REHEARSAL = [[1300, 4, -1.1], [1300, 3, -.12], [620, 3, -1.1], [260, 3, -.3], [40, 3, -.3], [2, 3, -.3], [3200, 2, -.5], [3200, 2, -.12], [9000, 2, -1.1], [9000, 2, -.4]]
const REHEARSAL_STREET = 5
const REHEARSAL_PAUSE = 140
const REHEARSAL_LIMIT = 45000
// Bytes sent with one unseen picture on a phone.
const REHEARSAL_UPLOAD = 6 * 2 ** 20
// How long to wait for the first streets, and for the ground, once the player has pressed Play, in ms.
const HURRY = [5000, 14000]
const OUT_OF_SIGHT = 1e7

const fadeBetween = (low, high, value) => {
  const t = CesiumMath.clamp((value - low) / (high - low), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Cesium's own stars at half the size, a quarter of the memory. */
function smallStars() {
  const side = name => `${import.meta.env.BASE_URL}world/stars/${name}.jpg`
  return new SkyBox({ sources: { positiveX: side('px'), negativeX: side('mx'), positiveY: side('py'), negativeY: side('my'), positiveZ: side('pz'), negativeZ: side('mz') } })
}

export class EarthWorld {
  constructor(container, { creditContainer, onGoogleScenery = () => {} } = {}) {
    this.container = container
    CreditDisplay.cesiumCredit = new Credit('<a href="https://cesium.com/platform/cesiumjs/" target="_blank" rel="noopener">CesiumJS</a>', true)
    if (byTouch) shrinkModelPictures(GltfImageLoader, 1024)
    this.viewer = new Viewer(container, {
      ...(byTouch && { skyBox: smallStars() }),
      animation: false,
      baseLayer: false,
      baseLayerPicker: false,
      creditContainer,
      fullscreenButton: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      navigationHelpButton: false,
      orderIndependentTranslucency: false,
      sceneModePicker: false,
      scene3DOnly: true,
      selectionIndicator: false,
      timeline: false,
      useDefaultRenderLoop: false,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      contextOptions: { webgl: { alpha: false, antialias: false, powerPreference: 'high-performance' } },
    })
    this.scene = this.viewer.scene
    this.daylight = new Daylight(this.scene)
    this.picture = new Picture(this.scene, this.daylight)
    this.picture.stage.enabled = false
    this.sunward = Cartesian3.negate(SUNLIGHT, new Cartesian3())
    this.scene.screenSpaceCameraController.enableInputs = false
    this.scene.globe.enableLighting = false
    // One low sun for everything, always in the same corner of the player's own sky.
    this.scene.light = new DirectionalLight({ direction: new Cartesian3(0, 0, -1) })
    Object.assign(this.scene.shadowMap, { maximumDistance: SHADOW_REACH.at(-1)[1], darkness: .52, fadingEnabled: false, softShadows: true, size: 2048 })
    takeTurns(this.scene.shadowMap)
    this.groundShaders = steadyGlobe(this.scene.globe)
    steadyShadows()
    keepShaders(this.scene.context)
    leanContext(this.scene.context._gl)
    this.uploads = new Uploads()
    // Behind the title screen nobody minds a slow frame.
    this.scene.preUpdate.addEventListener(() => this.uploads.step(this.rehearsing ? byTouch ? REHEARSAL_UPLOAD : Infinity : undefined))
    // The shaders already know which walls face the sun, and only need the cast shadows.
    Object.assign(this.scene.shadowMap._primitiveBias, { normalShading: false, normalOffsetScale: 1.2, depthBias: .00025 })
    this.scene.highDynamicRange = false
    this.scene.globe.depthTestAgainstTerrain = true
    this.scene.globe.showGroundAtmosphere = true
    this.scene.globe.preloadAncestors = true
    this.scene.globe.preloadSiblings = false
    this.scene.globe.showWaterEffect = false
    this.scene.globe.loadingDescendantLimit = 10
    this.scene.globe.baseColor = Color.fromCssColorString('#112a40')
    this.scene.fog.enabled = true
    this.scene.fog.density = 0.00015
    this.scene.sun.show = false
    this.scene.moon.show = false
    this.viewer.useBrowserRecommendedResolution = true
    this.turns = new Turns()
    this.addressAerial = new AddressAerial(this.viewer.imageryLayers, this.turns, this.uploads)
    this.places = new RealPlaces(this.scene, this.addressAerial, this.daylight, this.uploads)
    // The rehearsal has to draw the tiles under the holes too, for their shader.
    this.groundShaders.cleared = () => this.rehearsing ? [] : this.places.cleared
    this.terrainTiles = new TerrariumTiles(this.places)
    this.google = new GoogleScenery(this.scene, container, onGoogleScenery)
    this.googleDisplayed = false
    this.nextCollisionHeight = 0
    // From the start: new terrain throws away every tile and picture of the globe, and at the first drop that was a long frame.
    this.viewer.terrainProvider = this.terrainTiles.provider(() => this.scene.requestRender())
    this.buildings = new CityBuildings(this.scene, (x, y, level) => this.terrainTiles.samplerForTile(x, y, level), this.addressAerial, this.daylight, this.turns, this.uploads)
    this.places.streets = this.buildings.layer
    this.riverfront = new RiverfrontScene(this.scene, { photos: this.addressAerial, daylight: this.daylight, sun: this.buildings.layer.sun, garage: this.buildings.layer.garage, onFront: front => { this.terrainTiles.front = front } })
    this.addressAerial.yards.onHomes = homes => this.buildings.setYards(homes)
    this.laser = new LaserSurvey({ turns: this.turns, onSurveys: (tile, surveys) => this.buildings.refine(tile, { surveys }), onGrid: grid => this.places.measure(grid) })
    this.photographs = new PhotoDistricts(this.scene, regions => this.buildings.setPhotoCoverage(regions))
    this.terrainDetail = createGroundDetail()
    this.chaseCamera = new ChaseCamera()
    this.bodyHeading = new BodyHeading()
    this.framing = new FramingHandoff()
    this.cameraGrip = 13
    this.neutralFov = this.scene.camera.frustum.fov
    this.setQuality(byTouch ? 'phone' : 'balanced')
    this.groundQuery = new Cartographic()
    this.cameraGroundQuery = new Cartographic()
    this.cameraEyeCarto = new Cartographic()
    this.photoGroundQuery = new Cartographic()
    this.photoGroundSample = null
    this.nextPhotoGroundSample = 0
    this.eye = new Cartesian3()
    this.origin = new Cartesian3()
    this.direction = new Cartesian3()
    this.up = new Cartesian3()
    this.right = new Cartesian3()
    this.localDirection = new Cartesian3()
    this.localUp = new Cartesian3()
    this.offset = new Cartesian3()
    this.rolledUp = new Cartesian3()
    this.cameraPivot = new Cartesian3()
    this.cameraRange = null
    this.terrainClearance = 0
    this.cameraGroundSample = null
    this.cameraHeading = null
    this.cameraPitch = null
    this.cameraViewPosition = new Cartesian3()
    this.inverseFrame = new Matrix4()
    this.pilotView = { position: [0, 0, 0], direction: [0, 0, -1], up: [0, 1, 0], fov: 45, obscured: false }
    this.worldView = { lat: 0, lon: 0, altitude: 0, surfaceOffset: 0, bodyHeading: 0, position: [0, 0, 0], direction: [0, 0, -1], up: [0, 1, 0], fov: 45 }
    this.frame = new Matrix4()

    RequestScheduler.requestsByServer['tiles.maps.eox.at:443'] = 6
    RequestScheduler.requestsByServer['basemap.nationalmap.gov:443'] = 4
    this.viewer.imageryLayers.addImageryProvider(new SingleTileImageryProvider({
      url: `${import.meta.env.BASE_URL}world/blue-marble${byTouch ? '-small' : ''}.jpg`,
      tileWidth: byTouch ? 2048 : 4096,
      tileHeight: byTouch ? 1024 : 2048,
      credit: new Credit(NASA_CREDIT, true),
    }))
    const satellite = new UrlTemplateImageryProvider({
      url: SATELLITE_URL,
      tilingScheme: new GeographicTilingScheme(),
      maximumLevel: 14,
      credit: new Credit(SATELLITE_CREDIT, true),
    })
    // Keep the sharper bundled Blue Marble until the first useful live imagery arrives.
    omitCoarseImagery(satellite, 3)
    this.satelliteLayer = new ImageryLayer(satellite, { show: false, ...SATELLITE_TONE })
    this.viewer.imageryLayers.add(this.satelliteLayer)

    const aerial = new UrlTemplateImageryProvider({
      url: USGS_URL,
      tilingScheme: new WebMercatorTilingScheme(),
      rectangle: Rectangle.fromDegrees(-125, 24, -65, 50),
      maximumLevel: 16,
      credit: new Credit(USGS_CREDIT, true),
    })
    // Ignore the service's coarser global imagery so it cannot replace the sharper Sentinel basemap.
    omitCoarseImagery(aerial, 14)
    this.aerialLayer = new ImageryLayer(aerial, { show: false })
    this.viewer.imageryLayers.add(this.aerialLayer)
    this.yorkAerial = new YorkAerial(this.viewer.imageryLayers)
    this.chicagoAerial = createChicagoAerial(this.viewer.imageryLayers)
    this.chicagoLandmark = createChicagoLandmark(this.scene)
    this.realmId = null
    this.babylonGround = BABYLON.base
    this.rhodesGround = RHODES.base
    this.gizaGround = GIZA.base
    this.pharosGround = PHAROS.base
    this.olympiaGround = OLYMPIA.base
    this.mausoleumGround = MAUSOLEUM.base
    this.artemisGround = ARTEMIS.base
    this.wonderTime = 0
    detectSoftwareGl(this.scene.context._gl)
    this.groundRush = 0
  }

  render() {
    if (this.realm) {
      this.google.setHidden(true)
      this.realm.render()
      return
    }
    this.google.setHidden(false)
    const google = this.google.active
    if (google !== this.googleDisplayed) {
      this.googleDisplayed = google
      this.scene.globe.show = !google
      this.buildings.setRendering(!google)
      if (google) this.buildings.wantGround()
      if (google) this.photographs.clear()
      if (this.targetPlace) this.setTarget(this.targetPlace)
      this.scene.requestRender()
    }
    if (this.google.isMaps3D) return
    this.viewer.resize()
    // Cesium asks for hard square pixels, which shows whenever the picture is drawn a little smaller.
    if (this.scene.canvas.style.imageRendering !== 'auto') this.scene.canvas.style.imageRendering = 'auto'
    this.viewer.render()
  }

  setQuality(value) {
    if (this.quality === value) return
    this.quality = value
    this.realm?.setQuality(this.realmQuality)
    const quality = QUALITY[value] ?? QUALITY.balanced
    this.balanceResolution = value === 'balanced' || value === 'phone'
    const steps = value === 'phone' ? PHONE_STEPS : undefined
    if (!this.ladder || steps && this.ladder.steps !== steps) this.ladder = new PictureLadder(window.devicePixelRatio, steps)
    this.ladder.restart()
    this.applyPicture()
    this.scene.globe.maximumScreenSpaceError = quality.error
    this.scene.globe.tileCacheSize = quality.cache
    this.scene.globe.showGroundAtmosphere = value !== 'low'
    const detail = value === 'low' ? undefined : this.terrainDetail
    if (this.scene.globe.material !== detail) this.scene.globe.material = detail
    this.terrainDetail.uniforms.grainStrength = value === 'high' ? .85 : .66
    this.scene.postProcessStages.fxaa.enabled = value !== 'low'
    this.buildings.setQuality(value)
    // The tiles start afresh, so their roofs have to be measured again.
    this.laser?.asked?.clear()
    this.photographs.setQuality(value)
    this.places.setQuality(value)
    this.google.setQuality(value)
    this.addressAerial?.setQuality(value)
    this.scene.requestRender()
  }

  /** The wonders have a plain version of everything, and that is the one for a phone. */
  get realmQuality() {
    return this.quality === 'phone' ? 'low' : this.quality
  }

  tuneResolution(dt, height) {
    if (this.balanceResolution && this.ladder.frame(dt, height < 300)) this.applyPicture()
  }

  /** What the frame rate line in main.js tells about the picture. */
  get pictureState() {
    const { width, height } = this.scene.canvas
    return { quality: this.quality, width, height, ...this.balanceResolution && { step: this.ladder.step, steps: this.ladder.highest } }
  }

  applyPicture() {
    const step = this.balanceResolution ? this.ladder.current
      : this.quality === 'high' ? { ...FINEST, scale: Math.min(1.5, Math.max(1, window.devicePixelRatio || 1)) }
        : { ...PLAINEST, scale: QUALITY.low.resolution }
    this.viewer.resolutionScale = step.scale
    this.scene.msaaSamples = step.samples
    this.rich = step.rich
    this.daylight.softness = step.soft
    this.daylight.surfaces.sharpen(step.sharp)
    this.daylight.grass = step.grass
    if (this.scene.shadowMap.size !== step.shadow) this.scene.shadowMap.size = step.shadow
  }

  orbit(elapsed) {
    this.picture.stage.enabled = false
    const clientWidth = this.container.clientWidth || this.scene.canvas.clientWidth
    const clientHeight = this.container.clientHeight || this.scene.canvas.clientHeight
    const aspect = clientWidth / Math.max(1, clientHeight)
    const wide = aspect >= 1.18
    const longitude = -102 + Math.sin(elapsed * 0.065) * 13 + elapsed * 0.08
    const latitude = 24 + Math.sin(elapsed * 0.09) * 2
    const altitude = wide ? 12_800_000 : 18_200_000 / Math.max(1, aspect)
    if (this.google.isMaps3D) {
      this.google.syncOrbit({ lat: latitude, lng: longitude - (wide ? 14 : 0), range: altitude, fov: 45 })
      this.render()
      return
    }
    Cartesian3.fromDegrees(longitude, latitude, altitude, Ellipsoid.WGS84, this.eye)
    Cartesian3.normalize(Cartesian3.negate(this.eye, this.direction), this.direction)
    Cartesian3.normalize(Cartesian3.cross(this.direction, Cartesian3.UNIT_Z, this.right), this.right)
    Cartesian3.cross(this.right, this.direction, this.up)
    Cartesian3.multiplyByScalar(this.right, wide ? -0.25 : -0.02, this.offset)
    Cartesian3.add(this.direction, this.offset, this.direction)
    Cartesian3.multiplyByScalar(this.up, wide ? -0.01 : -0.18, this.offset)
    Cartesian3.normalize(Cartesian3.add(this.direction, this.offset, this.direction), this.direction)
    this.scene.camera.setView({ destination: this.eye, orientation: { direction: this.direction, up: this.up } })
    this.render()
  }

  resetFollowCamera() {
    this.cameraGrip = 13
    this.chaseCamera.reset()
    this.bodyHeading.reset()
    this.framing.reset()
    this.cameraRange = null
    this.cameraHeading = null
    this.cameraPitch = null
  }

  getGround(lat, lon) {
    if (this.realm) {
      if (this.realmId === 'rhodes') return RHODES.base
      if (this.realmId === 'giza') return GIZA.base
      if (this.realmId === 'pharos') return PHAROS.base
      if (this.realmId === 'olympia') return OLYMPIA.base
      if (this.realmId === 'mausoleum') return MAUSOLEUM.base
      if (this.realmId === 'artemis') return ARTEMIS.base
      return BABYLON.base
    }
    const photo = this.photographs.realityMeshVisible && this.photoGroundSample
    if (photo && Math.abs(lat - photo.lat) < .00003 && Math.abs(lon - photo.lon) < .00006) return photo.height
    Cartographic.fromDegrees(lon, lat, 0, this.groundQuery)
    const exact = this.terrainTiles.cachedPoint(this.groundQuery.longitude, this.groundQuery.latitude)
    if (Number.isFinite(exact)) return exact
    if (this.google.active) return undefined
    const rendered = this.scene.globe.getHeight(this.groundQuery)
    // Coarse terrain triangles sit inside the ellipsoid before higher levels load.
    return Number.isFinite(rendered) ? Math.max(0, rendered) : undefined
  }

  /** Terrain height from real elevation data, or undefined while it is still loading. */
  measuredGround(lat, lon) {
    return this.terrainTiles.cachedPoint(CesiumMath.toRadians(lon), CesiumMath.toRadians(lat))
  }

  async sampleGround(lat, lon) {
    const height = await this.terrainTiles.point(CesiumMath.toRadians(lon), CesiumMath.toRadians(lat))
    return Number.isFinite(height) ? height : this.getGround(lat, lon) ?? 0
  }

  async prepareDrop(lat, lon) {
    this.terrainTiles.prioritize(lat, lon, 0)
    this.buildings.update(lat, lon, 0)
    this.riverfront.prepare(lat, lon)
    if (!this.google.active) {
      void this.places.prepare(lat, lon)
      this.photographs.prepare(lat, lon)
    }
    const [ground] = await Promise.all([this.sampleGround(lat, lon), this.google.active ? undefined : this.addressAerial.prepare(lat, lon)])
    return ground
  }

  get photoDistrict() {
    if (this.realm) {
      if (this.realmId === 'rhodes') return 'Ancient Wonder · Colossus of Rhodes'
      if (this.realmId === 'giza') return 'Ancient Wonder · Great Pyramid of Giza'
      if (this.realmId === 'pharos') return 'Ancient Wonder · Lighthouse of Alexandria'
      if (this.realmId === 'olympia') return 'Ancient Wonder · Statue of Zeus at Olympia'
      if (this.realmId === 'mausoleum') return 'Ancient Wonder · Mausoleum at Halicarnassus'
      if (this.realmId === 'artemis') return 'Ancient Wonder · Temple of Artemis at Ephesus'
      return 'Ancient Wonder · Hanging Gardens'
    }
    if (this.terrainClearance > 2) return 'Resolving local terrain'
    if (this.google.active) return 'Google Maps · Photorealistic 3D'
    return this.places.label || this.photographs.label || this.addressAerial.label || this.aerialLabel || 'Open scenery · modeled buildings'
  }

  // from: height of whoever is asking. Inside the lighthouse, the temples, the tomb and the hanging gardens it picks the floor below them, not the roof above.
  getBuildingRoof(lat, lon, from) {
    if (this.realm) {
      if (this.realmId === 'pharos') {
        const { x, z } = pharosLocal({ lat, lon, altitude: PHAROS.base })
        return PHAROS.base + pharosFloor(x, z, from === undefined ? undefined : from - PHAROS.base)
      }
      if (this.realmId === 'olympia') {
        const { x, z } = olympiaLocal({ lat, lon, altitude: OLYMPIA.base })
        return OLYMPIA.base + olympiaFloor(x, z, from === undefined ? undefined : from - OLYMPIA.base)
      }
      if (this.realmId === 'mausoleum') {
        const { x, z } = mausoleumLocal({ lat, lon, altitude: MAUSOLEUM.base })
        return MAUSOLEUM.base + mausoleumFloor(x, z, from === undefined ? undefined : from - MAUSOLEUM.base)
      }
      if (this.realmId === 'artemis') {
        const { x, z } = artemisLocal({ lat, lon, altitude: ARTEMIS.base })
        return ARTEMIS.base + artemisFloor(x, z, from === undefined ? undefined : from - ARTEMIS.base)
      }
      if (this.realmId === 'rhodes') {
        const { x, z } = rhodesLocal({ lat, lon, altitude: RHODES.base })
        return RHODES.base + harborFloor(x, z, from === undefined ? undefined : from - RHODES.base)
      }
      if (this.realmId === 'giza') {
        const { x, z } = gizaLocal({ lat, lon, altitude: GIZA.base })
        return GIZA.base + gizaFloor(x, z, from === undefined ? undefined : from - GIZA.base)
      }
      const { x, z } = babylonLocal({ lat, lon, altitude: BABYLON.base })
      return BABYLON.base + gardenFloor(x, z, from === undefined ? undefined : from - BABYLON.base)
    }
    const roof = this.buildings.getRoof(lat, lon, from), deck = this.riverfront.deck(lat, lon, from)
    return deck === undefined ? roof : Math.max(roof ?? -Infinity, deck)
  }

  /** Height of the water's surface at a point, or undefined over land, decks and quays. */
  waterLevel(lat, lon, from = Infinity) {
    if (this.realmId === 'pharos') {
      const { x, z } = pharosLocal({ lat, lon, altitude: PHAROS.base })
      if (pharosTerrain(x, z) > -.35 || pharosFloor(x, z, from - PHAROS.base) > .05) return undefined
      return PHAROS.base + swellHeight(x, z, this.wonderTime)
    }
    if (this.realmId === 'olympia') {
      const { x, z } = olympiaLocal({ lat, lon, altitude: OLYMPIA.base })
      return olympiaWater(x, z) ? OLYMPIA.base + RIVER_LEVEL : undefined
    }
    if (this.realmId === 'mausoleum') {
      const { x, z } = mausoleumLocal({ lat, lon, altitude: MAUSOLEUM.base })
      if (!mausoleumWater(x, z) || mausoleumFloor(x, z, from - MAUSOLEUM.base) > .05) return undefined
      return MAUSOLEUM.base + swellHeight(x, z, this.wonderTime) * mausoleumSwell(x, z)
    }
    if (this.realmId === 'artemis') {
      const { x, z } = artemisLocal({ lat, lon, altitude: ARTEMIS.base })
      return artemisWater(x, z) && artemisFloor(x, z, from - ARTEMIS.base) <= WATER ? ARTEMIS.base + WATER : undefined
    }
    if (this.realmId === 'rhodes') {
      const { x, z } = rhodesLocal({ lat, lon, altitude: RHODES.base })
      if (islandHeight(x, z) > -.35 || harborFloor(x, z, from - RHODES.base) > .05) return undefined
      return RHODES.base + rhodesWaves(x, z, this.wonderTime)
    }
    if (this.realmId === 'giza') {
      const { x, z } = gizaLocal({ lat, lon, altitude: GIZA.base })
      return x > 350 && x < 800 && gizaFloor(x, z) < NILE_LEVEL ? GIZA.base + NILE_LEVEL : undefined
    }
    if (this.realm) {
      const { x, z } = babylonLocal({ lat, lon, altitude: BABYLON.base })
      const level = gardenWater(x, z, from - BABYLON.base)
      return level === undefined ? undefined : BABYLON.base + level
    }
    const ground = this.getGround(lat, lon)
    if (!Number.isFinite(ground)) return undefined
    const mapped = this.riverfront.isWater(lat, lon) ?? this.buildings.isWater(lat, lon)
    // Away from the street map, only the open sea is certain: its floor is stored at zero.
    if (!(mapped ?? this.terrainTiles.isSea(lat, lon))) return undefined
    return this.getBuildingRoof(lat, lon, from) > ground + .5 ? undefined : ground
  }

  traceBuildings(from, to) {
    if (this.realm) {
      if (this.realmId === 'rhodes') return traceHarbor(from, to)
      if (this.realmId === 'giza') return traceGiza(from, to)
      if (this.realmId === 'pharos') return tracePharos(from, to)
      if (this.realmId === 'olympia') return traceOlympia(from, to)
      if (this.realmId === 'mausoleum') return traceMausoleum(from, to)
      if (this.realmId === 'artemis') return traceArtemis(from, to)
      return traceGarden(from, to)
    }
    const wall = this.buildings.trace(from, to), bank = this.riverfront.trace(from, to)
    return bank && !(wall?.fraction <= bank.fraction) ? bank : wall
  }

  resolveBuildingInterior(position) {
    if (this.realm) {
      if (this.realmId === 'rhodes') return resolveHarbor(position)
      if (this.realmId === 'giza') return resolveGiza(position)
      if (this.realmId === 'pharos') return resolvePharos(position)
      if (this.realmId === 'olympia') return resolveOlympia(position)
      if (this.realmId === 'mausoleum') return resolveMausoleum(position)
      if (this.realmId === 'artemis') return resolveArtemis(position)
      return resolveGarden(position)
    }
    return this.buildings.resolveInterior(position)
  }

  getSuburbTiles() {
    return this.realm ? [] : this.buildings.getReadyTiles()
  }

  get babylonGateAltitude() { return this.babylonGround + BABYLON.gateHeight }
  get rhodesGateAltitude() { return this.rhodesGround + RHODES.gateHeight }
  get gizaGateAltitude() { return this.gizaGround + GIZA.gateHeight }
  get pharosGateAltitude() { return this.pharosGround + PHAROS.gateHeight }
  get olympiaGateAltitude() { return this.olympiaGround + OLYMPIA.gateHeight }
  get mausoleumGateAltitude() { return this.mausoleumGround + MAUSOLEUM.gateHeight }
  get artemisGateAltitude() { return this.artemisGround + ARTEMIS.gateHeight }

  nearBabylon({ lat, lon }) {
    return Math.abs(lat - BABYLON.lat) < .045 && Math.abs(lon - BABYLON.lon) < .054
  }

  nearRhodes({ lat, lon }) {
    return Math.abs(lat - RHODES.lat) < .045 && Math.abs(lon - RHODES.lon) < .054
  }

  nearGiza({ lat, lon }) {
    return Math.abs(lat - GIZA.lat) < .045 && Math.abs(lon - GIZA.lon) < .054
  }

  nearPharos({ lat, lon }) {
    return Math.abs(lat - PHAROS.lat) < .045 && Math.abs(lon - PHAROS.lon) < .054
  }

  nearOlympia({ lat, lon }) {
    return Math.abs(lat - OLYMPIA.lat) < .045 && Math.abs(lon - OLYMPIA.lon) < .054
  }

  nearMausoleum({ lat, lon }) {
    return Math.abs(lat - MAUSOLEUM.lat) < .045 && Math.abs(lon - MAUSOLEUM.lon) < .054
  }

  nearArtemis({ lat, lon }) {
    return Math.abs(lat - ARTEMIS.lat) < .045 && Math.abs(lon - ARTEMIS.lon) < .054
  }

  nearWonder(flight) {
    if (this.nearBabylon(flight)) return 'babylon'
    if (this.nearRhodes(flight)) return 'rhodes'
    if (this.nearGiza(flight)) return 'giza'
    if (this.nearPharos(flight)) return 'pharos'
    if (this.nearOlympia(flight)) return 'olympia'
    if (this.nearMausoleum(flight)) return 'mausoleum'
    if (this.nearArtemis(flight)) return 'artemis'
    return null
  }

  getWonderPortalAltitudes(flight) {
    return {
      babylon: this.nearBabylon(flight) ? this.babylonGateAltitude : null,
      rhodes: this.nearRhodes(flight) ? this.rhodesGateAltitude : null,
      giza: this.nearGiza(flight) ? this.gizaGateAltitude : null,
      pharos: this.nearPharos(flight) ? this.pharosGateAltitude : null,
      olympia: this.nearOlympia(flight) ? this.olympiaGateAltitude : null,
      mausoleum: this.nearMausoleum(flight) ? this.mausoleumGateAltitude : null,
      artemis: this.nearArtemis(flight) ? this.artemisGateAltitude : null,
    }
  }

  async prepareBabylon() {
    const height = await this.sampleGround(BABYLON.lat, BABYLON.lon)
    if (height > 0 && height < 120) this.babylonGround = height
  }

  babylonDrop() {
    return { ...babylonApproach(this.babylonGateAltitude), ground: this.babylonGround, heading: 0 }
  }

  /**
   * A wonder is far too much for one frame. It is built bit by bit while the player flies near it,
   * or in the moment after they have picked it.
   */
  approachWonder(flight) {
    if (this.hurrying || performance.now() < (this.nextWonderEntry ?? 0) + 2000) return
    const near = this.nearWonder(flight)
    // A phone has no memory to spare for a wonder beside the Earth, and a fall needs every frame.
    const key = near && this.quality !== 'phone' && flight.mode !== 'drop' ? near : this.coming?.key === near ? near : null
    if (key && key === this.troubled) return
    try {
      this.prepareRealm(key)
      this.coming?.realm.advance()
    } catch (error) {
      console.warn(`The ${key} wonder could not be prepared.`, error)
      this.coming = undefined
      this.troubled = key
    }
  }

  prepareRealm(key) {
    const { coming } = this
    if (coming && (coming.key !== key || coming.quality !== this.realmQuality)) this.dropRealm()
    if (!key || this.coming) return
    const realm = new REALMS[key](this.container, this.realmQuality, true)
    realm.arrival = ARRIVALS[key]
    this.coming = { key, realm, quality: this.realmQuality }
  }

  dropRealm() {
    this.coming?.realm.discard()
    this.coming = undefined
  }

  /** Get a wonder ready while the Earth goes on being drawn. `wanted` says whether anyone still waits. */
  async readyWonder(id, wanted = () => true) {
    const key = wonderKey(id), until = performance.now() + LONGEST_WONDER
    this.hurrying = true
    try {
      this.prepareRealm(key)
      const { realm } = this.coming
      let done = false
      while (!done && wanted() && performance.now() < until) {
        const enough = performance.now() + 12
        do done = realm.advance()
        while (!done && !realm.waiting && performance.now() < enough)
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
    } catch (error) {
      console.warn(`The ${key} wonder could not be prepared.`, error)
      this.coming = undefined
    } finally {
      this.hurrying = false
    }
  }

  /** The wonder that was prepared, or a new one, now in view. */
  takeRealm(key) {
    this.prepareRealm(key)
    const { realm } = this.coming
    this.coming = undefined
    realm.open()
    return realm
  }

  enterWonderDirect(id, flight) {
    const key = wonderKey(id)
    if (this.realm) this.leaveWonder()
    try {
      this.realm = this.takeRealm(key)
    } catch (error) {
      console.warn(`The ${key} wonder renderer could not start.`, error)
      return { action: 'unavailable', wonder: key }
    }
    this.realmId = key
    this.wonderTime = 0
    this.hideGlobe(key)
    if (key === 'rhodes') {
      const position = rhodesPosition({ x: 0, y: 38, z: -128 })
      flight.heading = Math.PI
      flight.recover({ ...position, ground: RHODES.base })
      flight.pitch = flight.steeringPitch = -0.14
    } else if (key === 'giza') {
      const position = gizaPosition({ x: 355, y: 52, z: 24 })
      flight.heading = -Math.PI / 2
      flight.recover({ ...position, ground: GIZA.base })
      flight.pitch = flight.steeringPitch = -0.10
    } else if (key === 'pharos') {
      flight.heading = PHAROS_ENTRY.heading
      flight.recover({ ...pharosPosition(PHAROS_ENTRY), ground: PHAROS.base })
      flight.pitch = flight.steeringPitch = 0.02
    } else if (key === 'olympia') {
      flight.heading = OLYMPIA_ENTRY.heading
      flight.recover({ ...olympiaPosition(OLYMPIA_ENTRY), ground: OLYMPIA.base })
      flight.pitch = flight.steeringPitch = -0.08
    } else if (key === 'mausoleum') {
      flight.heading = MAUSOLEUM_ENTRY.heading
      flight.recover({ ...mausoleumPosition(MAUSOLEUM_ENTRY), ground: MAUSOLEUM.base })
      flight.pitch = flight.steeringPitch = -0.06
    } else if (key === 'artemis') {
      flight.heading = ARTEMIS_ENTRY.heading
      flight.recover({ ...artemisPosition(ARTEMIS_ENTRY), ground: ARTEMIS.base })
      flight.pitch = flight.steeringPitch = -0.02
    } else {
      const position = babylonPosition({ x: 0, y: 40, z: 124 })
      flight.heading = 0
      flight.recover({ ...position, ground: BABYLON.base })
      flight.pitch = flight.steeringPitch = -0.22
    }
    this.resetFollowCamera()
    this.terrainClearance = 0
    this.cameraGroundSample = null
    return { action: 'entered', wonder: key }
  }

  /** Only the ground the player comes back to stays in memory behind a wonder. */
  hideGlobe(key) {
    const { lat, lon } = { rhodes: RHODES, giza: GIZA, pharos: PHAROS, olympia: OLYMPIA, mausoleum: MAUSOLEUM, artemis: ARTEMIS, babylon: BABYLON }[key]
    this.google.setHidden(true)
    this.places.keepOnly(lat, lon)
    this.buildings.keepOnly(lat, lon)
    document.body.dataset.wonder = key
  }

  enterBabylonDirect(flight) {
    return this.enterWonderDirect('babylon', flight)
  }

  advanceWonder(previous, flight) {
    if (!previous) return undefined
    if (this.realm) {
      if (this.realmId === 'rhodes') {
        const from = rhodesLocal(previous)
        const to = rhodesLocal(flight)
        const far = Math.hypot(to.x, to.z) > 1050 || to.y > 750
        if (!far && !crossGate(from, to, RHODES_RETURN_GATE, -1)) return undefined
        this.leaveWonder(flight, { side: far && Math.cos(flight.travelHeading) < 0 ? -1 : 1 })
        return { action: 'left', wonder: 'rhodes' }
      }
      if (this.realmId === 'giza') {
        const from = gizaLocal(previous)
        const to = gizaLocal(flight)
        const far = Math.hypot(to.x, to.z) > 1250 || to.y > 820
        if (!far && !crossGizaReturnGate(from, to)) return undefined
        this.leaveWonder(flight, { side: far && Math.sin(flight.travelHeading) < 0 ? -1 : 1 })
        return { action: 'left', wonder: 'giza' }
      }
      if (this.realmId === 'pharos') {
        const from = pharosLocal(previous)
        const to = pharosLocal(flight)
        const far = Math.hypot(to.x, to.z - 250) > 1350 || to.y > 820
        if (!far && !crossPharosReturnGate(from, to)) return undefined
        this.leaveWonder(flight, { side: far && Math.cos(flight.travelHeading) < 0 ? -1 : 1 })
        return { action: 'left', wonder: 'pharos' }
      }
      if (this.realmId === 'olympia') {
        const from = olympiaLocal(previous)
        const to = olympiaLocal(flight)
        const far = Math.hypot(to.x, to.z) > 1150 || to.y > 780
        if (!far && !crossOlympiaReturnGate(from, to)) return undefined
        this.leaveWonder(flight, { side: far && Math.cos(flight.travelHeading) < 0 ? -1 : 1 })
        return { action: 'left', wonder: 'olympia' }
      }
      if (this.realmId === 'mausoleum') {
        const from = mausoleumLocal(previous)
        const to = mausoleumLocal(flight)
        const far = Math.hypot(to.x, to.z - 200) > 1250 || to.y > 800
        if (!far && !crossMausoleumReturnGate(from, to)) return undefined
        this.leaveWonder(flight, { side: far && Math.cos(flight.travelHeading) < 0 ? -1 : 1 })
        return { action: 'left', wonder: 'mausoleum' }
      }
      if (this.realmId === 'artemis') {
        const from = artemisLocal(previous)
        const to = artemisLocal(flight)
        const far = Math.hypot(to.x, to.z) > 1150 || to.y > 780
        if (!far && !crossArtemisReturnGate(from, to)) return undefined
        this.leaveWonder(flight, { side: far && Math.cos(flight.travelHeading) < 0 ? -1 : 1 })
        return { action: 'left', wonder: 'artemis' }
      }
      const from = babylonLocal(previous)
      const to = babylonLocal(flight)
      const far = Math.hypot(to.x, to.z) > 950 || to.y > 720
      if (!far && !crossGate(from, to, RETURN_GATE, 1)) return undefined
      this.leaveWonder(flight, { side: far && Math.cos(flight.travelHeading) > 0 ? -1 : 1 })
      return { action: 'left', wonder: 'babylon' }
    }
    if (this.nextWonderEntry > performance.now()) return undefined

    if (this.nearBabylon(flight)) {
      const from = babylonLocal(previous)
      const to = babylonLocal(flight)
      const skyGate = {
        x: 0, y: this.babylonGateAltitude - BABYLON.base, z: 0,
        radiusX: BABYLON.radiusX, radiusY: BABYLON.radiusY, tilt: BABYLON.tilt,
      }
      const lowGate = {
        x: 0, y: this.babylonGround + 26 - BABYLON.base, z: 0,
        radiusX: 28, radiusY: 24, tilt: 0,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGate(from, to, lowGate)
      if (hit) {
        try {
          this.realm = this.takeRealm('babylon')
        } catch (error) {
          console.warn('The Hanging Gardens renderer could not start.', error)
          return { action: 'unavailable', wonder: 'babylon' }
        }
        this.realmId = 'babylon'
        this.wonderTime = 0
        this.hideGlobe('babylon')
        const destination = { x: hit.x * .72, z: 111, y: Math.max(24, Math.min(82, 54 + hit.rise * .45)) }
        this.moveAcrossWonder('babylon', flight, destination, BABYLON.base, hit.fromSouth ? 0 : Math.PI)
        return { action: 'entered', wonder: 'babylon' }
      }
    }

    if (this.nearRhodes(flight)) {
      const from = rhodesLocal(previous)
      const to = rhodesLocal(flight)
      const skyGate = {
        x: 0, y: this.rhodesGateAltitude - RHODES.base, z: 0,
        radiusX: RHODES.radiusX, radiusY: RHODES.radiusY, tilt: RHODES.tilt,
      }
      const lowGate = {
        x: 0, y: this.rhodesGround + RHODES.lowGateHeight - RHODES.base, z: 0,
        radiusX: RHODES.lowRadiusX, radiusY: RHODES.lowRadiusY, tilt: 0,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGate(from, to, lowGate)
      if (hit) {
        try {
          this.realm = this.takeRealm('rhodes')
        } catch (error) {
          console.warn('The Colossus of Rhodes renderer could not start.', error)
          return { action: 'unavailable', wonder: 'rhodes' }
        }
        this.realmId = 'rhodes'
        this.wonderTime = 0
        this.hideGlobe('rhodes')
        const destination = { x: hit.x * .68, z: -124, y: Math.max(26, Math.min(82, 46 + hit.rise * .45)) }
        this.moveAcrossWonder('rhodes', flight, destination, RHODES.base, hit.fromSouth ? Math.PI : 0)
        return { action: 'entered', wonder: 'rhodes' }
      }
    }

    if (this.nearGiza(flight)) {
      const from = gizaLocal(previous)
      const to = gizaLocal(flight)
      const skyGate = {
        x: 0, y: this.gizaGateAltitude - GIZA.base, z: 0,
        radiusX: GIZA.radiusX, radiusY: GIZA.radiusY, tilt: GIZA.tilt,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGizaLowGate(from, to, this.gizaGround + GIZA.lowGateHeight - GIZA.base)
      if (hit) {
        try {
          this.realm = this.takeRealm('giza')
        } catch (error) {
          console.warn('The Great Pyramid of Giza renderer could not start.', error)
          return { action: 'unavailable', wonder: 'giza' }
        }
        this.realmId = 'giza'
        this.wonderTime = 0
        this.hideGlobe('giza')
        const destination = { x: 350, z: Math.max(-60, Math.min(60, hit.x * .6)), y: Math.max(32, Math.min(96, 56 + hit.rise * .45)) }
        flight.heading = -Math.PI / 2
        flight.steeringHeading = -Math.PI / 2
        flight.travelHeading = -Math.PI / 2
        this.moveAcrossWonder('giza', flight, destination, GIZA.base, 0)
        return { action: 'entered', wonder: 'giza' }
      }
    }

    if (this.nearPharos(flight)) {
      const from = pharosLocal(previous)
      const to = pharosLocal(flight)
      const skyGate = {
        x: 0, y: this.pharosGateAltitude - PHAROS.base, z: 0,
        radiusX: PHAROS.radiusX, radiusY: PHAROS.radiusY, tilt: PHAROS.tilt,
      }
      const lowGate = {
        x: 0, y: this.pharosGround + PHAROS.lowGateHeight - PHAROS.base, z: 0,
        radiusX: PHAROS.lowRadiusX, radiusY: PHAROS.lowRadiusY, tilt: 0,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGate(from, to, lowGate)
      if (hit) {
        try {
          this.realm = this.takeRealm('pharos')
        } catch (error) {
          console.warn('The Lighthouse of Alexandria renderer could not start.', error)
          return { action: 'unavailable', wonder: 'pharos' }
        }
        this.realmId = 'pharos'
        this.wonderTime = 0
        this.hideGlobe('pharos')
        const across = Math.max(-26, Math.min(26, hit.x * .6))
        const destination = {
          x: PHAROS_ENTRY.x - Math.cos(PHAROS_ENTRY.heading) * across,
          z: PHAROS_ENTRY.z - Math.sin(PHAROS_ENTRY.heading) * across,
          y: Math.max(30, Math.min(88, PHAROS_ENTRY.y + hit.rise * .45)),
        }
        flight.heading = flight.steeringHeading = flight.travelHeading = PHAROS_ENTRY.heading
        this.moveAcrossWonder('pharos', flight, destination, PHAROS.base)
        return { action: 'entered', wonder: 'pharos' }
      }
    }

    if (this.nearOlympia(flight)) {
      const from = olympiaLocal(previous)
      const to = olympiaLocal(flight)
      const skyGate = {
        x: 0, y: this.olympiaGateAltitude - OLYMPIA.base, z: 0,
        radiusX: OLYMPIA.radiusX, radiusY: OLYMPIA.radiusY, tilt: OLYMPIA.tilt,
      }
      const lowGate = {
        x: 0, y: this.olympiaGround + OLYMPIA.lowGateHeight - OLYMPIA.base, z: 0,
        radiusX: OLYMPIA.lowRadiusX, radiusY: OLYMPIA.lowRadiusY, tilt: 0,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGate(from, to, lowGate)
      if (hit) {
        try {
          this.realm = this.takeRealm('olympia')
        } catch (error) {
          console.warn('The Statue of Zeus renderer could not start.', error)
          return { action: 'unavailable', wonder: 'olympia' }
        }
        this.realmId = 'olympia'
        this.wonderTime = 0
        this.hideGlobe('olympia')
        const across = Math.max(-26, Math.min(26, hit.x * .6))
        const destination = {
          x: OLYMPIA_ENTRY.x - Math.cos(OLYMPIA_ENTRY.heading) * across,
          z: OLYMPIA_ENTRY.z - Math.sin(OLYMPIA_ENTRY.heading) * across,
          y: Math.max(28, Math.min(80, OLYMPIA_ENTRY.y + hit.rise * .45)),
        }
        flight.heading = flight.steeringHeading = flight.travelHeading = OLYMPIA_ENTRY.heading
        this.moveAcrossWonder('olympia', flight, destination, OLYMPIA.base)
        return { action: 'entered', wonder: 'olympia' }
      }
    }

    if (this.nearMausoleum(flight)) {
      const from = mausoleumLocal(previous)
      const to = mausoleumLocal(flight)
      const skyGate = {
        x: 0, y: this.mausoleumGateAltitude - MAUSOLEUM.base, z: 0,
        radiusX: MAUSOLEUM.radiusX, radiusY: MAUSOLEUM.radiusY, tilt: MAUSOLEUM.tilt,
      }
      const lowGate = {
        x: 0, y: this.mausoleumGround + MAUSOLEUM.lowGateHeight - MAUSOLEUM.base, z: 0,
        radiusX: MAUSOLEUM.lowRadiusX, radiusY: MAUSOLEUM.lowRadiusY, tilt: 0,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGate(from, to, lowGate)
      if (hit) {
        try {
          this.realm = this.takeRealm('mausoleum')
        } catch (error) {
          console.warn('The Mausoleum renderer could not start.', error)
          return { action: 'unavailable', wonder: 'mausoleum' }
        }
        this.realmId = 'mausoleum'
        this.wonderTime = 0
        this.hideGlobe('mausoleum')
        const across = Math.max(-26, Math.min(26, hit.x * .6))
        const destination = {
          x: MAUSOLEUM_ENTRY.x - Math.cos(MAUSOLEUM_ENTRY.heading) * across,
          z: MAUSOLEUM_ENTRY.z - Math.sin(MAUSOLEUM_ENTRY.heading) * across,
          y: Math.max(60, Math.min(130, MAUSOLEUM_ENTRY.y + hit.rise * .45)),
        }
        flight.heading = flight.steeringHeading = flight.travelHeading = MAUSOLEUM_ENTRY.heading
        this.moveAcrossWonder('mausoleum', flight, destination, MAUSOLEUM.base)
        return { action: 'entered', wonder: 'mausoleum' }
      }
    }

    if (this.nearArtemis(flight)) {
      const from = artemisLocal(previous)
      const to = artemisLocal(flight)
      const skyGate = {
        x: 0, y: this.artemisGateAltitude - ARTEMIS.base, z: 0,
        radiusX: ARTEMIS.radiusX, radiusY: ARTEMIS.radiusY, tilt: ARTEMIS.tilt,
      }
      const lowGate = {
        x: 0, y: this.artemisGround + ARTEMIS.lowGateHeight - ARTEMIS.base, z: 0,
        radiusX: ARTEMIS.lowRadiusX, radiusY: ARTEMIS.lowRadiusY, tilt: 0,
      }
      const hit = crossGate(from, to, skyGate) ?? crossGate(from, to, lowGate)
      if (hit) {
        try {
          this.realm = this.takeRealm('artemis')
        } catch (error) {
          console.warn('The Artemis renderer could not start.', error)
          return { action: 'unavailable', wonder: 'artemis' }
        }
        this.realmId = 'artemis'
        this.wonderTime = 0
        this.hideGlobe('artemis')
        const across = Math.max(-26, Math.min(26, hit.x * .6))
        const destination = {
          x: ARTEMIS_ENTRY.x - Math.cos(ARTEMIS_ENTRY.heading) * across,
          z: ARTEMIS_ENTRY.z - Math.sin(ARTEMIS_ENTRY.heading) * across,
          y: Math.max(28, Math.min(80, ARTEMIS_ENTRY.y + hit.rise * .45)),
        }
        flight.heading = flight.steeringHeading = flight.travelHeading = ARTEMIS_ENTRY.heading
        this.moveAcrossWonder('artemis', flight, destination, ARTEMIS.base)
        return { action: 'entered', wonder: 'artemis' }
      }
    }

    return undefined
  }

  leaveWonder(flight, { side = 1, hover = false } = {}) {
    if (!this.realm) return null
    const exited = this.realmId ?? 'babylon'
    this.realm.dispose()
    this.realm = undefined
    this.realmId = null
    this.google.setHidden(false)
    delete document.body.dataset.wonder
    this.resetFollowCamera()
    if (!flight) return exited
    this.nextWonderEntry = performance.now() + 1400
    if (exited === 'rhodes') {
      const destination = hover
        ? { x: 0, z: -125, y: this.rhodesGround + 50 - RHODES.base }
        : { x: 0, z: -135 * side, y: this.rhodesGround + 56 - RHODES.base }
      if (hover) flight.heading = Math.PI
      this.moveAcrossWonder('rhodes', flight, destination, this.rhodesGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.04
    } else if (exited === 'giza') {
      const destination = hover
        ? { x: 290, z: 0, y: this.gizaGround + 46 - GIZA.base }
        : { x: 200 * side, z: 0, y: this.gizaGround + 80 - GIZA.base }
      if (hover) flight.heading = -Math.PI / 2
      this.moveAcrossWonder('giza', flight, destination, this.gizaGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.05
    } else if (exited === 'pharos') {
      const destination = hover
        ? { x: 0, z: -125, y: this.pharosGround + 46 - PHAROS.base }
        : { x: 0, z: -140 * side, y: this.pharosGround + 62 - PHAROS.base }
      flight.heading = hover ? Math.PI : side > 0 ? 0 : Math.PI
      if (!hover) flight.steeringHeading = flight.travelHeading = flight.heading
      this.moveAcrossWonder('pharos', flight, destination, this.pharosGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.04
    } else if (exited === 'olympia') {
      const destination = hover
        ? { x: 0, z: -125, y: this.olympiaGround + 42 - OLYMPIA.base }
        : { x: 0, z: -140 * side, y: this.olympiaGround + 62 - OLYMPIA.base }
      flight.heading = hover ? Math.PI : side > 0 ? 0 : Math.PI
      if (!hover) flight.steeringHeading = flight.travelHeading = flight.heading
      this.moveAcrossWonder('olympia', flight, destination, this.olympiaGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.04
    } else if (exited === 'mausoleum') {
      const destination = hover
        ? { x: 0, z: -125, y: this.mausoleumGround + 56 - MAUSOLEUM.base }
        : { x: 0, z: -140 * side, y: this.mausoleumGround + 62 - MAUSOLEUM.base }
      flight.heading = hover ? Math.PI : side > 0 ? 0 : Math.PI
      if (!hover) flight.steeringHeading = flight.travelHeading = flight.heading
      this.moveAcrossWonder('mausoleum', flight, destination, this.mausoleumGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.04
    } else if (exited === 'artemis') {
      const destination = hover
        ? { x: 0, z: -125, y: this.artemisGround + 44 - ARTEMIS.base }
        : { x: 0, z: -140 * side, y: this.artemisGround + 62 - ARTEMIS.base }
      flight.heading = hover ? Math.PI : side > 0 ? 0 : Math.PI
      if (!hover) flight.steeringHeading = flight.travelHeading = flight.heading
      this.moveAcrossWonder('artemis', flight, destination, this.artemisGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.04
    } else {
      const destination = hover
        ? { x: 0, z: 120, y: this.babylonGround + 54 - BABYLON.base }
        : { x: 0, z: 130 * side, y: this.babylonGround + 58 - BABYLON.base }
      if (hover) flight.heading = 0
      this.moveAcrossWonder('babylon', flight, destination, this.babylonGround, 0, hover)
      if (hover) flight.pitch = flight.steeringPitch = -0.04
    }
    return exited
  }

  leaveBabylon(flight, options) {
    return this.leaveWonder(flight, options)
  }

  moveAcrossWonder(wonder, flight, destination, ground, turn = 0, hover = false) {
    const position = wonder === 'rhodes'
      ? rhodesPosition(destination)
      : wonder === 'giza'
        ? gizaPosition(destination)
        : wonder === 'pharos'
          ? pharosPosition(destination)
          : wonder === 'olympia'
            ? olympiaPosition(destination)
            : wonder === 'mausoleum'
              ? mausoleumPosition(destination)
              : wonder === 'artemis'
                ? artemisPosition(destination)
                : babylonPosition(destination)
    if (flight.mode !== 'flight' || hover) {
      flight.recover({ ...position, ground })
    } else {
      Object.assign(flight, position, { ground, wallContacts: [] })
      // The monument stands right behind the gate, too close to meet at the speed of a long flight.
      if (this.realm) {
        const slower = Math.min(1, ENTRY_SPEED / Math.max(1, Math.hypot(flight.forwardSpeed, flight.sideSpeed, flight.verticalSpeed)))
        for (const speed of ['forwardSpeed', 'sideSpeed', 'verticalSpeed']) flight[speed] *= slower
      }
    }
    if (turn) {
      for (const axis of ['heading', 'steeringHeading', 'travelHeading']) flight[axis] = (flight[axis] + turn) % (2 * Math.PI)
    }
    this.resetFollowCamera()
    this.terrainClearance = 0
    this.cameraGroundSample = null
  }

  gardenWaterLevel(flight) {
    if (!this.realm) return 0
    if (this.realmId === 'rhodes') {
      const { y } = rhodesLocal(flight)
      return Math.exp(-Math.max(0, y - 6) / 38) * .26
    }
    if (this.realmId === 'giza') {
      const { x, y } = gizaLocal(flight)
      if (x < 320) return 0
      return Math.exp(-Math.max(0, y - 4) / 34) * .22
    }
    if (this.realmId === 'pharos') {
      const { y } = pharosLocal(flight)
      return Math.exp(-Math.max(0, y - 6) / 44) * .42
    }
    if (this.realmId === 'olympia') return 0
    if (this.realmId === 'mausoleum') {
      const { y, z } = mausoleumLocal(flight)
      return Math.exp(-Math.max(0, y - 6) / 40 - Math.max(0, 330 - z) / 60) * .30
    }
    if (this.realmId === 'artemis') return 0
    const { x, y, z } = babylonLocal(flight)
    const distance = Math.hypot(Math.abs(x) - 34, Math.max(0, y - 21), z - 23)
    return Math.exp(-distance / 36) * .44
  }

  clearDropPosition(lat, lon, ground) {
    const lonMeters = 111195 * Math.max(.05, Math.cos(CesiumMath.toRadians(lat)))
    const at = (east, north) => ({ lat: lat + north / 111195, lon: lon + east / lonMeters })
    const isOpen = point => !this.resolveBuildingInterior({ ...point, altitude: ground + .9 })
    const exit = this.resolveBuildingInterior({ lat, lon, altitude: ground + .9 })
    const edges = [[3, 0], [-3, 0], [0, 3], [0, -3]]
    if (!exit && edges.every(([east, north]) => isOpen(at(east, north)))) return { lat, lon }
    const origin = exit ?? { lat, lon }
    for (const radius of [4, 9, 16, 27]) {
      const angle = exit ? Math.atan2(exit.normalNorth, exit.normalEast) : 0
      for (let index = 0; index < 8; index++) {
        const bearing = angle + index * Math.PI / 4
        const east = (origin.lon - lon) * lonMeters + Math.cos(bearing) * radius
        const north = (origin.lat - lat) * 111195 + Math.sin(bearing) * radius
        const point = at(east, north)
        if (isOpen(point) && edges.every(([x, y]) => isOpen(at(east + x, north + y)))) return point
      }
    }
    return origin
  }

  recoveryPosition(lat, lon, altitude, ground) {
    const terrain = this.getGround(lat, lon) ?? ground
    const latStep = 27 / 111195
    const lonStep = latStep / Math.max(0.05, Math.cos(CesiumMath.toRadians(lat)))
    let roof = this.getBuildingRoof(lat, lon) ?? terrain
    for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      roof = Math.max(roof, this.getBuildingRoof(lat + y * latStep, lon + x * lonStep) ?? terrain)
    }
    return { lat, lon, ground: terrain, altitude: Math.max(altitude + 12, roof + 22, terrain + 24) }
  }

  clearTerrainView(lat, lon, height, altitude, dt) {
    // The hidden globe under a drawn place is coarser, and says nothing about what the player sees.
    if (this.google.active || height > 520 || this.places.standsOn(lat, lon)) {
      this.terrainClearance = 0
      this.cameraGroundSample = null
      return 0
    }
    const now = performance.now()
    const sample = this.cameraGroundSample
    if (!sample || now - sample.time >= 115 || Math.abs(sample.lat - lat) > .00010 || Math.abs(sample.lon - lon) > .00012) {
      Cartographic.fromDegrees(lon, lat, 0, this.cameraGroundQuery)
      this.cameraGroundSample = { lat, lon, time: now, elevation: this.scene.globe.getHeight(this.cameraGroundQuery) }
    }
    const rendered = this.cameraGroundSample.elevation
    const needed = Number.isFinite(rendered) ? Math.max(0, rendered - altitude + .4) : 0
    // Keep the renderer above a temporary coarse hill while the physics stays on
    // the exact height field. Ease back to the player as the visible mesh refines.
    this.terrainClearance = Math.max(needed, this.terrainClearance * Math.exp(-dt * 4.4))
    if (this.terrainClearance < .06) this.terrainClearance = 0
    return this.terrainClearance
  }

  updatePhotoGround(lat, lon, height) {
    if (!this.photographs.realityMeshVisible || height > 64 || !this.scene.sampleHeightSupported) {
      this.photoGroundSample = null
      return
    }
    const now = performance.now()
    if (now < this.nextPhotoGroundSample) return
    this.nextPhotoGroundSample = now + 420
    const location = Cartographic.fromDegrees(lon, lat, 0, this.photoGroundQuery)
    const exact = this.terrainTiles.cachedPoint(location.longitude, location.latitude)
    const roof = this.getBuildingRoof(lat, lon)
    if (!Number.isFinite(exact) || (Number.isFinite(roof) && roof > exact + 3)) return
    // Use the photographed street/deck at the player, but reject raised
    // structures so ordinary building collisions keep their independent shape.
    const surface = this.scene.sampleHeight(location, undefined, .22)
    if (!Number.isFinite(surface) || Math.abs(surface - exact) > 4.8) {
      this.photoGroundSample = null
      return
    }
    this.photoGroundSample = { lat, lon, height: Math.max(exact, surface) }
  }

  /** Bring the satellite map's harsh contrast closer to the light in a prepared place. */
  matchPlaceLight(on) {
    if (on === this.placeLight) return
    this.placeLight = on
    const layer = this.satelliteLayer
    layer.brightness = on ? 1.25 : 1
    layer.contrast = on ? .72 : 1
    layer.saturation = SATELLITE_TONE.saturation * (on ? .62 : 1)
    layer.gamma = SATELLITE_TONE.gamma * (on ? 1.3 : 1)
    this.terrainDetail.uniforms.haze = on ? 1 : 0
  }

  shineSun(lat, lon, height) {
    const on = this.quality !== 'low' && !this.google.active && height < 2200
    if (this.scene.shadowMap.enabled !== on) this.scene.shadowMap.enabled = on
    // A step up happens a little higher than the step down, so that hovering between two never flickers.
    const reach = SHADOW_REACH.find(([below]) => height < below)[1], { shadowMap } = this.scene
    if (reach > shadowMap.maximumDistance || SHADOW_REACH.find(([below]) => height < below * .8)[1] < shadowMap.maximumDistance) shadowMap.maximumDistance = reach
    this.shadowReach = on ? shadowMap.maximumDistance : 0
    Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(lon, lat, 0, Ellipsoid.WGS84, this.sunSpot ??= new Cartesian3()), Ellipsoid.WGS84, this.sunFrame ??= new Matrix4())
    Matrix4.multiplyByPointAsVector(this.sunFrame, SUNLIGHT, this.scene.light.direction)
  }

  /** One when the flyer stands in the sun, zero when a building is in the way. */
  sunShare({ lat, lon, altitude, ground }) {
    if (this.realm || this.google.active || altitude - ground > 500) return 1
    const now = performance.now()
    if (now < (this.nextSunTrace ?? 0)) return this.sunSeen
    this.nextSunTrace = now + 90
    const reach = 260, { x, y, z } = this.sunward
    const north = y * reach / 111195, east = x * reach / (111195 * Math.max(.05, Math.cos(CesiumMath.toRadians(lat))))
    const from = { lat, lon, altitude: altitude + 1.1 }
    this.sunSeen = this.buildings.trace(from, { lat: lat + north, lon: lon + east, altitude: from.altitude + z * reach }) ? 0 : 1
    return this.sunSeen
  }

  /** Once the camera stands where this frame is seen from: sun, clouds, the flyer's shadow and the finishing of the picture. */
  shareLight(flight, height, firstPerson, dt) {
    const { daylight, picture, scene } = this
    const seen = Cartographic.fromCartesian(this.eye, Ellipsoid.WGS84, this.cameraEyeCarto)
    daylight.upload(scene.context)
    picture.stage.enabled = !this.google.active && height < PICTURE_BELOW
    // Our own sky covers these two whole.
    scene.skyAtmosphere.show = scene.skyBox.show = this.rehearsing || !this.places.skyWhole
    daylight.update({
      lat: CesiumMath.toDegrees(seen.latitude), lon: CesiumMath.toDegrees(seen.longitude), ground: flight.ground, height: seen.height,
      dt, reach: this.shadowReach, volume: this.rich >= 2 && picture.stage.enabled,
    })
    if (firstPerson || height > 400 || this.google.active) daylight.setPilot()
    else {
      // He stands upright on the ground and lies along his path in the air.
      const eye = Matrix4.multiplyByPoint(Matrix4.inverseTransformation(this.frame, this.inverseFrame), this.eye, this.pilotOffset ??= new Cartesian3())
      const flat = flight.mode === 'flight' ? fadeBetween(4, 26, flight.speed) : flight.mode === 'crash' ? .9 : 0
      const way = flight.travelHeading ?? flight.heading, rise = flight.mode === 'flight' ? flight.travelPitch ?? 0 : 0
      const axis = Cartesian3.fromElements(Math.sin(way) * Math.cos(rise) * flat, Math.cos(way) * Math.cos(rise) * flat,
        1 - flat + Math.sin(rise) * flat, this.pilotAxis ??= new Cartesian3())
      if (Cartesian3.magnitudeSquared(axis) < .01) axis.z = 1
      Cartesian3.normalize(axis, axis)
      const middle = flight.mode === 'crash' ? .35 : .95
      daylight.setPilot(Cartesian3.fromElements(-eye.x, -eye.y, middle - eye.z, eye), axis)
    }
    picture.update({ level: this.rich, sun: this.sunward, frame: this.sunFrame, height: seen.height, gloom: this.places?.gloom ?? 0 })
  }

  updateOutdoorScenery(flight, height) {
    if (!this.rehearsing) this.satelliteLayer.show = true
    const { lat, lon, altitude } = flight
    this.terrainTiles.prioritize(lat, lon, height)
    this.places.update(lat, lon, height, !this.google.active, flight.speed)
    this.matchPlaceLight(this.places.visible)
    // The hidden globe under a prepared place is coarser, so it must not push the camera up.
    this.scene.screenSpaceCameraController.enableCollisionDetection = !this.places.standsOn(lat, lon)
    this.buildings.update(lat, lon, height)
    this.riverfront.update(lat, lon, height, !this.google.active)
    // Reading the laser scans takes more memory than a phone has to spare.
    if (this.quality !== 'low' && !byTouch && !this.google.active) this.laser.update(lat, lon, height, altitude - height, this.buildings.getReadyTiles())
    if (height < 700) {
      this.places.plantBeds(this.buildings.getReadyTiles(), lat, lon)
      this.places.clearCars(this.buildings.getReadyTiles())
    }
    this.turns.clear = this.buildings.settled && this.places.settled
    this.turns.next()
    this.places.setStreets(this.buildings.drawnArea)
    this.buildings.setPaved(this.places.surveyedArea)
    // Coarse ground in full sunlight has a shader of its own. It is only met while a fall still loads.
    this.shineSun(lat, lon, this.rehearsing && height < OUT_OF_SIGHT ? Math.min(height, 1000) : height)
    // The ground he stands on is asked for again when its first download failed or it left the cache.
    const now = performance.now()
    if (height < 4200 && now >= this.nextCollisionHeight) {
      this.nextCollisionHeight = now + 650
      if (!Number.isFinite(this.measuredGround(lat, lon))) void this.sampleGround(lat, lon).catch(() => {})
    }
    if (!this.google.active) {
      this.photographs.update(lat, lon, height)
      this.updatePhotoGround(lat, lon, height)
      const aerialOpacity = CesiumMath.clamp(1 - (height - 2500) / 6500, 0, 1)
      this.aerialLayer.show = aerialOpacity > 0 && lon > -125 && lon < -65 && lat > 24 && lat < 50
      this.aerialLayer.alpha = aerialOpacity
      this.yorkAerial.update(lat, lon, height)
      const chicago = this.chicagoAerial.update(lat, lon, height)
      this.addressAerial.update(lat, lon, height, flight.speed)
      // Falling towards a home, the photograph shows it first. Then the model takes over on the same spot.
      this.addressAerial.look = aerialOpacity > 0 && inPhotoArea(lat, lon) && this.places.photographed(this.addressAerial.arrived) ? fadeBetween(320, 780, height) : 0
      const newYork = this.yorkAerial.atlas.show
      this.aerialLabel = chicago ? 'Chicago aerial photography · 2025' : newYork ? 'New York aerial photography · 2024' : ''
    }
    const nearChicago = Math.abs(lat - CLOUD_GATE.latitude) < .025 && Math.abs(lon - CLOUD_GATE.longitude) < .035
    this.chicagoLandmark.update({
      latitude: lat,
      longitude: lon,
      altitudeAboveGround: height,
      groundHeight: nearChicago ? this.getGround(CLOUD_GATE.latitude, CLOUD_GATE.longitude) : undefined,
      enabled: !this.google.active,
    })
    if (this.nearBabylon(flight)) {
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(BABYLON.lon), CesiumMath.toRadians(BABYLON.lat))
      if (groundHeight > 0 && groundHeight < 120) this.babylonGround = groundHeight
    }
    if (this.nearRhodes(flight)) {
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(RHODES.lon), CesiumMath.toRadians(RHODES.lat))
      if (Number.isFinite(groundHeight) && groundHeight >= 0 && groundHeight < 60) this.rhodesGround = groundHeight
    }
    if (this.nearGiza(flight)) {
      // beside the lower gate: at the middle, the terrain itself bulges with the pyramid
      const { lat, lon } = gizaPosition({ x: GIZA.lowEast + 50, y: 0, z: 0 })
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(lon), CesiumMath.toRadians(lat))
      if (Number.isFinite(groundHeight) && groundHeight >= 15 && groundHeight < 140) this.gizaGround = groundHeight
    }
    if (this.nearPharos(flight)) {
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(PHAROS.lon), CesiumMath.toRadians(PHAROS.lat))
      if (Number.isFinite(groundHeight) && groundHeight >= 0 && groundHeight < 60) this.pharosGround = groundHeight
    }
    if (this.nearOlympia(flight)) {
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(OLYMPIA.lon), CesiumMath.toRadians(OLYMPIA.lat))
      if (Number.isFinite(groundHeight) && groundHeight >= 0 && groundHeight < 140) this.olympiaGround = groundHeight
    }
    if (this.nearMausoleum(flight)) {
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(MAUSOLEUM.lon), CesiumMath.toRadians(MAUSOLEUM.lat))
      if (Number.isFinite(groundHeight) && groundHeight >= 0 && groundHeight < 140) this.mausoleumGround = groundHeight
    }
    if (this.nearArtemis(flight)) {
      const groundHeight = this.terrainTiles.cachedPoint(CesiumMath.toRadians(ARTEMIS.lon), CesiumMath.toRadians(ARTEMIS.lat))
      if (Number.isFinite(groundHeight) && groundHeight >= 0 && groundHeight < 140) this.artemisGround = groundHeight
    }
  }

  /**
   * Behind the title screen, load the first city and draw it from each height of the fall. The title
   * globe is drawn over it in the same moment, so nobody sees this. Shaders, textures and
   * meshes are then ready, and the first drop does not have to wait for them.
   */
  rehearse(place) {
    const now = performance.now()
    const run = this.rehearsal ??= { began: now, next: now + 1200, step: 0, frames: 0, done: false }
    if (run.done || now < run.next) return
    if (this.google.active || now - run.began > REHEARSAL_LIMIT) {
      run.late = !this.google.active
      run.done = true
      return
    }
    run.next = now + (run.hurry ? 0 : REHEARSAL_PAUSE)
    const { spawnLatitude: lat, spawnLongitude: lon } = place
    run.ready ??= this.prepareDrop(lat, lon).catch(() => {}).then(() => { run.placed = true })
    if (!run.placed) return
    const [height, frames, pitch] = REHEARSAL[run.step]
    const ground = this.getGround(lat, lon) ?? 0
    const flight = { lat, lon, ground, altitude: ground + height, heading: 0, travelHeading: 0, pitch,
      mode: 'flight', speed: 0, acceleration: 0, mach: 0 }
    this.rehearsing = this.daylight.rehearsing = true
    this.groundShaders.turn = run.frames
    let unready = false
    try {
      // Twice, because shadows are only drawn when the frame before was close to the ground too, and the title globe is not.
      const draw = () => this.follow(flight, { firstPerson: true, speedEffects: false, dt: 1 })
      for (let i = 0; i < 2; i++) {
        if (!byTouch) draw()
        else {
          if (fewShaders(this.scene.context, () => throughWindow(this.scene, draw))) unready = true
          catchUp(this.scene.context._gl)
        }
      }
      // Far above the city every close-up layer switches itself off, and the title globe is itself again.
      this.updateOutdoorScenery(flight, OUT_OF_SIGHT)
    } finally {
      this.groundShaders.turn = 0
      this.rehearsing = this.daylight.rehearsing = false
      this.resetFollowCamera()
    }
    // The same picture again, until every shader in it is ready.
    if (unready) return
    // Wait for the ground and the first streets before going lower.
    // A player who waits only waits for the ground, because it brings most shaders, and a moment for the streets.
    const waited = now - run.hurry
    if (run.step === 0 && !(waited > HURRY[1] || this.places.settled && (this.buildings.settled || waited > HURRY[0]))) return
    // Grass takes a few frames to arrive.
    if (run.step === REHEARSAL_STREET && this.daylight.grass && !this.places.planted && now - (run.sown ??= now) < 2500) return
    if (++run.frames < frames) return
    run.frames = 0
    // Down on the street, draw it once with every extra of the picture, or each would stop a later fall when it first comes on.
    if (run.step === REHEARSAL_STREET && this.balanceResolution && (run.extras = (run.extras ?? 0) + 1) <= this.ladder.richest) {
      this.rich = run.extras
      return
    }
    this.applyPicture()
    run.done = ++run.step === REHEARSAL.length
  }

  /** The player has pressed Play and waits: prepare what is there, and do not wait for the rest to load. */
  hurryRehearsal() {
    if (this.rehearsal) this.rehearsal.hurry = performance.now()
  }

  /** How many things the last frame asked the graphics card to draw. */
  get drawCount() {
    return this.scene.frameState.commandList.length
  }

  /** How much of that first city has loaded and been drawn, 0 to 1. */
  get rehearsed() {
    const run = this.rehearsal
    if (!run) return 0
    return run.done && !run.late ? 1 : (Number(Boolean(run.placed)) + run.step) / (REHEARSAL.length + 1)
  }

  follow(flight, { firstPerson = false, bank = 0, dt = 1 / 60, speedEffects = true, dropView } = {}) {
    const { lat, lon, heading, pitch, mode, altitude, ground } = flight
    const height = Math.max(0, altitude - ground)
    if (!this.realm) {
      this.updateOutdoorScenery(flight, height)
      this.approachWonder(flight)
    }
    const falling = mode === 'drop'
    const crash = mode === 'crash' && !firstPerson ? CesiumMath.clamp(flight.crashProgress || 0, 0, 1) : null
    const airborne = mode === 'flight' || falling || mode === 'chute'
    const descent = falling ? dropView : undefined
    const accel = Math.max(0, flight.acceleration || 0)
    const mach = flight.mach || 0
    const speedNorm = CesiumMath.clamp((mach - 0.35) / 5.4, 0, 1)
    const boomKick = (flight.boom || 0) * ((flight.boomTier || 1) >= 2 ? 1.55 : 0.95)
    const widening = speedEffects && mode === 'flight'
      ? CesiumMath.toRadians(11) * CesiumMath.clamp(accel / 44 + (flight.boosting ? 0.32 * fadeBetween(10, 260, flight.speed) : 0), 0, 1)
        + CesiumMath.toRadians(13) * Math.pow(speedNorm, 0.85)
        + CesiumMath.toRadians(4.5) * Math.min(1.4, boomKick)
        + CesiumMath.toRadians(12) * this.groundRush
      : 0
    const frustum = this.scene.camera.frustum
    const targetFov = CesiumMath.clamp(this.neutralFov + widening + (descent?.fov ?? 0), 0.7, 1.54)
    frustum.fov = CesiumMath.lerp(frustum.fov, targetFov, 1 - Math.exp(-dt * (falling ? 9 : 5.2)))

    const nowMs = performance.now()
    const shakePhase = nowMs / 27
    // Brief aerodynamic camera buffet ONLY during initial build-up into the Mach 1.0 & Mach 3.2 sonic booms!
    // Once cruising past the second sonic boom (> Mach 3.4), camera stays rock-steady so only fringe FOV speed effects convey bullet speed.
    const accelerating = accel > 0.8 || (flight.boosting && mach < 3.45)
    const transonicBuild = accelerating ? Math.exp(-Math.pow((mach - 0.96) / 0.20, 2)) * 0.0048 : 0
    const hypersonicBuild = accelerating && mach < 3.48
      ? Math.exp(-Math.pow((mach - 3.05) / 0.34, 2)) * 0.0078
      : 0
    const boomPulse = boomKick * 0.0125
    const airShudder = speedEffects && mode === 'flight'
      ? (transonicBuild + hypersonicBuild + boomPulse + this.groundRush * .0011)
      : 0
    const shudderPitch = airShudder * (
      Math.sin(nowMs * 0.068) * 0.56
      + Math.sin(nowMs * 0.143 + 1.1) * 0.30
      + Math.cos(nowMs * 0.227) * 0.14
    )
    const shudderYaw = airShudder * (
      Math.cos(nowMs * 0.081 + 0.7) * 0.52
      + Math.sin(nowMs * 0.169) * 0.34
      + Math.cos(nowMs * 0.251 + 2.2) * 0.14
    )
    const shudderRoll = airShudder * 0.55 * (
      Math.sin(nowMs * 0.095 + 0.4) * 0.65
      + Math.cos(nowMs * 0.193) * 0.35
    )

    const shake = speedEffects ? (flight.impact || 0) * 0.021 : 0
    const crashAngle = crash === null ? 0 : .17 + Math.sin(Math.PI * crash) * .48
    const targetHeading = crash === null ? heading + (descent?.yaw ?? 0) : (flight.crashHeading ?? heading) + crashAngle
    const targetPitch = crash !== null ? CesiumMath.lerp(-.27, -.09, crash)
      : airborne || firstPerson ? pitch + (descent?.pitch ?? 0) : CesiumMath.clamp(pitch, -.84, .36)
    // After a crash the camera takes hold of his heading again gradually.
    this.cameraGrip = crash !== null ? 3 : Math.min(13, this.cameraGrip + dt * 14)
    const easing = 1 - Math.exp(-dt * Math.max(crash !== null ? 6 : 0, this.cameraGrip))
    if (firstPerson) this.resetFollowCamera()
    const bodyHeading = this.bodyHeading.follow(flight, dt)
    if (mode !== 'flight') this.chaseCamera.reset()
    const chase = mode === 'flight' && !firstPerson
      ? this.chaseCamera.frame(flight, dt, CesiumMath.toDegrees(frustum.fovy), speedEffects)
      : null
    this.groundRush = chase?.rush ?? 0
    this.cameraHeading = this.cameraHeading === null ? targetHeading
      : this.cameraHeading + CesiumMath.negativePiToPi(targetHeading - this.cameraHeading) * easing
    this.cameraPitch = this.cameraPitch === null ? targetPitch : CesiumMath.lerp(this.cameraPitch, targetPitch, easing)
    const maxPitch = !this.realm && this.google.isMaps3D ? -0.01 : 1.52
    const lookPitch = CesiumMath.clamp(this.cameraPitch + Math.sin(shakePhase) * shake + shudderPitch - (chase?.tilt ?? 0), -1.52, maxPitch)
    const lookHeading = this.cameraHeading + shudderYaw
    const sinHeading = Math.sin(lookHeading)
    const cosHeading = Math.cos(lookHeading)
    const sinPitch = Math.sin(lookPitch)
    const cosPitch = Math.cos(lookPitch)
    const minimum = (ground ?? altitude) + .65
    const terrainView = this.realm ? 0 : this.clearTerrainView(lat, lon, height, altitude, dt)
    // Lift street-level Google Photorealistic 3D visuals cleanly above baked photogrammetry cars/sidewalk lumps,
    // fading seamlessly back to zero as the player rises above 28 m.
    const googleStreetLift = !this.realm && this.google.active
      ? 2.0 * (1 - CesiumMath.clamp(height / 26, 0, 1))
      : 0
    const geoid = this.realm ? 0 : this.google.elevationOffset(lat, lon) + terrainView + googleStreetLift
    Cartesian3.fromDegrees(lon, lat, altitude + geoid, Ellipsoid.WGS84, this.origin)
    Transforms.eastNorthUpToFixedFrame(this.origin, Ellipsoid.WGS84, this.frame)
    Cartesian3.fromElements(sinHeading * cosPitch, cosHeading * cosPitch, sinPitch, this.localDirection)
    Cartesian3.fromElements(-sinHeading * sinPitch, -cosHeading * sinPitch, cosPitch, this.localUp)
    Matrix4.multiplyByPointAsVector(this.frame, this.localDirection, this.direction)
    Matrix4.multiplyByPointAsVector(this.frame, this.localUp, this.up)
    Cartesian3.cross(this.direction, this.up, this.right)

    if (firstPerson) {
      Matrix4.multiplyByPoint(this.frame, Cartesian3.fromElements(0, 0, 1.66, this.offset), this.eye)
    } else {
      const { pivot, distance, shoulder, rise } = this.framing.settle(crash !== null ? 'crash' : airborne ? mode : 'foot', mode === 'chute' ? parachuteFraming(flight) : {
        pivot: chase?.pivot ?? (crash !== null ? .56 + .43 * crash : airborne ? 1.06 : 1.24),
        distance: chase?.distance ?? (airborne ? 5.3 + Math.min(4.6, Math.sqrt(flight.speed) * .15) : 4.7),
        shoulder: chase?.shoulder ?? (crash !== null ? .08 : airborne ? .34 : .42),
        rise: chase?.height ?? (airborne ? .24 : .34),
      }, dt)
      const horizontal = distance * cosPitch
      Matrix4.multiplyByPoint(this.frame, Cartesian3.fromElements(0, 0, pivot, this.offset), this.cameraPivot)
      Cartesian3.fromElements(-horizontal * sinHeading + shoulder * cosHeading,
        -horizontal * cosHeading - shoulder * sinHeading,
        Math.max(minimum - altitude, pivot + rise - distance * sinPitch), this.offset)
      Matrix4.multiplyByPoint(this.frame, this.offset, this.eye)
      const spot = Cartographic.fromCartesian(this.eye, Ellipsoid.WGS84, this.cameraGroundQuery)
      const wall = this.traceBuildings(
        { lat, lon, altitude: altitude + pivot },
        { lat: CesiumMath.toDegrees(spot.latitude), lon: CesiumMath.toDegrees(spot.longitude), altitude: spot.height - geoid },
      )
      const clearance = Cartesian3.distance(this.cameraPivot, this.eye)
      const available = wall ? Math.max(.06, wall.fraction * clearance - .30) : clearance
      this.cameraRange = this.cameraRange === null ? available : Math.min(available,
        CesiumMath.lerp(this.cameraRange, available, 1 - Math.exp(-dt * 6)))
      if (this.cameraRange < clearance) {
        Cartesian3.lerp(this.cameraPivot, this.eye, this.cameraRange / clearance, this.eye)
        Cartographic.fromCartesian(this.eye, Ellipsoid.WGS84, spot)
      }
      if (height < 80) {
        const cameraGround = this.getGround(CesiumMath.toDegrees(spot.latitude), CesiumMath.toDegrees(spot.longitude))
        const minEyeClearance = this.google.isMaps3D ? 3.6 : 0.8
        if (Number.isFinite(cameraGround) && spot.height < cameraGround + geoid + minEyeClearance) {
          spot.height = cameraGround + geoid + minEyeClearance
          Cartesian3.fromRadians(spot.longitude, spot.latitude, spot.height, Ellipsoid.WGS84, this.eye)
        }
      }
    }

    const roll = (airborne ? bank * (firstPerson ? 0.85 : chase?.roll ?? 0.5) : 0)
      + (descent?.roll ?? 0) + Math.cos(shakePhase) * shake + shudderRoll + crashAngle * 0.075
    Cartesian3.multiplyByScalar(this.up, Math.cos(roll), this.rolledUp)
    Cartesian3.multiplyByScalar(this.right, Math.sin(roll), this.offset)
    Cartesian3.add(this.rolledUp, this.offset, this.rolledUp)
    if (this.realm || this.google.isMaps3D) {
      frustum.aspectRatio = this.container.clientWidth / Math.max(1, this.container.clientHeight)
    }
    if (!this.realm) {
      this.scene.camera.setView({ destination: this.eye, orientation: { direction: this.direction, up: this.rolledUp } })
      this.shareLight(flight, height, firstPerson, dt)
    }
    const verticalFovDeg = !this.realm && this.google.isMaps3D
      ? CesiumMath.clamp(CesiumMath.toDegrees(frustum.fovy), 18, 78)
      : CesiumMath.toDegrees(frustum.fovy)
    if (!this.realm && this.google.isMaps3D) {
      const eyeCarto = Cartographic.fromCartesian(this.eye, Ellipsoid.WGS84, this.cameraEyeCarto)
      this.google.syncCamera({
        lat: CesiumMath.toDegrees(eyeCarto.latitude),
        lng: CesiumMath.toDegrees(eyeCarto.longitude),
        altitude: eyeCarto.height,
        headingDeg: CesiumMath.toDegrees(lookHeading),
        tiltDeg: 90 + CesiumMath.toDegrees(lookPitch),
        rollDeg: CesiumMath.toDegrees(roll),
        fovDeg: verticalFovDeg,
      })
    }
    Matrix4.inverseTransformation(this.frame, this.inverseFrame)
    const toWorldEnu = (vector, output) => {
      output[0] = vector.x
      output[1] = vector.z
      output[2] = -vector.y
    }
    Matrix4.multiplyByPoint(this.inverseFrame, this.eye, this.cameraViewPosition)
    toWorldEnu(this.cameraViewPosition, this.worldView.position)
    Matrix4.multiplyByPointAsVector(this.inverseFrame, this.direction, this.cameraViewPosition)
    toWorldEnu(this.cameraViewPosition, this.worldView.direction)
    Matrix4.multiplyByPointAsVector(this.inverseFrame, this.rolledUp, this.cameraViewPosition)
    toWorldEnu(this.cameraViewPosition, this.worldView.up)
    this.worldView.lat = lat
    this.worldView.lon = lon
    this.worldView.altitude = altitude
    this.worldView.surfaceOffset = this.realm ? 0 : terrainView + googleStreetLift
    this.worldView.bodyHeading = bodyHeading
    this.worldView.fov = verticalFovDeg

    if (!firstPerson) {
      const sinBody = Math.sin(bodyHeading)
      const cosBody = Math.cos(bodyHeading)
      const toPilot = (vector, output) => {
        output[0] = vector.x * cosBody - vector.y * sinBody
        output[1] = vector.z
        output[2] = -vector.x * sinBody - vector.y * cosBody
      }
      Matrix4.multiplyByPoint(this.inverseFrame, this.eye, this.cameraViewPosition)
      toPilot(this.cameraViewPosition, this.pilotView.position)
      Matrix4.multiplyByPointAsVector(this.inverseFrame, this.direction, this.cameraViewPosition)
      toPilot(this.cameraViewPosition, this.pilotView.direction)
      Matrix4.multiplyByPointAsVector(this.inverseFrame, this.rolledUp, this.cameraViewPosition)
      toPilot(this.cameraViewPosition, this.pilotView.up)
      this.pilotView.fov = verticalFovDeg
      // The camera frame already rides on any coarse terrain, so the flyer stays in view while it refines.
      // Two limits, or he would flicker while the camera hovers around one.
      this.pilotView.obscured = this.cameraRange < (this.pilotView.obscured ? 1.5 : 1.25)
    }
    if (this.realm) {
      // FlyerWater draws his effect on every sea and river, so the realms' own wash gets no pilot.
      this.realm.follow(this.eye, this.direction, this.rolledUp, verticalFovDeg,
        this.wonderTime += dt, this.viewer.resolutionScale)
    } else {
      this.render()
    }
  }

  setTarget(place) {
    this.targetPlace = place ?? null
    this.google.setTarget(place)
    if (this.targetPin) this.viewer.entities.remove(this.targetPin)
    this.targetPin = null
    this.scene.requestRender()
    if (!place || this.google.isMaps3D) return
    const visibleWithin = new DistanceDisplayCondition(0, 100000)
    const google = this.google.active
    const ground = this.getGround(place.latitude, place.longitude) ?? 0
    const elevation = google ? ground + this.google.elevationOffset(place.latitude, place.longitude) + 55 : 5
    const heightReference = google ? HeightReference.NONE : HeightReference.RELATIVE_TO_GROUND
    this.targetPin = this.viewer.entities.add({
      show: true,
      position: Cartesian3.fromDegrees(place.longitude, place.latitude, elevation),
      point: {
        color: Color.fromCssColorString('#dfff79'),
        outlineColor: Color.fromCssColorString('#18210b'),
        outlineWidth: 2,
        pixelSize: 9,
        heightReference,
        distanceDisplayCondition: visibleWithin,
      },
      label: {
        text: place.name,
        fillColor: Color.WHITE,
        outlineColor: Color.fromCssColorString('#10191d'),
        outlineWidth: 4,
        style: LabelStyle.FILL_AND_OUTLINE,
        font: '600 14px sans-serif',
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -10),
        heightReference,
        distanceDisplayCondition: visibleWithin,
      },
    })
  }

  dispose() {
    this.google.dispose()
    this.leaveWonder()
    this.chicagoLandmark.destroy()
    this.addressAerial.destroy()
    this.photographs.dispose()
    this.places.clear()
    this.laser.stop()
    this.picture.destroy()
    this.daylight.destroy()
    this.buildings.dispose()
    this.riverfront.dispose()
    this.terrainDetail.destroy()
    this.viewer.destroy()
  }
}
