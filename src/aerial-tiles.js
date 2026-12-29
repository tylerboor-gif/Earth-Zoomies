// Free aerial photographs from the public surveys that share them, joined into one picture.
// Used on the main thread and in the ground builder, so nothing here may touch the page.
const RADIANS = Math.PI / 180
// The service answers with a tiny plain picture where it has no photograph.
export const EMPTY_BYTES = 3000

const rowOf = (lat, n) => (1 - Math.asinh(Math.tan(lat * RADIANS)) / Math.PI) / 2 * n
const latOf = (row, n) => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / n))) / RADIANS

const box = (west, south, east, north) => [[west, south], [east, south], [east, north], [west, north]]
const wmts = (address, layer, style, set) => (z, x, y) => `${address}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&TILEMATRIXSET=${set}&FORMAT=image/jpeg&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`

/**
 * Who has photographs where. areas: rough outlines as [longitude, latitude], since a server answers with nothing
 * beyond its border. All are free to use without a key as long as they are named.
 */
const SOURCES = [
  { id: 'us', name: 'USGS aerial photography', url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`,
    areas: [box(-125, 24, -66, 50)] },
  { id: 'switzerland', name: 'swisstopo aerial photography', url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg`,
    credit: '<a href="https://www.swisstopo.admin.ch/" target="_blank" rel="noopener">©swisstopo</a>',
    areas: [[[5.96, 46.13], [6.1, 46.6], [6.9, 47.35], [7.6, 47.58], [8.6, 47.78], [9.5, 47.53], [9.5, 47.05], [10.45, 46.9], [10.2, 46.3], [9.3, 46.35], [9.0, 45.85], [8.4, 46.2],
      [7.9, 45.95], [7.05, 45.9], [6.8, 46.4], [6.25, 46.25]]] },
  { id: 'france', name: 'IGN France aerial photography', url: wmts('https://data.geopf.fr/wmts', 'ORTHOIMAGERY.ORTHOPHOTOS', 'normal', 'PM'),
    credit: '<a href="https://geoservices.ign.fr/" target="_blank" rel="noopener">© IGN France</a> (<a href="https://www.etalab.gouv.fr/licence-ouverte-open-licence/" target="_blank" rel="noopener">Licence Ouverte</a>)',
    areas: [[[-5.2, 48.7], [-1.9, 49.8], [-1.2, 49.75], [.1, 49.75], [1.5, 50.2], [1.55, 51.05], [2.55, 51.1], [3.2, 50.75], [4.2, 50], [4.9, 50.1], [5.5, 49.5], [6.4, 49.45], [8.2, 48.98],
      [7.6, 47.6], [6.9, 47.3], [6.1, 46.4], [6.2, 46.15], [6.8, 46.4], [7, 45.9], [6.9, 45.2], [7, 44.3], [7.6, 44.1], [7.5, 43.7], [6.5, 42.9], [3.2, 43], [3.2, 42.43], [1.7, 42.5],
      [.7, 42.75], [-.7, 42.9], [-1.8, 43.35], [-1.6, 45], [-2.6, 47], [-5, 47.9]], box(8.5, 41.35, 9.6, 43.05)] },
  { id: 'spain', name: 'PNOA aerial photography', url: wmts('https://www.ign.es/wmts/pnoa-ma', 'OI.OrthoimageCoverage', 'default', 'GoogleMapsCompatible'),
    credit: '<a href="https://www.scne.es/" target="_blank" rel="noopener">PNOA CC BY 4.0 scne.es</a>',
    areas: [[[-9.35, 43.2], [-7.8, 43.85], [-1.8, 43.4], [-.7, 42.85], [.7, 42.7], [1.7, 42.45], [3.2, 42.43], [3.35, 41.9], [.9, 40.7], [0, 39.7], [.3, 38.75], [-.6, 37.6], [-2.1, 36.65],
      [-4.5, 36.6], [-5.6, 35.98], [-6.4, 36.6], [-7.35, 37.2], [-7, 38.2], [-7.3, 38.5], [-7, 39.1], [-7.5, 39.6], [-6.9, 40.2], [-6.85, 41], [-6.3, 41.6], [-6.6, 41.95], [-8.2, 41.9],
      [-8.9, 41.9]], box(1.1, 38.6, 4.4, 40.1), box(-18.3, 27.6, -13.3, 29.5)] },
  { id: 'japan', name: 'GSI aerial photography', url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`,
    credit: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">Geospatial Information Authority of Japan (GSI Tiles), edited</a>',
    areas: [[[128.5, 32.5], [129.2, 34.8], [131, 34.9], [133, 36.4], [136.5, 37.9], [139, 40], [139.2, 42.5], [141, 45.7], [143, 45], [145.9, 44.3], [146, 43.1], [141.6, 40.5], [142.3, 39.5],
      [141.2, 36], [140, 34.7], [136, 33.2], [131.5, 30.8], [130, 30.5]], box(126.5, 25.9, 129.8, 28.6)] },
]

const within = (ring, lat, lon) => {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j]
    if (ay > lat !== by > lat && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) odd = !odd
  }
  return odd
}

/** The survey that photographs this place, or nothing. */
export const photoSource = (lat, lon) => SOURCES.find(({ areas }) => areas.some(ring => within(ring, lat, lon)))
export const inPhotoArea = (lat, lon) => Boolean(photoSource(lat, lon))

/**
 * A picture with even steps of longitude and latitude, north at the top.
 * It is clear where there is no photograph. Resolves to nothing if there is none at all.
 */
export async function aerialMosaic({ west, south, east, north }, zoom, width, height, signal) {
  const source = photoSource((south + north) / 2, (west + east) / 2)
  if (!source) return undefined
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
        const response = await fetch(source.url(zoom, x, y), { signal: signal ? AbortSignal.any([signal, limit]) : limit,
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
