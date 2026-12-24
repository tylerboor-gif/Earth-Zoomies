import {
  BoundingSphere, Cartesian3, Color, ColorGeometryInstanceAttribute, ComponentDatatype,
  Geometry, GeometryAttribute, GeometryInstance, Material, MaterialAppearance,
  Matrix4, PerInstanceColorAppearance, Primitive, PrimitiveType, ShadowMode, Transforms,
} from 'cesium'

export const CLOUD_GATE = Object.freeze({ latitude: 41.88265, longitude: -87.6233 })

// City of Chicago public-art listing and Choose Chicago dimensions.
// https://chicago.gov/city/en/depts/dca/supp_info/chicago_s_publicartcloudgateinmillenniumpark.html
// https://www.choosechicago.com/articles/tours-and-attractions/the-bean-chicago/
const length = 66 * 0.3048
const width = 42 * 0.3048
const height = 33 * 0.3048
const archHeight = 12 * 0.3048
const plazaHeight = 0.14
// The steel rests on the stone along two feet, not on two points.
const settled = 0.55
const plaza = { west: -21.5, east: 40.5, south: -28, north: 39.5 }
// The part of the plaza that the sculpture darkens, in metres either side of it.
const shade = { east: 12, north: 16, cell: 0.4 }
const tau = Math.PI * 2
const viewRadius = 2200
const maximumViewHeight = 1650

function geometry(points, triangles, { normals, st } = {}) {
  const positions = new Float64Array(points)
  const attributes = {
    position: new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions }),
  }
  if (normals) attributes.normal = new GeometryAttribute({
    componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: normals,
  })
  if (st) attributes.st = new GeometryAttribute({
    componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(st),
  })
  return new Geometry({
    attributes,
    indices: new Uint16Array(triangles),
    primitiveType: PrimitiveType.TRIANGLES,
    boundingSphere: BoundingSphere.fromVertices(positions),
  })
}

function smoothNormals(points, triangles) {
  const normals = new Float32Array(points.length)
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i] * 3
    const b = triangles[i + 1] * 3
    const c = triangles[i + 2] * 3
    const abEast = points[b] - points[a]
    const abNorth = points[b + 1] - points[a + 1]
    const abUp = points[b + 2] - points[a + 2]
    const acEast = points[c] - points[a]
    const acNorth = points[c + 1] - points[a + 1]
    const acUp = points[c + 2] - points[a + 2]
    const east = abNorth * acUp - abUp * acNorth
    const north = abUp * acEast - abEast * acUp
    const up = abEast * acNorth - abNorth * acEast
    for (const vertex of [a, b, c]) {
      normals[vertex] += east
      normals[vertex + 1] += north
      normals[vertex + 2] += up
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const magnitude = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    normals[i] /= magnitude
    normals[i + 1] /= magnitude
    normals[i + 2] /= magnitude
  }
  return normals
}

function sculpturePoint(longitudinal, angle) {
  const t = longitudinal
  const radius = Math.sqrt(Math.max(0, 1 - t * t))
  const side = Math.cos(angle)
  const vertical = Math.sin(angle)
  const tipHeight = 3.95 + 0.32 * t * t + 0.13 * t
  const top = tipHeight + radius * (height - 3.95 - 0.40 * t)
  const base = tipHeight - radius * 5.45
  const archLift = radius * (5.45 + archHeight - 3.95 - 0.44) * Math.exp(-((t / 0.46) ** 4))
  const bottom = base + archLift
  const omphalos = 0.44 * Math.exp(-20 * t * t - 11 * side * side) * Math.max(0, -vertical)
  const east = radius * (width / 2) * (1 + 0.09 * t) * side + 0.92 * t * t + 0.21 * t
  const north = length / 2 * t + 0.19 * radius * vertical
  const up = (top + bottom + (top - bottom) * vertical) / 2 + omphalos
  return [east, north, up]
}

function sculptureMesh() {
  const bands = 64
  const segments = 56
  const points = sculpturePoint(-1, 0)
  for (let band = 1; band < bands; band++) {
    const t = -Math.cos(Math.PI * band / bands)
    for (let segment = 0; segment < segments; segment++) {
      points.push(...sculpturePoint(t, tau * segment / segments))
    }
  }
  const northPole = points.length / 3
  points.push(...sculpturePoint(1, 0))
  const triangles = []
  for (let segment = 0; segment < segments; segment++) {
    const next = (segment + 1) % segments
    triangles.push(0, 1 + segment, 1 + next)
    for (let band = 0; band < bands - 2; band++) {
      const ring = 1 + band * segments
      const nextRing = ring + segments
      triangles.push(ring + segment, nextRing + segment, nextRing + next,
        ring + segment, nextRing + next, ring + next)
    }
    const lastRing = northPole - segments
    triangles.push(lastRing + segment, northPole, lastRing + next)
  }

  // The rounded, asymmetric surface remains within the published envelope.
  let eastMin = 0
  let eastMax = 0
  let upMax = 0
  for (let i = 0; i < points.length; i += 3) {
    eastMin = Math.min(eastMin, points[i])
    eastMax = Math.max(eastMax, points[i])
    upMax = Math.max(upMax, points[i + 2])
  }
  const eastCenter = (eastMin + eastMax) / 2
  const widthScale = width / (eastMax - eastMin)
  for (let i = 0; i < points.length; i += 3) {
    points[i] = (points[i] - eastCenter) * widthScale
    points[i + 2] = points[i + 2] * (height + settled) / upMax - settled + plazaHeight
  }
  const normals = smoothNormals(points, triangles)
  for (let i = 2; i < points.length; i += 3) points[i] = Math.max(points[i], plazaHeight - 0.02)
  return { points, triangles, normals }
}

/** How much open sky each spot of the plaza near the sculpture sees, as a small grey picture. */
function plazaShade({ points, triangles }) {
  const { cell } = shade
  const columns = Math.round(shade.east * 2 / cell), rows = Math.round(shade.north * 2 / cell)
  const under = new Float32Array(columns * rows).fill(Infinity), over = new Float32Array(columns * rows)
  const splat = (east, north, up) => {
    const at = Math.floor((north + shade.north) / cell) * columns + Math.floor((east + shade.east) / cell)
    under[at] = Math.min(under[at], up)
    over[at] = Math.max(over[at], up)
  }
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => triangles[i + k] * 3)
    // Three spots in each triangle are closer together than the cells.
    for (const [u, v] of [[.6, .2], [.2, .6], [.2, .2]]) {
      const w = 1 - u - v
      splat(...[0, 1, 2].map(k => points[a + k] * u + points[b + k] * v + points[c + k] * w - (k === 2 ? plazaHeight : 0)))
    }
  }
  const rays = 28, light = new Float32Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let open = 0
      for (let ray = 0; ray < rays; ray++) {
        // Even steps of the sine squared weigh every ray the same.
        const sine = Math.sqrt((ray + .5) / rays), rise = Math.sqrt(1 - sine * sine), angle = ray * 2.39996
        let blocked = false
        for (let along = .2; along < 13 && !blocked; along += .45) {
          const x = Math.floor(column + .5 + Math.cos(angle) * sine * along / cell), y = Math.floor(row + .5 + Math.sin(angle) * sine * along / cell)
          if (x < 0 || y < 0 || x >= columns || y >= rows) break
          const up = rise * along, at = y * columns + x
          blocked = up > under[at] - .1 && up < over[at]
        }
        if (!blocked) open++
      }
      light[row * columns + column] = open / rays
    }
  }
  const canvas = document.createElement('canvas')
  canvas.width = columns
  canvas.height = rows
  const context = canvas.getContext('2d'), picture = context.createImageData(columns, rows)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // The first row of a picture is its north edge.
      const at = ((rows - 1 - row) * columns + column) * 4
      picture.data[at] = picture.data[at + 1] = picture.data[at + 2] = light[row * columns + column] * 255
      picture.data[at + 3] = 255
    }
  }
  context.putImageData(picture, 0, 0)
  return canvas
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x100000000
  }
}

// Original equirectangular environment, painted in local compass directions.
// The skyline is west of the plaza. Lake sky and the gardens open to the east.
function reflectionPanorama() {
  const canvas = document.createElement('canvas')
  const horizontal = canvas.width = 1024
  const vertical = canvas.height = 512
  const horizon = vertical / 2
  const ctx = canvas.getContext('2d')
  const random = seededRandom(1404)

  const atmosphere = ctx.createLinearGradient(0, 0, 0, horizon)
  atmosphere.addColorStop(0, '#557aa9')
  atmosphere.addColorStop(0.58, '#90b7de')
  atmosphere.addColorStop(1, '#e6f2fc')
  ctx.fillStyle = atmosphere
  ctx.fillRect(0, 0, horizontal, horizon)
  const floor = ctx.createLinearGradient(0, horizon, 0, vertical)
  floor.addColorStop(0, '#bdbab2')
  floor.addColorStop(0.42, '#898a86')
  floor.addColorStop(1, '#575d60')
  ctx.fillStyle = floor
  ctx.fillRect(0, horizon, horizontal, horizon)

  for (let cloud = 0; cloud < 46; cloud++) {
    const x = random() * horizontal
    const y = 35 + random() * 180
    const radius = 15 + random() * 72
    for (const offset of [-horizontal, 0, horizontal]) {
      ctx.save()
      ctx.translate(x + offset, y)
      ctx.scale(1, 0.30)
      const mist = ctx.createRadialGradient(0, 0, radius * 0.12, 0, 0, radius)
      mist.addColorStop(0, `rgba(255, 253, 245, ${0.25 + random() * 0.35})`)
      mist.addColorStop(1, 'rgba(255, 253, 245, 0)')
      ctx.fillStyle = mist
      ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
      ctx.restore()
    }
  }

  const masonry = ['#b6aba0', '#a49e96', '#98988d', '#bbb0a0', '#7d8b91', '#aeb9bc']
  for (let x = -16; x < horizontal; x += 10 + random() * 10) {
    const west = Math.max(0, Math.cos(x / horizontal * tau))
    const city = west > 0.12 || x < 290 || x > 742
    if (!city) continue
    const footprint = 12 + random() * 19
    const towerHeight = 17 + (west * 75 + 20) * random()
    const top = Math.round(horizon - towerHeight)
    for (const offset of [0, horizontal]) {
      if (x + offset >= horizontal) continue
      const left = Math.round(x + offset)
      ctx.fillStyle = masonry[Math.floor(random() * masonry.length)]
      ctx.fillRect(left, top, footprint, towerHeight + 4)
      ctx.fillStyle = 'rgba(232, 225, 207, .7)'
      ctx.fillRect(left + 1, top, footprint - 2, 2)
      ctx.fillRect(left, top + 2, 2, towerHeight)
      ctx.fillStyle = 'rgba(48, 65, 74, .57)'
      for (let row = top + 5; row < horizon - 2; row += 4) {
        for (let column = left + 4; column < left + footprint - 2; column += 3.4) {
          ctx.fillRect(column, row, 1.5, 2)
        }
      }
    }
  }

  for (let x = -8; x < horizontal + 8; x += 5) {
    const treeHeight = 3 + random() * 9
    ctx.fillStyle = ['#4c6133', '#77854e', '#526c40', '#334a34'][Math.floor(random() * 4)]
    ctx.beginPath()
    ctx.ellipse(x, horizon + 2 - treeHeight / 3, 6 + random() * 4, treeHeight / 2, 0, 0, tau)
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(67, 69, 62, .10)'
  for (let i = 1; i <= 9; i++) {
    const y = horizon + 8 + 2.2 * i * i
    ctx.fillRect(0, y, horizontal, 1 + i / 7)
  }
  return canvas
}

const stoneSource = `
vec3 plazaStone(vec2 point, vec2 spread) {
    vec2 scale = point / vec2(1.52, 1.16);
    vec2 feather = min(spread / vec2(1.52, 1.16), 0.35);
    scale.x += 0.5 * mod(floor(scale.y), 2.0);
    vec2 cell = floor(scale);
    vec2 seams = abs(fract(scale) - 0.5);
    float grout = max(smoothstep(0.488 - feather.x, 0.50, seams.x), smoothstep(0.486 - feather.y, 0.50, seams.y));
    float aggregate = fract(sin(dot(cell, vec2(21.81, 98.93))) * 15385.93);
    vec3 granite = mix(vec3(0.57, 0.57, 0.54), vec3(0.75, 0.73, 0.69), aggregate * 0.56 + 0.22);
    granite *= 1.0 - grout * (0.23 - max(feather.x, feather.y) * 0.5);
    vec2 at = point / vec2(${(shade.east * 2).toFixed(1)}, ${(shade.north * 2).toFixed(1)}) + 0.5;
    vec2 margin = smoothstep(vec2(0.0), vec2(0.08), min(at, 1.0 - at));
    float sky = mix(1.0, texture(shadeMap, clamp(at, 0.0, 1.0)).r, margin.x * margin.y);
    return granite * mix(0.16, 1.0, sky);
}
`

const chromeSource = `${stoneSource}
czm_material czm_getMaterial(czm_materialInput inputValue) {
    vec3 viewDirection = normalize(inputValue.positionToEyeEC);
    vec3 normal = normalize(inputValue.normalEC);
    vec3 reflection = reflect(-viewDirection, normal);
    vec3 local = normalize(czm_inverseNormal * reflection);
    float azimuth = atan(local.y, local.x);
    float altitude = asin(clamp(local.z, -1.0, 1.0));
    vec2 uv = vec2(fract(azimuth / 6.2831853 + 0.5), altitude / 3.14159265 + 0.5);
    vec3 mirror = texture(reflectionMap, uv).rgb;
    if (local.z < -0.001) {
        // The lower half mirrors the very stones it stands on, dark where the two meet.
        vec3 place = (czm_inverseModelView * vec4(-inputValue.positionToEyeEC, 1.0)).xyz;
        float reach = max(0.0, place.z - ${plazaHeight}) / -local.z;
        vec2 hit = place.xy + local.xy * reach;
        vec2 inside = step(vec2(${plaza.west.toFixed(1)}, ${plaza.south.toFixed(1)}), hit) * step(hit, vec2(${plaza.east.toFixed(1)}, ${plaza.north.toFixed(1)}));
        vec2 spread = min(fwidth(hit), vec2(4.0));
        mirror = mix(mirror, plazaStone(hit, spread) * 0.92, inside.x * inside.y * (1.0 - smoothstep(18.0, 60.0, reach)));
    }
    float grazingLight = pow(1.0 - max(0.0, dot(viewDirection, normal)), 5.0) * 0.15;
    czm_material material = czm_getDefaultMaterial(inputValue);
    material.diffuse = vec3(0.0);
    material.emission = mix(mirror * 0.94 + vec3(0.032, 0.037, 0.042), vec3(0.9, 0.94, 0.98), grazingLight);
    return material;
}`

const pavementSource = `${stoneSource}
czm_material czm_getMaterial(czm_materialInput inputValue) {
    czm_material material = czm_getDefaultMaterial(inputValue);
    material.diffuse = plazaStone(inputValue.st, fwidth(inputValue.st));
    return material;
}`

function pavement() {
  const { west, east, south, north } = plaza
  const corners = [[west, south], [east, south], [east, north], [west, north]]
  const positions = corners.flatMap(([east, north]) => [east, north, plazaHeight])
  return geometry(positions, [0, 1, 2, 0, 2, 3], {
    st: corners.flat(), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
}

function plazaDetails() {
  const meshes = new Map()
  const random = seededRandom(1888)
  const stone = '#948e82'
  const trunks = '#665345'
  const foliage = ['#4e683d', '#5b7645', '#6c8050', '#73854c', '#526743']
  function box(color, east, north, z, sizeE, sizeN, sizeZ) {
    const e = east + sizeE
    const n = north + sizeN
    const h = z + sizeZ
    add(color, [east, north, z, e, north, z, e, n, z, east, n, z,
      east, north, h, e, north, h, e, n, h, east, n, h],
    [4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7])
  }
  function add(color, points, triangles) {
    let mesh = meshes.get(color)
    if (!mesh) {
      mesh = { points: [], triangles: [] }
      meshes.set(color, mesh)
    }
    const shift = mesh.points.length / 3
    mesh.points.push(...points)
    for (const index of triangles) mesh.triangles.push(index + shift)
  }
  box(stone, -22.0, -28.15, -0.80, 0.50, 68, 0.93)
  box(stone, 40.5, -28.15, -0.80, 0.48, 68, 0.93)
  for (const north of [-28.35, 39.52]) {
    box(stone, -21.5, north, -0.68, 62, 0.48, 0.81)
  }
  for (let step = 0; step < 4; step++) {
    const east = -22.7 - step * 0.55
    const z = plazaHeight - (step + 1) * 0.19
    box(step % 2 ? '#a8a295' : '#bcb6a9', east, -17.5 + step * 0.8, z - 0.17, 0.74, 35 - step * 1.6, 0.17)
  }
  for (const north of [-25, 33]) {
    for (const east of [-16, 25]) {
      box('#433e37', east, north, plazaHeight, 0.15, 0.55, 0.55)
      box('#433e37', east + 2.3, north, plazaHeight, 0.15, 0.55, 0.55)
      box('#7c6350', east - 0.10, north - 0.03, plazaHeight + 0.46, 2.68, 0.61, 0.13)
    }
  }
  return [...meshes].map(([color, mesh]) => new GeometryInstance({
    geometry: geometry(mesh.points, mesh.triangles),
    attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(color)) },
  }))
}

export function createChicagoLandmark(scene) {
  const anchor = new Cartesian3()
  const frame = new Matrix4()
  let primitives
  let materials
  let lastGround

  function create() {
    const sculpture = sculptureMesh(), shadeMap = plazaShade(sculpture)
    const chrome = new Material({ translucent: false, fabric: { uniforms: { reflectionMap: reflectionPanorama(), shadeMap }, source: chromeSource } })
    const granite = new Material({ translucent: false, fabric: { uniforms: { shadeMap }, source: pavementSource } })
    materials = [chrome, granite]
    const solid = (mesh, material, materialSupport, shadows) => scene.primitives.add(new Primitive({
      geometryInstances: new GeometryInstance({ geometry: mesh }), modelMatrix: frame,
      appearance: new MaterialAppearance({ material, materialSupport, flat: true, closed: true, translucent: false }),
      allowPicking: false, asynchronous: false, compressVertices: false, shadows,
    }))
    primitives = [
      solid(geometry(sculpture.points, sculpture.triangles, sculpture), chrome, MaterialAppearance.MaterialSupport.BASIC, ShadowMode.CAST_ONLY),
      solid(pavement(), granite, MaterialAppearance.MaterialSupport.TEXTURED, ShadowMode.RECEIVE_ONLY),
      scene.primitives.add(new Primitive({
        geometryInstances: plazaDetails(), modelMatrix: frame, allowPicking: false, asynchronous: false, shadows: ShadowMode.ENABLED,
        appearance: new PerInstanceColorAppearance({ flat: true, translucent: false }),
      })),
    ]
  }

  return {
    update({ latitude, longitude, groundHeight, altitudeAboveGround = 0, enabled = true }) {
      const north = (latitude - CLOUD_GATE.latitude) * 111195
      const east = (longitude - CLOUD_GATE.longitude) * 82800
      const visible = enabled && Math.hypot(east, north) < viewRadius && altitudeAboveGround < maximumViewHeight
      if (!visible || !Number.isFinite(groundHeight)) {
        for (const primitive of primitives ?? []) primitive.show = false
        return
      }
      if (groundHeight !== lastGround) {
        Cartesian3.fromDegrees(CLOUD_GATE.longitude, CLOUD_GATE.latitude, groundHeight, undefined, anchor)
        Transforms.eastNorthUpToFixedFrame(anchor, undefined, frame)
        for (const primitive of primitives ?? []) Matrix4.clone(frame, primitive.modelMatrix)
        lastGround = groundHeight
      }
      if (!primitives) create()
      for (const primitive of primitives) primitive.show = true
    },
    destroy() {
      for (const primitive of primitives ?? []) scene.primitives.remove(primitive)
      for (const material of materials ?? []) material.destroy()
      primitives = undefined
      materials = undefined
    },
  }
}
