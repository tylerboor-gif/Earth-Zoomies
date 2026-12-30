import {
  BoundingSphere, Buffer, BufferUsage, Cartesian2, Cartesian3, Cartesian4, ComponentDatatype, DrawCommand, IndexDatatype, Math as CesiumMath,
  Matrix4, Pass, PixelDatatype, PixelFormat, PrimitiveType, RenderState, Sampler, ShaderProgram, ShaderSource, Texture, TextureMagnificationFilter, TextureMinificationFilter,
  TextureWrap,
  Transforms, VertexArray,
} from 'cesium'
import { STRIDE } from './tile.js'
import { degreeMetres } from '../live-ground/recipe.js'
import { unpackPatch } from './patches.js'
import { PROPS, propMesh } from './props.js'
import { Fleet, Garage } from '../cars/fleet.js'
import { cityShaders, turnedAway } from './shaders.js'
import { FRONT_BELOW, FRONT_REACH, FrontPass } from './front-pass.js'
import { byTouch } from '../phone/device.js'

const EARTH_RADIUS = 6371000
// Beyond this many metres, blocks of a tile that lie side by side are drawn together.
const JOINED_BEYOND = 900
// How far awnings, lamps, signs and the small parts of homes are drawn, in metres.
const FINE_REACH = 260
// Within this share of that distance street furniture is drawn with every curve.
const SWAP_REACH = .13
const LOCATIONS = { corner: 0, st: 1, size: 2, tint: 3, facing: 4, kind: 5, anchor: 6, stand: 7, paint: 8 }
// How far the eye may move before the copies around it are counted again.
const STRIDE_COPIES = 3
const COPY_BYTES = 20
// How many metres too far back the middle of a wall may lie in the depth of the picture.
const CORNER_SLACK = 1.5
// How far parked cars are drawn, in metres.
const CAR_REACH = 460

function picture(context, source, repeat = false) {
  const wrap = repeat ? TextureWrap.REPEAT : TextureWrap.CLAMP_TO_EDGE
  const texture = new Texture({ context, source, preMultiplyAlpha: false, sampler: new Sampler({ wrapS: wrap, wrapT: wrap,
    minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 }) })
  texture.generateMipmap()
  return texture
}

/** Shop names: one byte a pixel. */
function lettering(batch, { width, height, data }) {
  return batch.picture({ source: { width, height, arrayBufferView: data },
    pixelFormat: PixelFormat.RED, pixelDatatype: PixelDatatype.UNSIGNED_BYTE, sampler: new Sampler({
      minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 }) }, texture => texture.generateMipmap())
}

/**
 * Depth grows as a logarithm, and a triangle bends that into a straight line. How many metres too far back its
 * middle then lies, for an edge of `long` metres that runs straight away from the eye.
 */
export const cornerError = (long, distance) => distance > 0 ? Math.log(1 + long / distance) ** 2 / 8 * distance : Infinity

/** From the eye to the nearest edge of a block. */
function distanceTo({ low, high }, spot) {
  const gap = axis => Math.max(0, low[axis] - spot[axis], spot[axis] - high[axis])
  return Math.hypot(gap(0), gap(1), gap(2))
}

function buffersOf(context, { vertices, indices }, batch) {
  if (batch) return { vertexBuffer: batch.vertices(vertices), indexBuffer: batch.indices(indices, IndexDatatype.UNSIGNED_INT) }
  return { vertexBuffer: Buffer.createVertexBuffer({ context, typedArray: vertices, usage: BufferUsage.STATIC_DRAW }),
    indexBuffer: Buffer.createIndexBuffer({ context, typedArray: indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_INT }) }
}

/** Sends one set of corners and triangles to the graphics card. copies: a buffer that says where each copy stands. */
function cornersOf(context, mesh, copies, batch) {
  const { vertexBuffer, indexBuffer } = mesh.vertexBuffer ? mesh : buffersOf(context, mesh, batch)
  const attribute = (index, componentsPerAttribute, offsetInBytes, componentDatatype = ComponentDatatype.FLOAT, normalize = false) =>
    ({ index, vertexBuffer, componentsPerAttribute, componentDatatype, offsetInBytes, strideInBytes: STRIDE, normalize })
  const { UNSIGNED_BYTE, UNSIGNED_SHORT } = ComponentDatatype
  return new VertexArray({ context, indexBuffer, attributes: [attribute(0, 3, 0), attribute(1, 2, 12), attribute(2, 2, 20),
    attribute(3, 4, 28, UNSIGNED_BYTE, true), attribute(4, 4, 32, UNSIGNED_BYTE, true), attribute(5, 4, 36, UNSIGNED_BYTE), attribute(6, 2, 40, UNSIGNED_SHORT, true),
    ...copies ? [{ index: 7, vertexBuffer: copies, componentsPerAttribute: 4, componentDatatype: ComponentDatatype.FLOAT, offsetInBytes: 0, strideInBytes: COPY_BYTES, instanceDivisor: 1 },
      { index: 8, vertexBuffer: copies, componentsPerAttribute: 4, componentDatatype: UNSIGNED_BYTE, normalize: true, offsetInBytes: 16, strideInBytes: COPY_BYTES, instanceDivisor: 1 }] : []] })
}

/** Draws the street tiles in the same local metres, light and air as the living ground. */
export class StreetLayer {
  constructor(sun, photos, daylight, uploads) {
    this.uploads = uploads
    this.daylight = daylight
    this.photos = photos
    this.show = false
    this.sun = sun
    this.tiles = new Set()
    this.models = []
    this.garage = new Garage(uploads)
    this.front = new FrontPass(daylight)
    this.photoRegions = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => new Cartesian4()))
    // A prepared place paints its own roads on its surveyed ground.
    this.paved = new Cartesian4()
    this.fineReach = FINE_REACH
    // 0 leaves out the rooms behind the windows and the clouds in the glass.
    this.detail = 1
  }

  add(tile) {
    this.tiles.add(tile)
  }

  remove(tile) {
    this.tiles.delete(tile)
    this.release(tile)
  }

  discard(draw) {
    if (!draw) return
    for (const { block } of draw.patches) block?.vertexArray.destroy()
    draw.array.destroy()
    draw.fineArray?.destroy()
    draw.signs?.destroy()
    // The models belong to every tile, so only the list of copies goes.
    for (const { array } of draw.crowds?.filter(Boolean) ?? []) array.destroy()
    draw.fleet?.destroy()
  }

  release(tile) {
    this.discard(tile.draw)
    this.discard(tile.former)
    tile.draw = tile.former = undefined
  }

  /** The tile has a better mesh waiting. The old one stays on screen until the new one can take its place. */
  renew(tile) {
    if (!tile.draw) return
    // One that is still on its way was never on screen, and what it was to replace still is.
    if (tile.draw.sent.done) {
      this.discard(tile.former)
      tile.former = tile.draw
    } else this.discard(tile.draw)
    tile.draw = undefined
  }

  prepare(tile, context) {
    const { mesh, lat, lon, top } = tile
    const origin = Cartesian3.fromDegrees(lon, lat)
    const frame = Transforms.eastNorthUpToFixedFrame(origin)
    const draw = tile.draw = { frame, inverse: Matrix4.inverseTransformation(frame, new Matrix4()), camera: new Cartesian3(),
      curve: new Cartesian3(Math.tan(CesiumMath.toRadians(lat)) / EARTH_RADIUS, .5 / EARTH_RADIUS, 0),
      place: new Cartesian2(tile.wide, tile.wide),
      ground: new Cartesian4() }
    const sent = draw.sent = this.uploads.batch(context), vertexArray = cornersOf(context, mesh, undefined, sent)
    this.program ??= ShaderProgram.fromCache({ context, vertexShaderSource: cityShaders[0], fragmentShaderSource: cityShaders[1], attributeLocations: LOCATIONS })
    // The same, with depth from the corners. Then the graphics card itself skips what nearer streets hide.
    // It is another very large shader, though, and preparing it costs a phone more than it saves.
    this.farProgram ??= byTouch ? this.program : ShaderProgram.fromCache({ context, vertexShaderSource: new ShaderSource({ defines: ['CORNER_DEPTH'], sources: [cityShaders[0]] }),
      fragmentShaderSource: new ShaderSource({ defines: ['LOG_DEPTH_READ_ONLY'], sources: [cityShaders[1]] }), attributeLocations: LOCATIONS })
    this.state ??= RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true })
    this.front.prepare(context, cityShaders[0], turnedAway, LOCATIONS)
    const span = 2 * Math.PI / 16384
    const latOf = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + v) / 16384)))
    // The spot runs east and then south across the tile, in radians.
    Cartesian4.fromElements(tile.x * span - Math.PI, latOf(0), span, latOf(1) - latOf(0), draw.ground)
    const nothing = new Cartesian4(1, 1, 0, 0)
    const degree = degreeMetres(lat)
    const command = options => new DrawCommand({
      owner: this, vertexArray, primitiveType: PrimitiveType.TRIANGLES, modelMatrix: frame, shaderProgram: this.program,
      renderState: this.state, pass: Pass.OPAQUE, cull: true, occlude: false, uniformMap, ...options,
    })
    const uniformMap = {
      u_place: () => draw.place, u_curve: () => draw.curve, u_sun: () => this.sun, u_camera: () => draw.camera,
      u_detail: () => this.detail, u_time: () => this.daylight.time, u_live: () => 1, u_hole: () => nothing,
      u_ground: () => draw.ground, ...this.daylight.uniforms(context),
      u_surfaces: () => this.surfaces ?? context.defaultTexture,
      u_signs: () => draw.signsSent?.done ? draw.signs : context.defaultTexture,
      u_paved: () => this.paved, u_photoA: () => this.photoRegions[0], u_photoB: () => this.photoRegions[1], u_photoC: () => this.photoRegions[2],
      ...this.photos.uniforms(context, lat, lon, degree.east, degree.north),
    }
    const middle = new Cartesian3()
    const block = ({ start, count, solid, low, high }, options) => command({ offset: start, count, castShadows: solid, boundingVolume: new BoundingSphere(
      Matrix4.multiplyByPoint(frame, Cartesian3.fromElements((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2, middle), new Cartesian3()),
      Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2 + 2), ...options })
    // Neighbouring blocks also lie side by side in the mesh, so that a row of them can be drawn in one go.
    const around = new BoundingSphere(Cartesian3.fromDegrees(lon, lat, Math.max(0, top) / 2), Math.hypot(tile.wide * .75, Math.max(200, top) / 2))
    draw.rows = []
    draw.makeRow = () => ({ block: command({ castShadows: false, boundingVolume: around }) })
    draw.array = vertexArray
    draw.blocks = mesh.blocks.map(part => ({ low: part.low, high: part.high, long: part.solid ? part.long : undefined, block: block(part) }))
    draw.fine = []
    const { fine } = mesh
    if (fine) draw.addFine = () => {
      draw.fineSent = this.uploads.batch(context)
      const vertexArray = draw.fineArray = cornersOf(context, fine, undefined, draw.fineSent)
      draw.fine = fine.blocks.map(part => ({ low: part.low, high: part.high, swap: part.swap, block: block(part, { vertexArray }) }))
      draw.addFine = undefined
    }
    draw.patches = (tile.patches ?? []).map(patch => ({ low: patch.low, high: patch.high, make: sent =>
      block({ start: 0, count: patch.triangles * 3, solid: true, low: patch.low, high: patch.high }, { vertexArray: cornersOf(context, unpackPatch(patch), undefined, sent) }) }))
    tile.patches = undefined
    draw.props = tile.props
    tile.props = undefined
    // Paint mirrors tall fronts in a downtown, and trees elsewhere.
    if (tile.cars?.length) draw.fleet = new Fleet(this.garage, tile.cars, { owner: this, frame, uniforms: uniformMap, town: tile.urbanProfile?.tallCount > 25 ? 1 : 0 })
    tile.parked = tile.cars
    tile.cars = undefined
    draw.crowds = []
    draw.gathered = new Cartesian3(NaN, NaN, NaN)
    draw.crowdOf = (index, detail, bytes) => {
      this.crowdProgram ??= ShaderProgram.fromCache({ context, vertexShaderSource: new ShaderSource({ defines: ['CROWD'], sources: [cityShaders[0]] }), fragmentShaderSource: cityShaders[1], attributeLocations: LOCATIONS })
      const model = this.modelOf(context, index, detail), copies = Buffer.createVertexBuffer({ context, sizeInBytes: bytes, usage: BufferUsage.DYNAMIC_DRAW }), array = cornersOf(context, model, copies)
      return { copies, array, room: bytes, block: command({ vertexArray: array, shaderProgram: this.crowdProgram, count: model.count, castShadows: true, boundingVolume: new BoundingSphere() }) }
    }
    tile.mesh = undefined
  }

  /** Adds the blocks of a tile that are in view, with as few commands as rows of neighbours allow. */
  joined({ blocks, rows, makeRow }, view, spot, parts) {
    let used = 0, row
    for (const { block, long, low, high } of blocks) {
      if (view.computeVisibility(block.boundingVolume) === -1) {
        row = undefined
        continue
      }
      const distance = distanceTo({ low, high }, spot)
      if (row && row.solid === (long !== undefined) && row.block.offset + row.block.count === block.offset) {
        row.block.count += block.count
        row.distance = Math.min(row.distance, distance)
        row.long = Math.max(row.long, long)
      } else {
        row = rows[used++] ??= makeRow()
        Object.assign(row, { distance, long: long ?? NaN, solid: long !== undefined })
        row.block.offset = block.offset
        row.block.count = block.count
      }
    }
    for (row of rows.slice(0, used)) {
      this.byCorner(row)
      parts.push(row)
    }
  }

  /** Depth from the corners alone will do where it puts no wall noticeably too far back. Roads lie too close to the ground for it. */
  byCorner({ block, long, distance }) {
    block.shaderProgram = cornerError(long, distance) < CORNER_SLACK ? this.farProgram : this.program
  }

  /** Behind the title screen: every shader of the streets drawn once, also where no car or wall happens to be near. */
  rehearsalOf(draw, { positionWC }) {
    draw.trials ??= [[draw.blocks[0]?.block, 0], [draw.blocks[0] && Object.assign(DrawCommand.shallowClone(draw.blocks[0].block), { shaderProgram: this.farProgram }), 0], [(draw.crowds[PROPS.length * 2] = draw.crowdOf(0, 1, 32 * COPY_BYTES)).block, 1]]
      .filter(([block]) => block).map(([block, instanceCount]) => ({ distance: 1, block: Object.assign(DrawCommand.shallowClone(block),
        { castShadows: true, count: 3, instanceCount, boundingVolume: new BoundingSphere(new Cartesian3(), 2000) }) }))
    for (const { block } of draw.trials) Cartesian3.clone(positionWC, block.boundingVolume.center)
    return draw.trials
  }

  /** One prop in one of its two versions, shared by all tiles. */
  modelOf(context, index, detail) {
    const key = index * 2 + detail
    if (!this.models[key]) {
      const mesh = propMesh(PROPS[index], detail)
      this.models[key] = { ...buffersOf(context, mesh), count: mesh.indices.length }
      // Shared by many arrays, so an array that goes must not take them along.
      this.models[key].vertexBuffer.vertexArrayDestroyable = this.models[key].indexBuffer.vertexArrayDestroyable = false
    }
    return this.models[key]
  }

  /** Sorts what stands around the player by model and distance, whenever the player has moved a little. */
  gather(draw, context) {
    const { camera, gathered, props, crowds } = draw
    if (Cartesian3.distance(camera, gathered) < STRIDE_COPIES) return
    Cartesian3.clone(camera, gathered)
    const lists = this.lists ??= PROPS.flatMap(() => [[], []])
    for (const list of lists) list.length = 0
    const near = this.fineReach / FINE_REACH
    for (let at = 0; at < props.length; at += 7) {
      const { near: close, far } = PROPS[props[at]], away = Math.hypot(props[at + 1] - camera.x, props[at + 2] - camera.y, props[at + 3] - camera.z)
      if (away < far * near) lists[props[at] * 2 + (away < close * near ? 0 : 1)].push(at)
    }
    lists.forEach((list, key) => {
      if (crowds[key]) crowds[key].count = list.length
      if (!list.length) return
      const bytes = list.length * COPY_BYTES
      if (!(crowds[key]?.room >= bytes)) {
        crowds[key]?.array.destroy()
        crowds[key] = draw.crowdOf(key >> 1, key & 1, Math.max(32 * COPY_BYTES, bytes * 1.5 | 0))
        crowds[key].count = list.length
      }
      const floats = new Float32Array(list.length * COPY_BYTES / 4), colours = new Uint8Array(floats.buffer)
      list.forEach((at, i) => {
        for (let k = 0; k < 4; k++) floats[i * 5 + k] = props[at + 1 + k]
        const colour = props[at + 5]
        colours.set([colour >> 16, colour >> 8 & 255, colour & 255, props[at + 6] * 255], i * COPY_BYTES + 16)
      })
      crowds[key].copies.copyFromArrayView(floats)
      crowds[key].block.instanceCount = list.length
    })
  }

  update(frameState) {
    if (!this.show || !frameState.passes.render) return
    const { context } = frameState
    if (this.surfaceImage) {
      this.surfaces = picture(context, this.surfaceImage)
      this.surfaceImage = undefined
    }
    let uploads = 0
    const parts = this.parts ??= []
    parts.length = 0
    const fronts = this.fronts ??= []
    fronts.length = 0
    // How far above the nearest street the eye is.
    let low = Infinity
    this.front.show(false)
    for (const tile of this.tiles) {
      if (!tile.visible) continue
      if (!tile.draw) {
        // Two big uploads in one frame would show as a stutter.
        if (tile.mesh && !this.uploads.busy && !uploads++) this.prepare(tile, context)
      }
      if (tile.former && tile.draw?.sent.done) {
        this.discard(tile.former)
        tile.former = undefined
      }
      const draw = tile.draw?.sent.done ? tile.draw : tile.former
      if (!draw) continue
      if (this.daylight.rehearsing) parts.push(...this.rehearsalOf(draw, frameState.camera), ...draw.fleet?.rehearse(frameState) ?? [])
      const eye = Matrix4.multiplyByPoint(draw.inverse, frameState.camera.positionWC, draw.camera)
      const { x, y, z } = eye
      const east = x * (1 + y * draw.curve.x)
      eye.x = east
      eye.y = y - east * east * draw.curve.x * .5
      eye.z = z + (x * x + y * y) * draw.curve.y
      const away = Math.hypot(Math.max(0, Math.abs(eye.x) - tile.wide / 2), Math.max(0, Math.abs(eye.y) - tile.wide / 2), Math.max(0, eye.z - tile.top))
      const spot = [eye.x, eye.y, eye.z]
      if (away > JOINED_BEYOND) {
        this.joined(draw, frameState.cullingVolume, spot, parts)
      } else for (const part of draw.blocks) {
        part.distance = distanceTo(part, spot)
        this.byCorner(part)
        parts.push(part)
        if (part.distance < FRONT_REACH) fronts.push(part.block)
      }
      if (away < FRONT_REACH) low = Math.min(low, eye.z)
      if (away < this.fineReach && tile.signs?.data && !uploads++) {
        draw.signs = lettering(draw.signsSent = this.uploads.batch(context), tile.signs)
        tile.signs = undefined
      }
      if (away < this.fineReach + 150 && draw.addFine && !this.uploads.busy && !uploads++) draw.addFine()
      if (away < this.fineReach && draw.fineSent?.done) for (const part of draw.fine) {
        part.distance = distanceTo(part, spot)
        const { swap } = part
        if (swap && swap.detailed !== Math.max(distanceTo(swap, [spot[0], spot[1], 0]), spot[2] - part.high[2]) < SWAP_REACH * this.fineReach) continue
        if (part.distance < this.fineReach) parts.push(part)
      }
      if (away < this.fineReach * 2 && draw.props?.length) {
        this.gather(draw, context)
        for (const crowd of draw.crowds) if (crowd?.count) {
          Cartesian3.clone(frameState.camera.positionWC, crowd.block.boundingVolume.center)
          crowd.block.boundingVolume.radius = this.fineReach * 2
          crowd.distance = 2
          parts.push(crowd)
        }
      }
      if (away < CAR_REACH) draw.fleet?.collect(parts, frameState, eye, CAR_REACH * this.fineReach / FINE_REACH, this.fineReach / FINE_REACH)
      if (away < this.fineReach) for (const patch of draw.patches) {
        patch.distance = distanceTo(patch, spot)
        if (patch.distance > this.fineReach) continue
        if (!patch.block) {
          if (this.uploads.busy || uploads++) continue
          patch.sent = this.uploads.batch(context)
          patch.block = patch.make(patch.sent)
          patch.make = undefined
        }
        if (!patch.sent.done) continue
        parts.push(patch)
      }
    }
    // Nearest first: what a front wall hides is then never painted.
    parts.sort((a, b) => a.distance - b.distance)
    for (const { block } of parts) frameState.commandList.push(block)
    if (low < FRONT_BELOW || this.daylight.rehearsing) this.front.draw(frameState, fronts)
  }

  isDestroyed() {
    return false
  }

  destroy() {
    for (const tile of this.tiles) this.release(tile)
    this.tiles.clear()
    this.surfaces?.destroy()
    this.front.destroy()
    this.program?.destroy()
    this.farProgram?.destroy()
    this.crowdProgram?.destroy()
    this.garage.destroy()
    for (const model of this.models) {
      model?.vertexBuffer.destroy()
      model?.indexBuffer.destroy()
    }
  }
}
