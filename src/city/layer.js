import {
  BoundingSphere, Buffer, BufferUsage, Cartesian2, Cartesian3, Cartesian4, ComponentDatatype, DrawCommand, IndexDatatype, Math as CesiumMath,
  Matrix4, Pass, PrimitiveType, RenderState, Sampler, ShaderProgram, Texture, TextureMagnificationFilter, TextureMinificationFilter, TextureWrap,
  Transforms, VertexArray,
} from 'cesium'
import { STRIDE } from './tile.js'
import { degreeMetres } from '../live-ground/recipe.js'
import { unpackPatch } from './patches.js'
import { cityShaders } from './shaders.js'

const EARTH_RADIUS = 6371000
// Beyond this many metres a tile is drawn whole, since most of it is in view.
const WHOLE_BEYOND = 900
// Repeating materials of homes, from world/homes.
export const HOME_MATERIALS = ['brick', 'shingle', 'stone', 'stucco']
// How near the player the small parts of homes are drawn, in metres.
const FINE_REACH = 260
const LOCATIONS = { corner: 0, st: 1, size: 2, tint: 3, facing: 4, kind: 5, anchor: 6 }

function picture(context, source, repeat = false) {
  const wrap = repeat ? TextureWrap.REPEAT : TextureWrap.CLAMP_TO_EDGE
  const texture = new Texture({ context, source, preMultiplyAlpha: false, sampler: new Sampler({ wrapS: wrap, wrapT: wrap,
    minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 }) })
  texture.generateMipmap()
  return texture
}

/** Draws the street tiles in the same local metres, light and air as the living ground. */
export class StreetLayer {
  constructor(sun, photos) {
    this.photos = photos
    this.show = false
    this.sun = sun
    this.tiles = new Set()
    this.photoRegions = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => new Cartesian4()))
    // A prepared place paints its own roads on its surveyed ground.
    this.paved = new Cartesian4()
    this.shadowReach = 0
    this.materials = {}
    this.materialImages = {}
    this.clock = performance.now()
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
    for (const patch of draw.fine) patch.command?.vertexArray.destroy()
    draw.whole.vertexArray.destroy()
  }

  release(tile) {
    this.discard(tile.draw)
    this.discard(tile.former)
    tile.draw = tile.former = undefined
  }

  /** The tile has a better mesh waiting. The old one stays on screen until the new one can take its place. */
  renew(tile) {
    if (!tile.draw) return
    this.discard(tile.former)
    tile.former = tile.draw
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
    const arrayOf = ({ vertices, indices }) => {
      const vertexBuffer = Buffer.createVertexBuffer({ context, typedArray: vertices, usage: BufferUsage.STATIC_DRAW })
      const indexBuffer = Buffer.createIndexBuffer({ context, typedArray: indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_INT })
      const attribute = (index, componentsPerAttribute, offsetInBytes, componentDatatype = ComponentDatatype.FLOAT, normalize = false) =>
        ({ index, vertexBuffer, componentsPerAttribute, componentDatatype, offsetInBytes, strideInBytes: STRIDE, normalize })
      const { UNSIGNED_BYTE, UNSIGNED_SHORT } = ComponentDatatype
      return new VertexArray({ context, indexBuffer, attributes: [attribute(0, 3, 0), attribute(1, 2, 12), attribute(2, 2, 20),
        attribute(3, 4, 28, UNSIGNED_BYTE, true), attribute(4, 4, 32, UNSIGNED_BYTE, true), attribute(5, 3, 36, UNSIGNED_BYTE), attribute(6, 2, 40, UNSIGNED_SHORT, true)] })
    }
    const vertexArray = arrayOf(mesh)
    this.program ??= ShaderProgram.fromCache({ context, vertexShaderSource: cityShaders[0], fragmentShaderSource: cityShaders[1], attributeLocations: LOCATIONS })
    this.state ??= RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true })
    const span = 2 * Math.PI / 16384
    const latOf = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + v) / 16384)))
    // The spot runs east and then south across the tile, in radians.
    Cartesian4.fromElements(tile.x * span - Math.PI, latOf(0), span, latOf(1) - latOf(0), draw.ground)
    const nothing = new Cartesian4(1, 1, 0, 0)
    const degree = degreeMetres(lat)
    const command = options => new DrawCommand({
      owner: this, vertexArray, primitiveType: PrimitiveType.TRIANGLES, modelMatrix: frame, shaderProgram: this.program,
      renderState: this.state, pass: Pass.OPAQUE, cull: true, occlude: false, receiveShadows: true, uniformMap, ...options,
    })
    const uniformMap = {
      u_place: () => draw.place, u_curve: () => draw.curve, u_sun: () => this.sun, u_camera: () => draw.camera,
      u_time: () => (performance.now() - this.clock) / 1000, u_live: () => 1, u_hole: () => nothing,
      u_ground: () => draw.ground, u_shadows: () => this.shadowReach,
      u_surfaces: () => this.surfaces ?? context.defaultTexture,
      ...Object.fromEntries(HOME_MATERIALS.map(name => [`u_${name}`, () => this.materials[name] ?? this.blank])),
      u_paved: () => this.paved, u_photoA: () => this.photoRegions[0], u_photoB: () => this.photoRegions[1], u_photoC: () => this.photoRegions[2],
      ...this.photos.uniforms(context, lat, lon, degree.east, degree.north),
    }
    const middle = new Cartesian3()
    draw.whole = command({ count: mesh.indices.length, castShadows: false,
      boundingVolume: new BoundingSphere(Cartesian3.fromDegrees(lon, lat, Math.max(0, top) / 2), Math.hypot(tile.wide * .75, Math.max(200, top) / 2)) })
    const around = (low, high) => new BoundingSphere(
      Matrix4.multiplyByPoint(frame, Cartesian3.fromElements((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2, middle), new Cartesian3()),
      Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2 + 2)
    draw.blocks = mesh.blocks.map(({ start, count, solid, low, high }) => command({ offset: start, count, castShadows: solid, boundingVolume: around(low, high) }))
    draw.fine = (tile.fine ?? []).map(patch => ({ low: patch.low, high: patch.high, make: () => command({ vertexArray: arrayOf(unpackPatch(patch)), count: patch.triangles * 3, castShadows: true, boundingVolume: around(patch.low, patch.high) }) }))
    tile.fine = undefined
    tile.mesh = undefined
  }

  update(frameState) {
    if (!this.show || !frameState.passes.render) return
    const { context } = frameState
    if (this.surfaceImage) {
      this.surfaces = picture(context, this.surfaceImage)
      this.surfaceImage = undefined
    }
    // Until its photograph arrives, a material is flat and of one tone.
    this.blank ??= new Texture({ context, source: { width: 1, height: 1, arrayBufferView: new Uint8Array([128, 128, 128, 255]) } })
    // One a frame, because each needs its smaller copies made.
    const [name] = Object.keys(this.materialImages)
    if (name) {
      this.materials[name] = picture(context, this.materialImages[name], true)
      delete this.materialImages[name]
    }
    let uploads = 0
    for (const tile of this.tiles) {
      if (!tile.visible) continue
      if (!tile.draw) {
        // Two big uploads in one frame would show as a stutter.
        if (tile.mesh && !uploads++) {
          this.prepare(tile, context)
          this.discard(tile.former)
          tile.former = undefined
        } else if (!tile.former) continue
      }
      const draw = tile.draw ?? tile.former
      const eye = Matrix4.multiplyByPoint(draw.inverse, frameState.camera.positionWC, draw.camera)
      const { x, y, z } = eye
      const east = x * (1 + y * draw.curve.x)
      eye.x = east
      eye.y = y - east * east * draw.curve.x * .5
      eye.z = z + (x * x + y * y) * draw.curve.y
      const away = Math.hypot(Math.max(0, Math.abs(eye.x) - tile.wide / 2), Math.max(0, Math.abs(eye.y) - tile.wide / 2), Math.max(0, eye.z - tile.top))
      if (away > WHOLE_BEYOND) frameState.commandList.push(draw.whole)
      else for (const block of draw.blocks) frameState.commandList.push(block)
      if (away > FINE_REACH) continue
      for (const patch of draw.fine) {
        const { low, high } = patch
        if (Math.hypot(...[eye.x, eye.y, eye.z].map((value, k) => Math.max(0, low[k] - value, value - high[k]))) > FINE_REACH) continue
        if (!patch.command) {
          if (uploads++) continue
          patch.command = patch.make()
          patch.make = undefined
        }
        frameState.commandList.push(patch.command)
      }
    }
  }

  isDestroyed() {
    return false
  }

  destroy() {
    for (const tile of this.tiles) this.release(tile)
    this.tiles.clear()
    this.surfaces?.destroy()
    this.blank?.destroy()
    for (const material of Object.values(this.materials)) material.destroy()
    this.program?.destroy()
  }
}
