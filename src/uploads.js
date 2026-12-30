import { Buffer, BufferUsage, Texture } from 'cesium'

// Sends big meshes and pictures to the graphics card a slice in each frame. A block of London is 45 MB, and
// sent in one go it holds up the frame it is sent in.
const SLICE = 2 ** 20
// Bytes a second, and the least and most in one frame. A slow frame may bring more, or a slow machine would wait for ever.
const RATE = 240 * SLICE, LEAST = 4 * SLICE, MOST = 14 * SLICE
export const budgetFor = seconds => Math.min(MOST, Math.max(LEAST, Math.floor(RATE * seconds)))

export class Uploads {
  constructor() {
    this.queue = []
    this.last = 0
  }

  /** True while something is on its way. Start nothing big then. */
  get busy() {
    return this.queue.length > 0
  }

  batch(context) {
    return new Batch(this, context)
  }

  /** Once a frame, before anything is drawn. */
  step(budget) {
    const now = performance.now()
    budget ??= budgetFor((now - this.last) / 1000)
    this.last = now
    while (budget > 0 && this.queue.length) {
      const job = this.queue[0]
      // What was thrown away in the meantime needs no more sending.
      const sent = job.target.isDestroyed() ? 0 : job.send(budget)
      budget -= sent
      if (job.target.isDestroyed() || job.at >= job.end) {
        this.queue.shift()
        job.batch.left--
      }
    }
  }
}

/**
 * Pictures of one size that share a single texture unit, one layer each: `sampler2DArray` in the shader. A shader may
 * read 16 textures and no more on an iPhone, and in Safari on a Mac. Only for uniforms of materials that also wear the
 * scanned surfaces, which teach Cesium about such stacks.
 */
class Stack {
  constructor(gl, width, height, layers) {
    this.gl = gl
    this._target = gl.TEXTURE_2D_ARRAY
    this._texture = gl.createTexture()
    this.edit(() => {
      gl.texStorage3D(this._target, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height, layers)
      gl.texParameteri(this._target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(this._target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(this._target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(this._target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      const slant = gl.getExtension('EXT_texture_filter_anisotropic')
      if (slant) gl.texParameterf(this._target, slant.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(slant.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
    })
  }

  edit(work) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(this._target, this._texture)
    work(gl)
    gl.bindTexture(this._target, null)
  }

  isDestroyed() {
    return !this._texture
  }

  destroy() {
    this.gl.deleteTexture(this._texture)
    this._texture = null
  }
}

/** Things that belong together. `done` once all of them have arrived; draw none of them before. */
class Batch {
  constructor(uploads, context) {
    this.uploads = uploads
    this.context = context
    this.left = 0
  }

  get done() {
    return !this.left
  }

  push(target, end, send) {
    this.left++
    this.uploads.queue.push({ batch: this, target, at: 0, end, send })
    return target
  }

  fill(buffer, typedArray) {
    const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength)
    return this.push(buffer, bytes.length, function (budget) {
      const size = Math.min(budget, this.end - this.at)
      buffer.copyFromArrayView(bytes.subarray(this.at, this.at + size), this.at)
      this.at += size
      return size
    })
  }

  vertices(typedArray) {
    return this.fill(Buffer.createVertexBuffer({ context: this.context, sizeInBytes: typedArray.byteLength, usage: BufferUsage.STATIC_DRAW }), typedArray)
  }

  indices(typedArray, indexDatatype) {
    return this.fill(Buffer.createIndexBuffer({ context: this.context, sizeInBytes: typedArray.byteLength, usage: BufferUsage.STATIC_DRAW, indexDatatype }), typedArray)
  }

  /** `source`: { width, height, arrayBufferView }, its first row first. `finish` runs once the picture is whole. */
  picture({ source, ...options }, finish) {
    const { width, height, arrayBufferView: view } = source, row = view.length / height, rowBytes = view.byteLength / height
    const texture = new Texture({ context: this.context, width, height, flipY: false, ...options })
    return this.push(texture, height, function (budget) {
      const rows = Math.min(this.end - this.at, Math.max(1, Math.floor(budget / rowBytes)))
      texture.copyFrom({ xOffset: 0, yOffset: this.at, source: { width, height: rows, arrayBufferView: view.subarray(this.at * row, (this.at + rows) * row) } })
      this.at += rows
      if (this.at >= this.end) finish?.(texture)
      return rows * rowBytes
    })
  }

  /** views: the pixels of each layer, four bytes each, first row first. */
  stack(views, width, height) {
    const stack = new Stack(this.context._gl, width, height, views.length), rowBytes = width * 4
    return this.push(stack, height * views.length, function (budget) {
      const layer = Math.floor(this.at / height), top = this.at % height
      const rows = Math.min(height - top, Math.max(1, Math.floor(budget / rowBytes)))
      stack.edit(gl => {
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        gl.texSubImage3D(stack._target, 0, 0, top, layer, width, rows, 1, gl.RGBA, gl.UNSIGNED_BYTE, views[layer].subarray(top * rowBytes, (top + rows) * rowBytes))
        this.at += rows
        if (this.at >= this.end) gl.generateMipmap(stack._target)
      })
      return rows * rowBytes
    })
  }

  /** strips: images as wide as the picture, from its first row down. One of them is the least that goes in a frame. */
  strips(strips, { width, height, ...options }, finish) {
    const texture = new Texture({ context: this.context, width, height, flipY: false, preMultiplyAlpha: false, ...options })
    let top = 0
    return this.push(texture, strips.length, function (budget) {
      let sent = 0
      do {
        const strip = strips[this.at++], { height: rows } = strip
        texture.copyFrom({ xOffset: 0, yOffset: top, source: strip })
        strip.close()
        top += rows
        sent += rows * width * 4
      } while (sent < budget && this.at < this.end)
      if (this.at >= this.end) finish?.(texture)
      return sent
    })
  }
}
