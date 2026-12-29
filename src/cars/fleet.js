import {
  BlendEquation, BlendFunction, BoundingSphere, Buffer, BufferUsage, Cartesian2, Cartesian3, ComponentDatatype, DrawCommand, IndexDatatype, Pass, PrimitiveType, RenderState,
  Sampler, ShaderProgram, TextureMagnificationFilter, TextureMinificationFilter, TextureWrap, VertexArray,
} from 'cesium'
import { CARS, CAR_STRIDE } from './parking.js'
import { carShaders } from './shaders.js'

const BASE = `${import.meta.env?.BASE_URL ?? '/'}world/cars/`
const LOCATIONS = { corner: 0, part: 1, bend: 2, st: 3, tone: 4, stand: 5, paint: 6 }
const CORNER_BYTES = 20, COPY_BYTES = 20, SIZES = 4
// How far each size is drawn, in metres, and how many cars may have it at once.
const REACH = [12, 40, 125], MOST = [5, 30, 260]
// How far the eye may move before the cars around it are sorted again.
const STEP = 2
const PICTURES = ['colour', 'shape', 'metal'], STRIP = 128
const { SHORT, UNSIGNED_BYTE, UNSIGNED_SHORT, FLOAT } = ComponentDatatype

async function fetched(name) {
  const response = await fetch(`${BASE}${name}`)
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`)
  return response
}

/** How long the file with these models is. Each model fills up to whole groups of four bytes. */
export const fileSize = sizes => Math.max(...sizes.map(({ at, corners, indices, wide }) => at + corners * CORNER_BYTES + Math.ceil(indices * (wide ? 4 : 2) / 4) * 4))

/** The models of all parked cars. Plain ones load at the start, and detailed ones when a player comes close. */
export class Garage {
  constructor(uploads) {
    this.uploads = uploads
    this.models = CARS.map(() => ({ sizes: [] }))
    // Uploads that wait for a frame of their own.
    this.waiting = []
  }

  /** size: how many bytes the file must have. Reading a damaged one would stop the whole picture. */
  async want(name, size, take) {
    try {
      const bytes = await (await fetched(name)).arrayBuffer()
      if (bytes.byteLength !== size) throw new Error(`${name} has ${bytes.byteLength} bytes instead of ${size}`)
      this.waiting.push(take(bytes))
    } catch (error) {
      console.warn('A car could not load.', error)
    }
  }

  begin() {
    if (this.begun) return
    this.begun = true
    this.want('far.bin', fileSize(CARS.flatMap(({ sizes }) => sizes.slice(2))), bytes => context => CARS.forEach((car, kind) => { for (const size of [2, 3]) this.place(context, kind, size, bytes) }))
  }

  /** Asks for the detailed model of one car. */
  fetchNear(kind) {
    const model = this.models[kind]
    if (model.asked) return
    model.asked = true
    const { name } = CARS[kind]
    this.want(`${name}.bin`, fileSize(CARS[kind].sizes.slice(0, 2)), bytes => context => { for (const size of [0, 1]) this.place(context, kind, size, bytes) })
    for (const picture of PICTURES) fetched(`${name}-${picture}.webp`).then(async response => {
      const asIs = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }, image = await createImageBitmap(await response.blob(), asIs), { width, height } = image
      const strips = await Promise.all(Array.from({ length: Math.ceil(height / STRIP) }, (_, i) => createImageBitmap(image, 0, i * STRIP, width, Math.min(STRIP, height - i * STRIP), asIs)))
      image.close()
      this.waiting.push(context => this.uploads.batch(context).strips(strips, { width, height, sampler: new Sampler({ wrapS: TextureWrap.REPEAT, wrapT: TextureWrap.REPEAT,
        minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 }) }, texture => {
        texture.generateMipmap()
        model[picture] = texture
      }))
    }).catch(error => console.warn('A car could not load.', error))
  }

  place(context, kind, size, bytes) {
    const { at, corners, indices, wide } = CARS[kind].sizes[size], split = at + corners * CORNER_BYTES, sent = this.uploads.batch(context)
    const vertexBuffer = sent.vertices(new Uint8Array(bytes, at, corners * CORNER_BYTES))
    const indexBuffer = sent.indices(new (wide ? Uint32Array : Uint16Array)(bytes, split, indices), wide ? IndexDatatype.UNSIGNED_INT : IndexDatatype.UNSIGNED_SHORT)
    // Shared by the streets of many tiles, so a street that goes must not take them along.
    vertexBuffer.vertexArrayDestroyable = indexBuffer.vertexArrayDestroyable = false
    this.models[kind].sizes[size] = { vertexBuffer, indexBuffer, sent }
  }

  /** The dark patch under a car. */
  patch(context) {
    if (!this.ground) {
      const corners = new ArrayBuffer(4 * CORNER_BYTES), places = new Int16Array(corners), bytes = new Uint8Array(corners)
      ;[[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => {
        places.set([x, y], i * CORNER_BYTES / 2)
        bytes[i * CORNER_BYTES + 6] = 3
      })
      const vertexBuffer = Buffer.createVertexBuffer({ context, typedArray: bytes, usage: BufferUsage.STATIC_DRAW })
      const indexBuffer = Buffer.createIndexBuffer({ context, typedArray: new Uint16Array([0, 1, 2, 0, 2, 3]), usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT })
      vertexBuffer.vertexArrayDestroyable = indexBuffer.vertexArrayDestroyable = false
      this.ground = { vertexBuffer, indexBuffer }
    }
    return this.ground
  }

  /** Call often: it starts one upload a frame. */
  update({ context, frameNumber }) {
    this.begin()
    if (this.frame === frameNumber) return
    this.frame = frameNumber
    this.waiting.shift()?.(context)
  }

  ready(kind, size) {
    const model = this.models[kind]
    return Boolean(model.sizes[size]?.sent.done && (size > 1 || PICTURES.every(picture => model[picture])))
  }

  prepare(context) {
    this.program ??= ShaderProgram.fromCache({ context, vertexShaderSource: carShaders[0], fragmentShaderSource: carShaders[1], attributeLocations: LOCATIONS })
    this.solid ??= RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true })
    // The fourth value of the picture holds the share of skylight, and glass leaves it as it is.
    this.clear ??= RenderState.fromCache({ depthTest: { enabled: true }, depthMask: false, blending: { enabled: true, equationRgb: BlendEquation.ADD, equationAlpha: BlendEquation.ADD,
      functionSourceRgb: BlendFunction.SOURCE_ALPHA, functionDestinationRgb: BlendFunction.ONE_MINUS_SOURCE_ALPHA, functionSourceAlpha: BlendFunction.ZERO, functionDestinationAlpha: BlendFunction.ONE } })
  }

  destroy() {
    for (const { sizes, ...pictures } of this.models) {
      for (const size of sizes) {
        size?.vertexBuffer.destroy()
        size?.indexBuffer.destroy()
      }
      for (const picture of PICTURES) pictures[picture]?.destroy()
    }
    this.ground?.vertexBuffer.destroy()
    this.ground?.indexBuffer.destroy()
    this.program?.destroy()
  }
}

/**
 * Sorts cars by how large they are drawn: the closest get the finest model that is ready.
 * Returns a list of places in cars for every kind and size, and which detailed models are wanted.
 */
export function sortCars(cars, eye, far, near, ready) {
  const lists = CARS.map(() => Array.from({ length: SIZES }, () => [])), around = [], wanted = new Set(), counts = [0, 0, 0]
  for (let at = 0; at < cars.length; at += CAR_STRIDE) {
    const away = Math.hypot(cars[at + 1] - eye.x, cars[at + 2] - eye.y, cars[at + 3] + .7 - eye.z)
    if (away < far) around.push([away, at])
  }
  around.sort((a, b) => a[0] - b[0])
  for (const [away, at] of around) {
    const kind = cars[at]
    if (away < REACH[1] * 2.5 * near) wanted.add(kind)
    let size = 0
    while (size < SIZES - 1 && !(away < REACH[size] * near && counts[size] < MOST[size] && ready(kind, size))) size++
    if (size < SIZES - 1) counts[size]++
    if (ready(kind, size)) lists[kind][size].push(at)
  }
  return { lists, wanted }
}

/** The cars parked in one tile or one garage. cars: CAR_STRIDE numbers each, in the metres of its frame. */
export class Fleet {
  constructor(garage, cars, { owner, frame, uniforms, town = 0 }) {
    Object.assign(this, { garage, cars, owner, frame, uniforms, town })
    this.stood = new Cartesian3(NaN, NaN, NaN)
    this.rows = new Map()
    this.shown = []
  }

  /** One kind in one size: its copies, and the commands that draw them. */
  row(context, kind, size, room) {
    const key = kind * SIZES + size, known = this.rows.get(key)
    if (known?.room >= room) return known
    this.drop(known)
    this.trials = undefined
    const { garage } = this, model = garage.models[kind], { indices, glass } = CARS[kind].sizes[size], half = new Cartesian2(CARS[kind].long / 2, CARS[kind].wide / 2)
    garage.prepare(context)
    const space = Math.max(8, Math.ceil(room * 1.5)), copies = Buffer.createVertexBuffer({ context, sizeInBytes: space * COPY_BYTES, usage: BufferUsage.DYNAMIC_DRAW })
    const array = ({ vertexBuffer, indexBuffer }) => {
      const corner = (index, componentsPerAttribute, componentDatatype, offsetInBytes, normalize = false) => ({ index, vertexBuffer, componentsPerAttribute, componentDatatype, offsetInBytes, strideInBytes: CORNER_BYTES, normalize })
      const copy = (index, componentDatatype, offsetInBytes, normalize = false) => ({ index, vertexBuffer: copies, componentsPerAttribute: 4, componentDatatype, offsetInBytes, strideInBytes: COPY_BYTES, normalize, instanceDivisor: 1 })
      return new VertexArray({ context, indexBuffer, attributes: [corner(0, 3, SHORT, 0), corner(1, 2, UNSIGNED_BYTE, 6), corner(2, 2, SHORT, 8, true), corner(3, 2, UNSIGNED_SHORT, 12, true),
        corner(4, 4, UNSIGNED_BYTE, 16, true), copy(5, FLOAT, 0), copy(6, UNSIGNED_BYTE, 16, true)] })
    }
    const body = array(model.sizes[size]), volume = new BoundingSphere(), fine = size < 2
    const uniformMap = { ...this.uniforms, u_half: () => half, u_fine: () => fine ? 1 : 0, u_town: () => this.town,
      u_skin: () => model.colour ?? context.defaultTexture, u_shape: () => model.shape ?? context.defaultTexture, u_metal: () => model.metal ?? context.defaultTexture }
    const command = options => new DrawCommand({ owner: this.owner, primitiveType: PrimitiveType.TRIANGLES, modelMatrix: this.frame, shaderProgram: garage.program, uniformMap, boundingVolume: volume, cull: true, occlude: false, ...options })
    const row = { room: space, copies, arrays: [body], volume, commands: [] }
    row.commands.push(command({ vertexArray: body, count: fine ? glass : indices, renderState: garage.solid, pass: Pass.OPAQUE, castShadows: size < 3 }))
    if (size < 3) {
      const ground = array(garage.patch(context))
      row.arrays.push(ground)
      row.commands.push(command({ vertexArray: ground, count: 6, renderState: garage.clear, pass: Pass.TRANSLUCENT }))
    }
    if (fine) row.commands.push(command({ vertexArray: body, offset: glass, count: indices - glass, renderState: garage.clear, pass: Pass.TRANSLUCENT }))
    this.rows.set(key, row)
    return row
  }

  /** Behind the title screen: paint, glass and ground patch drawn once, so that the first car near a player costs no pause. */
  rehearse(frameState) {
    const { garage } = this, { context, camera } = frameState
    garage.update(frameState)
    if (!garage.ready(0, 2)) return []
    this.trials ??= this.row(context, 0, 2, 1).commands.map(block => ({ distance: 1, block: Object.assign(DrawCommand.shallowClone(block),
      { count: 3, instanceCount: 1, boundingVolume: new BoundingSphere(new Cartesian3(), 2000) }) }))
    for (const { block } of this.trials) Cartesian3.clone(camera.positionWC, block.boundingVolume.center)
    return this.trials
  }

  drop(row) {
    if (!row) return
    // The list of copies goes with them. The models stay, for they belong to the garage.
    for (const array of row.arrays) array.destroy()
  }

  /** Adds what to draw to parts. eye: the camera in the metres of the frame. far: how far cars are drawn at all. */
  collect(parts, frameState, eye, far, near = 1) {
    const { garage, cars, stood } = this, { context } = frameState
    garage.update(frameState)
    const loaded = garage.models.reduce((sum, model, kind) => sum + Number(garage.ready(kind, 0)) + Number(garage.ready(kind, 2)), 0)
    if (!(Cartesian3.distance(eye, stood) < STEP) || loaded !== this.loaded || far !== this.far) {
      Cartesian3.clone(eye, stood)
      this.loaded = loaded
      this.far = far
      const { lists, wanted } = sortCars(cars, eye, far, near, (kind, size) => garage.ready(kind, size))
      for (const kind of wanted) garage.fetchNear(kind)
      this.shown.length = 0
      lists.forEach((sizes, kind) => sizes.forEach((list, size) => {
        if (!list.length) return
        const row = this.row(context, kind, size, list.length), floats = new Float32Array(list.length * COPY_BYTES / 4), bytes = new Uint8Array(floats.buffer)
        list.forEach((at, i) => {
          for (let k = 0; k < 4; k++) floats[i * 5 + k] = cars[at + 1 + k]
          const paint = cars[at + 5]
          bytes.set([paint >> 16, paint >> 8 & 255, paint & 255, Math.round(cars[at + 6] * 508 + 128)], i * COPY_BYTES + 16)
        })
        row.copies.copyFromArrayView(floats)
        for (const command of row.commands) command.instanceCount = list.length
        row.reach = size < 3 ? REACH[size] * near + 8 : far + 8
        row.parts = row.commands.map((block, k) => ({ block, command: block, distance: k ? 1e6 + 10 - size : 1 + size }))
        this.shown.push(row)
      }))
    }
    for (const row of this.shown) {
      Cartesian3.clone(frameState.camera.positionWC, row.volume.center)
      row.volume.radius = row.reach
      parts.push(...row.parts)
    }
  }

  destroy() {
    for (const row of this.rows.values()) this.drop(row)
    this.rows.clear()
  }
}
