import { GROUND } from './yard-map.js'

// Finds the drive that a home really has: paving that touches a wall and runs on to the street.
const STEP = .5
const NARROWEST = 2.3
const REACH = 1.7

/**
 * The drive of one building for the street builder: which wall it meets, and from where to where in metres along it.
 * ring: corners in metres. drive: { point: [east, north], width }.
 */
export function wallOfDrive(ring, { point: [x, y], width }) {
  let best
  ring.forEach(([ax, ay], side) => {
    const [bx, by] = ring[(side + 1) % ring.length], length = Math.hypot(bx - ax, by - ay)
    if (length < NARROWEST) return
    const at = Math.max(0, Math.min(length, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length))
    const away = Math.hypot(ax + (bx - ax) * at / length - x, ay + (by - ay) * at / length - y)
    if (away < 2 && !(away >= best?.away)) best = { side, at, away, length }
  })
  if (!best) return undefined
  // One car needs under three metres of door, two need five and a half.
  const size = Math.min(best.length, width >= 4.8 ? 5.6 : 3.2), from = Math.max(0, Math.min(best.length - size, best.at - size / 2))
  return { side: best.side, from, to: from + size }
}

/** Joins paved pixels that touch, on a map half as fine. Each piece knows whether it meets a road. */
function pieces(paved, roads, width, height) {
  const w = width >> 1, h = height >> 1
  const label = new Int32Array(w * h), queue = new Int32Array(w * h), street = [false]
  const isPaved = (x, y) => paved[y * 2 * width + x * 2] > 127 && !roads[y * 2 * width + x * 2]
  const nearRoad = (x, y) => {
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const i = (y + dy) * 2 * width + (x + dx) * 2
      if (x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && roads[i]) return true
    }
    return false
  }
  for (let start = 0; start < w * h; start++) {
    if (label[start] || !isPaved(start % w, start / w | 0)) continue
    const mark = street.length
    let head = 0, tail = 0, meets = 0
    queue[tail++] = start
    label[start] = mark
    while (head < tail) {
      const i = queue[head++], x = i % w, y = i / w | 0
      if (nearRoad(x, y)) meets++
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || label[ny * w + nx] || !isPaved(nx, ny)) continue
        label[ny * w + nx] = mark
        queue[tail++] = ny * w + nx
      }
    }
    street.push(meets > 2)
  }
  return (x, y) => {
    const i = Math.floor(x / 2), j = Math.floor(y / 2)
    return i >= 0 && j >= 0 && i < w && j < h ? street[label[j * w + i]] : false
  }
}

/**
 * homes: { id, ring: [[x, y], ...] } in pixels of the map. metre: pixels in a metre.
 * Resolves each home with a real drive to { side, along, width, point }: which side of the ring it meets, how far along
 * that side from 0 to 1, how many metres of it, and the spot in pixels.
 */
export function findDriveways({ paved, kind, roads, width, height, metre }, homes) {
  const onDrive = pieces(paved, roads, width, height)
  const found = new Map()
  for (const { id, ring } of homes) {
    let turn = 0
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) turn += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
    let best
    ring.forEach((a, side) => {
      const b = ring[(side + 1) % ring.length], length = Math.hypot(b[0] - a[0], b[1] - a[1]), metres = length / metre
      if (metres < NARROWEST) return
      const out = [(b[1] - a[1]) / length, (a[0] - b[0]) / length].map(value => turn > 0 ? value : -value)
      let run = 0, start = 0
      const finish = end => {
        const size = end - start
        if (run && size >= NARROWEST) {
          // Two cars wide is the likeliest drive. A very long run is a patio or a car park.
          const score = Math.min(size, 6.5) - Math.max(0, size - 9) * .5
          if (score > (best?.score ?? 1.6)) best = { score, side, along: (start + end) / 2 / metres, width: size,
            point: [a[0] + (b[0] - a[0]) * (start + end) / 2 / metres, a[1] + (b[1] - a[1]) * (start + end) / 2 / metres] }
        }
        run = 0
      }
      for (let at = STEP / 2; at < metres; at += STEP) {
        const x = a[0] + (b[0] - a[0]) * at / metres, y = a[1] + (b[1] - a[1]) * at / metres
        let touches = 0
        for (const reach of [REACH, REACH * 1.7, REACH * 2.4]) {
          const px = x + out[0] * reach * metre, py = y + out[1] * reach * metre
          const pixel = Math.floor(py) * width + Math.floor(px)
          if (px >= 0 && py >= 0 && px < width && py < height && onDrive(px, py) && kind[pixel] !== GROUND.roof) touches++
        }
        if (touches >= 2) {
          if (!run) start = at - STEP / 2
          run++
        } else finish(at - STEP / 2)
      }
      finish(metres)
    })
    if (best) found.set(id, { side: best.side, along: best.along, width: best.width, point: best.point })
  }
  return found
}
