import { halve, packFour, packTwo } from './compress.js'

async function read(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0)
  image.close()
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
}

/** Every size of one picture, from the whole to a single pixel. */
function levels(pixels, size, channels, squared, pack) {
  const out = []
  for (;;) {
    out.push(pack ? pack(pixels, size) : pixels)
    if (size === 1) return out
    pixels = halve(pixels, size, channels, squared)
    size >>= 1
  }
}

self.onmessage = async ({ data: { base, names, size, packed } }) => {
  for (const [name, layer] of names) {
    try {
      const [colour, form] = await Promise.all([read(`${base}${name}-colour.webp`), read(`${base}${name}-form.webp`)])
      let side = colour.width
      let skin = new Uint8Array(colour.data.buffer), slope = new Uint8Array(side * side * 2)
      for (let i = 0; i < side * side; i++) {
        skin[i * 4 + 3] = form.data[i * 4 + 2]
        slope[i * 2] = form.data[i * 4]
        slope[i * 2 + 1] = form.data[i * 4 + 1]
      }
      for (; side > size; side >>= 1) {
        skin = halve(skin, side, 4, 3)
        slope = halve(slope, side, 2)
      }
      const skins = levels(skin, side, 4, 3, packed && packFour), slopes = levels(slope, side, 2, 0, packed && packTwo)
      self.postMessage({ layer, skins, slopes }, [...skins, ...slopes].map(level => level.buffer))
    } catch (error) {
      self.postMessage({ layer, error: error.message })
    }
  }
  self.postMessage({ done: true })
}
