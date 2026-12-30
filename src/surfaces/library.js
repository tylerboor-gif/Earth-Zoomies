import { Cartesian4 } from 'cesium'
import { SURFACES } from './catalog.js'

const BASE = `${import.meta.env?.BASE_URL ?? '/'}world/surfaces/`
const SIZE = 1024
// Rounded to what the graphics card keeps, see asSent in shadow-turns.js.
const NATURE = SURFACES.map(({ metres, rough, middle, loose }) => new Cartesian4(...[1 / metres, rough, middle, loose ? 1 : 0].map(Math.fround)))
// What a player sees first comes first. The rest follows while they fall.
const FIRST = ['lawn', 'asphalt', 'concrete', 'broomed', 'shingles', 'soil', 'brick', 'stucco', 'litter']

/** Which layers to load, in order: pairs of a name and its place in the library. */
export function order() {
  const all = SURFACES.map(({ name }, layer) => [name, layer])
  const rank = ([name]) => FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length
  return all.sort((a, b) => rank(a) - rank(b))
}

/** Cesium knows no stacks of pictures. To it they pass for flat ones, and it binds each by the kind it names itself. */
function teachStacks(gl) {
  if (gl.knowsStacks) return
  gl.knowsStacks = true
  const { getActiveUniform } = gl
  gl.getActiveUniform = function (program, index) {
    const found = getActiveUniform.call(this, program, index)
    return found?.type === gl.SAMPLER_2D_ARRAY ? { name: found.name, size: found.size, type: gl.SAMPLER_2D } : found
  }
}

/**
 * Scanned surfaces that everything outdoors shares: turf, paving, walls and roofs, one layer each.
 * They load once and stay: 23 layers take about 61 MB on the graphics card. The matching GLSL is in shader.js,
 * and Daylight hands the uniforms to every material.
 */
export class Surfaces {
  constructor() {
    this.arrived = []
    this.ready = 0
    this.sharp = false
  }

  /** Call once a frame. It hands over at most one surface at a time, so that no frame waits for all of them. */
  upload(context) {
    const gl = context._gl
    if (!this.skin) this.begin(gl)
    if (this.tuned !== this.sharp) this.tune(gl)
    const next = this.arrived.shift()
    if (!next) return
    const { layer, skins, slopes } = next
    const place = (stack, levels, format) => {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, stack._texture)
      levels.forEach((pixels, level) => {
        const side = this.size >> level
        if (this.packed) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, side, side, 1, format, pixels)
        else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, side, side, 1, format, gl.UNSIGNED_BYTE, pixels)
      })
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null)
    }
    if (!this.packed) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    }
    place(this.skin, skins, this.formats[0])
    place(this.slope, slopes, this.formats[1])
    this.ready |= 1 << layer
  }

  /** Help from the graphics card for surfaces seen at a slant. It is the dearest part of reading them. */
  sharpen(sharp) {
    this.sharp = sharp
  }

  tune(gl) {
    const extension = gl.getExtension('EXT_texture_filter_anisotropic')
    this.tuned = this.sharp
    if (!extension) return
    gl.activeTexture(gl.TEXTURE0)
    for (const { _texture } of [this.skin, this.slope]) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, _texture)
      gl.texParameterf(gl.TEXTURE_2D_ARRAY, extension.TEXTURE_MAX_ANISOTROPY_EXT, this.sharp ? 4 : 1)
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null)
  }

  begin(gl) {
    teachStacks(gl)
    const four = gl.getExtension('WEBGL_compressed_texture_s3tc'), two = gl.getExtension('EXT_texture_compression_rgtc')
    this.packed = Boolean(four && two)
    // Without packing the same memory holds half the detail.
    this.size = this.packed ? SIZE : SIZE / 2
    const inside = this.packed ? [four.COMPRESSED_RGBA_S3TC_DXT5_EXT, two.COMPRESSED_RED_GREEN_RGTC2_EXT] : [gl.RGBA8, gl.RG8]
    this.formats = this.packed ? inside : [gl.RGBA, gl.RG]
    const stack = format => {
      const texture = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(this.size) + 1, format, this.size, this.size, SURFACES.length)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null)
      return { _target: gl.TEXTURE_2D_ARRAY, _texture: texture }
    }
    this.skin = stack(inside[0])
    this.slope = stack(inside[1])
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      if (data.done) worker.terminate()
      else if (data.error) console.warn('A surface could not load.', data.error)
      else this.arrived.push(data)
    }
    worker.onerror = error => console.warn('The scanned surfaces could not load.', error.message)
    worker.postMessage({ base: new URL(BASE, document.baseURI).href, names: order(), size: this.size, packed: this.packed })
  }

  uniforms(context) {
    if (!this.skin) this.begin(context._gl)
    return { u_scanSkin: () => this.skin, u_scanSlope: () => this.slope, u_scanReady: () => this.tuned ? this.ready : this.ready | 1 << 31, u_scanNature: () => NATURE }
  }
}
