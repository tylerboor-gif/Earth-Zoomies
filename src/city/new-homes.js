// Building outlines are traced from photographs, so a street finished last year has none. Its front doors
// are in the address lists already. A home goes up at every address that has no building of its own.

// Doors closer together than this are flats behind one door.
const SAME_DOOR = 8
const SMALLEST = 45
// A building bigger than a house may hold any number of addresses.
const SHARED = 450
const NOT_HOMES = new Set(['industrial', 'retail', 'commercial', 'school', 'university', 'hospital', 'park'])
const LANDS = [[-170, 18, -52, 72], [112, -44, 180, -10]]
const COUNTRIES = new Set(['US', 'CA', 'AU', 'NZ'])

/** Where a detached house on its own lot is what an address usually means. */
export const listsHomes = (lat, lon) => LANDS.some(([west, south, east, north]) => lon > west && lon < east && lat > south && lat < north)

function toWall(ring, x, y) {
  let nearest = Infinity, inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i], dx = bx - ax, dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    nearest = Math.min(nearest, Math.hypot(ax + dx * t - x, ay + dy * t - y))
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
  }
  return inside ? 0 : nearest
}

/** A grid of things by place, so that each only meets its neighbours. */
function gridOf(size) {
  const cells = new Map(), key = (i, j) => i * 65536 + j
  return {
    put(x, y, item) {
      const at = key(Math.floor(x / size), Math.floor(y / size)), cell = cells.get(at)
      if (cell) cell.push(item)
      else cells.set(at, [item])
    },
    around(x, y, reach) {
      const found = []
      for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i++) {
        for (let j = Math.floor((y - reach) / size); j <= Math.floor((y + reach) / size); j++) found.push(...cells.get(key(i, j)) ?? [])
      }
      return found
    },
  }
}

/** The outline of a house: wide along its street, with the garage standing forward on one side. */
function outline([x, y], [ox, oy], width, depth, mirrored) {
  const side = mirrored ? -1 : 1, forward = 1.8, garage = Math.min(6.4, width * .45)
  const corners = [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [width / 2 - garage, depth / 2], [width / 2 - garage, depth / 2 - forward], [-width / 2, depth / 2 - forward]]
  const at = ([along, out]) => [x - oy * along * side + ox * out, y + ox * along * side + oy * out]
  const ring = corners.map(at)
  return { ring: mirrored ? ring.reverse() : ring, drive: { point: at([(width - garage) / 2, depth / 2]), width: garage > 5.7 ? 5.4 : 3 } }
}

/**
 * doors: [{ id, x, y }] in metres. buildings: [{ ring, area }] in metres. roadNear: see readRoads() in tile.js.
 * landAt: the mapped use of the land at a spot in metres. Returns [{ id, ring, drive }],
 * drive: the middle of the garage door and how wide the drive is.
 */
export function missingHomes({ doors, buildings, roadNear, landAt = () => undefined }) {
  const points = gridOf(60), single = []
  for (const door of doors) {
    const twin = points.around(door.x, door.y, SAME_DOOR).find(other => Math.hypot(other.x - door.x, other.y - door.y) < SAME_DOOR)
    if (twin) { twin.doors++; continue }
    const own = { ...door, doors: 1, spacing: 200 }
    points.put(door.x, door.y, own)
    single.push(own)
  }
  if (!single.length) return []
  for (const door of single) {
    for (const other of points.around(door.x, door.y, 200)) if (other !== door) door.spacing = Math.min(door.spacing, Math.hypot(other.x - door.x, other.y - door.y))
  }
  const walls = gridOf(60)
  for (const building of buildings) {
    const middle = [0, 1].map(axis => building.ring.reduce((sum, p) => sum + p[axis], 0) / building.ring.length)
    building.reach = Math.max(...building.ring.map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1])))
    // Long buildings are found from all along their walls.
    const spots = new Set()
    for (const [x, y] of [middle, ...building.ring]) {
      const spot = `${Math.floor(x / 60)}/${Math.floor(y / 60)}`
      if (!spots.has(spot)) walls.put(x, y, building)
      spots.add(spot)
    }
  }
  // Every house takes the door nearest to it, the closest pairs first.
  const pairs = []
  for (const door of single) {
    // In the country the mapped spot may be the letter box, far from the house.
    const reach = door.spacing > 60 ? 150 : Math.max(35, door.spacing * 1.6)
    door.wall = Infinity
    for (const building of new Set(walls.around(door.x, door.y, reach))) {
      const distance = toWall(building.ring, door.x, door.y)
      door.wall = Math.min(door.wall, distance)
      if (building.area >= SMALLEST && distance < reach) pairs.push({ door, building, distance })
    }
  }
  pairs.sort((a, b) => a.distance - b.distance)
  for (const { door, building } of pairs) {
    if (door.home || building.taken && building.area < SHARED) continue
    door.home = building
    building.taken = true
  }
  const homes = []
  for (const door of single) {
    // A row of doors at one spot is a block of flats, and a spot right beside a building belongs to it.
    if (door.home || door.doors > 2 || door.wall < 7) continue
    const road = roadNear(door.x, door.y, door.spacing > 60 ? 140 : 70)
    if (!road || NOT_HOMES.has(landAt(door.x, door.y))) continue
    let out = [road.at[0] - door.x, road.at[1] - door.y]
    const away = Math.hypot(...out)
    // A spot on the road itself does not say on which side the house stands.
    if (away < road.half + 1) continue
    out = out.map(value => value / away)
    let hash = 7
    for (let i = 0; i < door.id.length; i++) hash = Math.imul(hash, 31) + door.id.charCodeAt(i) | 0
    const pick = (hash >>> 0) % 997 / 997
    const roomy = door.spacing > 30
    let width = Math.max(8.5, Math.min(roomy ? 17 + pick * 4 : 15.5, door.spacing * .74)), depth = roomy ? 11.5 + pick * 2 : 14 + pick * 2.5
    for (let attempt = 0; attempt < 3; attempt++, width *= .84, depth *= .84) {
      const back = Math.max(0, road.half + 6.5 + depth / 2 - away)
      const spot = [door.x - out[0] * back, door.y - out[1] * back]
      const { ring, drive } = outline(spot, out, width, depth, pick > .5)
      const tight = Math.hypot(width, depth) / 2 + 2
      const free = [...new Set([...walls.around(...spot, tight + 40)])].every(({ ring: other }) => ring.every(p => toWall(other, ...p) > 1.8) && other.every(p => toWall(ring, ...p) > 1.8))
        && ring.every(p => { const near = roadNear(...p, 14); return !near || near.distance > near.half + 2.5 })
      if (!free) continue
      homes.push({ id: door.id, ring, drive })
      const placed = { ring, area: width * depth }
      for (const p of [spot, ...ring]) walls.put(...p, placed)
      break
    }
  }
  return homes
}

/** Front doors in a tile of the address list, with their spot in metres. */
export function readDoors(layer, extent, toMetres) {
  const doors = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i), { id, number, country } = feature.properties
    if (!number || !COUNTRIES.has(country)) continue
    const [[point]] = feature.loadGeometry()
    const px = point.x * extent / layer.extent, py = point.y * extent / layer.extent
    // Doors just over the edge still claim the houses that stand there.
    const [x, y] = toMetres(px, py)
    doors.push({ id: String(id), x, y, outside: px < 0 || py < 0 || px >= extent || py >= extent })
  }
  return doors
}
