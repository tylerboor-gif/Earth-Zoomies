let context

self.onmessage = async ({ data: { id, blob, small } }) => {
  try {
    const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    const { width, height } = image
    context ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    // A new size also wipes the canvas.
    context.canvas.width = width
    context.canvas.height = height
    context.drawImage(image, 0, 0)
    let copy
    if (small) {
      const reduced = new OffscreenCanvas(small, Math.round(height * small / width)), brush = reduced.getContext('2d')
      brush.imageSmoothingQuality = 'high'
      brush.drawImage(image, 0, 0, reduced.width, reduced.height)
      copy = await reduced.convertToBlob({ type: 'image/jpeg', quality: .9 })
    }
    image.close()
    const { data } = context.getImageData(0, 0, width, height)
    const arrayBufferView = new Uint8Array(data.buffer)
    self.postMessage({ id, width, height, arrayBufferView, copy }, [data.buffer])
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) })
  }
}
