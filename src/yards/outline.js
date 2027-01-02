// The edge of the paving as people lay it: straight from corner to corner. A photograph gives a mask
// with ragged edges, so its outlines are walked around, reduced to their corners and filled again.

/** Walks around every patch of a mask. Returns closed rings of [x, y] on the corners of its pixels, patches to the right. */
export function outlines(mask, width, height) {
  const at = (x, y) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] ? 1 : 0
  // One bit for each side already walked: top, right, bottom, left.
  const walked = new Uint8Array(mask.length), rings = []
  // Along the top of a pixel the way is east, along its right side south, and so on.
  const WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  for (let y0 = 0; y0 < height; y0++) {
    for (let x0 = 0; x0 < width; x0++) {
      if (!mask[y0 * width + x0] || at(x0, y0 - 1) || walked[y0 * width + x0] & 1) continue
      const ring = []
      let x = x0, y = y0, side = 0
      do {
        walked[y * width + x] |= 1 << side
        const [dx, dy] = WAYS[side], [ox, oy] = WAYS[(side + 3) % 4]
        const corner = [x + (side === 0 || side === 1 ? 1 : 0), y + (side === 1 || side === 2 ? 1 : 0)]
        if (at(x + dx + ox, y + dy + oy) && at(x + dx, y + dy)) {
          // The patch goes on ahead and to the left: turn left around the inner corner.
          x += dx + ox
          y += dy + oy
          side = (side + 3) % 4
          ring.push(corner)
        } else if (at(x + dx, y + dy)) {
          x += dx
          y += dy
        } else {
          side = (side + 1) % 4
          ring.push(corner)
        }
      } while (x !== x0 || y !== y0 || side !== 0)
      rings.push(ring)
    }
  }
  return rings
}

/** Keeps only the corners of a closed ring that stand out by more than this. */
export function corners(ring, slack) {
  const count = ring.length
  if (count < 5) return ring
  // Two points that surely stay: the one farthest from the first, and the one farthest from that.
  const farthest = from => {
    let best = 0, most = -1
    ring.forEach(([x, y], i) => {
      const away = (x - ring[from][0]) ** 2 + (y - ring[from][1]) ** 2
      if (away > most) [most, best] = [away, i]
    })
    return best
  }
  const a = farthest(0), b = farthest(a), keep = new Uint8Array(count)
  keep[a] = keep[b] = 1
  const stack = [[a, b < a ? b + count : b], [b, a < b ? a + count : a]]
  while (stack.length) {
    const [from, to] = stack.pop(), [ax, ay] = ring[from % count], [bx, by] = ring[to % count]
    const length = Math.hypot(bx - ax, by - ay) || 1
    let split = -1, most = slack
    for (let i = from + 1; i < to; i++) {
      const [x, y] = ring[i % count], off = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / length
      if (off > most) [most, split] = [off, i]
    }
    if (split < 0) continue
    keep[split % count] = 1
    stack.push([from, split], [split, to])
  }
  return ring.filter((_, i) => keep[i])
}

/** Fills rings, holes included. Returns how much of each pixel is covered, 0 to 255. */
export function fillRings(rings, width, height) {
  const ROWS = 4, cover = new Float32Array(width * height), crossings = Array.from({ length: height * ROWS }, () => [])
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      let [ax, ay] = ring[j], [bx, by] = ring[i]
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay]
      const last = Math.min(height * ROWS - 1, Math.ceil(by * ROWS - .5) - 1)
      for (let row = Math.max(0, Math.ceil(ay * ROWS - .5)); row <= last; row++) crossings[row].push(ax + (bx - ax) * ((row + .5) / ROWS - ay) / (by - ay))
    }
  }
  crossings.forEach((cuts, row) => {
    cuts.sort((a, b) => a - b)
    const line = Math.floor(row / ROWS) * width
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const from = Math.max(0, cuts[k]), to = Math.min(width, cuts[k + 1])
      for (let x = Math.floor(from); x < to; x++) cover[line + x] += (Math.min(to, x + 1) - Math.max(from, x)) / ROWS
    }
  })
  const result = new Uint8Array(cover.length)
  for (let i = 0; i < result.length; i++) if (cover[i]) result[i] = Math.round(Math.min(1, cover[i]) * 255)
  return result
}

/** Paving with straight edges: `slack` is how many pixels an edge may wander before it gets a corner. */
export function straighten(mask, width, height, slack) {
  return fillRings(outlines(mask, width, height).map(ring => corners(ring, slack)).filter(ring => ring.length > 2), width, height)
}

/** Fills small convex shapes that may touch and overlap. Returns how much of each pixel is covered, 0 to 1. */
export function fillShapes(shapes, width, height) {
  const cover = new Float32Array(width * height)
  for (const shape of shapes) fillShape(cover, shape, width, height)
  return cover
}

/** Adds one convex shape to such a picture. Runs a hundred thousand times for a tile, so it takes no list apart. */
export function fillShape(cover, shape, width, height) {
  const ROWS = 4, count = shape.length
  let top = Infinity, bottom = -Infinity
  for (let i = 0; i < count; i++) {
    const y = shape[i][1]
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  const last = Math.min(height * ROWS - 1, Math.ceil(bottom * ROWS - .5) - 1)
  for (let row = Math.max(0, Math.ceil(top * ROWS - .5)); row <= last; row++) {
    const y = (row + .5) / ROWS, line = (row / ROWS | 0) * width
    let from = Infinity, to = -Infinity
    for (let i = 0, j = count - 1; i < count; j = i++) {
      const a = shape[j], b = shape[i], ay = a[1], by = b[1]
      if (ay > y === by > y) continue
      const x = a[0] + (b[0] - a[0]) * (y - ay) / (by - ay)
      if (x < from) from = x
      if (x > to) to = x
    }
    if (from < 0) from = 0
    if (to > width) to = width
    for (let x = Math.floor(from); x < to; x++) {
      const sum = cover[line + x] + (Math.min(to, x + 1) - Math.max(from, x)) / ROWS
      cover[line + x] = sum < 1 ? sum : 1
    }
  }
}
