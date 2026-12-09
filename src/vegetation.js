import { classifyRings } from '@mapbox/vector-tile'
import {
  Appearance, BoundingSphere, Cartesian3, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, Matrix4, Primitive, PrimitiveType, Transforms,
} from 'cesium'

const TAU = 2 * Math.PI
const CIRCUMFERENCE = 40075016.69
const CANOPY = [[71, 110, 57], [89, 122, 61], [61, 96, 52], [55, 102, 72], [100, 123, 64]]
const CONIFER = [[48, 81, 58], [50, 89, 68], [51, 91, 59], [66, 100, 70], [56, 92, 73]]
const BARK = [[91, 72, 48], [103, 91, 70], [108, 95, 76], [74, 65, 53], [153, 145, 121]]
const ROAD_RADIUS = { motorway: 10, trunk: 8, primary: 7, secondary: 6, tertiary: 5.5, minor: 4.5, service: 2.3, track: 1.8, path: 1.35 }
const vertexShaderSource = `
in vec3 position3DHigh;
in vec3 position3DLow;
in float batchId;
in vec4 color;
in vec3 surface;
out vec4 foliage;
out vec3 materialPosition;
out float eyeDistance;
void main() {
  vec4 position = czm_computePosition();
  foliage = color;
  materialPosition = surface;
  eyeDistance = length((czm_modelViewRelativeToEye * position).xyz);
  gl_Position = czm_modelViewProjectionRelativeToEye * position;
}`
const fragmentShaderSource = `
in vec4 foliage;
in vec3 materialPosition;
in float eyeDistance;

float fleck(vec3 cell) {
  return fract(52.9829189 * fract(dot(cell, vec3(0.06711056, 0.00583715, 0.01387))));
}

void main() {
  vec3 color = foliage.rgb;
  if (eyeDistance < 130.0) {
    if (foliage.a < .5) {
      float around = atan(materialPosition.y, materialPosition.x) * 5.5;
      vec3 bark = vec3(around, materialPosition.z * 9.0, materialPosition.x * 4.1);
      float grain = fleck(floor(bark * vec3(6.0, .12, 1.0)));
      float grooves = 1.0 - smoothstep(0.08, 0.25, fract(around + 0.19 * grain));
      float detail = 1.0 - smoothstep(24.0, 90.0, eyeDistance);
      color *= 1.0 + (grain * .34 - grooves * .26 - .11) * detail;
    } else {
      vec3 leaves = materialPosition * 10.0;
      vec3 gradients = fwidth(leaves);
      float detail = 1.0 - smoothstep(.28, 1.14, max(gradients.x, max(gradients.y, gradients.z)));
      float clusters = fleck(floor(materialPosition * 2.5));
      float scatter = fleck(floor(leaves));
      color *= .92 + clusters * .16 + (scatter - .43) * .34 * detail;
      color += vec3(.038, .052, .010) * step(.78, scatter) * detail;
    }
  }
  float haze = smoothstep(480.0, 3800.0, eyeDistance) * .31;
  out_FragColor = vec4(mix(color, vec3(.58, .69, .68), haze), 1.0);
}`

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

export function treeSites(layer, tile, metersPerUnit, budget, occupied) {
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
      const step = Math.max((woodland ? 15 : 22) / metersPerUnit,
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

function projectScale(tile, zoom) {
  const scale = 1 / (2 ** zoom * tile.extent)
  const latitude = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y * scale)))
  return { scale, latitude, metersPerUnit: scale * CIRCUMFERENCE * Math.cos(latitude((tile.y + .5) * tile.extent)) }
}

export function makeRoadClearance(layer, tile, zoom) {
  if (!layer?.length) return () => false
  const cells = 20
  const ranges = Array.from({ length: cells * cells }, () => [])
  const { metersPerUnit } = projectScale(tile, zoom)
  const index = value => Math.min(cells - 1, Math.max(0, Math.floor(value / tile.extent * cells)))
  const scale = tile.extent / layer.extent
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const tags = feature.properties
    const width = ROAD_RADIUS[tags.class]
    if (feature.type !== 2 || !width || tags.brunnel === 'tunnel' || tags.indoor || tags.layer < 0) continue
    const margin = (width + 2.1) / metersPerUnit
    for (const line of feature.loadGeometry()) {
      for (let j = 1; j < line.length; j++) {
        const a = line[j - 1]
        const b = line[j]
        const ax = a.x * scale, ay = a.y * scale, bx = b.x * scale, by = b.y * scale
        const dx = bx - ax, dy = by - ay
        const length = dx * dx + dy * dy
        if (length === 0) continue
        const segment = { ax, ay, dx, dy, length, radiusSquared: margin * margin }
        const left = index(Math.min(ax, bx) - margin), right = index(Math.max(ax, bx) + margin)
        const top = index(Math.min(ay, by) - margin), bottom = index(Math.max(ay, by) + margin)
        for (let y = top; y <= bottom; y++) {
          for (let x = left; x <= right; x++) ranges[y * cells + x].push(segment)
        }
      }
    }
  }
  return (x, y) => ranges[index(y) * cells + index(x)].some(({ ax, ay, dx, dy, length, radiusSquared }) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length))
    return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 < radiusSquared
  })
}

export function buildVegetation(layer, tile, groundAt, zoom, budget, occupied = () => false) {
  if (!layer || budget < 1) return undefined
  const { scale, latitude, metersPerUnit } = projectScale(tile, zoom)
  const sites = treeSites(layer, tile, metersPerUnit, budget, occupied)
  if (!sites.length) return undefined
  const positions = [], colors = [], surface = [], indices = []
  const frame = new Matrix4()
  const point = new Cartesian3()

  function vertex(x, y, z, color, shade, bark) {
    Matrix4.multiplyByPoint(frame, Cartesian3.fromElements(x, y, z, point), point)
    const index = positions.length / 3
    positions.push(point.x, point.y, point.z)
    colors.push(Math.round(color[0] * shade), Math.round(color[1] * shade), Math.round(color[2] * shade), bark ? 0 : 255)
    surface.push(x, y, z)
    return index
  }

  function rings(x, y, z, rx, ry, rz, offset, seed, color, pine, small = false) {
    const sides = pine || small ? 6 : 7
    const profile = small ? [[-.32, .94], [.39, .79]]
      : pine ? [[-.66, .72], [-.28, 1.0], [.51, .48]] : [[-.61, .67], [-.04, 1.0], [.56, .77]]
    const start = positions.length / 3
    for (const [row, [center, breadth]] of profile.entries()) {
      for (let i = 0; i < sides; i++) {
        const angle = offset + TAU * (i + .22 * row) / sides
        const dx = Math.cos(angle), dy = Math.sin(angle)
        const variance = noise(i + row * 41, seed)
        const radius = breadth * (.86 + variance * .26)
        const light = .87 + .12 * dx - .10 * dy + row * .11
        vertex(x + dx * rx * radius, y + dy * ry * radius,
          z + rz * (center + (variance - .5) * .22), color, light, false)
      }
    }
    const lower = vertex(x, y, z - rz * .78, color, .60, false)
    const peak = vertex(x + rx * .13, y - ry * .09, z + rz * .93, color, 1.16, false)
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides
      indices.push(lower, start + next, start + i)
      for (let row = 0; row < profile.length - 1; row++) {
        const a = start + i + row * sides, b = start + next + row * sides
        indices.push(a, b, a + sides, a + sides, b, b + sides)
      }
      const crown = start + (profile.length - 1) * sides
      indices.push(crown + i, crown + next, peak)
    }
  }

  function branch(x, y, z, tx, ty, tz, radius, tipRadius, sides, color, offset) {
    const length = Math.hypot(tx - x, ty - y, tz - z)
    const axis = [(tx - x) / length, (ty - y) / length, (tz - z) / length]
    const horizontal = Math.hypot(axis[0], axis[2])
    const ux = axis[2] / horizontal, uz = -axis[0] / horizontal
    const vx = axis[1] * uz, vy = axis[2] * ux - axis[0] * uz, vz = -axis[1] * ux
    const start = positions.length / 3
    for (let i = 0; i < sides; i++) {
      const angle = offset + TAU * i / sides
      const a = Math.cos(angle), b = Math.sin(angle)
      const ox = ux * a + vx * b, oy = vy * b, oz = uz * a + vz * b
      const shade = .94 + ox * .16 - oy * .13
      vertex(x + ox * radius, y + oy * radius, z + oz * radius, color, shade * .86, true)
      vertex(tx + ox * tipRadius, ty + oy * tipRadius, tz + oz * tipRadius, color, shade * 1.08, true)
    }
    for (let i = 0; i < sides; i++) {
      const a = start + i * 2, b = start + ((i + 1) % sides) * 2
      indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }

  for (const { x, y, seed, woodland } of sites) {
    const lon = TAU * ((tile.x * tile.extent + x) * scale - .5)
    const lat = latitude(tile.y * tile.extent + y)
    const floor = groundAt(x / tile.extent, y / tile.extent)
    Cartesian3.fromRadians(lon, lat, floor - .12, undefined, point)
    Transforms.eastNorthUpToFixedFrame(point, undefined, frame)
    const key = Math.floor(seed * 82499)
    const pine = woodland && noise(key, tile.y) < .31
    const slender = !pine && noise(tile.x, key) < .19
    const age = noise(key, tile.x + 43)
    const height = (woodland ? 7.1 : 4.5) + age * (woodland ? 11.8 : 7.7)
    const offset = seed * TAU
    const lean = (noise(key, 31) - .5) * height * .091
    const bark = BARK[Math.floor(seed * BARK.length)]
    const radius = pine ? height * .019 : height * (.017 + seed * .014)
    branch(0, 0, -.13, lean, 0, height * .70, radius, radius * .46, 7, bark, offset)
    const crown = (pine ? CONIFER : CANOPY)[Math.floor(seed * CANOPY.length)]
    if (pine) {
      for (let i = 0; i < 4; i++) {
        const breadth = height * (.24 - i * .047)
        rings(lean * (i + 1) * .29, 0, height * (.44 + i * .145), breadth, breadth * .91,
          height * (.19 - i * .011), offset + i * .8, key + i * 13, crown, true)
      }
      continue
    }
    const spread = height * (slender ? .17 : .29) * (.87 + seed * .31)
    rings(lean, .13, height * .76, spread * .96, spread * .89, height * .252, offset, key, crown, false)
    for (let i = 0; i < 3; i++) {
      const direction = offset + TAU * i / 3 + noise(i, key) * .56
      const variation = noise(key + i * 19, 926)
      const reach = spread * (.46 + variation * .25)
      const cx = lean + Math.cos(direction) * reach
      const cy = Math.sin(direction) * reach
      const cz = height * (.66 + variation * .13)
      const breadth = spread * (.62 + variation * .22)
      const color = CANOPY[(Math.floor(seed * CANOPY.length) + (i === 2 ? 1 : 0)) % CANOPY.length]
      branch(lean * .53, 0, height * (.40 + i * .06), cx, cy, cz, radius * .55,
        radius * .16, 5, bark, direction)
      rings(cx, cy, cz, breadth, breadth * (.81 + variation * .15), height * (.16 + variation * .032),
        direction, key + i * 157, color, false, true)
    }
  }
  const vertices = new Float64Array(positions)
  const geometry = new Geometry({
    attributes: {
      position: new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: vertices }),
      color: new GeometryAttribute({ componentDatatype: ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: new Uint8Array(colors) }),
      surface: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: new Float32Array(surface) }),
    },
    indices: positions.length / 3 > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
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
