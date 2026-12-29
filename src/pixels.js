// Turns pictures into plain bytes away from the main thread. Decoding one, or handing a decoded one to the graphics
// card, can hold up a frame for a long time, most of all in Safari. Plain bytes can be sent in slices, see uploads.js.
let worker, last = 0
const waiting = new Map()

function start() {
  worker = new Worker(new URL('./pixels-worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data: { id, error, ...picture } }) => {
    const { resolve, reject } = waiting.get(id)
    waiting.delete(id)
    if (error) reject(new Error(error))
    else resolve(picture)
  }
  worker.onerror = event => {
    for (const { reject } of waiting.values()) reject(new Error(event.message || 'The picture reader stopped.'))
    waiting.clear()
    worker = undefined
  }
}

/**
 * { width, height, arrayBufferView }: four bytes a pixel, its first row first. A source that Cesium's Texture takes too.
 * With `small`, also `copy`: the same picture as a file this many pixels wide.
 */
export function pixelsOf(blob, { small } = {}) {
  if (!worker) start()
  return new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject })
    worker.postMessage({ id: last, blob, small })
  })
}
