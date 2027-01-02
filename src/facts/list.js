// The National Structure Inventory of the US Army Corps of Engineers: one line for nearly every building in the country, free and without a key.
// Of homes it knows the floors, brick or wood, cellar or none, the heated area, and when the blocks around them were built, mostly from the counties' tax records.
const LIST = 'https://nsi.sec.usace.army.mil/nsiapi/structures'

/** Where the list may hold homes: the United States. */
export const isListed = (lat, lon) => lon > -125 && lon < -66 && lat > 24.4 && lat < 49.5 || lon > -170 && lon < -129 && lat > 51 && lat < 71.5 || lon > -161 && lon < -154 && lat > 18.5 && lat < 22.5

export const listUrl = (west, south, east, north) => `${LIST}?bbox=${[[west, south], [west, north], [east, north], [east, south], [west, south]].map(point => point.map(value => value.toFixed(6)).join(',')).join(',')}&fmt=fc`

/** What the game needs of it: [{ lat, lon, home, floors, brick, cellar, area, year }]. */
export const readList = ({ features = [] } = {}) => (features ?? []).map(({ properties: one }) => ({ lat: one.y, lon: one.x, home: /^RES1/.test(one.occtype), floors: one.num_story || undefined, brick: one.bldgtype === 'M', cellar: one.found_type === 'B', area: one.sqft * .0929, year: one.med_yr_blt || undefined }))

const inside = (ring, x, y) => {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i].y > y) !== (ring[j].y > y) && x < (ring[j].x - ring[i].x) * (y - ring[i].y) / (ring[j].y - ring[i].y) + ring[i].x) hit = !hit
  return hit
}

/** Gives every building its line: the one that lies in its outline, or else the nearest home a few steps from it. place turns degrees into the units of the outlines. */
export function takeList(buildings, list, place, unit) {
  const size = 40 * unit, cells = new Map(), key = (x, y) => Math.floor(x / size) * 65536 + Math.floor(y / size)
  for (const one of list) {
    const { x, y } = place(one.lat, one.lon), at = key(x, y)
    cells.has(at) ? cells.get(at).push({ x, y, one }) : cells.set(at, [{ x, y, one }])
  }
  for (const building of buildings) {
    const { rings: [ring], x, y, area } = building
    if (area < 45) continue
    let best, least = 16 * unit, homes = 0
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const spot of cells.get(key(x + i * size, y + j * size)) ?? []) {
      const away = inside(ring, spot.x, spot.y) ? 0 : Math.hypot(spot.x - x, spot.y - y)
      if (!away && spot.one.home) homes++
      if (away < least || !away && !least && spot.one.area > best.area) { least = away; best = spot.one }
    }
    if (best) {
      building.facts = best
      // Sure to be this very building, and not the garage behind it.
      building.listed = !least
      // Homes that share a wall are often one outline on the map.
      building.homes = homes
    }
  }
}
