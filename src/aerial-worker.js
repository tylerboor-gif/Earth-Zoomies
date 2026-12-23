// Fetches and joins aerial photographs away from the main thread, so a busy frame never holds them up.
import { aerialMosaic } from './aerial-tiles.js'

const running = new Map()

self.onmessage = async ({ data }) => {
  const { id, stop, bounds, zoom, width, height } = data
  if (stop) {
    running.get(id)?.abort()
    return
  }
  const controller = new AbortController()
  running.set(id, controller)
  try {
    const context = await aerialMosaic(bounds, zoom, width, height, controller.signal)
    const image = controller.signal.aborted ? undefined : context?.canvas.transferToImageBitmap()
    self.postMessage({ id, image }, image ? [image] : [])
  } catch {
    self.postMessage({ id })
  } finally {
    running.delete(id)
  }
}
