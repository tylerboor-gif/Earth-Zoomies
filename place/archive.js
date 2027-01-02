// Which of the American archive's photographs make up a tile, and how each is developed. Neighbouring tiles work by themselves, so both have to come
// out the same for all of them: one summer for a whole state, and one picture developed in one way wherever it is used.

// A picture with 30 cm to a pixel shows drives and parking spaces that one with 60 cm blurs, and may be this many years older than the newest.
const FINE = .35, PATIENCE = 3, STEPS = 24
const yearOf = item => Number(item.properties?.datetime?.slice(0, 4))

function inside(ring, x, y) {
  let within = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j]
    if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) within = !within
  }
  return within
}

/** The state, size and year of a picture. One state's pictures of one summer are all stored in the same way, so where one is slow, all are. */
export const seriesOf = id => id.replace(/^([a-z]{2})_.*?_(\d{3})_(\d{4})\d{4}.*$/, '$1 $2 $3')
export const isFine = id => /_030_\d{8}/.test(id)

/**
 * features: what the archive has here. quarters: [west, south, east, north] each. For every quarter the pictures to lay, the best one last.
 * A strip that the best year leaves open is filled from the next one.
 */
export function choosePictures(features, quarters) {
  const items = features.filter(({ id, geometry }) => /^[a-z0-9._-]+$/i.test(id) && geometry?.type === 'Polygon').map(item => ({ id: item.id, year: yearOf(item), fine: item.properties.gsd <= FINE, ring: item.geometry.coordinates[0] }))
  const newest = Math.max(...items.map(({ year }) => year)), rank = ({ year, fine }) => year + (fine && newest - year <= PATIENCE ? PATIENCE + .5 : 0)
  items.sort((a, b) => rank(b) - rank(a) || (a.id < b.id ? -1 : 1))
  return quarters.map(([west, south, east, north]) => {
    let open = Array.from({ length: (STEPS + 1) ** 2 }, (_, k) => [west + (east - west) * (k % (STEPS + 1)) / STEPS, south + (north - south) * Math.floor(k / (STEPS + 1)) / STEPS])
    const chosen = []
    const score = new Map(items.map(item => [item, open.filter(([x, y]) => inside(item.ring, x, y)).length]))
    for (const { id, ring } of [...items].sort((a, b) => rank(b) - rank(a) || score.get(b) - score.get(a))) {
      const left = open.filter(([x, y]) => !inside(ring, x, y))
      if (left.length === open.length) continue
      chosen.unshift(id)
      open = left
      if (!open.length) break
    }
    return chosen
  })
}
