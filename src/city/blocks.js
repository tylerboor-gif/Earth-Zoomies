/**
 * The largest rectangle of tiles that are all drawn: { left, right, top, bottom }, right and bottom
 * excluded. tiles: the few [x, y] to choose from. At the date line it stays on one side.
 */
export function largestBlock(tiles, drawn) {
  let best, most = 0
  for (const [left, top] of tiles) {
    for (const [right, bottom] of tiles) {
      const count = (right - left + 1) * (bottom - top + 1)
      if (right < left || bottom < top || right - left > 8 || count <= most) continue
      let whole = true
      for (let y = top; y <= bottom && whole; y++) for (let x = left; x <= right && whole; x++) whole = Boolean(drawn(x, y))
      if (!whole) continue
      most = count
      best = { left, right: right + 1, top, bottom: bottom + 1 }
    }
  }
  return best
}
