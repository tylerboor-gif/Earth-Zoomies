import { classifyRings } from '@mapbox/vector-tile'
import {
  Appearance, BoundingSphere, Cartesian3, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, Matrix4, Primitive, PrimitiveType, Transforms,
} from 'cesium'

const TAU = 2 * Math.PI
const CIRCUMFERENCE = 40075016.69
const CANOPY = [[71, 110, 57], [89, 122, 61], [61, 96, 52], [55, 102, 72], [100, 123, 64]]
const vertexShaderSource = `
in vec3 position3DHigh;
in vec3 position3DLow;
in float batchId;
in vec4 color;
out vec3 foliage;
void main() {
  foliage = color.rgb;
  gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
}`
const fragmentShaderSource = `
in vec3 foliage;
void main() { out_FragColor = vec4(foliage, 1.0); }`

function noise(x, y) {
  let value = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296
}

function inside(ring, x, y) {
  let result = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result
  }
  return result
}

function treeSites(layer, tile, metersPerUnit, budget, occupied) {
  const sites = new Map()
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const { class: kind, subclass } = feature.properties
    const woodland = kind === 'wood' || ['wood', 'forest'].includes(subclass)
    if (feature.type !== 3 || (!woodland && !['park', 'garden'].includes(subclass))) continue
    for (const [ring, ...holes] of classifyRings(feature.loadGeometry())) {
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
      for (const { x, y } of ring) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
      const step = Math.max((woodland ? 18 : 27) / metersPerUnit,
        Math.sqrt((right - left) * (bottom - top) / (budget * .9)))
      for (let row = Math.floor(Math.max(0, top) / step); row * step < Math.min(tile.extent, bottom); row++) {
        for (let col = Math.floor(Math.max(0, left) / step); col * step < Math.min(tile.extent, right); col++) {
          const seedX = tile.x * 6481 + col
          const seedY = tile.y * 7691 + row
          const seed = noise(seedX, seedY)
          const x = (col + .18 + .64 * seed) * step
          const y = (row + .18 + .64 * noise(seedY, seedX)) * step
          if (x < 3 || y < 3 || x > tile.extent - 3 || y > tile.extent - 3 || !inside(ring, x, y)
            || holes.some(hole => inside(hole, x, y)) || occupied(x, y)) continue
          const key = `${Math.floor(x * metersPerUnit / 12)}/${Math.floor(y * metersPerUnit / 12)}`
          if (!sites.has(key)) sites.set(key, { x, y, seed, woodland })
        }
      }
    }
  }
  return [...sites.values()].sort((a, b) => a.seed - b.seed).slice(0, budget)
}

export function buildVegetation(layer, tile, groundAt, zoom, budget, occupied) {
  if (!layer) return undefined
  const scale = 1 / (2 ** zoom * tile.extent)
  const latitude = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y * scale)))
  const metersPerUnit = scale * CIRCUMFERENCE * Math.cos(latitude((tile.y + .5) * tile.extent))
  const sites = treeSites(layer, tile, metersPerUnit, budget, occupied)
  if (!sites.length) return undefined
  const positions = [], colors = [], indices = []
  const frame = new Matrix4()
  const point = new Cartesian3()

  function vertex(x, y, z, color, shade) {
    Matrix4.multiplyByPoint(frame, Cartesian3.fromElements(x, y, z, point), point)
    const index = positions.length / 3
    positions.push(point.x, point.y, point.z)
    colors.push(Math.round(color[0] * shade), Math.round(color[1] * shade), Math.round(color[2] * shade), 255)
    return index
  }

  for (const { x, y, seed, woodland } of sites) {
    const lon = TAU * ((tile.x * tile.extent + x) * scale - .5)
    const lat = latitude(tile.y * tile.extent + y)
    const floor = groundAt(x / tile.extent, y / tile.extent)
    Cartesian3.fromRadians(lon, lat, floor - .18, undefined, point)
    Transforms.eastNorthUpToFixedFrame(point, undefined, frame)
    const height = (woodland ? 8 : 5.2) + seed * (woodland ? 8.5 : 5)
    const offset = seed * TAU
    const sides = 7
    const base = positions.length / 3
    for (let i = 0; i < sides; i++) {
      const angle = offset + TAU * i / sides
      const dx = Math.cos(angle), dy = Math.sin(angle)
      const trunk = height * .022
      vertex(dx * trunk, dy * trunk, 0, [83, 69, 49], .84 + .16 * dx)
      vertex(dx * trunk * .52, dy * trunk * .52, height * .59, [103, 85, 61], .92 + .15 * dx)
      const crown = CANOPY[Math.floor(seed * CANOPY.length)]
      const radius = height * (.20 + seed * .095) * (.83 + noise(i, Math.floor(seed * 2200)) * .35)
      const light = .98 + (dx - dy) * .13
      vertex(dx * radius * .64, dy * radius * .64, height * .43, crown, light * .74)
      vertex(dx * radius, dy * radius, height * (.66 + .06 * dx), crown, light)
      vertex(dx * radius * .57 + .23, dy * radius * .61, height * .88, crown, light * 1.14)
    }
    const tip = vertex(.38, .19, height, CANOPY[Math.floor(seed * CANOPY.length)], 1.20)
    for (let i = 0; i < sides; i++) {
      const a = base + i * 5, b = base + (i + 1) % sides * 5
      for (const row of [0, 2, 3]) indices.push(a + row, b + row, a + row + 1, a + row + 1, b + row, b + row + 1)
      indices.push(a + 4, b + 4, tip)
    }
  }
  const vertices = new Float64Array(positions)
  const geometry = new Geometry({
    attributes: {
      position: new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: vertices }),
      color: new GeometryAttribute({ componentDatatype: ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: new Uint8Array(colors) }),
    },
    indices: new Uint16Array(indices),
    primitiveType: PrimitiveType.TRIANGLES,
    boundingSphere: BoundingSphere.fromVertices(vertices),
  })
  return new Primitive({
    geometryInstances: new GeometryInstance({ geometry }),
    appearance: new Appearance({ vertexShaderSource, fragmentShaderSource, translucent: false,
      renderState: { depthTest: { enabled: true }, depthMask: true } }),
    asynchronous: false, allowPicking: false, compressVertices: false,
  })
}
