// Fetches and joins aerial photographs away from the main thread, so a busy frame never holds them up.
import { aerialMosaic } from './aerial-tiles.js'

const running = new Map()

self.onmessage = async ({ data }) => {
  const { id, stop, bounds, zoom, width, height, file } = data
  if (stop) {
    running.get(id)?.abort()
    return
  }
  const controller = new AbortController()
  running.set(id, controller)
  try {
    const context = await aerialMosaic(bounds, zoom, width, height, controller.signal)
    const blob = file && context && !controller.signal.aborted ? await context.canvas.convertToBlob({ type: 'image/jpeg', quality: .93 }) : undefined
    const image = controller.signal.aborted ? undefined : context?.canvas.transferToImageBitmap()
    self.postMessage({ id, image, blob }, image ? [image] : [])
  } catch {
    self.postMessage({ id })
  } finally {
    running.delete(id)
  }
}
