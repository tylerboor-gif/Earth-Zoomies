import { Cartesian3, Cesium3DTileset, Credit, Math as CesiumMath, Matrix4, RequestScheduler } from 'cesium'
import { byTouch } from './phone/device.js'

// 2025 Project PLATEAU LOD2 buildings, served through MLIT's public catalog.
const CATALOG = 'https://api.plateauview.mlit.go.jp/datacatalog/3dtiles'
// The City of Helsinki's public 2024 tileset separates its transparent
// feature-query layer from its aerial-photo surface. Stream the surface tree.
const HELSINKI_TILES = 'https://kartta.hel.fi/3d/mesh/Helsinki_2024/2/tileset.json'
const HELSINKI_DATASET = 'https://www.hel.fi/en/decision-making/information-on-helsinki/maps-and-geospatial-data/helsinki-3d'
const DISTRICTS = [
  { code: '13101', name: 'Tokyo · Chiyoda', bounds: [139.73017, 35.66901, 139.78277, 35.70518], lat: 35.687, lon: 139.756 },
  { code: '13104', name: 'Tokyo · Shinjuku', bounds: [139.67329, 35.67353, 139.74444, 35.72973], lat: 35.702, lon: 139.709 },
  {
    name: 'Helsinki · Photogrammetry 2024', bounds: [24.81143, 60.11415, 25.27386, 60.30738],
    lat: 60.195, lon: 25.01, tiles: HELSINKI_TILES, realityMesh: true,
  },
]
const QUALITY = {
  low: { error: 26, cache: 38, range: 1450 },
  balanced: { error: 16, cache: 72, range: 2350 },
  phone: { error: 22, cache: 38, range: 1800 },
  high: { error: 10, cache: 120, range: 3300 },
}
const CC_BY = '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>'
const PLATEAU_CREDIT = `<a href="https://www.mlit.go.jp/plateau/" target="_blank" rel="noopener">3D city models · MLIT Project PLATEAU, 2025</a> · ${CC_BY} · adjusted elevation`
const HELSINKI_CREDIT = `<a href="${HELSINKI_DATASET}" target="_blank" rel="noopener">3D aerial mesh · City of Helsinki, 2024</a> · ${CC_BY}`
const PHOTOGRAPHIC_TILE_LIMIT = 12
const COVERAGE_DEBOUNCE = 160
const ONE_MIB = 1024 * 1024
// Project PLATEAU tiles incorporate Japan's geoid separation. The in-game Mapzen
// heights use ground elevation above sea level, so align both surfaces here.
const TOKYO_GEOID_METERS = 36.4

function districtAt(lat, lon) {
  let found
  let distance = Infinity
  for (const district of DISTRICTS) {
    const [west, south, east, north] = district.bounds
    if (lon < west - 0.002 || lon > east + 0.002 || lat < south - 0.002 || lat > north + 0.002) continue
    const candidate = (lat - district.lat) ** 2 + (lon - district.lon) ** 2
    if (candidate < distance) {
      found = district
      distance = candidate
    }
  }
  return found
}

function terrainOffset(district) {
  if (district.realityMesh) return Matrix4.IDENTITY
  const base = Cartesian3.fromDegrees(district.lon, district.lat)
  const lowered = Cartesian3.fromDegrees(district.lon, district.lat, -TOKYO_GEOID_METERS)
  return Matrix4.fromTranslation(Cartesian3.subtract(lowered, base, new Cartesian3()))
}

function footprintBox(tile, district) {
  // The original source region stays geographic even after the datum translation
  // turns Cesium's live bounding region into a local oriented bounding box.
  const input = tile._header?.content?.boundingVolume?.region ?? tile._header?.boundingVolume?.region
  if (!input) return undefined
  const [west, south, east, north] = input
  const width = east - west
  const height = north - south
  // Broad parent tiles hold a handful of prominent features. Keep the ordinary
  // buildings until smaller content tiles actually render in that area.
  if (district.realityMesh) {
    if (tile.geometricError > 40 || width > 0.00056 || height > 0.00030) return undefined
  } else if (width > 0.00016 || height > 0.00013 || width * height > 1.1e-8) {
    return undefined
  }
  return [west, south, east, north]
}

function boxDistance(region, lon, lat) {
  const [west, south, east, north] = region
  const x = lon - Math.max(west, Math.min(lon, east))
  const y = lat - Math.max(south, Math.min(lat, north))
  return x * x + y * y
}

export class PhotoDistricts {
  constructor(scene, onCoverage) {
    this.scene = scene
    this.onCoverage = onCoverage
    this.plateauCredit = new Credit(PLATEAU_CREDIT, true)
    this.helsinkiCredit = new Credit(HELSINKI_CREDIT, true)
    this.quality = QUALITY.balanced
    this.current = undefined
    this.visible = false
    this.label = undefined
    this.nextCoverage = 0
    // Each of these brings photos of up to 32 MB, unpacked. A phone opens fewer at a time.
    RequestScheduler.requestsByServer['assets.cms.plateau.reearth.io:443'] = byTouch ? 2 : 5
    RequestScheduler.requestsByServer['kartta.hel.fi:443'] = 6
  }

  get realityMeshVisible() {
    return this.visible && this.current?.district.realityMesh === true
  }

  setQuality(value) {
    this.quality = QUALITY[value] ?? QUALITY.balanced
    const tileset = this.current?.tileset
    if (!tileset) return
    tileset.maximumScreenSpaceError = this.quality.error
    tileset.cacheBytes = this.quality.cache * ONE_MIB
  }

  prepare(lat, lon) {
    const district = districtAt(lat, lon)
    if (!district) return
    if (this.current?.district === district && !(this.current.retryAfter <= performance.now())) return
    this.clear()
    const record = { district, regions: new Map(), textured: new Set() }
    this.current = record
    void this.load(record)
  }

  async load(record) {
    const { district } = record
    try {
      const url = district.tiles ?? `${CATALOG}/${district.code}-bldg-lod2-latest/tileset.json`
      const tileset = await Cesium3DTileset.fromUrl(url, {
        modelMatrix: terrainOffset(district),
        maximumScreenSpaceError: this.quality.error,
        cacheBytes: this.quality.cache * ONE_MIB,
        maximumCacheOverflowBytes: 96 * ONE_MIB,
        dynamicScreenSpaceError: true,
        cullRequestsWhileMoving: district.realityMesh === true,
        skipLevelOfDetail: district.realityMesh === true,
        foveatedTimeDelay: 0.16,
        enableCollision: false,
        show: false,
      })
      if (this.current !== record) {
        tileset.destroy()
        return
      }
      tileset.tileVisible.addEventListener(tile => {
        if (!(tile.content?.texturesByteLength > 0) || record.textured.has(tile)) return
        record.textured.add(tile)
        const bounds = footprintBox(tile, district)
        if (bounds) record.regions.set(tile, bounds)
        this.scene.requestRender()
      })
      tileset.tileUnload.addEventListener(tile => {
        record.textured.delete(tile)
        record.regions.delete(tile)
      })
      tileset.tileFailed.addEventListener(() => {})
      record.tileset = this.scene.primitives.add(tileset)
      this.scene.requestRender()
    } catch {
      record.retryAfter = performance.now() + 30000
    }
  }

  update(lat, lon, height) {
    const nearby = height <= this.quality.range && districtAt(lat, lon)
    if (nearby) this.prepare(lat, lon)
    const record = this.current
    const showing = Boolean(nearby && record?.district === nearby && record.tileset)
    if (record?.tileset && record.tileset.show !== showing) {
      record.tileset.show = showing
      this.scene.requestRender()
    }
    this.setVisible(showing && record.textured.size > 0)
    if (!this.visible) return
    const now = performance.now()
    if (now < this.nextCoverage) return
    this.nextCoverage = now + COVERAGE_DEBOUNCE
    const lonRadians = CesiumMath.toRadians(lon)
    const latRadians = CesiumMath.toRadians(lat)
    // Small overlapping regions are sorted by distance so nearby fades stay stable.
    const coverage = [...record.regions.values()]
      .sort((a, b) => boxDistance(a, lonRadians, latRadians) - boxDistance(b, lonRadians, latRadians))
      .slice(0, PHOTOGRAPHIC_TILE_LIMIT)
    this.onCoverage(coverage)
  }

  setVisible(value) {
    if (value === this.visible) return
    this.visible = value
    const credits = this.scene.frameState.creditDisplay
    if (value) {
      this.credit = this.current.district.realityMesh ? this.helsinkiCredit : this.plateauCredit
      credits.addStaticCredit(this.credit)
      this.label = this.current.district.name
      this.nextCoverage = 0
    } else {
      credits.removeStaticCredit(this.credit)
      this.credit = undefined
      this.label = undefined
      this.onCoverage([])
    }
    this.scene.requestRender()
  }

  clear() {
    this.setVisible(false)
    if (this.current?.tileset) this.scene.primitives.remove(this.current.tileset)
    this.current = undefined
  }

  dispose() {
    this.clear()
  }
}
