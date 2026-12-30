// iOS shuts a page that takes too much memory, and never says how much is too much. So on a phone the big jobs
// wait for each other instead of all running at once, and pictures are no larger than a phone can show.
// On a Mac nothing here changes anything.
import { byTouch } from './phone/device.js'

/** Jobs that wait for each other, the lowest rank first. */
export class SingleFile {
  constructor() {
    this.waiting = []
    this.busy = false
  }

  /** Runs `job` when nothing else runs, and settles as it does. */
  run(rank, job) {
    return new Promise((resolve, reject) => {
      this.waiting.push({ rank, start: () => Promise.resolve().then(job).then(resolve, reject) })
      this.next()
    })
  }

  next() {
    if (this.busy || !this.waiting.length) return
    this.busy = true
    this.waiting.sort((a, b) => a.rank - b.rank)
    void this.waiting.shift().start().finally(() => {
      this.busy = false
      this.next()
    })
  }
}

const file = new SingleFile()

/** Ground and streets are built by workers of several hundred megabytes. A phone has room for one of them. */
export const heavyJob = byTouch ? (rank, job) => file.run(rank, job) : (rank, job) => job()

/** The size of a picture whose longer side may be `most` pixels. */
export function within(width, height, most) {
  const scale = Math.min(1, most / Math.max(width, height))
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

/** Every model that Cesium loads from now on gets pictures of at most `most` pixels. Some of Tokyo's houses bring 4096. */
export function shrinkModelPictures(Loader, most) {
  const load = Loader.prototype.load
  Loader.prototype.load = async function () {
    const loaded = await load.call(this)
    const image = this._image
    // Packed pictures have their own format, and stay.
    if (image?.width && !image.internalFormat && !image.bufferView && Math.max(image.width, image.height) > most) {
      const [width, height] = within(image.width, image.height, most)
      const small = new OffscreenCanvas(width, height)
      small.getContext('2d').drawImage(image, 0, 0, width, height)
      this._image = small
      // The large one goes at once, and does not wait for its turn on the graphics card.
      image.close?.()
    }
    return loaded
  }
}

/** Swaps the pictures of a three.js model that are larger than `most` pixels, before they are first drawn. */
export async function shrinkMaterials(root, most) {
  const users = new Map()
  root.traverse(({ material }) => {
    for (const one of [material].flat()) for (const value of Object.values(one ?? {})) {
      const image = value?.isTexture && value.source.data
      if (Math.max(image?.width, image?.height) > most) users.set(image, (users.get(image) ?? new Set()).add(value.source))
    }
  })
  await Promise.all([...users].map(async ([image, sources]) => {
    const [resizeWidth, resizeHeight] = within(image.width, image.height, most)
    // Hair keeps its color where it is see-through, which a canvas would lose.
    const small = await createImageBitmap(image, { resizeWidth, resizeHeight, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    for (const source of sources) {
      source.data = small
      source.needsUpdate = true
    }
    image.close?.()
  })).catch(() => {})
}
