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
      uniforms: { grainStrength: .75 },
      source: `${groundNoise}
czm_material czm_getMaterial(czm_materialInput surfaceInput) {
  czm_material m = czm_getDefaultMaterial(surfaceInput);
  vec3 toEye = surfaceInput.positionToEyeEC;
  float range = length(toEye);
  m.alpha = 0.0;
  if (range > 100.0 || surfaceInput.height < .035) return m;
  vec3 point = groundGrid(toEye);
  float grain = fineGround(point, 9.0) * .7 + fineGround(point, 2.0) * .3 - .5;
  m.diffuse = mix(vec3(.07, .07, .065), vec3(.87, .88, .86), step(0.0, grain));
  m.alpha = abs(grain) * grainStrength * (1.0 - smoothstep(18.0, 100.0, range));
  return m;
}`,
    },
    translucent: true,
  })
}

const SURFACES = {
  grass: { base: [0.20, 0.31, 0.12], variation: [0.19, 0.24, 0.13], opacity: .78 },
  sand: { base: [0.59, 0.51, 0.37], variation: [0.30, 0.25, 0.19], opacity: .68 },
}

function mappedSurface(tags) {
  if (['grass', 'grassland', 'meadow'].includes(tags.subclass)) return 'grass'
  if (['sand', 'beach'].includes(tags.subclass) || tags.class === 'sand') return 'sand'
  return undefined
}

function coverAppearance(kind) {
  const { base, variation, opacity } = SURFACES[kind]
  return new MaterialAppearance({
    flat: true,
    translucent: true,
    material: new Material({
      fabric: {
        type: `EarthZoomiesCover${kind}`,
        uniforms: {
          baseColor: Cartesian3.fromArray(base),
          variationColor: Cartesian3.fromArray(variation),
          coverOpacity: opacity,
        },
        source: `${groundNoise}
czm_material czm_getMaterial(czm_materialInput surfaceInput) {
  czm_material m = czm_getDefaultMaterial(surfaceInput);
  vec3 toEye = surfaceInput.positionToEyeEC;
  float range = length(toEye);
  m.alpha = 0.0;
  if (range > 155.0) return m;
  vec3 point = groundGrid(toEye);
  float mottling = fineGround(point, .25) * .42 + fineGround(point, 1.5) * .37 + fineGround(point, 11.0) * .21;
  m.diffuse = baseColor + variationColor * mottling;
  m.alpha = coverOpacity * (1.0 - smoothstep(38.0, 155.0, range));
  return m;
}`,
      },
    }),
  })
}

export function buildGroundCover(layer, tile, zoom, budget) {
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
    cover.add(new GroundPrimitive({ geometryInstances, appearance: coverAppearance(kind),
      classificationType: ClassificationType.TERRAIN, allowPicking: false }))
  }
  return cover
}
