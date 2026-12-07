import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import earcut from 'earcut'
import {
  Appearance, BoundingSphere, Cartesian3, Color, ComponentDatatype, Credit,
  Geometry, GeometryAttribute, GeometryInstance, Material, Primitive, PrimitiveCollection, PrimitiveType,
} from 'cesium'

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet'
const ZOOM = 14
const TILES = 2 ** ZOOM
const MAX_LATITUDE = 85.05112878
const MERCATOR_CIRCUMFERENCE = 40075016.6856
const GRID_SIZE = 16
const STREAM_INTERVAL = 160
const MAX_REQUESTS = 3
const QUALITY = {
  low: { radius: 1, tiles: 5, cache: 9, features: 1000, height: 1500 },
  balanced: { radius: 1, tiles: 9, cache: 13, features: 2800, height: 2600 },
  high: { radius: 2, tiles: 13, cache: 18, features: 4400, height: 3400 },
}
const BUILDING_COLORS = [
  [162, 162, 151], [179, 170, 155], [158, 170, 174], [143, 154, 155],
  [168, 154, 145], [184, 172, 151], [143, 142, 138], [173, 179, 172],
]
const ROAD_WIDTHS = { motorway: 17, trunk: 14, primary: 11, secondary: 9, tertiary: 8, minor: 6, service: 4, track: 3 }
const BUILDING_CREDIT = 'Buildings and streets © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>'

const photoMaskSource = `
bool insidePhotoRegion(vec2 anchor, vec4 region) {
    return region.z > region.x && all(greaterThanEqual(anchor, region.xy)) && all(lessThanEqual(anchor, region.zw));
}
bool coveredByPhoto(vec2 anchor) {
    for (int i = 0; i < 4; ++i) {
        if (insidePhotoRegion(anchor, photoRegionsA[i]) || insidePhotoRegion(anchor, photoRegionsB[i])
            || insidePhotoRegion(anchor, photoRegionsC[i])) return true;
    }
    return false;
}
czm_material czm_getMaterial(czm_materialInput materialInput) {
    return czm_getDefaultMaterial(materialInput);
}`

const vertexShaderSource = `
in vec3 position3DHigh;
in vec3 position3DLow;
in float batchId;
in vec4 color;
in vec2 st;
in vec3 facade;
out vec4 v_color;
out vec2 v_st;
out vec3 v_facade;
out float v_distance;
void main() {
    vec4 position = czm_computePosition();
    v_color = color;
    v_st = st;
    v_facade = facade;
    v_distance = length((czm_modelViewRelativeToEye * position).xyz);
    gl_Position = czm_modelViewProjectionRelativeToEye * position;
}`

const fragmentShaderSource = `
in vec4 v_color;
in vec2 v_st;
in vec3 v_facade;
in float v_distance;
void main() {
    if (v_facade.z > 0.0 && coveredByPhoto(v_facade.xy)) discard;
    vec3 surface = v_color.rgb;
    if (v_st.y >= 0.0) {
        float style = v_facade.z;
        vec2 scale = style < 1.5 ? vec2(3.1, 3.0) : style < 2.5 ? vec2(3.1, 3.25) : vec2(2.05, 3.9);
        vec2 floorGrid = v_st / scale;
        vec2 windowCell = abs(fract(floorGrid) - vec2(0.5));
        vec2 edges = max(fwidth(floorGrid), vec2(0.005));
        vec2 opening = style < 1.5 ? vec2(0.25, 0.29) : style < 2.5 ? vec2(0.35, 0.28) : vec2(0.46, 0.42);
        vec2 windowMask = 1.0 - smoothstep(opening - edges, opening + edges, windowCell);
        float detail = 1.0 - smoothstep(0.09, 0.34, max(edges.x, edges.y));
        float glass = windowMask.x * windowMask.y * detail;
        float shade = mod(floor(floorGrid.x) * 5.0 + floor(floorGrid.y) * 3.0, 7.0) / 7.0;
        float reflectedSky = clamp((floorGrid.y + 1.0) * 0.05, 0.05, 0.36);
        vec3 reflection = surface * (0.37 + shade * 0.15) + vec3(0.04, 0.07, 0.11)
            + vec3(0.17, 0.25, 0.32) * reflectedSky;
        if (style < 1.5) {
            vec2 courses = v_st / vec2(0.31, 0.12);
            courses.x += 0.5 * mod(floor(courses.y), 2.0);
            float grout = smoothstep(0.04, 0.075, fract(courses.x)) * smoothstep(0.045, 0.09, fract(courses.y));
            float masonry = 1.0 - smoothstep(0.12, 0.35, max(fwidth(courses.x), fwidth(courses.y)));
            surface *= 1.0 - (1.0 - grout) * 0.12 * masonry;
        }
        float sill = smoothstep(0.46, 0.49, abs(fract(floorGrid.y) - 0.5));
        surface *= 1.0 - sill * 0.08 * detail;
        surface = mix(surface, reflection, glass);
    } else if (v_st.y <= -2.0) {
        float edge = smoothstep(0.42, 0.49, abs(v_st.x - 0.5));
        surface = mix(surface, vec3(0.43, 0.43, 0.39), edge * 0.7);
        float center = 1.0 - smoothstep(0.012, max(0.018, fwidth(v_st.x) + 0.012), abs(v_st.x - 0.5));
        float dash = step(0.58, fract(-v_st.y / 8.0));
        float marking = center * dash * (1.0 - smoothstep(0.02, 0.12, fwidth(v_st.x)));
        surface = mix(surface, vec3(0.78, 0.73, 0.57), marking * 0.75);
    }
    float haze = smoothstep(650.0, 5500.0, v_distance) * 0.44;
    out_FragColor = vec4(mix(surface, vec3(0.59, 0.70, 0.80), haze), 1.0);
}`

const wrapped = x => ((x % TILES) + TILES) % TILES
const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

function toTile(lat, lon) {
  return {
    x: wrapped((lon + 180) / 360 * TILES),
    y: (1 - Math.asinh(Math.tan(clamp(lat, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI / 180)) / Math.PI) / 2 * TILES,
  }
}

function localX(x, tile) {
  const offset = x - tile.x
  return (offset - Math.round(offset / TILES) * TILES) * tile.extent
}

function gridIndex(point, extent) {
  return clamp(Math.floor(point / extent * GRID_SIZE), 0, GRID_SIZE - 1)
}

function withinRing(ring, x, y) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function contains(building, x, y) {
  return x >= building.bounds[0] && y >= building.bounds[1] && x <= building.bounds[2] && y <= building.bounds[3]
    && withinRing(building.rings[0], x, y)
    && !building.rings.slice(1).some(ring => withinRing(ring, x, y))
}

function footprintBounds(ring) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of ring) {
    bounds[0] = Math.min(bounds[0], x)
    bounds[1] = Math.min(bounds[1], y)
    bounds[2] = Math.max(bounds[2], x)
    bounds[3] = Math.max(bounds[3], y)
  }
  return bounds
}

function decodedBuildings(layer, maximum) {
  if (!layer) return []
  const decoded = []
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const properties = feature.properties
    if (feature.type !== 3 || properties.hide_3d === true) continue
    const height = Number(properties.render_height) || 6
    const bottom = clamp(Number(properties.render_min_height) || 0, 0, height - 0.5)
    if (height <= 0 || height > 1100) continue
    const fallback = BUILDING_COLORS[(Math.abs(feature.id ?? i) % BUILDING_COLORS.length)]
    const taggedColor = typeof properties.colour === 'string' ? Color.fromCssColorString(properties.colour) : undefined
    const color = taggedColor ? [
      Math.round(56 + taggedColor.red * 151), Math.round(56 + taggedColor.green * 151), Math.round(58 + taggedColor.blue * 151),
    ] : fallback
    for (const polygon of classifyRings(feature.loadGeometry())) {
      const rings = polygon.map(ring => ring.slice(0, -1)).filter(ring => ring.length > 2)
      if (!rings.length) continue
      const bounds = footprintBounds(rings[0])
      const x = (bounds[0] + bounds[2]) / 2
      const y = (bounds[1] + bounds[3]) / 2
      // Adjacent vector tiles contain a small overlap. Assign each footprint to its center tile.
      if (x < 0 || x >= layer.extent || y < 0 || y >= layer.extent) continue
      const area = (bounds[2] - bounds[0]) * (bounds[3] - bounds[1])
      decoded.push({ rings, bounds, x, y, color, bottom, height, prominence: height * Math.sqrt(area) })
    }
  }
  if (decoded.length > maximum) {
    decoded.sort((a, b) => b.prominence - a.prominence)
    decoded.length = maximum
  }
  return decoded
}

function buildingAltitude(building, tile, groundAt) {
  const ground = groundAt(building.x / tile.extent, building.y / tile.extent)
  return {
    floor: ground + building.bottom,
    roof: ground + building.height,
    // Embed the main building slightly in the terrain so sloped lots have a foundation.
    wallBase: ground + (building.bottom === 0 ? -2 : building.bottom),
  }
}

function geometryBuilder(tile) {
  const positions = []
  const coords = []
  const colors = []
  const facade = []
  const indices = []
  const scratch = new Cartesian3()
  const tileScale = 1 / (TILES * tile.extent)
  const middleLatitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 0.5) / TILES)))
  const metersPerUnit = MERCATOR_CIRCUMFERENCE * tileScale * Math.cos(middleLatitude)
  let anchorLon = 0
  let anchorLat = 0
  let facadeType = 0

  function vertex(x, y, altitude, shade, color, u = 0, v = -1) {
    const lon = 2 * Math.PI * ((tile.x * tile.extent + x) * tileScale - 0.5)
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y * tile.extent + y) * tileScale)))
    Cartesian3.fromRadians(lon, lat, altitude, undefined, scratch)
    const index = positions.length / 3
    positions.push(scratch.x, scratch.y, scratch.z)
    coords.push(u, v)
    colors.push(Math.round(color[0] * shade), Math.round(color[1] * shade), Math.round(color[2] * shade), 255)
    facade.push(anchorLon, anchorLat, facadeType)
    return index
  }

  function footprint(item) {
    anchorLon = 2 * Math.PI * ((tile.x * tile.extent + item.x) * tileScale - 0.5)
    anchorLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y * tile.extent + item.y) * tileScale)))
    facadeType = item.height <= 15 ? 1 : item.height < 48 ? 2 : 3
    const start = positions.length / 3
    const roofPoints = []
    const holes = []
    for (const [ringIndex, ring] of item.rings.entries()) {
      if (ringIndex) holes.push(roofPoints.length / 2)
      for (const point of ring) {
        roofPoints.push(point.x, point.y)
        vertex(point.x, point.y, item.roof, 1.05, item.color)
      }
    }
    for (const index of earcut(roofPoints, holes)) indices.push(start + index)
    for (const ring of item.rings) {
      let u = 0
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const distance = Math.hypot(dx, dy)
        if (!distance) continue
        const width = distance * metersPerUnit
        const height = item.roof - item.floor
        const shade = 0.78 + (dx * 0.12 - dy * 0.15) / distance
        const index = vertex(a.x, a.y, item.wallBase, shade, item.color, u, 0)
        vertex(b.x, b.y, item.wallBase, shade, item.color, u + width, 0)
        vertex(b.x, b.y, item.roof, shade, item.color, u + width, height)
        vertex(a.x, a.y, item.roof, shade, item.color, u, height)
        indices.push(index, index + 1, index + 2, index, index + 2, index + 3)
        u += width
      }
    }
    facadeType = 0
  }

  function road(line, width, raise, color, groundAt) {
    const halfWidth = width / (2 * metersPerUnit)
    let travel = 0
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]
      const b = line[i]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const length = Math.hypot(dx, dy)
      if (!length) continue
      const distance = length * metersPerUnit
      const pieces = Math.ceil(distance / 44)
      const ox = -dy / length * halfWidth
      const oy = dx / length * halfWidth
      for (let part = 0; part < pieces; part++) {
        const sx = a.x + dx * part / pieces
        const sy = a.y + dy * part / pieces
        const tx = a.x + dx * (part + 1) / pieces
        const ty = a.y + dy * (part + 1) / pieces
        const cx = (sx + tx) / 2
        const cy = (sy + ty) / 2
        if (cx < 0 || cy < 0 || cx >= tile.extent || cy >= tile.extent) continue
        const z0 = groundAt(sx / tile.extent, sy / tile.extent) + raise
        const z1 = groundAt(tx / tile.extent, ty / tile.extent) + raise
        const dash0 = width >= 8 ? -2 - travel - distance * part / pieces : -1
        const dash1 = width >= 8 ? -2 - travel - distance * (part + 1) / pieces : -1
        const index = vertex(sx + ox, sy + oy, z0, 1, color, 0, dash0)
        vertex(sx - ox, sy - oy, z0, 1, color, 1, dash0)
        vertex(tx - ox, ty - oy, z1, 1, color, 1, dash1)
        vertex(tx + ox, ty + oy, z1, 1, color, 0, dash1)
        indices.push(index, index + 1, index + 2, index, index + 2, index + 3)
        if (raise > 2.5) {
          const deck = vertex(sx + ox, sy + oy, z0 - 0.85, 0.63, color)
          vertex(tx + ox, ty + oy, z1 - 0.85, 0.63, color)
          vertex(tx + ox, ty + oy, z1, 0.79, color)
          vertex(sx + ox, sy + oy, z0, 0.79, color)
          vertex(sx - ox, sy - oy, z0 - 0.85, 0.63, color)
          vertex(tx - ox, ty - oy, z1 - 0.85, 0.63, color)
          vertex(tx - ox, ty - oy, z1, 0.79, color)
          vertex(sx - ox, sy - oy, z0, 0.79, color)
          indices.push(deck, deck + 1, deck + 2, deck, deck + 2, deck + 3,
            deck + 4, deck + 5, deck + 6, deck + 4, deck + 6, deck + 7)
        }
      }
      travel += distance
    }
  }

  function finish() {
    if (!indices.length) return undefined
    const values = new Float64Array(positions)
    return new Geometry({
      attributes: {
        position: new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values }),
        st: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(coords) }),
        color: new GeometryAttribute({ componentDatatype: ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: new Uint8Array(colors) }),
        facade: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: new Float32Array(facade) }),
      },
      indices: values.length / 3 > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
      primitiveType: PrimitiveType.TRIANGLES,
      boundingSphere: BoundingSphere.fromVertices(values),
    })
  }

  return { footprint, road, finish }
}

function addStreets(layer, mesh, groundAt) {
  if (!layer) return
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const width = ROAD_WIDTHS[tags.class]
    if (feature.type !== 2 || !Number.isFinite(width) || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    const raise = tags.brunnel === 'bridge' ? clamp(Number(tags.layer) * 4.2 || 4.2, 3.6, 14) : 0.45
    const color = tags.class === 'track' || ['dirt', 'gravel', 'ground', 'unpaved'].includes(tags.surface)
      ? [123, 106, 85] : [89, 93, 96]
    for (const line of feature.loadGeometry()) mesh.road(line, width, raise, color, groundAt)
  }
}

function buildTile(data, tile, groundAt, maxFeatures, material) {
  const vector = new VectorTile(new PbfReader(data))
  const buildingLayer = vector.layers.building
  tile.extent = buildingLayer?.extent ?? vector.layers.transportation?.extent ?? 4096
  tile.cells = Array.from({ length: GRID_SIZE * GRID_SIZE }, () => [])
  tile.maxRoof = -Infinity
  const mesh = geometryBuilder(tile)
  for (const shape of decodedBuildings(buildingLayer, maxFeatures)) {
    const building = Object.assign(shape, buildingAltitude(shape, tile, groundAt))
    const [left, top, right, bottom] = building.bounds.map(value => gridIndex(value, tile.extent))
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) tile.cells[y * GRID_SIZE + x].push(building)
    }
    tile.maxRoof = Math.max(tile.maxRoof, building.roof)
    mesh.footprint(building)
  }
  addStreets(vector.layers.transportation, mesh, groundAt)
  const geometry = mesh.finish()
  if (!geometry) return undefined
  return new Primitive({
    geometryInstances: new GeometryInstance({ geometry }),
    appearance: new Appearance({
      material,
      vertexShaderSource,
      fragmentShaderSource,
      translucent: false,
      renderState: { depthTest: { enabled: true }, depthMask: true },
    }),
    asynchronous: false,
    allowPicking: false,
    compressVertices: false,
    vertexCacheOptimize: false,
  })
}

function intersectWall(building, ax, ay, bx, by, z0, z1, best) {
  if (contains(building, ax, ay)) return best
  const vx = bx - ax
  const vy = by - ay
  for (const ring of building.rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const wx = b.x - a.x
      const wy = b.y - a.y
      const denominator = vx * wy - vy * wx
      if (Math.abs(denominator) < 1e-8) continue
      const dx = a.x - ax
      const dy = a.y - ay
      const along = (dx * wy - dy * wx) / denominator
      const edge = (dx * vy - dy * vx) / denominator
      if (along < 0 || along >= best || edge < 0 || edge > 1) continue
      const altitude = z0 + (z1 - z0) * along
      if (altitude + 1.5 < building.floor || altitude >= building.roof - 0.1) continue
      const after = along + 0.00001
      if (contains(building, ax + vx * after, ay + vy * after)) best = along
    }
  }
  return best
}

export class CityBuildings {
  constructor(scene, loadGroundSampler) {
    this.scene = scene
    this.loadGroundSampler = loadGroundSampler
    this.layers = scene.primitives.add(new PrimitiveCollection({ show: false }))
    this.credit = new Credit(BUILDING_CREDIT, true)
    this.photoMask = new Material({
      fabric: {
        type: 'EarthZoomiesPhotoMask',
        uniforms: {
          photoRegionsA: Array(16).fill(0),
          photoRegionsB: Array(16).fill(0),
          photoRegionsC: Array(16).fill(0),
        },
        source: photoMaskSource,
      },
      translucent: false,
    })
    this.coverageKey = ''
    this.coverageValues = new Float64Array(48)
    this.config = QUALITY.balanced
    this.tiles = new Map()
    this.wanted = new Set()
    this.pending = 0
    this.nextUpdate = 0
  }

  setQuality(value) {
    const config = QUALITY[value] ?? QUALITY.balanced
    if (config === this.config) return
    this.config = config
    // Rebuild tiles only when the user changes the graphics profile.
    for (const tile of this.tiles.values()) this.remove(tile)
    this.nextUpdate = 0
  }

  setPhotoCoverage(regions) {
    const key = regions.join('|')
    if (key === this.coverageKey) return
    this.coverageKey = key
    const values = this.coverageValues
    values.fill(0)
    for (const [index, region] of regions.entries()) values.set(region, index * 4)
    const uniforms = this.photoMask.uniforms
    for (let i = 0; i < 16; i++) {
      uniforms.photoRegionsA[i] = values[i]
      uniforms.photoRegionsB[i] = values[i + 16]
      uniforms.photoRegionsC[i] = values[i + 32]
    }
    this.scene.requestRender()
  }

  async source() {
    if (!this.sourcePromise) {
      this.sourcePromise = fetch(import.meta.env?.VITE_OPENFREEMAP_TILEJSON || TILEJSON_URL,
        { signal: AbortSignal.timeout(8000) })
        .then(async response => {
          if (!response.ok) throw new Error('City tile metadata is unavailable')
          const { tiles } = await response.json()
          if (typeof tiles?.[0] !== 'string') throw new Error('City tile metadata is incomplete')
          return tiles[0]
        })
        .catch(error => { this.sourcePromise = undefined; throw error })
    }
    return this.sourcePromise
  }

  async bundledTiles() {
    if (!this.bundledPromise) {
      this.bundledPromise = fetch(`${import.meta.env.BASE_URL}world/buildings/tiles.json`)
        .then(async response => response.ok ? response.json() : undefined)
        .then(manifest => ({
          tiles: new Set(manifest?.zoom === ZOOM && Array.isArray(manifest.tiles) ? manifest.tiles : []),
          elevations: manifest?.elevations ?? {},
        }))
        .catch(() => ({ tiles: new Set(), elevations: {} }))
    }
    return this.bundledPromise
  }

  async loadVector(tile) {
    const manifest = await this.bundledTiles()
    const options = { signal: tile.controller.signal }
    if (manifest.tiles.has(tile.key)) {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}world/buildings/${tile.key}.pbf`, options)
        if (response.ok && !response.headers.get('Content-Type')?.includes('text/html')) {
          return { data: new Uint8Array(await response.arrayBuffer()), bundled: true, elevation: manifest.elevations[tile.key] }
        }
      } catch {
        if (tile.controller.signal.aborted) throw new Error('City tile loading canceled')
      }
    }
    const template = await this.source()
    const url = template.replace('{z}', ZOOM).replace('{x}', tile.x).replace('{y}', tile.y)
    const response = await fetch(url, options)
    if (!response.ok) throw new Error('City tile is unavailable')
    return { data: new Uint8Array(await response.arrayBuffer()), bundled: false }
  }

  async load(tile) {
    this.pending++
    let terrainTimer
    try {
      const { data, bundled, elevation } = await this.loadVector(tile)
      const pendingSample = this.loadGroundSampler(tile.x, tile.y, ZOOM)
      // A bundled city stays playable while the live terrain provider is offline.
      const sample = bundled
        ? await Promise.race([pendingSample, new Promise(resolve => {
          terrainTimer = setTimeout(() => resolve(() => Number.isFinite(elevation) ? elevation : 0), 1100)
        })])
        : await pendingSample
      if (tile.controller.signal.aborted || !this.wanted.has(tile.key)) {
        this.remove(tile)
        return
      }
      const primitive = buildTile(data, tile, sample, this.config.features, this.photoMask)
      if (primitive) tile.primitive = this.layers.add(primitive)
      tile.ready = true
      this.scene.requestRender()
    } catch {
      if (this.tiles.get(tile.key) === tile) tile.retryAfter = performance.now() + 25000
    } finally {
      clearTimeout(terrainTimer)
      this.pending--
    }
  }

  setRendering(render) {
    this.renderEnabled = render
    const visible = Boolean(render && this.inRange)
    if (this.layers.show !== visible) {
      this.layers.show = visible
      const credits = this.scene.frameState.creditDisplay
      if (visible) credits.addStaticCredit(this.credit)
      else credits.removeStaticCredit(this.credit)
      this.scene.requestRender()
    }
  }

  update(lat, lon, height) {
    this.inRange = height <= this.config.height && Math.abs(lat) < MAX_LATITUDE
    this.setRendering(this.renderEnabled !== false)
    if (!this.inRange) return
    const now = performance.now()
    if (now < this.nextUpdate) return
    this.nextUpdate = now + STREAM_INTERVAL
    const center = toTile(lat, lon)
    const tileX = Math.floor(center.x)
    const tileY = Math.floor(center.y)
    const candidates = []
    for (let dy = -this.config.radius; dy <= this.config.radius; dy++) {
      const y = tileY + dy
      if (y < 0 || y >= TILES) continue
      for (let dx = -this.config.radius; dx <= this.config.radius; dx++) {
        const x = wrapped(tileX + dx)
        candidates.push({ x, y, key: `${x}/${y}`, distance: (tileX + dx + 0.5 - center.x) ** 2 + (y + 0.5 - center.y) ** 2 })
      }
    }
    candidates.sort((a, b) => a.distance - b.distance)
    candidates.length = Math.min(candidates.length, this.config.tiles)
    this.wanted = new Set(candidates.map(tile => tile.key))
    for (const tile of this.tiles.values()) {
      const wanted = this.wanted.has(tile.key)
      if (tile.primitive) tile.primitive.show = wanted
      if (!wanted && !tile.ready) this.remove(tile)
    }
    for (const tile of candidates) {
      const existing = this.tiles.get(tile.key)
      if (existing && !(existing.retryAfter <= now)) {
        existing.used = now
        continue
      }
      if (this.pending >= MAX_REQUESTS) continue
      if (existing) this.remove(existing)
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 10000)
      const record = { ...tile, used: now, controller }
      this.tiles.set(tile.key, record)
      void this.load(record).finally(() => clearTimeout(timeout))
    }
    const cached = [...this.tiles.values()].filter(tile => !this.wanted.has(tile.key)).sort((a, b) => a.used - b.used)
    for (const tile of cached) {
      if (this.tiles.size <= this.config.cache) break
      this.remove(tile)
    }
  }

  remove(tile) {
    if (this.tiles.get(tile.key) !== tile) return
    tile.controller.abort()
    if (tile.primitive) this.layers.remove(tile.primitive)
    this.tiles.delete(tile.key)
  }

  getRoof(lat, lon) {
    if (!this.inRange) return undefined
    const point = toTile(lat, lon)
    let roof
    for (const tile of this.tiles.values()) {
      if (!tile.ready || !this.wanted.has(tile.key)) continue
      const x = localX(point.x, tile)
      const y = (point.y - tile.y) * tile.extent
      const buffer = tile.extent * 0.18
      if (x < -buffer || y < -buffer || x > tile.extent + buffer || y > tile.extent + buffer) continue
      const cell = tile.cells[gridIndex(y, tile.extent) * GRID_SIZE + gridIndex(x, tile.extent)]
      for (const building of cell) {
        if (contains(building, x, y)) roof = Math.max(roof ?? -Infinity, building.roof)
      }
    }
    return roof
  }

  trace(from, to) {
    if (!this.inRange || (from.lat === to.lat && from.lon === to.lon)) return undefined
    const start = toTile(from.lat, from.lon)
    const end = toTile(to.lat, to.lon)
    let best = 1 + 1e-8
    for (const tile of this.tiles.values()) {
      if (!tile.ready || !this.wanted.has(tile.key) || Math.min(from.altitude, to.altitude) >= tile.maxRoof) continue
      const ax = localX(start.x, tile)
      const ay = (start.y - tile.y) * tile.extent
      const bx = localX(end.x, tile)
      const by = (end.y - tile.y) * tile.extent
      const buffer = tile.extent * 0.18
      if (Math.max(ax, bx) < -buffer || Math.max(ay, by) < -buffer
        || Math.min(ax, bx) > tile.extent + buffer || Math.min(ay, by) > tile.extent + buffer) continue
      const lowX = gridIndex(Math.min(ax, bx), tile.extent)
      const lowY = gridIndex(Math.min(ay, by), tile.extent)
      const highX = gridIndex(Math.max(ax, bx), tile.extent)
      const highY = gridIndex(Math.max(ay, by), tile.extent)
      const checked = new Set()
      for (let y = lowY; y <= highY; y++) {
        for (let x = lowX; x <= highX; x++) {
          for (const building of tile.cells[y * GRID_SIZE + x]) {
            if (checked.has(building)) continue
            checked.add(building)
            best = intersectWall(building, ax, ay, bx, by, from.altitude, to.altitude, best)
          }
        }
      }
    }
    return best <= 1 ? { fraction: best } : undefined
  }

  dispose() {
    for (const tile of this.tiles.values()) this.remove(tile)
    if (this.layers.show) this.scene.frameState.creditDisplay.removeStaticCredit(this.credit)
    this.scene.primitives.remove(this.layers)
    this.photoMask.destroy()
  }
}
