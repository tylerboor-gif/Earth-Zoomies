// Aerial photographs of the United States from USGS The National Map, joined into one picture.
// Used on the main thread and in the ground builder, so nothing here may touch the page.
const TILE = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile'
const RADIANS = Math.PI / 180
// The service answers with a tiny plain picture where it has no photograph.
const EMPTY_BYTES = 3000

const rowOf = (lat, n) => (1 - Math.asinh(Math.tan(lat * RADIANS)) / Math.PI) / 2 * n
const latOf = (row, n) => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / n))) / RADIANS

export const inPhotoArea = (lat, lon) => lat > 24 && lat < 50 && lon > -125 && lon < -66

/**
 * A picture with even steps of longitude and latitude, north at the top.
 * It is clear where there is no photograph. Resolves to nothing if there is none at all.
 */
export async function aerialMosaic({ west, south, east, north }, zoom, width, height, signal) {
  const n = 2 ** zoom
  const tiles = []
  for (let y = Math.floor(rowOf(north, n)); y <= Math.floor(rowOf(south, n)); y++) {
    for (let x = Math.floor((west + 180) / 360 * n); x <= Math.floor((east + 180) / 360 * n); x++) tiles.push({ x, y })
  }
  const context = new OffscreenCanvas(width, height).getContext('2d')
  context.imageSmoothingQuality = 'high'
  const across = width / (east - west), down = height / (north - south)
  let next = 0, drawn = 0
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < tiles.length) {
      const { x, y } = tiles[next++]
      try {
        const limit = AbortSignal.timeout(9000)
        const response = await fetch(`${TILE}/${zoom}/${y}/${x}`, { signal: signal ? AbortSignal.any([signal, limit]) : limit,
          credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!response.ok) continue
        const blob = await response.blob()
        if (blob.size < EMPTY_BYTES) continue
        const image = await createImageBitmap(blob)
        const top = latOf(y, n), bottom = latOf(y + 1, n)
        context.drawImage(image, (x / n * 360 - 180 - west) * across - .3, (north - top) * down - .3, 360 / n * across + .6, (top - bottom) * down + .6)
        image.close()
        drawn++
      } catch {
        // One missing tile leaves a clear patch, and the satellite colour shows there.
      }
    }
  }))
  return drawn ? context : undefined
}
