import { frontIn, frontUrl } from './riverfront/front.js'
import {
  BoundingSphere, Buffer, BufferUsage, Cartesian2, Cartesian3, Cartesian4, ClippingPolygon, ClippingPolygonCollection,
  ComponentDatatype, Credit, DrawCommand, IndexDatatype, Math as CesiumMath, Matrix4, Pass, PixelDatatype,
  PixelFormat, PrimitiveType, Rectangle, RenderState, Sampler, ShaderProgram, ShaderSource, Texture, TextureMagnificationFilter,
  TextureMinificationFilter, TextureWrap, Transforms, VertexArray, BlendingState,
} from 'cesium'
import { SATELLITE_URL } from './satellite.js'
import { liveGroundShaders } from './live-ground-shaders.js'
import { degreeMetres, regionAt } from './live-ground/recipe.js'
import { GROUND_CELLS } from './phone/device.js'
import { heavyJob } from './lean-memory.js'
import { GroundPlants } from './plants/ground-plants.js'
import { groundCoverAt } from './plants/climate.js'
import { bakedKind } from './plants/planting.js'
import { upgradeTrees } from './plants/species.js'
import { TREE_QUALITY, TreeLayer, TreeModels } from './plants/trees.js'
import { blockShaders, fallShaders, groundShaders, skyShaders } from './real-place-shaders.js'

// Hand-prepared real places, drawn from public survey data instead of a photo
// draped over a coarse mesh. tools/places/bake_place.py makes the files.
const BASE = `${import.meta.env?.BASE_URL ?? './'}world/places/`
const FLORA = `${BASE}../plants/ecoregions.bin`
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
const CLIP_INSET = 700
// More squares of ground than a frame ever shows.
const MOST_NODES = 1024
const GROUND_LOCATIONS = { corner: 0, node: 1 }
const HOLE_LAP = 20
// From this many metres on, the corners of the ground say well enough how deep it is.
const CORNER_DEPTH_BEYOND = 70
const SKY_REACH = 70000
const SKY_CEILING = 14000
const QUALITY = {
  low: { split: 1.5, trees: TREE_QUALITY.low, grass: 0, texture: 3072 },
  balanced: { split: 2.1, trees: TREE_QUALITY.balanced, grass: 26000, texture: 6144 },
  high: { split: 2.8, trees: TREE_QUALITY.high, grass: 60000, texture: 6144 },
  phone: { split: 1.8, trees: TREE_QUALITY.phone, grass: 12000, texture: 2048 },
}
// Any other ground on Earth is built while you fly, one square at a time.
const LIVE_URLS = {
  heights: 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png',
  photo: SATELLITE_URL,
}
const MAP_INDEX = 'https://tiles.openfreemap.org/planet'
const LIVE_BELOW = 14000
const LIVE_REACH = 2300
const FAR_BELOW = 30000
const FAR_REACH = 14000
const LIVE_TREES = { low: 260000, balanced: 700000, high: 1100000, phone: 260000 }
// Shrubs beside homes are planted this far around the player, and again after this many metres.
const BED_REACH = 340, BED_STEP = 90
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

function makeTexture(context, source, { repeat = false, batch } = {}) {
  const wrap = repeat ? TextureWrap.REPEAT : TextureWrap.CLAMP_TO_EDGE
  const options = { source, sampler: new Sampler({ wrapS: wrap, wrapT: wrap,
    minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
    magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 8 }) }
  // Plain bytes can go in slices. A decoded picture cannot.
  if (batch && source.arrayBufferView) return batch.picture(options, texture => texture.generateMipmap())
  const result = new Texture({ context, flipY: false, ...options })
  result.generateMipmap()
  source.close?.()
  return result
}

/** Rock, leaf and turf pictures that every place uses. They load once and stay. */
class SharedPictures {
  load() {
    return this.loading ??= Promise.all([bitmap(`${BASE}grain.webp`),
      bitmap(`${BASE}../ground-photos/grass_ground-Diffuse.webp`), bitmap(`${BASE}../ground-photos/damp_beach_sand_02-Diffuse.webp`)])
      .then(pictures => { this.pictures = pictures }, error => {
        this.loading = undefined
        throw error
      })
  }

  upload(context) {
    if (this.textures) return
    const [grain, grass, sand] = this.pictures
    this.textures = {
      grainMap: makeTexture(context, grain, { repeat: true }),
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
    this.treeLayer = new TreeLayer(this)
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
    return { west, south, size, children: null,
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

  /** Upload the sheets, a slice each frame when the player is already flying. */
  uploadSheets(context) {
    const { sheets, heights } = this
    this.textures ??= {}
    this.sent ??= this.uploads.batch(context)
    if (this.place.live && this.uploads.busy) return false
    if (!this.textures.heightMap) {
      let { metres } = this
      this.metres = undefined
      if (!metres) {
        metres = new Float32Array(heights.levels.length)
        for (let i = 0; i < metres.length; i++) metres[i] = this.place.minHeight + heights.levels[i] * this.place.heightStep
      }
      this.textures.heightMap = this.sent.picture({
        pixelFormat: PixelFormat.RED, pixelDatatype: PixelDatatype.FLOAT,
        source: { width: heights.columns, height: heights.rows, arrayBufferView: metres },
        sampler: Sampler.NEAREST,
      })
      if (this.place.live) return false
    }
    for (const name of Object.keys(sheets)) {
      this.textures[`${name}Map`] = makeTexture(context, sheets[name], { batch: this.sent })
      delete sheets[name]
      if (this.place.live) return false
    }
    return true
  }

  build(context) {
    if (this.built) {
      this.ready = this.sent.done
      return
    }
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
      grid,
      program: program(this.place.live ? liveGroundShaders : groundShaders, GROUND_LOCATIONS),
      whole: this.place.live ? program([new ShaderSource({ defines: ['CORNER_DEPTH'], sources: [liveGroundShaders[0]] }),
        new ShaderSource({ defines: ['WHOLE', 'LOG_DEPTH_READ_ONLY'], sources: [liveGroundShaders[1]] })], GROUND_LOCATIONS) : undefined,
      state: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true }),
    }

    // One command draws all squares of ground that wear the same shader. `nodes` holds west, south and size of each.
    this.sweeps = [this.ground.program, this.ground.whole].filter(Boolean).map((shaderProgram, i) => {
      const nodes = new Float32Array(MOST_NODES * 3), buffer = Buffer.createVertexBuffer({ context, sizeInBytes: nodes.byteLength, usage: BufferUsage.DYNAMIC_DRAW })
      const array = new VertexArray({ context, indexBuffer: grid.indices, attributes: [attribute(0, grid.vertices, 3, 0, 12), attribute(1, buffer, 3, 0, 12, { instanceDivisor: 1 })] })
      return { nodes, buffer, array, shaderProgram, count: 0, sent: new Float32Array(MOST_NODES * 3), command: this.command(`ground ${i}`, {
        vertexArray: array, count: grid.count, shaderProgram, renderState: this.ground.state, boundingVolume: new BoundingSphere(this.origin, 0), cull: false, uniformMap: this.uniforms }) }
    })

    this.treeLayer.build(context, this.uniforms)
    this.plantState = RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } })

    if (!this.place.far) this.groundPlants = new GroundPlants({ context, place: this.place, uniforms: this.uniforms, frame: this.frame, streets: this.streets, uploads: this.uploads })
    this.blockDraw = this.buildBlocks(context, attribute, program)
    this.falls = this.buildFalls(context, keep, attribute, program)
    this.sky = this.buildSky(context, keep, attribute, program)
    this.built = true
  }

  /** The city beyond the detailed streets: plain sunlit blocks in one mesh, with a command for each square of it. */
  buildBlocks(context, attribute, program) {
    if (!this.blocks) return undefined
    const { vertices, indices, runs, squares } = this.blocks
    this.blocks = undefined
    const buffer = this.sent.vertices(vertices)
    const mesh = {
      vertexArray: new VertexArray({ context,
        attributes: [attribute(0, buffer, 3, 0, 32), attribute(1, buffer, 2, 12, 32), attribute(2, buffer, 3, 20, 32)],
        indexBuffer: this.sent.indices(indices, IndexDatatype.UNSIGNED_INT),
      }),
      shaderProgram: program(blockShaders, { corner: 0, wall: 1, block: 2 }),
      renderState: this.plantState, uniformMap: this.uniforms,
    }
    const { width, height } = this.place, wide = width / squares, deep = height / squares
    return { ...mesh, squares: runs.map(({ column, row, offset, count, low, high, reach }) => {
      const west = column * wide - width / 2, south = height / 2 - (row + 1) * deep
      const sphere = new BoundingSphere(this.world(west + wide / 2, south + deep / 2, (low + high) / 2),
        Math.hypot(wide + reach * 2, deep + reach * 2, high - low) / 2 + 12)
      return { west, south, east: west + wide, north: south + deep, low, high, sphere,
        command: this.command(`blocks ${column} ${row}`, { ...mesh, offset, count, boundingVolume: sphere }) }
    }) }
  }

  /** Nearest first. Squares that the detailed streets or a finer place have taken over whole draw nothing, so they stay out. */
  drawBlocks(list, visible) {
    const { x, y } = this.camera
    const taken = ({ west, south, east, north }) => [this.near, this.hole].some(hole => hole.z > hole.x && west > hole.x && south > hole.y && east < hole.z && north < hole.w)
    const shown = this.blockDraw.squares.filter(square => visible(square.sphere) && !taken(square))
    for (const square of shown) square.away = Math.hypot(Math.max(square.west - x, 0, x - square.east), Math.max(square.south - y, 0, y - square.north))
    for (const { command } of shown.sort((a, b) => a.away - b.away)) list.push(command)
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
      shaderProgram: program([skyShaders[0], new ShaderSource({ defines: ['LOG_DEPTH_READ_ONLY'], sources: [skyShaders[1]] })], { corner: 0 }),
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
    this.drawn.push(node)
  }

  /** Hands the squares of this frame to the graphics card, nearest first. */
  sweepGround(list) {
    for (const node of this.drawn) node.away = this.distance(node)
    this.drawn.sort((a, b) => a.away - b.away)
    for (const sweep of this.sweeps) sweep.count = 0
    for (const node of this.drawn) {
      const sweep = this.sweeps[this.ground.whole && node.away > CORNER_DEPTH_BEYOND && this.unbroken(node) ? 1 : 0]
      if (sweep.count < MOST_NODES) sweep.nodes.set([node.west, node.south, node.size], sweep.count++ * 3)
    }
    for (const { nodes, sent, count, buffer, command } of this.sweeps) {
      if (!count) continue
      const used = count * 3
      let same = true
      for (let i = 0; i < used && same; i++) same = nodes[i] === sent[i]
      if (!same) {
        sent.set(nodes)
        buffer.copyFromArrayView(nodes.subarray(0, used))
      }
      command.instanceCount = count
      command.boundingVolume.radius = this.place.width
      list.push(command)
    }
  }

  /** True where no part of this ground dissolves at the border or makes way for a finer place. */
  unbroken({ west, south, size }) {
    const { width, height, far } = this.place
    const rim = 720 * (far ? 6 : 1), { x, y, z, w } = this.hole
    if (west < rim - width / 2 || south < rim - height / 2 || west + size > width / 2 - rim || south + size > height / 2 - rim) return false
    return z <= x || west > z || south > w || west + size < x || south + size < y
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
    this.treeLayer.update(frameState, visible)
    // The ground costs the most for each pixel, so it comes after everything that can hide it.
    // Nearest first, so that hills and yards in front spare the graphics card the ones behind.
    this.drawn.length = 0
    for (const node of this.nodes) this.drawGround(node, list, visible)
    this.sweepGround(list)
    const above = this.camera.z - this.heights.at(this.camera.x, this.camera.y)
    this.groundPlants?.update(frameState, this.camera, above, this.quality.grass * (this.daylight.grass ?? 1))
    if (this.falls) list.push(this.falls)
    if (this.blockDraw) this.drawBlocks(list, visible)
    this.skyFade = CesiumMath.clamp((SKY_CEILING - z) / 2500, 0, 1)
      * (this.place.live ? 1 : CesiumMath.clamp((LOAD_WITHIN - Math.hypot(x, y)) / 6000, 0, 1))
    if (this.skyFade > 0 && !this.skyOff) {
      const position = frameState.camera.positionWC
      Matrix4.setTranslation(this.frame, position, this.skyFrame)
      this.sky.boundingVolume = new BoundingSphere(Cartesian3.clone(position), SKY_REACH)
      list.push(this.sky)
    }
    frameState.creditDisplay.addCreditToNextFrame(this.credit)
    if (this.photos?.credit) frameState.creditDisplay.addCreditToNextFrame(this.photos.credit)
  }

  isDestroyed() {
    return false
  }

  destroy() {
    this.show = false
    for (const texture of Object.values(this.textures ?? {})) texture.destroy()
    for (const sheet of Object.values(this.sheets)) sheet.close?.()
    this.sheets = {}
    if (!this.built) return
    this.groundPlants?.destroy()
    this.treeLayer.destroy()
    const buffers = new Set()
    const arrays = [...this.sweeps.map(({ array }) => array), this.falls?.vertexArray, this.blockDraw?.vertexArray, this.sky.vertexArray].filter(Boolean)
    for (const array of arrays) {
      for (const { vertexBuffer } of array._attributes) buffers.add(vertexBuffer)
      buffers.add(array.indexBuffer)
      array._vao?.destroy?.()
    }
    for (const buffer of buffers) if (!buffer.isDestroyed()) buffer.destroy()
    for (const program of [this.ground.program, this.ground.whole, this.falls?.shaderProgram, this.blockDraw?.shaderProgram, this.sky.shaderProgram]) program?.destroy()
    this.built = this.ready = false
  }
}

export class RealPlaces {
  constructor(scene, photos, daylight, uploads) {
    this.uploads = uploads
    this.scene = scene
    this.daylight = daylight
    this.photos = photos
    this.credit = new Credit(CREDIT, true)
    this.quality = QUALITY.balanced
    this.qualityName = 'balanced'
    this.shared = new SharedPictures()
    this.models = new TreeModels()
    this.current = undefined
    this.live = {}
    this.next = {}
    this.workers = {}
    this.clipKey = ''
    // Rectangles where the globe is cut away.
    this.cleared = []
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
      bitmap(`${folder}colour.webp`), this.shared.load(), this.models.load(this.qualityName),
    ])
    if (this.current !== record) {
      for (const image of [height, relief, light, cover, colour]) image.close()
      return
    }
    place.groundCover = await groundCoverAt(place.lat, place.lon).catch(() => undefined)
    const heights = new PlaceHeights(place, readLevels(height), height.width, height.height)
    if (Math.abs(place.width / height.width - HEIGHT_CELL) > .01) throw new Error('Unexpected elevation grid.')
    height.close()
    record.view = this.scene.primitives.add(new PlaceScene({ place, heights, trees: upgradeTrees(new Uint16Array(trees), bakedKind(record.id)),
      shared: this.shared, models: this.models, photos: this.photos, streets: () => this.streets, daylight: this.daylight, uploads: this.uploads, sheets: { relief, light, cover, colour } }, this.quality, this.credit))
    this.clipGlobe()
    this.scene.requestRender()
  }

  /** The globe keeps drawing under each dissolving border and stops inside it. */
  clipGlobe() {
    const views = [this.current?.view, this.live.near?.view, this.live.far?.view].filter(view => view?.show)
    const key = views.map(({ place }) => place.id ?? place.name).join()
    if (key === this.clipKey) return
    this.clipKey = key
    const inside = ({ west, south, east, north, width, height }, inset) => {
      const x = inset / width * (east - west), y = inset / height * (north - south)
      return [west + x, south + y, east - x, north - y]
    }
    // Tiles in here need no drawing at all. The clipped edges run along great circles, which bow towards the pole.
    this.cleared = views.map(({ place }) => Rectangle.fromDegrees(...inside(place, CLIP_INSET * (place.far ? 6 : 1) + 60
      + place.width ** 2 / (8 * EARTH_RADIUS) * Math.abs(Math.tan(CesiumMath.toRadians(place.lat))))))
    const polygons = views.map(({ place }) => {
      const [west, south, east, north] = inside(place, CLIP_INSET * (place.far ? 6 : 1))
      const corners = [west, south, east, south, east, north, west, north]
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
    // The ground is behind the streets and the wide country behind everything, so they are drawn last.
    const { primitives } = this.scene, last = [this.live.near?.view, this.live.far?.view].filter(Boolean)
    if (last.some((view, i) => primitives.get(primitives.length - last.length + i) !== view)) for (const view of last) primitives.raiseToTop(view)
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
    } else if (next?.view) {
      // It is sent to the graphics card a piece each frame, so keep frames coming while the player hangs still.
      this.scene.requestRender()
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
    this.mapTiles ??= fetch(import.meta.env?.VITE_OPENFREEMAP_TILEJSON || MAP_INDEX, { signal: AbortSignal.timeout(8000) }).then(response => response.json())
      .then(({ tiles }) => tiles[0]).catch(error => {
        this.mapTiles = undefined
        throw error
      })
    const [maps] = await Promise.all([this.mapTiles, this.shared.load(), this.models.load(this.qualityName)])
    if (this.next[kind] !== next) return
    // The ground under the player goes ahead of everything. The wide country waits its turn between the streets.
    const { place, levels, sheets, seconds, ...parts } = await heavyJob(kind === 'near' ? 0 : 1, () => this.next[kind] !== next ? {} : this.askWorker(kind,
      { place: region, spot: next.spot, urls: { ...LIVE_URLS, maps, flora: new URL(FLORA, document.baseURI).href, front: frontUrl(frontIn(region)) }, budget: LIVE_TREES[this.qualityName], cells: GROUND_CELLS }))
    if (this.next[kind] !== next) return
    next.seconds = seconds
    const size = Math.sqrt(levels.length)
    next.view = this.scene.primitives.add(new PlaceScene({
      place, ...parts, shared: this.shared, models: this.models, photos: this.photos, streets: () => this.streets, daylight: this.daylight, uploads: this.uploads, heights: new PlaceHeights(place, levels, size, size),
      sheets: Object.fromEntries(Object.entries(sheets).map(([name, sheet]) => [name, { width: sheet.size, height: sheet.size, arrayBufferView: sheet.data }])),
    }, this.quality, this.credit))
    next.view.show = false
    if (kind === 'near' && this.scan) next.view.treeLayer.measure(this.scan)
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

  /** True once grass can grow around the player. */
  get planted() {
    return Boolean(this.live.near?.view.groundPlants?.ready)
  }

  /** From 0 in the open to 1 deep in the woods. */
  get gloom() {
    const crowns = Math.max(0, ...[this.current?.view, this.live.near?.view].map(view => view?.show && view.treeLayer.canopy || 0))
    return Math.max(0, Math.min(1, (crowns - .7) / 1.1))
  }

  /** True while a prepared or live place is on screen, so the globe can match its light. */
  get visible() {
    return Boolean(this.current?.view?.show || this.live.near?.view.show || this.live.far?.view.show)
  }

  /** True while our own sky hides everything behind it. */
  get skyWhole() {
    return [this.current?.view, this.live.near?.view, this.live.far?.view].some(view => view?.show && view.ready && !view.skyOff && view.skyFade === 1)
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

  /** A laser scan of the neighbourhood tells how tall its trees are. */
  measure(grid) {
    this.scan = grid
    this.live.near?.view.treeLayer.measure(grid)
    this.carsCleared = undefined
    // Ground that is built but not shown yet must hear of it too, or its trees keep their guessed heights.
    this.next.near?.view?.treeLayer.measure(grid)
  }

  /** Shrubs under the windows of the homes around the player. tiles: street tiles, each with a list of them. */
  plantBeds(tiles, lat, lon) {
    const view = this.live.near?.view
    if (!view?.ready) return
    const { place } = view, metres = degreeMetres(lat), known = this.bedsFor
    const same = known && known.view === view && known.lists.length === tiles.length && tiles.every((tile, i) => tile.shrubs === known.lists[i])
    if (same && Math.hypot((lat - known.lat) * metres.north, (lon - known.lon) * metres.east) < BED_STEP) return
    const middle = { lat: (place.south + place.north) / 2, lon: (place.west + place.east) / 2 }, found = []
    for (const { shrubs, lat: tileLat, lon: tileLon } of tiles) {
      if (!shrubs?.length) continue
      const own = degreeMetres(tileLat)
      for (let i = 0; i < shrubs.length; i += 4) {
        const y = tileLat + shrubs[i + 1] / own.north, x = tileLon + shrubs[i] / own.east
        if (Math.hypot((y - lat) * metres.north, (x - lon) * metres.east) > BED_REACH) continue
        found.push({ east: (x - middle.lon) / (place.east - place.west) * place.width, north: (y - middle.lat) / (place.north - place.south) * place.height, height: shrubs[i + 2], seed: shrubs[i + 3] })
      }
    }
    if (view.treeLayer.setBeds(found)) this.bedsFor = { view, lat, lon, lists: tiles.map(({ shrubs }) => shrubs) }
  }

  /** No tree grows through a parked car. One street tile at a time, for each has thousands of trees. */
  clearCars(tiles) {
    const view = this.live.near?.view
    if (!view?.ready) return
    if (this.carsCleared?.view !== view) this.carsCleared = { view, cars: new WeakSet() }
    const tile = tiles.find(({ parked }) => parked?.length && !this.carsCleared.cars.has(parked))
    if (!tile) return
    const { place } = view, own = degreeMetres(tile.lat), east = place.width / (place.east - place.west), north = place.height / (place.north - place.south)
    const x = (tile.lon - (place.west + place.east) / 2) * east, y = (tile.lat - (place.south + place.north) / 2) * north
    const toPlace = (right, up) => [x + right / own.east * east, y + up / own.north * north], half = tile.wide / 2 + 20
    if (view.treeLayer.clearCars(tile.parked, toPlace, [x - half, y - half, x + half, y + half])) this.carsCleared.cars.add(tile.parked)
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
