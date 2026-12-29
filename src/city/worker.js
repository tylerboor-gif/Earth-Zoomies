import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { ZOOM, composeTile, onlyChanges } from './tile.js'
import { listsHomes } from './new-homes.js'
import { surveyTile } from './overture.js'
import { loadFront } from '../riverfront/front.js'

// Homes without an outline are few. The others don't wait long for them.
const ADDRESS_PATIENCE = 2500

/** Shops and schools have names in the street tile in towns, but hardly ever in the country. */
function fewNames(streets) {
  if (!streets?.byteLength) return true
  return (new VectorTile(new PbfReader(new Uint8Array(streets))).layers.poi?.length ?? 0) < 120
}

self.onmessage = async ({ data: { id, job } }) => {
  try {
    const row = Math.PI * (1 - 2 * (job.y + .5) / 2 ** ZOOM)
    const wanted = listsHomes(Math.atan(Math.sinh(row)) * 180 / Math.PI, (job.x + .5) / 2 ** ZOOM * 360 - 180)
    const doors = wanted ? surveyTile('addresses', ZOOM, job.x, job.y) : new ArrayBuffer(0)
    const [buildings, places] = await Promise.all([surveyTile('buildings', ZOOM, job.x, job.y),
      fewNames(job.streets) ? surveyTile('places', ZOOM, job.x, job.y) : undefined])
    // A house should not turn into the plainer one of the street map because a server took too long.
    if (job.surveyed && !buildings) throw new Error('The buildings did not arrive.')
    const addresses = await Promise.race([doors, new Promise(resolve => setTimeout(resolve, ADDRESS_PATIENCE))])
    const whole = composeTile({ ...job, buildings, places, addresses, front: await loadFront(job.front) })
    whole.surveyed = Boolean(buildings?.byteLength)
    whole.incomplete = !buildings || !addresses
    const tile = onlyChanges(whole, job.known), { mesh } = tile
    self.postMessage({ id, tile }, [mesh?.vertices, mesh?.indices, mesh?.fine?.vertices, mesh?.fine?.indices, tile.signs?.data, tile.props, tile.cars, tile.shrubs,
      ...tile.patches.map(({ packed }) => packed)].flatMap(array => array ? [array.buffer] : []))
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
