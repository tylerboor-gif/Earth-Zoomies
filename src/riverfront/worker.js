import { loadFront } from './front.js'
import { buildFront } from './build.js'

self.onmessage = async ({ data: { url } }) => {
  try {
    const front = await loadFront(url)
    if (!front) throw new Error('The plan did not arrive.')
    const built = buildFront(front)
    self.postMessage(built, [built, ...built.boats].flatMap(({ vertices, indices }) => [vertices.buffer, indices.buffer]))
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
