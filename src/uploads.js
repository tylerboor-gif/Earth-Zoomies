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
