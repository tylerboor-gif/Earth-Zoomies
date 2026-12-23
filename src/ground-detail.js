import { classifyRings } from '@mapbox/vector-tile'
import {
  Cartesian3, ClassificationType, GeometryInstance, GroundPrimitive, Material, MaterialAppearance,
  PolygonGeometry, PolygonHierarchy, PrimitiveCollection,
} from 'cesium'

const groundNoise = `
vec3 groundGrid(vec3 toEye) {
  // Reduce the large ECEF origin before adding the local coordinates. A
  // periodic grid keeps the pattern continuous as the camera crosses a seam.
  vec3 position = mod(czm_viewerPositionWC, 128.0) - czm_inverseViewRotation * toEye;
  return position;
}
float groundHash(vec3 p, float size) {
  vec3 bits = mod(p, size);
  bits = fract(bits * vec3(0.1031, .11369, .13787));
  bits += dot(bits, bits.yzx + 19.19);
  return fract((bits.x + bits.y) * bits.z);
}
float fineGround(vec3 p, float frequency) {
  vec3 q = p * frequency;
  vec3 cell = floor(q);
  vec3 f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  float period = 128.0 * frequency;
  float a = mix(groundHash(cell, period), groundHash(cell + vec3(1, 0, 0), period), f.x);
  float b = mix(groundHash(cell + vec3(0, 1, 0), period), groundHash(cell + vec3(1, 1, 0), period), f.x);
  float c = mix(groundHash(cell + vec3(0, 0, 1), period), groundHash(cell + vec3(1, 0, 1), period), f.x);
  float d = mix(groundHash(cell + vec3(0, 1, 1), period), groundHash(cell + vec3(1, 1, 1), period), f.x);
  float footprint = length(fwidth(q));
  return mix(mix(mix(a, b, f.y), mix(c, d, f.y), f.z), .5, smoothstep(.3, .9, footprint));
}`

export function createGroundDetail() {
  return new Material({
    fabric: {
      type: 'EarthZoomiesTerrainGrain',
      uniforms: { grainStrength: .82, haze: 0 },
      source: `${groundNoise}
czm_material czm_getMaterial(czm_materialInput surfaceInput) {
  czm_material m = czm_getDefaultMaterial(surfaceInput);
  vec3 toEye = surfaceInput.positionToEyeEC;
  float range = length(toEye);
  m.alpha = 0.0;
  if (range > 145.0 && haze > 0.0) {
    // Match the air in a prepared place, so mountains behind it stay behind it.
    m.diffuse = vec3(.63, .72, .82);
    m.alpha = haze * .88 * (1.0 - exp(-(range - 145.0) * .000085));
    return m;
  }
  if (range > 145.0 || surfaceInput.height < .035) return m;
  vec3 point = groundGrid(toEye);
  float grain = fineGround(point, 22.0) * .25 + fineGround(point, 8.5) * .50 + fineGround(point, 2.2) * .25 - .5;
  m.diffuse = mix(vec3(.07, .07, .062), vec3(.89, .89, .86), step(0.0, grain));
  m.alpha = abs(grain) * grainStrength * (1.0 - smoothstep(22.0, 145.0, range));
  return m;
}`,
    },
    translucent: true,
  })
}

const SURFACES = {
  grass: { asset: 'grass_ground', color: [.27, .36, .17], scale: .40625 },
  sand: { asset: 'damp_beach_sand_02', color: [.62, .53, .41], scale: .53125 },
}

function mappedSurface(tags) {
  if (['grass', 'grassland', 'meadow'].includes(tags.subclass)) return 'grass'
  if (['sand', 'beach'].includes(tags.subclass) || tags.class === 'sand') return 'sand'
  return undefined
}

function coverAppearance(kind) {
  const { asset, color, scale } = SURFACES[kind]
  const directory = `${import.meta.env.BASE_URL}world/ground-photos/`
  return new MaterialAppearance({
    flat: true,
    translucent: true,
    material: new Material({
      fabric: {
        type: `EarthZoomiesCover${kind}`,
        uniforms: {
          averageColor: Cartesian3.fromArray(color),
          surfaceScale: scale,
          albedoMap: `${directory}${asset}-Diffuse.webp`,
          normalMap: `${directory}${asset}-nor_gl.webp`,
        },
        source: `${groundNoise}
vec3 surfacePhoto(sampler2D image, vec3 p, vec3 weights) {
  return texture(image, fract(p.yz)).rgb * weights.x
    + texture(image, fract(p.xz)).rgb * weights.y
    + texture(image, fract(p.xy)).rgb * weights.z;
}
czm_material czm_getMaterial(czm_materialInput surfaceInput) {
  czm_material m = czm_getDefaultMaterial(surfaceInput);
  vec3 toEye = surfaceInput.positionToEyeEC;
  float range = length(toEye);
  m.alpha = 0.0;
  if (range > 155.0 || albedoMapDimensions.x < 2) return m;
  vec3 point = groundGrid(toEye);
  vec3 axisWeights = pow(abs(normalize(czm_viewerPositionWC)), vec3(6.0));
  axisWeights /= dot(axisWeights, vec3(1.0));
  vec3 uv = surfaceScale * point;
  float sharpness = 1.0 - smoothstep(.18, .65, length(fwidth(uv)));
  vec3 photo = surfacePhoto(albedoMap, uv, axisWeights);
  vec3 bump = normalMapDimensions.x > 1 ? surfacePhoto(normalMap, uv, axisWeights) * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
  float relief = .92 + max(0.0, dot(bump, normalize(vec3(-.55, .32, .77)))) * .16;
  float shade = mix(.85, 1.19, fineGround(point, .25));
  m.diffuse = mix(averageColor, photo * relief, sharpness) * shade;
  m.alpha = .88 * (1.0 - smoothstep(27.0, 155.0, range));
  return m;
}`,
      },
    }),
  })
}

export function createGroundCoverMaterials() {
  return Object.fromEntries(Object.keys(SURFACES).map(kind => [kind, coverAppearance(kind)]))
}

export function buildGroundCover(layer, tile, zoom, budget, materials) {
  if (!layer) return undefined
  const width = 2 ** zoom
  const point = (ring, extent) => ring.map(({ x, y }) => {
    const lon = ((tile.x + x / extent) / width - .5) * 2 * Math.PI
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + y / extent) / width)))
    return Cartesian3.fromRadians(lon, lat)
  })
  const batches = new Map()
  let count = 0
  for (let i = 0; i < layer.length && count < budget; i++) {
    const feature = layer.feature(i)
    const kind = mappedSurface(feature.properties)
    if (feature.type !== 3 || !kind) continue
    for (const [boundary, ...holes] of classifyRings(feature.loadGeometry())) {
      // Buffered features at the tile edge already have imagery and can appear
      // in both tiles. Leave those to the imagery to avoid a doubled tint.
      if (boundary.length < 4 || boundary.some(({ x, y }) => x <= 0 || y <= 0 || x >= feature.extent || y >= feature.extent)) continue
      if (count >= budget) break
      const hierarchy = new PolygonHierarchy(point(boundary, feature.extent),
        holes.map(hole => new PolygonHierarchy(point(hole, feature.extent))))
      const geometry = new PolygonGeometry({ polygonHierarchy: hierarchy, vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat })
      if (!batches.has(kind)) batches.set(kind, [])
      batches.get(kind).push(new GeometryInstance({ geometry }))
      count++
    }
  }
  if (!count) return undefined
  const cover = new PrimitiveCollection()
  for (const [kind, geometryInstances] of batches) {
    cover.add(new GroundPrimitive({ geometryInstances, appearance: materials[kind],
      classificationType: ClassificationType.TERRAIN, allowPicking: false }))
  }
  return cover
}
