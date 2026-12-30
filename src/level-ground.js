// Places that stand on a built, level terrace. Elevation data is too coarse to know it, and would run
// a hillside through it. Every reader of elevation tiles levels them here, so all of them agree.
const PADS = [
  // The plaza under Cloud Gate, in metres from the sculpture.
  { latitude: 41.88265, longitude: -87.6233, west: -30, east: 49, south: -37, north: 48, height: 178.9, blend: 26 },
]
const METRES = 111195

/** Levels the pads that touch one web mercator elevation tile, in place. */
export function levelTile(heights, zoom, tileX, tileY, edge = 256) {
  const tiles = 2 ** zoom
  const lonAt = i => (tileX + (i + .5) / edge) / tiles * 360 - 180
  const latAt = j => Math.atan(Math.sinh(Math.PI * (1 - 2 * (tileY + (j + .5) / edge) / tiles))) * 180 / Math.PI
  for (const pad of PADS) {
    const across = METRES * Math.cos(pad.latitude * Math.PI / 180)
    const east = i => (lonAt(i) - pad.longitude) * across, north = j => (latAt(j) - pad.latitude) * METRES
    if (east(edge) < pad.west - pad.blend || east(-1) > pad.east + pad.blend || north(-1) < pad.south - pad.blend || north(edge) > pad.north + pad.blend) continue
    for (let j = 0; j < edge; j++) {
      const v = north(j), outV = Math.max(pad.south - v, v - pad.north, 0)
      if (outV >= pad.blend) continue
      for (let i = 0; i < edge; i++) {
        const u = east(i), out = Math.hypot(outV, Math.max(pad.west - u, u - pad.east, 0))
        if (out >= pad.blend) continue
        const t = out / pad.blend, keep = t * t * (3 - 2 * t), at = j * edge + i
        heights[at] = pad.height + (heights[at] - pad.height) * keep
      }
    }
  }
  return heights
}
