import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import earcut from 'earcut'
import { cityFragmentShader } from './city-material.js'
import {
  Appearance, BoundingSphere, Cartesian2, Cartesian3, Color, ComponentDatatype, Credit,
  Geometry, GeometryAttribute, GeometryInstance, GroundPrimitive, Material, Primitive, PrimitiveCollection, PrimitiveType,
} from 'cesium'
import { buildVegetation, makeRoadClearance, treeSites } from './vegetation.js'
import { buildGroundCover, createGroundCoverMaterials } from './ground-detail.js'

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet'
const ZOOM = 14
const TILES = 2 ** ZOOM
const MAX_LATITUDE = 85.05112878
const MERCATOR_CIRCUMFERENCE = 40075016.6856
const GRID_SIZE = 16
const STREAM_INTERVAL = 160
const MAX_REQUESTS = 3
const BODY_HEIGHT = 1.5
const WALL_CLEARANCE = 0.46
const ROOF_TOLERANCE = 0.1
const QUALITY = {
  low: { radius: 1, tiles: 5, cache: 9, features: 1000, height: 1500 },
  balanced: { radius: 1, tiles: 9, cache: 13, features: 2800, height: 2600 },
  high: { radius: 2, tiles: 13, cache: 18, features: 4400, height: 3400 },
}
const BUILDING_COLORS = [
  [162, 162, 151], [179, 170, 155], [158, 170, 174], [143, 154, 155],
  [168, 154, 145], [184, 172, 151], [143, 142, 138], [173, 179, 172],
]
const ROOF_COLORS = [[71, 74, 80], [86, 79, 73], [105, 99, 90], [72, 83, 89], [95, 73, 68]]
const ROAD_WIDTHS = { motorway: 17, trunk: 14, primary: 11, secondary: 9, tertiary: 8, minor: 6, service: 4, track: 3 }
const FOOTPATH_WIDTHS = { pedestrian: 4.2, footway: 1.55, cycleway: 2.45, path: 1.20, steps: 1.30 }
const ROOF_COORDINATE = -8192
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
vec4 buildingRoofPhoto(vec2 anchor, vec2 offset) {
    if (roofAtlasStrength <= 0.0) return vec4(0.0);
    vec2 uv = ((anchor - roofAtlasOrigin) + offset - roofAtlasResidual) / roofAtlasSpan;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);
    vec3 color = texture(roofAtlasImage, uv).rgb;
    // Cesium supplies a temporary white texture until image upload completes.
    float ready = (1.0 - step(0.998, min(color.r, min(color.g, color.b))))
        * step(0.007, max(color.r, max(color.g, color.b)));
    return vec4(color, ready * roofAtlasStrength);
}
vec2 cityAtlasUv(float tile, vec2 uv, float normalRow) {
    vec2 cell = vec2(mod(tile, 3.0), 3.0 - floor(tile / 3.0) - normalRow);
    // The eight-pixel wrap gutter keeps bilinear samples inside their material.
    return (cell + (vec2(8.0) + fract(uv) * 384.0) / 400.0) / vec2(3.0, 4.0);
}
vec3 shadePhotoSurface(vec3 base, vec2 uv, float tile, float distance, float blend) {
    if (cityMaterialReady <= 0.0 || distance > 230.0) return base;
    vec2 projected = fwidth(uv);
    float detail = (1.0 - smoothstep(0.08, 0.21, max(projected.x, projected.y)))
        * (1.0 - smoothstep(76.0, 230.0, distance));
    if (detail < 0.002) return base;
    vec3 photo = texture(cityMaterialAtlas, cityAtlasUv(tile, uv, 0.0)).rgb;
    if (min(photo.r, min(photo.g, photo.b)) > 0.998) return base;
    vec3 normal = texture(cityMaterialAtlas, cityAtlasUv(tile, uv, 2.0)).rgb * 2.0 - 1.0;
    vec3 light = normalize(vec3(-0.40, 0.48, 0.80));
    float relief = 0.78 + 0.29 * max(0.0, dot(normalize(normal), light));
    float brightness = dot(base, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = mix(vec3(1.0), base / max(brightness, 0.06), 0.58);
    vec3 litPhoto = photo * tint * relief * (0.57 + 0.69 * brightness);
    return mix(base, litPhoto, detail * blend);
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
in vec2 geographic;
out vec4 v_color;
out vec2 v_st;
flat out vec3 v_facade;
out vec2 v_geographic;
out vec3 v_eyePosition;
void main() {
    vec4 position = czm_computePosition();
    v_color = color;
    v_st = st;
    v_facade = facade;
    v_geographic = geographic;
    v_eyePosition = (czm_modelViewRelativeToEye * position).xyz;
    gl_Position = czm_modelViewProjectionRelativeToEye * position;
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

function roofHeightAt(building, x, y) {
  if (!building.gable) return building.roof
  for (const [a, b, c] of building.gable.triangles) {
    const divisor = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y)
    const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / divisor
    const v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / divisor
    const w = 1 - u - v
    if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) return u * a.z + v * b.z + w * c.z
  }
  return building.gable.eave
}

function intersectsBody(building, altitude, x, y) {
  return altitude + BODY_HEIGHT > building.floor && altitude < roofHeightAt(building, x, y) - ROOF_TOLERANCE
}

function fromTilePosition(tile, x, y) {
  const tileX = wrapped(tile.x + x / tile.extent)
  const tileY = tile.y + y / tile.extent
  return {
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * tileY / TILES))) * 180 / Math.PI,
    lon: tileX / TILES * 360 - 180,
  }
}

function escapeCandidates(hit, point) {
  const { tile, building, x, y } = hit
  const meter = MERCATOR_CIRCUMFERENCE * Math.cos(point.lat * Math.PI / 180) / (TILES * tile.extent)
  const clearance = WALL_CLEARANCE / meter
  const options = []
  for (const ring of building.rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const edgeLength = Math.hypot(dx, dy)
      if (!edgeLength) continue
      const projection = clamp(((x - a.x) * dx + (y - a.y) * dy) / edgeLength ** 2, 0, 1)
      const onEdgeX = a.x + dx * projection
      const onEdgeY = a.y + dy * projection
      let nx = -dy / edgeLength
      let ny = dx / edgeLength
      if ((x - onEdgeX) * nx + (y - onEdgeY) * ny > 0) {
        nx = -nx
        ny = -ny
      }
      const exitX = onEdgeX + clearance * nx
      const exitY = onEdgeY + clearance * ny
      if (contains(building, exitX, exitY)) continue
      options.push({
        ...fromTilePosition(tile, exitX, exitY), altitude: point.altitude, normalEast: nx, normalNorth: -ny,
        distance: Math.hypot(exitX - x, exitY - y) * meter,
      })
    }
  }
  return options.sort((a, b) => a.distance - b.distance).slice(0, 5)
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
      const seed = (Math.abs(feature.id ?? i) % 113) / 113
      decoded.push({ rings, bounds, x, y, color, bottom, height, seed, prominence: height * Math.sqrt(area) })
    }
  }
  if (decoded.length > maximum) {
    decoded.sort((a, b) => b.prominence - a.prominence)
    decoded.length = maximum
  }
  return decoded
}

function gableRoof(building, tile, roof) {
  const ring = building.rings[0]
  if (building.rings.length !== 1 || ring.length !== 4 || building.bottom !== 0
    || building.height < 4 || building.height > 8.25) return undefined
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 0.5) / TILES)))
  const meter = MERCATOR_CIRCUMFERENCE * Math.cos(latitude) / (TILES * tile.extent)
  const edges = ring.map((p, i) => {
    const next = ring[(i + 1) % 4]
    return [next.x - p.x, next.y - p.y]
  })
  const lengths = edges.map(edge => Math.hypot(...edge))
  const width = Math.min((lengths[0] + lengths[2]) / 2, (lengths[1] + lengths[3]) / 2) * meter
  const length = lengths.reduce((total, value) => total + value * meter / 2, 0) - width
  if (width < 4 || width * length > 480) return undefined
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    const dot = edges[i][0] * edges[j][0] + edges[i][1] * edges[j][1]
    if (Math.abs(dot) > lengths[i] * lengths[j] * 0.21) return undefined
  }
  const axis = lengths[0] + lengths[2] > lengths[1] + lengths[3] ? 0 : 1
  const eave = roof - Math.min(building.height * 0.36, clamp(width * 0.18, 0.9, 2.4))
  const [a, b, c, d] = ring.map((_, index) => {
    const point = ring[(index + axis) % 4]
    return { x: point.x, y: point.y, z: eave }
  })
  const ridgeA = { x: (a.x + d.x) / 2, y: (a.y + d.y) / 2, z: roof }
  const ridgeB = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2, z: roof }
  return {
    eave,
    walls: [a, b, ridgeB, c, d, ridgeA],
    triangles: [[a, b, ridgeB], [a, ridgeB, ridgeA], [ridgeA, ridgeB, c], [ridgeA, c, d]],
  }
}

function buildingAltitude(building, tile, groundAt) {
  const ground = groundAt(building.x / tile.extent, building.y / tile.extent)
  const roof = ground + building.height
  return {
    floor: ground + building.bottom,
    roof,
    gable: gableRoof(building, tile, roof),
    // Embed the main building slightly in the terrain so sloped lots have a foundation.
    wallBase: ground + (building.bottom === 0 ? -2 : building.bottom),
  }
}

function roadJoin(normal, adjacent) {
  if (!adjacent) return normal
  const x = normal.x + adjacent.x
  const y = normal.y + adjacent.y
  const scale = Math.hypot(x, y)
  if (scale < 0.5) return normal
  const miter = Math.max(scale * 0.65, x * normal.x + y * normal.y)
  return { x: x / miter, y: y / miter }
}

function geometryBuilder(tile) {
  const positions = []
  const coords = []
  const colors = []
  const facade = []
  const geographic = []
  const indices = []
  const scratch = new Cartesian3()
  const tileScale = 1 / (TILES * tile.extent)
  const middleLatitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 0.5) / TILES)))
  const metersPerUnit = MERCATOR_CIRCUMFERENCE * tileScale * Math.cos(middleLatitude)
  let anchorLon = 0
  let anchorLat = 0
  let facadeType = 0

  function vertex(x, y, altitude, shade, color, u = 0, v = ROOF_COORDINATE) {
    const lon = 2 * Math.PI * ((tile.x * tile.extent + x) * tileScale - 0.5)
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y * tile.extent + y) * tileScale)))
    Cartesian3.fromRadians(lon, lat, altitude, undefined, scratch)
    const index = positions.length / 3
    positions.push(scratch.x, scratch.y, scratch.z)
    coords.push(u, v)
    colors.push(Math.round(color[0] * shade), Math.round(color[1] * shade), Math.round(color[2] * shade), 255)
    facade.push(anchorLon, anchorLat, facadeType)
    geographic.push(facadeType > 0 ? lon - Math.fround(anchorLon) : 0,
      facadeType > 0 ? lat - Math.fround(anchorLat) : 0)
    return index
  }

  function footprint(item) {
    anchorLon = 2 * Math.PI * ((tile.x * tile.extent + item.x) * tileScale - 0.5)
    anchorLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y * tile.extent + item.y) * tileScale)))
    const width = (item.bounds[2] - item.bounds[0]) * metersPerUnit
    const depth = (item.bounds[3] - item.bounds[1]) * metersPerUnit
    facadeType = item.height <= 13 && Math.max(width, depth) < 26 ? 1
      : item.height < 18 && Math.min(width, depth) > 22 ? 5
        : item.height < 42 ? 2
          : item.seed < 0.30 ? 4 : 3
    if (item.gable) {
      const roofColor = ROOF_COLORS[Math.floor(Math.abs(item.x * 0.7 + item.y * 1.8)) % ROOF_COLORS.length]
      for (const [index, triangle] of item.gable.triangles.entries()) {
        for (const point of triangle) indices.push(vertex(point.x, point.y, point.z, index < 2 ? 1.1 : 0.80, roofColor))
      }
    } else {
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
    }
    for (const ring of item.gable ? [item.gable.walls] : item.rings) {
      let u = 0
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const distance = Math.hypot(dx, dy)
        if (!distance) continue
        const width = distance * metersPerUnit
        const topA = a.z ?? item.roof
        const topB = b.z ?? item.roof
        const shade = 0.76 + (dx * 0.15 - dy * 0.18) / distance
        const base = item.wallBase - item.floor
        const index = vertex(a.x, a.y, item.wallBase, shade, item.color, u, base)
        vertex(b.x, b.y, item.wallBase, shade, item.color, u + width, base)
        vertex(b.x, b.y, topB, shade, item.color, u + width, topB - item.floor)
        vertex(a.x, a.y, topA, shade, item.color, u, topA - item.floor)
        indices.push(index, index + 1, index + 2, index, index + 2, index + 3)
        u += width
      }
    }
    facadeType = 0
  }

  function road(line, { width, shoulder, raise, color, role }, groundAt) {
    const halfWidth = width * 0.5 + shoulder
    const offset = halfWidth / metersPerUnit
    const normals = line.slice(1).map((b, index) => {
      const a = line[index]
      const length = Math.hypot(b.x - a.x, b.y - a.y)
      return length ? { x: (a.y - b.y) / length, y: (b.x - a.x) / length } : undefined
    })
    anchorLon = width * 0.5
    anchorLat = shoulder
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
      const normal = normals[i - 1]
      for (let part = 0; part < pieces; part++) {
        const sx = a.x + dx * part / pieces
        const sy = a.y + dy * part / pieces
        const tx = a.x + dx * (part + 1) / pieces
        const ty = a.y + dy * (part + 1) / pieces
        const cx = (sx + tx) / 2
        const cy = (sy + ty) / 2
        if (cx < 0 || cy < 0 || cx >= tile.extent || cy >= tile.extent) continue
        const from = part === 0 ? roadJoin(normal, normals[i - 2]) : normal
        const to = part === pieces - 1 ? roadJoin(normal, normals[i]) : normal
        const ox = from.x * offset
        const oy = from.y * offset
        const px = to.x * offset
        const py = to.y * offset
        const z0 = groundAt(sx / tile.extent, sy / tile.extent) + raise
        const z1 = groundAt(tx / tile.extent, ty / tile.extent) + raise
        const dash0 = -3 - travel - distance * part / pieces
        const dash1 = -3 - travel - distance * (part + 1) / pieces
        facadeType = -role
        const index = vertex(sx + ox, sy + oy, z0, 1, color, -halfWidth, dash0)
        vertex(sx - ox, sy - oy, z0, 1, color, halfWidth, dash0)
        vertex(tx - px, ty - py, z1, 1, color, halfWidth, dash1)
        vertex(tx + px, ty + py, z1, 1, color, -halfWidth, dash1)
        indices.push(index, index + 1, index + 2, index, index + 2, index + 3)
        if (raise > 2.5) {
          facadeType = 0
          const deck = vertex(sx + ox, sy + oy, z0 - 0.85, 0.63, color)
          vertex(tx + px, ty + py, z1 - 0.85, 0.63, color)
          vertex(tx + px, ty + py, z1, 0.79, color)
          vertex(sx + ox, sy + oy, z0, 0.79, color)
          vertex(sx - ox, sy - oy, z0 - 0.85, 0.63, color)
          vertex(tx - px, ty - py, z1 - 0.85, 0.63, color)
          vertex(tx - px, ty - py, z1, 0.79, color)
          vertex(sx - ox, sy - oy, z0, 0.79, color)
          indices.push(deck, deck + 1, deck + 2, deck, deck + 2, deck + 3,
            deck + 4, deck + 5, deck + 6, deck + 4, deck + 6, deck + 7)
        }
      }
      travel += distance
    }
    facadeType = 0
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
        geographic: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(geographic) }),
      },
      indices: values.length / 3 > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
      primitiveType: PrimitiveType.TRIANGLES,
      boundingSphere: BoundingSphere.fromVertices(values),
    })
  }

  return { footprint, road, finish }
}

function addStreets(layer, mesh, groundAt, streetDensity, northAmericanPaint) {
  if (!layer) return
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const walking = tags.class === 'path'
    const width = walking ? FOOTPATH_WIDTHS[tags.subclass] : ROAD_WIDTHS[tags.class]
    if (feature.type !== 2 || !Number.isFinite(width) || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    const raised = tags.brunnel === 'bridge'
    const raise = raised ? clamp(Number(tags.layer) * 4.2 || 4.2, 3.6, 14) : 0.095 + width * 0.004
    const dirt = tags.class === 'track' || ['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(tags.surface)
    const role = dirt ? 3 : walking ? 4 : width < 8 ? 2 : northAmericanPaint && !tags.oneway ? 1 : 5
    const shoulder = streetDensity > 190 && !raised && !dirt && width >= 6
      && !['motorway', 'trunk'].includes(tags.class) ? Math.min(2.2, 0.65 + width * 0.105) : 0
    const color = dirt ? [122, 106, 85] : walking ? [128, 124, 113] : [89, 93, 96]
    for (const line of feature.loadGeometry()) mesh.road(line, { width, shoulder, raise, color, role }, groundAt)
  }
}

function suburbanYardTrees(buildings, tile, metersPerUnit, groundAt, occupied, existingTrees, budget) {
  if (budget <= 0 || !buildings.length) return []
  const extras = []
  const seen = new Set()
  for (const t of existingTrees) {
    seen.add(`${Math.floor(t.x * metersPerUnit / 10)}/${Math.floor(t.y * metersPerUnit / 10)}`)
  }
  const extent = tile.extent
  for (let i = 0; i < buildings.length && extras.length < budget; i++) {
    const b = buildings[i]
    if (b.height > 12) continue
    const halfW = (b.bounds[2] - b.bounds[0]) * 0.5
    const halfH = (b.bounds[3] - b.bounds[1]) * 0.5
    const spanMeters = Math.max(halfW, halfH) * 2 * metersPerUnit
    if (spanMeters < 5 || spanMeters > 34) continue
    // Deterministically scatter 1-2 yard trees around each suburban home footprint.
    const count = b.seed > 0.38 ? 2 : 1
    for (let k = 0; k < count && extras.length < budget; k++) {
      const angle = (b.seed * 19.7 + k * 2.65 + (i % 7) * 0.89) % (Math.PI * 2)
      const distMeters = Math.max(halfW, halfH) * metersPerUnit + 4.8 + ((b.seed * 31 + k * 13) % 1) * 7.5
      const distUnits = distMeters / metersPerUnit
      const tx = b.x + Math.cos(angle) * distUnits
      const ty = b.y + Math.sin(angle) * distUnits
      if (tx < 4 || ty < 4 || tx > extent - 4 || ty > extent - 4) continue
      const cellKey = `${Math.floor(tx * metersPerUnit / 10)}/${Math.floor(ty * metersPerUnit / 10)}`
      if (seen.has(cellKey) || occupied(tx, ty)) continue
      seen.add(cellKey)
      const seed = ((b.seed * 73.1 + k * 0.37 + i * 0.013) % 1 + 1) % 1
      extras.push({
        x: tx,
        y: ty,
        ground: groundAt(tx / extent, ty / extent),
        seed,
        woodland: false,
        yard: true,
      })
    }
  }
  return extras
}

const GROUND_GRID_SIZE = 33

function buildGroundGrid(groundAt) {
  const n = GROUND_GRID_SIZE
  const grid = new Float32Array(n * n)
  for (let gy = 0; gy < n; gy++) {
    const v = gy / (n - 1)
    for (let gx = 0; gx < n; gx++) {
      const u = gx / (n - 1)
      grid[gy * n + gx] = groundAt(u, v)
    }
  }
  const sampleGround = (u, v) => {
    const fx = clamp(u, 0, 1) * (n - 1)
    const fy = clamp(v, 0, 1) * (n - 1)
    const x0 = Math.min(n - 2, Math.floor(fx))
    const y0 = Math.min(n - 2, Math.floor(fy))
    const tx = fx - x0
    const ty = fy - y0
    const i00 = y0 * n + x0
    const a = grid[i00] + (grid[i00 + 1] - grid[i00]) * tx
    const b = grid[i00 + n] + (grid[i00 + n + 1] - grid[i00 + n]) * tx
    return a + (b - a) * ty
  }
  return { grid, size: n, sampleGround }
}

function decodeGroundStreets(layer, streetDensity, northAmericanPaint) {
  if (!layer) return []
  const streets = []
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const walking = tags.class === 'path'
    const width = walking ? FOOTPATH_WIDTHS[tags.subclass] : ROAD_WIDTHS[tags.class]
    if (feature.type !== 2 || !Number.isFinite(width) || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    const isBridge = tags.brunnel === 'bridge'
    const raise = isBridge ? clamp(Number(tags.layer) * 4.2 || 4.2, 3.6, 14) : 0
    const isDirt = tags.class === 'track' || ['dirt', 'gravel', 'ground', 'unpaved', 'grass'].includes(tags.surface)
    const shoulder = !isBridge && !isDirt && !walking && width >= 6 && !['motorway', 'trunk'].includes(tags.class)
      ? (streetDensity > 80 ? Math.min(2.6, 1.15 + width * 0.11) : 0.85)
      : 0
    const lines = feature.loadGeometry()
    if (!lines.length) continue
    streets.push({
      cls: tags.class,
      subclass: tags.subclass || '',
      width,
      shoulder,
      raise,
      isBridge,
      isDirt,
      isPath: walking,
      oneway: Boolean(tags.oneway),
      northAmericanPaint,
      lines,
    })
  }
  return streets
}

function classifyLandcoverKind(layerName, tags) {
  const cls = tags.class || ''
  const sub = tags.subclass || ''
  if (layerName === 'park') return 'grass'
  if (layerName === 'landcover') {
    if (cls === 'wood' || sub === 'forest' || sub === 'wood') return 'wood'
    if (cls === 'grass' || ['grass', 'grassland', 'meadow', 'park', 'garden', 'village_green'].includes(sub)) return 'grass'
    if (cls === 'sand' || ['sand', 'beach'].includes(sub)) return 'sand'
    if (cls === 'rock' || cls === 'ice' || ['bare_rock', 'scree', 'cliff'].includes(sub)) return 'rock'
    if (cls === 'farmland' || cls === 'wetland') return 'grass'
    return null
  }
  if (layerName === 'landuse') {
    if (['park', 'cemetery', 'grass', 'meadow', 'recreation_ground', 'pitch', 'golf_course', 'garden', 'village_green'].includes(cls)) return 'grass'
    if (['commercial', 'retail', 'industrial', 'railway', 'hospital', 'university', 'school', 'stadium', 'plaza', 'pedestrian'].includes(cls)) return 'plaza'
    if (['residential', 'suburb', 'neighbourhood'].includes(cls)) return 'yard'
    return null
  }
  return null
}

function decodeGroundPolygons(vector) {
  const landcover = []
  const water = []
  const maxPolys = 420
  for (const name of ['landuse', 'park', 'landcover']) {
    const layer = vector.layers[name]
    if (!layer) continue
    const ext = layer.extent || 4096
    for (let i = 0; i < layer.length && landcover.length < maxPolys; i++) {
      const feature = layer.feature(i)
      if (feature.type !== 3) continue
      const kind = classifyLandcoverKind(name, feature.properties)
      if (!kind) continue
      const polys = classifyRings(feature.loadGeometry())
      for (const poly of polys) {
        const rings = poly.map(r => r.length > 3 ? r : null).filter(Boolean)
        if (!rings.length) continue
        landcover.push({ kind, extent: ext, rings })
        if (landcover.length >= maxPolys) break
      }
    }
  }
  const waterLayer = vector.layers.water
  if (waterLayer) {
    const ext = waterLayer.extent || 4096
    for (let i = 0; i < waterLayer.length && water.length < 180; i++) {
      const feature = waterLayer.feature(i)
      if (feature.type !== 3) continue
      const polys = classifyRings(feature.loadGeometry())
      for (const poly of polys) {
        const rings = poly.map(r => r.length > 3 ? r : null).filter(Boolean)
        if (!rings.length) continue
        water.push({ extent: ext, rings })
        if (water.length >= 180) break
      }
    }
  }
  return { landcover, water }
}

function buildTile(data, tile, groundAt, maxFeatures, material, coverMaterials, planted) {
  const vector = new VectorTile(new PbfReader(data))
  const buildingLayer = vector.layers.building
  tile.extent = buildingLayer?.extent ?? vector.layers.transportation?.extent ?? 4096
  tile.cells = Array.from({ length: GRID_SIZE * GRID_SIZE }, () => [])
  tile.maxRoof = -Infinity
  const suburbBuildings = []
  let tallCount = 0
  let maxHeight = 0
  let residentialCount = 0
  const mesh = geometryBuilder(tile)
  for (const shape of decodedBuildings(buildingLayer, maxFeatures)) {
    const building = Object.assign(shape, buildingAltitude(shape, tile, groundAt))
    const [left, top, right, bottom] = building.bounds.map(value => gridIndex(value, tile.extent))
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) tile.cells[y * GRID_SIZE + x].push(building)
    }
    tile.maxRoof = Math.max(tile.maxRoof, building.roof)
    suburbBuildings.push(building)
    if (building.height > maxHeight) maxHeight = building.height
    if (building.height >= 24) tallCount++
    if (building.height <= 12) residentialCount++
    mesh.footprint(building)
  }
  const groundData = buildGroundGrid(groundAt)
  tile.groundGrid = groundData.grid
  tile.groundGridSize = groundData.size
  tile.sampleGround = groundData.sampleGround
  tile.suburbBuildings = suburbBuildings
  tile.urbanProfile = {
    buildingCount: suburbBuildings.length,
    tallCount,
    maxHeight,
    residentialCount,
  }
  const center = fromTilePosition(tile, tile.extent * 0.5, tile.extent * 0.5)
  const northAmericanPaint = center.lon > -135 && center.lon < -54 && center.lat > 14 && center.lat < 70
  tile.northAmericanPaint = northAmericanPaint
  tile.groundStreets = decodeGroundStreets(vector.layers.transportation, buildingLayer?.length ?? 0, northAmericanPaint)
  const { landcover, water } = decodeGroundPolygons(vector)
  tile.groundLandcover = landcover
  tile.groundWater = water
  addStreets(vector.layers.transportation, mesh, groundAt, buildingLayer?.length ?? 0, northAmericanPaint)
  const nearRoad = makeRoadClearance(vector.layers.transportation, tile, ZOOM)
  const occupied = (x, y) => nearRoad(x, y) || tile.cells[gridIndex(y, tile.extent) * GRID_SIZE + gridIndex(x, tile.extent)]
    .some(building => contains(building, x, y))
  const treeBudget = Math.min(340, Math.floor(maxFeatures / 9))
  const landcoverTrees = vector.layers.landcover
    ? (() => {
      const scale = 1 / (TILES * tile.extent)
      const middleLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 0.5) / TILES)))
      const metersPerUnit = MERCATOR_CIRCUMFERENCE * scale * Math.cos(middleLat)
      return treeSites(vector.layers.landcover, tile, metersPerUnit, treeBudget, occupied).map(site => ({
        ...site,
        ground: groundAt(site.x / tile.extent, site.y / tile.extent),
        yard: false,
      }))
    })()
    : []
  const middleLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 0.5) / TILES)))
  const metersPerUnit = MERCATOR_CIRCUMFERENCE * (1 / (TILES * tile.extent)) * Math.cos(middleLat)
  const yardBudget = Math.min(180, Math.max(0, 380 - landcoverTrees.length))
  const yardTrees = suburbanYardTrees(suburbBuildings, tile, metersPerUnit, groundAt, occupied, landcoverTrees, yardBudget)
  tile.suburbTrees = landcoverTrees.concat(yardTrees)
  // A prepared place brings its own forest and meadows.
  const vegetation = planted ? undefined : buildVegetation(vector.layers.landcover, tile, groundAt, ZOOM,
    Math.min(320, Math.floor(maxFeatures / 10)), occupied)
  const cover = coverMaterials && !planted ? buildGroundCover(vector.layers.landcover, tile, ZOOM,
    maxFeatures > 2800 ? 85 : 44, coverMaterials) : undefined
  const geometry = mesh.finish()
  const buildings = geometry && new Primitive({
    geometryInstances: new GeometryInstance({ geometry }),
    appearance: new Appearance({
      material,
      vertexShaderSource,
      fragmentShaderSource: cityFragmentShader,
      translucent: false,
      renderState: { depthTest: { enabled: true }, depthMask: true },
    }),
    asynchronous: false,
    allowPicking: false,
    compressVertices: false,
    vertexCacheOptimize: false,
  })
  return { buildings, vegetation, cover }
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
      if (along < 0 || along > 1 || along >= (best?.fraction ?? Infinity) || edge < 0 || edge > 1) continue
      const altitude = z0 + (z1 - z0) * along
      if (!intersectsBody(building, altitude, ax + vx * along, ay + vy * along)) continue
      const after = along + 0.00001
      if (!contains(building, ax + vx * after, ay + vy * after)) continue
      const length = Math.hypot(wx, wy)
      // Orient the contact normal toward the exterior side the player approached from.
      const sign = -wy * vx + wx * vy > 0 ? -1 : 1
      best = { fraction: along, normalEast: -wy / length * sign, normalNorth: -wx / length * sign }
    }
  }
  return best
}

export class CityBuildings {
  constructor(scene, loadGroundSampler, isPlanted = () => false) {
    this.isPlanted = isPlanted
    this.scene = scene
    this.loadGroundSampler = loadGroundSampler
    this.layers = scene.primitives.add(new PrimitiveCollection({ show: false }))
    this.coverLayers = scene.groundPrimitives.add(new PrimitiveCollection({ show: false }))
    this.coverMaterials = createGroundCoverMaterials()
    this.credit = new Credit(BUILDING_CREDIT, true)
    this.photoMask = new Material({
      fabric: {
        type: 'EarthZoomiesPhotoMask',
        uniforms: {
          photoRegionsA: Array(16).fill(0),
          photoRegionsB: Array(16).fill(0),
          photoRegionsC: Array(16).fill(0),
          roofAtlasOrigin: new Cartesian2(),
          roofAtlasResidual: new Cartesian2(),
          roofAtlasSpan: new Cartesian2(1, 1),
          roofAtlasImage: Material.DefaultImageId,
          roofAtlasStrength: 0,
          cityMaterialAtlas: Material.DefaultImageId,
          cityMaterialReady: 0,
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

  setRoofAtlas(provider) {
    const url = provider?.url
    if (url === this.roofAtlasUrl) return
    this.roofAtlasUrl = url
    const uniforms = this.photoMask.uniforms
    uniforms.roofAtlasStrength = 0
    uniforms.roofAtlasImage = Material.DefaultImageId
    if (!url || !provider.rectangle) {
      this.scene.requestRender()
      return
    }
    const { west, south, east, north } = provider.rectangle
    const x = Math.fround(west)
    const y = Math.fround(south)
    // Keep the sub-meter component separate from the float32 geographic anchor.
    uniforms.roofAtlasOrigin = new Cartesian2(x, y)
    uniforms.roofAtlasResidual = new Cartesian2(west - x, south - y)
    uniforms.roofAtlasSpan = new Cartesian2(east - west, north - south)
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      if (this.roofAtlasUrl !== url || this.photoMask.isDestroyed()) return
      uniforms.roofAtlasImage = image
      uniforms.roofAtlasStrength = 0.97
      this.scene.requestRender()
    }
    image.src = url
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
      const assumedElevation = Number.isFinite(elevation) ? elevation : 0
      const sample = bundled
        ? await Promise.race([pendingSample, new Promise(resolve => {
          terrainTimer = setTimeout(resolve, 1100)
        })])
        : await pendingSample
      if (tile.controller.signal.aborted || !this.wanted.has(tile.key)) {
        this.remove(tile)
        return
      }
      this.placeTile(tile, data, sample ?? (() => assumedElevation))
      if (!sample) {
        // A delayed DEM must move the original fallback mesh and its collision
        // index together. Rebuild only if the incoming surface is different.
        void pendingSample.then(loaded => {
          if (this.tiles.get(tile.key) !== tile || tile.controller.signal.aborted) return
          const changed = [[0.5, 0.5], [0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]]
            .some(([x, y]) => Math.abs(loaded(x, y) - assumedElevation) > 0.5)
          if (changed) this.placeTile(tile, data, loaded)
        }).catch(() => {})
      }
    } catch {
      if (this.tiles.get(tile.key) === tile) tile.retryAfter = performance.now() + 25000
    } finally {
      clearTimeout(terrainTimer)
      this.pending--
    }
  }

  placeTile(tile, data, sample) {
    const geometry = { x: tile.x, y: tile.y }
    const coverMaterials = this.config !== QUALITY.low && GroundPrimitive.supportsMaterials(this.scene) ? this.coverMaterials : null
    const middle = fromTilePosition({ ...geometry, extent: 1 }, .5, .5)
    const { buildings, vegetation, cover } = buildTile(data, geometry, sample, this.config.features, this.photoMask, coverMaterials,
      this.isPlanted(middle.lat, middle.lon))
    const visible = this.wanted.has(tile.key)
    if (tile.primitive) this.layers.remove(tile.primitive)
    if (tile.vegetation) this.layers.remove(tile.vegetation)
    if (tile.cover) this.coverLayers.remove(tile.cover)
    if (buildings) buildings.show = visible
    if (vegetation) vegetation.show = visible
    if (cover) cover.show = visible
    tile.primitive = buildings ? this.layers.add(buildings) : undefined
    tile.vegetation = vegetation ? this.layers.add(vegetation) : undefined
    tile.cover = cover ? this.coverLayers.add(cover) : undefined
    Object.assign(tile, geometry, { ready: true, version: (tile.version ?? 0) + 1 })
    this.scene.requestRender()
  }

  setRendering(render) {
    this.renderEnabled = render
    const visible = Boolean(render && this.inRange)
    if (visible && !this.surfaceTextures) {
      this.surfaceTextures = new Image()
      this.surfaceTextures.onload = () => {
        if (this.photoMask.isDestroyed()) return
        this.photoMask.uniforms.cityMaterialAtlas = this.surfaceTextures
        this.photoMask.uniforms.cityMaterialReady = 1
        this.scene.requestRender()
      }
      this.surfaceTextures.src = `${import.meta.env.BASE_URL}world/materials/city-surfaces.webp`
    }
    this.coverLayers.show = visible && this.coverInRange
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
    this.coverInRange = height <= 155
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
      if (tile.vegetation) tile.vegetation.show = wanted
      if (tile.cover) tile.cover.show = wanted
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
    if (tile.vegetation) this.layers.remove(tile.vegetation)
    if (tile.cover) this.coverLayers.remove(tile.cover)
    this.tiles.delete(tile.key)
  }

  *footprintsAt(lat, lon) {
    if (!this.inRange) return
    const point = toTile(lat, lon)
    for (const tile of this.tiles.values()) {
      if (!tile.ready || !this.wanted.has(tile.key)) continue
      const x = localX(point.x, tile)
      const y = (point.y - tile.y) * tile.extent
      const buffer = tile.extent * 0.18
      if (x < -buffer || y < -buffer || x > tile.extent + buffer || y > tile.extent + buffer) continue
      const cell = tile.cells[gridIndex(y, tile.extent) * GRID_SIZE + gridIndex(x, tile.extent)]
      for (const building of cell) {
        if (contains(building, x, y)) yield { tile, building, x, y }
      }
    }
  }

  getRoof(lat, lon) {
    let roof
    for (const { building, x, y } of this.footprintsAt(lat, lon)) roof = Math.max(roof ?? -Infinity, roofHeightAt(building, x, y))
    return roof
  }

  resolveInterior(position) {
    const interiorsAt = point => [...this.footprintsAt(point.lat, point.lon)]
      .filter(({ building, x, y }) => intersectsBody(building, position.altitude, x, y))
    const initial = interiorsAt(position)
    if (!initial.length) return undefined
    // A doorway can be shared by multiple overlapping footprints. Try nearby
    // exits in distance order and keep going if an exit enters a second solid.
    const queue = initial.flatMap(hit => escapeCandidates(hit, position))
    const visited = new Set()
    for (let attempt = 0; queue.length && attempt < 36; attempt++) {
      queue.sort((a, b) => a.distance - b.distance)
      const candidate = queue.shift()
      const key = `${candidate.lat.toFixed(8)}/${candidate.lon.toFixed(8)}`
      if (visited.has(key)) continue
      visited.add(key)
      const inside = interiorsAt(candidate)
      if (!inside.length) {
        const { distance, ...resolved } = candidate
        return resolved
      }
      for (const hit of inside) {
        for (const exit of escapeCandidates(hit, candidate)) {
          queue.push({ ...exit, distance: candidate.distance + exit.distance })
        }
      }
    }
    return undefined
  }

  trace(from, to) {
    if (!this.inRange || (from.lat === to.lat && from.lon === to.lon)) return undefined
    const start = toTile(from.lat, from.lon)
    const end = toTile(to.lat, to.lon)
    let best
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
    return best
  }

  getReadyTiles() {
    const ready = []
    for (const tile of this.tiles.values()) {
      if (tile.ready && this.wanted.has(tile.key)) ready.push(tile)
    }
    return ready
  }

  dispose() {
    for (const tile of this.tiles.values()) this.remove(tile)
    if (this.layers.show) this.scene.frameState.creditDisplay.removeStaticCredit(this.credit)
    this.scene.primitives.remove(this.layers)
    this.scene.groundPrimitives.remove(this.coverLayers)
    for (const { material } of Object.values(this.coverMaterials)) material.destroy()
    this.photoMask.destroy()
  }
}
