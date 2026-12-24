import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { ZOOM, composeTile } from './tile.js'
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
    const tile = composeTile({ ...job, buildings, places })
    tile.surveyed = Boolean(buildings?.byteLength)
    self.postMessage({ id, tile }, [tile.mesh?.vertices.buffer, tile.mesh?.indices.buffer, tile.mesh?.fine?.vertices.buffer, tile.mesh?.fine?.indices.buffer,
       tile.signs?.data?.buffer].filter(Boolean))
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
