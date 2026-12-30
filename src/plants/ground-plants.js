import {
  BoundingRectangle, BoundingSphere, Buffer, BufferUsage, Cartesian3, Cartesian4, ComponentDatatype, DrawCommand, Framebuffer, IndexDatatype,
  Pass, PixelDatatype, PixelFormat, PrimitiveType, RenderState, Sampler, ShaderProgram, Texture, TextureMagnificationFilter,
  TextureMinificationFilter, TextureWrap, VertexArray,
} from 'cesium'
import { pixelsOf } from '../pixels.js'
import { bladeShaders, clumpShaders, pavingShaders, turfShaders } from './ground-shaders.js'

// Grass, weeds, flowers and ferns around the player's feet.
const PICTURE = `${import.meta.env?.BASE_URL ?? './'}world/plants/ground-plants.webp`
const TURF_SPAN = 128, TURF_PIXELS = 512, TURF_STEP = 16
const TURF_SECONDS = 2.5
// Metres across which plants repeat, how far they reach, and up to which height above ground they are drawn.
// A ring is drawn in squares by squares parts, so that those behind the player stay out.
const RINGS = {
  blades: { squares: 1, patch: 6.4, reach: 3.15, spread: .07, below: 7, count: 11000, most: 20000 },
  lawn: { squares: 1, patch: 18, reach: 8.9, spread: .14, below: 18, count: 42000, most: 60000 },
  // Farther out the same lawn needs fewer, wider blades. They wait until the picture can afford all of the grass.
  sward: { squares: 4, patch: 48, reach: 23.5, spread: .30, below: 16, count: 62000, most: 80000, from: 1 },
  // Past that a lawn is still not flat: tufts a hand wide keep its edge and its nap.
  nap: { squares: 4, patch: 116, reach: 57, spread: .55, below: 14, count: 70000, most: 90000, from: 1 },
  clumps: { squares: 4, patch: 92, reach: 45, spread: 0, below: 60, count: 11000, most: 22000 },
}
// The quality settings count tufts; this many is the ordinary amount.
const ORDINARY = 26000
const DEFAULT_COVER = new Cartesian4(.8, .2, .25, 0)
const NO_SLAB = new Cartesian4(1, 1, 0, 0)
// Paving that is part of a landmark and on no map, in metres from its middle.
const SLABS = [
  { lat: 41.88265, lon: -87.6233, west: -22, south: -28.5, east: 41, north: 40 },
]

let picture
const loadPicture = () => picture ??= fetch(PICTURE).then(response => {
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.blob()
}).then(pixelsOf).catch(error => {
  picture = undefined
  throw error
})

/** One small patch of single blades: root and height along the blade, then side, direction and bend. */
function bladeMesh(bent) {
  const vertices = [], indices = []
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.39996, reach = Math.sqrt((i + .5) / 7), start = vertices.length / 6
    const root = [Math.cos(angle) * reach, Math.sin(angle) * reach], way = i * 1.9 + 1, bend = .35 + (i * 37 % 7) / 7 * .75
    const shape = bent ? [[0, -1], [0, 1], [.55, -1], [.55, 1], [1, 0]] : [[0, -1], [0, 1], [1, 0]]
    for (const [up, side] of shape) vertices.push(...root, up, side, way, bend)
    if (!bent) indices.push(start, start + 1, start + 2)
    else indices.push(start, start + 1, start + 3, start, start + 3, start + 2, start + 2, start + 3, start + 4)
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices), strides: [3, 3] }
}

function clumpMesh(cards) {
  const vertices = [], indices = []
  for (let i = 0; i < cards; i++) {
    const c = Math.cos(i * Math.PI / cards + .2) * .5, s = Math.sin(i * Math.PI / cards + .2) * .5, start = vertices.length / 3
    vertices.push(-c, -s, 0, c, s, 0, c, s, 1, -c, -s, 1)
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices), strides: [3] }
}

/** Random plants, sorted into the squares of a ring. In a square they lie in random order, so any first part of it is evenly spread. */
export function scatter(most, squares, random = Math.random) {
  const plants = Array.from({ length: most }, () => [random(), random(), random(), random()]), step = value => Math.min(squares - 1, Math.floor(value * squares))
  const lists = Array.from({ length: squares ** 2 }, () => [])
  for (const plant of plants) lists[step(plant[1]) * squares + step(plant[0])].push(plant)
  const starts = [0]
  for (const list of lists) starts.push(starts.at(-1) + list.length)
  return { seeds: new Float32Array(lists.flat(2)), starts }
}

/**
 * Where the plants of a square stand, in metres from the camera. A ring wraps around the camera as `wrapped` does in
 * ground-shaders.js, so its squares can lie in two parts each way. Parts out of reach are left out.
 */
export function squareSpans(square, { squares, patch, reach, inner = 0 }, camera) {
  const spans = (cell, at) => {
    const from = cell / squares - at / patch, low = from - Math.floor(from), high = low + 1 / squares
    return (high > 1 ? [[low, 1], [0, high - 1]] : [[low, high]]).map(ends => ends.map(end => (end - .5) * patch))
  }
  return spans(square % squares, camera.x).flatMap(([west, east]) => spans(Math.floor(square / squares), camera.y).map(([south, north]) =>
    ({ west, east, south, north }))).filter(({ west, east, south, north }) => Math.hypot(Math.max(west, 0, -east), Math.max(south, 0, -north)) < reach
      && Math.hypot(Math.max(-west, east), Math.max(-south, north)) > inner)
}

/**
 * True where `outOfView` in ground-shaders.js would drop every plant of a span. view: how much one metre east and one
 * metre north add to a point's place across the picture and to its distance.
 */
export function outOfView({ west, east, south, north }, { aside, ahead }) {
  const corners = [[west, south], [east, south], [west, north], [east, north]]
    .map(([x, y]) => [x * aside[0] + y * aside[1], x * ahead[0] + y * ahead[1]])
  return corners.every(([, w]) => w < -2.5) || [1, -1].some(side => corners.every(([x, w]) => x * side > Math.abs(w) * 1.05 + 4))
}

export class GroundPlants {
  /** `uniforms` are those of the place, `streets` gives the layer of detailed streets, if there is one. */
  constructor({ context, place, uniforms, frame, streets, uploads }) {
    Object.assign(this, { context, place, uniforms, frame, streets, uploads })
    this.spot = new Cartesian3(NaN, NaN, TURF_SPAN)
    this.slab = NO_SLAB
    this.drawnAt = -Infinity
    this.owned = []
    loadPicture().then(image => { this.image = image }).catch(error => console.warn('The ground plants could not load.', error))
  }

  keep(thing) {
    this.owned.push(thing)
    return thing
  }

  program([vertexShaderSource, fragmentShaderSource], attributeLocations) {
    return this.keep(ShaderProgram.fromCache({ context: this.context, vertexShaderSource, fragmentShaderSource, attributeLocations }))
  }

  build() {
    const { context } = this
    this.sent = this.uploads.batch(context)
    this.turf = this.keep(new Texture({ context, width: TURF_PIXELS, height: TURF_PIXELS, pixelFormat: PixelFormat.RGBA,
      pixelDatatype: PixelDatatype.UNSIGNED_BYTE, sampler: Sampler.LINEAR ?? new Sampler({ minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR }) }))
    this.framebuffer = this.keep(new Framebuffer({ context, colorTextures: [this.turf], destroyAttachments: false }))
    this.plants = this.keep(this.sent.picture({ source: this.image, sampler: new Sampler({
      wrapS: TextureWrap.CLAMP_TO_EDGE, wrapT: TextureWrap.CLAMP_TO_EDGE, minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
      magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 1 }) }, texture => texture.generateMipmap()))
    const cover = Cartesian4.clone(DEFAULT_COVER)
    const { groundCover } = this.place
    if (groundCover) Cartesian4.unpack(groundCover, 0, cover)
    this.cover = cover
    this.uniforms = { ...this.uniforms, u_turfSpot: () => this.spot, u_turfMap: () => this.turf, u_groundPlants: () => this.plants,
      u_groundCover: () => cover, u_slab: () => this.slab }

    const flat = RenderState.fromCache({ viewport: new BoundingRectangle(0, 0, TURF_PIXELS, TURF_PIXELS), depthTest: { enabled: false }, depthMask: false, cull: { enabled: false } })
    const offscreen = { framebuffer: this.framebuffer, renderState: flat, primitiveType: PrimitiveType.TRIANGLES, owner: this }
    this.turfDraw = new DrawCommand({ ...offscreen, vertexArray: context.getViewportQuadVertexArray(),
      shaderProgram: this.program(turfShaders, { position: 0, textureCoordinates: 1 }), uniformMap: this.uniforms })
    this.fit = new Cartesian4()
    this.pavingDraw = new DrawCommand({ ...offscreen, renderState: RenderState.fromCache({ ...flat, colorMask: { red: false, green: false, blue: false, alpha: true } }),
      shaderProgram: this.program(pavingShaders, { corner: 0 }),
      uniformMap: { u_fit: () => this.fit, u_turfSpot: () => this.spot } })

    const blades = this.program(bladeShaders, { root: 0, bend: 1, seed: 2 }), clumps = this.program(clumpShaders, { corner: 0, seed: 1 })
    this.rings = [
      this.ring('blades', bladeMesh(true), blades),
      this.ring('lawn', bladeMesh(false), blades, RINGS.blades.reach * .35),
      this.ring('sward', bladeMesh(false), blades, RINGS.lawn.reach * .55),
      this.ring('nap', bladeMesh(false), blades, RINGS.sward.reach * .6),
      this.ring('clumps', clumpMesh(3), clumps),
    ]
  }

  ring(name, mesh, shaderProgram, inner = 0) {
    const { context } = this, { patch, reach, spread, most, squares } = RINGS[name]
    const buffer = typedArray => Buffer.createVertexBuffer({ context, typedArray, usage: BufferUsage.STATIC_DRAW })
    const { seeds, starts } = scatter(most, squares)
    const corners = buffer(mesh.vertices), stride = mesh.strides.reduce((sum, size) => sum + size * 4, 0)
    const attributes = mesh.strides.map((componentsPerAttribute, index) => ({ index, vertexBuffer: corners, componentsPerAttribute,
      componentDatatype: ComponentDatatype.FLOAT, offsetInBytes: index * 12, strideInBytes: stride }))
    const seedBuffer = buffer(seeds), indexBuffer = Buffer.createIndexBuffer({ context, typedArray: mesh.indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT })
    // Shared by all squares, so they go last and not with the first square.
    for (const shared of [corners, seedBuffer, indexBuffer]) this.keep(shared).vertexArrayDestroyable = false
    const size = new Cartesian3(patch, reach, spread)
    const uniformMap = { ...this.uniforms, u_ring: () => size, u_inner: () => inner }
    const renderState = RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } })
    const commands = starts.slice(0, -1).map(start => new DrawCommand({ vertexArray: this.keep(new VertexArray({ context, indexBuffer, attributes: [...attributes,
      { index: attributes.length, vertexBuffer: seedBuffer, componentsPerAttribute: 4, componentDatatype: ComponentDatatype.FLOAT, offsetInBytes: start * 16, strideInBytes: 16, instanceDivisor: 1 }] })), count: mesh.indices.length, shaderProgram, modelMatrix: this.frame, owner: this,
      primitiveType: PrimitiveType.TRIANGLES, pass: Pass.OPAQUE, cull: false, occlude: false, boundingVolume: new BoundingSphere(), renderState, uniformMap }))
    return { ...RINGS[name], inner, commands, starts }
  }

  /** True once all of it is on the graphics card. */
  get ready() {
    return Boolean(this.rings && this.sent.done)
  }

  /** East and north of the middle of this place. */
  local(lat, lon) {
    const { west, east, south, north, width, height } = this.place
    return [((lon - west) / (east - west) - .5) * width, ((lat - south) / (north - south) - .5) * height]
  }

  paintTurf(camera) {
    const x = Math.round(camera.x / TURF_STEP) * TURF_STEP, y = Math.round(camera.y / TURF_STEP) * TURF_STEP
    const now = performance.now()
    // Photographs and streets arrive while the player stands still, so look again now and then.
    if (x === this.spot.x && y === this.spot.y && now - this.drawnAt < TURF_SECONDS * 1000) return
    this.drawnAt = now
    this.spot.x = x
    this.spot.y = y
    this.slab = NO_SLAB
    for (const { lat, lon, west, south, east, north } of SLABS) {
      const [e, n] = this.local(lat, lon)
      if (Math.hypot(e - x, n - y) < 200) this.slab = new Cartesian4(e + west, n + south, e + east, n + north)
    }
    this.turfDraw.execute(this.context)
    for (const tile of this.streets?.()?.tiles ?? []) {
      if (!tile.draw?.sent.done) continue
      const [e, n] = this.local(tile.lat, tile.lon)
      if (Math.max(Math.abs(e - x), Math.abs(n - y)) > (tile.wide + TURF_SPAN) / 2) continue
      Cartesian4.fromElements(Math.cos(this.place.lat * Math.PI / 180) / Math.cos(tile.lat * Math.PI / 180), 1, e, n, this.fit)
      for (const { block } of tile.draw.blocks) {
        // Only flat blocks hold paving. Whatever casts a shadow is a building.
        if (block.castShadows) continue
        Object.assign(this.pavingDraw, { vertexArray: block.vertexArray, offset: block.offset, count: block.count })
        this.pavingDraw.execute(this.context)
      }
    }
  }

  /** Adds the plants to this frame. `amount` is the quality setting, `above` the camera's height over the ground. */
  update(frameState, camera, above, amount) {
    if (!amount || above > RINGS.clumps.below || !this.rings && !this.image) return
    if (!this.rings) this.build()
    if (!this.sent.done) return
    this.paintTurf(camera)
    const { commandList, camera: { positionWC, rightWC, directionWC, frustum } } = frameState, { frame } = this
    const along = (way, column) => way.x * frame[column] + way.y * frame[column + 1] + way.z * frame[column + 2], m = frustum.projectionMatrix
    const ahead = [along(directionWC, 0), along(directionWC, 4)], view = { ahead, aside: [0, 1].map(i => along(rightWC, i * 4) * m[0] - ahead[i] * m[8]) }
    for (const ring of this.rings) {
      const { commands, starts, below, count, most, reach, from } = ring
      if (above > below || amount < (from ?? 0) * ORDINARY) continue
      const share = Math.min(1, count * amount / ORDINARY / most)
      commands.forEach((command, square) => {
        if (squareSpans(square, ring, camera).every(span => outOfView(span, view))) return
        command.instanceCount = Math.round((starts[square + 1] - starts[square]) * share)
        if (!command.instanceCount) return
        Cartesian3.clone(positionWC, command.boundingVolume.center)
        command.boundingVolume.radius = reach + below
        commandList.push(command)
      })
    }
  }

  destroy() {
    for (const thing of this.owned) if (!thing.isDestroyed()) thing.destroy()
    this.owned = []
    this.rings = undefined
    this.image = undefined
  }
}
