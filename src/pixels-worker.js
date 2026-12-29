let context

self.onmessage = async ({ data: { id, blob } }) => {
  try {
    const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    const { width, height } = image
    context ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    // A new size also wipes the canvas.
    context.canvas.width = width
    context.canvas.height = height
    context.drawImage(image, 0, 0)
    image.close()
    const { data } = context.getImageData(0, 0, width, height)
    const arrayBufferView = new Uint8Array(data.buffer)
    self.postMessage({ id, width, height, arrayBufferView }, [data.buffer])
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) })
  }
}
