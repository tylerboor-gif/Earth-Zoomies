// Where the sea is. The elevation tiles hold the sea bed. The same rule as FSeas in
// unreal/Plugins/ZoomiesTerrain/Source/ZoomiesTerrain/Core/Seas.h, so that the homes meet the ground around them.
const LOWEST = -500, ICE = -60
// Nothing, sea, a coast's neighbour, the Caspian, its neighbour. The neighbours make a slope instead of a step.
const LEVELS = [LOWEST, 0, -6, -29, -35]

/**
 * Reads unreal/Plugins/ZoomiesTerrain/Content/Data/seas.bin. Returns (lat, lon) => the lowest the ground may be there, in
 * metres above sea level.
 */
export function readSeas(buffer) {
  const view = new DataView(buffer), width = view.getUint16(4, true), height = view.getUint16(6, true)
  if (view.getUint32(0, true) !== 0x31414553) throw new Error('This is not the map of the seas.')
  const starts = new Uint32Array(buffer, 8, height + 1), runs = new Uint32Array(buffer, 8 + (height + 1) * 4, starts[height])
  const at = (column, row) => {
    column = (column % width + width) % width
    row = Math.max(0, Math.min(height - 1, row))
    // The last run that starts at this column or before it. The first one of a row starts at 0.
    let low = starts[row], high = starts[row + 1]
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if ((runs[middle] & 0x3fff) <= column) low = middle
      else high = middle
    }
    return LEVELS[runs[low] >>> 14] ?? LOWEST
  }
  return (lat, lon) => {
    const x = (lon + 180) / 360 * width - .5, y = (90 - lat) / 180 * height - .5
    const left = Math.floor(x), top = Math.floor(y), across = x - left, down = y - top
    return (at(left, top) * (1 - across) + at(left + 1, top) * across) * (1 - down) + (at(left, top + 1) * (1 - across) + at(left + 1, top + 1) * across) * down
  }
}

/** Lifts the sea bed in one elevation tile to the water. Call it after levelTile. */
export function fillSeas(heights, floor, zoom, tileX, tileY, edge = 256) {
  const wide = 2 ** zoom
  for (let j = 0; j < edge; j++) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tileY + (j + .5) / edge) / wide))) * 180 / Math.PI
    for (let i = 0; i < edge; i++) {
      const k = j * edge + i
      if (!(heights[k] < 0)) continue
      heights[k] = lat < ICE ? 0 : Math.max(heights[k], floor(lat, (tileX + (i + .5) / edge) / wide * 360 - 180))
    }
  }
  return heights
}
