import { Cartesian4, PixelDatatype, PixelFormat, Sampler, TextureMagnificationFilter, TextureMinificationFilter } from 'cesium'

import { Turns } from '../turns.js'

const TILEJSON = 'https://tiles.openfreemap.org/planet'
const REST = 15000
const FAR = 3000
const FADE = 900
// Finer than this shows nothing more, and the worker needs some 100 bytes for each pixel.
const WIDEST = 1792

/** Turns metres east and north of a point into a picture with these bounds, as offset and scale. */
export function fitTo([west, south, east, north], lat, lon, eastDegree, northDegree, result) {
  result.x = (lon - west) / (east - west)
  result.y = (north - lat) / (north - south)
  result.z = 1 / (eastDegree * (east - west))
  result.w = -1 / (northDegree * (north - south))
  return result
}

/** The yards around the player, read from the aerial photograph in a worker. */
export class YardMaps {
  constructor(turns = new Turns(), uploads) {
    this.turns = turns
    this.uploads = uploads
    this.wanted = true
    // Told about the homes whose drives were found: [{ id, lat, lon, driveway? }].
    this.onHomes = undefined
  }

  async streets() {
    this.template ??= fetch(import.meta.env?.VITE_OPENFREEMAP_TILEJSON || TILEJSON, { signal: AbortSignal.timeout(8000) })
      .then(response => response.json()).then(({ tiles }) => tiles[0])
      .catch(error => { this.template = undefined; throw error })
    return this.template
  }

  /** The last photograph wins. Work on an older one stops. */
  async read(job) {
    this.stop()
    if (!this.wanted || !job) return
    const turn = this.turn = {}
    const streets = await this.streets().catch(() => undefined)
    if (this.turn !== turn || !streets) return
    const release = await this.turns.take(1)
    if (this.turn !== turn) return release()
    this.giveBack = release
    clearTimeout(this.rest)
    this.worker ??= new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    this.busy = true
    const finish = yards => {
      if (this.turn !== turn) return
      this.busy = false
      release()
      const { worker } = this
      this.rest = setTimeout(() => {
        worker.terminate()
        if (this.worker === worker) this.worker = undefined
      }, REST)
      if (!yards) return
      this.next?.textures.forEach(texture => texture.destroy())
      this.next = { ...yards, bounds: job.bounds, textures: [] }
      this.onHomes?.(yards.homes, job.bounds)
    }
    this.worker.onmessage = ({ data }) => finish(data.yards)
    this.worker.onerror = () => finish()
    const scale = Math.min(1, WIDEST / job.width)
    this.worker.postMessage({ ...job, width: Math.round(job.width * scale), height: Math.round(job.height * scale), streets })
  }

  stop() {
    this.turn = undefined
    if (!this.busy) return
    this.worker.terminate()
    this.worker = undefined
    this.busy = false
    this.giveBack()
  }

  /** Hands the maps to the graphics card, a slice a frame, and shows them once all are there. */
  upload(context) {
    const { next } = this
    if (!next) return
    if (!next.sent) {
      next.sent = this.uploads.batch(context)
      const { width, height, soft, hard, paved } = next, bytes = data => new Uint8Array(data.buffer, data.byteOffset, data.length)
      next.textures = [
        // What grows and what is laid, in one stack, because the ground already reads all the textures an iPhone allows.
        next.sent.stack([bytes(soft), bytes(hard)], width / 2 | 0, height / 2 | 0),
        next.sent.picture({
          pixelFormat: PixelFormat.RED, pixelDatatype: PixelDatatype.UNSIGNED_BYTE, source: { width, height, arrayBufferView: bytes(paved) },
          sampler: new Sampler({ minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 8 }),
        }, texture => texture.generateMipmap()),
      ]
      next.soft = next.hard = next.paved = undefined
    }
    if (!next.sent.done) return
    const shown = this.current
    next.born = shown ? -Infinity : performance.now()
    this.current = next
    this.next = undefined
    shown?.textures.forEach(old => old.destroy())
  }

  uniforms(context, lat, lon, eastDegree, northDegree) {
    this.context = context
    const fit = new Cartesian4()
    const none = { _target: context._gl.TEXTURE_2D_ARRAY, _texture: null }
    return {
      u_yardReady: () => this.current ? Math.min(1, (performance.now() - this.current.born) / FADE) : 0,
      u_yardFit: () => this.current ? fitTo(this.current.bounds, lat, lon, eastDegree, northDegree, fit) : fit,
      u_yardLand: () => this.current?.textures[0] ?? none,
      u_yardPaved: () => this.current?.textures[1] ?? context.defaultTexture,
    }
  }

  update(lat, lon) {
    // Between two frames, so that a new map never swaps halfway through one drawing.
    if (this.context) this.upload(this.context)
    if (!this.current) return
    const [west, south, east, north] = this.current.bounds
    if (Math.max(Math.abs(lat - (south + north) / 2), Math.abs(lon - (west + east) / 2) * Math.cos(lat * Math.PI / 180)) * 111195 > FAR) this.release()
  }

  release() {
    for (const map of [this.current, this.next]) map?.textures.forEach(texture => texture.destroy())
    this.current = this.next = undefined
  }

  destroy() {
    this.stop()
    clearTimeout(this.rest)
    this.worker?.terminate()
    this.worker = undefined
    this.release()
  }
}
