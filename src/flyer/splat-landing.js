// Keeps the splat copies on real roofs and ground, and out of walls.

const METERS_PER_DEG_LAT = 111_195;

const lonScale = c => METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(c.anchorLat * Math.PI / 180));
const placeOf = (c, east, north, up) => ({
  lat: c.anchorLat + north / METERS_PER_DEG_LAT,
  lon: c.anchorLon + east / lonScale(c),
  altitude: c.groundAlt + up,
});

/** Measures his height from whatever is under him now, not from where the burst began. */
export function findFloor(c) {
  if (!c.sampleFloor) return;
  const place = placeOf(c, c.east, c.north, c.up);
  const floor = c.sampleFloor(place.lat, place.lon, place.altitude + 0.5);
  if (!Number.isFinite(floor)) return;
  c.up += c.groundAlt - floor;
  c.groundAlt = floor;
}

/** Bounces him back off a wall instead of letting him stick in it. */
export function meetWall(c, east, north, up) {
  if (!c.traceWalls || (c.east === east && c.north === north)) return;
  // Look a body's width ahead, so that arms and legs stay out of the wall too.
  const travel = Math.hypot(c.east - east, c.north - north);
  const reach = 1 + 0.7 / travel;
  if (!c.traceWalls(placeOf(c, east, north, up + 0.3),
    placeOf(c, east + (c.east - east) * reach, north + (c.north - north) * reach, up + 0.3))) return;
  c.east = east;
  c.north = north;
  c.vEast *= -0.35;
  c.vNorth *= -0.35;
}
