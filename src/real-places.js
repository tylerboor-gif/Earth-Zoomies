import {
  BoundingSphere, Buffer, BufferUsage, Cartesian2, Cartesian3, Cartesian4, ClippingPolygon, ClippingPolygonCollection,
  ComponentDatatype, Credit, DrawCommand, IndexDatatype, Math as CesiumMath, Matrix4, Pass, PixelDatatype,
  PixelFormat, PrimitiveType, RenderState, Sampler, ShaderProgram, ShaderSource, Texture, TextureMagnificationFilter,
  TextureMinificationFilter, TextureWrap, Transforms, VertexArray, BlendingState,
} from 'cesium'
import { liveGroundShaders } from './live-ground-shaders.js'
import { cellOf, regionAt, treeRuns } from './live-ground/recipe.js'
import { blockShaders, fallShaders, grassShaders, groundShaders, skyShaders, treeShaders } from './real-place-shaders.js'

// Hand-prepared real places, drawn from public survey data instead of a photo
// draped over a coarse mesh. tools/places/bake_place.py makes the files.
const BASE = `${import.meta.env?.BASE_URL ?? './'}world/places/`
const PLACES = [
  { id: 'yosemite', west: -119.6617, south: 37.7027, east: -119.5223, north: 37.7673 },
  { id: 'canyon', west: -112.1862, south: 36.0465, east: -112.0498, north: 36.1295 },
]
const LOAD_WITHIN = 22000
const DROP_BEYOND = 45000
const DRAW_BELOW = 60000
const METERS_PER_DEGREE = 111195
const EARTH_RADIUS = 6371000
const GRID = 32
const ROOT_NODE = 1024
const SMALLEST_NODE = 128
const HEIGHT_CELL = 4
const FAR_CELL = 1024
const CLIP_INSET = 700
const GRASS_PATCH = 72
const HOLE_LAP = 20
const SKY_REACH = 70000
const SKY_CEILING = 14000
const QUALITY = {
  low: { split: 1.5, nearTrees: 0, fullTrees: 550, treeReach: 3600, grass: 0, texture: 3072 },
  balanced: { split: 2.1, nearTrees: 100, fullTrees: 750, treeReach: 7000, grass: 26000, texture: 6144 },
  high: { split: 2.8, nearTrees: 200, fullTrees: 1900, treeReach: 11000, grass: 60000, texture: 6144 },
}
// Any other ground on Earth is built while you fly, one square at a time.
const LIVE_URLS = {
  heights: 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png',
  photo: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless/default/WGS84/{z}/{y}/{x}.jpg',
}
const MAP_INDEX = 'https://tiles.openfreemap.org/planet'
const LIVE_BELOW = 14000
const LIVE_REACH = 2300
const FAR_BELOW = 30000
const FAR_REACH = 14000
const LIVE_TREES = { low: 260000, balanced: 700000, high: 1100000 }
const NO_HOLE = new Cartesian4(1, 1, 0, 0)
const CREDIT = '<a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noopener">USGS 3DEP lidar</a> · '
  + 'contains modified Copernicus Sentinel data 2026 · '
  + '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps</a>'

async function bitmap(url, width) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
  const options = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }
  const image = await createImageBitmap(await response.blob(), options)
  if (!width || image.width <= width) return image
  const smaller = await createImageBitmap(image, { ...options, resizeWidth: width,
    resizeHeight: Math.round(image.height * width / image.width), resizeQuality: 'high' })
  image.close()
  return smaller
}

function readLevels(image) {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, image.width, image.height)
  const levels = new Uint16Array(image.width * image.height)
  for (let i = 0; i < levels.length; i++) levels[i] = data[i * 4] << 8 | data[i * 4 + 1]
  return levels
}

function makeTexture(context, source, { repeat = false } = {}) {
  const wrap = repeat ? TextureWrap.REPEAT : TextureWrap.CLAMP_TO_EDGE
  const result = new Texture({
    context, source, flipY: false,
    sampler: new Sampler({ wrapS: wrap, wrapT: wrap,
      minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
      magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 8 }),
  })
  result.generateMipmap()
  source.close?.()
  return result
}

/** Rock, leaf and turf pictures that every place uses. They load once and stay. */
class SharedPictures {
  load() {
    return this.loading ??= Promise.all([bitmap(`${BASE}grain.webp`), bitmap(`${BASE}plants.webp`),
      bitmap(`${BASE}../ground-photos/grass_ground-Diffuse.webp`), bitmap(`${BASE}../ground-photos/damp_beach_sand_02-Diffuse.webp`)])
      .then(pictures => { this.pictures = pictures }, error => {
        this.loading = undefined
        throw error
      })
  }

  upload(context) {
    if (this.textures) return
    const [grain, plants, grass, sand] = this.pictures
    this.textures = {
      grainMap: makeTexture(context, grain, { repeat: true }), plantMap: makeTexture(context, plants),
      grassMap: makeTexture(context, grass, { repeat: true }), sandMap: makeTexture(context, sand, { repeat: true }),
    }
    this.pictures = undefined
  }
}

/** The square grid that every terrain node shares, with a skirt that hides cracks between levels. */
function terrainGrid() {
  const vertices = []
  const indices = []
  const row = GRID + 1
  for (let y = 0; y <= GRID; y++) for (let x = 0; x <= GRID; x++) vertices.push(x / GRID, y / GRID, 0)
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const a = y * row + x
      indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row)
    }
  }
  const edge = []
  for (let x = 0; x < GRID; x++) edge.push([x, 0])
  for (let y = 0; y < GRID; y++) edge.push([GRID, y])
  for (let x = GRID; x > 0; x--) edge.push([x, GRID])
  for (let y = GRID; y > 0; y--) edge.push([0, y])
  const start = vertices.length / 3
  for (const [x, y] of edge) vertices.push(x / GRID, y / GRID, 1)
  edge.forEach(([x, y], i) => {
    const next = (i + 1) % edge.length
    const top = y * row + x
    const nextTop = edge[next][1] * row + edge[next][0]
    indices.push(top, start + i, nextTop, nextTop, start + i, start + next)
  })
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}

/**
 * Tree meshes. Each vertex holds a position in units of tree height, atlas
 * coordinates, and a kind: 0 upright card, 1 card seen from above, 2 solid.
 */
function treeMesh(detail, oak) {
  const vertices = []
  const indices = []
  const quad = (corners, column, row, kind) => {
    const start = vertices.length / 6
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]]
    corners.forEach(([x, y, z], i) => vertices.push(x, y, z,
      (column + .004 + uv[i][0] * .992) / 4, (row + .004 + uv[i][1] * .992) / 2, kind))
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  const upright = (angle, column) => {
    const c = Math.cos(angle) * .5, s = Math.sin(angle) * .5
    quad([[-c, -s, 0], [c, s, 0], [c, s, 1], [-c, -s, 1]], column, 0, 0)
  }
  const flat = (z, reach, column, turn) => {
    const at = i => [Math.cos(turn + i * Math.PI / 2) * reach * 1.414, Math.sin(turn + i * Math.PI / 2) * reach * 1.414, z]
    quad([at(0), at(1), at(2), at(3)], column, 1, 1)
  }
  const side = oak ? 2 : 0
  if (detail === 'near' && !oak) {
    const trunk = vertices.length / 6
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3
      for (const [z, r] of [[-.03, .0115], [.9, .003]]) {
        vertices.push(Math.cos(a) * r, Math.sin(a) * r, z, .126, .47, 2)
      }
    }
    for (let i = 0; i < 6; i++) {
      const a = trunk + i * 2, b = trunk + (i + 1) % 6 * 2
      indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
    let seed = 11
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let whorl = 0; whorl < 27; whorl++) {
      const t = whorl / 26
      const z = .13 + .85 * t
      const boughs = t > .85 ? 4 : 6
      const reach = .010 + .165 * (1 - t) ** .92
      for (let i = 0; i < boughs; i++) {
        const angle = whorl * 2.4 + (i + random() * .6) * 2 * Math.PI / boughs
        const length = reach * (.72 + random() * .5)
        const droop = -length * (.12 + .42 * (1 - t) + random() * .22) + (t > .8 ? length * .7 : 0)
        const c = Math.cos(angle), s = Math.sin(angle), w = length * .43
        const roll = (random() - .5) * .8 * w
        quad([[-s * w, c * w, z + roll], [c * length - s * w, s * length + c * w, z + droop + roll],
          [c * length + s * w, s * length - c * w, z + droop - roll], [s * w, -c * w, z - roll]], 2, 1, 3)
      }
    }
  } else if (detail === 'near') {
    // A trunk with limbs, and leaf sprays over the outside of a round crown.
    const limb = (from, to, thick, thin) => {
      const start = vertices.length / 6
      for (let i = 0; i < 6; i++) {
        const c = Math.cos(i * Math.PI / 3), s = Math.sin(i * Math.PI / 3)
        vertices.push(from[0] + c * thick, from[1] + s * thick, from[2], .13, .47, 2, to[0] + c * thin, to[1] + s * thin, to[2], .13, .47, 2)
      }
      for (let i = 0; i < 6; i++) {
        const a = start + i * 2, b = start + (i + 1) % 6 * 2
        indices.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    limb([0, 0, -.03], [0, 0, .34], .026, .018)
    let seed = 5
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 6; i++) {
      const angle = i * 2.4, reach = .16 + random() * .12
      limb([0, 0, .26 + i * .015], [Math.cos(angle) * reach, Math.sin(angle) * reach, .52 + random() * .22], .012, .004)
    }
    // A crown is a heap of smaller clumps, never one smooth ball.
    const clumps = 11, sprays = 8
    for (let i = 0; i < clumps * sprays; i++) {
      const clump = Math.floor(i / sprays), part = i % sprays
      const height = 1 - (clump + .5) / clumps * 1.62, around = clump * 2.39996, wide = Math.sqrt(1 - height * height)
      const swell = .62 + (clump * 37 % 11) / 11 * .24
      const up = 1 - (part + .5) / sprays * 1.5, round = Math.sqrt(1 - up * up), angle = part * 2.39996 + clump
      const reach = .125 + (clump * 53 % 7) / 7 * .05
      const at = [Math.cos(around) * wide * .37 * swell + Math.cos(angle) * round * reach, Math.sin(around) * wide * .37 * swell + Math.sin(angle) * round * reach,
        .62 + height * .30 * swell + up * reach]
      // Each spray leans with the surface of the crown but never lies quite flat on it.
      const tilt = Math.atan2(round, up) * .8 + (random() - .5) * .9, spin = random() * 6.28
      const size = .09 + random() * .04
      const ca = Math.cos(angle), sa = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt)
      const along = [ca * ct, sa * ct, -st], across = [-sa, ca, 0]
      const corner = (i_, j_) => {
        const u = (Math.cos(spin) * i_ - Math.sin(spin) * j_) * size, v = (Math.sin(spin) * i_ + Math.cos(spin) * j_) * size
        return [0, 1, 2].map(k => at[k] + along[k] * u + across[k] * v)
      }
      quad([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], 1, 1, 3)
    }
  } else {
    const cards = detail === 'middle' ? 3 : 2
    for (let i = 0; i < cards; i++) upright(i * Math.PI / cards + .3, side + i % 2)
    if (oak) {
      flat(.66, .36, 1, .4)
      if (detail === 'middle') {
        flat(.84, .27, 1, 1.1)
        flat(.46, .36, 1, 2.0)
      }
    } else if (detail === 'middle') {
      flat(.26, .185, 0, 0)
      flat(.46, .140, 0, .5)
      flat(.66, .090, 0, 1.0)
      flat(.84, .045, 0, 1.5)
    } else {
      flat(.30, .175, 0, 0)
      flat(.62, .095, 0, .6)
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}

/** Group trees by key in random order, so that any first part of a group is evenly spread. */
function shuffleInto(trees, keyOf) {
  const groups = new Map()
  for (let tree = 0; tree < trees.length / 4; tree++) {
    const key = keyOf(tree)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(tree)
  }
  const result = new Uint16Array(trees.length)
  let at = 0
  let seed = 1864
  for (const group of groups.values()) {
    for (let i = group.length - 1; i >= 0; i--) {
      seed = (seed * 16807) % 2147483647
      const pick = seed % (i + 1)
      const tree = group[pick]
      group[pick] = group[i]
      for (let k = 0; k < 4; k++) result[at++] = trees[tree * 4 + k]
    }
  }
  return result
}

function grassMesh() {
  const vertices = []
  const indices = []
  for (let i = 0; i < 3; i++) {
    const c = Math.cos(i * Math.PI / 3) * .5, s = Math.sin(i * Math.PI / 3) * .5
    const start = vertices.length / 5
    vertices.push(-c, -s, 0, 0, 1, c, s, 0, 1, 1, c, s, 1, 1, 0, -c, -s, 1, 0, 0)
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}

/** The elevation grid of a place on the CPU, for flight physics and for culling. */
export class PlaceHeights {
  constructor(place, levels, columns, rows) {
    this.place = place
    this.levels = levels
    this.columns = columns
    this.rows = rows
  }

  at(east, north) {
    const { place, columns, rows, levels } = this
    const x = Math.max(0, Math.min(columns - 1.001, (east / place.width + .5) * columns - .5))
    const y = Math.max(0, Math.min(rows - 1.001, (.5 - north / place.height) * rows - .5))
    const column = Math.floor(x), row = Math.floor(y)
    const fx = x - column, fy = y - row
    const i = row * columns + column
    const top = levels[i] + (levels[i + 1] - levels[i]) * fx
    const bottom = levels[i + columns] + (levels[i + columns + 1] - levels[i + columns]) * fx
    return place.minHeight + (top + (bottom - top) * fy) * place.heightStep
  }

  geographic(lat, lon) {
    const { west, east, south, north, width, height } = this.place
    if (lon <= west || lon >= east || lat <= south || lat >= north) return undefined
    return this.at(((lon - west) / (east - west) - .5) * width, ((lat - south) / (north - south) - .5) * height)
  }
}

export class PlaceScene {
  constructor(files, quality, credit) {
    Object.assign(this, files)
    this.show = true
    this.credit = credit
    this.quality = quality
    this.origin = Cartesian3.fromDegrees(this.place.lon, this.place.lat)
    this.frame = Transforms.eastNorthUpToFixedFrame(this.origin)
    this.inverse = Matrix4.inverseTransformation(this.frame, new Matrix4())
    this.camera = new Cartesian3()
    this.eye = new Cartesian3()
    this.commands = new Map()
    this.drawn = []
    this.hole = NO_HOLE
    this.near = NO_HOLE
    const { sunAzimuth, sunElevation } = this.place
    this.sun = new Cartesian3(Math.sin(sunAzimuth) * Math.cos(sunElevation),
      Math.cos(sunAzimuth) * Math.cos(sunElevation), Math.sin(sunElevation))
    this.curve = new Cartesian3(Math.tan(CesiumMath.toRadians(this.place.lat)) / EARTH_RADIUS, .5 / EARTH_RADIUS, 0)
    this.nodes = this.rootNodes()
    this.treeCells = this.sortTrees()
  }

  /** True once this ground wears an aerial photograph. */
  get photographed() {
    return Boolean(this.textures?.airWideMap)
  }

  /** Earth curves 6 m across this place, so flat map metres need a small correction. */
  world(east, north, height) {
    const x = east * (1 - north * this.curve.x)
    const y = north + east * east * this.curve.x * .5
    const z = height - (east * east + north * north) * this.curve.y
    return Matrix4.multiplyByPoint(this.frame, new Cartesian3(x, y, z), new Cartesian3())
  }

  bounds(west, south, width, depth, headroom) {
    let low = Infinity, high = -Infinity
    for (let y = 0; y <= 12; y++) {
      for (let x = 0; x <= 12; x++) {
        const height = this.heights.at(west + width * x / 12, south + depth * y / 12)
        low = Math.min(low, height)
        high = Math.max(high, height)
      }
    }
    high += headroom
    return { low, high, sphere: new BoundingSphere(this.world(west + width / 2, south + depth / 2, (low + high) / 2),
      Math.hypot(width, depth, high - low) / 2 + 12) }
  }

  makeNode(west, south, size) {
    return { west, south, size, children: null, uniform: new Cartesian3(west, south, size),
      ...this.bounds(west, south, size, size, 0) }
  }

  rootNodes() {
    const { width, height } = this.place
    const nodes = []
    const size = this.place.rootNode ?? ROOT_NODE
    for (let south = -height / 2; south < height / 2; south += size) {
      for (let west = -width / 2; west < width / 2; west += size) nodes.push(this.makeNode(west, south, size))
    }
    return nodes
  }

  /** Trees arrive sorted by cell, so each cell is one run of the shared buffer. */
  sortTrees() {
    const { width, height, treeCell } = this.place
    const near = this.runs(this.trees, treeCell, this.treeRuns)
    // Distant forest draws in blocks of a kilometre, to keep the number of draw calls low.
    this.farTrees ??= shuffleInto(this.trees, tree => cellOf(this.trees, tree, width, height, FAR_CELL))
    const blocks = this.runs(this.farTrees, FAR_CELL, this.farRuns)
    for (const block of blocks) {
      block.far = true
      block.cells = near.filter(({ west, south }) => west >= block.west && west < block.west + FAR_CELL
        && south >= block.south && south < block.south + FAR_CELL)
    }
    return blocks
  }

  /** The builder of living ground has already counted its own trees. */
  runs(trees, size, counted) {
    const { width, height } = this.place
    const columns = width / size
    const list = counted ?? treeRuns(trees, width, height, size)
    const cells = []
    for (let i = 0; i < list.length; i += 4) {
      const [cell, start, count, oaks] = list.subarray(i, i + 4)
      const west = cell % columns * size - width / 2
      const south = height / 2 - (Math.floor(cell / columns) + 1) * size
      cells.push({ start, count, oaks, west, south, size, arrays: {}, ...this.bounds(west, south, size, size, 45) })
    }
    return cells
  }

  /** Upload the sheets, one each frame when the player is already flying. */
  uploadSheets(context) {
    const { sheets, heights } = this
    this.textures ??= {}
    if (!this.textures.heightMap) {
      let { metres } = this
      this.metres = undefined
      if (!metres) {
        metres = new Float32Array(heights.levels.length)
        for (let i = 0; i < metres.length; i++) metres[i] = this.place.minHeight + heights.levels[i] * this.place.heightStep
      }
      this.textures.heightMap = new Texture({
        context, width: heights.columns, height: heights.rows, flipY: false,
        pixelFormat: PixelFormat.RED, pixelDatatype: PixelDatatype.FLOAT,
        source: { width: heights.columns, height: heights.rows, arrayBufferView: metres },
        sampler: Sampler.NEAREST,
      })
      if (this.place.live) return false
    }
    for (const name of Object.keys(sheets)) {
      this.textures[`${name}Map`] = makeTexture(context, sheets[name])
      delete sheets[name]
      if (this.place.live) return false
    }
    return true
  }

  build(context) {
    if (!this.uploadSheets(context)) return
    this.shared.upload(context)

    this.uniforms = {
      u_place: () => this.placeSize,
      u_curve: () => this.curve,
      u_sun: () => this.sun,
      u_camera: () => this.camera,
      u_eye: () => this.eye,
      u_time: () => this.daylight.time,
      u_edge: () => this.place.far ? 6 : 1,
      u_live: () => this.place.live ? 1 : 0,
      u_layered: () => this.place.layered ? 1 : 0,
      u_hole: () => this.hole,
      u_near: () => this.near,
      ...this.daylight.uniforms(context),
      ...this.photos.uniforms(context, this.place.lat, this.place.lon, this.place.width / (this.place.east - this.place.west),
        this.place.height / (this.place.north - this.place.south)),
      u_look: () => this.photographed ? this.photos.look : 0,
      u_airWide: () => this.textures.airWideMap ?? context.defaultTexture,
      u_airWideReady: () => this.photographed ? 1 : 0,
      ...Object.fromEntries(Object.entries({ ...this.textures, ...this.shared.textures }).map(([name, value]) => [`u_${name}`, () => value])),
    }
    this.placeSize = new Cartesian2(this.place.width, this.place.height)

    const vertexBuffer = typedArray => Buffer.createVertexBuffer({ context, typedArray, usage: BufferUsage.STATIC_DRAW })
    const indexBuffer = typedArray => Buffer.createIndexBuffer({ context, typedArray,
      usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT })
    const keep = mesh => ({ vertices: vertexBuffer(mesh.vertices), indices: indexBuffer(mesh.indices), count: mesh.indices.length })
    const program = ([vertexShaderSource, fragmentShaderSource], attributeLocations) =>
      ShaderProgram.fromCache({ context, vertexShaderSource, fragmentShaderSource, attributeLocations })
    const attribute = (index, buffer, components, offset, stride, extra) => ({
      index, vertexBuffer: buffer, componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: components,
      offsetInBytes: offset, strideInBytes: stride, ...extra,
    })

    const grid = keep(terrainGrid())
    this.ground = {
      count: grid.count,
      array: new VertexArray({ context, attributes: [attribute(0, grid.vertices, 3, 0, 12)], indexBuffer: grid.indices }),
      program: program(this.place.live ? liveGroundShaders : groundShaders, { corner: 0 }),
      whole: this.place.live ? program([liveGroundShaders[0], new ShaderSource({ defines: ['WHOLE'], sources: [liveGroundShaders[1]] })], { corner: 0 }) : undefined,
      state: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true }),
    }

    // Open sea and desert can have no trees at all, but a buffer cannot be empty.
    const treeData = trees => vertexBuffer(trees.length ? trees : new Uint16Array(4))
    this.treeBuffer = treeData(this.trees)
    this.farBuffer = treeData(this.farTrees)
    this.trees = this.farTrees = undefined
    this.treeMeshes = {}
    for (const detail of ['near', 'middle', 'far']) {
      for (const oak of [false, true]) this.treeMeshes[detail + oak] = keep(treeMesh(detail, oak))
    }
    this.treeArray = (cell, key) => cell.arrays[key] ??= new VertexArray({
      context,
      attributes: [
        attribute(0, this.treeMeshes[key].vertices, 3, 0, 24),
        attribute(1, this.treeMeshes[key].vertices, 3, 12, 24),
        attribute(2, cell.far ? this.farBuffer : this.treeBuffer, 4, cell.start * 8, 8,
          { componentDatatype: ComponentDatatype.UNSIGNED_SHORT, instanceDivisor: 1 }),
      ],
      indexBuffer: this.treeMeshes[key].indices,
    })
    // Cesium only honours holes in a shadow for shaders with this define, and leaves need them.
    const leaves = new ShaderSource({ defines: ['HAS_CLIPPING_PLANES'], sources: [treeShaders[1]] })
    this.treeProgram = program([treeShaders[0], leaves], { corner: 0, card: 1, tree: 2 })
    this.plantState = RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } })

    const grass = keep(grassMesh())
    const seeds = new Float32Array(QUALITY.high.grass * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    this.grass = {
      count: grass.count,
      program: program(grassShaders, { corner: 0, uv: 1, seed: 2 }),
      array: new VertexArray({
        context,
        attributes: [attribute(0, grass.vertices, 3, 0, 20), attribute(1, grass.vertices, 2, 12, 20),
          attribute(2, vertexBuffer(seeds), 4, 0, 16, { instanceDivisor: 1 })],
        indexBuffer: grass.indices,
      }),
    }
    this.blockDraw = this.buildBlocks(context, attribute, program)
    this.falls = this.buildFalls(context, keep, attribute, program)
    this.sky = this.buildSky(context, keep, attribute, program)
    this.ready = true
  }

  /** The city beyond the detailed streets, as one mesh of plain sunlit blocks. */
  buildBlocks(context, attribute, program) {
    if (!this.blocks) return undefined
    const { vertices, indices } = this.blocks
    this.blocks = undefined
    const buffer = Buffer.createVertexBuffer({ context, typedArray: vertices, usage: BufferUsage.STATIC_DRAW })
    return this.command('blocks', {
      vertexArray: new VertexArray({ context,
        attributes: [attribute(0, buffer, 3, 0, 32), attribute(1, buffer, 2, 12, 32), attribute(2, buffer, 3, 20, 32)],
        indexBuffer: Buffer.createIndexBuffer({ context, typedArray: indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_INT }),
      }),
      count: indices.length,
      shaderProgram: program(blockShaders, { corner: 0, wall: 1, block: 2 }),
      renderState: this.plantState,
      boundingVolume: new BoundingSphere(this.origin, this.place.width),
      uniformMap: this.uniforms,
    })
  }

  /** One soft white ribbon for each real waterfall, along its surveyed drop. */
  buildFalls(context, keep, attribute, program) {
    const vertices = []
    const indices = []
    for (const { path, width } of this.place.falls ?? []) {
      const [topX, topY, top] = path[0]
      const [endX, endY] = path.at(-1)
      const length = Math.hypot(endX - topX, endY - topY) || 1
      const ax = (endX - topX) / length, ay = (endY - topY) / length
      const drop = top - path.at(-1)[2]
      const start = vertices.length / 6
      path.forEach(([x, y, z], i) => {
        const fallen = top - z
        const half = width * (.42 + .75 * fallen / drop)
        // Falling water leaves the wall, so hold it a little way out.
        const out = Math.min(5, 1.2 + fallen * .05)
        for (const side of [-1, 1]) {
          vertices.push(x + ax * out - ay * half * side, y + ay * out + ax * half * side, z + 1.1, side * .5 + .5, fallen, drop)
        }
        if (i) {
          const a = start + i * 2
          indices.push(a - 2, a - 1, a, a, a - 1, a + 1)
        }
      })
    }
    if (!indices.length) return undefined
    const mesh = keep({ vertices: new Float32Array(vertices), indices: new Uint16Array(indices) })
    return this.command('falls', {
      vertexArray: new VertexArray({ context, indexBuffer: mesh.indices,
        attributes: [attribute(0, mesh.vertices, 3, 0, 24), attribute(1, mesh.vertices, 3, 12, 24)] }),
      count: mesh.count,
      shaderProgram: program(fallShaders, { corner: 0, flow: 1 }),
      renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: false,
        cull: { enabled: false }, blending: BlendingState.ALPHA_BLEND }),
      pass: Pass.TRANSLUCENT,
      boundingVolume: new BoundingSphere(this.origin, 9000),
      uniformMap: this.uniforms,
    })
  }

  buildSky(context, keep, attribute, program) {
    const vertices = []
    const indices = []
    const around = 48, up = 14
    for (let y = 0; y <= up; y++) {
      const rise = -.10 + (Math.PI / 2 + .10) * y / up
      for (let x = 0; x <= around; x++) {
        const turn = x / around * 2 * Math.PI
        vertices.push(Math.cos(turn) * Math.cos(rise), Math.sin(turn) * Math.cos(rise), Math.sin(rise))
        if (x === around || y === up) continue
        const a = y * (around + 1) + x
        indices.push(a, a + 1, a + around + 1, a + 1, a + around + 2, a + around + 1)
      }
    }
    const mesh = keep({ vertices: new Float32Array(vertices), indices: new Uint16Array(indices) })
    this.skyFrame = new Matrix4()
    this.skyFade = 1
    return this.command('sky', {
      vertexArray: new VertexArray({ context, indexBuffer: mesh.indices, attributes: [attribute(0, mesh.vertices, 3, 0, 12)] }),
      count: mesh.count,
      shaderProgram: program(skyShaders, { corner: 0 }),
      renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: false,
        cull: { enabled: false }, blending: BlendingState.ALPHA_BLEND }),
      pass: Pass.TRANSLUCENT, modelMatrix: this.skyFrame, cull: false,
      // Materials read the shadow map themselves. Cesium only aims it when something on show asks for shadows.
      receiveShadows: true,
      uniformMap: { ...this.uniforms, u_reach: () => SKY_REACH, u_fade: () => this.skyFade },
    })
  }

  command(key, options) {
    let command = this.commands.get(key)
    if (!command) {
      command = new DrawCommand({ primitiveType: PrimitiveType.TRIANGLES, modelMatrix: this.frame, owner: this,
        pass: Pass.OPAQUE, cull: true, occlude: false, ...options })
      this.commands.set(key, command)
    }
    return command
  }

  distance({ west, south, low, high, size }) {
    const { x, y, z } = this.camera
    return Math.hypot(Math.max(west - x, 0, x - west - size), Math.max(south - y, 0, y - south - size),
      Math.max(low - z, 0, z - high))
  }

  /** True where a finer place covers all of this ground. */
  covered({ west, south, size }) {
    const { x, y, z, w } = this.hole
    return z > x && west > x + HOLE_LAP && south > y + HOLE_LAP && west + size < z - HOLE_LAP && south + size < w - HOLE_LAP
  }

  drawGround(node, list, visible) {
    if (visible(node.sphere) === false || this.covered(node)) return
    if (node.size > (this.place.smallestNode ?? SMALLEST_NODE) && this.distance(node) < node.size * this.quality.split * (this.place.live ? 1 : 1.4)) {
      const half = node.size / 2
      node.children ??= [0, 1, 2, 3].map(i => this.makeNode(node.west + (i & 1) * half, node.south + (i >> 1) * half, half))
      for (const child of node.children) this.drawGround(child, list, visible)
      return
    }
    node.command ??= this.command(node, {
      vertexArray: this.ground.array, count: this.ground.count, shaderProgram: this.ground.program,
      renderState: this.ground.state, boundingVolume: node.sphere,
      uniformMap: { ...this.uniforms, u_node: () => node.uniform },
    })
    node.command.shaderProgram = this.ground.whole && this.unbroken(node) ? this.ground.whole : this.ground.program
    this.drawn.push(node)
  }

  /** True where no part of this ground dissolves at the border or makes way for a finer place. */
  unbroken({ west, south, size }) {
    const { width, height, far } = this.place
    const rim = 720 * (far ? 6 : 1), { x, y, z, w } = this.hole
    if (west < rim - width / 2 || south < rim - height / 2 || west + size > width / 2 - rim || south + size > height / 2 - rim) return false
    return z <= x || west > z || south > w || west + size < x || south + size < y
  }

  drawTrees(cell, list, visible) {
    const { nearTrees, fullTrees, treeReach } = this.quality
    const distance = this.distance(cell)
    if (distance > treeReach || !visible(cell.sphere)) return
    if (cell.far && distance < fullTrees * .5) {
      for (const part of cell.cells) this.drawTrees(part, list, visible)
      return
    }
    // Far away, fewer but slightly wider trees cover the ground just as well.
    const share = distance <= fullTrees ? 1 : Math.max(.22, fullTrees / distance)
    const instanceCount = Math.max(1, Math.round(cell.count * share))
    cell.share = share
    const details = []
    if (distance < nearTrees) details.push('near')
    if (distance < fullTrees * .5) details.push('middle')
    else details.push('far')
    for (const detail of details) {
      for (const oak of cell.oaks ? [false, true] : [false]) {
        const key = detail + oak
        const id = `${cell.far ? 'far' : 'near'}/${cell.start}/${key}`
        const command = this.commands.get(id) ?? this.command(id, {
          vertexArray: this.treeArray(cell, key), count: this.treeMeshes[key].count, instanceCount,
          shaderProgram: this.treeProgram, renderState: this.plantState, boundingVolume: cell.sphere,
          uniformMap: { ...this.uniforms,
            u_share: () => cell.share,
            u_kindTone: () => oak ? 1 : 0,
            u_kind: () => Cartesian3.fromElements(oak ? 1 : 0, detail === 'near' ? 1 : 0, this.quality.nearTrees, this.kind ??= new Cartesian3()),
          },
        })
        command.instanceCount = instanceCount
        command.castShadows = !cell.far && detail !== 'far' && distance < 420
        list.push(command)
      }
    }
  }

  update(frameState) {
    if (!frameState.passes.render || !this.show && this.ready) return
    if (!this.ready) this.build(frameState.context)
    if (!this.ready || !this.show) return
    Matrix4.multiplyByPoint(this.inverse, frameState.camera.positionWC, this.eye)
    const { x, y, z } = this.eye
    const east = x * (1 + y * this.curve.x)
    this.camera.x = east
    this.camera.y = y - east * east * this.curve.x * .5
    this.camera.z = z + (x * x + y * y) * this.curve.y
    const volume = frameState.cullingVolume
    const visible = sphere => volume.computeVisibility(sphere) !== -1
    const list = frameState.commandList
    for (const cell of this.treeCells) this.drawTrees(cell, list, visible)
    // The ground costs the most for each pixel, so it comes after everything that can hide it.
    // Nearest first, so that hills and yards in front spare the graphics card the ones behind.
    this.drawn.length = 0
    for (const node of this.nodes) this.drawGround(node, list, visible)
    for (const node of this.drawn) node.away = this.distance(node)
    this.drawn.sort((a, b) => a.away - b.away)
    for (const node of this.drawn) list.push(node.command)
    const above = this.camera.z - this.heights.at(this.camera.x, this.camera.y)
    if (this.quality.grass && above < 60 && !this.place.far) {
      const grass = this.command('grass', {
        vertexArray: this.grass.array, count: this.grass.count, shaderProgram: this.grass.program,
        renderState: this.plantState, cull: false, instanceCount: this.quality.grass,
        boundingVolume: new BoundingSphere(), uniformMap: { ...this.uniforms, u_patch: () => GRASS_PATCH },
      })
      grass.instanceCount = this.quality.grass
      grass.boundingVolume = new BoundingSphere(Cartesian3.clone(frameState.camera.positionWC), GRASS_PATCH + 60)
      list.push(grass)
    }
    if (this.falls) list.push(this.falls)
    if (this.blockDraw) list.push(this.blockDraw)
    this.skyFade = CesiumMath.clamp((SKY_CEILING - z) / 2500, 0, 1)
      * (this.place.live ? 1 : CesiumMath.clamp((LOAD_WITHIN - Math.hypot(x, y)) / 6000, 0, 1))
    if (this.skyFade > 0 && !this.skyOff) {
      const position = frameState.camera.positionWC
      Matrix4.setTranslation(this.frame, position, this.skyFrame)
      this.sky.boundingVolume = new BoundingSphere(Cartesian3.clone(position), SKY_REACH)
      list.push(this.sky)
    }
    frameState.creditDisplay.addCreditToNextFrame(this.credit)
  }

  isDestroyed() {
    return false
  }

  destroy() {
    this.show = false
    for (const texture of Object.values(this.textures ?? {})) texture.destroy()
    for (const sheet of Object.values(this.sheets)) sheet.close?.()
    this.sheets = {}
    if (!this.ready) return
    // Tree cells share their buffers, so only the attribute bindings belong to each one.
    const buffers = new Set([this.treeBuffer, this.farBuffer])
    const arrays = [this.ground.array, this.grass.array, this.falls?.vertexArray, this.blockDraw?.vertexArray, this.sky.vertexArray,
      ...this.treeCells.flatMap(block => [block, ...block.cells]).flatMap(cell => Object.values(cell.arrays))].filter(Boolean)
    for (const mesh of Object.values(this.treeMeshes)) buffers.add(mesh.vertices).add(mesh.indices)
    for (const array of arrays) {
      for (const { vertexBuffer } of array._attributes) buffers.add(vertexBuffer)
      buffers.add(array.indexBuffer)
      array._vao?.destroy?.()
    }
    for (const buffer of buffers) if (!buffer.isDestroyed()) buffer.destroy()
    for (const program of [this.ground.program, this.ground.whole, this.treeProgram, this.grass.program, this.falls?.shaderProgram, this.blockDraw?.shaderProgram, this.sky.shaderProgram]) program?.destroy()
    this.ready = false
  }
}

export class RealPlaces {
  constructor(scene, photos, daylight) {
    this.scene = scene
    this.daylight = daylight
    this.photos = photos
    this.credit = new Credit(CREDIT, true)
    this.quality = QUALITY.balanced
    this.qualityName = 'balanced'
    this.shared = new SharedPictures()
    this.current = undefined
    this.live = {}
    this.next = {}
    this.workers = {}
    this.clipKey = ''
    this.liveRetry = 0
  }

  setQuality(name) {
    this.quality = QUALITY[name] ?? QUALITY.balanced
    this.qualityName = name in QUALITY ? name : 'balanced'
    for (const holder of [this.current, ...Object.values(this.live), ...Object.values(this.next)]) if (holder?.view) holder.view.quality = this.quality
  }

  placeNear(lat, lon, reach) {
    return PLACES.find(({ west, south, east, north }) => {
      const dx = Math.max(west - lon, 0, lon - east) * Math.cos(CesiumMath.toRadians(lat))
      return Math.hypot(dx, Math.max(south - lat, 0, lat - north)) * METERS_PER_DEGREE < reach
    })
  }

  covers(lat, lon) {
    return Boolean(this.placeNear(lat, lon, 1))
  }

  get label() {
    return this.current?.view?.show ? `${this.current.view.place.name} · laser-surveyed terrain` : ''
  }

  /** The surveyed ground in metres, or undefined outside a loaded place. */
  ground(latitude, longitude) {
    return this.current?.view?.heights.geographic(latitude, longitude)
  }

  prepare(lat, lon) {
    const found = this.placeNear(lat, lon, LOAD_WITHIN)
    if (!found) return undefined
    if (this.current?.id === found.id && !(this.current.retryAfter < performance.now())) return this.current.loading
    this.clear()
    const record = { id: found.id }
    this.current = record
    record.loading = this.load(record).catch(error => {
      console.warn(`${found.id} could not load, so the ordinary globe stays.`, error)
      record.retryAfter = performance.now() + 30000
    })
    return record.loading
  }

  async load(record) {
    const folder = `${BASE}${record.id}/`
    const limit = Math.min(this.quality.texture, this.scene.maximumTextureSize ?? 4096)
    const [place, height, trees, relief, light, cover, colour] = await Promise.all([
      fetch(`${folder}place.json`).then(response => response.json()),
      bitmap(`${folder}height.png`),
      fetch(`${folder}trees.bin`).then(response => response.arrayBuffer()),
      bitmap(`${folder}relief.webp`, limit), bitmap(`${folder}light.webp`), bitmap(`${folder}cover.webp`),
      bitmap(`${folder}colour.webp`), this.shared.load(),
    ])
    if (this.current !== record) {
      for (const image of [height, relief, light, cover, colour]) image.close()
      return
    }
    const heights = new PlaceHeights(place, readLevels(height), height.width, height.height)
    if (Math.abs(place.width / height.width - HEIGHT_CELL) > .01) throw new Error('Unexpected elevation grid.')
    height.close()
    record.view = this.scene.primitives.add(new PlaceScene({ place, heights, trees: new Uint16Array(trees),
      shared: this.shared, photos: this.photos, daylight: this.daylight, sheets: { relief, light, cover, colour } }, this.quality, this.credit))
    this.clipGlobe()
    this.scene.requestRender()
  }

  /** The globe keeps drawing under each dissolving border and stops inside it. */
  clipGlobe() {
    const views = [this.current?.view, this.live.near?.view, this.live.far?.view].filter(view => view?.show)
    const key = views.map(({ place }) => place.id ?? place.name).join()
    if (key === this.clipKey) return
    this.clipKey = key
    const polygons = views.map(({ place }) => {
      const { west, south, east, north, width, height } = place
      const inset = CLIP_INSET * (place.far ? 6 : 1)
      const x = inset / width * (east - west), y = inset / height * (north - south)
      const corners = [west + x, south + y, east - x, south + y, east - x, north - y, west + x, north - y]
      return new ClippingPolygon({ positions: Cartesian3.fromDegreesArray(corners) })
    })
    this.scene.globe.clippingPolygons = polygons.length ? new ClippingPolygonCollection({ polygons }) : undefined
  }

  update(lat, lon, height, enabled, speed = 0) {
    if (enabled && height < DRAW_BELOW / 3) void this.prepare(lat, lon)
    if (this.current?.view && !this.placeNear(lat, lon, DROP_BEYOND)) this.clear()
    const view = this.current?.view
    if (view) view.show = enabled && height < DRAW_BELOW
    const baked = view?.show ? view.place : undefined
    // Much faster than this, a square would be behind the player before it is ready.
    const near = this.updateLive('near', lat, lon, enabled && height < LIVE_BELOW, speed < 1400, baked)
    this.updateLive('far', lat, lon, enabled && height < FAR_BELOW, speed < 5000, near ?? baked)
    // The wide country is behind everything, so it is drawn last.
    const wide = this.live.far?.view
    if (wide && this.scene.primitives.get(this.scene.primitives.length - 1) !== wide) this.scene.primitives.raiseToTop(wide)
    let sky = view?.show && view.skyFade > 0
    for (const { view: live } of [this.live.near, this.live.far].filter(Boolean)) {
      live.skyOff = Boolean(sky)
      sky ||= live.show
    }
    this.clipGlobe()
  }

  /** Keep one square of living ground around the player, and build the next before it runs out. */
  updateLive(kind, lat, lon, enabled, slow, inner) {
    const next = this.next[kind]
    if (next?.view?.ready) {
      if (this.live[kind]) this.scene.primitives.remove(this.live[kind].view)
      this.live[kind] = next
      this.next[kind] = undefined
    }
    this.dropFarLive(kind, lat, lon)
    const view = this.live[kind]?.view
    const inside = view && this.withinLive(view.place, lat, lon)
    if (view) {
      view.show = Boolean(enabled && inside)
      view.hole = inner ? this.holeIn(view.place, inner) : NO_HOLE
    }
    if (enabled && slow) this.requestLive(kind, lat, lon, inside ? view.place : undefined)
    return view?.show ? view.place : undefined
  }

  /** Let go of a square once the player is well away from it, finished or not. */
  dropFarLive(kind, lat, lon) {
    const away = ({ west, east, south, north }) => {
      const dLat = (north - south) / 2, dLon = (east - west) / 2
      return !this.withinLive({ west: west - dLon, east: east + dLon, south: south - dLat, north: north + dLat }, lat, lon)
    }
    const next = this.next[kind], live = this.live[kind]
    if (next && away(next.region)) {
      this.next[kind] = undefined
      this.stopWorker(kind)
      if (next.view) this.scene.primitives.remove(next.view)
    }
    if (live && away(live.region)) {
      this.live[kind] = undefined
      this.scene.primitives.remove(live.view)
    }
  }

  /** Free every place that is not around this spot, for when the globe is out of sight. */
  keepOnly(lat, lon) {
    if (this.current && !this.placeNear(lat, lon, DROP_BEYOND)) this.clear()
    for (const kind of ['near', 'far']) this.dropFarLive(kind, lat, lon)
    this.clipGlobe()
  }

  withinLive({ west, east, south, north }, lat, lon) {
    return lon > west && lon < east && lat > south && lat < north
  }

  holeIn(place, { west, east, south, north, width, height }) {
    const x = lon => ((lon - place.west) / (place.east - place.west) - .5) * place.width
    const y = lat => ((lat - place.south) / (place.north - place.south) - .5) * place.height
    const dx = CLIP_INSET / width * (east - west), dy = CLIP_INSET / height * (north - south)
    return new Cartesian4(x(west + dx), y(south + dy), x(east - dx), y(north - dy))
  }

  requestLive(kind, lat, lon, here) {
    if (this.next[kind] || this.liveRetry > performance.now() || !globalThis.Worker) return
    const region = regionAt(lat, lon, kind === 'far')
    if (!region) return
    if (here) {
      if (here.id === region.id) return
      const dx = (lon - here.lon) * METERS_PER_DEGREE * Math.cos(CesiumMath.toRadians(lat))
      if (Math.max(Math.abs(dx), Math.abs(lat - here.lat) * METERS_PER_DEGREE) < (region.far ? FAR_REACH : LIVE_REACH)) return
    }
    const next = { id: region.id, region, spot: { lat, lon } }
    this.next[kind] = next
    next.loading = this.buildLive(kind, region, next).catch(error => {
      if (this.next[kind] !== next) return
      console.warn('The live ground could not be built, so the ordinary globe stays.', error)
      this.next[kind] = undefined
      this.liveRetry = performance.now() + 15000
    })
  }

  async buildLive(kind, region, next) {
    this.mapTiles ??= fetch(import.meta.env?.VITE_OPENFREEMAP_TILEJSON || MAP_INDEX).then(response => response.json())
      .then(({ tiles }) => tiles[0]).catch(error => {
        this.mapTiles = undefined
        throw error
      })
    const [maps] = await Promise.all([this.mapTiles, this.shared.load()])
    if (this.next[kind] !== next) return
    const { place, levels, sheets, seconds, ...parts } = await this.askWorker(kind,
      { place: region, spot: next.spot, urls: { ...LIVE_URLS, maps }, budget: LIVE_TREES[this.qualityName] })
    if (this.next[kind] !== next) return
    next.seconds = seconds
    const size = Math.sqrt(levels.length)
    next.view = this.scene.primitives.add(new PlaceScene({
      place, ...parts, shared: this.shared, photos: this.photos, daylight: this.daylight, heights: new PlaceHeights(place, levels, size, size),
      sheets: Object.fromEntries(Object.entries(sheets).map(([name, sheet]) => [name, sheet.image ?? { width: sheet.size, height: sheet.size, arrayBufferView: sheet.data }])),
    }, this.quality, this.credit))
    next.view.show = false
    this.scene.requestRender()
  }

  /** Each square gets a fresh worker. An idle one would sit on gigabytes of scrap from its last build. */
  askWorker(kind, job) {
    this.stopWorker(kind)
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./live-ground/worker.js', import.meta.url), { type: 'module' })
      const finish = settle => {
        worker.terminate()
        if (this.workers[kind]?.worker === worker) this.workers[kind] = undefined
        settle()
      }
      this.workers[kind] = { worker, stop: () => finish(() => reject(new Error('The ground builder was stopped.'))) }
      worker.onmessage = ({ data }) => finish(() => data.error ? reject(new Error(data.error)) : resolve(data.result))
      worker.onerror = event => finish(() => reject(new Error(event.message || 'The ground builder stopped.')))
      worker.postMessage(job)
    })
  }

  stopWorker(kind) {
    this.workers[kind]?.stop()
  }

  /** True once both squares of living ground are on the graphics card. */
  get settled() {
    return Boolean(this.live.near?.view.ready && this.live.far?.view.ready)
  }

  /** True while a prepared or live place is on screen, so the globe can match its light. */
  get visible() {
    return Boolean(this.current?.view?.show || this.live.near?.view.show || this.live.far?.view.show)
  }

  /** West, south, east and north in degrees of the prepared place on show. */
  get surveyedArea() {
    if (!this.current?.view?.show) return
    const { west, south, east, north } = this.current.view.place
    return [west, south, east, north]
  }

  /** True when the ground around the player, or else the bare globe, wears its aerial photograph. */
  photographed(onGlobe) {
    const near = this.live.near?.view
    return near?.show ? near.photographed : onGlobe
  }

  /** True where the globe under the player is hidden. */
  standsOn(lat, lon) {
    return this.ground(lat, lon) !== undefined || Boolean(this.live.near?.view.show || this.live.far?.view.show)
  }

  /** Tell the plain far city where the detailed streets have taken over. */
  setStreets(rectangle) {
    const view = this.live.near?.view
    if (!view) return
    if (!rectangle) {
      view.near = NO_HOLE
      return
    }
    const { place } = view
    const x = lon => ((lon - place.west) / (place.east - place.west) - .5) * place.width
    const y = lat => ((lat - place.south) / (place.north - place.south) - .5) * place.height
    view.near = new Cartesian4(x(rectangle.west), y(rectangle.south), x(rectangle.east), y(rectangle.north))
  }

  clear() {
    const { view } = this.current ?? {}
    this.current = undefined
    if (view) {
      view.show = false
      this.clipGlobe()
      this.scene.primitives.remove(view)
    }
  }
}
