// What a player runs into on a riverfront: upright walls, each a line on the plan with a foot and a top.
const CELL = 24, BODY = 1.5, STEP = .45
const keyOf = (i, j) => (i + 512) * 4096 + j + 512

export class Walls {
  constructor() {
    this.walls = []
    this.cells = {}
  }

  add(a, b, low, high) {
    const index = this.walls.push([a[0], a[1], b[0], b[1], low, high]) - 1
    for (let j = Math.floor(Math.min(a[1], b[1]) / CELL); j <= Math.floor(Math.max(a[1], b[1]) / CELL); j++) {
      for (let i = Math.floor(Math.min(a[0], b[0]) / CELL); i <= Math.floor(Math.max(a[0], b[0]) / CELL); i++) (this.cells[keyOf(i, j)] ??= []).push(index)
    }
  }

  box([x, y], [dx, dy], along, across, low, high) {
    const at = (i, j) => [x + dx * along * i - dy * across * j, y + dy * along * i + dx * across * j]
    const ring = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
    ring.forEach((p, i) => this.add(p, ring[(i + 1) % 4], low, high))
  }
}

/** The first wall that a step from a to b meets, as the share of the way there and the direction back. Points are [east, north, height]. */
export function crossing({ walls, cells }, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1]
  if (!vx && !vy) return undefined
  let best
  for (let j = Math.floor(Math.min(a[1], b[1]) / CELL); j <= Math.floor(Math.max(a[1], b[1]) / CELL); j++) {
    for (let i = Math.floor(Math.min(a[0], b[0]) / CELL); i <= Math.floor(Math.max(a[0], b[0]) / CELL); i++) {
      for (const index of cells[keyOf(i, j)] ?? []) {
        const [x0, y0, x1, y1, low, high] = walls[index], wx = x1 - x0, wy = y1 - y0, over = vx * wy - vy * wx
        if (Math.abs(over) < 1e-9) continue
        const dx = x0 - a[0], dy = y0 - a[1], along = (dx * wy - dy * wx) / over, edge = (dx * vy - dy * vx) / over
        if (along < 0 || along > 1 || along >= (best?.fraction ?? Infinity) || edge < 0 || edge > 1) continue
        const height = a[2] + (b[2] - a[2]) * along
        if (height + BODY <= low || height >= high - STEP) continue
        const long = Math.hypot(wx, wy), side = (wy * vx - wx * vy) > 0 ? -1 : 1
        best = { fraction: along, normalEast: wy / long * side, normalNorth: -wx / long * side }
      }
    }
  }
  return best
}
