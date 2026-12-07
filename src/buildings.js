import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import earcut from 'earcut'
import {
  Appearance, BoundingSphere, Cartesian2, Cartesian3, Color, ComponentDatatype, Credit,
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
out float v_distance;
void main() {
    vec4 position = czm_computePosition();
    v_color = color;
    v_st = st;
    v_facade = facade;
    v_geographic = geographic;
    v_distance = length((czm_modelViewRelativeToEye * position).xyz);
    gl_Position = czm_modelViewProjectionRelativeToEye * position;
}`

const fragmentShaderSource = `
in vec4 v_color;
in vec2 v_st;
flat in vec3 v_facade;
in vec2 v_geographic;
in float v_distance;
float surfaceNoise(vec2 cell) {
    return fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715))));
}
void main() {
    if (v_facade.z > 0.0 && coveredByPhoto(v_facade.xy)) discard;
    vec3 surface = v_color.rgb;
    if (v_st.y >= 0.0) {
        float style = v_facade.z;
        float stagger = fract((v_facade.x + v_facade.y) * 933.0);
        vec2 scale = style < 1.5 ? vec2(2.7, 3.0) : style < 2.5 ? vec2(3.15, 3.25) : vec2(1.95, 3.9);
        vec2 floorGrid = v_st / scale;
        floorGrid.x += stagger * 0.47;
        vec2 windowCell = abs(fract(floorGrid) - vec2(0.5));
        vec2 edges = max(fwidth(floorGrid), vec2(0.005));
        vec2 opening = style < 1.5 ? vec2(0.25, 0.29) : style < 2.5 ? vec2(0.35, 0.28) : vec2(0.46, 0.42);
        vec2 windowMask = 1.0 - smoothstep(opening - edges, opening + edges, windowCell);
        float detail = 1.0 - smoothstep(0.09, 0.34, max(edges.x, edges.y));
        float glass = windowMask.x * windowMask.y * detail;
        float shade = surfaceNoise(floor(floorGrid) + stagger * 64.0);
        float reflectedSky = clamp((floorGrid.y + 1.0) * 0.05, 0.05, 0.36);
        float reflectionBand = smoothstep(0.18, 0.98, fract((v_st.x * 0.041 + v_st.y * 0.019) + stagger));
        vec3 reflection = surface * (0.28 + shade * 0.21) + vec3(0.042, 0.068, 0.097)
            + vec3(0.20, 0.27, 0.32) * (reflectedSky + reflectionBand * 0.15);
        if (style < 1.5) {
            float clapboard = step(0.49, stagger);
            vec2 courses = v_st / mix(vec2(0.31, 0.115), vec2(4.5, 0.205), clapboard);
            courses.x += (1.0 - clapboard) * 0.5 * mod(floor(courses.y), 2.0);
            float grout = mix(smoothstep(0.04, 0.09, fract(courses.x)), 1.0, clapboard)
                * smoothstep(0.045, 0.18, fract(courses.y));
            float masonry = 1.0 - smoothstep(0.12, 0.35, max(fwidth(courses.x), fwidth(courses.y)));
            surface *= 1.0 - (1.0 - grout) * 0.22 * masonry;
            surface *= 0.95 + surfaceNoise(floor(courses)) * 0.10 * masonry;
            float baseSkirting = 1.0 - smoothstep(0.58, 0.86, v_st.y);
            surface = mix(surface, surface * 0.52 + vec3(0.085), baseSkirting);
            float trim = (1.0 - smoothstep(0.06, 0.12, max(windowCell.x - opening.x, windowCell.y - opening.y))) * detail;
            surface = mix(surface, min(vec3(1.0), surface * 0.65 + vec3(0.24)), max(0.0, trim - glass) * 0.68);
        } else if (style < 2.5) {
            vec2 panels = v_st / vec2(1.0, 0.42);
            float mortar = smoothstep(0.01, 0.065, fract(panels.x)) * smoothstep(0.02, 0.1, fract(panels.y));
            float stone = 1.0 - smoothstep(0.12, 0.38, max(fwidth(panels.x), fwidth(panels.y)));
            surface *= 0.93 + (surfaceNoise(floor(panels)) * 0.08 + mortar * 0.09) * stone;
        } else {
            float alloy = smoothstep(0.42, 0.51, max(windowCell.x, windowCell.y)) * detail;
            surface = mix(surface, vec3(0.47, 0.53, 0.55), alloy * 0.39);
        }
        float sill = smoothstep(0.46, 0.49, abs(fract(floorGrid.y) - 0.5));
        surface *= 1.0 - sill * 0.08 * detail;
        surface = mix(surface, reflection, glass);
    } else if (v_facade.z > 0.0) {
        vec4 imagery = buildingRoofPhoto(v_facade.xy, v_geographic);
        vec2 tileMeters = v_geographic * 5200000.0;
        vec2 roofing = tileMeters / vec2(0.40, 0.22);
        roofing.x += mod(floor(roofing.y), 2.0) * 0.5;
        float definition = 1.0 - smoothstep(0.22, 0.7, max(fwidth(roofing.x), fwidth(roofing.y)));
        float roofingJoints = smoothstep(0.035, 0.13, fract(roofing.y)) * smoothstep(0.02, 0.075, fract(roofing.x));
        float materialVariation = surfaceNoise(floor(roofing));
        float roofDetail = 0.91 + (roofingJoints * 0.09 + materialVariation * 0.06) * definition;
        surface *= roofDetail;
        surface = mix(surface, imagery.rgb, imagery.a);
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
      decoded.push({ rings, bounds, x, y, color, bottom, height, prominence: height * Math.sqrt(area) })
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

  function vertex(x, y, altitude, shade, color, u = 0, v = -1) {
    const lon = 2 * Math.PI * ((tile.x * tile.extent + x) * tileScale - 0.5)
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y * tile.extent + y) * tileScale)))
    Cartesian3.fromRadians(lon, lat, altitude, undefined, scratch)
    const index = positions.length / 3
    positions.push(scratch.x, scratch.y, scratch.z)
    coords.push(u, v)
    colors.push(Math.round(color[0] * shade), Math.round(color[1] * shade), Math.round(color[2] * shade), 255)
    facade.push(anchorLon, anchorLat, facadeType)
    geographic.push(lon - Math.fround(anchorLon), lat - Math.fround(anchorLat))
    return index
  }

  function footprint(item) {
    anchorLon = 2 * Math.PI * ((tile.x * tile.extent + item.x) * tileScale - 0.5)
    anchorLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y * tile.extent + item.y) * tileScale)))
    facadeType = item.height <= 15 ? 1 : item.height < 48 ? 2 : 3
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
        const shade = 0.78 + (dx * 0.12 - dy * 0.15) / distance
        const index = vertex(a.x, a.y, item.wallBase, shade, item.color, u, 0)
        vertex(b.x, b.y, item.wallBase, shade, item.color, u + width, 0)
        vertex(b.x, b.y, topB, shade, item.color, u + width, topB - item.floor)
        vertex(a.x, a.y, topA, shade, item.color, u, topA - item.floor)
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
        geographic: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(geographic) }),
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
          roofAtlasOrigin: new Cartesian2(),
          roofAtlasResidual: new Cartesian2(),
          roofAtlasSpan: new Cartesian2(1, 1),
          roofAtlasImage: Material.DefaultImageId,
          roofAtlasStrength: 0,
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

  dispose() {
    for (const tile of this.tiles.values()) this.remove(tile)
    if (this.layers.show) this.scene.frameState.creditDisplay.removeStaticCredit(this.credit)
    this.scene.primitives.remove(this.layers)
    this.photoMask.destroy()
  }
}
