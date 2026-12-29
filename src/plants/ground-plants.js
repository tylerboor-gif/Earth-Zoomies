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
const RINGS = {
  blades: { patch: 6.4, reach: 3.15, spread: .07, below: 7, count: 11000, most: 20000 },
  lawn: { patch: 18, reach: 8.9, spread: .14, below: 18, count: 42000, most: 60000 },
  // Farther out the same lawn needs fewer, wider blades. They wait until the picture can afford all of the grass.
  sward: { patch: 48, reach: 23.5, spread: .30, below: 16, count: 62000, most: 80000, from: 1 },
  // Past that a lawn is still not flat: tufts a hand wide keep its edge and its nap.
  nap: { patch: 116, reach: 57, spread: .55, below: 14, count: 70000, most: 90000, from: 1 },
  clumps: { patch: 92, reach: 45, spread: 0, below: 60, count: 11000, most: 22000 },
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
    const { context } = this, { patch, reach, spread, most } = RINGS[name]
    const buffer = typedArray => Buffer.createVertexBuffer({ context, typedArray, usage: BufferUsage.STATIC_DRAW })
    const seeds = new Float32Array(most * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    const corners = buffer(mesh.vertices), stride = mesh.strides.reduce((sum, size) => sum + size * 4, 0)
    const attributes = mesh.strides.map((componentsPerAttribute, index) => ({ index, vertexBuffer: corners, componentsPerAttribute,
      componentDatatype: ComponentDatatype.FLOAT, offsetInBytes: index * 12, strideInBytes: stride }))
    attributes.push({ index: attributes.length, vertexBuffer: buffer(seeds), componentsPerAttribute: 4, componentDatatype: ComponentDatatype.FLOAT,
      offsetInBytes: 0, strideInBytes: 16, instanceDivisor: 1 })
    const vertexArray = this.keep(new VertexArray({ context, attributes, indexBuffer: Buffer.createIndexBuffer({ context, typedArray: mesh.indices,
      usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT }) }))
    const size = new Cartesian3(patch, reach, spread)
    const command = new DrawCommand({ vertexArray, count: mesh.indices.length, shaderProgram, modelMatrix: this.frame, owner: this,
      primitiveType: PrimitiveType.TRIANGLES, pass: Pass.OPAQUE, cull: false, occlude: false, boundingVolume: new BoundingSphere(),
      renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } }),
      uniformMap: { ...this.uniforms, u_ring: () => size, u_inner: () => inner } })
    return { ...RINGS[name], command }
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
    for (const { command, below, count, most, reach, from } of this.rings) {
      if (above > below || amount < (from ?? 0) * ORDINARY) continue
      command.instanceCount = Math.min(most, Math.round(count * amount / ORDINARY))
      Cartesian3.clone(frameState.camera.positionWC, command.boundingVolume.center)
      command.boundingVolume.radius = reach + below
      frameState.commandList.push(command)
    }
  }

  destroy() {
    for (const thing of this.owned) if (!thing.isDestroyed()) thing.destroy()
    this.owned = []
    this.rings = undefined
    this.image = undefined
  }
}
