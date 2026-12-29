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
    const data = controller.signal.aborted ? undefined : context?.getImageData(0, 0, width, height).data
    // Plain bytes, so that the graphics card can be given a slice in each frame.
    if (data) self.postMessage({ id, image: { width, height, arrayBufferView: new Uint8Array(data.buffer) } }, [data.buffer])
    else self.postMessage({ id })
  } catch {
    self.postMessage({ id })
  } finally {
    running.delete(id)
  }
}
