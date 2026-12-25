import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { ZOOM, composeTile, onlyChanges } from './tile.js'
import { surveyTile } from './overture.js'

/** Shops and schools have names in the street tile in towns, but hardly ever in the country. */
function fewNames(streets) {
  if (!streets?.byteLength) return true
  return (new VectorTile(new PbfReader(new Uint8Array(streets))).layers.poi?.length ?? 0) < 120
}

self.onmessage = async ({ data: { id, job } }) => {
  try {
    const [buildings, places] = await Promise.all([surveyTile('buildings', ZOOM, job.x, job.y),
      fewNames(job.streets) ? surveyTile('places', ZOOM, job.x, job.y) : undefined])
    // A house should not turn into the plainer one of the street map because a server took too long.
    if (job.surveyed && !buildings) throw new Error('The buildings did not arrive.')
    const whole = composeTile({ ...job, buildings, places })
    whole.surveyed = Boolean(buildings?.byteLength)
    whole.incomplete = !buildings
    const tile = onlyChanges(whole, job.known), { mesh } = tile
    self.postMessage({ id, tile }, [mesh?.vertices, mesh?.indices, mesh?.fine?.vertices, mesh?.fine?.indices, tile.signs?.data,
      ...tile.patches.map(({ packed }) => packed)].flatMap(array => array ? [array.buffer] : []))
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
